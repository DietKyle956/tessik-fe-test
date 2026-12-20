import { describe, expect, test } from "bun:test";

import {
  ClientFrameKind,
  decodeHelloFrame,
  type Command,
  type Snapshot,
} from "../contract/generated";
import { createViewStore } from "../view/viewStore";
import type { ViewErrorInfo, ViewStore } from "../view/viewStore";
import type {
  HubHost,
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
