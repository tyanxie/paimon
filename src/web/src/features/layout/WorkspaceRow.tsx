import { normalizeCwd } from "@protocol/workspace";
import {
  Folder,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  Pin,
  PinOff,
  Plus,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button";
import { useWorkspaces } from "../../stores/useWorkspaces";
import { useLaunchInstance } from "../instances/useLaunchInstance";
import {
  abbreviateHome,
  isDetachedBranch,
} from "../instances/workspaceGrouping";

interface WorkspaceRowProps {
  edgeId: string;
  cwd: string;
  name: string;
  edgeTag?: string;
  online: boolean;
  homedir?: string;
  kind: "directory" | "repository" | "worktree";
  section: "pinned" | "recent" | "extraPinned" | "discovered";
  branch?: string | null;
  children?: ReactNode;
}

const rowClasses = {
  pinned: "launchpad-card-main",
  recent: "launchpad-recent-row",
  extraPinned: "launchpad-worktree-row",
  discovered: "launchpad-worktree-row",
};

/** 启动台的每行对应一个确定的启动目录，自动发现的工作树不提供置顶操作 */
export function WorkspaceRow({
  edgeId,
  cwd,
  name,
  edgeTag,
  online,
  homedir,
  kind,
  section,
  branch,
  children,
}: WorkspaceRowProps) {
  const { t } = useTranslation();
  const { launch, launchingTarget } = useLaunchInstance();
  const recent = section === "recent";
  const child = section === "extraPinned" || section === "discovered";
  const togglePin = useWorkspaces((s) =>
    recent ? s.pinWorkspace : s.unpinWorkspace,
  );
  const removeRecent = useWorkspaces((s) => s.removeRecent);
  const busy = launchingTarget === `${edgeId}::${normalizeCwd(cwd)}`;
  const Icon =
    kind === "directory"
      ? Folder
      : kind === "repository"
        ? FolderGit2
        : GitFork;
  const BranchIcon = isDetachedBranch(branch) ? GitCommitHorizontal : GitBranch;
  const PinIcon = recent ? Pin : PinOff;
  const pinLabel = recent ? t("home.pin") : t("home.unpin");
  const Title = section === "pinned" ? "h3" : "span";

  return (
    <div className={rowClasses[section]}>
      <div
        className={`flex min-w-0 flex-1 items-center ${child ? "gap-2" : "gap-2.5"}`}
        title={cwd}
      >
        <Icon
          size={child ? 13 : 16}
          className={`shrink-0 ${kind === "repository" ? "text-[var(--label-secondary)]" : "text-[var(--label-tertiary)]"}`}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <Title
              className={`truncate text-[var(--label-primary)] ${child ? "text-[13px]" : "text-[14px] leading-[20px]"} ${section === "discovered" ? "" : "font-medium"}`}
            >
              {name}
            </Title>
            {edgeTag && (
              <span
                className="launchpad-edge-badge"
                data-offline={!online || undefined}
              >
                @{edgeTag}
              </span>
            )}
          </div>
          <div className="launchpad-meta-line">
            {branch && (
              <BranchIcon
                size={11}
                className="shrink-0 opacity-75"
                aria-hidden="true"
              />
            )}
            <span className="truncate">
              {branch || abbreviateHome(cwd, homedir)}
            </span>
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {children}
        {section !== "discovered" && (
          <Button
            size="icon"
            title={pinLabel}
            aria-label={pinLabel}
            onClick={() => void togglePin(edgeId, cwd)}
            className={`launchpad-icon-btn ${recent ? "text-[var(--label-secondary)]" : "text-[var(--color-accent)]"}`}
          >
            <PinIcon size={14} aria-hidden="true" />
          </Button>
        )}
        <Button
          size="icon"
          disabled={!online || Boolean(launchingTarget)}
          loading={busy}
          onClick={() => void launch(edgeId, cwd)}
          title={online ? t("home.launchInstance") : t("home.edgeOffline")}
          aria-label={t("sidebar.newInWorkspace", { name })}
          className="launchpad-icon-btn"
        >
          {!busy && <Plus size={15} aria-hidden="true" />}
        </Button>
        {recent && (
          <Button
            size="icon"
            onClick={() => void removeRecent(edgeId, cwd)}
            title={t("home.removeRecent")}
            aria-label={t("home.removeRecent")}
            className="launchpad-icon-btn text-[var(--label-tertiary)]"
          >
            <X size={14} aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}
