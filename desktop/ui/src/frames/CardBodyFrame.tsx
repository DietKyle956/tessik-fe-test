import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  createBridgeHost,
  createCoverBridgeHost,
  type BridgeControlValue,
  type BridgeDeclaredSurface,
  type BridgeHostActionEvent,
  type BridgeHostExpandEvent,
  type BridgeHostFrame,
  type BridgeHostHandle,
  type BridgeHostKeyPress,
  type BridgeHostMessageTarget,
  type BridgeHostOpenerEvent,
  type BridgeHostReadBodyText,
  type BridgeHostResizeInfo,
  type BridgeHostState,
  type BridgeHostVisibilityDocument,
  type BridgeThemeValue,
} from "../bridge";
import { getMessage } from "../generated/messages";
import { createDevFrameHost } from "./devFrameHost";
import {
  FrameRegistry,
  type FrameDocumentHost,
  type FrameSession,
} from "./frameHost";
import {
  CARD_MOUNTED_FRAMES_MAX,
  FRAME_SANDBOX,
  FramePolicyError,
  assembleFrameDocument,
  type AssembledFrameDocument,
  type FrameVehicle,
} from "./framePolicy";

export type CardFrameSurface = "inline" | "cover";

export function cardFrameDocumentId(
  cardId: string,
  revisionId: string,
  surface: CardFrameSurface,
): string {
  return `card:${cardId}:${revisionId}:${surface}`;
}

export interface CardBodyFrameHandle {
  collect(timeoutMs?: number): Promise<BridgeControlValue[]>;
  setTheme(theme: BridgeThemeValue): void;
  noteCitizenPress(): void;
  setFrameFocused(focused: boolean): void;
  offerKeyPress(press: BridgeHostKeyPress): boolean;
  isDefaultHostBindingAvailable(): boolean;
  pendingReadCount(): number;
  getState(): BridgeHostState;
}

export interface CardBodyFrameProps {
  cardId: string;
  revisionId: string;
  body: string;
  title: string;
  surface: CardFrameSurface;
  visible?: boolean;
  host?: FrameDocumentHost | null;
  registry?: FrameRegistry;
  declaredSurface?: BridgeDeclaredSurface;
  answers?: Record<string, string>;
  draft?: Record<string, string>;
  theme?: BridgeThemeValue;
  textScale?: number;
  findQuery?: string | null;
  expandState?: string;
  iframeTabIndex?: number;
  readBodyText?: BridgeHostReadBodyText;
  onFrameReady?: () => void;
  onFrameResize?: (info: BridgeHostResizeInfo) => void;
  onFrameAction?: (event: BridgeHostActionEvent) => void;
  onFrameExpand?: (event: BridgeHostExpandEvent) => void;
  onFrameOpener?: (event: BridgeHostOpenerEvent) => void;
  onBridge?: (handle: CardBodyFrameHandle | null) => void;
}

type CardFrameStatus =
  | "preparing"
  | "held"
  | "active"
  | "stopped_responding"
  | "error";

interface CardFrameMountState {
  vehicle: FrameVehicle;
  srcdoc: string | null;
  url: string | null;
  csp: string;
}

interface CardFramePolicyState {
  documentId: string;
  assembled: AssembledFrameDocument | null;
  policyError: string | null;
}

const EMPTY_SURFACE: BridgeDeclaredSurface = {
  actionIds: [],
  questions: [],
  reads: [],
  expandParts: [],
  openerArtifacts: [],
  openerExternalLinks: [],
  openerDraftInsertion: false,
};

const sharedRegistry = new FrameRegistry(CARD_MOUNTED_FRAMES_MAX);

let defaultDevHost: FrameDocumentHost | null = null;

function getDefaultDevHost(): FrameDocumentHost {
  if (defaultDevHost === null) {
    defaultDevHost = createDevFrameHost();
  }
  return defaultDevHost;
}

export function CardBodyFrame({
  cardId,
  revisionId,
  body,
  title,
  surface,
  visible = true,
  host,
  registry,
  declaredSurface,
  answers,
  draft,
  theme = "dark",
  textScale,
  findQuery,
  expandState,
  iframeTabIndex,
  readBodyText,
  onFrameReady,
  onFrameResize,
  onFrameAction,
  onFrameExpand,
  onFrameOpener,
  onBridge,
}: CardBodyFrameProps) {
  const policyState = useMemo<CardFramePolicyState>(() => {
    const documentId = cardFrameDocumentId(cardId, revisionId, surface);
    try {
      const assembled = assembleFrameDocument({
        documentId,
        body,
        held: true,
      });
      return { documentId, assembled, policyError: null };
    } catch (error) {
      const policyError =
        error instanceof FramePolicyError
          ? error.message
          : "Could not prepare Card content";
      return { documentId, assembled: null, policyError };
    }
  }, [cardId, revisionId, surface, body]);

  const { documentId, assembled, policyError } = policyState;

  const [retryNonce, setRetryNonce] = useState(0);
  const [mountState, setMountState] = useState<CardFrameMountState | null>(
    null,
  );
  const [status, setStatus] = useState<CardFrameStatus>(
    policyError ? "error" : "preparing",
  );
  const [inlineHeight, setInlineHeight] = useState(0);

  const sessionRef = useRef<FrameSession | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const bridgeRef = useRef<BridgeHostHandle | null>(null);
  const readyRef = useRef(false);
  const latestRef = useRef({
    visible,
    declaredSurface,
    answers,
    draft,
    theme,
    textScale,
    findQuery,
    expandState,
    readBodyText,
    onFrameReady,
    onFrameResize,
    onFrameAction,
    onFrameExpand,
    onFrameOpener,
    onBridge,
  });
  latestRef.current = {
    visible,
    declaredSurface,
    answers,
    draft,
    theme,
    textScale,
    findQuery,
    expandState,
    readBodyText,
    onFrameReady,
    onFrameResize,
    onFrameAction,
    onFrameExpand,
    onFrameOpener,
    onBridge,
  };

  const iframeProxy = useMemo<BridgeHostFrame>(
    () => ({
      get contentWindow() {
        const frame = iframeRef.current;
        return frame === null ? null : frame.contentWindow;
      },
    }),
    [],
  );

  const bridgeHandle = useMemo<CardBodyFrameHandle>(
    () => ({
      collect(timeoutMs) {
        const bridge = bridgeRef.current;
        if (bridge === null) {
          return Promise.resolve([]);
        }
        return bridge.collect(timeoutMs);
      },
      setTheme(nextTheme) {
        bridgeRef.current?.setTheme(nextTheme);
      },
      noteCitizenPress() {
        bridgeRef.current?.noteCitizenPress();
      },
      setFrameFocused(focused) {
        bridgeRef.current?.setFrameFocused(focused);
      },
      offerKeyPress(press) {
        return bridgeRef.current?.offerKeyPress(press) ?? false;
      },
      isDefaultHostBindingAvailable() {
        return bridgeRef.current?.isDefaultHostBindingAvailable() ?? true;
      },
      pendingReadCount() {
        return bridgeRef.current?.pendingReadCount() ?? 0;
      },
      getState() {
        return bridgeRef.current?.getState() ?? "disposed";
      },
    }),
    [],
  );

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const handlePress = (event: Event) => {
      if (!event.isTrusted) {
        return;
      }
      bridgeRef.current?.noteCitizenPress();
    };
    window.addEventListener("pointerdown", handlePress, true);
    window.addEventListener("keydown", handlePress, true);
    return () => {
      window.removeEventListener("pointerdown", handlePress, true);
      window.removeEventListener("keydown", handlePress, true);
    };
  }, []);

  useEffect(() => {
    setInlineHeight(0);
  }, [documentId, body, retryNonce]);

  useEffect(() => {
    if (policyError) return;
    let cancelled = false;
    let stopped = false;
    let bridgeNotified = false;

    const handlePong = (event: MessageEvent) => {
      const data: unknown = event.data;
      if (typeof data !== "object" || data === null) return;
      if (!("type" in data) || data.type !== "pong") return;
      sessionRef.current?.handleMessage({
        source: event.source,
        data,
      });
    };

    if (typeof window !== "undefined") {
      window.addEventListener("message", handlePong);
    }

    const notifyBridge = (handle: CardBodyFrameHandle | null) => {
      bridgeNotified = handle !== null;
      latestRef.current.onBridge?.(handle);
    };

    const handleStopped = () => {
      if (cancelled || stopped) return;
      stopped = true;
      const bridge = bridgeRef.current;
      bridgeRef.current = null;
      readyRef.current = false;
      bridge?.dispose();
      const session = sessionRef.current;
      sessionRef.current = null;
      void session?.dispose();
      setMountState(null);
      setStatus("stopped_responding");
      if (bridgeNotified) {
        notifyBridge(null);
      }
    };

    const current = latestRef.current;
    let bridge: BridgeHostHandle | null = null;
    try {
      const bridgeOptions = {
        iframe: iframeProxy,
        documentId,
        theme: current.theme,
        textScale: current.textScale,
        answers: current.answers,
        draft: current.draft,
        surface: current.declaredSurface ?? EMPTY_SURFACE,
        held: true,
        visible: current.visible,
        findQuery: current.findQuery ?? undefined,
        readBodyText: (targetId: string) =>
          latestRef.current.readBodyText?.(targetId),
        messageTarget:
          typeof window === "undefined"
            ? undefined
            : (window as unknown as BridgeHostMessageTarget),
        visibilityDocument:
          typeof document === "undefined"
            ? undefined
            : (document as unknown as BridgeHostVisibilityDocument),
        onAction: (event: BridgeHostActionEvent) => {
          latestRef.current.onFrameAction?.(event);
        },
        onExpand: (event: BridgeHostExpandEvent) => {
          latestRef.current.onFrameExpand?.(event);
        },
        onOpener: (event: BridgeHostOpenerEvent) => {
          latestRef.current.onFrameOpener?.(event);
        },
        onResize: (info: BridgeHostResizeInfo) => {
          if (
            typeof info.height === "number" &&
            Number.isFinite(info.height) &&
            info.height > 0
          ) {
            setInlineHeight(info.height);
          }
          latestRef.current.onFrameResize?.(info);
        },
        onReady: () => {
          readyRef.current = true;
          latestRef.current.onFrameReady?.();
          const activeBridge = bridgeRef.current;
          if (activeBridge === null) return;
          if (latestRef.current.visible) {
            activeBridge.activate();
            setStatus("active");
          } else {
            setStatus("held");
          }
        },
        onStoppedResponding: handleStopped,
      };
      bridge =
        surface === "cover"
          ? createCoverBridgeHost({
              ...bridgeOptions,
              expandState: current.expandState ?? "expanded",
            })
          : createBridgeHost(bridgeOptions);
    } catch {
      bridge = null;
    }

    if (bridge === null) {
      setStatus("error");
    } else {
      bridgeRef.current = bridge;
      readyRef.current = false;
      bridge.start();
      notifyBridge(bridgeHandle);
    }

    const activeRegistry = registry ?? sharedRegistry;
    const activeHost = host === undefined ? getDefaultDevHost() : host;

    const prepare = async () => {
      try {
        const session = await activeRegistry.prepare({
          documentId,
          body,
          host: activeHost,
          visible: false,
          onStoppedResponding: handleStopped,
        });
        if (cancelled || stopped) {
          void session.dispose();
          return;
        }
        sessionRef.current = session;
        setMountState(session.mount);
        setStatus(latestRef.current.visible ? "active" : "held");
      } catch {
        if (!cancelled && !stopped) {
          const activeBridge = bridgeRef.current;
          bridgeRef.current = null;
          readyRef.current = false;
          activeBridge?.dispose();
          if (bridgeNotified) {
            notifyBridge(null);
          }
          setStatus("error");
        }
      }
    };

    if (bridge !== null) {
      void prepare();
    }

    return () => {
      cancelled = true;
      if (typeof window !== "undefined") {
        window.removeEventListener("message", handlePong);
      }
      const activeBridge = bridgeRef.current;
      bridgeRef.current = null;
      readyRef.current = false;
      activeBridge?.dispose();
      const session = sessionRef.current;
      sessionRef.current = null;
      void session?.dispose();
      if (bridgeNotified) {
        notifyBridge(null);
      }
    };
  }, [documentId, body, retryNonce, registry, host, surface, policyError, iframeProxy, bridgeHandle]);

  useEffect(() => {
    if (policyError) return;
    const bridge = bridgeRef.current;
    if (bridge === null) return;
    try {
      bridge.setDeclaredSurface(declaredSurface ?? EMPTY_SURFACE);
      bridge.setTheme(theme);
      bridge.setFindQuery(findQuery ?? null);
    } catch {
      setStatus("error");
    }
  }, [declaredSurface, theme, findQuery, documentId, retryNonce, policyError]);

  useEffect(() => {
    const session = sessionRef.current;
    if (session) {
      if (visible) {
        session.show();
      } else {
        session.hide();
      }
      setStatus((current) =>
        current === "error" || current === "stopped_responding"
          ? current
          : visible
            ? "active"
            : "held",
      );
    }
    const bridge = bridgeRef.current;
    if (bridge) {
      bridge.setVisible(visible);
      if (visible && readyRef.current) {
        bridge.activate();
        setStatus((current) =>
          current === "error" || current === "stopped_responding"
            ? current
            : "active",
        );
      }
    }
  }, [visible, mountState, retryNonce]);

  const attachRef = useCallback(
    (element: HTMLIFrameElement | null) => {
      iframeRef.current = element;
      const session = sessionRef.current;
      if (!session) return;
      if (element) {
        session.attach(element);
        if (visibleRef.current) {
          session.show();
        }
      } else {
        session.detach();
      }
    },
    [mountState],
  );

  const retry = () => {
    setMountState(null);
    setStatus("preparing");
    setRetryNonce((nonce) => nonce + 1);
  };

  const displayStatus: CardFrameStatus = policyError ? "error" : status;

  let content: ReactNode = null;
  if (policyError) {
    content = (
      <div className="card-frame-error" role="alert" data-frame-error="policy">
        {getMessage("cards.body.frameError")}
      </div>
    );
  } else if (displayStatus === "stopped_responding") {
    content = (
      <div className="card-frame-error" role="alert" data-frame-error="stopped">
        <span>{getMessage("cards.body.frameStopped")}</span>
        <button
          type="button"
          className="card-secondary-button"
          data-frame-retry=""
          onClick={retry}
        >
          {getMessage("cards.body.frameRetry")}
        </button>
      </div>
    );
  } else if (displayStatus === "error") {
    content = (
      <div className="card-frame-error" role="alert" data-frame-error="error">
        <span>{getMessage("cards.body.frameError")}</span>
        <button
          type="button"
          className="card-secondary-button"
          data-frame-retry=""
          onClick={retry}
        >
          {getMessage("cards.body.frameRetry")}
        </button>
      </div>
    );
  } else if (mountState) {
    content = (
      <iframe
        className="card-frame-iframe"
        data-frame-iframe=""
        data-frame-vehicle={mountState.vehicle}
        sandbox={FRAME_SANDBOX}
        referrerPolicy="no-referrer"
        title={title}
        tabIndex={iframeTabIndex}
        style={
          surface === "inline" && inlineHeight > 0
            ? {
                height: `calc(${inlineHeight}px + (2 * var(--border-width)))`,
              }
            : undefined
        }
        {...(mountState.vehicle === "srcdoc"
          ? { srcDoc: mountState.srcdoc ?? "" }
          : { src: mountState.url ?? "" })}
        onPointerDown={() => {
          bridgeRef.current?.noteCitizenPress();
        }}
        onFocus={() => {
          bridgeRef.current?.noteCitizenPress();
        }}
        ref={attachRef}
      />
    );
  } else {
    content = (
      <p
        className="card-frame-status"
        role="status"
        data-frame-pending=""
      >
        {getMessage("cards.body.frameLoading")}
      </p>
    );
  }

  return (
    <div
      className="card-body-frame"
      data-card-frame=""
      data-frame-surface={surface}
      data-frame-vehicle={assembled?.vehicle ?? "srcdoc"}
      data-frame-status={displayStatus}
    >
      {content}
    </div>
  );
}

export default CardBodyFrame;
