import { describe, expect, test } from "bun:test";

import {
  CardAuthor,
  CardStatus,
  ClientFrameKind,
  decodeHelloFrame,
  type CardSnapshot,
  type Command,
  type Snapshot,
} from "../contract/generated";
import type { CardMessage } from "../cards/cardWire";
import type {
  CancelDroneCommand,
  DroneRecord,
  DroneTranscriptEntry,
  ProjectRecord,
  SettleTaskCommand,
  SteerDroneCommand,
  TaskRecord,
  TaskTimelineEntry,
} from "../tasks/taskWire";
import {
  createViewStore,
  selectActivityEvents,
  selectDroneRecords,
  selectShellProjects,
  selectTaskRecords,
} from "../view/viewStore";
import type { ViewErrorInfo, ViewStore } from "../view/viewStore";
import type {
  HubHost,
  HubHttpBytesResponse,
  HubHttpRequest,
  HubHttpResponse,
  HubWebSocketCloseInfo,
  HubWebSocketConnection,
  HubWebSocketRequest,
} from "./hubHost";
import { createHubTransport, generateCommandId } from "./hubTransport";

const SECRET = "super-secret-hub-token-123";
const BASE_URL = "http://127.0.0.1:8787";
const RECORD_A = "0190d8f0-0000-7000-8000-000000000000";
const RECORD_B = "0190d8f0-0000-7000-8000-000000000001";
const PROTOCOL = "1.0.0";

class FakeSocket implements HubWebSocketConnection {
  readonly sent: string[] = [];
  closeCalls = 0;
  private readonly messageListeners = new Set<
    (data: string | Uint8Array) => void
  >();
  private readonly closeListeners = new Set<
    (info: HubWebSocketCloseInfo) => void
  >();

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closeCalls += 1;
  }

  onMessage(listener: (data: string | Uint8Array) => void): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  onClose(listener: (info: HubWebSocketCloseInfo) => void): () => void {
    this.closeListeners.add(listener);
    return () => {
      this.closeListeners.delete(listener);
    };
  }

  emitMessage(data: string | Uint8Array): void {
    for (const listener of [...this.messageListeners]) {
      listener(data);
    }
  }

  emitFrame(frame: unknown): void {
    this.emitMessage(JSON.stringify(frame));
  }

  emitClose(info: HubWebSocketCloseInfo): void {
    for (const listener of [...this.closeListeners]) {
      listener(info);
    }
  }
}

class FakeHost implements HubHost {
  config: unknown = { baseUrl: `${BASE_URL}/`, token: SECRET };
  configReads = 0;
  readError: unknown = null;
  requests: HubHttpRequest[] = [];
  wsRequests: HubWebSocketRequest[] = [];
  sockets: FakeSocket[] = [];
  snapshotFetchCount = 0;
  snapshotHandler:
    | ((index: number) => HubHttpResponse | Promise<HubHttpResponse>)
    | null = null;
  commandHandler:
    | ((request: HubHttpRequest) => HubHttpResponse | Promise<HubHttpResponse>)
    | null = null;
  cardHandler:
    | ((request: HubHttpRequest) => HubHttpResponse | Promise<HubHttpResponse>)
    | null = null;
  eventsHandler:
    | ((request: HubHttpRequest) => HubHttpResponse | Promise<HubHttpResponse>)
    | null = null;
  bytesRequests: HubHttpRequest[] = [];
  fetchBytes?: (
    request: HubHttpRequest,
  ) => Promise<HubHttpBytesResponse>;
  private readonly snapshotBodies: string[];

  constructor(snapshots: Snapshot[] = [makeSnapshot()]) {
    this.snapshotBodies = snapshots.map((snapshot) =>
      JSON.stringify(snapshot),
    );
  }

  async readHubConfig(): Promise<unknown> {
    this.configReads += 1;
    if (this.readError !== null) {
      throw this.readError;
    }
    return this.config;
  }

  async fetch(request: HubHttpRequest): Promise<HubHttpResponse> {
    this.requests.push(request);
    if (request.url === `${BASE_URL}/api/snapshot`) {
      const index = this.snapshotFetchCount;
      this.snapshotFetchCount += 1;
      if (this.snapshotHandler !== null) {
        return await this.snapshotHandler(index);
      }
      const body =
        this.snapshotBodies[
          Math.min(index, this.snapshotBodies.length - 1)
        ] ?? "{}";
      return { status: 200, bodyText: body };
    }
    if (request.url === `${BASE_URL}/api/commands`) {
      if (this.commandHandler !== null) {
        return await this.commandHandler(request);
      }
      return { status: 500, bodyText: "{}" };
    }
    if (request.url === `${BASE_URL}/api/events`) {
      if (this.eventsHandler !== null) {
        return await this.eventsHandler(request);
      }
      return { status: 404, bodyText: "{}" };
    }
    if (this.cardHandler !== null) {
      return await this.cardHandler(request);
    }
    return { status: 404, bodyText: "{}" };
  }

  async connectWebSocket(
    request: HubWebSocketRequest,
  ): Promise<HubWebSocketConnection> {
    this.wsRequests.push(request);
    const socket = new FakeSocket();
    this.sockets.push(socket);
    return socket;
  }
}

function makeSnapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    protocolVersion: PROTOCOL,
    recordId: RECORD_A,
    seq: 0,
    hubName: "Tessik",
    projects: [],
    tasks: [],
    drones: [],
    sessions: [],
    cards: [],
    settings: {},
    devices: [],
    standingDirections: [],
    ...overrides,
  };
}

function welcomeFrame(
  recordId: string = RECORD_A,
  seq: number = 0,
  protocolVersion: string = PROTOCOL,
) {
  return {
    kind: "welcome",
    protocolVersion,
    recordId,
    seq,
  };
}

function hubNameEventFrame(seq: number, hubName: string) {
  return {
    kind: "event",
    event: {
      seq,
      type: "hub_name_set",
      actor: { kind: "host" },
      createdAt: "2026-12-16T16:50:20.617Z",
      refs: {
        cardId: null,
        droneId: null,
        projectId: null,
        sessionId: null,
        taskId: null,
      },
      payload: { hubName },
    },
  };
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 1500,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("timed out waiting for condition");
    }
    await Bun.sleep(5);
  }
}

async function waitForSocket(
  host: FakeHost,
  index: number,
): Promise<FakeSocket> {
  await waitFor(
    () =>
      host.sockets.length > index &&
      (host.sockets[index]?.sent.length ?? 0) > 0,
  );
  const socket = host.sockets[index];
  if (socket === undefined) {
    throw new Error(`socket ${index} was not created`);
  }
  return socket;
}

function helloOf(socket: FakeSocket) {
  const raw = socket.sent[0];
  if (raw === undefined) {
    throw new Error("hello was not sent");
  }
  return decodeHelloFrame(raw);
}

async function waitForLive(store: ViewStore): Promise<void> {
  await waitFor(() => store.getState().status === "live");
}

describe("generateCommandId", () => {
  test("encodes a 48-bit timestamp, version 7, and variant 10 bits", () => {
    expect(generateCommandId(0x0123456789ab, new Uint8Array(10))).toBe(
      "01234567-89ab-7000-8000-000000000000",
    );
    expect(
      generateCommandId(0, Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])),
    ).toBe("00000000-0000-7102-8304-05060708090a");
  });

  test("generates lowercase UUIDv7 values and validates random byte length", () => {
    const id = generateCommandId();
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(() => generateCommandId(0, new Uint8Array(9))).toThrow();
  });
});

describe("hub transport connection lifecycle", () => {
  test("loads the snapshot with auth, opens /ws with auth, sends hello, and becomes live on welcome", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);

      expect(host.configReads).toBe(1);
      expect(host.snapshotFetchCount).toBe(1);
      const snapshotRequest = host.requests[0];
      expect(snapshotRequest?.method).toBe("GET");
      expect(snapshotRequest?.url).toBe(`${BASE_URL}/api/snapshot`);
      expect(snapshotRequest?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
      });
      expect(snapshotRequest?.url).not.toContain(SECRET);

      expect(host.wsRequests).toHaveLength(1);
      expect(host.wsRequests[0]?.url).toBe("ws://127.0.0.1:8787/ws");
      expect(host.wsRequests[0]?.url).not.toContain(SECRET);
      expect(host.wsRequests[0]?.url).not.toContain("?");
      expect(host.wsRequests[0]?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
      });

      const hello = helloOf(socket);
      expect(hello.kind).toBe(ClientFrameKind.Hello);
      expect(hello.protocolVersion).toBe(PROTOCOL);
      expect(hello.recordId).toBe(RECORD_A);
      expect(hello.afterSeq).toBe(0);

      expect(store.getState().recordId).toBe(RECORD_A);
      expect(store.getState().snapshot?.hubName).toBe("Tessik");
      expect(store.getState().status).toBe("connecting");

      socket.emitFrame(welcomeFrame());
      await waitForLive(store);
      expect(store.getState().status).toBe("live");
      expect(store.getState().error).toBeNull();
    } finally {
      await transport.stop();
    }
  });

  test("applies live hub_name_set events and ignores duplicate seq values", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitFrame(hubNameEventFrame(1, "Studio"));
      await waitFor(
        () => store.getState().hubName === "Studio" && store.getState().seq === 1,
      );

      socket.emitFrame(hubNameEventFrame(1, "Duplicate"));
      await Bun.sleep(20);
      expect(store.getState().hubName).toBe("Studio");
      expect(store.getState().seq).toBe(1);
      expect(store.getState().resyncCount).toBe(0);
      expect(host.snapshotFetchCount).toBe(1);
      expect(host.sockets).toHaveLength(1);
    } finally {
      await transport.stop();
    }
  });

  test("reconnects after an unexpected close without refetching snapshot and replays from the last applied seq", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const first = await waitForSocket(host, 0);
      first.emitFrame(welcomeFrame());
      await waitForLive(store);

      first.emitFrame(hubNameEventFrame(1, "Studio"));
      await waitFor(() => store.getState().seq === 1 && store.getState().hubName === "Studio");

      first.emitClose({ code: 1006, reason: "dropped", clean: false });
      const second = await waitForSocket(host, 1);

      expect(host.sockets).toHaveLength(2);
      expect(host.snapshotFetchCount).toBe(1);
      expect(store.getState().reconnectCount).toBe(1);

      const hello = helloOf(second);
      expect(hello.recordId).toBe(RECORD_A);
      expect(hello.protocolVersion).toBe(PROTOCOL);
      expect(hello.afterSeq).toBe(1);

      second.emitFrame(welcomeFrame(RECORD_A, 1));
      await waitForLive(store);

      second.emitFrame(hubNameEventFrame(1, "Stale"));
      second.emitFrame(hubNameEventFrame(2, "Fresh"));
      await waitFor(
        () => store.getState().seq === 2 && store.getState().hubName === "Fresh",
      );

      second.emitFrame(hubNameEventFrame(2, "FreshAgain"));
      await Bun.sleep(20);
      expect(store.getState().seq).toBe(2);
      expect(store.getState().hubName).toBe("Fresh");
      expect(store.getState().resyncCount).toBe(0);
      expect(store.getState().status).toBe("live");
    } finally {
      await transport.stop();
    }
  });

  test("resync_required refetches snapshot and reconnects hello with the new record and seq", async () => {
    const host = new FakeHost([
      makeSnapshot(),
      makeSnapshot({ recordId: RECORD_B, seq: 5, hubName: "Fresh" }),
    ]);
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const first = await waitForSocket(host, 0);
      first.emitFrame(welcomeFrame());
      await waitForLive(store);

      first.emitFrame({ kind: "resync_required", reason: "record_mismatch" });
      const second = await waitForSocket(host, 1);

      await waitFor(() => host.snapshotFetchCount === 2);
      expect(first.closeCalls).toBe(1);
      expect(host.requests.filter((request) => request.url.endsWith("/api/snapshot"))).toHaveLength(2);
      expect(store.getState().resyncCount).toBe(1);
      expect(store.getState().lastResyncReason).toBe("record_mismatch");
      expect(store.getState().recordId).toBe(RECORD_B);
      expect(store.getState().seq).toBe(5);
      expect(store.getState().hubName).toBe("Fresh");
      expect(host.configReads).toBe(1);

      const hello = helloOf(second);
      expect(hello.recordId).toBe(RECORD_B);
      expect(hello.afterSeq).toBe(5);
      expect(hello.protocolVersion).toBe(PROTOCOL);

      second.emitFrame(welcomeFrame(RECORD_B, 5));
      await waitForLive(store);
    } finally {
      await transport.stop();
    }
  });

  test("welcome with a mismatched recordId requests resync", async () => {
    const host = new FakeHost([
      makeSnapshot(),
      makeSnapshot({ recordId: RECORD_B, seq: 0 }),
    ]);
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const first = await waitForSocket(host, 0);
      first.emitFrame(welcomeFrame(RECORD_B, 0));

      const second = await waitForSocket(host, 1);
      expect(store.getState().resyncCount).toBe(1);
      expect(store.getState().lastResyncReason).toBe("record_mismatch");
      expect(host.snapshotFetchCount).toBe(2);
      expect(helloOf(second).recordId).toBe(RECORD_B);
      expect(first.closeCalls).toBe(1);
    } finally {
      await transport.stop();
    }
  });

  test("welcome with a cursor below the applied seq requests cursor_out_of_range resync", async () => {
    const host = new FakeHost([
      makeSnapshot({ seq: 5 }),
      makeSnapshot({ seq: 5 }),
    ]);
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      expect(helloOf(socket).afterSeq).toBe(5);
      socket.emitFrame(welcomeFrame(RECORD_A, 4));

      await waitFor(
        () =>
          store.getState().resyncCount === 1 &&
          host.snapshotFetchCount === 2,
      );
      expect(store.getState().lastResyncReason).toBe("cursor_out_of_range");
      expect(host.snapshotFetchCount).toBe(2);
    } finally {
      await transport.stop();
    }
  });

  test("an event gap requests a gap_detected resync", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitFrame(hubNameEventFrame(2, "Skipped"));
      await waitFor(
        () =>
          store.getState().resyncCount === 1 &&
          host.snapshotFetchCount === 2,
      );
      expect(store.getState().lastResyncReason).toBe("gap_detected");
      expect(host.snapshotFetchCount).toBe(2);
    } finally {
      await transport.stop();
    }
  });

  test("unknown event types and malformed frames request resync without crashing", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const first = await waitForSocket(host, 0);
      first.emitFrame(welcomeFrame());
      await waitForLive(store);

      first.emitFrame({
        kind: "event",
        event: {
          seq: 1,
          type: "unknown_hub_event",
          actor: { kind: "host" },
          createdAt: "2026-12-16T16:50:20.617Z",
          refs: {},
          payload: {},
        },
      });
      await waitFor(() => store.getState().resyncCount === 1);
      expect(store.getState().lastResyncReason).toContain("unknown_event_type");

      const second = await waitForSocket(host, 1);
      second.emitMessage("{malformed json");
      await waitFor(
        () =>
          store.getState().resyncCount === 2 &&
          host.snapshotFetchCount === 3,
      );
      expect(store.getState().lastResyncReason).toContain("invalid_frame_json");
      expect(host.snapshotFetchCount).toBe(3);
    } finally {
      await transport.stop();
    }
  });

  test("unknown error codes are stored as generic errors without resync or crash", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitFrame({
        kind: "error",
        error: {
          code: "future_error_code",
          message: `boom ${SECRET}`,
          requestId: "req-future",
          retryable: true,
        },
      });

      await waitFor(() => store.getState().error !== null);
      const error = store.getState().error;
      expect(error).toEqual({
        code: "future_error_code",
        message: "boom [redacted]",
        retryable: true,
        requestId: "req-future",
        generic: true,
      });
      expect(JSON.stringify(error)).not.toContain(SECRET);
      expect(store.getState().status).toBe("live");
      expect(store.getState().resyncCount).toBe(0);
      expect(host.snapshotFetchCount).toBe(1);
      expect(host.sockets).toHaveLength(1);

      socket.emitFrame(hubNameEventFrame(1, "StillLive"));
      await waitFor(() => store.getState().hubName === "StillLive");
    } finally {
      await transport.stop();
    }
  });

  test("protocol_incompatible error frames are fatal with no reconnect", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitFrame({
        kind: "error",
        error: {
          code: "protocol_incompatible",
          message: "protocol version incompatible",
          retryable: false,
        },
      });

      await waitFor(() => store.getState().status === "error");
      expect(store.getState().error).toEqual({
        code: "protocol_incompatible",
        message: "protocol version incompatible",
        retryable: false,
        generic: false,
      });
      expect(socket.closeCalls).toBe(1);
      expect(host.sockets).toHaveLength(1);
      expect(store.getState().reconnectCount).toBe(0);
      expect(store.getState().resyncCount).toBe(0);

      await Bun.sleep(25);
      expect(host.sockets).toHaveLength(1);
      expect(host.snapshotFetchCount).toBe(1);
    } finally {
      await transport.stop();
    }
  });

  test("welcome with a different protocol major is fatal with no reconnect", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame(RECORD_A, 0, "2.0.0"));

      await waitFor(() => store.getState().status === "error");
      expect(store.getState().error).toEqual({
        code: "protocol_incompatible",
        message: "protocol version incompatible",
        retryable: false,
        generic: false,
      });
      expect(socket.closeCalls).toBe(1);

      await Bun.sleep(25);
      expect(host.sockets).toHaveLength(1);
      expect(host.snapshotFetchCount).toBe(1);
    } finally {
      await transport.stop();
    }
  });

  test("fatal close codes stop reconnecting and redact the close reason", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitClose({
        code: 4401,
        reason: `unauthorized ${SECRET}`,
        clean: false,
      });

      await waitFor(() => store.getState().status === "error");
      const error = store.getState().error;
      expect(error?.generic).toBe(true);
      expect(error?.retryable).toBe(false);
      expect(error?.message).toBe("unauthorized [redacted]");
      expect(JSON.stringify(error)).not.toContain(SECRET);

      await Bun.sleep(25);
      expect(host.sockets).toHaveLength(1);
      expect(store.getState().reconnectCount).toBe(0);
      expect(host.snapshotFetchCount).toBe(1);
    } finally {
      await transport.stop();
    }
  });

  test("snapshot HTTP errors are mapped, redacted, and retried", async () => {
    const host = new FakeHost();
    host.snapshotHandler = (index) => {
      if (index === 0) {
        return {
          status: 500,
          bodyText: JSON.stringify({
            error: {
              code: "internal",
              message: `snapshot failed ${SECRET}`,
              requestId: "snap-req",
              retryable: true,
            },
          }),
        };
      }
      return { status: 200, bodyText: JSON.stringify(makeSnapshot()) };
    };
    const store = createViewStore();
    const errors: ViewErrorInfo[] = [];
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.error !== null && state.error !== previous.error) {
        errors.push(state.error);
      }
    });
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      await waitFor(
        () =>
          store.getState().status === "connecting" &&
          socket.sent.length > 0,
      );

      expect(host.snapshotFetchCount).toBe(2);
      expect(errors.length).toBeGreaterThanOrEqual(1);
      expect(errors[0]).toEqual({
        code: "internal",
        message: "snapshot failed [redacted]",
        retryable: true,
        requestId: "snap-req",
        generic: false,
      });
      expect(JSON.stringify(errors)).not.toContain(SECRET);
      expect(host.requests.every((request) => !request.url.includes(SECRET))).toBe(true);

      socket.emitFrame(welcomeFrame());
      await waitForLive(store);
      expect(store.getState().error).toBeNull();
    } finally {
      unsubscribe();
      await transport.stop();
    }
  });

  test("stop cancels a pending reconnect timer and prevents further reconnects", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 40 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitClose({ code: 1006, reason: "dropped", clean: false });
      await waitFor(() => store.getState().status === "reconnecting");
      await transport.stop();

      await Bun.sleep(120);
      expect(host.sockets).toHaveLength(1);
      expect(host.wsRequests).toHaveLength(1);
      expect(host.snapshotFetchCount).toBe(1);
    } finally {
      await transport.stop();
    }
  });

  test("stop closes an active socket and suppresses reconnects", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      await transport.stop();
      expect(socket.closeCalls).toBe(1);

      await Bun.sleep(25);
      expect(host.sockets).toHaveLength(1);
      expect(host.snapshotFetchCount).toBe(1);
    } finally {
      await transport.stop();
    }
  });
});

describe("hub transport commands", () => {
  test("sendCommand posts JSON with auth and generated UUIDv7 id and decodes the result", async () => {
    const host = new FakeHost();
    const capture = { body: "" };
    host.commandHandler = (request) => {
      capture.body = request.body ?? "";
      const parsed = JSON.parse(capture.body) as { commandId: string };
      return {
        status: 200,
        bodyText: JSON.stringify({
          commandId: parsed.commandId,
          result: {
            type: "hub_name_set",
            content: { hubName: "Studio" },
          },
        }),
      };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.sendCommand({
        type: "set_hub_name",
        content: { hubName: "Studio" },
      });

      expect(outcome.kind).toBe("result");
      if (outcome.kind !== "result") {
        throw new Error("expected command result");
      }
      const parsedBody = JSON.parse(capture.body) as {
        commandId: string;
        command: unknown;
      };
      expect(parsedBody.command).toEqual({
        type: "set_hub_name",
        content: { hubName: "Studio" },
      });
      expect(parsedBody.commandId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(outcome.commandId).toBe(parsedBody.commandId);
      expect(outcome.result).toEqual({
        type: "hub_name_set",
        content: { hubName: "Studio" },
      });

      expect(host.configReads).toBe(1);
      expect(host.requests).toHaveLength(1);
      const request = host.requests[0];
      expect(request?.method).toBe("POST");
      expect(request?.url).toBe(`${BASE_URL}/api/commands`);
      expect(request?.url).not.toContain(SECRET);
      expect(request?.url).not.toContain("?");
      expect(request?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      });
    } finally {
      await transport.stop();
    }
  });

  test("sendCommand maps known and unknown error envelopes and redacts the token", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      host.commandHandler = () => ({
        status: 409,
        bodyText: JSON.stringify({
          error: {
            code: "conflict",
            message: `token ${SECRET} conflict`,
            requestId: "req-conflict",
            retryable: false,
          },
        }),
      });
      const known = await transport.sendCommand({
        type: "set_hub_name",
        content: { hubName: "A" },
      });
      expect(known.kind).toBe("error");
      if (known.kind === "error") {
        expect(known.error).toEqual({
          code: "conflict",
          message: "token [redacted] conflict",
          retryable: false,
          requestId: "req-conflict",
          generic: false,
        });
        expect(known.error.message).not.toContain(SECRET);
      }

      host.commandHandler = () => ({
        status: 400,
        bodyText: JSON.stringify({
          error: {
            code: "future_error_code",
            message: `unknown ${SECRET}`,
            retryable: true,
          },
        }),
      });
      const futureCode = await transport.sendCommand({
        type: "set_hub_name",
        content: { hubName: "B" },
      });
      expect(futureCode.kind).toBe("error");
      if (futureCode.kind === "error") {
        expect(futureCode.error).toEqual({
          code: "future_error_code",
          message: "unknown [redacted]",
          retryable: true,
          generic: true,
        });
        expect("requestId" in futureCode.error).toBe(false);
        expect(JSON.stringify(futureCode.error)).not.toContain(SECRET);
      }

      host.commandHandler = () => ({
        status: 500,
        bodyText: `not-json ${SECRET}`,
      });
      const malformed = await transport.sendCommand({
        type: "set_hub_name",
        content: { hubName: "C" },
      });
      expect(malformed.kind).toBe("error");
      if (malformed.kind === "error") {
        expect(malformed.error.code).toBe("invalid_response");
        expect(malformed.error.generic).toBe(true);
        expect(malformed.error.retryable).toBe(true);
        expect(malformed.error.message).not.toContain(SECRET);
      }

      expect(host.requests.every((request) => !request.url.includes(SECRET))).toBe(true);
    } finally {
      await transport.stop();
    }
  });

  test("sendCommand validates commands before reading config or fetching", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.sendCommand({
        type: "bogus",
      } as unknown as Command);

      expect(outcome.kind).toBe("error");
      if (outcome.kind === "error") {
        expect(outcome.error.code).toBe("invalid_command");
        expect(outcome.error.retryable).toBe(false);
        expect(outcome.error.generic).toBe(false);
      }
      expect(host.configReads).toBe(0);
      expect(host.requests).toHaveLength(0);
    } finally {
      await transport.stop();
    }
  });

  test("sendCommand maps network exceptions to redacted generic errors", async () => {
    const host = new FakeHost();
    host.commandHandler = () => {
      throw new Error(`network failed for ${SECRET}`);
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.sendCommand({
        type: "set_hub_name",
        content: { hubName: "Studio" },
      });

      expect(outcome.kind).toBe("error");
      if (outcome.kind === "error") {
        expect(outcome.error).toEqual({
          code: "network_error",
          message: "network failed for [redacted]",
          retryable: true,
          generic: true,
        });
        expect(outcome.error.message).not.toContain(SECRET);
      }
    } finally {
      await transport.stop();
    }
  });
});

const CARD_ID = "0190d8f0-0000-7000-8000-000000000121";
const REVISION_A = "0190d8f0-0000-7000-8000-000000000122";
const REVISION_B = "0190d8f0-0000-7000-8000-000000000123";
const REVISION_C = "0190d8f0-0000-7000-8000-000000000124";
const TIMESTAMP = "2026-12-16T16:50:20.617Z";

function makeCard(overrides: Partial<CardSnapshot> = {}): CardSnapshot {
  return {
    id: CARD_ID,
    projectId: null,
    taskId: null,
    droneId: null,
    sessionId: null,
    author: CardAuthor.Host,
    title: "Snapshot card",
    status: CardStatus.Open,
    currentRevisionId: REVISION_A,
    actions: [],
    readAt: null,
    answeredAt: null,
    withdrawnAt: null,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    ...overrides,
  } as unknown as CardSnapshot;
}

describe("hub transport card reads", () => {
  test("fetchCardDetail GETs the card with auth and parses detail and evidence", async () => {
    const host = new FakeHost();
    const detail = makeCard({ title: "Detailed card" });
    host.cardHandler = (request) => {
      if (request.url === `${BASE_URL}/api/cards/${CARD_ID}`) {
        return {
          status: 200,
          bodyText: JSON.stringify({ ...detail, evidence: null }),
        };
      }
      return { status: 404, bodyText: "{}" };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.fetchCardDetail(CARD_ID);
      expect(outcome).toEqual({
        kind: "ok",
        value: { card: detail, evidence: null },
      });

      expect(host.requests).toHaveLength(1);
      const request = host.requests[0];
      expect(request?.method).toBe("GET");
      expect(request?.url).toBe(`${BASE_URL}/api/cards/${CARD_ID}`);
      expect(request?.url).not.toContain(SECRET);
      expect(request?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
      });
    } finally {
      await transport.stop();
    }
  });

  test("fetchCardDetail maps HTTP errors with redacted tokens and invalid JSON to invalid_response", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      host.cardHandler = () => ({
        status: 403,
        bodyText: JSON.stringify({
          error: {
            code: "forbidden",
            message: `denied ${SECRET}`,
            retryable: false,
          },
        }),
      });
      const denied = await transport.fetchCardDetail(CARD_ID);
      expect(denied.kind).toBe("error");
      if (denied.kind === "error") {
        expect(denied.error).toEqual({
          code: "forbidden",
          message: "denied [redacted]",
          retryable: false,
          generic: false,
        });
        expect(JSON.stringify(denied.error)).not.toContain(SECRET);
      }

      host.cardHandler = () => ({
        status: 200,
        bodyText: `not-json ${SECRET}`,
      });
      const malformed = await transport.fetchCardDetail(CARD_ID);
      expect(malformed.kind).toBe("error");
      if (malformed.kind === "error") {
        expect(malformed.error.code).toBe("invalid_response");
        expect(malformed.error.retryable).toBe(true);
        expect(malformed.error.generic).toBe(true);
        expect(malformed.error.message).not.toContain(SECRET);
      }
      expect(host.requests.every((request) => !request.url.includes(SECRET))).toBe(
        true,
      );
    } finally {
      await transport.stop();
    }
  });

  test("fetchCardRevision and fetchCardMessages encode path segments and parse payloads", async () => {
    const host = new FakeHost();
    const revision = {
      revisionId: REVISION_B,
      cardId: CARD_ID,
      body: "<p>Hello</p>",
      sha256: "abc123",
      revisionNumber: 2,
      createdAt: TIMESTAMP,
    };
    const messages: CardMessage[] = [
      {
        id: "msg-1",
        cardId: CARD_ID,
        author: "citizen",
        body: "Hello there",
        createdAt: TIMESTAMP,
      },
    ];
    host.cardHandler = (request) => {
      if (
        request.url ===
        `${BASE_URL}/api/cards/${CARD_ID}/revisions/${REVISION_B}`
      ) {
        return { status: 200, bodyText: JSON.stringify(revision) };
      }
      if (request.url === `${BASE_URL}/api/cards/card%2Fone/messages`) {
        return { status: 200, bodyText: JSON.stringify({ messages }) };
      }
      return { status: 404, bodyText: "{}" };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const revisionOutcome = await transport.fetchCardRevision(
        CARD_ID,
        REVISION_B,
      );
      expect(revisionOutcome).toEqual({ kind: "ok", value: revision });

      const messagesOutcome = await transport.fetchCardMessages("card/one");
      expect(messagesOutcome).toEqual({ kind: "ok", value: messages });

      expect(host.requests.map((request) => request.url)).toEqual([
        `${BASE_URL}/api/cards/${CARD_ID}/revisions/${REVISION_B}`,
        `${BASE_URL}/api/cards/card%2Fone/messages`,
      ]);
      expect(host.requests[0]?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
      });
    } finally {
      await transport.stop();
    }
  });

  test("fetchArtifact uses host.fetchBytes when present and returns bytes and content type", async () => {
    const host = new FakeHost();
    const bytes = Uint8Array.from([0, 1, 2, 255]);
    host.fetchBytes = async (request) => {
      host.bytesRequests.push(request);
      if (request.url === `${BASE_URL}/api/artifacts/art%20one`) {
        return { status: 200, bodyBytes: bytes, contentType: "image/png" };
      }
      return {
        status: 500,
        bodyBytes: new Uint8Array(),
        bodyText: JSON.stringify({
          error: {
            code: "internal",
            message: `artifact failed ${SECRET}`,
            retryable: true,
          },
        }),
      };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.fetchArtifact("art one");
      expect(outcome).toEqual({
        kind: "ok",
        value: {
          artifactId: "art one",
          contentType: "image/png",
          bytes,
        },
      });
      expect(host.bytesRequests).toHaveLength(1);
      expect(host.bytesRequests[0]?.method).toBe("GET");
      expect(host.bytesRequests[0]?.url).toBe(
        `${BASE_URL}/api/artifacts/art%20one`,
      );
      expect(host.bytesRequests[0]?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
      });
      expect(host.requests).toHaveLength(0);

      const missing = await transport.fetchArtifact("missing");
      expect(missing.kind).toBe("error");
      if (missing.kind === "error") {
        expect(missing.error.code).toBe("internal");
        expect(missing.error.message).toBe("artifact failed [redacted]");
        expect(missing.error.message).not.toContain(SECRET);
      }
    } finally {
      await transport.stop();
    }
  });

  test("fetchArtifact falls back to host.fetch and reports non-200 errors", async () => {
    const host = new FakeHost();
    host.cardHandler = (request) => {
      if (request.url === `${BASE_URL}/api/artifacts/art-1`) {
        return { status: 200, bodyText: "hello artifact" };
      }
      if (request.url === `${BASE_URL}/api/artifacts/missing-json`) {
        return {
          status: 404,
          bodyText: JSON.stringify({
            error: {
              code: "not_found",
              message: "artifact missing",
              retryable: false,
            },
          }),
        };
      }
      return { status: 500, bodyText: "{}" };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.fetchArtifact("art-1");
      expect(outcome).toEqual({
        kind: "ok",
        value: {
          artifactId: "art-1",
          contentType: "application/octet-stream",
          bytes: new TextEncoder().encode("hello artifact"),
        },
      });

      const missing = await transport.fetchArtifact("missing-json");
      expect(missing.kind).toBe("error");
      if (missing.kind === "error") {
        expect(missing.error.code).toBe("not_found");
        expect(missing.error.message).toBe("artifact missing");
      }
    } finally {
      await transport.stop();
    }
  });

  test("fetchArtifact bytes response without bodyText maps to a redacted http_error", async () => {
    const host = new FakeHost();
    host.fetchBytes = async () => ({
      status: 502,
      bodyBytes: new Uint8Array(),
    });
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.fetchArtifact("art-1");
      expect(outcome.kind).toBe("error");
      if (outcome.kind === "error") {
        expect(outcome.error).toEqual({
          code: "http_error",
          message: "artifact request failed",
          retryable: true,
          generic: true,
        });
        expect(JSON.stringify(outcome.error)).not.toContain(SECRET);
      }
    } finally {
      await transport.stop();
    }
  });

  test("markCardRead posts the card_read command and validates its response", async () => {
    const host = new FakeHost();
    const captured: string[] = [];
    host.commandHandler = (request) => {
      const raw = request.body ?? "";
      captured.push(raw);
      const parsed = JSON.parse(raw) as { commandId: string };
      return {
        status: 200,
        bodyText: JSON.stringify({
          commandId: parsed.commandId,
          result: {
            type: "card_read",
            content: { cardId: CARD_ID, readAt: TIMESTAMP },
          },
        }),
      };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.markCardRead(CARD_ID);
      expect(outcome).toEqual({ kind: "ok", value: { readAt: TIMESTAMP } });

      expect(captured).toHaveLength(1);
      const parsedBody = JSON.parse(captured[0] ?? "") as {
        commandId: string;
        command: unknown;
      };
      expect(parsedBody.command).toEqual({
        type: "mark_card_read",
        content: { cardId: CARD_ID },
      });
      expect(parsedBody.commandId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      const request = host.requests[0];
      expect(request?.method).toBe("POST");
      expect(request?.url).toBe(`${BASE_URL}/api/commands`);
      expect(request?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      });
    } finally {
      await transport.stop();
    }
  });

  test("replyToCard posts the reply command and validates its response", async () => {
    const host = new FakeHost();
    const captured: string[] = [];
    host.commandHandler = (request) => {
      const raw = request.body ?? "";
      captured.push(raw);
      const parsed = JSON.parse(raw) as { commandId: string };
      return {
        status: 200,
        bodyText: JSON.stringify({
          commandId: parsed.commandId,
          result: {
            type: "card_replied",
            content: { cardId: CARD_ID, messageId: "msg-9" },
          },
        }),
      };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.replyToCard(CARD_ID, "A reply");
      expect(outcome).toEqual({ kind: "ok", value: { messageId: "msg-9" } });
      const parsedBody = JSON.parse(captured[0] ?? "") as {
        command: unknown;
      };
      expect(parsedBody.command).toEqual({
        type: "reply_to_card",
        content: { cardId: CARD_ID, body: "A reply" },
      });
    } finally {
      await transport.stop();
    }
  });

  test("card commands reject mismatched ids and wrong result types, and redact HTTP errors", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      host.commandHandler = () => ({
        status: 200,
        bodyText: JSON.stringify({
          commandId: "00000000-0000-7000-8000-000000000000",
          result: {
            type: "card_read",
            content: { cardId: CARD_ID, readAt: TIMESTAMP },
          },
        }),
      });
      const mismatched = await transport.markCardRead(CARD_ID);
      expect(mismatched.kind).toBe("error");
      if (mismatched.kind === "error") {
        expect(mismatched.error.code).toBe("invalid_response");
      }

      host.commandHandler = (request) => {
        const parsed = JSON.parse(request.body ?? "") as { commandId: string };
        return {
          status: 200,
          bodyText: JSON.stringify({
            commandId: parsed.commandId,
            result: {
              type: "card_answered",
              content: { cardId: CARD_ID, messageId: "msg-9" },
            },
          }),
        };
      };
      const wrongType = await transport.replyToCard(CARD_ID, "A reply");
      expect(wrongType.kind).toBe("error");
      if (wrongType.kind === "error") {
        expect(wrongType.error.code).toBe("invalid_response");
      }

      host.commandHandler = () => ({
        status: 409,
        bodyText: JSON.stringify({
          error: {
            code: "conflict",
            message: `token ${SECRET} conflict`,
            retryable: false,
          },
        }),
      });
      const conflict = await transport.markCardRead(CARD_ID);
      expect(conflict.kind).toBe("error");
      if (conflict.kind === "error") {
        expect(conflict.error.message).toBe("token [redacted] conflict");
        expect(JSON.stringify(conflict.error)).not.toContain(SECRET);
      }
    } finally {
      await transport.stop();
    }
  });
});

const TASK_ID = "0190d8f0-0000-7000-8000-000000000161";
const DRONE_ID = "0190d8f0-0000-7000-8000-000000000171";
const PROJECT_ID = "0190d8f0-0000-7000-8000-000000000151";

const rawProject: ProjectRecord = {
  id: PROJECT_ID,
  key: "CORE",
  name: "Core",
};

const rawTask: TaskRecord = {
  id: TASK_ID,
  projectId: PROJECT_ID,
  key: "CORE-1",
  title: "Task title",
  description: "Task description",
  status: "active",
  outcome: null,
  summary: null,
  parentId: null,
  repoId: null,
  repoName: null,
  links: [],
  held: false,
  curvedLinked: false,
  curvedStatus: null,
  createdAt: TIMESTAMP,
  updatedAt: TIMESTAMP,
  settledAt: null,
};

const rawDrone: DroneRecord = {
  id: DRONE_ID,
  taskId: TASK_ID,
  status: "running",
  modelRole: "builder",
  report: null,
  evidence: null,
  createdAt: TIMESTAMP,
  updatedAt: TIMESTAMP,
};

const timelineEntryA: TaskTimelineEntry = {
  id: "event-1",
  seq: 1,
  taskId: TASK_ID,
  type: "task_created",
  actorKind: "host",
  createdAt: TIMESTAMP,
  summary: "Created",
  droneId: null,
  outcome: null,
  fromStatus: null,
  toStatus: "open",
};

const timelineEntryB: TaskTimelineEntry = {
  id: "event-2",
  seq: 2,
  taskId: TASK_ID,
  type: "task_activated",
  actorKind: "host",
  createdAt: TIMESTAMP,
  summary: "Activated",
  droneId: null,
  outcome: null,
  fromStatus: "open",
  toStatus: "active",
};

const transcriptEntry: DroneTranscriptEntry = {
  id: "line-1",
  role: "builder",
  text: "Started work",
  createdAt: TIMESTAMP,
};

describe("hub transport snapshot raw entities", () => {
  test("passes raw project, task, and drone arrays from snapshot JSON into the view store", async () => {
    const host = new FakeHost();
    host.snapshotHandler = () => ({
      status: 200,
      bodyText: JSON.stringify({
        ...makeSnapshot(),
        projects: [rawProject],
        tasks: [rawTask],
        drones: [rawDrone],
      }),
    });
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      await waitFor(
        () =>
          selectTaskRecords(store.getState()).length === 1 &&
          selectDroneRecords(store.getState()).length === 1,
      );

      const state = store.getState();
      expect(state.snapshot?.projects).toHaveLength(1);
      expect(selectShellProjects(state)).toEqual([
        { id: PROJECT_ID, name: "Core" },
      ]);
      expect(selectTaskRecords(state)).toEqual([rawTask]);
      expect(selectDroneRecords(state)).toEqual([rawDrone]);
    } finally {
      await transport.stop();
    }
  });
});

describe("hub transport task reads", () => {
  test("fetchTaskTimeline GETs with auth and returns sorted parsed entries", async () => {
    const host = new FakeHost();
    host.cardHandler = (request) => {
      if (request.url === `${BASE_URL}/api/tasks/${TASK_ID}/timeline`) {
        return {
          status: 200,
          bodyText: JSON.stringify({
            events: [
              {
                id: timelineEntryB.id,
                seq: timelineEntryB.seq,
                task_id: timelineEntryB.taskId,
                type: timelineEntryB.type,
                actor_kind: timelineEntryB.actorKind,
                created_at: timelineEntryB.createdAt,
                summary: timelineEntryB.summary,
                drone_id: timelineEntryB.droneId,
                outcome: timelineEntryB.outcome,
                from_status: timelineEntryB.fromStatus,
                to_status: timelineEntryB.toStatus,
              },
              {
                id: timelineEntryA.id,
                seq: timelineEntryA.seq,
                task_id: timelineEntryA.taskId,
                type: timelineEntryA.type,
                actor_kind: timelineEntryA.actorKind,
                created_at: timelineEntryA.createdAt,
                summary: timelineEntryA.summary,
                drone_id: timelineEntryA.droneId,
                outcome: timelineEntryA.outcome,
                from_status: timelineEntryA.fromStatus,
                to_status: timelineEntryA.toStatus,
              },
            ],
          }),
        };
      }
      return { status: 404, bodyText: "{}" };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.fetchTaskTimeline(TASK_ID);
      expect(outcome).toEqual({
        kind: "ok",
        value: [timelineEntryA, timelineEntryB],
      });

      const request = host.requests[0];
      expect(request?.method).toBe("GET");
      expect(request?.url).toBe(`${BASE_URL}/api/tasks/${TASK_ID}/timeline`);
      expect(request?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
      });
    } finally {
      await transport.stop();
    }
  });

  test("fetchTaskTimeline encodes the task id and maps HTTP, JSON, and payload errors", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      host.cardHandler = () => ({
        status: 403,
        bodyText: JSON.stringify({
          error: {
            code: "forbidden",
            message: `denied ${SECRET}`,
            retryable: false,
          },
        }),
      });
      const denied = await transport.fetchTaskTimeline("task/one");
      expect(denied.kind).toBe("error");
      if (denied.kind === "error") {
        expect(denied.error).toEqual({
          code: "forbidden",
          message: "denied [redacted]",
          retryable: false,
          generic: false,
        });
      }
      expect(host.requests[0]?.url).toBe(
        `${BASE_URL}/api/tasks/task%2Fone/timeline`,
      );

      host.cardHandler = () => ({
        status: 200,
        bodyText: `not-json ${SECRET}`,
      });
      const malformed = await transport.fetchTaskTimeline(TASK_ID);
      expect(malformed.kind).toBe("error");
      if (malformed.kind === "error") {
        expect(malformed.error.code).toBe("invalid_response");
        expect(malformed.error.retryable).toBe(true);
        expect(malformed.error.generic).toBe(true);
        expect(malformed.error.message).not.toContain(SECRET);
      }

      host.cardHandler = () => ({
        status: 200,
        bodyText: JSON.stringify({ unexpected: true }),
      });
      const invalid = await transport.fetchTaskTimeline(TASK_ID);
      expect(invalid.kind).toBe("error");
      if (invalid.kind === "error") {
        expect(invalid.error.code).toBe("invalid_response");
        expect(invalid.error.message).not.toContain(SECRET);
      }
    } finally {
      await transport.stop();
    }
  });

  test("fetchDroneTranscript GETs with auth and parses entries", async () => {
    const host = new FakeHost();
    host.cardHandler = (request) => {
      if (request.url === `${BASE_URL}/api/drones/${DRONE_ID}/transcript`) {
        return {
          status: 200,
          bodyText: JSON.stringify({ entries: [transcriptEntry] }),
        };
      }
      return { status: 404, bodyText: "{}" };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.fetchDroneTranscript(DRONE_ID);
      expect(outcome).toEqual({
        kind: "ok",
        value: [transcriptEntry],
      });

      const request = host.requests[0];
      expect(request?.method).toBe("GET");
      expect(request?.url).toBe(
        `${BASE_URL}/api/drones/${DRONE_ID}/transcript`,
      );
      expect(request?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
      });

      host.cardHandler = () => ({
        status: 200,
        bodyText: JSON.stringify({ entries: [{ role: "builder" }] }),
      });
      const invalid = await transport.fetchDroneTranscript(DRONE_ID);
      expect(invalid.kind).toBe("error");
      if (invalid.kind === "error") {
        expect(invalid.error.code).toBe("invalid_response");
      }
    } finally {
      await transport.stop();
    }
  });
});

describe("hub transport task commands", () => {
  test("settleTask posts the settle_task command and parses task_settled", async () => {
    const host = new FakeHost();
    const captured: string[] = [];
    const settledTask: TaskRecord = {
      ...rawTask,
      status: "done",
      outcome: "done",
      summary: "Finished",
      settledAt: TIMESTAMP,
    };
    host.commandHandler = (request) => {
      const raw = request.body ?? "";
      captured.push(raw);
      const parsed = JSON.parse(raw) as { commandId: string };
      return {
        status: 200,
        bodyText: JSON.stringify({
          commandId: parsed.commandId,
          result: {
            type: "task_settled",
            content: { task: settledTask },
          },
        }),
      };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });
    const command: SettleTaskCommand = {
      type: "settle_task",
      content: { taskId: TASK_ID, outcome: "done", summary: "Finished" },
    };

    try {
      const outcome = await transport.settleTask(command);
      expect(outcome).toEqual({ kind: "ok", value: { task: settledTask } });

      expect(captured).toHaveLength(1);
      expect(captured[0]?.endsWith("\n")).toBe(true);
      const parsedBody = JSON.parse(captured[0] ?? "") as {
        commandId: string;
        command: unknown;
      };
      expect(parsedBody.command).toEqual(command);
      expect(parsedBody.commandId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      const request = host.requests[0];
      expect(request?.method).toBe("POST");
      expect(request?.url).toBe(`${BASE_URL}/api/commands`);
      expect(request?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      });
    } finally {
      await transport.stop();
    }
  });

  test("steerDrone and cancelDrone post their commands and parse drone results", async () => {
    const host = new FakeHost();
    const captured: string[] = [];
    const steeredDrone: DroneRecord = {
      ...rawDrone,
      status: "running",
    };
    const cancelledDrone: DroneRecord = {
      ...rawDrone,
      status: "cancelled",
      updatedAt: TIMESTAMP,
    };
    host.commandHandler = (request) => {
      const raw = request.body ?? "";
      captured.push(raw);
      const parsed = JSON.parse(raw) as {
        commandId: string;
        command: { type: string };
      };
      if (parsed.command.type === "steer_drone") {
        return {
          status: 200,
          bodyText: JSON.stringify({
            commandId: parsed.commandId,
            result: {
              type: "drone_steered",
              content: { drone: steeredDrone },
            },
          }),
        };
      }
      return {
        status: 200,
        bodyText: JSON.stringify({
          commandId: parsed.commandId,
          result: {
            type: "drone_cancelled",
            content: { drone: cancelledDrone },
          },
        }),
      };
    };
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });
    const steerCommand: SteerDroneCommand = {
      type: "steer_drone",
      content: { droneId: DRONE_ID, message: "Continue with tests" },
    };
    const cancelCommand: CancelDroneCommand = {
      type: "cancel_drone",
      content: { droneId: DRONE_ID },
    };

    try {
      const steered = await transport.steerDrone(steerCommand);
      expect(steered).toEqual({
        kind: "ok",
        value: { drone: steeredDrone },
      });

      const cancelled = await transport.cancelDrone(cancelCommand);
      expect(cancelled).toEqual({
        kind: "ok",
        value: { drone: cancelledDrone },
      });

      expect(captured).toHaveLength(2);
      const steerBody = JSON.parse(captured[0] ?? "") as {
        command: unknown;
      };
      const cancelBody = JSON.parse(captured[1] ?? "") as {
        command: unknown;
      };
      expect(steerBody.command).toEqual(steerCommand);
      expect(cancelBody.command).toEqual(cancelCommand);
    } finally {
      await transport.stop();
    }
  });

  test("task commands reject malformed, wrong-id, mismatched, and error responses with redaction", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });
    const settleCommand: SettleTaskCommand = {
      type: "settle_task",
      content: { taskId: TASK_ID, outcome: "done" },
    };

    try {
      host.commandHandler = () => ({
        status: 200,
        bodyText: `not-json ${SECRET}`,
      });
      const malformed = await transport.settleTask(settleCommand);
      expect(malformed.kind).toBe("error");
      if (malformed.kind === "error") {
        expect(malformed.error.code).toBe("invalid_response");
        expect(malformed.error.message).not.toContain(SECRET);
      }

      host.commandHandler = () => ({
        status: 200,
        bodyText: JSON.stringify({
          commandId: "00000000-0000-7000-8000-000000000000",
          result: {
            type: "task_settled",
            content: { task: rawTask },
          },
        }),
      });
      const wrongCommandId = await transport.settleTask(settleCommand);
      expect(wrongCommandId.kind).toBe("error");
      if (wrongCommandId.kind === "error") {
        expect(wrongCommandId.error.code).toBe("invalid_response");
      }

      host.commandHandler = (request) => {
        const parsed = JSON.parse(request.body ?? "") as {
          commandId: string;
        };
        return {
          status: 200,
          bodyText: JSON.stringify({
            commandId: parsed.commandId,
            result: {
              type: "drone_steered",
              content: { task: rawTask },
            },
          }),
        };
      };
      const wrongType = await transport.settleTask(settleCommand);
      expect(wrongType.kind).toBe("error");
      if (wrongType.kind === "error") {
        expect(wrongType.error.code).toBe("invalid_response");
      }

      host.commandHandler = (request) => {
        const parsed = JSON.parse(request.body ?? "") as {
          commandId: string;
        };
        return {
          status: 200,
          bodyText: JSON.stringify({
            commandId: parsed.commandId,
            result: {
              type: "task_settled",
              content: {
                task: {
                  ...rawTask,
                  id: "0190d8f0-0000-7000-8000-000000000999",
                },
              },
            },
          }),
        };
      };
      const wrongId = await transport.settleTask(settleCommand);
      expect(wrongId.kind).toBe("error");
      if (wrongId.kind === "error") {
        expect(wrongId.error.code).toBe("invalid_response");
      }

      host.commandHandler = (request) => {
        const parsed = JSON.parse(request.body ?? "") as {
          commandId: string;
        };
        return {
          status: 200,
          bodyText: JSON.stringify({
            commandId: parsed.commandId,
            result: {
              type: "task_settled",
              content: { task: { id: TASK_ID } },
            },
          }),
        };
      };
      const invalidPayload = await transport.settleTask(settleCommand);
      expect(invalidPayload.kind).toBe("error");
      if (invalidPayload.kind === "error") {
        expect(invalidPayload.error.code).toBe("invalid_response");
      }

      host.commandHandler = () => ({
        status: 409,
        bodyText: JSON.stringify({
          error: {
            code: "refused",
            message: `open_children: ${SECRET}`,
            retryable: false,
          },
        }),
      });
      const refused = await transport.settleTask(settleCommand);
      expect(refused.kind).toBe("error");
      if (refused.kind === "error") {
        expect(refused.error.code).toBe("refused");
        expect(refused.error.message).toBe("open_children: [redacted]");
        expect(refused.error.retryable).toBe(false);
        expect(JSON.stringify(refused.error)).not.toContain(SECRET);
      }

      const steerCommand: SteerDroneCommand = {
        type: "steer_drone",
        content: { droneId: DRONE_ID, message: "Go" },
      };
      const cancelCommand: CancelDroneCommand = {
        type: "cancel_drone",
        content: { droneId: DRONE_ID },
      };
      expect((await transport.steerDrone(steerCommand)).kind).toBe("error");
      expect((await transport.cancelDrone(cancelCommand)).kind).toBe("error");
    } finally {
      await transport.stop();
    }
  });
});

function cardEventFrame(
  seq: number,
  type: "card_revised" | "card_withdrawn",
  payload: {
    cardId: string;
    revisionId: string;
    title: string;
    status: CardStatus;
  },
) {
  return {
    kind: "event",
    event: {
      seq,
      type,
      actor: { kind: "host" },
      createdAt: TIMESTAMP,
      refs: {
        cardId: payload.cardId,
        droneId: null,
        projectId: null,
        sessionId: null,
        taskId: null,
      },
      payload,
    },
  };
}

describe("hub transport card lifecycle events", () => {
  test("applies card_revised and card_withdrawn events to the view store", async () => {
    const initialCard = makeCard();
    const host = new FakeHost([makeSnapshot({ cards: [initialCard] })]);
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitFrame(
        cardEventFrame(1, "card_revised", {
          cardId: CARD_ID,
          revisionId: REVISION_B,
          title: "Revised card",
          status: CardStatus.Open,
        }),
      );
      await waitFor(
        () =>
          store.getState().seq === 1 &&
          store.getState().cards[0]?.title === "Revised card",
      );
      expect(store.getState().cards[0]?.currentRevisionId).toBe(REVISION_B);
      expect(store.getState().cards[0]?.status).toBe(CardStatus.Open);

      socket.emitFrame(
        cardEventFrame(2, "card_withdrawn", {
          cardId: CARD_ID,
          revisionId: REVISION_C,
          title: "Withdrawn card",
          status: CardStatus.Withdrawn,
        }),
      );
      await waitFor(
        () =>
          store.getState().seq === 2 &&
          store.getState().cards[0]?.status === CardStatus.Withdrawn,
      );
      expect(store.getState().cards[0]?.currentRevisionId).toBe(REVISION_C);
      expect(store.getState().cards[0]?.withdrawnAt).toBe(TIMESTAMP);
      expect(store.getState().resyncCount).toBe(0);
      expect(host.snapshotFetchCount).toBe(1);
    } finally {
      await transport.stop();
    }
  });
});

function rawActivityEvent(
  seq: number,
  type: string,
  overrides: {
    refs?: Record<string, unknown>;
    payload?: Record<string, unknown>;
    actorKind?: string;
    createdAt?: string;
  } = {},
) {
  return {
    seq,
    type,
    actor: { kind: overrides.actorKind ?? "host" },
    createdAt: overrides.createdAt ?? TIMESTAMP,
    refs: {
      projectId: null,
      taskId: null,
      droneId: null,
      cardId: null,
      sessionId: null,
      ...(overrides.refs ?? {}),
    },
    payload: overrides.payload ?? {},
  };
}

function appActivityEventFrame(
  seq: number,
  type: string,
  overrides: {
    refs?: Record<string, unknown>;
    payload?: Record<string, unknown>;
    actorKind?: string;
    createdAt?: string;
  } = {},
) {
  return { kind: "event", event: rawActivityEvent(seq, type, overrides) };
}

describe("hub transport activity events", () => {
  test("fetchActivityEvents GETs /api/events with auth and merges only visible events into the store", async () => {
    const host = new FakeHost();
    host.eventsHandler = () => ({
      status: 200,
      bodyText: JSON.stringify({
        events: [
          rawActivityEvent(2, "drone_reported", {
            refs: { projectId: PROJECT_ID, taskId: TASK_ID, droneId: DRONE_ID },
            payload: {
              projectId: PROJECT_ID,
              taskId: TASK_ID,
              droneId: DRONE_ID,
              outcome: "done",
              summary: "Reported",
            },
          }),
          rawActivityEvent(1, "task_created", {
            refs: { projectId: PROJECT_ID, taskId: TASK_ID },
            payload: {
              projectId: PROJECT_ID,
              taskId: TASK_ID,
              taskKey: "CORE-1",
              taskTitle: "Created task",
              status: "open",
            },
          }),
          rawActivityEvent(3, "card_read", {
            refs: { cardId: CARD_ID },
            payload: { cardId: CARD_ID },
          }),
        ],
      }),
    });
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.fetchActivityEvents();
      expect(outcome.kind).toBe("ok");
      expect(host.requests).toHaveLength(1);
      const request = host.requests[0];
      expect(request?.method).toBe("GET");
      expect(request?.url).toBe(`${BASE_URL}/api/events`);
      expect(request?.headers).toEqual({
        Authorization: `Bearer ${SECRET}`,
        Accept: "application/json",
      });

      const state = store.getState();
      expect(selectActivityEvents(state)).toEqual(state.activityEvents);
      expect(state.activityEvents.map((event) => event.seq)).toEqual([1, 2]);
      expect(state.activityEvents.map((event) => event.type)).toEqual([
        "task_created",
        "drone_reported",
      ]);
      expect(state.seq).toBe(0);
      expect(state.snapshot).toBeNull();
    } finally {
      await transport.stop();
    }
  });

  test("fetchActivityEvents returns the parsed events array", async () => {
    const host = new FakeHost();
    host.eventsHandler = () => ({
      status: 200,
      bodyText: JSON.stringify([
        rawActivityEvent(1, "task_created", {
          refs: { projectId: PROJECT_ID, taskId: TASK_ID },
        }),
      ]),
    });
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.fetchActivityEvents();
      expect(outcome.kind).toBe("ok");
      if (outcome.kind === "ok") {
        expect(outcome.value).toHaveLength(1);
        expect(outcome.value[0]?.seq).toBe(1);
        expect(outcome.value[0]?.type).toBe("task_created");
      }
      expect(store.getState().activityEvents).toHaveLength(1);
    } finally {
      await transport.stop();
    }
  });

  test("fetchActivityEvents unknown event type returns resync error and notes resync when disconnected", async () => {
    const host = new FakeHost();
    host.eventsHandler = () => ({
      status: 200,
      bodyText: JSON.stringify({
        events: [rawActivityEvent(1, "unknown_hub_event")],
      }),
    });
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      const outcome = await transport.fetchActivityEvents();
      expect(outcome.kind).toBe("error");
      if (outcome.kind === "error") {
        expect(outcome.error.code).toBe("resync_required");
        expect(outcome.error.retryable).toBe(true);
        expect(outcome.error.generic).toBe(true);
        expect(outcome.error.message.length).toBeGreaterThan(0);
      }
      expect(store.getState().resyncCount).toBe(1);
      expect(store.getState().lastResyncReason).not.toBeNull();
      expect(store.getState().activityEvents).toEqual([]);
      expect(host.snapshotFetchCount).toBe(0);
    } finally {
      await transport.stop();
    }
  });

  test("fetchActivityEvents resyncs an active session when connected", async () => {
    const host = new FakeHost([
      makeSnapshot(),
      makeSnapshot({ seq: 2, hubName: "Fresh" }),
    ]);
    host.eventsHandler = () => ({
      status: 200,
      bodyText: JSON.stringify({
        events: [rawActivityEvent(1, "unknown_hub_event")],
      }),
    });
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      const outcome = await transport.fetchActivityEvents();
      expect(outcome.kind).toBe("error");
      if (outcome.kind === "error") {
        expect(outcome.error.code).toBe("resync_required");
      }
      await waitFor(
        () =>
          store.getState().resyncCount === 1 &&
          host.snapshotFetchCount === 2,
      );
      expect(store.getState().lastResyncReason).not.toBeNull();
      expect(store.getState().hubName).toBe("Fresh");
    } finally {
      await transport.stop();
    }
  });

  test("fetchActivityEvents maps missing endpoint and malformed JSON responses", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      host.eventsHandler = () => ({ status: 404, bodyText: "{}" });
      const missing = await transport.fetchActivityEvents();
      expect(missing.kind).toBe("error");
      if (missing.kind === "error") {
        expect(missing.error.code).toBe("invalid_response");
      }

      host.eventsHandler = () => ({
        status: 403,
        bodyText: JSON.stringify({
          error: {
            code: "forbidden",
            message: `denied ${SECRET}`,
            retryable: false,
          },
        }),
      });
      const denied = await transport.fetchActivityEvents();
      expect(denied.kind).toBe("error");
      if (denied.kind === "error") {
        expect(denied.error).toEqual({
          code: "forbidden",
          message: "denied [redacted]",
          retryable: false,
          generic: false,
        });
        expect(JSON.stringify(denied.error)).not.toContain(SECRET);
      }

      host.eventsHandler = () => ({
        status: 200,
        bodyText: `not-json ${SECRET}`,
      });
      const malformed = await transport.fetchActivityEvents();
      expect(malformed.kind).toBe("error");
      if (malformed.kind === "error") {
        expect(malformed.error.code).toBe("invalid_response");
        expect(malformed.error.retryable).toBe(true);
        expect(malformed.error.generic).toBe(true);
        expect(malformed.error.message).not.toContain(SECRET);
      }
      expect(store.getState().activityEvents).toEqual([]);
    } finally {
      await transport.stop();
    }
  });

  test("WS visible app-level events advance seq and append activity entries", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitFrame(
        appActivityEventFrame(1, "task_created", {
          refs: { projectId: PROJECT_ID, taskId: TASK_ID },
          payload: {
            projectId: PROJECT_ID,
            taskId: TASK_ID,
            taskKey: "CORE-1",
            taskTitle: "Created task",
            status: "open",
          },
        }),
      );
      socket.emitFrame(
        appActivityEventFrame(2, "drone_reported", {
          refs: { projectId: PROJECT_ID, taskId: TASK_ID, droneId: DRONE_ID },
          payload: {
            projectId: PROJECT_ID,
            taskId: TASK_ID,
            droneId: DRONE_ID,
            outcome: "done",
            summary: "Reported",
          },
        }),
      );
      await waitFor(
        () =>
          store.getState().seq === 2 &&
          store.getState().activityEvents.length === 2,
      );
      const state = store.getState();
      expect(state.snapshot?.seq).toBe(2);
      expect(state.activityEvents.map((event) => event.seq)).toEqual([1, 2]);
      expect(state.activityEvents.map((event) => event.type)).toEqual([
        "task_created",
        "drone_reported",
      ]);
      expect(state.activityEvents.every((event) => event.visible)).toBe(true);
      expect(state.resyncCount).toBe(0);
    } finally {
      await transport.stop();
    }
  });

  test("WS quiet app-level events advance seq without adding activity entries", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitFrame(
        appActivityEventFrame(1, "card_read", {
          refs: { cardId: CARD_ID },
          payload: { cardId: CARD_ID },
        }),
      );
      socket.emitFrame(
        appActivityEventFrame(2, "drone_steered", {
          refs: { droneId: DRONE_ID },
          payload: { droneId: DRONE_ID },
        }),
      );
      await waitFor(() => store.getState().seq === 2);
      expect(store.getState().activityEvents).toEqual([]);
      expect(store.getState().snapshot?.seq).toBe(2);
      expect(store.getState().resyncCount).toBe(0);
    } finally {
      await transport.stop();
    }
  });

  test("WS unknown event types still request resync", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const first = await waitForSocket(host, 0);
      first.emitFrame(welcomeFrame());
      await waitForLive(store);

      first.emitFrame(appActivityEventFrame(1, "unknown_hub_event"));
      await waitFor(
        () =>
          store.getState().resyncCount === 1 &&
          host.snapshotFetchCount === 2,
      );
      expect(store.getState().lastResyncReason).toContain("unknown_event_type");
      expect(store.getState().activityEvents).toEqual([]);
    } finally {
      await transport.stop();
    }
  });

  test("WS generated card events still update cards and append activity entries", async () => {
    const host = new FakeHost();
    const store = createViewStore();
    const transport = createHubTransport({ host, store, reconnectDelayMs: 5 });

    try {
      transport.start();
      const socket = await waitForSocket(host, 0);
      socket.emitFrame(welcomeFrame());
      await waitForLive(store);

      socket.emitFrame({
        kind: "event",
        event: {
          seq: 1,
          type: "card_created",
          actor: { kind: "host" },
          createdAt: TIMESTAMP,
          refs: {
            projectId: PROJECT_ID,
            taskId: null,
            droneId: null,
            cardId: CARD_ID,
            sessionId: null,
          },
          payload: {
            cardId: CARD_ID,
            revisionId: REVISION_A,
            title: "Live card",
            status: CardStatus.Open,
          },
        },
      });
      await waitFor(
        () =>
          store.getState().seq === 1 &&
          store.getState().cards.length === 1 &&
          store.getState().activityEvents.length === 1,
      );
      expect(store.getState().cards[0]?.id).toBe(CARD_ID);
      expect(store.getState().cards[0]?.title).toBe("Live card");
      expect(store.getState().activityEvents[0]).toMatchObject({
        seq: 1,
        type: "card_created",
        visible: true,
        payload: {
          projectId: PROJECT_ID,
          cardId: CARD_ID,
          cardTitle: "Live card",
          cardStatus: CardStatus.Open,
        },
      });
      expect(store.getState().resyncCount).toBe(0);
    } finally {
      await transport.stop();
    }
  });
});
