import { normalizeCwd } from "@protocol/workspace";
import { ChevronDown, GitFork } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useWorktrees } from "../instances/useWorktrees";
import type { PinnedWorkspaceGroup } from "../instances/workspaceGrouping";
import { WorkspaceRow } from "./WorkspaceRow";

interface PinnedWorkspaceCardProps {
  group: PinnedWorkspaceGroup;
  online: boolean;
  homedir?: string;
}

export function PinnedWorkspaceCard({
  group,
  online,
  homedir,
}: PinnedWorkspaceCardProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const { worktrees, refresh } = useWorktrees(group, online);
  const { edgeId, primaryCwd, pinnedRecords, isGit, displayName, edgeTag } =
    group;
  const targets = { edgeId, online, homedir };
  const byPath = new Map(worktrees.map((wt) => [normalizeCwd(wt.path), wt]));
  const pinnedPaths = new Set(
    pinnedRecords.map((item) => normalizeCwd(item.cwd)),
  );
  const others = worktrees
    .filter((wt) => !pinnedPaths.has(normalizeCwd(wt.path)))
    .sort(
      (a, b) =>
        Number(b.isMain) - Number(a.isMain) || a.name.localeCompare(b.name),
    );
  const primary = byPath.get(primaryCwd);
  const leaf = primaryCwd.split("/").pop() || primaryCwd;
  const linked =
    isGit &&
    (primary ? !primary.isMain : leaf !== pinnedRecords[0].gitRepoName);
  const title = linked
    ? `${displayName} · ${primary?.name || leaf}`
    : displayName;
  const toggleLabel = t("home.toggleWorktrees", { count: others.length });

  return (
    <article className="glass-panel launchpad-card">
      <WorkspaceRow
        {...targets}
        section="pinned"
        name={title}
        edgeTag={edgeTag}
        cwd={primaryCwd}
        branch={primary?.branch}
        kind={isGit ? "repository" : "directory"}
      >
        {others.length > 0 && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => {
              if (!expanded) refresh();
              setExpanded(!expanded);
            }}
            title={toggleLabel}
            aria-label={toggleLabel}
            className="launchpad-worktree-toggle"
          >
            <GitFork size={12} aria-hidden="true" />
            <span>{others.length}</span>
            <ChevronDown
              size={12}
              className={`motion-safe:transition-transform duration-150 ${expanded ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>
        )}
      </WorkspaceRow>
      {pinnedRecords.length > 1 && (
        <div className="launchpad-worktree-list">
          {pinnedRecords.slice(1).map(({ cwd }) => {
            const wt = byPath.get(normalizeCwd(cwd));
            return (
              <WorkspaceRow
                key={cwd}
                {...targets}
                section="extraPinned"
                cwd={cwd}
                name={
                  wt?.isMain
                    ? t("home.mainWorktree")
                    : wt?.name || cwd.split("/").pop() || cwd
                }
                branch={wt?.branch}
                kind={wt?.isMain ? "repository" : "worktree"}
              />
            );
          })}
        </div>
      )}
      {expanded && others.length > 0 && (
        <div className="launchpad-worktree-list">
          {others.map((wt) => (
            <WorkspaceRow
              key={wt.path}
              {...targets}
              section="discovered"
              cwd={wt.path}
              name={wt.isMain ? t("home.mainWorktree") : wt.name}
              branch={wt.branch}
              kind={wt.isMain ? "repository" : "worktree"}
            />
          ))}
        </div>
      )}
    </article>
  );
}
