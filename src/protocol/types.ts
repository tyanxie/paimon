// Paimon 通信协议类型定义
// Extension ↔ Hub ↔ Browser 所有消息结构

// ============================================================
// 基础类型
// ============================================================

/** pi 实例唯一标识（Hub 分配） */
export type InstanceId = string;

/** 消息中附带的图片载荷（base64 编码，四层透传：Browser → Hub → Edge → Extension） */
export interface ImagePayload {
  /** base64 编码的图片数据 */
  data: string;
  /** MIME 类型，如 "image/png", "image/jpeg" */
  mimeType: string;
}

/** 思考等级（与 pi 内部 ModelThinkingLevel 一致） */
export type ThinkingLevel =
  | "off"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

/** 模型信息 */
export interface ModelInfo {
  provider: string;
  id: string;
  name?: string;
  /** 该模型支持的思考等级列表（由 thinkingLevelMap 计算，仅 availableModels 中携带） */
  availableThinkingLevels?: ThinkingLevel[];
}

/** 上下文使用信息 */
export interface ContextUsageInfo {
  /** 当前 token 数（压缩后首次响应前为 null） */
  tokens: number | null;
  /** 模型上下文窗口大小 */
  contextWindow: number;
  /** 使用率百分比（0-100，tokens 为 null 时为 null） */
  percent: number | null;
}

/** 实例状态 */
export type InstanceStatus = "idle" | "streaming" | "compacting";

/** 一次 agent 运行完全结束后的结果 */
export type SettledOutcome = "completed" | "aborted" | "error";

/** 当前计划的步骤状态 */
export type TaskStatus = "pending" | "in_progress" | "complete";

/** 当前计划的步骤 */
export interface Task {
  name: string;
  status: TaskStatus;
}

/** 整体替换的资源快照；保留 Context 路径，其余仅包含展示名称 */
export interface RuntimeInfo {
  contextFiles?: string[];
  tools?: string[];
  extensions?: string[];
  skills?: string[];
}

/** pi 实例信息 */
export interface InstanceInfo {
  id: InstanceId;
  /** 所属 Edge 标识 */
  edgeId: string;
  /** 主机名 */
  hostname: string;
  /** 工作目录 */
  cwd: string;
  /** 所在机器的 home 目录（用于前端 ~ 缩写） */
  homedir: string;
  /** 模型信息 */
  model: ModelInfo;
  /** 当前 session ID（来自 pi sessionManager） */
  sessionId?: string;
  /** 当前 session 的明确名称，未命名时不存在 */
  sessionName?: string;
  /** 当前 session 文件路径 */
  sessionFile?: string;
  /** 当前 session 创建时间（ISO） */
  sessionCreatedAt?: string;
  /** pi 进程 PID */
  pid: number;
  /** 实际运行的 Pi 版本，旧 Extension 可能未上报 */
  piVersion?: string;
  runtimeInfo?: RuntimeInfo;
  /** 实例状态 */
  status: InstanceStatus;
  /** 上下文使用情况 */
  contextUsage?: ContextUsageInfo;
  /** Git 分支名（null = 非 git 仓库, "detached" = detached HEAD） */
  gitBranch?: string | null;
  /** 规范化后的 Git common-dir 标识（同一仓库及其 worktree 相同） */
  gitRepoId?: string | null;
  /** Git 主仓库目录名 */
  gitRepoName?: string | null;
  /** 若当前处于独立 worktree 中，则为 worktree 目录名 */
  gitWorktree?: string | null;
  /** 可用模型列表 */
  availableModels?: ModelInfo[];
  /** 当前思考等级（模型不支持 reasoning 时不存在） */
  thinkingLevel?: ThinkingLevel;
  /** 当前任务计划，仅保存在内存中 */
  tasks?: Task[];
  /** 注册时间 */
  connectedAt: number;
  /** 最后心跳时间 */
  lastHeartbeat: number;
}

// ============================================================
// Session 列表相关
// ============================================================

/** Session 列表项 */
export interface SessionListItem {
  /** session 文件路径 */
  path: string;
  /** session UUID */
  id: string;
  /** 用户自定义名称 */
  name?: string;
  /** 工作目录 */
  cwd: string;
  /** 创建时间（ISO） */
  created: string;
  /** 最后修改时间（ISO） */
  modified: string;
  /** 消息数量 */
  messageCount: number;
  /** 第一条消息预览（截断） */
  firstMessage: string;
  /** 是否为当前活跃 session */
  isCurrent: boolean;
}

// ============================================================
// Extension ↔ Edge 消息（Extension 连接本机 Edge）
// ============================================================

export type ExtensionToEdgeMessage =
  | ExtRegisterMessage
  | PingMessage
  | ExtEventMessage
  | ExtStateMessage
  | ExtHistoryMessage
  | ExtErrorMessage
  | ExtQuitMessage;

/** 操作失败通知 */
export interface ExtErrorMessage {
  type: "error";
  payload: {
    message: string;
    /** 触发错误的操作 */
    action?: string;
  };
}

/** 主动退出通知（跳过 grace period） */
export interface ExtQuitMessage {
  type: "quit";
}

/** 注册 */
export interface ExtRegisterMessage {
  type: "register";
  payload: {
    /** 同一 Pi 进程恢复原目录时不刷新最近使用 */
    restored?: boolean;
    /** 主机名 */
    hostname: string;
    cwd: string;
    model: ModelInfo;
    /** 当前 session ID（来自 pi sessionManager） */
    sessionId?: string;
    sessionName?: string;
    sessionFile?: string;
    /** 当前 session 创建时间（ISO） */
    sessionCreatedAt?: string;
    pid: number;
    piVersion?: string;
    runtimeInfo?: RuntimeInfo;
    /** 可用模型列表 */
    availableModels?: ModelInfo[];
    /** 上下文用量 */
    contextUsage?: ContextUsageInfo;
    /** Git 分支 */
    gitBranch?: string;
    /** Git common-dir 标识 */
    gitRepoId?: string;
    /** Git 主仓库名称 */
    gitRepoName?: string;
    /** Git worktree 名称 */
    gitWorktree?: string;
    /** 当前思考等级（模型支持 reasoning 时） */
    thinkingLevel?: ThinkingLevel;
    /**
     * Edge spawn 实例时注入的一次性 token（来自 PAIMON_SPAWN_TOKEN 环境变量）。
     * 仅由页面创建的实例携带，用于 Edge 将 spawn 请求与注册成功的实例对应起来。
     */
    spawnToken?: string;
    tasks?: Task[];
  };
}

/** 心跳探测（Extension / Browser 共用） */
export interface PingMessage {
  type: "ping";
}

/** 工具生命周期事件的公共数据 */
interface ToolExecutionEventBase {
  toolCallId: string;
  toolName: string;
  parentToolCallId?: string;
}

/** 工具生命周期事件数据 */
export type ToolExecutionEventData = ToolExecutionEventBase &
  (
    | {
        type: "tool_execution_start";
        args: Record<string, unknown>;
      }
    | {
        type: "tool_execution_update";
        args: Record<string, unknown>;
        partialResult: unknown;
      }
    | {
        type: "tool_execution_end";
        result: unknown;
        isError: boolean;
        durationMs?: number;
      }
  );

/** 转发 pi 事件 */
export interface ExtEventMessage {
  type: "event";
  payload: {
    /** pi 事件名 */
    event: string;
    /** 事件数据 */
    data: unknown;
    /** 事件时间戳 */
    timestamp: number;
  };
}

/** 状态变更 */
export interface ExtStateMessage {
  type: "state";
  payload: {
    /** 不传表示保留，null 表示清除名称 */
    sessionName?: string | null;
    status?: InstanceStatus;
    /** agent 完全结束时携带的本次结果，仅随状态更新传递 */
    settledOutcome?: SettledOutcome;
    /** 上下文使用情况 */
    contextUsage?: ContextUsageInfo;
    /** Git 分支名 */
    gitBranch?: string | null;
    /** Git common-dir 标识 */
    gitRepoId?: string | null;
    /** Git 主仓库名称 */
    gitRepoName?: string | null;
    /** Git worktree 名称 */
    gitWorktree?: string | null;
    /** 模型变更 */
    model?: ModelInfo;
    /** 思考等级变更（null = 清除，模型不支持 reasoning 时） */
    thinkingLevel?: ThinkingLevel | null;
    /** 不传表示保留当前计划，空数组表示清空 */
    tasks?: Task[];
    /** 不传表示保留，null 表示清除，对象整体替换 */
    runtimeInfo?: RuntimeInfo | null;
  };
}

/** 历史与会话查询的分页参数 */
export interface InstanceQueryParams {
  offset?: number;
  limit?: number;
  sessionId?: string;
}

export interface SessionListQueryParams extends InstanceQueryParams {
  filter?: string;
}

export interface HistoryResult {
  sessionId?: string;
  /** session branch entries（分页后的），保留原始条目与扩展字段 */
  entries: unknown[];
  hasMore: boolean;
}

export interface SessionListResult {
  sessionId?: string;
  sessions: SessionListItem[];
  total: number;
  hasMore: boolean;
}

/** token 仅用于关联内部请求，不是 Access Token */
export type InstanceQueryReply<T> = { token: string } & (
  | { result: T }
  | { error: string }
);

/** 历史消息响应 */
export interface ExtHistoryMessage {
  type: "history";
  payload: InstanceQueryReply<HistoryResult>;
}

// ============================================================
// Edge → Extension 消息
// ============================================================

export type EdgeToExtensionMessage =
  | HubRegisteredMessage
  | HubPromptMessage
  | HubSteerMessage
  | HubAbortMessage
  | HubSetModelMessage
  | HubSetThinkingLevelMessage
  | HubCompactMessage
  | HubShutdownMessage
  | PongMessage
  | HubGetHistoryMessage
  | HubNewSessionMessage
  | HubSwitchSessionMessage;

/** 指示实例优雅退出 */
export interface HubShutdownMessage {
  type: "shutdown";
}

/** 注册确认，返回分配的 id */
export interface HubRegisteredMessage {
  type: "registered";
  payload: {
    id: InstanceId;
  };
}

/** 发送用户消息 */
export interface HubPromptMessage {
  type: "prompt";
  payload: {
    message: string;
    /** 附带的图片列表（base64） */
    images?: ImagePayload[];
  };
}

/** 发送 steer 消息 */
export interface HubSteerMessage {
  type: "steer";
  payload: {
    message: string;
  };
}

/** 中止当前操作 */
export interface HubAbortMessage {
  type: "abort";
}

/** 切换模型 */
export interface HubSetModelMessage {
  type: "set_model";
  payload: {
    provider: string;
    id: string;
  };
}

/** 切换思考等级 */
export interface HubSetThinkingLevelMessage {
  type: "set_thinking_level";
  payload: {
    level: ThinkingLevel;
  };
}

/** 触发上下文压缩 */
export interface HubCompactMessage {
  type: "compact";
  payload?: {
    customInstructions?: string;
  };
}

/** 心跳回复（Hub 回复 Extension / Browser 共用） */
export interface PongMessage {
  type: "pong";
}

/** 请求历史消息 */
export interface HubGetHistoryMessage {
  type: "get_history";
  payload: InstanceQueryParams & { token: string };
}

/** 创建新 session */
export interface HubNewSessionMessage {
  type: "new_session";
}

/** 切换 session */
export interface HubSwitchSessionMessage {
  type: "switch_session";
  payload: {
    path: string;
  };
}

// ============================================================
// Browser → Hub 消息
// ============================================================

export type BrowserToHubMessage =
  | PingMessage
  | BrowserSubscribeMessage
  | BrowserUnsubscribeMessage
  | BrowserPromptMessage
  | BrowserSteerMessage
  | BrowserAbortMessage
  | BrowserSetModelMessage
  | BrowserSetThinkingLevelMessage
  | BrowserCompactMessage
  | BrowserShutdownMessage
  | BrowserListMessage
  | BrowserNewSessionMessage
  | BrowserSwitchSessionMessage;

/** 请求实例优雅退出（Browser → Hub） */
export interface BrowserShutdownMessage {
  type: "shutdown";
  payload: {
    instanceId: InstanceId;
  };
}

/** 订阅实例事件流 */
export interface BrowserSubscribeMessage {
  type: "subscribe";
  payload: {
    instanceId: InstanceId;
  };
}

/** 取消订阅 */
export interface BrowserUnsubscribeMessage {
  type: "unsubscribe";
  payload: {
    instanceId: InstanceId;
  };
}

/** 向实例发送消息 */
export interface BrowserPromptMessage {
  type: "prompt";
  payload: {
    instanceId: InstanceId;
    message: string;
    /** 附带的图片列表（base64） */
    images?: ImagePayload[];
  };
}

/** 向实例发送 steer */
export interface BrowserSteerMessage {
  type: "steer";
  payload: {
    instanceId: InstanceId;
    message: string;
  };
}

/** 中止实例操作 */
export interface BrowserAbortMessage {
  type: "abort";
  payload: {
    instanceId: InstanceId;
  };
}

/** 切换实例模型 */
export interface BrowserSetModelMessage {
  type: "set_model";
  payload: {
    instanceId: InstanceId;
    provider: string;
    id: string;
  };
}

/** 切换实例思考等级 */
export interface BrowserSetThinkingLevelMessage {
  type: "set_thinking_level";
  payload: {
    instanceId: InstanceId;
    level: ThinkingLevel;
  };
}

/** 触发实例上下文压缩 */
export interface BrowserCompactMessage {
  type: "compact";
  payload: {
    instanceId: InstanceId;
    customInstructions?: string;
  };
}

/** 请求实例列表 */
export interface BrowserListMessage {
  type: "list";
}

/** 指示实例创建新 session */
export interface BrowserNewSessionMessage {
  type: "new_session";
  payload: {
    instanceId: InstanceId;
  };
}

/** 指示实例切换 session */
export interface BrowserSwitchSessionMessage {
  type: "switch_session";
  payload: {
    instanceId: InstanceId;
    path: string;
  };
}

// ============================================================
// Hub → Browser 消息
// ============================================================

export type HubToBrowserMessage =
  | PongMessage
  | HubInstanceListMessage
  | HubInstanceUpdateMessage
  | HubForwardedEventMessage
  | HubInstanceErrorMessage
  | HubErrorMessage
  | HubEdgesUpdatedMessage
  | HubWorkspacesUpdatedMessage;

export interface HubEdgesUpdatedMessage {
  type: "edges_updated";
  payload: { edges: EdgeInfo[] };
}

/** 实例列表 */
export interface HubInstanceListMessage {
  type: "instance_list";
  payload: {
    instances: InstanceInfo[];
  };
}

/** 单个实例状态更新 */
export interface HubInstanceUpdateMessage {
  type: "instance_update";
  payload: {
    instance: InstanceInfo;
    /** 更新类型 */
    action: "connected" | "disconnected" | "updated";
    /** agent 完全结束时携带的本次结果，不属于实例持久状态 */
    settledOutcome?: SettledOutcome;
  };
}

/** 转发的 pi 事件 */
export interface HubForwardedEventMessage {
  type: "forwarded_event";
  payload: {
    instanceId: InstanceId;
    event: string;
    data: unknown;
    timestamp: number;
  };
}

/** 实例操作错误 */
export interface HubInstanceErrorMessage {
  type: "instance_error";
  payload: {
    instanceId: InstanceId;
    message: string;
    action?: string;
  };
}

/** 系统级错误 */
export interface HubErrorMessage {
  type: "error";
  payload: {
    message: string;
    code?: string;
  };
}

// ============================================================
// Hub 状态文件结构
// ============================================================

/** Hub daemon 运行时状态（存储于 ~/.paimon/hub.json） */
export interface HubState {
  pid: number;
  port: number;
  host: string;
  startedAt: string; // ISO 8601
  /** Hub 访问令牌（Edge / Browser / API 连接时校验） */
  accessToken: string;
  /** 子路径部署前缀（如 /paimon），无子路径时不存储 */
  basePath?: string;
}

// ============================================================
// Edge → Hub 消息
// ============================================================

export type EdgeToHubMessage =
  | EdgeRegisterMessage
  | PingMessage
  | EdgeInstanceRegisterMessage
  | EdgeInstanceEventMessage
  | EdgeInstanceStateMessage
  | EdgeInstanceHistoryMessage
  | EdgeInstanceSessionListMessage
  | EdgeInstanceErrorMessage
  | EdgeInstanceQuitMessage
  | EdgeSpawnResultMessage
  | EdgeBrowseResultMessage
  | EdgeGitWorktreesResultMessage;

/** Edge 自身注册 */
export interface EdgeRegisterMessage {
  type: "edge_register";
  payload: {
    edgeId: string;
    hostname: string;
    /** Edge 所在机器的 home 目录 */
    homedir: string;
  };
}

/** 转发：pi 实例注册（多路复用，带 instanceId） */
export interface EdgeInstanceRegisterMessage {
  type: "instance_register";
  payload: {
    /** Edge 或 Pi 连接恢复时仅同步实例，不重复记录目录使用 */
    restored?: boolean;
    instanceId: InstanceId;
    hostname: string;
    cwd: string;
    model: ModelInfo;
    sessionId?: string;
    sessionName?: string;
    sessionFile?: string;
    /** 当前 session 创建时间（ISO） */
    sessionCreatedAt?: string;
    pid: number;
    piVersion?: string;
    runtimeInfo?: RuntimeInfo;
    status?: InstanceStatus;
    availableModels?: ModelInfo[];
    contextUsage?: ContextUsageInfo;
    gitBranch?: string;
    gitRepoId?: string;
    gitRepoName?: string;
    gitWorktree?: string;
    thinkingLevel?: ThinkingLevel;
    tasks?: Task[];
  };
}

/** 转发：pi 事件 */
export interface EdgeInstanceEventMessage {
  type: "instance_event";
  payload: {
    instanceId: InstanceId;
    event: string;
    data: unknown;
    timestamp: number;
  };
}

/** 转发：pi 状态变更 */
export interface EdgeInstanceStateMessage {
  type: "instance_state";
  payload: {
    instanceId: InstanceId;
    sessionName?: string | null;
    status?: InstanceStatus;
    /** agent 完全结束时携带的本次结果，仅随状态更新传递 */
    settledOutcome?: SettledOutcome;
    contextUsage?: ContextUsageInfo;
    gitBranch?: string | null;
    gitRepoId?: string | null;
    gitRepoName?: string | null;
    gitWorktree?: string | null;
    model?: ModelInfo;
    thinkingLevel?: ThinkingLevel | null;
    tasks?: Task[];
    runtimeInfo?: RuntimeInfo | null;
  };
}

/** 转发：pi 历史响应 */
export interface EdgeInstanceHistoryMessage {
  type: "instance_history";
  payload: InstanceQueryReply<HistoryResult> & { instanceId: InstanceId };
}

/** 实例 session 列表 */
export interface EdgeInstanceSessionListMessage {
  type: "instance_session_list";
  payload: InstanceQueryReply<SessionListResult> & { instanceId: InstanceId };
}

/** 转发：pi 操作失败 */
export interface EdgeInstanceErrorMessage {
  type: "instance_error";
  payload: {
    instanceId: InstanceId;
    message: string;
    action?: string;
  };
}

/** 转发：pi 主动退出 */
export interface EdgeInstanceQuitMessage {
  type: "instance_quit";
  payload: {
    instanceId: InstanceId;
  };
}

/** Spawn 结果回报 */
export interface EdgeSpawnResultMessage {
  type: "spawn_result";
  payload: {
    token: string;
    instanceId?: InstanceId;
    error?: string;
  };
}

/** 目录浏览结果 */
export interface EdgeBrowseResultMessage {
  type: "browse_result";
  payload: {
    token: string;
    /** 实际解析后的父目录（以 / 结尾） */
    parent?: string;
    /** 子目录列表 */
    entries?: BrowseEntry[];
    /** 是否因数量限制而截断 */
    truncated?: boolean;
    /** 错误信息 */
    error?: string;
  };
}

/** 目录浏览条目 */
export interface BrowseEntry {
  /** 目录名 */
  name: string;
  /** 是否检测到 .git（目录或 worktree 文件） */
  isGit?: boolean;
}

/** 目录浏览结果 */
export interface BrowseResult {
  /** 实际解析后的父目录（以 / 结尾） */
  parent: string;
  /** 匹配的子目录列表 */
  entries: BrowseEntry[];
  /** 是否因数量限制而截断 */
  truncated: boolean;
}

/** Git Worktree 单项信息 */
export interface GitWorktreeItem {
  /** 工作区绝对路径 */
  path: string;
  /** 工作区目录名 */
  name: string;
  /** 当前分支名，detached HEAD 显示 HEAD@短哈希，无分支信息为 null */
  branch: string | null;
  /** 是否为主仓库工作区 */
  isMain: boolean;
}

/** Git Worktrees 列表探测结果 */
export interface GitWorktreesResult {
  repoId: string | null;
  repoName: string | null;
  worktrees: GitWorktreeItem[];
}

export const INVALID_WORKTREE_PATH = "INVALID_WORKTREE_PATH";
export const DIRECTORY_UNAVAILABLE = "DIRECTORY_UNAVAILABLE";
export type GitWorktreesErrorCode =
  | typeof INVALID_WORKTREE_PATH
  | typeof DIRECTORY_UNAVAILABLE;

/** Edge 返回 Git Worktrees 探测结果 */
export interface EdgeGitWorktreesResultMessage {
  type: "git_worktrees_result";
  payload: {
    token: string;
    result?: GitWorktreesResult;
    error?: string;
    errorCode?: GitWorktreesErrorCode;
  };
}

/** 工作区持久记录（Hub SQLite） */
export interface WorkspaceRecord {
  id: number;
  edgeId: string;
  cwd: string;
  pinned: boolean;
  pinnedAt: number | null;
  gitRepoId: string | null;
  gitRepoName: string | null;
  lastUsedAt: number;
}

/** 工作区列表更新广播（Hub → Browser） */
export interface HubWorkspacesUpdatedMessage {
  type: "workspaces_updated";
  payload: {
    pinned: WorkspaceRecord[];
    recent: WorkspaceRecord[];
  };
}

// ============================================================
// Hub → Edge 消息
// ============================================================

export type HubToEdgeMessage =
  | HubEdgeRegisteredMessage
  | PongMessage
  | HubEdgePromptMessage
  | HubEdgeSteerMessage
  | HubEdgeAbortMessage
  | HubEdgeSetModelMessage
  | HubEdgeSetThinkingLevelMessage
  | HubEdgeCompactMessage
  | HubEdgeShutdownMessage
  | HubEdgeGetHistoryMessage
  | HubEdgeListSessionsMessage
  | HubEdgeNewSessionMessage
  | HubEdgeSwitchSessionMessage
  | HubEdgeSpawnMessage
  | HubEdgeBrowseMessage
  | HubEdgeGitWorktreesMessage;

/** Edge 注册确认 */
export interface HubEdgeRegisteredMessage {
  type: "edge_registered";
  payload: {
    edgeId: string;
  };
}

/** 转发到 pi：发送用户消息 */
export interface HubEdgePromptMessage {
  type: "prompt";
  payload: {
    instanceId: InstanceId;
    message: string;
    /** 附带的图片列表（base64） */
    images?: ImagePayload[];
  };
}

/** 转发到 pi：发送 steer */
export interface HubEdgeSteerMessage {
  type: "steer";
  payload: {
    instanceId: InstanceId;
    message: string;
  };
}

/** 转发到 pi：中止 */
export interface HubEdgeAbortMessage {
  type: "abort";
  payload: {
    instanceId: InstanceId;
  };
}

/** 转发到 pi：切换模型 */
export interface HubEdgeSetModelMessage {
  type: "set_model";
  payload: {
    instanceId: InstanceId;
    provider: string;
    id: string;
  };
}

/** 转发到 pi：切换思考等级 */
export interface HubEdgeSetThinkingLevelMessage {
  type: "set_thinking_level";
  payload: {
    instanceId: InstanceId;
    level: ThinkingLevel;
  };
}

/** 转发到 pi：触发压缩 */
export interface HubEdgeCompactMessage {
  type: "compact";
  payload: {
    instanceId: InstanceId;
    customInstructions?: string;
  };
}

/** 转发到 pi：优雅退出 */
export interface HubEdgeShutdownMessage {
  type: "shutdown";
  payload: {
    instanceId: InstanceId;
  };
}

/** 转发到 pi：请求历史 */
export interface HubEdgeGetHistoryMessage {
  type: "get_history";
  payload: InstanceQueryParams & { instanceId: InstanceId; token: string };
}

/** 查询实例的 session 列表 */
export interface HubEdgeListSessionsMessage {
  type: "list_sessions";
  payload: SessionListQueryParams & { instanceId: InstanceId; token: string };
}

/** 转发到 pi：创建新 session */
export interface HubEdgeNewSessionMessage {
  type: "new_session";
  payload: {
    instanceId: InstanceId;
  };
}

/** 转发到 pi：切换 session */
export interface HubEdgeSwitchSessionMessage {
  type: "switch_session";
  payload: {
    instanceId: InstanceId;
    path: string;
  };
}

/** Hub 让 Edge spawn 新实例 */
export interface HubEdgeSpawnMessage {
  type: "spawn";
  payload: {
    cwd: string;
    token: string;
  };
}

/** Hub 让 Edge 浏览目录 */
export interface HubEdgeBrowseMessage {
  type: "browse";
  payload: {
    /** 用户输入的路径（可能是完整目录或带前缀的部分路径） */
    path: string;
    token: string;
  };
}

/** Hub 让 Edge 探测指定路径的 Git Worktrees */
export interface HubEdgeGitWorktreesMessage {
  type: "git_worktrees";
  payload: {
    path: string;
    token: string;
  };
}

// ============================================================
// Edge 信息（Hub 侧存储 + 广播给 Browser）
// ============================================================

/** Edge 节点信息 */
export interface EdgeInfo {
  edgeId: string;
  hostname: string;
  /** Edge 所在机器的 home 目录 */
  homedir: string;
  /** 注册时间 */
  connectedAt: number;
  /** 最后心跳时间 */
  lastHeartbeat: number;
}

// ============================================================
// Edge 状态文件结构
// ============================================================

/** Edge daemon 运行时状态（存储于 ~/.paimon/edge.json） */
export interface EdgeState {
  pid: number;
  port: number;
  host: string;
  edgeId: string;
  hubUrl: string;
  /** 上次连接 Hub 使用的访问令牌，旧状态文件可能没有 */
  accessToken?: string;
  startedAt: string; // ISO 8601
}

// ============================================================
// 常量
// ============================================================

export const DEFAULTS = {
  /** Hub 默认端口 */
  PORT: 8080 as number,
  /**
   * 心跳发送间隔 (ms)，Edge 和 Extension 使用。
   * 客户端每隔此时间发送一次 ping。
   */
  HEARTBEAT_INTERVAL: 5_000,
  /**
   * 心跳回复超时 (ms)，Edge 和 Extension 使用。
   * - 客户端：发 ping 后等待 pong 的最长时间，超时则主动断开触发重连。
   * - Hub/Edge 侧：超时窗口 = INTERVAL + TIMEOUT，即允许丢失一次 ping
   *   后仍不断开，仅在连续无心跳超过该窗口才判定断连。
   */
  HEARTBEAT_TIMEOUT: 5_000,
  /**
   * Browser 心跳发送间隔 (ms)。
   * 浏览器后台标签页 timer 会被节流（最慢 ~60s），故 interval 设为 30s，
   * 节流后仍能在 Hub 超时窗口内送达。
   */
  BROWSER_HEARTBEAT_INTERVAL: 30_000,
  /**
   * Browser 心跳 Hub 侧超时 (ms)。
   * 超过此时间未收到 Browser ping 则判定断连。
   * 需大于浏览器最严格节流间隔（~60s）以避免后台标签页误断。
   */
  BROWSER_HEARTBEAT_TIMEOUT: 90_000,
  /**
   * Browser 发 ping 后等待 pong 的超时 (ms)。
   * onmessage 不受浏览器节流影响，pong 可快速到达，故保持较短。
   */
  BROWSER_PONG_TIMEOUT: 10_000,
  /** 实例断连后的保留时间 (ms)，超时才广播 disconnected */
  DISCONNECT_GRACE_PERIOD: 5_000,
  /** 重连退避序列 (ms) */
  RECONNECT_BACKOFF: [1000, 2000, 5000, 10_000, 30_000],
  /** 状态文件目录 */
  STATE_DIR: "~/.paimon",
  /** Hub 状态文件名（JSON，包含 pid/port/host 等） */
  STATE_FILE: "hub.json",
  /** Hub 日志基础名（目录名 & 文件名前缀） */
  HUB_LOG_NAME: "hub",
  /** Hub spawn 的实例运行时文件子目录（日志、FIFO） */
  INSTANCES_DIR: "instances",
  /** 默认 bind 地址（loopback，仅本机可访问） */
  HOST: "127.0.0.1" as string,
  /** Hub spawn 实例后等待其注册的超时 (ms) */
  SPAWN_REGISTER_TIMEOUT: 15_000,
  /** Edge 默认端口 */
  EDGE_PORT: 8033 as number,
  /** Edge 默认 bind 地址 */
  EDGE_HOST: "127.0.0.1" as string,
  /** Edge 连 Hub 的默认 URL */
  EDGE_HUB_URL: "ws://127.0.0.1:8080" as string,
  /** 目录浏览请求超时 (ms) */
  BROWSE_TIMEOUT: 5_000,
  /** Git worktrees 探测超时 (ms) */
  GIT_WORKTREES_TIMEOUT: 5_000,
  /** 最近工作区最大保留数量 */
  RECENT_WORKSPACES_LIMIT: 15,
  /** 历史与会话列表查询超时 (ms) */
  INSTANCE_QUERY_TIMEOUT: 10_000,
  /** 目录浏览最大返回条目数 */
  BROWSE_MAX_ENTRIES: 200,
  /** Edge 状态文件名 */
  EDGE_STATE_FILE: "edge.json" as string,
  /** Edge 日志基础名（目录名 & 文件名前缀） */
  EDGE_LOG_NAME: "edge" as string,
  /** Daemon 日志根子目录 */
  LOGS_DIR: "logs",
  /** 日志文件扩展名 */
  LOG_EXT: ".log",
  /** stdout/stderr 兜底日志后缀 */
  LOG_STD_SUFFIX: ".std",
  /** 单个日志文件最大大小（rotating-file-stream 格式） */
  LOG_MAX_SIZE: "10M",
  /** 保留历史日志文件最大数量 */
  LOG_MAX_FILES: 5,
  /** 是否 gzip 压缩历史日志 */
  LOG_COMPRESS: true,
  /** 实例日志清理扫描间隔 (ms) */
  LOG_CLEANUP_INTERVAL: 3_600_000,
  /** 无 pidfile 的历史遗留日志过期时间 (ms) */
  LOG_LEGACY_MAX_AGE: 7 * 24 * 3_600_000,
} as const;
