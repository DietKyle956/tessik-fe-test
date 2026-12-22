import type { ReactNode } from "react";

import type { CardSnapshot } from "../contract/generated";
import { getMessage } from "../generated/messages";
import { ChevronRightIcon } from "../shell/Icons";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import type { ActivityEventRecord, ActivityTarget } from "./activityWire";
import { buildActivityFeed } from "./activityModel";

export interface ActivityStageProps {
  events: readonly ActivityEventRecord[];
  cards: readonly CardSnapshot[];
  tasks: readonly TaskRecord[];
  drones: readonly DroneRecord[];
  projectFocus: string | null;
  loading?: boolean;
  error?: boolean;
  now?: Date;
  onRetry?: () => void;
  onOpenTarget?: (target: ActivityTarget) => void;
}

export default function ActivityStage({
  events,
  cards,
  tasks,
  drones,
  projectFocus,
  loading = false,
  error = false,
  now,
  onRetry,
  onOpenTarget,
}: ActivityStageProps) {
  let content: ReactNode;

  if (error) {
    content = (
      <div
        className="activity-status activity-status-error"
        data-activity-error=""
        role="alert"
      >
        <p className="activity-status-text">{getMessage("activity.error")}</p>
        <button
          type="button"
          className="activity-retry"
          data-activity-retry=""
          onClick={onRetry}
        >
          {getMessage("activity.retry")}
        </button>
      </div>
    );
  } else if (loading) {
    content = (
      <p
        className="activity-status activity-status-loading"
        data-activity-loading=""
        role="status"
        aria-live="polite"
      >
        {getMessage("activity.loading")}
      </p>
    );
  } else {
    const feed = buildActivityFeed(
      events,
      { cards, tasks, drones },
      { projectFocus, now },
    );

    if (feed.itemCount === 0) {
      content = (
        <p
          className="shell-stage-empty activity-empty"
          data-stage-empty=""
          data-activity-empty=""
        >
          {getMessage("activity.empty")}
        </p>
      );
    } else {
      content = feed.days.map((day) => (
        <section
          key={day.dayKey}
          className="activity-day"
          data-activity-day={day.dayKey}
        >
          <h2 className="activity-day-label">{day.label}</h2>
          <ul className="activity-list">
            {day.items.map((item) => {
              const target = item.target;
              return (
                <li
                  key={item.id}
                  className="activity-item"
                  data-activity-id={item.id}
                  data-activity-seq={item.seq}
                >
                  {target !== null ? (
                    <button
                      type="button"
                      className="activity-line"
                      data-activity-line=""
                      data-activity-target={`${target.kind}:${
                        target.kind === "task" ? target.taskId : target.cardId
                      }`}
                      onClick={() => onOpenTarget?.(target)}
                    >
                      <span className="activity-line-label">
                        {item.text}
                      </span>
                      <span
                        className="activity-open-indicator"
                        data-activity-open-indicator=""
                        aria-hidden="true"
                      >
                        <ChevronRightIcon />
                      </span>
                    </button>
                  ) : (
                    <span className="activity-line">{item.text}</span>
                  )}
                  <time className="activity-time" dateTime={item.createdAt}>
                    {item.timeLabel}
                  </time>
                </li>
              );
            })}
          </ul>
        </section>
      ));
    }
  }

  return (
    <div
      className="activity-stage"
      data-activity-stage=""
      role="region"
      aria-label={getMessage("activity.region")}
    >
      {content}
    </div>
  );
}
