import type {
  HubHost,
  HubHttpRequest,
  HubHttpResponse,
  HubWebSocketCloseInfo,
  HubWebSocketConnection,
  HubWebSocketRequest,
} from "../transport/hubHost";
import {
  MOCK_HUB_IDS,
  createMockHubData,
  type MockHubData,
  type MockJsonRecord,
} from "./mockHubData";

export interface MockHubHostOptions {
  now?: () => Date;
  replyDelayMs?: number;
  idleDelayMs?: number;
}

const MOCK_BASE_URL = "http://127.0.0.1:1";
const MOCK_TOKEN = "local-dev-mock-token";

interface MockSubscription {
  sessionId: string;
  seq: number;
}

interface MockSocket {
  messageListeners: Set<(data: string) => void>;
  closeListeners: Set<(info: HubWebSocketCloseInfo) => void>;
  subscriptions: Map<string, MockSubscription>;
  welcomeSent: boolean;
  closed: boolean;
}

function isPlainObject(value: unknown): value is MockJsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonResponse(status: number, payload: unknown): HubHttpResponse {
  return { status, bodyText: JSON.stringify(payload) ?? "null" };
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  retryable = false,
): HubHttpResponse {
  return jsonResponse(status, {
    error: { code, message, retryable },
  });
}

function replyForMessage(text: string): string {
  const normalized = text.toLowerCase();
  if (normalized.includes("harbor")) {
    return "HARBOR-1 is waiting on the hold, and HARBOR-2 is blocked by CORE-1. I will keep both visible in Tasks until they are settled.";
  }
  if (normalized.includes("release")) {
    return "The v0.4 release checklist is complete: drift checks, strict TypeScript, Bun tests, and the browser suite all pass.";
  }
  if (normalized.includes("card")) {
    return "Card Find matches the rendered Card body without reaching into frame internals. I will call out any scope limits in the find bar.";
  }
  return "Got it. I will fold that into the current plan and report back here when it is ready.";
}

function timelineForTask(
  data: MockHubData,
  taskId: string,
): MockJsonRecord[] {
  const task = data.tasks.find((entry) => entry.id === taskId);
  if (task === undefined) {
    return [];
  }
  const entries: MockJsonRecord[] = [];
  for (const event of data.activityEvents) {
    const refs = isPlainObject(event.refs) ? event.refs : {};
    if (refs.taskId !== taskId) {
      continue;
    }
    const payload = isPlainObject(event.payload) ? event.payload : {};
    const actor = isPlainObject(event.actor) ? event.actor : {};
    entries.push({
      id: `mock-timeline-${taskId}-${String(event.seq)}`,
      seq: event.seq,
      taskId,
      type: event.type,
      actorKind: typeof actor.kind === "string" ? actor.kind : "host",
      createdAt: event.createdAt,
      summary: typeof payload.summary === "string" ? payload.summary : null,
      droneId: typeof refs.droneId === "string" ? refs.droneId : null,
      outcome: typeof payload.outcome === "string" ? payload.outcome : null,
      fromStatus:
        typeof payload.fromStatus === "string" ? payload.fromStatus : null,
      toStatus: typeof payload.toStatus === "string" ? payload.toStatus : null,
    });
  }
  if (!entries.some((entry) => entry.type === "task_created")) {
    entries.push({
      id: `mock-timeline-${taskId}-created`,
      seq: 0,
      taskId,
      type: "task_created",
      actorKind: "mind",
      createdAt: task.createdAt,
      summary: null,
      droneId: null,
      outcome: null,
      fromStatus: null,
      toStatus: null,
    });
  }
  entries.sort((left, right) => {
    const bySeq = Number(left.seq) - Number(right.seq);
    if (bySeq !== 0) {
      return bySeq;
    }
    return String(left.id).localeCompare(String(right.id));
  });
  return entries;
}

export function createMockHubHost(
  options: MockHubHostOptions = {},
): HubHost {
  const data = createMockHubData({ now: options.now?.() ?? new Date() });
  const replyDelayMs = options.replyDelayMs ?? 900;
  const idleDelayMs = options.idleDelayMs ?? 250;
  const sockets = new Set<MockSocket>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let nextGeneratedId = 0x600;

  function nowIso(): string {
    return (options.now?.() ?? new Date()).toISOString();
  }

  function nextEntityId(): string {
    const value = nextGeneratedId;
    nextGeneratedId += 1;
    return `0190d8f0-0000-7000-8000-${value.toString(16).padStart(12, "0")}`;
  }

  function schedule(delayMs: number, action: () => void): void {
    const timer = setTimeout(() => {
      timers.delete(timer);
      action();
    }, Math.max(0, delayMs));
    timers.add(timer);
  }

  function emitFrame(socket: MockSocket, frame: unknown): void {
    if (socket.closed) {
      return;
    }
    const text = JSON.stringify(frame) ?? "null";
    for (const listener of [...socket.messageListeners]) {
      try {
        listener(text);
      } catch {
        // Listener failures must not break the mock transport.
      }
    }
  }

  function broadcastStream(
    sessionId: string,
    payload: MockJsonRecord,
  ): void {
    for (const socket of sockets) {
      if (!socket.welcomeSent || socket.closed) {
        continue;
      }
      for (const [streamId, subscription] of socket.subscriptions) {
        if (subscription.sessionId !== sessionId) {
          continue;
        }
        subscription.seq += 1;
        emitFrame(socket, {
          kind: "stream",
          streamId,
          streamSeq: subscription.seq,
          payload,
        });
      }
    }
  }

  function emitDurableEvent(eventFields: MockJsonRecord): void {
    const seq = Number(data.snapshot.seq ?? 0) + 1;
    data.snapshot.seq = seq;
    const event = { seq, ...eventFields };
    for (const socket of sockets) {
      if (!socket.welcomeSent || socket.closed) {
        continue;
      }
      emitFrame(socket, { kind: "event", event });
    }
  }

  function handleClientMessage(socket: MockSocket, raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (!isPlainObject(parsed)) {
      return;
    }
    if (parsed.kind === "hello") {
      socket.welcomeSent = true;
      emitFrame(socket, {
        kind: "welcome",
        protocolVersion:
          typeof data.snapshot.protocolVersion === "string"
            ? data.snapshot.protocolVersion
            : "1.0.0",
        recordId:
          typeof data.snapshot.recordId === "string"
            ? data.snapshot.recordId
            : MOCK_HUB_IDS.record,
        seq: Number(data.snapshot.seq ?? 0),
      });
      return;
    }
    if (parsed.kind === "subscribe_stream") {
      const streamId =
        typeof parsed.streamId === "string" ? parsed.streamId : null;
      const topic = isPlainObject(parsed.topic) ? parsed.topic : null;
      const sessionId =
        topic !== null && typeof topic.sessionId === "string"
          ? topic.sessionId
          : null;
      if (streamId !== null && sessionId !== null) {
        socket.subscriptions.set(streamId, { sessionId, seq: 0 });
      }
      return;
    }
    if (parsed.kind === "unsubscribe_stream") {
      if (typeof parsed.streamId === "string") {
        socket.subscriptions.delete(parsed.streamId);
      }
    }
  }

  function scheduleConversationReply(text: string): void {
    const sessionId = MOCK_HUB_IDS.sessionMind;
    const replyText = replyForMessage(text);
    const replyMessageId = nextEntityId();
    const replyEntryId = nextEntityId();
    const assistantCreatedAt = new Date(
      (options.now?.() ?? new Date()).getTime() + replyDelayMs,
    ).toISOString();

    schedule(0, () => {
      broadcastStream(sessionId, {
        type: "session_status",
        content: { state: "busy" },
      });
    });
    schedule(replyDelayMs, () => {
      data.transcript.push({
        id: replyEntryId,
        type: "assistant_message",
        content: { messageId: replyMessageId, text: replyText },
        createdAt: assistantCreatedAt,
      });
      broadcastStream(sessionId, {
        type: "assistant_message",
        content: { messageId: replyMessageId, text: replyText },
        createdAt: assistantCreatedAt,
      });
    });
    schedule(replyDelayMs + idleDelayMs, () => {
      broadcastStream(sessionId, {
        type: "session_status",
        content: { state: "idle" },
      });
    });
  }

  function handleCommand(bodyText: string): HubHttpResponse {
    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      return errorResponse(400, "invalid_command", "invalid command body");
    }
    if (
      !isPlainObject(parsed) ||
      typeof parsed.commandId !== "string" ||
      !isPlainObject(parsed.command)
    ) {
      return errorResponse(400, "invalid_command", "invalid command request");
    }
    const commandId = parsed.commandId;
    const command = parsed.command;
    const commandType =
      typeof command.type === "string" ? command.type : "";
    const content = isPlainObject(command.content) ? command.content : {};

    const result = (
      type: string,
      resultContent: MockJsonRecord,
    ): HubHttpResponse =>
      jsonResponse(200, {
        commandId,
        result: { type, content: resultContent },
      });

    switch (commandType) {
      case "answer_card": {
        const cardId =
          typeof content.cardId === "string" ? content.cardId : "";
        const card = data.cards.find((entry) => entry.id === cardId);
        if (card === undefined) {
          return errorResponse(404, "not_found", "card not found");
        }
        if (card.status !== "open") {
          return errorResponse(409, "conflict", "card is not open");
        }
        const actionId =
          typeof content.actionId === "string" ? content.actionId : "";
        const actions = Array.isArray(card.actions) ? card.actions : [];
        if (
          actionId.length === 0 ||
          !actions.some(
            (action) => isPlainObject(action) && action.id === actionId,
          )
        ) {
          return errorResponse(400, "invalid_command", "unknown card action");
        }
        const resolutionId = nextEntityId();
        const createdAt = nowIso();
        card.status = "answered";
        card.answeredAt = createdAt;
        card.readAt =
          typeof card.readAt === "string" && card.readAt.length > 0
            ? card.readAt
            : createdAt;
        card.updatedAt = createdAt;
        emitDurableEvent({
          type: "card_answered",
          actor: { kind: "host" },
          createdAt,
          refs: {
            projectId: card.projectId ?? null,
            taskId: card.taskId ?? null,
            droneId: card.droneId ?? null,
            cardId,
            sessionId: card.sessionId ?? null,
          },
          payload: {
            cardId,
            revisionId: card.currentRevisionId,
            actionId,
            resolutionId,
            status: "answered",
          },
        });
        return result("card_answered", { cardId, resolutionId });
      }
      case "withdraw_card": {
        const cardId =
          typeof content.cardId === "string" ? content.cardId : "";
        const card = data.cards.find((entry) => entry.id === cardId);
        if (card === undefined) {
          return errorResponse(404, "not_found", "card not found");
        }
        if (card.status !== "open") {
          return errorResponse(409, "conflict", "card is not open");
        }
        const createdAt = nowIso();
        card.status = "withdrawn";
        card.withdrawnAt = createdAt;
        card.updatedAt = createdAt;
        emitDurableEvent({
          type: "card_withdrawn",
          actor: { kind: "host" },
          createdAt,
          refs: {
            projectId: card.projectId ?? null,
            taskId: card.taskId ?? null,
            droneId: card.droneId ?? null,
            cardId,
            sessionId: card.sessionId ?? null,
          },
          payload: {
            cardId,
            revisionId: card.currentRevisionId,
            title: card.title,
            status: "withdrawn",
          },
        });
        return result("card_withdrawn", { cardId });
      }
      case "mark_card_read": {
        const cardId =
          typeof content.cardId === "string" ? content.cardId : "";
        const card = data.cards.find((entry) => entry.id === cardId);
        if (card === undefined) {
          return errorResponse(404, "not_found", "card not found");
        }
        const readAt =
          typeof card.readAt === "string" && card.readAt.length > 0
            ? card.readAt
            : nowIso();
        card.readAt = readAt;
        return result("card_read", { cardId, readAt });
      }
      case "reply_to_card": {
        const cardId =
          typeof content.cardId === "string" ? content.cardId : "";
        const card = data.cards.find((entry) => entry.id === cardId);
        if (card === undefined) {
          return errorResponse(404, "not_found", "card not found");
        }
        const body = typeof content.body === "string" ? content.body : "";
        if (body.trim().length === 0) {
          return errorResponse(400, "invalid_command", "reply body is empty");
        }
        const messageId = nextEntityId();
        const messages = data.cardMessages.get(cardId) ?? [];
        messages.push({
          id: messageId,
          cardId,
          author: "citizen",
          body,
          createdAt: nowIso(),
        });
        data.cardMessages.set(cardId, messages);
        return result("card_replied", { cardId, messageId });
      }
      case "set_hub_name": {
        const hubName =
          typeof content.hubName === "string" ? content.hubName.trim() : "";
        if (hubName.length === 0) {
          return errorResponse(400, "invalid_command", "hub name is empty");
        }
        data.snapshot.hubName = hubName;
        return result("hub_name_set", { hubName });
      }
      case "send_message": {
        const text = typeof content.text === "string" ? content.text : "";
        if (text.trim().length === 0) {
          return errorResponse(400, "invalid_command", "message text is empty");
        }
        const messageId = nextEntityId();
        const entryId = nextEntityId();
        const createdAt = nowIso();
        data.transcript.push({
          id: entryId,
          type: "user_message",
          content: { messageId, text },
          createdAt,
        });
        scheduleConversationReply(text);
        return result("message_sent", { messageId, text, createdAt });
      }
      case "settle_task": {
        const taskId =
          typeof content.taskId === "string" ? content.taskId : "";
        const task = data.tasks.find((entry) => entry.id === taskId);
        if (task === undefined) {
          return errorResponse(404, "not_found", "task not found");
        }
        const rawOutcome = content.outcome;
        const outcome =
          rawOutcome === "done" || rawOutcome === "dropped"
            ? rawOutcome
            : "done";
        const createdAt = nowIso();
        task.status = outcome;
        task.outcome = outcome;
        task.summary =
          typeof content.summary === "string" ? content.summary : null;
        task.updatedAt = createdAt;
        task.settledAt = createdAt;
        return result("task_settled", { task });
      }
      case "steer_drone": {
        const droneId =
          typeof content.droneId === "string" ? content.droneId : "";
        const drone = data.drones.find((entry) => entry.id === droneId);
        if (drone === undefined) {
          return errorResponse(404, "not_found", "drone not found");
        }
        const message =
          typeof content.message === "string" ? content.message : "";
        const createdAt = nowIso();
        const transcript = data.droneTranscripts.get(droneId) ?? [];
        transcript.push({
          id: nextEntityId(),
          role: "user",
          text: message,
          createdAt,
        });
        data.droneTranscripts.set(droneId, transcript);
        drone.updatedAt = createdAt;
        return result("drone_steered", { drone });
      }
      case "cancel_drone": {
        const droneId =
          typeof content.droneId === "string" ? content.droneId : "";
        const drone = data.drones.find((entry) => entry.id === droneId);
        if (drone === undefined) {
          return errorResponse(404, "not_found", "drone not found");
        }
        const createdAt = nowIso();
        drone.status = "cancelled";
        drone.updatedAt = createdAt;
        const transcript = data.droneTranscripts.get(droneId) ?? [];
        transcript.push({
          id: nextEntityId(),
          role: "system",
          text: "Drone cancelled by citizen.",
          createdAt,
        });
        data.droneTranscripts.set(droneId, transcript);
        return result("drone_cancelled", { drone });
      }
      case "set_model_role": {
        const role = typeof content.role === "string" ? content.role : "";
        const provider =
          typeof content.provider === "string" ? content.provider : "";
        const rawModelId =
          content.modelId !== undefined ? content.modelId : content.model_id;
        const modelId = typeof rawModelId === "string" ? rawModelId : "";
        const rawThinking =
          content.thinkingLevel !== undefined
            ? content.thinkingLevel
            : content.thinking_level;
        const thinkingLevel =
          typeof rawThinking === "string" ? rawThinking : null;
        if (role.length === 0 || provider.length === 0 || modelId.length === 0) {
          return errorResponse(
            400,
            "invalid_command",
            "model role assignment is incomplete",
          );
        }
        const assignment = { role, provider, modelId, thinkingLevel };
        const roles = Array.isArray(data.settings.modelRoles)
          ? data.settings.modelRoles
          : [];
        const existing = roles.find(
          (entry) => isPlainObject(entry) && entry.role === role,
        );
        if (isPlainObject(existing)) {
          existing.provider = provider;
          existing.modelId = modelId;
          existing.thinkingLevel = thinkingLevel;
        } else {
          roles.push(assignment);
        }
        data.settings.modelRoles = roles;
        return result("model_role_set", assignment);
      }
      case "provider_sign_in": {
        const provider =
          typeof content.provider === "string" ? content.provider : "";
        const providers = Array.isArray(data.settings.providers)
          ? data.settings.providers
          : [];
        const row = providers.find(
          (entry) => isPlainObject(entry) && entry.provider === provider,
        );
        if (isPlainObject(row)) {
          row.configured = true;
          row.verification = "verified";
        }
        return result("provider_sign_in_started", {
          provider,
          verification: "verified",
          authUrl: null,
        });
      }
      case "start_device_pairing": {
        const expiresAt = new Date(
          (options.now?.() ?? new Date()).getTime() + 5 * 60_000,
        ).toISOString();
        const link = `tessik://pair?pairingId=${encodeURIComponent(
          MOCK_HUB_IDS.pairingId,
        )}`;
        return result("device_pairing_started", { link, expiresAt });
      }
      case "respond_device_pairing": {
        const pairingId =
          typeof content.pairingId === "string" ? content.pairingId : "";
        const approved = content.approve === true;
        return result("device_pairing_resolved", { pairingId, approved });
      }
      case "revoke_device": {
        const deviceId =
          typeof content.deviceId === "string" ? content.deviceId : "";
        const device = data.devices.find((entry) => entry.id === deviceId);
        if (device === undefined) {
          return errorResponse(404, "not_found", "device not found");
        }
        device.status = "revoked";
        device.revokedAt = nowIso();
        return result("device_revoked", { deviceId });
      }
      case "update_project": {
        const projectId =
          typeof content.projectId === "string" ? content.projectId : "";
        const project = data.projects.find((entry) => entry.id === projectId);
        if (project === undefined) {
          return errorResponse(404, "not_found", "project not found");
        }
        if (typeof content.name === "string" && content.name.trim().length > 0) {
          project.name = content.name.trim();
        }
        if (
          content.autonomy === "ask" ||
          content.autonomy === "local-merge" ||
          content.autonomy === "open-pr"
        ) {
          project.autonomy = content.autonomy;
        }
        return result("project_updated", { project });
      }
      case "erase_all_data":
        return result("data_erased", {});
      default:
        return errorResponse(
          400,
          "invalid_command",
          `unsupported command type: ${commandType}`,
        );
    }
  }

  function handleHttp(request: HubHttpRequest): HubHttpResponse {
    let path = "";
    let segments: string[] = [];
    try {
      const parsed = new URL(request.url);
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
      return errorResponse(400, "invalid_command", "invalid request URL");
    }

    if (request.method === "POST") {
      if (path === "/api/commands") {
        return handleCommand(request.body ?? "");
      }
      return errorResponse(404, "not_found", "not found");
    }
    if (request.method !== "GET") {
      return errorResponse(404, "not_found", "not found");
    }

    if (path === "/api/snapshot") {
      return jsonResponse(200, data.snapshot);
    }
    if (path === "/api/events") {
      return jsonResponse(200, { events: data.activityEvents });
    }
    if (path === "/api/settings") {
      return jsonResponse(200, data.settings);
    }

    if (segments.length >= 3 && segments[0] === "api") {
      const collection = segments[1];
      const firstId = segments[2] ?? "";

      if (collection === "cards") {
        const card = data.cards.find((entry) => entry.id === firstId);
        if (card === undefined) {
          return errorResponse(404, "not_found", "card not found");
        }
        if (segments.length === 3) {
          return jsonResponse(200, {
            ...card,
            evidence: data.cardEvidence.get(firstId) ?? null,
          });
        }
        if (segments.length === 4 && segments[3] === "messages") {
          return jsonResponse(200, {
            messages: data.cardMessages.get(firstId) ?? [],
          });
        }
        if (segments.length === 5 && segments[3] === "revisions") {
          const revisionId = segments[4] ?? "";
          const found = data.cardRevisions.get(`${firstId}:${revisionId}`);
          if (found === undefined) {
            return errorResponse(404, "not_found", "card revision not found");
          }
          return jsonResponse(200, found);
        }
      }

      if (
        collection === "sessions" &&
        segments.length === 4 &&
        segments[3] === "transcript"
      ) {
        return jsonResponse(200, {
          entries:
            firstId === MOCK_HUB_IDS.sessionMind ? data.transcript : [],
        });
      }

      if (
        collection === "tasks" &&
        segments.length === 4 &&
        segments[3] === "timeline"
      ) {
        return jsonResponse(200, timelineForTask(data, firstId));
      }

      if (
        collection === "drones" &&
        segments.length === 4 &&
        segments[3] === "transcript"
      ) {
        return jsonResponse(200, data.droneTranscripts.get(firstId) ?? []);
      }
    }

    return errorResponse(404, "not_found", "not found");
  }

  return {
    async readHubConfig(): Promise<unknown> {
      return { baseUrl: MOCK_BASE_URL, token: MOCK_TOKEN };
    },

    async fetch(request: HubHttpRequest): Promise<HubHttpResponse> {
      return handleHttp(request);
    },

    async connectWebSocket(
      _request: HubWebSocketRequest,
    ): Promise<HubWebSocketConnection> {
      const socket: MockSocket = {
        messageListeners: new Set(),
        closeListeners: new Set(),
        subscriptions: new Map(),
        welcomeSent: false,
        closed: false,
      };
      sockets.add(socket);
      return {
        send(data: string): void {
          handleClientMessage(socket, data);
        },
        close(): void {
          if (socket.closed) {
            return;
          }
          socket.closed = true;
          sockets.delete(socket);
          socket.subscriptions.clear();
        },
        onMessage(listener: (data: string | Uint8Array) => void): () => void {
          socket.messageListeners.add(listener);
          return () => {
            socket.messageListeners.delete(listener);
          };
        },
        onClose(
          listener: (info: HubWebSocketCloseInfo) => void,
        ): () => void {
          socket.closeListeners.add(listener);
          return () => {
            socket.closeListeners.delete(listener);
          };
        },
      };
    },
  };
}
