import { describe, expect, test } from "bun:test";

import {
  createTauriHubHost,
  type HubWebSocketCloseInfo,
  type TauriHostBindings,
} from "./hubHost";

type RawMessage = { type: string; data: unknown };
type RawSocket = {
  addListener(cb: (message: RawMessage) => void): () => void;
  send(message: string): Promise<void> | void;
  disconnect(): Promise<void> | void;
};

function createRawSocket() {
  let listener: ((message: RawMessage) => void) | null = null;
  const sent: string[] = [];
  let disconnectCount = 0;
  let disposedCount = 0;
  const raw: RawSocket = {
    addListener(cb) {
      listener = cb;
      return () => {
        if (listener === cb) {
          listener = null;
        }
        disposedCount += 1;
      };
    },
    send(message) {
      sent.push(message);
    },
    disconnect() {
      disconnectCount += 1;
    },
  };
  return {
    raw,
    sent,
    emit(message: RawMessage) {
      listener?.(message);
    },
    get disconnectCount() {
      return disconnectCount;
    },
    get disposedCount() {
      return disposedCount;
    },
    hasListener() {
      return listener !== null;
    },
  };
}

describe("createTauriHubHost", () => {
  test("can be created at module load without touching Tauri bindings", () => {
    const host = createTauriHubHost();
    expect(typeof host.readHubConfig).toBe("function");
    expect(typeof host.fetch).toBe("function");
    expect(typeof host.fetchBytes).toBe("function");
    expect(typeof host.connectWebSocket).toBe("function");
  });

  test("readHubConfig invokes the read_hub_config command", async () => {
    const commands: string[] = [];
    const response = { baseUrl: "http://127.0.0.1:8787", token: "secret" };
    const host = createTauriHubHost({
      invoke: async (command) => {
        commands.push(command);
        return response;
      },
    });

    expect(await host.readHubConfig()).toEqual(response);
    expect(commands).toEqual(["read_hub_config"]);
  });

  test("fetch forwards method, copied headers, body, and reads response text", async () => {
    const calls: Array<{
      input: string;
      init: { method: string; headers: Record<string, string>; body?: string };
    }> = [];
    const host = createTauriHubHost({
      fetch: async (input, init) => {
        calls.push({ input, init });
        return {
          status: 201,
          text: async () => '{"ok":true}',
        };
      },
    });

    const headers = Object.freeze({ Authorization: "Bearer secret-token" });
    const response = await host.fetch({
      method: "POST",
      url: "http://127.0.0.1:8787/api/commands",
      headers,
      body: '{"commandId":"id"}',
    });

    expect(response).toEqual({ status: 201, bodyText: '{"ok":true}' });
    expect(calls).toHaveLength(1);
    const call = calls[0];
    if (call === undefined) {
      throw new Error("expected fetch to be called");
    }
    expect(call.input).toBe("http://127.0.0.1:8787/api/commands");
    expect(call.init).toEqual({
      method: "POST",
      headers: { Authorization: "Bearer secret-token" },
      body: '{"commandId":"id"}',
    });
    expect(call.init.headers).not.toBe(headers);
  });

  test("fetch omits the body for requests without one", async () => {
    const captured: {
      init: {
        method: string;
        headers: Record<string, string>;
        body?: string;
      } | null;
      hadBody: boolean;
    } = { init: null, hadBody: true };
    const host = createTauriHubHost({
      fetch: async (_input, init) => {
        captured.init = init;
        captured.hadBody = "body" in init;
        return { status: 200, text: async () => "{}" };
      },
    });

    await host.fetch({
      method: "GET",
      url: "http://127.0.0.1:8787/api/snapshot",
      headers: { Accept: "application/json" },
    });

    expect(captured.init).toEqual({
      method: "GET",
      headers: { Accept: "application/json" },
    });
    expect(captured.hadBody).toBe(false);
  });

  test("fetchBytes forwards method, copied headers, body, bytes, and content type", async () => {
    const calls: Array<{
      input: string;
      init: { method: string; headers: Record<string, string>; body?: string };
    }> = [];
    const bytes = Uint8Array.from([0, 1, 127, 255]);
    const host = createTauriHubHost({
      fetchBytes: async (input, init) => {
        calls.push({ input, init });
        return {
          status: 200,
          arrayBuffer: async () => bytes.buffer.slice(0) as ArrayBuffer,
          headers: {
            get: (name) =>
              name.toLowerCase() === "content-type" ? "image/png" : null,
          },
        };
      },
    });

    const headers = Object.freeze({ Authorization: "Bearer secret-token" });
    expect(host.fetchBytes).toBeDefined();
    const response = await host.fetchBytes?.({
      method: "POST",
      url: "http://127.0.0.1:8787/api/artifacts/art-1",
      headers,
      body: '{"ok":true}',
    });

    expect(response).toEqual({
      status: 200,
      bodyBytes: bytes,
      contentType: "image/png",
    });
    expect(calls).toHaveLength(1);
    const call = calls[0];
    if (call === undefined) {
      throw new Error("expected fetchBytes to be called");
    }
    expect(call.input).toBe("http://127.0.0.1:8787/api/artifacts/art-1");
    expect(call.init).toEqual({
      method: "POST",
      headers: { Authorization: "Bearer secret-token" },
      body: '{"ok":true}',
    });
    expect(call.init.headers).not.toBe(headers);
  });

  test("fetchBytes decodes bodyText for non-200 responses and omits missing content type", async () => {
    const host = createTauriHubHost({
      fetchBytes: async () => ({
        status: 404,
        arrayBuffer: async () =>
          new TextEncoder()
            .encode('{"error":{"code":"not_found"}}')
            .buffer.slice(0) as ArrayBuffer,
      }),
    });

    const response = await host.fetchBytes?.({
      method: "GET",
      url: "http://127.0.0.1:8787/api/artifacts/missing",
      headers: { Accept: "application/json" },
    });

    expect(response?.status).toBe(404);
    expect(response?.bodyText).toBe('{"error":{"code":"not_found"}}');
    expect(response?.contentType).toBeUndefined();
    expect("contentType" in (response ?? {})).toBe(false);
  });

  test("connectWebSocket forwards URL and copied headers and adapts plugin messages", async () => {
    const rawSocket = createRawSocket();
    const connections: Array<{ url: string; headers: Record<string, string> }> =
      [];
    const connectWebSocket: TauriHostBindings["connectWebSocket"] = async (
      url,
      config,
    ) => {
      connections.push({ url, headers: config.headers });
      return rawSocket.raw;
    };
    const host = createTauriHubHost({ connectWebSocket });

    const headers = Object.freeze({ Authorization: "Bearer secret-token" });
    const connection = await host.connectWebSocket({
      url: "ws://127.0.0.1:8787/ws",
      headers,
    });

    expect(connections).toEqual([
      {
        url: "ws://127.0.0.1:8787/ws",
        headers: { Authorization: "Bearer secret-token" },
      },
    ]);
    expect(connections[0]?.headers).not.toBe(headers);

    const messages: Array<string | Uint8Array> = [];
    const closes: HubWebSocketCloseInfo[] = [];
    const disposeMessage = connection.onMessage((data) => {
      messages.push(data);
    });
    const disposeClose = connection.onClose((info) => {
      closes.push(info);
    });

    await connection.send("hello");
    expect(rawSocket.sent).toEqual(["hello"]);

    rawSocket.emit({ type: "Text", data: "frame-text" });
    rawSocket.emit({ type: "Binary", data: [0, 1, 255] });
    rawSocket.emit({ type: "Ping", data: [1] });
    rawSocket.emit({ type: "Pong", data: [2] });

    expect(messages).toHaveLength(2);
    expect(messages[0]).toBe("frame-text");
    expect(messages[1]).toBeInstanceOf(Uint8Array);
    expect(Array.from(messages[1] as Uint8Array)).toEqual([0, 1, 255]);

    rawSocket.emit({
      type: "Close",
      data: { code: 1000, reason: "normal" },
    });
    rawSocket.emit({
      type: "Close",
      data: { code: 1001, reason: "second" },
    });
    expect(closes).toEqual([{ code: 1000, reason: "normal", clean: true }]);

    disposeMessage();
    rawSocket.emit({ type: "Text", data: "ignored-after-dispose" });
    expect(messages).toHaveLength(2);

    disposeClose();
    await connection.close();
    expect(rawSocket.disconnectCount).toBe(1);
  });

  test("notifies close once for a connection failure and honours disposers", async () => {
    const firstRaw = createRawSocket();
    const firstHost = createTauriHubHost({
      connectWebSocket: async () => firstRaw.raw,
    });
    const firstConnection = await firstHost.connectWebSocket({
      url: "ws://127.0.0.1:8787/ws",
      headers: { Authorization: "Bearer secret-token" },
    });

    const disposedCloses: HubWebSocketCloseInfo[] = [];
    const dispose = firstConnection.onClose((info) => {
      disposedCloses.push(info);
    });
    dispose();
    firstRaw.emit({ type: "Close", data: null });
    expect(disposedCloses).toEqual([]);

    const secondRaw = createRawSocket();
    const secondHost = createTauriHubHost({
      connectWebSocket: async () => secondRaw.raw,
    });
    const secondConnection = await secondHost.connectWebSocket({
      url: "ws://127.0.0.1:8787/ws",
      headers: { Authorization: "Bearer secret-token" },
    });

    const closes: HubWebSocketCloseInfo[] = [];
    secondConnection.onClose((info) => {
      closes.push(info);
    });
    secondRaw.emit({ type: "Close", data: null });
    secondRaw.emit({ type: "Close", data: { code: 1011, reason: "late" } });
    expect(closes).toEqual([
      { code: undefined, reason: undefined, clean: false },
    ]);
  });
});
