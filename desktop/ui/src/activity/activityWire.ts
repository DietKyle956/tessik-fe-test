export const ACTIVITY_VISIBLE_EVENT_TYPES = [
  "card_created",
  "card_answered",
  "card_withdrawn",
  "task_created",
  "task_status_changed",
  "task_settled",
  "drone_dispatched",
  "drone_reported",
  "drone_interrupted",
  "drone_finished",
  "drone_failed",
  "drone_cancelled",
  "turn_cutoff_opened",
  "turn_cutoff_resolved",
  "turn_cutoff_dismissed",
] as const;

export type ActivityVisibleEventType =
  (typeof ACTIVITY_VISIBLE_EVENT_TYPES)[number];

export const ACTIVITY_QUIET_EVENT_TYPES = [
  "card_read",
  "card_revised",
  "card_replied",
  "task_updated",
  "task_linked",
  "task_unlinked",
  "drone_steered",
  "session_opened",
  "session_started",
  "session_renewed",
  "session_closed",
  "usage_recorded",
  "usage_event",
  "command_receipt",
  "hub_name_set",
  "model_role_changed",
  "provider_status_changed",
] as const;

export type ActivityQuietEventType = (typeof ACTIVITY_QUIET_EVENT_TYPES)[number];

export type ActivityKnownEventType =
  | ActivityVisibleEventType
  | ActivityQuietEventType;

export type ActivityActorKind = "host" | "mind" | "drone" | "other";

export interface ActivityEventRefs {
  projectId: string | null;
  taskId: string | null;
  droneId: string | null;
  cardId: string | null;
  sessionId: string | null;
}

export interface ActivityEventPayload {
  projectId: string | null;
  cardId: string | null;
  cardTitle: string | null;
  cardStatus: string | null;
  taskId: string | null;
  taskKey: string | null;
  taskTitle: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  status: string | null;
  outcome: string | null;
  summary: string | null;
  droneId: string | null;
  droneTaskId: string | null;
  cutoffKind: string | null;
  cutoffStatus: string | null;
}

export interface ActivityEventRecord {
  seq: number;
  type: ActivityKnownEventType;
  createdAt: string;
  actorKind: ActivityActorKind;
  refs: ActivityEventRefs;
  payload: ActivityEventPayload;
  visible: boolean;
}

export type ActivityEventsParseOutcome =
  | { kind: "ok"; events: ActivityEventRecord[] }
  | { kind: "resync"; reason: string };

export type ActivityEventParseOutcome =
  | { kind: "ok"; event: ActivityEventRecord }
  | { kind: "resync"; reason: string };

export type ActivityTarget =
  | { kind: "task"; taskId: string }
  | { kind: "card"; cardId: string };

export type ActivityFeedCategory = "card" | "task" | "drone" | "turn";

export interface ActivityFeedItem {
  id: string;
  seq: number;
  type: ActivityVisibleEventType;
  createdAt: string;
  dayKey: string;
  timeLabel: string;
  exactTimestamp: string;
  text: string;
  category: ActivityFeedCategory;
  actorKind: ActivityActorKind;
  projectId: string | null;
  projectLabel: string | null;
  target: ActivityTarget | null;
  targetLabel: string | null;
}

export interface ActivityFeedDay {
  dayKey: string;
  label: string;
  items: readonly ActivityFeedItem[];
}

export interface ActivityFeedResult {
  days: ActivityFeedDay[];
  itemCount: number;
}

export interface ActivityDataSource {
  fetchActivityEvents(): Promise<readonly ActivityEventRecord[]>;
}

export class ActivityReadError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(error: { code: string; message: string; retryable: boolean }) {
    super(error.message);
    this.name = "ActivityReadError";
    this.code = error.code;
    this.retryable = error.retryable;
  }
}

const VISIBLE_EVENT_TYPE_SET: ReadonlySet<string> = new Set(
  ACTIVITY_VISIBLE_EVENT_TYPES,
);

const QUIET_EVENT_TYPE_SET: ReadonlySet<string> = new Set(
  ACTIVITY_QUIET_EVENT_TYPES,
);

export function isActivityVisibleEventType(
  type: string,
): type is ActivityVisibleEventType {
  return VISIBLE_EVENT_TYPE_SET.has(type);
}

export function isActivityQuietEventType(
  type: string,
): type is ActivityQuietEventType {
  return QUIET_EVENT_TYPE_SET.has(type);
}

export function isActivityKnownEventType(
  type: string,
): type is ActivityKnownEventType {
  return VISIBLE_EVENT_TYPE_SET.has(type) || QUIET_EVENT_TYPE_SET.has(type);
}

export function createEmptyActivityPayload(): ActivityEventPayload {
  return {
    projectId: null,
    cardId: null,
    cardTitle: null,
    cardStatus: null,
    taskId: null,
    taskKey: null,
    taskTitle: null,
    fromStatus: null,
    toStatus: null,
    status: null,
    outcome: null,
    summary: null,
    droneId: null,
    droneTaskId: null,
    cutoffKind: null,
    cutoffStatus: null,
  };
}
