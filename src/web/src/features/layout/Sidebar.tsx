// 整体玻璃侧栏：全局入口与按工作区分组的实例列表

import { LazyMotion, domAnimation } from "motion/react";
import { Button } from "../../components/ui/Button";
import { Collapsible } from "../../components/ui/Collapsible";
import { useMemo, useRef, useLayoutEffect, useId } from "react";
import {
  Settings as SettingsIcon,
  ChevronRight,
  LogOut,
  Plus,
  Server,
  MoreHorizontal,
  FolderGit2,
  Folder,
  GitBranch,
  GitCommitHorizontal,
  LayoutGrid,
} from "lucide-react";
import { useNavigate, useLocation } from "react-router";
import type { InstanceInfo, InstanceId } from "@protocol/types";
import {
  getInstanceStatusDotClass,
  getInstanceStatusKey,
} from "../../utils/status";
import { useLogoSrc } from "../../hooks/useLogoSrc";
import { useWorkspaces } from "../../stores/useWorkspaces";
import { WorkspaceLaunchButton } from "../instances/WorkspaceLaunchButton";
import { useSidebar } from "../../stores/useSidebar";
import { useWebSocket } from "../../stores/useWebSocket";
import { MenuItem } from "../../components/ui/MenuItem";
import { Popover } from "../../components/ui/Popover";
import { useTranslation } from "react-i18next";
import { PressButton } from "../../components/ui/PressButton";
import {
  groupInstancesByWorkspace,
  isDetachedBranch,
} from "../instances/workspaceGrouping";

interface SidebarProps {
  mobile: boolean;
  instances: InstanceInfo[];
  selectedId: InstanceId | null;
  onSelect: (id: InstanceId) => void;
  onShutdown: (id: InstanceId) => void;
  onNewInstance: () => void;
}

export function Sidebar({
  mobile,
  instances,
  selectedId,
  onSelect,
  onShutdown,
  onNewInstance,
}: SidebarProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const logoSrc = useLogoSrc();
  const brandLabel = mobile
    ? t("navigation.home")
    : t("navigation.backToLaunchpad");
  const sidebarId = useId();
  const instanceListRef = useRef<HTMLDivElement>(null);
  const collapsedWorkspaces = useSidebar((s) => s.collapsedWorkspaces);
  const toggleWorkspace = useSidebar((s) => s.toggleWorkspace);
  const launching = useWorkspaces((s) => Boolean(s.launchingTarget));
  const connectionState = useWebSocket((s) => s.connectionState);

  const workspaceGroups = useMemo(
    () => groupInstancesByWorkspace(instances),
    [instances],
  );

  useLayoutEffect(() => {
    const container = instanceListRef.current;
    const selected = container?.querySelector<HTMLElement>(
      '[data-instance-select][aria-current="page"]',
    );
    // 隐藏的移动端或桌面侧栏不参与滚动，也不改变输入框焦点
    if (!container || !selected || selected.getClientRects().length === 0)
      return;
    const containerRect = container.getBoundingClientRect();
    const selectedRect = selected.getBoundingClientRect();
    if (selectedRect.top < containerRect.top) {
      container.scrollTop += selectedRect.top - containerRect.top;
    } else if (selectedRect.bottom > containerRect.bottom) {
      container.scrollTop += selectedRect.bottom - containerRect.bottom;
    }
  }, [selectedId, collapsedWorkspaces]);

  const renderInstanceRow = (instance: InstanceInfo) => {
    const directory =
      instance.cwd.split("/").filter(Boolean).pop() || instance.cwd;
    const name = instance.sessionName || directory;
    const model =
      instance.model.name || `${instance.model.provider}/${instance.model.id}`;
    const statusKey = getInstanceStatusKey(instance.status);
    const branch = instance.gitBranch || null;
    const actionsLabel = t("navigation.instanceActions", { name });

    return (
      <li
        key={instance.id}
        data-instance-id={instance.id}
        className="instance-row relative"
        data-selected={selectedId === instance.id || undefined}
      >
        <PressButton
          type="button"
          data-instance-select
          title={
            instance.sessionName
              ? `${instance.sessionName}\n${instance.cwd}\n${model}`
              : `${instance.cwd}\n${model}`
          }
          aria-current={selectedId === instance.id ? "page" : undefined}
          onAction={() => onSelect(instance.id)}
          className="instance-item w-full rounded-control text-left"
        >
          <span
            className={`instance-status h-2 w-2 rounded-full ${getInstanceStatusDotClass(instance.status)}`}
            title={t(statusKey)}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="truncate text-[14px] font-medium leading-[20px] text-[var(--label-primary)]">
              {name}
            </div>
            <span className="sr-only">{t(statusKey)}</span>
            {branch && (
              <div
                className="instance-meta"
                title={`${instance.cwd}\n${model}`}
              >
                {isDetachedBranch(branch) ? (
                  <GitCommitHorizontal
                    size={11}
                    className="shrink-0 opacity-75"
                    aria-hidden="true"
                  />
                ) : (
                  <GitBranch
                    size={11}
                    className="shrink-0 opacity-75"
                    aria-hidden="true"
                  />
                )}
                <span className="instance-directory">{branch}</span>
              </div>
            )}
          </div>
        </PressButton>
        <div className="absolute right-1 top-1/2 -translate-y-1/2">
          <Popover
            key={pathname}
            role="menu"
            label={actionsLabel}
            width={168}
            placement="bottom"
            closeOnScroll
            trigger={({ open, id }) => (
              <Button
                size="icon"
                type="button"
                aria-label={actionsLabel}
                title={actionsLabel}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? id : undefined}
                className="instance-actions"
              >
                <MoreHorizontal size={17} aria-hidden="true" />
              </Button>
            )}
          >
            {(close) => (
              <div className="instance-action-menu p-1.5">
                <MenuItem
                  role="menuitem"
                  danger
                  onAction={() => {
                    close();
                    onShutdown(instance.id);
                  }}
                >
                  <LogOut size={16} aria-hidden="true" />
                  {t("sidebar.shutdown")}
                </MenuItem>
              </div>
            )}
          </Popover>
        </div>
      </li>
    );
  };

  return (
    <aside className="sidebar-layout select-none glass-panel flex min-h-0 w-full flex-1 flex-col overflow-hidden md:w-[240px] md:flex-none lg:w-[260px]">
      <header className="sidebar-header flex min-h-[60px] shrink-0 items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => navigate("/")}
          title={brandLabel}
          aria-label={brandLabel}
          aria-current={
            pathname === "/" || (!mobile && pathname === "/launchpad")
              ? "page"
              : undefined
          }
          className="sidebar-brand flex min-w-0 flex-1 items-center gap-2 rounded-control text-left"
        >
          <img
            src={logoSrc}
            alt=""
            className="h-[34px] w-[34px] shrink-0 object-contain"
          />
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold leading-[20px] text-[var(--label-primary)]">
              {t("navigation.brand")}
            </span>
            <span className="block text-[10px] leading-[14px] text-[var(--label-secondary)]">
              {t(
                connectionState === "connected"
                  ? "sidebar.hubConnected"
                  : connectionState === "connecting"
                    ? "sidebar.hubConnecting"
                    : "sidebar.hubDisconnected",
              )}
            </span>
          </span>
        </button>
        <nav
          className="sidebar-navigation flex shrink-0 items-center gap-1"
          aria-label={t("navigation.main")}
        >
          {mobile && (
            <Button
              type="button"
              size="compact"
              className="gap-1.5"
              onClick={() => navigate("/launchpad")}
            >
              <LayoutGrid size={16} aria-hidden="true" />
              {t("navigation.launchpad")}
            </Button>
          )}
          <Button
            size="icon"
            type="button"
            disabled={launching}
            onClick={onNewInstance}
            title={t("sidebar.newInstance")}
            aria-label={t("sidebar.newInstance")}
            className="navigation-create"
          >
            <Plus size={18} aria-hidden="true" />
          </Button>
          <button
            type="button"
            onClick={() => navigate("/settings")}
            title={t("sidebar.settings")}
            aria-label={t("sidebar.settings")}
            aria-current={pathname === "/settings" ? "page" : undefined}
            className="navigation-item"
          >
            <SettingsIcon size={18} aria-hidden="true" />
          </button>
        </nav>
      </header>

      <section
        className="instance-list flex min-h-0 min-w-0 flex-1 flex-col"
        aria-label={t("navigation.instances")}
      >
        <div
          ref={instanceListRef}
          className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-1 scrollbar-auto"
        >
          {instances.length === 0 ? (
            <div className="px-4 py-12 text-center text-[13px] leading-[20px] text-[var(--label-secondary)]">
              <Server
                size={24}
                className="mx-auto mb-3 opacity-60"
                aria-hidden="true"
              />
              {t("sidebar.noInstances")}
            </div>
          ) : (
            <LazyMotion features={domAnimation}>
              {workspaceGroups.map((group) => {
                const collapsed = !!collapsedWorkspaces[group.groupKey];
                return (
                  <section
                    key={group.groupKey}
                    className="mb-3"
                    data-workspace-group={group.groupKey}
                    aria-label={group.displayName}
                  >
                    <div className="sidebar-edge-header flex items-center gap-1">
                      <PressButton
                        aria-expanded={!collapsed}
                        aria-controls={`${sidebarId}-ws-${encodeURIComponent(group.groupKey)}`}
                        aria-label={t("sidebar.toggleWorkspace", {
                          name: group.displayName,
                        })}
                        title={
                          group.edgeTag
                            ? `${group.displayName} @${group.edgeTag}\n${group.primaryCwd}`
                            : group.primaryCwd
                        }
                        onAction={() => toggleWorkspace(group.groupKey)}
                        className="sidebar-edge-toggle flex min-w-0 flex-1 items-center gap-1.5 rounded-control px-2 py-1.5 text-left text-[11px] leading-[16px] text-[var(--label-secondary)]"
                      >
                        <ChevronRight
                          size={12}
                          className="sidebar-group-chevron shrink-0"
                          aria-hidden="true"
                        />
                        {group.isGit ? (
                          <FolderGit2
                            size={12}
                            className="shrink-0 opacity-80"
                            aria-hidden="true"
                          />
                        ) : (
                          <Folder
                            size={12}
                            className="shrink-0 opacity-80"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate font-medium text-[var(--label-primary)]">
                          {group.displayName}
                        </span>
                        {group.edgeTag && (
                          <span className="shrink-0 truncate max-w-[68px] text-[10px] text-[var(--label-tertiary)]">
                            @{group.edgeTag}
                          </span>
                        )}
                        <span className="shrink-0 tabular-nums">
                          ({group.instances.length})
                        </span>
                      </PressButton>
                      {(!mobile || pathname === "/") && (
                        <WorkspaceLaunchButton group={group} />
                      )}
                    </div>
                    <Collapsible
                      id={`${sidebarId}-ws-${encodeURIComponent(group.groupKey)}`}
                      expanded={!collapsed}
                    >
                      <ul className="space-y-1">
                        {group.instances.map(renderInstanceRow)}
                      </ul>
                    </Collapsible>
                  </section>
                );
              })}
            </LazyMotion>
          )}
        </div>
      </section>
    </aside>
  );
}
