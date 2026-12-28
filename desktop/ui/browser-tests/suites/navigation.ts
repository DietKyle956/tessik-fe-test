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

const DRONE_CARD_ID = "0190d8f0-0000-7000-8000-000000000501";
const DRONE_CARD_REVISION_ID = "0190d8f0-0000-7000-8000-000000000502";
const DRONE_CARD_TITLE = "Drone decision card";
const DRONE_CARD_CREATED_AT = "2026-12-16T16:50:20.617Z";
const DRONE_CARD_REVISION_BODY = "<p>Try again when ready.</p>";
const DRONE_CARD_REVISION_SHA256 =
  "4a8f86f0736c35aa5f61fb30e6f12374fab3bf969893c539e087f499cfa6962a";

const DRONE_CARD_ACTIONS = [
  {
    danger: false,
    declines: false,
    effect: { type: "retry_turn" },
    id: "action_retry",
    label: "Try again",
  },
  { default: true, id: "action_wait", label: "Keep waiting" },
];

const DRONE_CARD_SNAPSHOT = {
  actions: DRONE_CARD_ACTIONS.map((action) => ({ ...action })),
  answeredAt: null,
  author: "host",
  createdAt: DRONE_CARD_CREATED_AT,
  currentRevisionId: DRONE_CARD_REVISION_ID,
  droneId: SEED_IDS.droneRunning,
  id: DRONE_CARD_ID,
  projectId: SEED_IDS.projectHarbor,
  readAt: null,
  sessionId: null,
  status: "open",
  taskId: SEED_IDS.taskBlocked,
  title: DRONE_CARD_TITLE,
  updatedAt: DRONE_CARD_CREATED_AT,
  withdrawnAt: null,
};

const DRONE_CARD_DETAIL = {
  ...DRONE_CARD_SNAPSHOT,
  actions: DRONE_CARD_ACTIONS.map((action) => ({ ...action })),
};

const DRONE_CARD_REVISION = {
  body: DRONE_CARD_REVISION_BODY,
  cardId: DRONE_CARD_ID,
  createdAt: DRONE_CARD_CREATED_AT,
  revisionId: DRONE_CARD_REVISION_ID,
  revisionNumber: 1,
  sha256: DRONE_CARD_REVISION_SHA256,
};

const VIEW_STATE_CARD_SHA256 =
  "7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069";
const VIEW_STATE_CARD_BODY =
  "<p>Review again: check again and retry again.</p>";
const VIEW_STATE_PREFERENCES_KEY = "tessik.shell.preferences.v1";

interface ViewStateCardSeed {
  id: string;
  revisionId: string;
  title: string;
  status: "open" | "answered";
  author: "host" | "mind";
  actions: readonly unknown[];
  createdAt: string;
  closedAt?: string;
}

function makeViewStateCard(seed: ViewStateCardSeed) {
  const closed = seed.closedAt ?? null;
  const actions = seed.actions.map((action) => ({
    ...(action as Record<string, unknown>),
  }));
  const snapshot = {
    actions,
    answeredAt: seed.status === "answered" ? closed : null,
    author: seed.author,
    createdAt: seed.createdAt,
    currentRevisionId: seed.revisionId,
    droneId: null,
    id: seed.id,
    projectId: SEED_IDS.projectCore,
    readAt: null,
    sessionId: null,
    status: seed.status,
    taskId: SEED_IDS.taskBuild,
    title: seed.title,
    updatedAt: closed ?? seed.createdAt,
    withdrawnAt: null,
  };
  const detail = {
    ...snapshot,
    actions: seed.actions.map((action) => ({
      ...(action as Record<string, unknown>),
    })),
    evidence: null,
  };
  const revision = {
    body: VIEW_STATE_CARD_BODY,
    cardId: seed.id,
    createdAt: seed.createdAt,
    revisionId: seed.revisionId,
    revisionNumber: 1,
    sha256: VIEW_STATE_CARD_SHA256,
  };
  return {
    snapshot,
    detail,
    revision,
    revisionKey: `${seed.id}:${seed.revisionId}`,
  };
}

const VIEW_STATE_CARD_FIXTURES = [
  makeViewStateCard({
    id: "0190d8f0-0000-7000-8000-000000000601",
    revisionId: "0190d8f0-0000-7000-8000-000000000602",
    title: "Open decision card",
    status: "open",
    author: "host",
    actions: [
      {
        default: true,
        id: "action_wait",
        label: "Keep waiting",
      },
    ],
    createdAt: "2026-12-16T17:00:00.000Z",
  }),
  makeViewStateCard({
    id: "0190d8f0-0000-7000-8000-000000000611",
    revisionId: "0190d8f0-0000-7000-8000-000000000612",
    title: "Open note card",
    status: "open",
    author: "mind",
    actions: [],
    createdAt: "2026-12-16T17:01:00.000Z",
  }),
  makeViewStateCard({
    id: "0190d8f0-0000-7000-8000-000000000621",
    revisionId: "0190d8f0-0000-7000-8000-000000000622",
    title: "History newest card",
    status: "answered",
    author: "host",
    actions: [],
    createdAt: "2026-12-16T17:02:00.000Z",
    closedAt: "2026-12-16T17:10:00.000Z",
  }),
  makeViewStateCard({
    id: "0190d8f0-0000-7000-8000-000000000631",
    revisionId: "0190d8f0-0000-7000-8000-000000000632",
    title: "History older card",
    status: "answered",
    author: "mind",
    actions: [],
    createdAt: "2026-12-16T17:03:00.000Z",
    closedAt: "2026-12-16T17:05:00.000Z",
  }),
];

const VIEW_STATE_CARD_SEED = {
  hubCards: VIEW_STATE_CARD_FIXTURES.map((fixture) => fixture.snapshot),
  cardDetails: Object.fromEntries(
    VIEW_STATE_CARD_FIXTURES.map((fixture) => [
      fixture.snapshot.id,
      fixture.detail,
    ]),
  ),
  cardRevisions: Object.fromEntries(
    VIEW_STATE_CARD_FIXTURES.map((fixture) => [
      fixture.revisionKey,
      fixture.revision,
    ]),
  ),
};

const PROVIDER_SETTINGS_ACTION_ID = "action_open_provider_settings";
const PROVIDER_SETTINGS_CARD_ID = "0190d8f0-0000-7000-8000-000000000661";
const PROVIDER_SETTINGS_CARD_REVISION_ID =
  "0190d8f0-0000-7000-8000-000000000662";
const PROVIDER_SETTINGS_CARD_TITLE = "Provider connection card";

const PROVIDER_SETTINGS_CARD_FIXTURE = makeViewStateCard({
  id: PROVIDER_SETTINGS_CARD_ID,
  revisionId: PROVIDER_SETTINGS_CARD_REVISION_ID,
  title: PROVIDER_SETTINGS_CARD_TITLE,
  status: "open",
  author: "host",
  actions: [
    {
      default: true,
      effect: { type: "open_provider_settings" },
      id: PROVIDER_SETTINGS_ACTION_ID,
      label: "Open providers",
    },
  ],
  createdAt: "2026-12-16T17:04:00.000Z",
});

const PROVIDER_SETTINGS_CARD_SEED: AppPageOptions = {
  hubCards: [PROVIDER_SETTINGS_CARD_FIXTURE.snapshot],
  cardDetails: {
    [PROVIDER_SETTINGS_CARD_FIXTURE.snapshot.id]:
      PROVIDER_SETTINGS_CARD_FIXTURE.detail,
  },
  cardRevisions: {
    [PROVIDER_SETTINGS_CARD_FIXTURE.revisionKey]:
      PROVIDER_SETTINGS_CARD_FIXTURE.revision,
  },
};

function buildLongConversationTranscript(count: number) {
  return {
    entries: Array.from({ length: count }, (_, index) => {
      const suffix = String(index + 1).padStart(12, "0");
      const isUser = index % 2 === 0;
      return {
        id: `0190d8f0-0000-7000-8000-${suffix}`,
        type: isUser ? "user_message" : "assistant_message",
        content: {
          messageId: `0190d8f0-0000-7001-8000-${suffix}`,
          text: `${isUser ? "Citizen" : "Mind"} message ${index + 1}: this is a deliberately long conversation line so the transcript overflows the stage viewport and exercises scroll restoration across destination changes.`,
        },
        createdAt: new Date(
          Date.UTC(2026, 11, 16, 17, 0, index),
        ).toISOString(),
      };
    }),
  };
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
  const result = await waitForCondition(
    page,
    async () => await isVisible(page, selector),
    timeoutMs,
  );
  return result === true;
}

async function waitForAbsent(
  page: Page,
  selector: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => (await page.locator(selector).count()) === 0,
    timeoutMs,
  );
  return result === true;
}

async function waitForShellView(page: Page, view: string): Promise<boolean> {
  return await waitForVisible(page, `[data-shell-view="${view}"]`);
}

async function projectFocusValue(page: Page): Promise<string> {
  return await page.locator("select[data-project-focus]").first().inputValue();
}

async function selectProjectFocus(
  page: Page,
  value: string,
): Promise<boolean> {
  await page
    .locator("select[data-project-focus]")
    .first()
    .selectOption(value);
  const result = await waitForCondition(
    page,
    async () => (await projectFocusValue(page)) === value,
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
    async () => (await projectFocusValue(page)) === value,
  );
  return result === true;
}

async function pressDestinationShortcut(
  page: Page,
  key: string,
  view: string,
): Promise<boolean> {
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
  });
  await page.keyboard.press(key);
  return await waitForShellView(page, view);
}

async function waitForFilterPressed(
  page: Page,
  filter: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const button = page.locator(`[data-task-filter="${filter}"]`).first();
    if ((await button.count()) === 0) {
      return false;
    }
    return (await button.getAttribute("aria-pressed")) === "true";
  });
  return result === true;
}

async function waitForRowSelected(
  page: Page,
  taskId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page.locator(`button[data-task-id="${taskId}"]`).first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    return (await row.getAttribute("data-task-selected")) !== null;
  });
  return result === true;
}

async function waitForTaskRowCurrent(
  page: Page,
  taskId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page.locator(`button[data-task-id="${taskId}"]`).first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    if ((await row.getAttribute("data-task-selected")) === null) {
      return false;
    }
    return (await row.getAttribute("aria-current")) === "true";
  });
  return result === true;
}

async function waitForTaskRowFocus(
  page: Page,
  taskId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await page.evaluate((id) => {
      const active = document.activeElement;
      return (
        active instanceof HTMLElement &&
        active.tagName === "BUTTON" &&
        active.getAttribute("data-task-id") === id
      );
    }, taskId),
  );
  return result === true;
}

async function waitForTaskCardRowFocus(
  page: Page,
  cardId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await page.evaluate((id) => {
      const active = document.activeElement;
      return (
        active instanceof HTMLElement &&
        active.tagName === "BUTTON" &&
        active.getAttribute("data-task-card-row") === id &&
        active.closest('[data-detail-modal="task"]') !== null
      );
    }, cardId),
  );
  return result === true;
}

async function waitForPaletteDialog(page: Page): Promise<boolean> {
  return await waitForVisible(
    page,
    "[data-command-palette] [role='dialog']",
  );
}

async function waitForPaletteClosed(page: Page): Promise<boolean> {
  return await waitForAbsent(page, "[data-command-palette]");
}

async function waitForPaletteTaskSelected(
  page: Page,
  taskId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const option = page
      .locator(`[data-palette-command="task:${taskId}"]`)
      .first();
    if ((await option.count()) === 0 || !(await option.isVisible())) {
      return false;
    }
    return (await option.getAttribute("aria-selected")) === "true";
  });
  return result === true;
}

async function waitForDetailTitle(
  page: Page,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const modal = page.locator('[data-detail-modal="task"]').first();
    if ((await modal.count()) === 0 || !(await modal.isVisible())) {
      return false;
    }
    if (
      (await modal.getAttribute("role")) !== "dialog" ||
      (await modal.getAttribute("aria-modal")) !== "true"
    ) {
      return false;
    }
    const labelledBy = await modal.getAttribute("aria-labelledby");
    if (labelledBy === null || labelledBy.length === 0) {
      return false;
    }
    const detail = modal.locator("[data-task-detail]").first();
    if ((await detail.count()) === 0 || !(await detail.isVisible())) {
      return false;
    }
    return (await detail.innerText()).includes(title);
  });
  return result === true;
}

async function hasHiddenDetail(page: Page): Promise<boolean> {
  return await page.evaluate(
    () => document.querySelector('[data-detail-modal="task"]') === null,
  );
}

async function closeTaskModal(page: Page): Promise<boolean> {
  const modal = page.locator('[data-detail-modal="task"]').first();
  if ((await modal.count()) === 0) {
    return true;
  }
  const closeButton = modal.locator("[data-detail-modal-close]").first();
  if ((await closeButton.count()) === 0 || !(await closeButton.isVisible())) {
    return false;
  }
  await closeButton.click();
  return await waitForAbsent(page, '[data-detail-modal="task"]');
}

async function closeNamedModal(page: Page, name: string): Promise<boolean> {
  const selector = `[data-detail-modal="${name}"]`;
  const modal = page.locator(selector).first();
  if ((await modal.count()) === 0) {
    return true;
  }
  const closeButton = modal.locator("[data-detail-modal-close]").first();
  if ((await closeButton.count()) === 0 || !(await closeButton.isVisible())) {
    return false;
  }
  await closeButton.click();
  return await waitForAbsent(page, selector);
}

async function waitForActivityModal(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const modal = page.locator('[data-detail-modal="activity"]').first();
    if ((await modal.count()) === 0 || !(await modal.isVisible())) {
      return false;
    }
    if (
      (await modal.getAttribute("role")) !== "dialog" ||
      (await modal.getAttribute("aria-modal")) !== "true"
    ) {
      return false;
    }
    const title = modal.locator("h2[data-activity-modal-title]").first();
    if ((await title.count()) === 0 || !(await title.isVisible())) {
      return false;
    }
    return (await title.innerText()).trim().length > 0;
  });
  return result === true;
}

async function cardModalMatches(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const modal = page.locator('[data-detail-modal="card"]').first();
  if ((await modal.count()) === 0 || !(await modal.isVisible())) {
    return false;
  }
  if ((await modal.getAttribute("role")) !== "dialog") {
    return false;
  }
  if ((await modal.getAttribute("aria-modal")) !== "true") {
    return false;
  }
  const card = modal
    .locator(`.card-host[data-card-id="${cardId}"]`)
    .first();
  if ((await card.count()) === 0 || !(await card.isVisible())) {
    return false;
  }
  const heading = card.locator("h2[data-card-title]").first();
  if ((await heading.count()) === 0) {
    return false;
  }
  const labelledBy = await modal.getAttribute("aria-labelledby");
  if (labelledBy === null) {
    return false;
  }
  if ((await heading.getAttribute("id")) !== labelledBy) {
    return false;
  }
  return (await heading.innerText()).includes(title);
}

async function waitForCardModal(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await cardModalMatches(page, cardId, title),
  );
  return result === true;
}

async function waitForCardTitle(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  return await waitForCardModal(page, cardId, title);
}

async function waitForActiveCard(
  page: Page,
  cardId: string,
  title: string,
  history: boolean,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page
      .locator(`button[data-card-row][data-card-id="${cardId}"]`)
      .first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    if ((await row.getAttribute("aria-current")) !== "true") {
      return false;
    }
    const modal = page.locator('[data-detail-modal="card"]').first();
    if ((await modal.count()) === 0 || !(await modal.isVisible())) {
      return false;
    }
    const card = modal
      .locator(`.card-host[data-card-id="${cardId}"]`)
      .first();
    if ((await card.count()) === 0 || !(await card.isVisible())) {
      return false;
    }
    const historyAttr = await card.getAttribute("data-card-history");
    if (history ? historyAttr !== "true" : historyAttr !== null) {
      return false;
    }
    return await cardModalMatches(page, cardId, title);
  });
  return result === true;
}

async function waitForSelectedCardRow(
  page: Page,
  cardId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page
      .locator(`button[data-card-row][data-card-id="${cardId}"]`)
      .first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    return (await row.getAttribute("aria-current")) === "true";
  });
  return result === true;
}

async function waitForFindCurrentRow(
  page: Page,
  cardId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page
      .locator(`button[data-card-row][data-card-id="${cardId}"]`)
      .first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    if ((await row.getAttribute("data-find-current")) === null) {
      return false;
    }
    return (await page.locator("[data-find-current]").count()) === 1;
  });
  return result === true;
}

async function openCardFromRow(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  await page
    .locator(`button[data-card-row][data-card-id="${cardId}"]`)
    .first()
    .click();
  return await waitForCardTitle(page, cardId, title);
}

async function waitForText(
  page: Page,
  selector: string,
  expected: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const element = page.locator(selector).first();
    if ((await element.count()) === 0 || !(await element.isVisible())) {
      return false;
    }
    return (await element.innerText()).trim() === expected;
  });
  return result === true;
}

async function waitForTaskTabSelected(
  page: Page,
  tab: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const tabButton = page.locator(`[data-task-tab="${tab}"]`).first();
    const panel = page.locator(`[data-task-panel="${tab}"]`).first();
    if ((await tabButton.count()) === 0 || !(await tabButton.isVisible())) {
      return false;
    }
    if ((await panel.count()) === 0 || !(await panel.isVisible())) {
      return false;
    }
    return (await tabButton.getAttribute("aria-selected")) === "true";
  });
  return result === true;
}

async function waitForSettingsSection(
  page: Page,
  section: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const tab = page.locator(`[data-settings-tab="${section}"]`).first();
    const panel = page.locator(`[data-settings-panel="${section}"]`).first();
    if ((await tab.count()) === 0 || !(await tab.isVisible())) {
      return false;
    }
    if ((await panel.count()) === 0 || !(await panel.isVisible())) {
      return false;
    }
    if ((await tab.getAttribute("aria-selected")) !== "true") {
      return false;
    }
    const sectionAttr = await page
      .locator('section[data-shell-destination="settings"]')
      .first()
      .getAttribute("data-settings-section");
    return sectionAttr === section;
  });
  return result === true;
}

async function waitForSettingsDialog(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await page.evaluate(() => {
      const dialog = document.querySelector("[data-settings-dialog]");
      if (!(dialog instanceof HTMLElement)) {
        return false;
      }
      const bounds = dialog.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(dialog);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        dialog.getAttribute("role") === "dialog" &&
        dialog.getAttribute("aria-modal") === null &&
        dialog.getAttribute("data-shell-destination") === "settings"
      );
    }),
  );
  return result === true;
}

async function waitForSettingsFocus(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await page.evaluate(() => {
      const dialog = document.querySelector("[data-settings-dialog]");
      const active = document.activeElement;
      return dialog !== null && active !== null && dialog.contains(active);
    }),
  );
  return result === true;
}

async function waitForActiveRail(
  page: Page,
  destination: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await page.evaluate((expected: string) => {
      const button = document.querySelector(
        `.shell-rail button[data-shell-destination="${expected}"]`,
      );
      const app = document.querySelector(".app");
      return (
        button !== null &&
        button.getAttribute("aria-current") === "page" &&
        app?.getAttribute("data-active-destination") === expected
      );
    }, destination),
  );
  return result === true;
}

async function waitForActiveElement(
  page: Page,
  selector: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await page.evaluate(
      (candidate) =>
        document.activeElement?.matches(candidate) ?? false,
      selector,
    ),
  );
  return result === true;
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
    context.log(`navigation ${label}: tolerated ${tolerated} sandbox noise error(s)`);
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

export const navigationSuite: BrowserSuite = {
  name: "navigation",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("navigation");

    // 1. Conflict resolution via Task chip: HARBOR focus vs CORE task chip.
    await withApp(
      context,
      checker,
      "conflict-resolution",
      {},
      async ({ page }) => {
        checker.check(
          "conflict-resolution: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "conflict-resolution: header focus set to HARBOR",
          await selectProjectFocus(page, SEED_IDS.projectHarbor),
        );
        const decisionRow = `button[data-card-row][data-card-id="${SEED_IDS.cardDecision}"]`;
        checker.check(
          "conflict-resolution: decision card row visible",
          await waitForVisible(page, decisionRow),
        );
        await page.locator(decisionRow).first().click();
        checker.check(
          "conflict-resolution: decision card modal opens with title",
          await waitForCardTitle(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
        );
        const taskChip = `[data-scope-task="${SEED_IDS.taskBuild}"]`;
        checker.check(
          "conflict-resolution: decision card task chip visible",
          await waitForVisible(page, taskChip),
        );
        await page.locator(taskChip).first().click();
        checker.check(
          "conflict-resolution: task chip opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        const focusReconciled = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectCore,
        );
        checker.check(
          "conflict-resolution: project focus reconciles to CORE",
          focusReconciled === true,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          "conflict-resolution: ready filter is active",
          await waitForFilterPressed(page, "ready"),
        );
        checker.check(
          "conflict-resolution: taskBuild row selected",
          await waitForRowSelected(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "conflict-resolution: taskBuild row current",
          await waitForTaskRowCurrent(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "conflict-resolution: detail shows taskBuild title",
          await waitForDetailTitle(page, SEED_TEXT.taskBuildTitle),
        );
        const buildRows = await page
          .locator(`button[data-task-id="${SEED_IDS.taskBuild}"]`)
          .count();
        const blockedRows = await page
          .locator(`button[data-task-id="${SEED_IDS.taskBlocked}"]`)
          .count();
        checker.check(
          "conflict-resolution: list contains taskBuild row",
          buildRows > 0,
          `count=${buildRows}`,
        );
        checker.check(
          "conflict-resolution: list excludes taskBlocked row",
          blockedRows === 0,
          `count=${blockedRows}`,
        );
        checker.check(
          "conflict-resolution: task detail visible",
          await isVisible(
            page,
            '[data-detail-modal="task"] [data-task-detail]',
          ),
        );
        checker.check(
          "conflict-resolution: task modal remains open",
          !(await hasHiddenDetail(page)),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "conflict-resolution: Escape closes task modal",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "conflict-resolution: closing task modal returns focus to task rail row",
          await waitForTaskRowFocus(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "conflict-resolution: taskBuild row remains visible after close",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBuild}"]`,
          ),
        );
      },
    );

    // 2. Filter hiding selection reconciles selection and resets active tab.
    await withApp(
      context,
      checker,
      "filter-hiding",
      {},
      async ({ page }) => {
        checker.check(
          "filter-hiding: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "filter-hiding: decision card modal opens from row",
          await openCardFromRow(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
        );
        const taskChip = `[data-scope-task="${SEED_IDS.taskBuild}"]`;
        checker.check(
          "filter-hiding: decision card task chip visible",
          await waitForVisible(page, taskChip),
        );
        await page.locator(taskChip).first().click();
        checker.check(
          "filter-hiding: task chip opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        checker.check(
          "filter-hiding: taskBuild selected after chip",
          await waitForRowSelected(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "filter-hiding: taskBuild row current after chip",
          await waitForTaskRowCurrent(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "filter-hiding: taskBuild detail visible after chip",
          await waitForDetailTitle(page, SEED_TEXT.taskBuildTitle),
        );
        checker.check(
          "filter-hiding: timeline tab visible",
          await waitForVisible(page, '[data-task-tab="timeline"]'),
        );
        await page.locator('[data-task-tab="timeline"]').first().click();
        const timelineActive = await waitForCondition(page, async () => {
          const panel = page.locator('[data-task-panel="timeline"]');
          if ((await panel.count()) === 0 || !(await panel.first().isVisible())) {
            return false;
          }
          return (
            (await page
              .locator('[data-task-tab="timeline"]')
              .first()
              .getAttribute("aria-selected")) === "true"
          );
        });
        checker.check(
          "filter-hiding: timeline tab active",
          timelineActive === true,
        );
        checker.check(
          "filter-hiding: task modal closes before filter change",
          await closeTaskModal(page),
        );
        checker.check(
          "filter-hiding: closing task modal clears selection",
          (await page
            .locator(
              `button[data-task-id="${SEED_IDS.taskBuild}"][data-task-selected]`,
            )
            .count()) === 0,
        );
        checker.check(
          "filter-hiding: closing task modal returns focus to task rail row",
          await waitForTaskRowFocus(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "filter-hiding: taskBuild row remains visible after close",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBuild}"]`,
          ),
        );
        await page.locator('[data-task-filter="active"]').first().click();
        checker.check(
          "filter-hiding: hiding filter removes task detail",
          await waitForAbsent(page, "[data-task-detail]"),
        );
        checker.check(
          "filter-hiding: task modal stays closed after filter change",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "filter-hiding: selected row absent",
          (await page
            .locator(
              `button[data-task-id="${SEED_IDS.taskBuild}"][data-task-selected]`,
            )
            .count()) === 0,
        );
        checker.check(
          "filter-hiding: filter empty state visible",
          await waitForVisible(page, '[data-tasks-list-empty="filter"]'),
        );
        checker.check(
          "filter-hiding: task modal absent after filter change",
          await hasHiddenDetail(page),
        );
        await page.locator('[data-task-filter="ready"]').first().click();
        const rowVisible = await waitForVisible(
          page,
          `button[data-task-id="${SEED_IDS.taskBuild}"]`,
        );
        checker.check(
          "filter-hiding: taskBuild row visible in ready filter",
          rowVisible,
        );
        checker.check(
          "filter-hiding: taskBuild row unselected after return",
          (await page
            .locator(
              `button[data-task-id="${SEED_IDS.taskBuild}"][data-task-selected]`,
            )
            .count()) === 0,
        );
        checker.check(
          "filter-hiding: task modal remains closed after return",
          await hasHiddenDetail(page),
        );
        await page
          .locator(`button[data-task-id="${SEED_IDS.taskBuild}"]`)
          .first()
          .click();
        checker.check(
          "filter-hiding: clicking row restores detail",
          await waitForDetailTitle(page, SEED_TEXT.taskBuildTitle),
        );
        const overviewReset = await waitForCondition(page, async () => {
          const overviewPanel = page.locator('[data-task-panel="overview"]');
          if (
            (await overviewPanel.count()) === 0 ||
            !(await overviewPanel.first().isVisible())
          ) {
            return false;
          }
          const timelinePanels = await page
            .locator('[data-task-panel="timeline"]')
            .count();
          const overviewSelected =
            (await page
              .locator('[data-task-tab="overview"]')
              .first()
              .getAttribute("aria-selected")) === "true";
          return timelinePanels === 0 && overviewSelected;
        });
        checker.check(
          "filter-hiding: reselecting row resets active tab to overview",
          overviewReset === true,
        );
      },
    );

    // 3. Project focus change hides the selected Task and clears selection.
    await withApp(
      context,
      checker,
      "focus-change",
      {},
      async ({ page }) => {
        checker.check(
          "focus-change: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "focus-change: decision card modal opens from row",
          await openCardFromRow(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
        );
        const taskChip = `[data-scope-task="${SEED_IDS.taskBuild}"]`;
        checker.check(
          "focus-change: decision card task chip visible",
          await waitForVisible(page, taskChip),
        );
        await page.locator(taskChip).first().click();
        checker.check(
          "focus-change: task chip opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        const focusCore = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectCore,
        );
        checker.check(
          "focus-change: task chip focuses CORE",
          focusCore === true,
        );
        checker.check(
          "focus-change: taskBuild selected",
          await waitForRowSelected(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "focus-change: taskBuild row current",
          await waitForTaskRowCurrent(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "focus-change: taskBuild detail visible",
          await waitForDetailTitle(page, SEED_TEXT.taskBuildTitle),
        );
        checker.check(
          "focus-change: task modal closes before focus change",
          await closeTaskModal(page),
        );
        checker.check(
          "focus-change: closing task modal returns focus to task rail row",
          await waitForTaskRowFocus(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "focus-change: taskBuild row remains visible after close",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBuild}"]`,
          ),
        );
        checker.check(
          "focus-change: header focus changed to HARBOR",
          await selectProjectFocus(page, SEED_IDS.projectHarbor),
        );
        checker.check(
          "focus-change: detail removed after focus change",
          await waitForAbsent(page, "[data-task-detail]"),
        );
        checker.check(
          "focus-change: task modal remains closed after focus change",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        const buildRows = await page
          .locator(`button[data-task-id="${SEED_IDS.taskBuild}"]`)
          .count();
        checker.check(
          "focus-change: taskBuild row absent under HARBOR focus",
          buildRows === 0,
          `count=${buildRows}`,
        );
        checker.check(
          "focus-change: task modal absent after focus change",
          await hasHiddenDetail(page),
        );
      },
    );

    // 4. Project chip opens focused Tasks, and Cards stays global.
    await withApp(
      context,
      checker,
      "project-chip",
      {},
      async ({ page }) => {
        checker.check(
          "project-chip: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "project-chip: decision card modal opens from row",
          await openCardFromRow(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
        );
        const projectChip = `[data-project-chip][data-scope-project="${SEED_IDS.projectCore}"]`;
        checker.check(
          "project-chip: Core chip visible in card modal",
          await waitForVisible(page, projectChip),
        );
        await page.locator(projectChip).first().click();
        checker.check(
          "project-chip: opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        const focusCore = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectCore,
        );
        checker.check(
          "project-chip: header focus CORE",
          focusCore === true,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          "project-chip: tasks stage visible",
          await waitForVisible(page, "[data-tasks-stage]"),
        );
        checker.check(
          "project-chip: task filters visible",
          await waitForVisible(page, '[data-task-filter="ready"]'),
        );
        checker.check(
          "project-chip: task list visible",
          await waitForVisible(page, "[data-tasks-list]"),
        );
        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .click();
        checker.check(
          "project-chip: rail returns to Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "project-chip: destination change does not reopen card modal",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        const projectChipSelectionCleared = await waitForCondition(
          page,
          async () =>
            (await page
              .locator('button[data-card-row][aria-current="true"]')
              .count()) === 0,
        );
        checker.check(
          "project-chip: no card row is current after return",
          projectChipSelectionCleared === true,
        );
        checker.check(
          "project-chip: cards global cue remains visible",
          await waitForVisible(page, "[data-cards-global-cue]"),
        );
        checker.check(
          "project-chip: cards rail list visible",
          await waitForVisible(page, "[data-cards-list]"),
        );
        checker.check(
          "project-chip: decision card row visible in Cards list",
          await waitForVisible(
            page,
            `button[data-card-row][data-card-id="${SEED_IDS.cardDecision}"]`,
          ),
        );
        checker.check(
          "project-chip: note card row visible in Cards list",
          await waitForVisible(
            page,
            `button[data-card-row][data-card-id="${SEED_IDS.cardNote}"]`,
          ),
        );
        checker.check(
          "project-chip: note card row shows its title",
          await waitForText(
            page,
            `button[data-card-row][data-card-id="${SEED_IDS.cardNote}"] .rail-row-title`,
            SEED_TEXT.cardNoteTitle,
          ),
        );
      },
    );

    // 5. Drone chip opens the Drone's Task with Drones tab active.
    await withApp(
      context,
      checker,
      "drone-chip",
      {
        hubCards: [DRONE_CARD_SNAPSHOT],
        cardDetails: { [DRONE_CARD_ID]: DRONE_CARD_DETAIL },
        cardRevisions: {
          [`${DRONE_CARD_ID}:${DRONE_CARD_REVISION_ID}`]: DRONE_CARD_REVISION,
        },
      },
      async ({ page }) => {
        checker.check(
          "drone-chip: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "drone-chip: header focus set to CORE",
          await selectProjectFocus(page, SEED_IDS.projectCore),
        );
        checker.check(
          "drone-chip: drone decision modal opens from row",
          await openCardFromRow(page, DRONE_CARD_ID, DRONE_CARD_TITLE),
        );
        const droneChip = `[data-scope-drone="${SEED_IDS.droneRunning}"]`;
        checker.check(
          "drone-chip: drone chip visible in card modal",
          await waitForVisible(page, droneChip),
        );
        await page.locator(droneChip).first().click();
        checker.check(
          "drone-chip: opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        const focusHarbor = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
        );
        checker.check(
          "drone-chip: project focus reconciles to HARBOR",
          focusHarbor === true,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          "drone-chip: blocked filter active",
          await waitForFilterPressed(page, "blocked"),
        );
        checker.check(
          "drone-chip: taskBlocked row selected",
          await waitForRowSelected(page, SEED_IDS.taskBlocked),
        );
        checker.check(
          "drone-chip: taskBlocked detail visible",
          await waitForDetailTitle(page, SEED_TEXT.taskBlockedTitle),
        );
        checker.check(
          "drone-chip: drones panel active",
          await waitForVisible(page, '[data-task-panel="drones"]'),
        );
        const dronesTabSelected =
          (await page
            .locator('[data-task-tab="drones"]')
            .first()
            .getAttribute("aria-selected")) === "true";
        checker.check(
          "drone-chip: drones tab selected",
          dronesTabSelected,
        );
      },
    );

    // 6. Activity rows open the Activity modal; Open Task/Card nests detail modals.
    await withApp(
      context,
      checker,
      "activity-targets",
      {},
      async ({ page }) => {
        const defaultFocus = await waitForCondition(
          page,
          async () => (await projectFocusValue(page)) === "",
        );
        checker.check(
          "activity-targets: default project focus is All Projects",
          defaultFocus === true,
          `focus=${await projectFocusValue(page)}`,
        );
        await page
          .locator('button[data-shell-destination="activity"]')
          .first()
          .click();
        checker.check(
          "activity-targets: rail opens Activity view",
          await waitForShellView(page, "activity"),
        );
        const taskTarget = `button[data-activity-line][data-activity-target="task:${SEED_IDS.taskBlocked}"]`;
        checker.check(
          "activity-targets: task target row visible",
          await waitForVisible(page, taskTarget),
        );
        await page.locator(taskTarget).first().click();
        checker.check(
          "activity-targets: task target row opens Activity modal",
          await waitForActivityModal(page),
        );
        checker.check(
          "activity-targets: task target keeps Activity view selected",
          await waitForShellView(page, "activity"),
        );
        const openTask = `[data-detail-modal="activity"] [data-activity-open-target="task:${SEED_IDS.taskBlocked}"]`;
        checker.check(
          "activity-targets: Open Task action visible in Activity modal",
          await waitForVisible(page, openTask),
        );
        await page.locator(openTask).first().click();
        checker.check(
          "activity-targets: Open Task opens nested Task modal with detail",
          await waitForDetailTitle(page, SEED_TEXT.taskBlockedTitle),
        );
        checker.check(
          "activity-targets: Open Task keeps Activity destination",
          await waitForShellView(page, "activity"),
        );
        checker.check(
          "activity-targets: Open Task keeps All Projects focus",
          (await projectFocusValue(page)) === "",
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          "activity-targets: Activity modal remains under nested Task modal",
          await waitForVisible(page, '[data-detail-modal="activity"]'),
        );
        checker.check(
          "activity-targets: nested Task modal closes",
          await closeNamedModal(page, "task"),
        );
        checker.check(
          "activity-targets: Activity modal remains after nested Task closes",
          await waitForVisible(page, '[data-detail-modal="activity"]'),
        );
        checker.check(
          "activity-targets: Activity modal closes after Task flow",
          await closeNamedModal(page, "activity"),
        );
        checker.check(
          "activity-targets: Task flow ends with no modal and Activity selected",
          (await waitForAbsent(page, "[data-detail-modal]")) &&
            (await waitForShellView(page, "activity")),
        );

        const cardTarget = `button[data-activity-line][data-activity-target="card:${SEED_IDS.cardDecision}"]`;
        checker.check(
          "activity-targets: card target row visible",
          await waitForVisible(page, cardTarget),
        );
        await page.locator(cardTarget).first().click();
        checker.check(
          "activity-targets: card target row opens Activity modal",
          await waitForActivityModal(page),
        );
        const openCard = `[data-detail-modal="activity"] [data-activity-open-target="card:${SEED_IDS.cardDecision}"]`;
        checker.check(
          "activity-targets: Open Card action visible in Activity modal",
          await waitForVisible(page, openCard),
        );
        await page.locator(openCard).first().click();
        checker.check(
          "activity-targets: Open Card opens nested Card modal with title",
          await waitForCardTitle(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
        );
        checker.check(
          "activity-targets: Open Card keeps Activity destination",
          await waitForShellView(page, "activity"),
        );
        checker.check(
          "activity-targets: Open Card keeps All Projects focus",
          (await projectFocusValue(page)) === "",
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          "activity-targets: Activity modal remains under nested Card modal",
          await waitForVisible(page, '[data-detail-modal="activity"]'),
        );
        checker.check(
          "activity-targets: nested Card modal closes",
          await closeNamedModal(page, "card"),
        );
        checker.check(
          "activity-targets: Activity modal remains after nested Card closes",
          await waitForVisible(page, '[data-detail-modal="activity"]'),
        );
        checker.check(
          "activity-targets: Activity modal closes after Card flow",
          await closeNamedModal(page, "activity"),
        );
        checker.check(
          "activity-targets: Card flow ends with no modal and Activity selected",
          (await waitForAbsent(page, "[data-detail-modal]")) &&
            (await waitForShellView(page, "activity")),
        );
        checker.check(
          "activity-targets: project focus stays All Projects after both nested flows",
          (await projectFocusValue(page)) === "",
          `focus=${await projectFocusValue(page)}`,
        );
      },
    );

    // 7. Cards view state persists across destination switches.
    await withApp(
      context,
      checker,
      "cards-view-state",
      VIEW_STATE_CARD_SEED,
      async ({ page }) => {
        const openDecisionId = "0190d8f0-0000-7000-8000-000000000601";
        const openNoteId = "0190d8f0-0000-7000-8000-000000000611";
        const historyNewestId = "0190d8f0-0000-7000-8000-000000000621";
        const historyOlderId = "0190d8f0-0000-7000-8000-000000000631";
        const openDecisionRow = `button[data-card-row][data-card-id="${openDecisionId}"]`;
        const openNoteRow = `button[data-card-row][data-card-id="${openNoteId}"]`;
        const historyNewestRow = `button[data-card-row][data-card-id="${historyNewestId}"]`;
        const historyOlderRow = `button[data-card-row][data-card-id="${historyOlderId}"]`;

        checker.check(
          "cards-view-state: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "cards-view-state: list renders default open cards",
          await waitForVisible(page, "[data-cards-list]"),
        );
        checker.check(
          "cards-view-state: history toggle visible",
          await waitForVisible(page, "[data-history-toggle]"),
        );
        checker.check(
          "cards-view-state: find trigger visible",
          await waitForVisible(page, "[data-card-find-open]"),
        );
        checker.check(
          "cards-view-state: default open decision row visible",
          await waitForVisible(page, openDecisionRow),
        );
        checker.check(
          "cards-view-state: default open note row visible",
          await waitForVisible(page, openNoteRow),
        );
        checker.check(
          "cards-view-state: no modal open by default",
          (await page.locator('[data-detail-modal="card"]').count()) === 0,
        );
        checker.check(
          "cards-view-state: no pager controls rendered",
          (await page.locator("[data-pager-next]").count()) === 0 &&
            (await page.locator("[data-pager-position]").count()) === 0,
        );
        checker.check(
          "cards-view-state: decision row shows title",
          await waitForText(
            page,
            `${openDecisionRow} .rail-row-title`,
            "Open decision card",
          ),
        );
        checker.check(
          "cards-view-state: decision row shows Decision type",
          await waitForText(
            page,
            `${openDecisionRow} .rail-row-type`,
            "Decision",
          ),
        );
        const decisionStatusOk = await waitForCondition(page, async () => {
          const status = page
            .locator(`${openDecisionRow} .rail-row-status`)
            .first();
          if ((await status.count()) === 0) {
            return false;
          }
          return (
            (await status.getAttribute("data-rail-status")) === "unread" &&
            (await status.innerText()).trim() === "Unread"
          );
        });
        checker.check(
          "cards-view-state: decision row shows unread status",
          decisionStatusOk === true,
        );
        checker.check(
          "cards-view-state: decision row is unread",
          (await page
            .locator(openDecisionRow)
            .first()
            .getAttribute("data-rail-unread")) === "true",
        );
        checker.check(
          "cards-view-state: decision row kind attribute",
          (await page
            .locator(openDecisionRow)
            .first()
            .getAttribute("data-card-kind")) === "decision",
        );
        checker.check(
          "cards-view-state: note row kind attribute",
          (await page
            .locator(openNoteRow)
            .first()
            .getAttribute("data-card-kind")) === "note",
        );
        checker.check(
          "cards-view-state: note row shows Note type",
          await waitForText(page, `${openNoteRow} .rail-row-type`, "Note"),
        );

        await page.locator(openNoteRow).first().click();
        checker.check(
          "cards-view-state: row click opens card modal",
          await waitForActiveCard(
            page,
            openNoteId,
            "Open note card",
            false,
          ),
        );
        await page.locator("[data-detail-modal-close]").first().click();
        checker.check(
          "cards-view-state: close button closes card modal",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        const noteRowReleased = await waitForCondition(page, async () =>
          (await page
            .locator(openNoteRow)
            .first()
            .getAttribute("aria-current")) !== "true",
        );
        checker.check(
          "cards-view-state: closed card row is no longer current",
          noteRowReleased === true,
        );
        const focusBackOnNoteRow = await waitForCondition(page, async () =>
          await page.evaluate((selector: string) => {
            const active = document.activeElement;
            return active instanceof HTMLElement && active.matches(selector);
          }, openNoteRow),
        );
        checker.check(
          "cards-view-state: modal close returns focus to row",
          focusBackOnNoteRow === true,
        );

        await page.locator("[data-history-toggle]").first().click();
        checker.check(
          "cards-view-state: history mode shows newest history row",
          await waitForVisible(page, historyNewestRow),
        );
        checker.check(
          "cards-view-state: history mode shows older history row",
          await waitForVisible(page, historyOlderRow),
        );
        checker.check(
          "cards-view-state: history mode hides open rows",
          (await page.locator(`${openDecisionRow}, ${openNoteRow}`).count()) === 0,
        );
        const historyStatusOk = await waitForCondition(page, async () => {
          const status = page
            .locator(`${historyNewestRow} .rail-row-status`)
            .first();
          if ((await status.count()) === 0) {
            return false;
          }
          return (
            (await status.getAttribute("data-rail-status")) === "answered" &&
            (await status.innerText()).trim() === "Answered"
          );
        });
        checker.check(
          "cards-view-state: history row shows Answered status",
          historyStatusOk === true,
        );
        await page.locator(historyOlderRow).first().click();
        checker.check(
          "cards-view-state: history row click opens card modal",
          await waitForActiveCard(
            page,
            historyOlderId,
            "History older card",
            true,
          ),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "cards-view-state: Escape closes card modal",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        const focusBackOnHistoryRow = await waitForCondition(page, async () =>
          await page.evaluate((selector: string) => {
            const active = document.activeElement;
            return active instanceof HTMLElement && active.matches(selector);
          }, historyOlderRow),
        );
        checker.check(
          "cards-view-state: Escape close returns focus to history row",
          focusBackOnHistoryRow === true,
        );
        const historyCleared = await waitForCondition(page, async () =>
          (await page
            .locator('button[data-card-row][aria-current="true"]')
            .count()) === 0,
        );
        checker.check(
          "cards-view-state: history selection cleared after close",
          historyCleared === true,
        );

        await page.locator("[data-card-find-open]").first().click();
        checker.check(
          "cards-view-state: find input opens",
          await waitForVisible(page, "[data-card-find-input]"),
        );
        await page.locator("[data-card-find-input]").first().fill("older");
        checker.check(
          "cards-view-state: find filters rail rows to one match",
          await waitForText(page, "[data-find-count]", "1 of 1"),
        );
        checker.check(
          "cards-view-state: find hides non-matching row",
          await waitForAbsent(page, historyNewestRow),
        );
        checker.check(
          "cards-view-state: matching row marked as find current",
          await waitForFindCurrentRow(page, historyOlderId),
        );
        await page.locator("[data-card-find-input]").first().fill("History");
        checker.check(
          "cards-view-state: find restores both matching rows",
          await waitForText(page, "[data-find-count]", "1 of 2"),
        );
        checker.check(
          "cards-view-state: both history rows restored in list",
          (await waitForVisible(page, historyNewestRow)) &&
            (await waitForVisible(page, historyOlderRow)),
        );
        checker.check(
          "cards-view-state: first find match is current",
          await waitForFindCurrentRow(page, historyNewestId),
        );
        await page.locator("[data-find-next]").first().click();
        checker.check(
          "cards-view-state: find advances to second row match",
          await waitForText(page, "[data-find-count]", "2 of 2"),
        );
        checker.check(
          "cards-view-state: second row becomes find current",
          await waitForFindCurrentRow(page, historyOlderId),
        );
        await page.locator("[data-find-prev]").first().click();
        checker.check(
          "cards-view-state: find steps back to first row match",
          await waitForText(page, "[data-find-count]", "1 of 2"),
        );
        checker.check(
          "cards-view-state: prev returns find current to first row",
          await waitForFindCurrentRow(page, historyNewestId),
        );
        await page.locator("[data-find-next]").first().click();
        checker.check(
          "cards-view-state: find leaves second match current",
          await waitForText(page, "[data-find-count]", "2 of 2"),
        );
        checker.check(
          "cards-view-state: second match current before navigation",
          await waitForFindCurrentRow(page, historyOlderId),
        );

        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .click();
        checker.check(
          "cards-view-state: rail opens Tasks",
          await waitForShellView(page, "tasks"),
        );
        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .click();
        checker.check(
          "cards-view-state: rail returns to Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "cards-view-state: history mode rows restored",
          (await waitForVisible(page, historyNewestRow)) &&
            (await waitForVisible(page, historyOlderRow)),
        );
        checker.check(
          "cards-view-state: open rows stay hidden in history mode",
          (await page.locator(openDecisionRow).count()) === 0 &&
            (await page.locator(openNoteRow).count()) === 0,
        );
        const returnSelectionCleared = await waitForCondition(page, async () =>
          (await page
            .locator('button[data-card-row][aria-current="true"]')
            .count()) === 0 &&
          (await page.locator('[data-detail-modal="card"]').count()) === 0,
        );
        checker.check(
          "cards-view-state: closed selection stays cleared after return",
          returnSelectionCleared === true,
        );
        checker.check(
          "cards-view-state: find panel stays open",
          await waitForVisible(page, "[data-card-find-input]"),
        );
        const restoredFindQuery = await page
          .locator("[data-card-find-input]")
          .first()
          .inputValue();
        checker.check(
          "cards-view-state: find query restored",
          restoredFindQuery === "History",
          `query=${JSON.stringify(restoredFindQuery)}`,
        );
        checker.check(
          "cards-view-state: find match count and index restored",
          await waitForText(page, "[data-find-count]", "2 of 2"),
        );
        checker.check(
          "cards-view-state: find current row restored",
          await waitForFindCurrentRow(page, historyOlderId),
        );

        await page.locator(historyNewestRow).first().click();
        checker.check(
          "cards-view-state: row click opens modal with find active",
          await waitForActiveCard(
            page,
            historyNewestId,
            "History newest card",
            true,
          ),
        );
        await page.locator("[data-detail-modal-close]").first().click();
        checker.check(
          "cards-view-state: modal close keeps find panel",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        checker.check(
          "cards-view-state: find count unchanged after modal close",
          await waitForText(page, "[data-find-count]", "2 of 2"),
        );
        await page.locator("[data-card-find-input]").first().fill("older");
        checker.check(
          "cards-view-state: find narrows to one row before close",
          await waitForText(page, "[data-find-count]", "1 of 1"),
        );
        checker.check(
          "cards-view-state: non-matching row hidden before find close",
          await waitForAbsent(page, historyNewestRow),
        );
        await page.locator("[data-find-close]").first().click();
        checker.check(
          "cards-view-state: find close removes panel",
          await waitForAbsent(page, "[data-card-find-input]"),
        );
        checker.check(
          "cards-view-state: find close restores full rail list",
          (await waitForVisible(page, historyNewestRow)) &&
            (await waitForVisible(page, historyOlderRow)),
        );
        const findFocusRestored = await waitForCondition(page, async () =>
          await page.evaluate(() => {
            const active = document.activeElement;
            return (
              active instanceof HTMLElement &&
              active.matches("[data-card-find-open]")
            );
          }),
        );
        checker.check(
          "cards-view-state: find close returns focus to trigger",
          findFocusRestored === true,
        );

        await page.locator("[data-history-toggle]").first().click();
        checker.check(
          "cards-view-state: history toggle returns to open rows",
          (await waitForVisible(page, openDecisionRow)) &&
            (await waitForVisible(page, openNoteRow)),
        );
        checker.check(
          "cards-view-state: history rows hidden in open mode",
          (await page.locator(historyNewestRow).count()) === 0 &&
            (await page.locator(historyOlderRow).count()) === 0,
        );
        checker.check(
          "cards-view-state: open mode has no stale selection or modal",
          (await page
            .locator('button[data-card-row][aria-current="true"]')
            .count()) === 0 &&
            (await page.locator('[data-detail-modal="card"]').count()) === 0,
        );
        await page.locator(openDecisionRow).first().click();
        checker.check(
          "cards-view-state: open row click opens card modal",
          await waitForActiveCard(
            page,
            openDecisionId,
            "Open decision card",
            false,
          ),
        );
      },
    );

    // 8. Tasks view state persists and reconciles hidden selections.
    await withApp(
      context,
      checker,
      "tasks-view-state",
      {},
      async ({ page }) => {
        checker.check(
          "tasks-view-state: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .click();
        checker.check(
          "tasks-view-state: rail opens Tasks",
          await waitForShellView(page, "tasks"),
        );
        await page.locator('[data-task-filter="blocked"]').first().click();
        checker.check(
          "tasks-view-state: blocked filter active",
          await waitForFilterPressed(page, "blocked"),
        );
        const blockedRow = page
          .locator(`button[data-task-id="${SEED_IDS.taskBlocked}"]`)
          .first();
        checker.check(
          "tasks-view-state: taskBlocked row visible in blocked filter",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBlocked}"]`,
          ),
        );
        await blockedRow.click();
        checker.check(
          "tasks-view-state: taskBlocked selected",
          await waitForRowSelected(page, SEED_IDS.taskBlocked),
        );
        checker.check(
          "tasks-view-state: taskBlocked detail visible",
          await waitForDetailTitle(page, SEED_TEXT.taskBlockedTitle),
        );
        await page.locator('[data-task-tab="timeline"]').first().click();
        checker.check(
          "tasks-view-state: timeline tab active",
          await waitForTaskTabSelected(page, "timeline"),
        );
        checker.check(
          "tasks-view-state: task modal closes before destination switch",
          await closeTaskModal(page),
        );
        checker.check(
          "tasks-view-state: closing task modal clears selection",
          (await page
            .locator(
              `button[data-task-id="${SEED_IDS.taskBlocked}"][data-task-selected]`,
            )
            .count()) === 0,
        );
        checker.check(
          "tasks-view-state: closing task modal resets timeline tab",
          await waitForAbsent(page, '[data-task-tab="timeline"]'),
        );

        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .click();
        checker.check(
          "tasks-view-state: rail opens Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .click();
        checker.check(
          "tasks-view-state: rail returns to Tasks",
          await waitForShellView(page, "tasks"),
        );
        checker.check(
          "tasks-view-state: blocked filter restored",
          await waitForFilterPressed(page, "blocked"),
        );
        checker.check(
          "tasks-view-state: task modal stays closed after destination round trip",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "tasks-view-state: no stale task selection after destination round trip",
          (await page
            .locator(
              `button[data-task-id="${SEED_IDS.taskBlocked}"][data-task-selected]`,
            )
            .count()) === 0,
        );
        await page
          .locator(`button[data-task-id="${SEED_IDS.taskBlocked}"]`)
          .first()
          .click();
        checker.check(
          "tasks-view-state: taskBlocked modal opens after return",
          await waitForDetailTitle(page, SEED_TEXT.taskBlockedTitle),
        );
        checker.check(
          "tasks-view-state: task modal closes before focus change",
          await closeTaskModal(page),
        );

        checker.check(
          "tasks-view-state: focus changes to CORE",
          await selectProjectFocus(page, SEED_IDS.projectCore),
        );
        checker.check(
          "tasks-view-state: hidden selection removes detail",
          await waitForAbsent(page, "[data-task-detail]"),
        );
        checker.check(
          "tasks-view-state: task modal remains closed after focus change",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "tasks-view-state: blocked filter preserved after reconciliation",
          await waitForFilterPressed(page, "blocked"),
        );
        checker.check(
          "tasks-view-state: no selected task row after reconciliation",
          (await page
            .locator(
              `button[data-task-id="${SEED_IDS.taskBlocked}"][data-task-selected]`,
            )
            .count()) === 0,
        );
        checker.check(
          "tasks-view-state: task modal absent after reconciliation",
          await hasHiddenDetail(page),
        );
      },
    );

    // 9. Conversation draft and scroll position persist across destinations.
    await withApp(
      context,
      checker,
      "conversation-view-state",
      {
        conversationTranscripts: {
          [SEED_IDS.sessionMind]: buildLongConversationTranscript(48),
        },
      },
      async ({ page }) => {
        checker.check(
          "conversation-view-state: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator("button[data-open-conversation]")
          .first()
          .click();
        checker.check(
          "conversation-view-state: header opens Conversation",
          await waitForShellView(page, "conversation"),
        );
        checker.check(
          "conversation-view-state: conversation stage visible",
          await waitForVisible(page, "[data-conversation-stage]"),
        );
        const transcriptLoaded = await waitForVisible(
          page,
          "[data-conversation-list]",
        );
        const stageOverflows = await waitForCondition(page, async () =>
          await page.evaluate(() => {
            const stage = document.querySelector("[data-conversation-stage]");
            if (!(stage instanceof HTMLElement)) {
              return false;
            }
            return stage.scrollHeight > stage.clientHeight + 40;
          }),
        );
        checker.check(
          "conversation-view-state: long transcript overflows stage",
          transcriptLoaded && stageOverflows === true,
        );
        const bottomPinned = await waitForCondition(page, async () =>
          await page.evaluate(() => {
            const stage = document.querySelector("[data-conversation-stage]");
            if (!(stage instanceof HTMLElement)) {
              return false;
            }
            const maxScroll = Math.max(
              0,
              stage.scrollHeight - stage.clientHeight,
            );
            if (maxScroll <= 0) {
              return false;
            }
            return Math.abs(stage.scrollTop - maxScroll) <= 2;
          }),
        );
        checker.check(
          "conversation-view-state: fresh conversation defaults to bottom",
          bottomPinned === true,
        );

        const draftText = "draft preserved across navigation";
        const composerInput = page
          .locator("[data-composer-input]")
          .first();
        await composerInput.fill(draftText);

        const midScroll = await page.evaluate(async () => {
          const stage = document.querySelector("[data-conversation-stage]");
          if (!(stage instanceof HTMLElement)) {
            return null;
          }
          const waitFrame = () => {
            const { promise, resolve } = Promise.withResolvers<void>();
            window.requestAnimationFrame(() => resolve());
            return promise;
          };
          await waitFrame();
          await waitFrame();
          const maxScroll = Math.max(
            0,
            stage.scrollHeight - stage.clientHeight,
          );
          if (maxScroll <= 4) {
            return null;
          }
          const target = Math.floor(maxScroll / 2);
          stage.scrollTop = target;
          stage.dispatchEvent(new Event("scroll"));
          await waitFrame();
          await waitFrame();
          return {
            actual: Math.round(stage.scrollTop),
            maxScroll,
            target,
          };
        });
        await page.waitForTimeout(150);
        checker.check(
          "conversation-view-state: stage scrolled to mid offset",
          midScroll !== null &&
            midScroll.actual === midScroll.target &&
            midScroll.target > 0 &&
            midScroll.target < midScroll.maxScroll,
          JSON.stringify(midScroll),
        );
        const targetScrollTop = midScroll?.target ?? 0;

        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .click();
        checker.check(
          "conversation-view-state: rail opens Tasks",
          await waitForShellView(page, "tasks"),
        );
        await page
          .locator("button[data-open-conversation]")
          .first()
          .click();
        checker.check(
          "conversation-view-state: header reopens Conversation",
          await waitForShellView(page, "conversation"),
        );
        checker.check(
          "conversation-view-state: conversation stage visible again",
          await waitForVisible(page, "[data-conversation-stage]"),
        );
        const restoredDraft = await page
          .locator("[data-composer-input]")
          .first()
          .inputValue();
        checker.check(
          "conversation-view-state: composer draft preserved",
          restoredDraft === draftText,
          `value=${JSON.stringify(restoredDraft)}`,
        );
        const scrollRestored = await waitForCondition(page, async () =>
          await page.evaluate((target: number) => {
            const stage = document.querySelector("[data-conversation-stage]");
            if (!(stage instanceof HTMLElement)) {
              return false;
            }
            const maxScroll = Math.max(
              0,
              stage.scrollHeight - stage.clientHeight,
            );
            const expected = Math.min(target, maxScroll);
            return Math.abs(stage.scrollTop - expected) <= 2;
          }, targetScrollTop),
        );
        const restoredScrollMetrics = await page.evaluate(() => {
          const stage = document.querySelector("[data-conversation-stage]");
          if (!(stage instanceof HTMLElement)) {
            return null;
          }
          return {
            clientHeight: stage.clientHeight,
            scrollHeight: stage.scrollHeight,
            scrollTop: Math.round(stage.scrollTop),
          };
        });
        checker.check(
          "conversation-view-state: stage scrollTop restored",
          scrollRestored === true && targetScrollTop > 0,
          `target=${targetScrollTop} metrics=${JSON.stringify(restoredScrollMetrics)}`,
        );
      },
    );

    // 10. Settings section persists across destination switches.
    await withApp(
      context,
      checker,
      "settings-section",
      {},
      async ({ page }) => {
        checker.check(
          "settings-section: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="settings"]')
          .first()
          .click();
        checker.check(
          "settings-section: rail opens Settings",
          await waitForShellView(page, "settings"),
        );
        await page.locator('[data-settings-tab="providers"]').first().click();
        checker.check(
          "settings-section: providers section active",
          await waitForSettingsSection(page, "providers"),
        );
        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .click();
        checker.check(
          "settings-section: rail opens Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="settings"]')
          .first()
          .click();
        checker.check(
          "settings-section: rail returns to Settings",
          await waitForShellView(page, "settings"),
        );
        checker.check(
          "settings-section: providers section restored",
          await waitForSettingsSection(page, "providers"),
        );
      },
    );

    // 11. Preferences load destination/focus and do not persist view state.
    await withApp(
      context,
      checker,
      "preferences-load",
      {
        localStorage: {
          [VIEW_STATE_PREFERENCES_KEY]: JSON.stringify({
            destination: "tasks",
            projectFocus: SEED_IDS.projectHarbor,
          }),
        },
      },
      async ({ page }) => {
        checker.check(
          "preferences-load: opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        const harborFocused = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
        );
        checker.check(
          "preferences-load: restores Harbor project focus",
          harborFocused === true,
          `focus=${await projectFocusValue(page)}`,
        );
        const storedAtBoot = await waitForCondition(page, async () => {
          const raw = await page.evaluate(
            (key: string) => window.localStorage.getItem(key),
            VIEW_STATE_PREFERENCES_KEY,
          );
          if (typeof raw !== "string") {
            return null;
          }
          try {
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            const keys = Object.keys(parsed).sort().join(",");
            return parsed.destination === "tasks" &&
              parsed.projectFocus === SEED_IDS.projectHarbor &&
              keys === "destination,projectFocus"
              ? parsed
              : null;
          } catch {
            return null;
          }
        });
        checker.check(
          "preferences-load: localStorage holds destination and projectFocus only",
          storedAtBoot !== null,
        );

        await page
          .locator('button[data-shell-destination="settings"]')
          .first()
          .click();
        checker.check(
          "preferences-load: rail opens Settings",
          await waitForShellView(page, "settings"),
        );
        await page.locator('[data-settings-tab="providers"]').first().click();
        checker.check(
          "preferences-load: providers section active",
          await waitForSettingsSection(page, "providers"),
        );
        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .click();
        checker.check(
          "preferences-load: rail opens Cards",
          await waitForShellView(page, "cards"),
        );
        await page.locator("[data-card-find-open]").first().click();
        checker.check(
          "preferences-load: find input opens on Cards",
          await waitForVisible(page, "[data-card-find-input]"),
        );
        await page.locator("[data-card-find-input]").first().fill("again");
        checker.check(
          "preferences-load: find query filters to matching row",
          await waitForText(page, "[data-find-count]", "1 of 1"),
        );
        checker.check(
          "preferences-load: matching decision row visible",
          await waitForVisible(
            page,
            `button[data-card-row][data-card-id="${SEED_IDS.cardDecision}"]`,
          ),
        );
        checker.check(
          "preferences-load: matching row is find current",
          await waitForFindCurrentRow(page, SEED_IDS.cardDecision),
        );
        checker.check(
          "preferences-load: non-matching note row hidden",
          await waitForAbsent(
            page,
            `button[data-card-row][data-card-id="${SEED_IDS.cardNote}"]`,
          ),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .click();
        checker.check(
          "preferences-load: rail returns to Tasks",
          await waitForShellView(page, "tasks"),
        );
        const persistedAfterSwitch = await waitForCondition(page, async () => {
          const raw = await page.evaluate(
            (key: string) => window.localStorage.getItem(key),
            VIEW_STATE_PREFERENCES_KEY,
          );
          if (typeof raw !== "string") {
            return false;
          }
          try {
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            const keys = Object.keys(parsed).sort().join(",");
            return (
              parsed.destination === "tasks" &&
              parsed.projectFocus === SEED_IDS.projectHarbor &&
              keys === "destination,projectFocus"
            );
          } catch {
            return false;
          }
        });
        checker.check(
          "preferences-load: localStorage keeps destination/focus and omits view state",
          persistedAfterSwitch === true,
        );
      },
    );

    // 12. Destination switches close an open Card modal and clear selection,
    // while history and Find state persist per destination.
    await withApp(
      context,
      checker,
      "destination-clears-card-modal",
      VIEW_STATE_CARD_SEED,
      async ({ page }) => {
        const historyNewestId = "0190d8f0-0000-7000-8000-000000000621";
        const historyOlderId = "0190d8f0-0000-7000-8000-000000000631";
        const historyNewestRow = `button[data-card-row][data-card-id="${historyNewestId}"]`;
        const historyOlderRow = `button[data-card-row][data-card-id="${historyOlderId}"]`;

        checker.check(
          "destination-clears-card-modal: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page.locator("[data-history-toggle]").first().click();
        checker.check(
          "destination-clears-card-modal: history rows visible",
          (await waitForVisible(page, historyNewestRow)) &&
            (await waitForVisible(page, historyOlderRow)),
        );
        await page.locator("[data-card-find-open]").first().click();
        checker.check(
          "destination-clears-card-modal: find input opens",
          await waitForVisible(page, "[data-card-find-input]"),
        );
        await page.locator("[data-card-find-input]").first().fill("History");
        checker.check(
          "destination-clears-card-modal: find matches both history rows",
          await waitForText(page, "[data-find-count]", "1 of 2"),
        );
        checker.check(
          "destination-clears-card-modal: first match is find current",
          await waitForFindCurrentRow(page, historyNewestId),
        );
        await page.locator("[data-find-next]").first().click();
        checker.check(
          "destination-clears-card-modal: find advances to older row",
          await waitForText(page, "[data-find-count]", "2 of 2"),
        );
        checker.check(
          "destination-clears-card-modal: older row is find current",
          await waitForFindCurrentRow(page, historyOlderId),
        );
        await page.locator(historyOlderRow).first().click();
        checker.check(
          "destination-clears-card-modal: history row opens card modal",
          await waitForActiveCard(
            page,
            historyOlderId,
            "History older card",
            true,
          ),
        );
        checker.check(
          "destination-clears-card-modal: Ctrl+2 switches to Tasks",
          await pressDestinationShortcut(page, "Control+2", "tasks"),
        );
        checker.check(
          "destination-clears-card-modal: card modal closes on destination switch",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        checker.check(
          "destination-clears-card-modal: Ctrl+1 returns to Cards",
          await pressDestinationShortcut(page, "Control+1", "cards"),
        );
        checker.check(
          "destination-clears-card-modal: history mode restored",
          (await waitForVisible(page, historyNewestRow)) &&
            (await waitForVisible(page, historyOlderRow)),
        );
        checker.check(
          "destination-clears-card-modal: find panel restored",
          await waitForVisible(page, "[data-card-find-input]"),
        );
        const restoredFindQuery = await page
          .locator("[data-card-find-input]")
          .first()
          .inputValue();
        checker.check(
          "destination-clears-card-modal: find query restored",
          restoredFindQuery === "History",
          `query=${JSON.stringify(restoredFindQuery)}`,
        );
        checker.check(
          "destination-clears-card-modal: find count and index restored",
          await waitForText(page, "[data-find-count]", "2 of 2"),
        );
        checker.check(
          "destination-clears-card-modal: find current row restored",
          await waitForFindCurrentRow(page, historyOlderId),
        );
        const modalAndSelectionCleared = await waitForCondition(
          page,
          async () =>
            (await page.locator('[data-detail-modal="card"]').count()) === 0 &&
            (await page
              .locator('button[data-card-row][aria-current="true"]')
              .count()) === 0,
        );
        checker.check(
          "destination-clears-card-modal: no stale modal or current row after return",
          modalAndSelectionCleared === true,
        );
      },
    );

    // 13. Destination switches close an open Task modal and clear selection,
    // while the Tasks filter persists per destination.
    await withApp(
      context,
      checker,
      "destination-clears-task-modal",
      {},
      async ({ page }) => {
        checker.check(
          "destination-clears-task-modal: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "destination-clears-task-modal: Ctrl+2 switches to Tasks",
          await pressDestinationShortcut(page, "Control+2", "tasks"),
        );
        await page.locator('[data-task-filter="blocked"]').first().click();
        checker.check(
          "destination-clears-task-modal: blocked filter active",
          await waitForFilterPressed(page, "blocked"),
        );
        checker.check(
          "destination-clears-task-modal: taskBlocked row visible",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBlocked}"]`,
          ),
        );
        await page
          .locator(`button[data-task-id="${SEED_IDS.taskBlocked}"]`)
          .first()
          .click();
        checker.check(
          "destination-clears-task-modal: task modal opens",
          await waitForDetailTitle(page, SEED_TEXT.taskBlockedTitle),
        );
        checker.check(
          "destination-clears-task-modal: taskBlocked row selected",
          await waitForRowSelected(page, SEED_IDS.taskBlocked),
        );
        checker.check(
          "destination-clears-task-modal: Ctrl+1 switches to Cards",
          await pressDestinationShortcut(page, "Control+1", "cards"),
        );
        checker.check(
          "destination-clears-task-modal: task modal closes on destination switch",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "destination-clears-task-modal: Ctrl+2 returns to Tasks",
          await pressDestinationShortcut(page, "Control+2", "tasks"),
        );
        checker.check(
          "destination-clears-task-modal: blocked filter restored",
          await waitForFilterPressed(page, "blocked"),
        );
        const taskCleared = await waitForCondition(page, async () =>
          (await page.locator('[data-detail-modal="task"]').count()) === 0 &&
          (await page.locator("[data-task-detail]").count()) === 0 &&
          (await page.locator("[data-task-selected]").count()) === 0,
        );
        checker.check(
          "destination-clears-task-modal: no stale modal or selected row after return",
          taskCleared === true,
        );
        checker.check(
          "destination-clears-task-modal: taskBlocked row still listed",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBlocked}"]`,
          ),
        );
      },
    );

    // 14. Destination switches close an open Activity modal and clear selection.
    await withApp(
      context,
      checker,
      "destination-clears-activity-modal",
      {},
      async ({ page }) => {
        const activityRow = `button[data-activity-line][data-activity-target="task:${SEED_IDS.taskBuild}"]`;
        checker.check(
          "destination-clears-activity-modal: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "destination-clears-activity-modal: Ctrl+3 opens Activity",
          await pressDestinationShortcut(page, "Control+3", "activity"),
        );
        checker.check(
          "destination-clears-activity-modal: taskBuild activity row visible",
          await waitForVisible(page, activityRow),
        );
        await page.locator(activityRow).first().click();
        checker.check(
          "destination-clears-activity-modal: row opens Activity modal",
          await waitForActivityModal(page),
        );
        const rowSelected = await waitForCondition(
          page,
          async () =>
            (await page
              .locator(`${activityRow}[data-activity-selected]`)
              .count()) === 1,
        );
        checker.check(
          "destination-clears-activity-modal: clicked row marked selected",
          rowSelected === true,
        );
        checker.check(
          "destination-clears-activity-modal: Ctrl+1 switches to Cards",
          await pressDestinationShortcut(page, "Control+1", "cards"),
        );
        checker.check(
          "destination-clears-activity-modal: activity modal closes on destination switch",
          await waitForAbsent(page, '[data-detail-modal="activity"]'),
        );
        checker.check(
          "destination-clears-activity-modal: Ctrl+3 returns to Activity",
          await pressDestinationShortcut(page, "Control+3", "activity"),
        );
        checker.check(
          "destination-clears-activity-modal: activity rows visible after return",
          (await waitForVisible(page, activityRow)) &&
            (await waitForVisible(page, "[data-activity-list]")),
        );
        const activityCleared = await waitForCondition(page, async () =>
          (await page.locator('[data-detail-modal="activity"]').count()) === 0 &&
          (await page.locator("[data-activity-selected]").count()) === 0,
        );
        checker.check(
          "destination-clears-activity-modal: no stale modal or selected row after return",
          activityCleared === true,
        );
      },
    );

    // 15. Project focus changes close each modal kind and preserve global Cards.
    await withApp(
      context,
      checker,
      "focus-change-clears-modals",
      {},
      async ({ page }) => {
        checker.check(
          "focus-change-clears-modals: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "focus-change-clears-modals: decision card modal opens",
          await openCardFromRow(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
        );
        checker.check(
          "focus-change-clears-modals: focus changes to Harbor while card modal open",
          await changeProjectFocusViaEvent(page, SEED_IDS.projectHarbor),
        );
        checker.check(
          "focus-change-clears-modals: card modal closes on focus change",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        const cardCleared = await waitForCondition(
          page,
          async () =>
            (await page
              .locator('button[data-card-row][aria-current="true"]')
              .count()) === 0,
        );
        checker.check(
          "focus-change-clears-modals: card selection clears on focus change",
          cardCleared === true,
        );
        checker.check(
          "focus-change-clears-modals: cards rail still lists decision card",
          await waitForVisible(
            page,
            `button[data-card-row][data-card-id="${SEED_IDS.cardDecision}"]`,
          ),
        );
        checker.check(
          "focus-change-clears-modals: cards rail still lists note card",
          await waitForVisible(
            page,
            `button[data-card-row][data-card-id="${SEED_IDS.cardNote}"]`,
          ),
        );
        checker.check(
          "focus-change-clears-modals: cards global cue visible under Harbor focus",
          await waitForVisible(page, "[data-cards-global-cue]"),
        );
        checker.check(
          "focus-change-clears-modals: Cards rail list visible",
          await waitForVisible(page, "[data-cards-list]"),
        );

        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .click();
        checker.check(
          "focus-change-clears-modals: rail opens Tasks",
          await waitForShellView(page, "tasks"),
        );
        await page.locator('[data-task-filter="blocked"]').first().click();
        checker.check(
          "focus-change-clears-modals: blocked filter active under Harbor focus",
          await waitForFilterPressed(page, "blocked"),
        );
        checker.check(
          "focus-change-clears-modals: taskBlocked row visible under Harbor focus",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBlocked}"]`,
          ),
        );
        await page
          .locator(`button[data-task-id="${SEED_IDS.taskBlocked}"]`)
          .first()
          .click();
        checker.check(
          "focus-change-clears-modals: task modal opens",
          await waitForDetailTitle(page, SEED_TEXT.taskBlockedTitle),
        );
        checker.check(
          "focus-change-clears-modals: focus changes to Core while task modal open",
          await changeProjectFocusViaEvent(page, SEED_IDS.projectCore),
        );
        checker.check(
          "focus-change-clears-modals: task modal closes on focus change",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "focus-change-clears-modals: taskBlocked row leaves Core feed",
          await waitForAbsent(
            page,
            `button[data-task-id="${SEED_IDS.taskBlocked}"]`,
          ),
        );
        checker.check(
          "focus-change-clears-modals: blocked filter preserved after focus change",
          await waitForFilterPressed(page, "blocked"),
        );
        const taskCleared = await waitForCondition(page, async () =>
          (await page.locator("[data-task-selected]").count()) === 0 &&
          (await page.locator('[data-detail-modal="task"]').count()) === 0,
        );
        checker.check(
          "focus-change-clears-modals: task selection clears on focus change",
          taskCleared === true,
        );

        await page
          .locator('button[data-shell-destination="activity"]')
          .first()
          .click();
        checker.check(
          "focus-change-clears-modals: rail opens Activity",
          await waitForShellView(page, "activity"),
        );
        const coreActivityRow = `button[data-activity-line][data-activity-target="task:${SEED_IDS.taskBuild}"]`;
        checker.check(
          "focus-change-clears-modals: Core activity row visible",
          await waitForVisible(page, coreActivityRow),
        );
        await page.locator(coreActivityRow).first().click();
        checker.check(
          "focus-change-clears-modals: activity row opens Activity modal",
          await waitForActivityModal(page),
        );
        checker.check(
          "focus-change-clears-modals: focus changes to Harbor while activity modal open",
          await changeProjectFocusViaEvent(page, SEED_IDS.projectHarbor),
        );
        checker.check(
          "focus-change-clears-modals: activity modal closes when selected event leaves feed",
          await waitForAbsent(page, '[data-detail-modal="activity"]'),
        );
        checker.check(
          "focus-change-clears-modals: Core activity row leaves Harbor feed",
          await waitForAbsent(page, coreActivityRow),
        );
        checker.check(
          "focus-change-clears-modals: Harbor activity row visible after focus change",
          await waitForVisible(
            page,
            `button[data-activity-line][data-activity-target="task:${SEED_IDS.taskBlocked}"]`,
          ),
        );
        const activityCleared = await waitForCondition(page, async () =>
          (await page.locator("[data-activity-selected]").count()) === 0 &&
          (await page.locator('[data-detail-modal="activity"]').count()) === 0,
        );
        checker.check(
          "focus-change-clears-modals: activity selection clears on focus change",
          activityCleared === true,
        );
      },
    );

    // 16. Palette task deep link reconciles conflicting focus/filter and opens detail.
    await withApp(
      context,
      checker,
      "palette-deep-link-task",
      {},
      async ({ page }) => {
        checker.check(
          "palette-deep-link-task: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "palette-deep-link-task: header focus set to HARBOR",
          await selectProjectFocus(page, SEED_IDS.projectHarbor),
        );
        checker.check(
          "palette-deep-link-task: Ctrl+2 switches to Tasks",
          await pressDestinationShortcut(page, "Control+2", "tasks"),
        );
        await page.locator('[data-task-filter="blocked"]').first().click();
        checker.check(
          "palette-deep-link-task: blocked filter active before deep link",
          await waitForFilterPressed(page, "blocked"),
        );
        checker.check(
          "palette-deep-link-task: Ctrl+1 returns to Cards",
          await pressDestinationShortcut(page, "Control+1", "cards"),
        );
        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "palette-deep-link-task: palette opens",
          await waitForPaletteDialog(page),
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill(SEED_TEXT.taskBuildTitle);
        checker.check(
          "palette-deep-link-task: taskBuild command selected",
          await waitForPaletteTaskSelected(page, SEED_IDS.taskBuild),
        );
        await page.keyboard.press("Enter");
        checker.check(
          "palette-deep-link-task: palette closes after selection",
          await waitForPaletteClosed(page),
        );
        checker.check(
          "palette-deep-link-task: view switches to Tasks",
          await waitForShellView(page, "tasks"),
        );
        const focusCore = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectCore,
        );
        checker.check(
          "palette-deep-link-task: project focus reconciles to CORE",
          focusCore === true,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          "palette-deep-link-task: ready filter reconciles",
          await waitForFilterPressed(page, "ready"),
        );
        checker.check(
          "palette-deep-link-task: taskBuild row visible",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBuild}"]`,
          ),
        );
        checker.check(
          "palette-deep-link-task: taskBuild row selected and current",
          await waitForTaskRowCurrent(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "palette-deep-link-task: task detail modal visible with title",
          await waitForDetailTitle(page, SEED_TEXT.taskBuildTitle),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "palette-deep-link-task: Escape closes task modal",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "palette-deep-link-task: focus returns to selected task rail row",
          await waitForTaskRowFocus(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "palette-deep-link-task: taskBuild row remains visible after close",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBuild}"]`,
          ),
        );
      },
    );

    // 17. Nested modal Escape from a palette-opened Task detail restores focus in steps.
    await withApp(
      context,
      checker,
      "palette-deep-link-nested-escape",
      {},
      async ({ page }) => {
        checker.check(
          "palette-deep-link-nested-escape: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "palette-deep-link-nested-escape: palette opens",
          await waitForPaletteDialog(page),
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill(SEED_TEXT.taskBuildTitle);
        checker.check(
          "palette-deep-link-nested-escape: taskBuild command selected",
          await waitForPaletteTaskSelected(page, SEED_IDS.taskBuild),
        );
        await page.keyboard.press("Enter");
        checker.check(
          "palette-deep-link-nested-escape: palette closes after selection",
          await waitForPaletteClosed(page),
        );
        checker.check(
          "palette-deep-link-nested-escape: Task detail modal opens",
          await waitForDetailTitle(page, SEED_TEXT.taskBuildTitle),
        );
        checker.check(
          "palette-deep-link-nested-escape: taskBuild row current",
          await waitForTaskRowCurrent(page, SEED_IDS.taskBuild),
        );
        await page
          .locator('[data-detail-modal="task"] [data-task-tab="cards"]')
          .first()
          .click();
        const cardRowSelector = `[data-detail-modal="task"] [data-task-card-row="${SEED_IDS.cardDecision}"]`;
        checker.check(
          "palette-deep-link-nested-escape: scoped card row visible",
          await waitForVisible(page, cardRowSelector),
        );
        await page.locator(cardRowSelector).first().click();
        checker.check(
          "palette-deep-link-nested-escape: nested Card modal opens",
          await waitForCardModal(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
        );
        checker.check(
          "palette-deep-link-nested-escape: Task modal remains under nested Card modal",
          await waitForVisible(page, '[data-detail-modal="task"]'),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "palette-deep-link-nested-escape: first Escape closes only Card modal",
          (await waitForAbsent(page, '[data-detail-modal="card"]')) &&
            (await waitForVisible(page, '[data-detail-modal="task"]')),
        );
        checker.check(
          "palette-deep-link-nested-escape: first Escape returns focus to card row inside Task modal",
          await waitForTaskCardRowFocus(page, SEED_IDS.cardDecision),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "palette-deep-link-nested-escape: second Escape closes Task modal",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "palette-deep-link-nested-escape: second Escape returns focus to task rail row",
          await waitForTaskRowFocus(page, SEED_IDS.taskBuild),
        );
        checker.check(
          "palette-deep-link-nested-escape: taskBuild row remains visible",
          await waitForVisible(
            page,
            `button[data-task-id="${SEED_IDS.taskBuild}"]`,
          ),
        );
      },
    );

    // 18. Header controls close Settings and perform their action.
    await withApp(
      context,
      checker,
      "settings-header-controls",
      {},
      async ({ page }) => {
        checker.check(
          "settings-header-controls: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="settings"]')
          .first()
          .click();
        checker.check(
          "settings-header-controls: Settings dialog opens",
          (await waitForShellView(page, "settings")) &&
            (await waitForSettingsDialog(page)),
        );
        checker.check(
          "settings-header-controls: project focus changes to Harbor while Settings open",
          await selectProjectFocus(page, SEED_IDS.projectHarbor),
        );
        checker.check(
          "settings-header-controls: focus change closes Settings dialog",
          await waitForAbsent(page, "[data-settings-dialog]"),
        );
        checker.check(
          "settings-header-controls: prior Cards workspace restored with focus applied",
          (await waitForShellView(page, "cards")) &&
            (await waitForActiveRail(page, "cards")) &&
            (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
          `focus=${await projectFocusValue(page)}`,
        );
        await page
          .locator('button[data-shell-destination="settings"]')
          .first()
          .click();
        checker.check(
          "settings-header-controls: Settings reopens for Conversation control",
          (await waitForShellView(page, "settings")) &&
            (await waitForSettingsDialog(page)),
        );
        await page.locator("button[data-open-conversation]").first().click();
        checker.check(
          "settings-header-controls: Conversation control closes Settings dialog",
          await waitForAbsent(page, "[data-settings-dialog]"),
        );
        checker.check(
          "settings-header-controls: Conversation destination opens",
          await waitForShellView(page, "conversation"),
        );
        const conversationPressed = await page
          .locator("button[data-open-conversation]")
          .first()
          .getAttribute("aria-pressed");
        checker.check(
          "settings-header-controls: Conversation header control reflects active state",
          conversationPressed === "true",
          `aria-pressed=${String(conversationPressed)}`,
        );
      },
    );

    // 19. Keyboard shortcut enters Settings as the destination dialog and returns focus.
    await withApp(
      context,
      checker,
      "settings-shortcut-entry",
      {},
      async ({ page }) => {
        checker.check(
          "settings-shortcut-entry: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .focus();
        await page.keyboard.press("Control+,");
        checker.check(
          "settings-shortcut-entry: Ctrl+, opens Settings destination dialog",
          (await waitForShellView(page, "settings")) &&
            (await waitForSettingsDialog(page)) &&
            (await waitForActiveRail(page, "settings")),
        );
        checker.check(
          "settings-shortcut-entry: initial focus enters Settings dialog",
          await waitForSettingsFocus(page),
        );
        checker.check(
          "settings-shortcut-entry: underlying Cards destination preserved",
          await waitForVisible(page, '[data-shell-destination="cards"]'),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "settings-shortcut-entry: Escape closes Settings",
          await waitForAbsent(page, "[data-settings-dialog]"),
        );
        checker.check(
          "settings-shortcut-entry: prior Cards destination restored",
          (await waitForShellView(page, "cards")) &&
            (await waitForActiveRail(page, "cards")),
        );
        checker.check(
          "settings-shortcut-entry: opener focus returns to Cards rail control",
          await waitForActiveElement(
            page,
            'button[data-shell-destination="cards"]',
          ),
        );
      },
    );

    // 20. open_provider_settings Card effect enters Settings on Providers.
    await withApp(
      context,
      checker,
      "settings-provider-card-effect",
      PROVIDER_SETTINGS_CARD_SEED,
      async ({ page }) => {
        checker.check(
          "settings-provider-card-effect: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        const cardRowSelector = `button[data-card-row][data-card-id="${PROVIDER_SETTINGS_CARD_ID}"]`;
        checker.check(
          "settings-provider-card-effect: provider card row visible",
          await waitForVisible(page, cardRowSelector),
        );
        await page.locator(cardRowSelector).first().click();
        checker.check(
          "settings-provider-card-effect: Card detail modal opens",
          await waitForCardModal(
            page,
            PROVIDER_SETTINGS_CARD_ID,
            PROVIDER_SETTINGS_CARD_TITLE,
          ),
        );
        const actionButtonSelector = `[data-detail-modal="card"] [data-card-action="${PROVIDER_SETTINGS_ACTION_ID}"]`;
        checker.check(
          "settings-provider-card-effect: provider action button visible",
          await waitForVisible(page, actionButtonSelector),
        );
        await page.locator(actionButtonSelector).first().click();
        checker.check(
          "settings-provider-card-effect: Settings destination dialog opens",
          (await waitForShellView(page, "settings")) &&
            (await waitForSettingsDialog(page)) &&
            (await waitForActiveRail(page, "settings")),
        );
        checker.check(
          "settings-provider-card-effect: Providers section active",
          await waitForSettingsSection(page, "providers"),
        );
        checker.check(
          "settings-provider-card-effect: Card detail modal closes",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        checker.check(
          "settings-provider-card-effect: prior Cards destination preserved",
          (await waitForVisible(page, '[data-shell-destination="cards"]')) &&
            (await waitForVisible(page, "[data-cards-list]")) &&
            (await waitForVisible(page, cardRowSelector)),
        );
      },
    );

    return checker.report;
  },
};
