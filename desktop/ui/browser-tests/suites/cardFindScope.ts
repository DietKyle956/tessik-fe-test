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
const VIEWPORT = { width: 1440, height: 900 };

const DECISION_ID = SEED_IDS.cardDecision;
const NOTE_ID = SEED_IDS.cardNote;
const DECISION_TITLE = SEED_TEXT.cardDecisionTitle;
const CARD_ROWS = [DECISION_ID, NOTE_ID] as const;
const CARD_MODAL = '[data-detail-modal="card"]';

interface RowSnapshot {
  id: string;
}

interface CurrentMarkSnapshot {
  count: number;
  rowId: string | null;
  isRow: boolean;
  inList: boolean;
  visible: boolean;
}

interface StageFindChromeSnapshot {
  marks: number;
  pagers: number;
}

interface ModalFindChromeSnapshot {
  marks: number;
  findControls: number;
  pagers: number;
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

async function waitForShellView(page: Page, view: string): Promise<boolean> {
  return await waitForVisible(page, `[data-shell-view="${view}"]`);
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

async function readFindCount(page: Page): Promise<string> {
  const element = page.locator("[data-find-count]").first();
  if ((await element.count()) === 0) {
    return "";
  }
  return (await element.innerText()).trim();
}

async function fillFind(page: Page, query: string): Promise<void> {
  await page.locator("[data-card-find-input]").first().fill(query);
}

async function checkFindCount(
  checker: Checker,
  page: Page,
  label: string,
  expected: string,
): Promise<void> {
  const settled = await waitForText(page, "[data-find-count]", expected);
  const actual = await readFindCount(page);
  checker.check(
    `${label}: find count is ${expected}`,
    settled && actual === expected,
    `count=${JSON.stringify(actual)}`,
  );
}

async function readRows(page: Page): Promise<RowSnapshot[]> {
  return await page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        "[data-cards-list] [data-card-row]",
      ),
    ).map((row) => ({
      id: row.getAttribute("data-card-id") ?? "",
    })),
  );
}

async function rowsMatch(
  page: Page,
  expectedIds: readonly string[],
): Promise<boolean> {
  const rows = await readRows(page);
  if (rows.length !== expectedIds.length) {
    return false;
  }
  return rows.every((row, index) => row.id === expectedIds[index]);
}

async function waitForRows(
  page: Page,
  expectedIds: readonly string[],
): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    rowsMatch(page, expectedIds),
  );
  return result === true;
}

async function checkRows(
  checker: Checker,
  page: Page,
  label: string,
  expectedIds: readonly string[],
): Promise<void> {
  const settled = await waitForRows(page, expectedIds);
  const rows = await readRows(page);
  const actualIds = rows.map((row) => row.id);
  checker.check(
    `${label}: rail rows are ${
      expectedIds.length === 0 ? "none" : expectedIds.join(", ")
    }`,
    settled && actualIds.join(",") === expectedIds.join(","),
    `rows=${JSON.stringify(actualIds)}`,
  );
}

async function readCurrentMark(page: Page): Promise<CurrentMarkSnapshot> {
  const locator = page.locator("[data-find-current]");
  const count = await locator.count();
  if (count === 0) {
    return { count, rowId: null, isRow: false, inList: false, visible: false };
  }
  const mark = locator.first();
  return {
    count,
    rowId: await mark.getAttribute("data-card-id"),
    isRow: await mark.evaluate((element) =>
      element.matches("button[data-card-row]"),
    ),
    inList: await mark.evaluate(
      (element) => element.closest("[data-cards-list]") !== null,
    ),
    visible: await mark.isVisible(),
  };
}

function describeCurrentMark(snapshot: CurrentMarkSnapshot): string {
  return [
    `count=${snapshot.count}`,
    `row=${snapshot.rowId ?? "none"}`,
    `isRow=${snapshot.isRow}`,
    `inList=${snapshot.inList}`,
    `visible=${snapshot.visible}`,
  ].join(" ");
}

async function waitForCurrentMark(
  page: Page,
  expectedId: string | null,
): Promise<CurrentMarkSnapshot | null> {
  const result = await waitForCondition(page, async () => {
    const snapshot = await readCurrentMark(page);
    if (expectedId === null) {
      return snapshot.count === 0 ? snapshot : null;
    }
    if (
      snapshot.count !== 1 ||
      snapshot.rowId !== expectedId ||
      !snapshot.isRow ||
      !snapshot.inList ||
      !snapshot.visible
    ) {
      return null;
    }
    return snapshot;
  });
  return result;
}

async function checkCurrentMark(
  checker: Checker,
  page: Page,
  label: string,
  expectedId: string | null,
): Promise<void> {
  const settled = await waitForCurrentMark(page, expectedId);
  const actual = await readCurrentMark(page);
  checker.check(
    `${label}: current find mark is ${expectedId ?? "none"}`,
    settled !== null,
    describeCurrentMark(actual),
  );
}

async function resetFindQuery(page: Page): Promise<void> {
  await fillFind(page, "");
  await waitForCondition(page, async () => {
    if ((await readFindCount(page)) !== "0 of 0") {
      return false;
    }
    if (!(await rowsMatch(page, CARD_ROWS))) {
      return false;
    }
    return (await page.locator("[data-find-current]").count()) === 0;
  });
}

async function checkFilterQuery(
  checker: Checker,
  page: Page,
  label: string,
  query: string,
  expectedIds: readonly string[],
): Promise<void> {
  await resetFindQuery(page);
  await fillFind(page, query);
  const count =
    expectedIds.length === 0 ? "No matches" : `1 of ${expectedIds.length}`;
  await checkFindCount(checker, page, label, count);
  await checkRows(checker, page, label, expectedIds);
  await checkCurrentMark(checker, page, label, expectedIds[0] ?? null);
}

async function waitForPrevNextDisabled(page: Page): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => {
      const prev = page.locator("[data-find-prev]").first();
      const next = page.locator("[data-find-next]").first();
      if ((await prev.count()) === 0 || (await next.count()) === 0) {
        return false;
      }
      return (await prev.isDisabled()) && (await next.isDisabled());
    },
    2000,
  );
  return result === true;
}

async function waitForFindClosed(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    return (await page.locator("[data-card-find]").count()) === 0;
  });
  return result === true;
}

async function waitForFocus(page: Page, selector: string): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await page.evaluate((target) => {
      const active = document.activeElement;
      return active !== null && active.matches(target);
    }, selector),
  );
  return result === true;
}

async function checkFocus(
  checker: Checker,
  page: Page,
  label: string,
  selector: string,
): Promise<void> {
  const focused = await waitForFocus(page, selector);
  const detail = await page.evaluate(() =>
    document.activeElement === null
      ? "activeElement=null"
      : `activeElement=${document.activeElement.outerHTML.slice(0, 160)}`,
  );
  checker.check(`${label}: focus is on ${selector}`, focused, detail);
}

async function waitForCardModal(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const modal = page.locator(CARD_MODAL).first();
    if ((await modal.count()) === 0 || !(await modal.isVisible())) {
      return false;
    }
    if ((await modal.getAttribute("role")) !== "dialog") {
      return false;
    }
    if ((await modal.getAttribute("aria-modal")) !== "true") {
      return false;
    }
    const host = modal.locator(`.card-host[data-card-id="${cardId}"]`).first();
    if ((await host.count()) === 0 || !(await host.isVisible())) {
      return false;
    }
    const heading = modal.locator("[data-card-title]").first();
    if ((await heading.count()) === 0) {
      return false;
    }
    return (await heading.innerText()).includes(title);
  });
  return result === true;
}

async function waitForCardModalClosed(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    return (await page.locator(CARD_MODAL).count()) === 0;
  });
  return result === true;
}

async function readStageFindChrome(
  page: Page,
): Promise<StageFindChromeSnapshot | null> {
  return await page.evaluate(() => {
    const stage = document.querySelector<HTMLElement>("[data-cards-stage]");
    if (stage === null) {
      return null;
    }
    return {
      marks: stage.querySelectorAll("[data-cards-list] mark, .card-find-match")
        .length,
      pagers: stage.querySelectorAll(
        "[data-card-pager], [data-pager-prev], [data-pager-next]",
      ).length,
    };
  });
}

async function readModalFindChrome(
  page: Page,
): Promise<ModalFindChromeSnapshot | null> {
  return await page.evaluate(() => {
    const modal = document.querySelector<HTMLElement>(
      '[data-detail-modal="card"]',
    );
    if (modal === null) {
      return null;
    }
    return {
      marks: modal.querySelectorAll(
        "[data-find-current], .card-find-match, mark",
      ).length,
      findControls: modal.querySelectorAll(
        "[data-card-find], [data-card-find-input], [data-find-count], [data-find-prev], [data-find-next], [data-find-close]",
      ).length,
      pagers: modal.querySelectorAll(
        "[data-card-pager], [data-pager-prev], [data-pager-next]",
      ).length,
    };
  });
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
      `card-find-scope ${label}: tolerated ${tolerated} sandbox noise error(s)`,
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

export const cardFindScopeSuite: BrowserSuite = {
  name: "card-find-scope",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("card-find-scope");

    await withApp(
      context,
      checker,
      "scope",
      { viewport: VIEWPORT },
      async ({ page }) => {
        checker.check(
          "card-find-scope: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "card-find-scope: seeded card rows render in order",
          await waitForRows(page, CARD_ROWS),
        );
        checker.check(
          "card-find-scope: no card modal initially",
          (await page.locator(CARD_MODAL).count()) === 0,
          `modalCount=${await page.locator(CARD_MODAL).count()}`,
        );
        checker.check(
          "card-find-scope: find trigger visible",
          await waitForVisible(page, "[data-card-find-open]"),
        );
        checker.check(
          "card-find-scope: find bar is closed initially",
          (await page.locator("[data-card-find]").count()) === 0,
          `findCount=${await page.locator("[data-card-find]").count()}`,
        );

        await page.locator("[data-card-find-open]").first().click();
        checker.check(
          "card-find-scope: find bar opens",
          await waitForVisible(page, "[data-card-find]"),
        );
        checker.check(
          "card-find-scope: find input opens",
          await waitForVisible(page, "[data-card-find-input]"),
        );
        await checkFindCount(checker, page, "open", "0 of 0");
        await checkRows(checker, page, "open", CARD_ROWS);
        await checkCurrentMark(checker, page, "open", null);
        checker.check(
          "open: prev and next disabled",
          await waitForPrevNextDisabled(page),
        );

        await checkFilterQuery(
          checker,
          page,
          "meta decision",
          "Decision",
          [DECISION_ID],
        );
        await checkFilterQuery(
          checker,
          page,
          "title plan",
          "Plan ready",
          [NOTE_ID],
        );
        await checkFilterQuery(
          checker,
          page,
          "body when ready",
          "when ready",
          [DECISION_ID],
        );
        await checkFilterQuery(
          checker,
          page,
          "evidence credentials",
          "credentials",
          [DECISION_ID],
        );
        await checkFilterQuery(
          checker,
          page,
          "checks passed",
          "passed",
          [DECISION_ID],
        );
        await checkFilterQuery(
          checker,
          page,
          "replies did not respond",
          "did not respond",
          [DECISION_ID],
        );
        await checkFilterQuery(
          checker,
          page,
          "provider entries",
          "provider",
          [DECISION_ID],
        );

        await resetFindQuery(page);
        await fillFind(page, "ready");
        await checkFindCount(checker, page, "ready initial", "1 of 2");
        await checkRows(checker, page, "ready initial", CARD_ROWS);
        await checkCurrentMark(
          checker,
          page,
          "ready initial",
          DECISION_ID,
        );

        await page.locator("[data-find-next]").first().click();
        await checkFindCount(checker, page, "ready next 2", "2 of 2");
        await checkCurrentMark(checker, page, "ready next 2", NOTE_ID);

        await page.locator("[data-find-next]").first().click();
        await checkFindCount(checker, page, "ready wraps forward", "1 of 2");
        await checkCurrentMark(
          checker,
          page,
          "ready wraps forward",
          DECISION_ID,
        );

        await page.locator("[data-find-prev]").first().click();
        await checkFindCount(checker, page, "ready wraps backward", "2 of 2");
        await checkCurrentMark(checker, page, "ready wraps backward", NOTE_ID);

        await page.locator("[data-find-prev]").first().click();
        await checkFindCount(checker, page, "ready prev 1", "1 of 2");
        await checkCurrentMark(checker, page, "ready prev 1", DECISION_ID);

        await page.locator("[data-find-next]").first().click();
        await checkFindCount(
          checker,
          page,
          "ready before query reset",
          "2 of 2",
        );
        await checkCurrentMark(
          checker,
          page,
          "ready before query reset",
          NOTE_ID,
        );

        await fillFind(page, "Core");
        await checkFindCount(checker, page, "query reset", "1 of 2");
        await checkRows(checker, page, "query reset", CARD_ROWS);
        await checkCurrentMark(checker, page, "query reset", DECISION_ID);

        await fillFind(page, "zzzzzz");
        await checkFindCount(checker, page, "no matches", "No matches");
        await checkRows(checker, page, "no matches", []);
        await checkCurrentMark(checker, page, "no matches", null);
        checker.check(
          "no matches: prev and next disabled",
          await waitForPrevNextDisabled(page),
        );

        await fillFind(page, "");
        await checkFindCount(checker, page, "empty query", "0 of 0");
        await checkRows(checker, page, "empty query", CARD_ROWS);
        await checkCurrentMark(checker, page, "empty query", null);
        checker.check(
          "empty query: prev and next disabled",
          await waitForPrevNextDisabled(page),
        );

        await fillFind(page, "provider");
        await checkFindCount(checker, page, "provider before modal", "1 of 1");
        await checkRows(checker, page, "provider before modal", [DECISION_ID]);
        await checkCurrentMark(
          checker,
          page,
          "provider before modal",
          DECISION_ID,
        );
        const stageChrome = await readStageFindChrome(page);
        checker.check(
          "rail: no in-card highlight marks or pager controls",
          stageChrome !== null &&
            stageChrome.marks === 0 &&
            stageChrome.pagers === 0,
          `marks=${stageChrome?.marks} pagers=${stageChrome?.pagers}`,
        );

        await page
          .locator(`button[data-card-row][data-card-id="${DECISION_ID}"]`)
          .first()
          .click();
        checker.check(
          "modal: decision Card opens from filtered row",
          await waitForCardModal(page, DECISION_ID, DECISION_TITLE),
        );
        const modalChrome = await readModalFindChrome(page);
        checker.check(
          "modal: no in-card find marks",
          modalChrome !== null && modalChrome.marks === 0,
          `marks=${modalChrome?.marks}`,
        );
        checker.check(
          "modal: no find controls",
          modalChrome !== null && modalChrome.findControls === 0,
          `findControls=${modalChrome?.findControls}`,
        );
        checker.check(
          "modal: no pager find controls",
          modalChrome !== null && modalChrome.pagers === 0,
          `pagers=${modalChrome?.pagers}`,
        );
        await page.locator("[data-detail-modal-close]").first().click();
        checker.check(
          "modal: decision Card closes",
          await waitForCardModalClosed(page),
        );

        await page.locator("[data-find-close]").first().click();
        checker.check(
          "close: find bar disappears",
          await waitForFindClosed(page),
        );
        await checkRows(checker, page, "close", CARD_ROWS);
        await checkCurrentMark(checker, page, "close", null);
        await checkFocus(checker, page, "close", "[data-card-find-open]");

        await page.locator("[data-card-find-open]").first().click();
        checker.check(
          "escape: find bar reopens",
          await waitForVisible(page, "[data-card-find]"),
        );
        await resetFindQuery(page);
        await fillFind(page, "when ready");
        await checkFindCount(checker, page, "escape", "1 of 1");
        await checkRows(checker, page, "escape", [DECISION_ID]);
        await checkCurrentMark(checker, page, "escape", DECISION_ID);
        checker.check(
          "escape: no card modal is open before Escape",
          (await page.locator(CARD_MODAL).count()) === 0,
          `modalCount=${await page.locator(CARD_MODAL).count()}`,
        );
        await page.keyboard.press("Escape");
        checker.check(
          "escape: Escape closes find bar",
          await waitForFindClosed(page),
        );
        await checkRows(checker, page, "escape", CARD_ROWS);
        await checkCurrentMark(checker, page, "escape", null);
        await checkFocus(checker, page, "escape", "[data-card-find-open]");
        checker.check(
          "escape: no card modal opened by Escape",
          (await page.locator(CARD_MODAL).count()) === 0,
          `modalCount=${await page.locator(CARD_MODAL).count()}`,
        );
      },
    );

    return checker.report;
  },
};
