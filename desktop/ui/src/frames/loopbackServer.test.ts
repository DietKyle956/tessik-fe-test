import { describe, expect, test } from "bun:test";
import { createConnection } from "node:net";

import {
  CARD_BODY_MAX_BYTES,
  CARD_BODY_SCRIPTS_MAX,
  FramePolicyError,
  assembleFrameDocument,
  type FrameAsset,
} from "./framePolicy";
import {
  CardFrameRegistry,
  FrameMountError,
  createPathToken,
  type MountedFrameHandle,
} from "./loopbackServer";

type RawResponse = {
  readonly status: number;
  readonly statusLine: string;
  readonly headers: Record<string, string>;
  readonly headerNames: Set<string>;
  readonly body: Buffer;
};

type RequestOptions = {
  host?: string | null;
  duplicateHost?: boolean;
  extraHeaders?: readonly string[];
  body?: string;
};

const FORBIDDEN_HEADERS = [
  "set-cookie",
  "access-control-allow-origin",
  "access-control-allow-credentials",
  "www-authenticate",
  "authorization",
] as const;

function parseRawResponse(buffer: Buffer): RawResponse {
  const separator = buffer.indexOf("\r\n\r\n");
  if (separator < 0) {
    throw new Error("incomplete raw HTTP response");
  }
  const head = buffer.subarray(0, separator).toString("latin1");
  const lines = head.split("\r\n");
  const statusLine = lines[0];
  const statusMatch = /^HTTP\/\d(?:\.\d)? (\d{3})/.exec(statusLine);
  if (statusMatch === null) {
    throw new Error(`invalid status line: ${statusLine}`);
  }
  const status = Number.parseInt(statusMatch[1], 10);
  const headers: Record<string, string> = {};
  const headerNames = new Set<string>();
  for (const line of lines.slice(1)) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (name.length === 0) continue;
    headerNames.add(name);
    if (Object.prototype.hasOwnProperty.call(headers, name)) {
      headers[name] = `${headers[name]}, ${value}`;
    } else {
      headers[name] = value;
    }
  }
  return {
    status,
    statusLine,
    headers,
    headerNames,
    body: buffer.subarray(separator + 4),
  };
}

function rawRequest(port: number, raw: string, timeoutMs = 2000): Promise<RawResponse> {
  return new Promise<RawResponse>((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    const chunks: Buffer[] = [];
    let settled = false;
    // Integration tests use real loopback sockets, so a real deadline is
    // required to keep hung connections bounded; fake timers cannot drive
    // kernel socket I/O.
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(new Error("raw HTTP request timed out"));
    }, timeoutMs);

    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        resolve(parseRawResponse(Buffer.concat(chunks)));
      } catch (error) {
        reject(error);
      }
    };

    socket.on("connect", () => {
      socket.write(raw);
    });
    socket.on("data", (chunk: Buffer) => {
      chunks.push(Buffer.from(chunk));
    });
    socket.on("end", finish);
    socket.on("close", finish);
    socket.on("error", (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
  });
}

function buildRequest(
  port: number,
  method: string,
  target: string,
  options: RequestOptions = {},
): string {
  const lines: string[] = [`${method} ${target} HTTP/1.1`];
  const host = options.host === undefined ? `127.0.0.1:${port}` : options.host;
  if (host !== null) {
    lines.push(`Host: ${host}`);
    if (options.duplicateHost === true) {
      lines.push(`Host: ${host}`);
    }
  }
  if (options.body !== undefined) {
    lines.push(`Content-Length: ${Buffer.byteLength(options.body, "utf8")}`);
  }
  if (options.extraHeaders !== undefined) {
    lines.push(...options.extraHeaders);
  }
  lines.push("Connection: close");
  const head = `${lines.join("\r\n")}\r\n\r\n`;
  return options.body === undefined ? head : `${head}${options.body}`;
}

function expectForbiddenHeadersAbsent(response: RawResponse): void {
  for (const header of FORBIDDEN_HEADERS) {
    expect(response.headerNames.has(header)).toBe(false);
  }
}

function expectUniformNotFound(
  response: RawResponse,
  options: { method?: string; token?: string } = {},
): void {
  expect(response.status).toBe(404);
  expect(response.headers["content-type"]).toBe("text/plain; charset=utf-8");
  expect(response.headers["x-content-type-options"]).toBe("nosniff");
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.headers["referrer-policy"]).toBe("no-referrer");
  expectForbiddenHeadersAbsent(response);
  const bodyText = response.body.toString("utf8");
  if (options.method === "HEAD") {
    // HTTP HEAD responses may omit the body; when present it must be uniform.
    expect(bodyText === "" || bodyText === "not found").toBe(true);
  } else {
    expect(bodyText).toBe("not found");
  }
  if (options.token !== undefined) {
    expect(bodyText).not.toContain(options.token);
    for (const [name, value] of Object.entries(response.headers)) {
      expect(name).not.toContain(options.token);
      expect(value).not.toContain(options.token);
    }
  }
}

async function captureMountError(
  action: () => Promise<unknown>,
): Promise<FrameMountError> {
  let captured: unknown;
  try {
    await action();
  } catch (error) {
    captured = error;
  }
  expect(captured).toBeInstanceOf(FrameMountError);
  return captured as FrameMountError;
}

function tokenOf(handle: MountedFrameHandle): string {
  return new URL(handle.url).pathname.slice(1);
}

function waitForRefused(port: number, deadlineMs = 1500): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const deadline = Date.now() + deadlineMs;
    let finished = false;

    const attempt = (): void => {
      if (finished) return;
      if (Date.now() >= deadline) {
        finished = true;
        reject(new Error("port is still accepting connections"));
        return;
      }
      const socket = createConnection({ host: "127.0.0.1", port });
      let attemptDone = false;

      const retry = (): void => {
        if (attemptDone) return;
        attemptDone = true;
        socket.removeAllListeners();
        socket.on("error", () => {
          // Ignore errors from a deliberately destroyed probe socket.
        });
        socket.destroy();
        if (!finished) {
          setImmediate(attempt);
        }
      };

      // Platform socket timeout bounds a stuck connect attempt; the retry
      // loop itself is event-driven and guarded by the wall-clock deadline.
      socket.setTimeout(100, retry);
      socket.once("connect", retry);
      socket.once("error", (error: Error) => {
        if (attemptDone) return;
        attemptDone = true;
        socket.destroy();
        if (finished) return;
        let code = "";
        if ("code" in error) {
          const rawCode = error.code;
          if (typeof rawCode === "string") {
            code = rawCode;
          }
        }
        if (code === "ECONNREFUSED" || /refused/i.test(code)) {
          finished = true;
          resolve();
          return;
        }
        setImmediate(attempt);
      });
    };

    attempt();
  });
}

describe("createPathToken", () => {
  test("returns 43-character unpadded base64url tokens that are unique", () => {
    const tokens = new Set<string>();
    for (let index = 0; index < 32; index += 1) {
      const token = createPathToken();
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(token.length).toBe(43);
      tokens.add(token);
    }
    expect(tokens.size).toBe(32);
  });

  test("uses the injected byte source and rejects wrong byte counts", () => {
    const bytes = new Uint8Array(32);
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = 255 - index;
    }
    const token = createPathToken(() => bytes);
    expect(token).toBe(Buffer.from(bytes).toString("base64url"));
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(() => createPathToken(() => new Uint8Array(31))).toThrow();
    expect(() => createPathToken(() => new Uint8Array(33))).toThrow();
  });
});

describe("CardFrameRegistry mount and document serving", () => {
  test("serves the assembled document with exact headers, CSP, and body without leaking the token", async () => {
    const registry = new CardFrameRegistry();
    try {
      const documentId = "card-doc-1";
      const body = "<main><p>Hello frame</p></main>";
      const handle = await registry.mount({ documentId, body });
      const expected = assembleFrameDocument({
        documentId,
        body,
        vehicle: "loopback",
        held: true,
      });
      const token = tokenOf(handle);

      expect(handle.url).toBe(`http://127.0.0.1:${handle.port}/${token}`);
      expect(handle.documentId).toBe(documentId);
      expect(handle.id.length).toBeGreaterThan(0);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

      const response = await rawRequest(
        handle.port,
        buildRequest(handle.port, "GET", `/${token}`),
      );
      expect(response.status).toBe(200);
      expect(response.headers["content-type"]).toBe(
        "text/html; charset=utf-8",
      );
      expect(response.headers["content-security-policy"]).toBe(expected.csp);
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.headers["referrer-policy"]).toBe("no-referrer");
      expectForbiddenHeadersAbsent(response);

      const expectedBody = Buffer.from(expected.html, "utf8");
      expect(response.body.equals(expectedBody)).toBe(true);
      const bodyText = response.body.toString("utf8");
      expect(bodyText).toBe(expected.html);
      expect(bodyText).not.toContain(token);
      for (const [name, value] of Object.entries(response.headers)) {
        expect(name).not.toContain(token);
        expect(value).not.toContain(token);
      }
    } finally {
      await registry.shutdownAll();
    }
  });

  test("returns uniform 404 for invalid Host headers", async () => {
    const registry = new CardFrameRegistry();
    try {
      const handle = await registry.mount({
        documentId: "host-doc",
        body: "<p>host</p>",
      });
      const token = tokenOf(handle);
      const cases: Array<{ label: string; options: RequestOptions }> = [
        {
          label: "wrong hostname",
          options: { host: `localhost:${handle.port}` },
        },
        {
          label: "wrong port",
          options: { host: `127.0.0.1:${handle.port + 1}` },
        },
        { label: "missing host", options: { host: null } },
        {
          label: "duplicate host",
          options: { duplicateHost: true },
        },
        {
          label: "host without port",
          options: { host: "127.0.0.1" },
        },
      ];

      for (const requestCase of cases) {
        const response = await rawRequest(
          handle.port,
          buildRequest(
            handle.port,
            "GET",
            `/${token}`,
            requestCase.options,
          ),
        );
        expectUniformNotFound(response, { token });
      }
    } finally {
      await registry.shutdownAll();
    }
  });

  test("returns uniform 404 for invalid methods and paths", async () => {
    const registry = new CardFrameRegistry();
    try {
      const handle = await registry.mount({
        documentId: "path-doc",
        body: "<p>path</p>",
        assets: [
          {
            name: "style.css",
            contentType: "text/css",
            bytes: Buffer.from("body{}", "utf8"),
          },
        ],
      });
      const token = tokenOf(handle);
      const wrongToken = `${token.slice(0, -1)}${
        token.endsWith("A") ? "B" : "A"
      }`;

      const badTargets = [
        "/",
        `/${wrongToken}`,
        `/${token.slice(0, -1)}`,
        `/${token}/extra`,
        `/${token}/`,
        `/${token}//style.css`,
        `/${token}?query=1`,
        `/${token}#fragment`,
        `/${token}%2F`,
        `/${token}/../style.css`,
        `/${token}/./style.css`,
        `/${token}/style.css/extra`,
        `http://127.0.0.1:${handle.port}/${token}`,
        `//127.0.0.1:${handle.port}/${token}`,
      ];

      for (const target of badTargets) {
        const response = await rawRequest(
          handle.port,
          buildRequest(handle.port, "GET", target),
        );
        expectUniformNotFound(response, { token });
      }

      const methods = ["POST", "PUT", "DELETE", "OPTIONS", "PATCH", "HEAD"];
      for (const method of methods) {
        const response = await rawRequest(
          handle.port,
          buildRequest(handle.port, method, `/${token}`),
        );
        expectUniformNotFound(response, { method, token });
      }

      const lowercaseMethod = await rawRequest(
        handle.port,
        buildRequest(handle.port, "get", `/${token}`),
      );
      expectUniformNotFound(lowercaseMethod, { token });
    } finally {
      await registry.shutdownAll();
    }
  });

  test("one mount's token is 404 on another mount", async () => {
    const registry = new CardFrameRegistry();
    try {
      const first = await registry.mount({
        documentId: "first-doc",
        body: "<p>first</p>",
      });
      const second = await registry.mount({
        documentId: "second-doc",
        body: "<p>second</p>",
      });
      const firstToken = tokenOf(first);
      const secondToken = tokenOf(second);
      expect(firstToken).not.toBe(secondToken);

      const crossFirst = await rawRequest(
        second.port,
        buildRequest(second.port, "GET", `/${firstToken}`),
      );
      expectUniformNotFound(crossFirst, { token: firstToken });

      const crossSecond = await rawRequest(
        first.port,
        buildRequest(first.port, "GET", `/${secondToken}`),
      );
      expectUniformNotFound(crossSecond, { token: secondToken });
    } finally {
      await registry.shutdownAll();
    }
  });
});

describe("CardFrameRegistry limits and policy failures", () => {
  test("enforces the mount cap and frees slots on shutdown and unmount", async () => {
    const registry = new CardFrameRegistry();
    try {
      const handles: MountedFrameHandle[] = [];
      for (let index = 0; index < 8; index += 1) {
        handles.push(
          await registry.mount({
            documentId: `cap-doc-${index}`,
            body: `<p>${index}</p>`,
          }),
        );
      }
      expect(registry.mountedCount).toBe(8);

      const limitError = await captureMountError(() =>
        registry.mount({
          documentId: "cap-doc-9",
          body: "<p>9</p>",
        }),
      );
      expect(limitError.code).toBe("frame_limit_reached");
      expect(limitError.message).toBe("mounted card frame limit reached");
      expect(registry.mountedCount).toBe(8);

      const first = handles[0]!;
      await first.shutdown();
      expect(registry.mountedCount).toBe(7);
      expect(await registry.unmount(first.id)).toBe(false);

      const replacement = await registry.mount({
        documentId: "cap-doc-replacement",
        body: "<p>replacement</p>",
      });
      handles.push(replacement);
      expect(registry.mountedCount).toBe(8);

      const second = handles[1]!;
      expect(await registry.unmount(second.id)).toBe(true);
      expect(registry.mountedCount).toBe(7);
      expect(await registry.unmount(second.id)).toBe(false);

      const secondReplacement = await registry.mount({
        documentId: "cap-doc-replacement-2",
        body: "<p>replacement 2</p>",
      });
      handles.push(secondReplacement);
      expect(registry.mountedCount).toBe(8);
    } finally {
      await registry.shutdownAll();
    }
  });

  test("policy failures are wrapped and do not consume slots", async () => {
    const registry = new CardFrameRegistry({ maxMounted: 1 });
    try {
      const invalidId = await captureMountError(() =>
        registry.mount({ documentId: "", body: "<p>x</p>" }),
      );
      expect(invalidId.code).toBe("policy");
      expect(invalidId.message).toBe("frame document id is invalid");
      const invalidIdCause = invalidId.cause;
      expect(invalidIdCause).toBeInstanceOf(FramePolicyError);
      if (!(invalidIdCause instanceof FramePolicyError)) {
        throw new Error("expected FramePolicyError cause");
      }
      expect(invalidIdCause.code).toBe("invalid_document_id");
      expect(registry.mountedCount).toBe(0);

      const tooLong = await captureMountError(() =>
        registry.mount({
          documentId: "too-long-doc",
          body: "x".repeat(CARD_BODY_MAX_BYTES + 1),
        }),
      );
      expect(tooLong.code).toBe("policy");
      expect(tooLong.message).toBe("card body exceeds 64 KiB");
      expect(tooLong.cause).toBeInstanceOf(FramePolicyError);
      expect(registry.mountedCount).toBe(0);

      const tooManyScripts = await captureMountError(() =>
        registry.mount({
          documentId: "scripts-doc",
          body: "<script>console.log(1)</script>".repeat(
            CARD_BODY_SCRIPTS_MAX + 1,
          ),
        }),
      );
      expect(tooManyScripts.code).toBe("policy");
      expect(tooManyScripts.message).toBe(
        "card body has too many inline scripts",
      );
      expect(registry.mountedCount).toBe(0);

      const handle = await registry.mount({
        documentId: "valid-doc",
        body: "<p>valid</p>",
      });
      expect(registry.mountedCount).toBe(1);
      const token = tokenOf(handle);
      const response = await rawRequest(
        handle.port,
        buildRequest(handle.port, "GET", `/${token}`),
      );
      expect(response.status).toBe(200);
    } finally {
      await registry.shutdownAll();
    }
  });

  test("token generation failures are wrapped and do not consume slots", async () => {
    let calls = 0;
    const deterministicBytes = new Uint8Array(32).fill(7);
    const registry = new CardFrameRegistry({
      maxMounted: 1,
      randomBytes: () => {
        calls += 1;
        if (calls === 1) {
          throw new Error("entropy unavailable");
        }
        return deterministicBytes;
      },
    });
    try {
      const error = await captureMountError(() =>
        registry.mount({ documentId: "token-doc", body: "<p>x</p>" }),
      );
      expect(error.code).toBe("token_failed");
      expect(error.message).toBe("frame path token generation failed");
      const tokenCause = error.cause;
      expect(tokenCause).toBeInstanceOf(Error);
      if (!(tokenCause instanceof Error)) {
        throw new Error("expected Error cause");
      }
      expect(tokenCause.message).toBe("entropy unavailable");
      expect(error.message).not.toContain("entropy unavailable");
      expect(registry.mountedCount).toBe(0);

      const handle = await registry.mount({
        documentId: "token-doc",
        body: "<p>x</p>",
      });
      const token = tokenOf(handle);
      expect(token).toBe(Buffer.from(deterministicBytes).toString("base64url"));
    } finally {
      await registry.shutdownAll();
    }
  });
});

describe("CardFrameRegistry assets", () => {
  test("rejects invalid assets before consuming slots", async () => {
    const registry = new CardFrameRegistry({ maxMounted: 1 });
    const bytes = Buffer.from("body{}", "utf8");
    try {
      const invalidAssets: FrameAsset[] = [
        { name: "", contentType: "text/css", bytes },
        { name: ".hidden", contentType: "text/css", bytes },
        { name: "bad name", contentType: "text/css", bytes },
        { name: "dir/file.css", contentType: "text/css", bytes },
        { name: "a".repeat(65), contentType: "text/css", bytes },
        { name: "style.css", contentType: "", bytes },
        { name: "style.css", contentType: "text/css\r\nx: y", bytes },
        {
          name: "style.css",
          contentType: "text/css",
          bytes: "not-bytes" as unknown as Uint8Array,
        },
      ];

      for (const asset of invalidAssets) {
        const error = await captureMountError(() =>
          registry.mount({
            documentId: "asset-doc",
            body: "<p>x</p>",
            assets: [asset],
          }),
        );
        expect(error.code).toBe("invalid_asset");
        expect(error.message).toBe("frame asset is invalid");
        expect(registry.mountedCount).toBe(0);
      }

      const duplicate = await captureMountError(() =>
        registry.mount({
          documentId: "asset-doc",
          body: "<p>x</p>",
          assets: [
            { name: "style.css", contentType: "text/css", bytes },
            { name: "style.css", contentType: "text/plain", bytes },
          ],
        }),
      );
      expect(duplicate.code).toBe("invalid_asset");
      expect(duplicate.message).toBe("frame asset is invalid");
      expect(registry.mountedCount).toBe(0);

      const handle = await registry.mount({
        documentId: "asset-doc",
        body: "<p>x</p>",
        assets: [{ name: "style.css", contentType: "text/css", bytes }],
      });
      expect(registry.mountedCount).toBe(1);

      const atCapInvalidAsset = await captureMountError(() =>
        registry.mount({
          documentId: "asset-doc-2",
          body: "<p>x</p>",
          assets: [
            { name: "/bad", contentType: "text/css", bytes },
          ],
        }),
      );
      expect(atCapInvalidAsset.code).toBe("invalid_asset");
      expect(atCapInvalidAsset.message).toBe("frame asset is invalid");
      expect(registry.mountedCount).toBe(1);
      expect(handle.port).toBeGreaterThan(0);
    } finally {
      await registry.shutdownAll();
    }
  });

  test("serves allowlisted assets and rejects other asset paths", async () => {
    const registry = new CardFrameRegistry();
    try {
      const cssBytes = Buffer.from("body{color:red}", "utf8");
      const svgBytes = Buffer.from("<svg></svg>", "utf8");
      const handle = await registry.mount({
        documentId: "asset-serve-doc",
        body: "<p>assets</p>",
        assets: [
          { name: "style.css", contentType: "text/css", bytes: cssBytes },
          { name: "logo.svg", contentType: "image/svg+xml", bytes: svgBytes },
        ],
      });
      const token = tokenOf(handle);

      const cssResponse = await rawRequest(
        handle.port,
        buildRequest(handle.port, "GET", `/${token}/style.css`),
      );
      expect(cssResponse.status).toBe(200);
      expect(cssResponse.headers["content-type"]).toBe("text/css");
      expect(cssResponse.headers["x-content-type-options"]).toBe("nosniff");
      expect(cssResponse.headers["cache-control"]).toBe("no-store");
      expect(cssResponse.headers["referrer-policy"]).toBe("no-referrer");
      expect(cssResponse.headers["content-security-policy"]).toBeUndefined();
      expectForbiddenHeadersAbsent(cssResponse);
      expect(cssResponse.body.equals(cssBytes)).toBe(true);

      const svgResponse = await rawRequest(
        handle.port,
        buildRequest(handle.port, "GET", `/${token}/logo.svg`),
      );
      expect(svgResponse.status).toBe(200);
      expect(svgResponse.headers["content-type"]).toBe("image/svg+xml");
      expect(svgResponse.headers["content-security-policy"]).toBeUndefined();
      expectForbiddenHeadersAbsent(svgResponse);
      expect(svgResponse.body.equals(svgBytes)).toBe(true);

      const documentResponse = await rawRequest(
        handle.port,
        buildRequest(handle.port, "GET", `/${token}`),
      );
      expect(documentResponse.status).toBe(200);

      const badAssetTargets = [
        `/${token}/other.css`,
        `/${token}/STYLE.CSS`,
        `/${token}/style.css/extra`,
        `/${token}/style.css?x=1`,
        `/${token}/../style.css`,
        `/${token}/./style.css`,
        `/${token}/style%2Ecss`,
        `/${token}/`,
      ];
      for (const target of badAssetTargets) {
        const response = await rawRequest(
          handle.port,
          buildRequest(handle.port, "GET", target),
        );
        expectUniformNotFound(response, { token });
      }
    } finally {
      await registry.shutdownAll();
    }
  });
});

describe("CardFrameRegistry teardown", () => {
  test("shutdown is idempotent and releases exactly one slot", async () => {
    const registry = new CardFrameRegistry({ maxMounted: 1 });
    try {
      const handle = await registry.mount({
        documentId: "idempotent-doc",
        body: "<p>x</p>",
      });
      const firstShutdown = handle.shutdown();
      const secondShutdown = handle.shutdown();
      expect(secondShutdown).toBe(firstShutdown);
      await Promise.all([firstShutdown, secondShutdown]);
      expect(registry.mountedCount).toBe(0);
      expect(await registry.unmount(handle.id)).toBe(false);

      const next = await registry.mount({
        documentId: "idempotent-doc-2",
        body: "<p>y</p>",
      });
      expect(registry.mountedCount).toBe(1);
      await next.shutdown();
      expect(registry.mountedCount).toBe(0);
      await next.shutdown();
      expect(registry.mountedCount).toBe(0);
    } finally {
      await registry.shutdownAll();
    }
  });

  test("shutdown closes the listener port and unmount returns true once", async () => {
    const registry = new CardFrameRegistry();
    try {
      const handle = await registry.mount({
        documentId: "teardown-doc",
        body: "<p>x</p>",
      });
      const token = tokenOf(handle);
      const before = await rawRequest(
        handle.port,
        buildRequest(handle.port, "GET", `/${token}`),
      );
      expect(before.status).toBe(200);
      const port = handle.port;

      expect(await registry.unmount(handle.id)).toBe(true);
      expect(await registry.unmount(handle.id)).toBe(false);
      expect(registry.mountedCount).toBe(0);
      await waitForRefused(port);
      await handle.shutdown();
    } finally {
      await registry.shutdownAll();
    }
  });

  test("shutdownAll closes every mounted port and is idempotent", async () => {
    const registry = new CardFrameRegistry();
    try {
      const handles = await Promise.all([
        registry.mount({ documentId: "all-doc-1", body: "<p>1</p>" }),
        registry.mount({ documentId: "all-doc-2", body: "<p>2</p>" }),
        registry.mount({ documentId: "all-doc-3", body: "<p>3</p>" }),
      ]);
      expect(registry.mountedCount).toBe(3);
      const ports = handles.map((handle) => handle.port);

      await registry.shutdownAll();
      expect(registry.mountedCount).toBe(0);
      for (const port of ports) {
        await waitForRefused(port);
      }
      for (const handle of handles) {
        expect(await registry.unmount(handle.id)).toBe(false);
        await handle.shutdown();
      }
      await registry.shutdownAll();
      expect(registry.mountedCount).toBe(0);
    } finally {
      await registry.shutdownAll();
    }
  });
});
