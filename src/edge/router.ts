// Edge 消息路由：处理来自 pi extension 和 Hub 的消息
//
// 两个方向：
// - pi → Edge（本地 WS）：注册、心跳、事件、状态、历史、quit
// - Hub → Edge（上游 WS）：本机查询与指令转发

import type { ServerWebSocket } from "bun";
import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import {
  DIRECTORY_UNAVAILABLE,
  INVALID_WORKTREE_PATH,
} from "../protocol/types";
import type { EdgeWsData } from "./registry";
import type {
  GitWorktreesErrorCode,
  ExtensionToEdgeMessage,
  HubToEdgeMessage,
  EdgeToExtensionMessage,
  InstanceId,
} from "../protocol/types";
import { edgeRegistry } from "./registry";
import { resolveSpawn, spawnInstance, validateCwd } from "./spawner";
import { browsePath } from "./browser";
import { listGitWorktrees } from "../utils/git";
import * as log from "./logger";
import type { UpstreamClient } from "./upstream";
import type { SessionList } from "./sessions/list";

/** 处理 pi extension 发来的消息 */
export function handleExtensionMessage(
  ws: ServerWebSocket<EdgeWsData>,
  raw: string,
  upstream: UpstreamClient,
): void {
  let msg: ExtensionToEdgeMessage;
  try {
    msg = JSON.parse(raw);
  } catch {
    log.warn("Invalid JSON from extension");
    return;
  }

  switch (msg.type) {
    case "register": {
      const instanceId = edgeRegistry.register(ws, msg.payload);
      // 回复 pi 注册确认
      ws.send(
        JSON.stringify({ type: "registered", payload: { id: instanceId } }),
      );
      // 若携带 spawnToken，唤醒本地 spawn 等待
      if (msg.payload.spawnToken) {
        resolveSpawn(msg.payload.spawnToken, instanceId);
      }
      // 上报给 Hub（通过 registry 的 onChange 回调处理）
      break;
    }
    case "ping": {
      const id = edgeRegistry.findInstanceByWs(ws);
      if (id) {
        edgeRegistry.heartbeat(id);
        ws.send(JSON.stringify({ type: "pong" }));
      }
      break;
    }
    case "event": {
      const id = edgeRegistry.findInstanceByWs(ws);
      if (!id) return;
      // 转发给 Hub
      upstream.send({
        type: "instance_event",
        payload: {
          instanceId: id,
          event: msg.payload.event,
          data: msg.payload.data,
          timestamp: msg.payload.timestamp,
        },
      });
      break;
    }
    case "state": {
      const id = edgeRegistry.findInstanceByWs(ws);
      if (!id) return;
      edgeRegistry.updateState(id, msg.payload);
      // 只转发本次变化，保留未上报的字段
      upstream.send({
        type: "instance_state",
        payload: {
          instanceId: id,
          ...msg.payload,
        },
      });
      break;
    }
    case "history": {
      const id = edgeRegistry.findInstanceByWs(ws);
      if (!id) return;
      upstream.send({
        type: "instance_history",
        payload: {
          instanceId: id,
          ...msg.payload,
        },
      });
      break;
    }
    case "error": {
      const id = edgeRegistry.findInstanceByWs(ws);
      if (!id) return;
      upstream.send({
        type: "instance_error",
        payload: {
          instanceId: id,
          message: msg.payload.message,
          action: msg.payload.action,
        },
      });
      break;
    }
    case "quit": {
      const id = edgeRegistry.findInstanceByWs(ws);
      if (id) {
        edgeRegistry.unregister(id);
        // unregister 通过 onChange 回调通知 upstream
      }
      break;
    }
  }
}

/** 处理 Hub 下发的消息 */
export function handleUpstreamMessage(
  msg: HubToEdgeMessage,
  upstream: UpstreamClient,
  sessionList: SessionList,
): void {
  switch (msg.type) {
    case "edge_registered": {
      log.info(`Registered with Hub as edge: ${msg.payload.edgeId}`);
      break;
    }
    case "pong": {
      // Hub 回复心跳，无需额外处理
      break;
    }
    case "prompt": {
      forwardToLocalInstance(msg.payload.instanceId, {
        type: "prompt",
        payload: {
          message: msg.payload.message,
          images: msg.payload.images,
        },
      });
      break;
    }
    case "steer": {
      forwardToLocalInstance(msg.payload.instanceId, {
        type: "steer",
        payload: { message: msg.payload.message },
      });
      break;
    }
    case "abort": {
      forwardToLocalInstance(msg.payload.instanceId, { type: "abort" });
      break;
    }
    case "set_model": {
      forwardToLocalInstance(msg.payload.instanceId, {
        type: "set_model",
        payload: { provider: msg.payload.provider, id: msg.payload.id },
      });
      break;
    }
    case "set_thinking_level": {
      forwardToLocalInstance(msg.payload.instanceId, {
        type: "set_thinking_level",
        payload: { level: msg.payload.level },
      });
      break;
    }
    case "compact": {
      forwardToLocalInstance(msg.payload.instanceId, {
        type: "compact",
        payload: msg.payload.customInstructions
          ? { customInstructions: msg.payload.customInstructions }
          : undefined,
      });
      break;
    }
    case "shutdown": {
      forwardToLocalInstance(msg.payload.instanceId, { type: "shutdown" });
      break;
    }
    case "get_history": {
      const { instanceId, ...payload } = msg.payload;
      const ws = edgeRegistry.getInstanceWs(instanceId);
      if (!ws) {
        upstream.send({
          type: "instance_history",
          payload: {
            instanceId,
            token: payload.token,
            error: "Instance is disconnected",
          },
        });
        break;
      }
      ws.send(JSON.stringify({ type: "get_history", payload }));
      break;
    }
    case "list_sessions": {
      const { instanceId, token, sessionId, ...params } = msg.payload;
      const instance = edgeRegistry.getInstance(instanceId);
      if (
        !instance ||
        (sessionId !== undefined && sessionId !== instance.sessionId)
      ) {
        upstream.send({
          type: "instance_session_list",
          payload: {
            instanceId,
            token,
            error: "Instance session is unavailable or has changed",
          },
        });
        break;
      }
      const sessionFile = instance.sessionFile;
      const currentSessionId = instance.sessionId;
      sessionList
        .query(sessionFile, params)
        .then((result) => {
          upstream.send({
            type: "instance_session_list",
            payload: {
              instanceId,
              token,
              result: {
                ...result,
                sessionId: currentSessionId,
                sessions: result.sessions.map((session) => ({
                  ...session,
                  isCurrent: session.path === sessionFile,
                })),
              },
            },
          });
        })
        .catch((error: unknown) => {
          log.warn(
            `Failed to query sessions for ${instanceId}: ${String(error)}`,
          );
          upstream.send({
            type: "instance_session_list",
            payload: {
              instanceId,
              token,
              error: error instanceof Error ? error.message : String(error),
            },
          });
        });
      break;
    }
    case "new_session": {
      forwardToLocalInstance(msg.payload.instanceId, {
        type: "new_session",
      });
      break;
    }
    case "switch_session": {
      forwardToLocalInstance(msg.payload.instanceId, {
        type: "switch_session",
        payload: { path: msg.payload.path },
      });
      break;
    }
    case "spawn": {
      // Hub 委托 Edge 在本机 spawn 实例
      handleSpawnRequest(msg.payload.cwd, msg.payload.token, upstream);
      break;
    }
    case "browse": {
      // Hub 委托 Edge 浏览本机目录
      handleBrowseRequest(msg.payload.path, msg.payload.token, upstream);
      break;
    }
    case "git_worktrees": {
      handleGitWorktreesRequest(msg.payload.path, msg.payload.token, upstream);
      break;
    }
  }
}

/** 转发消息到本地 pi 实例 */
function forwardToLocalInstance(
  instanceId: InstanceId,
  message: EdgeToExtensionMessage,
): void {
  const ws = edgeRegistry.getInstanceWs(instanceId);
  if (!ws) {
    log.warn(`Instance ${instanceId} not found locally, cannot forward`);
    return;
  }
  ws.send(JSON.stringify(message));
}

/** 处理 spawn 请求 */
async function handleSpawnRequest(
  cwd: string,
  token: string,
  upstream: UpstreamClient,
): Promise<void> {
  try {
    // 前置校验 cwd
    const invalid = validateCwd(cwd);
    if (invalid) {
      upstream.send({
        type: "spawn_result",
        payload: { token, error: invalid },
      });
      return;
    }
    const instanceId = await spawnInstance(cwd, token);
    upstream.send({
      type: "spawn_result",
      payload: { token, instanceId },
    });
  } catch (err) {
    const message = (err as Error).message;
    log.error(`Spawn failed: ${message}`);
    upstream.send({
      type: "spawn_result",
      payload: { token, error: message },
    });
  }
}

/** 处理目录浏览请求 */
async function handleBrowseRequest(
  path: string,
  token: string,
  upstream: UpstreamClient,
): Promise<void> {
  try {
    const result = await browsePath(path);
    upstream.send({
      type: "browse_result",
      payload: { token, ...result },
    });
  } catch (err) {
    const message = (err as Error).message;
    upstream.send({
      type: "browse_result",
      payload: { token, error: message },
    });
  }
}

/** 处理 Git Worktrees 探测请求 */
async function handleGitWorktreesRequest(
  path: string,
  token: string,
  upstream: UpstreamClient,
): Promise<void> {
  function fail(error: string, errorCode?: GitWorktreesErrorCode) {
    upstream.send({
      type: "git_worktrees_result",
      payload: { token, error, errorCode },
    });
  }

  try {
    if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0")) {
      return fail("Expected an absolute directory path", INVALID_WORKTREE_PATH);
    }
    // 只对目录级错误尝试其他入口，系统资源耗尽等异常交给 Hub 处理
    const info = await stat(path).catch((err: NodeJS.ErrnoException) => {
      if (
        err.code &&
        ["ENOENT", "ENOTDIR", "EACCES", "EPERM", "ELOOP"].includes(err.code)
      )
        return null;
      throw err;
    });
    if (!info?.isDirectory()) {
      return fail(`Directory unavailable: ${path}`, DIRECTORY_UNAVAILABLE);
    }
    const result = await listGitWorktrees(path);
    upstream.send({
      type: "git_worktrees_result",
      payload: { token, result },
    });
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}
