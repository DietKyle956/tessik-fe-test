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

const EXPLANATION_ID = "task-settle-gate-reasons";
const EXPLANATION_HEADING = "Settle is unavailable until these are resolved:";
const TASK_MODAL = '[data-detail-modal="task"]';
const BLOCKER_REASON = "Waiting on CORE-7 Ship verification gates";
const HOLD_REASON = "On hold";
const ACTIVE_DRONE_REASON = "A Drone is active.";

const TASK_CREATED_AT = "2026-12-16T16:50:00.000Z";

const BLOCKER_READY_TASK_ID = "0190d8f0-0000-7000-8000-000000000031";
const BLOCKER_GATED_TASK_ID = "0190d8f0-0000-7000-8000-000000000032";
const HELD_ONLY_TASK_ID = "0190d8f0-0000-7000-8000-000000000033";
const DRONE_ONLY_TASK_ID = "0190d8f0-0000-7000-8000-000000000034";
const DRONE_RECOVERY_ID = "0190d8f0-0000-7000-8000-000000000035";

interface TaskFixtureLink {
  id: string;
  kind: "blocks";
  subjectTaskId: string;
  objectTaskId: string;
}

interface TaskFixtureOverrides {
  id?: string;
  key?: string;
  title?: string;
  status?: string;
  outcome?: string | null;
  settledAt?: string | null;
  links?: readonly TaskFixtureLink[];
  held?: boolean;
}

function buildTaskFixture(overrides: TaskFixtureOverrides = {}) {
  return {
    id: overrides.id ?? SEED_IDS.taskBlocked,
    projectId: SEED_IDS.projectHarbor,
    key: overrides.key ?? SEED_TEXT.taskBlockedKey,
    title: overrides.title ?? SEED_TEXT.taskBlockedTitle,
    description: "",
    status: overrides.status ?? "open",
    outcome: overrides.outcome ?? null,
    summary: null,
    parentId: null,
    repoId: null,
    repoName: null,
    links: overrides.links !== undefined ? [...overrides.links] : [],
    held: overrides.held ?? false,
    curvedLinked: false,
    curvedStatus: null,
    createdAt: TASK_CREATED_AT,
    updatedAt: TASK_CREATED_AT,
    settledAt: overrides.settledAt ?? null,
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

async function openTasks(page: Page): Promise<boolean> {
  await page.locator('button[data-shell-destination="tasks"]').first().click();
  return await waitForShellView(page, "tasks");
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
    return await page.evaluate((expectedTitle: string) => {
      const modal = document.querySelector('[data-detail-modal="task"]');
      if (!(modal instanceof HTMLElement)) {
        return false;
      }
      const style = window.getComputedStyle(modal);
      const bounds = modal.getBoundingClientRect();
      const visible =
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        bounds.width > 0 &&
        bounds.height > 0;
      if (!visible) {
        return false;
      }
      if (modal.getAttribute("role") !== "dialog") {
        return false;
      }
      if (modal.getAttribute("aria-modal") !== "true") {
        return false;
      }
      const labelledBy = modal.getAttribute("aria-labelledby");
      if (labelledBy === null) {
        return false;
      }
      const heading = document.getElementById(labelledBy);
      if (!(heading instanceof HTMLElement)) {
        return false;
      }
      const detail = modal.querySelector("[data-task-detail]");
      if (!(detail instanceof HTMLElement)) {
        return false;
      }
      return (
        heading.tagName === "H2" &&
        (heading.textContent ?? "").includes(expectedTitle) &&
        (detail.innerText ?? "").includes(expectedTitle)
      );
    }, title);
  }, 8000);
  return result === true;
}

async function closeTaskModal(page: Page): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if ((await page.locator(TASK_MODAL).count()) === 0) {
      return true;
    }
    await page.keyboard.press("Escape");
    const closed = await waitForCondition(
      page,
      async () => (await page.locator(TASK_MODAL).count()) === 0,
      1500,
    );
    if (closed === true) {
      return true;
    }
  }
  return (await page.locator(TASK_MODAL).count()) === 0;
}

async function selectFilterTask(
  page: Page,
  filter: string,
  taskId: string,
  title: string,
): Promise<{
  filterPressed: boolean;
  rowVisible: boolean;
  rowSelected: boolean;
  detailVisible: boolean;
}> {
  await closeTaskModal(page);
  await page.locator(`[data-task-filter="${filter}"]`).first().click();
  const filterPressed = await waitForFilterPressed(page, filter);
  const rowVisible = await waitForVisible(
    page,
    `button[data-task-id="${taskId}"]`,
  );
  await page.locator(`button[data-task-id="${taskId}"]`).first().click();
  const rowSelected = await waitForRowSelected(page, taskId);
  const detailVisible = await waitForDetailTitle(page, title);
  return { filterPressed, rowVisible, rowSelected, detailVisible };
}

interface SettleButtonState {
  exists: boolean;
  visible: boolean;
  disabled: boolean;
  describedBy: string | null;
}

interface SettleButtonsState {
  done: SettleButtonState;
  dropped: SettleButtonState;
}

async function settleButtonState(
  page: Page,
  selector: string,
): Promise<SettleButtonState> {
  const locator = page.locator(`${TASK_MODAL} ${selector}`).first();
  const exists = (await locator.count()) > 0;
  if (!exists) {
    return { exists, visible: false, disabled: false, describedBy: null };
  }
  const visible = await locator.isVisible();
  const disabled = await locator.isDisabled();
  const describedBy = await locator.getAttribute("aria-describedby");
  return { exists, visible, disabled, describedBy };
}

async function waitForSettleButtonsDisabled(
  page: Page,
): Promise<SettleButtonsState> {
  const result = await waitForCondition<SettleButtonsState>(page, async () => {
    const done = await settleButtonState(page, "[data-task-settle-done]");
    const dropped = await settleButtonState(page, "[data-task-settle-dropped]");
    if (
      !done.exists ||
      !dropped.exists ||
      !done.disabled ||
      !dropped.disabled
    ) {
      return false;
    }
    return { done, dropped };
  });
  return (
    result ?? {
      done: await settleButtonState(page, "[data-task-settle-done]"),
      dropped: await settleButtonState(page, "[data-task-settle-dropped]"),
    }
  );
}

async function waitForSettleButtonsEnabled(
  page: Page,
): Promise<SettleButtonsState> {
  const result = await waitForCondition<SettleButtonsState>(page, async () => {
    const done = await settleButtonState(page, "[data-task-settle-done]");
    const dropped = await settleButtonState(page, "[data-task-settle-dropped]");
    if (
      !done.exists ||
      !dropped.exists ||
      done.disabled ||
      dropped.disabled
    ) {
      return false;
    }
    return { done, dropped };
  });
  return (
    result ?? {
      done: await settleButtonState(page, "[data-task-settle-done]"),
      dropped: await settleButtonState(page, "[data-task-settle-dropped]"),
    }
  );
}

function checkHandleErrors(
  handle: AppPageHandle,
  checker: Checker,
  label: string,
): void {
  checker.check(
    `${label}: no page errors`,
    handle.pageErrors.length === 0,
    handle.pageErrors.slice(0, 5).join(" | "),
  );
  checker.check(
    `${label}: no console errors`,
    handle.consoleErrors.length === 0,
    handle.consoleErrors.slice(0, 5).join(" | "),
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
    checkHandleErrors(handle, checker, label);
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

function referencesExplanation(describedBy: string | null): boolean {
  if (describedBy === null) {
    return false;
  }
  return describedBy
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .includes(EXPLANATION_ID);
}

async function reasonText(
  page: Page,
  kind: string,
): Promise<string | null> {
  const locator = page
    .locator(`${TASK_MODAL} [data-task-settle-reason="${kind}"]`)
    .first();
  if ((await locator.count()) === 0) {
    return null;
  }
  return (await locator.innerText()).trim();
}

async function settleReasonKinds(page: Page): Promise<string[]> {
  return await page
    .locator(`${TASK_MODAL} [data-task-settle-reason]`)
    .evaluateAll((elements) =>
      elements.map(
        (element) => element.getAttribute("data-task-settle-reason") ?? "",
      ),
    );
}

async function waitForSettleReasonKinds(
  page: Page,
  expected: readonly string[],
): Promise<string[] | null> {
  const result = await waitForCondition(page, async () => {
    const actual = await settleReasonKinds(page);
    if (actual.length !== expected.length) {
      return false;
    }
    for (let index = 0; index < expected.length; index += 1) {
      if (actual[index] !== expected[index]) {
        return false;
      }
    }
    return actual;
  });
  return result ?? null;
}

async function checkIsolatedGate(
  page: Page,
  checker: Checker,
  label: string,
  taskId: string,
  title: string,
  expectedReasonKind: string,
): Promise<void> {
  const selection = await selectFilterTask(page, "blocked", taskId, title);
  checker.check(`${label}: blocked filter active`, selection.filterPressed);
  checker.check(
    `${label}: task row visible in blocked filter`,
    selection.rowVisible,
  );
  checker.check(`${label}: task selected`, selection.rowSelected);
  checker.check(`${label}: task detail visible`, selection.detailVisible);

  const buttons = await waitForSettleButtonsDisabled(page);
  checker.check(
    `${label}: settle done button disabled`,
    buttons.done.exists && buttons.done.disabled,
    `exists=${buttons.done.exists} disabled=${buttons.done.disabled}`,
  );
  checker.check(
    `${label}: settle dropped button disabled`,
    buttons.dropped.exists && buttons.dropped.disabled,
    `exists=${buttons.dropped.exists} disabled=${buttons.dropped.disabled}`,
  );
  checker.check(
    `${label}: settle done aria-describedby references explanation`,
    referencesExplanation(buttons.done.describedBy),
    `aria-describedby=${JSON.stringify(buttons.done.describedBy)}`,
  );
  checker.check(
    `${label}: settle dropped aria-describedby references explanation`,
    referencesExplanation(buttons.dropped.describedBy),
    `aria-describedby=${JSON.stringify(buttons.dropped.describedBy)}`,
  );
  checker.check(
    `${label}: explanation element exists inside Task modal`,
    await page.evaluate(
      (id) =>
        document
          .getElementById(id)
          ?.closest('[data-detail-modal="task"]') !== null,
      EXPLANATION_ID,
    ),
  );
  checker.check(
    `${label}: explanation visible inside Task modal`,
    await waitForVisible(
      page,
      `${TASK_MODAL} #${EXPLANATION_ID}[data-task-settle-explanation][data-task-settle-gate="blocked"]`,
    ),
  );
  const kinds = await waitForSettleReasonKinds(page, [expectedReasonKind]);
  checker.check(
    `${label}: rendered reasons are exactly ${expectedReasonKind}`,
    kinds !== null,
    `kinds=${JSON.stringify(await settleReasonKinds(page))}`,
  );
}

export const settleGateSuite: BrowserSuite = {
  name: "settle-gate",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("settle-gate");

    // 1. Default seeded app: blocked task gates settle actions and explains why.
    await withApp(
      context,
      checker,
      "blocked-gate",
      {},
      async ({ page }) => {
        checker.check(
          "blocked-gate: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "blocked-gate: rail opens Tasks",
          await openTasks(page),
        );
        const selection = await selectFilterTask(
          page,
          "blocked",
          SEED_IDS.taskBlocked,
          SEED_TEXT.taskBlockedTitle,
        );
        checker.check(
          "blocked-gate: blocked filter active",
          selection.filterPressed,
        );
        checker.check(
          "blocked-gate: taskBlocked row visible in blocked filter",
          selection.rowVisible,
        );
        checker.check("blocked-gate: taskBlocked selected", selection.rowSelected);
        checker.check(
          "blocked-gate: taskBlocked detail visible",
          selection.detailVisible,
        );

        const buttons = await waitForSettleButtonsDisabled(page);
        checker.check(
          "blocked-gate: settle done button exists",
          buttons.done.exists,
          "data-task-settle-done missing",
        );
        checker.check(
          "blocked-gate: settle done button visible",
          buttons.done.visible,
          "data-task-settle-done hidden",
        );
        checker.check(
          "blocked-gate: settle done button disabled",
          buttons.done.disabled,
          "data-task-settle-done enabled",
        );
        checker.check(
          "blocked-gate: settle dropped button exists",
          buttons.dropped.exists,
          "data-task-settle-dropped missing",
        );
        checker.check(
          "blocked-gate: settle dropped button visible",
          buttons.dropped.visible,
          "data-task-settle-dropped hidden",
        );
        checker.check(
          "blocked-gate: settle dropped button disabled",
          buttons.dropped.disabled,
          "data-task-settle-dropped enabled",
        );
        checker.check(
          "blocked-gate: settle done aria-describedby references explanation",
          referencesExplanation(buttons.done.describedBy),
          `aria-describedby=${JSON.stringify(buttons.done.describedBy)}`,
        );
        checker.check(
          "blocked-gate: settle dropped aria-describedby references explanation",
          referencesExplanation(buttons.dropped.describedBy),
          `aria-describedby=${JSON.stringify(buttons.dropped.describedBy)}`,
        );
        checker.check(
          "blocked-gate: explanation target element exists inside Task modal",
          await page.evaluate(
            (id) =>
              document
                .getElementById(id)
                ?.closest('[data-detail-modal="task"]') !== null,
            EXPLANATION_ID,
          ),
        );

        const explanationSelector =
          `${TASK_MODAL} #${EXPLANATION_ID}[data-task-settle-explanation][data-task-settle-gate="blocked"]`;
        checker.check(
          "blocked-gate: explanation visible before pointer move",
          await waitForVisible(page, explanationSelector),
        );
        checker.check(
          "blocked-gate: explanation marked blocked",
          (await page.locator(explanationSelector).count()) === 1,
          "expected exactly one blocked explanation element",
        );

        await page.mouse.move(2, 2);
        await page.waitForTimeout(150);
        checker.check(
          "blocked-gate: explanation remains visible after pointer move away",
          await isVisible(page, explanationSelector),
        );

        const explanationText = (
          await page.locator(explanationSelector).first().innerText()
        ).trim();
        checker.check(
          "blocked-gate: explanation shows heading copy",
          explanationText.includes(EXPLANATION_HEADING),
          `text=${JSON.stringify(explanationText)}`,
        );

        const blockerReason = await reasonText(page, "blocker");
        checker.check(
          "blocked-gate: blocker reason rendered",
          blockerReason !== null,
          "data-task-settle-reason=blocker missing",
        );
        checker.check(
          "blocked-gate: blocker reason shows waiting-on copy",
          blockerReason !== null && blockerReason.includes(BLOCKER_REASON),
          `reason=${JSON.stringify(blockerReason)}`,
        );
        const holdReason = await reasonText(page, "hold");
        checker.check(
          "blocked-gate: hold reason rendered",
          holdReason !== null,
          "data-task-settle-reason=hold missing",
        );
        checker.check(
          "blocked-gate: hold reason shows hold copy",
          holdReason !== null && holdReason.includes(HOLD_REASON),
          `reason=${JSON.stringify(holdReason)}`,
        );
        const activeDroneReason = await reasonText(page, "activeDrone");
        checker.check(
          "blocked-gate: activeDrone reason rendered",
          activeDroneReason !== null,
          "data-task-settle-reason=activeDrone missing",
        );
        checker.check(
          "blocked-gate: activeDrone reason shows active-drone copy",
          activeDroneReason !== null &&
            activeDroneReason.includes(ACTIVE_DRONE_REASON),
          `reason=${JSON.stringify(activeDroneReason)}`,
        );
      },
    );

    // 2. Ready task with no gate reasons keeps settle actions enabled and unexplained.
    await withApp(
      context,
      checker,
      "ready-ungated",
      {
        hubTasks: [buildTaskFixture()],
        hubDrones: [],
      },
      async ({ page }) => {
        checker.check(
          "ready-ungated: rail opens Tasks",
          await openTasks(page),
        );
        const selection = await selectFilterTask(
          page,
          "ready",
          SEED_IDS.taskBlocked,
          SEED_TEXT.taskBlockedTitle,
        );
        checker.check("ready-ungated: ready filter active", selection.filterPressed);
        checker.check(
          "ready-ungated: taskBlocked row visible in ready filter",
          selection.rowVisible,
        );
        checker.check("ready-ungated: taskBlocked selected", selection.rowSelected);
        checker.check(
          "ready-ungated: taskBlocked detail visible",
          selection.detailVisible,
        );

        const buttons = await waitForSettleButtonsEnabled(page);
        checker.check(
          "ready-ungated: settle done button exists",
          buttons.done.exists,
          "data-task-settle-done missing",
        );
        checker.check(
          "ready-ungated: settle done button enabled",
          buttons.done.exists && !buttons.done.disabled,
          "data-task-settle-done disabled",
        );
        checker.check(
          "ready-ungated: settle dropped button exists",
          buttons.dropped.exists,
          "data-task-settle-dropped missing",
        );
        checker.check(
          "ready-ungated: settle dropped button enabled",
          buttons.dropped.exists && !buttons.dropped.disabled,
          "data-task-settle-dropped disabled",
        );
        checker.check(
          "ready-ungated: settle done button has no aria-describedby",
          buttons.done.describedBy === null,
          `aria-describedby=${JSON.stringify(buttons.done.describedBy)}`,
        );
        checker.check(
          "ready-ungated: settle dropped button has no aria-describedby",
          buttons.dropped.describedBy === null,
          `aria-describedby=${JSON.stringify(buttons.dropped.describedBy)}`,
        );
        checker.check(
          "ready-ungated: no settle explanation element",
          await waitForAbsent(
            page,
            `${TASK_MODAL} [data-task-settle-explanation]`,
          ),
          "data-task-settle-explanation still present",
        );
      },
    );

    // 3. Isolated gate causes classify in the blocked filter with exactly one reason each.
    await withApp(
      context,
      checker,
      "isolated-gates",
      {
        hubTasks: [
          buildTaskFixture({
            id: BLOCKER_READY_TASK_ID,
            key: "HARBOR-10",
            title: "Ready blocker task",
          }),
          buildTaskFixture({
            id: BLOCKER_GATED_TASK_ID,
            key: "HARBOR-11",
            title: "Blocker gated task",
            links: [
              {
                id: `blocks:${BLOCKER_READY_TASK_ID}:${BLOCKER_GATED_TASK_ID}`,
                kind: "blocks",
                subjectTaskId: BLOCKER_READY_TASK_ID,
                objectTaskId: BLOCKER_GATED_TASK_ID,
              },
            ],
          }),
          buildTaskFixture({
            id: HELD_ONLY_TASK_ID,
            key: "HARBOR-12",
            title: "Held only task",
            held: true,
          }),
          buildTaskFixture({
            id: DRONE_ONLY_TASK_ID,
            key: "HARBOR-13",
            title: "Drone only task",
          }),
        ],
        hubDrones: [
          {
            id: DRONE_RECOVERY_ID,
            taskId: DRONE_ONLY_TASK_ID,
            status: "running",
            modelRole: "builder",
            report: null,
            evidence: null,
            createdAt: TASK_CREATED_AT,
            updatedAt: TASK_CREATED_AT,
          },
        ],
      },
      async ({ page }) => {
        checker.check(
          "isolated-gates: rail opens Tasks",
          await openTasks(page),
        );
        await checkIsolatedGate(
          page,
          checker,
          "isolated-blocker",
          BLOCKER_GATED_TASK_ID,
          "Blocker gated task",
          "blocker",
        );
        await checkIsolatedGate(
          page,
          checker,
          "isolated-hold",
          HELD_ONLY_TASK_ID,
          "Held only task",
          "hold",
        );
        await checkIsolatedGate(
          page,
          checker,
          "isolated-active-drone",
          DRONE_ONLY_TASK_ID,
          "Drone only task",
          "activeDrone",
        );
      },
    );

    // 4. Cancelling the active drone restores settle readiness and removes the explanation.
    await withApp(
      context,
      checker,
      "drone-readiness-recovery",
      {
        hubTasks: [
          buildTaskFixture({
            id: DRONE_ONLY_TASK_ID,
            key: "HARBOR-13",
            title: "Drone only task",
          }),
        ],
        hubDrones: [
          {
            id: DRONE_RECOVERY_ID,
            taskId: DRONE_ONLY_TASK_ID,
            status: "running",
            modelRole: "builder",
            report: null,
            evidence: null,
            createdAt: TASK_CREATED_AT,
            updatedAt: TASK_CREATED_AT,
          },
        ],
      },
      async ({ page }) => {
        checker.check(
          "drone-recovery: rail opens Tasks",
          await openTasks(page),
        );
        await checkIsolatedGate(
          page,
          checker,
          "drone-recovery-gated",
          DRONE_ONLY_TASK_ID,
          "Drone only task",
          "activeDrone",
        );

        await page
          .locator(`${TASK_MODAL} [data-task-cancel-drone]`)
          .first()
          .click();
        checker.check(
          "drone-recovery: cancel confirmation visible",
          await waitForVisible(
            page,
            `${TASK_MODAL} [data-task-cancel-drone-confirm]`,
          ),
        );
        await page
          .locator(`${TASK_MODAL} [data-task-cancel-drone-confirm]`)
          .first()
          .click();

        const readySelection = await selectFilterTask(
          page,
          "ready",
          DRONE_ONLY_TASK_ID,
          "Drone only task",
        );
        checker.check(
          "drone-recovery: ready filter active after cancel",
          readySelection.filterPressed,
        );
        checker.check(
          "drone-recovery: task row visible in ready filter after cancel",
          readySelection.rowVisible,
        );
        checker.check(
          "drone-recovery: task selected in ready filter after cancel",
          readySelection.rowSelected,
        );
        checker.check(
          "drone-recovery: task detail visible after cancel",
          readySelection.detailVisible,
        );

        const recovered = await waitForCondition<SettleButtonsState>(
          page,
          async () => {
            const explanationCount = await page
              .locator(`${TASK_MODAL} [data-task-settle-explanation]`)
              .count();
            if (explanationCount !== 0) {
              return false;
            }
            const reasons = await settleReasonKinds(page);
            if (reasons.length !== 0) {
              return false;
            }
            const done = await settleButtonState(
              page,
              "[data-task-settle-done]",
            );
            const dropped = await settleButtonState(
              page,
              "[data-task-settle-dropped]",
            );
            if (
              !done.exists ||
              !dropped.exists ||
              done.disabled ||
              dropped.disabled ||
              done.describedBy !== null ||
              dropped.describedBy !== null
            ) {
              return false;
            }
            return { done, dropped };
          },
        );
        checker.check(
          "drone-recovery: explanation absent after cancel",
          recovered !== null,
          "settle explanation or activeDrone reason still present",
        );
        checker.check(
          "drone-recovery: settle done enabled without aria-describedby",
          recovered !== null &&
            recovered.done.exists &&
            !recovered.done.disabled &&
            recovered.done.describedBy === null,
        );
        checker.check(
          "drone-recovery: settle dropped enabled without aria-describedby",
          recovered !== null &&
            recovered.dropped.exists &&
            !recovered.dropped.disabled &&
            recovered.dropped.describedBy === null,
        );
        checker.check(
          "drone-recovery: activeDrone reason gone",
          (await reasonText(page, "activeDrone")) === null,
          "data-task-settle-reason=activeDrone still present",
        );
      },
    );

    // 5. Terminal task renders no task actions or settle buttons.
    await withApp(
      context,
      checker,
      "terminal-no-actions",
      {
        hubTasks: [
          buildTaskFixture({
            status: "done",
            outcome: "done",
            settledAt: TASK_CREATED_AT,
          }),
        ],
        hubDrones: [],
      },
      async ({ page }) => {
        checker.check(
          "terminal-no-actions: rail opens Tasks",
          await openTasks(page),
        );
        const selection = await selectFilterTask(
          page,
          "closed",
          SEED_IDS.taskBlocked,
          SEED_TEXT.taskBlockedTitle,
        );
        checker.check(
          "terminal-no-actions: closed filter active",
          selection.filterPressed,
        );
        checker.check(
          "terminal-no-actions: taskBlocked row visible in closed filter",
          selection.rowVisible,
        );
        checker.check(
          "terminal-no-actions: taskBlocked selected",
          selection.rowSelected,
        );
        checker.check(
          "terminal-no-actions: taskBlocked detail visible",
          selection.detailVisible,
        );
        checker.check(
          "terminal-no-actions: task actions absent",
          await waitForAbsent(page, `${TASK_MODAL} [data-task-actions]`),
          "[data-task-actions] present",
        );
        checker.check(
          "terminal-no-actions: settle done button absent",
          (await page
            .locator(`${TASK_MODAL} [data-task-settle-done]`)
            .count()) === 0,
        );
        checker.check(
          "terminal-no-actions: settle dropped button absent",
          (await page
            .locator(`${TASK_MODAL} [data-task-settle-dropped]`)
            .count()) === 0,
        );
      },
    );

    return checker.report;
  },
};
