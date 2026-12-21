import { getMessage } from "../generated/messages";
import type {
  ViewConnectionStatus,
  ViewErrorInfo,
} from "../view/viewStore";
import { ConversationIcon } from "./Icons";
import type { ProjectOption } from "./shellData";

export interface ShellHeaderProps {
  projects: readonly ProjectOption[];
  projectFocus: string | null;
  conversationActive: boolean;
  onProjectFocusChange: (focus: string | null) => void;
  onOpenConversation: () => void;
  hubName?: string | null;
  connectionStatus?: ViewConnectionStatus;
  error?: ViewErrorInfo | null;
}

export default function ShellHeader({
  projects,
  projectFocus,
  conversationActive,
  onProjectFocusChange,
  onOpenConversation,
  hubName,
  connectionStatus,
  error,
}: ShellHeaderProps) {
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
      {error !== null && error !== undefined ? (
        <div className="shell-view-error" role="alert" data-view-error="">
          {getMessage("view.error.generic")}
        </div>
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
