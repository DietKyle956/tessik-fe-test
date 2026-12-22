import type { CardSnapshot } from "../contract/generated";
import { normalizeProjectFocus } from "../shell/shellData";
import {
  orderHistoryCards,
  orderOpenCards,
  parseCardEvidence,
} from "../cards/cardModel";
import type { CardEvidence } from "../cards/cardWire";
import {
  ACTIVE_DRONE_STATUSES,
  DRONE_STATUSES,
  TASK_LINK_KINDS,
  TASK_OUTCOMES,
  TASK_STATUSES,
  TaskCommandError,
  type CancelDroneCommand,
  type DroneRecord,
  type DroneStatus,
  type DroneTranscriptEntry,
  type ProjectRecord,
  type SettleGate,
  type SettleTaskCommand,
  type SteerDroneCommand,
  type TaskActionPlan,
  type TaskFilter,
  type TaskLinkKind,
  type TaskLinkRecord,
  type TaskLinkView,
  type TaskOutcome,
  type TaskReadiness,
  type TaskRecord,
  type TaskRefusalReason,
  type TaskStatus,
  type TaskTimelineEntry,
} from "./taskWire";

const MAX_TASK_SUMMARY_BYTES = 4096;
const MAX_DRONE_MESSAGE_BYTES = 4096;

const textEncoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickField(
  raw: Record<string, unknown>,
  camel: string,
  snake: string,
): unknown {
  const camelValue = raw[camel];
  if (camelValue !== undefined) {
    return camelValue;
  }
  return raw[snake];
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isTaskStatus(value: unknown): value is TaskStatus {
  return (
    typeof value === "string" &&
    (TASK_STATUSES as readonly string[]).includes(value)
  );
}

function isTaskOutcome(value: unknown): value is TaskOutcome {
  return (
    typeof value === "string" &&
    (TASK_OUTCOMES as readonly string[]).includes(value)
  );
}

function isDroneStatus(value: unknown): value is DroneStatus {
  return (
    typeof value === "string" &&
    (DRONE_STATUSES as readonly string[]).includes(value)
  );
}

function isTaskLinkKind(value: unknown): value is TaskLinkKind {
  return (
    typeof value === "string" &&
    (TASK_LINK_KINDS as readonly string[]).includes(value)
  );
}

function compareStringsAsc(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function compareTaskKeys(a: string, b: string): number {
  const lastDashA = a.lastIndexOf("-");
  const lastDashB = b.lastIndexOf("-");
  if (lastDashA <= 0 || lastDashB <= 0) {
    return compareStringsAsc(a, b);
  }
  const prefixA = a.slice(0, lastDashA);
  const prefixB = b.slice(0, lastDashB);
  if (prefixA !== prefixB) {
    return compareStringsAsc(prefixA, prefixB);
  }
  const suffixA = a.slice(lastDashA + 1);
  const suffixB = b.slice(lastDashB + 1);
  if (/^\d+$/.test(suffixA) && /^\d+$/.test(suffixB)) {
    const numericA = Number(suffixA);
    const numericB = Number(suffixB);
    if (numericA !== numericB) {
      return numericA < numericB ? -1 : 1;
    }
  }
  return compareStringsAsc(a, b);
}

function compareTaskRecordsByOrder(a: TaskRecord, b: TaskRecord): number {
  const byProject = compareStringsAsc(a.projectId, b.projectId);
  if (byProject !== 0) {
    return byProject;
  }
  const byKey = compareTaskKeys(a.key, b.key);
  if (byKey !== 0) {
    return byKey;
  }
  return compareStringsAsc(a.id, b.id);
}

function parseTaskLink(input: unknown): TaskLinkRecord | null {
  if (!isPlainObject(input)) {
    return null;
  }
  if (!isTaskLinkKind(input.kind)) {
    return null;
  }
  const subjectTaskId = nonEmptyString(
    pickField(input, "subjectTaskId", "subject_task_id"),
  );
  const objectTaskId = nonEmptyString(
    pickField(input, "objectTaskId", "object_task_id"),
  );
  if (subjectTaskId === null || objectTaskId === null) {
    return null;
  }
  const id =
    nonEmptyString(input.id) ??
    `${input.kind}:${subjectTaskId}:${objectTaskId}`;
  return {
    id,
    kind: input.kind,
    subjectTaskId,
    objectTaskId,
  };
}

export function parseProjectRecord(input: unknown): ProjectRecord | null {
  if (!isPlainObject(input)) {
    return null;
  }
  const id = nonEmptyString(input.id);
  if (id === null) {
    return null;
  }
  const key = nonEmptyString(input.key) ?? id;
  const name = nonEmptyString(input.name) ?? key;
  return { id, key, name };
}

export function parseTaskRecord(input: unknown): TaskRecord | null {
  if (!isPlainObject(input)) {
    return null;
  }
  const id = nonEmptyString(input.id);
  if (id === null) {
    return null;
  }
  const projectId = nonEmptyString(
    pickField(input, "projectId", "project_id"),
  );
  if (projectId === null) {
    return null;
  }
  const key = nonEmptyString(input.key);
  if (key === null) {
    return null;
  }
  const title = nonEmptyString(input.title);
  if (title === null) {
    return null;
  }
  if (!isTaskStatus(input.status)) {
    return null;
  }
  const status = input.status;

  const createdAtCandidate = nonEmptyString(
    pickField(input, "createdAt", "created_at"),
  );
  const updatedAtCandidate = nonEmptyString(
    pickField(input, "updatedAt", "updated_at"),
  );
  const createdAt = createdAtCandidate ?? updatedAtCandidate;
  if (createdAt === null) {
    return null;
  }
  const updatedAt = updatedAtCandidate ?? createdAt;

  let outcome: TaskOutcome | null = isTaskOutcome(input.outcome)
    ? input.outcome
    : null;
  if (
    outcome === null &&
    (status === "done" || status === "dropped")
  ) {
    outcome = status;
  }

  const summary =
    typeof input.summary === "string" ? input.summary : null;
  const parentId =
    nonEmptyString(pickField(input, "parentId", "parent_id")) ?? null;

  const repo = isPlainObject(input.repo) ? input.repo : null;
  const repoId =
    nonEmptyString(pickField(input, "repoId", "repo_id")) ??
    (repo === null ? null : nonEmptyString(repo.id));
  const repoName =
    nonEmptyString(pickField(input, "repoName", "repo_name")) ??
    (repo === null ? null : nonEmptyString(repo.name));

  const links: TaskLinkRecord[] = Array.isArray(input.links)
    ? input.links
        .map(parseTaskLink)
        .filter((link): link is TaskLinkRecord => link !== null)
    : [];

  const held = typeof input.held === "boolean" ? input.held : false;
  const curvedStatus =
    nonEmptyString(
      pickField(input, "curvedStatus", "curved_status"),
    ) ?? null;
  const curvedLinkedRaw = pickField(
    input,
    "curvedLinked",
    "curved_linked",
  );
  const curvedLinked =
    typeof curvedLinkedRaw === "boolean"
      ? curvedLinkedRaw
      : curvedStatus !== null;

  const settledAt =
    nonEmptyString(pickField(input, "settledAt", "settled_at")) ?? null;
  const description =
    typeof input.description === "string" ? input.description : "";

  return {
    id,
    projectId,
    key,
    title,
    description,
    status,
    outcome,
    summary,
    parentId,
    repoId,
    repoName,
    links,
    held,
    curvedLinked,
    curvedStatus,
    createdAt,
    updatedAt,
    settledAt,
  };
}

export function parseDroneRecord(input: unknown): DroneRecord | null {
  if (!isPlainObject(input)) {
    return null;
  }
  const id = nonEmptyString(input.id);
  if (id === null) {
    return null;
  }
  const taskId = nonEmptyString(pickField(input, "taskId", "task_id"));
  if (taskId === null) {
    return null;
  }
  if (!isDroneStatus(input.status)) {
    return null;
  }
  const createdAtCandidate = nonEmptyString(
    pickField(input, "createdAt", "created_at"),
  );
  const updatedAtCandidate = nonEmptyString(
    pickField(input, "updatedAt", "updated_at"),
  );
  const createdAt = createdAtCandidate ?? updatedAtCandidate;
  if (createdAt === null) {
    return null;
  }
  const updatedAt = updatedAtCandidate ?? createdAt;

  const modelRole =
    nonEmptyString(pickField(input, "modelRole", "model_role")) ?? "drone";
  const report = typeof input.report === "string" ? input.report : null;

  let evidence: CardEvidence | null = null;
  if (input.evidence !== undefined && input.evidence !== null) {
    try {
      evidence = parseCardEvidence(input.evidence);
    } catch {
      return null;
    }
  }

  return {
    id,
    taskId,
    status: input.status,
    modelRole,
    report,
    evidence,
    createdAt,
    updatedAt,
  };
}

export function parseTaskTimeline(input: unknown): TaskTimelineEntry[] {
  let rawEntries: unknown;
  if (Array.isArray(input)) {
    rawEntries = input;
  } else if (isPlainObject(input)) {
    if (Array.isArray(input.events)) {
      rawEntries = input.events;
    } else if (Array.isArray(input.entries)) {
      rawEntries = input.entries;
    } else {
      throw new Error(
        "TaskTimeline must be an array or contain events or entries",
      );
    }
  } else {
    throw new Error(
      "TaskTimeline must be an array or contain events or entries",
    );
  }

  const entries = (rawEntries as unknown[]).map((item, index) => {
    if (!isPlainObject(item)) {
      throw new Error(`TaskTimeline[${index}] must be an object`);
    }
    const seq = item.seq;
    if (typeof seq !== "number" || !Number.isFinite(seq)) {
      throw new Error(`TaskTimeline[${index}].seq must be a number`);
    }
    const type = nonEmptyString(item.type);
    if (type === null) {
      throw new Error(`TaskTimeline[${index}].type must be a non-empty string`);
    }
    const createdAt = nonEmptyString(
      pickField(item, "createdAt", "created_at"),
    );
    if (createdAt === null) {
      throw new Error(
        `TaskTimeline[${index}].createdAt must be a non-empty string`,
      );
    }
    const id = nonEmptyString(item.id) ?? `seq-${seq}`;
    const taskId = nonEmptyString(pickField(item, "taskId", "task_id"));
    const actorKind =
      nonEmptyString(pickField(item, "actorKind", "actor_kind")) ?? "host";
    const summary =
      typeof item.summary === "string" ? item.summary : null;
    const droneId = nonEmptyString(pickField(item, "droneId", "drone_id"));
    const outcome = isTaskOutcome(item.outcome) ? item.outcome : null;
    const rawFromStatus = pickField(item, "fromStatus", "from_status");
    const fromStatus = isTaskStatus(rawFromStatus) ? rawFromStatus : null;
    const rawToStatus = pickField(item, "toStatus", "to_status");
    const toStatus = isTaskStatus(rawToStatus) ? rawToStatus : null;
    return {
      id,
      seq,
      taskId,
      type,
      actorKind,
      createdAt,
      summary,
      droneId,
      outcome,
      fromStatus,
      toStatus,
    };
  });

  entries.sort((a, b) => {
    if (a.seq !== b.seq) {
      return a.seq - b.seq;
    }
    return compareStringsAsc(a.id, b.id);
  });
  return entries;
}

export function parseDroneTranscript(input: unknown): DroneTranscriptEntry[] {
  let rawEntries: unknown;
  if (Array.isArray(input)) {
    rawEntries = input;
  } else if (isPlainObject(input)) {
    if (Array.isArray(input.entries)) {
      rawEntries = input.entries;
    } else if (Array.isArray(input.messages)) {
      rawEntries = input.messages;
    } else {
      throw new Error(
        "DroneTranscript must be an array or contain entries or messages",
      );
    }
  } else {
    throw new Error(
      "DroneTranscript must be an array or contain entries or messages",
    );
  }

  return (rawEntries as unknown[]).map((item, index) => {
    if (!isPlainObject(item)) {
      throw new Error(`DroneTranscript[${index}] must be an object`);
    }
    const role = nonEmptyString(item.role);
    if (role === null) {
      throw new Error(
        `DroneTranscript[${index}].role must be a non-empty string`,
      );
    }
    if (typeof item.text !== "string") {
      throw new Error(`DroneTranscript[${index}].text must be a string`);
    }
    const id = nonEmptyString(item.id) ?? `entry-${index}`;
    const rawCreatedAt = pickField(item, "createdAt", "created_at");
    const createdAt =
      typeof rawCreatedAt === "string" ? rawCreatedAt : null;
    return { id, role, text: item.text, createdAt };
  });
}

export function parseProjectRecords(
  inputs: readonly unknown[],
): ProjectRecord[] {
  if (!Array.isArray(inputs)) {
    return [];
  }
  const records: ProjectRecord[] = [];
  for (const input of inputs) {
    const record = parseProjectRecord(input);
    if (record !== null) {
      records.push(record);
    }
  }
  return records;
}

export function parseTaskRecords(inputs: readonly unknown[]): TaskRecord[] {
  if (!Array.isArray(inputs)) {
    return [];
  }
  const records: TaskRecord[] = [];
  for (const input of inputs) {
    const record = parseTaskRecord(input);
    if (record !== null) {
      records.push(record);
    }
  }
  return records;
}

export function parseDroneRecords(inputs: readonly unknown[]): DroneRecord[] {
  if (!Array.isArray(inputs)) {
    return [];
  }
  const records: DroneRecord[] = [];
  for (const input of inputs) {
    const record = parseDroneRecord(input);
    if (record !== null) {
      records.push(record);
    }
  }
  return records;
}

export function isActiveDroneStatus(status: DroneStatus): boolean {
  return (ACTIVE_DRONE_STATUSES as readonly string[]).includes(status);
}

export function getActiveDroneForTask(
  taskId: string,
  drones: readonly DroneRecord[],
): DroneRecord | null {
  const candidates = drones
    .filter(
      (drone) =>
        drone.taskId === taskId && isActiveDroneStatus(drone.status),
    )
    .sort((a, b) => {
      const byCreatedAt = compareStringsAsc(a.createdAt, b.createdAt);
      if (byCreatedAt !== 0) {
        return byCreatedAt;
      }
      return compareStringsAsc(a.id, b.id);
    });
  return candidates[0] ?? null;
}

export function deriveTaskReadiness(
  task: TaskRecord,
  allTasks: readonly TaskRecord[],
  drones: readonly DroneRecord[],
): TaskReadiness {
  const linksById = new Map<string, TaskLinkRecord>();
  for (const source of allTasks) {
    for (const link of source.links) {
      if (!linksById.has(link.id)) {
        linksById.set(link.id, link);
      }
    }
  }
  for (const link of task.links) {
    if (!linksById.has(link.id)) {
      linksById.set(link.id, link);
    }
  }

  const taskById = new Map<string, TaskRecord>();
  for (const source of allTasks) {
    if (!taskById.has(source.id)) {
      taskById.set(source.id, source);
    }
  }

  const unresolvedIds = new Set<string>();
  for (const link of linksById.values()) {
    if (link.kind !== "blocks") {
      continue;
    }
    if (link.objectTaskId !== task.id) {
      continue;
    }
    if (link.subjectTaskId === task.id) {
      continue;
    }
    const blocker = taskById.get(link.subjectTaskId);
    if (
      blocker === undefined ||
      (blocker.status !== "done" && blocker.status !== "dropped")
    ) {
      unresolvedIds.add(link.subjectTaskId);
    }
  }
  const unresolvedBlockerIds = [...unresolvedIds].sort(compareStringsAsc);

  const hold = task.held;
  const curvedRefusing =
    task.curvedLinked && task.curvedStatus !== "todo";
  const activeDrone = getActiveDroneForTask(task.id, drones) !== null;
  const ready =
    task.status === "open" &&
    unresolvedBlockerIds.length === 0 &&
    !hold &&
    !curvedRefusing &&
    !activeDrone;
  const blocked = task.status === "open" && !ready;

  return {
    ready,
    blocked,
    reasons: { unresolvedBlockerIds, hold, curvedRefusing },
    activeDrone,
  };
}

export function deriveSettleGate(readiness: TaskReadiness): SettleGate {
  const unresolvedBlockerIds = [...readiness.reasons.unresolvedBlockerIds];
  const hold = readiness.reasons.hold;
  const activeDrone = readiness.activeDrone;
  return {
    allowed:
      unresolvedBlockerIds.length === 0 && !hold && !activeDrone,
    unresolvedBlockerIds,
    hold,
    activeDrone,
  };
}

export function classifyTaskFilter(
  task: TaskRecord,
  allTasks: readonly TaskRecord[],
  drones: readonly DroneRecord[],
): TaskFilter {
  if (task.status === "done" || task.status === "dropped") {
    return "closed";
  }
  if (task.status === "active") {
    return "active";
  }
  const readiness = deriveTaskReadiness(task, allTasks, drones);
  return readiness.ready ? "ready" : "blocked";
}

export function filterAndOrderTasks(
  tasks: readonly TaskRecord[],
  drones: readonly DroneRecord[],
  filter: TaskFilter,
  projectFocus: string | null,
): TaskRecord[] {
  const focus = normalizeProjectFocus(projectFocus);
  return tasks
    .filter((task) => {
      if (focus !== null && task.projectId !== focus) {
        return false;
      }
      return classifyTaskFilter(task, tasks, drones) === filter;
    })
    .sort(compareTaskRecordsByOrder);
}

export function getTaskParentChildren(
  task: TaskRecord,
  allTasks: readonly TaskRecord[],
): { parent: TaskRecord | null; children: TaskRecord[] } {
  let parent: TaskRecord | null = null;
  if (task.parentId !== null && task.parentId !== task.id) {
    parent =
      allTasks.find(
        (candidate) =>
          candidate.id === task.parentId && candidate.id !== task.id,
      ) ?? null;
  }
  const children = allTasks
    .filter(
      (candidate) =>
        candidate.id !== task.id && candidate.parentId === task.id,
    )
    .sort((a, b) => {
      const byKey = compareTaskKeys(a.key, b.key);
      if (byKey !== 0) {
        return byKey;
      }
      return compareStringsAsc(a.id, b.id);
    });
  return { parent, children };
}

export function getTaskLinkViews(
  task: TaskRecord,
  allTasks: readonly TaskRecord[],
): TaskLinkView[] {
  const linksById = new Map<string, TaskLinkRecord>();
  for (const source of allTasks) {
    for (const link of source.links) {
      if (!linksById.has(link.id)) {
        linksById.set(link.id, link);
      }
    }
  }
  for (const link of task.links) {
    if (!linksById.has(link.id)) {
      linksById.set(link.id, link);
    }
  }

  const taskById = new Map<string, TaskRecord>();
  for (const source of allTasks) {
    if (!taskById.has(source.id)) {
      taskById.set(source.id, source);
    }
  }

  const views: TaskLinkView[] = [];
  for (const link of linksById.values()) {
    let direction: "outgoing" | "incoming";
    let otherTaskId: string;
    if (link.subjectTaskId === task.id) {
      direction = "outgoing";
      otherTaskId = link.objectTaskId;
    } else if (link.objectTaskId === task.id) {
      direction = "incoming";
      otherTaskId = link.subjectTaskId;
    } else {
      continue;
    }
    const otherTask = taskById.get(otherTaskId) ?? null;
    views.push({
      id: link.id,
      kind: link.kind,
      direction,
      otherTaskId,
      otherTaskKey: otherTask === null ? null : otherTask.key,
      otherTaskTitle: otherTask === null ? null : otherTask.title,
    });
  }

  views.sort((a, b) => {
    const byKind = compareStringsAsc(a.kind, b.kind);
    if (byKind !== 0) {
      return byKind;
    }
    const byDirection = compareStringsAsc(a.direction, b.direction);
    if (byDirection !== 0) {
      return byDirection;
    }
    const aRef = a.otherTaskKey ?? a.otherTaskId;
    const bRef = b.otherTaskKey ?? b.otherTaskId;
    const byRef = compareStringsAsc(aRef, bRef);
    if (byRef !== 0) {
      return byRef;
    }
    const byOtherId = compareStringsAsc(a.otherTaskId, b.otherTaskId);
    if (byOtherId !== 0) {
      return byOtherId;
    }
    return compareStringsAsc(a.id, b.id);
  });
  return views;
}

export function getTaskScopedCards(
  taskId: string,
  cards: readonly CardSnapshot[],
): { open: CardSnapshot[]; history: CardSnapshot[] } {
  const scoped = cards.filter((card) => card.taskId === taskId);
  return {
    open: orderOpenCards(scoped),
    history: orderHistoryCards(scoped),
  };
}

export function orderDronesForTask(
  taskId: string,
  drones: readonly DroneRecord[],
): DroneRecord[] {
  return drones
    .filter((drone) => drone.taskId === taskId)
    .sort((a, b) => {
      const byCreatedAt = compareStringsAsc(a.createdAt, b.createdAt);
      if (byCreatedAt !== 0) {
        return byCreatedAt;
      }
      return compareStringsAsc(a.id, b.id);
    });
}

export function planSettleTask(input: {
  task: TaskRecord;
  outcome: TaskOutcome;
  summary?: string;
}): TaskActionPlan {
  if (input.task.status === "done" || input.task.status === "dropped") {
    return { kind: "refused", reason: "task_not_open" };
  }
  const summary = (input.summary ?? "").trim();
  if (utf8ByteLength(summary) > MAX_TASK_SUMMARY_BYTES) {
    return { kind: "refused", reason: "invalid_input" };
  }
  const command: SettleTaskCommand = {
    type: "settle_task",
    content: {
      taskId: input.task.id,
      outcome: input.outcome,
      ...(summary.length > 0 ? { summary } : {}),
    },
  };
  return { kind: "accepted", command };
}

export function planSteerDrone(input: {
  drone: DroneRecord | null;
  message: string;
}): TaskActionPlan {
  if (input.drone === null) {
    return { kind: "refused", reason: "drone_not_active" };
  }
  if (!isActiveDroneStatus(input.drone.status)) {
    return { kind: "refused", reason: "drone_terminal" };
  }
  const message = input.message.trim();
  if (message.length === 0) {
    return { kind: "refused", reason: "empty_message" };
  }
  if (utf8ByteLength(message) > MAX_DRONE_MESSAGE_BYTES) {
    return { kind: "refused", reason: "invalid_input" };
  }
  const command: SteerDroneCommand = {
    type: "steer_drone",
    content: { droneId: input.drone.id, message },
  };
  return { kind: "accepted", command };
}

export function planCancelDrone(input: {
  drone: DroneRecord | null;
}): TaskActionPlan {
  if (input.drone === null) {
    return { kind: "refused", reason: "drone_not_active" };
  }
  if (!isActiveDroneStatus(input.drone.status)) {
    return { kind: "refused", reason: "drone_terminal" };
  }
  const command: CancelDroneCommand = {
    type: "cancel_drone",
    content: { droneId: input.drone.id },
  };
  return { kind: "accepted", command };
}

export function classifyTaskRefusal(error: {
  code: string;
  message: string;
  generic?: boolean;
  retryable?: boolean;
}): TaskRefusalReason {
  const haystack = `${error.code} ${error.message}`.toLowerCase();
  if (haystack.includes("open_children")) {
    return "open_children";
  }
  if (haystack.includes("active_drone")) {
    return "active_drone";
  }
  if (
    haystack.includes("curved_owned_field") ||
    haystack.includes("curved_owned")
  ) {
    return "curved_owned_field";
  }
  if (haystack.includes("task_not_open")) {
    return "task_not_open";
  }
  if (haystack.includes("drone_terminal")) {
    return "drone_terminal";
  }
  if (
    haystack.includes("drone_not_active") ||
    haystack.includes("drone_not_found")
  ) {
    return "drone_not_active";
  }
  if (haystack.includes("empty_message")) {
    return "empty_message";
  }
  if (error.code === "invalid_command") {
    return "invalid_input";
  }
  if (
    error.code === "network_error" ||
    error.code === "invalid_response" ||
    error.generic === true
  ) {
    return "generic";
  }
  if (error.code === "conflict" || error.code === "forbidden") {
    return "refused";
  }
  return "generic";
}

export function createTaskCommandError(error: {
  code: string;
  message: string;
  generic?: boolean;
  retryable?: boolean;
}): TaskCommandError {
  return new TaskCommandError(
    classifyTaskRefusal(error),
    error.message,
    error.code,
  );
}
