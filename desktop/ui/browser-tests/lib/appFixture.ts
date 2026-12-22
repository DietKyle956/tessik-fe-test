import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext } from "playwright";
import { launchBrowser } from "./browser";
import { SEED_IDS, SEED_TEXT } from "./seed";
import type {
  AppCommandRequest,
  AppPageHandle,
  AppPageOptions,
  AppRequestRecord,
  TauriNotificationOptions,
} from "./types";

type JsonRecord = Record<string, unknown>;
type NotificationPermissionState = "granted" | "denied" | "default";

interface TauriNotificationActionEvent {
  actionId: string;
  notification?: {
    id?: number;
    extra?: Record<string, unknown>;
  };
}

interface TessikTestControls {
  requests: AppRequestRecord[];
  commandRequests: AppCommandRequest[];
  wsSent: Array<Record<string, unknown>>;
  notifications: TauriNotificationOptions[];
  notificationPermission: NotificationPermissionState;
  windowFocused: boolean;
  snapshotFailing: boolean;
  pushFrame(frame: Record<string, unknown>): void;
  pushEvent(event: Record<string, unknown>): void;
  setWindowFocused(focused: boolean): void;
  setNotificationPermission(state: NotificationPermissionState): void;
  triggerNotificationAction(event: TauriNotificationActionEvent): void;
  setSnapshotFailure(failing: boolean): void;
  closeWebSocket(): void;
}

interface MockSeedConfig {
  baseUrl: string;
  token: string;
  snapshot: JsonRecord;
  cardDetails: Record<string, unknown>;
  cardRevisions: Record<string, unknown>;
  cardMessages: Record<string, readonly unknown[]>;
  activityEvents: unknown;
  settingsOverview: unknown;
  conversationTranscripts: Record<string, unknown>;
  defaultConversationTranscript: unknown;
  taskTimelines: Record<string, readonly unknown[]>;
  droneTranscripts: Record<string, readonly unknown[]>;
  notificationPermission: NotificationPermissionState;
  windowFocused: boolean;
  snapshotFailing: boolean;
  pairingId: string;
}

interface ChannelLike {
  onmessage?: (message: unknown) => void;
}

interface MockHttpResponsePlan {
  status: number;
  statusText: string;
  body: string;
  headers: Array<[string, string]>;
}

interface MockStoredResponse {
  status: number;
  statusText: string;
  url: string;
  headers: Array<[string, string]>;
  body: Uint8Array;
  chunkSent: boolean;
}

interface FixtureSet {
  snapshot: JsonRecord;
  card: JsonRecord;
  note: JsonRecord;
  revision: JsonRecord;
}

interface SeedDefaults {
  baseSnapshot: JsonRecord;
  cards: readonly unknown[];
  projects: readonly unknown[];
  tasks: readonly unknown[];
  drones: readonly unknown[];
  sessions: readonly unknown[];
  devices: readonly unknown[];
  cardDetails: Record<string, unknown>;
  cardRevisions: Record<string, unknown>;
  cardMessages: Record<string, readonly unknown[]>;
  activityEvents: unknown;
  settingsOverview: unknown;
  conversationTranscript: unknown;
}

const LIVE_TIMEOUT_MS = 10_000;
const FRAME_UNMOUNT_TIMEOUT_MS = 1_000;
const DEFAULT_VIEWPORT: { width: number; height: number } = {
  width: 1440,
  height: 900,
};
const HUB_BASE_URL = "http://127.0.0.1:1";
const HUB_TOKEN = "browser-test-token";

function readFixture(name: string): JsonRecord {
  const fixtureUrl = new URL(
    `../../../../contract/fixtures/${name}`,
    import.meta.url,
  );
  const raw = readFileSync(fileURLToPath(fixtureUrl), "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    throw new Error(`contract fixture ${name} must be a JSON object`);
  }
  return parsed as JsonRecord;
}

function loadFixtures(): FixtureSet {
  return {
    snapshot: readFixture("snapshot.json"),
    card: readFixture("card.json"),
    note: readFixture("card_note.json"),
    revision: readFixture("card_revision.json"),
  };
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function asTimestamp(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function plusSeconds(iso: string, seconds: number): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return iso;
  }
  return new Date(parsed + seconds * 1000).toISOString();
}

function createSeedDefaults(fixtures: FixtureSet): SeedDefaults {
  const baseSnapshot = fixtures.snapshot;
  const baseCard = fixtures.card;
  const baseNote = fixtures.note;
  const baseRevision = fixtures.revision;

  const decisionCreatedAt = asTimestamp(
    baseCard.createdAt,
    "2026-12-16T16:50:20.617Z",
  );
  const noteCreatedAt = plusSeconds(decisionCreatedAt, 60);

  const decisionActions =
    Array.isArray(baseCard.actions) && baseCard.actions.length > 0
      ? baseCard.actions
      : [
          {
            danger: false,
            declines: false,
            effect: { type: "retry_turn" },
            id: SEED_TEXT.decisionRetryActionId,
            label: "Try again",
          },
          {
            default: true,
            id: SEED_TEXT.decisionCardActionId,
            label: SEED_TEXT.decisionCardActionLabel,
          },
        ];

  const decisionCard: JsonRecord = {
    ...baseCard,
    id: SEED_IDS.cardDecision,
    currentRevisionId: SEED_IDS.cardDecisionRevision,
    title: SEED_TEXT.cardDecisionTitle,
    actions: decisionActions,
  };

  const noteCard: JsonRecord = {
    ...baseNote,
    id: SEED_IDS.cardNote,
    currentRevisionId: SEED_IDS.cardNoteRevision,
    title: SEED_TEXT.cardNoteTitle,
    actions: [],
    readAt: null,
    createdAt: noteCreatedAt,
    updatedAt: noteCreatedAt,
  };

  const projects: JsonRecord[] = [
    {
      id: SEED_IDS.projectCore,
      key: SEED_TEXT.projectCoreKey,
      name: SEED_TEXT.projectCoreName,
      kind: "standard",
      autonomy: "open-pr",
      defaultRepoName: null,
      curvedProjectKey: null,
    },
    {
      id: SEED_IDS.projectHarbor,
      key: SEED_TEXT.projectHarborKey,
      name: SEED_TEXT.projectHarborName,
      kind: "standard",
      autonomy: "ask",
      defaultRepoName: null,
      curvedProjectKey: null,
    },
  ];

  const tasks: JsonRecord[] = [
    {
      id: SEED_IDS.taskBuild,
      projectId: SEED_IDS.projectCore,
      key: SEED_TEXT.taskBuildKey,
      title: SEED_TEXT.taskBuildTitle,
      description: "",
      status: "open",
      outcome: null,
      summary: null,
      parentId: null,
      repoId: null,
      repoName: null,
      links: [],
      held: false,
      curvedLinked: false,
      curvedStatus: null,
      createdAt: decisionCreatedAt,
      updatedAt: decisionCreatedAt,
      settledAt: null,
    },
    {
      id: SEED_IDS.taskBlocked,
      projectId: SEED_IDS.projectHarbor,
      key: SEED_TEXT.taskBlockedKey,
      title: SEED_TEXT.taskBlockedTitle,
      description: "",
      status: "open",
      outcome: null,
      summary: null,
      parentId: null,
      repoId: null,
      repoName: null,
      links: [
        {
          id: `blocks:${SEED_IDS.taskBuild}:${SEED_IDS.taskBlocked}`,
          kind: "blocks",
          subjectTaskId: SEED_IDS.taskBuild,
          objectTaskId: SEED_IDS.taskBlocked,
        },
      ],
      held: true,
      curvedLinked: false,
      curvedStatus: null,
      createdAt: plusSeconds(decisionCreatedAt, 10),
      updatedAt: plusSeconds(decisionCreatedAt, 10),
      settledAt: null,
    },
  ];

  const drones: JsonRecord[] = [
    {
      id: SEED_IDS.droneRunning,
      taskId: SEED_IDS.taskBlocked,
      status: "running",
      modelRole: "builder",
      report: null,
      evidence: null,
      createdAt: decisionCreatedAt,
      updatedAt: plusSeconds(decisionCreatedAt, 5),
    },
  ];

  const sessions: JsonRecord[] = [
    {
      id: SEED_IDS.sessionMind,
      kind: "mind",
      status: "open",
      updatedAt: decisionCreatedAt,
    },
  ];

  const pairedDevice: JsonRecord = {
    id: SEED_IDS.devicePaired,
    name: SEED_TEXT.devicePairedName,
    model: SEED_TEXT.devicePairedModel,
    status: "paired",
    pairedAt: "2026-12-16T16:00:00.000Z",
    lastSeenAt: "2026-12-16T16:50:00.000Z",
    revokedAt: null,
  };
  const devices: JsonRecord[] = [pairedDevice];

  const decisionEvidence: JsonRecord = {
    whatChanged: `Retried the turn after "${SEED_TEXT.cardDecisionTitle}".`,
    verified: "The provider health check returned an error.",
    risk: "The pending turn cannot finish until a provider responds.",
    notDone: "Provider credentials and settings were not changed.",
    pictures: { before: [], after: [] },
    checks: [{ name: "Provider health", status: "passed" }],
  };

  const cardDetails: Record<string, unknown> = {
    [SEED_IDS.cardDecision]: { ...decisionCard, evidence: decisionEvidence },
    [SEED_IDS.cardNote]: { ...noteCard, evidence: null },
  };

  const noteRevisionBody = "<p>Plan ready note.</p>";
  const cardRevisions: Record<string, unknown> = {
    [`${SEED_IDS.cardDecision}:${SEED_IDS.cardDecisionRevision}`]: {
      ...baseRevision,
      cardId: SEED_IDS.cardDecision,
      revisionId: SEED_IDS.cardDecisionRevision,
      createdAt: asTimestamp(baseRevision.createdAt, decisionCreatedAt),
    },
    [`${SEED_IDS.cardNote}:${SEED_IDS.cardNoteRevision}`]: {
      cardId: SEED_IDS.cardNote,
      revisionId: SEED_IDS.cardNoteRevision,
      revisionNumber: 1,
      body: noteRevisionBody,
      sha256: sha256Hex(noteRevisionBody),
      createdAt: noteCreatedAt,
    },
  };

  const cardMessages: Record<string, readonly unknown[]> = {
    [SEED_IDS.cardDecision]: [
      {
        id: "0190d8f0-0000-7000-8000-000000000104",
        cardId: SEED_IDS.cardDecision,
        author: "host",
        body: "DeepSeek did not respond. You can keep waiting or try again.",
        createdAt: decisionCreatedAt,
      },
    ],
    [SEED_IDS.cardNote]: [],
  };

  const activityEvents = {
    events: [
      {
        seq: 1,
        type: "card_created",
        actor: { kind: "host" },
        createdAt: decisionCreatedAt,
        refs: {
          projectId: SEED_IDS.projectCore,
          taskId: SEED_IDS.taskBuild,
          droneId: null,
          cardId: SEED_IDS.cardDecision,
          sessionId: null,
        },
        payload: {
          cardId: SEED_IDS.cardDecision,
          cardTitle: SEED_TEXT.cardDecisionTitle,
          status: "open",
        },
      },
      {
        seq: 2,
        type: "task_created",
        actor: { kind: "mind" },
        createdAt: plusSeconds(decisionCreatedAt, 10),
        refs: {
          projectId: SEED_IDS.projectCore,
          taskId: SEED_IDS.taskBuild,
          droneId: null,
          cardId: null,
          sessionId: null,
        },
        payload: {
          taskId: SEED_IDS.taskBuild,
          taskKey: SEED_TEXT.taskBuildKey,
          taskTitle: SEED_TEXT.taskBuildTitle,
          status: "open",
        },
      },
      {
        seq: 3,
        type: "drone_dispatched",
        actor: { kind: "host" },
        createdAt: plusSeconds(decisionCreatedAt, 20),
        refs: {
          projectId: SEED_IDS.projectHarbor,
          taskId: SEED_IDS.taskBlocked,
          droneId: SEED_IDS.droneRunning,
          cardId: null,
          sessionId: null,
        },
        payload: {
          droneId: SEED_IDS.droneRunning,
          droneTaskId: SEED_IDS.taskBlocked,
          taskId: SEED_IDS.taskBlocked,
          taskKey: SEED_TEXT.taskBlockedKey,
          taskTitle: SEED_TEXT.taskBlockedTitle,
        },
      },
    ],
  };

  const settingsOverview = {
    modelRoles: [
      {
        role: "mind",
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
        thinkingLevel: "high",
      },
      {
        role: "drone",
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
        thinkingLevel: "high",
      },
      {
        role: "special_circumstances",
        provider: "zai",
        modelId: "glm-5.3-flashx",
        thinkingLevel: "high",
      },
      {
        role: "sub_mind",
        provider: "local_jev",
        modelId: "jev-1.14",
        thinkingLevel: null,
      },
    ],
    providers: [
      { provider: "deepseek", configured: true, verification: "verified" },
      { provider: "zai", configured: false, verification: "unverified" },
    ],
    devices: [pairedDevice],
    relay: { status: "unconfigured", url: null },
  };

  const conversationTranscript = {
    entries: [
      {
        id: "0190d8f0-0000-7000-8000-000000000401",
        type: "user_message",
        content: {
          messageId: "0190d8f0-0000-7000-8000-000000000402",
          text: "Show me the current plan.",
        },
        createdAt: decisionCreatedAt,
      },
      {
        id: "0190d8f0-0000-7000-8000-000000000403",
        type: "assistant_message",
        content: {
          messageId: "0190d8f0-0000-7000-8000-000000000404",
          text: "The plan is ready for review.",
        },
        createdAt: noteCreatedAt,
      },
    ],
  };

  return {
    baseSnapshot,
    cards: [decisionCard, noteCard],
    projects,
    tasks,
    drones,
    sessions,
    devices,
    cardDetails,
    cardRevisions,
    cardMessages,
    activityEvents,
    settingsOverview,
    conversationTranscript,
  };
}

function buildSnapshot(
  options: AppPageOptions,
  defaults: SeedDefaults,
): JsonRecord {
  const base = defaults.baseSnapshot;
  return {
    ...base,
    protocolVersion: SEED_IDS.protocolVersion,
    recordId: SEED_IDS.recordId,
    seq: options.seq ?? SEED_IDS.seq,
    hubName: options.hubName ?? SEED_TEXT.hubName,
    projects:
      options.hubProjects !== undefined
        ? [...options.hubProjects]
        : [...defaults.projects],
    tasks:
      options.hubTasks !== undefined
        ? [...options.hubTasks]
        : [...defaults.tasks],
    drones:
      options.hubDrones !== undefined
        ? [...options.hubDrones]
        : [...defaults.drones],
    sessions:
      options.hubSessions !== undefined
        ? [...options.hubSessions]
        : [...defaults.sessions],
    cards:
      options.hubCards !== undefined
        ? [...options.hubCards]
        : [...defaults.cards],
    devices:
      options.hubDevices !== undefined
        ? [...options.hubDevices]
        : [...defaults.devices],
    settings: options.hubSettings !== undefined ? options.hubSettings : {},
    standingDirections: Array.isArray(base.standingDirections)
      ? base.standingDirections
      : [],
  };
}

function buildMockConfig(
  options: AppPageOptions,
  defaults: SeedDefaults,
): MockSeedConfig {
  const conversationTranscripts: Record<string, unknown> = {
    ...(options.conversationTranscripts ?? {}),
  };
  const taskTimelines: Record<string, readonly unknown[]> = {
    ...(options.taskTimelines ?? {}),
  };
  const droneTranscripts: Record<string, readonly unknown[]> = {
    ...(options.droneTranscripts ?? {}),
  };
  return {
    baseUrl: HUB_BASE_URL,
    token: HUB_TOKEN,
    snapshot: buildSnapshot(options, defaults),
    cardDetails: {
      ...defaults.cardDetails,
      ...(options.cardDetails ?? {}),
    },
    cardRevisions: {
      ...defaults.cardRevisions,
      ...(options.cardRevisions ?? {}),
    },
    cardMessages: {
      ...defaults.cardMessages,
      ...(options.cardMessages ?? {}),
    },
    activityEvents:
      options.activityEvents !== undefined
        ? options.activityEvents
        : defaults.activityEvents,
    settingsOverview:
      options.settingsOverview !== undefined
        ? options.settingsOverview
        : defaults.settingsOverview,
    conversationTranscripts,
    defaultConversationTranscript: defaults.conversationTranscript,
    taskTimelines,
    droneTranscripts,
    notificationPermission: options.notificationPermission ?? "default",
    windowFocused: options.windowFocused ?? true,
    snapshotFailing: options.snapshotFailing ?? false,
    pairingId: SEED_IDS.pairingId,
  };
}

function installMock(config: MockSeedConfig): void {
  if ((window as unknown) !== (window.top as unknown)) {
    return;
  }

  function isRecord(value: unknown): value is JsonRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  function hasOwn(record: JsonRecord, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(record, key);
  }

  function nonEmptyString(value: unknown): string | null {
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  function asRecord(value: unknown): JsonRecord {
    return isRecord(value) ? value : {};
  }

  function nowIso(): string {
    return new Date().toISOString();
  }

  function statusTextFor(status: number): string {
    if (status === 200) {
      return "OK";
    }
    if (status === 400) {
      return "Bad Request";
    }
    if (status === 404) {
      return "Not Found";
    }
    if (status === 405) {
      return "Method Not Allowed";
    }
    if (status === 500) {
      return "Internal Server Error";
    }
    return status >= 200 && status < 300 ? "OK" : "Error";
  }

  function jsonPlan(status: number, payload: unknown): MockHttpResponsePlan {
    return {
      status,
      statusText: statusTextFor(status),
      body: JSON.stringify(payload) ?? "null",
      headers: [["content-type", "application/json"]],
    };
  }

  function notFoundPlan(): MockHttpResponsePlan {
    return jsonPlan(404, {
      error: {
        code: "not_found",
        message: "not found",
        retryable: false,
      },
    });
  }

  function badRequestPlan(message: string): MockHttpResponsePlan {
    return jsonPlan(400, {
      error: {
        code: "invalid_command",
        message,
        retryable: false,
      },
    });
  }

  function headersToRecord(raw: unknown): Record<string, string> {
    const record: Record<string, string> = {};
    const apply = (name: string, value: string): void => {
      record[name] = value;
      const lower = name.toLowerCase();
      if (record[lower] === undefined) {
        record[lower] = value;
      }
      const canonical = lower
        .split("-")
        .map((part) =>
          part.length === 0
            ? part
            : part.charAt(0).toUpperCase() + part.slice(1),
        )
        .join("-");
      if (record[canonical] === undefined) {
        record[canonical] = value;
      }
    };
    if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (Array.isArray(entry) && entry.length >= 2) {
          apply(String(entry[0]), String(entry[1]));
        }
      }
    } else if (isRecord(raw)) {
      for (const key of Object.keys(raw)) {
        const value = raw[key];
        if (typeof value === "string") {
          apply(key, value);
        } else if (typeof value === "number" || typeof value === "boolean") {
          apply(key, String(value));
        }
      }
    }
    return record;
  }

  function pathnameOf(url: string): string {
    try {
      return new URL(url, config.baseUrl).pathname;
    } catch {
      return url;
    }
  }

  function toBytes(value: unknown): Uint8Array {
    if (value instanceof Uint8Array) {
      return value;
    }
    if (value instanceof ArrayBuffer) {
      return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
      const view = value as Uint8Array;
      return new Uint8Array(
        view.buffer as ArrayBuffer,
        view.byteOffset,
        view.byteLength,
      );
    }
    if (Array.isArray(value)) {
      const out = new Uint8Array(value.length);
      for (let index = 0; index < value.length; index += 1) {
        const numeric = Number(value[index]);
        out[index] = Number.isFinite(numeric) ? numeric & 0xff : 0;
      }
      return out;
    }
    return new Uint8Array(0);
  }

  function readClientConfig(options: unknown): JsonRecord {
    if (!isRecord(options)) {
      return {};
    }
    const headers = options.headers;
    if (!isRecord(headers)) {
      return {};
    }
    const raw = headers["client-config"];
    if (typeof raw !== "string" || raw.length === 0) {
      return {};
    }
    try {
      const parsed: unknown = JSON.parse(decodeURIComponent(raw));
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();

  const controls: TessikTestControls = {
    requests: [],
    commandRequests: [],
    wsSent: [],
    notifications: [],
    notificationPermission: config.notificationPermission,
    windowFocused: config.windowFocused,
    snapshotFailing: config.snapshotFailing,
    pushFrame,
    pushEvent,
    setWindowFocused,
    setNotificationPermission,
    triggerNotificationAction,
    setSnapshotFailure,
    closeWebSocket,
  };

  const pendingFrames: Array<Record<string, unknown>> = [];
  let socketChannel: ChannelLike | null = null;
  let welcomeDelivered = false;
  let nextSocketId = 1;
  let nextRid = 1;
  let nextGeneratedId = 0x500;
  let nextEventId = 1;
  let nextCallbackId = 1;
  const pendingResponses = new Map<number, MockStoredResponse>();
  const storedCallbacks = new Map<number, unknown>();
  let actionHandler: ((event: unknown) => void) | null = null;
  const pendingActions: unknown[] = [];

  function nextEntityId(): string {
    const value = nextGeneratedId;
    nextGeneratedId += 1;
    return `0190d8f0-0000-7000-8000-${value.toString(16).padStart(12, "0")}`;
  }

  function emitText(frame: unknown): void {
    const channel = socketChannel;
    if (channel === null) {
      return;
    }
    const handler = channel.onmessage;
    if (typeof handler !== "function") {
      return;
    }
    try {
      handler.call(channel, {
        type: "Text",
        data: JSON.stringify(frame) ?? "null",
      });
    } catch {
      // Delivery failures must not break the mock or test controls.
    }
  }

  function pushFrame(frame: Record<string, unknown>): void {
    if (socketChannel === null || !welcomeDelivered) {
      pendingFrames.push(frame);
      return;
    }
    emitText(frame);
  }

  function pushEvent(event: Record<string, unknown>): void {
    pushFrame({ kind: "event", event });
  }

  function setWindowFocused(focused: boolean): void {
    controls.windowFocused = focused === true;
  }

  function setNotificationPermission(
    state: NotificationPermissionState,
  ): void {
    controls.notificationPermission = state;
  }

  function setSnapshotFailure(failing: boolean): void {
    const next = failing === true;
    config.snapshotFailing = next;
    controls.snapshotFailing = next;
  }

  function closeWebSocket(): void {
    const channel = socketChannel;
    if (channel === null) {
      return;
    }
    const handler = channel.onmessage;
    if (typeof handler !== "function") {
      return;
    }
    try {
      handler.call(channel, {
        type: "Close",
        data: { code: 1000, reason: "test close" },
      });
    } catch {
      // Test close failures must not break fixture controls.
    }
  }

  function registerActionHandler(handler: unknown): void {
    let fn: ((event: unknown) => void) | null = null;
    if (typeof handler === "function") {
      const direct = handler as (event: unknown) => void;
      fn = (event) => {
        try {
          direct(event);
        } catch {
          // Listener failures must not break fixture controls.
        }
      };
    } else if (typeof handler === "object" && handler !== null) {
      const candidate = handler as { onmessage?: unknown };
      const onmessage = candidate.onmessage;
      if (typeof onmessage === "function") {
        const deliver = onmessage as (
          this: unknown,
          event: unknown,
        ) => void;
        fn = (event) => {
          try {
            deliver.call(handler, event);
          } catch {
            // Listener failures must not break fixture controls.
          }
        };
      }
    }
    if (fn === null) {
      return;
    }
    actionHandler = fn;
    if (pendingActions.length > 0) {
      const queued = pendingActions.splice(0, pendingActions.length);
      for (const event of queued) {
        fn(event);
      }
    }
  }

  function triggerNotificationAction(
    event: TauriNotificationActionEvent,
  ): void {
    if (actionHandler !== null) {
      actionHandler(event);
      return;
    }
    pendingActions.push(event);
  }

  function findEntity(listKey: string, id: string): JsonRecord | null {
    const list = config.snapshot[listKey];
    if (!Array.isArray(list)) {
      return null;
    }
    for (const item of list) {
      if (isRecord(item) && item.id === id) {
        return item;
      }
    }
    return null;
  }

  function handleCommand(bodyText: string): MockHttpResponsePlan {
    let body: unknown;
    try {
      body = JSON.parse(bodyText);
    } catch {
      return badRequestPlan("invalid command body");
    }
    if (
      !isRecord(body) ||
      typeof body.commandId !== "string" ||
      !isRecord(body.command)
    ) {
      return badRequestPlan("invalid command request");
    }
    const commandId = body.commandId;
    const command = body.command;
    const commandType =
      typeof command.type === "string" ? command.type : "";
    const content = isRecord(command.content) ? command.content : {};

    const commandRecord: AppCommandRequest["command"] = {
      type: commandType,
    };
    if (isRecord(command.content)) {
      commandRecord.content = command.content;
    }
    controls.commandRequests.push({
      commandId,
      command: commandRecord,
    });

    const commandResult = (
      resultType: string,
      resultContent: Record<string, unknown>,
    ): MockHttpResponsePlan =>
      jsonPlan(200, {
        commandId,
        result: { type: resultType, content: resultContent },
      });

    switch (commandType) {
      case "answer_card": {
        const cardId =
          typeof content.cardId === "string" ? content.cardId : "";
        return commandResult("card_answered", {
          cardId,
          resolutionId: nextEntityId(),
        });
      }
      case "withdraw_card": {
        const cardId =
          typeof content.cardId === "string" ? content.cardId : "";
        return commandResult("card_withdrawn", { cardId });
      }
      case "set_hub_name": {
        const hubName =
          typeof content.hubName === "string" ? content.hubName : "";
        return commandResult("hub_name_set", { hubName });
      }
      case "send_message": {
        const text = typeof content.text === "string" ? content.text : "";
        return commandResult("message_sent", {
          messageId: nextEntityId(),
          text,
          createdAt: nowIso(),
        });
      }
      case "mark_card_read": {
        const cardId =
          typeof content.cardId === "string" ? content.cardId : "";
        return commandResult("card_read", { cardId, readAt: nowIso() });
      }
      case "reply_to_card": {
        const cardId =
          typeof content.cardId === "string" ? content.cardId : "";
        return commandResult("card_replied", {
          cardId,
          messageId: nextEntityId(),
        });
      }
      case "set_model_role": {
        const rawModelId =
          content.modelId !== undefined
            ? content.modelId
            : content.model_id;
        const modelId = typeof rawModelId === "string" ? rawModelId : "";
        const rawThinking =
          content.thinkingLevel !== undefined
            ? content.thinkingLevel
            : content.thinking_level;
        const thinkingLevel =
          rawThinking === undefined ? null : rawThinking;
        return commandResult("model_role_set", {
          role: content.role,
          provider: content.provider,
          modelId,
          thinkingLevel,
        });
      }
      case "provider_sign_in": {
        const provider =
          typeof content.provider === "string" ? content.provider : "";
        return commandResult("provider_sign_in_started", {
          provider,
          verification: null,
          authUrl: null,
        });
      }
      case "start_device_pairing": {
        const link = `tessik://pair?pairingId=${encodeURIComponent(
          config.pairingId,
        )}`;
        const expiresAt = new Date(
          Date.now() + 5 * 60 * 1000,
        ).toISOString();
        return commandResult("device_pairing_started", {
          link,
          expiresAt,
        });
      }
      case "respond_device_pairing": {
        const pairingId =
          typeof content.pairingId === "string" ? content.pairingId : "";
        const approved =
          typeof content.approve === "boolean" ? content.approve : false;
        return commandResult("device_pairing_resolved", {
          pairingId,
          approved,
        });
      }
      case "revoke_device": {
        const deviceId =
          typeof content.deviceId === "string" ? content.deviceId : "";
        return commandResult("device_revoked", { deviceId });
      }
      case "update_project": {
        const projectId =
          typeof content.projectId === "string" ? content.projectId : "";
        const existing = findEntity("projects", projectId);
        const key =
          (existing !== null ? nonEmptyString(existing.key) : null) ??
          projectId;
        const existingName =
          existing !== null ? nonEmptyString(existing.name) : null;
        const requestedName =
          typeof content.name === "string" ? content.name.trim() : "";
        const name =
          requestedName.length > 0
            ? requestedName
            : (existingName ?? key);
        const rawKind =
          existing !== null
            ? (existing.kind ?? existing.type ?? existing.projectKind)
            : null;
        const personal =
          rawKind === "personal" ||
          key === "PERSONAL" ||
          projectId === "PERSONAL";
        const rawAutonomy = content.autonomy;
        const autonomy =
          rawAutonomy === "ask" ||
          rawAutonomy === "local-merge" ||
          rawAutonomy === "open-pr"
            ? rawAutonomy
            : personal
              ? "local-merge"
              : "open-pr";
        const project: JsonRecord = {
          id: projectId,
          key,
          name,
          kind: personal ? "personal" : "standard",
          autonomy,
          defaultRepoName:
            existing !== null
              ? nonEmptyString(existing.defaultRepoName)
              : null,
          curvedProjectKey:
            existing !== null
              ? nonEmptyString(existing.curvedProjectKey)
              : null,
        };
        return commandResult("project_updated", { project });
      }
      case "erase_all_data":
        return commandResult("data_erased", {});
      case "settle_task": {
        const taskId =
          typeof content.taskId === "string" ? content.taskId : "";
        const existing = findEntity("tasks", taskId);
        if (existing === null) {
          return notFoundPlan();
        }
        const rawOutcome = content.outcome;
        const outcome =
          rawOutcome === "done" || rawOutcome === "dropped"
            ? rawOutcome
            : "done";
        const summary =
          typeof content.summary === "string" ? content.summary : null;
        const updatedAt = nowIso();
        const task: JsonRecord = {
          ...existing,
          status: outcome,
          outcome,
          summary,
          updatedAt,
          settledAt: updatedAt,
        };
        return commandResult("task_settled", { task });
      }
      case "steer_drone": {
        const droneId =
          typeof content.droneId === "string" ? content.droneId : "";
        const existing = findEntity("drones", droneId);
        if (existing === null) {
          return notFoundPlan();
        }
        const drone: JsonRecord = {
          ...existing,
          updatedAt: nowIso(),
        };
        return commandResult("drone_steered", { drone });
      }
      case "cancel_drone": {
        const droneId =
          typeof content.droneId === "string" ? content.droneId : "";
        const existing = findEntity("drones", droneId);
        if (existing === null) {
          return notFoundPlan();
        }
        const drone: JsonRecord = {
          ...existing,
          status: "cancelled",
          updatedAt: nowIso(),
        };
        return commandResult("drone_cancelled", { drone });
      }
      default:
        return badRequestPlan(
          `unsupported command type: ${commandType}`,
        );
    }
  }

  function handleHttp(
    method: string,
    url: string,
    bodyText: string,
  ): MockHttpResponsePlan {
    let path = "";
    let segments: string[] = [];
    try {
      const parsed = new URL(url, config.baseUrl);
      path = parsed.pathname;
      segments = path
        .split("/")
        .filter((part) => part.length > 0)
        .map((part) => {
          try {
            return decodeURIComponent(part);
          } catch {
            return part;
          }
        });
    } catch {
      return notFoundPlan();
    }

    if (method === "POST") {
      if (path === "/api/commands") {
        return handleCommand(bodyText);
      }
      return notFoundPlan();
    }
    if (method !== "GET") {
      return notFoundPlan();
    }

    if (path === "/api/snapshot") {
      if (config.snapshotFailing) {
        return jsonPlan(500, {
          error: {
            code: "internal_error",
            message: "snapshot unavailable",
            retryable: true,
          },
        });
      }
      return jsonPlan(200, config.snapshot);
    }
    if (path === "/api/events") {
      return jsonPlan(200, config.activityEvents);
    }
    if (path === "/api/settings") {
      return jsonPlan(200, config.settingsOverview);
    }

    if (segments.length >= 3 && segments[0] === "api") {
      const collection = segments[1];
      const firstId = segments[2] ?? "";

      if (collection === "cards") {
        if (segments.length === 3) {
          if (
            hasOwn(config.cardDetails, firstId) &&
            config.cardDetails[firstId] !== undefined
          ) {
            return jsonPlan(200, config.cardDetails[firstId]);
          }
          return notFoundPlan();
        }
        if (segments.length === 4 && segments[3] === "messages") {
          const rawMessages = hasOwn(config.cardMessages, firstId)
            ? config.cardMessages[firstId]
            : undefined;
          return jsonPlan(200, { messages: rawMessages ?? [] });
        }
        if (
          segments.length === 5 &&
          segments[3] === "revisions"
        ) {
          const revisionId = segments[4] ?? "";
          const key = `${firstId}:${revisionId}`;
          if (
            hasOwn(config.cardRevisions, key) &&
            config.cardRevisions[key] !== undefined
          ) {
            return jsonPlan(200, config.cardRevisions[key]);
          }
          return notFoundPlan();
        }
      }

      if (
        collection === "sessions" &&
        segments.length === 4 &&
        segments[3] === "transcript"
      ) {
        const transcript = hasOwn(
          config.conversationTranscripts,
          firstId,
        )
          ? config.conversationTranscripts[firstId]
          : undefined;
        return jsonPlan(
          200,
          transcript ?? config.defaultConversationTranscript,
        );
      }

      if (
        collection === "tasks" &&
        segments.length === 4 &&
        segments[3] === "timeline"
      ) {
        const entries = hasOwn(config.taskTimelines, firstId)
          ? config.taskTimelines[firstId]
          : undefined;
        return jsonPlan(200, entries ?? []);
      }

      if (
        collection === "drones" &&
        segments.length === 4 &&
        segments[3] === "transcript"
      ) {
        const entries = hasOwn(config.droneTranscripts, firstId)
          ? config.droneTranscripts[firstId]
          : undefined;
        return jsonPlan(200, entries ?? []);
      }
    }

    return notFoundPlan();
  }

  function MockNotification(
    this: unknown,
    title: unknown,
    options?: unknown,
  ): void {
    const opts = isRecord(options) ? options : {};
    const record: TauriNotificationOptions = {
      title: typeof title === "string" ? title : String(title),
    };
    if (typeof opts.body === "string") {
      record.body = opts.body;
    }
    if (isRecord(opts.extra)) {
      record.extra = opts.extra;
    }
    if (typeof opts.id === "number") {
      record.id = opts.id;
    }
    controls.notifications.push(record);
  }

  Object.defineProperty(MockNotification, "permission", {
    configurable: true,
    enumerable: true,
    get: function (): NotificationPermissionState {
      return controls.notificationPermission;
    },
  });

  Object.defineProperty(MockNotification, "requestPermission", {
    configurable: true,
    value: function (): Promise<string> {
      if (controls.notificationPermission === "denied") {
        return Promise.resolve("denied");
      }
      controls.notificationPermission = "granted";
      return Promise.resolve("granted");
    },
  });

  function transformCallback(
    callback?: unknown,
    once?: boolean,
  ): number {
    const id = nextCallbackId;
    nextCallbackId += 1;
    storedCallbacks.set(id, { callback, once: once === true });
    return id;
  }

  function unregisterCallback(_id: unknown): void {
    // Callback storage is retained for the lifetime of the page fixture.
  }

  async function invoke(
    cmd: string,
    args?: unknown,
    options?: unknown,
  ): Promise<unknown> {
    if (cmd === "read_hub_config") {
      return { baseUrl: config.baseUrl, token: config.token };
    }

    if (cmd === "plugin:http|fetch") {
      const client = readClientConfig(options);
      const method =
        typeof client.method === "string"
          ? client.method.toUpperCase()
          : "GET";
      const url = typeof client.url === "string" ? client.url : "";
      const headers = headersToRecord(client.headers);
      const bodyBytes = toBytes(args);
      const bodyText = textDecoder.decode(bodyBytes);
      controls.requests.push({
        method,
        path: pathnameOf(url),
        url,
        headers,
        body: bodyText,
      });
      const plan = handleHttp(method, url, bodyText);
      const requestRid = nextRid;
      nextRid += 1;
      pendingResponses.set(requestRid, {
        status: plan.status,
        statusText: plan.statusText,
        url,
        headers: plan.headers,
        body: textEncoder.encode(plan.body),
        chunkSent: false,
      });
      return requestRid;
    }

    if (cmd === "plugin:http|fetch_send") {
      const requestArgs = asRecord(args);
      const rid =
        typeof requestArgs.rid === "number"
          ? requestArgs.rid
          : Number(requestArgs.rid);
      const stored = pendingResponses.get(rid);
      if (stored === undefined) {
        return {
          status: 404,
          statusText: "Not Found",
          url: "",
          headers: [["content-type", "application/json"]],
          rid: -1,
        };
      }
      return {
        status: stored.status,
        statusText: stored.statusText,
        url: stored.url,
        headers: stored.headers,
        rid,
      };
    }

    if (cmd === "plugin:http|fetch_read_body") {
      const requestArgs = asRecord(args);
      const rid =
        typeof requestArgs.rid === "number"
          ? requestArgs.rid
          : Number(requestArgs.rid);
      const stored = pendingResponses.get(rid);
      if (stored === undefined) {
        return new Uint8Array([1]);
      }
      if (!stored.chunkSent) {
        stored.chunkSent = true;
        const out = new Uint8Array(stored.body.length + 1);
        out.set(stored.body, 0);
        out[stored.body.length] = 0;
        return out;
      }
      pendingResponses.delete(rid);
      return new Uint8Array([1]);
    }

    if (cmd === "plugin:http|fetch_cancel") {
      return undefined;
    }

    if (cmd === "plugin:http|fetch_cancel_body") {
      const requestArgs = asRecord(args);
      const rid =
        typeof requestArgs.rid === "number"
          ? requestArgs.rid
          : Number(requestArgs.rid);
      pendingResponses.delete(rid);
      return undefined;
    }

    if (cmd === "plugin:websocket|connect") {
      const connectionArgs = asRecord(args);
      const channel = connectionArgs.onMessage;
      if (typeof channel === "object" && channel !== null) {
        socketChannel = channel as ChannelLike;
      } else {
        socketChannel = null;
      }
      welcomeDelivered = false;
      const id = nextSocketId;
      nextSocketId += 1;
      return id;
    }

    if (cmd === "plugin:websocket|send") {
      const sendArgs = asRecord(args);
      const message = asRecord(sendArgs.message);
      if (message.type === "Text" && typeof message.data === "string") {
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(message.data);
        } catch {
          parsed = null;
        }
        if (isRecord(parsed)) {
          controls.wsSent.push(parsed);
          if (parsed.kind === "hello") {
            const snapshot = config.snapshot;
            welcomeDelivered = true;
            emitText({
              kind: "welcome",
              protocolVersion: snapshot.protocolVersion,
              recordId: snapshot.recordId,
              seq: snapshot.seq,
            });
            if (pendingFrames.length > 0) {
              const queued = pendingFrames.splice(
                0,
                pendingFrames.length,
              );
              for (const frame of queued) {
                emitText(frame);
              }
            }
          }
        }
      }
      return undefined;
    }

    if (cmd === "plugin:notification|is_permission_granted") {
      return controls.notificationPermission === "granted";
    }

    if (cmd === "plugin:notification|register_action_types") {
      return undefined;
    }

    if (
      cmd === "plugin:notification|register_listener" ||
      cmd === "plugin:notification|registerListener"
    ) {
      const listenerArgs = asRecord(args);
      const eventName =
        typeof listenerArgs.event === "string"
          ? listenerArgs.event
          : "";
      if (eventName === "actionPerformed" || eventName === "action") {
        registerActionHandler(listenerArgs.handler);
      }
      return undefined;
    }

    if (
      cmd === "plugin:notification|remove_listener" ||
      cmd === "plugin:notification|unregister"
    ) {
      return undefined;
    }

    if (cmd === "plugin:window|is_focused") {
      return controls.windowFocused;
    }

    if (
      cmd === "plugin:window|unminimize" ||
      cmd === "plugin:window|show" ||
      cmd === "plugin:window|set_focus"
    ) {
      return undefined;
    }

    if (cmd === "plugin:event|listen") {
      const id = nextEventId;
      nextEventId += 1;
      return id;
    }

    if (cmd === "plugin:event|unlisten") {
      return undefined;
    }

    return undefined;
  }

  const internals = {
    metadata: { currentWindow: { label: "main" } },
    invoke,
    transformCallback,
    unregisterCallback,
  };
  Object.defineProperty(window, "__TAURI_INTERNALS__", {
    value: internals,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, "__TAURI_EVENT_PLUGIN_INTERNALS__", {
    value: {
      unregisterListener: function (_event: unknown, _id: unknown): void {},
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, "Notification", {
    value: MockNotification,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, "__tessikTest", {
    value: controls,
    configurable: true,
    writable: true,
  });
}

export function createAppOpener(
  appUrl: string,
  sharedBrowser?: Browser,
): (options?: AppPageOptions) => Promise<AppPageHandle> {
  const defaults = createSeedDefaults(loadFixtures());
  const ownsBrowser = sharedBrowser === undefined;

  return async function openApp(
    options: AppPageOptions = {},
  ): Promise<AppPageHandle> {
    const browser = sharedBrowser ?? (await launchBrowser());
    let context: BrowserContext | null = null;
    try {
      const contextOptions = {
        viewport: options.viewport ?? DEFAULT_VIEWPORT,
        colorScheme: "dark" as const,
        ...(options.reducedMotion !== undefined
          ? { reducedMotion: options.reducedMotion }
          : {}),
      };
      const createdContext = await browser.newContext(contextOptions);
      context = createdContext;

      const mockConfig = buildMockConfig(options, defaults);
      await createdContext.addInitScript(installMock, mockConfig);

      if (options.localStorage !== undefined) {
        const entries = Object.entries(options.localStorage);
        if (entries.length > 0) {
          await createdContext.addInitScript(
            (storageEntries: Record<string, string>) => {
              if ((window as unknown) !== (window.top as unknown)) {
                return;
              }
              for (const [key, value] of Object.entries(storageEntries)) {
                try {
                  window.localStorage.setItem(key, value);
                } catch {
                  // Storage failures must not break app boot.
                }
              }
            },
            options.localStorage,
          );
        }
      }

      if (
        typeof options.initScript === "string" &&
        options.initScript.length > 0
      ) {
        await createdContext.addInitScript({
          content: `if (window === window.top) {\n${options.initScript}\n}`,
        });
      }

      const page = await createdContext.newPage();
      const pageErrors: string[] = [];
      const consoleErrors: string[] = [];
      page.on("pageerror", (error) => {
        pageErrors.push(
          error instanceof Error ? error.message : String(error),
        );
      });
      page.on("console", (message) => {
        if (message.type() === "error") {
          consoleErrors.push(message.text());
        }
      });

      await page.goto(appUrl, { waitUntil: "load" });
      await page.waitForSelector("[data-shell-view]", {
        timeout: LIVE_TIMEOUT_MS,
      });
      if (options.waitForLive !== false) {
        await page.waitForSelector('[data-connection-status="live"]', {
          timeout: LIVE_TIMEOUT_MS,
        });
      }

      const activeBrowser = browser;
      let closed = false;

      const handle: AppPageHandle = {
        context: createdContext,
        page,
        pageErrors,
        consoleErrors,

        async pushFrame(frame: Record<string, unknown>): Promise<void> {
          await page.evaluate(
            (nextFrame: Record<string, unknown>) => {
              const testWindow = window as unknown as {
                __tessikTest?: TessikTestControls;
              };
              const controls = testWindow.__tessikTest;
              if (controls === undefined) {
                throw new Error(
                  "tessik browser fixture controls are not installed",
                );
              }
              controls.pushFrame(nextFrame);
            },
            frame,
          );
        },

        async pushEvent(event: Record<string, unknown>): Promise<void> {
          await page.evaluate(
            (nextEvent: Record<string, unknown>) => {
              const testWindow = window as unknown as {
                __tessikTest?: TessikTestControls;
              };
              const controls = testWindow.__tessikTest;
              if (controls === undefined) {
                throw new Error(
                  "tessik browser fixture controls are not installed",
                );
              }
              controls.pushEvent(nextEvent);
            },
            event,
          );
        },

        async setWindowFocused(focused: boolean): Promise<void> {
          await page.evaluate(
            (nextFocused: boolean) => {
              const testWindow = window as unknown as {
                __tessikTest?: TessikTestControls;
              };
              const controls = testWindow.__tessikTest;
              if (controls === undefined) {
                throw new Error(
                  "tessik browser fixture controls are not installed",
                );
              }
              controls.setWindowFocused(nextFocused);
            },
            focused,
          );
        },

        async setNotificationPermission(
          state: NotificationPermissionState,
        ): Promise<void> {
          await page.evaluate(
            (nextState: NotificationPermissionState) => {
              const testWindow = window as unknown as {
                __tessikTest?: TessikTestControls;
              };
              const controls = testWindow.__tessikTest;
              if (controls === undefined) {
                throw new Error(
                  "tessik browser fixture controls are not installed",
                );
              }
              controls.setNotificationPermission(nextState);
            },
            state,
          );
        },

        async setSnapshotFailure(failing: boolean): Promise<void> {
          await page.evaluate(
            (nextFailing: boolean) => {
              const testWindow = window as unknown as {
                __tessikTest?: TessikTestControls;
              };
              const controls = testWindow.__tessikTest;
              if (controls === undefined) {
                throw new Error(
                  "tessik browser fixture controls are not installed",
                );
              }
              controls.setSnapshotFailure(nextFailing);
            },
            failing,
          );
        },

        async closeWebSocket(): Promise<void> {
          await page.evaluate(() => {
            const testWindow = window as unknown as {
              __tessikTest?: TessikTestControls;
            };
            const controls = testWindow.__tessikTest;
            if (controls === undefined) {
              throw new Error(
                "tessik browser fixture controls are not installed",
              );
            }
            controls.closeWebSocket();
          });
        },

        async triggerNotificationAction(
          event: TauriNotificationActionEvent,
        ): Promise<void> {
          await page.evaluate(
            (nextEvent: TauriNotificationActionEvent) => {
              const testWindow = window as unknown as {
                __tessikTest?: TessikTestControls;
              };
              const controls = testWindow.__tessikTest;
              if (controls === undefined) {
                throw new Error(
                  "tessik browser fixture controls are not installed",
                );
              }
              controls.triggerNotificationAction(nextEvent);
            },
            event,
          );
        },

        async getNotifications(): Promise<TauriNotificationOptions[]> {
          return await page.evaluate(
            (): TauriNotificationOptions[] => {
              const testWindow = window as unknown as {
                __tessikTest?: TessikTestControls;
              };
              const controls = testWindow.__tessikTest;
              if (controls === undefined) {
                throw new Error(
                  "tessik browser fixture controls are not installed",
                );
              }
              return controls.notifications;
            },
          );
        },

        async getRequests(): Promise<AppRequestRecord[]> {
          return await page.evaluate((): AppRequestRecord[] => {
            const testWindow = window as unknown as {
              __tessikTest?: TessikTestControls;
            };
            const controls = testWindow.__tessikTest;
            if (controls === undefined) {
              throw new Error(
                "tessik browser fixture controls are not installed",
              );
            }
            return controls.requests;
          });
        },

        async getCommandRequests(): Promise<AppCommandRequest[]> {
          return await page.evaluate((): AppCommandRequest[] => {
            const testWindow = window as unknown as {
              __tessikTest?: TessikTestControls;
            };
            const controls = testWindow.__tessikTest;
            if (controls === undefined) {
              throw new Error(
                "tessik browser fixture controls are not installed",
              );
            }
            return controls.commandRequests;
          });
        },

        async getWsSent(): Promise<Array<Record<string, unknown>>> {
          return await page.evaluate(
            (): Array<Record<string, unknown>> => {
              const testWindow = window as unknown as {
                __tessikTest?: TessikTestControls;
              };
              const controls = testWindow.__tessikTest;
              if (controls === undefined) {
                throw new Error(
                  "tessik browser fixture controls are not installed",
                );
              }
              return controls.wsSent;
            },
          );
        },

        async close(): Promise<void> {
          if (closed) {
            return;
          }
          closed = true;
          if (!page.isClosed()) {
            const timeout = Promise.withResolvers<void>();
            const unmountTimer = setTimeout(
              () => timeout.resolve(),
              FRAME_UNMOUNT_TIMEOUT_MS,
            );
            try {
              await Promise.race([
                page.evaluate(async () => {
                  try {
                    await fetch("/__tessik/frames/unmount-all", {
                      method: "POST",
                    });
                  } catch {
                    // Best-effort frame cleanup.
                  }
                }),
                timeout.promise,
              ]);
            } catch {
              // Best-effort frame cleanup; page may be closing.
            } finally {
              clearTimeout(unmountTimer);
            }
          }
          try {
            await createdContext.close();
          } catch {
            // Context may already be closed.
          }
          if (ownsBrowser) {
            try {
              await activeBrowser.close();
            } catch {
              // Browser may already be closed.
            }
          }
        },
      };

      return handle;
    } catch (error) {
      if (context !== null) {
        try {
          await context.close();
        } catch {
          // Best-effort cleanup.
        }
      }
      if (ownsBrowser) {
        try {
          await browser.close();
        } catch {
          // Best-effort cleanup.
        }
      }
      throw error;
    }
  };
}
