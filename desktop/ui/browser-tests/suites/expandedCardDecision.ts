import { createHash } from "node:crypto";
import type { Frame, Page } from "playwright";

import { getMessage } from "../../src/generated/messages";
import { createChecker } from "../lib/checks";
import { SEED_IDS } from "../lib/seed";
import type {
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

interface FooterControlState {
  found: boolean;
  visible: boolean;
  disabled: boolean;
  label: string;
  effect: string | null;
}

interface ExpandedFooterControls {
  retry: FooterControlState;
  wait: FooterControlState;
  withdraw: FooterControlState;
}

interface ExpandedFooterGeometry {
  panelFound: boolean;
  panelVisible: boolean;
  role: string | null;
  ariaModal: string | null;
  closeFound: boolean;
  closeVisible: boolean;
  footerFound: boolean;
  footerVisible: boolean;
  footerInsidePanelDom: boolean;
  footerAfterBody: boolean;
  footerInsidePanelRect: boolean;
  footerInsideViewport: boolean;
  footerRect: RectSnapshot | null;
  panelRect: RectSnapshot | null;
  viewport: { width: number; height: number };
}

interface ExpandedDialogState {
  found: boolean;
  visible: boolean;
  role: string | null;
  ariaModal: string | null;
  inert: boolean;
  focusInside: boolean;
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
  expandedInert: boolean;
  expandedVisible: boolean;
  topmostAtCenter: boolean;
  cancelVisible: boolean;
  confirmButtonVisible: boolean;
}

interface DrawerState {
  contentRailOpen: string | null;
  found: boolean;
  visible: boolean;
  role: string | null;
  ariaModal: string | null;
  inert: boolean;
  focusInside: boolean;
}

interface FrameScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  paragraphs: number;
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

const NARROW_VIEWPORT: ViewportSize = { width: 1024, height: 768 };

const LONG_CARD_ID = "0190d8f0-0000-7000-8000-000000000901";
const LONG_CARD_REVISION_ID = "0190d8f0-0000-7000-8000-000000000902";
const STALE_REVISION_ID = "0190d8f0-0000-7000-8000-000000000903";
const LONG_CARD_TITLE = "Could not reach DeepSeek";
const LONG_CARD_CREATED_AT = "2026-12-16T17:30:00.000Z";
const STALE_EVENT_CREATED_AT = "2026-12-16T17:31:00.000Z";
const STALE_EVENT_SEQ = SEED_IDS.seq + 1;
const LONG_CARD_PARAGRAPH_COUNT = 48;

const ACTION_RETRY_ID = "action_retry";
const ACTION_RETRY_LABEL = "Try again";
const ACTION_WAIT_ID = "action_wait";
const ACTION_WAIT_LABEL = "Keep waiting";

const EXPANDED_PANEL_SELECTOR = "[data-expanded-body]";
const EXPANDED_FOOTER_SELECTOR = "[data-expanded-footer]";
const EXPANDED_WITHDRAW_SELECTOR = `${EXPANDED_FOOTER_SELECTOR} [data-card-withdraw]`;
const EXPANDED_RETRY_SELECTOR = `${EXPANDED_FOOTER_SELECTOR} [data-card-action="${ACTION_RETRY_ID}"]`;
const CONFIRM_DIALOG_SELECTOR = "[data-withdraw-confirm-dialog]";
const EXPAND_TRIGGER_SELECTOR = "[data-card-expand]";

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

const LONG_CARD_DETAIL = {
  ...LONG_CARD_SNAPSHOT,
  evidence: null,
};

const LONG_CARD_REVISION_BODY = Array.from(
  { length: LONG_CARD_PARAGRAPH_COUNT },
  (_, index) =>
    `<p>Decision paragraph ${index + 1}: the turn has not reached the provider yet, so the decision remains open while the host keeps waiting.</p>`,
).join("");

const LONG_CARD_REVISION_SHA256 = createHash("sha256")
  .update(LONG_CARD_REVISION_BODY, "utf8")
  .digest("hex");

const LONG_CARD_REVISION = {
  body: LONG_CARD_REVISION_BODY,
  cardId: LONG_CARD_ID,
  createdAt: LONG_CARD_CREATED_AT,
  revisionId: LONG_CARD_REVISION_ID,
  revisionNumber: 1,
  sha256: LONG_CARD_REVISION_SHA256,
};

function seedOptions(viewport: ViewportSize): AppPageOptions {
  return {
    viewport: { width: viewport.width, height: viewport.height },
    seq: SEED_IDS.seq,
    hubCards: [LONG_CARD_SNAPSHOT],
    cardDetails: { [LONG_CARD_ID]: LONG_CARD_DETAIL },
    cardRevisions: {
      [`${LONG_CARD_ID}:${LONG_CARD_REVISION_ID}`]: LONG_CARD_REVISION,
    },
    cardMessages: { [LONG_CARD_ID]: [] },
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
      title: LONG_CARD_TITLE,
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

async function waitForCardReady(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => {
      const ready = await page.evaluate(
        (input: { cardId: string; title: string }) => {
          const stage = document.querySelector("[data-cards-stage]");
          if (!(stage instanceof HTMLElement)) {
            return false;
          }
          const card = document.querySelector(
            `[data-card-id="${input.cardId}"]`,
          );
          if (!(card instanceof HTMLElement)) {
            return false;
          }
          const titleElement = card.querySelector("[data-card-title]");
          if (
            !(titleElement instanceof HTMLElement) ||
            !titleElement.innerText.includes(input.title)
          ) {
            return false;
          }
          if (
            document.querySelector("[data-cards-loading]") !== null ||
            document.querySelector("[data-card-loading]") !== null
          ) {
            return false;
          }
          const expand = card.querySelector("[data-card-expand]");
          if (!(expand instanceof HTMLButtonElement) || expand.disabled) {
            return false;
          }
          const bounds = expand.getBoundingClientRect();
          return bounds.width > 0 && bounds.height > 0;
        },
        { cardId, title },
      );
      return ready ? true : null;
    },
    STAGE_TIMEOUT_MS,
  );
  return result === true;
}

async function readExpandedDialogState(
  page: Page,
): Promise<ExpandedDialogState> {
  return await page.evaluate((): ExpandedDialogState => {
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
    const panel = document.querySelector("[data-expanded-body]");
    const active = document.activeElement;
    return {
      found: panel !== null,
      visible: visible(panel),
      role: panel?.getAttribute("role") ?? null,
      ariaModal: panel?.getAttribute("aria-modal") ?? null,
      inert: isInert(panel),
      focusInside:
        panel !== null && active !== null && panel.contains(active),
    };
  });
}

async function readExpandedFooterGeometry(
  page: Page,
): Promise<ExpandedFooterGeometry> {
  return await page.evaluate(
    (tolerance: number): ExpandedFooterGeometry => {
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
      const panel = document.querySelector("[data-expanded-body]");
      const footer = document.querySelector("[data-expanded-footer]");
      const body =
        panel instanceof Element
          ? panel.querySelector(".card-expanded-body")
          : null;
      const close =
        panel instanceof Element
          ? panel.querySelector("[data-expanded-close]")
          : null;
      const panelRect = rectOf(panel);
      const footerRect = rectOf(footer);
      const footerInsidePanelRect =
        panelRect !== null &&
        footerRect !== null &&
        footerRect.left >= panelRect.left - tolerance &&
        footerRect.top >= panelRect.top - tolerance &&
        footerRect.right <= panelRect.right + tolerance &&
        footerRect.bottom <= panelRect.bottom + tolerance;
      const footerInsideViewport =
        footerRect !== null &&
        footerRect.left >= -tolerance &&
        footerRect.top >= -tolerance &&
        footerRect.right <= window.innerWidth + tolerance &&
        footerRect.bottom <= window.innerHeight + tolerance;
      const footerInsidePanelDom =
        panel instanceof Element &&
        footer !== null &&
        panel.contains(footer);
      const footerAfterBody =
        body !== null &&
        footer !== null &&
        (body.compareDocumentPosition(footer) &
          Node.DOCUMENT_POSITION_FOLLOWING) !==
          0;
      return {
        panelFound: panel !== null,
        panelVisible: visible(panel),
        role: panel?.getAttribute("role") ?? null,
        ariaModal: panel?.getAttribute("aria-modal") ?? null,
        closeFound: close !== null,
        closeVisible: visible(close),
        footerFound: footer !== null,
        footerVisible: visible(footer),
        footerInsidePanelDom,
        footerAfterBody,
        footerInsidePanelRect,
        footerInsideViewport,
        footerRect,
        panelRect,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    },
    GEOMETRY_TOLERANCE,
  );
}

async function readExpandedFooterControls(
  page: Page,
): Promise<ExpandedFooterControls> {
  return await page.evaluate((): ExpandedFooterControls => {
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
        `[data-expanded-footer] [data-card-action="action_retry"]`,
        "data-action-effect",
      ),
      wait: describeButton(
        `[data-expanded-footer] [data-card-action="action_wait"]`,
        "data-action-effect",
      ),
      withdraw: describeButton(
        "[data-expanded-footer] [data-card-withdraw]",
        null,
      ),
    };
  });
}

async function waitForExpandedReady(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const geometry = await readExpandedFooterGeometry(page);
    if (
      !geometry.panelFound ||
      !geometry.panelVisible ||
      geometry.role !== "dialog" ||
      geometry.ariaModal !== "true" ||
      !geometry.closeFound ||
      !geometry.closeVisible ||
      !geometry.footerFound ||
      !geometry.footerVisible
    ) {
      return null;
    }
    const controls = await readExpandedFooterControls(page);
    if (
      !controls.retry.found ||
      !controls.retry.visible ||
      controls.retry.disabled ||
      !controls.wait.found ||
      !controls.wait.visible ||
      controls.wait.disabled ||
      !controls.withdraw.found ||
      !controls.withdraw.visible ||
      controls.withdraw.disabled
    ) {
      return null;
    }
    return true;
  });
  return result === true;
}

async function openExpandedCard(page: Page): Promise<boolean> {
  const trigger = page.locator(EXPAND_TRIGGER_SELECTOR).first();
  const enabled = await trigger.isEnabled().catch(() => false);
  if (!enabled) {
    return false;
  }
  await trigger.click();
  return await waitForExpandedReady(page);
}

async function getExpandedFrame(page: Page): Promise<Frame | null> {
  try {
    const iframe = page.locator(".card-expanded-body iframe").first();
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

async function readExpandedFrameMetrics(
  page: Page,
): Promise<FrameScrollMetrics | null> {
  const frame = await getExpandedFrame(page);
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

async function waitForScrollableFrame(
  page: Page,
): Promise<FrameScrollMetrics | null> {
  return await waitForCondition(page, async () => {
    const metrics = await readExpandedFrameMetrics(page);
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
  });
}

async function scrollExpandedFrameToBottom(page: Page): Promise<boolean> {
  const frame = await getExpandedFrame(page);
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
    const metrics = await readExpandedFrameMetrics(page);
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
    const expanded = document.querySelector("[data-expanded-body]");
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
      expandedInert: isInert(expanded),
      expandedVisible: visible(expanded),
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

async function readDrawerState(page: Page): Promise<DrawerState> {
  return await page.evaluate((): DrawerState => {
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
    const app = document.querySelector(".app");
    const sheet = document.querySelector("#shell-content-rail");
    const active = document.activeElement;
    return {
      contentRailOpen: app?.getAttribute("data-content-rail") ?? null,
      found: sheet !== null,
      visible: visible(sheet),
      role: sheet?.getAttribute("role") ?? null,
      ariaModal: sheet?.getAttribute("aria-modal") ?? null,
      inert: isInert(sheet),
      focusInside:
        sheet !== null && active !== null && sheet.contains(active),
    };
  });
}

async function waitForDrawerOpen(page: Page): Promise<DrawerState | null> {
  return await waitForCondition(
    page,
    async () => {
      const state = await readDrawerState(page);
      if (
        state.contentRailOpen !== "open" ||
        !state.found ||
        !state.visible ||
        state.role !== "dialog" ||
        state.ariaModal !== "true" ||
        !state.focusInside
      ) {
        return null;
      }
      return state;
    },
    STAGE_TIMEOUT_MS,
  );
}

async function waitForDetailFetchSettled(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const state = await page.evaluate(() => {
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
      const expanded = document.querySelector("[data-expanded-body]");
      const error = document.querySelector("[data-card-detail-error]");
      const loading = document.querySelector("[data-card-loading]");
      return {
        expandedVisible: visible(expanded),
        errorVisible: visible(error),
        loadingPresent: loading !== null,
      };
    });
    if (!state.expandedVisible) {
      return null;
    }
    if (!state.errorVisible || state.loadingPresent) {
      return null;
    }
    return true;
  });
  return result === true;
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
    seedOptions(viewport),
    async ({ page }) => {
      if (
        !checker.check(
          `${label}: Cards stage and seeded long card ready`,
          await waitForCardReady(page, LONG_CARD_ID, LONG_CARD_TITLE),
        )
      ) {
        return;
      }

      if (
        !checker.check(
          `${label}: open decision card opens expanded dialog with pinned footer`,
          await openExpandedCard(page),
        )
      ) {
        return;
      }

      const geometry = await readExpandedFooterGeometry(page);
      checker.check(
        `${label}: expanded dialog has dialog semantics and close control`,
        geometry.panelFound &&
          geometry.panelVisible &&
          geometry.role === "dialog" &&
          geometry.ariaModal === "true" &&
          geometry.closeFound &&
          geometry.closeVisible,
        JSON.stringify(geometry),
      );
      checker.check(
        `${label}: expanded footer sits inside panel after body and inside viewport`,
        geometry.footerFound &&
          geometry.footerVisible &&
          geometry.footerInsidePanelDom &&
          geometry.footerAfterBody &&
          geometry.footerInsidePanelRect &&
          geometry.footerInsideViewport,
        JSON.stringify(geometry),
      );

      const controls = await readExpandedFooterControls(page);
      checker.check(
        `${label}: expanded retry action visible, enabled, and typed retry_turn`,
        controls.retry.found &&
          controls.retry.visible &&
          !controls.retry.disabled &&
          controls.retry.effect === "retry_turn" &&
          controls.retry.label === ACTION_RETRY_LABEL,
        JSON.stringify(controls.retry),
      );
      checker.check(
        `${label}: expanded wait action visible, enabled, and typed reply`,
        controls.wait.found &&
          controls.wait.visible &&
          !controls.wait.disabled &&
          controls.wait.effect === "reply" &&
          controls.wait.label === ACTION_WAIT_LABEL,
        JSON.stringify(controls.wait),
      );
      checker.check(
        `${label}: expanded withdraw action visible and enabled`,
        controls.withdraw.found &&
          controls.withdraw.visible &&
          !controls.withdraw.disabled,
        JSON.stringify(controls.withdraw),
      );

      if (viewport.width === 1280 || viewport.width === 1600) {
        if (await installAxe(context, page, checker)) {
          await runAxeScan(context, page, checker, `${label} expanded`);
        }
      }

      const frameMetrics = await waitForScrollableFrame(page);
      checker.check(
        `${label}: expanded body iframe content is scrollable`,
        frameMetrics !== null,
        JSON.stringify(frameMetrics),
      );
      if (frameMetrics !== null) {
        const footerBefore = await readExpandedFooterGeometry(page);
        const scrolled = await scrollExpandedFrameToBottom(page);
        checker.check(
          `${label}: expanded body iframe scrolls to bottom`,
          scrolled,
          JSON.stringify({ frameMetrics, scrolled }),
        );
        const footerAfter = await readExpandedFooterGeometry(page);
        checker.check(
          `${label}: expanded footer rect stays fixed while body scrolls`,
          rectsClose(
            footerBefore.footerRect,
            footerAfter.footerRect,
            SCROLL_TOLERANCE,
          ),
          JSON.stringify({
            before: footerBefore.footerRect,
            after: footerAfter.footerRect,
          }),
        );
        checker.check(
          `${label}: expanded footer stays visible within panel after scroll`,
          footerAfter.footerVisible &&
            footerAfter.footerInsidePanelRect &&
            footerAfter.footerInsideViewport,
          JSON.stringify({
            footer: footerAfter.footerRect,
            panel: footerAfter.panelRect,
            viewport: footerAfter.viewport,
          }),
        );
      }

      await page.keyboard.press("Escape");
      const closed = await waitForCondition(page, async () => {
        if ((await page.locator(EXPANDED_PANEL_SELECTOR).count()) !== 0) {
          return null;
        }
        if (!(await isFocusMatching(page, EXPAND_TRIGGER_SELECTOR))) {
          return null;
        }
        const inlineFooterVisible = await page
          .locator(
            `[data-card-id="${LONG_CARD_ID}"] .card-footer [data-card-action="${ACTION_RETRY_ID}"]`,
          )
          .first()
          .isVisible()
          .catch(() => false);
        return inlineFooterVisible;
      });
      checker.check(
        `${label}: Escape closes expanded dialog and restores focus to Expand trigger`,
        closed !== null,
        JSON.stringify({ closed }),
      );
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
    seedOptions({ width: 1440, height: 900 }),
    async (handle) => {
      const { page } = handle;
      if (
        !checker.check(
          `${label}: Cards stage and seeded long card ready`,
          await waitForCardReady(page, LONG_CARD_ID, LONG_CARD_TITLE),
        )
      ) {
        return;
      }
      if (
        !checker.check(
          `${label}: open decision card opens expanded dialog`,
          await openExpandedCard(page),
        )
      ) {
        return;
      }

      const commandsBefore = (await handle.getCommandRequests()).length;
      await page.locator(EXPANDED_RETRY_SELECTOR).first().click();

      const firstAnswer = await waitForCondition(page, async () => {
        const requests = (await handle.getCommandRequests()).slice(
          commandsBefore,
        );
        const answer = requests.find(
          (request) => request.command.type === "answer_card",
        );
        return answer ?? null;
      });
      checker.check(
        `${label}: clicking expanded retry action dispatches answer_card`,
        firstAnswer !== null,
        JSON.stringify({ firstAnswer }),
      );

      await page.waitForTimeout(SETTLE_MS);
      const newRequests = (await handle.getCommandRequests()).slice(
        commandsBefore,
      );
      const answerRequests = newRequests.filter(
        (request) => request.command.type === "answer_card",
      );
      const answerCommand = answerRequests[0]?.command;
      const content = answerCommand?.content ?? {};
      checker.check(
        `${label}: answer_card targets seeded card and retry action`,
        answerRequests.length === 1 &&
          answerCommand?.type === "answer_card" &&
          content.cardId === LONG_CARD_ID &&
          content.actionId === ACTION_RETRY_ID,
        JSON.stringify(answerRequests),
      );
      checker.check(
        `${label}: no duplicate or mismatched answer_card command was sent`,
        answerRequests.length === 1 &&
          answerRequests.every(
            (request) =>
              request.command.content?.cardId === LONG_CARD_ID &&
              request.command.content?.actionId === ACTION_RETRY_ID,
          ),
        JSON.stringify(answerRequests),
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
    seedOptions({ width: 1440, height: 900 }),
    async (handle) => {
      const { page } = handle;
      if (
        !checker.check(
          `${label}: Cards stage and seeded long card ready`,
          await waitForCardReady(page, LONG_CARD_ID, LONG_CARD_TITLE),
        )
      ) {
        return;
      }
      if (
        !checker.check(
          `${label}: open decision card opens expanded dialog`,
          await openExpandedCard(page),
        )
      ) {
        return;
      }

      const answerCountBefore = (await handle.getCommandRequests()).filter(
        (request) => request.command.type === "answer_card",
      ).length;
      await handle.pushEvent(staleRevisedEvent());
      const settled = await waitForDetailFetchSettled(page);
      checker.check(
        `${label}: stale card_revised settles detail fetch while expanded stays open`,
        settled,
        JSON.stringify({ settled }),
      );
      if (!settled) {
        return;
      }

      await page.locator(EXPANDED_RETRY_SELECTOR).first().click();
      const staleCopy = getMessage("cards.action.stale");
      const refusal = await waitForCondition(page, async () => {
        return await page.evaluate((expected) => {
          const element = document.querySelector(
            '[data-expanded-footer] [data-action-refusal="stale_revision"]',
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
        `${label}: stale revision refusal appears in expanded footer with catalog copy`,
        refusal !== null,
        JSON.stringify({ refusal, staleCopy }),
      );

      await page.waitForTimeout(SETTLE_MS);
      const answerCountAfter = (await handle.getCommandRequests()).filter(
        (request) => request.command.type === "answer_card",
      ).length;
      checker.check(
        `${label}: stale revision refusal sends no answer_card command`,
        answerCountAfter === answerCountBefore,
        `before=${answerCountBefore} after=${answerCountAfter}`,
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
    seedOptions({ width: 1440, height: 900 }),
    async ({ page }) => {
      if (
        !checker.check(
          `${label}: Cards stage and seeded long card ready`,
          await waitForCardReady(page, LONG_CARD_ID, LONG_CARD_TITLE),
        )
      ) {
        return;
      }
      if (
        !checker.check(
          `${label}: open decision card opens expanded dialog`,
          await openExpandedCard(page),
        )
      ) {
        return;
      }

      const axeReady = await installAxe(context, page, checker);
      await page.locator(EXPANDED_WITHDRAW_SELECTOR).first().click();
      const confirmOpen = await waitForConfirmOpen(page);
      if (
        !checker.check(
          `${label}: expanded Withdraw opens confirm dialog with focus inside`,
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
        JSON.stringify({
          snapshot,
          confirmTitle,
        }),
      );
      checker.check(
        `${label}: confirm dialog paints above expanded overlay and receives focus`,
        snapshot.focusInside &&
          snapshot.topmostAtCenter &&
          snapshot.expandedVisible,
        JSON.stringify({
          focusInside: snapshot.focusInside,
          topmostAtCenter: snapshot.topmostAtCenter,
          expandedVisible: snapshot.expandedVisible,
        }),
      );
      checker.check(
        `${label}: confirm dialog marks background inert and leaves announcer alone`,
        snapshot.headerInert &&
          snapshot.expandedInert &&
          !snapshot.confirmInert &&
          !snapshot.announcerInert,
        JSON.stringify({
          headerInert: snapshot.headerInert,
          expandedInert: snapshot.expandedInert,
          confirmInert: snapshot.confirmInert,
          announcerInert: snapshot.announcerInert,
        }),
      );

      if (axeReady) {
        await runAxeScan(context, page, checker, `${label} withdraw-confirm`);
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
        const expanded = await readExpandedDialogState(page);
        if (!expanded.visible || expanded.inert) {
          return null;
        }
        if (!(await isFocusMatching(page, EXPANDED_WITHDRAW_SELECTOR))) {
          return null;
        }
        return expanded;
      });
      checker.check(
        `${label}: Escape closes only confirm, keeps expanded open, restores focus to Withdraw trigger`,
        escapedConfirm !== null,
        JSON.stringify(escapedConfirm),
      );

      await page.locator(EXPANDED_WITHDRAW_SELECTOR).first().click();
      const reopenedConfirm = await waitForConfirmOpen(page);
      checker.check(
        `${label}: expanded Withdraw reopens confirm dialog with focus inside`,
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
            const expanded = await readExpandedDialogState(page);
            if (!expanded.visible || expanded.inert) {
              return null;
            }
            if (!(await isFocusMatching(page, EXPANDED_WITHDRAW_SELECTOR))) {
              return null;
            }
            return expanded;
          });
          checker.check(
            `${label}: backdrop click closes only confirm, keeps expanded open, restores focus to Withdraw trigger`,
            backdropClosed !== null,
            JSON.stringify(backdropClosed),
          );
        }
      }

      await page.keyboard.press("Escape");
      const expandedClosed = await waitForCondition(page, async () => {
        if ((await page.locator(EXPANDED_PANEL_SELECTOR).count()) !== 0) {
          return null;
        }
        if (!(await isFocusMatching(page, EXPAND_TRIGGER_SELECTOR))) {
          return null;
        }
        return true;
      });
      checker.check(
        `${label}: Escape closes expanded dialog and restores focus to Expand trigger`,
        expandedClosed === true,
      );
    },
  );
}

async function runNarrowModalStackChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = `expanded-card-decision narrow ${NARROW_VIEWPORT.width}x${NARROW_VIEWPORT.height}`;
  await withApp(
    context,
    checker,
    label,
    seedOptions(NARROW_VIEWPORT),
    async ({ page }) => {
      const drawerInitial = await waitForDrawerOpen(page);
      if (
        !checker.check(
          `${label}: drawer sheet opens as dialog with focus inside`,
          drawerInitial !== null,
          JSON.stringify(drawerInitial),
        )
      ) {
        return;
      }
      if (
        !checker.check(
          `${label}: Cards stage and seeded long card ready`,
          await waitForCardReady(page, LONG_CARD_ID, LONG_CARD_TITLE),
        )
      ) {
        return;
      }
      if (
        !checker.check(
          `${label}: open decision card opens expanded dialog with pinned footer`,
          await openExpandedCard(page),
        )
      ) {
        return;
      }

      const drawerWithExpanded = await readDrawerState(page);
      const expandedWithFooter = await readExpandedDialogState(page);
      checker.check(
        `${label}: drawer remains open beneath expanded dialog with focus inside expanded`,
        drawerWithExpanded.contentRailOpen === "open" &&
          drawerWithExpanded.visible &&
          drawerWithExpanded.role === "dialog" &&
          drawerWithExpanded.ariaModal === "true" &&
          expandedWithFooter.visible &&
          expandedWithFooter.role === "dialog" &&
          expandedWithFooter.ariaModal === "true" &&
          expandedWithFooter.focusInside,
        JSON.stringify({ drawerWithExpanded, expandedWithFooter }),
      );

      const geometry = await readExpandedFooterGeometry(page);
      checker.check(
        `${label}: expanded footer visible inside panel and viewport`,
        geometry.footerFound &&
          geometry.footerVisible &&
          geometry.footerInsidePanelDom &&
          geometry.footerAfterBody &&
          geometry.footerInsidePanelRect &&
          geometry.footerInsideViewport,
        JSON.stringify(geometry),
      );

      const axeReady = await installAxe(context, page, checker);
      if (axeReady) {
        await runAxeScan(
          context,
          page,
          checker,
          `${label} expanded-over-drawer`,
        );
      }

      await page.locator(EXPANDED_WITHDRAW_SELECTOR).first().click();
      const confirmOpen = await waitForConfirmOpen(page);
      if (
        !checker.check(
          `${label}: expanded Withdraw opens confirm dialog with focus inside`,
          confirmOpen !== null,
          JSON.stringify(confirmOpen),
        )
      ) {
        return;
      }
      const snapshot = confirmOpen ?? (await readConfirmSnapshot(page));
      const drawerWithConfirm = await readDrawerState(page);
      checker.check(
        `${label}: confirm dialog is top modal with inert background`,
        snapshot.headerInert &&
          snapshot.expandedInert &&
          !snapshot.confirmInert &&
          !snapshot.announcerInert &&
          snapshot.topmostAtCenter &&
          snapshot.expandedVisible &&
          drawerWithConfirm.contentRailOpen === "open" &&
          drawerWithConfirm.role === "dialog",
        JSON.stringify({
          snapshot: {
            headerInert: snapshot.headerInert,
            expandedInert: snapshot.expandedInert,
            confirmInert: snapshot.confirmInert,
            announcerInert: snapshot.announcerInert,
            topmostAtCenter: snapshot.topmostAtCenter,
            expandedVisible: snapshot.expandedVisible,
          },
          drawerWithConfirm,
        }),
      );

      if (axeReady) {
        await runAxeScan(context, page, checker, `${label} withdraw-confirm`);
      }

      await page.keyboard.press("Escape");
      const confirmClosed = await waitForCondition(page, async () => {
        if ((await page.locator(CONFIRM_DIALOG_SELECTOR).count()) !== 0) {
          return null;
        }
        const expanded = await readExpandedDialogState(page);
        if (
          !expanded.visible ||
          expanded.inert ||
          expanded.role !== "dialog" ||
          !expanded.focusInside
        ) {
          return null;
        }
        const drawer = await readDrawerState(page);
        if (
          drawer.contentRailOpen !== "open" ||
          drawer.role !== "dialog" ||
          drawer.ariaModal !== "true"
        ) {
          return null;
        }
        if (!(await isFocusMatching(page, EXPANDED_WITHDRAW_SELECTOR))) {
          return null;
        }
        return { expanded, drawer };
      });
      checker.check(
        `${label}: Escape closes only confirm, keeps expanded and drawer open, restores focus to Withdraw trigger`,
        confirmClosed !== null,
        JSON.stringify(confirmClosed),
      );

      await page.keyboard.press("Escape");
      const expandedClosed = await waitForCondition(page, async () => {
        if ((await page.locator(EXPANDED_PANEL_SELECTOR).count()) !== 0) {
          return null;
        }
        const drawer = await readDrawerState(page);
        if (
          drawer.contentRailOpen !== "open" ||
          !drawer.visible ||
          drawer.role !== "dialog" ||
          drawer.ariaModal !== "true" ||
          !drawer.focusInside
        ) {
          return null;
        }
        if (!(await isFocusMatching(page, EXPAND_TRIGGER_SELECTOR))) {
          return null;
        }
        return drawer;
      });
      checker.check(
        `${label}: Escape closes only expanded, keeps drawer open, restores focus to Expand trigger`,
        expandedClosed !== null,
        JSON.stringify(expandedClosed),
      );

      await page.keyboard.press("Escape");
      const drawerClosed = await waitForCondition(page, async () => {
        return await page.evaluate(() => {
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          const app = document.querySelector(".app");
          const sheet = document.querySelector("#shell-content-rail");
          const toggle = document.querySelector("[data-content-toggle]");
          const header = document.querySelector("header.shell-header");
          const expanded = document.querySelector("[data-expanded-body]");
          const active = document.activeElement;
          const snapshot = {
            contentRailOpen: app?.getAttribute("data-content-rail") ?? null,
            sheetRole: sheet?.getAttribute("role") ?? null,
            sheetAriaModal: sheet?.getAttribute("aria-modal") ?? null,
            toggleFocused:
              toggle !== null && active !== null && active === toggle,
            headerInert: isInert(header),
            expandedFound: expanded !== null,
          };
          if (
            snapshot.contentRailOpen !== "closed" ||
            snapshot.sheetRole !== null ||
            snapshot.sheetAriaModal !== null ||
            !snapshot.toggleFocused ||
            snapshot.headerInert ||
            snapshot.expandedFound
          ) {
            return null;
          }
          return snapshot;
        });
      });
      checker.check(
        `${label}: Escape closes drawer and restores focus to content toggle`,
        drawerClosed !== null,
        JSON.stringify(drawerClosed),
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
    await runActionDispatchChecks(context, checker);
    await runStaleRevisionChecks(context, checker);
    await runWithdrawModalChecks(context, checker);
    await runNarrowModalStackChecks(context, checker);

    return checker.report;
  },
};
