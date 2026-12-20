// 工作区列表由 Hub 推送，Git Worktree 只在浏览器内缓存
import { create } from "zustand";
import type {
  GitWorktreeItem,
  HubWorkspacesUpdatedMessage,
  InstanceId,
  WorkspaceRecord,
} from "@protocol/types";
import { DIRECTORY_UNAVAILABLE } from "@protocol/types";
import { normalizeCwd } from "@protocol/workspace";
import { showToast } from "../components/ui/Toast";
import i18n from "../i18n";
import { useInstances } from "./useInstances";
import { authFetch } from "../utils/authFetch";
import { isRecord } from "../utils/typeGuards";
import type { InstanceCreationEdge } from "../features/instances/types";
import { isInstanceCreationEdgesResponse } from "../features/instances/instanceData";

type WorkspaceSnapshot = HubWorkspacesUpdatedMessage["payload"];
type WorkspaceAction = (edgeId: string, cwd: string) => Promise<void>;
interface WorktreeList {
  items: GitWorktreeItem[];
  loading: boolean;
}

interface WorkspacesState extends WorkspaceSnapshot {
  // undefined 等待首次快照，null 表示 HTTP 补取失败，空数组表示没有在线机器
  edges: InstanceCreationEdge[] | null | undefined;
  worktreesByRepo: Record<string, WorktreeList>;
  refreshId: number;
  refresh: () => void;
  applySnapshot: (data: unknown) => void;
  fetchSnapshot: () => Promise<void>;
  applyEdges: (data: unknown) => void;
  fetchWorktrees: (
    edgeId: string,
    cwd: string,
    repoId: string | null,
  ) => Promise<void>;
  pinWorkspace: WorkspaceAction;
  unpinWorkspace: WorkspaceAction;
  removeRecent: WorkspaceAction;
  launchingTarget: string | null;
  launchInstance: (
    edgeId: string,
    cwd: string,
  ) => Promise<{ instanceId: InstanceId } | { error: string } | null>;
}

const LAST_TARGET_KEY = "paimon:lastCreateTarget";

export function readLastCreateTarget(): { edgeId: string; cwd: string } | null {
  try {
    const raw = localStorage.getItem(LAST_TARGET_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      isRecord(parsed) &&
      typeof parsed.edgeId === "string" &&
      typeof parsed.cwd === "string"
    ) {
      return { edgeId: parsed.edgeId, cwd: parsed.cwd };
    }
  } catch {
    return null;
  }
  return null;
}

function saveLastCreateTarget(edgeId: string, cwd: string): void {
  try {
    localStorage.setItem(LAST_TARGET_KEY, JSON.stringify({ edgeId, cwd }));
  } catch {
    // 本地存储不可用不影响已创建的实例
  }
}

function isWorkspaceRecord(value: unknown): value is WorkspaceRecord {
  return (
    isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.edgeId === "string" &&
    typeof value.cwd === "string" &&
    typeof value.pinned === "boolean" &&
    (value.gitRepoId === null || typeof value.gitRepoId === "string") &&
    (value.gitRepoName === null || typeof value.gitRepoName === "string") &&
    (value.pinnedAt === null || typeof value.pinnedAt === "number") &&
    typeof value.lastUsedAt === "number"
  );
}

function isSnapshot(data: unknown): data is WorkspaceSnapshot {
  return (
    isRecord(data) &&
    Array.isArray(data.pinned) &&
    data.pinned.every(isWorkspaceRecord) &&
    Array.isArray(data.recent) &&
    data.recent.every(isWorkspaceRecord)
  );
}

function isWorktree(item: unknown): item is GitWorktreeItem {
  return (
    isRecord(item) &&
    typeof item.path === "string" &&
    typeof item.name === "string" &&
    (typeof item.branch === "string" || item.branch === null) &&
    typeof item.isMain === "boolean"
  );
}

export function getRepoCacheKey(edgeId: string, repoId: string): string {
  return `${edgeId}::${repoId}`;
}

async function probeWorktrees(
  edgeId: string,
  cwd: string,
  repoId: string | null,
) {
  const res = await authFetch(
    `/api/edges/${encodeURIComponent(edgeId)}/git-worktrees?path=${encodeURIComponent(cwd)}`,
    { signal: AbortSignal.timeout(10000) },
  );
  // 只有目录本身不可用才换入口，代理或接口返回的普通 404 仍按请求失败处理
  if (res.status === 404) {
    const error: unknown = await res.json();
    if (isRecord(error) && error.code === DIRECTORY_UNAVAILABLE) return null;
  }
  if (!res.ok) throw new Error(`Worktree query failed: ${res.status}`);
  const data: unknown = await res.json();
  if (
    isRecord(data) &&
    (!repoId || data.repoId === repoId) &&
    Array.isArray(data.worktrees) &&
    data.worktrees.length > 0 &&
    data.worktrees.every(isWorktree)
  )
    return data.worktrees;
  return null;
}

export const useWorkspaces = create<WorkspacesState>((set, get) => {
  const pendingProbes = new Map<string, Set<string>>();
  function addFallbackPaths(
    paths: Set<string>,
    edgeId: string,
    repoId: string,
  ) {
    for (const entry of [
      ...useInstances.getState().instances,
      ...get().pinned,
    ]) {
      if (entry.edgeId === edgeId && entry.gitRepoId === repoId)
        paths.add(normalizeCwd(entry.cwd));
    }
  }

  async function fetchEdges() {
    const before = get().edges;
    let edges: InstanceCreationEdge[] | null = null;
    try {
      const res = await authFetch("/api/edges", {
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const data: unknown = await res.json();
        if (isInstanceCreationEdgesResponse(data)) edges = data.edges;
      }
    } finally {
      // 补取期间如果 WS 已恢复，保留推送的快照
      if (get().edges === before) set({ edges });
    }
  }

  // 操作响应和 WS 广播均含全量快照。请求期间收到过广播时，以广播为准
  let broadcastVersion = 0;
  async function readSnapshot(res: Response, version: number) {
    if (!res.ok) return false;
    const data: unknown = await res.json();
    if (!isSnapshot(data)) return false;
    if (version === broadcastVersion)
      set({ pinned: data.pinned, recent: data.recent });
    return true;
  }

  function workspaceAction(
    action: "pin" | "unpin" | "recent/remove",
  ): WorkspaceAction {
    return async (edgeId, cwd) => {
      const version = broadcastVersion;
      try {
        const res = await authFetch(`/api/workspaces/${action}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ edgeId, cwd: normalizeCwd(cwd) }),
          signal: AbortSignal.timeout(10000),
        });
        if (await readSnapshot(res, version)) return;
      } catch {
        // 统一在操作入口提示请求失败
      }
      showToast(i18n.t("home.workspaceUpdateFailed"), "error");
    };
  }

  return {
    pinned: [],
    recent: [],
    edges: undefined,
    worktreesByRepo: {},
    refreshId: 0,
    refresh: () => set((s) => ({ refreshId: s.refreshId + 1 })),
    applySnapshot: (data) => {
      if (!isSnapshot(data)) return;
      broadcastVersion++;
      set({ pinned: data.pinned, recent: data.recent });
    },
    fetchSnapshot: async () => {
      const version = broadcastVersion;
      await Promise.allSettled([
        fetchEdges(),
        authFetch("/api/workspaces", {
          signal: AbortSignal.timeout(10_000),
        }).then((res) => readSnapshot(res, version)),
      ]);
    },
    applyEdges: (data) => {
      if (isInstanceCreationEdgesResponse(data)) set({ edges: data.edges });
    },
    fetchWorktrees: async (edgeId, cwd, repoId) => {
      const path = normalizeCwd(cwd);
      const key = getRepoCacheKey(edgeId, repoId || path);
      const pending = pendingProbes.get(key);
      if (pending) {
        // 共享请求时保留其他入口，当前目录失效后仍可继续探测
        pending.add(path);
        return;
      }
      const current = get().worktreesByRepo[key];
      const first = current?.items.find((item) => item.isMain)?.path ?? path;
      const candidates = new Set([path]);
      pendingProbes.set(key, candidates);
      const update = (list: WorktreeList) =>
        set((s) => ({
          worktreesByRepo: { ...s.worktreesByRepo, [key]: list },
        }));
      let items = current?.items ?? [];
      update({ items, loading: true });
      try {
        let result = await probeWorktrees(edgeId, first, repoId);
        if (!result && repoId) {
          addFallbackPaths(candidates, edgeId, repoId);
          for (const candidate of candidates) {
            if (candidate === first) continue;
            result = await probeWorktrees(edgeId, candidate, repoId);
            if (result) break;
          }
        }
        if (result) items = result;
      } catch {
        // 网络或 Edge 不可用时保留上次成功的快照，不逐个重试目录
      } finally {
        pendingProbes.delete(key);
        update({ items, loading: false });
      }
    },
    pinWorkspace: workspaceAction("pin"),
    unpinWorkspace: workspaceAction("unpin"),
    removeRecent: workspaceAction("recent/remove"),
    launchingTarget: null,
    launchInstance: async (edgeId, cwd) => {
      if (get().launchingTarget) return null;
      const normalized = normalizeCwd(cwd);
      set({ launchingTarget: `${edgeId}::${normalized}` });
      try {
        const res = await authFetch("/api/instances", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ edgeId, cwd: normalized }),
          signal: AbortSignal.timeout(20_000),
        });
        const data: unknown = await res.json();
        const instanceId =
          isRecord(data) && typeof data.instanceId === "string"
            ? data.instanceId
            : undefined;
        if (!res.ok || !instanceId) {
          return {
            error:
              (isRecord(data) && typeof data.error === "string"
                ? data.error
                : "") ||
              i18n.t("newInstance.requestFailed", { status: res.status }),
          };
        }
        saveLastCreateTarget(edgeId, normalized);
        return { instanceId };
      } catch (err) {
        return {
          error:
            err instanceof Error && err.name === "TimeoutError"
              ? i18n.t("newInstance.requestTimeout")
              : i18n.t("newInstance.networkError"),
        };
      } finally {
        set({ launchingTarget: null });
      }
    },
  };
});
