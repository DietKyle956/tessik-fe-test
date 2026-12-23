import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { CardSnapshot } from "../contract/generated";
import { getMessage, type MessageId } from "../generated/messages";
import CardDetailModal from "../cards/CardDetailModal";
import type { CardDataSource, CardEffectIntent } from "../cards/cardWire";
import DetailModal from "../shell/DetailModal";
import { RailRow } from "../shell/RailRow";
import type { ProjectOption } from "../shell/shellData";
import {
  patchActivityViewState,
  type ActivityViewState,
} from "../shell/viewState";
import TaskDetailModalHost from "../tasks/TaskDetailModalHost";
import type {
  DroneRecord,
  TaskDataSource,
  TaskRecord,
} from "../tasks/taskWire";
import { buildActivityFeed } from "./activityModel";
import type {
  ActivityActorKind,
  ActivityEventRecord,
  ActivityFeedCategory,
  ActivityFeedItem,
  ActivityFeedResult,
  ActivityTarget,
} from "./activityWire";

const EMPTY_PROJECTS: readonly ProjectOption[] = [];
const EMPTY_VIEW_STATE: ActivityViewState = { selectedEventId: null };

const CATEGORY_LABEL_IDS: Record<ActivityFeedCategory, MessageId> = {
  card: "activity.category.card",
  task: "activity.category.task",
  drone: "activity.category.drone",
  turn: "activity.category.turn",
};

const ACTOR_LABEL_IDS: Record<ActivityActorKind, MessageId> = {
  host: "activity.actor.host",
  mind: "activity.actor.mind",
  drone: "activity.actor.drone",
  other: "activity.actor.other",
};

function targetKey(target: ActivityTarget): string {
  return target.kind === "task"
    ? `task:${target.taskId}`
    : `card:${target.cardId}`;
}

export interface ActivityStageProps {
  events: readonly ActivityEventRecord[];
  cards: readonly CardSnapshot[];
  tasks: readonly TaskRecord[];
  drones: readonly DroneRecord[];
  projects?: readonly ProjectOption[];
  projectFocus: string | null;
  viewState?: ActivityViewState;
  onViewStateChange?: (patch: Partial<ActivityViewState>) => void;
  loading?: boolean;
  error?: boolean;
  now?: Date;
  onRetry?: () => void;
  taskDataSource?: TaskDataSource | null;
  cardDataSource?: CardDataSource | null;
  onAnnounce?: (message: string) => void;
  onCardDetail?: (card: CardSnapshot) => void;
  onCardEffect?: (intent: CardEffectIntent) => void;
  onInsertDraft?: (text: string) => void;
  onOpenExternalLink?: (url: string) => void;
  onOpenProject?: (projectId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenDrone?: (droneId: string) => void;
}

export default function ActivityStage({
  events,
  cards,
  tasks,
  drones,
  projects = EMPTY_PROJECTS,
  projectFocus,
  viewState,
  onViewStateChange,
  loading = false,
  error = false,
  now,
  onRetry,
  taskDataSource = null,
  cardDataSource = null,
  onAnnounce,
  onCardDetail,
  onCardEffect,
  onInsertDraft,
  onOpenExternalLink,
  onOpenProject,
  onOpenTask,
  onOpenDrone,
}: ActivityStageProps) {
  const controlledView = viewState !== undefined;
  const [localViewState, setLocalViewState] =
    useState<ActivityViewState>(EMPTY_VIEW_STATE);
  const currentView = controlledView ? viewState : localViewState;
  const { selectedEventId } = currentView;

  const applyViewPatch = useCallback(
    (patch: Partial<ActivityViewState>) => {
      if (controlledView) {
        onViewStateChange?.(patch);
        return;
      }
      setLocalViewState((previous) =>
        patchActivityViewState(previous, patch),
      );
    },
    [controlledView, onViewStateChange],
  );

  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const activityReturnFocusRef = useRef<HTMLElement | null>(null);
  const openButtonRef = useRef<HTMLButtonElement | null>(null);
  const nestedReturnFocusRef = useRef<HTMLElement | null>(null);
  const [nestedTarget, setNestedTarget] = useState<ActivityTarget | null>(
    null,
  );

  const feed = useMemo<ActivityFeedResult | null>(() => {
    if (loading || error) {
      return null;
    }
    return buildActivityFeed(
      events,
      { cards, tasks, drones, projects },
      { projectFocus, now },
    );
  }, [loading, error, events, cards, tasks, drones, projects, projectFocus, now]);

  const selectedItem = useMemo<ActivityFeedItem | null>(() => {
    if (feed === null || selectedEventId === null) {
      return null;
    }
    for (const day of feed.days) {
      for (const item of day.items) {
        if (item.id === selectedEventId) {
          return item;
        }
      }
    }
    return null;
  }, [feed, selectedEventId]);

  useEffect(() => {
    if (feed === null || selectedEventId === null) {
      return;
    }
    const present = feed.days.some((day) =>
      day.items.some((item) => item.id === selectedEventId),
    );
    if (!present) {
      setNestedTarget(null);
      applyViewPatch({ selectedEventId: null });
    }
  }, [feed, selectedEventId, applyViewPatch]);

  useEffect(() => {
    setNestedTarget(null);
  }, [selectedEventId]);

  const handleSelectEvent = useCallback(
    (itemId: string) => {
      activityReturnFocusRef.current = rowRefs.current.get(itemId) ?? null;
      setNestedTarget(null);
      applyViewPatch({ selectedEventId: itemId });
    },
    [applyViewPatch],
  );

  const handleCloseModal = useCallback(() => {
    setNestedTarget(null);
    applyViewPatch({ selectedEventId: null });
  }, [applyViewPatch]);

  const handleCloseNested = useCallback(() => {
    setNestedTarget(null);
  }, []);

  const handleOpenTarget = useCallback((target: ActivityTarget) => {
    nestedReturnFocusRef.current = openButtonRef.current;
    setNestedTarget(target);
  }, []);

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
  } else if (feed === null || feed.itemCount === 0) {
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
        <ul
          className="activity-list"
          data-activity-list=""
          aria-label={getMessage("activity.list.label")}
        >
          {day.items.map((item) => {
            const selected = item.id === selectedEventId;
            const target = item.target;
            return (
              <RailRow
                key={item.id}
                title={item.text}
                typeLabel={getMessage(CATEGORY_LABEL_IDS[item.category])}
                current={selected}
                onSelect={() => handleSelectEvent(item.id)}
                rowRef={(node) => {
                  if (node === null) {
                    rowRefs.current.delete(item.id);
                  } else {
                    rowRefs.current.set(item.id, node);
                  }
                }}
                dataAttributes={{
                  "data-activity-line": "",
                  "data-activity-id": item.id,
                  "data-activity-seq": String(item.seq),
                  "data-activity-category": item.category,
                  "data-activity-target":
                    target !== null ? targetKey(target) : undefined,
                  "data-activity-selected": selected ? "" : undefined,
                }}
              />
            );
          })}
        </ul>
      </section>
    ));
  }

  const selectedTarget = selectedItem?.target ?? null;
  const nestedTaskId =
    nestedTarget !== null && nestedTarget.kind === "task"
      ? nestedTarget.taskId
      : null;
  const nestedCardId =
    nestedTarget !== null && nestedTarget.kind === "card"
      ? nestedTarget.cardId
      : null;
  const nestedTask =
    nestedTaskId === null
      ? null
      : tasks.find((task) => task.id === nestedTaskId) ?? null;
  const nestedCard =
    nestedCardId === null
      ? null
      : cards.find((card) => card.id === nestedCardId) ?? null;

  return (
    <>
      <div
        className="activity-stage"
        data-activity-stage=""
        role="region"
        aria-label={getMessage("activity.region")}
      >
        {content}
      </div>
      {selectedItem !== null ? (
        <DetailModal
          open={true}
          height="auto"
          dataModal="activity"
          labelledById={`activity-title-${selectedItem.seq}`}
          closeLabel={getMessage("activity.modal.close")}
          onClose={handleCloseModal}
          returnFocusRef={activityReturnFocusRef}
        >
          <div className="activity-detail" data-activity-detail="">
            <h2
              id={`activity-title-${selectedItem.seq}`}
              className="activity-detail-title"
              data-activity-modal-title=""
            >
              {selectedItem.text}
            </h2>
            <dl className="activity-detail-fields">
              <div
                className="activity-detail-field"
                data-activity-modal-field="timestamp"
              >
                <dt className="activity-detail-term">
                  {getMessage("activity.modal.timestamp")}
                </dt>
                <dd className="activity-detail-value">
                  <time
                    data-activity-modal-timestamp=""
                    dateTime={selectedItem.createdAt}
                  >
                    {selectedItem.exactTimestamp}
                  </time>
                </dd>
              </div>
              <div
                className="activity-detail-field"
                data-activity-modal-field="actor"
              >
                <dt className="activity-detail-term">
                  {getMessage("activity.modal.actor")}
                </dt>
                <dd className="activity-detail-value">
                  {getMessage(ACTOR_LABEL_IDS[selectedItem.actorKind])}
                </dd>
              </div>
              <div
                className="activity-detail-field"
                data-activity-modal-field="project"
              >
                <dt className="activity-detail-term">
                  {getMessage("activity.modal.project")}
                </dt>
                <dd className="activity-detail-value">
                  {selectedItem.projectLabel ??
                    getMessage("activity.modal.noProject")}
                </dd>
              </div>
              <div
                className="activity-detail-field"
                data-activity-modal-field="target"
              >
                <dt className="activity-detail-term">
                  {getMessage("activity.modal.target")}
                </dt>
                <dd className="activity-detail-value">
                  {selectedItem.targetLabel ??
                    getMessage("activity.modal.noTarget")}
                </dd>
              </div>
            </dl>
            {selectedTarget !== null ? (
              <div className="activity-detail-actions">
                <button
                  type="button"
                  ref={openButtonRef}
                  className="activity-detail-action"
                  data-activity-open-target={targetKey(selectedTarget)}
                  onClick={() => handleOpenTarget(selectedTarget)}
                >
                  {getMessage(
                    selectedTarget.kind === "task"
                      ? "activity.modal.openTask"
                      : "activity.modal.openCard",
                  )}
                </button>
              </div>
            ) : null}
          </div>
        </DetailModal>
      ) : null}
      {selectedItem !== null && nestedTask !== null ? (
        <TaskDetailModalHost
          task={nestedTask}
          allTasks={tasks}
          drones={drones}
          cards={cards}
          projects={projects}
          dataSource={taskDataSource}
          cardDataSource={cardDataSource}
          onClose={handleCloseNested}
          returnFocusRef={nestedReturnFocusRef}
          onAnnounce={onAnnounce}
          onCardDetail={onCardDetail}
          onCardEffect={onCardEffect}
          onInsertDraft={onInsertDraft}
          onOpenExternalLink={onOpenExternalLink}
          onOpenProject={onOpenProject}
          onOpenTask={onOpenTask}
          onOpenDrone={onOpenDrone}
          onSelectTask={(taskId) => {
            if (tasks.some((task) => task.id === taskId)) {
              setNestedTarget({ kind: "task", taskId });
            }
          }}
        />
      ) : null}
      {selectedItem !== null && nestedTarget !== null && nestedCard !== null ? (
        <CardDetailModal
          card={nestedCard}
          historyMode={String(nestedCard.status) !== "open"}
          projects={projects}
          tasks={tasks}
          drones={drones}
          dataSource={cardDataSource}
          onClose={handleCloseNested}
          returnFocusRef={nestedReturnFocusRef}
          onCardDetail={onCardDetail}
          onCardEffect={onCardEffect}
          onInsertDraft={onInsertDraft}
          onAnnounce={onAnnounce}
          onOpenExternalLink={onOpenExternalLink}
          onOpenProject={onOpenProject}
          onOpenTask={onOpenTask}
          onOpenDrone={onOpenDrone}
          onActionComplete={handleCloseNested}
        />
      ) : null}
    </>
  );
}
