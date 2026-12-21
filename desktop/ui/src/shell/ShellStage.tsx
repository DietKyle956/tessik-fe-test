import type { ReactNode } from "react";

import {
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "../cards/cardWire";
import { getMessage, type MessageId } from "../generated/messages";
import ParticleStage from "../particles/ParticleStage";
import type { ParticleState } from "../particles/types";
import {
  filterActivityByProject,
  filterTasksByProject,
  type ShellActivityItem,
  type ShellTaskItem,
} from "./shellData";
import { isComposerVisible, type ShellView } from "./shellState";

export interface ShellStageProps {
  view: ShellView;
  projectFocus: string | null;
  tasks: readonly ShellTaskItem[];
  activity: readonly ShellActivityItem[];
  particleState: ParticleState;
  composer?: ReactNode;
  cardsContent?: ReactNode;
  tasksContent?: ReactNode;
  activityContent?: ReactNode;
  conversationContent?: ReactNode;
  settingsSection?: SettingsSection;
}

const SETTINGS_SECTION_LABELS: Record<SettingsSection, MessageId> = {
  general: "settings.section.general",
  modelRoles: "settings.section.modelRoles",
  providers: "settings.section.providers",
  projects: "settings.section.projects",
  devices: "settings.section.devices",
  data: "settings.section.data",
};

const VIEW_HEADINGS: Record<ShellView, MessageId> = {
  cards: "shell.destination.cards",
  tasks: "shell.destination.tasks",
  activity: "shell.destination.activity",
  settings: "shell.destination.settings",
  conversation: "shell.destination.conversation",
};

export default function ShellStage({
  view,
  projectFocus,
  tasks,
  activity,
  particleState,
  composer,
  cardsContent,
  tasksContent,
  activityContent,
  conversationContent,
  settingsSection,
}: ShellStageProps) {
  const headingLabel = getMessage(VIEW_HEADINGS[view]);

  let body: ReactNode = null;
  switch (view) {
    case "cards": {
      body = cardsContent ?? (
        <p className="shell-stage-empty" data-stage-empty="">
          {getMessage("shell.stage.cards.empty")}
        </p>
      );
      break;
    }
    case "tasks": {
      if (tasksContent !== undefined) {
        body = tasksContent;
        break;
      }
      const visibleTasks = filterTasksByProject(tasks, projectFocus);
      body =
        visibleTasks.length === 0 ? (
          <p className="shell-stage-empty" data-stage-empty="">
            {getMessage("shell.stage.tasks.empty")}
          </p>
        ) : (
          <ul className="shell-list" data-tasks-list="">
            {visibleTasks.map((task) => (
              <li key={task.id} data-task-id={task.id}>
                {task.title}
              </li>
            ))}
          </ul>
        );
      break;
    }
    case "activity": {
      if (activityContent !== undefined) {
        body = activityContent;
        break;
      }
      const visibleActivity = filterActivityByProject(activity, projectFocus);
      body =
        visibleActivity.length === 0 ? (
          <p className="shell-stage-empty" data-stage-empty="">
            {getMessage("shell.stage.activity.empty")}
          </p>
        ) : (
          <ul className="shell-list" data-activity-list="">
            {visibleActivity.map((item) => (
              <li key={item.id} data-activity-id={item.id}>
                {item.text}
              </li>
            ))}
          </ul>
        );
      break;
    }
    case "conversation":
      body =
        conversationContent ?? (
          <p className="shell-stage-empty" data-stage-empty="">
            {getMessage("shell.stage.conversation.empty")}
          </p>
        );
      break;
    case "settings":
      body = (
        <div className="settings-placeholder" data-settings-placeholder="">
          <p className="settings-placeholder-description">
            {getMessage("settings.placeholder.description")}
          </p>
          <ol className="settings-placeholder-sections">
            {SETTINGS_SECTIONS.map((section) => (
              <li key={section} data-settings-planned={section}>
                {getMessage(SETTINGS_SECTION_LABELS[section])}
              </li>
            ))}
          </ol>
          <p
            className="settings-placeholder-status"
            data-settings-placeholder-status=""
          >
            {getMessage("settings.placeholder.status")}
          </p>
        </div>
      );
      break;
  }

  return (
    <>
      <main className="shell-stage" data-shell-view={view}>
        <div className="shell-particles">
          <ParticleStage state={particleState} />
        </div>
        {isComposerVisible(view) ? (
          <div
            className="shell-composer-region"
            data-composer-region=""
            aria-label={getMessage("shell.composer.region")}
          >
            {composer}
          </div>
        ) : null}
      </main>
      <aside
        className="shell-content-rail"
        id="shell-content-rail"
        data-shell-content-rail=""
      >
        <section
          className="shell-stage-content"
          data-shell-destination={view}
          data-settings-section={
            view === "settings" && settingsSection !== undefined
              ? settingsSection
              : undefined
          }
          aria-label={headingLabel}
        >
          <header className="shell-stage-header">
            <h1 className="shell-stage-heading">{headingLabel}</h1>
          </header>
          <div className="shell-stage-body">{body}</div>
        </section>
      </aside>
    </>
  );
}
