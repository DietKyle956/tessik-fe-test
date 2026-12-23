import type { Locator, Page } from "playwright";

import { createChecker } from "../lib/checks";
import type {
  AppPageHandle,
  AppPageOptions,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
  SuiteReport,
} from "../lib/types";

type NarrowView = "cards" | "tasks";

const VIEWPORT = { width: 1024, height: 768 };
const WAIT_TIMEOUT_MS = 5000;
const STAGE_TIMEOUT_MS = 10000;
const FOCUS_TIMEOUT_MS = 3000;
const POLL_INTERVAL_MS = 40;
const LABEL = `narrow-modal-stack ${VIEWPORT.width}x${VIEWPORT.height}`;

const STAGE_SELECTORS: Record<NarrowView, string> = {
  cards: "[data-cards-stage]",
  tasks: "[data-tasks-stage]",
};

const STAGE_LOADING_SELECTORS: Record<NarrowView, readonly string[]> = {
  cards: ["[data-cards-loading]", "[data-card-loading]"],
  tasks: ["[data-tasks-loading]"],
};

interface DialogSnapshot {
  found: boolean;
  visible: boolean;
  role: string | null;
  ariaModal: string | null;
}

interface CardModalSnapshot extends DialogSnapshot {
  inert: boolean;
  ariaLabelledby: string | null;
  titleId: string | null;
  titleText: string | null;
  closeFound: boolean;
  closeLabel: string | null;
  hostFound: boolean;
  hostId: string | null;
  footerFound: boolean;
  footerInModalFooter: boolean;
  withdrawFound: boolean;
  topmost: boolean;
}

interface WithdrawSnapshot extends DialogSnapshot {
  inert: boolean;
  ariaLabelledby: string | null;
  topmost: boolean;
}

interface CardsListSnapshot {
  listFound: boolean;
  rowCount: number;
  decisionRowFound: boolean;
  decisionRowId: string | null;
  decisionTitle: string | null;
  decisionType: string | null;
  decisionStatus: string | null;
  inlineCardHost: boolean;
  pagerFound: boolean;
}

interface FocusSnapshot {
  tag: string | null;
  id: string | null;
  isBody: boolean;
  insideSheet: boolean;
  atSheetHeading: boolean;
  atSheetClose: boolean;
  isToggle: boolean;
  insideCardModal: boolean;
  insideWithdraw: boolean;
  atCardRow: boolean;
  cardRowId: string | null;
  atWithdrawTrigger: boolean;
  sheetTarget: "heading" | "close" | "other" | null;
}

interface NarrowModalSnapshot {
  contentRailOpen: string | null;
  activeDestination: string | null;
  sheet: DialogSnapshot & {
    inert: boolean;
    ariaLabelledby: string | null;
  };
  toggle: {
    found: boolean;
    ariaExpanded: string | null;
    inert: boolean;
  };
  cardModal: CardModalSnapshot;
  withdraw: WithdrawSnapshot;
  cardsList: CardsListSnapshot;
  focus: FocusSnapshot;
  inert: {
    header: boolean;
    rail: boolean;
    stage: boolean;
    cardsHost: boolean;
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
      `${label}: tolerated ${tolerated} sandbox noise error(s)`,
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
  pollMs = POLL_INTERVAL_MS,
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
    await page.waitForTimeout(pollMs);
  }
  return null;
}

async function isLocatorFocused(locator: Locator): Promise<boolean> {
  try {
    return await locator.evaluate(
      (element) => document.activeElement === element,
    );
  } catch {
    return false;
  }
}

async function waitForStageReady(
  page: Page,
  view: NarrowView,
): Promise<boolean> {
  const ready = await waitForCondition(
    page,
    async () => {
      const isReady = await page.evaluate(
        (input: {
          viewName: NarrowView;
          stageSelector: string;
          loadingSelectors: readonly string[];
        }) => {
          const section = document.querySelector(
            `section[data-shell-destination="${input.viewName}"]`,
          );
          const stage = document.querySelector(input.stageSelector);
          if (
            !(section instanceof HTMLElement) ||
            !(stage instanceof HTMLElement)
          ) {
            return false;
          }
          const bounds = stage.getBoundingClientRect();
          if (bounds.width <= 0 || bounds.height <= 0) {
            return false;
          }
          for (const selector of input.loadingSelectors) {
            if (document.querySelector(selector) !== null) {
              return false;
            }
          }
          return true;
        },
        {
          viewName: view,
          stageSelector: STAGE_SELECTORS[view],
          loadingSelectors: STAGE_LOADING_SELECTORS[view],
        },
      );
      return isReady ? true : null;
    },
    STAGE_TIMEOUT_MS,
  );
  return ready === true;
}

async function readNarrowModalSnapshot(
  page: Page,
): Promise<NarrowModalSnapshot> {
  return await page.evaluate((): NarrowModalSnapshot => {
    const isVisible = (el: Element | null): boolean => {
      if (!(el instanceof HTMLElement)) {
        return false;
      }
      const bounds = el.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const isInert = (el: Element | null): boolean =>
      el !== null &&
      (el.hasAttribute("inert") || el.closest("[inert]") !== null);
    const isTopmostAtCenter = (el: Element | null): boolean => {
      if (!(el instanceof HTMLElement) || !isVisible(el)) {
        return false;
      }
      const bounds = el.getBoundingClientRect();
      const hit = document.elementFromPoint(
        bounds.left + bounds.width / 2,
        bounds.top + bounds.height / 2,
      );
      return hit !== null && el.contains(hit);
    };
    const describeDialog = (selector: string): DialogSnapshot => {
      const el = document.querySelector(selector);
      return {
        found: el !== null,
        visible: isVisible(el),
        role: el?.getAttribute("role") ?? null,
        ariaModal: el?.getAttribute("aria-modal") ?? null,
      };
    };

    const app = document.querySelector(".app");
    const sheet = document.getElementById("shell-content-rail");
    const toggle = document.querySelector("[data-content-toggle]");
    const header = document.querySelector("header.shell-header");
    const rail = document.querySelector("nav.shell-rail");
    const stage = document.querySelector(".shell-stage");
    const cardsHost = document.querySelector("[data-cards-stage]");
    const heading = document.getElementById("shell-stage-heading");
    const sheetClose =
      sheet === null ? null : sheet.querySelector("[data-sheet-close]");
    const withdrawEl = document.querySelector(
      "[data-withdraw-confirm-dialog]",
    );
    const cardModalEl = document.querySelector('[data-detail-modal="card"]');
    const cardTitle =
      cardModalEl === null
        ? null
        : cardModalEl.querySelector("h2[data-card-title]");
    const cardClose =
      cardModalEl === null
        ? null
        : cardModalEl.querySelector("[data-detail-modal-close]");
    const cardHost =
      cardModalEl === null
        ? null
        : cardModalEl.querySelector(".card-host[data-card-id]");
    const cardFooter =
      cardModalEl === null
        ? null
        : cardModalEl.querySelector("footer.card-footer[data-card-footer]");
    const modalFooter =
      cardModalEl === null
        ? null
        : cardModalEl.querySelector("[data-detail-modal-footer]");
    const modalWithdraw =
      cardModalEl === null
        ? null
        : cardModalEl.querySelector(
            "footer.card-footer[data-card-footer] [data-card-withdraw]",
          );
    const cardsList = document.querySelector("[data-cards-list]");
    const cardRows = Array.from(
      document.querySelectorAll(
        "button[data-card-row][data-card-id][data-card-kind]",
      ),
    );
    const decisionRow =
      cardRows.find(
        (row) => row.getAttribute("data-card-kind") === "decision",
      ) ?? null;
    const decisionTitle =
      decisionRow === null
        ? null
        : decisionRow.querySelector(".rail-row-title");
    const decisionType =
      decisionRow === null
        ? null
        : decisionRow.querySelector(".rail-row-type");
    const decisionStatus =
      decisionRow === null
        ? null
        : decisionRow.querySelector(".rail-row-status");
    const active = document.activeElement;
    const activeIsBody = active === null || active === document.body;
    const sheetContainsActive =
      sheet !== null && active !== null && sheet.contains(active);
    const atSheetHeading = heading !== null && active === heading;
    const atSheetClose = sheetClose !== null && active === sheetClose;
    const sheetTarget = atSheetHeading
      ? "heading"
      : atSheetClose
        ? "close"
        : sheetContainsActive
          ? "other"
          : null;
    const insideCardModal =
      cardModalEl !== null && active !== null && cardModalEl.contains(active);
    const insideWithdraw =
      withdrawEl !== null && active !== null && withdrawEl.contains(active);
    const activeCardRow =
      active instanceof HTMLElement
        ? active.closest("button[data-card-row]")
        : null;

    return {
      contentRailOpen: app?.getAttribute("data-content-rail") ?? null,
      activeDestination:
        app?.getAttribute("data-active-destination") ?? null,
      sheet: {
        ...describeDialog("#shell-content-rail"),
        inert: isInert(sheet),
        ariaLabelledby: sheet?.getAttribute("aria-labelledby") ?? null,
      },
      toggle: {
        found: toggle !== null,
        ariaExpanded: toggle?.getAttribute("aria-expanded") ?? null,
        inert: isInert(toggle),
      },
      cardModal: {
        ...describeDialog('[data-detail-modal="card"]'),
        inert: isInert(cardModalEl),
        ariaLabelledby: cardModalEl?.getAttribute("aria-labelledby") ?? null,
        titleId: cardTitle?.id || null,
        titleText: cardTitle?.textContent?.trim() ?? null,
        closeFound: cardClose !== null,
        closeLabel: cardClose?.textContent?.trim() ?? null,
        hostFound: cardHost !== null,
        hostId: cardHost?.getAttribute("data-card-id") ?? null,
        footerFound: cardFooter !== null,
        footerInModalFooter:
          modalFooter !== null &&
          cardFooter !== null &&
          modalFooter.contains(cardFooter),
        withdrawFound: modalWithdraw !== null,
        topmost: isTopmostAtCenter(cardModalEl),
      },
      withdraw: {
        ...describeDialog("[data-withdraw-confirm-dialog]"),
        inert: isInert(withdrawEl),
        ariaLabelledby: withdrawEl?.getAttribute("aria-labelledby") ?? null,
        topmost: isTopmostAtCenter(withdrawEl),
      },
      cardsList: {
        listFound: cardsList !== null,
        rowCount: cardRows.length,
        decisionRowFound: decisionRow !== null,
        decisionRowId: decisionRow?.getAttribute("data-card-id") ?? null,
        decisionTitle: decisionTitle?.textContent?.trim() ?? null,
        decisionType: decisionType?.textContent?.trim() ?? null,
        decisionStatus: decisionStatus?.textContent?.trim() ?? null,
        inlineCardHost:
          document.querySelector(
            "[data-cards-stage] .card-host[data-card-id]",
          ) !== null,
        pagerFound: document.querySelector("[data-card-pager]") !== null,
      },
      focus: {
        tag:
          active === null
            ? null
            : active === document.body
              ? "body"
              : active.tagName.toLowerCase(),
        id: active instanceof HTMLElement ? active.id || null : null,
        isBody: activeIsBody,
        insideSheet: sheetContainsActive,
        atSheetHeading,
        atSheetClose,
        isToggle: toggle !== null && active === toggle,
        insideCardModal,
        insideWithdraw,
        atCardRow: activeCardRow !== null,
        cardRowId: activeCardRow?.getAttribute("data-card-id") ?? null,
        atWithdrawTrigger:
          active instanceof HTMLElement &&
          active.matches("[data-card-withdraw]"),
        sheetTarget,
      },
      inert: {
        header: isInert(header),
        rail: isInert(rail),
        stage: isInert(stage),
        cardsHost: isInert(cardsHost),
      },
    };
  });
}

function hasOpenSheetWithFocus(snapshot: NarrowModalSnapshot): boolean {
  return (
    snapshot.contentRailOpen === "open" &&
    snapshot.sheet.role === "dialog" &&
    snapshot.sheet.ariaModal === "true" &&
    snapshot.focus.insideSheet &&
    !snapshot.focus.isBody &&
    (snapshot.focus.sheetTarget === "heading" ||
      snapshot.focus.sheetTarget === "close")
  );
}

function isSheetClosedWithToggleFocus(
  snapshot: NarrowModalSnapshot,
): boolean {
  return (
    snapshot.contentRailOpen === "closed" &&
    snapshot.sheet.role === null &&
    snapshot.sheet.ariaModal === null &&
    snapshot.focus.isToggle &&
    !snapshot.inert.header &&
    !snapshot.inert.rail &&
    !snapshot.inert.stage &&
    !snapshot.inert.cardsHost
  );
}

async function runNarrowModalStackChecks(
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  const cardsReady = await waitForStageReady(page, "cards");
  checker.check(
    `${label}: Cards stage ready on first load`,
    cardsReady,
    JSON.stringify({ viewport: VIEWPORT }),
  );
  if (!cardsReady) {
    return;
  }

  const openedInitial = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return hasOpenSheetWithFocus(snapshot) ? snapshot : null;
  }, FOCUS_TIMEOUT_MS);
  const initial = openedInitial ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label}: first load opens sheet as dialog with focus inside`,
    initial.contentRailOpen === "open" &&
      initial.sheet.role === "dialog" &&
      initial.sheet.ariaModal === "true" &&
      initial.sheet.ariaLabelledby === "shell-stage-heading" &&
      !initial.sheet.inert &&
      initial.focus.insideSheet &&
      !initial.focus.isBody,
    JSON.stringify(initial),
  );
  checker.check(
    `${label}: first load focus lands on sheet heading or close control`,
    initial.focus.sheetTarget === "heading" ||
      initial.focus.sheetTarget === "close",
    JSON.stringify({ focus: initial.focus }),
  );
  checker.check(
    `${label}: first load marks header, rail, and stage inert`,
    initial.inert.header && initial.inert.rail && initial.inert.stage,
    JSON.stringify({ inert: initial.inert }),
  );

  const sheetClose = page
    .locator("#shell-content-rail [data-sheet-close]")
    .first();
  const closeReady = await waitForCondition(page, async () => {
    const ready = await page.evaluate(() => {
      const button = document.querySelector(
        "#shell-content-rail [data-sheet-close]",
      );
      if (!(button instanceof HTMLElement)) {
        return false;
      }
      const bounds = button.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    });
    return ready ? true : null;
  }, WAIT_TIMEOUT_MS);
  checker.check(
    `${label}: sheet close control is available while sheet is open`,
    closeReady === true,
    JSON.stringify({ closeReady }),
  );
  if (closeReady !== true) {
    return;
  }
  await sheetClose.click();
  const closedByCloseButton = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return isSheetClosedWithToggleFocus(snapshot) ? snapshot : null;
  }, FOCUS_TIMEOUT_MS);
  const closedSnapshot =
    closedByCloseButton ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label}: sheet close control closes sheet and restores focus to toggle`,
    closedSnapshot.contentRailOpen === "closed" &&
      closedSnapshot.sheet.role === null &&
      closedSnapshot.sheet.ariaModal === null &&
      closedSnapshot.toggle.ariaExpanded === "false" &&
      closedSnapshot.focus.isToggle &&
      !closedSnapshot.inert.header &&
      !closedSnapshot.inert.rail &&
      !closedSnapshot.inert.stage,
    JSON.stringify(closedSnapshot),
  );

  await page.locator("[data-content-toggle]").first().click();
  const reopenedByToggle = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return hasOpenSheetWithFocus(snapshot) ? snapshot : null;
  }, FOCUS_TIMEOUT_MS);
  const reopenedSnapshot =
    reopenedByToggle ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label}: content toggle reopens sheet as dialog`,
    reopenedSnapshot.contentRailOpen === "open" &&
      reopenedSnapshot.sheet.role === "dialog" &&
      reopenedSnapshot.sheet.ariaModal === "true" &&
      reopenedSnapshot.toggle.ariaExpanded === "true" &&
      reopenedSnapshot.inert.header &&
      reopenedSnapshot.inert.rail &&
      reopenedSnapshot.inert.stage,
    JSON.stringify(reopenedSnapshot),
  );
  checker.check(
    `${label}: content toggle reopen moves focus inside sheet to heading or close control`,
    reopenedSnapshot.focus.insideSheet &&
      !reopenedSnapshot.focus.isBody &&
      (reopenedSnapshot.focus.sheetTarget === "heading" ||
        reopenedSnapshot.focus.sheetTarget === "close"),
    JSON.stringify({
      focus: reopenedSnapshot.focus,
    }),
  );

  await page.keyboard.press("Escape");
  const closedByEscape = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return isSheetClosedWithToggleFocus(snapshot) ? snapshot : null;
  }, FOCUS_TIMEOUT_MS);
  const closedEscapeSnapshot =
    closedByEscape ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label}: Escape closes sheet and restores focus to content toggle`,
    closedEscapeSnapshot.contentRailOpen === "closed" &&
      closedEscapeSnapshot.sheet.role === null &&
      closedEscapeSnapshot.sheet.ariaModal === null &&
      closedEscapeSnapshot.toggle.ariaExpanded === "false" &&
      closedEscapeSnapshot.focus.isToggle &&
      !closedEscapeSnapshot.inert.header &&
      !closedEscapeSnapshot.inert.rail &&
      !closedEscapeSnapshot.inert.stage,
    JSON.stringify(closedEscapeSnapshot),
  );

  await page
    .locator('button[data-shell-destination="tasks"]')
    .first()
    .click();
  const tasksReady = await waitForStageReady(page, "tasks");
  const navigatedOpen = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return snapshot.contentRailOpen === "open" &&
      snapshot.activeDestination === "tasks" &&
      snapshot.sheet.role === "dialog" &&
      snapshot.sheet.ariaModal === "true" &&
      snapshot.focus.insideSheet &&
      !snapshot.focus.isBody &&
      (snapshot.focus.sheetTarget === "heading" ||
        snapshot.focus.sheetTarget === "close")
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const navigatedSnapshot =
    navigatedOpen ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label}: destination navigation after close opens tasks sheet with focus inside`,
    tasksReady &&
      navigatedSnapshot.contentRailOpen === "open" &&
      navigatedSnapshot.activeDestination === "tasks" &&
      navigatedSnapshot.sheet.role === "dialog" &&
      navigatedSnapshot.sheet.ariaModal === "true" &&
      navigatedSnapshot.inert.header &&
      navigatedSnapshot.inert.rail &&
      navigatedSnapshot.inert.stage &&
      navigatedSnapshot.focus.insideSheet &&
      !navigatedSnapshot.focus.isBody &&
      (navigatedSnapshot.focus.sheetTarget === "heading" ||
        navigatedSnapshot.focus.sheetTarget === "close"),
    JSON.stringify({ tasksReady, ...navigatedSnapshot }),
  );

  await page.keyboard.press("Escape");
  const closedTasks = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return isSheetClosedWithToggleFocus(snapshot) ? snapshot : null;
  }, FOCUS_TIMEOUT_MS);
  const closedTasksSnapshot =
    closedTasks ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label}: Escape closes navigated tasks sheet and restores focus to toggle`,
    closedTasksSnapshot.contentRailOpen === "closed" &&
      closedTasksSnapshot.sheet.role === null &&
      closedTasksSnapshot.focus.isToggle &&
      !closedTasksSnapshot.inert.header &&
      !closedTasksSnapshot.inert.rail &&
      !closedTasksSnapshot.inert.stage,
    JSON.stringify(closedTasksSnapshot),
  );

  await page
    .locator('button[data-shell-destination="cards"]')
    .first()
    .click();
  const cardsAgainReady = await waitForStageReady(page, "cards");
  const cardsOpen = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return snapshot.contentRailOpen === "open" &&
      snapshot.activeDestination === "cards" &&
      snapshot.sheet.role === "dialog" &&
      snapshot.focus.insideSheet &&
      !snapshot.focus.isBody &&
      (snapshot.focus.sheetTarget === "heading" ||
        snapshot.focus.sheetTarget === "close")
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const cardsOpenSnapshot =
    cardsOpen ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label}: cards destination navigation reopens sheet with focus inside before nested checks`,
    cardsAgainReady &&
      cardsOpenSnapshot.contentRailOpen === "open" &&
      cardsOpenSnapshot.activeDestination === "cards" &&
      cardsOpenSnapshot.sheet.role === "dialog" &&
      cardsOpenSnapshot.focus.insideSheet,
    JSON.stringify({ cardsAgainReady, ...cardsOpenSnapshot }),
  );

  const cardsListSnapshot = cardsOpenSnapshot.cardsList;
  checker.check(
    `${label}: Cards list renders rail rows without an initial modal`,
    cardsListSnapshot.listFound &&
      cardsListSnapshot.rowCount > 0 &&
      cardsListSnapshot.decisionRowFound &&
      cardsListSnapshot.decisionRowId !== null &&
      cardsListSnapshot.decisionTitle !== null &&
      cardsListSnapshot.decisionTitle.length > 0 &&
      cardsListSnapshot.decisionType !== null &&
      cardsListSnapshot.decisionType.length > 0 &&
      cardsListSnapshot.decisionStatus !== null &&
      cardsListSnapshot.decisionStatus.length > 0 &&
      !cardsOpenSnapshot.cardModal.found &&
      !cardsListSnapshot.inlineCardHost &&
      !cardsListSnapshot.pagerFound,
    JSON.stringify({
      cardsList: cardsListSnapshot,
      cardModal: cardsOpenSnapshot.cardModal,
    }),
  );

  const decisionRow = page
    .locator('button[data-card-row][data-card-kind="decision"]')
    .first();
  const decisionRowReady = await waitForCondition(page, async () => {
    const ready = await page.evaluate(() => {
      const row = document.querySelector(
        'button[data-card-row][data-card-kind="decision"]',
      );
      if (!(row instanceof HTMLButtonElement) || row.disabled) {
        return false;
      }
      const bounds = row.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    });
    return ready ? true : null;
  }, WAIT_TIMEOUT_MS);
  checker.check(
    `${label} card: decision rail row is available in drawer`,
    decisionRowReady === true,
    JSON.stringify({ decisionRowReady }),
  );
  if (decisionRowReady !== true) {
    return;
  }
  const decisionRowId = cardsListSnapshot.decisionRowId;
  await decisionRow.click();
  const cardModalOpen = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return snapshot.cardModal.found &&
      snapshot.cardModal.visible &&
      snapshot.cardModal.role === "dialog" &&
      snapshot.cardModal.ariaModal === "true" &&
      snapshot.cardModal.topmost &&
      snapshot.focus.insideCardModal &&
      snapshot.contentRailOpen === "open" &&
      snapshot.sheet.role === "dialog"
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const cardOpenedSnapshot =
    cardModalOpen ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} card: rail row opens Card modal dialog with heading semantics`,
    cardOpenedSnapshot.cardModal.found &&
      cardOpenedSnapshot.cardModal.visible &&
      cardOpenedSnapshot.cardModal.role === "dialog" &&
      cardOpenedSnapshot.cardModal.ariaModal === "true" &&
      cardOpenedSnapshot.cardModal.ariaLabelledby !== null &&
      cardOpenedSnapshot.cardModal.ariaLabelledby ===
        cardOpenedSnapshot.cardModal.titleId &&
      cardOpenedSnapshot.cardModal.titleText !== null &&
      cardOpenedSnapshot.cardModal.titleText.length > 0 &&
      cardOpenedSnapshot.cardModal.closeFound &&
      cardOpenedSnapshot.cardModal.closeLabel === "Close Card",
    JSON.stringify({ cardModal: cardOpenedSnapshot.cardModal }),
  );
  checker.check(
    `${label} card: modal contains complete Card host and pinned footer`,
    cardOpenedSnapshot.cardModal.hostFound &&
      cardOpenedSnapshot.cardModal.hostId === decisionRowId &&
      cardOpenedSnapshot.cardModal.footerFound &&
      cardOpenedSnapshot.cardModal.footerInModalFooter &&
      cardOpenedSnapshot.cardModal.withdrawFound,
    JSON.stringify({
      decisionRowId,
      cardModal: cardOpenedSnapshot.cardModal,
    }),
  );
  checker.check(
    `${label} card: modal stacks above the open drawer sheet`,
    cardOpenedSnapshot.cardModal.topmost &&
      cardOpenedSnapshot.contentRailOpen === "open" &&
      cardOpenedSnapshot.sheet.visible &&
      cardOpenedSnapshot.sheet.role === "dialog" &&
      cardOpenedSnapshot.sheet.ariaModal === "true",
    JSON.stringify({
      cardModal: cardOpenedSnapshot.cardModal,
      contentRailOpen: cardOpenedSnapshot.contentRailOpen,
      sheet: cardOpenedSnapshot.sheet,
    }),
  );
  checker.check(
    `${label} card: focus moves inside modal and background is inert`,
    cardOpenedSnapshot.focus.insideCardModal &&
      !cardOpenedSnapshot.focus.isBody &&
      !cardOpenedSnapshot.cardModal.inert &&
      cardOpenedSnapshot.inert.header &&
      cardOpenedSnapshot.inert.rail &&
      cardOpenedSnapshot.inert.stage &&
      cardOpenedSnapshot.inert.cardsHost,
    JSON.stringify({
      focus: cardOpenedSnapshot.focus,
      inert: cardOpenedSnapshot.inert,
      cardModal: cardOpenedSnapshot.cardModal,
    }),
  );

  let cardTabTrapOk = true;
  for (let index = 0; index < 3; index += 1) {
    await page.keyboard.press("Tab");
    const snapshot = await readNarrowModalSnapshot(page);
    if (!snapshot.focus.insideCardModal || snapshot.focus.isBody) {
      cardTabTrapOk = false;
    }
  }
  await page.keyboard.press("Shift+Tab");
  const cardShiftedSnapshot = await readNarrowModalSnapshot(page);
  if (!cardShiftedSnapshot.focus.insideCardModal) {
    cardTabTrapOk = false;
  }
  checker.check(
    `${label} card: Tab and Shift+Tab keep focus inside Card modal`,
    cardTabTrapOk,
    JSON.stringify({ focus: cardShiftedSnapshot.focus }),
  );

  await page.keyboard.press("Escape");
  const cardClosed = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return !snapshot.cardModal.found &&
      snapshot.contentRailOpen === "open" &&
      snapshot.sheet.role === "dialog" &&
      snapshot.sheet.ariaModal === "true" &&
      snapshot.focus.atCardRow &&
      snapshot.focus.cardRowId === decisionRowId &&
      snapshot.focus.insideSheet &&
      !snapshot.focus.isBody &&
      !snapshot.inert.cardsHost
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const cardClosedSnapshot =
    cardClosed ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} card: Escape closes only Card modal and returns focus to originating row`,
    !cardClosedSnapshot.cardModal.found &&
      cardClosedSnapshot.contentRailOpen === "open" &&
      cardClosedSnapshot.sheet.role === "dialog" &&
      cardClosedSnapshot.sheet.ariaModal === "true" &&
      cardClosedSnapshot.focus.atCardRow &&
      cardClosedSnapshot.focus.cardRowId === decisionRowId &&
      cardClosedSnapshot.focus.insideSheet &&
      !cardClosedSnapshot.focus.isBody,
    JSON.stringify({
      cardModal: cardClosedSnapshot.cardModal,
      focus: cardClosedSnapshot.focus,
      contentRailOpen: cardClosedSnapshot.contentRailOpen,
      sheet: cardClosedSnapshot.sheet,
    }),
  );
  checker.check(
    `${label} card: closing Card modal releases card host inert while sheet stays open`,
    !cardClosedSnapshot.inert.cardsHost &&
      cardClosedSnapshot.inert.header &&
      cardClosedSnapshot.inert.rail &&
      cardClosedSnapshot.inert.stage,
    JSON.stringify({ inert: cardClosedSnapshot.inert }),
  );

  await page.keyboard.press("Escape");
  const drawerClosedAfterCard = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return isSheetClosedWithToggleFocus(snapshot) &&
      !snapshot.cardModal.found &&
      !snapshot.withdraw.found
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const drawerClosedAfterCardSnapshot =
    drawerClosedAfterCard ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} card: second Escape closes drawer and restores focus to toggle`,
    drawerClosedAfterCardSnapshot.contentRailOpen === "closed" &&
      drawerClosedAfterCardSnapshot.sheet.role === null &&
      drawerClosedAfterCardSnapshot.sheet.ariaModal === null &&
      drawerClosedAfterCardSnapshot.toggle.ariaExpanded === "false" &&
      drawerClosedAfterCardSnapshot.focus.isToggle &&
      !drawerClosedAfterCardSnapshot.cardModal.found &&
      !drawerClosedAfterCardSnapshot.withdraw.found,
    JSON.stringify(drawerClosedAfterCardSnapshot),
  );
  checker.check(
    `${label} card: closing drawer removes inert from workspace`,
    !drawerClosedAfterCardSnapshot.inert.header &&
      !drawerClosedAfterCardSnapshot.inert.rail &&
      !drawerClosedAfterCardSnapshot.inert.stage &&
      !drawerClosedAfterCardSnapshot.inert.cardsHost,
    JSON.stringify({ inert: drawerClosedAfterCardSnapshot.inert }),
  );

  // Nested Withdraw confirmation dialog above the Card modal.
  await page.locator("[data-content-toggle]").first().click();
  const reopenForWithdraw = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return hasOpenSheetWithFocus(snapshot) ? snapshot : null;
  }, FOCUS_TIMEOUT_MS);
  checker.check(
    `${label} withdraw: toggle reopens drawer before withdraw checks`,
    reopenForWithdraw !== null,
    JSON.stringify(
      reopenForWithdraw ?? (await readNarrowModalSnapshot(page)),
    ),
  );
  if (reopenForWithdraw === null) {
    return;
  }
  const rowForWithdraw = page
    .locator('button[data-card-row][data-card-kind="decision"]')
    .first();
  const rowForWithdrawReady = await waitForCondition(page, async () => {
    const ready = await page.evaluate(() => {
      const row = document.querySelector(
        'button[data-card-row][data-card-kind="decision"]',
      );
      if (!(row instanceof HTMLButtonElement) || row.disabled) {
        return false;
      }
      const bounds = row.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    });
    return ready ? true : null;
  }, WAIT_TIMEOUT_MS);
  if (rowForWithdrawReady !== true) {
    checker.fail(
      `${label} withdraw: decision rail row is available after drawer reopen`,
      JSON.stringify({ rowForWithdrawReady }),
    );
    return;
  }
  await rowForWithdraw.click();
  const cardModalForWithdraw = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return snapshot.cardModal.found &&
      snapshot.cardModal.visible &&
      snapshot.cardModal.role === "dialog" &&
      snapshot.cardModal.ariaModal === "true" &&
      snapshot.cardModal.topmost &&
      snapshot.focus.insideCardModal &&
      snapshot.contentRailOpen === "open" &&
      snapshot.sheet.role === "dialog"
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  checker.check(
    `${label} withdraw: Card modal reopens above drawer before withdraw confirm`,
    cardModalForWithdraw !== null,
    JSON.stringify(
      cardModalForWithdraw ?? (await readNarrowModalSnapshot(page)),
    ),
  );
  if (cardModalForWithdraw === null) {
    return;
  }

  const withdrawOpener = page
    .locator(
      '[data-detail-modal="card"] [data-detail-modal-footer] [data-card-footer] [data-card-withdraw]',
    )
    .first();
  const withdrawReady = await waitForCondition(page, async () => {
    const ready = await page.evaluate(() => {
      const button = document.querySelector(
        '[data-detail-modal="card"] [data-detail-modal-footer] [data-card-footer] [data-card-withdraw]',
      );
      if (!(button instanceof HTMLButtonElement) || button.disabled) {
        return false;
      }
      const bounds = button.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    });
    return ready ? true : null;
  }, WAIT_TIMEOUT_MS);
  checker.check(
    `${label} withdraw: Withdraw trigger is available in Card modal footer`,
    withdrawReady === true,
    JSON.stringify({ withdrawReady }),
  );
  if (withdrawReady !== true) {
    return;
  }
  await withdrawOpener.click();
  const withdrawOpen = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return snapshot.withdraw.found &&
      snapshot.withdraw.visible &&
      snapshot.withdraw.role === "dialog" &&
      snapshot.withdraw.ariaModal === "true" &&
      snapshot.withdraw.topmost &&
      snapshot.cardModal.found &&
      snapshot.cardModal.visible &&
      snapshot.cardModal.inert &&
      snapshot.focus.insideWithdraw &&
      snapshot.contentRailOpen === "open" &&
      snapshot.sheet.role === "dialog"
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const withdrawOpenSnapshot =
    withdrawOpen ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} withdraw: confirm dialog opens with dialog semantics above Card modal and focus inside`,
    withdrawOpenSnapshot.withdraw.found &&
      withdrawOpenSnapshot.withdraw.visible &&
      withdrawOpenSnapshot.withdraw.role === "dialog" &&
      withdrawOpenSnapshot.withdraw.ariaModal === "true" &&
      withdrawOpenSnapshot.withdraw.ariaLabelledby !== null &&
      withdrawOpenSnapshot.focus.insideWithdraw &&
      !withdrawOpenSnapshot.focus.isBody,
    JSON.stringify({
      withdraw: withdrawOpenSnapshot.withdraw,
      focus: withdrawOpenSnapshot.focus,
    }),
  );
  checker.check(
    `${label} withdraw: confirm stacks above Card modal above open drawer sheet`,
    withdrawOpenSnapshot.withdraw.topmost &&
      withdrawOpenSnapshot.cardModal.found &&
      withdrawOpenSnapshot.cardModal.visible &&
      withdrawOpenSnapshot.cardModal.role === "dialog" &&
      withdrawOpenSnapshot.cardModal.inert &&
      withdrawOpenSnapshot.contentRailOpen === "open" &&
      withdrawOpenSnapshot.sheet.visible &&
      withdrawOpenSnapshot.sheet.role === "dialog" &&
      withdrawOpenSnapshot.sheet.ariaModal === "true",
    JSON.stringify({
      withdraw: withdrawOpenSnapshot.withdraw,
      cardModal: withdrawOpenSnapshot.cardModal,
      contentRailOpen: withdrawOpenSnapshot.contentRailOpen,
      sheet: withdrawOpenSnapshot.sheet,
    }),
  );
  checker.check(
    `${label} withdraw: Card modal and workspace stay inert beneath confirm dialog`,
    !withdrawOpenSnapshot.withdraw.inert &&
      withdrawOpenSnapshot.cardModal.inert &&
      withdrawOpenSnapshot.inert.header &&
      withdrawOpenSnapshot.inert.rail &&
      withdrawOpenSnapshot.inert.stage &&
      withdrawOpenSnapshot.inert.cardsHost,
    JSON.stringify({
      withdraw: withdrawOpenSnapshot.withdraw,
      cardModal: withdrawOpenSnapshot.cardModal,
      inert: withdrawOpenSnapshot.inert,
    }),
  );

  let withdrawTabTrapOk = true;
  for (let index = 0; index < 3; index += 1) {
    await page.keyboard.press("Tab");
    const snapshot = await readNarrowModalSnapshot(page);
    if (!snapshot.focus.insideWithdraw || snapshot.focus.isBody) {
      withdrawTabTrapOk = false;
    }
  }
  await page.keyboard.press("Shift+Tab");
  const withdrawShiftedSnapshot = await readNarrowModalSnapshot(page);
  if (!withdrawShiftedSnapshot.focus.insideWithdraw) {
    withdrawTabTrapOk = false;
  }
  checker.check(
    `${label} withdraw: Tab and Shift+Tab keep focus inside confirm dialog`,
    withdrawTabTrapOk,
    JSON.stringify({ focus: withdrawShiftedSnapshot.focus }),
  );

  await page.keyboard.press("Escape");
  const withdrawClosed = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    if (
      snapshot.withdraw.found ||
      !snapshot.cardModal.found ||
      snapshot.cardModal.inert ||
      snapshot.contentRailOpen !== "open" ||
      snapshot.sheet.role !== "dialog" ||
      !snapshot.focus.insideCardModal ||
      snapshot.focus.isBody
    ) {
      return null;
    }
    const openerFocused = await isLocatorFocused(withdrawOpener);
    return openerFocused ? snapshot : null;
  }, FOCUS_TIMEOUT_MS);
  const withdrawClosedSnapshot =
    withdrawClosed ?? (await readNarrowModalSnapshot(page));
  const withdrawOpenerFocused = await isLocatorFocused(withdrawOpener);
  checker.check(
    `${label} withdraw: Escape closes only confirm dialog and keeps Card modal and drawer open`,
    !withdrawClosedSnapshot.withdraw.found &&
      withdrawClosedSnapshot.cardModal.found &&
      withdrawClosedSnapshot.cardModal.visible &&
      withdrawClosedSnapshot.cardModal.role === "dialog" &&
      withdrawClosedSnapshot.cardModal.ariaModal === "true" &&
      withdrawClosedSnapshot.contentRailOpen === "open" &&
      withdrawClosedSnapshot.sheet.role === "dialog" &&
      withdrawClosedSnapshot.sheet.ariaModal === "true",
    JSON.stringify({
      withdraw: withdrawClosedSnapshot.withdraw,
      cardModal: withdrawClosedSnapshot.cardModal,
      contentRailOpen: withdrawClosedSnapshot.contentRailOpen,
      sheet: withdrawClosedSnapshot.sheet,
    }),
  );
  checker.check(
    `${label} withdraw: focus returns to Withdraw trigger inside Card modal`,
    withdrawOpenerFocused &&
      withdrawClosedSnapshot.focus.insideCardModal &&
      withdrawClosedSnapshot.focus.atWithdrawTrigger &&
      !withdrawClosedSnapshot.focus.isBody,
    JSON.stringify({
      withdrawOpenerFocused,
      focus: withdrawClosedSnapshot.focus,
    }),
  );
  checker.check(
    `${label} withdraw: closing confirm releases Card modal inert while card host and sheet background stay inert`,
    !withdrawClosedSnapshot.cardModal.inert &&
      withdrawClosedSnapshot.inert.header &&
      withdrawClosedSnapshot.inert.rail &&
      withdrawClosedSnapshot.inert.stage &&
      withdrawClosedSnapshot.inert.cardsHost,
    JSON.stringify({
      cardModal: withdrawClosedSnapshot.cardModal,
      inert: withdrawClosedSnapshot.inert,
    }),
  );

  const cardCloseControl = page
    .locator('[data-detail-modal="card"] [data-detail-modal-close]')
    .first();
  await cardCloseControl.click();
  const cardClosedByControl = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return !snapshot.cardModal.found &&
      snapshot.contentRailOpen === "open" &&
      snapshot.sheet.role === "dialog" &&
      snapshot.sheet.ariaModal === "true" &&
      snapshot.focus.atCardRow &&
      snapshot.focus.cardRowId === decisionRowId &&
      snapshot.focus.insideSheet &&
      !snapshot.focus.isBody &&
      !snapshot.inert.cardsHost
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const cardClosedByControlSnapshot =
    cardClosedByControl ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} card: Close Card control closes modal and returns focus to originating row`,
    !cardClosedByControlSnapshot.cardModal.found &&
      cardClosedByControlSnapshot.contentRailOpen === "open" &&
      cardClosedByControlSnapshot.sheet.role === "dialog" &&
      cardClosedByControlSnapshot.sheet.ariaModal === "true" &&
      cardClosedByControlSnapshot.focus.atCardRow &&
      cardClosedByControlSnapshot.focus.cardRowId === decisionRowId &&
      cardClosedByControlSnapshot.focus.insideSheet &&
      !cardClosedByControlSnapshot.focus.isBody,
    JSON.stringify({
      cardModal: cardClosedByControlSnapshot.cardModal,
      focus: cardClosedByControlSnapshot.focus,
      contentRailOpen: cardClosedByControlSnapshot.contentRailOpen,
      sheet: cardClosedByControlSnapshot.sheet,
    }),
  );
  checker.check(
    `${label} card: Close Card control releases card host inert while sheet stays open`,
    !cardClosedByControlSnapshot.inert.cardsHost &&
      cardClosedByControlSnapshot.inert.header &&
      cardClosedByControlSnapshot.inert.rail &&
      cardClosedByControlSnapshot.inert.stage,
    JSON.stringify({ inert: cardClosedByControlSnapshot.inert }),
  );

  await page.keyboard.press("Escape");
  const closedAfterWithdraw = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return isSheetClosedWithToggleFocus(snapshot) &&
      !snapshot.cardModal.found &&
      !snapshot.withdraw.found
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const closedAfterWithdrawSnapshot =
    closedAfterWithdraw ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} withdraw: Escape closes drawer and restores focus to toggle after modal closes`,
    closedAfterWithdrawSnapshot.contentRailOpen === "closed" &&
      closedAfterWithdrawSnapshot.sheet.role === null &&
      closedAfterWithdrawSnapshot.sheet.ariaModal === null &&
      closedAfterWithdrawSnapshot.toggle.ariaExpanded === "false" &&
      closedAfterWithdrawSnapshot.focus.isToggle &&
      !closedAfterWithdrawSnapshot.cardModal.found &&
      !closedAfterWithdrawSnapshot.withdraw.found,
    JSON.stringify(closedAfterWithdrawSnapshot),
  );
  checker.check(
    `${label} withdraw: closing drawer removes inert from workspace`,
    !closedAfterWithdrawSnapshot.inert.header &&
      !closedAfterWithdrawSnapshot.inert.rail &&
      !closedAfterWithdrawSnapshot.inert.stage &&
      !closedAfterWithdrawSnapshot.inert.cardsHost,
    JSON.stringify({ inert: closedAfterWithdrawSnapshot.inert }),
  );
}

export const narrowModalStackSuite: BrowserSuite = {
  name: "narrow-modal-stack",
  async run(context: BrowserSuiteContext): Promise<SuiteReport> {
    const checker = createChecker("narrow-modal-stack");
    try {
      await withApp(
        context,
        checker,
        LABEL,
        { viewport: VIEWPORT },
        async (handle) => {
          await runNarrowModalStackChecks(handle.page, checker, LABEL);
        },
      );
    } catch (error) {
      checker.fail(
        "narrow-modal-stack suite unexpected error",
        error instanceof Error ? error.message : String(error),
      );
    }
    return checker.report;
  },
};
