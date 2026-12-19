import { getMessage } from "../generated/messages";
import { ConversationIcon } from "./Icons";
import type { ProjectOption } from "./shellData";

interface ShellHeaderProps {
  projects: readonly ProjectOption[];
  projectFocus: string | null;
  conversationActive: boolean;
  onProjectFocusChange: (focus: string | null) => void;
  onOpenConversation: () => void;
}

export default function ShellHeader({
  projects,
  projectFocus,
  conversationActive,
  onProjectFocusChange,
  onOpenConversation,
}: ShellHeaderProps) {
  return (
    <header className="shell-header">
      <span className="shell-brand">{getMessage("app.title")}</span>
      <label className="shell-project-focus">
        <span className="shell-visually-hidden">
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
