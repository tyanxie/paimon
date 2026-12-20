// Pi Extension 入口：连接 Edge、转发事件、接收指令

import { hostname } from "os";
import { initialGitDirectory, inspectGitDirectory } from "../../utils/git";
import type {
  ExtensionAPI,
  ExtensionContext,
  SessionShutdownEvent,
} from "@earendil-works/pi-coding-agent";
import { VERSION } from "@earendil-works/pi-coding-agent";
import { collectRuntimeInfo } from "./runtime_info";
import type { TextContent, ImageContent } from "@earendil-works/pi-ai";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { DEFAULTS } from "../../protocol/types";
import type {
  EdgeToExtensionMessage,
  ExtHistoryMessage,
  ExtStateMessage,
  ContextUsageInfo,
  InstanceStatus,
  ModelInfo,
  SettledOutcome,
  ThinkingLevel,
  RuntimeInfo,
} from "../../protocol/types";
import { HubClient } from "./client";
import { serializeEvent, FORWARDED_EVENTS } from "./serializer";
import * as sessionControlPatch from "./session_control_patch";
import { registerTaskTool } from "./task";

// Hub spawn 实例时注入的一次性 token（仅页面创建的实例有）。
// 注册时回传给 Hub，用于将 spawn 请求与注册成功的实例对应起来。
const SPAWN_TOKEN = process.env.PAIMON_SPAWN_TOKEN;

export default function (pi: ExtensionAPI) {
  // pi extension 连接本机 Edge（不再直连 Hub）
  const port = parseInt(
    process.env.PAIMON_EDGE_PORT || String(DEFAULTS.EDGE_PORT),
    10,
  );

  let registeredCwd: string | undefined;
  let git: ReturnType<typeof initialGitDirectory> | undefined;
  let gitTimer: ReturnType<typeof setTimeout> | undefined;
  let gitRevision = 0;
  // 保存最新状态，断线重连后恢复 Hub 中的实例状态
  let currentStatus: InstanceStatus = "idle";
  let latestRunOutcome: SettledOutcome = "completed";
  // 保存最新的 ctx 引用，用于响应 get_history
  let currentCtx: ExtensionContext | null = null;
  let runtimeInfo: RuntimeInfo | undefined;
  let runtimeTimer: ReturnType<typeof setInterval> | null = null;

  // 安装 session 控制 patch（截获 newSession/switchSession 函数引用）
  sessionControlPatch.install();

  const currentHostname = hostname();

  // 创建 Hub 客户端
  const client = new HubClient({
    port,
    onConnected() {
      sendRegistration();
      // settlement 事件不重放，仅恢复实例当前状态
      client.send({ type: "state", payload: { status: currentStatus } });
    },
    onMessage(msg: EdgeToExtensionMessage) {
      handleHubMessage(pi, msg, client, () => currentCtx);
    },
  });

  const sendState = (payload: ExtStateMessage["payload"]): void => {
    if (payload.status) currentStatus = payload.status;
    if (client.connected) client.send({ type: "state", payload });
  };

  const taskTracker = registerTaskTool(pi, () => {
    sendState({ tasks: taskTracker.getTasks() });
  });

  function refreshRuntimeInfo(notify = true): void {
    if (!currentCtx) return;
    const next = collectRuntimeInfo(
      pi,
      currentCtx.sessionManager.getSessionId(),
    );
    const changed = JSON.stringify(next) !== JSON.stringify(runtimeInfo);
    runtimeInfo = next;
    if (notify && changed) sendState({ runtimeInfo: next });
  }

  // 合并连续工具消息和最终结算的探测，旧目录或较早请求的结果不能覆盖新状态
  function refreshGit(cwd: string): void {
    clearTimeout(gitTimer);
    const revision = ++gitRevision;
    gitTimer = setTimeout(async () => {
      if (!client.connected) return;
      const next = await inspectGitDirectory(cwd);
      if (revision !== gitRevision || registeredCwd !== cwd) return;
      if (
        git?.gitBranch === next.gitBranch &&
        git.gitRepoId === next.gitRepoId &&
        git.gitWorktree === next.gitWorktree
      )
        return;
      git = next;
      sendState(next);
    }, 150);
  }

  function sendRegistration(): void {
    if (!client.connected) return;
    const ctx = currentCtx;
    refreshRuntimeInfo(false);
    const cwd = ctx?.cwd ?? process.cwd();
    const restored = cwd === registeredCwd;
    if (!restored) {
      clearTimeout(gitTimer);
      gitRevision++;
      git = initialGitDirectory(cwd);
      registeredCwd = cwd;
    } else {
      refreshGit(cwd);
    }
    client.send({
      type: "register",
      payload: {
        hostname: currentHostname,
        cwd,
        restored,
        model: ctx?.model
          ? {
              provider: ctx.model.provider,
              id: ctx.model.id,
              name: ctx.model.name,
            }
          : { provider: "unknown", id: "unknown" },
        sessionId: ctx?.sessionManager.getSessionId(),
        sessionName: ctx?.sessionManager.getSessionName(),
        sessionFile: ctx?.sessionManager.getSessionFile(),
        sessionCreatedAt: ctx?.sessionManager.getHeader()?.timestamp,
        pid: process.pid,
        piVersion: VERSION,
        runtimeInfo,
        availableModels: ctx ? getAvailableModels(ctx) : undefined,
        contextUsage: ctx ? getContextUsageInfo(ctx) : undefined,
        gitBranch: git?.gitBranch ?? undefined,
        gitRepoId: git?.gitRepoId ?? undefined,
        gitRepoName: git?.gitRepoName ?? undefined,
        gitWorktree: git?.gitWorktree ?? undefined,
        thinkingLevel: ctx?.model?.reasoning
          ? (pi.getThinkingLevel() as ThinkingLevel)
          : undefined,
        spawnToken: SPAWN_TOKEN,
        tasks: taskTracker.getTasks(),
      },
    });
  }

  // 启动连接
  client.connect();

  // 转发 pi 事件到 Hub
  for (const eventName of FORWARDED_EVENTS) {
    pi.on(eventName as any, async (event: any) => {
      if (!client.connected) return;
      // Copied from pi interactive-mode.js:
      // Normalize abort errorMessage before forwarding.
      // The TUI layer overwrites message.errorMessage after message_end fires,
      // but our handler runs before/concurrently, so we replicate the logic here.
      if (
        eventName === "message_end" &&
        event?.message?.stopReason === "aborted"
      ) {
        event = {
          ...event,
          message: {
            ...event.message,
            errorMessage: "Operation aborted",
          },
        };
      }
      client.send(serializeEvent(eventName, event));
    });
  }

  // 转发状态变更 + 更新注册信息（确保 model 正确）
  pi.on("agent_start", async (_event, ctx) => {
    currentCtx = ctx;
    latestRunOutcome = "completed";
    sendRegistration();
    sendState({ status: "streaming" });
  });

  // 模型切换时同步给 Hub
  pi.on("model_select", async (event, ctx) => {
    currentCtx = ctx;
    if (!client.connected) return;
    client.send({
      type: "state",
      payload: {
        model: {
          provider: event.model.provider,
          id: event.model.id,
          name: event.model.name,
        },
        contextUsage: getContextUsageInfo(ctx),
        // 新模型支持 reasoning → 报告当前 level；否则 null 清除
        thinkingLevel: event.model.reasoning
          ? (pi.getThinkingLevel() as ThinkingLevel)
          : null,
      },
    });
  });

  // 思考等级切换时同步给 Hub
  pi.on("thinking_level_select", async (event) => {
    if (!client.connected) return;
    client.send({
      type: "state",
      payload: { thinkingLevel: event.level as ThinkingLevel },
    });
  });

  // 工具执行后刷新分支，普通消息不重复启动 Git 进程
  pi.on("message_end", async (event, ctx) => {
    currentCtx = ctx;
    if (event.message.role === "assistant") {
      latestRunOutcome =
        event.message.stopReason === "error" ? "error" : "completed";
    }
    if (event.message.role === "toolResult") refreshGit(ctx.cwd);
    sendState({
      status: "streaming",
      contextUsage: getContextUsageInfo(ctx),
    });
  });

  // 仅有 agent_settled 能保证自动重试、压缩恢复和排队消息均已完成
  pi.on("agent_settled", async (event, ctx) => {
    currentCtx = ctx;
    refreshGit(ctx.cwd);
    sendState({
      status: "idle",
      settledOutcome: event.aborted ? "aborted" : latestRunOutcome,
      contextUsage: getContextUsageInfo(ctx),
    });
    // 完全空闲后执行 pending session 操作
    setTimeout(() => sessionControlPatch.flush(), 0);
  });

  // 压缩开始前更新实例状态
  pi.on("session_before_compact", async (event, ctx) => {
    currentCtx = ctx;
    client.send(
      serializeEvent("session_before_compact", { reason: event.reason }),
    );
    sendState({ status: "compacting" });
    // 手动压缩取消后不会触发 agent_settled，需要在此恢复状态
    if (event.reason === "manual") {
      event.signal.addEventListener(
        "abort",
        () => sendState({ status: "idle" }),
        { once: true },
      );
    }
  });

  // 压缩完成后更新上下文使用情况（tokens 会变为 null）
  // 手动压缩完成后恢复空闲；自动压缩仍属于当前 agent 运行。
  pi.on("session_compact", async (event, ctx) => {
    currentCtx = ctx;
    client.send(
      serializeEvent("session_compact", {
        compactionEntry: event.compactionEntry,
      }),
    );
    sendState({
      status: event.reason === "manual" ? "idle" : "streaming",
      contextUsage: getContextUsageInfo(ctx),
    });
  });

  // 压缩失败后也需要离开 compacting 状态
  pi.on("session_compact_failed", async (event, ctx) => {
    currentCtx = ctx;
    client.send(
      serializeEvent("session_compact_failed", {
        aborted: event.aborted,
        errorMessage: event.errorMessage,
      }),
    );
    if (event.reason !== "manual" && !event.aborted) {
      latestRunOutcome = "error";
    }
    sendState({
      status: event.reason === "manual" ? "idle" : "streaming",
      contextUsage: getContextUsageInfo(ctx),
    });
  });

  // 心跳
  const heartbeatInterval = setInterval(() => {
    if (client.connected) {
      client.send({ type: "ping" });
    }
  }, DEFAULTS.HEARTBEAT_INTERVAL);

  // session_start 时发送更精确的注册信息 + 更新 ctx
  pi.on("session_start", async (_event, ctx) => {
    currentCtx = ctx;
    runtimeInfo = undefined;
    sendRegistration();
    // Pi 在 session_start 后继续加载动态资源；短周期只推送实际变化的快照
    if (runtimeTimer) clearInterval(runtimeTimer);
    runtimeTimer = setInterval(() => refreshRuntimeInfo(), 1000);
  });

  pi.on("session_info_changed", (event, ctx) => {
    currentCtx = ctx;
    sendState({ sessionName: event.name ?? null });
  });

  // 清理
  pi.on("session_shutdown", async (event: SessionShutdownEvent) => {
    if (event.reason !== "quit") sendState({ runtimeInfo: null });
    sessionControlPatch.clear();
    if (runtimeTimer) clearInterval(runtimeTimer);
    runtimeTimer = null;
    currentCtx = null;
    runtimeInfo = undefined;
    clearTimeout(gitTimer);
    gitRevision++;
    clearInterval(heartbeatInterval);
    // 如果shutdown原因是进程退出，则主动通知hub进程退出
    if (client.connected && event.reason === "quit") {
      client.send({ type: "quit" });
    }
    client.disconnect();
  });
}

/** 处理 Hub 下发的指令 */
function handleHubMessage(
  pi: ExtensionAPI,
  msg: EdgeToExtensionMessage,
  client: HubClient,
  getCurrentCtx: () => ExtensionContext | null,
): void {
  switch (msg.type) {
    case "prompt": {
      // 如果附带图片，构造 content blocks
      if (msg.payload.images?.length) {
        const content: (TextContent | ImageContent)[] = [
          { type: "text", text: msg.payload.message },
          ...msg.payload.images.map((img) => ({
            type: "image" as const,
            data: img.data,
            mimeType: img.mimeType,
          })),
        ];
        pi.sendUserMessage(content);
      } else {
        pi.sendUserMessage(msg.payload.message);
      }
      break;
    }
    case "steer":
      pi.sendUserMessage(msg.payload.message, { deliverAs: "steer" });
      break;
    case "abort": {
      // Pi 1.1 的 ctx.abort() 会统一终止 agent、重试和 compaction
      const ctx = getCurrentCtx();
      ctx?.abort();
      break;
    }
    case "set_model": {
      const ctx = getCurrentCtx();
      if (ctx?.modelRegistry) {
        const model = ctx.modelRegistry.find(
          msg.payload.provider,
          msg.payload.id,
        );
        if (model) {
          pi.setModel(model).then((ok) => {
            if (ok) {
              ctx.ui?.notify(`Model: ${model.id}`, "info");
            }
          });
        }
      }
      break;
    }
    case "set_thinking_level": {
      pi.setThinkingLevel(msg.payload.level as any);
      break;
    }
    case "get_history": {
      const ctx = getCurrentCtx();
      if (ctx?.sessionManager) {
        try {
          const sessionId = ctx.sessionManager.getSessionId();
          if (
            msg.payload.sessionId !== undefined &&
            msg.payload.sessionId !== sessionId
          ) {
            throw new Error("Instance session has changed");
          }
          const allEntries = ctx.sessionManager.getBranch();
          const offset = msg.payload.offset ?? 0;
          const limit = msg.payload.limit ?? 50;

          // 按 turn 分组：每个 role=user 的 message 开始一个新 turn
          const turns: unknown[][] = [];
          let currentTurn: unknown[] = [];
          for (const entry of allEntries) {
            const e = entry as { type?: string; message?: { role?: string } };
            if (
              e.type === "message" &&
              e.message?.role === "user" &&
              currentTurn.length > 0
            ) {
              turns.push(currentTurn);
              currentTurn = [];
            }
            currentTurn.push(entry);
          }
          if (currentTurn.length > 0) turns.push(currentTurn);

          // 从末尾往前取：跳过 offset 个 entries，取 limit 个 entries（turn 对齐）
          // 先将 turns 展平计算每个 turn 的 entry 数量
          let skipped = 0;
          let endTurnIdx = turns.length;
          // 从末尾跳过 offset 个 entries
          while (endTurnIdx > 0 && skipped < offset) {
            endTurnIdx--;
            skipped += turns[endTurnIdx].length;
          }

          // 从 endTurnIdx 往前取 limit 个 entries
          let collected = 0;
          let startTurnIdx = endTurnIdx;
          while (startTurnIdx > 0 && collected < limit) {
            startTurnIdx--;
            collected += turns[startTurnIdx].length;
          }

          const sliced = turns.slice(startTurnIdx, endTurnIdx).flat();
          const hasMore = startTurnIdx > 0;

          const response: ExtHistoryMessage = {
            type: "history",
            payload: {
              token: msg.payload.token,
              result: { entries: sliced, hasMore, sessionId },
            },
          };
          client.send(response);
        } catch (error) {
          client.send({
            type: "history",
            payload: {
              token: msg.payload.token,
              error: error instanceof Error ? error.message : String(error),
            },
          });
        }
      } else {
        client.send({
          type: "history",
          payload: {
            token: msg.payload.token,
            error: "Session context is unavailable",
          },
        });
      }
      break;
    }
    case "pong":
    case "registered":
      break;
    case "shutdown": {
      // Hub 下发退出指令，优雅关闭 pi 进程
      const ctx = getCurrentCtx();
      if (ctx) {
        ctx.shutdown();
        // RPC 模式下 ctx.shutdown() 仅设置退出标志，需等下一条 stdin 命令才生效，
        // 而 paimon 全程走 WS、不会再有 stdin，故额外发 SIGTERM 触发优雅退出。
        // TUI 模式下 ctx.shutdown() 自行优雅退出，再发 SIGTERM 反而会竞争导致硬杀。
        // 仅在 idle 时发送：streaming 中发 SIGTERM 会硬打断当前回答。
        if (ctx.mode === "rpc" && ctx.isIdle?.()) {
          process.kill(process.pid, "SIGTERM");
        }
      }
      break;
    }
    case "new_session":
      sessionControlPatch.scheduleNew();
      break;
    case "switch_session":
      sessionControlPatch.scheduleSwitch(msg.payload.path);
      break;
    case "compact": {
      const ctx = getCurrentCtx();
      if (ctx && ctx.isIdle()) {
        ctx.compact({
          customInstructions: msg.payload?.customInstructions,
          onError: (error: Error) => {
            if (client.connected) {
              client.send({
                type: "error",
                payload: { message: error.message, action: "compact" },
              });
            }
          },
        });
      }
      break;
    }
  }
}

/** 从 ctx 获取上下文使用信息 */
function getContextUsageInfo(ctx: any): ContextUsageInfo | undefined {
  const usage = ctx.getContextUsage?.();
  if (!usage) return undefined;
  return {
    tokens: usage.tokens,
    contextWindow: usage.contextWindow,
    percent: usage.percent,
  };
}

/** 获取可用模型列表 */
function getAvailableModels(ctx: any): ModelInfo[] {
  try {
    const models = ctx.modelRegistry?.getAvailable?.() ?? [];
    return models.map((m: any) => ({
      provider: m.provider,
      id: m.id,
      name: m.name,
      availableThinkingLevels: m.reasoning
        ? (getSupportedThinkingLevels(m) as ThinkingLevel[])
        : undefined,
    }));
  } catch {
    return [];
  }
}
