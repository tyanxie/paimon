// 根组件：auth + 路由 + 全局 WS 订阅

import { StatusMessage } from "./components/ui/StatusMessage";
import { AnimatePresence } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Routes, Route, useNavigate, useLocation } from "react-router";
import { useViewportHeight } from "./hooks/useViewportHeight";
import { LoginPage, useAuth } from "./features/auth";
import { useWebSocket } from "./stores/useWebSocket";
import { useInstances } from "./stores/useInstances";
import { useWorkspaces } from "./stores/useWorkspaces";
import { useTaskNotifier } from "./hooks/useTaskNotifier";
import { Home, MainPanel, Sidebar } from "./features/layout";
import { InstanceView } from "./features/conversation";
import { Settings } from "./features/settings";
import { NewInstanceModal } from "./features/instances";
import { ToastContainer, showToast } from "./components/ui/Toast";
import type { InstanceId } from "../../protocol/types";
import { isBusy } from "./utils/status";
import { useTranslation } from "react-i18next";

const desktopQuery = window.matchMedia("(min-width: 48rem)");

export default function App() {
  const { pathname } = useLocation();
  const selectedInstanceId = pathname.match(/^\/instance\/(.+)$/)?.[1] ?? null;
  const [desktop, setDesktop] = useState(desktopQuery.matches);
  useEffect(() => {
    const update = () => setDesktop(desktopQuery.matches);
    desktopQuery.addEventListener("change", update);
    update();
    return () => desktopQuery.removeEventListener("change", update);
  }, []);
  const { t } = useTranslation();

  // ── 认证 ──
  const { authToken, authError, probing, handleLogin, handleAuthError } =
    useAuth();

  // ── WebSocket 连接管理 ──
  const connect = useWebSocket((s) => s.connect);
  const disconnect = useWebSocket((s) => s.disconnect);
  const subscribe = useWebSocket((s) => s.subscribe);
  const send = useWebSocket((s) => s.send);

  // ── Instances store ──
  const instances = useInstances((s) => s.instances);
  const instanceListReady = useInstances((s) => s.instanceListReady);
  const handleInstanceMessage = useInstances((s) => s.handleMessage);
  const connectionState = useWebSocket((s) => s.connectionState);
  const applyEdges = useWorkspaces((s) => s.applyEdges);
  const applySnapshot = useWorkspaces((s) => s.applySnapshot);
  const fetchSnapshot = useWorkspaces((s) => s.fetchSnapshot);
  const refresh = useWorkspaces((s) => s.refresh);

  const navigate = useNavigate();
  useViewportHeight();
  const showListOnly = !desktop && pathname === "/";

  // ── 建立/断开 WS 连接 ──
  useEffect(() => {
    if (!authToken) return;
    // 连接时由 Hub 推送快照，恢复焦点只刷新 Git 信息
    connect(authToken, handleAuthError);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      disconnect();
    };
  }, [authToken, connect, disconnect, handleAuthError, refresh]);

  // 首次连接不可用时才通过 HTTP 补取机器和目录列表
  useEffect(() => {
    if (authToken && !instanceListReady && connectionState === "disconnected")
      void fetchSnapshot();
  }, [authToken, instanceListReady, connectionState, fetchSnapshot]);

  // ── 任务完成通知 ──
  useTaskNotifier();

  // ── 常驻 WS 订阅：实例、在线机器和工作区 ──
  useEffect(() => {
    return subscribe((msg) => {
      if (
        msg.type === "instance_list" &&
        useInstances.getState().instanceListReady
      )
        refresh();
      if (msg.type === "instance_list" || msg.type === "instance_update") {
        handleInstanceMessage(msg);
      } else if (msg.type === "edges_updated") {
        applyEdges(msg.payload);
      } else if (msg.type === "workspaces_updated") {
        applySnapshot(msg.payload);
      }
    });
  }, [subscribe, handleInstanceMessage, applyEdges, applySnapshot, refresh]);

  // ── 导航 ──
  const handleSelect = useCallback(
    (id: InstanceId) => {
      navigate(`/instance/${id}`);
    },
    [navigate],
  );

  // ── Shutdown ──
  // 追踪主动 shutdown 的实例，区分主动退出与意外断连
  const shuttingDownRef = useRef<Set<InstanceId>>(new Set());

  const handleShutdown = useCallback(
    (id: InstanceId) => {
      // busy 时拒绝退出
      const instance = useInstances
        .getState()
        .instances.find((i) => i.id === id);
      if (instance && isBusy(instance.status)) {
        showToast(t("sidebar.shutdownBusy"), "warning");
        return;
      }
      shuttingDownRef.current.add(id);
      send({ type: "shutdown", payload: { instanceId: id } });
    },
    [send, t],
  );

  // 新建实例弹窗
  const [newInstanceOpen, setNewInstanceOpen] = useState(false);
  const openNewInstance = () => setNewInstanceOpen(true);

  // 实例不存在时跳转到首页并提示
  useEffect(() => {
    if (!instanceListReady || !selectedInstanceId) return;
    const exists = instances.some((i) => i.id === selectedInstanceId);
    if (!exists) {
      // 主动 shutdown 引起的消失不弹 toast
      if (shuttingDownRef.current.has(selectedInstanceId)) {
        shuttingDownRef.current.delete(selectedInstanceId);
      } else {
        showToast(t("eventStream.instanceNotFound"), "error");
      }
      navigate("/");
    }
  }, [instanceListReady, selectedInstanceId, instances, navigate, t]);

  // ── 探测中（等待 /api/token 响应）──
  if (probing) {
    return (
      <div className="h-[var(--app-viewport-height,100dvh)] w-screen animated-bg flex items-center justify-center">
        <div className="glass-panel p-8 flex flex-col items-center gap-4">
          <StatusMessage tone="loading">{t("common.loading")}</StatusMessage>
        </div>
      </div>
    );
  }

  // ── 未认证 ──
  if (!authToken) {
    return (
      <div className="h-[var(--app-viewport-height,100dvh)] w-screen animated-bg flex items-stretch overflow-hidden">
        <LoginPage onLogin={handleLogin} error={authError} />
      </div>
    );
  }

  // ── 主界面 ──
  return (
    <div className="h-[var(--app-viewport-height,100dvh)] w-screen animated-bg flex items-stretch p-2 gap-2 md:p-3 md:gap-3 overflow-hidden pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {/* 保持列表挂载，从会话返回时保留原来的滚动位置 */}
      <div
        className={
          showListOnly ? "flex min-w-0 flex-1" : "hidden md:flex self-stretch"
        }
      >
        <Sidebar
          mobile={!desktop}
          instances={instances}
          selectedId={selectedInstanceId}
          onSelect={handleSelect}
          onShutdown={handleShutdown}
          onNewInstance={openNewInstance}
        />
      </div>

      {!showListOnly && (
        <Routes>
          <Route element={<MainPanel />}>
            <Route path="/settings" element={<Settings />} />
            <Route
              path="/instance/:id"
              element={<InstanceView onSelectInstance={handleSelect} />}
            />
            <Route
              path="/launchpad"
              element={<Home onNewInstance={openNewInstance} />}
            />
            <Route
              path="*"
              element={<Home onNewInstance={openNewInstance} />}
            />
          </Route>
        </Routes>
      )}

      {/* 新建实例弹窗 */}
      <AnimatePresence>
        {newInstanceOpen && (
          <NewInstanceModal
            key="new-instance"
            onClose={() => setNewInstanceOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* 全局 Toast */}
      <ToastContainer />
    </div>
  );
}
