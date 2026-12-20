import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { CardFrameRegistry, FrameMountError } from "../src/frames/loopbackServer";
import { assertBridgeHashPinned } from "./check-bridge";

const FRAMES_PREFIX = "/__tessik/frames";
const MOUNT_BODY_LIMIT_BYTES = 128 * 1024;
const SAFE_RAW_ID = /^(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+$/;
const SAFE_DECODED_ID = /^[A-Za-z0-9._~-]+$/;
const NONRESPONSIVE_PROBE =
  "<!doctype html><html><body><p>Non-responsive frame probe</p></body></html>";

type FrameNext = (err?: unknown) => void;

type FrameMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: FrameNext,
) => void;

type BodyReadResult =
  | { kind: "ok"; text: string }
  | { kind: "too_large" }
  | { kind: "aborted" };

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent || res.writableEnded || res.destroyed) {
    return;
  }
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function sendEmpty(res: ServerResponse, status: number): void {
  if (res.headersSent || res.writableEnded || res.destroyed) {
    return;
  }
  res.statusCode = status;
  res.setHeader("Cache-Control", "no-store");
  res.end();
}

function sendInvalidMountRequest(res: ServerResponse): void {
  sendJson(res, 400, {
    error: {
      code: "invalid_request",
      message: "invalid frame mount request",
    },
  });
}

function isMountRequest(value: unknown): value is { documentId: string; body: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record.documentId === "string" && typeof record.body === "string";
}

function readRequestBody(req: IncomingMessage, limitBytes: number): Promise<BodyReadResult> {
  return new Promise((resolve) => {
    if (req.aborted || req.destroyed) {
      resolve({ kind: "aborted" });
      return;
    }

    let settled = false;
    let totalBytes = 0;
    let oversized = false;
    const chunks: Buffer[] = [];

    const finish = (result: BodyReadResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("aborted", onAborted);
      req.removeListener("close", onClose);
      // Keep onError attached so late stream errors are still swallowed.
      resolve(result);
    };

    const onData = (chunk: Buffer): void => {
      if (settled || oversized) {
        return;
      }
      totalBytes += chunk.length;
      if (totalBytes > limitBytes) {
        oversized = true;
        chunks.length = 0;
        finish({ kind: "too_large" });
        req.resume();
        return;
      }
      chunks.push(chunk);
    };

    const onEnd = (): void => {
      if (!settled) {
        finish({ kind: "ok", text: Buffer.concat(chunks).toString("utf8") });
      }
    };

    const onAborted = (): void => {
      finish({ kind: "aborted" });
    };

    const onClose = (): void => {
      if (!req.complete) {
        finish({ kind: "aborted" });
      }
    };

    const onError = (): void => {
      finish({ kind: "aborted" });
    };

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("aborted", onAborted);
    req.on("close", onClose);
    req.on("error", onError);
  });
}

async function handleMount(
  req: IncomingMessage,
  res: ServerResponse,
  registry: CardFrameRegistry,
): Promise<void> {
  const bodyResult = await readRequestBody(req, MOUNT_BODY_LIMIT_BYTES);
  if (bodyResult.kind === "aborted") {
    return;
  }
  if (bodyResult.kind === "too_large") {
    sendJson(res, 413, {
      error: {
        code: "payload_too_large",
        message: "request body too large",
      },
    });
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyResult.text);
  } catch {
    sendInvalidMountRequest(res);
    return;
  }

  if (!isMountRequest(parsed)) {
    sendInvalidMountRequest(res);
    return;
  }

  try {
    const mounted = await registry.mount({
      documentId: parsed.documentId,
      body: parsed.body,
    });
    sendJson(res, 200, { id: mounted.id, url: mounted.url });
  } catch (error) {
    if (error instanceof FrameMountError) {
      if (error.code === "policy" || error.code === "invalid_asset") {
        sendJson(res, 400, {
          error: { code: error.code, message: error.message },
        });
        return;
      }
      if (error.code === "frame_limit_reached") {
        sendJson(res, 409, {
          error: {
            code: "frame_limit_reached",
            message: "mounted card frame limit reached",
          },
        });
        return;
      }
    }
    sendJson(res, 500, {
      error: { code: "mount_failed", message: "frame mount failed" },
    });
  }
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  next: FrameNext,
  registry: CardFrameRegistry,
): Promise<void> {
  const rawUrl = req.url ?? "";
  const queryIndex = rawUrl.indexOf("?");
  const path = queryIndex === -1 ? rawUrl : rawUrl.slice(0, queryIndex);

  if (path !== FRAMES_PREFIX && !path.startsWith(`${FRAMES_PREFIX}/`)) {
    next();
    return;
  }

  res.on("error", () => {});

  const method = req.method ?? "";

  if (method === "POST" && path === `${FRAMES_PREFIX}/mount`) {
    await handleMount(req, res, registry);
    return;
  }

  if (method === "POST" && path === `${FRAMES_PREFIX}/unmount-all`) {
    await registry.shutdownAll();
    sendEmpty(res, 204);
    return;
  }

  if (method === "GET" && path === `${FRAMES_PREFIX}/nonresponsive`) {
    if (res.headersSent || res.writableEnded || res.destroyed) {
      return;
    }
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(NONRESPONSIVE_PROBE);
    return;
  }

  if (method === "DELETE" && path.startsWith(`${FRAMES_PREFIX}/`)) {
    const rawId = path.slice(FRAMES_PREFIX.length + 1);
    if (rawId.length === 0 || rawId.includes("/") || !SAFE_RAW_ID.test(rawId)) {
      next();
      return;
    }
    let decodedId: string;
    try {
      decodedId = decodeURIComponent(rawId);
    } catch {
      next();
      return;
    }
    if (!SAFE_DECODED_ID.test(decodedId)) {
      next();
      return;
    }
    const removed = await registry.unmount(decodedId);
    if (removed) {
      sendEmpty(res, 204);
    } else {
      sendJson(res, 404, {
        error: { code: "not_found", message: "not found" },
      });
    }
    return;
  }

  next();
}

function createFrameMiddleware(registry: CardFrameRegistry): FrameMiddleware {
  return (req, res, next) => {
    void handleRequest(req, res, next, registry).catch(() => {
      sendJson(res, 500, {
        error: { code: "internal_error", message: "internal server error" },
      });
    });
  };
}

function registerShutdownOnClose(
  httpServer: { on: (event: "close", listener: () => void) => unknown },
  registry: CardFrameRegistry,
): void {
  httpServer.on("close", () => {
    void registry.shutdownAll().catch(() => {});
  });
}

export function frameDevServer(): Plugin {
  const registry = new CardFrameRegistry();
  const middleware = createFrameMiddleware(registry);

  return {
    name: "tessik-frame-dev-server",
    buildStart() {
      assertBridgeHashPinned();
    },
    configureServer(server) {
      assertBridgeHashPinned();
      server.middlewares.use(middleware);
      if (server.httpServer) {
        registerShutdownOnClose(server.httpServer, registry);
      }
    },
    configurePreviewServer(server) {
      assertBridgeHashPinned();
      server.middlewares.use(middleware);
      registerShutdownOnClose(server.httpServer, registry);
    },
  };
}
