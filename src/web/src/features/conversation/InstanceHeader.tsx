// 实例顶栏内容：标题 + cwd + git 分支 + 右侧操作区（纯内容组件，不感知布局上下文）

import {
  Check,
  Folder,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
} from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../../components/ui/Button";
import {
  abbreviateHome,
  isDetachedBranch,
} from "../instances/workspaceGrouping";

interface InstanceHeaderProps {
  title: string;
  /** 完整工作目录 */
  cwd?: string;
  /** 所在机器的 home 目录（用于 ~ 缩写） */
  homedir?: string;
  gitWorktree?: string | null;
  gitBranch?: string | null;
  /** 右侧操作区 */
  actions?: ReactNode;
}

/** 中间截断：保留头部和尾部，中间用 … 代替 */
function middleTruncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  // 至少保留 1 个头字符 + 省略号
  const tail = Math.floor((maxLen - 1) / 2);
  const head = maxLen - 1 - tail;
  return text.slice(0, head) + "…" + text.slice(-tail);
}

/**
 * 计算目录路径应保留的末尾字符数（至少保留最后两级目录）。
 * 用于中间截断时确保尾部保留有意义的段。
 */
function getPathTailLen(displayPath: string): number {
  const segments = displayPath.split("/").filter(Boolean);
  if (segments.length <= 2) return displayPath.length;
  return segments.slice(-2).join("/").length;
}

/** 对路径做中间截断，保证至少保留最后两级目录 */
function truncatePath(displayPath: string, maxLen: number): string {
  if (displayPath.length <= maxLen) return displayPath;
  const tailLen = getPathTailLen(displayPath);
  // 如果能放下尾部 + 省略号 + 至少 1 个头字符
  if (tailLen + 2 <= maxLen) {
    const headLen = maxLen - 1 - tailLen;
    return displayPath.slice(0, headLen) + "…" + displayPath.slice(-tailLen);
  }
  // 兜底：普通中间截断
  return middleTruncate(displayPath, maxLen);
}

/** 11px 字号下单字符平均宽度（px），用于估算可容纳字符数 */
const CHAR_WIDTH_PX = 6.2;
/** 图标 + 间距占用的宽度（px） */
const ICON_SPACE_PX = 20;
/** 两个 CopyableInfo 之间的 gap（px） */
const GAP_PX = 8;

/** 可点击复制的元信息项（icon 点击后短暂变为 ✓），支持中间截断 */
function CopyableInfo({
  icon,
  text,
  copyText,
  title,
}: {
  icon: ReactNode;
  text: string;
  copyText: string;
  title?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 组件卸载时清理 timer，避免对已卸载组件 setState
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const handleClick = useCallback(() => {
    navigator.clipboard.writeText(copyText).then(
      () => {
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 1500);
      },
      () => {},
    );
  }, [copyText]);

  return (
    <Button
      size="inline"
      type="button"
      onClick={handleClick}
      title={title ?? copyText}
      className="inline-flex min-h-[18px] min-w-0 items-center gap-1 px-1 -mx-1 transition-colors hover:bg-[var(--fill-tertiary)] active:bg-[var(--fill-secondary)] cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
    >
      <span className="shrink-0 opacity-70">
        {copied ? (
          <Check size={11} className="text-[var(--toast-icon-success)]" />
        ) : (
          icon
        )}
      </span>
      <span className="truncate">{text}</span>
    </Button>
  );
}

export function InstanceHeader({
  title,
  cwd,
  homedir,
  gitWorktree,
  gitBranch,
  actions,
}: InstanceHeaderProps) {
  const displayPath = cwd ? abbreviateHome(cwd, homedir) : null;

  // 监听元信息行宽度，动态计算可容纳字符数并做中间截断
  const metaRef = useRef<HTMLDivElement>(null);
  const [truncatedPath, setTruncatedPath] = useState(displayPath);
  const [truncatedWorktree, setTruncatedWorktree] = useState(gitWorktree);
  const [truncatedBranch, setTruncatedBranch] = useState(gitBranch);

  const recalculate = useCallback(() => {
    const el = metaRef.current;
    if (!el) return;
    const totalWidth = el.getBoundingClientRect().width;
    if (totalWidth <= 0) return;

    // 可用总字符空间（扣除 icon 和 gap）
    const itemCount =
      (displayPath ? 1 : 0) + (gitWorktree ? 1 : 0) + (gitBranch ? 1 : 0);
    if (itemCount === 0) return;
    const fixedPx = itemCount * ICON_SPACE_PX + (itemCount - 1) * GAP_PX;
    const availableChars = Math.floor((totalWidth - fixedPx) / CHAR_WIDTH_PX);

    if (displayPath && gitWorktree && gitBranch) {
      const pathChars = Math.max(8, Math.floor(availableChars * 0.45));
      const wtChars = Math.max(6, Math.floor(availableChars * 0.25));
      const branchChars = Math.max(6, availableChars - pathChars - wtChars);
      setTruncatedPath(truncatePath(displayPath, pathChars));
      setTruncatedWorktree(middleTruncate(gitWorktree, wtChars));
      setTruncatedBranch(middleTruncate(gitBranch, branchChars));
    } else if (displayPath && gitBranch) {
      // 按 6:4 分配，目录名优先
      const pathChars = Math.max(10, Math.floor(availableChars * 0.6));
      const branchChars = Math.max(8, availableChars - pathChars);
      setTruncatedPath(truncatePath(displayPath, pathChars));
      setTruncatedBranch(middleTruncate(gitBranch, branchChars));
    } else if (displayPath && gitWorktree) {
      const pathChars = Math.max(10, Math.floor(availableChars * 0.6));
      const wtChars = Math.max(6, availableChars - pathChars);
      setTruncatedPath(truncatePath(displayPath, pathChars));
      setTruncatedWorktree(middleTruncate(gitWorktree, wtChars));
    } else if (gitWorktree && gitBranch) {
      const wtChars = Math.max(6, Math.floor(availableChars * 0.45));
      const branchChars = Math.max(6, availableChars - wtChars);
      setTruncatedWorktree(middleTruncate(gitWorktree, wtChars));
      setTruncatedBranch(middleTruncate(gitBranch, branchChars));
    } else if (displayPath) {
      setTruncatedPath(truncatePath(displayPath, Math.max(10, availableChars)));
    } else if (gitWorktree) {
      setTruncatedWorktree(
        middleTruncate(gitWorktree, Math.max(6, availableChars)),
      );
    } else if (gitBranch) {
      setTruncatedBranch(
        middleTruncate(gitBranch, Math.max(8, availableChars)),
      );
    }
  }, [displayPath, gitWorktree, gitBranch]);

  useEffect(() => {
    const el = metaRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => recalculate());
    observer.observe(el);
    recalculate();
    return () => observer.disconnect();
  }, [recalculate]);

  // displayPath / gitWorktree / gitBranch 变化时同步更新
  useEffect(() => {
    setTruncatedPath(displayPath);
    setTruncatedWorktree(gitWorktree);
    setTruncatedBranch(gitBranch);
    recalculate();
  }, [displayPath, gitWorktree, gitBranch, recalculate]);

  return (
    <div className="flex min-h-[44px] min-w-0 w-full flex-1 items-center justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] leading-[20px] font-medium text-[var(--label-primary)] select-text">
          {title}
        </div>
        {(displayPath || gitWorktree || gitBranch) && (
          <div
            ref={metaRef}
            className="mt-0.5 flex min-w-0 items-center gap-2 text-[11px] leading-[14px] text-[var(--label-secondary)]"
          >
            {truncatedPath && (
              <CopyableInfo
                key={cwd}
                icon={<Folder size={11} />}
                text={truncatedPath}
                copyText={cwd!}
                title={cwd}
              />
            )}
            {truncatedWorktree && (
              <CopyableInfo
                key={`wt:${gitWorktree}`}
                icon={<GitFork size={11} />}
                text={truncatedWorktree}
                copyText={gitWorktree!}
              />
            )}
            {truncatedBranch && (
              <CopyableInfo
                key={gitBranch}
                icon={
                  isDetachedBranch(gitBranch) ? (
                    <GitCommitHorizontal size={11} />
                  ) : (
                    <GitBranch size={11} />
                  )
                }
                text={truncatedBranch}
                copyText={gitBranch!}
              />
            )}
          </div>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 items-center justify-center">
          {actions}
        </div>
      )}
    </div>
  );
}
