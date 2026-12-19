import type { ReactNode } from "react";

import { formatMessage, getMessage, type MessageId } from "../generated/messages";
import ParticleStage from "../particles/ParticleStage";
import type { ParticleState } from "../particles/types";
import {
  filterActivityByProject,
  filterTasksByProject,
  getCardProjectChipLabel,
  selectVisibleCards,
  type ProjectOption,
  type ShellActivityItem,
  type ShellCardItem,
  type ShellTaskItem,
} from "./shellData";
import { isComposerVisible, type ShellView } from "./shellState";

interface ShellStageProps {
  view: ShellView;
  projectFocus: string | null;
  projects: readonly ProjectOption[];
  cards: readonly ShellCardItem[];
  tasks: readonly ShellTaskItem[];
  activity: readonly ShellActivityItem[];
  particleState: ParticleState;
  composer?: ReactNode;
}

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
  projects,
  cards,
  tasks,
  activity,
  particleState,
  composer,
}: ShellStageProps) {
  const headingLabel = getMessage(VIEW_HEADINGS[view]);

  let body: ReactNode = null;
  switch (view) {
    case "cards": {
      const visibleCards = selectVisibleCards(cards, projectFocus);
      body =
        visibleCards.length === 0 ? (
          <p className="shell-stage-empty" data-stage-empty="">
            {getMessage("shell.stage.cards.empty")}
          </p>
        ) : (
          <ul className="shell-list shell-card-list" data-cards-list="">
            {visibleCards.map((card) => {
              const chipLabel = getCardProjectChipLabel(card, projects);
              return (
                <li
                  key={card.id}
                  className="shell-card-item"
                  data-card-id={card.id}
                >
                  <span className="shell-card-title">{card.title}</span>
                  {chipLabel !== null ? (
                    <span className="shell-chip" data-project-chip="">
                      {formatMessage("shell.card.projectChip", {
                        project: chipLabel,
                      })}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        );
      break;
    }
    case "tasks": {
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
      body = (
        <p className="shell-stage-empty" data-stage-empty="">
          {getMessage("shell.stage.conversation.empty")}
        </p>
      );
      break;
    case "settings":
      body = null;
      break;
  }

  return (
    <main className="shell-stage" data-shell-view={view}>
      <div className="shell-stage-visual">
        <div className="shell-particles">
          <ParticleStage state={particleState} />
        </div>
        <section
          className="shell-stage-content"
          data-shell-destination={view}
          aria-label={headingLabel}
        >
          <h2 className="shell-stage-heading">{headingLabel}</h2>
          {body}
        </section>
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
  );
}
