import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useModalFocus } from "../a11y/modalFocus";
import {
  BridgeOpenerKind,
  type BridgeDeclaredSurface,
  type BridgeHostActionEvent,
  type BridgeHostExpandEvent,
  type BridgeHostOpenerEvent,
  type BridgeHostReadBodyText,
  type BridgeHostResizeInfo,
} from "../bridge";
import type {
  CardAnswer,
  CardRevision,
  CardSnapshot,
} from "../contract/generated";
import {
  CardBodyFrame,
  type CardBodyFrameHandle,
} from "../frames/CardBodyFrame";
import {
  formatMessage,
  getMessage,
  type MessageId,
} from "../generated/messages";
import { formatReplyTimestamp } from "../lib/format";
import { isEditableTarget } from "../lib/keyboard";
import {
  normalizeProjectFocus,
  type ProjectOption,
} from "../shell/shellData";
import {
  patchCardsViewState,
  type CardsViewState,
} from "../shell/viewState";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import {
  buildCardFindModel,
  cardAuthorLabel,
  cardCheckStatusLabel,
  cardKindLabel,
  cardStatusLabel,
  deriveCardMetaLabels,
  matchesForField,
  sortCardMessages,
  taskHumanLabel,
  type CardFindMatch,
} from "./cardFind";
import { buildCardFrameSurface } from "./cardFrameSurface";
import {
  buildMarkReadCommand,
  buildReplyCommand,
  deriveCardKind,
  extractSafeLinks,
  orderHistoryCards,
  orderOpenCards,
  planCardAction,
  planCardWithdraw,
  reconcileCardSelection,
  resolveCardEffectIntent,
  shouldMarkCardRead,
  stepCardSelection,
  type AcceptedCardActionPlan,
} from "./cardModel";
import type {
  ArtifactPayload,
  CardActionRefusalReason,
  CardDataSource,
  CardEffectIntent,
  CardEvidence,
  CardKind,
  CardMessage,
  CardPicture,
} from "./cardWire";

export interface CardsStageProps {
  cards: readonly CardSnapshot[];
  projects: readonly ProjectOption[];
  isMac: boolean;
  dataSource?: CardDataSource | null;
  initialCardId?: string | null;
  initialCardRequestId?: number;
  viewState?: CardsViewState;
  onViewStateChange?: (patch: Partial<CardsViewState>) => void;
  onOpenExternalLink?: (url: string) => void;
  onCardEffect?: (intent: CardEffectIntent) => void;
  onCardDetail?: (card: CardSnapshot) => void;
  onInsertDraft?: (text: string) => void;
  onAnnounce?: (message: string) => void;
  projectFocus?: string | null;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  tasks?: readonly TaskRecord[];
  drones?: readonly DroneRecord[];
  onOpenProject?: (projectId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenDrone?: (droneId: string) => void;
}

export interface CardPagerState {
  current: number;
  total: number;
  canPrev: boolean;
  canNext: boolean;
}

export interface CardFindState {
  open: boolean;
  query: string;
  matches?: readonly CardFindMatch[];
  currentIndex: number;
}

export interface CardArtifactViewerState {
  artifactId: string;
  contentType: string | null;
  url: string | null;
  text: string | null;
  loading: boolean;
  error: boolean;
}

export interface CardHostChromeProps {
  card: CardSnapshot;
  evidence?: CardEvidence | null;
  revision?: CardRevision | null;
  messages?: readonly CardMessage[];
  projects?: readonly ProjectOption[];
  tasks?: readonly TaskRecord[];
  drones?: readonly DroneRecord[];
  globalCue?: string | null;
  kind?: CardKind;
  historyMode?: boolean;
  pager?: Partial<CardPagerState>;
  revisionId?: string;
  find?: CardFindState;
  artifactUrls?: Readonly<Record<string, string>>;
  artifactViewer?: CardArtifactViewerState | null;
  expanded?: boolean;
  loading?: boolean;
  detailError?: boolean;
  actionPending?: boolean;
  actionError?: string | null;
  refusalReason?: CardActionRefusalReason | null;
  replyDraft?: string;
  replySubmitting?: boolean;
  replyError?: string | null;
  externalLinks?: readonly string[];
  declaredSurface?: BridgeDeclaredSurface;
  answers?: Record<string, string>;
  draft?: Record<string, string>;
  frameExpandState?: string;
  readBodyText?: BridgeHostReadBodyText;
  onFrameAction?: (event: BridgeHostActionEvent) => void;
  onFrameExpand?: (event: BridgeHostExpandEvent) => void;
  onFrameOpener?: (event: BridgeHostOpenerEvent) => void;
  onFrameResize?: (info: BridgeHostResizeInfo) => void;
  onFrameReady?: () => void;
  onBridgeHandle?: (handle: CardBodyFrameHandle | null) => void;
  onPrev?: () => void;
  onNext?: () => void;
  onToggleHistory?: () => void;
  onAction?: (actionId: string) => void;
  onWithdraw?: () => void;
  onReplyDraftChange?: (value: string) => void;
  onReplySubmit?: () => void;
  onFindOpen?: () => void;
  onFindChange?: (value: string) => void;
  onFindPrev?: () => void;
  onFindNext?: () => void;
  onFindClose?: () => void;
  onExpand?: () => void;
  onCollapse?: () => void;
  onArtifactOpen?: (artifactId: string) => void;
  onArtifactClose?: () => void;
  onOpenExternalLink?: (url: string) => void;
  onRetry?: () => void;
  onOpenProject?: (projectId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenDrone?: (droneId: string) => void;
}

export function resolveActionRevisionId(
  card: Pick<CardSnapshot, "currentRevisionId">,
  revision: Pick<CardRevision, "revisionId"> | null,
): string {
  return revision?.revisionId ?? card.currentRevisionId;
}

const DEFAULT_PAGER: CardPagerState = {
  current: 1,
  total: 1,
  canPrev: false,
  canNext: false,
};

const DEFAULT_FIND: CardFindState = {
  open: false,
  query: "",
  matches: [],
  currentIndex: 0,
};

export function cardsHistoryTogglePatch(
  view: Pick<CardsViewState, "historyMode">,
): Partial<CardsViewState> {
  return { historyMode: !view.historyMode };
}

export function cardsSelectionPatch(
  historyMode: boolean,
  nextId: string,
): Partial<CardsViewState> {
  return historyMode
    ? { historySelectedId: nextId }
    : { openSelectedId: nextId };
}

export function cardsFindQueryPatch(value: string): Partial<CardsViewState> {
  return { findQuery: value, findIndex: 0 };
}

export function cardsFindStepIndex(
  currentIndex: number,
  total: number,
  direction: -1 | 1,
): number {
  if (total <= 0) {
    return 0;
  }
  const clamped = Math.min(Math.max(currentIndex, 0), total - 1);
  return (clamped + direction + total) % total;
}

export function cardsFindIndexResetPatch(input: {
  previousActiveId: string | null;
  activeId: string | null;
  previousRevisionId: string | null;
  revisionId: string | null;
}): Partial<CardsViewState> | null {
  if (input.activeId !== input.previousActiveId) {
    return { findIndex: 0 };
  }
  if (
    input.previousRevisionId !== null &&
    input.revisionId !== null &&
    input.previousRevisionId !== input.revisionId
  ) {
    return { findIndex: 0 };
  }
  return null;
}

export function reconcileCardsViewSelectionPatch(
  selectedId: string | null,
  field: "openSelectedId" | "historySelectedId",
  previousIds: readonly string[],
  currentIds: readonly string[],
): Partial<CardsViewState> | null {
  const reconciled = reconcileCardSelection(
    previousIds,
    selectedId,
    currentIds,
  );
  if (reconciled === selectedId) {
    return null;
  }
  return field === "openSelectedId"
    ? { openSelectedId: reconciled }
    : { historySelectedId: reconciled };
}

const EMPTY_FRAME_DRAFT: Record<string, string> = {};
const EMPTY_CARD_ACTIONS: CardSnapshot["actions"] = [];
const frameTextEncoder = new TextEncoder();

function answersFromRecord(
  record: Readonly<Record<string, string>>,
): CardAnswer[] {
  return Object.keys(record)
    .sort()
    .map((name) => ({ name, value: record[name] ?? "" }));
}

function nonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : value;
}

function restoreFindTriggerFocus(): void {
  if (typeof document === "undefined") {
    return;
  }
  const focusTrigger = () => {
    const trigger = document.querySelector<HTMLElement>(
      "[data-card-find-open]",
    );
    if (trigger !== null && trigger.isConnected) {
      trigger.focus();
    }
  };
  if (
    typeof window !== "undefined" &&
    typeof window.requestAnimationFrame === "function"
  ) {
    window.requestAnimationFrame(focusTrigger);
  } else {
    setTimeout(focusTrigger, 0);
  }
}

function createObjectUrlFromPayload(payload: ArtifactPayload): string | null {
  if (
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    typeof Blob === "undefined"
  ) {
    return null;
  }
  try {
    const bytes = new Uint8Array(payload.bytes);
    const blob = new Blob([bytes], { type: payload.contentType });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

function revokeObjectUrl(url: string | null): void {
  if (url === null) {
    return;
  }
  if (
    typeof URL === "undefined" ||
    typeof URL.revokeObjectURL !== "function"
  ) {
    return;
  }
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke failures.
  }
}

interface PictureListProps {
  side: "before" | "after";
  pictures: readonly CardPicture[];
  artifactUrls: Readonly<Record<string, string>>;
  onArtifactOpen?: (artifactId: string) => void;
}

function PictureList({
  side,
  pictures,
  artifactUrls,
  onArtifactOpen,
}: PictureListProps) {
  const headingId =
    side === "before" ? "cards.evidence.before" : "cards.evidence.after";
  return (
    <div className="card-picture-group" data-picture-side={side}>
      <h3 className="card-subheading">{getMessage(headingId)}</h3>
      {pictures.length > 0 ? (
        <ul className="card-picture-list">
          {pictures.map((picture, index) => {
            const url = artifactUrls[picture.artifactId];
            const captionLabel =
              picture.caption.length > 0
                ? picture.caption
                : picture.alt.length > 0
                  ? picture.alt
                  : picture.artifactId;
            return (
              <li
                key={`${side}-${picture.artifactId}-${index}`}
                className="card-picture-item"
              >
                <figure className="card-picture" data-picture={side}>
                  <img
                    className="card-picture-image"
                    alt={picture.alt}
                    src={url}
                  />
                  <figcaption className="card-picture-caption">
                    {picture.caption}
                  </figcaption>
                  {side === "after" && picture.isNew === true ? (
                    <span className="card-picture-new" data-picture-new="">
                      {getMessage("cards.evidence.new")}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="card-file-button"
                    data-artifact-open={picture.artifactId}
                    aria-label={formatMessage("cards.picture.openLabel", {
                      caption: captionLabel,
                    })}
                    onClick={() => onArtifactOpen?.(picture.artifactId)}
                  >
                    {getMessage("cards.picture.open")}
                  </button>
                </figure>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

type CardDisclosureName = "links" | "evidence" | "checks" | "replies";

interface CardDisclosureProps {
  name: CardDisclosureName;
  defaultOpen: boolean;
  summary: string;
  revealKey?: number | null;
  children: ReactNode;
}

function CardDisclosure({
  name,
  defaultOpen,
  summary,
  revealKey = null,
  children,
}: CardDisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (revealKey === null || revealKey === undefined) {
      return;
    }
    setOpen(true);
    const reveal = () => {
      const target = detailsRef.current?.querySelector<HTMLElement>(
        "[data-find-current]",
      );
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ block: "nearest" });
      }
    };
    if (
      typeof window !== "undefined" &&
      typeof window.requestAnimationFrame === "function"
    ) {
      const frame = window.requestAnimationFrame(reveal);
      return () => window.cancelAnimationFrame(frame);
    }
    const timeout = setTimeout(reveal, 0);
    return () => clearTimeout(timeout);
  }, [revealKey]);
  const dataAttribute =
    name === "links"
      ? { "data-card-links": "" }
      : name === "evidence"
        ? { "data-card-evidence": "" }
        : name === "checks"
          ? { "data-card-checks": "" }
          : { "data-card-replies": "" };
  return (
    <details
      ref={detailsRef}
      className={`card-section card-disclosure card-${name}`}
      data-card-disclosure={name}
      {...dataAttribute}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        className="card-disclosure-summary"
        data-disclosure-summary={name}
      >
        {summary}
      </summary>
      <div className="card-disclosure-body">{children}</div>
    </details>
  );
}

export function CardHostChrome({
  card,
  evidence = null,
  revision = null,
  messages = [],
  projects = [],
  tasks = [],
  drones = [],
  globalCue = null,
  kind,
  historyMode = false,
  pager,
  revisionId,
  find = DEFAULT_FIND,
  artifactUrls = {},
  artifactViewer = null,
  expanded = false,
  loading = false,
  detailError = false,
  actionPending = false,
  actionError = null,
  refusalReason = null,
  replyDraft = "",
  replySubmitting = false,
  replyError = null,
  externalLinks,
  declaredSurface,
  answers,
  draft,
  frameExpandState,
  readBodyText,
  onFrameAction,
  onFrameExpand,
  onFrameOpener,
  onFrameResize,
  onFrameReady,
  onBridgeHandle,
  onPrev,
  onNext,
  onToggleHistory,
  onAction,
  onWithdraw,
  onReplyDraftChange,
  onReplySubmit,
  onFindOpen,
  onFindChange,
  onFindPrev,
  onFindNext,
  onFindClose,
  onExpand,
  onCollapse,
  onArtifactOpen,
  onArtifactClose,
  onOpenExternalLink,
  onRetry,
  onOpenProject,
  onOpenTask,
  onOpenDrone,
}: CardHostChromeProps) {
  const resolvedKind = kind ?? deriveCardKind(card);
  const pagerState: CardPagerState = { ...DEFAULT_PAGER, ...(pager ?? {}) };
  const resolvedRevisionId =
    revisionId ?? resolveActionRevisionId(card, revision);
  const findState = find ?? DEFAULT_FIND;
  const bodyText = revision?.body ?? "";
  const findMatches = findState.matches ?? [];
  const safeFindIndex =
    findMatches.length === 0
      ? -1
      : Math.max(
          0,
          Math.min(findState.currentIndex, findMatches.length - 1),
        );
  const currentMatch =
    safeFindIndex >= 0 ? (findMatches[safeFindIndex] ?? null) : null;
  const findCountText =
    findMatches.length === 0
      ? findState.query.trim().length === 0
        ? formatMessage("cards.find.count", { current: 0, total: 0 })
        : getMessage("cards.find.none")
      : formatMessage("cards.find.count", {
          current: safeFindIndex + 1,
          total: findMatches.length,
        });
  const findInputRef = useRef<HTMLInputElement>(null);
  const findTriggerRef = useRef<HTMLButtonElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const expandedPanelRef = useRef<HTMLDivElement | null>(null);
  const artifactViewerRef = useRef<HTMLDivElement | null>(null);
  const withdrawConfirmRef = useRef<HTMLDivElement | null>(null);
  const withdrawTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [withdrawConfirmOpen, setWithdrawConfirmOpen] = useState(false);

  useEffect(() => {
    if (findState.open) {
      findInputRef.current?.focus();
    }
  }, [findState.open]);

  useEffect(() => {
    if (!findState.open || currentMatch === null) {
      return;
    }
    const target = articleRef.current?.querySelector<HTMLElement>(
      "[data-find-current]",
    );
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "nearest" });
    }
  }, [findState.open, safeFindIndex, findMatches, currentMatch]);

  const scheduleFindTriggerFocus = useCallback(() => {
    if (typeof document === "undefined") {
      return;
    }
    const focusTrigger = () => {
      const trigger = findTriggerRef.current;
      if (trigger !== null && trigger.isConnected) {
        trigger.focus();
      }
    };
    if (
      typeof window !== "undefined" &&
      typeof window.requestAnimationFrame === "function"
    ) {
      window.requestAnimationFrame(focusTrigger);
    } else {
      setTimeout(focusTrigger, 0);
    }
  }, []);

  useModalFocus(expandedPanelRef, expanded);
  useModalFocus(artifactViewerRef, artifactViewer !== null);
  useModalFocus(withdrawConfirmRef, withdrawConfirmOpen, {
    onEscape: () => {
      if (!actionPending) {
        setWithdrawConfirmOpen(false);
      }
    },
    returnFocusRef: withdrawTriggerRef,
  });

  useEffect(() => {
    setWithdrawConfirmOpen(false);
  }, [card.id]);

  const handleFindClose = () => {
    onFindClose?.();
    scheduleFindTriggerFocus();
  };

  const handleWithdrawConfirm = () => {
    onWithdraw?.();
    setWithdrawConfirmOpen(false);
  };

  const isOpenCard =
    !historyMode && String(card.status) === "open";
  const projectId = nonEmpty(card.projectId);
  const taskId = nonEmpty(card.taskId);
  const droneId = nonEmpty(card.droneId);
  const sessionId = nonEmpty(card.sessionId);
  const metaLabels = deriveCardMetaLabels({
    card,
    projects,
    tasks,
    drones,
    kind: resolvedKind,
  });
  const links = externalLinks ?? extractSafeLinks(revision?.body ?? "");
  const sortedMessages = sortCardMessages(messages);
  const canSubmitReply = replyDraft.trim().length > 0 && !replySubmitting;

  const renderFindText = (fieldKey: string, text: string): ReactNode => {
    const fieldMatches = matchesForField(findMatches, fieldKey);
    if (fieldMatches.length === 0) {
      return text;
    }
    const nodes: ReactNode[] = [];
    let cursor = 0;
    for (const match of fieldMatches) {
      if (match.start > cursor) {
        nodes.push(text.slice(cursor, match.start));
      }
      nodes.push(
        <mark
          key={`${fieldKey}-${match.index}`}
          className="card-find-match"
          data-find-region={match.region}
          data-find-match-index={match.index}
          data-find-current={match.index === safeFindIndex ? "" : undefined}
        >
          {text.slice(match.start, match.end)}
        </mark>,
      );
      cursor = match.end;
    }
    if (cursor < text.length) {
      nodes.push(text.slice(cursor));
    }
    return nodes;
  };
  const evidenceRows: readonly {
    key: string;
    labelId: MessageId;
    text: string;
  }[] =
    evidence === null
      ? []
      : [
          {
            key: "whatChanged",
            labelId: "cards.evidence.whatChanged",
            text: evidence.whatChanged,
          },
          {
            key: "verified",
            labelId: "cards.evidence.verified",
            text: evidence.verified,
          },
          {
            key: "risk",
            labelId: "cards.evidence.risk",
            text: evidence.risk,
          },
          {
            key: "notDone",
            labelId: "cards.evidence.notDone",
            text: evidence.notDone,
          },
        ];

  const decisionFooter = (
    <>
      {actionError !== null ? (
        <p className="card-action-error" role="alert" data-action-error="">
          {actionError}
        </p>
      ) : null}
      {refusalReason !== null ? (
        <p
          className="card-action-error"
          role="alert"
          data-action-refusal={refusalReason}
        >
          {refusalReason === "stale_revision"
            ? getMessage("cards.action.stale")
            : getMessage("cards.action.error")}
        </p>
      ) : null}
      <div className="card-actions">
        {card.actions.map((action) => {
          const classes = ["card-action"];
          if (action.default === true) {
            classes.push("card-action-default");
          }
          if (action.danger === true) {
            classes.push("card-action-danger");
          }
          if (action.declines === true) {
            classes.push("card-action-declines");
          }
          return (
            <button
              key={action.id}
              type="button"
              className={classes.join(" ")}
              data-card-action={action.id}
              data-action-effect={action.effect?.type ?? "reply"}
              disabled={actionPending}
              onClick={() => onAction?.(action.id)}
            >
              {action.label}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="card-withdraw"
        data-card-withdraw=""
        disabled={actionPending}
        onClick={(event) => {
          withdrawTriggerRef.current = event.currentTarget;
          setWithdrawConfirmOpen(true);
        }}
      >
        {getMessage("cards.action.withdraw")}
      </button>
    </>
  );

  return (
    <>
      <div className="cards-stage" data-cards-stage="">
        <div className="cards-stage-toolbar">
          <button
            type="button"
            className="cards-history-toggle"
            data-history-toggle=""
            aria-pressed={historyMode}
            onClick={onToggleHistory}
          >
            {historyMode
              ? getMessage("cards.history.hide")
              : getMessage("cards.history.show")}
          </button>
          <div
            className="cards-pager"
            data-card-pager=""
            role="group"
            aria-label={getMessage("cards.pager.label")}
          >
            <button
              type="button"
              className="cards-pager-button"
              data-pager-prev=""
              aria-label={getMessage("cards.pager.previous")}
              disabled={!pagerState.canPrev}
              onClick={onPrev}
            >
              {"\u2039"}
            </button>
            <span className="cards-pager-position" data-pager-position="">
              {formatMessage("cards.pager.position", {
                current: pagerState.current,
                total: pagerState.total,
              })}
            </span>
            <button
              type="button"
              className="cards-pager-button"
              data-pager-next=""
              aria-label={getMessage("cards.pager.next")}
              disabled={!pagerState.canNext}
              onClick={onNext}
            >
              {"\u203a"}
            </button>
          </div>
          <button
            ref={findTriggerRef}
            type="button"
            className="card-secondary-button"
            data-card-find-open=""
            aria-pressed={findState.open}
            onClick={onFindOpen}
          >
            {getMessage("cards.find.open")}
          </button>
        </div>

        {globalCue !== null ? (
          <p className="cards-global-cue" data-cards-global-cue="">
            {globalCue}
          </p>
        ) : null}

        {findState.open ? (
          <div
            className="cards-find"
            data-card-find=""
            role="search"
            aria-label={getMessage("cards.find.label")}
          >
            <input
              ref={findInputRef}
              className="cards-find-input"
              data-card-find-input=""
              type="text"
              value={findState.query}
              aria-label={getMessage("cards.find.label")}
              placeholder={getMessage("cards.find.placeholder")}
              onChange={(event) => onFindChange?.(event.currentTarget.value)}
            />
            <span
              className="cards-find-count"
              data-find-count=""
              role="status"
              aria-live="polite"
            >
              {findCountText}
            </span>
            <button
              type="button"
              className="cards-find-button"
              data-find-prev=""
              aria-label={getMessage("cards.find.previous")}
              disabled={findMatches.length === 0}
              onClick={onFindPrev}
            >
              {"\u2039"}
            </button>
            <button
              type="button"
              className="cards-find-button"
              data-find-next=""
              aria-label={getMessage("cards.find.next")}
              disabled={findMatches.length === 0}
              onClick={onFindNext}
            >
              {"\u203a"}
            </button>
            <button
              type="button"
              className="cards-find-button"
              data-find-close=""
              aria-label={getMessage("cards.find.close")}
              onClick={handleFindClose}
            >
              {"\u00d7"}
            </button>
          </div>
        ) : null}

        <article
          ref={articleRef}
          className="card-host"
          data-card-id={card.id}
          data-card-history={historyMode ? "true" : undefined}
          data-rendered-revision={resolvedRevisionId}
          aria-label={getMessage("cards.region.label")}
        >
          <header className="card-header">
            <div className="card-chips">
              <span
                className="card-chip card-chip-kind"
                data-card-kind={resolvedKind}
                data-card-chip=""
              >
                {renderFindText("meta:kind", metaLabels.kind)}
              </span>
              <span
                className="card-chip card-chip-status"
                data-card-status={String(card.status)}
              >
                {renderFindText("meta:status", metaLabels.status)}
              </span>
            </div>
            <h2 className="card-title" data-card-title="">
              {renderFindText("title", card.title)}
            </h2>
            <div className="card-meta">
              <span className="card-meta-item card-author" data-card-author="">
                {renderFindText("meta:author", metaLabels.author)}
              </span>
              {projectId !== null && metaLabels.project !== null ? (
                <button
                  type="button"
                  className="shell-chip card-scope-button"
                  data-project-chip=""
                  data-scope-project={projectId}
                  onClick={() => onOpenProject?.(projectId)}
                >
                  {renderFindText("meta:project", metaLabels.project)}
                </button>
              ) : null}
              {taskId !== null && metaLabels.task !== null ? (
                <button
                  type="button"
                  className="card-chip card-scope card-scope-button"
                  data-scope-task={taskId}
                  onClick={() => onOpenTask?.(taskId)}
                >
                  {renderFindText("meta:task", metaLabels.task)}
                </button>
              ) : null}
              {droneId !== null && metaLabels.drone !== null ? (
                <button
                  type="button"
                  className="card-chip card-scope card-scope-button"
                  data-scope-drone={droneId}
                  onClick={() => onOpenDrone?.(droneId)}
                >
                  {renderFindText("meta:drone", metaLabels.drone)}
                </button>
              ) : null}
              {sessionId !== null && metaLabels.conversation !== null ? (
                <span
                  className="card-meta-item card-scope-metadata"
                  data-scope-conversation=""
                >
                  {renderFindText(
                    "meta:conversation",
                    metaLabels.conversation,
                  )}
                </span>
              ) : null}
            </div>
          </header>

          {loading ? (
            <p
              className="card-status-message"
              role="status"
              data-card-loading=""
            >
              {getMessage("cards.detail.loading")}
            </p>
          ) : null}

          {detailError ? (
            <div className="card-error" role="alert" data-card-detail-error="">
              <p className="card-error-copy">
                {getMessage("cards.detail.error")}
              </p>
              {onRetry ? (
                <button
                  type="button"
                  className="card-secondary-button"
                  data-card-retry=""
                  onClick={onRetry}
                >
                  {getMessage("cards.detail.retry")}
                </button>
              ) : null}
            </div>
          ) : null}

          <div
            className="card-content-scroll"
            data-card-content-scroll=""
          >
          <section className="card-section card-body-section">
            <div className="card-section-head">
              <h3 className="card-section-heading">
                {getMessage("cards.body.heading")}
              </h3>
              <div className="card-body-tools">
                {revision !== null ? (
                  <span className="cards-version" data-card-version="">
                    {formatMessage("cards.body.version", {
                      number: revision.revisionNumber,
                    })}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="card-secondary-button"
                  data-card-expand=""
                  aria-expanded={expanded}
                  disabled={revision === null}
                  onClick={onExpand}
                >
                  {getMessage("cards.action.expand")}
                </button>
              </div>
            </div>
            {revision !== null ? (
              <div className="card-body-preview" data-card-body="">
                <CardBodyFrame
                  cardId={card.id}
                  revisionId={resolvedRevisionId}
                  body={bodyText}
                  title={getMessage("cards.body.frameTitle")}
                  surface="inline"
                  declaredSurface={declaredSurface}
                  answers={answers}
                  draft={draft}
                  findQuery={findState.open ? findState.query : null}
                  readBodyText={readBodyText}
                  onFrameReady={onFrameReady}
                  onFrameResize={onFrameResize}
                  onFrameAction={onFrameAction}
                  onFrameExpand={onFrameExpand}
                  onFrameOpener={onFrameOpener}
                  onBridge={onBridgeHandle}
                />
              </div>
            ) : (
              <p className="card-body-empty">
                {getMessage("cards.body.empty")}
              </p>
            )}
          </section>

          {links.length > 0 ? (
            <CardDisclosure
              key={`links:${card.id}:${resolvedRevisionId}`}
              name="links"
              defaultOpen={false}
              summary={formatMessage("cards.links.summary", {
                count: links.length,
              })}
            >
              <ul className="card-link-list">
                {links.map((url, index) => (
                  <li key={`${url}-${index}`} className="card-link-item">
                    <button
                      type="button"
                      className="card-link-button"
                      data-external-link={url}
                      aria-label={formatMessage("cards.links.open", { url })}
                      onClick={() => onOpenExternalLink?.(url)}
                    >
                      {url}
                    </button>
                  </li>
                ))}
              </ul>
            </CardDisclosure>
          ) : null}

          {evidence !== null ? (
            <CardDisclosure
              key={`evidence:${card.id}:${resolvedRevisionId}`}
              name="evidence"
              defaultOpen={true}
              summary={getMessage("cards.evidence.heading")}
              revealKey={
                currentMatch?.region === "evidence" ? currentMatch.index : null
              }
            >
              <dl className="card-evidence-rows">
                {evidenceRows.map((row) => (
                  <div
                    key={row.key}
                    className="card-evidence-row"
                    data-evidence-row={row.key}
                  >
                    <dt className="card-evidence-label">
                      {renderFindText(
                        `evidence:${row.key}:label`,
                        getMessage(row.labelId),
                      )}
                    </dt>
                    <dd className="card-evidence-value">
                      {renderFindText(`evidence:${row.key}:value`, row.text)}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="card-pictures" data-card-pictures="">
                <h3 className="card-subheading">
                  {getMessage("cards.evidence.pictures")}
                </h3>
                <PictureList
                  side="before"
                  pictures={evidence.pictures.before}
                  artifactUrls={artifactUrls}
                  onArtifactOpen={onArtifactOpen}
                />
                <PictureList
                  side="after"
                  pictures={evidence.pictures.after}
                  artifactUrls={artifactUrls}
                  onArtifactOpen={onArtifactOpen}
                />
              </div>
            </CardDisclosure>
          ) : null}

          {evidence !== null ? (
            <CardDisclosure
              key={`checks:${card.id}:${resolvedRevisionId}`}
              name="checks"
              defaultOpen={true}
              summary={formatMessage("cards.checks.summary", {
                count: evidence.checks.length,
              })}
              revealKey={
                currentMatch?.region === "checks" ? currentMatch.index : null
              }
            >
              {evidence.checks.length === 0 ? (
                <p className="card-checks-empty">
                  {getMessage("cards.checks.empty")}
                </p>
              ) : (
                <ul className="card-check-list">
                  {evidence.checks.map((check, index) => {
                    const logArtifactId = nonEmpty(check.logArtifactId);
                    return (
                      <li
                        key={`${check.name}-${index}`}
                        className="card-check-row"
                        data-check-row=""
                        data-check-status={check.status}
                      >
                        <span className="card-check-name">
                          {renderFindText(`checks:${index}:name`, check.name)}
                        </span>
                        <span
                          className={`card-check-status card-check-status-${check.status}`}
                          data-check-status-label=""
                        >
                          {renderFindText(
                            `checks:${index}:status`,
                            cardCheckStatusLabel(check.status),
                          )}
                        </span>
                        {check.summary !== undefined &&
                        check.summary.length > 0 ? (
                          <span className="card-check-summary">
                            {renderFindText(
                              `checks:${index}:summary`,
                              check.summary,
                            )}
                          </span>
                        ) : null}
                        {logArtifactId !== null ? (
                          <button
                            type="button"
                            className="card-file-button"
                            data-artifact-open={logArtifactId}
                            aria-label={formatMessage(
                              "cards.checks.openLogLabel",
                              { name: check.name },
                            )}
                            onClick={() => onArtifactOpen?.(logArtifactId)}
                          >
                            {getMessage("cards.checks.openLog")}
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardDisclosure>
          ) : null}

          <CardDisclosure
            key={`replies:${card.id}:${resolvedRevisionId}`}
            name="replies"
            defaultOpen={false}
            summary={
              sortedMessages.length > 0
                ? formatMessage("cards.replies.summary", {
                    count: sortedMessages.length,
                  })
                : getMessage("cards.replies.summaryEmpty")
            }
            revealKey={
              currentMatch?.region === "replies" ? currentMatch.index : null
            }
          >
            {sortedMessages.length === 0 ? (
              <p className="card-replies-empty">
                {getMessage("cards.replies.empty")}
              </p>
            ) : (
              <ul className="card-replies-list" data-reply-list="">
                {sortedMessages.map((message, index) => {
                  const formattedTimestamp = formatReplyTimestamp(
                    message.createdAt,
                  );
                  return (
                    <li
                      key={message.id}
                      className="card-reply"
                      data-reply-message={message.id}
                    >
                      <div className="card-reply-meta">
                        <span className="card-reply-author">
                          {renderFindText(
                            `replies:${index}:author`,
                            cardAuthorLabel(String(message.author)),
                          )}
                        </span>
                        {formattedTimestamp !== null ? (
                          <time
                            className="card-reply-time"
                            dateTime={message.createdAt}
                          >
                            {formattedTimestamp}
                          </time>
                        ) : null}
                      </div>
                      <p className="card-reply-body">
                        {renderFindText(`replies:${index}:body`, message.body)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
            <form
              className="card-reply-form"
              data-reply-form=""
              onSubmit={(event) => {
                event.preventDefault();
                onReplySubmit?.();
              }}
            >
              <textarea
                className="card-reply-input"
                data-reply-input=""
                rows={2}
                value={replyDraft}
                aria-label={getMessage("cards.replies.label")}
                placeholder={getMessage("cards.replies.placeholder")}
                onChange={(event) =>
                  onReplyDraftChange?.(event.currentTarget.value)
                }
              />
              <div className="card-reply-actions">
                {replyError !== null ? (
                  <p className="card-reply-error" role="alert">
                    {replyError}
                  </p>
                ) : null}
                <button
                  type="submit"
                  className="card-reply-submit"
                  data-reply-submit=""
                  disabled={!canSubmitReply}
                >
                  {replySubmitting
                    ? getMessage("cards.replies.sending")
                    : getMessage("cards.replies.submit")}
                </button>
              </div>
            </form>
          </CardDisclosure>
          </div>

          {isOpenCard ? (
            <footer className="card-footer">{decisionFooter}</footer>
          ) : null}
        </article>
      </div>

      {expanded && revision !== null ? (
        <div
          className="card-overlay-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onCollapse?.();
            }
          }}
        >
          <div
            ref={expandedPanelRef}
            className="card-overlay-panel"
            role="dialog"
            aria-modal={true}
            aria-label={getMessage("cards.expanded.title")}
            data-expanded-body=""
          >
            <div className="card-overlay-header">
              <h2 className="card-overlay-title">
                {getMessage("cards.expanded.title")}
              </h2>
              <button
                type="button"
                className="card-secondary-button"
                data-expanded-close=""
                onClick={onCollapse}
              >
                {getMessage("cards.expand.close")}
              </button>
            </div>
            <div className="card-expanded-body">
              <CardBodyFrame
                cardId={card.id}
                revisionId={resolvedRevisionId}
                body={revision.body}
                title={getMessage("cards.expanded.frameTitle")}
                surface="cover"
                iframeTabIndex={-1}
                declaredSurface={declaredSurface}
                answers={answers}
                draft={draft}
                expandState={frameExpandState ?? "expanded"}
                findQuery={findState.open ? findState.query : null}
                readBodyText={readBodyText}
                onFrameExpand={onFrameExpand}
                onFrameReady={onFrameReady}
                onFrameResize={onFrameResize}
              />
            </div>
            {isOpenCard ? (
              <footer
                className="card-footer card-expanded-footer"
                data-expanded-footer=""
              >
                {decisionFooter}
              </footer>
            ) : null}
          </div>
        </div>
      ) : null}

      {withdrawConfirmOpen ? (
        <div
          className="card-overlay-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget && !actionPending) {
              setWithdrawConfirmOpen(false);
            }
          }}
        >
          <div
            ref={withdrawConfirmRef}
            className="card-overlay-panel"
            role="dialog"
            aria-modal={true}
            aria-labelledby="cards-withdraw-confirm-title"
            data-withdraw-confirm-dialog=""
          >
            <h2
              id="cards-withdraw-confirm-title"
              className="card-overlay-title"
            >
              {getMessage("cards.action.withdrawConfirmTitle")}
            </h2>
            <p className="card-status-message">
              {getMessage("cards.action.withdrawConfirmBody")}
            </p>
            <div className="card-actions">
              <button
                type="button"
                className="card-secondary-button"
                data-withdraw-cancel=""
                disabled={actionPending}
                onClick={() => setWithdrawConfirmOpen(false)}
              >
                {getMessage("cards.action.withdrawCancel")}
              </button>
              <button
                type="button"
                className="card-withdraw"
                data-withdraw-confirm=""
                disabled={actionPending}
                onClick={handleWithdrawConfirm}
              >
                {getMessage("cards.action.withdrawConfirm")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {artifactViewer !== null ? (
        <div
          className="card-overlay-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              onArtifactClose?.();
            }
          }}
        >
          <div
            ref={artifactViewerRef}
            className="card-overlay-panel"
            role="dialog"
            aria-modal={true}
            aria-label={getMessage("cards.file.viewerTitle")}
            data-artifact-viewer=""
          >
            <div className="card-overlay-header">
              <h2 className="card-overlay-title">
                {getMessage("cards.file.viewerTitle")}
              </h2>
              <button
                type="button"
                className="card-secondary-button"
                data-artifact-close=""
                onClick={onArtifactClose}
              >
                {getMessage("cards.file.close")}
              </button>
            </div>
            <p className="card-file-id" data-artifact-id="">
              {artifactViewer.artifactId}
            </p>
            {artifactViewer.loading ? (
              <p className="card-status-message" role="status">
                {getMessage("cards.file.loading")}
              </p>
            ) : null}
            {!artifactViewer.loading && artifactViewer.error ? (
              <p className="card-error-copy" role="alert">
                {getMessage("cards.file.error")}
              </p>
            ) : null}
            {!artifactViewer.loading &&
            !artifactViewer.error &&
            artifactViewer.url !== null ? (
              <img
                className="card-file-image"
                src={artifactViewer.url}
                alt={getMessage("cards.file.imageAlt")}
              />
            ) : null}
            {!artifactViewer.loading &&
            !artifactViewer.error &&
            artifactViewer.url === null &&
            artifactViewer.text !== null ? (
              <pre className="card-file-text" data-artifact-text="">
                {artifactViewer.text}
              </pre>
            ) : null}
            {!artifactViewer.loading &&
            !artifactViewer.error &&
            artifactViewer.url === null &&
            artifactViewer.text === null ? (
              <p className="card-status-message">
                {getMessage("cards.file.unavailable")}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

export default function CardsStage({
  cards,
  projects,
  isMac,
  dataSource = null,
  initialCardId = null,
  initialCardRequestId,
  viewState,
  onViewStateChange,
  onOpenExternalLink,
  onCardEffect,
  onCardDetail,
  onInsertDraft,
  onAnnounce,
  projectFocus = null,
  loading = false,
  error = false,
  onRetry,
  tasks = [],
  drones = [],
  onOpenProject,
  onOpenTask,
  onOpenDrone,
}: CardsStageProps) {
  const openCards = useMemo(() => orderOpenCards(cards), [cards]);
  const historyCards = useMemo(() => orderHistoryCards(cards), [cards]);
  const openIds = useMemo(() => openCards.map((card) => card.id), [openCards]);
  const historyIds = useMemo(
    () => historyCards.map((card) => card.id),
    [historyCards],
  );
  const initialCardIsOpen =
    initialCardId !== null &&
    openCards.some((card) => card.id === initialCardId);
  const initialCardIsHistory =
    initialCardId !== null &&
    !initialCardIsOpen &&
    historyCards.some((card) => card.id === initialCardId);

  const [localViewState, setLocalViewState] = useState<CardsViewState>(() => ({
    historyMode: initialCardIsHistory,
    openSelectedId: initialCardIsOpen
      ? initialCardId
      : (openCards[0]?.id ?? null),
    historySelectedId: initialCardIsHistory
      ? initialCardId
      : (historyCards[0]?.id ?? null),
    findOpen: false,
    findQuery: "",
    findIndex: 0,
  }));
  const controlled = viewState !== undefined;
  const resolvedViewState = viewState ?? localViewState;
  const controlledRef = useRef(controlled);
  controlledRef.current = controlled;
  const viewStateRef = useRef(resolvedViewState);
  viewStateRef.current = resolvedViewState;
  const onViewStateChangeRef = useRef(onViewStateChange);
  onViewStateChangeRef.current = onViewStateChange;
  const applyViewStatePatch = useCallback(
    (patch: Partial<CardsViewState>) => {
      if (controlledRef.current) {
        onViewStateChangeRef.current?.(patch);
        return;
      }
      setLocalViewState((current) => patchCardsViewState(current, patch));
    },
    [],
  );
  const {
    historyMode,
    openSelectedId,
    historySelectedId,
    findOpen,
    findQuery,
    findIndex,
  } = resolvedViewState;
  const prevOpenIdsRef = useRef<readonly string[]>(openIds);
  const prevHistoryIdsRef = useRef<readonly string[]>(historyIds);

  useEffect(() => {
    const previousIds = prevOpenIdsRef.current;
    prevOpenIdsRef.current = openIds;
    const patch = reconcileCardsViewSelectionPatch(
      openSelectedId,
      "openSelectedId",
      previousIds,
      openIds,
    );
    if (patch !== null) {
      applyViewStatePatch(patch);
    }
  }, [openIds, openSelectedId, applyViewStatePatch]);

  useEffect(() => {
    const previousIds = prevHistoryIdsRef.current;
    prevHistoryIdsRef.current = historyIds;
    const patch = reconcileCardsViewSelectionPatch(
      historySelectedId,
      "historySelectedId",
      previousIds,
      historyIds,
    );
    if (patch !== null) {
      applyViewStatePatch(patch);
    }
  }, [historyIds, historySelectedId, applyViewStatePatch]);

  const initialCardTokenRef = useRef<string | null>(null);
  useEffect(() => {
    if (controlledRef.current) {
      return;
    }
    if (initialCardId === null) {
      initialCardTokenRef.current = null;
      return;
    }
    const token = `${initialCardId}::${initialCardRequestId ?? ""}`;
    if (initialCardTokenRef.current === token) {
      return;
    }
    if (openIds.includes(initialCardId)) {
      applyViewStatePatch({
        historyMode: false,
        openSelectedId: initialCardId,
      });
      initialCardTokenRef.current = token;
    } else if (historyIds.includes(initialCardId)) {
      applyViewStatePatch({
        historyMode: true,
        historySelectedId: initialCardId,
      });
      initialCardTokenRef.current = token;
    }
  }, [
    initialCardId,
    initialCardRequestId,
    openIds,
    historyIds,
    applyViewStatePatch,
  ]);

  const queue = historyMode ? historyCards : openCards;
  const queueIds = historyMode ? historyIds : openIds;
  const selectedId = historyMode ? historySelectedId : openSelectedId;
  const activeCard =
    queue.find((card) => card.id === selectedId) ?? queue[0] ?? null;
  const activeId = activeCard?.id ?? null;
  const activeRevisionId = activeCard?.currentRevisionId ?? null;
  const activeIndex =
    activeCard === null
      ? -1
      : queue.findIndex((card) => card.id === activeCard.id);
  const positionCurrent = activeIndex >= 0 ? activeIndex + 1 : 0;
  const positionTotal = queue.length;

  const activeCardRef = useRef<CardSnapshot | null>(activeCard);
  activeCardRef.current = activeCard;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const onCardDetailRef = useRef(onCardDetail);
  onCardDetailRef.current = onCardDetail;

  const [evidence, setEvidence] = useState<CardEvidence | null>(null);
  const [revision, setRevision] = useState<CardRevision | null>(null);
  const [messages, setMessages] = useState<readonly CardMessage[]>([]);
  const renderedRevisionId =
    activeCard === null ? "" : resolveActionRevisionId(activeCard, revision);
  const renderedRevisionIdRef = useRef(renderedRevisionId);
  renderedRevisionIdRef.current = renderedRevisionId;
  const frameHandleRef = useRef<CardBodyFrameHandle | null>(null);
  const [frameAnswers, setFrameAnswers] = useState<Record<string, string>>(
    {},
  );
  const frameAnswersRef = useRef<Record<string, string>>({});
  frameAnswersRef.current = frameAnswers;
  const [frameExpandState, setFrameExpandState] = useState("expanded");
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const detailRequestRef = useRef(0);
  const loadedCardIdRef = useRef<string | null>(null);

  useEffect(() => {
    const requestId = ++detailRequestRef.current;
    setDetailError(false);
    if (
      activeId === null ||
      activeRevisionId === null ||
      dataSource === null
    ) {
      loadedCardIdRef.current = null;
      setEvidence(null);
      setRevision(null);
      setMessages([]);
      setDetailLoading(false);
      return;
    }
    if (loadedCardIdRef.current !== activeId) {
      loadedCardIdRef.current = activeId;
      setEvidence(null);
      setRevision(null);
      setMessages([]);
    }
    const source = dataSource;
    setDetailLoading(true);
    void (async () => {
      try {
        const [detail, fetchedRevision, fetchedMessages] = await Promise.all([
          source.fetchCardDetail(activeId),
          source.fetchCardRevision(activeId, activeRevisionId),
          source.fetchCardMessages(activeId),
        ]);
        if (detailRequestRef.current !== requestId) {
          return;
        }
        setEvidence(detail.evidence);
        setRevision(fetchedRevision);
        setMessages(fetchedMessages);
        setDetailLoading(false);
        onCardDetailRef.current?.(detail.card);
      } catch {
        if (detailRequestRef.current !== requestId) {
          return;
        }
        setDetailLoading(false);
        setDetailError(true);
      }
    })();
    return () => {
      if (detailRequestRef.current === requestId) {
        detailRequestRef.current += 1;
      }
    };
  }, [activeId, activeRevisionId, dataSource, retryNonce]);

  const [windowFocused, setWindowFocused] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return;
    }
    const updateFocus = () => {
      const visibilityHidden = document.visibilityState === "hidden";
      const hasFocus =
        typeof document.hasFocus === "function" ? document.hasFocus() : true;
      setWindowFocused(!visibilityHidden && hasFocus);
    };
    updateFocus();
    window.addEventListener("focus", updateFocus);
    window.addEventListener("blur", updateFocus);
    document.addEventListener("visibilitychange", updateFocus);
    return () => {
      window.removeEventListener("focus", updateFocus);
      window.removeEventListener("blur", updateFocus);
      document.removeEventListener("visibilitychange", updateFocus);
    };
  }, []);

  const markReadAttemptedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (dataSource === null || activeCard === null) {
      return;
    }
    if (!shouldMarkCardRead(activeCard, activeId, windowFocused)) {
      return;
    }
    const key = `${activeCard.id}:${activeCard.currentRevisionId}`;
    if (markReadAttemptedRef.current.has(key)) {
      return;
    }
    markReadAttemptedRef.current.add(key);
    const command = buildMarkReadCommand(activeCard.id);
    void dataSource
      .markCardRead(command.content.cardId)
      .catch(() => {});
  }, [activeCard, activeId, dataSource, windowFocused]);

  const [actionPending, setActionPending] = useState(false);
  const actionPendingRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refusalReason, setRefusalReason] =
    useState<CardActionRefusalReason | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const findResetRef = useRef<{
    activeId: string | null;
    revisionId: string | null;
  }>({
    activeId,
    revisionId: revision?.revisionId ?? null,
  });
  const [expanded, setExpanded] = useState(false);
  const replyTokenRef = useRef(0);
  const [artifactUrls, setArtifactUrls] = useState<
    Readonly<Record<string, string>>
  >({});
  const [artifactViewer, setArtifactViewer] =
    useState<CardArtifactViewerState | null>(null);
  const viewerUrlRef = useRef<string | null>(null);
  const artifactViewerTokenRef = useRef(0);

  useEffect(() => {
    replyTokenRef.current += 1;
    artifactViewerTokenRef.current += 1;
    revokeObjectUrl(viewerUrlRef.current);
    viewerUrlRef.current = null;
    setArtifactViewer(null);
    actionPendingRef.current = false;
    setActionPending(false);
    setActionError(null);
    setRefusalReason(null);
    setReplyDraft("");
    setReplySubmitting(false);
    setReplyError(null);
    setExpanded(false);
    frameAnswersRef.current = {};
    setFrameAnswers({});
    setFrameExpandState("expanded");
  }, [activeId]);

  useEffect(() => {
    setActionError(null);
    setRefusalReason(null);
  }, [activeId, renderedRevisionId]);

  useEffect(() => {
    const previous = findResetRef.current;
    const next = {
      activeId,
      revisionId: revision?.revisionId ?? null,
    };
    findResetRef.current = next;
    const patch = cardsFindIndexResetPatch({
      previousActiveId: previous.activeId,
      activeId: next.activeId,
      previousRevisionId: previous.revisionId,
      revisionId: next.revisionId,
    });
    if (patch !== null) {
      applyViewStatePatch(patch);
    }
  }, [activeId, revision?.revisionId, applyViewStatePatch]);

  useEffect(() => {
    return () => {
      revokeObjectUrl(viewerUrlRef.current);
      viewerUrlRef.current = null;
    };
  }, []);

  const findMatches = useMemo(
    () =>
      activeCard === null
        ? []
        : buildCardFindModel({
            card: activeCard,
            kind: deriveCardKind(activeCard),
            body: revision?.body ?? "",
            evidence,
            messages,
            projects,
            tasks,
            drones,
            query: findQuery,
          }).matches,
    [
      activeCard,
      evidence,
      messages,
      projects,
      tasks,
      drones,
      revision?.body,
      findQuery,
    ],
  );
  useEffect(() => {
    if (findMatches.length === 0) {
      return;
    }
    if (findIndex >= 0 && findIndex < findMatches.length) {
      return;
    }
    const clamped = Math.min(Math.max(findIndex, 0), findMatches.length - 1);
    applyViewStatePatch({ findIndex: clamped });
  }, [findMatches.length, findIndex, applyViewStatePatch]);
  const externalLinks = useMemo(
    () => extractSafeLinks(revision?.body ?? ""),
    [revision?.body],
  );
  const declaredSurface = useMemo<BridgeDeclaredSurface>(
    () =>
      buildCardFrameSurface({
        card: activeCard ?? { actions: EMPTY_CARD_ACTIONS },
        body: revision?.body ?? "",
        evidence,
        allowActions:
          activeCard !== null &&
          String(activeCard.status) === "open" &&
          !historyMode,
        allowDraftInsertion: typeof onInsertDraft === "function",
      }),
    [activeCard, revision?.body, evidence, historyMode, onInsertDraft],
  );
  const handleBridgeHandle = useCallback(
    (handle: CardBodyFrameHandle | null) => {
      frameHandleRef.current = handle;
    },
    [],
  );

  useEffect(() => {
    setArtifactUrls({});
    if (dataSource === null || evidence === null) {
      return;
    }
    const artifactIds = Array.from(
      new Set([
        ...evidence.pictures.before.map((picture) => picture.artifactId),
        ...evidence.pictures.after.map((picture) => picture.artifactId),
      ]),
    );
    if (artifactIds.length === 0) {
      return;
    }
    const source = dataSource;
    let cancelled = false;
    const createdUrls: string[] = [];
    void (async () => {
      const nextUrls: Record<string, string> = {};
      await Promise.all(
        artifactIds.map(async (artifactId) => {
          try {
            const payload = await source.fetchArtifact(artifactId);
            if (cancelled) {
              return;
            }
            const url = createObjectUrlFromPayload(payload);
            if (url === null) {
              return;
            }
            createdUrls.push(url);
            nextUrls[artifactId] = url;
          } catch {
            // Pictures without readable bytes stay without a source.
          }
        }),
      );
      if (cancelled) {
        return;
      }
      setArtifactUrls(nextUrls);
    })();
    return () => {
      cancelled = true;
      createdUrls.forEach((url) => revokeObjectUrl(url));
    };
  }, [dataSource, evidence]);

  const prevSelectionId =
    activeCard === null
      ? null
      : stepCardSelection(queueIds, activeCard.id, -1);
  const nextSelectionId =
    activeCard === null
      ? null
      : stepCardSelection(queueIds, activeCard.id, 1);
  const canPrev = prevSelectionId !== null && prevSelectionId !== activeCard?.id;
  const canNext = nextSelectionId !== null && nextSelectionId !== activeCard?.id;

  function selectNext(direction: -1 | 1) {
    if (activeCard === null) {
      return;
    }
    const nextId = stepCardSelection(queueIds, activeCard.id, direction);
    if (nextId === null || nextId === activeCard.id) {
      return;
    }
    applyViewStatePatch(cardsSelectionPatch(historyMode, nextId));
  }

  function advanceOpenAfterClose(closedId: string) {
    const nextId = stepCardSelection(openIds, closedId, 1);
    if (nextId !== null && nextId !== closedId) {
      applyViewStatePatch({ openSelectedId: nextId });
    }
  }

  function handleToggleHistory() {
    applyViewStatePatch(cardsHistoryTogglePatch(viewStateRef.current));
    setActionError(null);
    setRefusalReason(null);
  }

  function handleRetry() {
    setRetryNonce((value) => value + 1);
  }

  async function answerCardAndApply(
    card: CardSnapshot,
    plan: AcceptedCardActionPlan,
    source: CardDataSource,
  ) {
    try {
      await source.answerCard(plan.command);
      onAnnounce?.(
        formatMessage("a11y.announce.cardAnswered", { title: card.title }),
      );
      if (!mountedRef.current) {
        return;
      }
      const effectIntent =
        plan.effectIntent ??
        (plan.effect !== null ? resolveCardEffectIntent(plan.effect) : null);
      if (effectIntent !== null) {
        onCardEffect?.(effectIntent);
      }
      if (activeCardRef.current?.id === card.id) {
        advanceOpenAfterClose(card.id);
      }
    } catch {
      if (mountedRef.current && activeCardRef.current?.id === card.id) {
        setActionError(getMessage("cards.action.error"));
      }
    }
  }

  function handleAction(actionId: string) {
    if (
      activeCard === null ||
      actionPending ||
      actionPendingRef.current
    ) {
      return;
    }
    const card = activeCard;
    actionPendingRef.current = true;
    setActionError(null);
    setActionPending(true);
    void (async () => {
      try {
        let collected: readonly { name: string; value: string }[] = [];
        const frameHandle = frameHandleRef.current;
        if (frameHandle !== null) {
          try {
            collected = await frameHandle.collect();
          } catch {
            collected = [];
          }
        }
        if (!mountedRef.current) {
          return;
        }
        const latestCard = activeCardRef.current;
        if (latestCard === null || latestCard.id !== card.id) {
          return;
        }
        let answers: CardAnswer[];
        if (frameHandle !== null) {
          const nextAnswers: Record<string, string> = {};
          for (const entry of collected) {
            nextAnswers[entry.name] = entry.value;
          }
          frameAnswersRef.current = nextAnswers;
          setFrameAnswers(nextAnswers);
          answers = answersFromRecord(nextAnswers);
        } else {
          answers = answersFromRecord(frameAnswersRef.current);
        }
        const plan = planCardAction({
          card: latestCard,
          renderedRevisionId: renderedRevisionIdRef.current,
          actionId,
          answers: answers.length > 0 ? answers : undefined,
        });
        if (plan.kind === "refused") {
          setActionError(null);
          setRefusalReason(plan.reason);
          return;
        }
        setRefusalReason(null);
        if (dataSource === null) {
          setActionError(getMessage("cards.action.error"));
          return;
        }
        await answerCardAndApply(latestCard, plan, dataSource);
      } finally {
        if (mountedRef.current && activeCardRef.current?.id === card.id) {
          actionPendingRef.current = false;
          setActionPending(false);
        }
      }
    })();
  }

  function handleFrameAction(event: BridgeHostActionEvent) {
    if (actionPendingRef.current) {
      return;
    }
    const card = activeCardRef.current;
    if (
      card === null ||
      historyMode ||
      String(card.status) !== "open" ||
      typeof event.actionId !== "string" ||
      event.actionId.length === 0
    ) {
      return;
    }
    const actions = Array.isArray(card.actions) ? card.actions : [];
    const action = actions.find(
      (candidate) => candidate.id === event.actionId,
    );
    if (action === undefined || action.effect !== undefined) {
      return;
    }
    const answers = answersFromRecord(frameAnswersRef.current);
    const plan = planCardAction({
      card,
      renderedRevisionId: renderedRevisionIdRef.current,
      actionId: event.actionId,
      answers: answers.length > 0 ? answers : undefined,
    });
    if (plan.kind === "refused") {
      return;
    }
    if (dataSource === null) {
      setActionError(getMessage("cards.action.error"));
      return;
    }
    const source = dataSource;
    actionPendingRef.current = true;
    setActionError(null);
    setRefusalReason(null);
    setActionPending(true);
    void (async () => {
      try {
        await answerCardAndApply(card, plan, source);
      } finally {
        if (mountedRef.current && activeCardRef.current?.id === card.id) {
          actionPendingRef.current = false;
          setActionPending(false);
        }
      }
    })();
  }

  function handleFrameExpand(event: BridgeHostExpandEvent) {
    if (frameTextEncoder.encode(event.state).length > 4096) {
      return;
    }
    setFrameExpandState(event.state);
    setExpanded(true);
  }

  function handleFrameOpener(event: BridgeHostOpenerEvent) {
    switch (event.kind) {
      case BridgeOpenerKind.ArtifactViewer:
        openArtifact(event.value);
        return;
      case BridgeOpenerKind.DraftInsertion:
        onInsertDraft?.(event.value);
        return;
      case BridgeOpenerKind.ExternalLink:
        onOpenExternalLink?.(event.value);
        return;
    }
  }

  function handleWithdraw() {
    if (
      activeCard === null ||
      actionPending ||
      actionPendingRef.current
    ) {
      return;
    }
    const card = activeCard;
    const plan = planCardWithdraw({
      card,
      renderedRevisionId,
    });
    if (plan.kind === "refused") {
      setActionError(null);
      setRefusalReason(plan.reason);
      return;
    }
    setRefusalReason(null);
    if (dataSource === null) {
      setActionError(getMessage("cards.action.error"));
      return;
    }
    const source = dataSource;
    actionPendingRef.current = true;
    setActionError(null);
    setActionPending(true);
    void (async () => {
      try {
        await source.withdrawCard(plan.command);
        onAnnounce?.(
          formatMessage("a11y.announce.cardWithdrawn", { title: card.title }),
        );
        if (!mountedRef.current) {
          return;
        }
        if (activeCardRef.current?.id === card.id) {
          advanceOpenAfterClose(card.id);
        }
      } catch {
        if (mountedRef.current && activeCardRef.current?.id === card.id) {
          setActionError(getMessage("cards.action.error"));
        }
      } finally {
        if (mountedRef.current && activeCardRef.current?.id === card.id) {
          actionPendingRef.current = false;
          setActionPending(false);
        }
      }
    })();
  }

  function handleReplySubmit() {
    if (activeCard === null || replySubmitting) {
      return;
    }
    const card = activeCard;
    const command = buildReplyCommand(card.id, replyDraft);
    if (command === null) {
      return;
    }
    if (dataSource === null) {
      setReplyError(getMessage("cards.replies.error"));
      return;
    }
    const source = dataSource;
    const token = ++replyTokenRef.current;
    setReplyError(null);
    setReplySubmitting(true);
    void (async () => {
      try {
        await source.replyToCard(card.id, command.content.body);
        if (!mountedRef.current || replyTokenRef.current !== token) {
          return;
        }
        if (activeCardRef.current?.id !== card.id) {
          return;
        }
        setReplyDraft("");
        try {
          const freshMessages = await source.fetchCardMessages(card.id);
          if (!mountedRef.current || replyTokenRef.current !== token) {
            return;
          }
          if (activeCardRef.current?.id === card.id) {
            setMessages(freshMessages);
          }
        } catch {
          // Keep the current thread when refreshing fails.
        }
        if (mountedRef.current && replyTokenRef.current === token) {
          setReplySubmitting(false);
        }
      } catch {
        if (!mountedRef.current || replyTokenRef.current !== token) {
          return;
        }
        if (activeCardRef.current?.id === card.id) {
          setReplyError(getMessage("cards.replies.error"));
          setReplySubmitting(false);
        }
      }
    })();
  }

  function closeArtifactViewer() {
    artifactViewerTokenRef.current += 1;
    revokeObjectUrl(viewerUrlRef.current);
    viewerUrlRef.current = null;
    setArtifactViewer(null);
  }

  function openArtifact(artifactId: string) {
    if (dataSource === null) {
      setArtifactViewer({
        artifactId,
        contentType: null,
        url: null,
        text: null,
        loading: false,
        error: true,
      });
      return;
    }
    const source = dataSource;
    const token = ++artifactViewerTokenRef.current;
    revokeObjectUrl(viewerUrlRef.current);
    viewerUrlRef.current = null;
    setArtifactViewer({
      artifactId,
      contentType: null,
      url: null,
      text: null,
      loading: true,
      error: false,
    });
    void (async () => {
      try {
        const payload = await source.fetchArtifact(artifactId);
        if (!mountedRef.current || artifactViewerTokenRef.current !== token) {
          return;
        }
        const contentType =
          typeof payload.contentType === "string" ? payload.contentType : "";
        if (contentType.startsWith("image/")) {
          const url = createObjectUrlFromPayload(payload);
          if (url === null) {
            setArtifactViewer({
              artifactId,
              contentType,
              url: null,
              text: null,
              loading: false,
              error: true,
            });
            return;
          }
          viewerUrlRef.current = url;
          setArtifactViewer({
            artifactId,
            contentType,
            url,
            text: null,
            loading: false,
            error: false,
          });
          return;
        }
        let text: string | null = null;
        try {
          if (typeof TextDecoder !== "undefined") {
            text = new TextDecoder().decode(payload.bytes);
          }
        } catch {
          text = null;
        }
        if (text === null) {
          setArtifactViewer({
            artifactId,
            contentType,
            url: null,
            text: null,
            loading: false,
            error: true,
          });
          return;
        }
        setArtifactViewer({
          artifactId,
          contentType,
          url: null,
          text,
          loading: false,
          error: false,
        });
      } catch {
        if (!mountedRef.current || artifactViewerTokenRef.current !== token) {
          return;
        }
        setArtifactViewer({
          artifactId,
          contentType: null,
          url: null,
          text: null,
          loading: false,
          error: true,
        });
      }
    })();
  }

  function handleFindPrev() {
    applyViewStatePatch({
      findIndex: cardsFindStepIndex(
        viewStateRef.current.findIndex,
        findMatches.length,
        -1,
      ),
    });
  }

  function handleFindNext() {
    applyViewStatePatch({
      findIndex: cardsFindStepIndex(
        viewStateRef.current.findIndex,
        findMatches.length,
        1,
      ),
    });
  }

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.isComposing) {
        return;
      }
      const key = event.key;
      const modPressed = isMac
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (
        key.toLowerCase() === "f" &&
        modPressed &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (isEditableTarget(event.target)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        applyViewStatePatch({ findOpen: true });
        return;
      }
      if (key === "Escape") {
        if (artifactViewer !== null) {
          event.preventDefault();
          event.stopPropagation();
          artifactViewerTokenRef.current += 1;
          revokeObjectUrl(viewerUrlRef.current);
          viewerUrlRef.current = null;
          setArtifactViewer(null);
          return;
        }
        if (expanded) {
          event.preventDefault();
          event.stopPropagation();
          setExpanded(false);
          return;
        }
        if (findOpen) {
          event.preventDefault();
          event.stopPropagation();
          applyViewStatePatch({ findOpen: false });
          restoreFindTriggerFocus();
          return;
        }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (key !== "[" && key !== "]") {
        return;
      }
      if (activeCard === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const direction = key === "[" ? -1 : 1;
      const nextId = stepCardSelection(queueIds, activeCard.id, direction);
      if (nextId === null || nextId === activeCard.id) {
        return;
      }
      applyViewStatePatch(cardsSelectionPatch(historyMode, nextId));
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    isMac,
    expanded,
    artifactViewer,
    findOpen,
    activeCard,
    queueIds,
    historyMode,
    applyViewStatePatch,
  ]);

  if (error) {
    return (
      <div className="cards-stage" data-cards-stage="">
        <div
          className="cards-status-error"
          data-cards-error=""
          role="alert"
        >
          <p className="cards-status-message">
            {getMessage("cards.error")}
          </p>
          {onRetry ? (
            <button
              type="button"
              className="card-secondary-button"
              data-cards-retry=""
              onClick={onRetry}
            >
              {getMessage("cards.retry")}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="cards-stage" data-cards-stage="">
        <p
          className="cards-status-message"
          data-cards-loading=""
          role="status"
          aria-live="polite"
        >
          {getMessage("cards.loading")}
        </p>
      </div>
    );
  }

  const normalizedFocus = normalizeProjectFocus(projectFocus);
  const globalCue =
    normalizedFocus === null ? null : getMessage("cards.globalCue");

  if (activeCard === null) {
    const showHistoryToggle = historyMode || historyCards.length > 0;
    return (
      <div className="cards-stage" data-cards-stage="">
        {globalCue !== null ? (
          <p className="cards-global-cue" data-cards-global-cue="">
            {globalCue}
          </p>
        ) : null}
        {showHistoryToggle ? (
          <div className="cards-stage-empty-bar">
            <button
              type="button"
              className="cards-history-toggle"
              data-history-toggle=""
              aria-pressed={historyMode}
              onClick={handleToggleHistory}
            >
              {historyMode
                ? getMessage("cards.history.hide")
                : getMessage("cards.history.show")}
            </button>
          </div>
        ) : null}
        <p className="shell-stage-empty" data-stage-empty="">
          {historyMode
            ? getMessage("cards.history.empty")
            : getMessage("shell.stage.cards.empty")}
        </p>
      </div>
    );
  }

  return (
    <CardHostChrome
      card={activeCard}
      evidence={evidence}
      revision={revision}
      messages={messages}
      projects={projects}
      tasks={tasks}
      drones={drones}
      globalCue={globalCue}
      kind={deriveCardKind(activeCard)}
      historyMode={historyMode}
      pager={{
        current: positionCurrent,
        total: positionTotal,
        canPrev,
        canNext,
      }}
      revisionId={renderedRevisionId}
      find={{
        open: findOpen,
        query: findQuery,
        matches: findMatches,
        currentIndex: findIndex,
      }}
      artifactUrls={artifactUrls}
      artifactViewer={artifactViewer}
      expanded={expanded}
      loading={detailLoading}
      detailError={detailError}
      actionPending={actionPending}
      actionError={actionError}
      refusalReason={refusalReason}
      replyDraft={replyDraft}
      replySubmitting={replySubmitting}
      replyError={replyError}
      externalLinks={externalLinks}
      declaredSurface={declaredSurface}
      answers={frameAnswers}
      draft={EMPTY_FRAME_DRAFT}
      frameExpandState={frameExpandState}
      onFrameAction={handleFrameAction}
      onFrameExpand={handleFrameExpand}
      onFrameOpener={handleFrameOpener}
      onBridgeHandle={handleBridgeHandle}
      onPrev={() => selectNext(-1)}
      onNext={() => selectNext(1)}
      onToggleHistory={handleToggleHistory}
      onAction={handleAction}
      onWithdraw={handleWithdraw}
      onReplyDraftChange={setReplyDraft}
      onReplySubmit={handleReplySubmit}
      onFindOpen={() => applyViewStatePatch({ findOpen: true })}
      onFindChange={(value) =>
        applyViewStatePatch(cardsFindQueryPatch(value))
      }
      onFindPrev={handleFindPrev}
      onFindNext={handleFindNext}
      onFindClose={() => applyViewStatePatch({ findOpen: false })}
      onExpand={() => setExpanded(true)}
      onCollapse={() => setExpanded(false)}
      onArtifactOpen={openArtifact}
      onArtifactClose={closeArtifactViewer}
      onOpenExternalLink={onOpenExternalLink}
      onRetry={handleRetry}
      onOpenProject={onOpenProject}
      onOpenTask={onOpenTask}
      onOpenDrone={onOpenDrone}
    />
  );
}
