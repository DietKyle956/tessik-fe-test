import type { ReactNode } from "react";

import { getMessage } from "../generated/messages";
import { formatReplyTimestamp } from "../lib/format";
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
}: ConversationStageProps) {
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
      className="conversation-stage"
      data-conversation-stage=""
      data-conversation-status={status}
      role="region"
      aria-label={getMessage("conversation.region")}
    >
      {content}
    </div>
  );
}
