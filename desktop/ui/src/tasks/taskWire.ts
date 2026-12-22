import type { ArtifactPayload, CardEvidence } from "../cards/cardWire";

export const TASK_STATUSES = ["open", "active", "done", "dropped"] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_OUTCOMES = ["done", "dropped"] as const;

export type TaskOutcome = (typeof TASK_OUTCOMES)[number];

export const TASK_LINK_KINDS = [
  "blocks",
  "related",
  "discovered_from",
  "replaced_by",
] as const;

export type TaskLinkKind = (typeof TASK_LINK_KINDS)[number];

export const TASK_FILTERS = [
  "ready",
  "active",
  "blocked",
  "closed",
] as const;

export type TaskFilter = (typeof TASK_FILTERS)[number];

export const TASK_TABS = [
  "overview",
  "timeline",
  "cards",
  "drones",
] as const;

export type TaskTab = (typeof TASK_TABS)[number];

export const DRONE_STATUSES = [
  "pending",
  "running",
  "idle",
  "interrupted",
  "done",
  "failed",
  "cancelled",
] as const;

export type DroneStatus = (typeof DRONE_STATUSES)[number];

export const ACTIVE_DRONE_STATUSES = [
  "pending",
  "running",
  "idle",
  "interrupted",
] as const;

export type ActiveDroneStatus = (typeof ACTIVE_DRONE_STATUSES)[number];

export interface ProjectRecord {
  id: string;
  key: string;
  name: string;
}

export interface TaskLinkRecord {
  id: string;
  kind: TaskLinkKind;
  subjectTaskId: string;
  objectTaskId: string;
}

export interface TaskRecord {
  id: string;
  projectId: string;
  key: string;
  title: string;
  description: string;
  status: TaskStatus;
  outcome: TaskOutcome | null;
  summary: string | null;
  parentId: string | null;
  repoId: string | null;
  repoName: string | null;
  links: TaskLinkRecord[];
  held: boolean;
  curvedLinked: boolean;
  curvedStatus: string | null;
  createdAt: string;
  updatedAt: string;
  settledAt: string | null;
}

export interface TaskBlockedReasons {
  unresolvedBlockerIds: string[];
  hold: boolean;
  curvedRefusing: boolean;
}

export interface TaskReadiness {
  ready: boolean;
  blocked: boolean;
  reasons: TaskBlockedReasons;
  activeDrone: boolean;
}

export interface SettleGate {
  allowed: boolean;
  unresolvedBlockerIds: string[];
  hold: boolean;
  activeDrone: boolean;
}

export interface DroneRecord {
  id: string;
  taskId: string;
  status: DroneStatus;
  modelRole: string;
  report: string | null;
  evidence: CardEvidence | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskTimelineEntry {
  id: string;
  seq: number;
  taskId: string | null;
  type: string;
  actorKind: string;
  createdAt: string;
  summary: string | null;
  droneId: string | null;
  outcome: TaskOutcome | null;
  fromStatus: TaskStatus | null;
  toStatus: TaskStatus | null;
}

export interface DroneTranscriptEntry {
  id: string;
  role: string;
  text: string;
  createdAt: string | null;
}

export interface TaskLinkView {
  id: string;
  kind: TaskLinkKind;
  direction: "outgoing" | "incoming";
  otherTaskId: string;
  otherTaskKey: string | null;
  otherTaskTitle: string | null;
}

export interface SettleTaskCommand {
  type: "settle_task";
  content: {
    taskId: string;
    outcome: TaskOutcome;
    summary?: string;
  };
}

export interface SteerDroneCommand {
  type: "steer_drone";
  content: {
    droneId: string;
    message: string;
  };
}

export interface CancelDroneCommand {
  type: "cancel_drone";
  content: {
    droneId: string;
  };
}

export type TaskCommand =
  | SettleTaskCommand
  | SteerDroneCommand
  | CancelDroneCommand;

export interface SettleTaskResult {
  task: TaskRecord;
}

export interface SteerDroneResult {
  drone: DroneRecord;
}

export interface CancelDroneResult {
  drone: DroneRecord;
}

export interface TaskDataSource {
  fetchTaskTimeline(taskId: string): Promise<readonly TaskTimelineEntry[]>;
  fetchDroneTranscript(
    droneId: string,
  ): Promise<readonly DroneTranscriptEntry[]>;
  fetchArtifact(artifactId: string): Promise<ArtifactPayload>;
  settleTask(command: SettleTaskCommand): Promise<SettleTaskResult>;
  steerDrone(command: SteerDroneCommand): Promise<SteerDroneResult>;
  cancelDrone(command: CancelDroneCommand): Promise<CancelDroneResult>;
}

export const TASK_REFUSAL_REASONS = [
  "task_not_open",
  "active_drone",
  "open_children",
  "curved_owned_field",
  "drone_terminal",
  "drone_not_active",
  "empty_message",
  "invalid_input",
  "refused",
  "generic",
] as const;

export type TaskRefusalReason = (typeof TASK_REFUSAL_REASONS)[number];

export class TaskCommandError extends Error {
  readonly reason: TaskRefusalReason;
  readonly code: string;

  constructor(
    reason: TaskRefusalReason,
    message: string,
    code: string = "refused",
  ) {
    super(message);
    this.name = "TaskCommandError";
    this.reason = reason;
    this.code = code;
  }
}

export type TaskActionPlan =
  | { kind: "accepted"; command: TaskCommand }
  | { kind: "refused"; reason: TaskRefusalReason };
