// 对话数据与展示类型

// ── SessionEntry：对话条目模型 ──

/** 原始消息保留扩展字段，消费时检查具体内容类型。 */
export interface SessionMessage {
  role: string;
  content: unknown;
  [key: string]: unknown;
}

/** 统一的 session entry（来自 getBranch 或实时事件构造） */
export interface SessionEntry {
  type: string;
  id?: string;
  /** 前端内部使用的稳定渲染 key，不参与协议传输 */
  __renderKey?: string;
  parentId?: string | null;
  timestamp?: string;
  message?: SessionMessage;
  summary?: string;
  [key: string]: unknown;
}

/** 获取 entry 的稳定渲染 key（id 或 __renderKey） */
export function getSessionEntryRenderKey(entry: SessionEntry): string {
  const key = entry.id ?? entry.__renderKey;
  if (!key) {
    throw new Error(
      `SessionEntry missing stable render key: type=${entry.type}`,
    );
  }
  return key;
}

/** 对话消费的工具事件字段。 */
export type ConversationToolEvent = {
  toolCallId: string;
  parentToolCallId?: string;
} & (
  | { type: "tool_execution_start" }
  | { type: "tool_execution_update"; partialResult: unknown }
  | {
      type: "tool_execution_end";
      result: unknown;
      isError: boolean;
      durationMs?: number;
    }
);

/** 当前页面接收到的工具执行状态 */
export type ToolExecutionState = {
  /** 接收到开始事件时的 performance.now()，用于运行期间计时 */
  startedAt?: number;
} & (
  | {
      status: "running";
      partialResult?: unknown;
    }
  | {
      status: "completed";
      result: unknown;
      isError: boolean;
      durationMs?: number;
    }
);

// ── 对话展示模型 ──

/** 保留原始消息身份、时间和 content block 位置 */
export interface ConversationSource {
  key: string;
  entry: SessionEntry;
  blockIndex?: number;
  streaming: boolean;
}

export type ConversationToolState =
  | {
      status: "running";
      execution: Extract<ToolExecutionState, { status: "running" }>;
    }
  | {
      status: "completed" | "error";
      result: unknown;
      resultEntry?: SessionEntry;
      durationMs?: number;
    }
  | { status: "pending" | "aborted" | "unknown" };

export interface ToolResult {
  content: string;
  isError: boolean;
  durationMs?: number;
  details?: Record<string, unknown>;
}

export interface ToolPresentation {
  status: ConversationToolState["status"];
  result: ToolResult | null;
  startedAt?: number;
}

export interface ConversationTool {
  type: "tool";
  key: string;
  source: ConversationSource;
  toolCallId: string;
  name: string;
  args: Record<string, unknown>;
  state: ConversationToolState;
  presentation: ToolPresentation;
}

export interface ConversationThinking {
  type: "thinking";
  key: string;
  source: ConversationSource;
  content: string;
}

export interface ConversationExecution {
  type: "execution";
  key: string;
  items: ConversationTool[];
  counts: Record<ConversationToolState["status"], number>;
}

export type SystemEntryState =
  | { status: "compacting" | "refreshing" }
  | { status: "completed"; entry: SessionEntry }
  | { status: "failed" | "aborted" | "unavailable"; message?: string };

interface ConversationSystemEvent {
  type: "system";
  key: string;
  entry: SessionEntry;
  state?: SystemEntryState;
}

type ConversationPart =
  | ConversationExecution
  | ConversationThinking
  | {
      type: "text";
      key: string;
      source: ConversationSource;
      content: string;
    }
  | {
      type: "error";
      key: string;
      source: ConversationSource;
      content: string;
      stopReason: "error" | "aborted";
    };

export interface ConversationReply {
  type: "reply";
  key: string;
  userEntryKey?: string;
  /** 回复范围内的原始条目，用于时间与消息归属 */
  entries: SessionEntry[];
  parts: ConversationPart[];
}

export type ConversationItem =
  | { type: "user"; key: string; entry: SessionEntry }
  | ConversationReply
  | ConversationSystemEvent;

// ── ConversationLoadState ──

export type ConversationLoadState =
  | "idle"
  | "refreshing"
  | "loadingMore"
  | "loadingMoreError"
  | "error";
