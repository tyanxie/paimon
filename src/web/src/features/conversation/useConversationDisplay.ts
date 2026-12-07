import { useMemo } from "react";
import type { InstanceStatus } from "../../../../protocol/types";
import { isRecord } from "../../utils/typeGuards";
import {
  getSessionEntryRenderKey,
  type ConversationExecution,
  type ConversationItem,
  type ConversationReply,
  type ConversationSource,
  type ConversationThinking,
  type ConversationToolState,
  type SessionEntry,
  type ToolExecutionState,
  type ToolPresentation,
  type ToolResult,
} from "./types";

/** 从原始条目派生展示分组，分页与滚动继续使用原始 entries。 */
export function useConversationDisplay(
  entries: readonly SessionEntry[],
  toolExecutions: ReadonlyMap<string, ToolExecutionState>,
  streamingEntry: SessionEntry | null,
  status?: InstanceStatus,
  liveToolCallIds: ReadonlySet<string> = EMPTY_TOOL_CALL_IDS,
): ConversationItem[] {
  return useMemo(
    () =>
      buildConversationItems(
        entries,
        toolExecutions,
        streamingEntry,
        status,
        liveToolCallIds,
      ),
    [entries, toolExecutions, streamingEntry, status, liveToolCallIds],
  );
}

const EMPTY_TOOL_CALL_IDS = new Set<string>();

function normalizeToolResult(
  value: unknown,
  isError = false,
  durationMs?: number,
): ToolResult {
  const result = isRecord(value) ? value : null;
  const content = result?.content;
  return {
    content: Array.isArray(content)
      ? content
          .flatMap((block: unknown) =>
            isRecord(block) &&
            block.type === "text" &&
            typeof block.text === "string"
              ? [block.text]
              : [],
          )
          .join("\n")
      : String(content ?? ""),
    details: isRecord(result?.details) ? result.details : undefined,
    isError,
    durationMs,
  };
}

function getToolPresentation(state: ConversationToolState): ToolPresentation {
  if (state.status === "completed" || state.status === "error") {
    return {
      status: state.status,
      result: normalizeToolResult(
        state.result,
        state.status === "error",
        state.durationMs,
      ),
    };
  }
  if (state.status === "running") {
    return {
      status: state.status,
      result:
        state.execution.partialResult != null
          ? normalizeToolResult(state.execution.partialResult)
          : null,
      startedAt: state.execution.startedAt,
    };
  }
  return { status: state.status, result: null };
}

function getToolState(
  toolCallId: string,
  entry: SessionEntry,
  results: ReadonlyMap<string, SessionEntry>,
  toolExecutions: ReadonlyMap<string, ToolExecutionState>,
  status: InstanceStatus | undefined,
  pending: boolean,
): ConversationToolState {
  const resultEntry = results.get(toolCallId);
  if (resultEntry?.message) {
    const message = resultEntry.message;
    return {
      status: message.isError === true ? "error" : "completed",
      result: message,
      resultEntry,
      durationMs:
        typeof message.durationMs === "number" ? message.durationMs : undefined,
    };
  }

  const execution = toolExecutions.get(toolCallId);
  if (execution?.status === "completed") {
    return {
      status: execution.isError ? "error" : "completed",
      result: execution.result,
      durationMs: execution.durationMs,
    };
  }
  if (
    entry.message?.stopReason === "aborted" ||
    entry.message?.stopReason === "error"
  ) {
    return { status: "aborted" };
  }
  if (execution?.status === "running" && status !== "idle") {
    return { status: "running", execution };
  }
  if (pending && status !== "idle") return { status: "pending" };
  return { status: "unknown" };
}

function buildConversationItems(
  entries: readonly SessionEntry[],
  toolExecutions: ReadonlyMap<string, ToolExecutionState>,
  streamingEntry: SessionEntry | null,
  status: InstanceStatus | undefined,
  liveToolCallIds: ReadonlySet<string>,
): ConversationItem[] {
  // 先索引结果，跨正文和系统事件的结果仍归属于原工具。
  const results = new Map<string, SessionEntry>();
  for (const entry of entries) {
    const message = entry.message;
    if (
      entry.type === "message" &&
      message?.role === "toolResult" &&
      typeof message.toolCallId === "string" &&
      !results.has(message.toolCallId)
    ) {
      results.set(message.toolCallId, entry);
    }
  }

  const items: ConversationItem[] = [];
  const toolOwners = new Map<string, ConversationReply>();
  let userEntryKey: string | undefined;
  let reply: ConversationReply | undefined;
  let execution: ConversationExecution | undefined;
  let thinking: ConversationThinking | undefined;
  let replyBoundary: string | undefined;

  function ensureReply(entry: SessionEntry): ConversationReply {
    if (!reply) {
      reply = {
        type: "reply",
        key: `reply:${replyBoundary ?? userEntryKey ?? getSessionEntryRenderKey(entry)}`,
        userEntryKey,
        entries: [],
        parts: [],
      };
      items.push(reply);
    }
    return reply;
  }

  function ensureExecution(source: ConversationSource): ConversationExecution {
    if (!execution) {
      execution = {
        type: "execution",
        key: `execution:${source.key}`,
        items: [],
        counts: {
          pending: 0,
          running: 0,
          completed: 0,
          error: 0,
          aborted: 0,
          unknown: 0,
        },
      };
      ensureReply(source.entry).parts.push(execution);
    }
    return execution;
  }

  for (const entry of entries) {
    if (entry.type === "compaction" || entry.type === "branch_summary") {
      const event = {
        type: "system" as const,
        key: getSessionEntryRenderKey(entry),
        entry,
      };
      items.push(event);
      replyBoundary = event.key;
      reply = undefined;
      execution = undefined;
      thinking = undefined;
      continue;
    }
    if (entry.type !== "message" || !entry.message) continue;
    const message = entry.message;
    if (message.role === "user") {
      userEntryKey = getSessionEntryRenderKey(entry);
      items.push({ type: "user", key: userEntryKey, entry });
      reply = undefined;
      replyBoundary = undefined;
      execution = undefined;
      thinking = undefined;
      continue;
    }
    if (message.role === "toolResult") {
      if (typeof message.toolCallId === "string") {
        toolOwners.get(message.toolCallId)?.entries.push(entry);
      }
      continue;
    }
    if (message.role !== "assistant") continue;

    const currentReply = ensureReply(entry);
    currentReply.entries.push(entry);
    const entryKey = getSessionEntryRenderKey(entry);
    const blocks: unknown[] = Array.isArray(message.content)
      ? message.content
      : typeof message.content === "string"
        ? [{ type: "text", text: message.content }]
        : [];

    for (const [blockIndex, block] of blocks.entries()) {
      if (!isRecord(block)) continue;
      const source: ConversationSource = {
        key: `${entryKey}:block:${blockIndex}`,
        entry,
        blockIndex,
        streaming: entry === streamingEntry && blockIndex === blocks.length - 1,
      };
      if (block.type === "text" && typeof block.text === "string") {
        if (!block.text.trim()) continue;
        currentReply.parts.push({
          type: "text",
          key: source.key,
          source,
          content: block.text,
        });
        execution = undefined;
        thinking = undefined;
      } else if (
        block.type === "thinking" &&
        typeof block.thinking === "string"
      ) {
        if (!block.thinking.trim()) continue;
        execution = undefined;
        if (thinking) {
          thinking.content = `${thinking.content}\n\n${block.thinking}`;
          thinking.source = {
            ...thinking.source,
            streaming: thinking.source.streaming || source.streaming,
          };
        } else {
          thinking = {
            type: "thinking",
            key: source.key,
            source,
            content: block.thinking,
          };
          currentReply.parts.push(thinking);
        }
      } else if (
        block.type === "toolCall" &&
        typeof block.id === "string" &&
        typeof block.name === "string"
      ) {
        if (toolOwners.has(block.id)) continue;
        toolOwners.set(block.id, currentReply);
        thinking = undefined;
        const group = ensureExecution(source);
        const state = getToolState(
          block.id,
          entry,
          results,
          toolExecutions,
          streamingEntry ? "streaming" : status,
          entry === streamingEntry || liveToolCallIds.has(block.id),
        );
        group.items.push({
          type: "tool",
          key: `tool:${block.id}`,
          source,
          toolCallId: block.id,
          name: block.name,
          args: isRecord(block.arguments) ? block.arguments : {},
          state,
          presentation: getToolPresentation(state),
        });
        group.counts[state.status] += 1;
      }
    }

    if (
      (message.stopReason === "error" || message.stopReason === "aborted") &&
      typeof message.errorMessage === "string" &&
      message.errorMessage
    ) {
      currentReply.parts.push({
        type: "error",
        key: `${entryKey}:error`,
        source: {
          key: entryKey,
          entry,
          streaming: entry === streamingEntry,
        },
        content: message.errorMessage,
        stopReason: message.stopReason,
      });
      execution = undefined;
      thinking = undefined;
    }
    if (message.stopReason === "aborted" || message.stopReason === "error") {
      for (const part of currentReply.parts) {
        if (part.type !== "execution") continue;
        for (const item of part.items) {
          if (!["pending", "running", "unknown"].includes(item.state.status))
            continue;
          part.counts[item.state.status] -= 1;
          item.state = { status: "aborted" };
          item.presentation = getToolPresentation(item.state);
          part.counts.aborted += 1;
        }
      }
    }
  }

  return items;
}
