import { describe, expect, test } from "bun:test";

import { createDevFrameHost } from "./devFrameHost";
import {
  FrameHostError,
  FrameRegistry,
  type FrameDocumentHost,
  type FrameIframeTarget,
  type FrameMessageTarget,
  type FrameSession,
  type FrameTimers,
} from "./frameHost";

const SRCDOC_BODY = "<p>hello</p>";
const SCRIPTED_BODY = "<p>scripted</p><script>window.value = 1;</script>";

interface IntervalEntry {
  callback: () => void;
  intervalMs: number;
  nextAt: number;
  handle: number;
}

interface TimeoutEntry {
  callback: () => void;
  at: number;
  handle: number;
}

class FakeTimers implements FrameTimers {
  private now = 0;
  private nextHandle = 1;
  private readonly intervals = new Map<number, IntervalEntry>();
  private readonly timeouts = new Map<number, TimeoutEntry>();

  get activeIntervals(): number {
    return this.intervals.size;
  }

  setInterval(callback: () => void, ms: number): unknown {
    const handle = this.nextHandle;
    this.nextHandle += 1;
    this.intervals.set(handle, {
      callback,
      intervalMs: ms,
      nextAt: this.now + Math.max(0, ms),
      handle,
    });
    return handle;
  }

  clearInterval(handle: unknown): void {
    this.intervals.delete(handle as number);
  }

  setTimeout(callback: () => void, ms: number): unknown {
    const handle = this.nextHandle;
    this.nextHandle += 1;
    this.timeouts.set(handle, {
      callback,
      at: this.now + Math.max(0, ms),
      handle,
    });
    return handle;
  }

  clearTimeout(handle: unknown): void {
    this.timeouts.delete(handle as number);
  }

  advance(ms: number): void {
    if (ms <= 0) return;
    const target = this.now + ms;
    let guard = 0;
    while (true) {
      guard += 1;
      if (guard > 10000) throw new Error("fake timer loop exceeded");
      let nextAt = Infinity;
      let nextKind: "interval" | "timeout" | null = null;
      let nextHandle = -1;
      for (const entry of this.intervals.values()) {
        if (entry.nextAt <= target && entry.nextAt < nextAt) {
          nextAt = entry.nextAt;
          nextKind = "interval";
          nextHandle = entry.handle;
        }
      }
      for (const entry of this.timeouts.values()) {
        if (entry.at <= target && entry.at < nextAt) {
          nextAt = entry.at;
          nextKind = "timeout";
          nextHandle = entry.handle;
        }
      }
      if (nextKind === null) break;
      this.now = nextAt;
      if (nextKind === "interval") {
        const entry = this.intervals.get(nextHandle);
        if (!entry) continue;
        entry.nextAt += Math.max(1, entry.intervalMs);
        entry.callback();
      } else {
        const entry = this.timeouts.get(nextHandle);
        if (!entry) continue;
        this.timeouts.delete(nextHandle);
        entry.callback();
      }
    }
    this.now = target;
  }
}

interface SentMessage {
  message: unknown;
  targetOrigin: string;
}

function createFrameTarget() {
  const sent: SentMessage[] = [];
  const contentWindow: FrameMessageTarget = {
    postMessage(message, targetOrigin) {
      sent.push({ message, targetOrigin });
    },
  };
  const iframe: FrameIframeTarget = { contentWindow };
  return { iframe, contentWindow, sent };
}

function createFakeHost(
  options: { mountError?: Error; unmountError?: Error } = {},
) {
  const mounts: Array<{ documentId: string; body: string }> = [];
  let unmountCalls = 0;
  const host: FrameDocumentHost = {
    async mountScripted(params) {
      mounts.push({ documentId: params.documentId, body: params.body });
      if (options.mountError) throw options.mountError;
      return {
        url: `http://127.0.0.1:4100/frames/${encodeURIComponent(params.documentId)}`,
        unmount: async () => {
          unmountCalls += 1;
          if (options.unmountError) throw options.unmountError;
        },
      };
    },
  };
  return { host, mounts, unmountCalls: () => unmountCalls };
}

function expectedInit(documentId: string) {
  return {
    type: "init",
    content: {
      documentId,
      theme: "dark",
      answers: [],
      draft: [],
      surface: {
        actionIds: [],
        questions: [],
        reads: [],
        expandParts: [],
        openerArtifacts: [],
        openerExternalLinks: [],
        openerDraftInsertion: false,
      },
      held: true,
    },
  };
}

function expectedPing(documentId: string) {
  return { type: "ping", content: { documentId } };
}

function expectedActivate(documentId: string) {
  return { type: "activate", content: { documentId } };
}

function readyMessage(documentId: string, protocolVersion = "1.0.0") {
  return {
    type: "ready",
    content: { documentId, protocolVersion },
  };
}

function pongMessage(documentId: string) {
  return { type: "pong", content: { documentId } };
}

function createFetchStub(
  handler: (
    url: string,
    init: RequestInit | undefined,
  ) => Response | Promise<Response>,
) {
  const requests: Array<{
    url: string;
    method: string | undefined;
    body: string | undefined;
    headers: unknown;
  }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    requests.push({
      url,
      method: init?.method,
      body: typeof init?.body === "string" ? init.body : undefined,
      headers: init?.headers,
    });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { fetchImpl, requests };
}

describe("FrameRegistry", () => {
  test("prepares a data-only srcdoc session without a host", async () => {
    const registry = new FrameRegistry();
    const session = await registry.prepare({
      id: "doc-1",
      documentId: "doc-1",
      body: SRCDOC_BODY,
    });

    expect(session.id).toBe("doc-1");
    expect(session.documentId).toBe("doc-1");
    expect(session.vehicle).toBe("srcdoc");
    expect(session.srcdoc).toContain("hello");
    expect(session.url).toBeNull();
    expect(session.csp.length).toBeGreaterThan(0);
    expect(session.state).toBe("held");
    expect(registry.preparedCount).toBe(1);

    const mount = session.mount;
    expect(mount.vehicle).toBe("srcdoc");
    expect(mount.srcdoc).toBe(session.srcdoc);
    expect(mount.url).toBeNull();
    expect(mount.csp).toBe(session.csp);
    expect(Array.isArray(mount.scriptHashes)).toBe(true);
    mount.scriptHashes.push("mutation");
    expect(session.mount.scriptHashes.includes("mutation")).toBe(false);

    await session.dispose();
    expect(registry.preparedCount).toBe(0);
  });

  test("mounts scripted bodies through the loopback host and unmounts on dispose", async () => {
    const fakeHost = createFakeHost();
    const registry = new FrameRegistry();
    const session = await registry.prepare({
      id: "doc-script",
      documentId: "doc-script",
      body: SCRIPTED_BODY,
      host: fakeHost.host,
    });

    expect(fakeHost.mounts).toEqual([
      { documentId: "doc-script", body: SCRIPTED_BODY },
    ]);
    expect(session.vehicle).toBe("loopback");
    expect(session.srcdoc).toBeNull();
    expect(session.url).toBe(
      "http://127.0.0.1:4100/frames/doc-script",
    );
    expect(session.mount.url).toBe(session.url);
    expect(registry.preparedCount).toBe(1);

    await session.dispose();
    expect(fakeHost.unmountCalls()).toBe(1);
    expect(registry.preparedCount).toBe(0);
  });

  test("releases the slot when the loopback host is missing or fails", async () => {
    const registry = new FrameRegistry();

    await expect(
      registry.prepare({ documentId: "doc-script", body: SCRIPTED_BODY }),
    ).rejects.toThrow("frame host unavailable");
    expect(registry.preparedCount).toBe(0);

    const failingHost = createFakeHost({
      mountError: new Error("mount boom"),
    });
    await expect(
      registry.prepare({
        documentId: "doc-script",
        body: SCRIPTED_BODY,
        host: failingHost.host,
      }),
    ).rejects.toThrow("mount boom");
    expect(registry.preparedCount).toBe(0);
  });

  test("enforces the eight frame cap and frees slots exactly once", async () => {
    const registry = new FrameRegistry();
    const sessions: FrameSession[] = [];
    for (let index = 0; index < 8; index += 1) {
      sessions.push(
        await registry.prepare({
          documentId: `doc-${index}`,
          body: `<p>${index}</p>`,
        }),
      );
    }
    expect(registry.preparedCount).toBe(8);

    const outcome = await registry
      .prepare({ documentId: "doc-8", body: "<p>8</p>" })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(outcome).toBeInstanceOf(FrameHostError);
    if (!(outcome instanceof FrameHostError)) {
      throw new Error("expected FrameHostError");
    }
    expect(outcome.code).toBe("frame_limit_reached");
    expect(outcome.message).toBe("frame limit reached");

    const first = sessions[0];
    if (!first) throw new Error("expected first session");
    await first.dispose();
    await first.dispose();
    expect(registry.preparedCount).toBe(7);

    const ninth = await registry.prepare({
      documentId: "doc-8",
      body: "<p>8</p>",
    });
    expect(ninth.state).toBe("held");
    expect(registry.preparedCount).toBe(8);

    for (const session of sessions.slice(1)) {
      await session.dispose();
    }
    await ninth.dispose();
    expect(registry.preparedCount).toBe(0);
  });

  test("propagates policy errors without consuming a slot", async () => {
    const registry = new FrameRegistry(1);
    const outcome = await registry
      .prepare({ documentId: "doc-big", body: "a".repeat(65537) })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(outcome).toBeInstanceOf(Error);
    expect(registry.preparedCount).toBe(0);

    const session = await registry.prepare({
      documentId: "doc-ok",
      body: "<p>ok</p>",
    });
    expect(session.state).toBe("held");
    expect(registry.preparedCount).toBe(1);
    await session.dispose();
    expect(registry.preparedCount).toBe(0);
  });
});

describe("FrameSession", () => {
  test("filters by source/document id and sends init then activate once", async () => {
    const timers = new FakeTimers();
    const registry = new FrameRegistry();
    const readyCalls: number[] = [];
    const session = await registry.prepare({
      id: "doc-1",
      documentId: "doc-1",
      body: SRCDOC_BODY,
      timers,
      onReady: () => readyCalls.push(1),
    });
    const { iframe, contentWindow, sent } = createFrameTarget();

    session.attach(iframe);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({
      message: expectedPing("doc-1"),
      targetOrigin: "*",
    });
    expect(session.state).toBe("held");

    const wrongSource = {};
    session.handleMessage({
      source: wrongSource,
      data: readyMessage("doc-1"),
    });
    expect(readyCalls).toHaveLength(0);
    expect(sent).toHaveLength(1);

    session.handleMessage({ source: contentWindow, data: null });
    session.handleMessage({
      source: contentWindow,
      data: { type: 42, content: { documentId: "doc-1" } },
    });
    session.handleMessage({
      source: contentWindow,
      data: { type: "ready", content: null },
    });
    session.handleMessage({
      source: contentWindow,
      data: readyMessage("other-doc"),
    });
    expect(readyCalls).toHaveLength(0);
    expect(sent).toHaveLength(1);

    session.handleMessage({
      source: contentWindow,
      data: readyMessage("doc-1", "9.9.9"),
    });
    expect(readyCalls).toHaveLength(1);
    expect(session.state).toBe("active");
    expect(sent).toHaveLength(3);
    expect(sent[1]).toEqual({
      message: expectedInit("doc-1"),
      targetOrigin: "*",
    });
    expect(sent[2]).toEqual({
      message: expectedActivate("doc-1"),
      targetOrigin: "*",
    });

    session.handleMessage({
      source: contentWindow,
      data: readyMessage("doc-1"),
    });
    session.handleMessage({
      source: contentWindow,
      data: { type: "resize", content: { documentId: "doc-1" } },
    });
    expect(readyCalls).toHaveLength(1);
    expect(sent).toHaveLength(3);
    for (const entry of sent) {
      expect(entry.targetOrigin).toBe("*");
    }

    await session.dispose();
    expect(timers.activeIntervals).toBe(0);
  });

  test("accepts the stable window.frames proxy for sandboxed srcdoc iframes", async () => {
    const timers = new FakeTimers();
    const registry = new FrameRegistry();
    const readyCalls: number[] = [];
    const session = await registry.prepare({
      documentId: "srcdoc-1",
      body: SRCDOC_BODY,
      timers,
      onReady: () => readyCalls.push(1),
    });
    const sent: SentMessage[] = [];
    let contentWindowPosts = 0;
    const contentWindow: FrameMessageTarget = {
      postMessage() {
        contentWindowPosts += 1;
        throw new TypeError("Illegal invocation");
      },
    };
    const frameProxy: FrameMessageTarget = {
      postMessage(message, targetOrigin) {
        sent.push({ message, targetOrigin });
      },
    };
    const unrelated = { name: "other-window" };
    const iframe: FrameIframeTarget = {
      contentWindow,
      ownerDocument: {
        querySelectorAll(selector: string) {
          return selector === "iframe" ? [iframe] : [];
        },
        defaultView: { frames: [frameProxy] },
      },
    };

    session.attach(iframe);
    expect(sent).toEqual([
      { message: expectedPing("srcdoc-1"), targetOrigin: "*" },
    ]);
    expect(contentWindowPosts).toBe(0);
    expect(session.state).toBe("held");

    session.handleMessage({
      source: unrelated,
      data: readyMessage("srcdoc-1"),
    });
    expect(readyCalls).toHaveLength(0);
    expect(session.state).toBe("held");
    expect(sent).toHaveLength(1);

    session.handleMessage({
      source: frameProxy,
      data: readyMessage("srcdoc-1"),
    });
    expect(readyCalls).toHaveLength(1);
    expect(session.state).toBe("active");
    expect(contentWindowPosts).toBe(0);
    expect(sent).toHaveLength(3);
    expect(sent[1]).toEqual({
      message: expectedInit("srcdoc-1"),
      targetOrigin: "*",
    });
    expect(sent[2]).toEqual({
      message: expectedActivate("srcdoc-1"),
      targetOrigin: "*",
    });

    timers.advance(2000);
    expect(sent).toHaveLength(4);
    timers.advance(2000);
    expect(sent).toHaveLength(5);

    session.handleMessage({
      source: unrelated,
      data: pongMessage("srcdoc-1"),
    });
    session.handleMessage({
      source: frameProxy,
      data: pongMessage("srcdoc-1"),
    });
    timers.advance(2000);
    expect(sent).toHaveLength(6);
    timers.advance(2000);
    expect(sent).toHaveLength(7);
    expect(session.state).toBe("active");
    expect(contentWindowPosts).toBe(0);

    await session.dispose();
    expect(timers.activeIntervals).toBe(0);
  });

  test("falls back to contentWindow when frames proxy delivery throws", async () => {
    const timers = new FakeTimers();
    const session = await new FrameRegistry().prepare({
      documentId: "srcdoc-fallback",
      body: SRCDOC_BODY,
      timers,
    });
    const sent: SentMessage[] = [];
    const contentWindow: FrameMessageTarget = {
      postMessage(message, targetOrigin) {
        sent.push({ message, targetOrigin });
      },
    };
    const frameProxy: FrameMessageTarget = {
      postMessage() {
        throw new TypeError("Illegal invocation");
      },
    };
    const iframe: FrameIframeTarget = {
      contentWindow,
      ownerDocument: {
        querySelectorAll(selector: string) {
          return selector === "iframe" ? [iframe] : [];
        },
        defaultView: { frames: [frameProxy] },
      },
    };

    session.attach(iframe);
    expect(sent).toEqual([
      { message: expectedPing("srcdoc-fallback"), targetOrigin: "*" },
    ]);
    expect(session.state).toBe("held");

    session.handleMessage({
      source: contentWindow,
      data: readyMessage("srcdoc-fallback"),
    });
    expect(session.state).toBe("active");
    expect(sent).toHaveLength(3);
    expect(sent[1]).toEqual({
      message: expectedInit("srcdoc-fallback"),
      targetOrigin: "*",
    });
    expect(sent[2]).toEqual({
      message: expectedActivate("srcdoc-fallback"),
      targetOrigin: "*",
    });

    await session.dispose();
  });

  test("accepts contentWindow identity and ignores unrelated pong sources", async () => {
    const timers = new FakeTimers();
    const registry = new FrameRegistry();
    const readyCalls: number[] = [];
    const session = await registry.prepare({
      documentId: "srcdoc-2",
      body: SRCDOC_BODY,
      timers,
      onReady: () => readyCalls.push(1),
    });
    const sent: SentMessage[] = [];
    let contentWindowPosts = 0;
    const contentWindow: FrameMessageTarget = {
      postMessage() {
        contentWindowPosts += 1;
      },
    };
    const frameProxy: FrameMessageTarget = {
      postMessage(message, targetOrigin) {
        sent.push({ message, targetOrigin });
      },
    };
    const unrelated = { name: "other-window" };
    const iframe: FrameIframeTarget = {
      contentWindow,
      ownerDocument: {
        querySelectorAll(selector: string) {
          return selector === "iframe" ? [iframe] : [];
        },
        defaultView: { frames: [frameProxy] },
      },
    };

    session.attach(iframe);
    session.handleMessage({
      source: contentWindow,
      data: readyMessage("srcdoc-2"),
    });
    expect(readyCalls).toHaveLength(1);
    expect(session.state).toBe("active");
    expect(contentWindowPosts).toBe(0);
    expect(sent).toHaveLength(3);

    timers.advance(2000);
    expect(sent).toHaveLength(4);
    timers.advance(2000);
    expect(sent).toHaveLength(5);

    session.handleMessage({
      source: unrelated,
      data: pongMessage("srcdoc-2"),
    });
    timers.advance(2000);
    expect(session.state).toBe("stopped_responding");
    expect(sent).toHaveLength(5);

    await session.dispose();
  });

  test("keeps hidden frames held without pings until shown", async () => {
    const timers = new FakeTimers();
    const session = await new FrameRegistry().prepare({
      id: "hidden-1",
      documentId: "hidden-1",
      body: SRCDOC_BODY,
      visible: false,
      timers,
    });
    const { iframe, contentWindow, sent } = createFrameTarget();

    session.attach(iframe);
    expect(sent).toHaveLength(0);
    expect(session.state).toBe("held");
    timers.advance(10000);
    expect(sent).toHaveLength(0);

    session.handleMessage({
      source: contentWindow,
      data: readyMessage("hidden-1"),
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({
      message: expectedInit("hidden-1"),
      targetOrigin: "*",
    });
    expect(session.state).toBe("held");
    timers.advance(10000);
    expect(sent).toHaveLength(1);

    session.show();
    expect(session.state).toBe("active");
    expect(sent).toHaveLength(3);
    expect(sent[1]).toEqual({
      message: expectedActivate("hidden-1"),
      targetOrigin: "*",
    });
    expect(sent[2]).toEqual({
      message: expectedPing("hidden-1"),
      targetOrigin: "*",
    });

    timers.advance(2000);
    expect(sent).toHaveLength(4);
    expect(sent[3]).toEqual({
      message: expectedPing("hidden-1"),
      targetOrigin: "*",
    });

    session.hide();
    timers.advance(10000);
    expect(sent).toHaveLength(4);
    expect(session.state).toBe("active");

    session.show();
    expect(sent).toHaveLength(5);
    expect(sent[4]).toEqual({
      message: expectedPing("hidden-1"),
      targetOrigin: "*",
    });

    timers.advance(4000);
    expect(session.state).toBe("active");
    expect(sent).toHaveLength(7);

    timers.advance(2000);
    expect(session.state).toBe("stopped_responding");
    expect(sent).toHaveLength(7);

    await session.dispose();
  });

  test("resets misses on pong and stops after three missed pings", async () => {
    const timers = new FakeTimers();
    const fakeHost = createFakeHost();
    const registry = new FrameRegistry();
    const stoppedCalls: number[] = [];
    const readyCalls: number[] = [];
    const session = await registry.prepare({
      id: "watch-1",
      documentId: "watch-1",
      body: SCRIPTED_BODY,
      host: fakeHost.host,
      timers,
      onStoppedResponding: () => stoppedCalls.push(1),
      onReady: () => readyCalls.push(1),
    });
    const { iframe, contentWindow, sent } = createFrameTarget();

    session.attach(iframe);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({
      message: expectedPing("watch-1"),
      targetOrigin: "*",
    });

    session.handleMessage({
      source: contentWindow,
      data: readyMessage("watch-1"),
    });
    expect(readyCalls).toHaveLength(1);
    expect(sent).toHaveLength(3);
    expect(sent[1]).toEqual({
      message: expectedInit("watch-1"),
      targetOrigin: "*",
    });
    expect(sent[2]).toEqual({
      message: expectedActivate("watch-1"),
      targetOrigin: "*",
    });

    session.handleMessage({
      source: contentWindow,
      data: pongMessage("watch-1"),
    });
    timers.advance(2000);
    expect(sent).toHaveLength(4);
    expect(sent[3]).toEqual({
      message: expectedPing("watch-1"),
      targetOrigin: "*",
    });

    timers.advance(2000);
    expect(sent).toHaveLength(5);

    session.handleMessage({
      source: {},
      data: pongMessage("watch-1"),
    });
    timers.advance(2000);
    expect(sent).toHaveLength(6);

    session.handleMessage({
      source: contentWindow,
      data: pongMessage("watch-1"),
    });
    timers.advance(2000);
    expect(sent).toHaveLength(7);
    expect(session.state).toBe("active");

    timers.advance(2000);
    expect(sent).toHaveLength(8);
    timers.advance(2000);
    expect(sent).toHaveLength(9);
    timers.advance(2000);

    expect(sent).toHaveLength(9);
    expect(session.state).toBe("stopped_responding");
    expect(stoppedCalls).toHaveLength(1);
    expect(fakeHost.unmountCalls()).toBe(1);
    expect(registry.preparedCount).toBe(0);
    expect(timers.activeIntervals).toBe(0);

    timers.advance(10000);
    expect(sent).toHaveLength(9);
    expect(stoppedCalls).toHaveLength(1);

    session.handleMessage({
      source: contentWindow,
      data: pongMessage("watch-1"),
    });
    expect(session.state).toBe("stopped_responding");

    await session.dispose();
    await session.dispose();
    expect(fakeHost.unmountCalls()).toBe(1);
    expect(registry.preparedCount).toBe(0);
    expect(stoppedCalls).toHaveLength(1);
  });

  test("dispose is idempotent, swallows unmount errors, and frees the slot", async () => {
    const timers = new FakeTimers();
    const fakeHost = createFakeHost({
      unmountError: new Error("ignored unmount"),
    });
    const registry = new FrameRegistry();
    const session = await registry.prepare({
      documentId: "dispose-1",
      body: SCRIPTED_BODY,
      host: fakeHost.host,
      timers,
    });
    const { iframe, sent } = createFrameTarget();
    session.attach(iframe);
    expect(sent).toHaveLength(1);
    expect(registry.preparedCount).toBe(1);

    await session.dispose();
    expect(session.state).toBe("disposed");
    expect(registry.preparedCount).toBe(0);
    expect(fakeHost.unmountCalls()).toBe(1);
    expect(timers.activeIntervals).toBe(0);

    await session.dispose();
    expect(fakeHost.unmountCalls()).toBe(1);
    expect(registry.preparedCount).toBe(0);
    timers.advance(10000);
    expect(sent).toHaveLength(1);
  });

  test("detach stops the watchdog and ignores the old target until reattached", async () => {
    const timers = new FakeTimers();
    const session = await new FrameRegistry().prepare({
      documentId: "detach-1",
      body: SRCDOC_BODY,
      timers,
      pingIntervalMs: 1000,
      maxMissedPings: 2,
    });
    const { iframe, contentWindow, sent } = createFrameTarget();

    session.attach(iframe);
    expect(sent).toHaveLength(1);
    session.detach();
    timers.advance(10000);
    expect(sent).toHaveLength(1);
    expect(timers.activeIntervals).toBe(0);

    session.handleMessage({
      source: contentWindow,
      data: readyMessage("detach-1"),
    });
    expect(sent).toHaveLength(1);

    session.attach(iframe);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({
      message: expectedPing("detach-1"),
      targetOrigin: "*",
    });
    await session.dispose();
  });

  test("handles null and throwing content windows without throwing", async () => {
    const timers = new FakeTimers();
    const session = await new FrameRegistry().prepare({
      documentId: "guard-1",
      body: SRCDOC_BODY,
      timers,
    });

    session.attach({ contentWindow: null });
    session.handleMessage({
      source: null,
      data: readyMessage("guard-1"),
    });
    expect(session.state).toBe("held");
    session.detach();

    const throwing: FrameIframeTarget = {
      contentWindow: {
        postMessage() {
          throw new Error("closed frame");
        },
      },
    };
    session.attach(throwing);
    timers.advance(6000);
    expect(session.state).toBe("stopped_responding");
    await session.dispose();
  });
});

describe("createDevFrameHost", () => {
  test("posts mounts and deletes unmounts against the configured base URL", async () => {
    const { fetchImpl, requests } = createFetchStub((url, init) => {
      if (url.endsWith("/__tessik/frames/mount") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            id: "mount 1/2",
            url: "http://127.0.0.1:5000/frame?token=abc",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (init?.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      return new Response("missing", { status: 404 });
    });
    const host = createDevFrameHost({
      baseUrl: "http://127.0.0.1:4321///",
      fetchImpl,
    });

    const mounted = await host.mountScripted({
      documentId: "doc-1",
      body: SCRIPTED_BODY,
    });
    expect(mounted.url).toBe("http://127.0.0.1:5000/frame?token=abc");
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(
      "http://127.0.0.1:4321/__tessik/frames/mount",
    );
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.headers).toEqual({
      "content-type": "application/json",
    });
    expect(JSON.parse(requests[0]?.body ?? "")).toEqual({
      documentId: "doc-1",
      body: SCRIPTED_BODY,
    });

    await mounted.unmount();
    expect(requests).toHaveLength(2);
    expect(requests[1]?.url).toBe(
      "http://127.0.0.1:4321/__tessik/frames/mount%201%2F2",
    );
    expect(requests[1]?.method).toBe("DELETE");

    const defaultHost = createDevFrameHost({ fetchImpl });
    await defaultHost.mountScripted({
      documentId: "doc-2",
      body: SRCDOC_BODY,
    });
    expect(requests[2]?.url).toBe("/__tessik/frames/mount");
  });

  test("surfaces safe mount and unmount errors and rejects malformed responses", async () => {
    const mountErrorStub = createFetchStub(
      () =>
        new Response(
          JSON.stringify({
            error: { code: "bad_request", message: "mount rejected" },
          }),
          { status: 400, headers: { "content-type": "application/json" } },
        ),
    );
    const mountErrorHost = createDevFrameHost({
      fetchImpl: mountErrorStub.fetchImpl,
    });
    await expect(
      mountErrorHost.mountScripted({
        documentId: "doc-1",
        body: SRCDOC_BODY,
      }),
    ).rejects.toThrow("mount rejected");

    const statusStub = createFetchStub(
      () => new Response("plain failure", { status: 503 }),
    );
    const statusHost = createDevFrameHost({ fetchImpl: statusStub.fetchImpl });
    await expect(
      statusHost.mountScripted({
        documentId: "doc-1",
        body: SRCDOC_BODY,
      }),
    ).rejects.toThrow("503");

    const malformedStub = createFetchStub(
      () =>
        new Response(JSON.stringify({ id: "missing-url" }), {
          status: 200,
        }),
    );
    const malformedHost = createDevFrameHost({
      fetchImpl: malformedStub.fetchImpl,
    });
    await expect(
      malformedHost.mountScripted({
        documentId: "doc-1",
        body: SRCDOC_BODY,
      }),
    ).rejects.toThrow("invalid mount response");

    const unmountErrorStub = createFetchStub((_url, init) => {
      if (init?.method === "POST") {
        return new Response(
          JSON.stringify({
            id: "frame-1",
            url: "http://127.0.0.1:5000/frame-1",
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ error: { message: "unmount rejected" } }),
        { status: 500 },
      );
    });
    const unmountErrorHost = createDevFrameHost({
      fetchImpl: unmountErrorStub.fetchImpl,
    });
    const mounted = await unmountErrorHost.mountScripted({
      documentId: "doc-1",
      body: SRCDOC_BODY,
    });
    await expect(mounted.unmount()).rejects.toThrow("unmount rejected");
  });
});
