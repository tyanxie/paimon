// 新建实例弹窗：选择 Edge 和目录，确认后创建实例
import { Clock, FolderPlus, Pin } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button";
import { FormField, SelectField } from "../../components/ui/FormControls";
import { ModalShell } from "../../components/ui/ModalShell";
import { StatusMessage } from "../../components/ui/StatusMessage";
import {
  readLastCreateTarget,
  useWorkspaces,
} from "../../stores/useWorkspaces";
import { DirectoryBrowser } from "./DirectoryBrowser";
import type { InstanceCreationEdge } from "./types";
import { normalizeCwd } from "@protocol/workspace";
import { useLaunchInstance } from "./useLaunchInstance";
import { abbreviateHome, formatWorkspaceEntries } from "./workspaceGrouping";

interface NewInstanceModalProps {
  onClose: () => void;
}

function getEdgeLabel(edge: InstanceCreationEdge): string {
  return edge.hostname === edge.edgeId
    ? edge.hostname
    : `${edge.hostname} (${edge.edgeId})`;
}

// 末尾的斜杠让目录浏览器列出子目录，而非按名称前缀搜索
function directoryPath(path: string): string {
  return !path || path.endsWith("/") ? path : `${path}/`;
}

export function NewInstanceModal({ onClose }: NewInstanceModalProps) {
  const { t } = useTranslation();
  const edgeFieldId = useId();
  const pathFieldId = useId();
  const formScrollRef = useRef<HTMLDivElement>(null);
  const [cwd, setCwd] = useState("");
  const [requestedEdgeId, setRequestedEdgeId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { launch, launchingTarget } = useLaunchInstance();
  const submitting = Boolean(launchingTarget);
  const edges = useWorkspaces((s) => s.edges);
  const loadingEdges = edges === undefined;
  const pinned = useWorkspaces((s) => s.pinned);
  const recent = useWorkspaces((s) => s.recent);
  const pinWorkspace = useWorkspaces((s) => s.pinWorkspace);
  const unpinWorkspace = useWorkspaces((s) => s.unpinWorkspace);

  useEffect(() => {
    if (requestedEdgeId || !edges?.length) return;
    const last = readLastCreateTarget();
    const edge = edges.find((e) => e.edgeId === last?.edgeId) ?? edges[0];
    setRequestedEdgeId(edge.edgeId);
    setCwd(
      directoryPath(last?.edgeId === edge.edgeId ? last.cwd : edge.homedir),
    );
  }, [edges, requestedEdgeId]);

  function selectPath(path: string) {
    setCwd(path);
    setError(null);
  }

  // 掉线时保留原机器的输入，但只允许对当前在线的选择执行操作
  const selectedEdge = edges?.find((edge) => edge.edgeId === requestedEdgeId);
  const selectedEdgeId = selectedEdge?.edgeId ?? "";
  const edgePinned = useMemo(
    () => pinned.filter((w) => w.edgeId === selectedEdgeId),
    [pinned, selectedEdgeId],
  );
  const shortcuts = useMemo(() => {
    const edgeRecent = recent
      .filter((w) => w.edgeId === selectedEdgeId)
      .slice(0, 6);
    const entries = formatWorkspaceEntries([...edgePinned, ...edgeRecent]);
    return [
      {
        label: t("newInstance.pinnedSection"),
        icon: Pin,
        entries: entries.slice(0, edgePinned.length),
      },
      {
        label: t("newInstance.recentSection"),
        icon: Clock,
        entries: entries.slice(edgePinned.length),
      },
    ].filter((section) => section.entries.length > 0);
  }, [edgePinned, recent, selectedEdgeId, t]);

  const normalizedInputPath = cwd.trim().startsWith("/")
    ? normalizeCwd(cwd)
    : "";
  const isCurrentPinned = edgePinned.some(
    (w) => normalizeCwd(w.cwd) === normalizedInputPath,
  );

  const canSubmit = Boolean(selectedEdge && cwd.trim() && !submitting);
  async function handleSubmit() {
    if (!canSubmit) return;
    setError(null);
    if (await launch(selectedEdgeId, cwd, setError)) onClose();
  }

  function handleTogglePin() {
    if (!selectedEdgeId || !normalizedInputPath) return;
    const toggle = isCurrentPinned ? unpinWorkspace : pinWorkspace;
    void toggle(selectedEdgeId, normalizedInputPath);
  }

  return (
    <ModalShell
      size="form"
      className="instance-create-modal"
      contentLayout="contained"
      dismissible={!submitting}
      footer={
        <>
          <Button
            onClick={onClose}
            disabled={submitting}
            className="active:bg-[var(--fill-tertiary)]"
          >
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            loading={submitting}
            disabled={!canSubmit}
          >
            {submitting ? t("newInstance.creating") : t("newInstance.create")}
          </Button>
        </>
      }
      title={
        <>
          <FolderPlus size={16} />
          <span>{t("newInstance.title")}</span>
        </>
      }
      onClose={onClose}
    >
      <div
        ref={formScrollRef}
        className="ui-form-content instance-create-form scrollbar-auto"
      >
        <div className="instance-create-edge">
          <FormField label={t("newInstance.edgeNode")} htmlFor={edgeFieldId}>
            <div className="instance-create-edge-control">
              {loadingEdges ? (
                <StatusMessage compact tone="loading">
                  {t("common.loading")}
                </StatusMessage>
              ) : !edges?.length ? (
                <StatusMessage compact tone="error">
                  {edges === null
                    ? t("newInstance.fetchEdgeError")
                    : t("newInstance.noEdges")}
                </StatusMessage>
              ) : edges.length === 1 && selectedEdge ? (
                <div
                  id={edgeFieldId}
                  className="ui-form-note truncate"
                  title={getEdgeLabel(selectedEdge)}
                >
                  {selectedEdge.hostname}
                  {selectedEdge.hostname !== selectedEdge.edgeId && (
                    <span className="text-[var(--label-tertiary)] ml-1.5">
                      ({selectedEdge.edgeId})
                    </span>
                  )}
                </div>
              ) : (
                <SelectField
                  id={edgeFieldId}
                  value={selectedEdgeId}
                  onChange={(event) => {
                    const id = event.target.value;
                    setRequestedEdgeId(id);
                    selectPath(
                      directoryPath(
                        edges.find((edge) => edge.edgeId === id)?.homedir ?? "",
                      ),
                    );
                  }}
                  disabled={submitting}
                >
                  {!selectedEdge && (
                    <option value="" disabled>
                      {requestedEdgeId
                        ? t("newInstance.edgeOffline", {
                            edge: requestedEdgeId,
                          })
                        : t("newInstance.noEdgeSelected")}
                    </option>
                  )}
                  {edges.map((edge) => (
                    <option key={edge.edgeId} value={edge.edgeId}>
                      {getEdgeLabel(edge)}
                    </option>
                  ))}
                </SelectField>
              )}
            </div>
          </FormField>
        </div>

        {!loadingEdges && shortcuts.length > 0 && (
          <div className="flex flex-col gap-2 shrink-0">
            {shortcuts.map(({ label, icon: Icon, entries }) => (
              <div key={label} className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-[var(--label-secondary)]">
                  {label}
                </span>
                <div className="instance-create-shortcuts">
                  {entries.map(({ record, displayName }) => {
                    const selected =
                      normalizedInputPath === normalizeCwd(record.cwd);
                    return (
                      <button
                        key={record.cwd}
                        type="button"
                        className="instance-shortcut-chip"
                        aria-pressed={selected}
                        data-selected={selected || undefined}
                        disabled={submitting}
                        title={abbreviateHome(
                          record.cwd,
                          selectedEdge?.homedir,
                        )}
                        onClick={() => selectPath(directoryPath(record.cwd))}
                      >
                        <Icon
                          size={11}
                          className={
                            record.pinned
                              ? "shrink-0 text-[var(--color-accent)]"
                              : "shrink-0 text-[var(--label-tertiary)]"
                          }
                          aria-hidden="true"
                        />
                        <span className="truncate">{displayName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        <DirectoryBrowser
          id={pathFieldId}
          value={selectedEdge ? cwd : ""}
          onChange={selectPath}
          edgeId={selectedEdgeId}
          scrollContainerRef={formScrollRef}
          disabled={submitting || loadingEdges || !selectedEdge}
          loadingEdge={loadingEdges}
          autoFocus={Boolean(selectedEdge)}
          onSubmit={handleSubmit}
          isPinned={isCurrentPinned}
          onTogglePin={handleTogglePin}
        />
        {error && (
          <StatusMessage compact tone="error">
            {error}
          </StatusMessage>
        )}
      </div>
    </ModalShell>
  );
}
