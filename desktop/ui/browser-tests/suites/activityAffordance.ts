import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import { SEED_IDS, SEED_TEXT } from "../lib/seed";
import type {
  AppPageHandle,
  AppPageOptions,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
} from "../lib/types";

const POLL_INTERVAL_MS = 40;
const WAIT_TIMEOUT_MS = 5000;

const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

const EXPECTED_RESTING_BACKGROUND = "rgb(28, 27, 26)";
const EXPECTED_HOVER_BACKGROUND = "rgb(40, 39, 38)";
const EXPECTED_CURRENT_BACKGROUND = "rgb(40, 39, 38)";
const EXPECTED_SUBTLE_BORDER = "rgb(52, 51, 49)";
const EXPECTED_STRONG_BORDER = "rgb(122, 120, 115)";
const EXPECTED_ACCENT_BORDER = "rgb(232, 176, 75)";

const RAW_EVENT_TYPES = [
  "card_created",
  "card_answered",
  "card_withdrawn",
  "task_created",
  "task_status_changed",
  "task_settled",
  "drone_dispatched",
  "drone_reported",
  "drone_interrupted",
  "drone_finished",
  "drone_failed",
  "drone_cancelled",
  "turn_cutoff_opened",
  "turn_cutoff_resolved",
  "turn_cutoff_dismissed",
] as const;

const RAW_MODAL_PATTERNS: readonly RegExp[] = [
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  new RegExp(`\\b(?:${RAW_EVENT_TYPES.join("|")})\\b`),
  /"(?:cardId|taskId|projectId|droneId|sessionId|payload|refs)"/,
  /activity-seq-\d/,
  /activity-title-\d/,
  /\b(?:cardId|taskId|projectId|droneId|sessionId)\b/,
];

interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string; failureSummary: string }>;
}

interface ActivityRowSnapshot {
  id: string;
  seq: string;
  category: string;
  target: string | null;
  tagName: string;
  title: string;
  typeLabel: string;
  hasRailRowAttr: boolean;
  hasRailRowClass: boolean;
  hasSelectedAttr: boolean;
  ariaCurrent: string | null;
  hasCurrentClass: boolean;
  timeCount: number;
  indicatorCount: number;
  insideDay: boolean;
  insideList: boolean;
  background: string;
  borderWidth: string;
  borderColor: string;
  cursor: string;
  height: number;
  width: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface DaySnapshot {
  dayKey: string;
  label: string;
  rowCount: number;
}

interface ActivitySnapshot {
  panelBackground: string;
  rows: ActivityRowSnapshot[];
  days: DaySnapshot[];
  nonButtonRowCount: number;
  legacySpanCount: number;
  legacyItemCount: number;
}

interface ModalFieldSnapshot {
  term: string;
  value: string;
  text: string;
}

interface ActivityModalSnapshot {
  role: string | null;
  ariaModal: string | null;
  labelledBy: string | null;
  labelText: string;
  titleText: string;
  closeText: string;
  autoHeight: boolean;
  timestampTimeText: string;
  timestampDateTime: string | null;
  fields: {
    timestamp: ModalFieldSnapshot;
    actor: ModalFieldSnapshot;
    project: ModalFieldSnapshot;
    target: ModalFieldSnapshot;
  };
  hasOpenButton: boolean;
  openTarget: string | null;
  openLabel: string;
  openDisabled: boolean;
  visibleText: string;
  focusInside: boolean;
}

interface ActivitySeed {
  events: { events: unknown[] };
  timestamps: Record<number, string>;
}

interface ExpectedActivityModal {
  title: string;
  actor: string;
  project: string;
  target: string;
  openTarget: string | null;
  openLabel: string | null;
  timestampIso: string;
}

function localNoonIso(daysAgo: number): string {
  const now = new Date();
  const date = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - daysAgo,
    12,
    0,
    0,
    0,
  );
  return date.toISOString();
}

function buildActivitySeed(): ActivitySeed {
  const todayNoon = localNoonIso(0);
  const today = Date.parse(todayNoon);
  const yesterdayNoon = localNoonIso(1);
  const seq1 = new Date(today).toISOString();
  const seq2 = new Date(today + 10_000).toISOString();
  const seq3 = new Date(today + 20_000).toISOString();
  const seq4 = yesterdayNoon;

  return {
    events: {
      events: [
        {
          seq: 1,
          type: "card_created",
          actor: { kind: "host" },
          createdAt: seq1,
          refs: {
            projectId: SEED_IDS.projectCore,
            taskId: SEED_IDS.taskBuild,
            droneId: null,
            cardId: SEED_IDS.cardDecision,
            sessionId: null,
          },
          payload: {
            cardId: SEED_IDS.cardDecision,
            cardTitle: SEED_TEXT.cardDecisionTitle,
            status: "open",
          },
        },
        {
          seq: 2,
          type: "task_created",
          actor: { kind: "mind" },
          createdAt: seq2,
          refs: {
            projectId: SEED_IDS.projectHarbor,
            taskId: SEED_IDS.taskBlocked,
            droneId: null,
            cardId: null,
            sessionId: null,
          },
          payload: {
            taskId: SEED_IDS.taskBlocked,
            taskKey: SEED_TEXT.taskBlockedKey,
            taskTitle: SEED_TEXT.taskBlockedTitle,
            status: "open",
          },
        },
        {
          seq: 3,
          type: "drone_dispatched",
          actor: { kind: "host" },
          createdAt: seq3,
          refs: {
            projectId: SEED_IDS.projectHarbor,
            taskId: SEED_IDS.taskBlocked,
            droneId: SEED_IDS.droneRunning,
            cardId: null,
            sessionId: null,
          },
          payload: {
            droneId: SEED_IDS.droneRunning,
            droneTaskId: SEED_IDS.taskBlocked,
            taskId: SEED_IDS.taskBlocked,
            taskKey: SEED_TEXT.taskBlockedKey,
            taskTitle: SEED_TEXT.taskBlockedTitle,
          },
        },
        {
          seq: 4,
          type: "card_created",
          actor: { kind: "mind" },
          createdAt: seq4,
          refs: {
            projectId: null,
            taskId: null,
            droneId: null,
            cardId: null,
            sessionId: null,
          },
          payload: {
            cardTitle: "Archived card event without a target",
            status: "open",
          },
        },
      ],
    },
    timestamps: {
      1: seq1,
      2: seq2,
      3: seq3,
      4: seq4,
    },
  };
}

function activityRowSelector(seq: number): string {
  return `button[data-activity-line][data-activity-seq="${seq}"]`;
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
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

async function isVisible(page: Page, selector: string): Promise<boolean> {
  const locator = page.locator(selector).first();
  if ((await locator.count()) === 0) {
    return false;
  }
  return await locator.isVisible();
}

async function waitForVisible(
  page: Page,
  selector: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const locator = page.locator(selector).first();
  try {
    await locator.waitFor({ state: "visible", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function waitForNoSelector(
  page: Page,
  selector: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await page.locator(selector).count()) === 0) {
      return true;
    }
    await page.waitForTimeout(POLL_INTERVAL_MS);
  }
  return (await page.locator(selector).count()) === 0;
}

async function waitForShellView(page: Page, view: string): Promise<boolean> {
  return await waitForVisible(page, `[data-shell-view="${view}"]`);
}

async function openActivity(page: Page): Promise<boolean> {
  await page
    .locator('button[data-shell-destination="activity"]')
    .first()
    .click();
  const stageReady = await waitForVisible(page, "[data-activity-stage]");
  if (!stageReady) {
    return false;
  }
  await waitForNoSelector(page, "[data-activity-loading]");
  return await waitForVisible(page, "[data-activity-day]");
}

async function collectActivitySnapshot(page: Page): Promise<ActivitySnapshot> {
  return await page.evaluate(() => {
    const normalize = (value: string | null | undefined): string =>
      (value ?? "").replace(/\s+/g, " ").trim();
    const stage = document.querySelector<HTMLElement>("[data-activity-stage]");
    const panelBackground =
      stage === null ? "" : window.getComputedStyle(stage).backgroundColor;
    const rowElements = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        "button[data-activity-line][data-activity-id]",
      ),
    );
    const rows = rowElements.map((button) => {
      const style = window.getComputedStyle(button);
      const rect = button.getBoundingClientRect();
      return {
        id: button.getAttribute("data-activity-id") ?? "",
        seq: button.getAttribute("data-activity-seq") ?? "",
        category: button.getAttribute("data-activity-category") ?? "",
        target: button.getAttribute("data-activity-target"),
        tagName: button.tagName,
        title: normalize(
          button.querySelector(".rail-row-title")?.textContent,
        ),
        typeLabel: normalize(
          button.querySelector(".rail-row-type")?.textContent,
        ),
        hasRailRowAttr: button.hasAttribute("data-rail-row"),
        hasRailRowClass: button.classList.contains("rail-row"),
        hasSelectedAttr: button.hasAttribute("data-activity-selected"),
        ariaCurrent: button.getAttribute("aria-current"),
        hasCurrentClass: button.classList.contains("rail-row-current"),
        timeCount: button.querySelectorAll("time, .activity-time").length,
        indicatorCount: button.querySelectorAll(
          "[data-activity-open-indicator], .activity-open-indicator",
        ).length,
        insideDay: button.closest("[data-activity-day]") !== null,
        insideList: button.closest("[data-activity-list]") !== null,
        background: style.backgroundColor,
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        cursor: style.cursor,
        height: rect.height,
        width: rect.width,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      };
    });
    const days = Array.from(
      document.querySelectorAll<HTMLElement>("[data-activity-day]"),
    ).map((section) => ({
      dayKey: section.getAttribute("data-activity-day") ?? "",
      label: normalize(
        section.querySelector(".activity-day-label")?.textContent,
      ),
      rowCount: section.querySelectorAll(
        "button[data-activity-line][data-activity-id]",
      ).length,
    }));
    return {
      panelBackground,
      rows,
      days,
      nonButtonRowCount: document.querySelectorAll(
        "[data-activity-line]:not(button)",
      ).length,
      legacySpanCount: document.querySelectorAll("span.activity-line").length,
      legacyItemCount: document.querySelectorAll(".activity-item").length,
    };
  });
}

async function readActivityModal(
  page: Page,
): Promise<ActivityModalSnapshot | null> {
  return await page.evaluate(() => {
    const normalize = (value: string | null | undefined): string =>
      (value ?? "").replace(/\s+/g, " ").trim();
    const modal = document.querySelector<HTMLElement>(
      '[data-detail-modal="activity"]',
    );
    if (modal === null) {
      return null;
    }
    const labelledBy = modal.getAttribute("aria-labelledby");
    const label =
      labelledBy === null ? null : document.getElementById(labelledBy);
    const title = modal.querySelector<HTMLElement>(
      "h2[data-activity-modal-title]",
    );
    const close = modal.querySelector<HTMLElement>("[data-detail-modal-close]");
    const readField = (name: string) => {
      const field = modal.querySelector<HTMLElement>(
        `[data-activity-modal-field="${name}"]`,
      );
      if (field === null) {
        return { term: "", value: "", text: "" };
      }
      const term = field.querySelector("dt");
      const value = field.querySelector("dd");
      return {
        term: normalize(term?.textContent),
        value: normalize(value?.textContent),
        text: normalize(field.innerText),
      };
    };
    const timestampTime = modal.querySelector<HTMLTimeElement>(
      '[data-activity-modal-field="timestamp"] time[data-activity-modal-timestamp], time[data-activity-modal-timestamp]',
    );
    const openButton = modal.querySelector<HTMLButtonElement>(
      "button[data-activity-open-target]",
    );
    const active = document.activeElement;
    return {
      role: modal.getAttribute("role"),
      ariaModal: modal.getAttribute("aria-modal"),
      labelledBy,
      labelText: normalize(label?.textContent),
      titleText: normalize(title?.textContent),
      closeText: normalize(close?.textContent),
      autoHeight: modal.classList.contains("detail-modal-auto"),
      timestampTimeText: normalize(timestampTime?.textContent),
      timestampDateTime: timestampTime?.getAttribute("datetime") ?? null,
      fields: {
        timestamp: readField("timestamp"),
        actor: readField("actor"),
        project: readField("project"),
        target: readField("target"),
      },
      hasOpenButton: openButton !== null,
      openTarget: openButton?.getAttribute("data-activity-open-target") ?? null,
      openLabel: normalize(openButton?.textContent),
      openDisabled: openButton?.disabled ?? false,
      visibleText: normalize(modal.innerText),
      focusInside: active !== null && modal.contains(active),
    };
  });
}

async function formatExactTimestamp(page: Page, iso: string): Promise<string> {
  return await page.evaluate((value: string) => {
    const date = new Date(value);
    const dateText = new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
    }).format(date);
    const timeText = new Intl.DateTimeFormat(undefined, {
      timeStyle: "short",
    }).format(date);
    return `${dateText} ${timeText}`;
  }, iso);
}

async function waitForActivityModal(
  page: Page,
  seq: number,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => {
      const snapshot = await readActivityModal(page);
      if (snapshot === null) {
        return false;
      }
      if (
        snapshot.role !== "dialog" ||
        snapshot.ariaModal !== "true" ||
        snapshot.labelledBy !== `activity-title-${seq}` ||
        snapshot.labelText.length === 0 ||
        snapshot.titleText.length === 0 ||
        snapshot.closeText !== "Close Activity" ||
        !snapshot.autoHeight
      ) {
        return false;
      }
      return snapshot;
    },
    timeoutMs,
  );
  return result !== null;
}

async function waitForActivityModalClosed(
  page: Page,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  return await waitForNoSelector(
    page,
    '[data-detail-modal="activity"]',
    timeoutMs,
  );
}

async function waitForRowFocused(
  page: Page,
  seq: number,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    return await page.evaluate((expectedSeq: number) => {
      const active = document.activeElement;
      return (
        active instanceof HTMLElement &&
        active.matches(
          `button[data-activity-line][data-activity-seq="${expectedSeq}"]`,
        )
      );
    }, seq);
  });
  return result === true;
}

async function waitForOpenButtonFocused(
  page: Page,
  target: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    return await page.evaluate((expectedTarget: string) => {
      const active = document.activeElement;
      return (
        active instanceof HTMLElement &&
        active.matches(
          `[data-detail-modal="activity"] button[data-activity-open-target="${expectedTarget}"]`,
        )
      );
    }, target);
  });
  return result === true;
}

async function readRowSelection(
  page: Page,
  seq: number,
): Promise<{
  exists: boolean;
  selectedAttr: boolean;
  ariaCurrent: string | null;
  currentClass: boolean;
  background: string;
  borderColor: string;
}> {
  return await page.evaluate((expectedSeq: number) => {
    const row = document.querySelector<HTMLButtonElement>(
      `button[data-activity-line][data-activity-seq="${expectedSeq}"]`,
    );
    if (row === null) {
      return {
        exists: false,
        selectedAttr: false,
        ariaCurrent: null,
        currentClass: false,
        background: "",
        borderColor: "",
      };
    }
    const style = window.getComputedStyle(row);
    return {
      exists: true,
      selectedAttr: row.hasAttribute("data-activity-selected"),
      ariaCurrent: row.getAttribute("aria-current"),
      currentClass: row.classList.contains("rail-row-current"),
      background: style.backgroundColor,
      borderColor: style.borderTopColor,
    };
  }, seq);
}

async function waitForRowSelection(
  page: Page,
  seq: number,
  selected: boolean,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const state = await readRowSelection(page, seq);
    if (!state.exists) {
      return false;
    }
    if (selected) {
      return (
        state.selectedAttr &&
        state.ariaCurrent === "true" &&
        state.currentClass
      );
    }
    return (
      !state.selectedAttr &&
      state.ariaCurrent === null &&
      !state.currentClass
    );
  });
  return result === true;
}

async function checkActivityModal(
  page: Page,
  checker: Checker,
  prefix: string,
  seq: number,
  expected: ExpectedActivityModal,
): Promise<ActivityModalSnapshot | null> {
  const opened = await waitForActivityModal(page, seq);
  checker.check(
    `${prefix}: Activity modal opens as an auto-height labelled dialog`,
    opened,
    `expected [data-detail-modal="activity"] labelled by activity-title-${seq}`,
  );
  if (!opened) {
    return null;
  }
  const snapshot = await readActivityModal(page);
  if (snapshot === null) {
    checker.fail(`${prefix}: Activity modal readable`, "modal disappeared");
    return null;
  }

  checker.check(
    `${prefix}: Activity modal title matches plain-language event label`,
    snapshot.titleText === expected.title,
    `expected ${JSON.stringify(expected.title)} got ${JSON.stringify(snapshot.titleText)}`,
  );
  checker.check(
    `${prefix}: Activity modal is labelled by its title heading`,
    snapshot.labelledBy === `activity-title-${seq}` &&
      snapshot.labelText === snapshot.titleText,
    `labelledBy=${String(snapshot.labelledBy)} label=${JSON.stringify(snapshot.labelText)} title=${JSON.stringify(snapshot.titleText)}`,
  );
  checker.check(
    `${prefix}: Activity modal close control reads Close Activity`,
    snapshot.closeText === "Close Activity",
    `close=${JSON.stringify(snapshot.closeText)}`,
  );
  checker.check(
    `${prefix}: Activity modal uses auto height mode`,
    snapshot.autoHeight,
    "missing detail-modal-auto class",
  );
  checker.check(
    `${prefix}: Activity modal moves focus inside the dialog`,
    snapshot.focusInside,
    "document.activeElement is outside Activity modal",
  );

  const expectedTimestampText = normalizeText(
    await formatExactTimestamp(page, expected.timestampIso),
  );
  checker.check(
    `${prefix}: timestamp field labels When and shows exact medium date plus short time`,
    snapshot.fields.timestamp.term === "When" &&
      snapshot.fields.timestamp.value === expectedTimestampText &&
      snapshot.timestampTimeText === expectedTimestampText &&
      snapshot.fields.timestamp.text ===
        `When ${expectedTimestampText}`,
    `term=${JSON.stringify(snapshot.fields.timestamp.term)} value=${JSON.stringify(snapshot.fields.timestamp.value)} time=${JSON.stringify(snapshot.timestampTimeText)} expected=${JSON.stringify(expectedTimestampText)}`,
  );
  checker.check(
    `${prefix}: timestamp time[datetime] matches seeded ISO`,
    snapshot.timestampDateTime === expected.timestampIso,
    `expected=${expected.timestampIso} got=${String(snapshot.timestampDateTime)}`,
  );
  checker.check(
    `${prefix}: actor field shows ${expected.actor}`,
    snapshot.fields.actor.term === "Actor" &&
      snapshot.fields.actor.value === expected.actor,
    `term=${JSON.stringify(snapshot.fields.actor.term)} value=${JSON.stringify(snapshot.fields.actor.value)}`,
  );
  checker.check(
    `${prefix}: project field shows ${expected.project}`,
    snapshot.fields.project.term === "Project" &&
      snapshot.fields.project.value === expected.project,
    `term=${JSON.stringify(snapshot.fields.project.term)} value=${JSON.stringify(snapshot.fields.project.value)}`,
  );
  checker.check(
    `${prefix}: target field shows ${expected.target}`,
    snapshot.fields.target.term === "Target" &&
      snapshot.fields.target.value === expected.target,
    `term=${JSON.stringify(snapshot.fields.target.term)} value=${JSON.stringify(snapshot.fields.target.value)}`,
  );

  if (expected.openTarget === null) {
    checker.check(
      `${prefix}: targetless event has no Open action`,
      !snapshot.hasOpenButton,
      `hasOpenButton=${String(snapshot.hasOpenButton)} target=${String(snapshot.openTarget)}`,
    );
  } else {
    checker.check(
      `${prefix}: ${expected.openLabel} action targets ${expected.openTarget}`,
      snapshot.hasOpenButton &&
        snapshot.openTarget === expected.openTarget &&
        snapshot.openLabel === expected.openLabel &&
        !snapshot.openDisabled,
      `target=${String(snapshot.openTarget)} label=${JSON.stringify(snapshot.openLabel)} disabled=${String(snapshot.openDisabled)}`,
    );
  }

  const rawHits = RAW_MODAL_PATTERNS.filter((pattern) =>
    pattern.test(snapshot.visibleText),
  ).map((pattern) => pattern.source);
  checker.check(
    `${prefix}: visible modal text exposes no raw payload, internal ID, UUID, or event type`,
    rawHits.length === 0,
    `matched=${rawHits.join(",")} text=${JSON.stringify(snapshot.visibleText)}`,
  );

  checker.check(
    `${prefix}: destination stays Activity while Activity modal is open`,
    await isVisible(page, '[data-shell-view="activity"]'),
    "shell view is not activity",
  );

  return snapshot;
}

async function waitForNestedTaskModal(
  page: Page,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    return await page.evaluate((expectedTitle: string) => {
      const modal = document.querySelector<HTMLElement>(
        '[data-detail-modal="task"]',
      );
      if (modal === null) {
        return false;
      }
      if (
        modal.getAttribute("role") !== "dialog" ||
        modal.getAttribute("aria-modal") !== "true"
      ) {
        return false;
      }
      const detail = modal.querySelector<HTMLElement>("[data-task-detail]");
      if (detail === null) {
        return false;
      }
      const text = (detail.textContent ?? "").replace(/\s+/g, " ").trim();
      const close = modal.querySelector("[data-detail-modal-close]");
      return close !== null && text.includes(expectedTitle);
    }, title);
  });
  return result === true;
}

async function waitForNestedCardModal(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    return await page.evaluate(
      ({ expectedId, expectedTitle }: { expectedId: string; expectedTitle: string }) => {
        const modal = document.querySelector<HTMLElement>(
          '[data-detail-modal="card"]',
        );
        if (modal === null) {
          return false;
        }
        if (
          modal.getAttribute("role") !== "dialog" ||
          modal.getAttribute("aria-modal") !== "true"
        ) {
          return false;
        }
        const host = modal.querySelector<HTMLElement>(
          `.card-host[data-card-id="${expectedId}"]`,
        );
        if (host === null) {
          return false;
        }
        const heading = modal.querySelector<HTMLElement>(
          "h2[data-card-title]",
        );
        if (
          heading === null ||
          !(heading.textContent ?? "").includes(expectedTitle)
        ) {
          return false;
        }
        if (modal.querySelector("[data-card-loading]") !== null) {
          return false;
        }
        if (modal.querySelector("[data-card-body]") === null) {
          return false;
        }
        const waitAction = modal.querySelector<HTMLButtonElement>(
          '[data-card-action="action_wait"]',
        );
        const retryAction = modal.querySelector<HTMLButtonElement>(
          '[data-card-action="action_retry"]',
        );
        return (
          waitAction !== null &&
          !waitAction.disabled &&
          retryAction !== null &&
          !retryAction.disabled &&
          modal.querySelector("[data-card-footer]") !== null
        );
      },
      { expectedId: cardId, expectedTitle: title },
    );
  }, 8000);
  return result === true;
}

async function waitForNestedTaskReady(
  page: Page,
  title: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const loaded = await waitForNestedTaskModal(page, title);
  if (!loaded) {
    return false;
  }
  const result = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const modal = document.querySelector<HTMLElement>(
        '[data-detail-modal="task"]',
      );
      if (modal === null) {
        return false;
      }
      const tabs = Array.from(
        modal.querySelectorAll<HTMLButtonElement>("[data-task-tab]"),
      );
      if (tabs.length < 4) {
        return false;
      }
      const overview = tabs.find(
        (tab) => tab.getAttribute("data-task-tab") === "overview",
      );
      if (overview?.getAttribute("aria-selected") !== "true") {
        return false;
      }
      const actions = modal.querySelector("[data-task-actions]");
      const cancelDrone = modal.querySelector<HTMLButtonElement>(
        "[data-task-cancel-drone]",
      );
      return (
        actions !== null &&
        cancelDrone !== null &&
        !cancelDrone.disabled &&
        modal.querySelector('[data-task-panel="overview"]') !== null
      );
    });
  }, timeoutMs);
  return result === true;
}

async function nestedModalInertState(
  page: Page,
): Promise<{
  activityPresent: boolean;
  activityInert: boolean;
  taskPresent: boolean;
  taskInert: boolean;
  cardPresent: boolean;
  cardInert: boolean;
  activityDestination: boolean;
}> {
  return await page.evaluate(() => {
    const isInert = (element: Element | null): boolean =>
      element !== null &&
      (element.hasAttribute("inert") ||
        element.closest("[inert]") !== null);
    const activity = document.querySelector('[data-detail-modal="activity"]');
    const task = document.querySelector('[data-detail-modal="task"]');
    const card = document.querySelector('[data-detail-modal="card"]');
    return {
      activityPresent: activity !== null,
      activityInert: isInert(activity),
      taskPresent: task !== null,
      taskInert: isInert(task),
      cardPresent: card !== null,
      cardInert: isInert(card),
      activityDestination:
        document.querySelector('[data-shell-view="activity"]') !== null,
    };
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
  const failing = violations;
  if (failing.length === 0) {
    checker.check(`axe ${label}: no violations`, true);
    context.log(
      `activity-affordance axe ${label}: clean (${violations.length} violation(s))`,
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
    `activity-affordance axe ${label}: ${failing.length} failing violation(s): ${detail}`,
  );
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
      `activity-affordance ${label}: tolerated ${tolerated} sandbox noise error(s)`,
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

async function selectProjectFocus(page: Page, value: string): Promise<boolean> {
  await page
    .locator("select[data-project-focus]")
    .first()
    .selectOption(value);
  const result = await waitForCondition(
    page,
    async () =>
      (await page.locator("select[data-project-focus]").first().inputValue()) ===
      value,
  );
  return result === true;
}

async function changeProjectFocusViaEvent(
  page: Page,
  value: string,
): Promise<boolean> {
  await page.evaluate((next: string) => {
    const select = document.querySelector("select[data-project-focus]");
    if (!(select instanceof HTMLSelectElement)) {
      return;
    }
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value",
    );
    if (descriptor?.set !== undefined) {
      descriptor.set.call(select, next);
    } else {
      select.value = next;
    }
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
  const result = await waitForCondition(
    page,
    async () =>
      (await page.locator("select[data-project-focus]").first().inputValue()) ===
      value,
  );
  return result === true;
}

export const activityAffordanceSuite: BrowserSuite = {
  name: "activity-affordance",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("activity-affordance");
    const seed = buildActivitySeed();

    await withApp(
      context,
      checker,
      "activity-affordance",
      {
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
        activityEvents: seed.events,
      },
      async (handle) => {
        const { page } = handle;
        checker.check(
          "activity: rail opens Activity stage",
          await openActivity(page),
        );
        await page.mouse.move(2, 2);

        const snapshot = await collectActivitySnapshot(page);
        checker.check(
          "activity: shared rail renders one button per seeded event",
          snapshot.rows.length === 4,
          `rows=${snapshot.rows.length} ids=${snapshot.rows.map((row) => row.id).join(",")}`,
        );
        checker.check(
          "activity: legacy non-button activity lines are gone",
          snapshot.nonButtonRowCount === 0 &&
            snapshot.legacySpanCount === 0 &&
            snapshot.legacyItemCount === 0,
          `nonButtonRows=${snapshot.nonButtonRowCount} legacySpans=${snapshot.legacySpanCount} legacyItems=${snapshot.legacyItemCount}`,
        );
        checker.check(
          "activity: day grouping keeps at least two distinct labelled sections",
          snapshot.days.length >= 2 &&
            new Set(
              snapshot.days
                .map((day) => day.dayKey)
                .filter((key) => key.length > 0),
            ).size >= 2 &&
            snapshot.days.every(
              (day) => day.label.length > 0 && day.rowCount > 0,
            ) &&
            snapshot.days.reduce((total, day) => total + day.rowCount, 0) ===
              snapshot.rows.length,
          `days=${snapshot.days.map((day) => `${day.dayKey}:${day.label}:${day.rowCount}`).join(" | ")}`,
        );

        const expectedRows = [
          {
            seq: 1,
            id: "activity-seq-1",
            category: "card",
            categoryLabel: "Card",
            target: `card:${SEED_IDS.cardDecision}`,
            title: `New Card: ${SEED_TEXT.cardDecisionTitle}`,
          },
          {
            seq: 2,
            id: "activity-seq-2",
            category: "task",
            categoryLabel: "Task",
            target: `task:${SEED_IDS.taskBlocked}`,
            title: `Task created: ${SEED_TEXT.taskBlockedKey} ${SEED_TEXT.taskBlockedTitle}`,
          },
          {
            seq: 3,
            id: "activity-seq-3",
            category: "drone",
            categoryLabel: "Drone",
            target: `task:${SEED_IDS.taskBlocked}`,
            title: `Drone started: ${SEED_TEXT.taskBlockedKey} ${SEED_TEXT.taskBlockedTitle}`,
          },
          {
            seq: 4,
            id: "activity-seq-4",
            category: "card",
            categoryLabel: "Card",
            target: null,
            title: "New Card: Archived card event without a target",
          },
        ] as const;

        const rowProblems: string[] = [];
        for (const expected of expectedRows) {
          const row = snapshot.rows.find(
            (candidate) => candidate.seq === String(expected.seq),
          );
          if (row === undefined) {
            rowProblems.push(`seq ${expected.seq}: missing`);
            continue;
          }
          if (row.id !== expected.id) {
            rowProblems.push(`seq ${expected.seq}: id=${row.id}`);
          }
          if (row.tagName !== "BUTTON") {
            rowProblems.push(`seq ${expected.seq}: tag=${row.tagName}`);
          }
          if (!row.hasRailRowAttr || !row.hasRailRowClass) {
            rowProblems.push(
              `seq ${expected.seq}: rail-row attr=${String(row.hasRailRowAttr)} class=${String(row.hasRailRowClass)}`,
            );
          }
          if (row.category !== expected.category) {
            rowProblems.push(
              `seq ${expected.seq}: category=${row.category} expected=${expected.category}`,
            );
          }
          if ((row.target ?? null) !== expected.target) {
            rowProblems.push(
              `seq ${expected.seq}: target=${String(row.target)} expected=${String(expected.target)}`,
            );
          }
          if (row.title !== expected.title) {
            rowProblems.push(
              `seq ${expected.seq}: title=${JSON.stringify(row.title)} expected=${JSON.stringify(expected.title)}`,
            );
          }
          if (row.typeLabel !== expected.categoryLabel) {
            rowProblems.push(
              `seq ${expected.seq}: type=${JSON.stringify(row.typeLabel)} expected=${JSON.stringify(expected.categoryLabel)}`,
            );
          }
          if (!row.insideDay || !row.insideList) {
            rowProblems.push(
              `seq ${expected.seq}: insideDay=${String(row.insideDay)} insideList=${String(row.insideList)}`,
            );
          }
          if (row.timeCount !== 0 || row.indicatorCount !== 0) {
            rowProblems.push(
              `seq ${expected.seq}: timeCount=${row.timeCount} indicatorCount=${row.indicatorCount}`,
            );
          }
          if (
            row.hasSelectedAttr ||
            row.ariaCurrent !== null ||
            row.hasCurrentClass
          ) {
            rowProblems.push(
              `seq ${expected.seq}: unexpectedly selected`,
            );
          }
        }
        checker.check(
          "activity: every row is a shared RailRow button with label, category chip, target attribute rules, no time or open indicator",
          rowProblems.length === 0,
          rowProblems.join(" | "),
        );

        const styleProblems: string[] = [];
        for (const row of snapshot.rows) {
          if (row.background !== EXPECTED_RESTING_BACKGROUND) {
            styleProblems.push(
              `${row.seq}: background=${row.background}`,
            );
          }
          if (
            row.borderWidth !== "1px" ||
            row.borderColor !== EXPECTED_SUBTLE_BORDER
          ) {
            styleProblems.push(
              `${row.seq}: border=${row.borderWidth}/${row.borderColor}`,
            );
          }
          if (row.cursor !== "pointer") {
            styleProblems.push(`${row.seq}: cursor=${row.cursor}`);
          }
          if (row.height < 32 || row.width < 24) {
            styleProblems.push(
              `${row.seq}: size=${Math.round(row.width)}x${Math.round(row.height)}`,
            );
          }
        }
        checker.check(
          "activity: shared rail rows use rest background, subtle border, pointer cursor, and >=32px target height",
          snapshot.rows.length > 0 && styleProblems.length === 0,
          styleProblems.join(" | "),
        );

        const overlappingPairs: string[] = [];
        for (let first = 0; first < snapshot.rows.length; first += 1) {
          for (
            let second = first + 1;
            second < snapshot.rows.length;
            second += 1
          ) {
            const a = snapshot.rows[first];
            const b = snapshot.rows[second];
            const horizontal =
              Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const vertical =
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (horizontal > 0.5 && vertical > 0.5) {
              overlappingPairs.push(`${a.seq} overlaps ${b.seq}`);
            }
          }
        }
        checker.check(
          "activity: shared rail rows do not overlap",
          overlappingPairs.length === 0,
          overlappingPairs.join(" | "),
        );

        const firstRow = page.locator(activityRowSelector(1)).first();
        await firstRow.hover();
        const hovered = await waitForCondition(page, async () => {
          return await page.evaluate(() => {
            const row = document.querySelector<HTMLButtonElement>(
              'button[data-activity-line][data-activity-seq="1"]',
            );
            if (row === null) {
              return false;
            }
            const style = window.getComputedStyle(row);
            return (
              style.backgroundColor === "rgb(40, 39, 38)" &&
              style.borderTopColor === "rgb(122, 120, 115)"
            );
          });
        });
        checker.check(
          "activity: shared rail row hover matches elevated background and strong border",
          hovered === true,
          JSON.stringify(hovered),
        );
        await page.mouse.move(2, 2);
        const restored = await waitForCondition(page, async () => {
          return await page.evaluate(() => {
            const row = document.querySelector<HTMLButtonElement>(
              'button[data-activity-line][data-activity-seq="1"]',
            );
            if (row === null) {
              return false;
            }
            const style = window.getComputedStyle(row);
            return (
              style.backgroundColor === "rgb(28, 27, 26)" &&
              style.borderTopColor === "rgb(52, 51, 49)"
            );
          });
        });
        checker.check(
          "activity: shared rail row rest background and subtle border return after hover",
          restored === true,
          JSON.stringify(restored),
        );

        const axeReady = await installAxe(context, page, checker);
        if (axeReady) {
          await runAxeScan(context, page, checker, "Activity rail");
        }

        const cardModalExpected: ExpectedActivityModal = {
          title: `New Card: ${SEED_TEXT.cardDecisionTitle}`,
          actor: "Host",
          project: SEED_TEXT.projectCoreName,
          target: SEED_TEXT.cardDecisionTitle,
          openTarget: `card:${SEED_IDS.cardDecision}`,
          openLabel: "Open Card",
          timestampIso: seed.timestamps[1] ?? "",
        };
        const taskModalExpected: ExpectedActivityModal = {
          title: `Task created: ${SEED_TEXT.taskBlockedKey} ${SEED_TEXT.taskBlockedTitle}`,
          actor: "Mind",
          project: SEED_TEXT.projectHarborName,
          target: `${SEED_TEXT.taskBlockedKey} ${SEED_TEXT.taskBlockedTitle}`,
          openTarget: `task:${SEED_IDS.taskBlocked}`,
          openLabel: "Open Task",
          timestampIso: seed.timestamps[2] ?? "",
        };
        const droneModalExpected: ExpectedActivityModal = {
          title: `Drone started: ${SEED_TEXT.taskBlockedKey} ${SEED_TEXT.taskBlockedTitle}`,
          actor: "Host",
          project: SEED_TEXT.projectHarborName,
          target: `${SEED_TEXT.taskBlockedKey} ${SEED_TEXT.taskBlockedTitle}`,
          openTarget: `task:${SEED_IDS.taskBlocked}`,
          openLabel: "Open Task",
          timestampIso: seed.timestamps[3] ?? "",
        };
        const targetlessModalExpected: ExpectedActivityModal = {
          title: "New Card: Archived card event without a target",
          actor: "Mind",
          project: "No Project",
          target: "No target",
          openTarget: null,
          openLabel: null,
          timestampIso: seed.timestamps[4] ?? "",
        };

        // Pointer click on card row opens Activity modal; close button returns focus.
        await page.locator(activityRowSelector(1)).first().click();
        const cardModal = await checkActivityModal(
          page,
          checker,
          "activity card row",
          1,
          cardModalExpected,
        );
        if (cardModal !== null) {
          await page.mouse.move(2, 2);
          checker.check(
            "activity card row: selected row carries current state",
            await waitForRowSelection(page, 1, true),
            JSON.stringify(await readRowSelection(page, 1)),
          );
          const currentStyled = await waitForCondition(page, async () => {
            const state = await readRowSelection(page, 1);
            return (
              state.background === EXPECTED_CURRENT_BACKGROUND &&
              state.borderColor === EXPECTED_ACCENT_BORDER
            );
          });
          checker.check(
            "activity card row: current row uses elevated background and accent border",
            currentStyled === true,
            JSON.stringify(await readRowSelection(page, 1)),
          );
          if (axeReady) {
            await runAxeScan(context, page, checker, "Activity modal");
          }
          const close = page
            .locator('[data-detail-modal="activity"] [data-detail-modal-close]')
            .first();
          await close.click();
          checker.check(
            "activity card row: Close Activity dismisses the modal",
            await waitForActivityModalClosed(page),
          );
          checker.check(
            "activity card row: closing Activity modal returns focus to originating row",
            await waitForRowFocused(page, 1),
          );
          checker.check(
            "activity card row: selection clears after closing modal",
            await waitForRowSelection(page, 1, false),
          );
          const restAfterClose = await waitForCondition(page, async () => {
            const state = await readRowSelection(page, 1);
            return (
              state.background === EXPECTED_RESTING_BACKGROUND &&
              state.borderColor === EXPECTED_SUBTLE_BORDER
            );
          });
          checker.check(
            "activity card row: rest background and subtle border return after close",
            restAfterClose === true,
            JSON.stringify(await readRowSelection(page, 1)),
          );
          checker.check(
            "activity card row: destination stays Activity after close",
            await waitForShellView(page, "activity"),
          );
        }

        // Keyboard Enter on task row opens Activity modal; Escape closes and restores focus.
        const taskRow = page.locator(activityRowSelector(2)).first();
        await taskRow.focus();
        await page.keyboard.press("Enter");
        const taskModal = await checkActivityModal(
          page,
          checker,
          "activity task row Enter",
          2,
          taskModalExpected,
        );
        if (taskModal !== null) {
          await page.keyboard.press("Escape");
          checker.check(
            "activity task row Enter: Escape dismisses Activity modal",
            await waitForActivityModalClosed(page),
          );
          checker.check(
            "activity task row Enter: focus returns to originating row",
            await waitForRowFocused(page, 2),
          );
        }

        // Keyboard Space on drone row opens Activity modal; Escape closes and restores focus.
        const droneRow = page.locator(activityRowSelector(3)).first();
        await droneRow.focus();
        await page.keyboard.press("Space");
        const droneModal = await checkActivityModal(
          page,
          checker,
          "activity drone row Space",
          3,
          droneModalExpected,
        );
        if (droneModal !== null) {
          await page.keyboard.press("Escape");
          checker.check(
            "activity drone row Space: Escape dismisses Activity modal",
            await waitForActivityModalClosed(page),
          );
          checker.check(
            "activity drone row Space: focus returns to originating row",
            await waitForRowFocused(page, 3),
          );
        }

        // Targetless row opens informational Activity modal with no Open action.
        await page.locator(activityRowSelector(4)).first().click();
        const targetlessModal = await checkActivityModal(
          page,
          checker,
          "activity targetless row",
          4,
          targetlessModalExpected,
        );
        if (targetlessModal !== null) {
          checker.check(
            "activity targetless row: current selection state is set",
            await waitForRowSelection(page, 4, true),
          );
          await page.keyboard.press("Escape");
          checker.check(
            "activity targetless row: Escape dismisses Activity modal",
            await waitForActivityModalClosed(page),
          );
          checker.check(
            "activity targetless row: focus returns to originating row",
            await waitForRowFocused(page, 4),
          );
        }

        // Nested Task modal opens from Open Task above Activity modal.
        await page.locator(activityRowSelector(2)).first().click();
        checker.check(
          "activity nested task: Activity modal opens for task event",
          await waitForActivityModal(page, 2),
        );
        const openTaskButton = page
          .locator(
            `[data-detail-modal="activity"] [data-activity-open-target="task:${SEED_IDS.taskBlocked}"]`,
          )
          .first();
        checker.check(
          "activity nested task: Open Task button visible",
          await waitForVisible(
            page,
            `[data-detail-modal="activity"] [data-activity-open-target="task:${SEED_IDS.taskBlocked}"]`,
          ),
        );
        await openTaskButton.click();
        const nestedTaskReady = await waitForNestedTaskReady(
          page,
          SEED_TEXT.taskBlockedTitle,
        );
        checker.check(
          "activity nested task: Task modal opens with detail, tabs, and actions",
          nestedTaskReady,
          `task title=${SEED_TEXT.taskBlockedTitle}`,
        );
        if (nestedTaskReady) {
          const inertState = await nestedModalInertState(page);
          checker.check(
            "activity nested task: Task modal stacks above inert Activity modal without leaving Activity",
            inertState.taskPresent &&
              !inertState.taskInert &&
              inertState.activityPresent &&
              inertState.activityInert &&
              inertState.activityDestination,
            JSON.stringify(inertState),
          );
          const taskKeyVisible = await page.evaluate(() => {
            const modal = document.querySelector<HTMLElement>(
              '[data-detail-modal="task"]',
            );
            return (
              modal !== null &&
              (modal.querySelector("[data-task-detail-key]")?.textContent ?? "")
                .trim() === "HARBOR-2"
            );
          });
          checker.check(
            "activity nested task: nested Task key matches target task",
            taskKeyVisible,
            "expected HARBOR-2",
          );

          const cardsTab = page
            .locator('[data-detail-modal="task"] [data-task-tab="cards"]')
            .first();
          await cardsTab.click();
          const cardsTabSelected = await waitForCondition(page, async () => {
            return await page.evaluate(() => {
              const modal = document.querySelector<HTMLElement>(
                '[data-detail-modal="task"]',
              );
              if (modal === null) {
                return false;
              }
              const tab = modal.querySelector<HTMLButtonElement>(
                '[data-task-tab="cards"]',
              );
              const panel = modal.querySelector<HTMLElement>(
                '[data-task-panel="cards"]',
              );
              const actions = modal.querySelector("[data-task-actions]");
              const cancelDrone = modal.querySelector<HTMLButtonElement>(
                "[data-task-cancel-drone]",
              );
              return (
                tab?.getAttribute("aria-selected") === "true" &&
                panel !== null &&
                actions !== null &&
                cancelDrone !== null &&
                !cancelDrone.disabled
              );
            });
          });
          checker.check(
            "activity nested task: switching to Cards tab updates panel while actions stay available",
            cardsTabSelected === true,
            "expected cards tab selected and task actions available",
          );
          if (axeReady) {
            await runAxeScan(
              context,
              page,
              checker,
              "Activity nested Task modal",
            );
          }

          await page.keyboard.press("Escape");
          checker.check(
            "activity nested task: first Escape closes only the Task modal",
            await waitForNoSelector(page, '[data-detail-modal="task"]'),
          );
          checker.check(
            "activity nested task: Activity modal remains open after nested close",
            await waitForVisible(page, '[data-detail-modal="activity"]'),
          );
          const afterTaskClose = await nestedModalInertState(page);
          checker.check(
            "activity nested task: Activity modal is no longer inert after nested close",
            afterTaskClose.activityPresent &&
              !afterTaskClose.activityInert &&
              !afterTaskClose.taskPresent &&
              afterTaskClose.activityDestination,
            JSON.stringify(afterTaskClose),
          );
          checker.check(
            "activity nested task: focus returns to Open Task button after nested close",
            await waitForOpenButtonFocused(
              page,
              `task:${SEED_IDS.taskBlocked}`,
            ),
          );
          await page.keyboard.press("Escape");
          checker.check(
            "activity nested task: second Escape closes Activity modal",
            await waitForActivityModalClosed(page),
          );
          checker.check(
            "activity nested task: focus returns to originating Activity row",
            await waitForRowFocused(page, 2),
          );
          checker.check(
            "activity nested task: no modal remains and destination stays Activity",
            (await page.locator("[data-detail-modal]").count()) === 0 &&
              (await waitForShellView(page, "activity")),
          );
        } else {
          await page.keyboard.press("Escape");
          await waitForActivityModalClosed(page);
        }

        // Nested Card modal opens from Open Card above Activity modal.
        await page.locator(activityRowSelector(1)).first().click();
        checker.check(
          "activity nested card: Activity modal opens for card event",
          await waitForActivityModal(page, 1),
        );
        const openCardButton = page
          .locator(
            `[data-detail-modal="activity"] [data-activity-open-target="card:${SEED_IDS.cardDecision}"]`,
          )
          .first();
        checker.check(
          "activity nested card: Open Card button visible",
          await waitForVisible(
            page,
            `[data-detail-modal="activity"] [data-activity-open-target="card:${SEED_IDS.cardDecision}"]`,
          ),
        );
        await openCardButton.click();
        const nestedCardReady = await waitForNestedCardModal(
          page,
          SEED_IDS.cardDecision,
          SEED_TEXT.cardDecisionTitle,
        );
        checker.check(
          "activity nested card: Card modal opens with title and footer actions",
          nestedCardReady,
          `card title=${SEED_TEXT.cardDecisionTitle}`,
        );
        if (nestedCardReady) {
          const inertState = await nestedModalInertState(page);
          checker.check(
            "activity nested card: Card modal stacks above inert Activity modal without leaving Activity",
            inertState.cardPresent &&
              !inertState.cardInert &&
              inertState.activityPresent &&
              inertState.activityInert &&
              inertState.activityDestination,
            JSON.stringify(inertState),
          );
          const cardActionLabels = await page.evaluate(() => {
            const modal = document.querySelector<HTMLElement>(
              '[data-detail-modal="card"]',
            );
            if (modal === null) {
              return [];
            }
            return Array.from(
              modal.querySelectorAll<HTMLButtonElement>(
                "[data-card-footer] [data-card-action]",
              ),
            ).map((button) => ({
              id: button.getAttribute("data-card-action") ?? "",
              text: (button.textContent ?? "").trim(),
              disabled: button.disabled,
            }));
          });
          checker.check(
            "activity nested card: footer exposes enabled decision actions",
            cardActionLabels.some(
              (action) =>
                action.id === "action_wait" &&
                action.text === SEED_TEXT.decisionCardActionLabel &&
                !action.disabled,
            ) &&
              cardActionLabels.some(
                (action) =>
                  action.id === "action_retry" &&
                  action.text === "Try again" &&
                  !action.disabled,
              ),
            JSON.stringify(cardActionLabels),
          );
          if (axeReady) {
            await runAxeScan(
              context,
              page,
              checker,
              "Activity nested Card modal",
            );
          }

          await page.keyboard.press("Escape");
          checker.check(
            "activity nested card: first Escape closes only the Card modal",
            await waitForNoSelector(page, '[data-detail-modal="card"]'),
          );
          checker.check(
            "activity nested card: Activity modal remains open after nested close",
            await waitForVisible(page, '[data-detail-modal="activity"]'),
          );
          const afterCardClose = await nestedModalInertState(page);
          checker.check(
            "activity nested card: Activity modal is no longer inert after nested close",
            afterCardClose.activityPresent &&
              !afterCardClose.activityInert &&
              !afterCardClose.cardPresent &&
              afterCardClose.activityDestination,
            JSON.stringify(afterCardClose),
          );
          checker.check(
            "activity nested card: focus returns to Open Card button after nested close",
            await waitForOpenButtonFocused(
              page,
              `card:${SEED_IDS.cardDecision}`,
            ),
          );

          // Reopen nested Card modal and exercise a usable action.
          const reopenButton = page
            .locator(
              `[data-detail-modal="activity"] [data-activity-open-target="card:${SEED_IDS.cardDecision}"]`,
            )
            .first();
          await reopenButton.click();
          const reopenedCard = await waitForNestedCardModal(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          );
          checker.check(
            "activity nested card: Card modal reopens for action activation",
            reopenedCard,
          );
          if (reopenedCard) {
            const commandsBefore = (await handle.getCommandRequests()).length;
            await page
              .locator(
                '[data-detail-modal="card"] [data-card-footer] [data-card-action="action_wait"]',
              )
              .first()
              .click();
            const answerCommand = await waitForCondition(page, async () => {
              const requests = await handle.getCommandRequests();
              return requests
                .slice(commandsBefore)
                .some(
                  (request) =>
                    request.command.type === "answer_card" &&
                    request.command.content?.cardId ===
                      SEED_IDS.cardDecision &&
                    request.command.content?.actionId === "action_wait",
                );
            });
            checker.check(
              "activity nested card: clicking Keep waiting dispatches answer_card for the seeded card",
              answerCommand === true,
              "answer_card command not observed",
            );
            checker.check(
              "activity nested card: completing Card action closes nested Card modal",
              await waitForNoSelector(page, '[data-detail-modal="card"]'),
            );
            checker.check(
              "activity nested card: Activity modal remains open after Card action completes",
              await waitForVisible(page, '[data-detail-modal="activity"]'),
            );
            checker.check(
              "activity nested card: destination stays Activity after Card action completes",
              await waitForShellView(page, "activity"),
            );
          }

          await page.keyboard.press("Escape");
          checker.check(
            "activity nested card: Escape closes Activity modal after Card flow",
            await waitForActivityModalClosed(page),
          );
          checker.check(
            "activity nested card: focus returns to originating Activity row",
            await waitForRowFocused(page, 1),
          );
        } else {
          await page.keyboard.press("Escape");
          await waitForActivityModalClosed(page);
        }
      },
    );

    // Project focus reconciliation closes the Activity modal and clears selection.
    await withApp(
      context,
      checker,
      "activity-focus-reconcile",
      {
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
        activityEvents: seed.events,
      },
      async ({ page }) => {
        checker.check(
          "activity focus reconcile: rail opens Activity",
          await openActivity(page),
        );
        checker.check(
          "activity focus reconcile: project focus set to Harbor",
          await selectProjectFocus(page, SEED_IDS.projectHarbor),
        );
        const harborVisible = await waitForCondition(page, async () => {
          return await page.evaluate(() => {
            const rows = Array.from(
              document.querySelectorAll(
                "button[data-activity-line][data-activity-id]",
              ),
            );
            return rows.length === 2 &&
              rows.every((row) =>
                ["2", "3"].includes(
                  row.getAttribute("data-activity-seq") ?? "",
                ),
              );
          });
        });
        checker.check(
          "activity focus reconcile: Harbor focus filters feed to Harbor events",
          harborVisible === true,
        );
        await page.locator(activityRowSelector(2)).first().click();
        checker.check(
          "activity focus reconcile: Harbor event opens Activity modal",
          await waitForActivityModal(page, 2),
        );
        checker.check(
          "activity focus reconcile: selected row marked current before focus change",
          await waitForRowSelection(page, 2, true),
        );
        checker.check(
          "activity focus reconcile: project focus changes to Core while modal is open",
          await changeProjectFocusViaEvent(page, SEED_IDS.projectCore),
        );
        checker.check(
          "activity focus reconcile: Activity modal closes when selected event leaves filtered feed",
          await waitForActivityModalClosed(page),
        );
        const cleared = await waitForCondition(page, async () => {
          return await page.evaluate(() => {
            if (document.querySelector('[data-detail-modal="activity"]') !== null) {
              return false;
            }
            if (
              document.querySelector(
                'button[data-activity-line][data-activity-selected]',
              ) !== null
            ) {
              return false;
            }
            return (
              document.querySelector(
                'button[data-activity-line][data-activity-seq="2"]',
              ) === null &&
              document.querySelector(
                'button[data-activity-line][data-activity-seq="1"]',
              ) !== null
            );
          });
        });
        checker.check(
          "activity focus reconcile: selection clears and out-of-scope row is removed with no stale modal",
          cleared === true,
        );
        checker.check(
          "activity focus reconcile: destination remains Activity",
          await waitForShellView(page, "activity"),
        );
        checker.check(
          "activity focus reconcile: returning focus to All Projects restores rows",
          await selectProjectFocus(page, ""),
        );
        checker.check(
          "activity focus reconcile: All Projects shows every seeded row again",
          await waitForCondition(page, async () =>
            (await page
              .locator("button[data-activity-line][data-activity-id]")
              .count()) === 4,
          ) === true,
        );
      },
    );

    return checker.report;
  },
};
