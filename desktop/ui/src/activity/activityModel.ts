import type { CardSnapshot } from "../contract/generated";
import {
  DEFAULT_LOCALE,
  LOCALES,
  formatMessage,
  getMessage,
  type Locale,
} from "../generated/messages";
import { formatDate, formatTime } from "../lib/format";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import {
  createEmptyActivityPayload,
  isActivityKnownEventType,
  isActivityVisibleEventType,
  type ActivityActorKind,
  type ActivityEventParseOutcome,
  type ActivityEventPayload,
  type ActivityEventRecord,
  type ActivityEventRefs,
  type ActivityEventsParseOutcome,
  type ActivityFeedCategory,
  type ActivityFeedDay,
  type ActivityFeedItem,
  type ActivityFeedResult,
  type ActivityKnownEventType,
  type ActivityTarget,
} from "./activityWire";

export interface ActivityLookups {
  cards: readonly CardSnapshot[];
  tasks: readonly TaskRecord[];
  drones: readonly DroneRecord[];
  projects?: readonly { id: string; name: string }[];
}

export interface BuildActivityFeedOptions {
  projectFocus?: string | null;
  now?: Date;
  locale?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function pickString(
  raw: Record<string, unknown>,
  names: readonly string[],
): string | null {
  for (const name of names) {
    const value = nonEmptyString(raw[name]);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

function parseActorKind(input: unknown): ActivityActorKind {
  if (!isPlainObject(input)) {
    return "other";
  }
  const kind = input.kind;
  if (kind === "host" || kind === "mind" || kind === "drone") {
    return kind;
  }
  return "other";
}

function parseRefs(input: unknown): ActivityEventRefs | string {
  if (input === undefined || input === null) {
    return {
      projectId: null,
      taskId: null,
      droneId: null,
      cardId: null,
      sessionId: null,
    };
  }
  if (!isPlainObject(input)) {
    return "malformed_event_refs";
  }
  return {
    projectId: pickString(input, ["projectId", "project_id"]),
    taskId: pickString(input, ["taskId", "task_id"]),
    droneId: pickString(input, ["droneId", "drone_id"]),
    cardId: pickString(input, ["cardId", "card_id"]),
    sessionId: pickString(input, ["sessionId", "session_id"]),
  };
}

function parsePayload(
  input: Record<string, unknown>,
  type: ActivityKnownEventType,
): ActivityEventPayload {
  const payload = createEmptyActivityPayload();
  const isCardType = type.startsWith("card_");
  const isTaskOrDroneType =
    type.startsWith("task_") || type.startsWith("drone_");
  const status = pickString(input, ["status"]);
  const title = pickString(input, ["title"]);

  payload.projectId = pickString(input, ["projectId", "project_id"]);
  payload.cardId = pickString(input, ["cardId", "card_id"]);
  payload.cardTitle =
    pickString(input, ["cardTitle", "card_title"]) ??
    (isCardType ? title : null);
  payload.taskId = pickString(input, ["taskId", "task_id"]);
  payload.taskKey = pickString(input, ["taskKey", "task_key", "key"]);
  payload.taskTitle =
    pickString(input, ["taskTitle", "task_title"]) ??
    (isTaskOrDroneType ? title : null);
  payload.fromStatus = pickString(input, ["fromStatus", "from_status"]);
  payload.toStatus = pickString(input, ["toStatus", "to_status"]);
  payload.status = isCardType ? null : status;
  payload.cardStatus =
    pickString(input, ["cardStatus", "card_status"]) ??
    (isCardType ? status : null);
  payload.outcome = pickString(input, ["outcome"]);
  payload.summary = pickString(input, ["summary"]);
  payload.droneId = pickString(input, ["droneId", "drone_id"]);
  payload.droneTaskId =
    pickString(input, ["droneTaskId", "drone_task_id"]) ?? payload.taskId;
  payload.cutoffKind = pickString(input, [
    "cutoffKind",
    "cutoff_kind",
    "kind",
  ]);
  payload.cutoffStatus =
    pickString(input, ["cutoffStatus", "cutoff_status"]) ?? status;

  return payload;
}

export function parseActivityEvent(
  input: unknown,
): ActivityEventParseOutcome {
  if (!isPlainObject(input)) {
    return { kind: "resync", reason: "malformed_event_envelope" };
  }

  const seq = input.seq;
  if (
    typeof seq !== "number" ||
    !Number.isFinite(seq) ||
    !Number.isInteger(seq) ||
    seq < 0
  ) {
    return { kind: "resync", reason: "missing_or_invalid_seq" };
  }

  const rawType = input.type;
  if (
    typeof rawType !== "string" ||
    rawType.trim().length === 0
  ) {
    return { kind: "resync", reason: "missing_or_invalid_event_type" };
  }
  if (!isActivityKnownEventType(rawType)) {
    return {
      kind: "resync",
      reason: `unknown_event_type:${rawType}`,
    };
  }

  const createdAt = nonEmptyString(input.createdAt) ?? nonEmptyString(input.created_at);
  if (createdAt === null || Number.isNaN(Date.parse(createdAt))) {
    return { kind: "resync", reason: "missing_or_invalid_created_at" };
  }

  const refsInput = input.refs;
  const parsedRefs = parseRefs(refsInput);
  if (typeof parsedRefs === "string") {
    return { kind: "resync", reason: parsedRefs };
  }

  const payloadInput = input.payload;
  if (
    payloadInput !== undefined &&
    payloadInput !== null &&
    !isPlainObject(payloadInput)
  ) {
    return { kind: "resync", reason: "malformed_event_payload" };
  }
  const rawPayload = isPlainObject(payloadInput) ? payloadInput : {};

  const event: ActivityEventRecord = {
    seq,
    type: rawType,
    createdAt,
    actorKind: parseActorKind(input.actor),
    refs: parsedRefs,
    payload: parsePayload(rawPayload, rawType),
    visible: isActivityVisibleEventType(rawType),
  };
  return { kind: "ok", event };
}

export function parseActivityEvents(
  input: unknown,
): ActivityEventsParseOutcome {
  let rawEvents: readonly unknown[];
  if (Array.isArray(input)) {
    rawEvents = input;
  } else if (isPlainObject(input) && Array.isArray(input.events)) {
    rawEvents = input.events;
  } else {
    return { kind: "resync", reason: "malformed_events_envelope" };
  }

  const events: ActivityEventRecord[] = [];
  for (const rawEvent of rawEvents) {
    const parsed = parseActivityEvent(rawEvent);
    if (parsed.kind === "resync") {
      return parsed;
    }
    events.push(parsed.event);
  }

  events.sort((left, right) => left.seq - right.seq);
  return { kind: "ok", events };
}

export function mergeActivityEvents(
  existing: readonly ActivityEventRecord[],
  incoming: readonly ActivityEventRecord[],
): ActivityEventRecord[] {
  const bySeq = new Map<number, ActivityEventRecord>();
  for (const event of existing) {
    bySeq.set(event.seq, event);
  }
  for (const event of incoming) {
    bySeq.set(event.seq, event);
  }
  return [...bySeq.values()].sort((left, right) => left.seq - right.seq);
}

function resolveLocale(locale: string | undefined): Locale {
  if (
    locale !== undefined &&
    (LOCALES as readonly string[]).includes(locale)
  ) {
    return locale as Locale;
  }
  return DEFAULT_LOCALE;
}

function toDayKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function taskStatusLabel(raw: string | null, locale: Locale): string {
  switch (raw) {
    case "open":
      return getMessage("tasks.status.open", locale);
    case "active":
      return getMessage("tasks.status.active", locale);
    case "done":
      return getMessage("tasks.status.done", locale);
    case "dropped":
      return getMessage("tasks.status.dropped", locale);
    default:
      return (
        nonEmptyString(raw) ?? getMessage("activity.fallback.activity", locale)
      );
  }
}

function taskOutcomeLabel(raw: string | null, locale: Locale): string {
  switch (raw) {
    case "done":
      return getMessage("tasks.status.done", locale);
    case "dropped":
      return getMessage("tasks.status.dropped", locale);
    default:
      return (
        nonEmptyString(raw) ?? getMessage("activity.fallback.activity", locale)
      );
  }
}

function joinKeyTitle(
  key: string | null,
  title: string | null,
): string | null {
  if (key !== null && title !== null) {
    return `${key} ${title}`;
  }
  return key ?? title;
}

function categoryForType(type: string): ActivityFeedCategory {
  if (type.startsWith("card_")) {
    return "card";
  }
  if (type.startsWith("task_")) {
    return "task";
  }
  if (type.startsWith("drone_")) {
    return "drone";
  }
  return "turn";
}

interface PendingFeedEntry {
  item: ActivityFeedItem;
  createdAtMs: number;
}

export function buildActivityFeed(
  events: readonly ActivityEventRecord[],
  lookups: ActivityLookups,
  options?: BuildActivityFeedOptions,
): ActivityFeedResult {
  const messageLocale = resolveLocale(options?.locale);
  const formatLocale = options?.locale;

  const nowDate = options?.now ?? new Date();
  const todayKey = toDayKey(nowDate);
  const yesterdayDate = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate() - 1,
  );
  const yesterdayKey = toDayKey(yesterdayDate);

  const rawFocus = options?.projectFocus;
  const trimmedFocus =
    rawFocus === undefined || rawFocus === null ? null : rawFocus.trim();
  const focus = trimmedFocus === null || trimmedFocus.length === 0
    ? null
    : trimmedFocus;

  const cardsById = new Map<string, CardSnapshot>();
  for (const card of lookups.cards) {
    cardsById.set(card.id, card);
  }
  const tasksById = new Map<string, TaskRecord>();
  for (const task of lookups.tasks) {
    tasksById.set(task.id, task);
  }
  const dronesById = new Map<string, DroneRecord>();
  for (const drone of lookups.drones) {
    dronesById.set(drone.id, drone);
  }
  const projectsById = new Map<string, string>();
  for (const project of lookups.projects ?? []) {
    const name = nonEmptyString(project.name);
    if (name !== null) {
      projectsById.set(project.id, name);
    }
  }

  const unknownProjectLabel = getMessage(
    "activity.modal.unknownProject",
    messageLocale,
  );

  const fallbackCard = getMessage("activity.fallback.card", messageLocale);
  const fallbackTask = getMessage("activity.fallback.task", messageLocale);
  const fallbackActivity = getMessage(
    "activity.fallback.activity",
    messageLocale,
  );

  const pending: PendingFeedEntry[] = [];

  for (const record of events) {
    if (!record.visible || !isActivityVisibleEventType(record.type)) {
      continue;
    }

    const type = record.type;
    const refs = record.refs;
    const payload = record.payload;

    const cardId = nonEmptyString(payload.cardId) ?? nonEmptyString(refs.cardId);
    const refsTaskId = nonEmptyString(refs.taskId);
    const payloadTaskId = nonEmptyString(payload.taskId);
    const droneId =
      nonEmptyString(refs.droneId) ?? nonEmptyString(payload.droneId);
    const drone = droneId === null ? undefined : dronesById.get(droneId);
    const taskId =
      refsTaskId ??
      payloadTaskId ??
      nonEmptyString(drone?.taskId) ??
      nonEmptyString(payload.droneTaskId);

    const card = cardId === null ? undefined : cardsById.get(cardId);
    const task = taskId === null ? undefined : tasksById.get(taskId);
    const droneTask =
      drone === undefined ? undefined : tasksById.get(drone.taskId);

    const projectId =
      nonEmptyString(refs.projectId) ??
      nonEmptyString(payload.projectId) ??
      nonEmptyString(task?.projectId) ??
      nonEmptyString(card?.projectId) ??
      nonEmptyString(droneTask?.projectId) ??
      null;

    if (focus !== null && projectId !== focus) {
      continue;
    }

    let target: ActivityTarget | null = null;
    if (type.startsWith("card_")) {
      target = cardId === null ? null : { kind: "card", cardId };
    } else if (type.startsWith("task_") || type.startsWith("drone_")) {
      target = taskId === null ? null : { kind: "task", taskId };
    } else if (type.startsWith("turn_cutoff_")) {
      if (cardId !== null) {
        target = { kind: "card", cardId };
      } else if (taskId !== null) {
        target = { kind: "task", taskId };
      }
    }

    const cardLabel =
      nonEmptyString(card?.title) ??
      nonEmptyString(payload.cardTitle) ??
      fallbackCard;

    const snapshotTaskLabel = joinKeyTitle(
      nonEmptyString(task?.key),
      nonEmptyString(task?.title),
    );
    const payloadTaskLabel = joinKeyTitle(
      nonEmptyString(payload.taskKey),
      nonEmptyString(payload.taskTitle),
    );
    const taskLabel = snapshotTaskLabel ?? payloadTaskLabel ?? fallbackTask;

    const cutoffTargetLabel =
      target === null
        ? fallbackActivity
        : target.kind === "card"
          ? cardLabel
          : taskLabel;

    let text = "";
    switch (type) {
      case "card_created":
        text = formatMessage(
          "activity.kind.cardCreated",
          { card: cardLabel },
          messageLocale,
        );
        break;
      case "card_answered":
        text = formatMessage(
          "activity.kind.cardAnswered",
          { card: cardLabel },
          messageLocale,
        );
        break;
      case "card_withdrawn":
        text = formatMessage(
          "activity.kind.cardWithdrawn",
          { card: cardLabel },
          messageLocale,
        );
        break;
      case "task_created":
        text = formatMessage(
          "activity.kind.taskCreated",
          { task: taskLabel },
          messageLocale,
        );
        break;
      case "task_status_changed":
        text = formatMessage(
          "activity.kind.taskStatusChanged",
          {
            task: taskLabel,
            status: taskStatusLabel(
              payload.toStatus ?? payload.status,
              messageLocale,
            ),
          },
          messageLocale,
        );
        break;
      case "task_settled":
        text = formatMessage(
          "activity.kind.taskSettled",
          {
            task: taskLabel,
            outcome: taskOutcomeLabel(payload.outcome, messageLocale),
          },
          messageLocale,
        );
        break;
      case "drone_dispatched":
        text = formatMessage(
          "activity.kind.droneDispatched",
          { task: taskLabel },
          messageLocale,
        );
        break;
      case "drone_reported":
        text = formatMessage(
          "activity.kind.droneReported",
          { task: taskLabel },
          messageLocale,
        );
        break;
      case "drone_interrupted":
        text = formatMessage(
          "activity.kind.droneInterrupted",
          { task: taskLabel },
          messageLocale,
        );
        break;
      case "drone_finished":
        text = formatMessage(
          "activity.kind.droneFinished",
          { task: taskLabel },
          messageLocale,
        );
        break;
      case "drone_failed":
        text = formatMessage(
          "activity.kind.droneFailed",
          { task: taskLabel },
          messageLocale,
        );
        break;
      case "drone_cancelled":
        text = formatMessage(
          "activity.kind.droneCancelled",
          { task: taskLabel },
          messageLocale,
        );
        break;
      case "turn_cutoff_opened":
        text = formatMessage(
          "activity.kind.turnCutoffOpened",
          { target: cutoffTargetLabel },
          messageLocale,
        );
        break;
      case "turn_cutoff_resolved":
        text = formatMessage(
          "activity.kind.turnCutoffResolved",
          { target: cutoffTargetLabel },
          messageLocale,
        );
        break;
      case "turn_cutoff_dismissed":
        text = formatMessage(
          "activity.kind.turnCutoffDismissed",
          { target: cutoffTargetLabel },
          messageLocale,
        );
        break;
    }

    const createdAtDate = new Date(record.createdAt);
    const dayKey = toDayKey(createdAtDate);
    const createdAtMs = Date.parse(record.createdAt);
    const projectLabel =
      projectId === null
        ? null
        : (projectsById.get(projectId) ?? unknownProjectLabel);
    const targetLabel =
      target === null
        ? null
        : target.kind === "card"
          ? cardLabel
          : taskLabel;

    pending.push({
      createdAtMs: Number.isNaN(createdAtMs) ? 0 : createdAtMs,
      item: {
        id: `activity-seq-${record.seq}`,
        seq: record.seq,
        type,
        createdAt: record.createdAt,
        dayKey,
        timeLabel: formatTime(record.createdAt, formatLocale),
        exactTimestamp: `${formatDate(record.createdAt, formatLocale)} ${formatTime(record.createdAt, formatLocale)}`,
        text,
        category: categoryForType(type),
        actorKind: record.actorKind,
        projectId,
        projectLabel,
        target,
        targetLabel,
      },
    });
  }

  pending.sort(
    (left, right) =>
      right.createdAtMs - left.createdAtMs || right.item.seq - left.item.seq,
  );

  const dayBuckets: Array<{
    dayKey: string;
    label: string;
    items: ActivityFeedItem[];
  }> = [];

  for (const entry of pending) {
    const item = entry.item;
    let bucket = dayBuckets[dayBuckets.length - 1];
    if (bucket === undefined || bucket.dayKey !== item.dayKey) {
      let label: string;
      if (item.dayKey === todayKey) {
        label = getMessage("activity.day.today", messageLocale);
      } else if (item.dayKey === yesterdayKey) {
        label = getMessage("activity.day.yesterday", messageLocale);
      } else {
        label = formatDate(item.createdAt, formatLocale);
      }
      bucket = { dayKey: item.dayKey, label, items: [] };
      dayBuckets.push(bucket);
    }
    bucket.items.push(item);
  }

  const days: ActivityFeedDay[] = dayBuckets.map((bucket) => ({
    dayKey: bucket.dayKey,
    label: bucket.label,
    items: bucket.items,
  }));

  return { days, itemCount: pending.length };
}
