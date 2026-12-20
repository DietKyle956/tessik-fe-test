import {
  randomBytes as nodeRandomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { Server, Socket } from "node:net";
import { createServer } from "node:net";

import {
  assembleFrameDocument,
  CARD_MOUNTED_FRAMES_MAX,
  FRAME_PATH_TOKEN_BYTES,
  FramePolicyError,
  type FrameAsset,
} from "./framePolicy";

export type FrameMountErrorCode =
  | "frame_limit_reached"
  | "policy"
  | "bind_failed"
  | "token_failed"
  | "server_failed"
  | "invalid_asset";

export class FrameMountError extends Error {
  readonly code: FrameMountErrorCode;

  constructor(code: FrameMountErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "FrameMountError";
    this.code = code;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

export interface MountedFrameHandle {
  readonly id: string;
  readonly documentId: string;
  readonly port: number;
  readonly url: string;
  shutdown(): Promise<void>;
}

export interface CardFrameRegistryOptions {
  maxMounted?: number;
  randomBytes?: (count: number) => Uint8Array;
  held?: boolean;
}

export interface MountFrameParams {
  documentId: string;
  body: string;
  assets?: readonly FrameAsset[];
}

interface AssetEntry {
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

interface MountedRecord {
  readonly id: string;
  readonly documentId: string;
  readonly port: number;
  readonly url: string;
  shutdown(): Promise<void>;
}

type ResolvedRoute =
  | { readonly kind: "document" }
  | { readonly kind: "asset"; readonly asset: AssetEntry }
  | null;

const ASSET_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const PRINTABLE_ASCII_PATTERN = /^[\x20-\x7e]+$/;

const NOT_FOUND_BODY = "not found";
const NOT_FOUND_BODY_BYTES = Buffer.from(NOT_FOUND_BODY, "utf8");

const MAX_HEADER_BYTES = 32 * 1024;
const SOCKET_IDLE_TIMEOUT_MS = 5000;
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HTTP_VERSION_PATTERN = /^HTTP\/1\.[01]$/;

const RAW_NOT_FOUND_RESPONSE = Buffer.concat([
  Buffer.from(
    [
      "HTTP/1.1 404 Not Found",
      "content-type: text/plain; charset=utf-8",
      "content-length: " + String(NOT_FOUND_BODY_BYTES.byteLength),
      "x-content-type-options: nosniff",
      "cache-control: no-store",
      "referrer-policy: no-referrer",
      "connection: close",
      "",
      "",
    ].join("\r\n"),
    "latin1",
  ),
  NOT_FOUND_BODY_BYTES,
]);

function invalidAssetError(): FrameMountError {
  return new FrameMountError("invalid_asset", "frame asset is invalid");
}

function validateAssets(
  assets: readonly FrameAsset[] | undefined,
): Map<string, AssetEntry> {
  const result = new Map<string, AssetEntry>();
  if (assets === undefined) {
    return result;
  }
  if (!Array.isArray(assets)) {
    throw invalidAssetError();
  }
  for (const asset of assets) {
    if (!asset || typeof asset !== "object") {
      throw invalidAssetError();
    }
    const name = asset.name;
    const contentType = asset.contentType;
    const bytes = asset.bytes;
    if (typeof name !== "string" || !ASSET_NAME_PATTERN.test(name)) {
      throw invalidAssetError();
    }
    if (result.has(name)) {
      throw invalidAssetError();
    }
    if (
      typeof contentType !== "string" ||
      contentType.length === 0 ||
      contentType.trim().length === 0 ||
      !PRINTABLE_ASCII_PATTERN.test(contentType)
    ) {
      throw invalidAssetError();
    }
    if (!(bytes instanceof Uint8Array)) {
      throw invalidAssetError();
    }
    result.set(name, {
      contentType,
      bytes: new Uint8Array(bytes),
    });
  }
  return result;
}

export function createPathToken(
  randomBytes: (count: number) => Uint8Array = (count) =>
    nodeRandomBytes(count),
): string {
  const bytes = randomBytes(FRAME_PATH_TOKEN_BYTES);
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength !== FRAME_PATH_TOKEN_BYTES
  ) {
    throw new Error("frame path token source returned invalid bytes");
  }
  return Buffer.from(bytes).toString("base64url");
}

function tokenMatches(candidate: string, token: string): boolean {
  const candidateBytes = Buffer.from(candidate, "utf8");
  const tokenBytes = Buffer.from(token, "utf8");
  if (candidateBytes.byteLength !== tokenBytes.byteLength) {
    return false;
  }
  return timingSafeEqual(candidateBytes, tokenBytes);
}

function resolveRoute(
  rawUrl: string | undefined,
  token: string,
  assets: Map<string, AssetEntry>,
): ResolvedRoute {
  if (typeof rawUrl !== "string" || rawUrl.length === 0) {
    return null;
  }
  if (
    rawUrl[0] !== "/" ||
    rawUrl.includes("?") ||
    rawUrl.includes("#") ||
    rawUrl.includes("%") ||
    rawUrl.includes("//") ||
    rawUrl.includes("\\")
  ) {
    return null;
  }
  const segments = rawUrl.slice(1).split("/");
  for (const segment of segments) {
    if (segment === "." || segment === "..") {
      return null;
    }
  }
  const tokenSegment = segments[0];
  if (!tokenMatches(tokenSegment, token)) {
    return null;
  }
  if (segments.length === 1) {
    return { kind: "document" };
  }
  if (segments.length === 2) {
    const assetName = segments[1];
    if (assetName.length === 0) {
      return null;
    }
    const asset = assets.get(assetName);
    if (asset === undefined) {
      return null;
    }
    return { kind: "asset", asset };
  }
  return null;
}

interface ParsedRequestHead {
  readonly method: string;
  readonly target: string;
  readonly hostCount: number;
  readonly hostValue: string;
}

function parseRequestHead(head: Buffer): ParsedRequestHead | null {
  const text = head.toString("latin1");
  const lines = text.split("\r\n");
  if (lines.length === 0) {
    return null;
  }
  const requestLine = lines[0]!;
  const parts = requestLine.split(" ");
  if (parts.length < 3) {
    return null;
  }
  const method = parts[0]!;
  const target = parts[1]!;
  const version = parts[2]!;
  if (
    method.length === 0 ||
    target.length === 0 ||
    !HTTP_VERSION_PATTERN.test(version)
  ) {
    return null;
  }
  let hostCount = 0;
  let hostValue = "";
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(":");
    if (colon <= 0) {
      return null;
    }
    const name = line.slice(0, colon);
    if (!HEADER_NAME_PATTERN.test(name)) {
      return null;
    }
    if (name.toLowerCase() === "host") {
      hostCount += 1;
      hostValue = line.slice(colon + 1).trim();
    }
  }
  return { method, target, hostCount, hostValue };
}

function buildRawResponse(
  statusLine: string,
  headers: ReadonlyArray<readonly [string, string]>,
  body: Buffer,
): Buffer {
  const lines = [statusLine];
  for (const [name, value] of headers) {
    lines.push(`${name}: ${value}`);
  }
  lines.push("connection: close", "", "");
  return Buffer.concat([Buffer.from(lines.join("\r\n"), "latin1"), body]);
}

function buildDocumentResponse(html: string, csp: string): Buffer {
  const bodyBytes = Buffer.from(html, "utf8");
  return buildRawResponse(
    "HTTP/1.1 200 OK",
    [
      ["content-type", "text/html; charset=utf-8"],
      ["content-security-policy", csp],
      ["x-content-type-options", "nosniff"],
      ["cache-control", "no-store"],
      ["referrer-policy", "no-referrer"],
      ["content-length", String(bodyBytes.byteLength)],
    ],
    bodyBytes,
  );
}

function buildAssetResponse(asset: AssetEntry): Buffer {
  return buildRawResponse(
    "HTTP/1.1 200 OK",
    [
      ["content-type", asset.contentType],
      ["x-content-type-options", "nosniff"],
      ["cache-control", "no-store"],
      ["referrer-policy", "no-referrer"],
      ["content-length", String(asset.bytes.byteLength)],
    ],
    Buffer.from(asset.bytes),
  );
}

function endSocketWithResponse(
  socket: Socket,
  response: Buffer,
  destroy: boolean,
): void {
  try {
    if (destroy) {
      socket.end(response, () => {
        try {
          socket.destroy();
        } catch {
          // Ignore teardown errors.
        }
      });
      return;
    }
    socket.end(response);
  } catch {
    try {
      socket.destroy();
    } catch {
      // Ignore teardown errors.
    }
  }
}

function listenOnLoopback(server: Server): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const cleanup = (): void => {
      server.off("error", onError);
      server.off("listening", onListening);
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const onListening = (): void => {
      cleanup();
      const address = server.address();
      if (
        address === null ||
        typeof address === "string" ||
        address.address !== "127.0.0.1" ||
        !Number.isInteger(address.port) ||
        address.port <= 0
      ) {
        reject(new Error("frame server did not bind loopback address"));
        return;
      }
      resolve(address.port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    try {
      server.listen({ host: "127.0.0.1", port: 0 });
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

function closeServerQuietly(server: Server, sockets: Set<Socket>): void {
  for (const socket of sockets) {
    try {
      socket.destroy();
    } catch {
      // Ignore teardown errors.
    }
  }
  sockets.clear();
  try {
    server.close();
  } catch {
    // Ignore close errors when the server was never listening.
  }
}

export class CardFrameRegistry {
  private readonly maxMounted: number;
  private readonly randomBytes: ((count: number) => Uint8Array) | undefined;
  private readonly held: boolean;
  private activeCount = 0;
  private readonly records = new Map<string, MountedRecord>();

  constructor(options: CardFrameRegistryOptions = {}) {
    this.maxMounted = options.maxMounted ?? CARD_MOUNTED_FRAMES_MAX;
    this.randomBytes = options.randomBytes;
    this.held = options.held ?? true;
  }

  get mountedCount(): number {
    return this.activeCount;
  }

  async mount(params: MountFrameParams): Promise<MountedFrameHandle> {
    const assets = validateAssets(params.assets);

    if (this.activeCount >= this.maxMounted) {
      throw new FrameMountError(
        "frame_limit_reached",
        "mounted card frame limit reached",
      );
    }
    this.activeCount += 1;
    let released = false;
    const releaseSlot = (): void => {
      if (released) return;
      released = true;
      this.activeCount -= 1;
    };

    try {
      let assembled;
      try {
        assembled = assembleFrameDocument({
          documentId: params.documentId,
          body: params.body,
          vehicle: "loopback",
          held: this.held,
        });
      } catch (error) {
        if (error instanceof FramePolicyError) {
          throw new FrameMountError("policy", error.message, error);
        }
        throw new FrameMountError(
          "server_failed",
          "frame server failed",
          error,
        );
      }

      let token: string;
      try {
        token = createPathToken(this.randomBytes);
      } catch (error) {
        throw new FrameMountError(
          "token_failed",
          "frame path token generation failed",
          error,
        );
      }

      let id: string;
      try {
        id = randomUUID();
      } catch (error) {
        throw new FrameMountError(
          "server_failed",
          "frame server failed",
          error,
        );
      }

      let boundPort = 0;
      const sockets = new Set<Socket>();
      let server: Server;
      try {
        server = createServer((socket: Socket) => {
          sockets.add(socket);
          let buffer: Buffer = Buffer.alloc(0);
          let hasSentResponse = false;

          const respond = (response: Buffer, destroy: boolean): void => {
            if (hasSentResponse) return;
            hasSentResponse = true;
            buffer = Buffer.alloc(0);
            endSocketWithResponse(socket, response, destroy);
          };

          socket.setTimeout(SOCKET_IDLE_TIMEOUT_MS);
          socket.on("error", () => {
            // Ignore individual socket errors.
          });
          socket.on("close", () => {
            sockets.delete(socket);
            buffer = Buffer.alloc(0);
          });
          socket.on("timeout", () => {
            if (hasSentResponse) {
              try {
                socket.destroy();
              } catch {
                // Ignore teardown errors.
              }
              return;
            }
            respond(RAW_NOT_FOUND_RESPONSE, true);
          });
          socket.on("data", (chunk: Buffer) => {
            if (hasSentResponse) return;
            try {
              buffer =
                buffer.length === 0
                  ? Buffer.from(chunk)
                  : Buffer.concat([buffer, chunk]);
              const separator = buffer.indexOf("\r\n\r\n");
              if (separator >= 0) {
                if (separator + 4 > MAX_HEADER_BYTES) {
                  respond(RAW_NOT_FOUND_RESPONSE, true);
                  return;
                }
                const parsed = parseRequestHead(
                  buffer.subarray(0, separator),
                );
                buffer = Buffer.alloc(0);
                if (parsed === null) {
                  respond(RAW_NOT_FOUND_RESPONSE, false);
                  return;
                }
                if (
                  parsed.method !== "GET" ||
                  boundPort === 0 ||
                  parsed.hostCount !== 1 ||
                  parsed.hostValue !== `127.0.0.1:${boundPort}`
                ) {
                  respond(RAW_NOT_FOUND_RESPONSE, false);
                  return;
                }
                const route = resolveRoute(parsed.target, token, assets);
                if (route === null) {
                  respond(RAW_NOT_FOUND_RESPONSE, false);
                  return;
                }
                if (route.kind === "document") {
                  respond(
                    buildDocumentResponse(assembled.html, assembled.csp),
                    false,
                  );
                  return;
                }
                respond(buildAssetResponse(route.asset), false);
                return;
              }
              if (buffer.length >= MAX_HEADER_BYTES) {
                respond(RAW_NOT_FOUND_RESPONSE, true);
                return;
              }
            } catch {
              respond(RAW_NOT_FOUND_RESPONSE, false);
            }
          });
        });
      } catch (error) {
        throw new FrameMountError(
          "server_failed",
          "frame server failed",
          error,
        );
      }

      server.on("error", () => {
        // Keep server errors silent and contained; bind failures are
        // reported through listenOnLoopback.
      });

      try {
        boundPort = await listenOnLoopback(server);
      } catch (error) {
        closeServerQuietly(server, sockets);
        throw new FrameMountError(
          "bind_failed",
          "failed to bind frame server",
          error,
        );
      }

      const url = `http://127.0.0.1:${boundPort}/${token}`;
      let shutdownPromise: Promise<void> | null = null;
      const shutdown = (): Promise<void> => {
        if (shutdownPromise !== null) {
          return shutdownPromise;
        }
        shutdownPromise = new Promise<void>((resolve) => {
          let settled = false;
          const finish = (): void => {
            if (settled) return;
            settled = true;
            resolve();
          };
          releaseSlot();
          try {
            server.close(() => {
              finish();
            });
          } catch {
            finish();
          }
          for (const socket of sockets) {
            try {
              socket.destroy();
            } catch {
              // Ignore teardown errors.
            }
          }
          sockets.clear();
        });
        return shutdownPromise;
      };

      const record: MountedRecord = {
        id,
        documentId: params.documentId,
        port: boundPort,
        url,
        shutdown,
      };
      this.records.set(id, record);

      return {
        id,
        documentId: params.documentId,
        port: boundPort,
        url,
        shutdown: () => {
          if (this.records.get(id) === record) {
            this.records.delete(id);
          }
          return record.shutdown();
        },
      };
    } catch (error) {
      releaseSlot();
      throw error;
    }
  }

  async unmount(id: string): Promise<boolean> {
    const record = this.records.get(id);
    if (record === undefined) {
      return false;
    }
    this.records.delete(id);
    await record.shutdown();
    return true;
  }

  async shutdownAll(): Promise<void> {
    const records = [...this.records.values()];
    this.records.clear();
    await Promise.all(records.map((record) => record.shutdown()));
  }
}
