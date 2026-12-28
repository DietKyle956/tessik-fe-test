import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import { SEED_IDS, SEED_TEXT } from "../lib/seed";
import type {
  AppPageHandle,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
  SuiteReport,
} from "../lib/types";

type ViewName = "cards" | "tasks" | "activity" | "conversation" | "settings";

const VIEW_HEADINGS: Record<ViewName, string> = {
  cards: "Cards",
  tasks: "Tasks",
  activity: "Activity",
  conversation: "Conversation",
  settings: "Settings",
};

const RAIL_DESTINATIONS = ["cards", "tasks", "activity", "settings"] as const;

const SETTINGS_SECTIONS = [
  "general",
  "modelRoles",
  "providers",
  "projects",
  "devices",
  "data",
] as const;

const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

const STAGE_SELECTORS: Record<ViewName, string> = {
  cards: "[data-cards-stage]",
  tasks: "[data-tasks-stage]",
  activity: "[data-activity-stage]",
  conversation: "[data-conversation-stage]",
  settings: "[data-settings-stage]",
};

const STAGE_LOADING_SELECTORS: Record<ViewName, readonly string[]> = {
  cards: ["[data-cards-loading]", "[data-card-loading]"],
  tasks: ["[data-tasks-loading]"],
  activity: ["[data-activity-loading]"],
  conversation: ["[data-conversation-loading]"],
  settings: ["[data-settings-loading]"],
};

const CARD_MODAL_SELECTOR = '[data-detail-modal="card"]';
const CARD_CLOSE_SELECTOR = "[data-detail-modal-close]";
const CARD_WITHDRAW_CONFIRM_SELECTOR = "[data-withdraw-confirm-dialog]";
const TASK_MODAL_SELECTOR = '[data-detail-modal="task"]';
const TASK_CLOSE_SELECTOR = `${TASK_MODAL_SELECTOR} [data-detail-modal-close]`;

const CONVERSATION_TIMESTAMP_FIXTURE = {
  citizenMessageId: "0190d8f0-0000-7000-8000-000000000502",
  mindMessageId: "0190d8f0-0000-7000-8000-000000000504",
  untimestampedMessageId: "0190d8f0-0000-7000-8000-000000000508",
  markerEntryId: "0190d8f0-0000-7000-8000-000000000505",
  citizenCreatedAt: new Date("2026-12-20T10:00:00.000Z").toISOString(),
  mindCreatedAt: new Date("2026-12-20T11:30:00.000Z").toISOString(),
} as const;

interface ActiveElementInfo {
  tag: string;
  focusId: number;
  shellDestination: string | null;
  projectFocus: boolean;
  openConversation: boolean;
  composerInput: boolean;
  composerSend: boolean;
  cardFindOpen: boolean;
  cardFindInput: boolean;
  historyToggle: boolean;
  cardRow: boolean;
  cardRowId: string | null;
  cardWithdraw: boolean;
  cardAction: boolean;
  cardId: string | null;
  taskFilter: string | null;
  taskId: string | null;
  taskTab: string | null;
  activityLine: boolean;
  settingsTab: string | null;
  settingsHubInput: boolean;
  settingsErase: boolean;
  heading: boolean;
  hasVisibleFocusRing: boolean;
  inDialog: boolean;
  inUnderlyingWorkspace: boolean;
}

interface TabTraversal {
  entries: ActiveElementInfo[];
  cycleDetected: boolean;
}

interface CardModalSnapshot {
  role: string | null;
  ariaModal: string | null;
  labelledBy: string | null;
  labelText: string;
  titleText: string;
  hostCardId: string | null;
  closePresent: boolean;
  closeText: string;
  currentRowId: string | null;
  focusInside: boolean;
  headerInert: boolean;
  modalInert: boolean;
  footerInModalFooter: boolean;
}

interface TaskModalSnapshot {
  role: string | null;
  ariaModal: string | null;
  labelledBy: string | null;
  labelText: string;
  titleText: string;
  taskKey: string | null;
  closePresent: boolean;
  closeText: string;
  currentRowId: string | null;
  detailPresent: boolean;
  focusInside: boolean;
  headerInert: boolean;
  modalInert: boolean;
}

interface Requirement {
  label: string;
  predicate: (entry: ActiveElementInfo) => boolean;
}

interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string; failureSummary: string }>;
}

async function waitForCondition<T>(
  page: Page,
  condition: () => Promise<T | null | undefined | false>,
  timeoutMs = 5000,
  intervalMs = 40,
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
    await page.waitForTimeout(intervalMs);
  }
  return null;
}

async function waitForVisible(
  page: Page,
  selector: string,
  timeoutMs = 10000,
): Promise<boolean> {
  try {
    await page
      .locator(selector)
      .first()
      .waitFor({ state: "visible", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function waitForDetached(
  page: Page,
  selector: string,
  timeoutMs = 5000,
): Promise<boolean> {
  try {
    await page
      .locator(selector)
      .first()
      .waitFor({ state: "detached", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function waitForNoSelector(
  page: Page,
  selector: string,
  timeoutMs = 8000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await page.locator(selector).count()) === 0) {
      return true;
    }
    await page.waitForTimeout(60);
  }
  return (await page.locator(selector).count()) === 0;
}

async function readCardModalSnapshot(
  page: Page,
): Promise<CardModalSnapshot | null> {
  return await page.evaluate(() => {
    const modal = document.querySelector('[data-detail-modal="card"]');
    if (!(modal instanceof HTMLElement)) {
      return null;
    }
    const host = modal.querySelector(".card-host[data-card-id]");
    const title = modal.querySelector("h2[data-card-title]");
    const close = modal.querySelector("[data-detail-modal-close]");
    const footer = modal.querySelector(
      "[data-detail-modal-footer] footer.card-footer[data-card-footer]",
    );
    const labelledBy = modal.getAttribute("aria-labelledby");
    const label =
      labelledBy === null ? null : document.getElementById(labelledBy);
    const active = document.activeElement;
    const currentRow = document.querySelector(
      'button[data-card-row][aria-current="true"]',
    );
    const header = document.querySelector("header.shell-header");
    const isInert = (element: Element | null): boolean =>
      element !== null &&
      (element.hasAttribute("inert") || element.closest("[inert]") !== null);
    return {
      role: modal.getAttribute("role"),
      ariaModal: modal.getAttribute("aria-modal"),
      labelledBy,
      labelText:
        label instanceof HTMLElement ? (label.textContent ?? "").trim() : "",
      titleText:
        title instanceof HTMLElement ? (title.textContent ?? "").trim() : "",
      hostCardId:
        host instanceof HTMLElement ? host.getAttribute("data-card-id") : null,
      closePresent: close instanceof HTMLElement,
      closeText:
        close instanceof HTMLElement ? (close.textContent ?? "").trim() : "",
      currentRowId:
        currentRow instanceof HTMLElement
          ? currentRow.getAttribute("data-card-id")
          : null,
      focusInside:
        active !== null && modal.contains(active),
      headerInert: isInert(header),
      modalInert: isInert(modal),
      footerInModalFooter: footer instanceof HTMLElement,
    };
  });
}

async function waitForCardModalSnapshot(
  page: Page,
  expected: { cardId?: string; title?: string } = {},
  timeoutMs = 5000,
): Promise<CardModalSnapshot | null> {
  return await waitForCondition(page, async () => {
    const snapshot = await readCardModalSnapshot(page);
    if (snapshot === null) {
      return null;
    }
    if (
      expected.cardId !== undefined &&
      snapshot.hostCardId !== expected.cardId
    ) {
      return null;
    }
    if (
      expected.title !== undefined &&
      snapshot.titleText !== expected.title
    ) {
      return null;
    }
    if (!snapshot.focusInside || snapshot.modalInert) {
      return null;
    }
    return snapshot;
  }, timeoutMs);
}

async function closeCardModalWithButton(
  page: Page,
  timeoutMs = 3000,
): Promise<boolean> {
  const close = page.locator(CARD_CLOSE_SELECTOR).first();
  if ((await close.count()) === 0) {
    return false;
  }
  await close.click({ timeout: 2000 }).catch(() => undefined);
  return await waitForDetached(page, CARD_MODAL_SELECTOR, timeoutMs);
}

async function ensureCardModalClosed(page: Page): Promise<boolean> {
  const confirm = page.locator(CARD_WITHDRAW_CONFIRM_SELECTOR);
  if ((await confirm.count()) > 0) {
    await page.keyboard.press("Escape").catch(() => undefined);
    await waitForDetached(page, CARD_WITHDRAW_CONFIRM_SELECTOR, 2000);
  }
  if ((await page.locator(CARD_MODAL_SELECTOR).count()) > 0) {
    const close = page.locator(CARD_CLOSE_SELECTOR).first();
    let closed = false;
    if ((await close.count()) > 0) {
      await close.click({ timeout: 2000 }).catch(() => undefined);
      closed = await waitForDetached(page, CARD_MODAL_SELECTOR, 2000);
    }
    if (!closed) {
      await page.keyboard.press("Escape").catch(() => undefined);
      closed = await waitForDetached(page, CARD_MODAL_SELECTOR, 2000);
    }
  }
  return await waitForDetached(page, CARD_MODAL_SELECTOR, 3000);
}

async function readTaskModalSnapshot(
  page: Page,
): Promise<TaskModalSnapshot | null> {
  return await page.evaluate(() => {
    const modal = document.querySelector('[data-detail-modal="task"]');
    if (!(modal instanceof HTMLElement)) {
      return null;
    }
    const title = modal.querySelector("h2");
    const close = modal.querySelector("[data-detail-modal-close]");
    const labelledBy = modal.getAttribute("aria-labelledby");
    const label =
      labelledBy === null ? null : document.getElementById(labelledBy);
    const active = document.activeElement;
    const currentRow = document.querySelector(
      'button[data-task-id][aria-current="true"]',
    );
    const header = document.querySelector("header.shell-header");
    const isInert = (element: Element | null): boolean =>
      element !== null &&
      (element.hasAttribute("inert") || element.closest("[inert]") !== null);
    return {
      role: modal.getAttribute("role"),
      ariaModal: modal.getAttribute("aria-modal"),
      labelledBy,
      labelText:
        label instanceof HTMLElement ? (label.textContent ?? "").trim() : "",
      titleText:
        title instanceof HTMLElement ? (title.textContent ?? "").trim() : "",
      taskKey:
        modal.querySelector("[data-task-detail-key]")?.textContent?.trim() ??
        null,
      closePresent: close instanceof HTMLElement,
      closeText:
        close instanceof HTMLElement ? (close.textContent ?? "").trim() : "",
      currentRowId:
        currentRow instanceof HTMLElement
          ? currentRow.getAttribute("data-task-id")
          : null,
      detailPresent: modal.querySelector("[data-task-detail]") !== null,
      focusInside: active !== null && modal.contains(active),
      headerInert: isInert(header),
      modalInert: isInert(modal),
    };
  });
}

async function waitForTaskModalSnapshot(
  page: Page,
  expected: { taskId?: string; title?: string } = {},
  timeoutMs = 5000,
): Promise<TaskModalSnapshot | null> {
  return await waitForCondition(page, async () => {
    const snapshot = await readTaskModalSnapshot(page);
    if (snapshot === null) {
      return null;
    }
    if (
      expected.taskId !== undefined &&
      snapshot.currentRowId !== expected.taskId
    ) {
      return null;
    }
    if (
      expected.taskId !== undefined &&
      snapshot.labelText.length === 0
    ) {
      return null;
    }
    if (expected.title !== undefined && snapshot.titleText !== expected.title) {
      return null;
    }
    if (
      !snapshot.focusInside ||
      snapshot.modalInert ||
      !snapshot.detailPresent
    ) {
      return null;
    }
    return snapshot;
  }, timeoutMs);
}

async function closeTaskModalWithButton(
  page: Page,
  timeoutMs = 3000,
): Promise<boolean> {
  const close = page.locator(TASK_CLOSE_SELECTOR).first();
  if ((await close.count()) === 0) {
    return false;
  }
  await close.click({ timeout: 2000 }).catch(() => undefined);
  return await waitForDetached(page, TASK_MODAL_SELECTOR, timeoutMs);
}

async function ensureTaskModalClosed(page: Page): Promise<boolean> {
  if ((await page.locator(TASK_MODAL_SELECTOR).count()) > 0) {
    const close = page.locator(TASK_CLOSE_SELECTOR).first();
    let closed = false;
    if ((await close.count()) > 0) {
      await close.click({ timeout: 2000 }).catch(() => undefined);
      closed = await waitForDetached(page, TASK_MODAL_SELECTOR, 2500);
    }
    if (!closed) {
      await page.keyboard.press("Escape").catch(() => undefined);
      closed = await waitForDetached(page, TASK_MODAL_SELECTOR, 2500);
    }
  }
  return await waitForDetached(page, TASK_MODAL_SELECTOR, 3000);
}

async function waitForStageReady(
  page: Page,
  view: ViewName,
): Promise<boolean> {
  const sectionReady = await waitForVisible(
    page,
    `section[data-shell-destination="${view}"]`,
    10000,
  );
  if (!sectionReady) {
    return false;
  }
  const stageReady = await waitForVisible(
    page,
    STAGE_SELECTORS[view],
    10000,
  );
  if (!stageReady) {
    return false;
  }
  for (const selector of STAGE_LOADING_SELECTORS[view]) {
    await waitForNoSelector(page, selector, 8000);
  }
  await page.waitForTimeout(60);
  return true;
}

async function navigateViaRail(page: Page, view: ViewName): Promise<boolean> {
  if (view === "conversation") {
    await page.locator("button[data-open-conversation]").first().click();
  } else {
    await page
      .locator(`button[data-shell-destination="${view}"]`)
      .first()
      .click();
  }
  return await waitForStageReady(page, view);
}

async function waitForSettingsReady(page: Page): Promise<boolean> {
  const stageVisible = await waitForVisible(page, "[data-settings-stage]", 10000);
  if (!stageVisible) {
    return false;
  }
  await waitForNoSelector(page, "[data-settings-loading]", 8000);
  if ((await page.locator("[data-settings-error]").count()) > 0) {
    return false;
  }
  const tabCount = await page.locator("[data-settings-tab]").count();
  return tabCount === SETTINGS_SECTIONS.length;
}

async function openSettingsSection(
  page: Page,
  section: (typeof SETTINGS_SECTIONS)[number],
): Promise<boolean> {
  const tab = page.locator(`[data-settings-tab="${section}"]`).first();
  if ((await tab.count()) === 0) {
    return false;
  }
  await tab.click();
  const opened = await waitForCondition(page, async () => {
    const panel = page.locator(`[data-settings-panel="${section}"]`).first();
    const content = page
      .locator(`[data-settings-section-content="${section}"]`)
      .first();
    if ((await panel.count()) === 0 || (await content.count()) === 0) {
      return false;
    }
    return (await panel.isVisible()) && (await content.isVisible());
  }, 8000);
  await page.waitForTimeout(80);
  return opened === true;
}

async function activeElementInfo(page: Page): Promise<ActiveElementInfo> {
  return await page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) {
      return {
        tag: "none",
        focusId: 0,
        shellDestination: null,
        projectFocus: false,
        openConversation: false,
        composerInput: false,
        composerSend: false,
        cardFindOpen: false,
        cardFindInput: false,
        historyToggle: false,
        cardRow: false,
        cardRowId: null,
        cardWithdraw: false,
        cardAction: false,
        cardId: null,
        taskFilter: null,
        taskId: null,
        taskTab: null,
        activityLine: false,
        settingsTab: null,
        settingsHubInput: false,
        settingsErase: false,
        heading: false,
        hasVisibleFocusRing: false,
        inDialog: false,
        inUnderlyingWorkspace: false,
      };
    }
    const scope = window as unknown as {
      __tessikA11yFocusMap?: WeakMap<Element, number>;
      __tessikA11yFocusSeq?: number;
    };
    const focusMap =
      scope.__tessikA11yFocusMap ?? new WeakMap<Element, number>();
    scope.__tessikA11yFocusMap = focusMap;
    let focusId = focusMap.get(el);
    if (focusId === undefined) {
      scope.__tessikA11yFocusSeq = (scope.__tessikA11yFocusSeq ?? 0) + 1;
      focusId = scope.__tessikA11yFocusSeq;
      focusMap.set(el, focusId);
    }
    const style = getComputedStyle(el);
    const outlineWidth = Number.parseFloat(style.outlineWidth);
    const outlineOk =
      style.outlineStyle !== "none" &&
      !Number.isNaN(outlineWidth) &&
      outlineWidth >= 2;
    const shadowOk =
      style.boxShadow !== "none" && style.boxShadow.trim().length > 0;
    const card =
      el.closest("[data-card-id]") ??
      el
        .closest('[data-detail-modal="card"]')
        ?.querySelector(".card-host[data-card-id]") ??
      null;
    return {
      tag: el.tagName.toLowerCase(),
      focusId,
      shellDestination: el.getAttribute("data-shell-destination"),
      projectFocus: el.matches("select[data-project-focus]"),
      openConversation: el.matches("button[data-open-conversation]"),
      composerInput: el.matches("textarea[data-composer-input]"),
      composerSend: el.matches("button.app-composer-send"),
      cardFindOpen: el.matches("[data-card-find-open]"),
      cardFindInput: el.matches("[data-card-find-input]"),
      historyToggle: el.matches("[data-history-toggle]"),
      cardRow: el.matches("button[data-card-row]"),
      cardRowId: el.matches("button[data-card-row]")
        ? el.getAttribute("data-card-id")
        : null,
      cardWithdraw: el.matches("[data-card-withdraw]"),
      cardAction: el.matches("[data-card-action]"),
      cardId: card === null ? null : card.getAttribute("data-card-id"),
      taskFilter: el.getAttribute("data-task-filter"),
      taskId: el.getAttribute("data-task-id"),
      taskTab: el.getAttribute("data-task-tab"),
      activityLine: el.matches(
        "button[data-activity-line][data-activity-id]",
      ),
      settingsTab: el.getAttribute("data-settings-tab"),
      settingsHubInput: el.matches("[data-settings-hub-name-input]"),
      settingsErase: el.matches("[data-settings-erase]"),
      heading:
        el.tagName.toLowerCase() === "h1" && el.id === "shell-stage-heading",
      hasVisibleFocusRing: outlineOk || shadowOk,
      inDialog: el.closest('[role="dialog"]') !== null,
      inUnderlyingWorkspace:
        el.closest(".shell-stage, .shell-content-sheet") !== null,
    };
  });
}

async function waitForSettingsHeadingFocus(
  page: Page,
  timeoutMs = 1500,
): Promise<boolean> {
  const focused = await waitForCondition(
    page,
    async () =>
      await page.evaluate(() => {
        const active = document.activeElement;
        const dialog = document.querySelector("section[data-settings-dialog]");
        return (
          active instanceof HTMLElement &&
          active.id === "shell-stage-heading" &&
          dialog !== null &&
          dialog.contains(active)
        );
      }),
    timeoutMs,
  );
  return focused === true;
}

async function resetFocusToStart(page: Page): Promise<void> {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
  });
  try {
    await page.locator(".shell-brand").first().click({
      position: { x: 2, y: 2 },
      timeout: 2000,
    });
  } catch {
    await page.evaluate(() => {
      document.body.focus();
    });
  }
}

async function collectTabTraversal(
  page: Page,
  maxSteps = 160,
): Promise<TabTraversal> {
  const entries: ActiveElementInfo[] = [];
  let firstFocusId: number | null = null;
  let cycleDetected = false;
  for (let step = 0; step < maxSteps; step += 1) {
    await page.keyboard.press("Tab");
    const info = await activeElementInfo(page);
    if (info.tag === "body" || info.tag === "html" || info.tag === "none") {
      continue;
    }
    if (firstFocusId === null) {
      firstFocusId = info.focusId;
    } else if (info.focusId === firstFocusId && entries.length > 2) {
      cycleDetected = true;
      break;
    }
    entries.push(info);
  }
  return { entries, cycleDetected };
}

function validateTraversal(
  checker: Checker,
  view: ViewName,
  traversal: TabTraversal,
  required: readonly Requirement[],
): void {
  const missing: string[] = [];
  const missingRing: string[] = [];
  for (const requirement of required) {
    const match = traversal.entries.find(requirement.predicate);
    if (match === undefined) {
      missing.push(requirement.label);
    } else if (!match.hasVisibleFocusRing) {
      missingRing.push(requirement.label);
    }
  }
  checker.check(
    `${view}: Tab traversal reaches required controls`,
    missing.length === 0,
    missing.length === 0 ? undefined : `not reached: ${missing.join(", ")}`,
  );
  checker.check(
    `${view}: keyboard-focused required controls show a visible focus ring`,
    missingRing.length === 0,
    missingRing.length === 0
      ? undefined
      : `missing 2px outline/box-shadow on: ${missingRing.join(", ")}`,
  );
  checker.check(
    `${view}: Tab order cycles across normal surfaces without a keyboard trap`,
    traversal.cycleDetected && traversal.entries.length > 2,
    traversal.cycleDetected
      ? `visited ${traversal.entries.length} focuses before wrapping`
      : `no wrap detected after ${traversal.entries.length} Tab presses`,
  );
}

async function waitForAnnouncement(
  page: Page,
  previous: string,
  expectedSubstring: string,
  timeoutMs = 3000,
): Promise<string | null> {
  return await waitForCondition(page, async () => {
    const node = page.locator("[data-live-announcer]").first();
    if ((await node.count()) === 0) {
      return null;
    }
    const text = (await node.innerText()).trim();
    if (
      text.length > 0 &&
      text !== previous &&
      text.includes(expectedSubstring)
    ) {
      return text;
    }
    return null;
  }, timeoutMs);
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
      // Runtime guard verifies run(); axe-core exposes no global TS type.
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
  const failing = violations;
  if (failing.length === 0) {
    checker.check(`axe ${label}: no violations`, true);
    context.log(
      `accessibility axe ${label}: clean (${violations.length} violation(s))`,
    );
    return;
  }
  const detail = failing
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
    `accessibility axe ${label}: ${failing.length} failing violation(s): ${detail}`,
  );
}

function isToleratedSandboxFrameNoise(message: string): boolean {
  if (!/SecurityError/i.test(message)) {
    return false;
  }
  return /(sandbox|iframe|frame|cross-origin|opaque origin)/i.test(message);
}

function checkHandleErrors(
  handle: AppPageHandle,
  checker: Checker,
  context: BrowserSuiteContext,
  label: string,
): void {
  const pageErrors = handle.pageErrors;
  const consoleErrors = handle.consoleErrors;
  const toleratedPage = pageErrors.filter(isToleratedSandboxFrameNoise);
  const toleratedConsole = consoleErrors.filter(isToleratedSandboxFrameNoise);
  const unexpectedPage = pageErrors.filter(
    (message) => !isToleratedSandboxFrameNoise(message),
  );
  const unexpectedConsole = consoleErrors.filter(
    (message) => !isToleratedSandboxFrameNoise(message),
  );
  if (toleratedPage.length > 0 || toleratedConsole.length > 0) {
    context.log(
      `accessibility ${label}: tolerated sandbox-iframe SecurityError noise; pageErrors=${JSON.stringify(
        toleratedPage,
      )} consoleErrors=${JSON.stringify(toleratedConsole)}`,
    );
  }
  context.log(
    `accessibility ${label}: error counts pageErrors=${pageErrors.length} consoleErrors=${consoleErrors.length} tolerated=${toleratedPage.length + toleratedConsole.length}`,
  );
  checker.check(
    `${label}: no unexpected page errors`,
    unexpectedPage.length === 0,
    unexpectedPage.slice(0, 5).join(" | "),
  );
  checker.check(
    `${label}: no unexpected console errors`,
    unexpectedConsole.length === 0,
    unexpectedConsole.slice(0, 5).join(" | "),
  );
}

async function runAxeChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const handle = await context.openApp({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const { page } = handle;
  try {
    const axeReady = await installAxe(context, page, checker);
    const cardsReady = await waitForStageReady(page, "cards");
    checker.check("axe setup: Cards stage loaded", cardsReady);
    if (!cardsReady) {
      return;
    }
    const cardsText = await page
      .locator("[data-cards-stage]")
      .first()
      .innerText()
      .catch(() => "");
    const cardsRailState = await page.evaluate(() => {
      const stage = document.querySelector("[data-cards-stage]");
      const list = stage?.querySelector("[data-cards-list]") ?? null;
      return {
        listPresent: list instanceof HTMLElement,
        rowCount: stage?.querySelectorAll("button[data-card-row]").length ?? 0,
        modalOpen: document.querySelector('[data-detail-modal="card"]') !== null,
      };
    });
    checker.check(
      "seeded Cards render a known seed Card",
      cardsText.includes(SEED_TEXT.cardDecisionTitle) ||
        cardsText.includes(SEED_TEXT.cardNoteTitle),
      `stage text: ${cardsText.slice(0, 180)}`,
    );
    checker.check(
      "axe setup: Cards rail list renders rows with no modal initially",
      cardsRailState.listPresent &&
        cardsRailState.rowCount > 0 &&
        !cardsRailState.modalOpen,
      JSON.stringify(cardsRailState),
    );
    if (axeReady) {
      await runAxeScan(context, page, checker, "Cards");
    }

    const cardRow = page.locator("button[data-card-row]").first();
    if ((await cardRow.count()) === 0) {
      checker.fail(
        "axe setup: Card modal opens from rail row",
        "no button[data-card-row] control",
      );
    } else {
      const cardId = await cardRow.getAttribute("data-card-id");
      const cardTitle = (
        await cardRow
          .locator(".rail-row-title")
          .first()
          .innerText()
          .catch(() => "")
      ).trim();
      await cardRow.click();
      const cardModal = await waitForCardModalSnapshot(
        page,
        { cardId: cardId ?? undefined, title: cardTitle },
        5000,
      );
      checker.check(
        "axe setup: Card modal opens from rail row with dialog semantics",
        cardModal !== null &&
          cardModal.role === "dialog" &&
          cardModal.ariaModal === "true" &&
          cardModal.labelledBy !== null &&
          cardModal.labelText === cardTitle &&
          cardModal.titleText === cardTitle &&
          cardModal.closeText === "Close Card" &&
          cardModal.focusInside &&
          cardModal.headerInert &&
          !cardModal.modalInert &&
          cardModal.footerInModalFooter,
        JSON.stringify({ cardModal, cardId, cardTitle }),
      );
      if (cardModal !== null) {
        await waitForNoSelector(page, "[data-card-loading]", 5000);
      }
      if (axeReady && cardModal !== null) {
        await runAxeScan(context, page, checker, "Cards modal");
      }
      if (cardModal !== null) {
        const closed = await closeCardModalWithButton(page);
        checker.check(
          "axe setup: Card modal closes before continuing scans",
          closed,
        );
      }
      await ensureCardModalClosed(page);
    }

    const tasksReady = await navigateViaRail(page, "tasks");
    checker.check("axe setup: Tasks stage loaded", tasksReady);
    if (tasksReady) {
      const taskRows = await page
        .locator("button[data-task-id]:visible")
        .count();
      const tasksText = await page
        .locator("[data-tasks-stage]")
        .first()
        .innerText()
        .catch(() => "");
      checker.check(
        "seeded Tasks render a known seed Task",
        taskRows > 0 &&
          (tasksText.includes(SEED_TEXT.taskBuildTitle) ||
            tasksText.includes(SEED_TEXT.taskBlockedTitle)),
        `rows=${taskRows} stage text: ${tasksText.slice(0, 180)}`,
      );
      if (axeReady) {
        await runAxeScan(context, page, checker, "Tasks");
      }
      const taskRow = page.locator("button[data-task-id]:visible").first();
      if ((await taskRow.count()) === 0) {
        checker.fail(
          "axe setup: Task modal opens from rail row",
          "no visible button[data-task-id] control",
        );
      } else {
        const taskId = await taskRow.getAttribute("data-task-id");
        const taskTitle = (
          await taskRow
            .locator(".rail-row-title")
            .first()
            .innerText()
            .catch(() => "")
        ).trim();
        await taskRow.click();
        const taskModal = await waitForTaskModalSnapshot(
          page,
          { taskId: taskId ?? undefined, title: taskTitle },
          5000,
        );
        checker.check(
          "axe setup: Task modal opens from rail row with dialog semantics",
          taskModal !== null &&
            taskModal.role === "dialog" &&
            taskModal.ariaModal === "true" &&
            taskModal.labelledBy !== null &&
            taskModal.labelText === taskTitle &&
            taskModal.titleText === taskTitle &&
            taskModal.closePresent &&
            taskModal.closeText === "Close Task" &&
            taskModal.currentRowId === taskId &&
            taskModal.focusInside &&
            taskModal.headerInert &&
            !taskModal.modalInert &&
            taskModal.detailPresent,
          JSON.stringify({ taskModal, taskId, taskTitle }),
        );
        if (axeReady && taskModal !== null) {
          await runAxeScan(context, page, checker, "Tasks modal");
        }
        if (taskModal !== null) {
          const closed = await closeTaskModalWithButton(page);
          checker.check(
            "axe setup: Task modal closes before continuing scans",
            closed,
          );
        }
        await ensureTaskModalClosed(page);
      }
    }

    const activityReady = await navigateViaRail(page, "activity");
    checker.check("axe setup: Activity stage loaded", activityReady);
    if (activityReady && axeReady) {
      await runAxeScan(context, page, checker, "Activity");
    }

    const conversationReady = await navigateViaRail(page, "conversation");
    checker.check("axe setup: Conversation stage loaded", conversationReady);
    if (conversationReady && axeReady) {
      await runAxeScan(context, page, checker, "Conversation");
    }

    const settingsReady = await navigateViaRail(page, "settings");
    const settingsPanelReady =
      settingsReady && (await waitForSettingsReady(page));
    checker.check("axe setup: Settings stage loaded", settingsPanelReady);
    if (settingsPanelReady) {
      for (const section of SETTINGS_SECTIONS) {
        const sectionOpened = await openSettingsSection(page, section);
        checker.check(
          `axe setup: Settings ${section} section loaded`,
          sectionOpened,
        );
        if (!sectionOpened) {
          continue;
        }
        if (section === "devices") {
          const deviceRow = page.locator(
            `[data-settings-device="${SEED_IDS.devicePaired}"]`,
          );
          const deviceCount = await deviceRow.count();
          const deviceText =
            deviceCount > 0
              ? await deviceRow.first().innerText().catch(() => "")
              : "";
          checker.check(
            "Devices section shows the seeded paired device",
            deviceCount > 0 &&
              deviceText.includes(SEED_TEXT.devicePairedName),
            `count=${deviceCount} text=${deviceText.slice(0, 120)}`,
          );
        }
        if (axeReady) {
          await runAxeScan(
            context,
            page,
            checker,
            `Settings ${section}`,
          );
        }
      }
    }

    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        active.blur();
      }
    });
    await page.keyboard.press("Control+K");
    const paletteOpen = await waitForVisible(
      page,
      "[data-command-palette] [role='dialog']",
      3000,
    );
    checker.check("axe setup: CommandPalette opened", paletteOpen);
    if (paletteOpen && axeReady) {
      await runAxeScan(context, page, checker, "CommandPalette");
    }
    if (paletteOpen) {
      await page.keyboard.press("Escape");
      await waitForDetached(page, "[data-command-palette]", 3000);
    }
  } catch (error) {
    checker.fail("axe suite unexpected error", String(error));
  } finally {
    checkHandleErrors(handle, checker, context, "axe handle");
    await handle.close().catch(() => undefined);
  }
}

async function runNarrowDrawerAxeChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const handle = await context.openApp({
    viewport: { width: 820, height: 768 },
    reducedMotion: "reduce",
  });
  const { page } = handle;
  try {
    const axeReady = await installAxe(context, page, checker);
    const cardsReady = await waitForStageReady(page, "cards");
    const sheetReady = await waitForCondition(page, async () => {
      return await page.evaluate(() => {
        const app = document.querySelector(".app");
        const dialog = document.querySelector(
          'main[data-shell-content-rail][role="dialog"]',
        );
        return (
          app?.getAttribute("data-content-rail") === "open" &&
          dialog?.getAttribute("aria-modal") === "true"
        );
      });
    }, 4000);
    checker.check(
      "axe setup: narrow destination sheet open on first load",
      cardsReady && sheetReady === true,
      JSON.stringify({ cardsReady, sheetReady }),
    );
    if (axeReady && cardsReady && sheetReady === true) {
      await runAxeScan(context, page, checker, "NarrowDrawer");
    }
    if (cardsReady && sheetReady === true) {
      const cardRow = page.locator("button[data-card-row]").first();
      if ((await cardRow.count()) === 0) {
        checker.fail(
          "axe setup: narrow Card modal opens above the destination sheet",
          "no button[data-card-row] control inside the narrow sheet",
        );
      } else {
        const cardId = await cardRow.getAttribute("data-card-id");
        const cardTitle = (
          await cardRow
            .locator(".rail-row-title")
            .first()
            .innerText()
            .catch(() => "")
        ).trim();
        await cardRow.click();
        const cardModal = await waitForCardModalSnapshot(
          page,
          { cardId: cardId ?? undefined, title: cardTitle },
          5000,
        );
        const stacking = await page.evaluate(() => {
          const sheet = document.querySelector(
            'main[data-shell-content-rail][role="dialog"]',
          );
          const modal = document.querySelector('[data-detail-modal="card"]');
          const header = document.querySelector("header.shell-header");
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          return {
            sheetOpen:
              document.querySelector(".app")?.getAttribute("data-content-rail") ===
                "open" &&
              sheet instanceof HTMLElement &&
              sheet.getAttribute("aria-modal") === "true",
            modalInsideSheet:
              sheet instanceof HTMLElement &&
              modal instanceof HTMLElement &&
              sheet.contains(modal),
            openDialogCount: document.querySelectorAll(
              '[role="dialog"][aria-modal="true"]',
            ).length,
            headerInert: isInert(header),
          };
        });
        checker.check(
          "axe setup: narrow Card modal stacks above the destination sheet",
          cardModal !== null &&
            cardModal.role === "dialog" &&
            cardModal.ariaModal === "true" &&
            cardModal.focusInside &&
            !cardModal.modalInert &&
            stacking.sheetOpen &&
            stacking.modalInsideSheet &&
            stacking.openDialogCount >= 2 &&
            stacking.headerInert,
          JSON.stringify({ cardModal, stacking }),
        );
        if (cardModal !== null) {
          await waitForNoSelector(page, "[data-card-loading]", 5000);
        }
        if (axeReady && cardModal !== null) {
          await runAxeScan(
            context,
            page,
            checker,
            "NarrowDrawerCardModal",
          );
        }
        if (cardModal !== null) {
          await page.keyboard.press("Escape");
          const closed = await waitForDetached(
            page,
            CARD_MODAL_SELECTOR,
            3000,
          );
          const afterClose = await page.evaluate(() => {
            const sheet = document.querySelector(
              'main[data-shell-content-rail][role="dialog"]',
            );
            const active = document.activeElement;
            return {
              sheetStillOpen:
                document.querySelector(".app")?.getAttribute("data-content-rail") ===
                  "open" &&
                sheet instanceof HTMLElement &&
                sheet.getAttribute("aria-modal") === "true",
              rowFocused:
                active instanceof HTMLElement &&
                active.matches("button[data-card-row]"),
            };
          });
          checker.check(
            "axe setup: narrow Escape closes only the Card modal and keeps the sheet open",
            closed &&
              afterClose.sheetStillOpen &&
              afterClose.rowFocused,
            JSON.stringify({ closed, afterClose }),
          );
        }
        await ensureCardModalClosed(page);
      }
    }
  } catch (error) {
    checker.fail("narrow drawer axe suite unexpected error", String(error));
  } finally {
    checkHandleErrors(
      handle,
      checker,
      context,
      "narrow drawer axe handle",
    );
    await handle.close().catch(() => undefined);
  }
}

async function runNarrowSettingsAxeChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const handle = await context.openApp({
    viewport: { width: 820, height: 768 },
    reducedMotion: "reduce",
  });
  const { page } = handle;
  try {
    const axeReady = await installAxe(context, page, checker);
    const cardsReady = await waitForStageReady(page, "cards");
    const drawerReady = await waitForCondition(page, async () => {
      return await page.evaluate(() => {
        const app = document.querySelector(".app");
        const dialog = document.querySelector(
          'main[data-shell-content-rail][role="dialog"]',
        );
        return (
          app?.getAttribute("data-content-rail") === "open" &&
          dialog?.getAttribute("aria-modal") === "true"
        );
      });
    }, 4000);
    checker.check(
      "axe setup: narrow drawer open on first load before Settings",
      cardsReady && drawerReady === true,
      JSON.stringify({ cardsReady, drawerReady }),
    );
    if (!axeReady || !cardsReady || drawerReady !== true) {
      return;
    }
    // The open narrow drawer modal-inerts the rail; dispatch activation on the
    // Settings trigger directly to exercise opening Settings from the drawer.
    await page
      .locator('.shell-rail button[data-shell-destination="settings"]')
      .first()
      .dispatchEvent("click");
    const settingsReady = await waitForCondition(page, async () => {
      return await page.evaluate((expectedTabs: number) => {
        const dialog = document.querySelector(
          "section[data-settings-dialog]",
        );
        const stage = document.querySelector("[data-settings-stage]");
        const tabs = document.querySelectorAll("[data-settings-tab]");
        const loading = document.querySelector("[data-settings-loading]");
        return (
          dialog instanceof HTMLElement &&
          dialog.getAttribute("role") === "dialog" &&
          stage instanceof HTMLElement &&
          tabs.length === expectedTabs &&
          loading === null
        );
      }, SETTINGS_SECTIONS.length);
    }, 8000);
    checker.check(
      "axe setup: narrow Settings dialog, tabs, and loaded section render",
      settingsReady === true,
      `settingsReady=${String(settingsReady)}`,
    );
    if (settingsReady !== true) {
      return;
    }
    const snapshot = await page.evaluate(() => {
      const app = document.querySelector(".app");
      const dialog = document.querySelector("section[data-settings-dialog]");
      const sheet = document.querySelector("[data-content-sheet]");
      const sheetRail = document.querySelector(
        "main[data-shell-content-rail]",
      );
      const header = document.querySelector("header.shell-header");
      const rail = document.querySelector("nav.shell-rail");
      const stage = document.querySelector(".shell-stage");
      const isInert = (element: Element | null): boolean =>
        element !== null && element.closest("[inert]") !== null;
      const isHidden = (element: Element | null): boolean => {
        if (!(element instanceof HTMLElement)) {
          return false;
        }
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return (
          style.display === "none" ||
          style.visibility === "hidden" ||
          Number.parseFloat(style.opacity) === 0 ||
          rect.width === 0 ||
          rect.height === 0
        );
      };
      return {
        dialogPresent:
          dialog instanceof HTMLElement &&
          dialog.getAttribute("role") === "dialog",
        dialogRole: dialog?.getAttribute("role") ?? null,
        dialogAriaModal: dialog?.getAttribute("aria-modal") ?? null,
        contentRail: app?.getAttribute("data-content-rail") ?? null,
        sheetHidden: isHidden(sheet),
        sheetRole: sheetRail?.getAttribute("role") ?? null,
        sheetAriaModal: sheetRail?.getAttribute("aria-modal") ?? null,
        headerInert: isInert(header),
        railInert: isInert(rail),
        stageInert: isInert(stage),
        contentSheetInert: isInert(sheet),
      };
    });
    checker.check(
      "narrow Settings: dialog is present and non-modal",
      snapshot.dialogPresent &&
        snapshot.dialogRole === "dialog" &&
        snapshot.dialogAriaModal === null,
      JSON.stringify(snapshot),
    );
    checker.check(
      "narrow Settings: destination drawer stays closed and hidden",
      snapshot.contentRail === "closed" &&
        snapshot.sheetHidden &&
        snapshot.sheetRole !== "dialog" &&
        snapshot.sheetAriaModal === null,
      JSON.stringify(snapshot),
    );
    checker.check(
      "narrow Settings: stage and sheet are inert while header and rail stay live",
      !snapshot.headerInert &&
        !snapshot.railInert &&
        snapshot.stageInert &&
        snapshot.contentSheetInert,
      JSON.stringify(snapshot),
    );
    await runAxeScan(context, page, checker, "NarrowSettings");

    const providersTab = page
      .locator('[data-settings-tab="providers"]')
      .first();
    await providersTab.click();
    const providersReady = await waitForCondition(page, async () => {
      return await page.evaluate(() => {
        const dialog = document.querySelector(
          "section[data-settings-dialog]",
        );
        const panel = document.querySelector(
          '[data-settings-panel="providers"]',
        );
        const loading = document.querySelector("[data-settings-loading]");
        if (
          !(dialog instanceof HTMLElement) ||
          !(panel instanceof HTMLElement)
        ) {
          return false;
        }
        const rect = panel.getBoundingClientRect();
        return (
          dialog.getAttribute("data-settings-section") === "providers" &&
          rect.width > 0 &&
          rect.height > 0 &&
          loading === null
        );
      });
    }, 8000);
    checker.check(
      "axe setup: narrow Settings switches to Providers",
      providersReady === true,
      `providersReady=${String(providersReady)}`,
    );
    if (providersReady !== true) {
      return;
    }
    await page.setViewportSize({ width: 820, height: 540 });
    const shortReady = await waitForCondition(page, async () => {
      return await page.evaluate(() => {
        const dialog = document.querySelector(
          "section[data-settings-dialog]",
        );
        const panel = document.querySelector(
          '[data-settings-panel="providers"]',
        );
        if (
          !(dialog instanceof HTMLElement) ||
          !(panel instanceof HTMLElement)
        ) {
          return false;
        }
        const dialogRect = dialog.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        return (
          window.innerWidth === 820 &&
          window.innerHeight === 540 &&
          dialog.getAttribute("role") === "dialog" &&
          dialogRect.width > 0 &&
          dialogRect.height > 0 &&
          panelRect.width > 0 &&
          panelRect.height > 0 &&
          document.querySelector("[data-settings-loading]") === null
        );
      });
    }, 4000);
    checker.check(
      "axe setup: narrow Settings stays bounded in the short viewport",
      shortReady === true,
      `shortReady=${String(shortReady)}`,
    );
    if (shortReady === true) {
      await runAxeScan(
        context,
        page,
        checker,
        "NarrowSettingsShortProviders",
      );
    }
  } catch (error) {
    checker.fail("narrow settings axe suite unexpected error", String(error));
  } finally {
    checkHandleErrors(
      handle,
      checker,
      context,
      "narrow settings axe handle",
    );
    await handle.close().catch(() => undefined);
  }
}

async function runBehaviorChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const handle = await context.openApp({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const { page } = handle;
  try {
    const initialReady = await waitForStageReady(page, "cards");
    checker.check("behavior setup: app opens on Cards", initialReady);
    if (!initialReady) {
      return;
    }

    const landmarks = await page.evaluate(() => {
      const main = document.querySelector("main[data-shell-content-rail]");
      const nav = document.querySelector("nav.shell-rail");
      const header = document.querySelector("header.shell-header");
      return {
        mainPresent: main !== null,
        mainLabelledBy: main?.getAttribute("aria-labelledby") ?? "",
        navPresent: nav !== null,
        navLabel: (nav?.getAttribute("aria-label") ?? "").trim(),
        headerPresent: header !== null,
      };
    });
    checker.check(
      "landmarks: header, labelled nav rail, and labelled main region are present",
      landmarks.headerPresent &&
        landmarks.navPresent &&
        landmarks.navLabel.length > 0 &&
        landmarks.mainPresent &&
        landmarks.mainLabelledBy === "shell-stage-heading",
      JSON.stringify(landmarks),
    );

    const cardsStructure = await page.evaluate(() => {
      const stage = document.querySelector("[data-cards-stage]");
      const list = stage?.querySelector("[data-cards-list]") ?? null;
      const rows = Array.from(
        list?.querySelectorAll("button[data-card-row]") ?? [],
      );
      const rowSnapshots = rows.map((row) => ({
        id: row.getAttribute("data-card-id"),
        kind: row.getAttribute("data-card-kind"),
        title: (row.querySelector(".rail-row-title")?.textContent ?? "").trim(),
        type: (row.querySelector(".rail-row-type")?.textContent ?? "").trim(),
        status: (row.querySelector(".rail-row-status")?.textContent ?? "").trim(),
        statusKind:
          row
            .querySelector(".rail-row-status[data-rail-status]")
            ?.getAttribute("data-rail-status") ?? null,
        unread: row.getAttribute("data-rail-unread") === "true",
        current: row.getAttribute("aria-current") === "true",
      }));
      return {
        listPresent: list instanceof HTMLElement,
        rows: rowSnapshots,
        modalOpen:
          document.querySelector('[data-detail-modal="card"]') !== null,
        inlineWithdrawCount:
          stage?.querySelectorAll("[data-card-withdraw]").length ?? 0,
        expandCount: document.querySelectorAll("[data-card-expand]").length,
        pagerCount: document.querySelectorAll(
          "[data-pager-prev], [data-pager-next]",
        ).length,
      };
    });
    checker.check(
      "cards: rail list renders structured row buttons with no modal or inline card chrome",
      cardsStructure.listPresent &&
        cardsStructure.rows.length > 0 &&
        cardsStructure.rows.every(
          (row) =>
            row.id !== null &&
            (row.kind === "decision" || row.kind === "note") &&
            row.title.length > 0 &&
            row.type.length > 0 &&
            row.status.length > 0 &&
            row.statusKind !== null &&
            ["unread", "open", "answered", "withdrawn"].includes(
              row.statusKind,
            ),
        ) &&
        cardsStructure.rows.some(
          (row) => row.kind === "decision" && row.type === "Decision",
        ) &&
        cardsStructure.rows.some(
          (row) => row.kind === "note" && row.type === "Note",
        ) &&
        cardsStructure.rows.some((row) => row.unread) &&
        !cardsStructure.modalOpen &&
        cardsStructure.inlineWithdrawCount === 0 &&
        cardsStructure.expandCount === 0 &&
        cardsStructure.pagerCount === 0,
      JSON.stringify(cardsStructure),
    );

    let currentView: ViewName = "cards";
    for (const view of [
      "cards",
      "tasks",
      "activity",
      "conversation",
      "settings",
    ] as const) {
      if (view !== currentView) {
        const navigated = await navigateViaRail(page, view);
        checker.check(`${view}: navigation displays destination`, navigated);
        if (!navigated) {
          continue;
        }
        currentView = view;
        if (view === "settings") {
          const headingFocused = await waitForSettingsHeadingFocus(page);
          checker.check(
            "settings: rail open moves initial focus into the Settings dialog heading",
            headingFocused,
          );
        } else {
          const headingFocused = await waitForCondition(
            page,
            async () =>
              await page.evaluate(
                () => document.activeElement?.id === "shell-stage-heading",
              ),
            1500,
          );
          checker.check(
            `${view}: view change moves focus to the stage heading`,
            headingFocused === true,
          );
        }
      }

      const landmarkInfo = await page.evaluate((expectedView: string) => {
        const heading = document.querySelector("#shell-stage-heading");
        const main = document.querySelector("main[data-shell-content-rail]");
        const section = document.querySelector(
          `section[data-shell-destination="${expectedView}"]`,
        );
        const headingRect =
          heading instanceof HTMLElement ? heading.getBoundingClientRect() : null;
        const mainRect =
          main instanceof HTMLElement ? main.getBoundingClientRect() : null;
        return {
          headingText:
            heading instanceof HTMLElement
              ? (heading.textContent ?? "").trim()
              : "",
          headingVisible:
            headingRect !== null && headingRect.width > 0 && headingRect.height > 0,
          headingTag:
            heading instanceof HTMLElement
              ? heading.tagName.toLowerCase()
              : "",
          mainVisible:
            mainRect !== null && mainRect.width > 0 && mainRect.height > 0,
          sectionPresent: section !== null,
        };
      }, view);
      checker.check(
        `${view}: main region and h1 heading are visible`,
        landmarkInfo.mainVisible &&
          landmarkInfo.headingVisible &&
          landmarkInfo.headingTag === "h1" &&
          landmarkInfo.headingText === VIEW_HEADINGS[view] &&
          landmarkInfo.sectionPresent,
        JSON.stringify(landmarkInfo),
      );

      if (view === "settings") {
        const settingsDialogState = await page.evaluate(() => {
          const dialog = document.querySelector(
            "section[data-settings-dialog]",
          );
          if (!(dialog instanceof HTMLElement)) {
            return null;
          }
          const labelledBy = dialog.getAttribute("aria-labelledby");
          const label =
            labelledBy === null ? null : document.getElementById(labelledBy);
          const header = document.querySelector("header.shell-header");
          const rail = document.querySelector("nav.shell-rail");
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          const inertElements = Array.from(
            document.querySelectorAll("[inert]"),
          );
          return {
            role: dialog.getAttribute("role"),
            labelledBy,
            ariaModal: dialog.getAttribute("aria-modal"),
            hasAriaModal: dialog.hasAttribute("aria-modal"),
            headingIsLabel:
              label !== null && dialog.contains(label) && label.tagName === "H1",
            headingText:
              label instanceof HTMLElement
                ? (label.textContent ?? "").trim()
                : "",
            dialogInert: isInert(dialog),
            headerInert: isInert(header),
            railInert: isInert(rail),
            inertCount: inertElements.length,
            onlyCoveredWorkspaceInert:
              inertElements.length === 2 &&
              inertElements.every(
                (element) =>
                  element.classList.contains("shell-stage") ||
                  element.classList.contains("shell-content-sheet"),
              ),
          };
        });
        checker.check(
          "settings: role=dialog is labelled by the Settings heading without aria-modal",
          settingsDialogState !== null &&
            settingsDialogState.role === "dialog" &&
            settingsDialogState.labelledBy === "shell-stage-heading" &&
            settingsDialogState.ariaModal === null &&
            !settingsDialogState.hasAriaModal &&
            settingsDialogState.headingIsLabel &&
            settingsDialogState.headingText === VIEW_HEADINGS.settings &&
            !settingsDialogState.dialogInert &&
            !settingsDialogState.headerInert &&
            !settingsDialogState.railInert &&
            settingsDialogState.onlyCoveredWorkspaceInert,
          JSON.stringify(settingsDialogState),
        );
      }

      await resetFocusToStart(page);
      const traversal = await collectTabTraversal(page);

      const required: Requirement[] = [
        { label: "project focus select", predicate: (entry) => entry.projectFocus },
        {
          label: "conversation button",
          predicate: (entry) => entry.openConversation,
        },
        ...RAIL_DESTINATIONS.map((destination) => ({
          label: `rail ${destination} button`,
          predicate: (entry: ActiveElementInfo) =>
            entry.tag === "button" && entry.shellDestination === destination,
        })),
      ];

      if (view !== "settings") {
        required.push({
          label: "composer textarea",
          predicate: (entry) => entry.composerInput,
        });
      } else {
        const composerState = await page.evaluate(() => {
          const composer = document.querySelector("[data-composer-input]");
          const stage = document.querySelector(".shell-stage");
          const sheet = document.querySelector(".shell-content-sheet");
          const header = document.querySelector("header.shell-header");
          const rail = document.querySelector("nav.shell-rail");
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          return {
            composerCount: document.querySelectorAll(
              "[data-composer-input]",
            ).length,
            composerInert: isInert(composer),
            composerInUnderlyingWorkspace:
              composer !== null &&
              (stage?.contains(composer) === true ||
                sheet?.contains(composer) === true),
            stageInert: stage !== null && stage.hasAttribute("inert"),
            sheetInert: sheet !== null && sheet.hasAttribute("inert"),
            headerInert: isInert(header),
            railInert: isInert(rail),
          };
        });
        checker.check(
          "settings: composer stays rendered inert under the underlying workspace",
          composerState.composerCount === 1 &&
            composerState.composerInert &&
            composerState.composerInUnderlyingWorkspace &&
            composerState.stageInert &&
            composerState.sheetInert &&
            !composerState.headerInert &&
            !composerState.railInert,
          JSON.stringify(composerState),
        );
      }

      if (view === "cards") {
        required.push({
          label: "card find button",
          predicate: (entry) => entry.cardFindOpen,
        });
        required.push({
          label: "card history toggle",
          predicate: (entry) => entry.historyToggle,
        });
        const cardRowCount = await page
          .locator("button[data-card-row]:visible")
          .count();
        checker.check(
          "cards: seeded card rows are visible",
          cardRowCount > 0,
          `found ${cardRowCount} card row(s)`,
        );
        if (cardRowCount > 0) {
          required.push({
            label: "card row button",
            predicate: (entry) => entry.cardRow,
          });
        }
      } else if (view === "tasks") {
        required.push({
          label: "task filter control",
          predicate: (entry) => entry.taskFilter !== null,
        });
        const taskRows = await page
          .locator("button[data-task-id]:visible")
          .count();
        checker.check(
          "tasks: seeded task rows are visible",
          taskRows > 0,
          `found ${taskRows} task row(s)`,
        );
        if (taskRows > 0) {
          required.push({
            label: "task row button",
            predicate: (entry) => entry.taskId !== null,
          });
        }
      } else if (view === "activity") {
        const stageCount = await page.locator("[data-activity-stage]").count();
        checker.check(
          "activity: stage region is present",
          stageCount > 0,
          "missing [data-activity-stage]",
        );
        const activityButtons = await page
          .locator("button[data-activity-line][data-activity-id]:visible")
          .count();
        checker.check(
          "activity: seeded shared rail rows are visible",
          activityButtons > 0,
          `found ${activityButtons} activity row(s)`,
        );
        if (activityButtons > 0) {
          required.push({
            label: "activity row button",
            predicate: (entry) => entry.activityLine,
          });
        }
      } else if (view === "conversation") {
        const stageCount = await page
          .locator("[data-conversation-stage]")
          .count();
        checker.check(
          "conversation: stage region is present",
          stageCount > 0,
          "missing [data-conversation-stage]",
        );
      } else if (view === "settings") {
        required.push({
          label: "settings tab",
          predicate: (entry) => entry.settingsTab !== null,
        });
        required.push({
          label: "settings general hub name input",
          predicate: (entry) => entry.settingsHubInput,
        });
      }

      validateTraversal(checker, view, traversal, required);

      if (view === "settings") {
        const coveredEntries = traversal.entries.filter(
          (entry) => entry.inUnderlyingWorkspace,
        );
        checker.check(
          "settings: Tab traversal does not reach the covered composer or underlying workspace controls",
          coveredEntries.length === 0,
          JSON.stringify(coveredEntries),
        );
        const reachedHeader = {
          projectFocus: traversal.entries.some((entry) => entry.projectFocus),
          conversation: traversal.entries.some(
            (entry) => entry.openConversation,
          ),
        };
        const reachedRailDestinations = RAIL_DESTINATIONS.filter(
          (destination) =>
            traversal.entries.some(
              (entry) =>
                entry.tag === "button" &&
                entry.shellDestination === destination,
            ),
        );
        const reachedSettingsSurface = traversal.entries.some(
          (entry) =>
            entry.inDialog ||
            entry.heading ||
            entry.settingsTab !== null ||
            entry.settingsHubInput,
        );
        checker.check(
          "settings: Tab traversal reaches Settings, live header controls, and all rail destinations without an app-wide focus trap",
          reachedSettingsSurface &&
            reachedHeader.projectFocus &&
            reachedHeader.conversation &&
            reachedRailDestinations.length === RAIL_DESTINATIONS.length,
          JSON.stringify({
            reachedHeader,
            reachedRailDestinations,
            reachedSettingsSurface,
          }),
        );
      }

      if (view !== "settings") {
        const input = page.locator("[data-composer-input]").first();
        await input.focus();
        await page.keyboard.type("x");
        const sendEnabled = await waitForCondition(
          page,
          async () => {
            const send = page.locator("button.app-composer-send").first();
            return (
              (await send.count()) > 0 && (await send.isEnabled()) === true
            );
          },
          1500,
        );
        await page.keyboard.press("Tab");
        const sendInfo = await activeElementInfo(page);
        checker.check(
          `${view}: Tab from composer textarea reaches enabled Send button`,
          sendEnabled === true && sendInfo.composerSend,
          `sendEnabled=${String(sendEnabled)} active=${JSON.stringify(sendInfo)}`,
        );
        checker.check(
          `${view}: composer Send button shows a visible focus ring`,
          sendInfo.composerSend && sendInfo.hasVisibleFocusRing,
          `active=${JSON.stringify(sendInfo)}`,
        );
        await input.fill("");
        await page.evaluate(() => {
          const active = document.activeElement;
          if (active instanceof HTMLElement) {
            active.blur();
          }
        });
      }

      if (view === "settings") {
        await page.locator('[data-settings-tab="general"]').first().focus();
        await page.keyboard.press("ArrowRight");
        const afterRight = await waitForCondition(page, async () => {
          const info = await activeElementInfo(page);
          return info.settingsTab === "modelRoles" ? info : null;
        }, 1500);
        const modelPanelShown =
          (await waitForVisible(
            page,
            '[data-settings-panel="modelRoles"]',
            1500,
          )) === true;
        checker.check(
          "settings: ArrowRight moves focus to the next roving tab",
          afterRight !== null && afterRight.settingsTab === "modelRoles",
          `active tab=${String(afterRight?.settingsTab ?? null)}`,
        );
        checker.check(
          "settings: ArrowRight switches the active panel",
          modelPanelShown,
          "modelRoles panel was not rendered",
        );
        await page.keyboard.press("ArrowLeft");
        const afterLeft = await waitForCondition(page, async () => {
          const info = await activeElementInfo(page);
          return info.settingsTab === "general" ? info : null;
        }, 1500);
        const generalPanelShown =
          (await waitForVisible(
            page,
            '[data-settings-panel="general"]',
            1500,
          )) === true;
        checker.check(
          "settings: ArrowLeft returns focus and panel to the previous tab",
          afterLeft !== null && generalPanelShown,
          `active tab=${String(afterLeft?.settingsTab ?? null)} generalPanel=${generalPanelShown}`,
        );
        await page.keyboard.press("End");
        const afterEnd = await waitForCondition(page, async () => {
          const info = await activeElementInfo(page);
          return info.settingsTab === "data" ? info : null;
        }, 1500);
        const dataPanelShown =
          (await waitForVisible(
            page,
            '[data-settings-panel="data"]',
            1500,
          )) === true;
        checker.check(
          "settings: End moves focus and panel to the last roving tab",
          afterEnd !== null && dataPanelShown,
          `active tab=${String(afterEnd?.settingsTab ?? null)} dataPanel=${dataPanelShown}`,
        );
        await page.keyboard.press("Home");
        const afterHome = await waitForCondition(page, async () => {
          const info = await activeElementInfo(page);
          return info.settingsTab === "general" ? info : null;
        }, 1500);
        const homePanelShown =
          (await waitForVisible(
            page,
            '[data-settings-panel="general"]',
            1500,
          )) === true;
        checker.check(
          "settings: Home moves focus and panel to the first roving tab",
          afterHome !== null && homePanelShown,
          `active tab=${String(afterHome?.settingsTab ?? null)} generalPanel=${homePanelShown}`,
        );
      }
    }

    const announcerAttrs = await page.evaluate(() => {
      const node = document.querySelector("[data-live-announcer]");
      if (!(node instanceof HTMLElement)) {
        return null;
      }
      return {
        role: node.getAttribute("role"),
        live: node.getAttribute("aria-live"),
        atomic: node.getAttribute("aria-atomic"),
      };
    });
    checker.check(
      "live announcer region exposes polite status semantics",
      announcerAttrs !== null &&
        announcerAttrs.role === "status" &&
        announcerAttrs.live === "polite",
      JSON.stringify(announcerAttrs),
    );

    let previousAnnouncement = (
      await page
        .locator("[data-live-announcer]")
        .first()
        .innerText()
        .catch(() => "")
    ).trim();
    for (const target of [
      { view: "cards", label: VIEW_HEADINGS.cards },
      { view: "tasks", label: VIEW_HEADINGS.tasks },
      { view: "activity", label: VIEW_HEADINGS.activity },
      { view: "conversation", label: VIEW_HEADINGS.conversation },
      { view: "settings", label: VIEW_HEADINGS.settings },
    ] as const) {
      const navigated = await navigateViaRail(page, target.view);
      if (!navigated) {
        checker.check(
          `live announcer: navigation to ${target.label} succeeded`,
          false,
        );
        continue;
      }
      const announced = await waitForAnnouncement(
        page,
        previousAnnouncement,
        target.label,
      );
      checker.check(
        `live announcer announces ${target.label} on view change`,
        announced !== null && announced.includes(target.label),
        `previous="${previousAnnouncement}"`,
      );
      if (announced !== null) {
        previousAnnouncement = announced;
      }
    }

    const cardsRailButton = page
      .locator('button[data-shell-destination="cards"]')
      .first();
    await cardsRailButton.focus();
    await page.keyboard.press("Control+K");
    const paletteOpen = await waitForVisible(
      page,
      "[data-command-palette] [role='dialog']",
      3000,
    );
    const paletteRole = paletteOpen
      ? await page
          .locator("[data-command-palette] [role='dialog']")
          .first()
          .getAttribute("role")
      : null;
    const paletteInputFocused =
      (await waitForCondition(
        page,
        async () =>
          await page.evaluate(
            () => document.activeElement?.matches(".shell-palette-input") ?? false,
          ),
        1500,
      )) === true;
    checker.check(
      "Ctrl+K opens the command palette dialog",
      paletteOpen && paletteRole === "dialog",
      `open=${paletteOpen} role=${String(paletteRole)}`,
    );
    checker.check(
      "command palette moves focus to its search input",
      paletteInputFocused,
    );
    await page.keyboard.press("Escape");
    const paletteClosed = await waitForDetached(
      page,
      "[data-command-palette]",
      3000,
    );
    const focusRestored =
      (await waitForCondition(
        page,
        async () =>
          await page.evaluate(
            () =>
              document.activeElement?.getAttribute("data-shell-destination") ===
              "cards",
          ),
        1500,
      )) === true;
    checker.check(
      "Escape closes the command palette and restores focus to its opener",
      paletteClosed && focusRestored,
      `closed=${paletteClosed} restored=${focusRestored}`,
    );

    await page.keyboard.press("Control+K");
    const paletteReopened = await waitForVisible(
      page,
      "[data-command-palette] [role='dialog']",
      3000,
    );
    checker.check("Ctrl+K reopens the command palette", paletteReopened);
    if (paletteReopened) {
      await page.locator(".shell-palette-close").first().focus();
      await page.keyboard.press("Control+K");
      const paletteToggledClosed = await waitForDetached(
        page,
        "[data-command-palette]",
        3000,
      );
      checker.check(
        "Ctrl+K toggles the open command palette closed",
        paletteToggledClosed,
      );
    }

    for (const shortcut of [
      { key: "Control+1", view: "cards", label: VIEW_HEADINGS.cards },
      { key: "Control+2", view: "tasks", label: VIEW_HEADINGS.tasks },
      { key: "Control+3", view: "activity", label: VIEW_HEADINGS.activity },
      { key: "Control+4", view: "settings", label: VIEW_HEADINGS.settings },
    ] as const) {
      await page.evaluate(() => {
        const active = document.activeElement;
        if (active instanceof HTMLElement) {
          active.blur();
        }
      });
      await page.keyboard.press(shortcut.key);
      const ready = await waitForStageReady(page, shortcut.view);
      const headingText = (
        await page.locator("#shell-stage-heading").first().innerText().catch(() => "")
      ).trim();
      const railCurrent = await page.evaluate((view: string) => {
        const button = document.querySelector(
          `button[data-shell-destination="${view}"]`,
        );
        return button?.getAttribute("aria-current") === "page";
      }, shortcut.view);
      const settingsFocusInDialog =
        shortcut.view === "settings" && ready
          ? await waitForSettingsHeadingFocus(page)
          : true;
      checker.check(
        `${shortcut.key} navigates to ${shortcut.label}`,
        ready &&
          headingText === shortcut.label &&
          railCurrent &&
          settingsFocusInDialog,
        `ready=${ready} heading="${headingText}" ariaCurrent=${railCurrent} settingsFocus=${settingsFocusInDialog}`,
      );
    }

    await page.keyboard.press("Control+Shift+M");
    const conversationShortcutReady = await waitForStageReady(
      page,
      "conversation",
    );
    const conversationPressed = await page.evaluate(() =>
      document
        .querySelector("button[data-open-conversation]")
        ?.getAttribute("aria-pressed"),
    );
    checker.check(
      "Ctrl+Shift+M opens Conversation",
      conversationShortcutReady && conversationPressed === "true",
      `ready=${conversationShortcutReady} aria-pressed=${String(conversationPressed)}`,
    );

    await page.keyboard.press("Control+,");
    const settingsShortcutReady = await waitForStageReady(page, "settings");
    const settingsHeading = (
      await page.locator("#shell-stage-heading").first().innerText().catch(() => "")
    ).trim();
    checker.check(
      "Ctrl+, opens Settings",
      settingsShortcutReady && settingsHeading === VIEW_HEADINGS.settings,
      `ready=${settingsShortcutReady} heading="${settingsHeading}"`,
    );
    const settingsShortcutFocus =
      settingsShortcutReady && (await waitForSettingsHeadingFocus(page));
    checker.check(
      "Ctrl+, moves initial focus into the Settings dialog heading",
      settingsShortcutReady && settingsShortcutFocus,
      `ready=${settingsShortcutReady} focusInDialog=${settingsShortcutFocus}`,
    );

    await page.keyboard.press("Control+1");
    const cardsShortcutReady = await waitForStageReady(page, "cards");
    const modalBeforeFind = await page.locator(CARD_MODAL_SELECTOR).count();
    const findCountBefore = await page.locator("[data-card-find-input]").count();
    await page.keyboard.press("Control+F");
    const findOpen = await waitForVisible(page, "[data-card-find-input]", 3000);
    const findFocused =
      (await waitForCondition(
        page,
        async () =>
          await page.evaluate(
            () =>
              document.activeElement?.matches("[data-card-find-input]") ?? false,
          ),
        1500,
      )) === true;
    const railFindState = await page.evaluate(() => {
      const input = document.querySelector("[data-card-find-input]");
      return {
        modalOpen:
          document.querySelector('[data-detail-modal="card"]') !== null,
        railFind:
          input instanceof HTMLElement &&
          input.closest("[data-cards-stage]") !== null,
        listPresent: document.querySelector("[data-cards-list]") !== null,
      };
    });
    checker.check(
      "Ctrl+F opens Card find on Cards",
      cardsShortcutReady &&
        modalBeforeFind === 0 &&
        findCountBefore === 0 &&
        findOpen &&
        railFindState.railFind &&
        railFindState.listPresent &&
        !railFindState.modalOpen,
      `ready=${cardsShortcutReady} modalBefore=${modalBeforeFind} before=${findCountBefore} open=${findOpen} state=${JSON.stringify(railFindState)}`,
    );
    checker.check("Card find focuses its input", findFocused);
    await page.keyboard.press("Escape");
    const findClosed = await waitForDetached(
      page,
      "[data-card-find-input]",
      2000,
    );
    const findTriggerFocused =
      (await waitForCondition(
        page,
        async () =>
          await page.evaluate(
            () =>
              document.activeElement?.matches("[data-card-find-open]") ?? false,
          ),
        1500,
      )) === true;
    const findRestoreState = await page.evaluate(() => ({
      modalOpen: document.querySelector('[data-detail-modal="card"]') !== null,
      listPresent: document.querySelector("[data-cards-list]") !== null,
      rowCount: document.querySelectorAll("button[data-card-row]").length,
    }));
    checker.check(
      "Escape closes Card find and restores focus to its trigger",
      findClosed &&
        findTriggerFocused &&
        !findRestoreState.modalOpen &&
        findRestoreState.listPresent &&
        findRestoreState.rowCount > 0,
      `closed=${findClosed} restored=${findTriggerFocused} state=${JSON.stringify(findRestoreState)}`,
    );

    const readBracketState = async () =>
      await page.evaluate(() => {
        const modal = document.querySelector('[data-detail-modal="card"]');
        const host = modal?.querySelector(".card-host[data-card-id]");
        const title = modal?.querySelector("h2[data-card-title]");
        return {
          modalOpen: modal instanceof HTMLElement,
          modalCardId:
            host instanceof HTMLElement ? host.getAttribute("data-card-id") : null,
          modalTitle:
            title instanceof HTMLElement
              ? (title.textContent ?? "").trim()
              : null,
          currentRows: Array.from(
            document.querySelectorAll(
              'button[data-card-row][aria-current="true"]',
            ),
          ).map((row) => row.getAttribute("data-card-id")),
          inertCount: document.querySelectorAll("[inert]").length,
        };
      });
    const readClosedModalState = async (expectedRowId: string) =>
      await page.evaluate((expectedId: string) => {
        const active = document.activeElement;
        const header = document.querySelector("header.shell-header");
        return {
          modalGone: document.querySelector('[data-detail-modal="card"]') === null,
          rowFocused:
            active instanceof HTMLElement &&
            active.matches("button[data-card-row]") &&
            active.getAttribute("data-card-id") === expectedId,
          headerInert:
            header !== null &&
            (header.hasAttribute("inert") || header.closest("[inert]") !== null),
          inertCount: document.querySelectorAll("[inert]").length,
        };
      }, expectedRowId);
    const bracketRows = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll("button[data-card-row]"));
      return rows
        .map((row) => {
          const id = row.getAttribute("data-card-id");
          if (id === null) {
            return null;
          }
          return {
            id,
            title: (row.querySelector(".rail-row-title")?.textContent ?? "").trim(),
          };
        })
        .filter((row): row is { id: string; title: string } => row !== null);
    });
    checker.check(
      "Bracket navigation setup: at least two Card rows are available",
      bracketRows.length >= 2,
      `rows=${JSON.stringify(bracketRows)}`,
    );
    if (bracketRows.length >= 2) {
      const firstBracket = bracketRows[0];
      const secondBracket = bracketRows[1];
      const lastBracket = bracketRows[bracketRows.length - 1];
      await page.locator("[data-composer-input]").first().focus();
      await page.keyboard.press("]");
      await page.keyboard.press("[");
      await page.waitForTimeout(100);
      const bracketAfterComposer = await readBracketState();
      await page.evaluate(() => {
        document
          .querySelectorAll("[data-bracket-editable]")
          .forEach((el) => el.remove());
        const editable = document.createElement("div");
        editable.contentEditable = "true";
        editable.textContent = "editable";
        editable.setAttribute("data-bracket-editable", "");
        document.body.append(editable);
        editable.focus();
      });
      await page.keyboard.press("]");
      await page.keyboard.press("[");
      await page.waitForTimeout(100);
      const bracketAfterContentEditable = await readBracketState();
      await page.evaluate(() => {
        document
          .querySelectorAll("[data-bracket-editable]")
          .forEach((el) => el.remove());
        const active = document.activeElement;
        if (active instanceof HTMLElement) {
          active.blur();
        }
      });
      const bracketGuardOk =
        !bracketAfterComposer.modalOpen &&
        bracketAfterComposer.currentRows.length === 0 &&
        !bracketAfterContentEditable.modalOpen &&
        bracketAfterContentEditable.currentRows.length === 0;
      await page.keyboard.press("]");
      const firstBracketModal = await waitForCardModalSnapshot(
        page,
        { cardId: firstBracket.id, title: firstBracket.title },
        3000,
      );
      const firstBracketState = await readBracketState();
      checker.check(
        "Bracket navigation is guarded in editable targets and opens the first Card modal outside",
        bracketGuardOk &&
          firstBracketModal !== null &&
          firstBracketState.modalOpen &&
          firstBracketState.modalCardId === firstBracket.id &&
          firstBracketState.modalTitle === firstBracket.title &&
          firstBracketState.currentRows.length === 1 &&
          firstBracketState.currentRows[0] === firstBracket.id,
        JSON.stringify({
          bracketGuardOk,
          bracketAfterComposer,
          bracketAfterContentEditable,
          firstBracketModal,
          firstBracketState,
        }),
      );
      await page.keyboard.press("]");
      const secondBracketModal = await waitForCardModalSnapshot(
        page,
        { cardId: secondBracket.id, title: secondBracket.title },
        3000,
      );
      const secondBracketState = await readBracketState();
      checker.check(
        "Bracket navigation inside the Card modal advances the title and current row",
        secondBracketModal !== null &&
          secondBracketState.modalOpen &&
          secondBracketState.modalCardId === secondBracket.id &&
          secondBracketState.modalTitle === secondBracket.title &&
          secondBracketState.currentRows.length === 1 &&
          secondBracketState.currentRows[0] === secondBracket.id,
        JSON.stringify({ secondBracketModal, secondBracketState }),
      );
      await page.keyboard.press("[");
      const backBracketModal = await waitForCardModalSnapshot(
        page,
        { cardId: firstBracket.id, title: firstBracket.title },
        3000,
      );
      const backBracketState = await readBracketState();
      checker.check(
        "Bracket navigation inside the Card modal moves back and updates the current row",
        backBracketModal !== null &&
          backBracketState.modalOpen &&
          backBracketState.modalCardId === firstBracket.id &&
          backBracketState.modalTitle === firstBracket.title &&
          backBracketState.currentRows.length === 1 &&
          backBracketState.currentRows[0] === firstBracket.id,
        JSON.stringify({ backBracketModal, backBracketState }),
      );
      await page.keyboard.press("Escape");
      const bracketEscapeClosed = await waitForDetached(
        page,
        CARD_MODAL_SELECTOR,
        3000,
      );
      const afterBracketEscape = await readClosedModalState(firstBracket.id);
      checker.check(
        "Escape closes the bracketed Card modal and returns focus to the current row",
        bracketEscapeClosed &&
          afterBracketEscape.modalGone &&
          afterBracketEscape.rowFocused,
        JSON.stringify({ bracketEscapeClosed, afterBracketEscape }),
      );
      checker.check(
        "Card modal Escape cleanup removes inert from the background",
        !afterBracketEscape.headerInert && afterBracketEscape.inertCount === 0,
        JSON.stringify(afterBracketEscape),
      );
      await page.keyboard.press("[");
      const lastBracketModal = await waitForCardModalSnapshot(
        page,
        { cardId: lastBracket.id, title: lastBracket.title },
        3000,
      );
      const lastBracketState = await readBracketState();
      checker.check(
        "Bracket '[' from the default Cards rail opens the last Card modal",
        lastBracketModal !== null &&
          lastBracketState.modalOpen &&
          lastBracketState.modalCardId === lastBracket.id &&
          lastBracketState.modalTitle === lastBracket.title &&
          lastBracketState.currentRows.length === 1 &&
          lastBracketState.currentRows[0] === lastBracket.id,
        JSON.stringify({ lastBracketModal, lastBracketState }),
      );
      const lastBracketClosed = await closeCardModalWithButton(page);
      const afterLastClose = await readClosedModalState(lastBracket.id);
      checker.check(
        "Close Card closes the Card modal and returns focus to the originating row",
        lastBracketClosed &&
          afterLastClose.modalGone &&
          afterLastClose.rowFocused &&
          !afterLastClose.headerInert &&
          afterLastClose.inertCount === 0,
        JSON.stringify({ lastBracketClosed, afterLastClose }),
      );
      await page.keyboard.press("]");
      const backdropModal = await waitForCardModalSnapshot(
        page,
        { cardId: firstBracket.id, title: firstBracket.title },
        3000,
      );
      let backdropClosed = false;
      if (backdropModal !== null) {
        const backdrop = page
          .locator("[data-detail-modal-backdrop]")
          .first();
        if ((await backdrop.count()) > 0) {
          await backdrop
            .click({ position: { x: 4, y: 4 }, timeout: 2000 })
            .catch(() => undefined);
        }
        backdropClosed = await waitForDetached(
          page,
          CARD_MODAL_SELECTOR,
          3000,
        );
      }
      const afterBackdrop = await readClosedModalState(firstBracket.id);
      checker.check(
        "Backdrop click closes the Card modal and returns focus to the originating row",
        backdropModal !== null &&
          backdropClosed &&
          afterBackdrop.modalGone &&
          afterBackdrop.rowFocused,
        JSON.stringify({ backdropModal, backdropClosed, afterBackdrop }),
      );
    }
    const modalClosedBeforeComposer = await ensureCardModalClosed(page);
    checker.check(
      "Cards: no Card modal remains open before composer shortcut guards",
      modalClosedBeforeComposer,
    );

    const composerInput = page.locator("[data-composer-input]").first();
    await composerInput.focus();
    await page.keyboard.type("12");
    await page.evaluate(() => {
      const state = window as typeof window & {
        __tessikModFPrevented?: boolean;
      };
      state.__tessikModFPrevented = undefined;
      const onKeyDown = (event: KeyboardEvent) => {
        if (
          event.key.toLowerCase() === "f" &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey
        ) {
          state.__tessikModFPrevented = event.defaultPrevented;
        }
      };
      window.addEventListener("keydown", onKeyDown);
      (
        window as typeof window & {
          __tessikModFCleanup?: () => void;
        }
      ).__tessikModFCleanup = () =>
        window.removeEventListener("keydown", onKeyDown);
    });
    await page.keyboard.press("Control+F");
    await page.waitForTimeout(100);
    const composerModF = await page.evaluate(() => {
      const state = window as typeof window & {
        __tessikModFPrevented?: boolean;
      };
      return {
        prevented: state.__tessikModFPrevented === true,
        findOpen: document.querySelector("[data-card-find-input]") !== null,
        modalOpen: document.querySelector('[data-detail-modal="card"]') !== null,
        focused:
          document.activeElement?.matches("[data-composer-input]") ?? false,
      };
    });
    checker.check(
      "Ctrl+F stays native in the composer and does not open Card find",
      !composerModF.prevented &&
        !composerModF.findOpen &&
        !composerModF.modalOpen &&
        composerModF.focused,
      `prevented=${composerModF.prevented} findOpen=${composerModF.findOpen} modalOpen=${composerModF.modalOpen} focused=${composerModF.focused}`,
    );
    await page.evaluate(() => {
      const state = window as typeof window & {
        __tessikModFPrevented?: boolean;
      };
      state.__tessikModFPrevented = undefined;
    });
    await page.keyboard.press("Meta+F");
    await page.waitForTimeout(100);
    const composerMetaF = await page.evaluate(() => {
      const state = window as typeof window & {
        __tessikModFPrevented?: boolean;
      };
      return {
        prevented: state.__tessikModFPrevented === true,
        findOpen: document.querySelector("[data-card-find-input]") !== null,
        modalOpen: document.querySelector('[data-detail-modal="card"]') !== null,
        focused:
          document.activeElement?.matches("[data-composer-input]") ?? false,
      };
    });
    checker.check(
      "Meta+F stays native in the composer and does not open Card find",
      !composerMetaF.prevented &&
        !composerMetaF.findOpen &&
        !composerMetaF.modalOpen &&
        composerMetaF.focused,
      `prevented=${composerMetaF.prevented} findOpen=${composerMetaF.findOpen} modalOpen=${composerMetaF.modalOpen} focused=${composerMetaF.focused}`,
    );
    const paletteBeforeSuppressed = await page
      .locator("[data-command-palette]")
      .count();
    await page.keyboard.press("Control+K");
    await page.waitForTimeout(120);
    checker.check(
      "Ctrl+K is suppressed while typing in the composer",
      paletteBeforeSuppressed === 0 &&
        (await page.locator("[data-command-palette]").count()) === 0,
    );
    await page.keyboard.press("Control+2");
    await page.waitForTimeout(120);
    const stillCardsAfter2 = await page
      .locator('section[data-shell-destination="cards"]')
      .count();
    checker.check(
      "Ctrl+2 is suppressed while typing in the composer",
      stillCardsAfter2 === 1,
    );
    await page.keyboard.press("Control+,");
    await page.waitForTimeout(120);
    const stillCardsAfterComma = await page
      .locator('section[data-shell-destination="cards"]')
      .count();
    checker.check(
      "Ctrl+, is suppressed while typing in the composer",
      stillCardsAfterComma === 1,
    );
    await page.keyboard.press("Control+Shift+M");
    await page.waitForTimeout(120);
    const stillCardsAfterM = await page
      .locator('section[data-shell-destination="cards"]')
      .count();
    checker.check(
      "Ctrl+Shift+M is suppressed while typing in the composer",
      stillCardsAfterM === 1,
    );

    for (const kind of ["input", "select", "contenteditable"] as const) {
      await page.evaluate((targetKind: string) => {
        document.querySelectorAll("[data-test-editable-target]").forEach((el) => {
          el.remove();
        });
        let target: HTMLElement;
        if (targetKind === "input") {
          const input = document.createElement("input");
          input.type = "text";
          input.value = "editable";
          target = input;
        } else if (targetKind === "select") {
          const select = document.createElement("select");
          const option = document.createElement("option");
          option.textContent = "Option";
          select.append(option);
          target = select;
        } else {
          const editable = document.createElement("div");
          editable.contentEditable = "true";
          editable.textContent = "editable";
          target = editable;
        }
        target.setAttribute("data-test-editable-target", targetKind);
        document.body.append(target);
        target.focus();
        (window as typeof window & { __tessikModFPrevented?: boolean }).__tessikModFPrevented =
          undefined;
      }, kind);
      const focusedBefore = await page.evaluate(
        (targetKind: string) =>
          document.activeElement?.getAttribute("data-test-editable-target") ===
          targetKind,
        kind,
      );
      await page.keyboard.press("Control+F");
      await page.waitForTimeout(100);
      const guard = await page.evaluate((targetKind: string) => {
        const state = window as typeof window & {
          __tessikModFPrevented?: boolean;
        };
        return {
          prevented: state.__tessikModFPrevented === true,
          findOpen: document.querySelector("[data-card-find-input]") !== null,
          modalOpen: document.querySelector('[data-detail-modal="card"]') !== null,
          focused:
            document.activeElement?.getAttribute("data-test-editable-target") ===
            targetKind,
        };
      }, kind);
      checker.check(
        `Ctrl+F stays native in a ${kind} editable target`,
        focusedBefore &&
          !guard.prevented &&
          !guard.findOpen &&
          !guard.modalOpen &&
          guard.focused,
        `focusedBefore=${focusedBefore} prevented=${guard.prevented} findOpen=${guard.findOpen} modalOpen=${guard.modalOpen} focused=${guard.focused}`,
      );
      await page.evaluate(() => {
        const state = window as typeof window & {
          __tessikModFPrevented?: boolean;
        };
        state.__tessikModFPrevented = undefined;
      });
      await page.keyboard.press("Meta+F");
      await page.waitForTimeout(100);
      const metaGuard = await page.evaluate((targetKind: string) => {
        const state = window as typeof window & {
          __tessikModFPrevented?: boolean;
        };
        return {
          prevented: state.__tessikModFPrevented === true,
          findOpen: document.querySelector("[data-card-find-input]") !== null,
          modalOpen: document.querySelector('[data-detail-modal="card"]') !== null,
          focused:
            document.activeElement?.getAttribute("data-test-editable-target") ===
            targetKind,
        };
      }, kind);
      checker.check(
        `Meta+F stays native in a ${kind} editable target`,
        focusedBefore &&
          !metaGuard.prevented &&
          !metaGuard.findOpen &&
          !metaGuard.modalOpen &&
          metaGuard.focused,
        `focusedBefore=${focusedBefore} prevented=${metaGuard.prevented} findOpen=${metaGuard.findOpen} modalOpen=${metaGuard.modalOpen} focused=${metaGuard.focused}`,
      );
    }
    await page.evaluate(() => {
      document.querySelectorAll("[data-test-editable-target]").forEach((el) => {
        el.remove();
      });
      (
        window as typeof window & {
          __tessikModFCleanup?: () => void;
        }
      ).__tessikModFCleanup?.();
    });

    await composerInput.fill("");
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        active.blur();
      }
    });
    await page.keyboard.press("Control+Shift+M");
    const conversationForEscapeReady = await waitForStageReady(
      page,
      "conversation",
    );
    const conversationComposer = page
      .locator("[data-composer-input]")
      .first();
    await conversationComposer.focus();
    await page.keyboard.type("draft");
    await page.keyboard.press("Escape");
    const returnedToCards = await waitForStageReady(page, "cards");
    checker.check(
      "Escape still exits Conversation while typing in the composer",
      conversationForEscapeReady && returnedToCards,
      `conversation=${conversationForEscapeReady} returned=${returnedToCards}`,
    );
    await page.locator("[data-composer-input]").first().fill("");
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        active.blur();
      }
    });

    const sendCommandsBefore = (await handle.getCommandRequests()).length;
    const composeInput = page.locator("[data-composer-input]").first();
    await composeInput.fill("");
    const sendButton = page.locator("button.app-composer-send").first();
    const blankDisabled = await sendButton.isDisabled();
    await composeInput.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(120);
    const afterBlankCount = (await handle.getCommandRequests()).length;
    const afterBlankValue = await composeInput.inputValue();
    checker.check(
      "Enter on a blank composer draft does not send",
      blankDisabled &&
        afterBlankCount === sendCommandsBefore &&
        afterBlankValue === "",
      `disabled=${blankDisabled} commands=${afterBlankCount} value="${afterBlankValue}"`,
    );

    await page.keyboard.type("line one");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("line two");
    await page.waitForTimeout(80);
    const multilineValue = await composeInput.inputValue();
    const afterShiftEnterCount = (await handle.getCommandRequests()).length;
    checker.check(
      "Shift+Enter inserts a newline without sending",
      multilineValue === "line one\nline two" &&
        afterShiftEnterCount === sendCommandsBefore,
      `value=${JSON.stringify(multilineValue)} count=${afterShiftEnterCount}`,
    );

    await page.keyboard.press("Enter");
    const sendCompleted = await waitForCondition(
      page,
      async () =>
        (await handle.getCommandRequests()).length > sendCommandsBefore,
      3000,
    );
    const requestsAfterSend = await handle.getCommandRequests();
    const newRequests = requestsAfterSend.slice(sendCommandsBefore);
    const sendCommand = newRequests.find(
      (request) => request.command.type === "send_message",
    );
    const draftAfterSend = await composeInput
      .inputValue()
      .catch(() => "");
    checker.check(
      "Enter sends the composer draft as a send_message command",
      sendCompleted === true &&
        sendCommand !== undefined &&
        draftAfterSend === "",
      `new=${newRequests.length} types=${newRequests
        .map((request) => request.command.type)
        .join(",")} draft=${JSON.stringify(draftAfterSend)}`,
    );

    await ensureCardModalClosed(page);
    const decisionRow = page
      .locator('button[data-card-row][data-card-kind="decision"]')
      .first();
    const decisionRowCount = await decisionRow.count();
    if (decisionRowCount === 0) {
      checker.fail(
        "Cards: decision Card row is available to open",
        'no button[data-card-row][data-card-kind="decision"] control',
      );
    } else {
      const decisionRowId = await decisionRow.getAttribute("data-card-id");
      const decisionRowTitle = (
        await decisionRow
          .locator(".rail-row-title")
          .first()
          .innerText()
          .catch(() => "")
      ).trim();
      await decisionRow.click();
      const decisionModal = await waitForCardModalSnapshot(
        page,
        {
          cardId: decisionRowId ?? undefined,
          title: decisionRowTitle,
        },
        5000,
      );
      if (decisionModal !== null) {
        await waitForNoSelector(page, "[data-card-loading]", 5000);
      }
      checker.check(
        "Cards: decision row opens a labelled Card modal with focus inside",
        decisionModal !== null &&
          decisionModal.role === "dialog" &&
          decisionModal.ariaModal === "true" &&
          decisionModal.labelledBy !== null &&
          decisionModal.labelText === decisionRowTitle &&
          decisionModal.titleText === decisionRowTitle &&
          decisionModal.closeText === "Close Card" &&
          decisionModal.focusInside &&
          decisionModal.headerInert &&
          !decisionModal.modalInert,
        JSON.stringify({ decisionModal, decisionRowId, decisionRowTitle }),
      );
      checker.check(
        "Cards: modal renders the complete Card with pinned footer",
        decisionModal !== null &&
          decisionModal.hostCardId === decisionRowId &&
          decisionModal.footerInModalFooter,
        JSON.stringify(decisionModal),
      );
      const withdrawLocator = page.locator(
        `${CARD_MODAL_SELECTOR} [data-detail-modal-footer] [data-card-footer] [data-card-withdraw]`,
      );
      const cardTriggerCount = await withdrawLocator.count();
      if (cardTriggerCount === 0) {
        checker.fail(
          "Cards: open decision Card exposes Withdraw in the pinned footer",
          "no [data-card-withdraw] control in [data-detail-modal-footer]",
        );
        await ensureCardModalClosed(page);
      } else {
        const cardTrigger = withdrawLocator.first();
        await cardTrigger.focus();
        const focusedInCard = await page.evaluate(() => {
          const active = document.activeElement;
          const modal = document.querySelector('[data-detail-modal="card"]');
          const footer = document.querySelector("[data-detail-modal-footer]");
          return {
            matchesWithdraw:
              active instanceof HTMLElement &&
              active.matches("[data-card-withdraw]"),
            insideModal:
              active !== null &&
              modal instanceof HTMLElement &&
              modal.contains(active),
            insideFooter:
              active !== null &&
              footer instanceof HTMLElement &&
              footer.contains(active),
          };
        });
        checker.check(
          "Card control receives focus inside the modal footer",
          focusedInCard.matchesWithdraw &&
            focusedInCard.insideModal &&
            focusedInCard.insideFooter,
          JSON.stringify(focusedInCard),
        );
        const countBeforeDigits = (await handle.getCommandRequests()).length;
        await page.keyboard.press("1");
        await page.keyboard.press("2");
        await page.keyboard.press("3");
        await page.waitForTimeout(150);
        const requestsAfterDigits = await handle.getCommandRequests();
        const newDigitRequests = requestsAfterDigits.slice(countBeforeDigits);
        checker.check(
          "digit keys on a focused Card do not send answer_card",
          newDigitRequests.length === 0 &&
            !requestsAfterDigits.some(
              (request) => request.command.type === "answer_card",
            ),
          `new=${newDigitRequests.length} types=${newDigitRequests
            .map((request) => request.command.type)
            .join(",")}`,
        );
        checker.check(
          "digit keys on a focused Card do not open the withdraw dialog",
          (await page.locator(CARD_WITHDRAW_CONFIRM_SELECTOR).count()) === 0,
        );

        await cardTrigger.focus();
        await page.keyboard.press("Enter");
        const withdrawVisible = await waitForVisible(
          page,
          CARD_WITHDRAW_CONFIRM_SELECTOR,
          3000,
        );
        const withdrawDialog = await page.evaluate(() => {
          const dialog = document.querySelector(
            "[data-withdraw-confirm-dialog]",
          );
          if (!(dialog instanceof HTMLElement)) {
            return null;
          }
          const cardModal = document.querySelector(
            '[data-detail-modal="card"]',
          );
          const active = document.activeElement;
          const header = document.querySelector("header.shell-header");
          const announcer = document.querySelector("[data-live-announcer]");
          const labelledBy = dialog.getAttribute("aria-labelledby");
          const label =
            labelledBy === null ? null : document.getElementById(labelledBy);
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          return {
            role: dialog.getAttribute("role"),
            ariaModal: dialog.getAttribute("aria-modal"),
            labelledBy,
            labelText:
              label instanceof HTMLElement
                ? (label.textContent ?? "").trim()
                : "",
            focusInside: active !== null && dialog.contains(active),
            dialogInert: isInert(dialog),
            cardModalPresent: cardModal instanceof HTMLElement,
            cardModalInert: isInert(cardModal),
            inertCount: document.querySelectorAll("[inert]").length,
            headerInert: isInert(header),
            announcerInert: isInert(announcer),
          };
        });
        checker.check(
          "Card Withdraw opens a nested role=dialog confirmation",
          withdrawVisible &&
            withdrawDialog !== null &&
            withdrawDialog.role === "dialog" &&
            withdrawDialog.ariaModal === "true" &&
            withdrawDialog.labelledBy !== null &&
            withdrawDialog.labelText.length > 0 &&
            withdrawDialog.cardModalPresent,
          JSON.stringify(withdrawDialog),
        );
        checker.check(
          "Card Withdraw dialog receives focus inside the dialog",
          withdrawDialog !== null && withdrawDialog.focusInside,
          JSON.stringify(withdrawDialog),
        );
        checker.check(
          "Card Withdraw dialog marks the Card modal and background inert",
          withdrawDialog !== null &&
            withdrawDialog.inertCount > 0 &&
            withdrawDialog.headerInert &&
            withdrawDialog.cardModalInert &&
            !withdrawDialog.dialogInert &&
            !withdrawDialog.announcerInert,
          JSON.stringify(withdrawDialog),
        );
        let withdrawTrapOk = true;
        for (let index = 0; index < 4; index += 1) {
          await page.keyboard.press("Tab");
          const inside = await page.evaluate(() => {
            const dialog = document.querySelector(
              "[data-withdraw-confirm-dialog]",
            );
            return (
              dialog instanceof HTMLElement &&
              document.activeElement !== null &&
              dialog.contains(document.activeElement)
            );
          });
          if (!inside) {
            withdrawTrapOk = false;
          }
        }
        for (let index = 0; index < 2; index += 1) {
          await page.keyboard.press("Shift+Tab");
          const inside = await page.evaluate(() => {
            const dialog = document.querySelector(
              "[data-withdraw-confirm-dialog]",
            );
            return (
              dialog instanceof HTMLElement &&
              document.activeElement !== null &&
              dialog.contains(document.activeElement)
            );
          });
          if (!inside) {
            withdrawTrapOk = false;
          }
        }
        checker.check(
          "Card Withdraw dialog traps Tab and Shift+Tab inside",
          withdrawTrapOk,
        );
        await page.keyboard.press("Escape");
        const withdrawClosed = await waitForDetached(
          page,
          CARD_WITHDRAW_CONFIRM_SELECTOR,
          3000,
        );
        const afterConfirmEscape = await page.evaluate(() => {
          const active = document.activeElement;
          const cardModal = document.querySelector(
            '[data-detail-modal="card"]',
          );
          const header = document.querySelector("header.shell-header");
          const announcer = document.querySelector("[data-live-announcer]");
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          return {
            confirmGone:
              document.querySelector("[data-withdraw-confirm-dialog]") === null,
            cardModalOpen: cardModal instanceof HTMLElement,
            cardModalInert: isInert(cardModal),
            restoredWithdraw:
              active instanceof HTMLElement &&
              active.matches("[data-card-withdraw]"),
            headerInert: isInert(header),
            announcerInert: isInert(announcer),
          };
        });
        checker.check(
          "Escape closes only the Withdraw confirmation, keeps the Card modal open, and restores focus to Withdraw",
          withdrawClosed &&
            afterConfirmEscape.confirmGone &&
            afterConfirmEscape.cardModalOpen &&
            !afterConfirmEscape.cardModalInert &&
            afterConfirmEscape.restoredWithdraw &&
            afterConfirmEscape.headerInert &&
            !afterConfirmEscape.announcerInert,
          JSON.stringify({ withdrawClosed, afterConfirmEscape }),
        );
        const decisionModalClosed = await closeCardModalWithButton(page);
        const afterWithdrawModalClose = await page.evaluate(
          (expectedRowId: string | null) => {
            const active = document.activeElement;
            const header = document.querySelector("header.shell-header");
            return {
              modalGone:
                document.querySelector('[data-detail-modal="card"]') === null,
              rowFocused:
                active instanceof HTMLElement &&
                active.matches("button[data-card-row]") &&
                active.getAttribute("data-card-id") === expectedRowId,
              headerInert:
                header !== null &&
                (header.hasAttribute("inert") ||
                  header.closest("[inert]") !== null),
              inertCount: document.querySelectorAll("[inert]").length,
            };
          },
          decisionRowId,
        );
        checker.check(
          "Close Card closes the Card modal and returns focus to the originating decision row",
          decisionModalClosed &&
            afterWithdrawModalClose.modalGone &&
            afterWithdrawModalClose.rowFocused,
          JSON.stringify({
            decisionModalClosed,
            afterWithdrawModalClose,
          }),
        );
        checker.check(
          "Card Withdraw modal cleanup removes inert from the background",
          !afterWithdrawModalClose.headerInert &&
            afterWithdrawModalClose.inertCount === 0,
          JSON.stringify(afterWithdrawModalClose),
        );
      }
      await ensureCardModalClosed(page);
    }

    const settingsDialogReady = await navigateViaRail(page, "settings");
    const settingsForDialog =
      settingsDialogReady && (await waitForSettingsReady(page));
    checker.check(
      "settings available for confirmation dialog test",
      settingsForDialog,
    );
    if (settingsForDialog) {
      const dataOpened = await openSettingsSection(page, "data");
      checker.check("Settings Data section opens", dataOpened);
      if (dataOpened) {
        const eraseTrigger = page.locator("[data-settings-erase]").first();
        await eraseTrigger.focus();
        await page.keyboard.press("Enter");
        const eraseVisible = await waitForVisible(
          page,
          "[data-settings-erase-dialog]",
          3000,
        );
        const eraseDialog = await page.evaluate(() => {
          const dialog = document.querySelector("[data-settings-erase-dialog]");
          if (!(dialog instanceof HTMLElement)) {
            return null;
          }
          const active = document.activeElement;
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          const header = document.querySelector("header.shell-header");
          const rail = document.querySelector("nav.shell-rail");
          const settingsClose = document.querySelector("[data-settings-close]");
          const settingsTab = document.querySelector("[data-settings-tab]");
          const announcer = document.querySelector("[data-live-announcer]");
          const labelledBy = dialog.getAttribute("aria-labelledby");
          const label =
            labelledBy === null ? null : document.getElementById(labelledBy);
          return {
            role: dialog.getAttribute("role"),
            ariaModal: dialog.getAttribute("aria-modal"),
            labelledBy,
            labelText:
              label instanceof HTMLElement
                ? (label.textContent ?? "").trim()
                : "",
            focusInside: active !== null && dialog.contains(active),
            dialogInert: isInert(dialog),
            inertCount: document.querySelectorAll("[inert]").length,
            headerInert: isInert(header),
            railInert: isInert(rail),
            settingsCloseInert: isInert(settingsClose),
            settingsTabInert: isInert(settingsTab),
            announcerInert: isInert(announcer),
          };
        });
        checker.check(
          "Settings erase opens a role=dialog confirmation labelled by its title with focus inside",
          eraseVisible &&
            eraseDialog !== null &&
            eraseDialog.role === "dialog" &&
            eraseDialog.ariaModal === "true" &&
            eraseDialog.labelledBy !== null &&
            eraseDialog.labelText.length > 0 &&
            eraseDialog.focusInside,
          JSON.stringify(eraseDialog),
        );
        checker.check(
          "Settings erase dialog marks background content inert",
          eraseDialog !== null &&
            eraseDialog.inertCount > 0 &&
            eraseDialog.headerInert &&
            !eraseDialog.dialogInert &&
            !eraseDialog.announcerInert,
          JSON.stringify(eraseDialog),
        );
        checker.check(
          "Settings erase confirmation marks header, rail, and Settings chrome inert",
          eraseDialog !== null &&
            eraseDialog.headerInert &&
            eraseDialog.railInert &&
            eraseDialog.settingsCloseInert &&
            eraseDialog.settingsTabInert &&
            !eraseDialog.dialogInert,
          JSON.stringify(eraseDialog),
        );
        let eraseTrapOk = true;
        for (let index = 0; index < 3; index += 1) {
          await page.keyboard.press("Tab");
          const inside = await page.evaluate(() => {
            const dialog = document.querySelector(
              "[data-settings-erase-dialog]",
            );
            return (
              dialog instanceof HTMLElement &&
              document.activeElement !== null &&
              dialog.contains(document.activeElement)
            );
          });
          if (!inside) {
            eraseTrapOk = false;
          }
        }
        await page.keyboard.press("Shift+Tab");
        const insideAfterShiftTab = await page.evaluate(() => {
          const dialog = document.querySelector("[data-settings-erase-dialog]");
          return (
            dialog instanceof HTMLElement &&
            document.activeElement !== null &&
            dialog.contains(document.activeElement)
          );
        });
        if (!insideAfterShiftTab) {
          eraseTrapOk = false;
        }
        checker.check(
          "Settings erase dialog traps Tab and Shift+Tab inside",
          eraseTrapOk,
        );
        await page.keyboard.press("Escape");
        const eraseClosed = await waitForDetached(
          page,
          "[data-settings-erase-dialog]",
          3000,
        );
        const eraseRestore = await page.evaluate(() => {
          const active = document.activeElement;
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          const stage = document.querySelector(".shell-stage");
          const sheet = document.querySelector(".shell-content-sheet");
          const header = document.querySelector("header.shell-header");
          const rail = document.querySelector("nav.shell-rail");
          const settingsDialog = document.querySelector(
            "[data-settings-dialog]",
          );
          const inertElements = Array.from(
            document.querySelectorAll("[inert]"),
          );
          return {
            restored:
              active instanceof HTMLElement &&
              active.matches("[data-settings-erase]"),
            inertCount: inertElements.length,
            inertClasses: inertElements.map(
              (element) =>
                `${element.tagName.toLowerCase()}.${String(element.className)}`,
            ),
            stageInert: stage !== null && stage.hasAttribute("inert"),
            sheetInert: sheet !== null && sheet.hasAttribute("inert"),
            headerInert: isInert(header),
            railInert: isInert(rail),
            settingsDialogInert: isInert(settingsDialog),
            onlySettingsCoveredInert:
              inertElements.length === 2 &&
              inertElements.every(
                (element) =>
                  element.classList.contains("shell-stage") ||
                  element.classList.contains("shell-content-sheet"),
              ),
          };
        });
        checker.check(
          "Escape closes the Settings erase dialog and restores focus",
          eraseClosed && eraseRestore.restored,
          JSON.stringify(eraseRestore),
        );
        checker.check(
          "Settings erase modal cleanup removes its inert while Settings covers only the underlying workspace",
          eraseRestore.onlySettingsCoveredInert &&
            eraseRestore.stageInert &&
            eraseRestore.sheetInert &&
            !eraseRestore.headerInert &&
            !eraseRestore.railInert &&
            !eraseRestore.settingsDialogInert,
          JSON.stringify(eraseRestore),
        );
        const eraseSettingsStillOpen = await page.evaluate(() => {
          const dialog = document.querySelector("section[data-settings-dialog]");
          const app = document.querySelector(".app");
          const heading = document.querySelector("#shell-stage-heading");
          return {
            dialogOpen:
              dialog instanceof HTMLElement &&
              dialog.getAttribute("role") === "dialog",
            activeDestination: app?.getAttribute("data-active-destination") ?? null,
            headingText:
              heading instanceof HTMLElement
                ? (heading.textContent ?? "").trim()
                : "",
          };
        });
        checker.check(
          "Escape closes only the Settings erase confirmation and keeps Settings open",
          eraseClosed &&
            eraseSettingsStillOpen.dialogOpen &&
            eraseSettingsStillOpen.activeDestination === "settings" &&
            eraseSettingsStillOpen.headingText === VIEW_HEADINGS.settings,
          JSON.stringify(eraseSettingsStillOpen),
        );

        await page.keyboard.press("Escape");
        const eraseSettingsClosed = await waitForDetached(
          page,
          "[data-settings-dialog]",
          3000,
        );
        const eraseReturnedToCards = await waitForStageReady(page, "cards");
        const afterEraseSettingsClose = await page.evaluate(() => {
          const app = document.querySelector(".app");
          const active = document.activeElement;
          const heading = document.querySelector("#shell-stage-heading");
          return {
            activeDestination: app?.getAttribute("data-active-destination") ?? null,
            workspaceView: app?.getAttribute("data-workspace-view") ?? null,
            headingText:
              heading instanceof HTMLElement
                ? (heading.textContent ?? "").trim()
                : "",
            railTriggerFocused:
              active instanceof HTMLElement &&
              active.matches(
                '.shell-rail button[data-shell-destination="settings"]',
              ),
          };
        });
        checker.check(
          "Escape after the erase confirmation closes Settings and returns to Cards",
          eraseSettingsClosed &&
            eraseReturnedToCards &&
            afterEraseSettingsClose.activeDestination === "cards" &&
            afterEraseSettingsClose.workspaceView === "cards" &&
            afterEraseSettingsClose.headingText === VIEW_HEADINGS.cards &&
            afterEraseSettingsClose.railTriggerFocused,
          JSON.stringify({ eraseSettingsClosed, eraseReturnedToCards, afterEraseSettingsClose }),
        );

        const settingsForPaletteOrder = await navigateViaRail(page, "settings");
        const settingsReadyForPaletteOrder =
          settingsForPaletteOrder && (await waitForSettingsReady(page));
        checker.check(
          "Settings reopens for layered palette Escape ordering",
          settingsReadyForPaletteOrder,
        );
        if (settingsReadyForPaletteOrder) {
          await page.keyboard.press("Control+K");
          const paletteOverSettings = await waitForVisible(
            page,
            "[data-command-palette] [role='dialog']",
            3000,
          );
          checker.check(
            "Ctrl+K opens the command palette above Settings",
            paletteOverSettings,
          );
          if (paletteOverSettings) {
            await page.keyboard.press("Escape");
            const paletteOverSettingsClosed = await waitForDetached(
              page,
              "[data-command-palette]",
              3000,
            );
            const paletteFocusRestored =
              (await waitForCondition(
                page,
                async () =>
                  await page.evaluate(() => {
                    const active = document.activeElement;
                    return (
                      active instanceof HTMLElement &&
                      active.id === "shell-stage-heading"
                    );
                  }),
                2000,
              )) === true;
            const afterPaletteEscape = await page.evaluate(() => {
              const dialog = document.querySelector(
                "section[data-settings-dialog]",
              );
              const app = document.querySelector(".app");
              const heading = document.querySelector("#shell-stage-heading");
              return {
                dialogOpen:
                  dialog instanceof HTMLElement &&
                  dialog.getAttribute("role") === "dialog",
                activeDestination: app?.getAttribute("data-active-destination") ?? null,
                headingText:
                  heading instanceof HTMLElement
                    ? (heading.textContent ?? "").trim()
                    : "",
              };
            });
            checker.check(
              "Escape closes only the palette above Settings and restores focus to the Settings dialog",
              paletteOverSettingsClosed &&
                afterPaletteEscape.dialogOpen &&
                afterPaletteEscape.activeDestination === "settings" &&
                afterPaletteEscape.headingText === VIEW_HEADINGS.settings &&
                paletteFocusRestored,
              JSON.stringify({ ...afterPaletteEscape, paletteFocusRestored }),
            );
            await page.keyboard.press("Escape");
            const paletteSettingsClosed = await waitForDetached(
              page,
              "[data-settings-dialog]",
              3000,
            );
            const paletteReturnedToCards = await waitForStageReady(
              page,
              "cards",
            );
            checker.check(
              "Escape after the palette closes Settings and returns to Cards",
              paletteSettingsClosed && paletteReturnedToCards,
              `closed=${paletteSettingsClosed} cards=${paletteReturnedToCards}`,
            );
          }
        }
      }
    }

    const revokeSettingsNavigated = await navigateViaRail(page, "settings");
    const revokeSettingsReady =
      revokeSettingsNavigated && (await waitForSettingsReady(page));
    checker.check(
      "Settings available for revoke-device confirmation test",
      revokeSettingsReady,
    );
    if (revokeSettingsReady) {
      const devicesOpened = await openSettingsSection(page, "devices");
      checker.check("Settings Devices section opens", devicesOpened);
      if (devicesOpened) {
        const revokeTriggerVisible = await waitForVisible(
          page,
          "[data-settings-device-revoke]",
          3000,
        );
        checker.check(
          "seeded paired device exposes Revoke in Settings",
          revokeTriggerVisible,
        );
        if (revokeTriggerVisible) {
          const revokeTrigger = page
            .locator("[data-settings-device-revoke]")
            .first();
          await revokeTrigger.focus();
          await page.keyboard.press("Enter");
          const revokeVisible = await waitForVisible(
            page,
            "[data-settings-revoke-dialog]",
            3000,
          );
          const revokeDialog = await page.evaluate(() => {
            const dialog = document.querySelector(
              "[data-settings-revoke-dialog]",
            );
            if (!(dialog instanceof HTMLElement)) {
              return null;
            }
            const active = document.activeElement;
            const isInert = (element: Element | null): boolean =>
              element !== null &&
              (element.hasAttribute("inert") ||
                element.closest("[inert]") !== null);
            const header = document.querySelector("header.shell-header");
            const rail = document.querySelector("nav.shell-rail");
            const settingsClose = document.querySelector(
              "[data-settings-close]",
            );
            const settingsTab = document.querySelector("[data-settings-tab]");
            const announcer = document.querySelector("[data-live-announcer]");
            const labelledBy = dialog.getAttribute("aria-labelledby");
            const label =
              labelledBy === null ? null : document.getElementById(labelledBy);
            return {
              role: dialog.getAttribute("role"),
              ariaModal: dialog.getAttribute("aria-modal"),
              labelledBy,
              labelText:
                label instanceof HTMLElement
                  ? (label.textContent ?? "").trim()
                  : "",
              focusInside: active !== null && dialog.contains(active),
              dialogInert: isInert(dialog),
              headerInert: isInert(header),
              railInert: isInert(rail),
              settingsCloseInert: isInert(settingsClose),
              settingsTabInert: isInert(settingsTab),
              announcerInert: isInert(announcer),
            };
          });
          checker.check(
            "Settings revoke opens a labelled role=dialog confirmation with focus inside",
            revokeVisible &&
              revokeDialog !== null &&
              revokeDialog.role === "dialog" &&
              revokeDialog.ariaModal === "true" &&
              revokeDialog.labelledBy !== null &&
              revokeDialog.labelText.length > 0 &&
              revokeDialog.focusInside,
            JSON.stringify(revokeDialog),
          );
          checker.check(
            "Settings revoke confirmation marks header, rail, and Settings chrome inert",
            revokeDialog !== null &&
              revokeDialog.headerInert &&
              revokeDialog.railInert &&
              revokeDialog.settingsCloseInert &&
              revokeDialog.settingsTabInert &&
              !revokeDialog.dialogInert &&
              !revokeDialog.announcerInert,
            JSON.stringify(revokeDialog),
          );
          let revokeTrapOk = true;
          for (let index = 0; index < 3; index += 1) {
            await page.keyboard.press("Tab");
            const inside = await page.evaluate(() => {
              const dialog = document.querySelector(
                "[data-settings-revoke-dialog]",
              );
              return (
                dialog instanceof HTMLElement &&
                document.activeElement !== null &&
                dialog.contains(document.activeElement)
              );
            });
            if (!inside) {
              revokeTrapOk = false;
            }
          }
          await page.keyboard.press("Shift+Tab");
          const insideAfterRevokeShiftTab = await page.evaluate(() => {
            const dialog = document.querySelector(
              "[data-settings-revoke-dialog]",
            );
            return (
              dialog instanceof HTMLElement &&
              document.activeElement !== null &&
              dialog.contains(document.activeElement)
            );
          });
          if (!insideAfterRevokeShiftTab) {
            revokeTrapOk = false;
          }
          checker.check(
            "Settings revoke dialog traps Tab and Shift+Tab inside",
            revokeTrapOk,
          );
          await page.keyboard.press("Escape");
          const revokeClosed = await waitForDetached(
            page,
            "[data-settings-revoke-dialog]",
            3000,
          );
          const revokeRestore = await page.evaluate(() => {
            const active = document.activeElement;
            const isInert = (element: Element | null): boolean =>
              element !== null &&
              (element.hasAttribute("inert") ||
                element.closest("[inert]") !== null);
            const stage = document.querySelector(".shell-stage");
            const sheet = document.querySelector(".shell-content-sheet");
            const header = document.querySelector("header.shell-header");
            const rail = document.querySelector("nav.shell-rail");
            const settingsDialog = document.querySelector(
              "section[data-settings-dialog]",
            );
            const settingsClose = document.querySelector(
              "[data-settings-close]",
            );
            const settingsTab = document.querySelector("[data-settings-tab]");
            const announcer = document.querySelector("[data-live-announcer]");
            const inertElements = Array.from(
              document.querySelectorAll("[inert]"),
            );
            return {
              restored:
                active instanceof HTMLElement &&
                active.matches("[data-settings-device-revoke]"),
              settingsDialogOpen:
                settingsDialog instanceof HTMLElement &&
                settingsDialog.getAttribute("role") === "dialog",
              inertCount: inertElements.length,
              onlySettingsCoveredInert:
                inertElements.length === 2 &&
                inertElements.every(
                  (element) =>
                    element.classList.contains("shell-stage") ||
                    element.classList.contains("shell-content-sheet"),
                ),
              stageInert: stage !== null && stage.hasAttribute("inert"),
              sheetInert: sheet !== null && sheet.hasAttribute("inert"),
              headerInert: isInert(header),
              railInert: isInert(rail),
              settingsCloseInert: isInert(settingsClose),
              settingsTabInert: isInert(settingsTab),
              settingsDialogInert: isInert(settingsDialog),
              announcerInert: isInert(announcer),
            };
          });
          checker.check(
            "Escape closes only the Settings revoke confirmation, keeps Settings open, and restores focus to Revoke",
            revokeClosed &&
              revokeRestore.restored &&
              revokeRestore.settingsDialogOpen,
            JSON.stringify(revokeRestore),
          );
          checker.check(
            "Settings revoke modal cleanup leaves only covered workspace inert with Settings open",
            revokeRestore.onlySettingsCoveredInert &&
              revokeRestore.stageInert &&
              revokeRestore.sheetInert &&
              !revokeRestore.headerInert &&
              !revokeRestore.railInert &&
              !revokeRestore.settingsCloseInert &&
              !revokeRestore.settingsTabInert &&
              !revokeRestore.settingsDialogInert &&
              !revokeRestore.announcerInert,
            JSON.stringify(revokeRestore),
          );
          await page.keyboard.press("Escape");
          const revokeSettingsClosed = await waitForDetached(
            page,
            "[data-settings-dialog]",
            3000,
          );
          const revokeReturnedToCards = await waitForStageReady(page, "cards");
          checker.check(
            "Escape after the revoke confirmation closes Settings and returns to Cards",
            revokeSettingsClosed && revokeReturnedToCards,
            `closed=${revokeSettingsClosed} cards=${revokeReturnedToCards}`,
          );
        }
      }
    }
  } catch (error) {
    checker.fail("behavior suite unexpected error", String(error));
  } finally {
    checkHandleErrors(handle, checker, context, "behavior handle");
    await handle.close().catch(() => undefined);
  }
}

async function runConversationTimestampChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const fixture = CONVERSATION_TIMESTAMP_FIXTURE;
  const handle = await context.openApp({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    conversationTranscripts: {
      [SEED_IDS.sessionMind]: {
        entries: [
          {
            id: "0190d8f0-0000-7000-8000-000000000501",
            createdAt: fixture.citizenCreatedAt,
            type: "user_message",
            content: {
              messageId: fixture.citizenMessageId,
              text: "Timestamped citizen message",
            },
          },
          {
            id: "0190d8f0-0000-7000-8000-000000000503",
            created_at: fixture.mindCreatedAt,
            type: "assistant_message",
            content: {
              message_id: fixture.mindMessageId,
              text: "Timestamped mind message",
            },
          },
          {
            id: fixture.markerEntryId,
            type: "notice",
            content: {
              message: "Marker without timestamp",
            },
          },
          {
            id: "0190d8f0-0000-7000-8000-000000000507",
            type: "assistant_message",
            content: {
              messageId: fixture.untimestampedMessageId,
              text: "Untimestamped mind message",
            },
          },
        ],
      },
    },
  });
  const { page } = handle;
  try {
    const conversationReady = await navigateViaRail(page, "conversation");
    checker.check(
      "conversation timestamp setup: Conversation stage loaded",
      conversationReady,
    );
    if (!conversationReady) {
      return;
    }

    const entriesRendered = await waitForCondition(page, async () =>
      await page.evaluate(
        ({
          citizenMessageId,
          mindMessageId,
          untimestampedMessageId,
        }: {
          citizenMessageId: string;
          mindMessageId: string;
          untimestampedMessageId: string;
        }) => {
          const hasMessage = (messageId: string) =>
            document.querySelector(`[data-message-id="${messageId}"]`) !== null;
          const hasMarker =
            document.querySelector('[data-conversation-item="marker"]') !==
            null;
          return (
            hasMessage(citizenMessageId) &&
            hasMessage(mindMessageId) &&
            hasMarker &&
            hasMessage(untimestampedMessageId)
          );
        },
        {
          citizenMessageId: fixture.citizenMessageId,
          mindMessageId: fixture.mindMessageId,
          untimestampedMessageId: fixture.untimestampedMessageId,
        },
      ),
    );
    checker.check(
      "conversation timestamp: seeded transcript entries render",
      entriesRendered === true,
      "expected both timestamped messages, one marker, and one untimestamped message",
    );

    const timestampState = await page.evaluate(
      ({
        citizenMessageId,
        mindMessageId,
        untimestampedMessageId,
        citizenCreatedAt,
        mindCreatedAt,
      }: {
        citizenMessageId: string;
        mindMessageId: string;
        untimestampedMessageId: string;
        citizenCreatedAt: string;
        mindCreatedAt: string;
      }) => {
        const formatExpected = (value: string) => {
          const date = new Date(value);
          const dateText = new Intl.DateTimeFormat(undefined, {
            dateStyle: "medium",
          }).format(date);
          const timeText = new Intl.DateTimeFormat(undefined, {
            timeStyle: "short",
          }).format(date);
          return `${dateText} ${timeText}`;
        };
        const readMessageTime = (messageId: string) => {
          const item = document.querySelector(
            `[data-message-id="${messageId}"]`,
          );
          if (item === null) {
            return {
              itemPresent: false,
              hasAnyTime: false,
              timePresent: false,
              dateTime: null,
              text: "",
            };
          }
          const anyTime = item.querySelector("time");
          const timed = item.querySelector("time[data-conversation-time]");
          return {
            itemPresent: true,
            hasAnyTime: anyTime !== null,
            timePresent: timed !== null,
            dateTime: timed?.getAttribute("datetime") ?? null,
            text: (timed?.textContent ?? "").trim(),
          };
        };
        const marker = document.querySelector(
          '[data-conversation-item="marker"]',
        );
        return {
          citizen: readMessageTime(citizenMessageId),
          mind: readMessageTime(mindMessageId),
          untimestamped: readMessageTime(untimestampedMessageId),
          markerPresent: marker !== null,
          markerHasTime: marker !== null && marker.querySelector("time") !== null,
          totalTimeCount: document.querySelectorAll("time").length,
          expectedCitizenText: formatExpected(citizenCreatedAt),
          expectedMindText: formatExpected(mindCreatedAt),
        };
      },
      {
        citizenMessageId: fixture.citizenMessageId,
        mindMessageId: fixture.mindMessageId,
        untimestampedMessageId: fixture.untimestampedMessageId,
        citizenCreatedAt: fixture.citizenCreatedAt,
        mindCreatedAt: fixture.mindCreatedAt,
      },
    );

    checker.check(
      "conversation timestamp: timestamped citizen message renders time with normalized dateTime and shared Intl text",
      timestampState.citizen.timePresent &&
        timestampState.citizen.dateTime === fixture.citizenCreatedAt &&
        timestampState.citizen.text === timestampState.expectedCitizenText,
      JSON.stringify({
        citizen: timestampState.citizen,
        expectedCitizenText: timestampState.expectedCitizenText,
        createdAt: fixture.citizenCreatedAt,
      }),
    );
    checker.check(
      "conversation timestamp: timestamped mind message renders time with normalized snake_case dateTime and shared Intl text",
      timestampState.mind.timePresent &&
        timestampState.mind.dateTime === fixture.mindCreatedAt &&
        timestampState.mind.text === timestampState.expectedMindText,
      JSON.stringify({
        mind: timestampState.mind,
        expectedMindText: timestampState.expectedMindText,
        createdAt: fixture.mindCreatedAt,
      }),
    );
    checker.check(
      "conversation timestamp: marker item renders no time element",
      timestampState.markerPresent && !timestampState.markerHasTime,
      JSON.stringify({
        markerPresent: timestampState.markerPresent,
        markerHasTime: timestampState.markerHasTime,
      }),
    );
    checker.check(
      "conversation timestamp: untimestamped message renders no time element",
      timestampState.untimestamped.itemPresent &&
        !timestampState.untimestamped.hasAnyTime,
      JSON.stringify(timestampState.untimestamped),
    );
    checker.check(
      "conversation timestamp: exactly two time elements render",
      timestampState.totalTimeCount === 2,
      `found ${timestampState.totalTimeCount} time element(s)`,
    );
  } catch (error) {
    checker.fail(
      "conversation timestamp suite unexpected error",
      String(error),
    );
  } finally {
    checkHandleErrors(
      handle,
      checker,
      context,
      "conversation timestamp handle",
    );
    checker.check(
      "conversation timestamp: zero page errors",
      handle.pageErrors.length === 0,
      handle.pageErrors.slice(0, 5).join(" | "),
    );
    checker.check(
      "conversation timestamp: zero console errors",
      handle.consoleErrors.length === 0,
      handle.consoleErrors.slice(0, 5).join(" | "),
    );
    await handle.close().catch(() => undefined);
  }
}

async function runCardFrameLanguageChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const handle = await context.openApp({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const { page } = handle;
  try {
    const cardsReady = await waitForStageReady(page, "cards");
    checker.check(
      "card frame language setup: Cards stage loaded",
      cardsReady,
    );
    if (!cardsReady) {
      return;
    }

    const cardRow = page.locator("button[data-card-row]").first();
    const cardRowCount = await cardRow.count();
    let cardRowId: string | null = null;
    let cardRowTitle = "";
    let modalOpened = false;
    if (cardRowCount === 0) {
      checker.fail(
        "card frame language setup: Card modal opened from rail row",
        "no button[data-card-row] control",
      );
    } else {
      cardRowId = await cardRow.getAttribute("data-card-id");
      cardRowTitle = (
        await cardRow
          .locator(".rail-row-title")
          .first()
          .innerText()
          .catch(() => "")
      ).trim();
      await cardRow.click();
      const modal = await waitForCardModalSnapshot(
        page,
        { cardId: cardRowId ?? undefined, title: cardRowTitle },
        5000,
      );
      modalOpened =
        modal !== null &&
        modal.role === "dialog" &&
        modal.ariaModal === "true";
      checker.check(
        "card frame language setup: Card modal opened from rail row",
        modalOpened &&
          modal !== null &&
          modal.focusInside &&
          modal.headerInert &&
          !modal.modalInert,
        JSON.stringify(modal),
      );
    }

    const frameState = modalOpened
      ? await waitForCondition(page, async () => {
          const locator = page
            .locator(
              `${CARD_MODAL_SELECTOR} [data-card-body] .card-body-frame .card-frame-iframe`,
            )
            .first();
          if ((await locator.count()) === 0) {
            return null;
          }
          const iframe = await locator.elementHandle();
          if (iframe === null) {
            return null;
          }
          const title = await iframe.getAttribute("title");
          const sandbox = await iframe.getAttribute("sandbox");
          const hasSrcdoc = (await iframe.getAttribute("srcdoc")) !== null;
          const containment = await iframe.evaluate((element) => ({
            insideCardModal:
              element.closest('[data-detail-modal="card"]') !== null,
            insideCardBody: element.closest("[data-card-body]") !== null,
            insideCardHost:
              element.closest(".card-host[data-card-id]") !== null,
            hostCardId:
              element
                .closest(".card-host[data-card-id]")
                ?.getAttribute("data-card-id") ?? null,
          }));
          const frame = await iframe.contentFrame();
          if (frame === null) {
            return null;
          }
          let lang: string | null = null;
          try {
            lang = await frame.evaluate(() =>
              document.documentElement.getAttribute("lang"),
            );
          } catch {
            return null;
          }
          if (lang === null) {
            return null;
          }
          return { title, sandbox, hasSrcdoc, lang, containment };
        })
      : null;

    checker.check(
      "card frame language: generated frame document declares lang en",
      frameState !== null && frameState.lang === "en",
      JSON.stringify(frameState),
    );
    checker.check(
      "card frame language: host iframe title remains present",
      frameState !== null && frameState.title === "Card content",
      JSON.stringify(frameState),
    );
    checker.check(
      "card frame language: containment attributes remain intact",
      frameState !== null &&
        frameState.sandbox === "allow-scripts" &&
        frameState.hasSrcdoc,
      JSON.stringify(frameState),
    );
    checker.check(
      "card frame language: frame is contained within the open Card modal and body",
      frameState !== null &&
        frameState.containment.insideCardModal &&
        frameState.containment.insideCardBody &&
        frameState.containment.insideCardHost &&
        frameState.containment.hostCardId === cardRowId,
      JSON.stringify(frameState),
    );

    if (modalOpened) {
      const modalClosed = await closeCardModalWithButton(page);
      const afterClose = await page.evaluate((expectedRowId: string | null) => {
        const active = document.activeElement;
        return {
          modalGone:
            document.querySelector('[data-detail-modal="card"]') === null,
          rowFocused:
            active instanceof HTMLElement &&
            active.matches("button[data-card-row]") &&
            active.getAttribute("data-card-id") === expectedRowId,
        };
      }, cardRowId);
      checker.check(
        "card frame language: Card modal closes and returns focus to the row",
        modalClosed && afterClose.modalGone && afterClose.rowFocused,
        JSON.stringify({ modalClosed, afterClose }),
      );
    }
    await ensureCardModalClosed(page);
  } catch (error) {
    checker.fail("card frame language suite unexpected error", String(error));
  } finally {
    checkHandleErrors(
      handle,
      checker,
      context,
      "card frame language handle",
    );
    checker.check(
      "card frame language: zero page errors",
      handle.pageErrors.length === 0,
      handle.pageErrors.slice(0, 5).join(" | "),
    );
    checker.check(
      "card frame language: zero console errors",
      handle.consoleErrors.length === 0,
      handle.consoleErrors.slice(0, 5).join(" | "),
    );
    await handle.close().catch(() => undefined);
  }
}

async function runMacModFChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const handle = await context.openApp({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    initScript: [
      'Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });',
      'Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });',
    ].join("\n"),
  });
  const { page } = handle;
  try {
    const cardsReady = await waitForStageReady(page, "cards");
    checker.check("mac mod+f setup: Cards stage loaded", cardsReady);
    if (!cardsReady) {
      return;
    }
    const platform = await page.evaluate(() => navigator.platform);
    checker.check(
      "mac mod+f setup: platform spoof active",
      platform === "MacIntel",
      `platform=${platform}`,
    );

    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        active.blur();
      }
    });
    const modalBeforeFind = await page.locator(CARD_MODAL_SELECTOR).count();
    const findCountBefore = await page.locator("[data-card-find-input]").count();
    await page.keyboard.press("Meta+F");
    const findOpen = await waitForVisible(page, "[data-card-find-input]", 3000);
    const findFocused =
      (await waitForCondition(
        page,
        async () =>
          await page.evaluate(
            () =>
              document.activeElement?.matches("[data-card-find-input]") ?? false,
          ),
        1500,
      )) === true;
    const railFindState = await page.evaluate(() => {
      const input = document.querySelector("[data-card-find-input]");
      return {
        modalOpen:
          document.querySelector('[data-detail-modal="card"]') !== null,
        railFind:
          input instanceof HTMLElement &&
          input.closest("[data-cards-stage]") !== null,
        listPresent: document.querySelector("[data-cards-list]") !== null,
      };
    });
    checker.check(
      "Meta+F opens Card find on Cards",
      modalBeforeFind === 0 &&
        findCountBefore === 0 &&
        findOpen &&
        railFindState.railFind &&
        railFindState.listPresent &&
        !railFindState.modalOpen,
      `modalBefore=${modalBeforeFind} before=${findCountBefore} open=${findOpen} state=${JSON.stringify(railFindState)}`,
    );
    checker.check("Meta+F Card find focuses its input", findFocused);
    await page.keyboard.press("Escape");
    const findClosed = await waitForDetached(
      page,
      "[data-card-find-input]",
      2000,
    );
    const findTriggerFocused =
      (await waitForCondition(
        page,
        async () =>
          await page.evaluate(
            () =>
              document.activeElement?.matches("[data-card-find-open]") ?? false,
          ),
        1500,
      )) === true;
    const findRestoreState = await page.evaluate(() => ({
      modalOpen: document.querySelector('[data-detail-modal="card"]') !== null,
      listPresent: document.querySelector("[data-cards-list]") !== null,
      rowCount: document.querySelectorAll("button[data-card-row]").length,
    }));
    checker.check(
      "Escape closes Meta+F Card find and restores focus to its trigger",
      findClosed &&
        findTriggerFocused &&
        !findRestoreState.modalOpen &&
        findRestoreState.listPresent &&
        findRestoreState.rowCount > 0,
      `closed=${findClosed} restored=${findTriggerFocused} state=${JSON.stringify(findRestoreState)}`,
    );

    const composerInput = page.locator("[data-composer-input]").first();
    await composerInput.focus();
    await page.evaluate(() => {
      const state = window as typeof window & {
        __tessikModFPrevented?: boolean;
      };
      state.__tessikModFPrevented = undefined;
      const onKeyDown = (event: KeyboardEvent) => {
        if (
          event.key.toLowerCase() === "f" &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey
        ) {
          state.__tessikModFPrevented = event.defaultPrevented;
        }
      };
      window.addEventListener("keydown", onKeyDown);
      (
        window as typeof window & {
          __tessikModFCleanup?: () => void;
        }
      ).__tessikModFCleanup = () =>
        window.removeEventListener("keydown", onKeyDown);
    });
    await page.keyboard.press("Meta+F");
    await page.waitForTimeout(100);
    const composerMetaF = await page.evaluate(() => {
      const state = window as typeof window & {
        __tessikModFPrevented?: boolean;
      };
      return {
        prevented: state.__tessikModFPrevented === true,
        findOpen: document.querySelector("[data-card-find-input]") !== null,
        modalOpen: document.querySelector('[data-detail-modal="card"]') !== null,
        focused:
          document.activeElement?.matches("[data-composer-input]") ?? false,
      };
    });
    checker.check(
      "Meta+F stays native in the composer and does not open Card find",
      !composerMetaF.prevented &&
        !composerMetaF.findOpen &&
        !composerMetaF.modalOpen &&
        composerMetaF.focused,
      `prevented=${composerMetaF.prevented} findOpen=${composerMetaF.findOpen} modalOpen=${composerMetaF.modalOpen} focused=${composerMetaF.focused}`,
    );
    for (const kind of ["input", "select", "contenteditable"] as const) {
      await page.evaluate((targetKind: string) => {
        document.querySelectorAll("[data-test-editable-target]").forEach((el) => {
          el.remove();
        });
        let target: HTMLElement;
        if (targetKind === "input") {
          const input = document.createElement("input");
          input.type = "text";
          input.value = "editable";
          target = input;
        } else if (targetKind === "select") {
          const select = document.createElement("select");
          const option = document.createElement("option");
          option.textContent = "Option";
          select.append(option);
          target = select;
        } else {
          const editable = document.createElement("div");
          editable.contentEditable = "true";
          editable.textContent = "editable";
          target = editable;
        }
        target.setAttribute("data-test-editable-target", targetKind);
        document.body.append(target);
        target.focus();
        (window as typeof window & { __tessikModFPrevented?: boolean }).__tessikModFPrevented =
          undefined;
      }, kind);
      const focusedBefore = await page.evaluate(
        (targetKind: string) =>
          document.activeElement?.getAttribute("data-test-editable-target") ===
          targetKind,
        kind,
      );
      await page.keyboard.press("Meta+F");
      await page.waitForTimeout(100);
      const guard = await page.evaluate((targetKind: string) => {
        const state = window as typeof window & {
          __tessikModFPrevented?: boolean;
        };
        return {
          prevented: state.__tessikModFPrevented === true,
          findOpen: document.querySelector("[data-card-find-input]") !== null,
          modalOpen: document.querySelector('[data-detail-modal="card"]') !== null,
          focused:
            document.activeElement?.getAttribute("data-test-editable-target") ===
            targetKind,
        };
      }, kind);
      checker.check(
        `Meta+F stays native in a ${kind} editable target`,
        focusedBefore &&
          !guard.prevented &&
          !guard.findOpen &&
          !guard.modalOpen &&
          guard.focused,
        `focusedBefore=${focusedBefore} prevented=${guard.prevented} findOpen=${guard.findOpen} modalOpen=${guard.modalOpen} focused=${guard.focused}`,
      );
    }
    await page.evaluate(() => {
      document.querySelectorAll("[data-test-editable-target]").forEach((el) => {
        el.remove();
      });
      (
        window as typeof window & {
          __tessikModFCleanup?: () => void;
        }
      ).__tessikModFCleanup?.();
    });
  } catch (error) {
    checker.fail("mac mod+f suite unexpected error", String(error));
  } finally {
    checkHandleErrors(handle, checker, context, "mac mod+f handle");
    checker.check(
      "mac mod+f: zero page errors",
      handle.pageErrors.length === 0,
      handle.pageErrors.slice(0, 5).join(" | "),
    );
    checker.check(
      "mac mod+f: zero console errors",
      handle.consoleErrors.length === 0,
      handle.consoleErrors.slice(0, 5).join(" | "),
    );
    await handle.close().catch(() => undefined);
  }
}

export const accessibilitySuite: BrowserSuite = {
  name: "accessibility",
  async run(context: BrowserSuiteContext): Promise<SuiteReport> {
    const checker = createChecker("accessibility");
    context.log("accessibility: running axe scans across shells and settings");
    await runAxeChecks(context, checker);
    context.log("accessibility: running narrow drawer axe scan");
    await runNarrowDrawerAxeChecks(context, checker);
    context.log("accessibility: running narrow settings axe scans");
    await runNarrowSettingsAxeChecks(context, checker);
    context.log("accessibility: running keyboard, dialog, and announcement checks");
    await runBehaviorChecks(context, checker);
    context.log("accessibility: running mac mod+f checks");
    await runMacModFChecks(context, checker);
    context.log("accessibility: running conversation timestamp checks");
    await runConversationTimestampChecks(context, checker);
    context.log("accessibility: running card frame language checks");
    await runCardFrameLanguageChecks(context, checker);
    context.log(
      `accessibility: ${checker.report.passed}/${checker.report.checks} checks passed`,
    );
    return checker.report;
  },
};
