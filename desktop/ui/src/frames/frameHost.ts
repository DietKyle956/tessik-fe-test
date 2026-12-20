import { FRAME_BRIDGE_PROTOCOL_VERSION } from "./bridgeScript";
import {
  BRIDGE_PING_INTERVAL_MS,
  BRIDGE_WATCHDOG_MAX_MISSES,
  CARD_MOUNTED_FRAMES_MAX,
  FRAME_SANDBOX,
  assembleFrameDocument,
  type AssembledFrameDocument,
  type FrameVehicle,
} from "./framePolicy";

export interface FrameDocumentHost {
  mountScripted(params: { documentId: string; body: string }): Promise<{
    url: string;
    unmount: () => void | Promise<void>;
  }>;
}

export type FrameSessionState =
  | "preparing"
  | "held"
  | "active"
  | "stopped_responding"
  | "disposed";

export interface FrameTimers {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface FrameMessageTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

export interface FrameIframeTarget {
  contentWindow: FrameMessageTarget | null;
  ownerDocument?: {
    querySelectorAll?(selector: string): ArrayLike<unknown>;
    defaultView?: { frames?: ArrayLike<unknown> } | null;
  } | null;
  matchesSource?: (source: unknown) => boolean;
}

export interface FrameSessionOptions {
  id?: string;
  documentId: string;
  body: string;
  host?: FrameDocumentHost | null;
  visible?: boolean;
  pingIntervalMs?: number;
  maxMissedPings?: number;
  timers?: FrameTimers;
  onStoppedResponding?: () => void;
  onReady?: () => void;
}

export class FrameHostError extends Error {
  readonly code: "frame_limit_reached";

  constructor(message = "frame limit reached") {
    super(message);
    this.name = "FrameHostError";
    this.code = "frame_limit_reached";
  }
}

export interface PreparedFrameMount {
  vehicle: FrameVehicle;
  srcdoc: string | null;
  url: string | null;
  csp: string;
  scriptHashes: string[];
}

interface FrameSessionInit {
  id: string;
  documentId: string;
  prepared: PreparedFrameMount;
  unmount: (() => void | Promise<void>) | null;
  releaseSlot: () => void;
  visible: boolean;
  pingIntervalMs: number;
  maxMissedPings: number;
  timers: FrameTimers;
  onStoppedResponding?: () => void;
  onReady?: () => void;
}

const defaultTimers: FrameTimers = {
  setInterval(callback, ms) {
    return globalThis.setInterval(callback, ms);
  },
  clearInterval(handle) {
    globalThis.clearInterval(
      handle as Parameters<typeof globalThis.clearInterval>[0],
    );
  },
  setTimeout(callback, ms) {
    return globalThis.setTimeout(callback, ms);
  },
  clearTimeout(handle) {
    globalThis.clearTimeout(
      handle as Parameters<typeof globalThis.clearTimeout>[0],
    );
  },
};

function buildInitMessage(documentId: string) {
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

function asMessageTarget(value: unknown): FrameMessageTarget | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as { postMessage?: unknown };
  if (typeof candidate.postMessage !== "function") return null;
  return value as FrameMessageTarget;
}

function resolveDomFrameWindow(
  target: FrameIframeTarget,
): FrameMessageTarget | null {
  const ownerDocument = target.ownerDocument;
  if (typeof ownerDocument !== "object" || ownerDocument === null) return null;
  if (typeof ownerDocument.querySelectorAll !== "function") return null;
  const iframes = Array.from(ownerDocument.querySelectorAll("iframe"));
  const index = iframes.indexOf(target);
  if (index < 0) return null;
  const frames = ownerDocument.defaultView?.frames;
  if (frames == null || index >= frames.length) return null;
  return asMessageTarget(frames[index]);
}

let nextSessionNumber = 0;

function createSessionId(): string {
  nextSessionNumber += 1;
  return `frame-session-${nextSessionNumber}`;
}

export class FrameSession {
  readonly id: string;
  readonly documentId: string;
  readonly vehicle: FrameVehicle;
  readonly csp: string;
  readonly srcdoc: string | null;
  readonly url: string | null;

  private readonly mountValue: PreparedFrameMount;
  private readonly timers: FrameTimers;
  private readonly pingIntervalMs: number;
  private readonly maxMissedPings: number;
  private readonly releaseSlot: () => void;
  private readonly onStoppedResponding?: () => void;
  private readonly onReady?: () => void;
  private unmountHost: (() => void | Promise<void>) | null;
  private currentState: FrameSessionState;
  private target: FrameIframeTarget | null = null;
  private visible: boolean;
  private ready = false;
  private timerHandle: unknown = null;
  private timerActive = false;
  private awaitingPong = false;
  private missedPings = 0;
  private cleanup: Promise<void> | null = null;

  constructor(init: FrameSessionInit) {
    this.id = init.id;
    this.documentId = init.documentId;
    this.vehicle = init.prepared.vehicle;
    this.csp = init.prepared.csp;
    this.srcdoc = init.prepared.srcdoc;
    this.url = init.prepared.url;
    this.mountValue = {
      vehicle: init.prepared.vehicle,
      srcdoc: init.prepared.srcdoc,
      url: init.prepared.url,
      csp: init.prepared.csp,
      scriptHashes: [...init.prepared.scriptHashes],
    };
    this.unmountHost = init.unmount;
    this.releaseSlot = init.releaseSlot;
    this.visible = init.visible;
    this.pingIntervalMs = init.pingIntervalMs;
    this.maxMissedPings = init.maxMissedPings;
    this.timers = init.timers;
    this.onStoppedResponding = init.onStoppedResponding;
    this.onReady = init.onReady;
    this.currentState = "held";
  }

  get state(): FrameSessionState {
    return this.currentState;
  }

  get mount(): PreparedFrameMount {
    return {
      vehicle: this.mountValue.vehicle,
      srcdoc: this.mountValue.srcdoc,
      url: this.mountValue.url,
      csp: this.mountValue.csp,
      scriptHashes: [...this.mountValue.scriptHashes],
    };
  }

  attach(target: FrameIframeTarget): void {
    if (
      this.currentState === "disposed" ||
      this.currentState === "stopped_responding"
    ) {
      return;
    }
    this.target = target;
    if (this.visible && this.ready && this.currentState === "held") {
      this.activate();
    }
    this.maybeStartWatchdog();
  }

  detach(): void {
    this.target = null;
    this.stopWatchdog();
  }

  handleMessage(event: { source: unknown; data: unknown }): void {
    if (
      this.currentState === "disposed" ||
      this.currentState === "stopped_responding"
    ) {
      return;
    }
    const target = this.target;
    if (!target) return;
    if (!this.isTargetSource(event.source)) return;
    const data = event.data;
    if (typeof data !== "object" || data === null || Array.isArray(data)) return;
    if (!("type" in data) || typeof data.type !== "string") return;
    if (!("content" in data)) return;
    const content = data.content;
    if (typeof content !== "object" || content === null || Array.isArray(content)) {
      return;
    }
    if (!("documentId" in content) || content.documentId !== this.documentId) {
      return;
    }
    const messageType = data.type;

    if (messageType === "ready") {
      if (this.ready) return;
      this.ready = true;
      this.onReady?.();
      this.post(buildInitMessage(this.documentId));
      if (this.visible && this.currentState === "held") {
        this.activate();
      }
      this.maybeStartWatchdog();
      return;
    }

    if (messageType === "pong") {
      this.awaitingPong = false;
      this.missedPings = 0;
    }
  }

  private isTargetSource(source: unknown): boolean {
    if (source === null || source === undefined) return false;
    const target = this.target;
    if (!target) return false;

    if (typeof target.matchesSource === "function") {
      try {
        if (target.matchesSource(source)) return true;
      } catch {
        // Fall through to the structural identity checks below.
      }
    }

    if (source === target.contentWindow) return true;
    return source === resolveDomFrameWindow(target);
  }

  show(): void {
    if (this.currentState === "disposed") return;
    this.visible = true;
    if (this.currentState === "held" && this.ready && this.target) {
      this.activate();
    }
    this.maybeStartWatchdog();
  }

  hide(): void {
    this.visible = false;
    this.stopWatchdog();
  }

  async dispose(): Promise<void> {
    if (this.currentState === "disposed") {
      await this.releaseResources();
      return;
    }
    this.stopWatchdog();
    this.currentState = "disposed";
    this.target = null;
    this.visible = false;
    this.ready = false;
    await this.releaseResources();
  }

  private activate(): void {
    if (this.currentState !== "held") return;
    if (!this.target) return;
    this.post({ type: "activate", content: { documentId: this.documentId } });
    this.currentState = "active";
  }

  private post(message: unknown): void {
    const target = this.target;
    if (!target) return;
    const domFrame = resolveDomFrameWindow(target);
    if (domFrame) {
      try {
        domFrame.postMessage(message, "*");
        return;
      } catch {
        // Fall back to contentWindow below.
      }
    }
    const contentWindow = asMessageTarget(target.contentWindow);
    if (!contentWindow) return;
    try {
      contentWindow.postMessage(message, "*");
    } catch {
      // A navigated or closed frame can reject delivery; the watchdog handles it.
    }
  }

  private sendPing(): void {
    this.post({ type: "ping", content: { documentId: this.documentId } });
    this.awaitingPong = true;
  }

  private maybeStartWatchdog(): void {
    if (this.timerActive) return;
    if (!this.target || !this.visible) return;
    if (
      this.currentState === "disposed" ||
      this.currentState === "stopped_responding"
    ) {
      return;
    }
    this.timerActive = true;
    this.awaitingPong = false;
    this.missedPings = 0;
    this.sendPing();
    this.timerHandle = this.timers.setInterval(
      () => this.handleWatchdogTick(),
      this.pingIntervalMs,
    );
  }

  private handleWatchdogTick(): void {
    if (!this.timerActive) return;
    if (
      this.currentState === "disposed" ||
      this.currentState === "stopped_responding"
    ) {
      return;
    }
    if (this.awaitingPong) {
      this.missedPings += 1;
      if (this.missedPings >= this.maxMissedPings) {
        this.stopForWatchdog();
        return;
      }
    }
    this.sendPing();
  }

  private stopWatchdog(): void {
    if (this.timerActive) {
      this.timerActive = false;
      const handle = this.timerHandle;
      this.timerHandle = null;
      try {
        this.timers.clearInterval(handle);
      } catch {
        // Timer handles come from the injected environment; ignore cleanup errors.
      }
    } else {
      this.timerHandle = null;
    }
    this.awaitingPong = false;
    this.missedPings = 0;
  }

  private stopForWatchdog(): void {
    if (
      this.currentState === "disposed" ||
      this.currentState === "stopped_responding"
    ) {
      return;
    }
    this.stopWatchdog();
    this.currentState = "stopped_responding";
    this.target = null;
    void this.releaseResources();
    if (this.onStoppedResponding) {
      try {
        this.onStoppedResponding();
      } catch {
        // Watchdog teardown must never throw.
      }
    }
  }

  private releaseResources(): Promise<void> {
    if (this.cleanup) return this.cleanup;
    this.releaseSlot();
    const unmount = this.unmountHost;
    this.unmountHost = null;
    if (!unmount) {
      this.cleanup = Promise.resolve();
      return this.cleanup;
    }
    try {
      const result = unmount();
      this.cleanup = Promise.resolve(result).then(
        () => undefined,
        () => undefined,
      );
    } catch {
      this.cleanup = Promise.resolve();
    }
    return this.cleanup;
  }
}

export class FrameRegistry {
  private readonly maxPrepared: number;
  private prepared = 0;

  constructor(maxPrepared: number = CARD_MOUNTED_FRAMES_MAX) {
    this.maxPrepared = maxPrepared;
  }

  get preparedCount(): number {
    return this.prepared;
  }

  async prepare(options: FrameSessionOptions): Promise<FrameSession> {
    const assembled: AssembledFrameDocument = assembleFrameDocument({
      documentId: options.documentId,
      body: options.body,
      held: true,
    });
    if (this.prepared >= this.maxPrepared) {
      throw new FrameHostError("frame limit reached");
    }
    this.prepared += 1;
    let slotReleased = false;
    const releaseSlot = () => {
      if (slotReleased) return;
      slotReleased = true;
      this.prepared -= 1;
    };
    const id = options.id ?? createSessionId();
    const vehicle = assembled.vehicle;
    const srcdoc = vehicle === "srcdoc" ? assembled.html : null;
    let url: string | null = null;
    let unmount: (() => void | Promise<void>) | null = null;

    try {
      if (vehicle === "loopback") {
        const host = options.host ?? null;
        if (!host) throw new Error("frame host unavailable");
        const mounted = await host.mountScripted({
          documentId: options.documentId,
          body: options.body,
        });
        url = mounted.url;
        unmount = mounted.unmount;
      }
    } catch (error) {
      releaseSlot();
      throw error;
    }

    const prepared: PreparedFrameMount = {
      vehicle,
      srcdoc,
      url,
      csp: assembled.csp,
      scriptHashes: [...assembled.scriptHashes],
    };
    return new FrameSession({
      id,
      documentId: options.documentId,
      prepared,
      unmount,
      releaseSlot,
      visible: options.visible ?? true,
      pingIntervalMs: options.pingIntervalMs ?? BRIDGE_PING_INTERVAL_MS,
      maxMissedPings: options.maxMissedPings ?? BRIDGE_WATCHDOG_MAX_MISSES,
      timers: options.timers ?? defaultTimers,
      onStoppedResponding: options.onStoppedResponding,
      onReady: options.onReady,
    });
  }
}
