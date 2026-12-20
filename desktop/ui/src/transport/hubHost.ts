import { READ_HUB_CONFIG_COMMAND } from "./hubConfig";

export interface HubHttpRequest {
  method: "GET" | "POST";
  url: string;
  headers: Readonly<Record<string, string>>;
  body?: string;
}

export interface HubHttpResponse {
  status: number;
  bodyText: string;
}

export interface HubHttpBytesResponse {
  status: number;
  bodyBytes: Uint8Array;
  contentType?: string;
  bodyText?: string;
}

export interface HubWebSocketRequest {
  url: string;
  headers: Readonly<Record<string, string>>;
}

export interface HubWebSocketCloseInfo {
  code?: number;
  reason?: string;
  clean?: boolean;
}

export interface HubWebSocketConnection {
  send(data: string): Promise<void> | void;
  close(): Promise<void> | void;
  onMessage(listener: (data: string | Uint8Array) => void): () => void;
  onClose(listener: (info: HubWebSocketCloseInfo) => void): () => void;
}

export interface HubHost {
  readHubConfig(): Promise<unknown>;
  fetch(request: HubHttpRequest): Promise<HubHttpResponse>;
  fetchBytes?(request: HubHttpRequest): Promise<HubHttpBytesResponse>;
  connectWebSocket(
    request: HubWebSocketRequest,
  ): Promise<HubWebSocketConnection>;
}

export interface TauriHostBindings {
  invoke(command: string): Promise<unknown>;
  fetch(
    input: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body?: string;
    },
  ): Promise<{ status: number; text(): Promise<string> }>;
  fetchBytes?(
    input: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body?: string;
    },
  ): Promise<{
    status: number;
    arrayBuffer(): Promise<ArrayBuffer>;
    headers?: { get(name: string): string | null };
  }>;
  connectWebSocket(
    url: string,
    config: { headers: Record<string, string> },
  ): Promise<{
    addListener(
      cb: (message: { type: string; data: unknown }) => void,
    ): () => void;
    send(message: string): Promise<void> | void;
    disconnect(): Promise<void> | void;
  }>;
}

function copyHeaders(
  headers: Readonly<Record<string, string>>,
): Record<string, string> {
  const copy: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    copy[key] = value;
  }
  return copy;
}

// Tauri plugin modules are loaded lazily inside each method: static imports
// touch Tauri window stubs at module evaluation and would break Bun/SSR.
const defaultBindings: TauriHostBindings = {
  async invoke(command: string): Promise<unknown> {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke(command);
  },
  async fetch(
    input: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body?: string;
    },
  ): Promise<{ status: number; text(): Promise<string> }> {
    const { fetch } = await import("@tauri-apps/plugin-http");
    const requestInit: {
      method: string;
      headers: Record<string, string>;
      body?: string;
    } = {
      method: init.method,
      headers: init.headers,
    };
    if (init.body !== undefined) {
      requestInit.body = init.body;
    }
    const response = await fetch(input, requestInit);
    return response;
  },
  async fetchBytes(
    input: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body?: string;
    },
  ): Promise<{
    status: number;
    arrayBuffer(): Promise<ArrayBuffer>;
    headers?: { get(name: string): string | null };
  }> {
    const { fetch } = await import("@tauri-apps/plugin-http");
    const requestInit: {
      method: string;
      headers: Record<string, string>;
      body?: string;
    } = {
      method: init.method,
      headers: init.headers,
    };
    if (init.body !== undefined) {
      requestInit.body = init.body;
    }
    const response = await fetch(input, requestInit);
    return {
      status: response.status,
      arrayBuffer: () => response.arrayBuffer(),
      headers: {
        get: (name: string) => response.headers?.get(name) ?? null,
      },
    };
  },
  async connectWebSocket(
    url: string,
    config: { headers: Record<string, string> },
  ): Promise<{
    addListener(
      cb: (message: { type: string; data: unknown }) => void,
    ): () => void;
    send(message: string): Promise<void> | void;
    disconnect(): Promise<void> | void;
  }> {
    const module = await import("@tauri-apps/plugin-websocket");
    const WebSocket = module.default;
    return WebSocket.connect(url, { headers: config.headers });
  },
};

export function createTauriHubHost(
  bindings: Partial<TauriHostBindings> = {},
): HubHost {
  const invokeBinding = bindings.invoke ?? defaultBindings.invoke;
  const fetchBinding = bindings.fetch ?? defaultBindings.fetch;
  const fetchBytesBinding =
    bindings.fetchBytes ??
    defaultBindings.fetchBytes ??
    (async (
      _input: string,
      _init: {
        method: string;
        headers: Record<string, string>;
        body?: string;
      },
    ): Promise<{
      status: number;
      arrayBuffer(): Promise<ArrayBuffer>;
      headers?: { get(name: string): string | null };
    }> => {
      throw new Error("fetchBytes binding unavailable");
    });
  const connectBinding =
    bindings.connectWebSocket ?? defaultBindings.connectWebSocket;

  return {
    async readHubConfig(): Promise<unknown> {
      return invokeBinding(READ_HUB_CONFIG_COMMAND);
    },

    async fetch(request: HubHttpRequest): Promise<HubHttpResponse> {
      const init: {
        method: string;
        headers: Record<string, string>;
        body?: string;
      } = {
        method: request.method,
        headers: copyHeaders(request.headers),
      };
      if (request.body !== undefined) {
        init.body = request.body;
      }
      const response = await fetchBinding(request.url, init);
      const bodyText = await response.text();
      return {
        status: response.status,
        bodyText,
      };
    },

    async fetchBytes(
      request: HubHttpRequest,
    ): Promise<HubHttpBytesResponse> {
      const init: {
        method: string;
        headers: Record<string, string>;
        body?: string;
      } = {
        method: request.method,
        headers: copyHeaders(request.headers),
      };
      if (request.body !== undefined) {
        init.body = request.body;
      }
      const response = await fetchBytesBinding(request.url, init);
      const bodyBytes = new Uint8Array(await response.arrayBuffer());
      const contentType = response.headers?.get("content-type") ?? undefined;
      const result: HubHttpBytesResponse = {
        status: response.status,
        bodyBytes,
        ...(contentType !== undefined ? { contentType } : {}),
      };
      if (response.status !== 200) {
        result.bodyText = new TextDecoder().decode(bodyBytes);
      }
      return result;
    },

    async connectWebSocket(
      request: HubWebSocketRequest,
    ): Promise<HubWebSocketConnection> {
      const raw = await connectBinding(request.url, {
        headers: copyHeaders(request.headers),
      });

      const messageListeners = new Set<(data: string | Uint8Array) => void>();
      const closeListeners = new Set<(info: HubWebSocketCloseInfo) => void>();
      let closed = false;

      function notifyClose(info: HubWebSocketCloseInfo): void {
        if (closed) {
          return;
        }
        closed = true;
        for (const listener of [...closeListeners]) {
          listener(info);
        }
      }

      raw.addListener((message) => {
        switch (message.type) {
          case "Text": {
            if (typeof message.data === "string") {
              for (const listener of [...messageListeners]) {
                listener(message.data);
              }
            }
            return;
          }
          case "Binary": {
            let bytes: Uint8Array | null = null;
            if (Array.isArray(message.data)) {
              bytes = Uint8Array.from(message.data as number[]);
            } else if (message.data instanceof Uint8Array) {
              bytes = message.data;
            }
            if (bytes !== null) {
              for (const listener of [...messageListeners]) {
                listener(bytes);
              }
            }
            return;
          }
          case "Close": {
            const data = message.data;
            if (typeof data === "object" && data !== null) {
              const frame = data as { code?: unknown; reason?: unknown };
              const code =
                typeof frame.code === "number" ? frame.code : undefined;
              const reason =
                typeof frame.reason === "string" ? frame.reason : undefined;
              notifyClose({
                code,
                reason,
                clean: code === 1000,
              });
            } else {
              notifyClose({
                code: undefined,
                reason: undefined,
                clean: false,
              });
            }
            return;
          }
          case "Error": {
            const data = message.data;
            const reason =
              typeof data === "string"
                ? data
                : data instanceof Error
                  ? data.message
                  : undefined;
            notifyClose({
              code: undefined,
              reason,
              clean: false,
            });
            return;
          }
          case "Ping":
          case "Pong":
          default:
            return;
        }
      });

      return {
        send(data: string): Promise<void> | void {
          return raw.send(data);
        },
        close(): Promise<void> | void {
          return raw.disconnect();
        },
        onMessage(listener: (data: string | Uint8Array) => void): () => void {
          messageListeners.add(listener);
          return () => {
            messageListeners.delete(listener);
          };
        },
        onClose(listener: (info: HubWebSocketCloseInfo) => void): () => void {
          closeListeners.add(listener);
          return () => {
            closeListeners.delete(listener);
          };
        },
      };
    },
  };
}
