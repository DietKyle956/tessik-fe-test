import type { ComposerStreamUpdate } from "../composer/composerState";
import type {
  ConversationItem,
  ConversationLiveUpdate,
  ConversationMarkerItem,
  ConversationMarkerKind,
  ConversationMessageItem,
  ConversationState,
  ConversationStatus,
  ConversationStreamParseOutcome,
  ConversationTranscriptParseOutcome,
} from "./conversationWire";

const TRANSCRIPT_CONTAINER_KEYS = [
  "entries",
  "events",
  "items",
  "messages",
  "transcript",
] as const;

const VISIBLE_PERSISTED_EVENT_TYPES = [
  "user_message",
  "assistant_message",
  "turn_failed",
  "context_compacted",
  "model_changed",
  "notice",
] as const;

const TIMESTAMP_ALIASES = [
  "createdAt",
  "created_at",
  "timestamp",
  "updatedAt",
  "updated_at",
] as const;

type VisiblePersistedEventType =
  (typeof VISIBLE_PERSISTED_EVENT_TYPES)[number];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function pickNonEmptyString(
  raw: Record<string, unknown>,
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const value = nonEmptyString(raw[key]);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

export function normalizeConversationTimestamp(
  value: unknown,
): string | undefined {
  if (typeof value !== "string" || value.length === 0) {
    return undefined;
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    return undefined;
  }
  return new Date(parsed).toISOString();
}

function pickConversationTimestamp(
  sources: readonly unknown[],
): string | undefined {
  for (const source of sources) {
    if (!isPlainObject(source)) {
      continue;
    }
    for (const key of TIMESTAMP_ALIASES) {
      const normalized = normalizeConversationTimestamp(source[key]);
      if (normalized !== undefined) {
        return normalized;
      }
    }
  }
  return undefined;
}

function isVisiblePersistedEventType(
  type: string,
): type is VisiblePersistedEventType {
  return (VISIBLE_PERSISTED_EVENT_TYPES as readonly string[]).includes(type);
}

function isConversationStatus(value: unknown): value is ConversationStatus {
  return (
    value === "idle" ||
    value === "busy" ||
    value === "compacting" ||
    value === "exited"
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

type ContentOutcome =
  | { ok: true; content: Record<string, unknown> }
  | { ok: false };

function readContent(raw: Record<string, unknown>): ContentOutcome {
  const value = raw.content;
  if (value === undefined || value === null) {
    return { ok: true, content: {} };
  }
  if (!isPlainObject(value)) {
    return { ok: false };
  }
  return { ok: true, content: value };
}

type AssistantTextOutcome = { ok: true; text: string } | { ok: false };

function parseAssistantText(
  content: Record<string, unknown>,
): AssistantTextOutcome {
  const rawBlocks = content.blocks;
  const hasBlocks = rawBlocks !== undefined && rawBlocks !== null;
  if (hasBlocks) {
    if (!Array.isArray(rawBlocks)) {
      return { ok: false };
    }
    const parts: string[] = [];
    for (const block of rawBlocks) {
      if (!isPlainObject(block)) {
        continue;
      }
      const blockType =
        typeof block.type === "string"
          ? block.type
          : typeof block.kind === "string"
            ? block.kind
            : null;
      if (blockType !== "text") {
        continue;
      }
      const blockText =
        typeof block.text === "string"
          ? block.text
          : typeof block.content === "string"
            ? block.content
            : null;
      if (blockText === null) {
        continue;
      }
      parts.push(blockText);
    }
    return { ok: true, text: parts.join("\n\n") };
  }
  if (typeof content.text === "string") {
    return { ok: true, text: content.text };
  }
  return { ok: false };
}

type PersistedItemOutcome =
  | { ok: true; item: ConversationItem | null }
  | { ok: false };

function createMarkerItem(
  id: string,
  marker: ConversationMarkerKind,
  text?: string,
): ConversationMarkerItem {
  if (text === undefined) {
    return { kind: "marker", id, marker };
  }
  return { kind: "marker", id, marker, text };
}

function buildPersistedItem(
  type: VisiblePersistedEventType,
  content: Record<string, unknown>,
  entryId: string | null,
  noticeFallbackId: string,
  createdAt: string | undefined,
): PersistedItemOutcome {
  switch (type) {
    case "user_message": {
      const messageId = pickNonEmptyString(content, [
        "messageId",
        "message_id",
      ]);
      if (messageId === null || typeof content.text !== "string") {
        return { ok: false };
      }
      if (content.text.length === 0) {
        return { ok: true, item: null };
      }
      return {
        ok: true,
        item: {
          kind: "message",
          id: messageId,
          speaker: "citizen",
          text: content.text,
          ...(createdAt !== undefined ? { createdAt } : {}),
        },
      };
    }
    case "assistant_message": {
      const messageId = pickNonEmptyString(content, [
        "messageId",
        "message_id",
      ]);
      if (messageId === null) {
        return { ok: false };
      }
      const textOutcome = parseAssistantText(content);
      if (!textOutcome.ok) {
        return { ok: false };
      }
      if (textOutcome.text.length === 0) {
        return { ok: true, item: null };
      }
      return {
        ok: true,
        item: {
          kind: "message",
          id: messageId,
          speaker: "mind",
          text: textOutcome.text,
          ...(createdAt !== undefined ? { createdAt } : {}),
        },
      };
    }
    case "turn_failed": {
      const messageId = pickNonEmptyString(content, [
        "messageId",
        "message_id",
      ]);
      const id = entryId ?? `turn_failed:${messageId ?? "turn"}`;
      return { ok: true, item: createMarkerItem(id, "turn_failed") };
    }
    case "context_compacted": {
      const id = entryId ?? "context_compacted";
      return { ok: true, item: createMarkerItem(id, "context_compacted") };
    }
    case "model_changed": {
      const id = entryId ?? "model_changed";
      return { ok: true, item: createMarkerItem(id, "model_changed") };
    }
    case "notice": {
      if (typeof content.message !== "string") {
        return { ok: false };
      }
      if (content.message.length === 0) {
        return { ok: true, item: null };
      }
      const id = entryId ?? noticeFallbackId;
      return {
        ok: true,
        item: createMarkerItem(id, "notice", content.message),
      };
    }
  }
}

function extractEntryId(raw: Record<string, unknown>): string | null {
  return pickNonEmptyString(raw, ["id", "entryId", "entry_id"]);
}

export function createEmptyConversationState(): ConversationState {
  return { status: "idle", items: [] };
}

interface SessionIdCandidate {
  id: string;
  open: boolean;
  timestamp: number;
}

function parseSessionTimestamp(raw: Record<string, unknown>): number {
  for (const key of ["updatedAt", "updated_at", "createdAt", "created_at"]) {
    const value = raw[key];
    if (typeof value !== "string" || value.length === 0) {
      continue;
    }
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return Number.NEGATIVE_INFINITY;
}

export function parseConversationSessionId(
  sessions: readonly unknown[],
): string | null {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return null;
  }
  const candidates: SessionIdCandidate[] = [];
  for (const raw of sessions) {
    if (!isPlainObject(raw)) {
      continue;
    }
    const id = nonEmptyString(raw.id);
    if (id === null) {
      continue;
    }
    const kind = pickNonEmptyString(raw, [
      "kind",
      "sessionKind",
      "session_kind",
    ]);
    if (kind !== "mind") {
      continue;
    }
    const status = pickNonEmptyString(raw, ["status"]);
    candidates.push({
      id,
      open: status === "open",
      timestamp: parseSessionTimestamp(raw),
    });
  }
  if (candidates.length === 0) {
    return null;
  }
  const openCandidates = candidates.filter((candidate) => candidate.open);
  const pool = openCandidates.length > 0 ? openCandidates : candidates;
  let best = pool[0];
  for (let index = 1; index < pool.length; index += 1) {
    const candidate = pool[index];
    if (candidate.timestamp > best.timestamp) {
      best = candidate;
    }
  }
  return best.id;
}

export function parseConversationTranscript(
  input: unknown,
): ConversationTranscriptParseOutcome {
  let rawEntries: readonly unknown[];
  if (Array.isArray(input)) {
    rawEntries = input;
  } else if (isPlainObject(input)) {
    let found: readonly unknown[] | null = null;
    for (const key of TRANSCRIPT_CONTAINER_KEYS) {
      const candidate = input[key];
      if (Array.isArray(candidate)) {
        found = candidate;
        break;
      }
    }
    if (found === null) {
      return { kind: "error", reason: "malformed_transcript" };
    }
    rawEntries = found;
  } else {
    return { kind: "error", reason: "malformed_transcript" };
  }

  const items: ConversationItem[] = [];
  for (let index = 0; index < rawEntries.length; index += 1) {
    const rawEntry = rawEntries[index];
    if (!isPlainObject(rawEntry)) {
      continue;
    }
    const payload = rawEntry.payload;
    const event =
      isPlainObject(payload) && typeof payload.type === "string"
        ? payload
        : rawEntry;
    const type = typeof event.type === "string" ? event.type : "";
    if (type.length === 0) {
      continue;
    }
    if (!isVisiblePersistedEventType(type)) {
      // Hidden known types (tools, thinking) and unknown types stay hidden.
      continue;
    }
    const contentOutcome = readContent(event);
    if (!contentOutcome.ok) {
      return { kind: "error", reason: `malformed_${type}` };
    }
    const entryId = extractEntryId(rawEntry);
    const createdAt = pickConversationTimestamp([
      rawEntry,
      event,
      payload,
      contentOutcome.content,
    ]);
    const itemOutcome = buildPersistedItem(
      type,
      contentOutcome.content,
      entryId,
      `notice:${index}`,
      createdAt,
    );
    if (!itemOutcome.ok) {
      return { kind: "error", reason: `malformed_${type}` };
    }
    if (itemOutcome.item !== null) {
      items.push(itemOutcome.item);
    }
  }
  return { kind: "ok", items };
}

export function parseConversationStreamEvent(
  input: unknown,
): ConversationStreamParseOutcome {
  if (!isPlainObject(input)) {
    return { kind: "malformed", reason: "malformed_event" };
  }
  const type = typeof input.type === "string" ? input.type : "";
  if (type.length === 0) {
    return { kind: "malformed", reason: "malformed_event" };
  }

  if (
    type === "thinking_delta" ||
    type === "tool_call_started" ||
    type === "tool_call_finished"
  ) {
    return { kind: "ok", updates: [], composerUpdates: [] };
  }

  if (isVisiblePersistedEventType(type)) {
    const contentOutcome = readContent(input);
    if (!contentOutcome.ok) {
      return { kind: "malformed", reason: `malformed_${type}` };
    }
    const entryId = extractEntryId(input);
    const createdAt = pickConversationTimestamp([
      input,
      input.payload,
      contentOutcome.content,
    ]);
    const itemOutcome = buildPersistedItem(
      type,
      contentOutcome.content,
      entryId,
      "notice",
      createdAt,
    );
    if (!itemOutcome.ok) {
      return { kind: "malformed", reason: `malformed_${type}` };
    }
    const updates: ConversationLiveUpdate[] = [];
    if (itemOutcome.item !== null) {
      updates.push({ kind: "item", item: itemOutcome.item });
    }
    return { kind: "ok", updates, composerUpdates: [] };
  }

  if (
    type !== "assistant_delta" &&
    type !== "steering_updated" &&
    type !== "session_status" &&
    type !== "session_snapshot"
  ) {
    return { kind: "ok", updates: [], composerUpdates: [] };
  }

  const contentOutcome = readContent(input);
  if (!contentOutcome.ok) {
    return { kind: "malformed", reason: `malformed_${type}` };
  }
  const content = contentOutcome.content;

  switch (type) {
    case "assistant_delta": {
      const messageId = pickNonEmptyString(content, [
        "messageId",
        "message_id",
      ]);
      if (messageId === null || typeof content.delta !== "string") {
        return { kind: "malformed", reason: "malformed_assistant_delta" };
      }
      if (content.delta.length === 0) {
        return { kind: "ok", updates: [], composerUpdates: [] };
      }
      return {
        kind: "ok",
        updates: [{ kind: "delta", messageId, delta: content.delta }],
        composerUpdates: [],
      };
    }
    case "steering_updated": {
      const queuedSteering = content.queuedSteering;
      const queuedFollowUp = content.queuedFollowUp;
      const liveSteered = content.liveSteered;
      if (
        !isFiniteNumber(queuedSteering) ||
        !isFiniteNumber(queuedFollowUp) ||
        !isFiniteNumber(liveSteered)
      ) {
        return { kind: "malformed", reason: "malformed_steering_updated" };
      }
      return {
        kind: "ok",
        updates: [],
        composerUpdates: [
          {
            type: "steering_updated",
            queuedSteering,
            queuedFollowUp,
            liveSteered,
          },
        ],
      };
    }
    case "session_status": {
      const state = content.state;
      if (!isConversationStatus(state)) {
        return { kind: "malformed", reason: "malformed_session_status" };
      }
      const composerUpdates: ComposerStreamUpdate[] = [
        { type: "session_status", state },
      ];
      return {
        kind: "ok",
        updates: [{ kind: "status", status: state }],
        composerUpdates,
      };
    }
    case "session_snapshot": {
      const state = content.state;
      if (!isConversationStatus(state)) {
        return { kind: "malformed", reason: "malformed_session_snapshot" };
      }
      const updates: ConversationLiveUpdate[] = [
        { kind: "status", status: state },
      ];
      const rawActive =
        content.activeMessage !== undefined
          ? content.activeMessage
          : content.active_message;
      if (rawActive !== undefined && rawActive !== null) {
        if (!isPlainObject(rawActive)) {
          return { kind: "malformed", reason: "malformed_session_snapshot" };
        }
        const messageId = pickNonEmptyString(rawActive, [
          "messageId",
          "message_id",
        ]);
        if (messageId === null) {
          return { kind: "malformed", reason: "malformed_session_snapshot" };
        }
        const textOutcome = parseAssistantText(rawActive);
        if (!textOutcome.ok) {
          return { kind: "malformed", reason: "malformed_session_snapshot" };
        }
        if (textOutcome.text.length > 0) {
          const createdAt = pickConversationTimestamp([
            rawActive,
            input,
            content,
          ]);
          updates.push({
            kind: "item",
            item: {
              kind: "message",
              id: messageId,
              speaker: "mind",
              text: textOutcome.text,
              streaming: true,
              ...(createdAt !== undefined ? { createdAt } : {}),
            },
          });
        }
      }
      const composerUpdates: ComposerStreamUpdate[] = [
        { type: "session_status", state },
      ];
      return { kind: "ok", updates, composerUpdates };
    }
  }
}

function itemsEqual(a: ConversationItem, b: ConversationItem): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === "message" && b.kind === "message") {
    return (
      a.id === b.id &&
      a.speaker === b.speaker &&
      a.text === b.text &&
      a.streaming === b.streaming &&
      a.createdAt === b.createdAt
    );
  }
  if (a.kind === "marker" && b.kind === "marker") {
    return a.id === b.id && a.marker === b.marker && a.text === b.text;
  }
  return false;
}

export function applyConversationUpdate(
  state: ConversationState,
  update: ConversationLiveUpdate,
  now: () => string = () => new Date().toISOString(),
): ConversationState {
  switch (update.kind) {
    case "status": {
      if (update.status === state.status) {
        return state;
      }
      return { status: update.status, items: state.items };
    }
    case "item": {
      const index = state.items.findIndex(
        (item) => item.id === update.item.id,
      );
      if (index !== -1) {
        const existing = state.items[index];
        let merged = update.item;
        if (existing.kind === "message" && update.item.kind === "message") {
          const incomingCreatedAt = normalizeConversationTimestamp(
            update.item.createdAt,
          );
          const createdAt = incomingCreatedAt ?? existing.createdAt;
          const nextMessage: ConversationMessageItem = { ...update.item };
          delete nextMessage.createdAt;
          if (createdAt !== undefined) {
            nextMessage.createdAt = createdAt;
          }
          merged = nextMessage;
        }
        if (itemsEqual(existing, merged)) {
          return state;
        }
        const nextItems = state.items.slice();
        nextItems[index] = merged;
        return { status: state.status, items: nextItems };
      }
      return {
        status: state.status,
        items: [...state.items, update.item],
      };
    }
    case "delta": {
      if (update.delta.length === 0) {
        return state;
      }
      const index = state.items.findIndex(
        (item) => item.id === update.messageId,
      );
      if (index !== -1) {
        const existing = state.items[index];
        if (existing.kind !== "message") {
          return state;
        }
        const nextItem: ConversationMessageItem = {
          ...existing,
          text: existing.text + update.delta,
          streaming: true,
        };
        const nextItems = state.items.slice();
        nextItems[index] = nextItem;
        return { status: state.status, items: nextItems };
      }
      const createdAt = normalizeConversationTimestamp(now());
      const appended: ConversationMessageItem = {
        kind: "message",
        id: update.messageId,
        speaker: "mind",
        text: update.delta,
        streaming: true,
        ...(createdAt !== undefined ? { createdAt } : {}),
      };
      return {
        status: state.status,
        items: [...state.items, appended],
      };
    }
  }
}
