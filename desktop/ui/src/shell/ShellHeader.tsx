import type { RefObject } from "react";

import { formatMessage, getMessage, type MessageId } from "../generated/messages";
import type {
  ViewConnectionStatus,
  ViewErrorInfo,
} from "../view/viewStore";
import { ConversationIcon, PanelRightIcon } from "./Icons";
import type { ProjectOption } from "./shellData";

export interface ShellHeaderProps {
  projects: readonly ProjectOption[];
  projectFocus: string | null;
  conversationActive: boolean;
  onProjectFocusChange: (focus: string | null) => void;
  onOpenConversation: () => void;
  contentRailOpen?: boolean;
  onToggleContentRail?: () => void;
  openCardCount?: number;
  contentToggleRef?: RefObject<HTMLButtonElement | null>;
  onRetryConnection?: () => void;
  hubName?: string | null;
  connectionStatus?: ViewConnectionStatus;
  error?: ViewErrorInfo | null;
}

type ConnectionDisplayState = "connected" | "reconnecting" | "offline" | "connecting";

const CONNECTION_DISPLAY_STATE: Record<ViewConnectionStatus, ConnectionDisplayState> = {
  live: "connected",
  reconnecting: "reconnecting",
  resyncing: "reconnecting",
  error: "offline",
  idle: "connecting",
  loading_snapshot: "connecting",
  connecting: "connecting",
};

const CONNECTION_STATE_LABELS: Record<ConnectionDisplayState, MessageId> = {
  connected: "shell.rail.status.live",
  reconnecting: "shell.rail.status.reconnecting",
  offline: "shell.rail.status.offline",
  connecting: "shell.rail.status.connecting",
};

export default function ShellHeader({
  projects,
  projectFocus,
  conversationActive,
  onProjectFocusChange,
  onOpenConversation,
  contentRailOpen = false,
  onToggleContentRail,
  openCardCount = 0,
  contentToggleRef,
  onRetryConnection,
  hubName,
  connectionStatus,
  error,
}: ShellHeaderProps) {
  const connectionState = CONNECTION_DISPLAY_STATE[connectionStatus ?? "idle"];
  return (
    <header
      className="shell-header"
      data-connection-status={connectionStatus ?? "idle"}
    >
      <div className="shell-header-left">
        <span className="shell-header-identity">
          <span className="shell-brand">{getMessage("app.title")}</span>
          {hubName !== null && hubName !== undefined && hubName.length > 0 ? (
            <span className="shell-hub-name" data-hub-name="">
              {hubName}
            </span>
          ) : null}
        </span>
        <label className="shell-project-focus">
          <span className="shell-project-focus-label">
            {getMessage("shell.header.projectFocus")}
          </span>
          <select
            className="shell-project-focus-select"
            data-project-focus=""
            value={projectFocus ?? ""}
            onChange={(event) =>
              onProjectFocusChange(
                event.target.value === "" ? null : event.target.value,
              )
            }
          >
            <option value="">{getMessage("shell.project.all")}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div
        className="shell-connection"
        data-connection-control=""
        data-connection-state={connectionState}
        role="status"
        aria-live="polite"
        aria-label={getMessage("shell.connection.label")}
      >
        <span className="shell-connection-dot" aria-hidden="true" />
        <span className="shell-connection-label" data-connection-label="">
          {getMessage(CONNECTION_STATE_LABELS[connectionState])}
        </span>
        {connectionState === "offline" ? (
          <button
            type="button"
            className="shell-connection-retry"
            data-connection-retry=""
            onClick={() => onRetryConnection?.()}
          >
            {getMessage("shell.connection.retry")}
          </button>
        ) : null}
      </div>
      {error !== null && error !== undefined ? (
        <div className="shell-view-error" role="alert" data-view-error="">
          {getMessage("view.error.generic")}
        </div>
      ) : null}
      {onToggleContentRail !== undefined ? (
        <button
          ref={contentToggleRef}
          className="shell-content-toggle"
          type="button"
          data-content-toggle=""
          aria-expanded={contentRailOpen}
          aria-controls="shell-content-rail"
          aria-label={formatMessage("shell.content.toggleAria", {
            count: openCardCount,
          })}
          onClick={onToggleContentRail}
        >
          <PanelRightIcon className="shell-content-toggle-icon" />
          <span className="shell-content-toggle-label">
            {getMessage("shell.content.toggleLabel")}
          </span>
          <span
            className="shell-content-toggle-badge"
            data-content-toggle-badge=""
            aria-hidden="true"
          >
            {openCardCount}
          </span>
        </button>
      ) : null}
      <button
        className="shell-header-conversation"
        type="button"
        data-open-conversation=""
        aria-pressed={conversationActive}
        onClick={onOpenConversation}
      >
        <ConversationIcon className="shell-header-conversation-icon" />
        <span>{getMessage("shell.destination.conversation")}</span>
      </button>
    </header>
  );
}
