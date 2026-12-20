import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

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

export interface CardBodyFrameProps {
  cardId: string;
  revisionId: string;
  body: string;
  title: string;
  surface: CardFrameSurface;
  visible?: boolean;
  host?: FrameDocumentHost | null;
  registry?: FrameRegistry;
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

  const sessionRef = useRef<FrameSession | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    if (policyError) return;
    let cancelled = false;

    const handleMessage = (event: MessageEvent) => {
      sessionRef.current?.handleMessage({
        source: event.source,
        data: event.data,
      });
    };

    if (typeof window !== "undefined") {
      window.addEventListener("message", handleMessage);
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
          onStoppedResponding: () => {
            if (cancelled) return;
            sessionRef.current = null;
            setMountState(null);
            setStatus("stopped_responding");
          },
        });
        if (cancelled) {
          void session.dispose();
          return;
        }
        sessionRef.current = session;
        setMountState(session.mount);
        setStatus(visible ? "active" : "held");
      } catch {
        if (!cancelled) {
          setStatus("error");
        }
      }
    };

    void prepare();

    return () => {
      cancelled = true;
      if (typeof window !== "undefined") {
        window.removeEventListener("message", handleMessage);
      }
      const session = sessionRef.current;
      sessionRef.current = null;
      void session?.dispose();
    };
  }, [documentId, body, retryNonce, registry, host]);

  useEffect(() => {
    const session = sessionRef.current;
    if (!session) return;
    if (visible) {
      session.show();
      setStatus("active");
    } else {
      session.hide();
      setStatus("held");
    }
  }, [visible, mountState]);

  const attachRef = useCallback(
    (element: HTMLIFrameElement | null) => {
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
        {...(mountState.vehicle === "srcdoc"
          ? { srcDoc: mountState.srcdoc ?? "" }
          : { src: mountState.url ?? "" })}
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
      data-frame-vehicle={assembled?.vehicle ?? "srcdoc"}
      data-frame-status={displayStatus}
    >
      {content}
    </div>
  );
}

export default CardBodyFrame;
