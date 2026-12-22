import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { getMessage } from "../generated/messages";
import { formatReplyTimestamp } from "../lib/format";
import {
  DEFAULT_CONVERSATION_VIEW_STATE,
  type ConversationViewState,
} from "../shell/viewState";
import type {
  ConversationItem,
  ConversationMarkerItem,
  ConversationMessageItem,
  ConversationSpeaker,
  ConversationStatus,
} from "./conversationWire";

export const CONVERSATION_PIN_THRESHOLD = 4;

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

export interface ConversationStageProps {
  items: readonly ConversationItem[];
  status: ConversationStatus;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  viewState?: ConversationViewState;
  onViewStateChange?: (patch: Partial<ConversationViewState>) => void;
}

function speakerLabel(speaker: ConversationSpeaker): string {
  return speaker === "citizen"
    ? getMessage("conversation.speaker.citizen")
    : getMessage("conversation.speaker.mind");
}

function markerLabel(marker: ConversationMarkerItem): string {
  switch (marker.marker) {
    case "turn_failed":
      return getMessage("conversation.marker.turnFailed");
    case "context_compacted":
      return getMessage("conversation.marker.contextCompacted");
    case "model_changed":
      return getMessage("conversation.marker.modelChanged");
    case "notice":
      return marker.text !== undefined && marker.text.length > 0
        ? marker.text
        : getMessage("conversation.marker.notice");
  }
}

function liveStatusLabel(status: ConversationStatus): string {
  switch (status) {
    case "busy":
      return getMessage("conversation.status.busy");
    case "compacting":
      return getMessage("conversation.status.compacting");
    case "exited":
      return getMessage("conversation.status.exited");
    case "idle":
      return "";
  }
}

function renderMessageItem(item: ConversationMessageItem): ReactNode {
  const formattedTimestamp =
    item.createdAt !== undefined
      ? formatReplyTimestamp(item.createdAt)
      : null;

  return (
    <li
      key={item.id}
      className={`conversation-item conversation-item-${item.speaker}`}
      data-conversation-item="message"
      data-conversation-speaker={item.speaker}
      data-message-id={item.id}
      data-conversation-streaming={item.streaming === true ? "true" : undefined}
    >
      <div className="conversation-meta">
        <span className="conversation-speaker">
          {speakerLabel(item.speaker)}
        </span>
        {formattedTimestamp !== null ? (
          <time
            className="conversation-time"
            data-conversation-time=""
            dateTime={item.createdAt}
          >
            {formattedTimestamp}
          </time>
        ) : null}
      </div>
      <p className="conversation-message-text">{item.text}</p>
    </li>
  );
}

function renderMarkerItem(item: ConversationMarkerItem): ReactNode {
  return (
    <li
      key={item.id}
      className="conversation-marker"
      data-conversation-item="marker"
      data-conversation-marker={item.marker}
    >
      <span className="conversation-marker-text">{markerLabel(item)}</span>
    </li>
  );
}

export default function ConversationStage({
  items,
  status,
  loading = false,
  error = false,
  onRetry,
  viewState,
  onViewStateChange,
}: ConversationStageProps) {
  const controlled = viewState !== undefined;
  const [localViewState, setLocalViewState] = useState<ConversationViewState>(
    () => ({ ...DEFAULT_CONVERSATION_VIEW_STATE }),
  );
  const currentViewState = viewState ?? localViewState;
  const viewStateRef = useRef<ConversationViewState>(currentViewState);
  viewStateRef.current = currentViewState;
  const onViewStateChangeRef = useRef(onViewStateChange);
  onViewStateChangeRef.current = onViewStateChange;
  const controlledRef = useRef(controlled);
  controlledRef.current = controlled;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const restoringRef = useRef(false);
  const releaseFrameRef = useRef<number | null>(null);

  const applyViewState = useCallback(
    (patch: Partial<ConversationViewState>) => {
      const previous = viewStateRef.current;
      const next: ConversationViewState = { ...previous, ...patch };
      if (
        next.scrollTop === previous.scrollTop &&
        next.pinnedToBottom === previous.pinnedToBottom
      ) {
        return;
      }
      viewStateRef.current = next;
      onViewStateChangeRef.current?.(patch);
      if (!controlledRef.current) {
        setLocalViewState(next);
      }
    },
    [],
  );

  const beginProgrammaticScroll = useCallback(() => {
    restoringRef.current = true;
    if (typeof window === "undefined") {
      restoringRef.current = false;
      return;
    }
    const requestFrame = window.requestAnimationFrame;
    if (typeof requestFrame !== "function") {
      restoringRef.current = false;
      return;
    }
    if (releaseFrameRef.current !== null) {
      window.cancelAnimationFrame?.(releaseFrameRef.current);
    }
    releaseFrameRef.current = requestFrame(() => {
      releaseFrameRef.current = null;
      restoringRef.current = false;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (releaseFrameRef.current !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame?.(releaseFrameRef.current);
      }
      releaseFrameRef.current = null;
      restoringRef.current = false;
    };
  }, []);

  useEffect(() => {
    const element = stageRef.current;
    if (element === null) {
      return;
    }
    if (element.clientHeight === 0 && element.scrollHeight === 0) {
      return;
    }
    const current = viewStateRef.current;
    const next = computeRestoredConversationView(current, {
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    });
    if (Math.round(element.scrollTop) !== Math.round(next.scrollTop)) {
      beginProgrammaticScroll();
      element.scrollTop = next.scrollTop;
    }
    const patch: Partial<ConversationViewState> = {};
    const appliedScrollTop = Math.round(element.scrollTop);
    if (appliedScrollTop !== Math.round(current.scrollTop)) {
      patch.scrollTop = appliedScrollTop;
    }
    if (next.pinnedToBottom !== current.pinnedToBottom) {
      patch.pinnedToBottom = next.pinnedToBottom;
    }
    if (patch.scrollTop !== undefined || patch.pinnedToBottom !== undefined) {
      applyViewState(patch);
    }
  }, [items, status, loading, error, applyViewState, beginProgrammaticScroll]);

  const handleScroll = useCallback(() => {
    const element = stageRef.current;
    if (element === null || restoringRef.current) {
      return;
    }
    const patch = computeScrollViewPatch(viewStateRef.current, {
      scrollHeight: element.scrollHeight,
      scrollTop: element.scrollTop,
      clientHeight: element.clientHeight,
    });
    if (patch !== null) {
      applyViewState(patch);
    }
  }, [applyViewState]);

  let content: ReactNode;

  if (error) {
    content = (
      <div
        className="conversation-error"
        data-conversation-error=""
        role="alert"
      >
        <p className="conversation-error-text">
          {getMessage("conversation.error")}
        </p>
        {onRetry !== undefined ? (
          <button
            type="button"
            className="conversation-retry"
            data-conversation-retry=""
            onClick={onRetry}
          >
            {getMessage("conversation.retry")}
          </button>
        ) : null}
      </div>
    );
  } else if (loading) {
    content = (
      <p
        className="conversation-quiet"
        data-conversation-loading=""
        role="status"
        aria-live="polite"
      >
        {getMessage("conversation.loading")}
      </p>
    );
  } else if (items.length === 0 && status === "idle") {
    content = (
      <p className="conversation-empty" data-conversation-empty="">
        {getMessage("conversation.empty")}
      </p>
    );
  } else {
    content = (
      <>
        <ol
          className="conversation-list"
          data-conversation-list=""
          aria-label={getMessage("conversation.region")}
        >
          {items.map((item) =>
            item.kind === "message"
              ? renderMessageItem(item)
              : renderMarkerItem(item),
          )}
        </ol>
        {status !== "idle" ? (
          <p
            className="conversation-live-status"
            role="status"
            aria-live="polite"
            data-conversation-live-status={status}
          >
            {liveStatusLabel(status)}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <div
      ref={stageRef}
      className="conversation-stage"
      data-conversation-stage=""
      data-conversation-status={status}
      role="region"
      aria-label={getMessage("conversation.region")}
      onScroll={handleScroll}
    >
      {content}
    </div>
  );
}
