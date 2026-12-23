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

const CARD_ID = SEED_IDS.cardDecision;
const CARD_TITLE = SEED_TEXT.cardDecisionTitle;

interface CurrentMarkSnapshot {
  count: number;
  visible: boolean;
  text: string;
  region: string | null;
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

async function waitForCurrentMark(
  page: Page,
  query: string,
): Promise<CurrentMarkSnapshot | null> {
  const result = await waitForCondition(page, async () => {
    const locator = page.locator("[data-find-current]");
    const count = await locator.count();
    if (count !== 1) {
      return null;
    }
    const mark = locator.first();
    if (!(await mark.isVisible())) {
      return null;
    }
    const text = (await mark.innerText()).trim();
    if (text.toLowerCase() !== query.toLowerCase()) {
      return null;
    }
    const region = await mark.getAttribute("data-find-region");
    return { count, visible: true, text, region };
  });
  return result;
}

async function checkCurrentMark(
  checker: Checker,
  page: Page,
  label: string,
  query: string,
  region: string,
): Promise<CurrentMarkSnapshot | null> {
  const mark = await waitForCurrentMark(page, query);
  checker.check(
    `${label}: single visible current mark matches query`,
    mark !== null && mark.count === 1 && mark.visible,
    mark === null
      ? "no current mark"
      : `count=${mark.count} visible=${mark.visible}`,
  );
  checker.check(
    `${label}: current mark text matches query`,
    mark !== null && mark.text.toLowerCase() === query.toLowerCase(),
    mark === null ? "no current mark" : `text=${JSON.stringify(mark.text)}`,
  );
  checker.check(
    `${label}: current mark region is ${region}`,
    mark !== null && mark.region === region,
    mark === null ? "no current mark" : `region=${String(mark.region)}`,
  );
  return mark;
}

async function waitForNoCurrentMark(page: Page): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => (await page.locator("[data-find-current]").count()) === 0,
    2000,
  );
  return result === true;
}

async function waitForRepliesOpen(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const replies = page.locator("[data-card-replies]").first();
    if ((await replies.count()) === 0) {
      return false;
    }
    return (await replies.getAttribute("open")) !== null;
  });
  return result === true;
}

async function waitForRepliesClosed(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const replies = page.locator("[data-card-replies]").first();
    if ((await replies.count()) === 0) {
      return false;
    }
    return (await replies.getAttribute("open")) === null;
  });
  return result === true;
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
          "card-find-scope: default decision card renders",
          await waitForCardTitle(page, CARD_ID, CARD_TITLE),
        );
        checker.check(
          "card-find-scope: find trigger visible",
          await waitForVisible(page, "[data-card-find-open]"),
        );
        await page.locator("[data-card-find-open]").first().click();
        checker.check(
          "card-find-scope: find input opens",
          await waitForVisible(page, "[data-card-find-input]"),
        );

        await fillFind(page, "credentials");
        await checkFindCount(checker, page, "credentials", "1 of 1");
        await checkCurrentMark(
          checker,
          page,
          "credentials",
          "credentials",
          "evidence",
        );

        await fillFind(page, "passed");
        await checkFindCount(checker, page, "passed", "1 of 1");
        await checkCurrentMark(checker, page, "passed", "passed", "checks");

        await fillFind(page, "Risk");
        await checkFindCount(checker, page, "Risk", "1 of 1");
        await checkCurrentMark(checker, page, "Risk", "Risk", "evidence");

        await fillFind(page, "waiting");
        await checkFindCount(checker, page, "waiting", "1 of 1");
        const repliesOpened = await waitForRepliesOpen(page);
        checker.check(
          "waiting: replies disclosure auto-opens",
          repliesOpened,
          `repliesOpen=${repliesOpened}`,
        );
        await checkCurrentMark(
          checker,
          page,
          "waiting",
          "waiting",
          "replies",
        );
        const waitingCurrentInReplies = page
          .locator("[data-card-replies] [data-find-current]")
          .first();
        checker.check(
          "waiting: current mark inside replies is visible",
          (await waitingCurrentInReplies.count()) === 1 &&
            (await waitingCurrentInReplies.isVisible()),
        );

        await fillFind(page, "provider");
        const providerSteps: Array<{
          label: string;
          action: "none" | "next" | "prev";
          expected: string;
        }> = [
          { label: "provider step 1", action: "none", expected: "1 of 4" },
          { label: "provider step 2", action: "next", expected: "2 of 4" },
          { label: "provider step 3", action: "next", expected: "3 of 4" },
          { label: "provider step 4", action: "next", expected: "4 of 4" },
          {
            label: "provider wraps forward",
            action: "next",
            expected: "1 of 4",
          },
          {
            label: "provider wraps backward",
            action: "prev",
            expected: "4 of 4",
          },
        ];
        for (const step of providerSteps) {
          if (step.action === "next") {
            await page.locator("[data-find-next]").first().click();
          } else if (step.action === "prev") {
            await page.locator("[data-find-prev]").first().click();
          }
          await checkFindCount(checker, page, step.label, step.expected);
          const countText = await readFindCount(page);
          checker.check(
            `${step.label}: no No matches copy`,
            !countText.includes("No matches"),
            `count=${JSON.stringify(countText)}`,
          );
          const mark = await waitForCurrentMark(page, "provider");
          checker.check(
            `${step.label}: current mark is visible`,
            mark !== null && mark.count === 1 && mark.visible,
            mark === null
              ? "no current mark"
              : `count=${mark.count} visible=${mark.visible}`,
          );
          checker.check(
            `${step.label}: current mark text matches provider`,
            mark !== null && mark.text.toLowerCase() === "provider",
            mark === null
              ? "no current mark"
              : `text=${JSON.stringify(mark.text)}`,
          );
        }

        await page
          .locator("[data-card-replies] [data-disclosure-summary]")
          .first()
          .click();
        checker.check(
          "DeepSeek: replies disclosure starts collapsed",
          await waitForRepliesClosed(page),
        );

        await fillFind(page, "DeepSeek");
        await checkFindCount(checker, page, "DeepSeek", "1 of 3");
        await checkCurrentMark(checker, page, "DeepSeek", "DeepSeek", "title");
        await page.locator("[data-find-next]").first().click();
        await checkFindCount(checker, page, "DeepSeek next 2", "2 of 3");
        await checkCurrentMark(
          checker,
          page,
          "DeepSeek next 2",
          "DeepSeek",
          "evidence",
        );
        await page.locator("[data-find-next]").first().click();
        await checkFindCount(checker, page, "DeepSeek next 3", "3 of 3");
        const deepSeekRepliesOpened = await waitForRepliesOpen(page);
        checker.check(
          "DeepSeek next 3: replies disclosure auto-opens",
          deepSeekRepliesOpened,
          `repliesOpen=${deepSeekRepliesOpened}`,
        );
        await checkCurrentMark(
          checker,
          page,
          "DeepSeek next 3",
          "DeepSeek",
          "replies",
        );
        const deepSeekCurrentInReplies = page
          .locator("[data-card-replies] [data-find-current]")
          .first();
        checker.check(
          "DeepSeek next 3: current mark inside replies is visible",
          (await deepSeekCurrentInReplies.count()) === 1 &&
            (await deepSeekCurrentInReplies.isVisible()),
        );
        await page.locator("[data-find-next]").first().click();
        await checkFindCount(checker, page, "DeepSeek wraps forward", "1 of 3");
        await checkCurrentMark(
          checker,
          page,
          "DeepSeek wraps forward",
          "DeepSeek",
          "title",
        );
        await page.locator("[data-find-prev]").first().click();
        await checkFindCount(checker, page, "DeepSeek wraps backward", "3 of 3");
        await checkCurrentMark(
          checker,
          page,
          "DeepSeek wraps backward",
          "DeepSeek",
          "replies",
        );
        await page.locator("[data-find-prev]").first().click();
        await checkFindCount(checker, page, "DeepSeek prev 2", "2 of 3");
        await checkCurrentMark(
          checker,
          page,
          "DeepSeek prev 2",
          "DeepSeek",
          "evidence",
        );
        await page.locator("[data-find-prev]").first().click();
        await checkFindCount(checker, page, "DeepSeek prev 1", "1 of 3");
        await checkCurrentMark(
          checker,
          page,
          "DeepSeek prev 1",
          "DeepSeek",
          "title",
        );

        await fillFind(page, "ready");
        await checkFindCount(checker, page, "ready", "1 of 1");
        const readyNoCurrent = await waitForNoCurrentMark(page);
        const readyCurrentCount = await page
          .locator("[data-find-current]")
          .count();
        checker.check(
          "ready: body-only match has no host current mark",
          readyNoCurrent && readyCurrentCount === 0,
          `currentMarkCount=${readyCurrentCount}`,
        );

        await fillFind(page, "again");
        await checkFindCount(checker, page, "again", "1 of 2");
        checker.check(
          "again: body match has no host current mark",
          await waitForNoCurrentMark(page),
        );
        await page.locator("[data-find-next]").first().click();
        await checkFindCount(checker, page, "again next", "2 of 2");
        await checkCurrentMark(
          checker,
          page,
          "again next",
          "again",
          "replies",
        );

        await fillFind(page, "zzzzzz");
        await checkFindCount(checker, page, "no matches", "No matches");
        const noMatchCurrentCount = await page
          .locator("[data-find-current]")
          .count();
        checker.check(
          "no matches: no current mark",
          noMatchCurrentCount === 0,
          `currentMarkCount=${noMatchCurrentCount}`,
        );
        checker.check(
          "no matches: prev and next disabled",
          await waitForPrevNextDisabled(page),
        );

        await fillFind(page, "");
        await checkFindCount(checker, page, "empty query", "0 of 0");
        checker.check(
          "empty query: prev and next disabled",
          await waitForPrevNextDisabled(page),
        );

        await page.locator("[data-find-close]").first().click();
        const findClosed = await waitForCondition(
          page,
          async () => (await page.locator("[data-card-find]").count()) === 0,
        );
        checker.check(
          "close: find bar disappears",
          findClosed === true,
          `count=${await page.locator("[data-card-find]").count()}`,
        );
        const focusRestored = await waitForCondition(page, async () =>
          await page.evaluate(
            () =>
              document.activeElement !== null &&
              document.activeElement.matches("[data-card-find-open]"),
          ),
        );
        checker.check(
          "close: focus returns to find trigger",
          focusRestored === true,
          await page.evaluate(() =>
            document.activeElement === null
              ? "activeElement=null"
              : `activeElement=${document.activeElement.outerHTML.slice(0, 120)}`,
          ),
        );
      },
    );

    return checker.report;
  },
};
