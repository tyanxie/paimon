import { useCallback, useEffect, useRef } from "react";
import { normalizeCwd } from "@protocol/workspace";
import { getRepoCacheKey, useWorkspaces } from "../../stores/useWorkspaces";
import type {
  InstanceWorkspaceGroup,
  PinnedWorkspaceGroup,
} from "./workspaceGrouping";

/** 同一台机器上同一仓库的启动台和实例列表共用探测结果 */
export function useWorktrees(
  group: InstanceWorkspaceGroup | PinnedWorkspaceGroup,
  enabled = true,
) {
  const { edgeId, primaryCwd, gitRepoId, isGit } = group;
  const failedPaths = useRef<Set<string> | null>(null);
  const key = getRepoCacheKey(edgeId, gitRepoId || primaryCwd);
  const list = useWorkspaces((s) => s.worktreesByRepo[key]);
  const refreshId = useWorkspaces((s) => s.refreshId);
  const fetchWorktrees = useWorkspaces((s) => s.fetchWorktrees);
  const refresh = useCallback(() => {
    if (isGit && enabled) void fetchWorktrees(edgeId, primaryCwd, gitRepoId);
  }, [isGit, enabled, edgeId, primaryCwd, gitRepoId, fetchWorktrees]);
  useEffect(refresh, [refresh, refreshId]);
  // 探测失败后只在出现新目录时重试，同目录增减实例不触发 Git 查询
  useEffect(() => {
    if (!isGit || !enabled || !list || list.loading || list.items.length) {
      failedPaths.current = null;
      return;
    }
    const entries =
      "pinnedRecords" in group ? group.pinnedRecords : group.instances;
    const paths = new Set(entries.map((entry) => normalizeCwd(entry.cwd)));
    const previous = failedPaths.current;
    failedPaths.current = paths;
    if (previous && [...paths].some((path) => !previous.has(path))) refresh();
  }, [group, list, enabled, isGit, refresh]);
  return {
    worktrees: isGit ? (list?.items ?? []) : [],
    probing: isGit && enabled && (!list || list.loading),
    refresh,
  };
}
