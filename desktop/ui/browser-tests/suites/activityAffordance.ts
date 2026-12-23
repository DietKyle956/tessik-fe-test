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

const EXPECTED_RESTING_BACKGROUND = "rgb(40, 39, 38)";
const EXPECTED_HOVER_BACKGROUND = "rgb(21, 19, 19)";
const EXPECTED_BORDER_COLOR = "rgb(122, 120, 115)";

interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string; failureSummary: string }>;
}

interface IndicatorMetrics {
  present: boolean;
  ariaHidden: string | null;
  display: string;
  opacity: string;
  visibility: string;
  width: number;
  height: number;
  hasSvg: boolean;
  left: number;
  right: number;
  color: string;
}

interface ClickableRowMetrics {
  target: string;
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
  labelLeft: number;
  labelRight: number;
  labelCenter: number;
  indicator: IndicatorMetrics;
}

interface NonClickableRowMetrics {
  tagName: string;
  hasTarget: boolean;
  indicatorCount: number;
  background: string;
  cursor: string;
}

interface DayMetrics {
  dayKey: string;
  label: string;
}

interface ItemMetrics {
  timeCount: number;
  timeText: string;
  dateTime: string | null;
}

interface ActivitySnapshot {
  panelBackground: string;
  clickable: ClickableRowMetrics[];
  nonClickable: NonClickableRowMetrics[];
  days: DayMetrics[];
  items: ItemMetrics[];
  overlappingPairs: Array<[string, string]>;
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

function buildActivityEvents() {
  const todayNoon = localNoonIso(0);
  const today = Date.parse(todayNoon);
  const yesterdayNoon = localNoonIso(1);

  return {
    events: [
      {
        seq: 1,
        type: "card_created",
        actor: { kind: "host" },
        createdAt: new Date(today).toISOString(),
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
        createdAt: new Date(today + 10_000).toISOString(),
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
        createdAt: new Date(today + 20_000).toISOString(),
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
        createdAt: yesterdayNoon,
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
    const isVisible = (element: Element): boolean => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden"
      );
    };

    const stage = document.querySelector<HTMLElement>("[data-activity-stage]");
    const panelBackground =
      stage === null ? "" : window.getComputedStyle(stage).backgroundColor;

    const buttonElements = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        "button.activity-line[data-activity-line]",
      ),
    ).filter(isVisible);

    const clickable = buttonElements.map((button) => {
      const buttonStyle = window.getComputedStyle(button);
      const buttonRect = button.getBoundingClientRect();
      const label = button.querySelector<HTMLElement>(".activity-line-label");
      const labelRect =
        label === null
          ? buttonRect
          : label.getBoundingClientRect();
      const indicator = button.querySelector<HTMLElement>(
        "[data-activity-open-indicator]",
      );
      const indicatorStyle =
        indicator === null ? null : window.getComputedStyle(indicator);
      const indicatorRect =
        indicator === null ? null : indicator.getBoundingClientRect();
      return {
        target: button.getAttribute("data-activity-target") ?? "",
        background: buttonStyle.backgroundColor,
        borderWidth: buttonStyle.borderTopWidth,
        borderColor: buttonStyle.borderTopColor,
        cursor: buttonStyle.cursor,
        height: buttonRect.height,
        width: buttonRect.width,
        left: buttonRect.left,
        right: buttonRect.right,
        top: buttonRect.top,
        bottom: buttonRect.bottom,
        labelLeft: labelRect.left,
        labelRight: labelRect.right,
        labelCenter: labelRect.left + labelRect.width / 2,
        indicator: {
          present: indicator !== null,
          ariaHidden:
            indicator === null ? null : indicator.getAttribute("aria-hidden"),
          display: indicatorStyle?.display ?? "",
          opacity: indicatorStyle?.opacity ?? "",
          visibility: indicatorStyle?.visibility ?? "",
          width: indicatorRect?.width ?? 0,
          height: indicatorRect?.height ?? 0,
          hasSvg: indicator !== null && indicator.querySelector("svg") !== null,
          left: indicatorRect?.left ?? 0,
          right: indicatorRect?.right ?? 0,
          color: indicatorStyle?.color ?? "",
        },
      };
    });

    const nonClickable = Array.from(
      document.querySelectorAll<HTMLElement>("span.activity-line"),
    )
      .filter((span) => span.closest("button") === null && isVisible(span))
      .map((span) => {
        const style = window.getComputedStyle(span);
        return {
          tagName: span.tagName,
          hasTarget: span.hasAttribute("data-activity-target"),
          indicatorCount: span.querySelectorAll(
            "[data-activity-open-indicator]",
          ).length,
          background: style.backgroundColor,
          cursor: style.cursor,
        };
      });

    const days = Array.from(
      document.querySelectorAll<HTMLElement>("[data-activity-day]"),
    ).map((section) => {
      const heading = section.querySelector<HTMLElement>(
        "h2.activity-day-label",
      );
      return {
        dayKey: section.getAttribute("data-activity-day") ?? "",
        label: heading?.textContent?.trim() ?? "",
      };
    });

    const items = Array.from(
      document.querySelectorAll<HTMLElement>("li.activity-item"),
    ).map((item) => {
      const times = Array.from(
        item.querySelectorAll<HTMLTimeElement>("time.activity-time"),
      );
      return {
        timeCount: times.length,
        timeText: times[0]?.textContent?.trim() ?? "",
        dateTime: times[0]?.getAttribute("datetime") ?? null,
      };
    });

    const overlappingPairs: Array<[string, string]> = [];
    for (let i = 0; i < buttonElements.length; i += 1) {
      for (let j = i + 1; j < buttonElements.length; j += 1) {
        const a = buttonElements[i].getBoundingClientRect();
        const b = buttonElements[j].getBoundingClientRect();
        const horizontal = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (horizontal > 0.5 && vertical > 0.5) {
          overlappingPairs.push([
            buttonElements[i].getAttribute("data-activity-target") ?? "",
            buttonElements[j].getAttribute("data-activity-target") ?? "",
          ]);
        }
      }
    }

    return {
      panelBackground,
      clickable,
      nonClickable,
      days,
      items,
      overlappingPairs,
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

async function waitForTaskDetailTitle(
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

async function waitForCardTitle(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const modal = page.locator('[data-detail-modal="card"]').first();
    if ((await modal.count()) === 0 || !(await modal.isVisible())) {
      return false;
    }
    const card = modal.locator(`.card-host[data-card-id="${cardId}"]`).first();
    if ((await card.count()) === 0 || !(await card.isVisible())) {
      return false;
    }
    const heading = modal.locator("h2[data-card-title]").first();
    if ((await heading.count()) === 0 || !(await heading.isVisible())) {
      return false;
    }
    return (await heading.innerText()).includes(title);
  });
  return result === true;
}

async function closeTaskModal(page: Page): Promise<boolean> {
  const modal = page.locator('[data-detail-modal="task"]').first();
  if ((await modal.count()) === 0 || !(await modal.isVisible())) {
    return false;
  }
  const close = modal.locator("[data-detail-modal-close]").first();
  if ((await close.count()) === 0 || !(await close.isVisible())) {
    return false;
  }
  await close.click();
  const result = await waitForCondition(page, async () => {
    const stillOpen = page.locator('[data-detail-modal="task"]').first();
    if ((await stillOpen.count()) > 0 && (await stillOpen.isVisible())) {
      return false;
    }
    const inertCount = await page.evaluate(
      () => document.querySelectorAll("[inert]").length,
    );
    return inertCount === 0;
  });
  return result === true;
}

async function closeCardModal(page: Page): Promise<boolean> {
  const modal = page.locator('[data-detail-modal="card"]').first();
  if ((await modal.count()) === 0 || !(await modal.isVisible())) {
    return false;
  }
  const close = modal.locator("[data-detail-modal-close]").first();
  if ((await close.count()) === 0 || !(await close.isVisible())) {
    return false;
  }
  await close.click();
  const result = await waitForCondition(page, async () => {
    const stillOpen = page.locator('[data-detail-modal="card"]').first();
    if ((await stillOpen.count()) === 0 || !(await stillOpen.isVisible())) {
      return true;
    }
    return false;
  });
  return result === true;
}

export const activityAffordanceSuite: BrowserSuite = {
  name: "activity-affordance",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("activity-affordance");

    await withApp(
      context,
      checker,
      "activity-affordance",
      {
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
        activityEvents: buildActivityEvents(),
      },
      async ({ page }) => {
        checker.check(
          "activity: rail opens Activity stage",
          await openActivity(page),
        );
        await page.mouse.move(2, 2);

        const snapshot = await collectActivitySnapshot(page);

        checker.check(
          "activity: at least one clickable row is rendered as a button",
          snapshot.clickable.length > 0,
          `clickable=${snapshot.clickable.length}`,
        );

        const firstClickable = snapshot.clickable[0] ?? null;
        checker.check(
          "activity: resting clickable background is opaque elevated surface",
          firstClickable !== null &&
            firstClickable.background === EXPECTED_RESTING_BACKGROUND,
          `background=${firstClickable?.background ?? "missing"}`,
        );
        checker.check(
          "activity: resting clickable background differs from panel",
          firstClickable !== null &&
            firstClickable.background !== snapshot.panelBackground,
          `button=${firstClickable?.background ?? "missing"} panel=${snapshot.panelBackground}`,
        );
        checker.check(
          "activity: clickable rows use pointer cursor",
          snapshot.clickable.length > 0 &&
            snapshot.clickable.every((row) => row.cursor === "pointer"),
          `cursors=${snapshot.clickable.map((row) => row.cursor).join(",")}`,
        );
        checker.check(
          "activity: clickable rows have 1px strong border at rest",
          snapshot.clickable.length > 0 &&
            snapshot.clickable.every(
              (row) =>
                row.borderWidth === "1px" &&
                row.borderColor === EXPECTED_BORDER_COLOR,
            ),
          snapshot.clickable
            .map((row) => `${row.target}:${row.borderWidth}/${row.borderColor}`)
            .join(" | "),
        );

        const indicatorProblems: string[] = [];
        for (const row of snapshot.clickable) {
          const indicator = row.indicator;
          if (!indicator.present) {
            indicatorProblems.push(`${row.target}: missing indicator`);
            continue;
          }
          if (indicator.ariaHidden !== "true") {
            indicatorProblems.push(
              `${row.target}: aria-hidden=${String(indicator.ariaHidden)}`,
            );
          }
          if (
            indicator.display !== "flex" &&
            indicator.display !== "inline-flex"
          ) {
            indicatorProblems.push(`${row.target}: display=${indicator.display}`);
          }
          if (indicator.opacity !== "1" || indicator.visibility !== "visible") {
            indicatorProblems.push(
              `${row.target}: rest opacity=${indicator.opacity} visibility=${indicator.visibility}`,
            );
          }
          if (indicator.width < 12 || indicator.height < 12) {
            indicatorProblems.push(
              `${row.target}: size=${indicator.width}x${indicator.height}`,
            );
          }
          if (!indicator.hasSvg) {
            indicatorProblems.push(`${row.target}: missing svg`);
          }
          if (indicator.left < row.labelCenter) {
            indicatorProblems.push(
              `${row.target}: indicator left=${indicator.left} labelRight=${row.labelRight} labelCenter=${row.labelCenter}`,
            );
          }
          const indicatorCenter = (indicator.left + indicator.right) / 2;
          if (indicatorCenter <= row.left + row.width / 2) {
            indicatorProblems.push(
              `${row.target}: indicator not in trailing half center=${indicatorCenter} buttonMid=${row.left + row.width / 2}`,
            );
          }
          const gapToRight = row.right - indicator.right;
          if (gapToRight < -1 || gapToRight > 24) {
            indicatorProblems.push(
              `${row.target}: indicator right gap=${gapToRight}`,
            );
          }
        }
        checker.check(
          "activity: clickable rows expose a visible trailing open indicator at rest",
          snapshot.clickable.length > 0 && indicatorProblems.length === 0,
          indicatorProblems.join(" | "),
        );

        checker.check(
          "activity: at least one non-clickable row is seeded",
          snapshot.nonClickable.length > 0,
          `nonClickable=${snapshot.nonClickable.length}`,
        );
        const nonClickableProblems: string[] = [];
        for (const row of snapshot.nonClickable) {
          if (row.tagName !== "SPAN") {
            nonClickableProblems.push(`tag=${row.tagName}`);
          }
          if (row.hasTarget) {
            nonClickableProblems.push("has data-activity-target");
          }
          if (row.indicatorCount !== 0) {
            nonClickableProblems.push(
              `indicatorCount=${row.indicatorCount}`,
            );
          }
          if (
            row.background !== "rgba(0, 0, 0, 0)" &&
            row.background !== "transparent"
          ) {
            nonClickableProblems.push(`background=${row.background}`);
          }
          if (row.cursor !== "auto" && row.cursor !== "default") {
            nonClickableProblems.push(`cursor=${row.cursor}`);
          }
        }
        checker.check(
          "activity: non-clickable rows are plain spans without indicator affordance",
          snapshot.nonClickable.length > 0 && nonClickableProblems.length === 0,
          nonClickableProblems.join(" | "),
        );

        const distinctDays = new Set(
          snapshot.days.map((day) => day.dayKey).filter((key) => key.length > 0),
        );
        checker.check(
          "activity: day grouping has at least two distinct days",
          snapshot.days.length >= 2 && distinctDays.size >= 2,
          `sections=${snapshot.days.length} distinct=${distinctDays.size}`,
        );
        checker.check(
          "activity: every day section has a non-empty label",
          snapshot.days.length > 0 &&
            snapshot.days.every((day) => day.label.length > 0),
          snapshot.days
            .map((day) => `${day.dayKey}:${JSON.stringify(day.label)}`)
            .join(" | "),
        );
        checker.check(
          "activity: every item has one non-empty time element",
          snapshot.items.length > 0 &&
            snapshot.items.every(
              (item) =>
                item.timeCount === 1 &&
                item.timeText.length > 0 &&
                item.dateTime !== null &&
                item.dateTime.length > 0,
            ),
          snapshot.items
            .map(
              (item) =>
                `count=${item.timeCount} text=${JSON.stringify(item.timeText)} dt=${String(item.dateTime)}`,
            )
            .join(" | "),
        );

        checker.check(
          "activity: clickable target height >= 32 and width >= 24",
          snapshot.clickable.length > 0 &&
            snapshot.clickable.every(
              (row) => row.height >= 32 && row.width >= 24,
            ),
          snapshot.clickable
            .map(
              (row) =>
                `${row.target}:${Math.round(row.width)}x${Math.round(row.height)}`,
            )
            .join(" | "),
        );
        checker.check(
          "activity: clickable rows do not overlap each other",
          snapshot.overlappingPairs.length === 0,
          snapshot.overlappingPairs
            .map(([a, b]) => `${a} overlaps ${b}`)
            .join(" | "),
        );

        // Hover is enhancement only.
        const firstButton = page
          .locator("button.activity-line[data-activity-line]")
          .first();
        const restingBackground = firstClickable?.background ?? "";
        await firstButton.hover();
        const hoveredBackground = await waitForCondition(
          page,
          async () => {
            const background = await firstButton.evaluate(
              (element) => window.getComputedStyle(element).backgroundColor,
            );
            return background !== restingBackground ? background : null;
          },
          2000,
        );
        checker.check(
          "activity: hover changes clickable background",
          hoveredBackground !== null &&
            hoveredBackground !== restingBackground,
          `rest=${restingBackground} hover=${String(hoveredBackground)}`,
        );
        const hoverState = await firstButton.evaluate((element) => {
          const style = window.getComputedStyle(element);
          const indicator = element.querySelector<HTMLElement>(
            "[data-activity-open-indicator]",
          );
          const indicatorStyle =
            indicator === null ? null : window.getComputedStyle(indicator);
          const indicatorRect =
            indicator === null ? null : indicator.getBoundingClientRect();
          return {
            background: style.backgroundColor,
            borderWidth: style.borderTopWidth,
            borderColor: style.borderTopColor,
            indicatorPresent: indicator !== null,
            indicatorVisible:
              indicator !== null &&
              indicatorStyle !== null &&
              indicatorStyle.display !== "none" &&
              indicatorStyle.visibility !== "hidden" &&
              indicatorStyle.opacity !== "0" &&
              indicatorRect !== null &&
              indicatorRect.width > 0 &&
              indicatorRect.height > 0,
          };
        });
        checker.check(
          "activity: hover keeps border and indicator visible",
          hoverState.borderWidth === "1px" &&
            hoverState.borderColor === EXPECTED_BORDER_COLOR &&
            hoverState.indicatorPresent &&
            hoverState.indicatorVisible,
          `hover=${hoverState.background} border=${hoverState.borderWidth}/${hoverState.borderColor} indicator=${hoverState.indicatorPresent}/${hoverState.indicatorVisible}`,
        );
        checker.check(
          "activity: hover background matches canvas token",
          hoverState.background === EXPECTED_HOVER_BACKGROUND,
          `hover=${hoverState.background} expected=${EXPECTED_HOVER_BACKGROUND}`,
        );
        await page.mouse.move(2, 2);
        const restored = await waitForCondition(
          page,
          async () => {
            const background = await firstButton.evaluate(
              (element) => window.getComputedStyle(element).backgroundColor,
            );
            return background === restingBackground ? true : null;
          },
          2000,
        );
        checker.check(
          "activity: resting background returns after mouse leaves",
          restored === true,
          "background did not restore",
        );

        // Pointer activation opens the target Task.
        const taskTarget = `[data-activity-target="task:${SEED_IDS.taskBlocked}"]`;
        checker.check(
          "activity: task target row visible",
          await waitForVisible(page, taskTarget),
        );
        await page.locator(taskTarget).first().click();
        checker.check(
          "activity: pointer activation opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        checker.check(
          "activity: pointer activation opens selected task detail",
          await waitForTaskDetailTitle(page, SEED_TEXT.taskBlockedTitle),
          `expected task detail title ${SEED_TEXT.taskBlockedTitle}`,
        );

        checker.check(
          "activity: task modal closes before resetting project focus",
          await closeTaskModal(page),
        );
        checker.check(
          "activity: project focus resets to All Projects",
          await selectProjectFocus(page, ""),
        );
        checker.check(
          "activity: rail returns to Activity after task activation",
          await openActivity(page),
        );
        checker.check(
          "activity: task modal stays closed after returning to Activity",
          (await page.locator('[data-detail-modal="task"]').count()) === 0,
        );

        // Keyboard activation opens the target Card.
        const cardTarget = `[data-activity-target="card:${SEED_IDS.cardDecision}"]`;
        checker.check(
          "activity: card target row visible after returning",
          await waitForVisible(page, cardTarget),
        );
        await page.locator(cardTarget).first().focus();
        await page.keyboard.press("Enter");
        checker.check(
          "activity: keyboard activation opens Cards view",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "activity: keyboard activation shows decision card title",
          await waitForCardTitle(
            page,
            SEED_IDS.cardDecision,
            SEED_TEXT.cardDecisionTitle,
          ),
          `expected card title ${SEED_TEXT.cardDecisionTitle}`,
        );
        checker.check(
          "activity: card modal closes before returning to Activity",
          await closeCardModal(page),
        );

        checker.check(
          "activity: rail returns to Activity for axe scan",
          await openActivity(page),
        );
        const axeReady = await installAxe(context, page, checker);
        if (axeReady) {
          await runAxeScan(context, page, checker, "Activity");
        }
      },
    );

    return checker.report;
  },
};
