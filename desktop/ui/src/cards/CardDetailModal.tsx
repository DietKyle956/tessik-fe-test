import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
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
import { DetailModal } from "../shell/DetailModal";
import type { ProjectOption } from "../shell/shellData";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import {
  cardAuthorLabel,
  cardCheckStatusLabel,
  deriveCardMetaLabels,
  sortCardMessages,
} from "./cardFind";
import { buildCardFrameSurface } from "./cardFrameSurface";
import {
  buildMarkReadCommand,
  buildReplyCommand,
  deriveCardKind,
  extractSafeLinks,
  planCardAction,
  planCardWithdraw,
  resolveCardEffectIntent,
  shouldMarkCardRead,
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
  kind?: CardKind;
  historyMode?: boolean;
  revisionId?: string;
  artifactUrls?: Readonly<Record<string, string>>;
  artifactViewer?: CardArtifactViewerState | null;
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
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onAction?: (actionId: string) => void;
  onWithdraw?: () => void;
  onReplyDraftChange?: (value: string) => void;
  onReplySubmit?: () => void;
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

const EMPTY_FRAME_DRAFT: Record<string, string> = {};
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
  children: ReactNode;
}

function CardDisclosure({
  name,
  defaultOpen,
  summary,
  children,
}: CardDisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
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
  kind,
  historyMode = false,
  revisionId,
  artifactUrls = {},
  artifactViewer = null,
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
  onClose,
  returnFocusRef,
  onAction,
  onWithdraw,
  onReplyDraftChange,
  onReplySubmit,
  onArtifactOpen,
  onArtifactClose,
  onOpenExternalLink,
  onRetry,
  onOpenProject,
  onOpenTask,
  onOpenDrone,
}: CardHostChromeProps) {
  const resolvedKind = kind ?? deriveCardKind(card);
  const resolvedRevisionId =
    revisionId ?? resolveActionRevisionId(card, revision);
  const bodyText = revision?.body ?? "";
  const titleId = `card-title-${card.id}`;
  const artifactViewerRef = useRef<HTMLDivElement | null>(null);
  const withdrawConfirmRef = useRef<HTMLDivElement | null>(null);
  const withdrawTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [withdrawConfirmOpen, setWithdrawConfirmOpen] = useState(false);

  useModalFocus(artifactViewerRef, artifactViewer !== null, {
    onEscape: () => onArtifactClose?.(),
  });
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
      <DetailModal
        open={true}
        labelledById={titleId}
        closeLabel={getMessage("cards.modal.close")}
        onClose={onClose}
        returnFocusRef={returnFocusRef}
        dataModal="card"
        height="fill"
        footer={
          isOpenCard ? (
            <footer className="card-footer" data-card-footer="">
              {decisionFooter}
            </footer>
          ) : undefined
        }
      >
        <article
          className="card-host card-modal-host"
          data-card-id={card.id}
          data-card-history={historyMode ? "true" : undefined}
          data-rendered-revision={resolvedRevisionId}
          aria-label={card.title}
        >
          <header className="card-header">
            <div className="card-chips">
              <span
                className="card-chip card-chip-kind"
                data-card-kind={resolvedKind}
                data-card-chip=""
              >
                {metaLabels.kind}
              </span>
              <span
                className="card-chip card-chip-status"
                data-card-status={String(card.status)}
              >
                {metaLabels.status}
              </span>
            </div>
            <h2 id={titleId} className="card-title" data-card-title="">
              {card.title}
            </h2>
            <div className="card-meta">
              <span className="card-meta-item card-author" data-card-author="">
                {metaLabels.author}
              </span>
              {projectId !== null && metaLabels.project !== null ? (
                <button
                  type="button"
                  className="shell-chip card-scope-button"
                  data-project-chip=""
                  data-scope-project={projectId}
                  onClick={() => onOpenProject?.(projectId)}
                >
                  {metaLabels.project}
                </button>
              ) : null}
              {taskId !== null && metaLabels.task !== null ? (
                <button
                  type="button"
                  className="card-chip card-scope card-scope-button"
                  data-scope-task={taskId}
                  onClick={() => onOpenTask?.(taskId)}
                >
                  {metaLabels.task}
                </button>
              ) : null}
              {droneId !== null && metaLabels.drone !== null ? (
                <button
                  type="button"
                  className="card-chip card-scope card-scope-button"
                  data-scope-drone={droneId}
                  onClick={() => onOpenDrone?.(droneId)}
                >
                  {metaLabels.drone}
                </button>
              ) : null}
              {sessionId !== null && metaLabels.conversation !== null ? (
                <span
                  className="card-meta-item card-scope-metadata"
                  data-scope-conversation=""
                >
                  {metaLabels.conversation}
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
              </div>
            </div>
            {revision !== null ? (
              <div className="card-body-preview" data-card-body="">
                <CardBodyFrame
                  cardId={card.id}
                  revisionId={resolvedRevisionId}
                  body={bodyText}
                  title={getMessage("cards.body.frameTitle")}
                  surface="cover"
                  declaredSurface={declaredSurface}
                  answers={answers}
                  draft={draft}
                  expandState={frameExpandState ?? "expanded"}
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
            >
              <dl className="card-evidence-rows">
                {evidenceRows.map((row) => (
                  <div
                    key={row.key}
                    className="card-evidence-row"
                    data-evidence-row={row.key}
                  >
                    <dt className="card-evidence-label">
                      {getMessage(row.labelId)}
                    </dt>
                    <dd className="card-evidence-value">{row.text}</dd>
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
                        <span className="card-check-name">{check.name}</span>
                        <span
                          className={`card-check-status card-check-status-${check.status}`}
                          data-check-status-label=""
                        >
                          {cardCheckStatusLabel(check.status)}
                        </span>
                        {check.summary !== undefined &&
                        check.summary.length > 0 ? (
                          <span className="card-check-summary">
                            {check.summary}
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
          >
            {sortedMessages.length === 0 ? (
              <p className="card-replies-empty">
                {getMessage("cards.replies.empty")}
              </p>
            ) : (
              <ul className="card-replies-list" data-reply-list="">
                {sortedMessages.map((message) => {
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
                          {cardAuthorLabel(String(message.author))}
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
                      <p className="card-reply-body">{message.body}</p>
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
        </article>
      </DetailModal>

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

export interface CardDetailModalProps {
  card: CardSnapshot;
  historyMode?: boolean;
  projects?: readonly ProjectOption[];
  tasks?: readonly TaskRecord[];
  drones?: readonly DroneRecord[];
  dataSource?: CardDataSource | null;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onCardDetail?: (card: CardSnapshot) => void;
  onCardEffect?: (intent: CardEffectIntent) => void;
  onInsertDraft?: (text: string) => void;
  onAnnounce?: (message: string) => void;
  onOpenExternalLink?: (url: string) => void;
  onOpenProject?: (projectId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenDrone?: (droneId: string) => void;
  onActionComplete?: (cardId: string) => void;
}

export function CardDetailModal({
  card,
  historyMode = false,
  projects = [],
  tasks = [],
  drones = [],
  dataSource = null,
  onClose,
  returnFocusRef,
  onCardDetail,
  onCardEffect,
  onInsertDraft,
  onAnnounce,
  onOpenExternalLink,
  onOpenProject,
  onOpenTask,
  onOpenDrone,
  onActionComplete,
}: CardDetailModalProps) {
  const activeId = card.id;
  const activeRevisionId = card.currentRevisionId;

  const cardRef = useRef<CardSnapshot>(card);
  cardRef.current = card;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const onCardDetailRef = useRef(onCardDetail);
  onCardDetailRef.current = onCardDetail;
  const onCardEffectRef = useRef(onCardEffect);
  onCardEffectRef.current = onCardEffect;
  const onInsertDraftRef = useRef(onInsertDraft);
  onInsertDraftRef.current = onInsertDraft;
  const onAnnounceRef = useRef(onAnnounce);
  onAnnounceRef.current = onAnnounce;
  const onOpenExternalLinkRef = useRef(onOpenExternalLink);
  onOpenExternalLinkRef.current = onOpenExternalLink;
  const onActionCompleteRef = useRef(onActionComplete);
  onActionCompleteRef.current = onActionComplete;

  const [evidence, setEvidence] = useState<CardEvidence | null>(null);
  const [revision, setRevision] = useState<CardRevision | null>(null);
  const [messages, setMessages] = useState<readonly CardMessage[]>([]);
  const renderedRevisionId = resolveActionRevisionId(card, revision);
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
    if (dataSource === null) {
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
    if (dataSource === null) {
      return;
    }
    const currentCard = cardRef.current;
    if (!shouldMarkCardRead(currentCard, currentCard.id, windowFocused)) {
      return;
    }
    const key = `${currentCard.id}:${currentCard.currentRevisionId}`;
    if (markReadAttemptedRef.current.has(key)) {
      return;
    }
    markReadAttemptedRef.current.add(key);
    const command = buildMarkReadCommand(currentCard.id);
    void dataSource
      .markCardRead(command.content.cardId)
      .catch(() => {});
  }, [card, dataSource, windowFocused]);

  const [actionPending, setActionPending] = useState(false);
  const actionPendingRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refusalReason, setRefusalReason] =
    useState<CardActionRefusalReason | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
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
    frameAnswersRef.current = {};
    setFrameAnswers({});
    setFrameExpandState("expanded");
  }, [activeId]);

  useEffect(() => {
    setActionError(null);
    setRefusalReason(null);
  }, [activeId, renderedRevisionId]);

  useEffect(() => {
    return () => {
      revokeObjectUrl(viewerUrlRef.current);
      viewerUrlRef.current = null;
    };
  }, []);

  const externalLinks = useMemo(
    () => extractSafeLinks(revision?.body ?? ""),
    [revision?.body],
  );
  const declaredSurface = useMemo<BridgeDeclaredSurface>(
    () =>
      buildCardFrameSurface({
        card,
        body: revision?.body ?? "",
        evidence,
        allowActions:
          String(card.status) === "open" &&
          !historyMode,
        allowDraftInsertion: typeof onInsertDraft === "function",
      }),
    [card, revision?.body, evidence, historyMode, onInsertDraft],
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

  function handleRetry() {
    setRetryNonce((value) => value + 1);
  }

  function completeAction(cardId: string) {
    if (!mountedRef.current || cardRef.current.id !== cardId) {
      return;
    }
    onActionCompleteRef.current?.(cardId);
  }

  async function answerCardAndApply(
    targetCard: CardSnapshot,
    plan: AcceptedCardActionPlan,
    source: CardDataSource,
  ) {
    try {
      await source.answerCard(plan.command);
      onAnnounceRef.current?.(
        formatMessage("a11y.announce.cardAnswered", {
          title: targetCard.title,
        }),
      );
      if (!mountedRef.current) {
        return;
      }
      const effectIntent =
        plan.effectIntent ??
        (plan.effect !== null ? resolveCardEffectIntent(plan.effect) : null);
      if (effectIntent !== null) {
        onCardEffectRef.current?.(effectIntent);
      }
      completeAction(targetCard.id);
    } catch {
      if (mountedRef.current && cardRef.current.id === targetCard.id) {
        setActionError(getMessage("cards.action.error"));
      }
    }
  }

  function handleAction(actionId: string) {
    if (actionPending || actionPendingRef.current) {
      return;
    }
    const targetCard = cardRef.current;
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
        const latestCard = cardRef.current;
        if (latestCard.id !== targetCard.id) {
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
        if (mountedRef.current && cardRef.current.id === targetCard.id) {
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
    const targetCard = cardRef.current;
    if (
      targetCard === null ||
      historyMode ||
      String(targetCard.status) !== "open" ||
      typeof event.actionId !== "string" ||
      event.actionId.length === 0
    ) {
      return;
    }
    const actions = Array.isArray(targetCard.actions)
      ? targetCard.actions
      : [];
    const action = actions.find(
      (candidate) => candidate.id === event.actionId,
    );
    if (action === undefined || action.effect !== undefined) {
      return;
    }
    const answers = answersFromRecord(frameAnswersRef.current);
    const plan = planCardAction({
      card: targetCard,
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
        await answerCardAndApply(targetCard, plan, source);
      } finally {
        if (mountedRef.current && cardRef.current.id === targetCard.id) {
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
  }

  function handleFrameOpener(event: BridgeHostOpenerEvent) {
    switch (event.kind) {
      case BridgeOpenerKind.ArtifactViewer:
        openArtifact(event.value);
        return;
      case BridgeOpenerKind.DraftInsertion:
        onInsertDraftRef.current?.(event.value);
        return;
      case BridgeOpenerKind.ExternalLink:
        onOpenExternalLinkRef.current?.(event.value);
        return;
    }
  }

  function handleWithdraw() {
    if (actionPending || actionPendingRef.current) {
      return;
    }
    const targetCard = cardRef.current;
    const plan = planCardWithdraw({
      card: targetCard,
      renderedRevisionId: renderedRevisionIdRef.current,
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
        onAnnounceRef.current?.(
          formatMessage("a11y.announce.cardWithdrawn", {
            title: targetCard.title,
          }),
        );
        if (!mountedRef.current) {
          return;
        }
        completeAction(targetCard.id);
      } catch {
        if (mountedRef.current && cardRef.current.id === targetCard.id) {
          setActionError(getMessage("cards.action.error"));
        }
      } finally {
        if (mountedRef.current && cardRef.current.id === targetCard.id) {
          actionPendingRef.current = false;
          setActionPending(false);
        }
      }
    })();
  }

  function handleReplySubmit() {
    if (replySubmitting) {
      return;
    }
    const targetCard = cardRef.current;
    const command = buildReplyCommand(targetCard.id, replyDraft);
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
        await source.replyToCard(targetCard.id, command.content.body);
        if (!mountedRef.current || replyTokenRef.current !== token) {
          return;
        }
        if (cardRef.current.id !== targetCard.id) {
          return;
        }
        setReplyDraft("");
        try {
          const freshMessages = await source.fetchCardMessages(targetCard.id);
          if (!mountedRef.current || replyTokenRef.current !== token) {
            return;
          }
          if (cardRef.current.id === targetCard.id) {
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
        if (cardRef.current.id === targetCard.id) {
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

  return (
    <CardHostChrome
      card={card}
      evidence={evidence}
      revision={revision}
      messages={messages}
      projects={projects}
      tasks={tasks}
      drones={drones}
      kind={deriveCardKind(card)}
      historyMode={historyMode}
      revisionId={renderedRevisionId}
      artifactUrls={artifactUrls}
      artifactViewer={artifactViewer}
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
      onClose={onClose}
      returnFocusRef={returnFocusRef}
      onAction={handleAction}
      onWithdraw={handleWithdraw}
      onReplyDraftChange={setReplyDraft}
      onReplySubmit={handleReplySubmit}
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

export default CardDetailModal;
