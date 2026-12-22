import type { ConversationViewState } from "../shell/viewState";
import type { ConversationItem } from "./conversationWire";

export const CONVERSATION_PIN_THRESHOLD = 24;

export interface ConversationScrollMetrics {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

export interface ConversationRestoreMetrics {
  scrollHeight: number;
  clientHeight: number;
}

export function clampConversationScrollTop(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): number {
  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  if (!Number.isFinite(scrollTop)) {
    return 0;
  }
  return Math.min(Math.max(0, scrollTop), maxScroll);
}

export function computePinnedToBottom(
  metrics: ConversationScrollMetrics,
  threshold: number = CONVERSATION_PIN_THRESHOLD,
): boolean {
  const maxScroll = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
  if (maxScroll <= 0) {
    return true;
  }
  return (
    metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight <= threshold
  );
}

export function computeRestoredConversationView(
  view: ConversationViewState,
  metrics: ConversationRestoreMetrics,
): ConversationViewState {
  const maxScroll = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
  if (maxScroll <= 0) {
    return { scrollTop: 0, pinnedToBottom: true };
  }
  if (view.pinnedToBottom) {
    return { scrollTop: maxScroll, pinnedToBottom: true };
  }
  return {
    scrollTop: clampConversationScrollTop(
      view.scrollTop,
      metrics.scrollHeight,
      metrics.clientHeight,
    ),
    pinnedToBottom: false,
  };
}

export function computeScrollViewPatch(
  view: ConversationViewState,
  metrics: ConversationScrollMetrics,
  threshold: number = CONVERSATION_PIN_THRESHOLD,
): Partial<ConversationViewState> | null {
  const maxScroll = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
  const effectiveScrollTop = maxScroll <= 0 ? 0 : metrics.scrollTop;
  const scrollTop = Math.round(
    clampConversationScrollTop(
      effectiveScrollTop,
      metrics.scrollHeight,
      metrics.clientHeight,
    ),
  );
  const pinnedToBottom = computePinnedToBottom(
    { ...metrics, scrollTop: effectiveScrollTop },
    threshold,
  );
  if (
    scrollTop === Math.round(view.scrollTop) &&
    pinnedToBottom === view.pinnedToBottom
  ) {
    return null;
  }
  return { scrollTop, pinnedToBottom };
}

export function countNewConversationMessages(
  previous: readonly ConversationItem[],
  next: readonly ConversationItem[],
): number {
  const previousMessageIds = new Set<string>();
  for (const item of previous) {
    if (item.kind === "message") {
      previousMessageIds.add(item.id);
    }
  }

  let count = 0;
  for (const item of next) {
    if (item.kind === "message" && !previousMessageIds.has(item.id)) {
      count += 1;
    }
  }
  return count;
}

export function reduceUnseenMessageCount(
  current: number,
  newMessageCount: number,
  pinnedToBottom: boolean,
): number {
  if (pinnedToBottom) {
    return 0;
  }
  const safeCurrent = Number.isFinite(current)
    ? Math.max(0, Math.floor(current))
    : 0;
  const safeAdded = Number.isFinite(newMessageCount)
    ? Math.max(0, Math.floor(newMessageCount))
    : 0;
  return safeCurrent + safeAdded;
}
