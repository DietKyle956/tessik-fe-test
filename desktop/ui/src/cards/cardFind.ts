import type { CardSnapshot } from "../contract/generated";
import { formatMessage, getMessage, type MessageId } from "../generated/messages";
import {
  resolveProjectName,
  type ProjectOption,
} from "../shell/shellData";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import { deriveCardKind, findTextRanges } from "./cardModel";
import type {
  CardCheckStatus,
  CardEvidence,
  CardKind,
  CardMessage,
} from "./cardWire";

export type CardFindRegion =
  | "title"
  | "meta"
  | "body"
  | "evidence"
  | "checks"
  | "replies";

export interface CardMetaLabels {
  kind: string;
  status: string;
  author: string;
  project: string | null;
  task: string | null;
  drone: string | null;
  conversation: string | null;
}

export interface CardFindField {
  key: string;
  region: CardFindRegion;
  text: string;
  hostRendered: boolean;
}

export interface CardFindMatch {
  fieldKey: string;
  region: CardFindRegion;
  start: number;
  end: number;
  index: number;
}

export interface CardFindModel {
  fields: CardFindField[];
  matches: CardFindMatch[];
}

export interface CardFindInput {
  card: CardSnapshot;
  body: string;
  evidence: CardEvidence | null;
  messages: readonly CardMessage[];
  projects?: readonly ProjectOption[];
  tasks?: readonly TaskRecord[];
  drones?: readonly DroneRecord[];
  query: string;
  kind?: CardKind;
}

const CHECK_STATUS_MESSAGES: Record<CardCheckStatus, MessageId> = {
  passed: "cards.checks.status.passed",
  failed: "cards.checks.status.failed",
  skipped: "cards.checks.status.skipped",
  running: "cards.checks.status.running",
  unknown: "cards.checks.status.unknown",
};

const EVIDENCE_ROWS: readonly {
  key: "whatChanged" | "verified" | "risk" | "notDone";
  labelId: MessageId;
}[] = [
  { key: "whatChanged", labelId: "cards.evidence.whatChanged" },
  { key: "verified", labelId: "cards.evidence.verified" },
  { key: "risk", labelId: "cards.evidence.risk" },
  { key: "notDone", labelId: "cards.evidence.notDone" },
];

function nonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : value;
}

export function cardAuthorLabel(author: string): string {
  switch (author) {
    case "host":
      return getMessage("cards.author.host");
    case "mind":
      return getMessage("cards.author.mind");
    case "drone":
      return getMessage("cards.author.drone");
    case "citizen":
      return getMessage("cards.author.citizen");
    default:
      return author;
  }
}

export function cardStatusLabel(status: string): string {
  if (status === "answered") {
    return getMessage("cards.status.answered");
  }
  if (status === "withdrawn") {
    return getMessage("cards.status.withdrawn");
  }
  return getMessage("cards.status.open");
}

export function cardKindLabel(kind: CardKind): string {
  return kind === "decision"
    ? getMessage("cards.kind.decision")
    : getMessage("cards.kind.note");
}

export function cardCheckStatusLabel(
  status: CardCheckStatus | string,
): string {
  return CHECK_STATUS_MESSAGES[status as CardCheckStatus] !== undefined
    ? getMessage(CHECK_STATUS_MESSAGES[status as CardCheckStatus])
    : getMessage("cards.checks.status.unknown");
}

export function taskHumanLabel(task: TaskRecord): string | null {
  const key = nonEmpty(task.key)?.trim() ?? null;
  const title = nonEmpty(task.title)?.trim() ?? null;
  if (key !== null && title !== null) {
    return `${key} ${title}`;
  }
  return key ?? title;
}

export function sortCardMessages(
  messages: readonly CardMessage[],
): CardMessage[] {
  const decorated = messages.map((message, index) => {
    const parsed = Date.parse(message.createdAt);
    return {
      message,
      index,
      time: Number.isNaN(parsed) ? 0 : parsed,
    };
  });
  decorated.sort((left, right) => {
    if (left.time !== right.time) {
      return left.time - right.time;
    }
    return left.index - right.index;
  });
  return decorated.map((entry) => entry.message);
}

export function deriveCardMetaLabels(input: {
  card: CardSnapshot;
  projects?: readonly ProjectOption[];
  tasks?: readonly TaskRecord[];
  drones?: readonly DroneRecord[];
  kind?: CardKind;
}): CardMetaLabels {
  const { card, projects = [], tasks = [], drones = [] } = input;
  const kind = cardKindLabel(input.kind ?? deriveCardKind(card));
  const status = cardStatusLabel(String(card.status));
  const author = cardAuthorLabel(String(card.author));

  const projectId = nonEmpty(card.projectId);
  let project: string | null = null;
  if (projectId !== null) {
    const projectName = resolveProjectName(projects, projectId);
    project =
      projectName !== null
        ? formatMessage("shell.card.projectChip", { project: projectName })
        : getMessage("shell.card.projectChipUnknown");
  }

  const taskId = nonEmpty(card.taskId);
  let task: string | null = null;
  if (taskId !== null) {
    const taskRecord = tasks.find((entry) => entry.id === taskId) ?? null;
    const label = taskRecord === null ? null : taskHumanLabel(taskRecord);
    task =
      label !== null
        ? formatMessage("cards.scope.task", { task: label })
        : getMessage("cards.scope.taskUnknown");
  }

  const droneId = nonEmpty(card.droneId);
  let drone: string | null = null;
  if (droneId !== null) {
    const droneRecord = drones.find((entry) => entry.id === droneId) ?? null;
    const droneTask =
      droneRecord === null
        ? null
        : (tasks.find((entry) => entry.id === droneRecord.taskId) ?? null);
    const droneTaskLabel =
      droneTask === null ? null : taskHumanLabel(droneTask);
    drone =
      droneTaskLabel !== null
        ? formatMessage("cards.scope.drone", { task: droneTaskLabel })
        : getMessage("cards.scope.droneUnknown");
  }

  const sessionId = nonEmpty(card.sessionId);
  const conversation =
    sessionId !== null ? getMessage("cards.scope.conversation") : null;

  return { kind, status, author, project, task, drone, conversation };
}

function pushField(
  fields: CardFindField[],
  key: string,
  region: CardFindRegion,
  text: string,
  hostRendered: boolean,
): void {
  if (text.length === 0) {
    return;
  }
  fields.push({ key, region, text, hostRendered });
}

export function buildCardFindModel(input: CardFindInput): CardFindModel {
  const { card, body, evidence, messages, query } = input;
  const fields: CardFindField[] = [];

  pushField(fields, "title", "title", card.title, true);

  const meta = deriveCardMetaLabels(input);
  pushField(fields, "meta:kind", "meta", meta.kind, true);
  pushField(fields, "meta:status", "meta", meta.status, true);
  pushField(fields, "meta:author", "meta", meta.author, true);
  if (meta.project !== null) {
    pushField(fields, "meta:project", "meta", meta.project, true);
  }
  if (meta.task !== null) {
    pushField(fields, "meta:task", "meta", meta.task, true);
  }
  if (meta.drone !== null) {
    pushField(fields, "meta:drone", "meta", meta.drone, true);
  }
  if (meta.conversation !== null) {
    pushField(fields, "meta:conversation", "meta", meta.conversation, true);
  }

  pushField(fields, "body", "body", body, false);

  if (evidence !== null) {
    for (const row of EVIDENCE_ROWS) {
      pushField(
        fields,
        `evidence:${row.key}:label`,
        "evidence",
        getMessage(row.labelId),
        true,
      );
      pushField(
        fields,
        `evidence:${row.key}:value`,
        "evidence",
        evidence[row.key],
        true,
      );
    }

    evidence.checks.forEach((check, index) => {
      pushField(fields, `checks:${index}:name`, "checks", check.name, true);
      pushField(
        fields,
        `checks:${index}:status`,
        "checks",
        cardCheckStatusLabel(check.status),
        true,
      );
      if (check.summary !== undefined && check.summary.length > 0) {
        pushField(
          fields,
          `checks:${index}:summary`,
          "checks",
          check.summary,
          true,
        );
      }
    });
  }

  const sortedMessages = sortCardMessages(messages);
  sortedMessages.forEach((message, index) => {
    pushField(
      fields,
      `replies:${index}:author`,
      "replies",
      cardAuthorLabel(String(message.author)),
      true,
    );
    pushField(
      fields,
      `replies:${index}:body`,
      "replies",
      message.body,
      true,
    );
  });

  const matches: CardFindMatch[] = [];
  let nextIndex = 0;
  const trimmedQuery = query.trim();
  if (trimmedQuery.length > 0) {
    for (const field of fields) {
      const ranges = findTextRanges(field.text, query);
      for (const range of ranges) {
        matches.push({
          fieldKey: field.key,
          region: field.region,
          start: range.start,
          end: range.end,
          index: nextIndex,
        });
        nextIndex += 1;
      }
    }
  }

  return { fields, matches };
}

export function matchesForField(
  matches: readonly CardFindMatch[],
  fieldKey: string,
): readonly CardFindMatch[] {
  return matches.filter((match) => match.fieldKey === fieldKey);
}
