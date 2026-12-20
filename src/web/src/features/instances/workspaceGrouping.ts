// 工作区归组与同名消歧纯函数

import type { InstanceInfo, WorkspaceRecord } from "@protocol/types";
import { normalizeCwd } from "@protocol/workspace";

export function getWorkspaceGroupKey(
  edgeId: string,
  cwd: string,
  gitRepoId?: string | null,
): string {
  if (gitRepoId) {
    return `${edgeId}:git:${gitRepoId}`;
  }
  return `${edgeId}:dir:${normalizeCwd(cwd)}`;
}

/** 仅缩写 home 下的子目录，home 自身保留完整路径 */
export function abbreviateHome(fullPath: string, homedir?: string): string {
  const normalized = normalizeCwd(fullPath);
  if (!homedir) return normalized;
  const home = normalizeCwd(homedir);
  if (normalized === home) return normalized;
  return normalized.startsWith(home === "/" ? "/" : `${home}/`)
    ? `~/${normalized.slice(home.length).replace(/^\/+/, "")}`
    : normalized;
}

function getBaseWorkspaceName(
  cwd: string,
  gitRepoName?: string | null,
): string {
  if (gitRepoName) return gitRepoName;
  const normalized = normalizeCwd(cwd);
  const parts = normalized.split("/").filter(Boolean);
  return parts.pop() || normalized;
}

/** 判断分支字符串是否为 detached HEAD 状态 */
export function isDetachedBranch(branch?: string | null): boolean {
  if (!branch) return false;
  return (
    branch === "HEAD" || branch === "detached" || branch.startsWith("HEAD@")
  );
}

function formatWorkspaceEntryName(
  cwd: string,
  gitRepoName?: string | null,
): string {
  const leaf = getBaseWorkspaceName(cwd);
  if (gitRepoName && leaf !== gitRepoName) {
    return `${gitRepoName} · ${leaf}`;
  }
  return gitRepoName || leaf;
}

interface FormattedWorkspaceEntry extends WorkspaceLabel {
  record: WorkspaceRecord;
}

/**
 * 为单条工作区记录（如最近使用列表、新建弹窗快捷项）统一计算展示名与消歧信息：
 * - 可传入 peers（如已置顶列表）共同参与同名检测，避免跨区块重名；
 * - 同 Edge 下重名时使用 `parent/leaf` 区分；
 * - 跨 Edge 下重名时附带 `edgeTag`。
 */
export function formatWorkspaceEntries(
  records: WorkspaceRecord[],
  peers: WorkspaceRecord[] = [],
): FormattedWorkspaceEntry[] {
  // Hub 按 (edgeId, cwd) 唯一存储，置顶与最近使用互斥；消歧不改变顺序
  return resolveWorkspaceLabels(
    [...records, ...peers].map((record) => ({
      edgeId: record.edgeId,
      primaryCwd: normalizeCwd(record.cwd),
      baseName: formatWorkspaceEntryName(record.cwd, record.gitRepoName),
      record,
    })),
  )
    .slice(0, records.length)
    .map(({ record, displayName, edgeTag }) => ({
      record,
      displayName,
      edgeTag,
    }));
}

function getParentSegment(cwd: string): string {
  const parts = normalizeCwd(cwd).split("/").filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  }
  return normalizeCwd(cwd);
}

interface DisambiguatableGroup {
  edgeId: string;
  primaryCwd: string;
  baseName: string;
}

/**
 * 为存在重名的工作区分组生成消歧名称与 Edge 副标：
 * - 平时不冗余展示父路径；
 * - 同 Edge 下同名时使用 `parent/name`；
 * - 跨 Edge 同名时返回 `edgeTag`（edgeId）。
 */
function resolveWorkspaceLabels<T extends DisambiguatableGroup>(
  groups: T[],
): Array<T & WorkspaceLabel> {
  const byBaseName = new Map<string, T[]>();
  for (const g of groups) {
    const list = byBaseName.get(g.baseName);
    if (list) list.push(g);
    else byBaseName.set(g.baseName, [g]);
  }

  return groups.map((g) => {
    const peers = byBaseName.get(g.baseName);
    if (!peers || peers.length === 1) {
      return { ...g, displayName: g.baseName };
    }
    const sameEdgePeers = peers.filter((p) => p.edgeId === g.edgeId);
    const hasCrossEdge = peers.some((p) => p.edgeId !== g.edgeId);
    const displayName =
      sameEdgePeers.length > 1 ? getParentSegment(g.primaryCwd) : g.baseName;
    return {
      ...g,
      displayName,
      edgeTag: hasCrossEdge ? g.edgeId : undefined,
    };
  });
}

interface WorkspaceGroup extends DisambiguatableGroup {
  groupKey: string;
  gitRepoId: string | null;
  isGit: boolean;
}

interface WorkspaceLabel {
  displayName: string;
  edgeTag?: string;
}

type InstanceGroup = WorkspaceGroup & { instances: InstanceInfo[] };
export type InstanceWorkspaceGroup = InstanceGroup & WorkspaceLabel;

export function groupInstancesByWorkspace(
  instances: InstanceInfo[],
): InstanceWorkspaceGroup[] {
  const map = new Map<string, InstanceGroup>();

  for (const inst of instances) {
    const groupKey = getWorkspaceGroupKey(
      inst.edgeId,
      inst.cwd,
      inst.gitRepoId,
    );
    const existing = map.get(groupKey);
    if (existing) {
      existing.instances.push(inst);
      // 优先选择主工作区（非独立 worktree）作为组代表路径
      if (!inst.gitWorktree && existing.instances[0]?.gitWorktree) {
        existing.primaryCwd = normalizeCwd(inst.cwd);
      }
    } else {
      map.set(groupKey, {
        groupKey,
        edgeId: inst.edgeId,
        primaryCwd: normalizeCwd(inst.cwd),
        baseName: getBaseWorkspaceName(inst.cwd, inst.gitRepoName),
        gitRepoId: inst.gitRepoId ?? null,
        isGit: Boolean(inst.gitRepoId || inst.gitBranch || inst.gitWorktree),
        instances: [inst],
      });
    }
  }

  for (const group of map.values()) {
    group.instances.sort((a, b) => a.pid - b.pid || a.id.localeCompare(b.id));
  }

  const resolved = resolveWorkspaceLabels(Array.from(map.values()));
  return resolved.sort(
    (a, b) =>
      a.displayName.localeCompare(b.displayName) ||
      a.edgeId.localeCompare(b.edgeId),
  );
}

type PinnedGroup = WorkspaceGroup & { pinnedRecords: WorkspaceRecord[] };
export type PinnedWorkspaceGroup = PinnedGroup & WorkspaceLabel;

export function groupPinnedWorkspaces(
  pinned: WorkspaceRecord[],
): PinnedWorkspaceGroup[] {
  const map = new Map<string, PinnedGroup>();

  for (const rec of pinned) {
    const groupKey = getWorkspaceGroupKey(rec.edgeId, rec.cwd, rec.gitRepoId);
    const existing = map.get(groupKey);
    if (existing) {
      existing.pinnedRecords.push(rec);
    } else {
      map.set(groupKey, {
        groupKey,
        edgeId: rec.edgeId,
        primaryCwd: normalizeCwd(rec.cwd),
        baseName: getBaseWorkspaceName(rec.cwd, rec.gitRepoName),
        gitRepoId: rec.gitRepoId,
        isGit: Boolean(rec.gitRepoId),
        pinnedRecords: [rec],
      });
    }
  }

  return resolveWorkspaceLabels(Array.from(map.values()));
}
