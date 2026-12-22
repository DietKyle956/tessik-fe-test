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

interface FocusSnapshot {
  tag: string | null;
  id: string | null;
  isBody: boolean;
  insideSheet: boolean;
  atSheetHeading: boolean;
  atSheetClose: boolean;
  isToggle: boolean;
  insideExpanded: boolean;
  insideWithdraw: boolean;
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
  expanded: DialogSnapshot;
  withdraw: DialogSnapshot;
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
    const expanded = document.querySelector("[data-expanded-body]");
    const withdraw = document.querySelector("[data-withdraw-confirm-dialog]");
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
      expanded: describeDialog("[data-expanded-body]"),
      withdraw: describeDialog("[data-withdraw-confirm-dialog]"),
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
        insideExpanded:
          expanded !== null && active !== null && expanded.contains(active),
        insideWithdraw:
          withdraw !== null && active !== null && withdraw.contains(active),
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

  // Nested Expanded Card dialog Escape ownership.
  const expandOpener = page.locator("[data-card-expand]").first();
  const expandReady = await waitForCondition(page, async () => {
    const ready = await page.evaluate(() => {
      const button = document.querySelector("[data-card-expand]");
      return button instanceof HTMLButtonElement && !button.disabled;
    });
    return ready ? true : null;
  }, WAIT_TIMEOUT_MS);
  checker.check(
    `${label} expanded: Expand trigger is available in drawer`,
    expandReady === true,
    JSON.stringify({ expandReady }),
  );
  if (expandReady !== true) {
    return;
  }
  await expandOpener.click();
  const expandedOpen = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return snapshot.expanded.found &&
      snapshot.expanded.visible &&
      snapshot.expanded.role === "dialog" &&
      snapshot.expanded.ariaModal === "true" &&
      snapshot.focus.insideExpanded &&
      snapshot.contentRailOpen === "open" &&
      snapshot.sheet.role === "dialog"
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const expandedSnapshot =
    expandedOpen ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} expanded: nested dialog opens with dialog semantics`,
    expandedSnapshot.expanded.found &&
      expandedSnapshot.expanded.visible &&
      expandedSnapshot.expanded.role === "dialog" &&
      expandedSnapshot.expanded.ariaModal === "true",
    JSON.stringify({ expanded: expandedSnapshot.expanded }),
  );
  checker.check(
    `${label} expanded: focus moves inside expanded dialog`,
    expandedSnapshot.focus.insideExpanded,
    JSON.stringify({ focus: expandedSnapshot.focus }),
  );
  checker.check(
    `${label} expanded: drawer remains open as dialog beneath expanded dialog`,
    expandedSnapshot.contentRailOpen === "open" &&
      expandedSnapshot.sheet.role === "dialog" &&
      expandedSnapshot.sheet.ariaModal === "true",
    JSON.stringify({
      contentRailOpen: expandedSnapshot.contentRailOpen,
      sheet: expandedSnapshot.sheet,
    }),
  );
  checker.check(
    `${label} expanded: header, rail, and stage remain inert`,
    expandedSnapshot.inert.header &&
      expandedSnapshot.inert.rail &&
      expandedSnapshot.inert.stage,
    JSON.stringify({ inert: expandedSnapshot.inert }),
  );
  checker.check(
    `${label} expanded: card host behind expanded dialog is inert`,
    expandedSnapshot.inert.cardsHost,
    JSON.stringify({ inert: expandedSnapshot.inert }),
  );

  let expandedTabTrapOk = true;
  for (let index = 0; index < 2; index += 1) {
    await page.keyboard.press("Tab");
    const snapshot = await readNarrowModalSnapshot(page);
    if (!snapshot.focus.insideExpanded) {
      expandedTabTrapOk = false;
    }
  }
  await page.keyboard.press("Shift+Tab");
  const shiftedSnapshot = await readNarrowModalSnapshot(page);
  if (!shiftedSnapshot.focus.insideExpanded) {
    expandedTabTrapOk = false;
  }
  checker.check(
    `${label} expanded: Tab and Shift+Tab keep focus inside expanded dialog`,
    expandedTabTrapOk,
    JSON.stringify({ focus: shiftedSnapshot.focus }),
  );

  await page.keyboard.press("Escape");
  const expandedClosed = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    if (
      snapshot.expanded.found ||
      snapshot.contentRailOpen !== "open" ||
      snapshot.sheet.role !== "dialog" ||
      !snapshot.focus.insideSheet ||
      snapshot.focus.isBody
    ) {
      return null;
    }
    const openerFocused = await isLocatorFocused(expandOpener);
    return openerFocused ? snapshot : null;
  }, FOCUS_TIMEOUT_MS);
  const expandedClosedSnapshot =
    expandedClosed ?? (await readNarrowModalSnapshot(page));
  const expandedOpenerFocused = await isLocatorFocused(expandOpener);
  checker.check(
    `${label} expanded: Escape closes only expanded dialog and keeps drawer open`,
    !expandedClosedSnapshot.expanded.found &&
      expandedClosedSnapshot.contentRailOpen === "open" &&
      expandedClosedSnapshot.sheet.role === "dialog" &&
      expandedClosedSnapshot.sheet.ariaModal === "true",
    JSON.stringify({
      expanded: expandedClosedSnapshot.expanded,
      contentRailOpen: expandedClosedSnapshot.contentRailOpen,
      sheet: expandedClosedSnapshot.sheet,
    }),
  );
  checker.check(
    `${label} expanded: focus returns to Expand trigger that opened dialog`,
    expandedOpenerFocused &&
      expandedClosedSnapshot.focus.insideSheet &&
      !expandedClosedSnapshot.focus.isBody,
    JSON.stringify({
      expandedOpenerFocused,
      focus: expandedClosedSnapshot.focus,
    }),
  );
  checker.check(
    `${label} expanded: header, rail, and stage stay inert after nested Escape`,
    expandedClosedSnapshot.inert.header &&
      expandedClosedSnapshot.inert.rail &&
      expandedClosedSnapshot.inert.stage,
    JSON.stringify({ inert: expandedClosedSnapshot.inert }),
  );
  checker.check(
    `${label} expanded: card host inert is released after nested dialog closes`,
    !expandedClosedSnapshot.inert.cardsHost,
    JSON.stringify({ inert: expandedClosedSnapshot.inert }),
  );

  await page.keyboard.press("Escape");
  const drawerClosedAfterExpanded = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return snapshot.contentRailOpen === "closed" &&
      snapshot.sheet.role === null &&
      snapshot.sheet.ariaModal === null &&
      !snapshot.expanded.found &&
      snapshot.focus.isToggle &&
      !snapshot.inert.header &&
      !snapshot.inert.rail &&
      !snapshot.inert.stage &&
      !snapshot.inert.cardsHost
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const drawerClosedSnapshot =
    drawerClosedAfterExpanded ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} expanded: second Escape closes drawer and restores focus to toggle`,
    drawerClosedSnapshot.contentRailOpen === "closed" &&
      drawerClosedSnapshot.sheet.role === null &&
      drawerClosedSnapshot.sheet.ariaModal === null &&
      drawerClosedSnapshot.focus.isToggle &&
      drawerClosedSnapshot.focus.sheetTarget === null &&
      !drawerClosedSnapshot.expanded.found,
    JSON.stringify(drawerClosedSnapshot),
  );
  checker.check(
    `${label} expanded: closing drawer removes inert from workspace`,
    !drawerClosedSnapshot.inert.header &&
      !drawerClosedSnapshot.inert.rail &&
      !drawerClosedSnapshot.inert.stage &&
      !drawerClosedSnapshot.inert.cardsHost,
    JSON.stringify({ inert: drawerClosedSnapshot.inert }),
  );

  // Nested Withdraw confirmation dialog Escape ownership.
  await page.locator("[data-content-toggle]").first().click();
  const withdrawDrawerOpen = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return hasOpenSheetWithFocus(snapshot) ? snapshot : null;
  }, FOCUS_TIMEOUT_MS);
  checker.check(
    `${label} withdraw: toggle reopens drawer before withdraw checks`,
    withdrawDrawerOpen !== null,
    JSON.stringify(
      withdrawDrawerOpen ?? (await readNarrowModalSnapshot(page)),
    ),
  );
  if (withdrawDrawerOpen === null) {
    return;
  }

  const withdrawOpener = page.locator("[data-card-withdraw]").first();
  const withdrawReady = await waitForCondition(page, async () => {
    const ready = await page.evaluate(() => {
      const button = document.querySelector("[data-card-withdraw]");
      if (!(button instanceof HTMLButtonElement) || button.disabled) {
        return false;
      }
      const bounds = button.getBoundingClientRect();
      return bounds.width > 0 && bounds.height > 0;
    });
    return ready ? true : null;
  }, WAIT_TIMEOUT_MS);
  checker.check(
    `${label} withdraw: Withdraw trigger is available in drawer`,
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
      snapshot.focus.insideWithdraw &&
      snapshot.contentRailOpen === "open" &&
      snapshot.sheet.role === "dialog"
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const withdrawOpenSnapshot =
    withdrawOpen ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} withdraw: confirm dialog opens with dialog semantics and focus inside`,
    withdrawOpenSnapshot.withdraw.found &&
      withdrawOpenSnapshot.withdraw.visible &&
      withdrawOpenSnapshot.withdraw.role === "dialog" &&
      withdrawOpenSnapshot.withdraw.ariaModal === "true" &&
      withdrawOpenSnapshot.focus.insideWithdraw,
    JSON.stringify({
      withdraw: withdrawOpenSnapshot.withdraw,
      focus: withdrawOpenSnapshot.focus,
    }),
  );
  checker.check(
    `${label} withdraw: drawer remains open and background stays inert beneath confirm dialog`,
    withdrawOpenSnapshot.contentRailOpen === "open" &&
      withdrawOpenSnapshot.sheet.role === "dialog" &&
      withdrawOpenSnapshot.inert.header &&
      withdrawOpenSnapshot.inert.rail &&
      withdrawOpenSnapshot.inert.stage &&
      withdrawOpenSnapshot.inert.cardsHost,
    JSON.stringify({
      contentRailOpen: withdrawOpenSnapshot.contentRailOpen,
      sheet: withdrawOpenSnapshot.sheet,
      inert: withdrawOpenSnapshot.inert,
    }),
  );

  await page.keyboard.press("Escape");
  const withdrawClosed = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    if (
      snapshot.withdraw.found ||
      snapshot.contentRailOpen !== "open" ||
      snapshot.sheet.role !== "dialog" ||
      !snapshot.focus.insideSheet ||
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
    `${label} withdraw: Escape closes confirm dialog and keeps drawer open`,
    !withdrawClosedSnapshot.withdraw.found &&
      withdrawClosedSnapshot.contentRailOpen === "open" &&
      withdrawClosedSnapshot.sheet.role === "dialog" &&
      withdrawClosedSnapshot.sheet.ariaModal === "true",
    JSON.stringify({
      withdraw: withdrawClosedSnapshot.withdraw,
      contentRailOpen: withdrawClosedSnapshot.contentRailOpen,
      sheet: withdrawClosedSnapshot.sheet,
    }),
  );
  checker.check(
    `${label} withdraw: focus returns to Withdraw trigger that opened dialog`,
    withdrawOpenerFocused &&
      withdrawClosedSnapshot.focus.insideSheet &&
      !withdrawClosedSnapshot.focus.isBody,
    JSON.stringify({
      withdrawOpenerFocused,
      focus: withdrawClosedSnapshot.focus,
    }),
  );
  checker.check(
    `${label} withdraw: sheet stays inert and card host inert is released after nested Escape`,
    withdrawClosedSnapshot.inert.header &&
      withdrawClosedSnapshot.inert.rail &&
      withdrawClosedSnapshot.inert.stage &&
      !withdrawClosedSnapshot.inert.cardsHost,
    JSON.stringify({ inert: withdrawClosedSnapshot.inert }),
  );

  await page.keyboard.press("Escape");
  const closedAfterWithdraw = await waitForCondition(page, async () => {
    const snapshot = await readNarrowModalSnapshot(page);
    return snapshot.contentRailOpen === "closed" &&
      snapshot.sheet.role === null &&
      snapshot.sheet.ariaModal === null &&
      !snapshot.withdraw.found &&
      snapshot.focus.isToggle &&
      !snapshot.inert.header &&
      !snapshot.inert.rail &&
      !snapshot.inert.stage
      ? snapshot
      : null;
  }, FOCUS_TIMEOUT_MS);
  const closedAfterWithdrawSnapshot =
    closedAfterWithdraw ?? (await readNarrowModalSnapshot(page));
  checker.check(
    `${label} withdraw: second Escape closes drawer and restores focus to toggle`,
    closedAfterWithdrawSnapshot.contentRailOpen === "closed" &&
      closedAfterWithdrawSnapshot.sheet.role === null &&
      closedAfterWithdrawSnapshot.toggle.ariaExpanded === "false" &&
      closedAfterWithdrawSnapshot.focus.isToggle &&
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
