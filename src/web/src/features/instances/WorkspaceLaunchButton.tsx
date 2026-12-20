import {
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  Plus,
  RotateCw,
} from "lucide-react";
import { normalizeCwd } from "@protocol/workspace";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { Button } from "../../components/ui/Button";
import { MenuItem } from "../../components/ui/MenuItem";
import { Popover } from "../../components/ui/Popover";
import { useWorktrees } from "./useWorktrees";
import { useLaunchInstance } from "./useLaunchInstance";
import {
  abbreviateHome,
  isDetachedBranch,
  type InstanceWorkspaceGroup,
} from "./workspaceGrouping";

export function WorkspaceLaunchButton({
  group,
}: {
  group: InstanceWorkspaceGroup;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { edgeId, primaryCwd, isGit, displayName } = group;
  const { worktrees, probing, refresh } = useWorktrees(group);
  const { launch, launchingTarget } = useLaunchInstance();

  if (isGit && !worktrees.length) {
    return (
      <Button
        size="icon"
        className="sidebar-edge-actions"
        loading={probing}
        title={t("newInstance.retryWorktrees")}
        aria-label={
          probing ? t("common.loading") : t("newInstance.retryWorktrees")
        }
        onClick={refresh}
      >
        {!probing && <RotateCw size={14} aria-hidden="true" />}
      </Button>
    );
  }

  if (worktrees.length <= 1) {
    const label = t("sidebar.newInWorkspace", { name: displayName });
    const busy = launchingTarget === `${edgeId}::${primaryCwd}`;
    return (
      <Button
        size="icon"
        className="sidebar-edge-actions"
        title={`${label}\n${primaryCwd}`}
        aria-label={label}
        disabled={probing || Boolean(launchingTarget)}
        loading={busy}
        onClick={() => void launch(edgeId, primaryCwd)}
      >
        {!busy && <Plus size={14} aria-hidden="true" />}
      </Button>
    );
  }

  const label = t("newInstance.chooseWorktree", { name: displayName });
  const busy = worktrees.some(
    (wt) => launchingTarget === `${edgeId}::${normalizeCwd(wt.path)}`,
  );
  return (
    <Popover
      key={pathname}
      role="menu"
      label={label}
      placement="bottom"
      width={288}
      maxHeight={360}
      onOpenChange={(open) => {
        if (open) refresh();
      }}
      closeOnScroll
      disabled={Boolean(launchingTarget)}
      trigger={({ id, open }) => (
        <Button
          size="icon"
          className="sidebar-edge-actions"
          title={label}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          disabled={Boolean(launchingTarget)}
          loading={busy}
        >
          {!busy && <Plus size={14} aria-hidden="true" />}
        </Button>
      )}
    >
      {(close) => (
        <div className="p-1.5 scrollbar-auto">
          {worktrees.map((wt) => {
            const Icon = wt.isMain ? FolderGit2 : GitFork;
            const Branch = isDetachedBranch(wt.branch)
              ? GitCommitHorizontal
              : GitBranch;
            const path = abbreviateHome(wt.path, group.instances[0].homedir);
            return (
              <MenuItem
                role="menuitem"
                key={wt.path}
                title={wt.path}
                disabled={Boolean(launchingTarget)}
                onAction={() => {
                  close();
                  void launch(edgeId, wt.path);
                }}
              >
                <Icon
                  size={15}
                  className="shrink-0 text-[var(--label-secondary)]"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {wt.isMain ? t("home.mainWorktree") : wt.name}
                  </span>
                  <span className="instance-meta">
                    {wt.branch && (
                      <Branch
                        size={11}
                        className="shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{wt.branch || path}</span>
                  </span>
                </span>
              </MenuItem>
            );
          })}
        </div>
      )}
    </Popover>
  );
}
