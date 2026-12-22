import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { formatMessage, getMessage } from "../generated/messages";
import { formatReplyTimestamp } from "../lib/format";
import {
  DEFAULT_CONVERSATION_VIEW_STATE,
  type ConversationViewState,
} from "../shell/viewState";
import {
  computeRestoredConversationView,
  computeScrollViewPatch,
  countNewConversationMessages,
  reduceUnseenMessageCount,
} from "./conversationFollow";
import type {
  ConversationItem,
  ConversationMarkerItem,
  ConversationMessageItem,
  ConversationSpeaker,
  ConversationStatus,
} from "./conversationWire";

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
  const contentRef = useRef<HTMLDivElement | null>(null);
  const previousItemsRef = useRef<readonly ConversationItem[]>(items);
  const restoringRef = useRef(false);
  const releaseFrameRef = useRef<number | null>(null);
  const [unseenCount, setUnseenCount] = useState(0);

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

  const scrollToBottom = useCallback(() => {
    const element = stageRef.current;
    if (element === null) {
      return;
    }
    const maxScroll = Math.max(0, element.scrollHeight - element.clientHeight);
    if (Math.round(element.scrollTop) !== Math.round(maxScroll)) {
      beginProgrammaticScroll();
      element.scrollTop = maxScroll;
    }
    const appliedScrollTop = Math.round(element.scrollTop);
    const current = viewStateRef.current;
    const patch: Partial<ConversationViewState> = {};
    if (appliedScrollTop !== Math.round(current.scrollTop)) {
      patch.scrollTop = appliedScrollTop;
    }
    if (!current.pinnedToBottom) {
      patch.pinnedToBottom = true;
    }
    if (patch.scrollTop !== undefined || patch.pinnedToBottom !== undefined) {
      applyViewState(patch);
    }
  }, [applyViewState, beginProgrammaticScroll]);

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

  useEffect(() => {
    const previous = previousItemsRef.current;
    previousItemsRef.current = items;
    if (previous === items) {
      return;
    }
    const newMessageCount = countNewConversationMessages(previous, items);
    if (newMessageCount === 0) {
      return;
    }
    setUnseenCount((current) =>
      reduceUnseenMessageCount(
        current,
        newMessageCount,
        viewStateRef.current.pinnedToBottom,
      ),
    );
  }, [items]);

  useEffect(() => {
    if (currentViewState.pinnedToBottom) {
      setUnseenCount((current) => (current === 0 ? current : 0));
    }
  }, [currentViewState.pinnedToBottom]);

  useEffect(() => {
    const handleResize = () => {
      if (viewStateRef.current.pinnedToBottom) {
        scrollToBottom();
      }
    };

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(handleResize);
      if (stageRef.current !== null) {
        observer.observe(stageRef.current);
      }
      if (contentRef.current !== null) {
        observer.observe(contentRef.current);
      }
      return () => {
        observer.disconnect();
      };
    }

    if (
      typeof window !== "undefined" &&
      typeof window.addEventListener === "function"
    ) {
      window.addEventListener("resize", handleResize);
      return () => {
        window.removeEventListener("resize", handleResize);
      };
    }

    return undefined;
  }, [scrollToBottom]);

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
    if (patch === null) {
      return;
    }
    applyViewState(patch);
    if (patch.pinnedToBottom === true) {
      setUnseenCount(0);
    }
  }, [applyViewState]);

  const handleJumpToLatest = useCallback(() => {
    setUnseenCount(0);
    scrollToBottom();
    const element = stageRef.current;
    if (element !== null && typeof element.focus === "function") {
      element.focus({ preventScroll: true });
    }
  }, [scrollToBottom]);

  const pinnedToBottom = currentViewState.pinnedToBottom;
  const unseenLabel =
    unseenCount <= 0
      ? ""
      : unseenCount === 1
        ? getMessage("conversation.newMessageCount")
        : formatMessage("conversation.newMessagesCount", {
            count: unseenCount,
          });
  const jumpAriaLabel =
    unseenCount <= 0
      ? getMessage("conversation.jumpToLatest")
      : unseenCount === 1
        ? getMessage("conversation.jumpToLatestAriaOne")
        : formatMessage("conversation.jumpToLatestAria", {
            count: unseenCount,
          });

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
    <div className="conversation-shell" data-conversation-shell="">
      <div
        ref={stageRef}
        className="conversation-stage"
        data-conversation-stage=""
        data-conversation-status={status}
        role="region"
        aria-label={getMessage("conversation.region")}
        tabIndex={0}
        onScroll={handleScroll}
      >
        <div
          ref={contentRef}
          className="conversation-content"
          data-conversation-content=""
        >
          {content}
        </div>
      </div>
      {!pinnedToBottom ? (
        <>
          <button
            type="button"
            className="conversation-jump-to-latest"
            data-conversation-jump-to-latest=""
            data-conversation-unseen-count={String(unseenCount)}
            aria-label={jumpAriaLabel}
            onClick={handleJumpToLatest}
          >
            {getMessage("conversation.jumpToLatest")}
            {unseenCount > 0 ? (
              <span data-conversation-unseen-label="">{unseenLabel}</span>
            ) : null}
          </button>
          <p
            className="conversation-unseen-status sr-only"
            role="status"
            aria-live="polite"
            data-conversation-unseen-status=""
          >
            {unseenCount > 0 ? unseenLabel : ""}
          </p>
        </>
      ) : null}
    </div>
  );
}
