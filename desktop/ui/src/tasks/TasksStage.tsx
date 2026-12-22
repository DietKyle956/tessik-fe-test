import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import { useModalFocus } from "../a11y/modalFocus";
import type { CardSnapshot } from "../contract/generated";
import { isEditableTarget } from "../lib/keyboard";
import { deriveCardKind } from "../cards/cardModel";
import type {
  ArtifactPayload,
  CardCheckStatus,
  CardEvidence,
  CardPicture,
} from "../cards/cardWire";
import { formatMessage, getMessage, type MessageId } from "../generated/messages";
import { formatDate, formatTime } from "../lib/format";
import { reconcileTaskViewSelection } from "../shell/navigationTarget";
import { normalizeProjectFocus, type ProjectOption } from "../shell/shellData";
import {
  patchTasksViewState,
  type TasksViewState,
} from "../shell/viewState";
import {
  classifyTaskFilter,
  deriveSettleGate,
  deriveTaskReadiness,
  filterAndOrderTasks,
  getActiveDroneForTask,
  getTaskLinkViews,
  getTaskParentChildren,
  getTaskScopedCards,
  orderDronesForTask,
  planCancelDrone,
  planSettleTask,
  planSteerDrone,
} from "./taskModel";
import { TASK_FILTERS, TASK_TABS, TaskCommandError } from "./taskWire";
import type {
  DroneRecord,
  DroneStatus,
  DroneTranscriptEntry,
  TaskDataSource,
  TaskFilter,
  TaskLinkView,
  TaskRefusalReason,
  TaskTab,
  TaskTimelineEntry,
  TaskRecord,
} from "./taskWire";

const FILTER_LABEL_IDS: Record<TaskFilter, MessageId> = {
  ready: "tasks.filter.ready",
  active: "tasks.filter.active",
  blocked: "tasks.filter.blocked",
  closed: "tasks.filter.closed",
};

const TAB_LABEL_IDS: Record<TaskTab, MessageId> = {
  overview: "tasks.tab.overview",
  timeline: "tasks.tab.timeline",
  cards: "tasks.tab.cards",
  drones: "tasks.tab.drones",
};

const STATUS_LABEL_IDS: Record<TaskRecord["status"], MessageId> = {
  open: "tasks.status.open",
  active: "tasks.status.active",
  done: "tasks.status.done",
  dropped: "tasks.status.dropped",
};

const DRONE_STATUS_LABEL_IDS: Record<DroneStatus, MessageId> = {
  pending: "tasks.drones.status.pending",
  running: "tasks.drones.status.running",
  idle: "tasks.drones.status.idle",
  interrupted: "tasks.drones.status.interrupted",
  done: "tasks.drones.status.done",
  failed: "tasks.drones.status.failed",
  cancelled: "tasks.drones.status.cancelled",
};

const REFUSAL_MESSAGE_IDS: Record<TaskRefusalReason, MessageId> = {
  task_not_open: "tasks.error.taskNotOpen",
  active_drone: "tasks.error.activeDrone",
  open_children: "tasks.error.openChildren",
  curved_owned_field: "tasks.error.curvedOwned",
  drone_terminal: "tasks.error.droneTerminal",
  drone_not_active: "tasks.error.droneNotActive",
  empty_message: "tasks.error.emptyMessage",
  invalid_input: "tasks.error.invalidInput",
  refused: "tasks.error.refused",
  generic: "tasks.error.generic",
};

const CHECK_STATUS_MESSAGES: Record<CardCheckStatus, MessageId> = {
  passed: "cards.checks.status.passed",
  failed: "cards.checks.status.failed",
  skipped: "cards.checks.status.skipped",
  running: "cards.checks.status.running",
  unknown: "cards.checks.status.unknown",
};

const TIMELINE_KIND_MESSAGES: Record<string, MessageId> = {
  task_created: "tasks.timeline.kind.task_created",
  task_updated: "tasks.timeline.kind.task_updated",
  task_linked: "tasks.timeline.kind.task_linked",
  task_unlinked: "tasks.timeline.kind.task_unlinked",
  task_status_changed: "tasks.timeline.kind.task_status_changed",
  task_settled: "tasks.timeline.kind.task_settled",
  drone_dispatched: "tasks.timeline.kind.drone_dispatched",
  drone_reported: "tasks.timeline.kind.drone_reported",
  drone_steered: "tasks.timeline.kind.drone_steered",
  drone_interrupted: "tasks.timeline.kind.drone_interrupted",
  drone_finished: "tasks.timeline.kind.drone_finished",
  drone_failed: "tasks.timeline.kind.drone_failed",
  drone_cancelled: "tasks.timeline.kind.drone_cancelled",
};

export interface DroneTranscriptState {
  open: boolean;
  loading: boolean;
  error: boolean;
  entries: readonly DroneTranscriptEntry[];
  loaded?: boolean;
}

export interface TaskDetailChromeProps {
  task: TaskRecord;
  allTasks: readonly TaskRecord[];
  drones: readonly DroneRecord[];
  cards: readonly CardSnapshot[];
  projects: readonly ProjectOption[];
  activeTab: TaskTab;
  timeline?: readonly TaskTimelineEntry[];
  timelineLoading?: boolean;
  timelineError?: boolean;
  cardsHistoryOpen?: boolean;
  transcripts?: Readonly<Record<string, DroneTranscriptState>>;
  artifactUrls?: Readonly<Record<string, string>>;
  actionPending?: boolean;
  actionError?: TaskRefusalReason | null;
  settleSummary?: string;
  dropReason?: string;
  steerMessage?: string;
  dropConfirmOpen?: boolean;
  onBack?: () => void;
  onTabChange?: (tab: TaskTab) => void;
  onSelectTask?: (taskId: string) => void;
  onTimelineRetry?: () => void;
  onToggleCardsHistory?: () => void;
  onTranscriptToggle?: (droneId: string) => void;
  onTranscriptRetry?: (droneId: string) => void;
  onSettleSummaryChange?: (value: string) => void;
  onDropReasonChange?: (value: string) => void;
  onSteerMessageChange?: (value: string) => void;
  onSettleDone?: () => void;
  onSettleDropped?: () => void;
  onDropCancel?: () => void;
  onDropConfirm?: () => void;
  onSteerSubmit?: () => void;
  onCancelDrone?: () => void;
}

export interface TasksStageProps {
  tasks: readonly TaskRecord[];
  drones: readonly DroneRecord[];
  cards: readonly CardSnapshot[];
  projects: readonly ProjectOption[];
  projectFocus: string | null;
  dataSource?: TaskDataSource | null;
  viewState?: TasksViewState;
  onViewStateChange?: (patch: Partial<TasksViewState>) => void;
  initialFilter?: TaskFilter;
  initialSelectedTaskId?: string | null;
  initialTab?: TaskTab;
  initialCardsHistoryOpen?: boolean;
  initialDropConfirmOpen?: boolean;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  onAnnounce?: (message: string) => void;
}

function nonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : value;
}

function statusLabel(status: TaskRecord["status"]): string {
  return getMessage(STATUS_LABEL_IDS[status] ?? "tasks.status.open");
}

function actorLabel(actorKind: string): string {
  switch (actorKind) {
    case "host":
      return getMessage("cards.author.host");
    case "mind":
      return getMessage("cards.author.mind");
    case "drone":
      return getMessage("cards.author.drone");
    default:
      return actorKind;
  }
}

function transcriptRoleLabel(role: string): string {
  switch (role) {
    case "user":
      return getMessage("tasks.transcript.role.user");
    case "assistant":
      return getMessage("tasks.transcript.role.assistant");
    case "tool":
      return getMessage("tasks.transcript.role.tool");
    case "system":
      return getMessage("tasks.transcript.role.system");
    default:
      return getMessage("tasks.transcript.role.other");
  }
}

function formatTimestamp(value: string): string {
  try {
    return `${formatDate(value)} ${formatTime(value)}`;
  } catch {
    return value;
  }
}

function taskReference(task: TaskRecord): string {
  const key = nonEmpty(task.key);
  const title = nonEmpty(task.title);
  if (key !== null && title !== null) {
    return `${key} ${title}`;
  }
  return key ?? title ?? task.id;
}

function taskLinkLabelId(
  link: Pick<TaskLinkView, "kind" | "direction">,
): MessageId {
  switch (link.kind) {
    case "blocks":
      return link.direction === "outgoing"
        ? "tasks.link.blocks"
        : "tasks.link.blockedBy";
    case "related":
      return "tasks.link.related";
    case "discovered_from":
      return link.direction === "outgoing"
        ? "tasks.link.discoveredFrom"
        : "tasks.link.discovered";
    case "replaced_by":
      return link.direction === "outgoing"
        ? "tasks.link.replacedBy"
        : "tasks.link.replaces";
  }
}

function cardStatusLabel(card: CardSnapshot): string {
  const status = String(card.status);
  if (status === "answered") {
    return getMessage("cards.status.answered");
  }
  if (status === "withdrawn") {
    return getMessage("cards.status.withdrawn");
  }
  return getMessage("cards.status.open");
}

function createObjectUrlFromPayload(payload: ArtifactPayload): string | null {
  if (
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    typeof Blob === "undefined"
  ) {
    return null;
  }
  try {
    const bytes = new Uint8Array(payload.bytes);
    const blob = new Blob([bytes], { type: payload.contentType });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

function revokeObjectUrl(url: string | null): void {
  if (url === null) {
    return;
  }
  if (
    typeof URL === "undefined" ||
    typeof URL.revokeObjectURL !== "function"
  ) {
    return;
  }
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke failures.
  }
}

function collectDroneArtifactIds(
  taskId: string,
  drones: readonly DroneRecord[],
): string[] {
  const ids = new Set<string>();
  for (const drone of drones) {
    if (drone.taskId !== taskId || drone.evidence === null) {
      continue;
    }
    for (const picture of [
      ...drone.evidence.pictures.before,
      ...drone.evidence.pictures.after,
    ]) {
      if (picture.artifactId.length > 0) {
        ids.add(picture.artifactId);
      }
    }
  }
  return Array.from(ids);
}

interface EvidencePictureListProps {
  side: "before" | "after";
  pictures: readonly CardPicture[];
  artifactUrls: Readonly<Record<string, string>>;
}

function EvidencePictureList({
  side,
  pictures,
  artifactUrls,
}: EvidencePictureListProps) {
  const headingId: MessageId =
    side === "before" ? "cards.evidence.before" : "cards.evidence.after";
  return (
    <div className="tasks-picture-group" data-picture-side={side}>
      <h4 className="tasks-subheading">{getMessage(headingId)}</h4>
      {pictures.length > 0 ? (
        <ul className="tasks-picture-list">
          {pictures.map((picture, index) => {
            const url = artifactUrls[picture.artifactId];
            return (
              <li
                key={`${side}-${picture.artifactId}-${index}`}
                className="tasks-picture-item"
              >
                <figure className="tasks-picture" data-picture={side}>
                  <img
                    className="tasks-picture-image"
                    alt={picture.alt}
                    src={url}
                  />
                  <figcaption className="tasks-picture-caption">
                    {picture.caption}
                  </figcaption>
                  {side === "after" && picture.isNew === true ? (
                    <span className="tasks-chip" data-picture-new="">
                      {getMessage("cards.evidence.new")}
                    </span>
                  ) : null}
                </figure>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function DroneEvidence({
  evidence,
  artifactUrls,
}: {
  evidence: CardEvidence;
  artifactUrls: Readonly<Record<string, string>>;
}) {
  const evidenceRows: readonly {
    key: string;
    labelId: MessageId;
    text: string;
  }[] = [
    {
      key: "whatChanged",
      labelId: "cards.evidence.whatChanged",
      text: evidence.whatChanged,
    },
    {
      key: "verified",
      labelId: "cards.evidence.verified",
      text: evidence.verified,
    },
    {
      key: "risk",
      labelId: "cards.evidence.risk",
      text: evidence.risk,
    },
    {
      key: "notDone",
      labelId: "cards.evidence.notDone",
      text: evidence.notDone,
    },
  ];

  return (
    <section className="tasks-evidence" data-task-drone-evidence="">
      <h3 className="tasks-section-heading">
        {getMessage("cards.evidence.heading")}
      </h3>
      <dl className="tasks-evidence-rows">
        {evidenceRows.map((row) => (
          <div
            key={row.key}
            className="tasks-evidence-row"
            data-evidence-row={row.key}
          >
            <dt className="tasks-evidence-label">{getMessage(row.labelId)}</dt>
            <dd className="tasks-evidence-value">{row.text}</dd>
          </div>
        ))}
      </dl>
      <div className="tasks-checks" data-task-drone-checks="">
        <h4 className="tasks-subheading">{getMessage("cards.checks.heading")}</h4>
        {evidence.checks.length === 0 ? (
          <p className="tasks-quiet">{getMessage("cards.checks.empty")}</p>
        ) : (
          <ul className="tasks-check-list">
            {evidence.checks.map((check, index) => (
              <li
                key={`${check.name}-${index}`}
                className="tasks-check-row"
                data-check-row=""
                data-check-status={check.status}
              >
                <span className="tasks-check-name">{check.name}</span>
                <span className="tasks-chip" data-check-status-label="">
                  {getMessage(
                    CHECK_STATUS_MESSAGES[check.status] ??
                      "cards.checks.status.unknown",
                  )}
                </span>
                {nonEmpty(check.summary) !== null ? (
                  <span className="tasks-meta">{check.summary}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="tasks-pictures" data-task-drone-pictures="">
        <h4 className="tasks-subheading">
          {getMessage("cards.evidence.pictures")}
        </h4>
        <EvidencePictureList
          side="before"
          pictures={evidence.pictures.before}
          artifactUrls={artifactUrls}
        />
        <EvidencePictureList
          side="after"
          pictures={evidence.pictures.after}
          artifactUrls={artifactUrls}
        />
      </div>
    </section>
  );
}

function TaskOverview({
  task,
  allTasks,
  drones,
  onSelectTask,
}: {
  task: TaskRecord;
  allTasks: readonly TaskRecord[];
  drones: readonly DroneRecord[];
  onSelectTask?: (taskId: string) => void;
}) {
  const readiness = deriveTaskReadiness(task, allTasks, drones);
  const { parent, children } = getTaskParentChildren(task, allTasks);
  const linkViews = getTaskLinkViews(task, allTasks);
  const terminal = task.status === "done" || task.status === "dropped";
  const outcomeValue: TaskRecord["outcome"] =
    task.outcome ??
    (terminal ? (task.status === "dropped" ? "dropped" : "done") : null);
  const summaryText = nonEmpty(task.summary);
  const descriptionText = nonEmpty(task.description);
  const repoLabel =
    nonEmpty(task.repoName) ??
    nonEmpty(task.repoId) ??
    getMessage("tasks.overview.noRepo");
  const blockerLabels = readiness.reasons.unresolvedBlockerIds.map(
    (blockerId) => {
      const other = allTasks.find((candidate) => candidate.id === blockerId);
      return other === undefined
        ? blockerId
        : taskReference(other);
    },
  );
  const hasActiveDroneNote =
    readiness.activeDrone ||
    task.status === "active" ||
    getActiveDroneForTask(task.id, drones) !== null;

  return (
    <div
      className="tasks-overview"
      data-task-overview=""
      role="region"
      aria-label={getMessage("tasks.overview.region")}
    >
      <dl className="tasks-fields">
        <div className="tasks-field" data-task-field="key">
          <dt className="tasks-field-label">{getMessage("tasks.overview.key")}</dt>
          <dd className="tasks-field-value" data-task-key="">
            {task.key}
          </dd>
        </div>
        <div className="tasks-field" data-task-field="status">
          <dt className="tasks-field-label">
            {getMessage("tasks.overview.status")}
          </dt>
          <dd className="tasks-field-value">{statusLabel(task.status)}</dd>
        </div>
        {terminal && outcomeValue !== null ? (
          <div className="tasks-field" data-task-field="outcome">
            <dt className="tasks-field-label">
              {getMessage("tasks.overview.outcome")}
            </dt>
            <dd className="tasks-field-value">
              <span data-task-outcome={outcomeValue}>
                {getMessage(
                  outcomeValue === "dropped"
                    ? "tasks.status.dropped"
                    : "tasks.status.done",
                )}
              </span>
              {nonEmpty(task.settledAt) !== null ? (
                <span className="tasks-meta" data-task-settled="">
                  {getMessage("tasks.overview.settled")}{" "}
                  {formatTimestamp(task.settledAt ?? "")}
                </span>
              ) : null}
            </dd>
          </div>
        ) : null}
        {summaryText !== null ? (
          <div
            className="tasks-field"
            data-task-field={outcomeValue === "dropped" ? "reason" : "summary"}
          >
            <dt className="tasks-field-label">
              {getMessage(
                outcomeValue === "dropped"
                  ? "tasks.overview.reason"
                  : "tasks.overview.summary",
              )}
            </dt>
            <dd className="tasks-field-value">{summaryText}</dd>
          </div>
        ) : null}
        <div className="tasks-field" data-task-field="description">
          <dt className="tasks-field-label">
            {getMessage("tasks.overview.description")}
          </dt>
          <dd className="tasks-field-value">
            {descriptionText ?? getMessage("tasks.overview.descriptionEmpty")}
          </dd>
        </div>
        <div className="tasks-field" data-task-field="readiness">
          <dt className="tasks-field-label">
            {getMessage("tasks.overview.readiness")}
          </dt>
          <dd className="tasks-field-value">
            {readiness.ready ? (
              <span
                className="tasks-chip tasks-chip-ready"
                data-task-readiness="ready"
              >
                {getMessage("tasks.ready")}
              </span>
            ) : readiness.blocked ? (
              <span
                className="tasks-chip tasks-chip-blocked"
                data-task-readiness="blocked"
              >
                {getMessage("tasks.blocked")}
              </span>
            ) : (
              <span className="tasks-chip" data-task-readiness="none">
                {getMessage("tasks.overview.none")}
              </span>
            )}
            <ul className="tasks-reasons" data-task-readiness-reasons="">
              {blockerLabels.map((label, index) => (
                <li
                  key={`blocker-${index}`}
                  data-task-blocked-reason="blocker"
                  data-task-blocker-id={
                    readiness.reasons.unresolvedBlockerIds[index]
                  }
                >
                  {formatMessage("tasks.overview.waitingOn", { task: label })}
                </li>
              ))}
              {readiness.reasons.hold ? (
                <li data-task-blocked-reason="hold">
                  {getMessage("tasks.overview.hold")}
                </li>
              ) : null}
              {readiness.reasons.curvedRefusing ? (
                <li data-task-blocked-reason="curvedRefusing">
                  {getMessage("tasks.overview.curvedRefusing")}
                </li>
              ) : null}
              {hasActiveDroneNote ? (
                <li data-task-blocked-reason="activeDrone">
                  {getMessage("tasks.overview.activeDrone")}
                </li>
              ) : null}
            </ul>
          </dd>
        </div>
        <div className="tasks-field" data-task-field="parent">
          <dt className="tasks-field-label">
            {getMessage("tasks.overview.parent")}
          </dt>
          <dd className="tasks-field-value">
            {parent === null ? (
              getMessage("tasks.overview.none")
            ) : (
              <button
                type="button"
                className="tasks-link-button"
                data-task-parent-id={parent.id}
                onClick={() => onSelectTask?.(parent.id)}
              >
                {taskReference(parent)}
              </button>
            )}
          </dd>
        </div>
        <div className="tasks-field" data-task-field="children">
          <dt className="tasks-field-label">
            {getMessage("tasks.overview.children")}
          </dt>
          <dd className="tasks-field-value">
            {children.length === 0 ? (
              getMessage("tasks.overview.none")
            ) : (
              <ul className="tasks-inline-list">
                {children.map((child) => (
                  <li key={child.id}>
                    <button
                      type="button"
                      className="tasks-link-button"
                      data-task-child-id={child.id}
                      onClick={() => onSelectTask?.(child.id)}
                    >
                      {taskReference(child)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div className="tasks-field" data-task-field="links">
          <dt className="tasks-field-label">
            {getMessage("tasks.overview.links")}
          </dt>
          <dd className="tasks-field-value">
            {linkViews.length === 0 ? (
              getMessage("tasks.overview.none")
            ) : (
              <ul className="tasks-link-list">
                {linkViews.map((link) => {
                  const other = allTasks.find(
                    (candidate) => candidate.id === link.otherTaskId,
                  );
                  const otherKey = nonEmpty(link.otherTaskKey);
                  const otherTitle = nonEmpty(link.otherTaskTitle);
                  const otherLabel =
                    other !== undefined
                      ? taskReference(other)
                      : otherKey !== null && otherTitle !== null
                        ? `${otherKey} ${otherTitle}`
                        : otherKey ?? otherTitle ?? getMessage("tasks.link.unknown");
                  const content = (
                    <>
                      <span
                        className="tasks-link-kind"
                        data-task-link-kind={link.kind}
                        data-task-link-direction={link.direction}
                      >
                        {getMessage(taskLinkLabelId(link))}
                      </span>{" "}
                      <span className="tasks-link-other">{otherLabel}</span>
                    </>
                  );
                  return (
                    <li
                      key={link.id}
                      className="tasks-link-item"
                      data-task-link-id={link.id}
                    >
                      {other !== undefined ? (
                        <button
                          type="button"
                          className="tasks-link-button"
                          data-task-link-other={link.otherTaskId}
                          onClick={() => onSelectTask?.(link.otherTaskId)}
                        >
                          {content}
                        </button>
                      ) : (
                        <span data-task-link-other={link.otherTaskId}>
                          {content}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </dd>
        </div>
        <div className="tasks-field" data-task-field="repo">
          <dt className="tasks-field-label">
            {getMessage("tasks.overview.repo")}
          </dt>
          <dd className="tasks-field-value" data-task-repo="">
            {repoLabel}
          </dd>
        </div>
        {task.curvedLinked ? (
          <div className="tasks-field" data-task-field="curvedStatus">
            <dt className="tasks-field-label">
              {getMessage("tasks.overview.curvedStatus")}
            </dt>
            <dd className="tasks-field-value" data-task-curved-status="">
              {nonEmpty(task.curvedStatus) ?? getMessage("tasks.overview.none")}
            </dd>
          </div>
        ) : null}
      </dl>
      {task.curvedLinked ? (
        <p className="tasks-note" data-task-curved-readonly="">
          {getMessage("tasks.overview.curvedReadOnly")}
        </p>
      ) : null}
    </div>
  );
}

function TimelinePanel({
  task,
  timeline,
  loading,
  error,
  onRetry,
}: {
  task: TaskRecord;
  timeline: readonly TaskTimelineEntry[];
  loading: boolean;
  error: boolean;
  onRetry?: () => void;
}) {
  if (loading) {
    return (
      <div
        className="tasks-timeline"
        data-task-timeline-region=""
        role="region"
        aria-label={getMessage("tasks.timeline.region")}
      >
        <p className="tasks-quiet" data-task-timeline-loading="">
          {getMessage("tasks.timeline.loading")}
        </p>
      </div>
    );
  }
  if (error) {
    return (
      <div
        className="tasks-timeline"
        data-task-timeline-region=""
        role="region"
        aria-label={getMessage("tasks.timeline.region")}
      >
        <div className="tasks-error-state" data-task-timeline-error="">
          <p className="tasks-quiet">{getMessage("tasks.timeline.error")}</p>
          <button
            type="button"
            className="tasks-button"
            data-task-timeline-retry=""
            onClick={() => onRetry?.()}
          >
            {getMessage("tasks.timeline.retry")}
          </button>
        </div>
      </div>
    );
  }
  if (timeline.length === 0) {
    return (
      <div
        className="tasks-timeline"
        data-task-timeline-region=""
        role="region"
        aria-label={getMessage("tasks.timeline.region")}
      >
        <p className="tasks-quiet" data-task-timeline-empty="">
          {getMessage("tasks.timeline.empty")}
        </p>
      </div>
    );
  }
  return (
    <div
      className="tasks-timeline"
      data-task-timeline-region=""
      role="region"
      aria-label={getMessage("tasks.timeline.region")}
      data-task-id={task.id}
    >
      <ul className="tasks-timeline-list" data-task-timeline="">
        {timeline.map((entry) => (
          <li
            key={entry.id}
            className="tasks-timeline-item"
            data-timeline-seq={entry.seq}
            data-timeline-type={entry.type}
          >
            <div className="tasks-timeline-header">
              <span className="tasks-timeline-kind" data-timeline-kind="">
                {getMessage(
                  TIMELINE_KIND_MESSAGES[entry.type] ??
                    "tasks.timeline.kind.other",
                )}
              </span>
              <time
                className="tasks-meta"
                dateTime={nonEmpty(entry.createdAt) ?? undefined}
              >
                {formatTimestamp(entry.createdAt)}
              </time>
            </div>
            <div className="tasks-timeline-meta">
              <span data-timeline-actor={entry.actorKind}>
                {actorLabel(entry.actorKind)}
              </span>
              {entry.fromStatus !== null && entry.toStatus !== null ? (
                <span data-timeline-status-change="">
                  {formatMessage("tasks.timeline.statusChange", {
                    from: statusLabel(entry.fromStatus),
                    to: statusLabel(entry.toStatus),
                  })}
                </span>
              ) : null}
            </div>
            {nonEmpty(entry.summary) !== null ? (
              <p className="tasks-timeline-summary" data-timeline-summary="">
                {entry.summary}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function TaskCardItem({ card }: { card: CardSnapshot }) {
  return (
    <li
      className="tasks-card-item"
      data-task-scoped-card={card.id}
      data-task-card-id={card.id}
      data-card-status={String(card.status)}
    >
      <span
        className="tasks-chip"
        data-card-kind={deriveCardKind(card)}
      >
        {getMessage(
          deriveCardKind(card) === "decision"
            ? "cards.kind.decision"
            : "cards.kind.note",
        )}
      </span>
      <span className="tasks-card-title">{card.title}</span>
      <span className="tasks-meta">{cardStatusLabel(card)}</span>
    </li>
  );
}

function CardsPanel({
  task,
  cards,
  historyOpen,
  onToggleHistory,
}: {
  task: TaskRecord;
  cards: readonly CardSnapshot[];
  historyOpen: boolean;
  onToggleHistory?: () => void;
}) {
  const scoped = getTaskScopedCards(task.id, cards);
  if (scoped.open.length === 0 && scoped.history.length === 0) {
    return (
      <div
        className="tasks-cards"
        data-task-cards-region=""
        role="region"
        aria-label={getMessage("tasks.cards.region")}
      >
        <p className="tasks-quiet" data-stage-empty="">
          {getMessage("tasks.cards.empty")}
        </p>
      </div>
    );
  }
  return (
    <div
      className="tasks-cards"
      data-task-cards-region=""
      role="region"
      aria-label={getMessage("tasks.cards.region")}
    >
      {scoped.open.length > 0 ? (
        <ul className="tasks-cards-list" data-task-cards-open="">
          {scoped.open.map((card) => (
            <TaskCardItem key={card.id} card={card} />
          ))}
        </ul>
      ) : null}
      <button
        type="button"
        className="tasks-button"
        data-task-cards-history-toggle=""
        aria-pressed={historyOpen}
        onClick={() => onToggleHistory?.()}
      >
        {getMessage(
          historyOpen ? "cards.history.hide" : "cards.history.show",
        )}
      </button>
      {historyOpen ? (
        <>
          <ul className="tasks-cards-list" data-task-cards-history="">
            {scoped.history.map((card) => (
              <TaskCardItem key={card.id} card={card} />
            ))}
          </ul>
          {scoped.history.length === 0 ? (
            <p className="tasks-quiet" data-task-cards-history-empty="">
              {getMessage("cards.history.empty")}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function DroneTranscriptRegion({
  droneId,
  transcript,
  onRetry,
}: {
  droneId: string;
  transcript: DroneTranscriptState;
  onRetry?: (droneId: string) => void;
}) {
  if (transcript.loading) {
    return (
      <p className="tasks-quiet" data-transcript-loading="">
        {getMessage("tasks.drones.transcript.loading")}
      </p>
    );
  }
  if (transcript.error) {
    return (
      <div className="tasks-error-state" data-transcript-error="">
        <p className="tasks-quiet">
          {getMessage("tasks.drones.transcript.error")}
        </p>
        <button
          type="button"
          className="tasks-button"
          data-drone-transcript-retry={droneId}
          onClick={() => onRetry?.(droneId)}
        >
          {getMessage("tasks.drones.transcript.retry")}
        </button>
      </div>
    );
  }
  if (transcript.entries.length === 0) {
    return (
      <p className="tasks-quiet" data-transcript-empty="">
        {getMessage("tasks.drones.transcript.empty")}
      </p>
    );
  }
  return (
    <ol className="tasks-transcript-list" data-transcript-entries="">
      {transcript.entries.map((entry) => {
        const createdAt = nonEmpty(entry.createdAt);
        return (
          <li
            key={entry.id}
            className="tasks-transcript-entry"
            data-transcript-role={entry.role}
          >
            <div className="tasks-transcript-meta">
              <span className="tasks-chip">{transcriptRoleLabel(entry.role)}</span>
              {createdAt !== null ? (
                <time className="tasks-meta" dateTime={createdAt}>
                  {formatTimestamp(createdAt)}
                </time>
              ) : null}
            </div>
            <p className="tasks-transcript-text">{entry.text}</p>
          </li>
        );
      })}
    </ol>
  );
}

function DroneSection({
  drone,
  number,
  artifactUrls,
  transcript,
  onTranscriptToggle,
  onTranscriptRetry,
}: {
  drone: DroneRecord;
  number: number;
  artifactUrls: Readonly<Record<string, string>>;
  transcript: DroneTranscriptState | undefined;
  onTranscriptToggle?: (droneId: string) => void;
  onTranscriptRetry?: (droneId: string) => void;
}) {
  const open = transcript?.open === true;
  const report = nonEmpty(drone.report);
  return (
    <section
      className="tasks-drone"
      data-drone-id={drone.id}
      data-drone-status={drone.status}
    >
      <header className="tasks-drone-header">
        <h3 className="tasks-section-heading">
          {formatMessage("tasks.drones.attempt", { number })}
        </h3>
        <span className="tasks-chip" data-drone-status-label="">
          {getMessage(
            DRONE_STATUS_LABEL_IDS[drone.status] ??
              "tasks.drones.status.pending",
          )}
        </span>
      </header>
      <dl className="tasks-fields">
        <div className="tasks-field">
          <dt className="tasks-field-label">{getMessage("tasks.drones.role")}</dt>
          <dd className="tasks-field-value" data-drone-role="">
            {drone.modelRole}
          </dd>
        </div>
        <div className="tasks-field">
          <dt className="tasks-field-label">
            {getMessage("tasks.drones.report")}
          </dt>
          <dd className="tasks-field-value" data-drone-report="">
            {report ?? getMessage("tasks.drones.reportEmpty")}
          </dd>
        </div>
      </dl>
      {drone.evidence !== null ? (
        <DroneEvidence evidence={drone.evidence} artifactUrls={artifactUrls} />
      ) : null}
      <div className="tasks-transcript-section">
        <button
          type="button"
          className="tasks-button"
          data-drone-transcript-toggle={drone.id}
          aria-expanded={open}
          aria-controls={`drone-transcript-${drone.id}`}
          onClick={() => onTranscriptToggle?.(drone.id)}
        >
          {getMessage(
            open ? "tasks.drones.transcript.hide" : "tasks.drones.transcript.show",
          )}
        </button>
        {open && transcript !== undefined ? (
          <div
            className="tasks-transcript"
            id={`drone-transcript-${drone.id}`}
            data-drone-transcript={drone.id}
            role="region"
            aria-label={getMessage("tasks.drones.transcript.region")}
          >
            <DroneTranscriptRegion
              droneId={drone.id}
              transcript={transcript}
              onRetry={onTranscriptRetry}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}

function DronesPanel({
  task,
  drones,
  artifactUrls,
  transcripts,
  onTranscriptToggle,
  onTranscriptRetry,
}: {
  task: TaskRecord;
  drones: readonly DroneRecord[];
  artifactUrls: Readonly<Record<string, string>>;
  transcripts: Readonly<Record<string, DroneTranscriptState>>;
  onTranscriptToggle?: (droneId: string) => void;
  onTranscriptRetry?: (droneId: string) => void;
}) {
  const ordered = orderDronesForTask(task.id, drones);
  if (ordered.length === 0) {
    return (
      <div
        className="tasks-drones"
        data-task-drones-region=""
        role="region"
        aria-label={getMessage("tasks.drones.region")}
      >
        <p className="shell-stage-empty" data-stage-empty="">
          {getMessage("tasks.drones.empty")}
        </p>
      </div>
    );
  }
  return (
    <div
      className="tasks-drones"
      data-task-drones-region=""
      role="region"
      aria-label={getMessage("tasks.drones.region")}
    >
      {ordered.map((drone, index) => (
        <DroneSection
          key={drone.id}
          drone={drone}
          number={index + 1}
          artifactUrls={artifactUrls}
          transcript={transcripts[drone.id]}
          onTranscriptToggle={onTranscriptToggle}
          onTranscriptRetry={onTranscriptRetry}
        />
      ))}
    </div>
  );
}

type SettleGateReasonKind = "blocker" | "hold" | "activeDrone";

interface SettleGateReason {
  kind: SettleGateReasonKind;
  text: string;
}

function TaskActions({
  activeDrone,
  actionPending,
  actionError,
  settleSummary,
  settleGateReasons,
  steerMessage,
  onSettleSummaryChange,
  onSteerMessageChange,
  onSettleDone,
  onSettleDropped,
  onSteerSubmit,
  onCancelDrone,
}: {
  activeDrone: DroneRecord | null;
  actionPending: boolean;
  actionError: TaskRefusalReason | null;
  settleSummary: string;
  settleGateReasons: readonly SettleGateReason[];
  steerMessage: string;
  onSettleSummaryChange?: (value: string) => void;
  onSteerMessageChange?: (value: string) => void;
  onSettleDone?: () => void;
  onSettleDropped?: () => void;
  onSteerSubmit?: () => void;
  onCancelDrone?: () => void;
}) {
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const cancelDialogRef = useRef<HTMLDivElement | null>(null);
  const activeDroneId = activeDrone?.id ?? null;
  const cancelConfirmActive = cancelConfirmOpen && activeDrone !== null;
  const settleBlocked = settleGateReasons.length > 0;

  useEffect(() => {
    setCancelConfirmOpen(false);
  }, [activeDroneId]);

  useModalFocus(cancelDialogRef, cancelConfirmActive, {
    onEscape: () => {
      if (!actionPending) {
        setCancelConfirmOpen(false);
      }
    },
  });

  return (
    <section
      className="tasks-actions"
      data-task-actions=""
      aria-label={getMessage("tasks.actions.region")}
    >
      {actionError !== null ? (
        <div
          className="tasks-action-error"
          role="alert"
          data-task-action-error={actionError}
        >
          {getMessage(REFUSAL_MESSAGE_IDS[actionError])}
        </div>
      ) : null}
      <div className="tasks-action-group" data-task-settle="">
        <h3 className="tasks-section-heading">
          {getMessage("tasks.actions.settleHeading")}
        </h3>
        <textarea
          className="tasks-textarea"
          data-task-settle-summary=""
          aria-label={getMessage("tasks.actions.doneSummary")}
          value={settleSummary}
          disabled={actionPending}
          onChange={(event) => onSettleSummaryChange?.(event.target.value)}
        />
        <div className="tasks-action-buttons">
          <button
            type="button"
            className="tasks-button tasks-button-primary"
            data-task-settle-done=""
            disabled={actionPending || settleBlocked}
            aria-describedby={
              settleBlocked ? "task-settle-gate-reasons" : undefined
            }
            onClick={() => onSettleDone?.()}
          >
            {getMessage("tasks.actions.settleDone")}
          </button>
          <button
            type="button"
            className="tasks-button tasks-button-danger"
            data-task-settle-dropped=""
            disabled={actionPending || settleBlocked}
            aria-describedby={
              settleBlocked ? "task-settle-gate-reasons" : undefined
            }
            onClick={() => onSettleDropped?.()}
          >
            {getMessage("tasks.actions.settleDropped")}
          </button>
        </div>
        {settleBlocked ? (
          <div
            id="task-settle-gate-reasons"
            className="tasks-settle-gate"
            data-task-settle-gate="blocked"
            data-task-settle-explanation=""
          >
            <h4 className="tasks-settle-gate-heading">
              {getMessage("tasks.actions.settleUnavailable")}
            </h4>
            <ul className="tasks-settle-gate-reasons">
              {settleGateReasons.map((reason, index) => (
                <li
                  key={`${reason.kind}-${index}`}
                  data-task-settle-reason={reason.kind}
                >
                  {reason.text}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {activeDrone !== null ? (
        <div className="tasks-action-group" data-task-drone-actions="">
          <h3 className="tasks-section-heading">
            {getMessage("tasks.actions.droneHeading")}
          </h3>
          <h4 className="tasks-subheading">
            {getMessage("tasks.actions.steerHeading")}
          </h4>
          <textarea
            className="tasks-textarea"
            data-task-steer-message=""
            aria-label={getMessage("tasks.actions.steerLabel")}
            placeholder={getMessage("tasks.actions.steerPlaceholder")}
            value={steerMessage}
            disabled={actionPending}
            onChange={(event) => onSteerMessageChange?.(event.target.value)}
          />
          <div className="tasks-action-buttons">
            <button
              type="button"
              className="tasks-button tasks-button-primary"
              data-task-steer-submit=""
              disabled={actionPending}
              onClick={() => onSteerSubmit?.()}
            >
              {getMessage("tasks.actions.steerSubmit")}
            </button>
            <button
              type="button"
              className="tasks-button tasks-button-danger"
              data-task-cancel-drone=""
              disabled={actionPending}
              onClick={() => setCancelConfirmOpen(true)}
            >
              {getMessage("tasks.actions.cancelDrone")}
            </button>
          </div>
        </div>
      ) : null}
      {cancelConfirmActive ? (
        <div className="tasks-dialog-backdrop">
          <div
            ref={cancelDialogRef}
            className="tasks-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="task-cancel-drone-title"
            tabIndex={-1}
          >
            <h2 id="task-cancel-drone-title" className="tasks-dialog-title">
              {getMessage("tasks.actions.cancelDroneConfirmTitle")}
            </h2>
            <p className="tasks-dialog-text">
              {getMessage("tasks.actions.cancelDroneConfirmBody")}
            </p>
            <div className="tasks-dialog-buttons">
              <button
                type="button"
                className="tasks-button"
                data-task-cancel-drone-cancel=""
                disabled={actionPending}
                onClick={() => setCancelConfirmOpen(false)}
              >
                {getMessage("tasks.actions.cancelDroneCancel")}
              </button>
              <button
                type="button"
                className="tasks-button tasks-button-danger"
                data-task-cancel-drone-confirm=""
                disabled={actionPending}
                onClick={() => {
                  setCancelConfirmOpen(false);
                  onCancelDrone?.();
                }}
              >
                {getMessage("tasks.actions.cancelDroneConfirm")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function DropConfirmDialog({
  reason,
  pending,
  onReasonChange,
  onCancel,
  onConfirm,
}: {
  reason: string;
  pending: boolean;
  onReasonChange?: (value: string) => void;
  onCancel?: () => void;
  onConfirm?: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalFocus(dialogRef, true, {
    onEscape: () => {
      if (!pending) {
        onCancel?.();
      }
    },
  });
  return (
    <div className="tasks-dialog-backdrop">
      <div
        ref={dialogRef}
        className="tasks-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-drop-confirm-title"
        aria-describedby="task-drop-confirm-consequences"
        tabIndex={-1}
      >
        <h2 id="task-drop-confirm-title" className="tasks-dialog-title">
          {getMessage("tasks.actions.dropConfirmTitle")}
        </h2>
        <p
          id="task-drop-confirm-consequences"
          className="tasks-dialog-text"
        >
          {getMessage("tasks.actions.dropConfirmConsequences")}
        </p>
        <textarea
          className="tasks-textarea"
          data-task-drop-reason=""
          aria-label={getMessage("tasks.actions.dropReason")}
          value={reason}
          disabled={pending}
          onChange={(event) => onReasonChange?.(event.target.value)}
        />
        <div className="tasks-dialog-buttons">
          <button
            type="button"
            className="tasks-button"
            data-task-drop-cancel=""
            disabled={pending}
            onClick={() => onCancel?.()}
          >
            {getMessage("tasks.actions.dropCancel")}
          </button>
          <button
            type="button"
            className="tasks-button tasks-button-danger"
            data-task-drop-confirm=""
            disabled={pending}
            onClick={() => onConfirm?.()}
          >
            {getMessage("tasks.actions.dropConfirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function TaskDetailChrome({
  task,
  allTasks,
  drones,
  cards,
  activeTab,
  timeline = [],
  timelineLoading = false,
  timelineError = false,
  cardsHistoryOpen = false,
  transcripts = {},
  artifactUrls = {},
  actionPending = false,
  actionError = null,
  settleSummary = "",
  dropReason = "",
  steerMessage = "",
  dropConfirmOpen = false,
  onBack,
  onTabChange,
  onSelectTask,
  onTimelineRetry,
  onToggleCardsHistory,
  onTranscriptToggle,
  onTranscriptRetry,
  onSettleSummaryChange,
  onDropReasonChange,
  onSteerMessageChange,
  onSettleDone,
  onSettleDropped,
  onDropCancel,
  onDropConfirm,
  onSteerSubmit,
  onCancelDrone,
}: TaskDetailChromeProps) {
  const terminal = task.status === "done" || task.status === "dropped";
  const activeDrone = getActiveDroneForTask(task.id, drones);
  const settleGate = deriveSettleGate(
    deriveTaskReadiness(task, allTasks, drones),
  );
  const settleGateReasons: SettleGateReason[] = [];
  for (const blockerId of settleGate.unresolvedBlockerIds) {
    const blocker = allTasks.find((candidate) => candidate.id === blockerId);
    settleGateReasons.push({
      kind: "blocker",
      text: formatMessage("tasks.overview.waitingOn", {
        task: blocker === undefined ? blockerId : taskReference(blocker),
      }),
    });
  }
  if (settleGate.hold) {
    settleGateReasons.push({
      kind: "hold",
      text: getMessage("tasks.overview.hold"),
    });
  }
  if (settleGate.activeDrone) {
    settleGateReasons.push({
      kind: "activeDrone",
      text: getMessage("tasks.overview.activeDrone"),
    });
  }
  const tabRefs = useRef<Record<TaskTab, HTMLButtonElement | null>>({
    overview: null,
    timeline: null,
    cards: null,
    drones: null,
  });

  const handleTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    tab: TaskTab,
  ) => {
    const currentIndex = TASK_TABS.indexOf(tab);
    let nextIndex: number;
    switch (event.key) {
      case "ArrowRight":
        nextIndex = (currentIndex + 1) % TASK_TABS.length;
        break;
      case "ArrowLeft":
        nextIndex = (currentIndex - 1 + TASK_TABS.length) % TASK_TABS.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = TASK_TABS.length - 1;
        break;
      default:
        return;
    }
    const nextTab = TASK_TABS[nextIndex];
    if (nextTab === undefined) {
      return;
    }
    event.preventDefault();
    onTabChange?.(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <section
      className="tasks-detail"
      data-task-detail=""
      aria-label={getMessage("tasks.detail.region")}
    >
      <header className="tasks-detail-header">
        <button
          type="button"
          className="tasks-button tasks-back"
          data-task-back=""
          onClick={() => onBack?.()}
        >
          {getMessage("tasks.detail.back")}
        </button>
        <div className="tasks-detail-identity">
          <span className="tasks-key" data-task-detail-key="">
            {task.key}
          </span>
          <h2 className="tasks-detail-title">{task.title}</h2>
          <span className="tasks-chip" data-task-detail-status={task.status}>
            {statusLabel(task.status)}
          </span>
        </div>
      </header>
      <div
        className="tasks-tabs"
        role="tablist"
        aria-label={getMessage("tasks.tabs.label")}
      >
        {TASK_TABS.map((tab) => (
          <button
            key={tab}
            ref={(node) => {
              tabRefs.current[tab] = node;
            }}
            type="button"
            role="tab"
            id={`task-tab-${tab}`}
            aria-controls={`task-panel-${tab}`}
            aria-selected={activeTab === tab}
            tabIndex={activeTab === tab ? 0 : -1}
            className={`tasks-tab${activeTab === tab ? " tasks-tab-active" : ""}`}
            data-task-tab={tab}
            onClick={() => onTabChange?.(tab)}
            onKeyDown={(event) => handleTabKeyDown(event, tab)}
          >
            {getMessage(TAB_LABEL_IDS[tab])}
          </button>
        ))}
      </div>
      <div
        className="tasks-panel"
        role="tabpanel"
        id={`task-panel-${activeTab}`}
        aria-labelledby={`task-tab-${activeTab}`}
        data-task-panel={activeTab}
      >
        {activeTab === "overview" ? (
          <TaskOverview
            task={task}
            allTasks={allTasks}
            drones={drones}
            onSelectTask={onSelectTask}
          />
        ) : activeTab === "timeline" ? (
          <TimelinePanel
            task={task}
            timeline={timeline}
            loading={timelineLoading}
            error={timelineError}
            onRetry={onTimelineRetry}
          />
        ) : activeTab === "cards" ? (
          <CardsPanel
            task={task}
            cards={cards}
            historyOpen={cardsHistoryOpen}
            onToggleHistory={onToggleCardsHistory}
          />
        ) : (
          <DronesPanel
            task={task}
            drones={drones}
            artifactUrls={artifactUrls}
            transcripts={transcripts}
            onTranscriptToggle={onTranscriptToggle}
            onTranscriptRetry={onTranscriptRetry}
          />
        )}
      </div>
      {!terminal ? (
        <TaskActions
          activeDrone={activeDrone}
          actionPending={actionPending}
          actionError={actionError}
          settleSummary={settleSummary}
          settleGateReasons={settleGateReasons}
          steerMessage={steerMessage}
          onSettleSummaryChange={onSettleSummaryChange}
          onSteerMessageChange={onSteerMessageChange}
          onSettleDone={onSettleDone}
          onSettleDropped={onSettleDropped}
          onSteerSubmit={onSteerSubmit}
          onCancelDrone={onCancelDrone}
        />
      ) : null}
      {!terminal && dropConfirmOpen ? (
        <DropConfirmDialog
          reason={dropReason}
          pending={actionPending}
          onReasonChange={onDropReasonChange}
          onCancel={onDropCancel}
          onConfirm={onDropConfirm}
        />
      ) : null}
    </section>
  );
}

export default function TasksStage({
  tasks,
  drones,
  cards,
  projects,
  projectFocus,
  dataSource = null,
  viewState,
  onViewStateChange,
  initialFilter = "ready",
  initialSelectedTaskId = null,
  initialTab = "overview",
  initialCardsHistoryOpen = false,
  initialDropConfirmOpen = false,
  loading = false,
  error = false,
  onRetry,
  onAnnounce,
}: TasksStageProps) {
  const focus = normalizeProjectFocus(projectFocus);
  const [localViewState, setLocalViewState] = useState<TasksViewState>(() => {
    let initialViewFilter = initialFilter;
    if (initialSelectedTaskId !== null) {
      const selected = tasks.find(
        (task) => task.id === initialSelectedTaskId,
      );
      if (selected !== undefined) {
        initialViewFilter = classifyTaskFilter(selected, tasks, drones);
      }
    }
    return {
      filter: initialViewFilter,
      selectedTaskId: initialSelectedTaskId,
      activeTab: initialTab,
    };
  });
  const controlledView = viewState !== undefined;
  const currentView = controlledView ? viewState : localViewState;
  const { filter, selectedTaskId, activeTab } = currentView;
  const applyViewPatch = useCallback(
    (patch: Partial<TasksViewState>) => {
      if (controlledView) {
        onViewStateChange?.(patch);
        return;
      }
      setLocalViewState((previous) => patchTasksViewState(previous, patch));
    },
    [controlledView, onViewStateChange],
  );
  const [cardsHistoryOpen, setCardsHistoryOpen] = useState(
    initialCardsHistoryOpen,
  );
  const [dropConfirmOpen, setDropConfirmOpen] = useState(
    initialDropConfirmOpen,
  );
  const [timelineEntries, setTimelineEntries] = useState<
    readonly TaskTimelineEntry[]
  >([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState(false);
  const [timelineRetryToken, setTimelineRetryToken] = useState(0);
  const [transcripts, setTranscripts] = useState<
    Readonly<Record<string, DroneTranscriptState>>
  >({});
  const [artifactUrls, setArtifactUrls] = useState<
    Readonly<Record<string, string>>
  >({});
  const [actionPending, setActionPending] = useState(false);
  const actionPendingRef = useRef(false);
  const [actionError, setActionError] = useState<TaskRefusalReason | null>(
    null,
  );
  const [settleSummary, setSettleSummary] = useState("");
  const [dropReason, setDropReason] = useState("");
  const [steerMessage, setSteerMessage] = useState("");
  const mountedRef = useRef(true);
  const timelineRequestRef = useRef(0);
  const transcriptTokensRef = useRef<Record<string, number>>({});

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const filterCounts = useMemo(() => {
    const counts: Record<TaskFilter, number> = {
      ready: 0,
      active: 0,
      blocked: 0,
      closed: 0,
    };
    for (const nextFilter of TASK_FILTERS) {
      counts[nextFilter] = filterAndOrderTasks(
        tasks,
        drones,
        nextFilter,
        focus,
      ).length;
    }
    return counts;
  }, [tasks, drones, focus]);

  const visibleTasks = useMemo(
    () => filterAndOrderTasks(tasks, drones, filter, focus),
    [tasks, drones, filter, focus],
  );

  const scopedTasks = useMemo(
    () =>
      focus === null
        ? tasks
        : tasks.filter((task) => task.projectId === focus),
    [tasks, focus],
  );

  const selectedTask = useMemo(
    () =>
      selectedTaskId === null
        ? null
        : visibleTasks.find((task) => task.id === selectedTaskId) ?? null,
    [visibleTasks, selectedTaskId],
  );

  const selectedSettleGate = useMemo(
    () =>
      selectedTask === null
        ? null
        : deriveSettleGate(deriveTaskReadiness(selectedTask, tasks, drones)),
    [selectedTask, tasks, drones],
  );

  const clearSelectionState = useCallback(() => {
    timelineRequestRef.current += 1;
    setActionError(null);
    setSettleSummary("");
    setDropReason("");
    setSteerMessage("");
    setDropConfirmOpen(false);
    setTimelineEntries([]);
    setTimelineLoading(false);
    setTimelineError(false);
    setTranscripts({});
  }, []);

  useEffect(() => {
    const reconciled = reconcileTaskViewSelection(
      { filter, selectedTaskId, activeTab },
      { tasks, drones, projectFocus: focus },
    );
    if (
      reconciled.selectedTaskId === selectedTaskId &&
      reconciled.activeTab === activeTab
    ) {
      return;
    }
    clearSelectionState();
    applyViewPatch({
      selectedTaskId: reconciled.selectedTaskId,
      activeTab: reconciled.activeTab,
    });
  }, [
    tasks,
    drones,
    focus,
    filter,
    selectedTaskId,
    activeTab,
    clearSelectionState,
    applyViewPatch,
  ]);

  const handleFilterChange = useCallback(
    (nextFilter: TaskFilter) => {
      const reconciled = reconcileTaskViewSelection(
        { filter: nextFilter, selectedTaskId, activeTab },
        { tasks, drones, projectFocus: focus },
      );
      if (
        reconciled.selectedTaskId !== selectedTaskId ||
        reconciled.activeTab !== activeTab
      ) {
        clearSelectionState();
        applyViewPatch({
          filter: nextFilter,
          selectedTaskId: reconciled.selectedTaskId,
          activeTab: reconciled.activeTab,
        });
        return;
      }
      applyViewPatch({ filter: nextFilter });
    },
    [
      tasks,
      drones,
      focus,
      selectedTaskId,
      activeTab,
      clearSelectionState,
      applyViewPatch,
    ],
  );

  const handleSelectTask = useCallback(
    (taskId: string) => {
      if (!tasks.some((task) => task.id === taskId)) {
        return;
      }
      clearSelectionState();
      applyViewPatch({ selectedTaskId: taskId, activeTab: "overview" });
    },
    [tasks, clearSelectionState, applyViewPatch],
  );

  const handleTabChange = useCallback(
    (tab: TaskTab) => {
      applyViewPatch({ activeTab: tab });
    },
    [applyViewPatch],
  );

  const handleBack = useCallback(() => {
    const closedTaskId = selectedTaskId;
    clearSelectionState();
    applyViewPatch({ selectedTaskId: null, activeTab: "overview" });
    if (closedTaskId === null || typeof document === "undefined") {
      return;
    }
    const restoreFocus = () => {
      if (!mountedRef.current) {
        return;
      }
      const buttons = document.querySelectorAll<HTMLButtonElement>(
        "button[data-task-id]",
      );
      for (const button of Array.from(buttons)) {
        if (button.dataset.taskId === closedTaskId) {
          try {
            button.focus();
          } catch {
            // Focus restoration is best-effort.
          }
          return;
        }
      }
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(restoreFocus);
    } else if (typeof setTimeout === "function") {
      setTimeout(restoreFocus, 0);
    } else {
      restoreFocus();
    }
  }, [clearSelectionState, selectedTaskId, applyViewPatch]);

  useEffect(() => {
    if (selectedTaskId === null || typeof document === "undefined") {
      return;
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (dropConfirmOpen) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      handleBack();
    };
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("keydown", handleEscape);
    };
  }, [selectedTaskId, dropConfirmOpen, handleBack]);

  useEffect(() => {
    if (selectedTaskId === null || activeTab !== "timeline") {
      return;
    }
    if (dataSource === null) {
      setTimelineEntries([]);
      setTimelineLoading(false);
      setTimelineError(true);
      return;
    }
    let cancelled = false;
    const requestId = timelineRequestRef.current + 1;
    timelineRequestRef.current = requestId;
    setTimelineLoading(true);
    setTimelineError(false);
    void (async () => {
      try {
        const entries = await dataSource.fetchTaskTimeline(selectedTaskId);
        if (cancelled || timelineRequestRef.current !== requestId) {
          return;
        }
        setTimelineEntries(entries);
        setTimelineLoading(false);
      } catch {
        if (cancelled || timelineRequestRef.current !== requestId) {
          return;
        }
        setTimelineEntries([]);
        setTimelineError(true);
        setTimelineLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedTaskId, activeTab, dataSource, timelineRetryToken]);

  useEffect(() => {
    if (selectedTaskId === null || dataSource === null) {
      setArtifactUrls({});
      return;
    }
    const artifactIds = collectDroneArtifactIds(selectedTaskId, drones);
    if (artifactIds.length === 0) {
      setArtifactUrls({});
      return;
    }
    let cancelled = false;
    const createdUrls: string[] = [];
    setArtifactUrls({});
    void (async () => {
      const nextUrls: Record<string, string> = {};
      await Promise.all(
        artifactIds.map(async (artifactId) => {
          try {
            const payload = await dataSource.fetchArtifact(artifactId);
            if (cancelled) {
              return;
            }
            const url = createObjectUrlFromPayload(payload);
            if (url === null) {
              return;
            }
            if (cancelled) {
              revokeObjectUrl(url);
              return;
            }
            createdUrls.push(url);
            nextUrls[artifactId] = url;
          } catch {
            // Ignore artifact failures; pictures remain unavailable.
          }
        }),
      );
      if (cancelled) {
        return;
      }
      setArtifactUrls(nextUrls);
    })();
    return () => {
      cancelled = true;
      for (const url of createdUrls) {
        revokeObjectUrl(url);
      }
    };
  }, [selectedTaskId, drones, dataSource]);

  const fetchDroneTranscript = useCallback(
    (droneId: string) => {
      const source = dataSource;
      if (source === null) {
        setTranscripts((previous) => {
          const current = previous[droneId];
          return {
            ...previous,
            [droneId]: {
              open: true,
              loading: false,
              error: true,
              entries: current?.entries ?? [],
              loaded: false,
            },
          };
        });
        return;
      }
      const token = (transcriptTokensRef.current[droneId] ?? 0) + 1;
      transcriptTokensRef.current[droneId] = token;
      setTranscripts((previous) => {
        const current = previous[droneId];
        return {
          ...previous,
          [droneId]: {
            open: true,
            loading: true,
            error: false,
            entries: current?.entries ?? [],
            loaded: current?.loaded ?? false,
          },
        };
      });
      void (async () => {
        try {
          const entries = await source.fetchDroneTranscript(droneId);
          if (
            !mountedRef.current ||
            transcriptTokensRef.current[droneId] !== token
          ) {
            return;
          }
          setTranscripts((previous) => ({
            ...previous,
            [droneId]: {
              open: previous[droneId]?.open ?? true,
              loading: false,
              error: false,
              entries,
              loaded: true,
            },
          }));
        } catch {
          if (
            !mountedRef.current ||
            transcriptTokensRef.current[droneId] !== token
          ) {
            return;
          }
          setTranscripts((previous) => ({
            ...previous,
            [droneId]: {
              open: previous[droneId]?.open ?? true,
              loading: false,
              error: true,
              entries: previous[droneId]?.entries ?? [],
              loaded: false,
            },
          }));
        }
      })();
    },
    [dataSource],
  );

  const handleTranscriptToggle = useCallback(
    (droneId: string) => {
      const current = transcripts[droneId];
      if (current?.open === true) {
        setTranscripts((previous) => {
          const state = previous[droneId] ?? current;
          return {
            ...previous,
            [droneId]: {
              ...state,
              open: false,
            },
          };
        });
        return;
      }
      if (current?.loaded === true) {
        setTranscripts((previous) => {
          const state = previous[droneId] ?? current;
          return {
            ...previous,
            [droneId]: {
              ...state,
              open: true,
              error: false,
              loading: false,
            },
          };
        });
        return;
      }
      fetchDroneTranscript(droneId);
    },
    [transcripts, fetchDroneTranscript],
  );

  const handleTranscriptRetry = useCallback(
    (droneId: string) => {
      fetchDroneTranscript(droneId);
    },
    [fetchDroneTranscript],
  );

  const handleTimelineRetry = useCallback(() => {
    setTimelineRetryToken((value) => value + 1);
  }, []);

  const handleToggleCardsHistory = useCallback(() => {
    setCardsHistoryOpen((open) => !open);
  }, []);

  const finishActionSuccess = useCallback(() => {
    if (!mountedRef.current) {
      return;
    }
    setActionError(null);
    setSettleSummary("");
    setDropReason("");
    setSteerMessage("");
    setDropConfirmOpen(false);
  }, []);

  const handleSettleDone = useCallback(() => {
    if (
      actionPendingRef.current ||
      selectedTask === null ||
      selectedSettleGate === null ||
      !selectedSettleGate.allowed
    ) {
      return;
    }
    const title = selectedTask.title;
    const plan = planSettleTask({
      task: selectedTask,
      outcome: "done",
      summary: settleSummary,
    });
    if (plan.kind === "refused") {
      setActionError(plan.reason);
      return;
    }
    const command = plan.command;
    if (command.type !== "settle_task") {
      setActionError("generic");
      return;
    }
    const source = dataSource;
    if (source === null) {
      setActionError("generic");
      return;
    }
    actionPendingRef.current = true;
    setActionPending(true);
    setActionError(null);
    void (async () => {
      try {
        await source.settleTask(command);
        finishActionSuccess();
        if (mountedRef.current) {
          onAnnounce?.(
            formatMessage("tasks.announce.settledDone", { title }),
          );
        }
      } catch (error) {
        if (mountedRef.current) {
          setActionError(
            error instanceof TaskCommandError ? error.reason : "generic",
          );
        }
      } finally {
        actionPendingRef.current = false;
        if (mountedRef.current) {
          setActionPending(false);
        }
      }
    })();
  }, [
    selectedTask,
    selectedSettleGate,
    settleSummary,
    dataSource,
    finishActionSuccess,
    onAnnounce,
  ]);

  const handleSettleDropped = useCallback(() => {
    if (
      actionPendingRef.current ||
      selectedSettleGate === null ||
      !selectedSettleGate.allowed
    ) {
      return;
    }
    setActionError(null);
    setDropConfirmOpen(true);
  }, [selectedSettleGate]);

  const handleDropCancel = useCallback(() => {
    if (actionPendingRef.current) {
      return;
    }
    setDropConfirmOpen(false);
  }, []);

  const handleDropConfirm = useCallback(() => {
    if (actionPendingRef.current || selectedTask === null) {
      return;
    }
    if (selectedSettleGate === null || !selectedSettleGate.allowed) {
      setDropConfirmOpen(false);
      return;
    }
    const title = selectedTask.title;
    const plan = planSettleTask({
      task: selectedTask,
      outcome: "dropped",
      summary: dropReason,
    });
    if (plan.kind === "refused") {
      setDropConfirmOpen(false);
      setActionError(plan.reason);
      return;
    }
    const command = plan.command;
    if (command.type !== "settle_task") {
      setDropConfirmOpen(false);
      setActionError("generic");
      return;
    }
    const source = dataSource;
    if (source === null) {
      setDropConfirmOpen(false);
      setActionError("generic");
      return;
    }
    actionPendingRef.current = true;
    setActionPending(true);
    setActionError(null);
    void (async () => {
      try {
        await source.settleTask(command);
        finishActionSuccess();
        if (mountedRef.current) {
          onAnnounce?.(
            formatMessage("tasks.announce.settledDropped", { title }),
          );
        }
      } catch (error) {
        if (mountedRef.current) {
          setDropConfirmOpen(false);
          setActionError(
            error instanceof TaskCommandError ? error.reason : "generic",
          );
        }
      } finally {
        actionPendingRef.current = false;
        if (mountedRef.current) {
          setActionPending(false);
        }
      }
    })();
  }, [
    selectedTask,
    selectedSettleGate,
    dropReason,
    dataSource,
    finishActionSuccess,
    onAnnounce,
  ]);

  const activeDrone =
    selectedTask === null
      ? null
      : getActiveDroneForTask(selectedTask.id, drones);

  const handleSteerSubmit = useCallback(() => {
    if (actionPendingRef.current) {
      return;
    }
    const title = selectedTask?.title ?? "";
    const plan = planSteerDrone({
      drone: activeDrone,
      message: steerMessage,
    });
    if (plan.kind === "refused") {
      setActionError(plan.reason);
      return;
    }
    const command = plan.command;
    if (command.type !== "steer_drone") {
      setActionError("generic");
      return;
    }
    const source = dataSource;
    if (source === null) {
      setActionError("generic");
      return;
    }
    actionPendingRef.current = true;
    setActionPending(true);
    setActionError(null);
    void (async () => {
      try {
        await source.steerDrone(command);
        finishActionSuccess();
        if (mountedRef.current) {
          onAnnounce?.(
            formatMessage("tasks.announce.droneSteered", { title }),
          );
        }
      } catch (error) {
        if (mountedRef.current) {
          setActionError(
            error instanceof TaskCommandError ? error.reason : "generic",
          );
        }
      } finally {
        actionPendingRef.current = false;
        if (mountedRef.current) {
          setActionPending(false);
        }
      }
    })();
  }, [activeDrone, selectedTask, steerMessage, dataSource, finishActionSuccess, onAnnounce]);

  const handleCancelDrone = useCallback(() => {
    if (actionPendingRef.current) {
      return;
    }
    const title = selectedTask?.title ?? "";
    const plan = planCancelDrone({ drone: activeDrone });
    if (plan.kind === "refused") {
      setActionError(plan.reason);
      return;
    }
    const command = plan.command;
    if (command.type !== "cancel_drone") {
      setActionError("generic");
      return;
    }
    const source = dataSource;
    if (source === null) {
      setActionError("generic");
      return;
    }
    actionPendingRef.current = true;
    setActionPending(true);
    setActionError(null);
    void (async () => {
      try {
        await source.cancelDrone(command);
        finishActionSuccess();
        if (mountedRef.current) {
          onAnnounce?.(
            formatMessage("tasks.announce.droneCancelled", { title }),
          );
        }
      } catch (error) {
        if (mountedRef.current) {
          setActionError(
            error instanceof TaskCommandError ? error.reason : "generic",
          );
        }
      } finally {
        actionPendingRef.current = false;
        if (mountedRef.current) {
          setActionPending(false);
        }
      }
    })();
  }, [activeDrone, selectedTask, dataSource, finishActionSuccess, onAnnounce]);

  if (error) {
    return (
      <div className="tasks-stage" data-tasks-stage="">
        <div
          className="tasks-status-error"
          data-tasks-error=""
          role="alert"
        >
          <p className="tasks-status-message">{getMessage("tasks.error")}</p>
          {onRetry ? (
            <button
              type="button"
              className="card-secondary-button"
              data-tasks-retry=""
              onClick={onRetry}
            >
              {getMessage("tasks.retry")}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="tasks-stage" data-tasks-stage="">
        <p
          className="tasks-status-message"
          data-tasks-loading=""
          role="status"
          aria-live="polite"
        >
          {getMessage("tasks.loading")}
        </p>
      </div>
    );
  }

  return (
    <div className="tasks-stage" data-tasks-stage="">
      <div
        className="tasks-filters"
        role="group"
        aria-label={getMessage("tasks.filter.label")}
      >
        {TASK_FILTERS.map((nextFilter) => (
          <button
            key={nextFilter}
            type="button"
            className={`tasks-filter${
              filter === nextFilter ? " tasks-filter-active" : ""
            }`}
            data-task-filter={nextFilter}
            aria-pressed={filter === nextFilter}
            onClick={() => handleFilterChange(nextFilter)}
          >
            <span className="tasks-filter-label">
              {getMessage(FILTER_LABEL_IDS[nextFilter])}
            </span>
            <span
              className="tasks-filter-count"
              data-task-filter-count={filterCounts[nextFilter]}
            >
              {filterCounts[nextFilter]}
            </span>
          </button>
        ))}
      </div>
      <aside
        className="tasks-list-pane"
        data-tasks-list-pane=""
        aria-label={getMessage("tasks.list.region")}
      >
        {scopedTasks.length === 0 ? (
          <p
            className="shell-stage-empty"
            data-stage-empty=""
            data-tasks-list-empty="scope"
          >
            {getMessage("shell.stage.tasks.empty")}
          </p>
        ) : visibleTasks.length === 0 ? (
          <p
            className="shell-stage-empty"
            data-stage-empty=""
            data-tasks-list-empty="filter"
          >
            {getMessage("tasks.list.empty")}
          </p>
        ) : (
          <ul
            className="tasks-list"
            data-tasks-list=""
            aria-label={getMessage("tasks.list.region")}
          >
            {visibleTasks.map((task) => {
              const selected = task.id === selectedTaskId;
              const readiness = deriveTaskReadiness(task, tasks, drones);
              const filterState = classifyTaskFilter(task, tasks, drones);
              return (
                <li key={task.id} className="tasks-list-item">
                  <button
                    type="button"
                    className={`tasks-list-button${
                      selected ? " tasks-list-button-selected" : ""
                    }`}
                    data-task-id={task.id}
                    data-task-key={task.key}
                    data-task-status={task.status}
                    data-task-filter-state={filterState}
                    data-task-selected={selected ? "" : undefined}
                    aria-current={selected ? "true" : undefined}
                    onClick={() => handleSelectTask(task.id)}
                  >
                    <span className="tasks-list-key" data-task-list-key="">
                      {task.key}
                    </span>
                    <span className="tasks-list-title">{task.title}</span>
                    <span className="tasks-list-chips">
                      <span className="tasks-chip" data-task-status-chip="">
                        {statusLabel(task.status)}
                      </span>
                      {task.status === "open" && readiness.ready ? (
                        <span
                          className="tasks-chip tasks-chip-ready"
                          data-task-readiness-chip=""
                        >
                          {getMessage("tasks.ready")}
                        </span>
                      ) : task.status === "open" && readiness.blocked ? (
                        <span
                          className="tasks-chip tasks-chip-blocked"
                          data-task-readiness-chip=""
                        >
                          {getMessage("tasks.blocked")}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>
      <div className="tasks-detail-pane" data-tasks-detail-pane="">
        {selectedTask === null ? (
          <p
            className="shell-stage-empty tasks-select-hint"
            data-task-select-hint=""
          >
            {getMessage("tasks.list.selectHint")}
          </p>
        ) : (
          <TaskDetailChrome
            task={selectedTask}
            allTasks={tasks}
            drones={drones}
            cards={cards}
            projects={projects}
            activeTab={activeTab}
            timeline={timelineEntries}
            timelineLoading={timelineLoading}
            timelineError={timelineError}
            cardsHistoryOpen={cardsHistoryOpen}
            transcripts={transcripts}
            artifactUrls={artifactUrls}
            actionPending={actionPending}
            actionError={actionError}
            settleSummary={settleSummary}
            dropReason={dropReason}
            steerMessage={steerMessage}
            dropConfirmOpen={dropConfirmOpen}
            onBack={handleBack}
            onTabChange={handleTabChange}
            onSelectTask={handleSelectTask}
            onTimelineRetry={handleTimelineRetry}
            onToggleCardsHistory={handleToggleCardsHistory}
            onTranscriptToggle={handleTranscriptToggle}
            onTranscriptRetry={handleTranscriptRetry}
            onSettleSummaryChange={setSettleSummary}
            onDropReasonChange={setDropReason}
            onSteerMessageChange={setSteerMessage}
            onSettleDone={handleSettleDone}
            onSettleDropped={handleSettleDropped}
            onDropCancel={handleDropCancel}
            onDropConfirm={handleDropConfirm}
            onSteerSubmit={handleSteerSubmit}
            onCancelDrone={handleCancelDrone}
          />
        )}
      </div>
    </div>
  );
}
