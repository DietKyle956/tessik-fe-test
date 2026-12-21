import { useEffect, useRef, type ReactNode } from "react";

import type { SettingsSection } from "../cards/cardWire";
import { getMessage } from "../generated/messages";
import ParticleStage from "../particles/ParticleStage";
import type { ParticleState } from "../particles/types";
import {
  filterActivityByProject,
  filterTasksByProject,
  type ShellActivityItem,
  type ShellTaskItem,
} from "./shellData";
import {
  isComposerVisible,
  SHELL_VIEW_HEADING_IDS,
  type ShellView,
} from "./shellState";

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
  settingsContent?: ReactNode;
  settingsSection?: SettingsSection;
}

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
  settingsContent,
  settingsSection,
}: ShellStageProps) {
  const headingLabel = getMessage(SHELL_VIEW_HEADING_IDS[view]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const previousViewRef = useRef(view);

  useEffect(() => {
    if (previousViewRef.current === view) {
      return;
    }
    previousViewRef.current = view;
    headingRef.current?.focus({ preventScroll: true });
  }, [view]);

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
      body = settingsContent ?? null;
      break;
  }

  return (
    <>
      <div className="shell-stage" data-shell-view={view}>
        <div className="shell-particles">
          <ParticleStage state={particleState} />
        </div>
        {isComposerVisible(view) ? (
          <div
            className="shell-composer-region"
            data-composer-region=""
            role="region"
            aria-label={getMessage("shell.composer.region")}
          >
            {composer}
          </div>
        ) : null}
      </div>
      <main
        className="shell-content-rail"
        id="shell-content-rail"
        data-shell-content-rail=""
        aria-labelledby="shell-stage-heading"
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
            <h1
              className="shell-stage-heading"
              id="shell-stage-heading"
              tabIndex={-1}
              ref={headingRef}
            >
              {headingLabel}
            </h1>
          </header>
          <div className="shell-stage-body">{body}</div>
        </section>
      </main>
    </>
  );
}
