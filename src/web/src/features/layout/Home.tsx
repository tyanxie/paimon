// 工作区启动台：置顶目录、Git Worktree 与最近使用目录
import { Clock, Pin, Plus } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button";
import { MobileNavBar } from "../../components/ui/MobileNavBar";
import { useInstances } from "../../stores/useInstances";
import { useWorkspaces } from "../../stores/useWorkspaces";
import {
  formatWorkspaceEntries,
  groupPinnedWorkspaces,
} from "../instances/workspaceGrouping";
import { PinnedWorkspaceCard } from "./PinnedWorkspaceCard";
import { WorkspaceRow } from "./WorkspaceRow";

interface HomeProps {
  onNewInstance: () => void;
}

export function Home({ onNewInstance }: HomeProps) {
  const { t } = useTranslation();
  const instances = useInstances((s) => s.instances);
  const pinned = useWorkspaces((s) => s.pinned);
  const recent = useWorkspaces((s) => s.recent);
  const edges = useWorkspaces((s) => s.edges);
  const launching = useWorkspaces((s) => Boolean(s.launchingTarget));

  const edgeInfo = useMemo(() => {
    const map = new Map<string, { homedir: string; online: boolean }>();
    for (const edge of edges ?? [])
      map.set(edge.edgeId, { homedir: edge.homedir, online: true });
    // 离线实例的家目录仅用于路径展示，不能据此判断在线
    for (const inst of instances) {
      if (!map.has(inst.edgeId) && inst.homedir)
        map.set(inst.edgeId, { homedir: inst.homedir, online: false });
    }
    return (edgeId: string) => map.get(edgeId) ?? { online: false };
  }, [edges, instances]);

  const pinnedGroups = useMemo(() => groupPinnedWorkspaces(pinned), [pinned]);
  const recentItems = useMemo(
    () => formatWorkspaceEntries(recent, pinned),
    [recent, pinned],
  );
  const createButton = (
    <Button
      variant="primary"
      size="compact"
      disabled={launching}
      onClick={onNewInstance}
      className="gap-1.5"
    >
      <Plus size={15} aria-hidden="true" />
      <span>{t("sidebar.newInstance")}</span>
    </Button>
  );

  return (
    <>
      <div className="shrink-0 px-2 py-2 md:hidden">
        <MobileNavBar
          title={t("navigation.launchpad")}
          actions={createButton}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="launchpad-container">
          <div className="hidden md:block">
            <header className="launchpad-header">
              <div className="min-w-0">
                <h1 className="truncate text-[17px] font-semibold tracking-tight text-[var(--label-primary)]">
                  {t("navigation.brand")}
                </h1>
                <p className="truncate text-[12px] text-[var(--label-secondary)]">
                  {edges === undefined
                    ? t("common.loading")
                    : edges === null
                      ? t("newInstance.fetchEdgeError")
                      : edges.length > 0
                        ? t("home.onlineSummary", {
                            edges: edges.length,
                            instances: instances.length,
                          })
                        : t("home.noEdgesOnline")}
                </p>
              </div>
              {createButton}
            </header>
          </div>
          <section>
            <div className="launchpad-section-title">
              <Pin size={13} aria-hidden="true" />
              <h2>{t("home.pinnedTitle")}</h2>
            </div>
            {pinnedGroups.length === 0 ? (
              <div className="glass-panel launchpad-empty-box">
                <p className="text-[13px] text-[var(--label-secondary)]">
                  {t("home.pinnedEmpty")}
                </p>
              </div>
            ) : (
              <div className="launchpad-grid">
                {pinnedGroups.map((group) => (
                  <PinnedWorkspaceCard
                    key={group.groupKey}
                    group={group}
                    {...edgeInfo(group.edgeId)}
                  />
                ))}
              </div>
            )}
          </section>
          {recentItems.length > 0 && (
            <section>
              <div className="launchpad-section-title">
                <Clock size={13} aria-hidden="true" />
                <h2>{t("home.recentTitle")}</h2>
              </div>
              <div className="glass-panel launchpad-recent-list">
                {recentItems.map(({ record, displayName, edgeTag }) => (
                  <WorkspaceRow
                    key={record.id}
                    {...edgeInfo(record.edgeId)}
                    section="recent"
                    edgeId={record.edgeId}
                    cwd={record.cwd}
                    name={displayName}
                    edgeTag={edgeTag}
                    kind={record.gitRepoId ? "repository" : "directory"}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
