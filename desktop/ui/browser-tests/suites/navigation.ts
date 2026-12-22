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

const SELECT_HINT_TEXT = "Select a Task to see its details.";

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

async function waitForDetailTitle(
  page: Page,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const detail = page.locator("[data-task-detail]").first();
    if ((await detail.count()) === 0 || !(await detail.isVisible())) {
      return false;
    }
    return (await detail.innerText()).includes(title);
  });
  return result === true;
}

async function hasHiddenDetail(page: Page): Promise<boolean> {
  return await page.evaluate(() => {
    const details = Array.from(
      document.querySelectorAll<HTMLElement>("[data-task-detail]"),
    );
    return details.some((detail) => {
      const style = window.getComputedStyle(detail);
      const rect = detail.getBoundingClientRect();
      return (
        detail.hidden ||
        style.display === "none" ||
        style.visibility === "hidden" ||
        rect.width === 0 ||
        rect.height === 0
      );
    });
  });
}

async function waitForCardTitle(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const card = page.locator(`[data-card-id="${cardId}"]`).first();
    if ((await card.count()) === 0 || !(await card.isVisible())) {
      return false;
    }
    const heading = card.locator("[data-card-title]").first();
    if ((await heading.count()) === 0) {
      return false;
    }
    return (await heading.innerText()).includes(title);
  });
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
        const taskChip = `[data-scope-task="${SEED_IDS.taskBuild}"]`;
        checker.check(
          "conflict-resolution: decision card task chip visible",
          await waitForVisible(page, taskChip),
        );
        checker.check(
          "conflict-resolution: header focus set to HARBOR",
          await selectProjectFocus(page, SEED_IDS.projectHarbor),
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
          await isVisible(page, "[data-task-detail]"),
        );
        checker.check(
          "conflict-resolution: no hidden task detail",
          !(await hasHiddenDetail(page)),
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
        await page.locator('[data-task-filter="active"]').first().click();
        checker.check(
          "filter-hiding: hiding filter removes task detail",
          await waitForAbsent(page, "[data-task-detail]"),
        );
        checker.check(
          "filter-hiding: select hint visible",
          await waitForVisible(page, "[data-task-select-hint]"),
        );
        const hintText = (
          await page.locator("[data-task-select-hint]").first().innerText()
        ).trim();
        checker.check(
          "filter-hiding: select hint shows hint text",
          hintText.includes(SELECT_HINT_TEXT),
          `text=${JSON.stringify(hintText)}`,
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
          "filter-hiding: no hidden task detail",
          !(await hasHiddenDetail(page)),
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
          "filter-hiding: select hint still visible",
          await isVisible(page, "[data-task-select-hint]"),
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
          "focus-change: taskBuild detail visible",
          await waitForDetailTitle(page, SEED_TEXT.taskBuildTitle),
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
          "focus-change: select hint visible",
          await waitForVisible(page, "[data-task-select-hint]"),
        );
        const focusHintText = (
          await page.locator("[data-task-select-hint]").first().innerText()
        ).trim();
        checker.check(
          "focus-change: select hint shows hint text",
          focusHintText.includes(SELECT_HINT_TEXT),
          `text=${JSON.stringify(focusHintText)}`,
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
          "focus-change: no hidden task detail",
          !(await hasHiddenDetail(page)),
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
        const projectChip = `[data-project-chip][data-scope-project="${SEED_IDS.projectCore}"]`;
        checker.check(
          "project-chip: Core chip visible on default card",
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
          "project-chip: decision card title still renders",
          await waitForCardTitle(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
        );
        const nextVisible = await waitForVisible(page, "[data-pager-next]");
        const nextEnabled =
          nextVisible &&
          !(await page.locator("[data-pager-next]").first().isDisabled());
        checker.check(
          "project-chip: pager exposes second default card",
          nextEnabled,
        );
        if (nextEnabled) {
          await page.locator("[data-pager-next]").first().click();
          checker.check(
            "project-chip: note card title still renders",
            await waitForCardTitle(
              page,
              SEED_IDS.cardNote,
              SEED_TEXT.cardNoteTitle,
            ),
          );
        } else {
          checker.check(
            "project-chip: note card title still renders",
            false,
            "pager next was unavailable",
          );
        }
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
        const droneChip = `[data-scope-drone="${SEED_IDS.droneRunning}"]`;
        checker.check(
          "drone-chip: drone chip visible",
          await waitForVisible(page, droneChip),
        );
        checker.check(
          "drone-chip: header focus set to CORE",
          await selectProjectFocus(page, SEED_IDS.projectCore),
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

    // 6. Activity task and card targets open the matching destination.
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
        const taskTarget = `[data-activity-target="task:${SEED_IDS.taskBlocked}"]`;
        checker.check(
          "activity-targets: task target visible",
          await waitForVisible(page, taskTarget),
        );
        await page.locator(taskTarget).first().click();
        checker.check(
          "activity-targets: task target opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        const focusHarbor = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
        );
        checker.check(
          "activity-targets: task target focuses HARBOR",
          focusHarbor === true,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          "activity-targets: blocked filter active",
          await waitForFilterPressed(page, "blocked"),
        );
        checker.check(
          "activity-targets: taskBlocked row selected",
          await waitForRowSelected(page, SEED_IDS.taskBlocked),
        );
        checker.check(
          "activity-targets: taskBlocked detail visible",
          await waitForDetailTitle(page, SEED_TEXT.taskBlockedTitle),
        );
        checker.check(
          "activity-targets: focus reset to All Projects",
          await selectProjectFocus(page, ""),
        );
        await page
          .locator('button[data-shell-destination="activity"]')
          .first()
          .click();
        checker.check(
          "activity-targets: rail returns to Activity",
          await waitForShellView(page, "activity"),
        );
        const cardTarget = `[data-activity-target="card:${SEED_IDS.cardDecision}"]`;
        checker.check(
          "activity-targets: card target visible",
          await waitForVisible(page, cardTarget),
        );
        await page.locator(cardTarget).first().click();
        checker.check(
          "activity-targets: card target opens Cards view",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "activity-targets: decision card renders with title",
          await waitForCardTitle(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
        );
      },
    );

    return checker.report;
  },
};
