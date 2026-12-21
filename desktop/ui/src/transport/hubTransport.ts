import {
  ClientFrameKind,
  StreamTopicKind,
  decodeCommandResponse,
  decodeSnapshot,
  dispatchCommand,
  dispatchCommandResult,
  dispatchError,
  dispatchServerFrame,
  encodeCommandRequest,
  encodeHelloFrame,
  encodeSubscribeStreamFrame,
  encodeUnsubscribeStreamFrame,
} from "../contract/generated";
import type {
  CardRevision,
  Command,
  CommandResponse,
  CommandResult,
  EntityId,
  Snapshot,
} from "../contract/generated";
import {
  parseCardDetail,
  parseCardMessages,
  parseCardRevision,
} from "../cards/cardModel";
import type {
  ArtifactPayload,
  CardDetail,
  CardHostCommand,
  CardMessage,
} from "../cards/cardWire";
import {
  parseDroneRecord,
  parseDroneTranscript,
  parseTaskRecord,
  parseTaskTimeline,
} from "../tasks/taskModel";
import type {
  CancelDroneCommand,
  CancelDroneResult,
  DroneRecord,
  DroneTranscriptEntry,
  SettleTaskCommand,
  SettleTaskResult,
  SteerDroneCommand,
  SteerDroneResult,
  TaskCommand,
  TaskTimelineEntry,
} from "../tasks/taskWire";
import type {
  SnapshotEntities,
  ViewErrorInfo,
  ViewEvent,
  ViewStore,
} from "../view/viewStore";
import {
  parseActivityEvent,
  parseActivityEvents,
} from "../activity/activityModel";
import {
  isActivityKnownEventType,
  type ActivityEventParseOutcome,
  type ActivityEventRecord,
} from "../activity/activityWire";
import type {
  ComposerStreamUpdate,
  SendMessageCommand,
} from "../composer/composerState";
import {
  parseSettingsCommandResult,
  parseSettingsOverview,
} from "../settings/settingsModel";
import type {
  SettingsCommand,
  SettingsCommandResult,
  SettingsOverview,
  SettingsReadOutcome,
} from "../settings/settingsWire";
import {
  parseConversationStreamEvent,
  parseConversationTranscript,
} from "../conversation/conversationModel";
import type {
  ConversationItem,
  ConversationStreamParseOutcome,
  ConversationTranscriptParseOutcome,
  SendMessageResult,
} from "../conversation/conversationWire";
import {
  buildHttpUrl,
  buildWebSocketUrl,
  parseHubConfig,
  redactSecret,
} from "./hubConfig";
import type { HubConnectionConfig } from "./hubConfig";
import type {
  HubHost,
  HubWebSocketCloseInfo,
  HubWebSocketConnection,
} from "./hubHost";

export type CommandOutcome =
  | { kind: "result"; commandId: string; result: CommandResult }
  | { kind: "error"; error: ViewErrorInfo };

export type CardReadOutcome<T> =
  | { kind: "ok"; value: T }
  | { kind: "error"; error: ViewErrorInfo };

export type TaskReadOutcome<T> = CardReadOutcome<T>;

export interface HubTransport {
  start(): void;
  stop(): Promise<void>;
  retry(): void;
  sendCommand(
    command: Command,
    options?: { commandId?: string },
  ): Promise<CommandOutcome>;
  fetchCardDetail(cardId: string): Promise<CardReadOutcome<CardDetail>>;
  fetchCardRevision(
    cardId: string,
    revisionId: string,
  ): Promise<CardReadOutcome<CardRevision>>;
  fetchCardMessages(cardId: string): Promise<CardReadOutcome<CardMessage[]>>;
  fetchArtifact(artifactId: string): Promise<CardReadOutcome<ArtifactPayload>>;
  markCardRead(cardId: string): Promise<CardReadOutcome<{ readAt: string }>>;
  replyToCard(
    cardId: string,
    body: string,
  ): Promise<CardReadOutcome<{ messageId: string }>>;
  fetchTaskTimeline(
    taskId: string,
  ): Promise<TaskReadOutcome<readonly TaskTimelineEntry[]>>;
  fetchDroneTranscript(
    droneId: string,
  ): Promise<TaskReadOutcome<readonly DroneTranscriptEntry[]>>;
  settleTask(
    command: SettleTaskCommand,
  ): Promise<TaskReadOutcome<SettleTaskResult>>;
  steerDrone(
    command: SteerDroneCommand,
  ): Promise<TaskReadOutcome<SteerDroneResult>>;
  cancelDrone(
    command: CancelDroneCommand,
  ): Promise<TaskReadOutcome<CancelDroneResult>>;
  fetchActivityEvents(): Promise<
    CardReadOutcome<readonly ActivityEventRecord[]>
  >;
  subscribeTurnUpdates(
    listener: (update: ComposerStreamUpdate) => void,
  ): () => void;
  fetchConversationTranscript(
    sessionId: string,
  ): Promise<CardReadOutcome<readonly ConversationItem[]>>;
  setConversationSession(sessionId: string | null): void;
  sendMessage(
    command: SendMessageCommand,
  ): Promise<CardReadOutcome<SendMessageResult>>;
  fetchSettingsOverview(): Promise<SettingsReadOutcome<SettingsOverview>>;
  sendSettingsCommand(
    command: SettingsCommand,
  ): Promise<SettingsReadOutcome<SettingsCommandResult>>;
}

export interface HubTransportOptions {
  host: HubHost;
  store: ViewStore;
  reconnectDelayMs?: number;
}

type SessionOutcome =
  | { kind: "resync"; reason: string }
  | { kind: "closed" }
  | { kind: "fatal" }
  | { kind: "connection_failed"; error: ViewErrorInfo }
  | { kind: "stopped" };

interface ActiveSession {
  connection: HubWebSocketConnection;
  settled: boolean;
  resolve: (outcome: SessionOutcome) => void;
  dispose: () => void;
  welcomeReceived: boolean;
  conversationStreamId: string | null;
  conversationStreamSessionId: string | null;
  conversationStreamSeq: number;
  conversationResyncInFlight: boolean;
  conversationResyncToken: number;
}

const FATAL_CLOSE_CODES: ReadonlySet<number> = new Set([4400, 4401, 4403]);
const SETTINGS_COMMAND_TYPES: Readonly<Record<string, true>> = {
  set_model_role: true,
  provider_sign_in: true,
  start_device_pairing: true,
  respond_device_pairing: true,
  revoke_device: true,
  update_project: true,
  erase_all_data: true,
};
const GENERATED_ACTIVITY_EVENT_TYPES: Readonly<Record<string, true>> = {
  card_created: true,
  card_answered: true,
  card_revised: true,
  card_withdrawn: true,
  hub_name_set: true,
};
const TEXT_DECODER = new TextDecoder();
const TEXT_ENCODER = new TextEncoder();

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalidResponseMessage(label: string, reason: string): string {
  return `invalid ${label} response: ${reason}`;
}

function validateSettingsCommand(command: unknown): string | null {
  if (!isObjectRecord(command)) {
    return "command is not an object";
  }
  if (
    typeof command["type"] !== "string" ||
    SETTINGS_COMMAND_TYPES[command["type"]] !== true
  ) {
    return "unknown settings command type";
  }
  if (!isObjectRecord(command["content"])) {
    return "command content is not an object";
  }
  return null;
}

function invalidResponseError(
  label: string,
  reason: string,
  token: string,
): ViewErrorInfo {
  return {
    code: "invalid_response",
    message: redactSecret(invalidResponseMessage(label, reason), token),
    retryable: true,
    generic: true,
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.trim();
    return message.length > 0 ? message : "transport request failed";
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }
  return "transport request failed";
}

function parseProtocolMajor(version: string): string | null {
  const trimmed = version.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const major = trimmed.split(".")[0]?.trim() ?? "";
  return /^\d+$/.test(major) ? major : null;
}

function protocolMajorMatches(expected: string, received: string): boolean {
  const expectedMajor = parseProtocolMajor(expected);
  const receivedMajor = parseProtocolMajor(received);
  return (
    expectedMajor !== null &&
    receivedMajor !== null &&
    expectedMajor === receivedMajor
  );
}

function mapException(error: unknown, token: string): ViewErrorInfo {
  return {
    code: "network_error",
    message: redactSecret(errorMessage(error), token),
    retryable: true,
    generic: true,
  };
}

function mapErrorBody(
  body: {
    code: string;
    message: string;
    retryable: boolean;
    requestId?: string | null;
  },
  token: string,
  generic: boolean,
): ViewErrorInfo {
  const requestId =
    typeof body.requestId === "string" ? body.requestId : undefined;
  return {
    code: body.code,
    message: redactSecret(body.message, token),
    retryable: body.retryable,
    ...(requestId !== undefined ? { requestId } : {}),
    generic,
  };
}

function mapHttpError(bodyText: string, token: string): ViewErrorInfo {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch (error) {
    return {
      code: "invalid_response",
      message: redactSecret(
        `invalid error response: ${errorMessage(error)}`,
        token,
      ),
      retryable: true,
      generic: true,
    };
  }

  let errorInput: unknown = parsed;
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    !Array.isArray(parsed)
  ) {
    const record = parsed as Record<string, unknown>;
    if ("error" in record) {
      errorInput = record.error;
    }
  }

  const outcome = dispatchError(errorInput);
  if (outcome.kind === "error") {
    return mapErrorBody(
      {
        code: outcome.error.code,
        message: outcome.error.message,
        retryable: outcome.error.retryable,
        requestId: outcome.error.requestId,
      },
      token,
      false,
    );
  }
  if (outcome.kind === "generic_error") {
    return mapErrorBody(
      {
        code: outcome.error.code,
        message: outcome.error.message,
        retryable: outcome.error.retryable,
        requestId: outcome.error.requestId,
      },
      token,
      true,
    );
  }
  return {
    code: "invalid_response",
    message: redactSecret(
      `invalid error response: ${outcome.reason}`,
      token,
    ),
    retryable: true,
    generic: true,
  };
}

function closeSocketQuietly(connection: HubWebSocketConnection): void {
  try {
    void Promise.resolve(connection.close()).catch(() => {});
  } catch {
    // Closing is best-effort during teardown.
  }
}

async function closeSocketAndWait(
  connection: HubWebSocketConnection,
): Promise<void> {
  try {
    await connection.close();
  } catch {
    // Closing is best-effort during teardown.
  }
}

export function generateCommandId(
  nowMs: number = Date.now(),
  random?: Uint8Array,
): EntityId {
  let randomBytes: Uint8Array;
  if (random !== undefined) {
    if (random.length < 10) {
      throw new RangeError("random must provide at least 10 bytes");
    }
    randomBytes = random;
  } else {
    randomBytes = new Uint8Array(10);
    globalThis.crypto.getRandomValues(randomBytes);
  }

  const timestamp = BigInt(Math.trunc(nowMs)) & 0xffffffffffffn;
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 6; index += 1) {
    const shift = BigInt((5 - index) * 8);
    bytes[index] = Number((timestamp >> shift) & 0xffn);
  }
  bytes.set(randomBytes.subarray(0, 10), 6);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createHubTransport(
  options: HubTransportOptions,
): HubTransport {
  const { host, store } = options;
  const reconnectDelayMs = options.reconnectDelayMs ?? 500;

  let stopped = true;
  let running = false;
  let runToken = 0;
  let loopPromise: Promise<void> | null = null;
  let waitTimer: ReturnType<typeof setTimeout> | null = null;
  let waitCancel: (() => void) | null = null;
  let activeSession: ActiveSession | null = null;
  let activeConversationSessionId: string | null = null;
  const turnUpdateListeners = new Set<(update: ComposerStreamUpdate) => void>();
  let config: HubConnectionConfig | null = null;
  let configPromise: Promise<HubConnectionConfig> | null = null;

  function loadConfig(): Promise<HubConnectionConfig> {
    if (config !== null) {
      return Promise.resolve(config);
    }
    if (configPromise !== null) {
      return configPromise;
    }
    const pending = Promise.resolve()
      .then(() => host.readHubConfig())
      .then((raw) => parseHubConfig(raw))
      .then((parsed) => {
        config = parsed;
        configPromise = null;
        return parsed;
      })
      .catch((error: unknown) => {
        configPromise = null;
        throw error;
      });
    configPromise = pending;
    return pending;
  }

  function waitDelay(ms: number, token: number): Promise<void> {
    return new Promise((resolve) => {
      if (stopped || token !== runToken) {
        resolve();
        return;
      }
      let settled = false;
      const finish = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (waitTimer !== null) {
          clearTimeout(waitTimer);
          waitTimer = null;
        }
        if (waitCancel === finish) {
          waitCancel = null;
        }
        resolve();
      };
      waitCancel = finish;
      waitTimer = setTimeout(finish, Math.max(0, ms));
    });
  }

  function settleSession(
    session: ActiveSession,
    outcome: SessionOutcome,
    closeConnection: boolean,
  ): void {
    if (session.settled) {
      return;
    }
    session.settled = true;
    if (activeSession === session) {
      activeSession = null;
    }
    session.dispose();
    if (closeConnection) {
      closeSocketQuietly(session.connection);
    }
    session.resolve(outcome);
  }

  function requestResync(session: ActiveSession, reason: string): void {
    if (session.settled) {
      return;
    }
    store.getState().noteResync(reason);
    settleSession(session, { kind: "resync", reason }, true);
  }

  function triggerResync(reason: string): void {
    if (activeSession !== null) {
      requestResync(activeSession, reason);
    } else {
      store.getState().noteResync(reason);
    }
  }

  function sendClientFrame(session: ActiveSession, text: string): void {
    if (session.settled) {
      return;
    }
    try {
      const result = session.connection.send(text);
      if (result !== undefined) {
        void Promise.resolve(result).catch(() => {
          if (!session.settled) {
            settleSession(session, { kind: "closed" }, false);
          }
        });
      }
    } catch {
      if (!session.settled) {
        settleSession(session, { kind: "closed" }, false);
      }
    }
  }

  function clearConversationStream(
    session: ActiveSession,
    sendUnsubscribe: boolean,
  ): void {
    const streamId = session.conversationStreamId;
    session.conversationStreamId = null;
    session.conversationStreamSessionId = null;
    session.conversationStreamSeq = 0;
    if (sendUnsubscribe && streamId !== null) {
      sendClientFrame(
        session,
        encodeUnsubscribeStreamFrame({
          kind: ClientFrameKind.UnsubscribeStream,
          streamId,
        }),
      );
    }
  }

  function subscribeConversationStream(
    session: ActiveSession,
    sessionId: string,
  ): void {
    const streamId = generateCommandId();
    session.conversationStreamId = streamId;
    session.conversationStreamSessionId = sessionId;
    session.conversationStreamSeq = 0;
    sendClientFrame(
      session,
      encodeSubscribeStreamFrame({
        kind: ClientFrameKind.SubscribeStream,
        streamId,
        topic: { kind: StreamTopicKind.Session, sessionId },
      }),
    );
  }

  function scheduleConversationStreamResync(
    session: ActiveSession,
    sessionId: string,
  ): void {
    if (
      session.settled ||
      !session.welcomeReceived ||
      session.conversationResyncInFlight
    ) {
      return;
    }
    const streamId = session.conversationStreamId;
    if (streamId === null || session.conversationStreamSessionId !== sessionId) {
      return;
    }
    session.conversationResyncInFlight = true;
    const token = session.conversationResyncToken + 1;
    session.conversationResyncToken = token;
    void (async () => {
      try {
        const outcome = await fetchConversationTranscript(sessionId);
        if (
          session.settled ||
          activeSession !== session ||
          !session.welcomeReceived ||
          activeConversationSessionId !== sessionId ||
          session.conversationStreamId !== streamId
        ) {
          return;
        }
        if (outcome.kind !== "ok") {
          requestResync(session, "conversation_stream_resync_failed");
          return;
        }
        clearConversationStream(session, true);
        subscribeConversationStream(session, sessionId);
      } finally {
        if (session.conversationResyncToken === token) {
          session.conversationResyncInFlight = false;
        }
      }
    })();
  }

  function handleConversationStreamFrame(
    session: ActiveSession,
    rawFrame: string,
  ): boolean {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawFrame);
    } catch {
      return false;
    }
    if (!isObjectRecord(parsed) || parsed["kind"] !== "stream") {
      return false;
    }
    const streamId = parsed["streamId"];
    if (typeof streamId !== "string" || streamId.length === 0) {
      return true;
    }
    const activeStreamId = session.conversationStreamId;
    const sessionId = session.conversationStreamSessionId;
    if (
      !session.welcomeReceived ||
      activeStreamId === null ||
      sessionId === null ||
      streamId !== activeStreamId
    ) {
      return true;
    }
    if (session.conversationResyncInFlight) {
      return true;
    }
    const streamSeq = parsed["streamSeq"];
    if (
      typeof streamSeq !== "number" ||
      !Number.isInteger(streamSeq) ||
      streamSeq < 1
    ) {
      scheduleConversationStreamResync(session, sessionId);
      return true;
    }
    if (streamSeq <= session.conversationStreamSeq) {
      return true;
    }
    if (streamSeq !== session.conversationStreamSeq + 1) {
      scheduleConversationStreamResync(session, sessionId);
      return true;
    }
    let outcome: ConversationStreamParseOutcome;
    try {
      outcome = parseConversationStreamEvent(parsed["payload"]);
    } catch {
      scheduleConversationStreamResync(session, sessionId);
      return true;
    }
    if (outcome.kind !== "ok") {
      scheduleConversationStreamResync(session, sessionId);
      return true;
    }
    session.conversationStreamSeq = streamSeq;
    for (const update of outcome.updates) {
      store.getState().applyConversationUpdate(update);
    }
    if (outcome.composerUpdates.length > 0) {
      const listeners = [...turnUpdateListeners];
      for (const composerUpdate of outcome.composerUpdates) {
        for (const listener of listeners) {
          listener(composerUpdate);
        }
      }
    }
    return true;
  }

  function setConversationSession(sessionId: string | null): void {
    const normalized =
      typeof sessionId === "string" && sessionId.trim().length > 0
        ? sessionId.trim()
        : null;
    if (normalized === activeConversationSessionId) {
      return;
    }
    activeConversationSessionId = normalized;
    const session = activeSession;
    if (session === null || session.settled || !session.welcomeReceived) {
      return;
    }
    session.conversationResyncToken += 1;
    session.conversationResyncInFlight = false;
    clearConversationStream(session, true);
    if (normalized !== null) {
      subscribeConversationStream(session, normalized);
    }
  }

  async function fetchSnapshot(
    configValue: HubConnectionConfig,
  ): Promise<
    | {
        kind: "snapshot";
        snapshot: Snapshot;
        entities: SnapshotEntities;
      }
    | { kind: "error"; error: ViewErrorInfo }
  > {
    try {
      const response = await host.fetch({
        method: "GET",
        url: buildHttpUrl(configValue, "/api/snapshot"),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
          Accept: "application/json",
        },
      });
      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }
      try {
        const parsed: unknown = JSON.parse(response.bodyText);
        const snapshot = decodeSnapshot(parsed);
        const record: Record<string, unknown> = isObjectRecord(parsed)
          ? parsed
          : {};
        const readArray = (key: string): readonly unknown[] => {
          const value = record[key];
          return Array.isArray(value) ? value : [];
        };
        return {
          kind: "snapshot",
          snapshot,
          entities: {
            projects: readArray("projects"),
            tasks: readArray("tasks"),
            drones: readArray("drones"),
            sessions: readArray("sessions"),
            devices: readArray("devices"),
          },
        };
      } catch (error) {
        return {
          kind: "error",
          error: {
            code: "invalid_response",
            message: redactSecret(
              `invalid snapshot response: ${errorMessage(error)}`,
              configValue.token,
            ),
            retryable: true,
            generic: true,
          },
        };
      }
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  async function runSession(
    configValue: HubConnectionConfig,
    token: number,
  ): Promise<SessionOutcome> {
    let connection: HubWebSocketConnection;
    try {
      connection = await host.connectWebSocket({
        url: buildWebSocketUrl(configValue),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
        },
      });
    } catch (error) {
      return {
        kind: "connection_failed",
        error: mapException(error, configValue.token),
      };
    }

    if (stopped || token !== runToken) {
      closeSocketQuietly(connection);
      return { kind: "stopped" };
    }

    return await new Promise<SessionOutcome>((resolve) => {
      const session: ActiveSession = {
        connection,
        settled: false,
        resolve,
        dispose: () => {},
        welcomeReceived: false,
        conversationStreamId: null,
        conversationStreamSessionId: null,
        conversationStreamSeq: 0,
        conversationResyncInFlight: false,
        conversationResyncToken: 0,
      };
      activeSession = session;

      const initialState = store.getState();
      const helloProtocolVersion =
        initialState.protocolVersion ??
        initialState.snapshot?.protocolVersion ??
        "";
      const helloRecordId =
        initialState.recordId ?? initialState.snapshot?.recordId ?? "";
      const helloAfterSeq = initialState.seq;

      const handleAppActivityEvent = (
        active: ActiveSession,
        rawFrame: string,
      ): boolean => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawFrame);
        } catch {
          return false;
        }
        if (!isObjectRecord(parsed) || parsed["kind"] !== "event") {
          return false;
        }
        const rawEvent = parsed["event"];
        if (!isObjectRecord(rawEvent)) {
          return false;
        }
        const type = rawEvent["type"];
        if (typeof type !== "string") {
          return false;
        }
        if (!isActivityKnownEventType(type)) {
          return false;
        }
        if (GENERATED_ACTIVITY_EVENT_TYPES[type] === true) {
          return false;
        }
        let outcome: ActivityEventParseOutcome;
        try {
          outcome = parseActivityEvent(rawEvent);
        } catch {
          return false;
        }
        if (outcome.kind === "resync") {
          requestResync(active, outcome.reason);
          return true;
        }
        const result = store.getState().applyActivityEvent(outcome.event);
        if (result.outcome === "gap") {
          requestResync(active, "gap_detected");
          return true;
        }
        if (result.outcome === "semantic_mismatch") {
          requestResync(active, result.reason);
          return true;
        }
        return true;
      };

      const handleMessage = (data: string | Uint8Array): void => {
        if (session.settled) {
          return;
        }
        let raw: string;
        try {
          raw = typeof data === "string" ? data : TEXT_DECODER.decode(data);
        } catch (error) {
          requestResync(
            session,
            `invalid_frame_payload:${errorMessage(error)}`,
          );
          return;
        }

        if (handleConversationStreamFrame(session, raw)) {
          return;
        }

        if (handleAppActivityEvent(session, raw)) {
          return;
        }

        const outcome = dispatchServerFrame(raw);
        switch (outcome.kind) {
          case "welcome": {
            const frame = outcome.frame;
            const current = store.getState();
            if (
              frame.recordId !== helloRecordId ||
              frame.recordId !== current.recordId
            ) {
              requestResync(session, "record_mismatch");
              return;
            }
            if (
              !protocolMajorMatches(
                helloProtocolVersion,
                frame.protocolVersion,
              )
            ) {
              store.getState().setError({
                code: "protocol_incompatible",
                message: "protocol version incompatible",
                retryable: false,
                generic: false,
              });
              settleSession(session, { kind: "fatal" }, true);
              return;
            }
            if (frame.seq < current.seq) {
              requestResync(session, "cursor_out_of_range");
              return;
            }
            session.welcomeReceived = true;
            store.getState().setStatus("live");
            if (activeConversationSessionId !== null) {
              subscribeConversationStream(
                session,
                activeConversationSessionId,
              );
            }
            return;
          }
          case "event": {
            const eventOutcome = outcome.event;
            if (eventOutcome.kind === "snapshot_resync") {
              requestResync(session, eventOutcome.reason);
              return;
            }
            let viewEvent: ViewEvent;
            switch (eventOutcome.eventType) {
              case "card_created":
                viewEvent = {
                  eventType: "card_created",
                  event: eventOutcome.event,
                };
                break;
              case "card_answered":
                viewEvent = {
                  eventType: "card_answered",
                  event: eventOutcome.event,
                };
                break;
              case "card_revised":
                viewEvent = {
                  eventType: "card_revised",
                  event: eventOutcome.event,
                };
                break;
              case "card_withdrawn":
                viewEvent = {
                  eventType: "card_withdrawn",
                  event: eventOutcome.event,
                };
                break;
              case "hub_name_set":
                viewEvent = {
                  eventType: "hub_name_set",
                  event: eventOutcome.event,
                };
                break;
              default:
                return;
            }
            const result = store.getState().applyEvent(viewEvent);
            if (result.outcome === "gap") {
              requestResync(session, "gap_detected");
              return;
            }
            if (result.outcome === "semantic_mismatch") {
              requestResync(session, result.reason);
              return;
            }
            return;
          }
          case "resync_required":
            requestResync(session, outcome.frame.reason);
            return;
          case "error": {
            const error = outcome.frame.error;
            const info = mapErrorBody(
              {
                code: error.code,
                message: error.message,
                retryable: error.retryable,
                requestId: error.requestId,
              },
              configValue.token,
              false,
            );
            store.getState().setError(info);
            if (info.code === "protocol_incompatible") {
              settleSession(session, { kind: "fatal" }, true);
            }
            return;
          }
          case "generic_error": {
            const error = outcome.error;
            const info = mapErrorBody(
              {
                code: error.code,
                message: error.message,
                retryable: error.retryable,
                requestId: error.requestId,
              },
              configValue.token,
              true,
            );
            store.getState().setError(info);
            return;
          }
          case "stream":
            return;
          case "snapshot_resync":
            requestResync(session, outcome.reason);
            return;
        }
      };

      const handleClose = (info: HubWebSocketCloseInfo): void => {
        if (session.settled) {
          return;
        }
        if (info.code !== undefined && FATAL_CLOSE_CODES.has(info.code)) {
          if (store.getState().error === null) {
            const rawReason =
              info.reason !== undefined && info.reason.length > 0
                ? info.reason
                : `connection closed (${info.code})`;
            store.getState().setError({
              code: "connection_closed",
              message: redactSecret(rawReason, configValue.token),
              retryable: false,
              generic: true,
            });
          }
          store.getState().setStatus("error");
          settleSession(session, { kind: "fatal" }, false);
          return;
        }
        settleSession(session, { kind: "closed" }, false);
      };

      try {
        const disposeMessage = connection.onMessage(handleMessage);
        const disposeClose = connection.onClose(handleClose);
        session.dispose = () => {
          disposeMessage();
          disposeClose();
        };
      } catch (error) {
        store.getState().setError(mapException(error, configValue.token));
        settleSession(session, { kind: "fatal" }, true);
        return;
      }

      const helloText = encodeHelloFrame({
        kind: ClientFrameKind.Hello,
        protocolVersion: helloProtocolVersion,
        recordId: helloRecordId,
        afterSeq: helloAfterSeq,
      });

      try {
        const sendResult = connection.send(helloText);
        if (sendResult !== undefined) {
          void Promise.resolve(sendResult).catch(() => {
            if (!session.settled) {
              settleSession(session, { kind: "closed" }, false);
            }
          });
        }
      } catch {
        if (!session.settled) {
          settleSession(session, { kind: "closed" }, false);
        }
      }
    });
  }

  async function runLoop(token: number): Promise<void> {
    let needSnapshot = true;
    while (!stopped && token === runToken) {
      if (needSnapshot) {
        store.getState().setStatus("loading_snapshot");
      }

      let configValue: HubConnectionConfig;
      try {
        configValue = await loadConfig();
      } catch (error) {
        if (stopped || token !== runToken) {
          return;
        }
        store.getState().setError(mapException(error, config?.token ?? ""));
        store.getState().setStatus("error");
        await waitDelay(reconnectDelayMs, token);
        continue;
      }

      if (stopped || token !== runToken) {
        return;
      }

      if (needSnapshot) {
        const snapshotResult = await fetchSnapshot(configValue);
        if (stopped || token !== runToken) {
          return;
        }
        if (snapshotResult.kind === "error") {
          store.getState().setError(snapshotResult.error);
          store.getState().setStatus("error");
          await waitDelay(reconnectDelayMs, token);
          continue;
        }
        store
          .getState()
          .applySnapshot(snapshotResult.snapshot, snapshotResult.entities);
        needSnapshot = false;
      }

      if (stopped || token !== runToken) {
        return;
      }

      store.getState().setStatus("connecting");
      const outcome = await runSession(configValue, token);
      if (stopped || token !== runToken) {
        return;
      }

      switch (outcome.kind) {
        case "stopped":
          return;
        case "resync":
          store.getState().setStatus("resyncing");
          needSnapshot = true;
          break;
        case "fatal":
          if (store.getState().error === null) {
            store.getState().setError({
              code: "transport_error",
              message: "transport stopped",
              retryable: false,
              generic: true,
            });
          }
          store.getState().setStatus("error");
          stopped = true;
          return;
        case "connection_failed":
          store.getState().setError(outcome.error);
          store.getState().setStatus("error");
          await waitDelay(reconnectDelayMs, token);
          break;
        case "closed":
          store.getState().noteReconnect();
          store.getState().setStatus("reconnecting");
          await waitDelay(reconnectDelayMs, token);
          break;
      }
    }
  }

  function start(): void {
    if (running) {
      return;
    }
    running = true;
    stopped = false;
    runToken += 1;
    const token = runToken;
    loopPromise = runLoop(token)
      .catch(() => {})
      .finally(() => {
        if (runToken === token) {
          running = false;
          loopPromise = null;
        }
      });
  }

  async function stop(): Promise<void> {
    stopped = true;
    runToken += 1;
    running = false;
    loopPromise = null;
    if (waitCancel !== null) {
      const cancel = waitCancel;
      waitCancel = null;
      cancel();
    }
    const session = activeSession;
    activeSession = null;
    if (session !== null) {
      if (!session.settled) {
        session.settled = true;
        session.dispose();
        session.resolve({ kind: "stopped" });
      }
      await closeSocketAndWait(session.connection);
    }
  }

  function retry(): void {
    if (waitCancel !== null) {
      const cancel = waitCancel;
      waitCancel = null;
      cancel();
      return;
    }
    if (!running || stopped) {
      running = false;
      loopPromise = null;
      start();
    }
  }

  async function fetchCardResource<T>(
    path: string,
    parse: (input: unknown) => T,
    label: string,
  ): Promise<CardReadOutcome<T>> {
    let configValue: HubConnectionConfig;
    try {
      configValue = await loadConfig();
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, config?.token ?? ""),
      };
    }

    try {
      const response = await host.fetch({
        method: "GET",
        url: buildHttpUrl(configValue, path),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
          Accept: "application/json",
        },
      });
      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }
      let payload: unknown;
      try {
        payload = JSON.parse(response.bodyText);
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            errorMessage(error),
            configValue.token,
          ),
        };
      }
      try {
        const value = parse(payload);
        return { kind: "ok", value };
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            errorMessage(error),
            configValue.token,
          ),
        };
      }
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  async function fetchCardDetail(
    cardId: string,
  ): Promise<CardReadOutcome<CardDetail>> {
    return await fetchCardResource(
      `/api/cards/${encodeURIComponent(cardId)}`,
      parseCardDetail,
      "card detail",
    );
  }

  async function fetchCardRevision(
    cardId: string,
    revisionId: string,
  ): Promise<CardReadOutcome<CardRevision>> {
    return await fetchCardResource(
      `/api/cards/${encodeURIComponent(cardId)}/revisions/${encodeURIComponent(revisionId)}`,
      parseCardRevision,
      "card revision",
    );
  }

  async function fetchCardMessages(
    cardId: string,
  ): Promise<CardReadOutcome<CardMessage[]>> {
    return await fetchCardResource(
      `/api/cards/${encodeURIComponent(cardId)}/messages`,
      parseCardMessages,
      "card messages",
    );
  }

  async function fetchArtifact(
    artifactId: string,
  ): Promise<CardReadOutcome<ArtifactPayload>> {
    let configValue: HubConnectionConfig;
    try {
      configValue = await loadConfig();
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, config?.token ?? ""),
      };
    }

    const path = `/api/artifacts/${encodeURIComponent(artifactId)}`;
    const headers = {
      Authorization: `Bearer ${configValue.token}`,
      Accept: "application/json",
    };
    try {
      const fetchBytes = host.fetchBytes;
      if (fetchBytes !== undefined) {
        const response = await fetchBytes({
          method: "GET",
          url: buildHttpUrl(configValue, path),
          headers,
        });
        if (response.status !== 200) {
          if (response.bodyText !== undefined) {
            return {
              kind: "error",
              error: mapHttpError(response.bodyText, configValue.token),
            };
          }
          return {
            kind: "error",
            error: {
              code: "http_error",
              message: redactSecret(
                "artifact request failed",
                configValue.token,
              ),
              retryable: true,
              generic: true,
            },
          };
        }
        const contentType = response.contentType?.trim() ?? "";
        return {
          kind: "ok",
          value: {
            artifactId,
            contentType:
              contentType.length > 0
                ? contentType
                : "application/octet-stream",
            bytes: response.bodyBytes,
          },
        };
      }

      const response = await host.fetch({
        method: "GET",
        url: buildHttpUrl(configValue, path),
        headers,
      });
      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }
      return {
        kind: "ok",
        value: {
          artifactId,
          contentType: "application/octet-stream",
          bytes: TEXT_ENCODER.encode(response.bodyText),
        },
      };
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  async function postCardCommand<T>(
    command: CardHostCommand,
    cardId: string,
    label: string,
    resultType: string,
    readResult: (content: Record<string, unknown>) => T | null,
  ): Promise<CardReadOutcome<T>> {
    let configValue: HubConnectionConfig;
    try {
      configValue = await loadConfig();
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, config?.token ?? ""),
      };
    }

    const commandId = generateCommandId();
    const requestBody = `${JSON.stringify({ commandId, command })}\n`;

    try {
      const response = await host.fetch({
        method: "POST",
        url: buildHttpUrl(configValue, "/api/commands"),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: requestBody,
      });
      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(response.bodyText);
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            errorMessage(error),
            configValue.token,
          ),
        };
      }
      if (!isObjectRecord(parsed)) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "response is not an object",
            configValue.token,
          ),
        };
      }
      if (parsed["commandId"] !== commandId) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "command response id mismatch",
            configValue.token,
          ),
        };
      }
      const result = parsed["result"];
      if (!isObjectRecord(result)) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "result is not an object",
            configValue.token,
          ),
        };
      }
      if (result["type"] !== resultType) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "result type mismatch",
            configValue.token,
          ),
        };
      }
      const content = result["content"];
      if (!isObjectRecord(content)) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "result content is not an object",
            configValue.token,
          ),
        };
      }
      if (content["cardId"] !== cardId) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "result card id mismatch",
            configValue.token,
          ),
        };
      }
      const value = readResult(content);
      if (value === null) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "result payload is invalid",
            configValue.token,
          ),
        };
      }
      return { kind: "ok", value };
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  async function markCardRead(
    cardId: string,
  ): Promise<CardReadOutcome<{ readAt: string }>> {
    return await postCardCommand(
      { type: "mark_card_read", content: { cardId } },
      cardId,
      "mark_card_read",
      "card_read",
      (content) => {
        const readAt = content["readAt"];
        if (typeof readAt !== "string" || readAt.trim().length === 0) {
          return null;
        }
        return { readAt };
      },
    );
  }

  async function replyToCard(
    cardId: string,
    body: string,
  ): Promise<CardReadOutcome<{ messageId: string }>> {
    return await postCardCommand(
      { type: "reply_to_card", content: { cardId, body } },
      cardId,
      "reply_to_card",
      "card_replied",
      (content) => {
        const messageId = content["messageId"];
        if (typeof messageId !== "string" || messageId.trim().length === 0) {
          return null;
        }
        return { messageId };
      },
    );
  }

  async function fetchActivityEvents(): Promise<
    CardReadOutcome<readonly ActivityEventRecord[]>
  > {
    let configValue: HubConnectionConfig;
    try {
      configValue = await loadConfig();
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, config?.token ?? ""),
      };
    }

    try {
      const response = await host.fetch({
        method: "GET",
        url: buildHttpUrl(configValue, "/api/events"),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
          Accept: "application/json",
        },
      });
      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(response.bodyText);
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            "activity events",
            errorMessage(error),
            configValue.token,
          ),
        };
      }
      const outcome = parseActivityEvents(parsed);
      if (outcome.kind === "resync") {
        triggerResync(outcome.reason);
        return {
          kind: "error",
          error: {
            code: "resync_required",
            message: outcome.reason,
            retryable: true,
            generic: true,
          },
        };
      }
      store.getState().applyActivityEvents(outcome.events);
      return { kind: "ok", value: outcome.events };
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  async function fetchSettingsOverview(): Promise<
    SettingsReadOutcome<SettingsOverview>
  > {
    return await fetchCardResource(
      "/api/settings",
      parseSettingsOverview,
      "settings",
    );
  }

  async function sendSettingsCommand(
    command: SettingsCommand,
  ): Promise<SettingsReadOutcome<SettingsCommandResult>> {
    const validationError = validateSettingsCommand(command as unknown);
    if (validationError !== null) {
      return {
        kind: "error",
        error: {
          code: "invalid_command",
          message: validationError,
          retryable: false,
          generic: false,
        },
      };
    }

    let configValue: HubConnectionConfig;
    try {
      configValue = await loadConfig();
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, config?.token ?? ""),
      };
    }

    const commandId = generateCommandId();
    const requestBody = `${JSON.stringify({ commandId, command })}\n`;

    try {
      const response = await host.fetch({
        method: "POST",
        url: buildHttpUrl(configValue, "/api/commands"),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: requestBody,
      });
      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(response.bodyText);
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            "settings command",
            errorMessage(error),
            configValue.token,
          ),
        };
      }
      if (!isObjectRecord(parsed)) {
        return {
          kind: "error",
          error: invalidResponseError(
            "settings command",
            "response is not an object",
            configValue.token,
          ),
        };
      }
      if (parsed["commandId"] !== commandId) {
        return {
          kind: "error",
          error: invalidResponseError(
            "settings command",
            "command response id mismatch",
            configValue.token,
          ),
        };
      }
      const result = parsed["result"];
      if (!isObjectRecord(result)) {
        return {
          kind: "error",
          error: invalidResponseError(
            "settings command",
            "result is not an object",
            configValue.token,
          ),
        };
      }
      try {
        const validated = parseSettingsCommandResult(command, result);
        return { kind: "ok", value: validated };
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            "settings command",
            errorMessage(error),
            configValue.token,
          ),
        };
      }
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  async function fetchTaskTimeline(
    taskId: string,
  ): Promise<TaskReadOutcome<readonly TaskTimelineEntry[]>> {
    return await fetchCardResource(
      `/api/tasks/${encodeURIComponent(taskId)}/timeline`,
      parseTaskTimeline,
      "task timeline",
    );
  }

  async function fetchDroneTranscript(
    droneId: string,
  ): Promise<TaskReadOutcome<readonly DroneTranscriptEntry[]>> {
    return await fetchCardResource(
      `/api/drones/${encodeURIComponent(droneId)}/transcript`,
      parseDroneTranscript,
      "drone transcript",
    );
  }

  async function postTaskCommand<Entity extends { id: string }, Result>(
    command: TaskCommand,
    expectedType: string,
    entityKey: "task" | "drone",
    expectedId: string,
    label: string,
    parseEntity: (input: unknown) => Entity | null,
    wrap: (entity: Entity) => Result,
  ): Promise<TaskReadOutcome<Result>> {
    let configValue: HubConnectionConfig;
    try {
      configValue = await loadConfig();
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, config?.token ?? ""),
      };
    }

    const commandId = generateCommandId();
    const requestBody = `${JSON.stringify({ commandId, command })}\n`;

    try {
      const response = await host.fetch({
        method: "POST",
        url: buildHttpUrl(configValue, "/api/commands"),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: requestBody,
      });
      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(response.bodyText);
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            errorMessage(error),
            configValue.token,
          ),
        };
      }
      if (!isObjectRecord(parsed)) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "response is not an object",
            configValue.token,
          ),
        };
      }
      if (parsed["commandId"] !== commandId) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "command response id mismatch",
            configValue.token,
          ),
        };
      }
      const result = parsed["result"];
      if (!isObjectRecord(result)) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "result is not an object",
            configValue.token,
          ),
        };
      }
      if (result["type"] !== expectedType) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "result type mismatch",
            configValue.token,
          ),
        };
      }
      const content = result["content"];
      if (!isObjectRecord(content)) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "result content is not an object",
            configValue.token,
          ),
        };
      }
      const entity = parseEntity(content[entityKey]);
      if (entity === null) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            "result payload is invalid",
            configValue.token,
          ),
        };
      }
      if (entity.id !== expectedId) {
        return {
          kind: "error",
          error: invalidResponseError(
            label,
            `result ${entityKey} id mismatch`,
            configValue.token,
          ),
        };
      }
      return { kind: "ok", value: wrap(entity) };
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  async function settleTask(
    command: SettleTaskCommand,
  ): Promise<TaskReadOutcome<SettleTaskResult>> {
    return await postTaskCommand(
      command,
      "task_settled",
      "task",
      command.content.taskId,
      "settle_task",
      parseTaskRecord,
      (task): SettleTaskResult => ({ task }),
    );
  }

  async function steerDrone(
    command: SteerDroneCommand,
  ): Promise<TaskReadOutcome<SteerDroneResult>> {
    return await postTaskCommand(
      command,
      "drone_steered",
      "drone",
      command.content.droneId,
      "steer_drone",
      parseDroneRecord,
      (drone): SteerDroneResult => ({ drone }),
    );
  }

  async function cancelDrone(
    command: CancelDroneCommand,
  ): Promise<TaskReadOutcome<CancelDroneResult>> {
    return await postTaskCommand(
      command,
      "drone_cancelled",
      "drone",
      command.content.droneId,
      "cancel_drone",
      parseDroneRecord,
      (drone): CancelDroneResult => ({ drone }),
    );
  }

  async function sendCommand(
    command: Command,
    commandOptions?: { commandId?: string },
  ): Promise<CommandOutcome> {
    const dispatched = dispatchCommand(command);
    if (dispatched.kind !== "command") {
      return {
        kind: "error",
        error: {
          code: "invalid_command",
          message: dispatched.reason,
          retryable: false,
          generic: false,
        },
      };
    }

    const commandId = commandOptions?.commandId ?? generateCommandId();
    let requestBody: string;
    try {
      requestBody = encodeCommandRequest({
        commandId,
        command: dispatched.command,
      });
    } catch (error) {
      return {
        kind: "error",
        error: {
          code: "invalid_command",
          message: errorMessage(error),
          retryable: false,
          generic: false,
        },
      };
    }

    let configValue: HubConnectionConfig;
    try {
      configValue = await loadConfig();
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, config?.token ?? ""),
      };
    }

    try {
      const response = await host.fetch({
        method: "POST",
        url: buildHttpUrl(configValue, "/api/commands"),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: requestBody,
      });

      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }

      let decoded: CommandResponse;
      try {
        decoded = decodeCommandResponse(response.bodyText);
      } catch (error) {
        return {
          kind: "error",
          error: {
            code: "invalid_response",
            message: redactSecret(
              `invalid command response: ${errorMessage(error)}`,
              configValue.token,
            ),
            retryable: true,
            generic: true,
          },
        };
      }

      if (decoded.commandId !== commandId) {
        return {
          kind: "error",
          error: {
            code: "invalid_response",
            message: "command response id mismatch",
            retryable: true,
            generic: true,
          },
        };
      }

      const resultOutcome = dispatchCommandResult(decoded.result);
      if (resultOutcome.kind !== "result") {
        return {
          kind: "error",
          error: {
            code: "invalid_response",
            message: redactSecret(
              `invalid command result: ${resultOutcome.reason}`,
              configValue.token,
            ),
            retryable: true,
            generic: true,
          },
        };
      }

      return {
        kind: "result",
        commandId,
        result: resultOutcome.result,
      };
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  function subscribeTurnUpdates(
    listener: (update: ComposerStreamUpdate) => void,
  ): () => void {
    turnUpdateListeners.add(listener);
    return () => {
      turnUpdateListeners.delete(listener);
    };
  }

  async function fetchConversationTranscript(
    sessionId: string,
  ): Promise<CardReadOutcome<readonly ConversationItem[]>> {
    let configValue: HubConnectionConfig;
    try {
      configValue = await loadConfig();
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, config?.token ?? ""),
      };
    }

    try {
      const response = await host.fetch({
        method: "GET",
        url: buildHttpUrl(
          configValue,
          `/api/sessions/${encodeURIComponent(sessionId)}/transcript`,
        ),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
          Accept: "application/json",
        },
      });
      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(response.bodyText);
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            "conversation transcript",
            errorMessage(error),
            configValue.token,
          ),
        };
      }

      let outcome: ConversationTranscriptParseOutcome;
      try {
        outcome = parseConversationTranscript(parsed);
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            "conversation transcript",
            errorMessage(error),
            configValue.token,
          ),
        };
      }
      if (outcome.kind !== "ok") {
        return {
          kind: "error",
          error: invalidResponseError(
            "conversation transcript",
            outcome.reason,
            configValue.token,
          ),
        };
      }
      store.getState().applyConversationHistory(outcome.items);
      return { kind: "ok", value: outcome.items };
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  async function sendMessage(
    command: SendMessageCommand,
  ): Promise<CardReadOutcome<SendMessageResult>> {
    const payload = command.payload;
    if (payload.text.trim().length === 0) {
      return {
        kind: "error",
        error: {
          code: "invalid_command",
          message: "message text is empty",
          retryable: false,
          generic: false,
        },
      };
    }

    const requestContent: Record<string, unknown> = { text: payload.text };
    if (payload.projectId !== undefined) {
      requestContent["projectId"] = payload.projectId;
    }
    if (payload.taskId !== undefined) {
      requestContent["taskId"] = payload.taskId;
    }
    if (payload.cardId !== undefined) {
      requestContent["cardId"] = payload.cardId;
    }
    const commandId = generateCommandId();
    const requestBody = `${JSON.stringify({
      commandId,
      command: { type: "send_message", content: requestContent },
    })}\n`;

    let configValue: HubConnectionConfig;
    try {
      configValue = await loadConfig();
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, config?.token ?? ""),
      };
    }

    try {
      const response = await host.fetch({
        method: "POST",
        url: buildHttpUrl(configValue, "/api/commands"),
        headers: {
          Authorization: `Bearer ${configValue.token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: requestBody,
      });
      if (response.status !== 200) {
        return {
          kind: "error",
          error: mapHttpError(response.bodyText, configValue.token),
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(response.bodyText);
      } catch (error) {
        return {
          kind: "error",
          error: invalidResponseError(
            "send_message",
            errorMessage(error),
            configValue.token,
          ),
        };
      }
      if (!isObjectRecord(parsed)) {
        return {
          kind: "error",
          error: invalidResponseError(
            "send_message",
            "response is not an object",
            configValue.token,
          ),
        };
      }
      if (parsed["commandId"] !== commandId) {
        return {
          kind: "error",
          error: invalidResponseError(
            "send_message",
            "command response id mismatch",
            configValue.token,
          ),
        };
      }
      const result = parsed["result"];
      if (!isObjectRecord(result)) {
        return {
          kind: "error",
          error: invalidResponseError(
            "send_message",
            "result is not an object",
            configValue.token,
          ),
        };
      }
      if (result["type"] !== "message_sent") {
        return {
          kind: "error",
          error: invalidResponseError(
            "send_message",
            "result type mismatch",
            configValue.token,
          ),
        };
      }
      const responseContent = result["content"];
      if (!isObjectRecord(responseContent)) {
        return {
          kind: "error",
          error: invalidResponseError(
            "send_message",
            "result content is not an object",
            configValue.token,
          ),
        };
      }

      const pickCreatedAt = (): string | undefined => {
        const candidates: readonly unknown[] = [
          responseContent["createdAt"],
          responseContent["created_at"],
          parsed["createdAt"],
          parsed["created_at"],
        ];
        for (const candidate of candidates) {
          if (typeof candidate === "string" && candidate.length > 0) {
            return candidate;
          }
        }
        return undefined;
      };

      let entryValue: unknown;
      for (const key of ["entry", "userMessage", "user_message"]) {
        const candidate = responseContent[key];
        if (candidate !== undefined && candidate !== null) {
          entryValue = candidate;
          break;
        }
      }

      let createdAt: string | undefined = pickCreatedAt();
      if (isObjectRecord(entryValue)) {
        for (const key of ["createdAt", "created_at"]) {
          const candidate = entryValue[key];
          if (typeof candidate === "string" && candidate.length > 0) {
            createdAt = candidate;
            break;
          }
        }
      }

      if (entryValue !== undefined) {
        let entryOutcome: ConversationStreamParseOutcome | null = null;
        try {
          entryOutcome = parseConversationStreamEvent(entryValue);
        } catch {
          entryOutcome = null;
        }
        if (entryOutcome !== null && entryOutcome.kind === "ok") {
          let messageItem: { id: string; text: string } | null = null;
          for (const update of entryOutcome.updates) {
            if (
              update.kind === "item" &&
              update.item.kind === "message" &&
              update.item.speaker === "citizen"
            ) {
              messageItem = update.item;
              break;
            }
          }
          if (messageItem !== null) {
            return {
              kind: "ok",
              value: {
                messageId: messageItem.id,
                text: messageItem.text,
                ...(createdAt !== undefined ? { createdAt } : {}),
              },
            };
          }
        }
      }

      const messageId =
        responseContent["messageId"] ?? responseContent["message_id"];
      if (typeof messageId === "string" && messageId.trim().length > 0) {
        const responseText = responseContent["text"];
        const text =
          typeof responseText === "string" && responseText.trim().length > 0
            ? responseText
            : payload.text;
        return {
          kind: "ok",
          value: {
            messageId,
            text,
            ...(createdAt !== undefined ? { createdAt } : {}),
          },
        };
      }

      return {
        kind: "error",
        error: invalidResponseError(
          "send_message",
          "result payload is invalid",
          configValue.token,
        ),
      };
    } catch (error) {
      return {
        kind: "error",
        error: mapException(error, configValue.token),
      };
    }
  }

  return {
    start,
    stop,
    retry,
    sendCommand,
    fetchCardDetail,
    fetchCardRevision,
    fetchCardMessages,
    fetchArtifact,
    markCardRead,
    replyToCard,
    fetchTaskTimeline,
    fetchDroneTranscript,
    settleTask,
    steerDrone,
    cancelDrone,
    fetchActivityEvents,
    subscribeTurnUpdates,
    fetchConversationTranscript,
    setConversationSession,
    sendMessage,
    fetchSettingsOverview,
    sendSettingsCommand,
  };
}
