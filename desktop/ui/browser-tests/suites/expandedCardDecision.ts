import { createHash } from "node:crypto";
import type { Frame, Page } from "playwright";

import { formatMessage, getMessage } from "../../src/generated/messages";
import { createChecker } from "../lib/checks";
import { SEED_IDS } from "../lib/seed";
import type {
  AppCommandRequest,
  AppPageHandle,
  AppPageOptions,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
  SuiteReport,
} from "../lib/types";

interface ViewportSize {
  width: number;
  height: number;
}

interface RectSnapshot {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface RowClampSnapshot {
  lineClamp: string | null;
  webkitLineClamp: string | null;
  display: string;
  overflow: string;
  lineHeight: number;
  height: number;
  scrollHeight: number;
  clientHeight: number;
}

interface RailRowSnapshot {
  id: string;
  kind: string | null;
  title: string;
  typeLabel: string;
  statusKind: string | null;
  statusLabel: string;
  unread: boolean;
  unreadDot: boolean;
  ariaCurrent: string | null;
  currentAttr: string | null;
  currentClass: boolean;
  clamp: RowClampSnapshot;
}

interface CardModalSnapshot {
  found: boolean;
  visible: boolean;
  role: string | null;
  ariaModal: string | null;
  labelledBy: string | null;
  labelledByTitle: boolean;
  titleId: string | null;
  titleText: string;
  hostFound: boolean;
  hostId: string | null;
  closeFound: boolean;
  closeVisible: boolean;
  closeLabel: string;
  footerFound: boolean;
  footerVisible: boolean;
  footerInModalFooter: boolean;
  focusInside: boolean;
  modalInert: boolean;
  stageInert: boolean;
  announcerInert: boolean;
}

interface CardContentSnapshot {
  kindChip: string;
  kindAttr: string | null;
  statusChip: string;
  statusAttr: string | null;
  title: string;
  authorText: string;
  projectFound: boolean;
  projectText: string;
  taskFound: boolean;
  taskText: string;
  droneFound: boolean;
  droneText: string;
  conversationFound: boolean;
  conversationText: string;
  bodyFound: boolean;
  iframeFound: boolean;
  iframeVisible: boolean;
  iframeTitle: string;
  frameStatus: string | null;
  evidenceFound: boolean;
  evidenceOpen: boolean;
  evidenceSummary: string;
  evidenceRowKeys: string[];
  checksFound: boolean;
  checksOpen: boolean;
  checksSummary: string;
  checkRows: Array<{
    name: string;
    status: string | null;
    statusLabel: string;
    summary: string;
  }>;
  artifactButtonFound: boolean;
  linksFound: boolean;
  linksOpen: boolean;
  linksSummary: string;
  linkButtons: string[];
  repliesFound: boolean;
  repliesOpen: boolean;
  repliesSummary: string;
  replyMessages: Array<{ id: string; body: string }>;
  replyFormFound: boolean;
  replyInputFound: boolean;
  replySubmitFound: boolean;
}

interface FooterControlState {
  found: boolean;
  visible: boolean;
  disabled: boolean;
  label: string;
  effect: string | null;
}

interface CardFooterControls {
  retry: FooterControlState;
  wait: FooterControlState;
  withdraw: FooterControlState;
}

interface FooterGeometry {
  modalFound: boolean;
  modalVisible: boolean;
  footerFound: boolean;
  footerVisible: boolean;
  footerInsideModalFooter: boolean;
  footerAfterBody: boolean;
  footerInsideModalRect: boolean;
  footerInsideViewport: boolean;
  footerRect: RectSnapshot | null;
  modalRect: RectSnapshot | null;
  viewport: { width: number; height: number };
}

interface ContentScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

interface ContentScrollResult extends ContentScrollMetrics {
  scrolled: boolean;
}

interface FrameScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  paragraphs: number;
}

interface ConfirmSnapshot {
  found: boolean;
  visible: boolean;
  role: string | null;
  ariaModal: string | null;
  labelledBy: string | null;
  labelText: string | null;
  focusInside: boolean;
  confirmInert: boolean;
  announcerInert: boolean;
  headerInert: boolean;
  modalInert: boolean;
  modalVisible: boolean;
  topmostAtCenter: boolean;
  cancelVisible: boolean;
  confirmButtonVisible: boolean;
}

interface ArtifactViewerSnapshot {
  found: boolean;
  visible: boolean;
  role: string | null;
  ariaModal: string | null;
  ariaLabel: string | null;
  artifactId: string;
  closeFound: boolean;
  closeVisible: boolean;
  closeLabel: string;
  errorText: string;
  focusInside: boolean;
  viewerInert: boolean;
  modalInert: boolean;
  modalVisible: boolean;
  headerInert: boolean;
  announcerInert: boolean;
  topmostAtCenter: boolean;
}

interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string; failureSummary: string }>;
}

const POLL_INTERVAL_MS = 40;
const WAIT_TIMEOUT_MS = 5000;
const STAGE_TIMEOUT_MS = 10000;
const SETTLE_MS = 200;
const GEOMETRY_TOLERANCE = 1.5;
const SCROLL_TOLERANCE = 2;

const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

const DESKTOP_VIEWPORTS: readonly ViewportSize[] = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
];

const STANDARD_VIEWPORT: ViewportSize = { width: 1440, height: 900 };

const LONG_CARD_ID = "0190d8f0-0000-7000-8000-000000000901";
const LONG_CARD_REVISION_ID = "0190d8f0-0000-7000-8000-000000000902";
const STALE_REVISION_ID = "0190d8f0-0000-7000-8000-000000000903";
const DECISION_READ_CARD_ID = "0190d8f0-0000-7000-8000-000000000911";
const DECISION_READ_REVISION_ID = "0190d8f0-0000-7000-8000-000000000912";
const NOTE_UNREAD_CARD_ID = "0190d8f0-0000-7000-8000-000000000921";
const NOTE_UNREAD_REVISION_ID = "0190d8f0-0000-7000-8000-000000000922";
const NOTE_READ_CARD_ID = "0190d8f0-0000-7000-8000-000000000931";
const NOTE_READ_REVISION_ID = "0190d8f0-0000-7000-8000-000000000932";
const ERROR_CARD_ID = "0190d8f0-0000-7000-8000-000000000941";
const ERROR_CARD_REVISION_ID = "0190d8f0-0000-7000-8000-000000000942";
const HISTORY_ANSWERED_CARD_ID = "0190d8f0-0000-7000-8000-000000000961";
const HISTORY_ANSWERED_REVISION_ID = "0190d8f0-0000-7000-8000-000000000962";
const HISTORY_WITHDRAWN_CARD_ID = "0190d8f0-0000-7000-8000-000000000971";
const HISTORY_WITHDRAWN_REVISION_ID = "0190d8f0-0000-7000-8000-000000000972";

const LONG_CARD_TITLE =
  "Could not reach DeepSeek while the pending turn waits for a provider response and the host needs a decision before it can retry or keep waiting";
const STALE_CARD_TITLE = `${LONG_CARD_TITLE} (revised)`;
const DECISION_READ_TITLE = "Retry the provider turn";
const NOTE_UNREAD_TITLE = "Plan ready for review";
const NOTE_READ_TITLE = "Review notes filed";
const ERROR_CARD_TITLE = "Quartz detail unavailable";
const HISTORY_ANSWERED_TITLE = "Retry the staging deploy";
const HISTORY_WITHDRAWN_TITLE = "Abandon the old migration";

const LONG_CARD_CREATED_AT = "2026-12-16T17:30:00.000Z";
const STALE_EVENT_CREATED_AT = "2026-12-16T17:31:00.000Z";
const STALE_EVENT_SEQ = SEED_IDS.seq + 1;
const LONG_CARD_PARAGRAPH_COUNT = 48;
const LONG_CARD_LINK = "https://example.test/provider-status";
const LONG_ARTIFACT_ID = "artifact-provider-log";
const LONG_REPLY_ID = "0190d8f0-0000-7000-8000-000000000951";
const LONG_REPLY_BODY =
  "DeepSeek did not respond yet; you can keep waiting or try again.";

const ACTION_RETRY_ID = "action_retry";
const ACTION_RETRY_LABEL = "Try again";
const ACTION_WAIT_ID = "action_wait";
const ACTION_WAIT_LABEL = "Keep waiting";

const CARD_MODAL_SELECTOR = '[data-detail-modal="card"]';
const CARD_FOOTER_SELECTOR =
  '[data-detail-modal="card"] [data-detail-modal-footer] footer[data-card-footer]';
const CARD_WITHDRAW_SELECTOR = `${CARD_FOOTER_SELECTOR} [data-card-withdraw]`;
const CARD_RETRY_SELECTOR = `${CARD_FOOTER_SELECTOR} [data-card-action="${ACTION_RETRY_ID}"]`;
const CARD_WAIT_SELECTOR = `${CARD_FOOTER_SELECTOR} [data-card-action="${ACTION_WAIT_ID}"]`;
const CONFIRM_DIALOG_SELECTOR = "[data-withdraw-confirm-dialog]";
const ARTIFACT_VIEWER_SELECTOR = "[data-artifact-viewer]";
const ARTIFACT_TRIGGER_SELECTOR = `${CARD_MODAL_SELECTOR} [data-artifact-open="${LONG_ARTIFACT_ID}"]`;
const CARD_FIND_OPEN_SELECTOR = "[data-card-find-open]";
const CARD_FIND_INPUT_SELECTOR = "[data-card-find-input]";
const CARD_FIND_CLOSE_SELECTOR = "[data-find-close]";
const CARD_FIND_PREV_SELECTOR = "[data-find-prev]";
const CARD_FIND_NEXT_SELECTOR = "[data-find-next]";

const LONG_CARD_ACTIONS = [
  {
    danger: false,
    declines: false,
    effect: { type: "retry_turn" },
    id: ACTION_RETRY_ID,
    label: ACTION_RETRY_LABEL,
  },
  {
    default: true,
    id: ACTION_WAIT_ID,
    label: ACTION_WAIT_LABEL,
  },
];

const DECISION_READ_ACTIONS = [
  {
    default: true,
    id: ACTION_WAIT_ID,
    label: ACTION_WAIT_LABEL,
  },
];

const LONG_CARD_SNAPSHOT = {
  actions: LONG_CARD_ACTIONS,
  answeredAt: null,
  author: "host",
  createdAt: LONG_CARD_CREATED_AT,
  currentRevisionId: LONG_CARD_REVISION_ID,
  droneId: SEED_IDS.droneRunning,
  id: LONG_CARD_ID,
  projectId: SEED_IDS.projectCore,
  readAt: null,
  sessionId: SEED_IDS.sessionMind,
  status: "open",
  taskId: SEED_IDS.taskBuild,
  title: LONG_CARD_TITLE,
  updatedAt: LONG_CARD_CREATED_AT,
  withdrawnAt: null,
};

const DECISION_READ_SNAPSHOT = {
  actions: DECISION_READ_ACTIONS,
  answeredAt: null,
  author: "host",
  createdAt: "2026-12-16T17:05:00.000Z",
  currentRevisionId: DECISION_READ_REVISION_ID,
  droneId: null,
  id: DECISION_READ_CARD_ID,
  projectId: SEED_IDS.projectCore,
  readAt: "2026-12-16T17:06:00.000Z",
  sessionId: null,
  status: "open",
  taskId: SEED_IDS.taskBuild,
  title: DECISION_READ_TITLE,
  updatedAt: "2026-12-16T17:05:00.000Z",
  withdrawnAt: null,
};

const NOTE_UNREAD_SNAPSHOT = {
  actions: [],
  answeredAt: null,
  author: "mind",
  createdAt: "2026-12-16T17:15:00.000Z",
  currentRevisionId: NOTE_UNREAD_REVISION_ID,
  droneId: null,
  id: NOTE_UNREAD_CARD_ID,
  projectId: SEED_IDS.projectCore,
  readAt: null,
  sessionId: null,
  status: "open",
  taskId: SEED_IDS.taskBuild,
  title: NOTE_UNREAD_TITLE,
  updatedAt: "2026-12-16T17:15:00.000Z",
  withdrawnAt: null,
};

const NOTE_READ_SNAPSHOT = {
  actions: [],
  answeredAt: null,
  author: "mind",
  createdAt: "2026-12-16T17:20:00.000Z",
  currentRevisionId: NOTE_READ_REVISION_ID,
  droneId: null,
  id: NOTE_READ_CARD_ID,
  projectId: SEED_IDS.projectCore,
  readAt: "2026-12-16T17:27:00.000Z",
  sessionId: null,
  status: "open",
  taskId: SEED_IDS.taskBuild,
  title: NOTE_READ_TITLE,
  updatedAt: "2026-12-16T17:20:00.000Z",
  withdrawnAt: null,
};

const ERROR_CARD_SNAPSHOT = {
  actions: LONG_CARD_ACTIONS,
  answeredAt: null,
  author: "host",
  createdAt: "2026-12-16T17:40:00.000Z",
  currentRevisionId: ERROR_CARD_REVISION_ID,
  droneId: null,
  id: ERROR_CARD_ID,
  projectId: SEED_IDS.projectCore,
  readAt: null,
  sessionId: null,
  status: "open",
  taskId: SEED_IDS.taskBuild,
  title: ERROR_CARD_TITLE,
  updatedAt: "2026-12-16T17:40:00.000Z",
  withdrawnAt: null,
};

const HISTORY_ANSWERED_SNAPSHOT = {
  actions: [],
  answeredAt: "2026-12-16T18:00:00.000Z",
  author: "host",
  createdAt: "2026-12-16T17:50:00.000Z",
  currentRevisionId: HISTORY_ANSWERED_REVISION_ID,
  droneId: null,
  id: HISTORY_ANSWERED_CARD_ID,
  projectId: SEED_IDS.projectCore,
  readAt: "2026-12-16T18:00:00.000Z",
  sessionId: null,
  status: "answered",
  taskId: SEED_IDS.taskBuild,
  title: HISTORY_ANSWERED_TITLE,
  updatedAt: "2026-12-16T18:00:00.000Z",
  withdrawnAt: null,
};

const HISTORY_WITHDRAWN_SNAPSHOT = {
  actions: [],
  answeredAt: null,
  author: "mind",
  createdAt: "2026-12-16T18:10:00.000Z",
  currentRevisionId: HISTORY_WITHDRAWN_REVISION_ID,
  droneId: null,
  id: HISTORY_WITHDRAWN_CARD_ID,
  projectId: SEED_IDS.projectCore,
  readAt: "2026-12-16T18:30:00.000Z",
  sessionId: null,
  status: "withdrawn",
  taskId: SEED_IDS.taskBuild,
  title: HISTORY_WITHDRAWN_TITLE,
  updatedAt: "2026-12-16T18:30:00.000Z",
  withdrawnAt: "2026-12-16T18:30:00.000Z",
};

const LONG_CARD_EVIDENCE = {
  whatChanged: "Retried the turn and captured provider health output.",
  verified: "The provider health check returned an error.",
  risk: "The pending turn cannot finish until a provider responds.",
  notDone: "Provider credentials and settings were not changed.",
  pictures: { before: [], after: [] },
  checks: [
    {
      name: "Provider health",
      status: "passed",
      summary: "1 check",
      logArtifactId: LONG_ARTIFACT_ID,
    },
  ],
};

const LONG_CARD_DETAIL = {
  ...LONG_CARD_SNAPSHOT,
  evidence: LONG_CARD_EVIDENCE,
};

const LONG_CARD_REVISION_BODY =
  Array.from(
    { length: LONG_CARD_PARAGRAPH_COUNT },
    (_, index) =>
      `<p>Decision paragraph ${index + 1}: the turn has not reached the provider yet, so the decision remains open while the host keeps waiting.</p>`,
  ).join("") +
  `<p><a href="${LONG_CARD_LINK}">Provider status</a></p>`;

function buildRevision(
  cardId: string,
  revisionId: string,
  body: string,
  createdAt: string,
): Record<string, unknown> {
  return {
    body,
    cardId,
    createdAt,
    revisionId,
    revisionNumber: 1,
    sha256: createHash("sha256").update(body, "utf8").digest("hex"),
  };
}

const LONG_CARD_REVISION = buildRevision(
  LONG_CARD_ID,
  LONG_CARD_REVISION_ID,
  LONG_CARD_REVISION_BODY,
  LONG_CARD_CREATED_AT,
);

const DECISION_READ_REVISION = buildRevision(
  DECISION_READ_CARD_ID,
  DECISION_READ_REVISION_ID,
  "<p>Retry the pending provider turn when the host is ready.</p>",
  "2026-12-16T17:05:00.000Z",
);

const NOTE_UNREAD_REVISION = buildRevision(
  NOTE_UNREAD_CARD_ID,
  NOTE_UNREAD_REVISION_ID,
  "<p>Plan ready note.</p>",
  "2026-12-16T17:15:00.000Z",
);

const NOTE_READ_REVISION = buildRevision(
  NOTE_READ_CARD_ID,
  NOTE_READ_REVISION_ID,
  "<p>Review notes filed for the team.</p>",
  "2026-12-16T17:20:00.000Z",
);

const HISTORY_ANSWERED_REVISION = buildRevision(
  HISTORY_ANSWERED_CARD_ID,
  HISTORY_ANSWERED_REVISION_ID,
  "<p>The staging deploy was retried and answered.</p>",
  "2026-12-16T17:50:00.000Z",
);

const HISTORY_WITHDRAWN_REVISION = buildRevision(
  HISTORY_WITHDRAWN_CARD_ID,
  HISTORY_WITHDRAWN_REVISION_ID,
  "<p>The old migration card was withdrawn.</p>",
  "2026-12-16T18:10:00.000Z",
);

const LONG_CARD_MESSAGE = {
  id: LONG_REPLY_ID,
  cardId: LONG_CARD_ID,
  author: "host",
  body: LONG_REPLY_BODY,
  createdAt: LONG_CARD_CREATED_AT,
};

function buildSeedOptions(
  viewport: ViewportSize,
  includeErrorCard = false,
  includeHistoryCards = false,
): AppPageOptions {
  const cards: unknown[] = [
    DECISION_READ_SNAPSHOT,
    LONG_CARD_SNAPSHOT,
    NOTE_UNREAD_SNAPSHOT,
    NOTE_READ_SNAPSHOT,
  ];
  const cardDetails: Record<string, unknown> = {
    [DECISION_READ_CARD_ID]: {
      ...DECISION_READ_SNAPSHOT,
      evidence: null,
    },
    [LONG_CARD_ID]: LONG_CARD_DETAIL,
    [NOTE_UNREAD_CARD_ID]: {
      ...NOTE_UNREAD_SNAPSHOT,
      evidence: null,
    },
    [NOTE_READ_CARD_ID]: {
      ...NOTE_READ_SNAPSHOT,
      evidence: null,
    },
  };
  const cardRevisions: Record<string, unknown> = {
    [`${DECISION_READ_CARD_ID}:${DECISION_READ_REVISION_ID}`]:
      DECISION_READ_REVISION,
    [`${LONG_CARD_ID}:${LONG_CARD_REVISION_ID}`]: LONG_CARD_REVISION,
    [`${NOTE_UNREAD_CARD_ID}:${NOTE_UNREAD_REVISION_ID}`]:
      NOTE_UNREAD_REVISION,
    [`${NOTE_READ_CARD_ID}:${NOTE_READ_REVISION_ID}`]: NOTE_READ_REVISION,
  };
  const cardMessages: Record<string, readonly unknown[]> = {
    [DECISION_READ_CARD_ID]: [],
    [LONG_CARD_ID]: [LONG_CARD_MESSAGE],
    [NOTE_UNREAD_CARD_ID]: [],
    [NOTE_READ_CARD_ID]: [],
  };
  if (includeErrorCard) {
    cards.push(ERROR_CARD_SNAPSHOT);
    cardMessages[ERROR_CARD_ID] = [];
  }
  if (includeHistoryCards) {
    cards.push(HISTORY_ANSWERED_SNAPSHOT, HISTORY_WITHDRAWN_SNAPSHOT);
    cardDetails[HISTORY_ANSWERED_CARD_ID] = {
      ...HISTORY_ANSWERED_SNAPSHOT,
      evidence: null,
    };
    cardDetails[HISTORY_WITHDRAWN_CARD_ID] = {
      ...HISTORY_WITHDRAWN_SNAPSHOT,
      evidence: null,
    };
    cardRevisions[
      `${HISTORY_ANSWERED_CARD_ID}:${HISTORY_ANSWERED_REVISION_ID}`
    ] = HISTORY_ANSWERED_REVISION;
    cardRevisions[
      `${HISTORY_WITHDRAWN_CARD_ID}:${HISTORY_WITHDRAWN_REVISION_ID}`
    ] = HISTORY_WITHDRAWN_REVISION;
    cardMessages[HISTORY_ANSWERED_CARD_ID] = [];
    cardMessages[HISTORY_WITHDRAWN_CARD_ID] = [];
  }
  return {
    viewport: { width: viewport.width, height: viewport.height },
    seq: SEED_IDS.seq,
    hubCards: cards,
    cardDetails,
    cardRevisions,
    cardMessages,
  };
}

function staleRevisedEvent(): Record<string, unknown> {
  return {
    actor: { kind: "host" },
    createdAt: STALE_EVENT_CREATED_AT,
    payload: {
      cardId: LONG_CARD_ID,
      revisionId: STALE_REVISION_ID,
      status: "open",
      title: STALE_CARD_TITLE,
    },
    refs: {
      cardId: LONG_CARD_ID,
      droneId: SEED_IDS.droneRunning,
      projectId: SEED_IDS.projectCore,
      sessionId: SEED_IDS.sessionMind,
      taskId: SEED_IDS.taskBuild,
    },
    seq: STALE_EVENT_SEQ,
    type: "card_revised",
  };
}

function isToleratedSandboxError(message: string): boolean {
  return (
    /SecurityError/i.test(message) &&
    /(sandbox|iframe|frame|cross-origin|opaque origin)/i.test(message)
  );
}

function checkHandleErrors(
  handle: AppPageHandle,
  checker: Checker,
  context: BrowserSuiteContext,
  label: string,
): void {
  const pageErrors = handle.pageErrors.filter(
    (message) => !isToleratedSandboxError(message),
  );
  const consoleErrors = handle.consoleErrors.filter(
    (message) => !isToleratedSandboxError(message),
  );
  const tolerated =
    handle.pageErrors.length -
    pageErrors.length +
    (handle.consoleErrors.length - consoleErrors.length);
  if (tolerated > 0) {
    context.log(
      `expanded-card-decision ${label}: tolerated ${tolerated} sandbox noise error(s)`,
    );
  }
  checker.check(
    `${label}: no page errors`,
    pageErrors.length === 0,
    pageErrors.slice(0, 5).join(" | "),
  );
  checker.check(
    `${label}: no console errors`,
    consoleErrors.length === 0,
    consoleErrors.slice(0, 5).join(" | "),
  );
}

async function withApp(
  context: BrowserSuiteContext,
  checker: Checker,
  label: string,
  options: AppPageOptions,
  body: (handle: AppPageHandle) => Promise<void>,
): Promise<void> {
  let handle: AppPageHandle | null = null;
  try {
    handle = await context.openApp(options);
    handle.page.setDefaultTimeout(WAIT_TIMEOUT_MS);
    try {
      await body(handle);
    } catch (error) {
      checker.fail(
        `${label}: scenario threw`,
        error instanceof Error ? error.message : String(error),
      );
    }
    checkHandleErrors(handle, checker, context, label);
  } finally {
    if (handle !== null) {
      try {
        await handle.close();
      } catch {
        // Best-effort cleanup.
      }
    }
  }
}

async function waitForCondition<T>(
  page: Page,
  condition: () => Promise<T | null | undefined | false>,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const result = await condition();
      if (result !== null && result !== undefined && result !== false) {
        return result;
      }
    } catch {
      // Retry until the deadline; callers treat null as a timeout.
    }
    await page.waitForTimeout(POLL_INTERVAL_MS);
  }
  return null;
}

async function isFocusMatching(page: Page, selector: string): Promise<boolean> {
  return await page.evaluate((target) => {
    const active = document.activeElement;
    return active instanceof Element && active.matches(target);
  }, selector);
}

async function waitForRowFocused(
  page: Page,
  cardId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    (await page.evaluate((expectedId) => {
      const active = document.activeElement;
      return (
        active instanceof HTMLElement &&
        active.matches("button[data-card-row]") &&
        active.getAttribute("data-card-id") === expectedId
      );
    }, cardId))
      ? true
      : null,
  );
  return result === true;
}

async function waitForRailReady(
  page: Page,
  expectedIds: readonly string[],
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => {
      const ready = await page.evaluate((ids: string[]) => {
        const visible = (element: Element | null): boolean => {
          if (!(element instanceof HTMLElement)) {
            return false;
          }
          const bounds = element.getBoundingClientRect();
          if (bounds.width <= 0 || bounds.height <= 0) {
            return false;
          }
          const style = window.getComputedStyle(element);
          return style.display !== "none" && style.visibility !== "hidden";
        };
        const stage = document.querySelector("[data-cards-stage]");
        const list = document.querySelector("[data-cards-list]");
        if (!(stage instanceof HTMLElement) || !(list instanceof HTMLElement)) {
          return false;
        }
        if (document.querySelector("[data-cards-loading]") !== null) {
          return false;
        }
        if (!visible(document.querySelector("[data-history-toggle]"))) {
          return false;
        }
        if (!visible(document.querySelector("[data-card-find-open]"))) {
          return false;
        }
        const rows = Array.from(
          list.querySelectorAll<HTMLButtonElement>(
            "button[data-card-row][data-card-id]",
          ),
        );
        if (rows.length !== ids.length) {
          return false;
        }
        const foundIds = new Set(
          rows.map((row) => row.getAttribute("data-card-id") ?? ""),
        );
        if (!ids.every((id) => foundIds.has(id))) {
          return false;
        }
        return rows.every((row) => {
          const title = row.querySelector(".rail-row-title");
          return (
            title !== null &&
            (title.textContent ?? "").trim().length > 0 &&
            visible(row)
          );
        });
      }, [...expectedIds]);
      return ready ? true : null;
    },
    STAGE_TIMEOUT_MS,
  );
  return result === true;
}

async function readRailRows(page: Page): Promise<RailRowSnapshot[]> {
  return await page.evaluate((): RailRowSnapshot[] => {
    const normalize = (value: string | null | undefined): string =>
      (value ?? "").replace(/\s+/g, " ").trim();
    const rows = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        "button[data-card-row][data-card-id]",
      ),
    );
    return rows.map((row) => {
      const titleElement = row.querySelector(".rail-row-title");
      const typeElement = row.querySelector(".rail-row-type");
      const statusElement = row.querySelector(
        ".rail-row-status[data-rail-status]",
      );
      const style =
        titleElement instanceof HTMLElement
          ? window.getComputedStyle(titleElement)
          : null;
      const clampStyle = style as
        | (CSSStyleDeclaration & {
            webkitLineClamp?: string;
            lineClamp?: string;
          })
        | null;
      const rawLineHeight =
        style === null ? Number.NaN : Number.parseFloat(style.lineHeight);
      return {
        id: row.getAttribute("data-card-id") ?? "",
        kind: row.getAttribute("data-card-kind"),
        title: normalize(titleElement?.textContent),
        typeLabel: normalize(typeElement?.textContent),
        statusKind: statusElement?.getAttribute("data-rail-status") ?? null,
        statusLabel: normalize(statusElement?.textContent),
        unread: row.getAttribute("data-rail-unread") === "true",
        unreadDot: row.querySelector(".rail-row-unread-dot") !== null,
        ariaCurrent: row.getAttribute("aria-current"),
        currentAttr: row.getAttribute("data-rail-current"),
        currentClass: row.classList.contains("rail-row-current"),
        clamp: {
          lineClamp: clampStyle?.lineClamp ?? null,
          webkitLineClamp: clampStyle?.webkitLineClamp ?? null,
          display: style?.display ?? "",
          overflow: style?.overflow ?? "",
          lineHeight: Number.isFinite(rawLineHeight) ? rawLineHeight : 0,
          height:
            titleElement instanceof HTMLElement
              ? titleElement.getBoundingClientRect().height
              : 0,
          scrollHeight:
            titleElement instanceof HTMLElement
              ? titleElement.scrollHeight
              : 0,
          clientHeight:
            titleElement instanceof HTMLElement
              ? titleElement.clientHeight
              : 0,
        },
      };
    });
  });
}

function clampLineCount(clamp: RowClampSnapshot): number | null {
  for (const raw of [clamp.lineClamp, clamp.webkitLineClamp]) {
    if (raw === null || raw === "" || raw === "none") {
      continue;
    }
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

async function waitForRowCurrent(
  page: Page,
  cardId: string,
  expected: boolean,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const state = await page.evaluate((expectedId) => {
      const row = document.querySelector(
        `button[data-card-row][data-card-id="${expectedId}"]`,
      );
      if (!(row instanceof HTMLButtonElement)) {
        return null;
      }
      return {
        ariaCurrent: row.getAttribute("aria-current"),
        currentAttr: row.getAttribute("data-rail-current"),
        currentClass: row.classList.contains("rail-row-current"),
      };
    }, cardId);
    if (state === null) {
      return null;
    }
    const isCurrent =
      state.ariaCurrent === "true" &&
      state.currentAttr === "true" &&
      state.currentClass;
    if (expected && !isCurrent) {
      return null;
    }
    if (
      !expected &&
      (state.ariaCurrent !== null ||
        state.currentAttr !== null ||
        state.currentClass)
    ) {
      return null;
    }
    return true;
  });
  return result === true;
}

async function readCardModal(page: Page): Promise<CardModalSnapshot> {
  return await page.evaluate((): CardModalSnapshot => {
    const normalize = (value: string | null | undefined): string =>
      (value ?? "").replace(/\s+/g, " ").trim();
    const visible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const isInert = (element: Element | null): boolean =>
      element !== null &&
      (element.hasAttribute("inert") || element.closest("[inert]") !== null);
    const modal = document.querySelector('[data-detail-modal="card"]');
    const host =
      modal === null ? null : modal.querySelector(".card-host[data-card-id]");
    const title =
      modal === null ? null : modal.querySelector("h2[data-card-title]");
    const close =
      modal === null ? null : modal.querySelector("[data-detail-modal-close]");
    const footer =
      modal === null
        ? null
        : modal.querySelector(
            "[data-detail-modal-footer] footer.card-footer[data-card-footer]",
          );
    const footerWrapper =
      modal === null
        ? null
        : modal.querySelector("[data-detail-modal-footer]");
    const labelledBy =
      modal === null ? null : modal.getAttribute("aria-labelledby");
    const labelledElement =
      labelledBy === null ? null : document.getElementById(labelledBy);
    const active = document.activeElement;
    const stage = document.querySelector("[data-cards-stage]");
    const announcer = document.querySelector("[data-live-announcer]");
    return {
      found: modal !== null,
      visible: visible(modal),
      role: modal?.getAttribute("role") ?? null,
      ariaModal: modal?.getAttribute("aria-modal") ?? null,
      labelledBy,
      labelledByTitle:
        labelledBy !== null &&
        title !== null &&
        labelledElement === title &&
        title.id === labelledBy,
      titleId: title?.id || null,
      titleText: normalize(title?.textContent),
      hostFound: host !== null,
      hostId: host?.getAttribute("data-card-id") ?? null,
      closeFound: close !== null,
      closeVisible: visible(close),
      closeLabel: normalize(close?.textContent),
      footerFound: footer !== null,
      footerVisible: visible(footer),
      footerInModalFooter:
        footer !== null &&
        footerWrapper !== null &&
        footerWrapper.contains(footer),
      focusInside: modal !== null && active !== null && modal.contains(active),
      modalInert: isInert(modal),
      stageInert: isInert(stage),
      announcerInert: isInert(announcer),
    };
  });
}

async function waitForCardModalReady(
  page: Page,
  cardId: string,
  title?: string,
  requireFooter = true,
): Promise<CardModalSnapshot | null> {
  return await waitForCondition(page, async () => {
    const snapshot = await readCardModal(page);
    if (
      !snapshot.found ||
      !snapshot.visible ||
      !snapshot.closeVisible ||
      snapshot.role !== "dialog" ||
      snapshot.ariaModal !== "true" ||
      !snapshot.labelledByTitle ||
      !snapshot.hostFound ||
      snapshot.hostId !== cardId ||
      (requireFooter &&
        (!snapshot.footerFound || !snapshot.footerVisible)) ||
      !snapshot.focusInside
    ) {
      return null;
    }
    if (title !== undefined && snapshot.titleText !== title) {
      return null;
    }
    return snapshot;
  });
}

async function openCardViaRow(
  page: Page,
  cardId: string,
  title?: string,
): Promise<CardModalSnapshot | null> {
  const row = page
    .locator(`button[data-card-row][data-card-id="${cardId}"]`)
    .first();
  if ((await row.count()) === 0 || !(await row.isVisible())) {
    return null;
  }
  await row.click();
  return await waitForCardModalReady(page, cardId, title);
}

async function waitForCardDetailSettled(
  page: Page,
  cardId: string,
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => {
      const ready = await page.evaluate((expectedId) => {
        const modal = document.querySelector('[data-detail-modal="card"]');
        const host =
          modal === null
            ? null
            : modal.querySelector(
                `.card-host[data-card-id="${expectedId}"]`,
              );
        if (!(host instanceof HTMLElement)) {
          return false;
        }
        if (host.querySelector("[data-card-loading]") !== null) {
          return false;
        }
        if (host.querySelector("[data-card-detail-error]") !== null) {
          return false;
        }
        const iframe = host.querySelector("[data-card-body] iframe");
        const frame = host.querySelector("[data-card-body] [data-card-frame]");
        if (
          !(iframe instanceof HTMLElement) ||
          !(frame instanceof HTMLElement)
        ) {
          return false;
        }
        return frame.getAttribute("data-frame-status") === "active";
      }, cardId);
      return ready ? true : null;
    },
    STAGE_TIMEOUT_MS,
  );
  return result === true;
}

async function waitForDetailError(page: Page): Promise<string | null> {
  return await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const element = document.querySelector("[data-card-detail-error]");
      if (!(element instanceof HTMLElement)) {
        return null;
      }
      const bounds = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      if (
        bounds.width <= 0 ||
        bounds.height <= 0 ||
        style.display === "none" ||
        style.visibility === "hidden"
      ) {
        return null;
      }
      const text = element.innerText.trim();
      return text.length > 0 ? text : null;
    });
  });
}

async function readCardContent(page: Page): Promise<CardContentSnapshot> {
  return await page.evaluate((): CardContentSnapshot => {
    const normalize = (value: string | null | undefined): string =>
      (value ?? "").replace(/\s+/g, " ").trim();
    const visible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const modal = document.querySelector('[data-detail-modal="card"]');
    const host =
      modal === null ? null : modal.querySelector(".card-host[data-card-id]");
    if (!(host instanceof HTMLElement)) {
      return {
        kindChip: "",
        kindAttr: null,
        statusChip: "",
        statusAttr: null,
        title: "",
        authorText: "",
        projectFound: false,
        projectText: "",
        taskFound: false,
        taskText: "",
        droneFound: false,
        droneText: "",
        conversationFound: false,
        conversationText: "",
        bodyFound: false,
        iframeFound: false,
        iframeVisible: false,
        iframeTitle: "",
        frameStatus: null,
        evidenceFound: false,
        evidenceOpen: false,
        evidenceSummary: "",
        evidenceRowKeys: [],
        checksFound: false,
        checksOpen: false,
        checksSummary: "",
        checkRows: [],
        artifactButtonFound: false,
        linksFound: false,
        linksOpen: false,
        linksSummary: "",
        linkButtons: [],
        repliesFound: false,
        repliesOpen: false,
        repliesSummary: "",
        replyMessages: [],
        replyFormFound: false,
        replyInputFound: false,
        replySubmitFound: false,
      };
    }
    const kindChip = host.querySelector(".card-chip-kind");
    const statusChip = host.querySelector(".card-chip-status");
    const title = host.querySelector("[data-card-title]");
    const author = host.querySelector("[data-card-author]");
    const project = host.querySelector("[data-scope-project]");
    const task = host.querySelector("[data-scope-task]");
    const drone = host.querySelector("[data-scope-drone]");
    const conversation = host.querySelector("[data-scope-conversation]");
    const body = host.querySelector("[data-card-body]");
    const bodySection = host.querySelector(".card-body-section");
    const iframe =
      body === null ? null : body.querySelector("iframe");
    const frame =
      body === null ? null : body.querySelector("[data-card-frame]");
    const evidence = host.querySelector("[data-card-evidence]");
    const checks = host.querySelector("[data-card-checks]");
    const links = host.querySelector("[data-card-links]");
    const replies = host.querySelector("[data-card-replies]");
    const evidenceSummary =
      evidence === null
        ? null
        : evidence.querySelector('[data-disclosure-summary="evidence"]');
    const checksSummary =
      checks === null
        ? null
        : checks.querySelector('[data-disclosure-summary="checks"]');
    const linksSummary =
      links === null
        ? null
        : links.querySelector('[data-disclosure-summary="links"]');
    const repliesSummary =
      replies === null
        ? null
        : replies.querySelector('[data-disclosure-summary="replies"]');
    const checkRows = Array.from(
      host.querySelectorAll("[data-check-row]"),
    ).map((row) => ({
      name: normalize(row.querySelector(".card-check-name")?.textContent),
      status: row.getAttribute("data-check-status"),
      statusLabel: normalize(
        row.querySelector("[data-check-status-label]")?.textContent,
      ),
      summary: normalize(
        row.querySelector(".card-check-summary")?.textContent,
      ),
    }));
    const replyMessages = Array.from(
      host.querySelectorAll("[data-reply-message]"),
    ).map((row) => ({
      id: row.getAttribute("data-reply-message") ?? "",
      body: normalize(row.querySelector(".card-reply-body")?.textContent),
    }));
    return {
      kindChip: normalize(kindChip?.textContent),
      kindAttr: kindChip?.getAttribute("data-card-kind") ?? null,
      statusChip: normalize(statusChip?.textContent),
      statusAttr: statusChip?.getAttribute("data-card-status") ?? null,
      title: normalize(title?.textContent),
      authorText: normalize(author?.textContent),
      projectFound: project !== null,
      projectText: normalize(project?.textContent),
      taskFound: task !== null,
      taskText: normalize(task?.textContent),
      droneFound: drone !== null,
      droneText: normalize(drone?.textContent),
      conversationFound: conversation !== null,
      conversationText: normalize(conversation?.textContent),
      bodyFound: bodySection !== null,
      iframeFound: iframe !== null,
      iframeVisible: visible(iframe),
      iframeTitle: iframe?.getAttribute("title") ?? "",
      frameStatus: frame?.getAttribute("data-frame-status") ?? null,
      evidenceFound: evidence !== null,
      evidenceOpen:
        evidence !== null && evidence.hasAttribute("open"),
      evidenceSummary: normalize(evidenceSummary?.textContent),
      evidenceRowKeys: Array.from(
        host.querySelectorAll("[data-evidence-row]"),
      ).map((row) => row.getAttribute("data-evidence-row") ?? ""),
      checksFound: checks !== null,
      checksOpen: checks !== null && checks.hasAttribute("open"),
      checksSummary: normalize(checksSummary?.textContent),
      checkRows,
      artifactButtonFound:
        host.querySelector("[data-artifact-open]") !== null,
      linksFound: links !== null,
      linksOpen: links !== null && links.hasAttribute("open"),
      linksSummary: normalize(linksSummary?.textContent),
      linkButtons: Array.from(
        host.querySelectorAll("[data-external-link]"),
      ).map(
        (button) =>
          button.getAttribute("data-external-link") ??
          normalize(button.textContent),
      ),
      repliesFound: replies !== null,
      repliesOpen: replies !== null && replies.hasAttribute("open"),
      repliesSummary: normalize(repliesSummary?.textContent),
      replyMessages,
      replyFormFound:
        host.querySelector("[data-reply-form]") !== null,
      replyInputFound:
        host.querySelector("[data-reply-input]") !== null,
      replySubmitFound:
        host.querySelector("[data-reply-submit]") !== null,
    };
  });
}

async function readFooterControls(
  page: Page,
): Promise<CardFooterControls> {
  return await page.evaluate((): CardFooterControls => {
    const visible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const describeButton = (
      selector: string,
      effectAttribute: string | null,
    ): FooterControlState => {
      const element = document.querySelector(selector);
      if (!(element instanceof HTMLButtonElement)) {
        return {
          found: false,
          visible: false,
          disabled: true,
          label: "",
          effect: null,
        };
      }
      return {
        found: true,
        visible: visible(element),
        disabled: element.disabled,
        label: element.innerText.trim(),
        effect:
          effectAttribute === null
            ? null
            : element.getAttribute(effectAttribute),
      };
    };
    return {
      retry: describeButton(
        `[data-detail-modal="card"] [data-detail-modal-footer] footer[data-card-footer] [data-card-action="action_retry"]`,
        "data-action-effect",
      ),
      wait: describeButton(
        `[data-detail-modal="card"] [data-detail-modal-footer] footer[data-card-footer] [data-card-action="action_wait"]`,
        "data-action-effect",
      ),
      withdraw: describeButton(
        "[data-detail-modal=\"card\"] [data-detail-modal-footer] footer[data-card-footer] [data-card-withdraw]",
        null,
      ),
    };
  });
}

async function readFooterGeometry(page: Page): Promise<FooterGeometry> {
  return await page.evaluate(
    (tolerance: number): FooterGeometry => {
      const visible = (element: Element | null): boolean => {
        if (!(element instanceof HTMLElement)) {
          return false;
        }
        const bounds = element.getBoundingClientRect();
        if (bounds.width <= 0 || bounds.height <= 0) {
          return false;
        }
        const style = window.getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden";
      };
      const rectOf = (element: Element | null): RectSnapshot | null => {
        if (!(element instanceof Element)) {
          return null;
        }
        const bounds = element.getBoundingClientRect();
        return {
          left: bounds.left,
          top: bounds.top,
          right: bounds.right,
          bottom: bounds.bottom,
          width: bounds.width,
          height: bounds.height,
        };
      };
      const modal = document.querySelector('[data-detail-modal="card"]');
      const footer =
        modal === null
          ? null
          : modal.querySelector(
              "[data-detail-modal-footer] footer.card-footer[data-card-footer]",
            );
      const footerWrapper =
        modal === null
          ? null
          : modal.querySelector("[data-detail-modal-footer]");
      const body =
        modal === null ? null : modal.querySelector(".detail-modal-body");
      const modalRect = rectOf(modal);
      const footerRect = rectOf(footer);
      const footerInsideModalRect =
        modalRect !== null &&
        footerRect !== null &&
        footerRect.left >= modalRect.left - tolerance &&
        footerRect.top >= modalRect.top - tolerance &&
        footerRect.right <= modalRect.right + tolerance &&
        footerRect.bottom <= modalRect.bottom + tolerance;
      const footerInsideViewport =
        footerRect !== null &&
        footerRect.left >= -tolerance &&
        footerRect.top >= -tolerance &&
        footerRect.right <= window.innerWidth + tolerance &&
        footerRect.bottom <= window.innerHeight + tolerance;
      const footerAfterBody =
        body !== null &&
        footer !== null &&
        (body.compareDocumentPosition(footer) &
          Node.DOCUMENT_POSITION_FOLLOWING) !==
          0;
      return {
        modalFound: modal !== null,
        modalVisible: visible(modal),
        footerFound: footer !== null,
        footerVisible: visible(footer),
        footerInsideModalFooter:
          footer !== null &&
          footerWrapper !== null &&
          footerWrapper.contains(footer),
        footerAfterBody,
        footerInsideModalRect,
        footerInsideViewport,
        footerRect,
        modalRect,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    },
    GEOMETRY_TOLERANCE,
  );
}

async function readContentScrollMetrics(
  page: Page,
): Promise<ContentScrollMetrics | null> {
  return await page.evaluate(() => {
    const scroller = document.querySelector(
      '[data-detail-modal="card"] .card-content-scroll',
    );
    if (!(scroller instanceof HTMLElement)) {
      return null;
    }
    return {
      scrollTop: scroller.scrollTop,
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
    };
  });
}

async function scrollModalContentToBottom(
  page: Page,
): Promise<ContentScrollResult | null> {
  await page.evaluate(() => {
    const scroller = document.querySelector(
      '[data-detail-modal="card"] .card-content-scroll',
    );
    if (scroller instanceof HTMLElement) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  });
  return await waitForCondition(page, async () => {
    const metrics = await readContentScrollMetrics(page);
    if (metrics === null) {
      return null;
    }
    if (metrics.scrollHeight <= metrics.clientHeight + 1) {
      return { ...metrics, scrolled: false };
    }
    if (metrics.scrollTop <= 0) {
      return null;
    }
    if (
      metrics.scrollHeight - metrics.clientHeight - metrics.scrollTop >
      SCROLL_TOLERANCE
    ) {
      return null;
    }
    return { ...metrics, scrolled: true };
  });
}

async function getCardFrame(
  page: Page,
  cardId: string,
): Promise<Frame | null> {
  try {
    const iframe = page
      .locator(
        `[data-detail-modal="card"] .card-host[data-card-id="${cardId}"] [data-card-body] iframe`,
      )
      .first();
    if ((await iframe.count()) === 0) {
      return null;
    }
    const element = await iframe.elementHandle();
    if (element === null) {
      return null;
    }
    return await element.contentFrame();
  } catch {
    return null;
  }
}

async function readFrameMetrics(
  page: Page,
  cardId: string,
): Promise<FrameScrollMetrics | null> {
  const frame = await getCardFrame(page, cardId);
  if (frame === null) {
    return null;
  }
  try {
    return await frame.evaluate((): FrameScrollMetrics => {
      const scroller = document.scrollingElement ?? document.documentElement;
      return {
        scrollTop: scroller?.scrollTop ?? 0,
        scrollHeight: scroller?.scrollHeight ?? 0,
        clientHeight: scroller?.clientHeight ?? 0,
        paragraphs: document.querySelectorAll("p").length,
      };
    });
  } catch {
    return null;
  }
}

async function readFrameFindMarks(
  page: Page,
  cardId: string,
): Promise<number | null> {
  const frame = await getCardFrame(page, cardId);
  if (frame === null) {
    return null;
  }
  try {
    return await frame.evaluate(
      () =>
        document.querySelectorAll(
          "mark, [data-find-current], [data-find-mark], .card-find-match",
        ).length,
    );
  } catch {
    return null;
  }
}

async function waitForScrollableFrame(
  page: Page,
  cardId: string,
): Promise<FrameScrollMetrics | null> {
  return await waitForCondition(
    page,
    async () => {
      const metrics = await readFrameMetrics(page, cardId);
      if (metrics === null) {
        return null;
      }
      if (metrics.paragraphs < 40) {
        return null;
      }
      if (metrics.scrollHeight <= metrics.clientHeight + 1) {
        return null;
      }
      return metrics;
    },
    STAGE_TIMEOUT_MS,
  );
}

async function scrollFrameToBottom(
  page: Page,
  cardId: string,
): Promise<boolean> {
  const frame = await getCardFrame(page, cardId);
  if (frame === null) {
    return false;
  }
  try {
    await frame.evaluate(() => {
      const scroller = document.scrollingElement ?? document.documentElement;
      if (scroller !== null) {
        scroller.scrollTop = scroller.scrollHeight;
      }
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
  } catch {
    return false;
  }
  const scrolled = await waitForCondition(page, async () => {
    const metrics = await readFrameMetrics(page, cardId);
    if (metrics === null || metrics.scrollTop <= 0) {
      return null;
    }
    if (
      metrics.scrollHeight - metrics.clientHeight - metrics.scrollTop >
      SCROLL_TOLERANCE
    ) {
      return null;
    }
    return metrics;
  });
  return scrolled !== null;
}

function rectsClose(
  first: RectSnapshot | null,
  second: RectSnapshot | null,
  tolerance: number,
): boolean {
  if (first === null || second === null) {
    return false;
  }
  return (
    Math.abs(first.left - second.left) <= tolerance &&
    Math.abs(first.top - second.top) <= tolerance &&
    Math.abs(first.right - second.right) <= tolerance &&
    Math.abs(first.bottom - second.bottom) <= tolerance
  );
}

async function readConfirmSnapshot(page: Page): Promise<ConfirmSnapshot> {
  return await page.evaluate((): ConfirmSnapshot => {
    const visible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const isInert = (element: Element | null): boolean =>
      element !== null &&
      (element.hasAttribute("inert") || element.closest("[inert]") !== null);
    const dialog = document.querySelector("[data-withdraw-confirm-dialog]");
    const modal = document.querySelector('[data-detail-modal="card"]');
    const header = document.querySelector("header.shell-header");
    const announcer = document.querySelector("[data-live-announcer]");
    const active = document.activeElement;
    const labelledBy =
      dialog === null ? null : dialog.getAttribute("aria-labelledby");
    const label =
      labelledBy === null ? null : document.getElementById(labelledBy);
    let topmostAtCenter = false;
    if (dialog instanceof HTMLElement) {
      const bounds = dialog.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0) {
        const topElement = document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2,
        );
        topmostAtCenter =
          topElement !== null && dialog.contains(topElement);
      }
    }
    return {
      found: dialog !== null,
      visible: visible(dialog),
      role: dialog?.getAttribute("role") ?? null,
      ariaModal: dialog?.getAttribute("aria-modal") ?? null,
      labelledBy,
      labelText:
        label instanceof HTMLElement ? label.innerText.trim() : null,
      focusInside:
        dialog !== null && active !== null && dialog.contains(active),
      confirmInert: isInert(dialog),
      announcerInert: isInert(announcer),
      headerInert: isInert(header),
      modalInert: isInert(modal),
      modalVisible: visible(modal),
      topmostAtCenter,
      cancelVisible: visible(
        dialog === null
          ? null
          : dialog.querySelector("[data-withdraw-cancel]"),
      ),
      confirmButtonVisible: visible(
        dialog === null
          ? null
          : dialog.querySelector("[data-withdraw-confirm]"),
      ),
    };
  });
}

async function waitForConfirmOpen(
  page: Page,
): Promise<ConfirmSnapshot | null> {
  return await waitForCondition(page, async () => {
    const snapshot = await readConfirmSnapshot(page);
    if (
      !snapshot.found ||
      !snapshot.visible ||
      snapshot.role !== "dialog" ||
      snapshot.ariaModal !== "true" ||
      !snapshot.focusInside
    ) {
      return null;
    }
    return snapshot;
  });
}

async function isFocusInsideConfirm(page: Page): Promise<boolean> {
  return await page.evaluate(() => {
    const dialog = document.querySelector("[data-withdraw-confirm-dialog]");
    const active = document.activeElement;
    return (
      dialog instanceof HTMLElement &&
      active !== null &&
      dialog.contains(active)
    );
  });
}

async function findConfirmBackdropPoint(
  page: Page,
): Promise<{ x: number; y: number } | null> {
  return await page.evaluate(() => {
    const dialog = document.querySelector("[data-withdraw-confirm-dialog]");
    if (!(dialog instanceof HTMLElement)) {
      return null;
    }
    const backdrop = dialog.parentElement;
    if (!(backdrop instanceof HTMLElement)) {
      return null;
    }
    const bounds = dialog.getBoundingClientRect();
    const candidates = [
      {
        x: Math.max(2, bounds.left - 8),
        y: Math.max(2, bounds.top - 8),
      },
      {
        x: Math.min(window.innerWidth - 2, bounds.right + 8),
        y: Math.min(window.innerHeight - 2, bounds.bottom + 8),
      },
      { x: 4, y: 4 },
    ];
    for (const candidate of candidates) {
      const element = document.elementFromPoint(candidate.x, candidate.y);
      if (element === backdrop) {
        return candidate;
      }
    }
    return null;
  });
}

async function findModalBackdropPoint(
  page: Page,
): Promise<{ x: number; y: number } | null> {
  return await page.evaluate(() => {
    const backdrop = document.querySelector(
      '[data-detail-modal-backdrop]',
    );
    if (!(backdrop instanceof HTMLElement)) {
      return null;
    }
    const panel = backdrop.querySelector('[data-detail-modal="card"]');
    const bounds =
      panel instanceof HTMLElement ? panel.getBoundingClientRect() : null;
    const candidates =
      bounds === null
        ? [{ x: 4, y: 4 }]
        : [
            {
              x: Math.max(2, bounds.left - 8),
              y: Math.max(2, bounds.top + bounds.height / 2),
            },
            {
              x: Math.min(window.innerWidth - 2, bounds.right + 8),
              y: Math.max(
                2,
                Math.min(
                  window.innerHeight - 2,
                  bounds.top + bounds.height / 2,
                ),
              ),
            },
            { x: 4, y: 4 },
          ];
    for (const candidate of candidates) {
      const element = document.elementFromPoint(candidate.x, candidate.y);
      if (element === backdrop) {
        return candidate;
      }
    }
    return null;
  });
}

async function readArtifactViewerSnapshot(
  page: Page,
): Promise<ArtifactViewerSnapshot> {
  return await page.evaluate((): ArtifactViewerSnapshot => {
    const normalize = (value: string | null | undefined): string =>
      (value ?? "").replace(/\s+/g, " ").trim();
    const visible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const isInert = (element: Element | null): boolean =>
      element !== null &&
      (element.hasAttribute("inert") || element.closest("[inert]") !== null);
    const viewer = document.querySelector("[data-artifact-viewer]");
    const modal = document.querySelector('[data-detail-modal="card"]');
    const header = document.querySelector("header.shell-header");
    const announcer = document.querySelector("[data-live-announcer]");
    const active = document.activeElement;
    const close =
      viewer === null ? null : viewer.querySelector("[data-artifact-close]");
    const artifactId =
      viewer === null ? null : viewer.querySelector("[data-artifact-id]");
    const alert =
      viewer === null ? null : viewer.querySelector('[role="alert"]');
    let topmostAtCenter = false;
    if (viewer instanceof HTMLElement) {
      const bounds = viewer.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0) {
        const topElement = document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2,
        );
        topmostAtCenter =
          topElement !== null && viewer.contains(topElement);
      }
    }
    return {
      found: viewer !== null,
      visible: visible(viewer),
      role: viewer?.getAttribute("role") ?? null,
      ariaModal: viewer?.getAttribute("aria-modal") ?? null,
      ariaLabel: viewer?.getAttribute("aria-label") ?? null,
      artifactId: normalize(artifactId?.textContent),
      closeFound: close !== null,
      closeVisible: visible(close),
      closeLabel: normalize(close?.textContent),
      errorText: normalize(alert?.textContent),
      focusInside:
        viewer !== null && active !== null && viewer.contains(active),
      viewerInert: isInert(viewer),
      modalInert: isInert(modal),
      modalVisible: visible(modal),
      headerInert: isInert(header),
      announcerInert: isInert(announcer),
      topmostAtCenter,
    };
  });
}

async function waitForArtifactViewerOpen(
  page: Page,
): Promise<ArtifactViewerSnapshot | null> {
  return await waitForCondition(page, async () => {
    const snapshot = await readArtifactViewerSnapshot(page);
    if (
      !snapshot.found ||
      !snapshot.visible ||
      snapshot.role !== "dialog" ||
      snapshot.ariaModal !== "true" ||
      !snapshot.focusInside
    ) {
      return null;
    }
    return snapshot;
  });
}

async function waitForArtifactErrorCopy(
  page: Page,
  expected: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const snapshot = await readArtifactViewerSnapshot(page);
    return snapshot.errorText === expected ? true : null;
  });
  return result === true;
}

async function waitForCardModalClosed(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const closed = await page.evaluate(() => {
      const isInert = (element: Element | null): boolean =>
        element !== null &&
        (element.hasAttribute("inert") || element.closest("[inert]") !== null);
      if (document.querySelector('[data-detail-modal="card"]') !== null) {
        return false;
      }
      if (document.querySelector("[data-detail-modal-backdrop]") !== null) {
        return false;
      }
      const stage = document.querySelector("[data-cards-stage]");
      const announcer = document.querySelector("[data-live-announcer]");
      if (
        stage === null ||
        stage instanceof HTMLElement === false ||
        isInert(stage) ||
        isInert(announcer)
      ) {
        return false;
      }
      return true;
    });
    return closed ? true : null;
  });
  return result === true;
}

async function waitForAnnouncement(
  page: Page,
  expectedSubstring: string,
): Promise<string | null> {
  return await waitForCondition(page, async () => {
    const text = await page
      .evaluate(() => {
        const node = document.querySelector("[data-live-announcer]");
        return node instanceof HTMLElement ? node.innerText.trim() : "";
      })
      .catch(() => "");
    if (text.length > 0 && text.includes(expectedSubstring)) {
      return text;
    }
    return null;
  });
}

async function installCardEffectCapture(page: Page): Promise<void> {
  await page.evaluate(() => {
    const testWindow = window as unknown as {
      __cardEffects?: Array<Record<string, unknown>>;
    };
    testWindow.__cardEffects = [];
    window.addEventListener("tessik:card-effect", (event) => {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail;
      testWindow.__cardEffects?.push(detail ?? {});
    });
  });
}

async function readCardEffects(
  page: Page,
): Promise<Array<Record<string, unknown>>> {
  return await page.evaluate(() => {
    const testWindow = window as unknown as {
      __cardEffects?: Array<Record<string, unknown>>;
    };
    return Array.isArray(testWindow.__cardEffects)
      ? testWindow.__cardEffects
      : [];
  });
}

async function waitForCardEffect(
  page: Page,
  kind: string,
): Promise<Record<string, unknown> | null> {
  return await waitForCondition(page, async () => {
    const effects = await readCardEffects(page);
    return effects.find((entry) => entry.kind === kind) ?? null;
  });
}

async function readCommandsSince(
  handle: AppPageHandle,
  since: number,
  type: string,
): Promise<AppCommandRequest[]> {
  const requests = await handle.getCommandRequests();
  return requests
    .slice(since)
    .filter((request) => request.command.type === type);
}

async function waitForCommandsSince(
  page: Page,
  handle: AppPageHandle,
  since: number,
  type: string,
): Promise<AppCommandRequest[] | null> {
  return await waitForCondition(page, async () => {
    const requests = await readCommandsSince(handle, since, type);
    return requests.length > 0 ? requests : null;
  });
}

async function installAxe(
  context: BrowserSuiteContext,
  page: Page,
  checker: Checker,
): Promise<boolean> {
  try {
    await page.addScriptTag({ content: context.axeSource });
  } catch (error) {
    checker.fail("axe injection", `addScriptTag failed: ${String(error)}`);
    return false;
  }
  const available = await waitForCondition(
    page,
    async () =>
      await page.evaluate(() => {
        if (!("axe" in window)) {
          return false;
        }
        const candidate: unknown = window.axe;
        return (
          typeof candidate === "object" &&
          candidate !== null &&
          "run" in candidate &&
          typeof candidate.run === "function"
        );
      }),
    2000,
  );
  if (available !== true) {
    checker.fail(
      "axe injection",
      "window.axe.run was not available after injecting axeSource",
    );
    return false;
  }
  checker.check("axe-core is injected and runnable", true);
  return true;
}

async function runAxeScan(
  context: BrowserSuiteContext,
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  await page.waitForTimeout(100);
  let violations: AxeViolationSummary[];
  try {
    violations = await page.evaluate(async (tags: string[]) => {
      function targetToString(target: unknown): string {
        if (typeof target === "string") {
          return target;
        }
        if (Array.isArray(target)) {
          return target
            .map((part: unknown) => targetToString(part))
            .join(" ");
        }
        return String(target);
      }
      if (!("axe" in window)) {
        throw new Error("axe-core is not loaded on the page");
      }
      const candidate: unknown = window.axe;
      if (
        typeof candidate !== "object" ||
        candidate === null ||
        !("run" in candidate) ||
        typeof candidate.run !== "function"
      ) {
        throw new Error("axe-core is not loaded on the page");
      }
      interface AxeRunner {
        run: (
          root: Document,
          options: Record<string, unknown>,
        ) => Promise<{
          violations: Array<{
            id: string;
            impact: string | null;
            help: string;
            nodes: Array<{
              target: unknown;
              failureSummary?: string;
            }>;
          }>;
        }>;
      }
      const axe = candidate as AxeRunner;
      const results = await axe.run(document, {
        runOnly: { type: "tag", values: tags },
        iframes: false,
      });
      return results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact ?? null,
        help: violation.help,
        nodes: violation.nodes.map((node) => ({
          target: targetToString(node.target),
          failureSummary: node.failureSummary ?? "",
        })),
      }));
    }, [...AXE_TAGS]);
  } catch (error) {
    checker.fail(`axe scan ${label}`, `axe run failed: ${String(error)}`);
    return;
  }
  if (violations.length === 0) {
    checker.check(`axe ${label}: no violations`, true);
    context.log(`expanded-card-decision axe ${label}: clean`);
    return;
  }
  const detail = violations
    .map((violation) => {
      const nodes = violation.nodes
        .slice(0, 4)
        .map((node) => {
          const summary = node.failureSummary.replace(/\s+/g, " ").trim();
          return summary.length > 0
            ? `${node.target} => ${summary}`
            : node.target;
        })
        .join(" | ");
      const more =
        violation.nodes.length > 4
          ? ` | +${violation.nodes.length - 4} more node(s)`
          : "";
      return `${violation.id} (${violation.impact ?? "unknown"}): ${
        violation.help
      } :: ${nodes}${more}`;
    })
    .join(" ;; ");
  checker.check(`axe ${label}: no violations`, false, detail);
  context.log(
    `expanded-card-decision axe ${label}: ${violations.length} failing violation(s): ${detail}`,
  );
}

function checkDesktopRailRows(
  checker: Checker,
  label: string,
  rows: readonly RailRowSnapshot[],
): void {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const longRow = byId.get(LONG_CARD_ID);
  const decisionReadRow = byId.get(DECISION_READ_CARD_ID);
  const noteUnreadRow = byId.get(NOTE_UNREAD_CARD_ID);
  const noteReadRow = byId.get(NOTE_READ_CARD_ID);

  checker.check(
    `${label}: rail renders all seeded open Cards without a modal`,
    rows.length === 4 &&
      longRow !== undefined &&
      decisionReadRow !== undefined &&
      noteUnreadRow !== undefined &&
      noteReadRow !== undefined &&
      longRow.title === LONG_CARD_TITLE &&
      decisionReadRow.title === DECISION_READ_TITLE &&
      noteUnreadRow.title === NOTE_UNREAD_TITLE &&
      noteReadRow.title === NOTE_READ_TITLE,
    JSON.stringify(rows.map((row) => ({ id: row.id, title: row.title }))),
  );
  checker.check(
    `${label}: Decision and Note chips derive from Card actions`,
    longRow !== undefined &&
      decisionReadRow !== undefined &&
      noteUnreadRow !== undefined &&
      noteReadRow !== undefined &&
      longRow.kind === "decision" &&
      longRow.typeLabel === getMessage("cards.kind.decision") &&
      decisionReadRow.kind === "decision" &&
      decisionReadRow.typeLabel === getMessage("cards.kind.decision") &&
      noteUnreadRow.kind === "note" &&
      noteUnreadRow.typeLabel === getMessage("cards.kind.note") &&
      noteReadRow.kind === "note" &&
      noteReadRow.typeLabel === getMessage("cards.kind.note"),
    JSON.stringify(
      rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        typeLabel: row.typeLabel,
      })),
    ),
  );
  checker.check(
    `${label}: unread open Cards show unread status marker and dot`,
    longRow !== undefined &&
      longRow.unread &&
      longRow.unreadDot &&
      longRow.statusKind === "unread" &&
      longRow.statusLabel === getMessage("cards.row.unread") &&
      noteUnreadRow !== undefined &&
      noteUnreadRow.unread &&
      noteUnreadRow.unreadDot &&
      noteUnreadRow.statusKind === "unread" &&
      noteUnreadRow.statusLabel === getMessage("cards.row.unread"),
    JSON.stringify(
      rows
        .filter(
          (row) =>
            row.id === LONG_CARD_ID || row.id === NOTE_UNREAD_CARD_ID,
        )
        .map((row) => ({
          id: row.id,
          unread: row.unread,
          unreadDot: row.unreadDot,
          statusKind: row.statusKind,
          statusLabel: row.statusLabel,
        })),
    ),
  );
  checker.check(
    `${label}: read open Cards show Open status without unread marker`,
    decisionReadRow !== undefined &&
      noteReadRow !== undefined &&
      !decisionReadRow.unread &&
      !decisionReadRow.unreadDot &&
      decisionReadRow.statusKind === "open" &&
      decisionReadRow.statusLabel === getMessage("cards.status.open") &&
      !noteReadRow.unread &&
      !noteReadRow.unreadDot &&
      noteReadRow.statusKind === "open" &&
      noteReadRow.statusLabel === getMessage("cards.status.open"),
    JSON.stringify(
      rows
        .filter(
          (row) =>
            row.id === DECISION_READ_CARD_ID ||
            row.id === NOTE_READ_CARD_ID,
        )
        .map((row) => ({
          id: row.id,
          unread: row.unread,
          unreadDot: row.unreadDot,
          statusKind: row.statusKind,
          statusLabel: row.statusLabel,
        })),
    ),
  );
  checker.check(
    `${label}: no rail row is current before a Card is opened`,
    rows.every(
      (row) =>
        row.ariaCurrent === null &&
        row.currentAttr === null &&
        !row.currentClass,
    ),
    JSON.stringify(
      rows.map((row) => ({
        id: row.id,
        ariaCurrent: row.ariaCurrent,
        currentAttr: row.currentAttr,
      })),
    ),
  );
  if (longRow !== undefined) {
    const clampValue = clampLineCount(longRow.clamp);
    const clampStyleOk =
      clampValue === 2 &&
      longRow.clamp.overflow.includes("hidden") &&
      (longRow.clamp.display === "-webkit-box" ||
        longRow.clamp.display === "flow-root");
    const clampHeightOk =
      longRow.clamp.lineHeight > 0 &&
      longRow.clamp.height > 0 &&
      longRow.clamp.height <= longRow.clamp.lineHeight * 2 + 2;
    checker.check(
      `${label}: long rail title clamps to two lines`,
      clampStyleOk && clampHeightOk,
      JSON.stringify(longRow.clamp),
    );
  }
}

async function runDesktopViewportChecks(
  context: BrowserSuiteContext,
  checker: Checker,
  viewport: ViewportSize,
): Promise<void> {
  const label = `expanded-card-decision ${viewport.width}x${viewport.height}`;
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(viewport),
    async ({ page }) => {
      if (
        !checker.check(
          `${label}: Cards rail and seeded rows ready`,
          await waitForRailReady(page, [
            DECISION_READ_CARD_ID,
            LONG_CARD_ID,
            NOTE_UNREAD_CARD_ID,
            NOTE_READ_CARD_ID,
          ]),
        )
      ) {
        return;
      }
      const initialModalCount = await page
        .locator(CARD_MODAL_SELECTOR)
        .count();
      const legacyCount = await page
        .locator(
          "[data-card-expand], [data-card-pager], [data-expanded-body], [data-expanded-footer], .card-host",
        )
        .count();
      checker.check(
        `${label}: Cards view opens with no card modal or legacy panel controls`,
        initialModalCount === 0 && legacyCount === 0,
        JSON.stringify({ initialModalCount, legacyCount }),
      );

      const railRows = await readRailRows(page);
      checkDesktopRailRows(checker, label, railRows);

      const axeReady = await installAxe(context, page, checker);
      if (axeReady) {
        await runAxeScan(context, page, checker, `${label} rail`);
      }

      const modal = await openCardViaRow(page, LONG_CARD_ID, LONG_CARD_TITLE);
      if (
        !checker.check(
          `${label}: clicking the rail row opens the Card modal directly`,
          modal !== null &&
            modal.role === "dialog" &&
            modal.ariaModal === "true" &&
            modal.labelledByTitle &&
            modal.hostId === LONG_CARD_ID &&
            modal.titleText === LONG_CARD_TITLE &&
            modal.closeFound &&
            modal.closeVisible &&
            modal.closeLabel === getMessage("cards.modal.close"),
          JSON.stringify(modal),
        )
      ) {
        return;
      }
      checker.check(
        `${label}: Card modal makes background inert and focuses inside`,
        modal !== null &&
          modal.focusInside &&
          !modal.modalInert &&
          modal.stageInert &&
          !modal.announcerInert,
        JSON.stringify(modal),
      );
      checker.check(
        `${label}: opened rail row is marked current`,
        await waitForRowCurrent(page, LONG_CARD_ID, true),
      );
      const otherCurrentRows = (await readRailRows(page)).filter(
        (row) =>
          row.id !== LONG_CARD_ID &&
          (row.ariaCurrent !== null ||
            row.currentAttr !== null ||
            row.currentClass),
      );
      checker.check(
        `${label}: only the opened rail row is current`,
        otherCurrentRows.length === 0,
        JSON.stringify(otherCurrentRows.map((row) => row.id)),
      );

      if (
        !checker.check(
          `${label}: Card detail and body frame finish loading`,
          await waitForCardDetailSettled(page, LONG_CARD_ID),
        )
      ) {
        return;
      }

      const content = await readCardContent(page);
      checker.check(
        `${label}: Card modal renders title, chips, and metadata`,
        content.title === LONG_CARD_TITLE &&
          content.kindChip === getMessage("cards.kind.decision") &&
          content.kindAttr === "decision" &&
          content.statusChip === getMessage("cards.status.open") &&
          content.statusAttr === "open" &&
          content.authorText.length > 0 &&
          content.projectFound &&
          content.projectText.length > 0 &&
          content.taskFound &&
          content.taskText.length > 0 &&
          content.droneFound &&
          content.droneText.length > 0 &&
          content.conversationFound &&
          content.conversationText.length > 0,
        JSON.stringify({
          title: content.title,
          kindChip: content.kindChip,
          statusChip: content.statusChip,
          authorText: content.authorText,
          projectText: content.projectText,
          taskText: content.taskText,
          droneText: content.droneText,
          conversationText: content.conversationText,
        }),
      );
      checker.check(
        `${label}: Card body renders inside a visible iframe`,
        content.bodyFound &&
          content.iframeFound &&
          content.iframeVisible &&
          content.iframeTitle === getMessage("cards.body.frameTitle") &&
          content.frameStatus === "active",
        JSON.stringify({
          bodyFound: content.bodyFound,
          iframeFound: content.iframeFound,
          iframeVisible: content.iframeVisible,
          iframeTitle: content.iframeTitle,
          frameStatus: content.frameStatus,
        }),
      );
      checker.check(
        `${label}: Evidence and Checks disclosures show complete content`,
        content.evidenceFound &&
          content.evidenceOpen &&
          content.evidenceSummary === getMessage("cards.evidence.heading") &&
          content.evidenceRowKeys.join(",") ===
            "whatChanged,verified,risk,notDone" &&
          content.checksFound &&
          content.checksOpen &&
          content.checksSummary ===
            formatMessage("cards.checks.summary", { count: 1 }) &&
          content.checkRows.length === 1 &&
          content.checkRows[0]?.name === "Provider health" &&
          content.checkRows[0]?.status === "passed" &&
          content.checkRows[0]?.statusLabel ===
            getMessage("cards.checks.status.passed") &&
          content.artifactButtonFound,
        JSON.stringify({
          evidenceFound: content.evidenceFound,
          evidenceOpen: content.evidenceOpen,
          evidenceSummary: content.evidenceSummary,
          evidenceRowKeys: content.evidenceRowKeys,
          checksFound: content.checksFound,
          checksOpen: content.checksOpen,
          checksSummary: content.checksSummary,
          checkRows: content.checkRows,
          artifactButtonFound: content.artifactButtonFound,
        }),
      );
      checker.check(
        `${label}: Links and Replies disclosures are present with content`,
        content.linksFound &&
          !content.linksOpen &&
          content.linksSummary ===
            formatMessage("cards.links.summary", { count: 1 }) &&
          content.linkButtons.includes(LONG_CARD_LINK) &&
          content.repliesFound &&
          !content.repliesOpen &&
          content.repliesSummary ===
            formatMessage("cards.replies.summary", { count: 1 }) &&
          content.replyMessages.length === 1 &&
          content.replyMessages[0]?.id === LONG_REPLY_ID &&
          content.replyMessages[0]?.body === LONG_REPLY_BODY &&
          content.replyFormFound &&
          content.replyInputFound &&
          content.replySubmitFound,
        JSON.stringify({
          linksFound: content.linksFound,
          linksOpen: content.linksOpen,
          linksSummary: content.linksSummary,
          linkButtons: content.linkButtons,
          repliesFound: content.repliesFound,
          repliesOpen: content.repliesOpen,
          repliesSummary: content.repliesSummary,
          replyMessages: content.replyMessages,
          replyFormFound: content.replyFormFound,
          replyInputFound: content.replyInputFound,
          replySubmitFound: content.replySubmitFound,
        }),
      );

      const controls = await readFooterControls(page);
      checker.check(
        `${label}: pinned decision footer shows typed actions and Withdraw`,
        controls.retry.found &&
          controls.retry.visible &&
          !controls.retry.disabled &&
          controls.retry.effect === "retry_turn" &&
          controls.retry.label === ACTION_RETRY_LABEL &&
          controls.wait.found &&
          controls.wait.visible &&
          !controls.wait.disabled &&
          controls.wait.effect === "reply" &&
          controls.wait.label === ACTION_WAIT_LABEL &&
          controls.withdraw.found &&
          controls.withdraw.visible &&
          !controls.withdraw.disabled &&
          controls.withdraw.label === getMessage("cards.action.withdraw"),
        JSON.stringify(controls),
      );

      const frameMetrics = await waitForScrollableFrame(page, LONG_CARD_ID);
      checker.check(
        `${label}: Card body iframe content is scrollable`,
        frameMetrics !== null && frameMetrics.paragraphs >= 40,
        JSON.stringify(frameMetrics),
      );

      const linksToggle = page
        .locator(
          '[data-detail-modal="card"] [data-disclosure-summary="links"]',
        )
        .first();
      await linksToggle.click();
      const linkVisible = await waitForCondition(page, async () =>
        await page
          .locator(
            `[data-detail-modal="card"] [data-external-link="${LONG_CARD_LINK}"]`,
          )
          .first()
          .isVisible()
          .catch(() => false)
          ? true
          : null,
      );
      checker.check(
        `${label}: Links disclosure opens and shows the safe link`,
        linkVisible === true,
      );

      const repliesToggle = page
        .locator(
          '[data-detail-modal="card"] [data-disclosure-summary="replies"]',
        )
        .first();
      await repliesToggle.click();
      const replyVisible = await waitForCondition(page, async () =>
        await page
          .locator(
            `[data-detail-modal="card"] [data-reply-message="${LONG_REPLY_ID}"]`,
          )
          .first()
          .isVisible()
          .catch(() => false)
          ? true
          : null,
      );
      checker.check(
        `${label}: Replies disclosure opens and shows the seeded reply`,
        replyVisible === true,
      );

      if (axeReady) {
        await runAxeScan(context, page, checker, `${label} modal`);
      }

      const footerBefore = await readFooterGeometry(page);
      checker.check(
        `${label}: footer is pinned in the modal footer inside viewport`,
        footerBefore.modalFound &&
          footerBefore.modalVisible &&
          footerBefore.footerFound &&
          footerBefore.footerVisible &&
          footerBefore.footerInsideModalFooter &&
          footerBefore.footerAfterBody &&
          footerBefore.footerInsideModalRect &&
          footerBefore.footerInsideViewport,
        JSON.stringify(footerBefore),
      );

      const scrollMetrics = await readContentScrollMetrics(page);
      checker.check(
        `${label}: Card modal body content is scrollable`,
        scrollMetrics !== null &&
          scrollMetrics.scrollHeight > scrollMetrics.clientHeight + 1,
        JSON.stringify(scrollMetrics),
      );
      const contentScroll = await scrollModalContentToBottom(page);
      checker.check(
        `${label}: Card modal body content scrolls to the bottom`,
        contentScroll !== null && contentScroll.scrolled,
        JSON.stringify(contentScroll),
      );
      const footerAfterContent = await readFooterGeometry(page);
      checker.check(
        `${label}: footer stays fixed and visible while Card content scrolls`,
        rectsClose(
          footerBefore.footerRect,
          footerAfterContent.footerRect,
          SCROLL_TOLERANCE,
        ) &&
          footerAfterContent.footerVisible &&
          footerAfterContent.footerInsideModalRect &&
          footerAfterContent.footerInsideViewport,
        JSON.stringify({
          before: footerBefore.footerRect,
          after: footerAfterContent.footerRect,
        }),
      );

      if (frameMetrics !== null) {
        const frameScrolled = await scrollFrameToBottom(page, LONG_CARD_ID);
        checker.check(
          `${label}: Card body iframe scrolls to the bottom`,
          frameScrolled,
          JSON.stringify({ frameMetrics, frameScrolled }),
        );
        const footerAfterFrame = await readFooterGeometry(page);
        checker.check(
          `${label}: footer stays fixed and visible while body frame scrolls`,
          rectsClose(
            footerBefore.footerRect,
            footerAfterFrame.footerRect,
            SCROLL_TOLERANCE,
          ) &&
            footerAfterFrame.footerVisible &&
            footerAfterFrame.footerInsideModalRect &&
            footerAfterFrame.footerInsideViewport,
          JSON.stringify({
            before: footerBefore.footerRect,
            after: footerAfterFrame.footerRect,
          }),
        );
      }

      await page.keyboard.press("Escape");
      const closed = await waitForCardModalClosed(page);
      checker.check(
        `${label}: Escape closes the Card modal`,
        closed,
      );
      checker.check(
        `${label}: Escape returns focus to the originating rail row`,
        closed &&
          (await waitForRowFocused(page, LONG_CARD_ID)) &&
          (await waitForRowCurrent(page, LONG_CARD_ID, false)),
      );
    },
  );
}

async function runDismissalChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "expanded-card-decision dismissal";
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(STANDARD_VIEWPORT),
    async ({ page }) => {
      if (
        !checker.check(
          `${label}: Cards rail ready`,
          await waitForRailReady(page, [
            DECISION_READ_CARD_ID,
            LONG_CARD_ID,
            NOTE_UNREAD_CARD_ID,
            NOTE_READ_CARD_ID,
          ]),
        )
      ) {
        return;
      }

      const opened = await openCardViaRow(page, LONG_CARD_ID, LONG_CARD_TITLE);
      if (
        !checker.check(
          `${label}: row click opens Card modal`,
          opened !== null &&
            opened.closeLabel === getMessage("cards.modal.close"),
          JSON.stringify(opened),
        )
      ) {
        return;
      }
      await page.locator("[data-detail-modal-close]").first().click();
      const closedByButton = await waitForCardModalClosed(page);
      checker.check(
        `${label}: Close Card button closes modal and returns focus to row`,
        closedByButton &&
          (await waitForRowFocused(page, LONG_CARD_ID)) &&
          (await waitForRowCurrent(page, LONG_CARD_ID, false)),
      );

      const reopenedForBackdrop = await openCardViaRow(
        page,
        LONG_CARD_ID,
        LONG_CARD_TITLE,
      );
      checker.check(
        `${label}: row reopens Card modal for backdrop dismissal`,
        reopenedForBackdrop !== null,
      );
      if (reopenedForBackdrop !== null) {
        const backdropPoint = await findModalBackdropPoint(page);
        checker.check(
          `${label}: Card modal backdrop click target is available`,
          backdropPoint !== null,
          JSON.stringify(backdropPoint),
        );
        if (backdropPoint !== null) {
          await page.mouse.click(backdropPoint.x, backdropPoint.y);
          const closedByBackdrop = await waitForCardModalClosed(page);
          checker.check(
            `${label}: backdrop click closes modal and returns focus to row`,
            closedByBackdrop &&
              (await waitForRowFocused(page, LONG_CARD_ID)) &&
              (await waitForRowCurrent(page, LONG_CARD_ID, false)),
          );
        }
      }

      const reopenedForEscape = await openCardViaRow(
        page,
        LONG_CARD_ID,
        LONG_CARD_TITLE,
      );
      checker.check(
        `${label}: row reopens Card modal for Escape dismissal`,
        reopenedForEscape !== null,
      );
      if (reopenedForEscape !== null) {
        await page.keyboard.press("Escape");
        const closedByEscape = await waitForCardModalClosed(page);
        checker.check(
          `${label}: Escape closes modal and returns focus to row`,
          closedByEscape &&
            (await waitForRowFocused(page, LONG_CARD_ID)) &&
            (await waitForRowCurrent(page, LONG_CARD_ID, false)),
        );
      }
    },
  );
}

async function runActionDispatchChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "expanded-card-decision action-dispatch";
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(STANDARD_VIEWPORT),
    async (handle) => {
      const { page } = handle;
      if (
        !checker.check(
          `${label}: Cards rail ready`,
          await waitForRailReady(page, [
            DECISION_READ_CARD_ID,
            LONG_CARD_ID,
            NOTE_UNREAD_CARD_ID,
            NOTE_READ_CARD_ID,
          ]),
        )
      ) {
        return;
      }
      const opened = await openCardViaRow(page, LONG_CARD_ID, LONG_CARD_TITLE);
      if (
        !checker.check(
          `${label}: row click opens Card modal`,
          opened !== null,
        )
      ) {
        return;
      }
      if (
        !checker.check(
          `${label}: Card detail settles`,
          await waitForCardDetailSettled(page, LONG_CARD_ID),
        )
      ) {
        return;
      }
      await installCardEffectCapture(page);

      const commandsBefore = (await handle.getCommandRequests()).length;
      await page.locator(CARD_RETRY_SELECTOR).first().click();
      const answerRequests = await waitForCommandsSince(
        page,
        handle,
        commandsBefore,
        "answer_card",
      );
      checker.check(
        `${label}: clicking retry dispatches answer_card`,
        answerRequests !== null,
        JSON.stringify(answerRequests),
      );
      const effect = await waitForCardEffect(page, "retry_turn");
      checker.check(
        `${label}: retry effect dispatches typed retry_turn event`,
        effect !== null && effect.kind === "retry_turn",
        JSON.stringify(effect),
      );
      const answeredAnnouncement = await waitForAnnouncement(
        page,
        formatMessage("a11y.announce.cardAnswered", {
          title: LONG_CARD_TITLE,
        }),
      );
      checker.check(
        `${label}: answering announces the Card title`,
        answeredAnnouncement !== null,
        JSON.stringify(answeredAnnouncement),
      );

      await page.waitForTimeout(SETTLE_MS);
      const firstRequests = await readCommandsSince(
        handle,
        commandsBefore,
        "answer_card",
      );
      checker.check(
        `${label}: retry answer_card targets the seeded Card and action once`,
        firstRequests.length === 1 &&
          firstRequests[0]?.command.content?.cardId === LONG_CARD_ID &&
          firstRequests[0]?.command.content?.actionId === ACTION_RETRY_ID,
        JSON.stringify(firstRequests),
      );
      const visibleError = await page
        .locator(
          '[data-detail-modal="card"] [data-action-error], [data-detail-modal="card"] [data-action-refusal]',
        )
        .count();
      checker.check(
        `${label}: successful retry shows no action error copy`,
        visibleError === 0,
        JSON.stringify({ visibleError }),
      );

      await page.keyboard.press("Escape");
      const closed = await waitForCardModalClosed(page);
      checker.check(
        `${label}: retry completion can return to rail`,
        closed && (await waitForRowFocused(page, LONG_CARD_ID)),
      );
      if (!closed) {
        return;
      }
      const reopened = await openCardViaRow(page, LONG_CARD_ID, LONG_CARD_TITLE);
      if (
        !checker.check(
          `${label}: Card reopens for second action`,
          reopened !== null &&
            (await waitForCardDetailSettled(page, LONG_CARD_ID)),
        )
      ) {
        return;
      }
      const secondBefore = (await handle.getCommandRequests()).length;
      await page.locator(CARD_WAIT_SELECTOR).first().click();
      const secondRequests = await waitForCommandsSince(
        page,
        handle,
        secondBefore,
        "answer_card",
      );
      checker.check(
        `${label}: clicking wait dispatches answer_card for wait action`,
        secondRequests !== null,
        JSON.stringify(secondRequests),
      );
      await page.waitForTimeout(SETTLE_MS);
      const waitRequests = await readCommandsSince(
        handle,
        secondBefore,
        "answer_card",
      );
      checker.check(
        `${label}: wait answer_card targets the seeded Card and action once`,
        waitRequests.length === 1 &&
          waitRequests[0]?.command.content?.cardId === LONG_CARD_ID &&
          waitRequests[0]?.command.content?.actionId === ACTION_WAIT_ID,
        JSON.stringify(waitRequests),
      );
      const effectsAfterWait = await readCardEffects(page);
      checker.check(
        `${label}: reply-only wait action dispatches no extra effect event`,
        effectsAfterWait.length === 1 &&
          effectsAfterWait[0]?.kind === "retry_turn",
        JSON.stringify(effectsAfterWait),
      );
    },
  );
}

async function runStaleRevisionChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "expanded-card-decision stale-revision";
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(STANDARD_VIEWPORT),
    async (handle) => {
      const { page } = handle;
      if (
        !checker.check(
          `${label}: Cards rail ready`,
          await waitForRailReady(page, [
            DECISION_READ_CARD_ID,
            LONG_CARD_ID,
            NOTE_UNREAD_CARD_ID,
            NOTE_READ_CARD_ID,
          ]),
        )
      ) {
        return;
      }
      const opened = await openCardViaRow(page, LONG_CARD_ID, LONG_CARD_TITLE);
      if (
        !checker.check(
          `${label}: row click opens Card modal`,
          opened !== null &&
            (await waitForCardDetailSettled(page, LONG_CARD_ID)),
        )
      ) {
        return;
      }

      const commandsBefore = (await handle.getCommandRequests()).length;
      await handle.pushEvent(staleRevisedEvent());
      const revised = await waitForCondition(page, async () => {
        const snapshot = await readCardModal(page);
        const updated =
          snapshot.found &&
          snapshot.hostId === LONG_CARD_ID &&
          snapshot.titleText === STALE_CARD_TITLE;
        return updated ? snapshot : null;
      });
      checker.check(
        `${label}: stale card_revised updates the open Card while modal stays open`,
        revised !== null,
        JSON.stringify(revised),
      );
      if (revised === null) {
        return;
      }
      const settled = await waitForCondition(
        page,
        async () => {
          const loadingCount = await page
            .locator('[data-detail-modal="card"] [data-card-loading]')
            .count();
          if (loadingCount !== 0) {
            return null;
          }
          const content = await readCardContent(page);
          const frameMetrics = await readFrameMetrics(page, LONG_CARD_ID);
          const ok =
            content.title === STALE_CARD_TITLE &&
            content.bodyFound &&
            content.iframeFound &&
            content.iframeVisible &&
            content.frameStatus === "active" &&
            frameMetrics !== null &&
            frameMetrics.paragraphs >= LONG_CARD_PARAGRAPH_COUNT;
          return ok ? { loadingCount, content, frameMetrics } : null;
        },
        WAIT_TIMEOUT_MS,
      );
      checker.check(
        `${label}: stale revision leaves the rendered detail loaded`,
        settled !== null && settled.loadingCount === 0,
        JSON.stringify(
          settled === null
            ? null
            : {
                loadingCount: settled.loadingCount,
                title: settled.content.title,
                bodyFound: settled.content.bodyFound,
                iframeFound: settled.content.iframeFound,
                iframeVisible: settled.content.iframeVisible,
                frameStatus: settled.content.frameStatus,
                paragraphs: settled.frameMetrics.paragraphs,
              },
        ),
      );

      await page.locator(CARD_RETRY_SELECTOR).first().click();
      const staleCopy = getMessage("cards.action.stale");
      const refusal = await waitForCondition(page, async () => {
        return await page.evaluate((expected) => {
          const element = document.querySelector(
            '[data-detail-modal="card"] [data-detail-modal-footer] [data-action-refusal="stale_revision"]',
          );
          if (!(element instanceof HTMLElement)) {
            return null;
          }
          const bounds = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          const visible =
            bounds.width > 0 &&
            bounds.height > 0 &&
            style.display !== "none" &&
            style.visibility !== "hidden";
          if (!visible) {
            return null;
          }
          const text = element.innerText.trim();
          return text === expected ? { text } : null;
        }, staleCopy);
      });
      checker.check(
        `${label}: stale revision refusal appears in pinned footer with catalog copy`,
        refusal !== null,
        JSON.stringify({ refusal, staleCopy }),
      );

      await page.waitForTimeout(SETTLE_MS);
      const answerRequests = await readCommandsSince(
        handle,
        commandsBefore,
        "answer_card",
      );
      checker.check(
        `${label}: stale revision refusal sends no answer_card command`,
        answerRequests.length === 0,
        JSON.stringify(answerRequests),
      );
    },
  );
}

async function runDetailErrorChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "expanded-card-decision detail-error";
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(STANDARD_VIEWPORT, true),
    async ({ page }) => {
      if (
        !checker.check(
          `${label}: Cards rail ready with failing detail Card`,
          await waitForRailReady(page, [
            DECISION_READ_CARD_ID,
            LONG_CARD_ID,
            NOTE_UNREAD_CARD_ID,
            NOTE_READ_CARD_ID,
            ERROR_CARD_ID,
          ]),
        )
      ) {
        return;
      }
      const opened = await openCardViaRow(
        page,
        ERROR_CARD_ID,
        ERROR_CARD_TITLE,
      );
      if (
        !checker.check(
          `${label}: row click opens Card modal for failing detail`,
          opened !== null,
        )
      ) {
        return;
      }
      const errorText = await waitForDetailError(page);
      const errorCopy = getMessage("cards.detail.error");
      checker.check(
        `${label}: failed detail fetch shows catalog error copy`,
        errorText !== null && errorText.includes(errorCopy),
        JSON.stringify({ errorText, errorCopy }),
      );
      const retryLabel = await page
        .locator('[data-detail-modal="card"] [data-card-retry]')
        .first()
        .innerText()
        .catch(() => "");
      const retryVisible = await page
        .locator('[data-detail-modal="card"] [data-card-retry]')
        .first()
        .isVisible()
        .catch(() => false);
      checker.check(
        `${label}: detail error offers the catalog retry control`,
        retryVisible &&
          retryLabel.trim() === getMessage("cards.detail.retry"),
        JSON.stringify({ retryVisible, retryLabel }),
      );
    },
  );
}

async function runWithdrawModalChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "expanded-card-decision withdraw-modal";
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(STANDARD_VIEWPORT),
    async (handle) => {
      const { page } = handle;
      if (
        !checker.check(
          `${label}: Cards rail ready`,
          await waitForRailReady(page, [
            DECISION_READ_CARD_ID,
            LONG_CARD_ID,
            NOTE_UNREAD_CARD_ID,
            NOTE_READ_CARD_ID,
          ]),
        )
      ) {
        return;
      }
      const opened = await openCardViaRow(page, LONG_CARD_ID, LONG_CARD_TITLE);
      if (
        !checker.check(
          `${label}: row click opens Card modal`,
          opened !== null &&
            (await waitForCardDetailSettled(page, LONG_CARD_ID)),
        )
      ) {
        return;
      }

      const axeReady = await installAxe(context, page, checker);
      await page.locator(CARD_WITHDRAW_SELECTOR).first().click();
      const confirmOpen = await waitForConfirmOpen(page);
      if (
        !checker.check(
          `${label}: Withdraw opens confirm dialog with focus inside`,
          confirmOpen !== null,
          JSON.stringify(confirmOpen),
        )
      ) {
        return;
      }
      const confirmTitle = getMessage("cards.action.withdrawConfirmTitle");
      const snapshot = confirmOpen ?? (await readConfirmSnapshot(page));
      checker.check(
        `${label}: confirm dialog has dialog semantics and title label`,
        snapshot.found &&
          snapshot.visible &&
          snapshot.role === "dialog" &&
          snapshot.ariaModal === "true" &&
          snapshot.labelledBy !== null &&
          snapshot.labelText === confirmTitle &&
          snapshot.cancelVisible &&
          snapshot.confirmButtonVisible,
        JSON.stringify({ snapshot, confirmTitle }),
      );
      checker.check(
        `${label}: confirm dialog stacks above Card modal and receives focus`,
        snapshot.focusInside &&
          snapshot.topmostAtCenter &&
          snapshot.modalVisible &&
          snapshot.modalInert,
        JSON.stringify(snapshot),
      );
      checker.check(
        `${label}: confirm dialog marks background inert and leaves announcer alone`,
        snapshot.headerInert &&
          snapshot.modalInert &&
          !snapshot.confirmInert &&
          !snapshot.announcerInert,
        JSON.stringify({
          headerInert: snapshot.headerInert,
          modalInert: snapshot.modalInert,
          confirmInert: snapshot.confirmInert,
          announcerInert: snapshot.announcerInert,
        }),
      );
      if (axeReady) {
        await runAxeScan(context, page, checker, `${label} confirm`);
      }

      let trapOk = true;
      for (let index = 0; index < 4; index += 1) {
        await page.keyboard.press("Tab");
        if (!(await isFocusInsideConfirm(page))) {
          trapOk = false;
        }
      }
      for (let index = 0; index < 2; index += 1) {
        await page.keyboard.press("Shift+Tab");
        if (!(await isFocusInsideConfirm(page))) {
          trapOk = false;
        }
      }
      checker.check(
        `${label}: confirm dialog traps Tab and Shift+Tab inside`,
        trapOk,
      );

      await page.keyboard.press("Escape");
      const escapedConfirm = await waitForCondition(page, async () => {
        if ((await page.locator(CONFIRM_DIALOG_SELECTOR).count()) !== 0) {
          return null;
        }
        const modal = await readCardModal(page);
        if (
          !modal.visible ||
          modal.modalInert ||
          !modal.stageInert ||
          modal.announcerInert
        ) {
          return null;
        }
        if (!(await isFocusMatching(page, CARD_WITHDRAW_SELECTOR))) {
          return null;
        }
        return modal;
      });
      checker.check(
        `${label}: Escape closes only confirm and restores focus to Withdraw trigger`,
        escapedConfirm !== null,
        JSON.stringify(escapedConfirm),
      );

      await page.locator(CARD_WITHDRAW_SELECTOR).first().click();
      const reopenedConfirm = await waitForConfirmOpen(page);
      checker.check(
        `${label}: Withdraw reopens confirm dialog with focus inside`,
        reopenedConfirm !== null,
        JSON.stringify(reopenedConfirm),
      );
      if (reopenedConfirm !== null) {
        const backdropPoint = await findConfirmBackdropPoint(page);
        checker.check(
          `${label}: confirm backdrop click target is available`,
          backdropPoint !== null,
          JSON.stringify(backdropPoint),
        );
        if (backdropPoint !== null) {
          await page.mouse.click(backdropPoint.x, backdropPoint.y);
          const backdropClosed = await waitForCondition(page, async () => {
            if ((await page.locator(CONFIRM_DIALOG_SELECTOR).count()) !== 0) {
              return null;
            }
            const modal = await readCardModal(page);
            if (!modal.visible || modal.modalInert) {
              return null;
            }
            if (!(await isFocusMatching(page, CARD_WITHDRAW_SELECTOR))) {
              return null;
            }
            return modal;
          });
          checker.check(
            `${label}: backdrop click closes only confirm and restores focus to Withdraw trigger`,
            backdropClosed !== null,
            JSON.stringify(backdropClosed),
          );
        }
      }

      await page.locator(CARD_WITHDRAW_SELECTOR).first().click();
      const confirmForSubmit = await waitForConfirmOpen(page);
      if (
        !checker.check(
          `${label}: confirm reopens for withdrawal submission`,
          confirmForSubmit !== null,
          JSON.stringify(confirmForSubmit),
        )
      ) {
        return;
      }
      const commandsBefore = (await handle.getCommandRequests()).length;
      await page
        .locator(`[data-withdraw-confirm]`)
        .first()
        .click();
      const withdrawRequests = await waitForCommandsSince(
        page,
        handle,
        commandsBefore,
        "withdraw_card",
      );
      checker.check(
        `${label}: confirming withdrawal dispatches withdraw_card once`,
        withdrawRequests !== null &&
          withdrawRequests.length > 0 &&
          withdrawRequests[0]?.command.content?.cardId === LONG_CARD_ID,
        JSON.stringify(withdrawRequests),
      );
      const withdrawnAnnouncement = await waitForAnnouncement(
        page,
        formatMessage("a11y.announce.cardWithdrawn", {
          title: LONG_CARD_TITLE,
        }),
      );
      checker.check(
        `${label}: withdrawal announces the Card title`,
        withdrawnAnnouncement !== null,
        JSON.stringify(withdrawnAnnouncement),
      );
      await page.waitForTimeout(SETTLE_MS);
      const finalWithdraws = await readCommandsSince(
        handle,
        commandsBefore,
        "withdraw_card",
      );
      checker.check(
        `${label}: confirming withdrawal sends no duplicate withdraw_card command`,
        finalWithdraws.length === 1 &&
          finalWithdraws[0]?.command.content?.cardId === LONG_CARD_ID,
        JSON.stringify(finalWithdraws),
      );
      const confirmAfterSubmit = await page
        .locator(CONFIRM_DIALOG_SELECTOR)
        .count();
      checker.check(
        `${label}: confirm dialog closes after withdrawal submission`,
        confirmAfterSubmit === 0,
        JSON.stringify({ confirmAfterSubmit }),
      );
    },
  );
}

async function runArtifactViewerChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "expanded-card-decision artifact-viewer";
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(STANDARD_VIEWPORT),
    async ({ page }) => {
      if (
        !checker.check(
          `${label}: Cards rail ready`,
          await waitForRailReady(page, [
            DECISION_READ_CARD_ID,
            LONG_CARD_ID,
            NOTE_UNREAD_CARD_ID,
            NOTE_READ_CARD_ID,
          ]),
        )
      ) {
        return;
      }
      const opened = await openCardViaRow(page, LONG_CARD_ID, LONG_CARD_TITLE);
      if (
        !checker.check(
          `${label}: row click opens Card modal`,
          opened !== null &&
            (await waitForCardDetailSettled(page, LONG_CARD_ID)),
        )
      ) {
        return;
      }

      const trigger = page.locator(ARTIFACT_TRIGGER_SELECTOR).first();
      await trigger.focus();
      await trigger.click();
      const viewerOpen = await waitForArtifactViewerOpen(page);
      if (
        !checker.check(
          `${label}: artifact button opens a nested viewer dialog`,
          viewerOpen !== null,
          JSON.stringify(viewerOpen),
        )
      ) {
        return;
      }
      const viewer = viewerOpen ?? (await readArtifactViewerSnapshot(page));
      checker.check(
        `${label}: artifact viewer has dialog semantics and artifact identity`,
        viewer.found &&
          viewer.visible &&
          viewer.role === "dialog" &&
          viewer.ariaModal === "true" &&
          viewer.ariaLabel === getMessage("cards.file.viewerTitle") &&
          viewer.artifactId === LONG_ARTIFACT_ID &&
          viewer.closeFound &&
          viewer.closeVisible &&
          viewer.closeLabel === getMessage("cards.file.close"),
        JSON.stringify(viewer),
      );
      checker.check(
        `${label}: artifact viewer stacks above Card modal with background inert`,
        viewer.focusInside &&
          viewer.topmostAtCenter &&
          viewer.modalVisible &&
          viewer.modalInert &&
          viewer.headerInert &&
          !viewer.viewerInert &&
          !viewer.announcerInert,
        JSON.stringify({
          focusInside: viewer.focusInside,
          topmostAtCenter: viewer.topmostAtCenter,
          modalVisible: viewer.modalVisible,
          modalInert: viewer.modalInert,
          headerInert: viewer.headerInert,
          viewerInert: viewer.viewerInert,
          announcerInert: viewer.announcerInert,
        }),
      );
      const fileErrorCopy = getMessage("cards.file.error");
      checker.check(
        `${label}: unavailable artifact shows catalog error copy`,
        await waitForArtifactErrorCopy(page, fileErrorCopy),
        JSON.stringify({ fileErrorCopy }),
      );

      await page.keyboard.press("Escape");
      const viewerClosed = await waitForCondition(page, async () => {
        if ((await page.locator(ARTIFACT_VIEWER_SELECTOR).count()) !== 0) {
          return null;
        }
        const modal = await readCardModal(page);
        if (
          !modal.visible ||
          modal.modalInert ||
          !modal.stageInert ||
          modal.announcerInert
        ) {
          return null;
        }
        if (!(await isFocusMatching(page, ARTIFACT_TRIGGER_SELECTOR))) {
          return null;
        }
        return modal;
      });
      checker.check(
        `${label}: Escape closes only artifact viewer and restores trigger focus`,
        viewerClosed !== null,
        JSON.stringify(viewerClosed),
      );

      await page.locator(ARTIFACT_TRIGGER_SELECTOR).first().click();
      const reopenedViewer = await waitForArtifactViewerOpen(page);
      if (
        !checker.check(
          `${label}: artifact viewer reopens for close control`,
          reopenedViewer !== null,
          JSON.stringify(reopenedViewer),
        )
      ) {
        return;
      }
      await page
        .locator(`${ARTIFACT_VIEWER_SELECTOR} [data-artifact-close]`)
        .first()
        .click();
      const closeControlClosed = await waitForCondition(page, async () => {
        if ((await page.locator(ARTIFACT_VIEWER_SELECTOR).count()) !== 0) {
          return null;
        }
        const modal = await readCardModal(page);
        if (!modal.visible || modal.modalInert) {
          return null;
        }
        if (!(await isFocusMatching(page, ARTIFACT_TRIGGER_SELECTOR))) {
          return null;
        }
        return modal;
      });
      checker.check(
        `${label}: artifact Close control closes only viewer and restores trigger focus`,
        closeControlClosed !== null,
        JSON.stringify(closeControlClosed),
      );
    },
  );
}

async function runFindChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "expanded-card-decision card-find";
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(STANDARD_VIEWPORT),
    async ({ page }) => {
      if (
        !checker.check(
          `${label}: Cards rail ready`,
          await waitForRailReady(page, [
            DECISION_READ_CARD_ID,
            LONG_CARD_ID,
            NOTE_UNREAD_CARD_ID,
            NOTE_READ_CARD_ID,
          ]),
        )
      ) {
        return;
      }
      await page.locator(CARD_FIND_OPEN_SELECTOR).first().click();
      const inputVisible = await waitForCondition(page, async () =>
        await page.locator(CARD_FIND_INPUT_SELECTOR).first().isVisible(),
      );
      checker.check(
        `${label}: Find opens the rail filter input`,
        inputVisible === true,
      );
      const input = page.locator(CARD_FIND_INPUT_SELECTOR).first();
      await input.fill("DeepSeek");

      const oneOfOne = formatMessage("cards.find.count", {
        current: 1,
        total: 1,
      });
      const filtered = await waitForCondition(page, async () => {
        const countText = await page
          .locator("[data-find-count]")
          .first()
          .innerText()
          .then((text) => text.trim())
          .catch(() => "");
        if (countText !== oneOfOne) {
          return null;
        }
        const rows = await readRailRows(page);
        const current = await page
          .locator("[data-card-row] [data-find-current], [data-card-row][data-find-current]")
          .count();
        if (rows.length !== 1 || rows[0]?.id !== LONG_CARD_ID) {
          return null;
        }
        if (current !== 1) {
          return null;
        }
        return { rows, countText, current };
      });
      checker.check(
        `${label}: Find filters rail rows to matching Card and marks it current`,
        filtered !== null,
        JSON.stringify(filtered),
      );
      const markShape = await page.evaluate(() => {
        const marks = Array.from(
          document.querySelectorAll("[data-find-current]"),
        );
        const row = marks[0];
        return {
          markCount: marks.length,
          markIsRailRow:
            row instanceof HTMLElement &&
            row.matches("button[data-card-row]") &&
            row.getAttribute("data-card-id") ===
              "0190d8f0-0000-7000-8000-000000000901",
          inModalMarks: document.querySelectorAll(
            '[data-detail-modal] [data-find-current], [data-detail-modal] .card-find-match, [data-detail-modal] [data-find-mark]',
          ).length,
          inCardBodyMarks: document.querySelectorAll(
            '[data-card-body] [data-find-current], [data-card-body] .card-find-match, [data-card-body] [data-find-mark], .card-find-match',
          ).length,
        };
      });
      checker.check(
        `${label}: Find current marker is the rail row and no in-card marks exist`,
        markShape.markCount === 1 &&
          markShape.markIsRailRow &&
          markShape.inModalMarks === 0 &&
          markShape.inCardBodyMarks === 0,
        JSON.stringify(markShape),
      );

      if (filtered !== null) {
        await page
          .locator(`button[data-card-row][data-card-id="${LONG_CARD_ID}"]`)
          .first()
          .click();
        const modalOpen = await waitForCardModalReady(
          page,
          LONG_CARD_ID,
          LONG_CARD_TITLE,
        );
        if (
          checker.check(
            `${label}: filtered rail row opens the matching Card modal`,
            modalOpen !== null,
          )
        ) {
          await waitForCardDetailSettled(page, LONG_CARD_ID);
          const hostMarks = await page.evaluate(
            () =>
              document.querySelectorAll(
                '[data-detail-modal="card"] [data-find-current], [data-detail-modal="card"] .card-find-match, [data-detail-modal="card"] [data-find-mark]',
              ).length,
          );
          const frameMarks = await readFrameFindMarks(page, LONG_CARD_ID);
          checker.check(
            `${label}: Card modal and body frame contain no in-card find marks`,
            hostMarks === 0 && frameMarks === 0,
            JSON.stringify({ hostMarks, frameMarks }),
          );
          await page.keyboard.press("Escape");
          const modalClosed = await waitForCardModalClosed(page);
          checker.check(
            `${label}: Escape closes modal and returns focus to filtered row`,
            modalClosed && (await waitForRowFocused(page, LONG_CARD_ID)),
          );
        }
      }

      const fourOfFour = formatMessage("cards.find.count", {
        current: 1,
        total: 4,
      });
      await input.fill("Open");
      const multiple = await waitForCondition(page, async () => {
        const countText = await page
          .locator("[data-find-count]")
          .first()
          .innerText()
          .then((text) => text.trim())
          .catch(() => "");
        if (countText !== fourOfFour) {
          return null;
        }
        const rows = await readRailRows(page);
        if (rows.length !== 4) {
          return null;
        }
        const current = await page
          .evaluate(() => {
            const mark = document.querySelector(
              'button[data-card-row][data-find-current]',
            );
            return mark?.getAttribute("data-card-id") ?? null;
          });
        if (current !== DECISION_READ_CARD_ID) {
          return null;
        }
        return { countText, current };
      });
      checker.check(
        `${label}: Find query matching all open statuses reports 1 of 4`,
        multiple !== null,
        JSON.stringify(multiple),
      );

      await page.locator(CARD_FIND_NEXT_SELECTOR).first().click();
      const steppedForward = await waitForCondition(page, async () => {
        const countText = await page
          .locator("[data-find-count]")
          .first()
          .innerText()
          .then((text) => text.trim())
          .catch(() => "");
        if (
          countText !==
          formatMessage("cards.find.count", { current: 2, total: 4 })
        ) {
          return null;
        }
        const current = await page.evaluate(
          () =>
            document
              .querySelector('button[data-card-row][data-find-current]')
              ?.getAttribute("data-card-id") ?? null,
        );
        return current === LONG_CARD_ID ? { countText, current } : null;
      });
      checker.check(
        `${label}: Find next steps the current row forward`,
        steppedForward !== null,
        JSON.stringify(steppedForward),
      );

      await page.locator(CARD_FIND_PREV_SELECTOR).first().click();
      const steppedBack = await waitForCondition(page, async () => {
        const countText = await page
          .locator("[data-find-count]")
          .first()
          .innerText()
          .then((text) => text.trim())
          .catch(() => "");
        if (countText !== fourOfFour) {
          return null;
        }
        const current = await page.evaluate(
          () =>
            document
              .querySelector('button[data-card-row][data-find-current]')
              ?.getAttribute("data-card-id") ?? null,
        );
        return current === DECISION_READ_CARD_ID
          ? { countText, current }
          : null;
      });
      checker.check(
        `${label}: Find previous steps the current row back`,
        steppedBack !== null,
        JSON.stringify(steppedBack),
      );

      await input.fill("zzzzzz");
      const noMatches = await waitForCondition(page, async () => {
        const countText = await page
          .locator("[data-find-count]")
          .first()
          .innerText()
          .then((text) => text.trim())
          .catch(() => "");
        if (countText !== getMessage("cards.find.none")) {
          return null;
        }
        const rows = await readRailRows(page);
        const marks = await page.locator("[data-find-current]").count();
        const prevDisabled = await page
          .locator(CARD_FIND_PREV_SELECTOR)
          .first()
          .isDisabled();
        const nextDisabled = await page
          .locator(CARD_FIND_NEXT_SELECTOR)
          .first()
          .isDisabled();
        if (
          rows.length !== 0 ||
          marks !== 0 ||
          !prevDisabled ||
          !nextDisabled
        ) {
          return null;
        }
        return { countText, prevDisabled, nextDisabled };
      });
      checker.check(
        `${label}: Find with no matches removes rows and disables stepping`,
        noMatches !== null,
        JSON.stringify(noMatches),
      );

      await input.fill("");
      const emptyQuery = await waitForCondition(page, async () => {
        const countText = await page
          .locator("[data-find-count]")
          .first()
          .innerText()
          .then((text) => text.trim())
          .catch(() => "");
        if (
          countText !==
          formatMessage("cards.find.count", { current: 0, total: 0 })
        ) {
          return null;
        }
        const rows = await readRailRows(page);
        const marks = await page.locator("[data-find-current]").count();
        if (rows.length !== 4 || marks !== 0) {
          return null;
        }
        return { countText, rowCount: rows.length };
      });
      checker.check(
        `${label}: empty Find query restores all rail rows with no current marker`,
        emptyQuery !== null,
        JSON.stringify(emptyQuery),
      );

      await input.fill("DeepSeek");
      await waitForCondition(page, async () => {
        const rows = await readRailRows(page);
        const countText = await page
          .locator("[data-find-count]")
          .first()
          .innerText()
          .then((text) => text.trim())
          .catch(() => "");
        return rows.length === 1 && countText === oneOfOne ? true : null;
      });
      await page.locator(CARD_FIND_CLOSE_SELECTOR).first().click();
      const closedFind = await waitForCondition(page, async () => {
        if ((await page.locator("[data-card-find]").count()) !== 0) {
          return null;
        }
        const rows = await readRailRows(page);
        if (rows.length !== 4) {
          return null;
        }
        const marks = await page.locator("[data-find-current]").count();
        if (marks !== 0) {
          return null;
        }
        return (await isFocusMatching(page, CARD_FIND_OPEN_SELECTOR))
          ? true
          : null;
      });
      checker.check(
        `${label}: closing Find restores rail list and returns focus to trigger`,
        closedFind === true,
      );

      await page.locator(CARD_FIND_OPEN_SELECTOR).first().click();
      const reopenedFind = await waitForCondition(page, async () => {
        const visible = await page
          .locator(CARD_FIND_INPUT_SELECTOR)
          .first()
          .isVisible()
          .catch(() => false);
        if (!visible) {
          return null;
        }
        const countText = await page
          .locator("[data-find-count]")
          .first()
          .innerText()
          .then((text) => text.trim())
          .catch(() => "");
        return countText === oneOfOne ? true : null;
      });
      checker.check(
        `${label}: reopening Find restores the filtered query state`,
        reopenedFind === true,
      );
      await page.keyboard.press("Escape");
      const escapeClosedFind = await waitForCondition(page, async () => {
        if ((await page.locator("[data-card-find]").count()) !== 0) {
          return null;
        }
        const rows = await readRailRows(page);
        const marks = await page.locator("[data-find-current]").count();
        if (rows.length !== 4 || marks !== 0) {
          return null;
        }
        return (await isFocusMatching(page, CARD_FIND_OPEN_SELECTOR))
          ? true
          : null;
      });
      checker.check(
        `${label}: Escape closes Find, restores list, and returns focus to trigger`,
        escapeClosedFind === true,
      );
    },
  );
}

async function runBracketChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "expanded-card-decision brackets";
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(STANDARD_VIEWPORT),
    async ({ page }) => {
      if (
        !checker.check(
          `${label}: Cards rail ready`,
          await waitForRailReady(page, [
            DECISION_READ_CARD_ID,
            LONG_CARD_ID,
            NOTE_UNREAD_CARD_ID,
            NOTE_READ_CARD_ID,
          ]),
        )
      ) {
        return;
      }
      await page.keyboard.press("]");
      const openedFirst = await waitForCardModalReady(
        page,
        DECISION_READ_CARD_ID,
        DECISION_READ_TITLE,
      );
      checker.check(
        `${label}: "]" opens the first open Card modal when none is open`,
        openedFirst !== null &&
          (await waitForRowCurrent(page, DECISION_READ_CARD_ID, true)),
        JSON.stringify(openedFirst),
      );
      if (openedFirst === null) {
        return;
      }

      await page.keyboard.press("]");
      const steppedNext = await waitForCardModalReady(
        page,
        LONG_CARD_ID,
        LONG_CARD_TITLE,
      );
      checker.check(
        `${label}: "]" steps to the next open Card modal`,
        steppedNext !== null &&
          (await waitForRowCurrent(page, LONG_CARD_ID, true)) &&
          (await waitForRowCurrent(page, DECISION_READ_CARD_ID, false)),
        JSON.stringify(steppedNext),
      );

      await page.keyboard.press("[");
      const steppedPrevious = await waitForCardModalReady(
        page,
        DECISION_READ_CARD_ID,
        DECISION_READ_TITLE,
      );
      checker.check(
        `${label}: "[" steps back to the previous open Card modal`,
        steppedPrevious !== null &&
          (await waitForRowCurrent(page, DECISION_READ_CARD_ID, true)) &&
          (await waitForRowCurrent(page, LONG_CARD_ID, false)),
        JSON.stringify(steppedPrevious),
      );

      await page.keyboard.press("Escape");
      const closed = await waitForCardModalClosed(page);
      checker.check(
        `${label}: Escape closes the modal and returns focus to the current row`,
        closed &&
          (await waitForRowFocused(page, DECISION_READ_CARD_ID)) &&
          (await waitForRowCurrent(page, DECISION_READ_CARD_ID, false)),
      );
      if (!closed) {
        return;
      }

      await page.keyboard.press("[");
      const openedLast = await waitForCardModalReady(
        page,
        NOTE_READ_CARD_ID,
        NOTE_READ_TITLE,
      );
      checker.check(
        `${label}: "[" opens the last open Card modal when none is open`,
        openedLast !== null &&
          (await waitForRowCurrent(page, NOTE_READ_CARD_ID, true)),
        JSON.stringify(openedLast),
      );
      await page.keyboard.press("Escape");
      const closedLast = await waitForCardModalClosed(page);
      checker.check(
        `${label}: closing last Card modal returns focus to its rail row`,
        closedLast &&
          (await waitForRowFocused(page, NOTE_READ_CARD_ID)) &&
          (await waitForRowCurrent(page, NOTE_READ_CARD_ID, false)),
      );
    },
  );
}

async function runHistoryChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "expanded-card-decision history";
  const openIds = [
    DECISION_READ_CARD_ID,
    LONG_CARD_ID,
    NOTE_UNREAD_CARD_ID,
    NOTE_READ_CARD_ID,
  ] as const;
  const historyOrder = [
    HISTORY_WITHDRAWN_CARD_ID,
    HISTORY_ANSWERED_CARD_ID,
  ] as const;
  await withApp(
    context,
    checker,
    label,
    buildSeedOptions(STANDARD_VIEWPORT, false, true),
    async ({ page }) => {
      if (
        !checker.check(
          `${label}: Seed opens with the four seeded open Cards only`,
          await waitForRailReady(page, openIds),
        )
      ) {
        return;
      }

      const toggle = page.locator("[data-history-toggle]").first();
      const toggleBefore = await waitForCondition(page, async () => {
        const pressed = await toggle.getAttribute("aria-pressed");
        const text = (await toggle.innerText()).trim();
        return pressed === "false" && text === getMessage("cards.history.show")
          ? { pressed, text }
          : null;
      });
      checker.check(
        `${label}: Show History toggle starts unpressed with catalog label`,
        toggleBefore !== null,
        JSON.stringify(toggleBefore),
      );

      await toggle.click();
      const historyReady = await waitForRailReady(page, historyOrder);
      checker.check(
        `${label}: Show History swaps the rail to the history rows`,
        historyReady,
      );
      if (!historyReady) {
        return;
      }

      const toggleAfter = await waitForCondition(page, async () => {
        const pressed = await toggle.getAttribute("aria-pressed");
        const text = (await toggle.innerText()).trim();
        return pressed === "true" && text === getMessage("cards.history.hide")
          ? { pressed, text }
          : null;
      });
      checker.check(
        `${label}: history toggle is pressed with the Hide History label`,
        toggleAfter !== null,
        JSON.stringify(toggleAfter),
      );

      const historyRows = await readRailRows(page);
      const withdrawnRow = historyRows.find(
        (row) => row.id === HISTORY_WITHDRAWN_CARD_ID,
      );
      const answeredRow = historyRows.find(
        (row) => row.id === HISTORY_ANSWERED_CARD_ID,
      );
      checker.check(
        `${label}: history rows render most recently closed first`,
        historyRows.length === 2 &&
          historyRows[0]?.id === HISTORY_WITHDRAWN_CARD_ID &&
          historyRows[1]?.id === HISTORY_ANSWERED_CARD_ID &&
          historyRows[0]?.title === HISTORY_WITHDRAWN_TITLE &&
          historyRows[1]?.title === HISTORY_ANSWERED_TITLE,
        JSON.stringify(
          historyRows.map((row) => ({ id: row.id, title: row.title })),
        ),
      );
      checker.check(
        `${label}: history rows show Answered/Withdrawn labels without unread markers`,
        withdrawnRow !== undefined &&
          answeredRow !== undefined &&
          withdrawnRow.statusKind === "withdrawn" &&
          withdrawnRow.statusLabel ===
            getMessage("cards.status.withdrawn") &&
          answeredRow.statusKind === "answered" &&
          answeredRow.statusLabel === getMessage("cards.status.answered") &&
          historyRows.every(
            (row) =>
              !row.unread && !row.unreadDot && row.statusKind !== "unread",
          ),
        JSON.stringify(
          historyRows.map((row) => ({
            id: row.id,
            statusKind: row.statusKind,
            statusLabel: row.statusLabel,
            unread: row.unread,
            unreadDot: row.unreadDot,
          })),
        ),
      );

      const historyDom = await page.evaluate((openCardIds: string[]) => {
        const rows = Array.from(
          document.querySelectorAll<HTMLButtonElement>(
            "button[data-card-row][data-card-id]",
          ),
        );
        return {
          rowCount: rows.length,
          historyMarked: rows.filter(
            (row) => row.getAttribute("data-card-history") === "true",
          ).length,
          unreadAttrCount: rows.filter(
            (row) =>
              row.hasAttribute("data-rail-unread") ||
              row.getAttribute("data-rail-unread") === "true",
          ).length,
          unreadDotCount: document.querySelectorAll(".rail-row-unread-dot")
            .length,
          unreadStatusCount: document.querySelectorAll(
            '[data-rail-status="unread"]',
          ).length,
          openRowsVisible: rows.filter((row) =>
            openCardIds.includes(row.getAttribute("data-card-id") ?? ""),
          ).length,
        };
      }, [...openIds]);
      checker.check(
        `${label}: history mode hides open rows and renders no unread markers`,
        historyDom.rowCount === 2 &&
          historyDom.historyMarked === 2 &&
          historyDom.unreadAttrCount === 0 &&
          historyDom.unreadDotCount === 0 &&
          historyDom.unreadStatusCount === 0 &&
          historyDom.openRowsVisible === 0,
        JSON.stringify(historyDom),
      );

      await page.keyboard.press("]");
      const openedFirst = await waitForCardModalReady(
        page,
        HISTORY_WITHDRAWN_CARD_ID,
        HISTORY_WITHDRAWN_TITLE,
        false,
      );
      const firstRowCurrent = await waitForRowCurrent(
        page,
        HISTORY_WITHDRAWN_CARD_ID,
        true,
      );
      const firstModalDom = await page.evaluate(() => {
        const host = document.querySelector(
          '[data-detail-modal="card"] .card-host[data-card-id]',
        );
        return {
          hostId: host?.getAttribute("data-card-id") ?? null,
          history: host?.getAttribute("data-card-history") ?? null,
          pagerCount: document.querySelectorAll("[data-card-pager]").length,
        };
      });
      checker.check(
        `${label}: "]" opens the first history Card modal and marks its row current`,
        openedFirst !== null &&
          openedFirst.hostId === HISTORY_WITHDRAWN_CARD_ID &&
          openedFirst.titleText === HISTORY_WITHDRAWN_TITLE &&
          openedFirst.footerFound === false &&
          firstRowCurrent &&
          firstModalDom.hostId === HISTORY_WITHDRAWN_CARD_ID &&
          firstModalDom.history === "true" &&
          firstModalDom.pagerCount === 0,
        JSON.stringify({ openedFirst, firstModalDom, firstRowCurrent }),
      );
      if (openedFirst === null) {
        return;
      }

      await page.keyboard.press("]");
      const steppedNext = await waitForCardModalReady(
        page,
        HISTORY_ANSWERED_CARD_ID,
        HISTORY_ANSWERED_TITLE,
        false,
      );
      const nextRowCurrent = await waitForRowCurrent(
        page,
        HISTORY_ANSWERED_CARD_ID,
        true,
      );
      const previousRowCleared = await waitForRowCurrent(
        page,
        HISTORY_WITHDRAWN_CARD_ID,
        false,
      );
      checker.check(
        `${label}: "]" steps to the next history Card modal, not an open Card`,
        steppedNext !== null &&
          steppedNext.hostId === HISTORY_ANSWERED_CARD_ID &&
          steppedNext.titleText === HISTORY_ANSWERED_TITLE &&
          nextRowCurrent &&
          previousRowCleared,
        JSON.stringify({ steppedNext, nextRowCurrent, previousRowCleared }),
      );

      await page.keyboard.press("[");
      const steppedPrevious = await waitForCardModalReady(
        page,
        HISTORY_WITHDRAWN_CARD_ID,
        HISTORY_WITHDRAWN_TITLE,
        false,
      );
      const previousRowCurrent = await waitForRowCurrent(
        page,
        HISTORY_WITHDRAWN_CARD_ID,
        true,
      );
      const nextRowCleared = await waitForRowCurrent(
        page,
        HISTORY_ANSWERED_CARD_ID,
        false,
      );
      checker.check(
        `${label}: "[" steps back to the previous history Card modal`,
        steppedPrevious !== null &&
          steppedPrevious.hostId === HISTORY_WITHDRAWN_CARD_ID &&
          previousRowCurrent &&
          nextRowCleared,
        JSON.stringify({
          steppedPrevious,
          previousRowCurrent,
          nextRowCleared,
        }),
      );

      await page.keyboard.press("Escape");
      const closed = await waitForCardModalClosed(page);
      const focused = closed
        ? await waitForRowFocused(page, HISTORY_WITHDRAWN_CARD_ID)
        : false;
      const currentCleared = closed
        ? await waitForRowCurrent(page, HISTORY_WITHDRAWN_CARD_ID, false)
        : false;
      checker.check(
        `${label}: Escape closes the history modal and returns focus to the current history row`,
        closed && focused && currentCleared,
      );
      if (!closed) {
        return;
      }

      await page.locator(CARD_FIND_OPEN_SELECTOR).first().click();
      const inputVisible = await waitForCondition(page, async () =>
        await page.locator(CARD_FIND_INPUT_SELECTOR).first().isVisible(),
      );
      checker.check(
        `${label}: Find opens while history mode is active`,
        inputVisible === true,
      );
      const input = page.locator(CARD_FIND_INPUT_SELECTOR).first();
      await input.fill("staging");
      const oneOfOne = formatMessage("cards.find.count", {
        current: 1,
        total: 1,
      });
      const filtered = await waitForCondition(page, async () => {
        const countText = await page
          .locator("[data-find-count]")
          .first()
          .innerText()
          .then((text) => text.trim())
          .catch(() => "");
        if (countText !== oneOfOne) {
          return null;
        }
        const rows = await readRailRows(page);
        if (rows.length !== 1 || rows[0]?.id !== HISTORY_ANSWERED_CARD_ID) {
          return null;
        }
        const markShape = await page.evaluate(() => {
          const marks = Array.from(
            document.querySelectorAll("[data-find-current]"),
          );
          const mark = marks[0];
          return {
            markCount: marks.length,
            markId: mark?.getAttribute("data-card-id") ?? null,
            markIsRow:
              mark instanceof HTMLElement &&
              mark.matches("button[data-card-row]"),
            pagerCount: document.querySelectorAll("[data-card-pager]").length,
            inCardMarks: document.querySelectorAll(
              '[data-card-body] [data-find-current], [data-card-body] .card-find-match, [data-card-body] [data-find-mark], .card-find-match',
            ).length,
          };
        });
        if (
          markShape.markCount !== 1 ||
          markShape.markId !== HISTORY_ANSWERED_CARD_ID ||
          !markShape.markIsRow ||
          markShape.pagerCount !== 0 ||
          markShape.inCardMarks !== 0
        ) {
          return null;
        }
        return { countText, rowIds: rows.map((row) => row.id), markShape };
      });
      checker.check(
        `${label}: history-mode Find filters to the matching history row and marks it current`,
        filtered !== null,
        JSON.stringify(filtered),
      );

      await page.locator(CARD_FIND_CLOSE_SELECTOR).first().click();
      const closedFind = await waitForCondition(page, async () => {
        if ((await page.locator("[data-card-find]").count()) !== 0) {
          return null;
        }
        const pressed = await page
          .locator("[data-history-toggle]")
          .first()
          .getAttribute("aria-pressed");
        if (pressed !== "true") {
          return null;
        }
        const rows = await readRailRows(page);
        if (
          rows.length !== 2 ||
          rows[0]?.id !== HISTORY_WITHDRAWN_CARD_ID ||
          rows[1]?.id !== HISTORY_ANSWERED_CARD_ID
        ) {
          return null;
        }
        const marks = await page.locator("[data-find-current]").count();
        if (marks !== 0) {
          return null;
        }
        return (await isFocusMatching(page, CARD_FIND_OPEN_SELECTOR))
          ? true
          : null;
      });
      checker.check(
        `${label}: closing history-mode Find restores the full history list and returns focus to trigger`,
        closedFind === true,
      );
    },
  );
}

export const expandedCardDecisionSuite: BrowserSuite = {
  name: "expanded-card-decision",
  async run(context: BrowserSuiteContext): Promise<SuiteReport> {
    const checker = createChecker("expanded-card-decision");

    for (const viewport of DESKTOP_VIEWPORTS) {
      await runDesktopViewportChecks(context, checker, viewport);
    }
    await runDismissalChecks(context, checker);
    await runActionDispatchChecks(context, checker);
    await runStaleRevisionChecks(context, checker);
    await runDetailErrorChecks(context, checker);
    await runWithdrawModalChecks(context, checker);
    await runArtifactViewerChecks(context, checker);
    await runFindChecks(context, checker);
    await runBracketChecks(context, checker);
    await runHistoryChecks(context, checker);

    return checker.report;
  },
};
