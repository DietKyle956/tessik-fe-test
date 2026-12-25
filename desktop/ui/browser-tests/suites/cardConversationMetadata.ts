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
const HOVER_SETTLE_MS = 250;

const EXPECTED_BORDER_COLOR = "rgb(122, 120, 115)";
const HOVER_VIEWPORT = { width: 1440, height: 900 };
const CARD_MODAL_SELECTOR = '[data-detail-modal="card"]';
const TASK_MODAL_SELECTOR = '[data-detail-modal="task"]';
const CARDS_DESTINATION_SELECTOR =
  'button[data-shell-destination="cards"]';

function cardRowSelector(cardId: string): string {
  return `button[data-card-row][data-card-id="${cardId}"][data-card-kind]`;
}

const CONVERSATION_CARD_ID = "0190d8f0-0000-7000-8000-000000000701";
const CONVERSATION_CARD_REVISION_ID =
  "0190d8f0-0000-7000-8000-000000000702";
const CONVERSATION_CARD_TITLE = "Conversation metadata card";
const CONVERSATION_CARD_CREATED_AT = "2026-12-16T17:20:00.000Z";
const CONVERSATION_CARD_REVISION_BODY =
  "<p>Conversation scope metadata card.</p>";
const CONVERSATION_CARD_REVISION_SHA256 =
  "56a913e80e371c0640a91429eb68c9a80de2d8dcdbd07317bfb391b29fb61a15";

const CONVERSATION_CARD_SNAPSHOT = {
  actions: [],
  answeredAt: null,
  author: "host",
  createdAt: CONVERSATION_CARD_CREATED_AT,
  currentRevisionId: CONVERSATION_CARD_REVISION_ID,
  droneId: SEED_IDS.droneRunning,
  id: CONVERSATION_CARD_ID,
  projectId: SEED_IDS.projectCore,
  readAt: null,
  sessionId: SEED_IDS.sessionMind,
  status: "open",
  taskId: SEED_IDS.taskBuild,
  title: CONVERSATION_CARD_TITLE,
  updatedAt: CONVERSATION_CARD_CREATED_AT,
  withdrawnAt: null,
};

const CONVERSATION_CARD_DETAIL = {
  ...CONVERSATION_CARD_SNAPSHOT,
  evidence: null,
};

const CONVERSATION_CARD_REVISION = {
  body: CONVERSATION_CARD_REVISION_BODY,
  cardId: CONVERSATION_CARD_ID,
  createdAt: CONVERSATION_CARD_CREATED_AT,
  revisionId: CONVERSATION_CARD_REVISION_ID,
  revisionNumber: 1,
  sha256: CONVERSATION_CARD_REVISION_SHA256,
};

interface ElementStyleSnapshot {
  tagName: string;
  className: string;
  text: string;
  tabIndex: number;
  cursor: string;
  color: string;
  backgroundColor: string;
  borderTopWidth: string;
  borderRightWidth: string;
  borderBottomWidth: string;
  borderLeftWidth: string;
  borderTopStyle: string;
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

async function projectFocusValue(page: Page): Promise<string> {
  return await page.locator("select[data-project-focus]").first().inputValue();
}

async function waitForDetailTitle(
  page: Page,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const modal = page.locator(TASK_MODAL_SELECTOR).first();
    if ((await modal.count()) === 0 || !(await modal.isVisible())) {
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

async function waitForCardRowTitle(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page.locator(cardRowSelector(cardId)).first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    const heading = row.locator(".rail-row-title").first();
    if ((await heading.count()) === 0) {
      return false;
    }
    return (await heading.innerText()).includes(title);
  });
  return result === true;
}

async function waitForCardTitle(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const modal = page.locator(CARD_MODAL_SELECTOR).first();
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

async function openCardModal(
  page: Page,
  cardId: string,
  title: string,
): Promise<boolean> {
  const row = page.locator(cardRowSelector(cardId)).first();
  if ((await row.count()) === 0 || !(await row.isVisible())) {
    return false;
  }
  await row.click();
  return await waitForCardTitle(page, cardId, title);
}

async function waitForCardModalClosed(page: Page): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => !(await isVisible(page, CARD_MODAL_SELECTOR)),
  );
  return result === true;
}

async function closeCardModal(page: Page): Promise<boolean> {
  if (await isVisible(page, CARD_MODAL_SELECTOR)) {
    const close = page
      .locator(`${CARD_MODAL_SELECTOR} [data-detail-modal-close]`)
      .first();
    if ((await close.count()) === 0 || !(await close.isVisible())) {
      return false;
    }
    await close.click();
  }
  return await waitForCardModalClosed(page);
}

async function closeTaskModalForRail(page: Page): Promise<boolean> {
  if (await isVisible(page, TASK_MODAL_SELECTOR)) {
    const close = page
      .locator(`${TASK_MODAL_SELECTOR} [data-detail-modal-close]`)
      .first();
    if ((await close.count()) === 0 || !(await close.isVisible())) {
      return false;
    }
    await close.click();
  }
  const result = await waitForCondition(page, async () => {
    if (await isVisible(page, TASK_MODAL_SELECTOR)) {
      return false;
    }
    return await page.evaluate((selector: string) => {
      const destination = document.querySelector(selector);
      if (!(destination instanceof HTMLElement)) {
        return false;
      }
      const rail = document.querySelector(".shell-content-rail");
      if (!(rail instanceof HTMLElement)) {
        return false;
      }
      const destinationInert =
        destination.hasAttribute("inert") ||
        destination.closest("[inert]") !== null;
      const railInert =
        rail.hasAttribute("inert") || rail.closest("[inert]") !== null;
      return !destinationInert && !railInert;
    }, CARDS_DESTINATION_SELECTOR);
  });
  return result === true;
}

async function readElementStyle(
  page: Page,
  selector: string,
): Promise<ElementStyleSnapshot | null> {
  return await page.evaluate((target) => {
    const element = document.querySelector<HTMLElement>(target);
    if (element === null) {
      return null;
    }
    const style = window.getComputedStyle(element);
    return {
      tagName: element.tagName,
      className: element.className,
      text: element.innerText,
      tabIndex: element.tabIndex,
      cursor: style.cursor,
      color: style.color,
      backgroundColor: style.backgroundColor,
      borderTopWidth: style.borderTopWidth,
      borderRightWidth: style.borderRightWidth,
      borderBottomWidth: style.borderBottomWidth,
      borderLeftWidth: style.borderLeftWidth,
      borderTopStyle: style.borderTopStyle,
    };
  }, selector);
}

function hasNoHoverChange(
  rest: ElementStyleSnapshot,
  hovered: ElementStyleSnapshot,
): boolean {
  return (
    rest.cursor === hovered.cursor &&
    rest.color === hovered.color &&
    rest.backgroundColor === hovered.backgroundColor &&
    rest.borderTopWidth === hovered.borderTopWidth &&
    rest.borderRightWidth === hovered.borderRightWidth &&
    rest.borderBottomWidth === hovered.borderBottomWidth &&
    rest.borderLeftWidth === hovered.borderLeftWidth &&
    rest.borderTopStyle === hovered.borderTopStyle
  );
}

function isTransparentBackground(value: string): boolean {
  return value === "transparent" || value === "rgba(0, 0, 0, 0)";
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
      `card-conversation-metadata ${label}: tolerated ${tolerated} sandbox noise error(s)`,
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

export const cardConversationMetadataSuite: BrowserSuite = {
  name: "card-conversation-metadata",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("card-conversation-metadata");

    await withApp(
      context,
      checker,
      "conversation-metadata",
      {
        viewport: HOVER_VIEWPORT,
        hubCards: [CONVERSATION_CARD_SNAPSHOT],
        cardDetails: { [CONVERSATION_CARD_ID]: CONVERSATION_CARD_DETAIL },
        cardRevisions: {
          [`${CONVERSATION_CARD_ID}:${CONVERSATION_CARD_REVISION_ID}`]:
            CONVERSATION_CARD_REVISION,
        },
        cardMessages: { [CONVERSATION_CARD_ID]: [] },
      },
      async ({ page }) => {
        checker.check(
          "card-conversation-metadata: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "card-conversation-metadata: seeded card renders as rail row",
          await waitForCardRowTitle(
            page,
            CONVERSATION_CARD_ID,
            CONVERSATION_CARD_TITLE,
          ),
        );
        const initialModalCount = await page
          .locator(CARD_MODAL_SELECTOR)
          .count();
        checker.check(
          "card-conversation-metadata: no card modal before row selection",
          initialModalCount === 0,
          `modal count=${initialModalCount}`,
        );
        checker.check(
          "card-conversation-metadata: rail row opens card modal",
          await openCardModal(
            page,
            CONVERSATION_CARD_ID,
            CONVERSATION_CARD_TITLE,
          ),
        );

        const cardModalPrefix = `${CARD_MODAL_SELECTOR} `;
        const conversationChip = `${cardModalPrefix}[data-scope-conversation]`;
        checker.check(
          "card-conversation-metadata: conversation chip visible",
          await waitForVisible(page, conversationChip),
        );
        const conversationButtonCount = await page
          .locator(`${cardModalPrefix}button[data-scope-conversation]`)
          .count();
        checker.check(
          "card-conversation-metadata: conversation chip is not a button",
          conversationButtonCount === 0,
          `button count=${conversationButtonCount}`,
        );

        const chip = await readElementStyle(page, conversationChip);
        checker.check(
          "card-conversation-metadata: conversation chip is a span",
          chip !== null && chip.tagName === "SPAN",
          chip === null ? "chip missing" : `tag=${chip.tagName}`,
        );
        checker.check(
          "card-conversation-metadata: conversation chip text is Conversation",
          chip !== null && chip.text === "Conversation",
          chip === null ? "chip missing" : `text=${JSON.stringify(chip.text)}`,
        );
        checker.check(
          "card-conversation-metadata: conversation chip is non-focusable",
          chip !== null && chip.tabIndex === -1,
          chip === null ? "chip missing" : `tabIndex=${chip.tabIndex}`,
        );
        checker.check(
          "card-conversation-metadata: conversation chip has metadata classes without control classes",
          chip !== null &&
            chip.className.split(/\s+/).includes("card-meta-item") &&
            chip.className.split(/\s+/).includes("card-scope-metadata") &&
            !chip.className.split(/\s+/).includes("card-chip") &&
            !chip.className.split(/\s+/).includes("card-scope-button"),
          chip === null ? "chip missing" : `class=${JSON.stringify(chip.className)}`,
        );

        const cardText = await page
          .locator(
            `${cardModalPrefix}.card-host[data-card-id="${CONVERSATION_CARD_ID}"]`,
          )
          .first()
          .innerText();
        checker.check(
          "card-conversation-metadata: conversation chip hides session id",
          chip !== null &&
            !chip.text.includes(SEED_IDS.sessionMind) &&
            !cardText.includes(SEED_IDS.sessionMind),
          `chip=${JSON.stringify(chip?.text ?? "")}`,
        );

        const authorColor = await page.evaluate(() => {
          const author = document.querySelector<HTMLElement>(
            '[data-detail-modal="card"] [data-card-author]',
          );
          return author === null
            ? ""
            : window.getComputedStyle(author).color;
        });
        const titleColor = await page.evaluate(() => {
          const title = document.querySelector<HTMLElement>(
            '[data-detail-modal="card"] h2[data-card-title]',
          );
          return title === null
            ? ""
            : window.getComputedStyle(title).color;
        });
        checker.check(
          "card-conversation-metadata: chip uses default cursor",
          chip !== null && chip.cursor === "default",
          chip === null ? "chip missing" : `cursor=${chip.cursor}`,
        );
        checker.check(
          "card-conversation-metadata: chip has transparent background",
          chip !== null && isTransparentBackground(chip.backgroundColor),
          chip === null ? "chip missing" : `background=${chip.backgroundColor}`,
        );
        checker.check(
          "card-conversation-metadata: chip has zero borders",
          chip !== null &&
            chip.borderTopWidth === "0px" &&
            chip.borderRightWidth === "0px" &&
            chip.borderBottomWidth === "0px" &&
            chip.borderLeftWidth === "0px",
          chip === null
            ? "chip missing"
            : `borders=${chip.borderTopWidth}/${chip.borderRightWidth}/${chip.borderBottomWidth}/${chip.borderLeftWidth}`,
        );
        checker.check(
          "card-conversation-metadata: chip color matches author metadata",
          chip !== null && authorColor.length > 0 && chip.color === authorColor,
          chip === null
            ? "chip missing"
            : `chip=${chip.color} author=${authorColor}`,
        );
        checker.check(
          "card-conversation-metadata: chip color differs from title color",
          chip !== null && titleColor.length > 0 && chip.color !== titleColor,
          chip === null
            ? "chip missing"
            : `chip=${chip.color} title=${titleColor}`,
        );

        await page.locator(conversationChip).first().hover();
        await page.waitForTimeout(HOVER_SETTLE_MS);
        const hoveredChip = await readElementStyle(page, conversationChip);
        checker.check(
          "card-conversation-metadata: hovering chip changes no styles",
          chip !== null &&
            hoveredChip !== null &&
            hasNoHoverChange(chip, hoveredChip),
          chip === null || hoveredChip === null
            ? "chip missing"
            : `rest=${JSON.stringify(chip)} hover=${JSON.stringify(hoveredChip)}`,
        );
        await page.mouse.move(2, 2);

        const scopeButtons: Array<{ label: string; selector: string }> = [
          {
            label: "project",
            selector: `${cardModalPrefix}[data-project-chip][data-scope-project="${SEED_IDS.projectCore}"]`,
          },
          {
            label: "task",
            selector: `${cardModalPrefix}button[data-scope-task="${SEED_IDS.taskBuild}"]`,
          },
          {
            label: "drone",
            selector: `${cardModalPrefix}button[data-scope-drone="${SEED_IDS.droneRunning}"]`,
          },
        ];
        for (const { label, selector } of scopeButtons) {
          checker.check(
            `card-conversation-metadata: ${label} chip visible`,
            await waitForVisible(page, selector),
          );
          const rest = await readElementStyle(page, selector);
          checker.check(
            `card-conversation-metadata: ${label} chip is a button`,
            rest !== null && rest.tagName === "BUTTON",
            rest === null ? "chip missing" : `tag=${rest.tagName}`,
          );
          checker.check(
            `card-conversation-metadata: ${label} chip uses pointer cursor`,
            rest !== null && rest.cursor === "pointer",
            rest === null ? "chip missing" : `cursor=${rest.cursor}`,
          );
          checker.check(
            `card-conversation-metadata: ${label} chip has resting border`,
            rest !== null &&
              rest.borderTopWidth === "1px" &&
              rest.borderRightWidth === "1px" &&
              rest.borderBottomWidth === "1px" &&
              rest.borderLeftWidth === "1px" &&
              (await page.evaluate(
                (target) => {
                  const element = document.querySelector<HTMLElement>(target);
                  if (element === null) {
                    return "";
                  }
                  const style = window.getComputedStyle(element);
                  return [
                    style.borderTopColor,
                    style.borderRightColor,
                    style.borderBottomColor,
                    style.borderLeftColor,
                  ].join("|");
                },
                selector,
              )) ===
                [
                  EXPECTED_BORDER_COLOR,
                  EXPECTED_BORDER_COLOR,
                  EXPECTED_BORDER_COLOR,
                  EXPECTED_BORDER_COLOR,
                ].join("|"),
            rest === null
              ? "chip missing"
              : `border=${rest.borderTopWidth}/${rest.borderTopStyle}`,
          );
          const restColor = rest?.color ?? "";
          await page.locator(selector).first().hover();
          const hoveredColor = await waitForCondition(
            page,
            async () => {
              const hovered = await readElementStyle(page, selector);
              if (hovered === null) {
                return null;
              }
              return hovered.color !== restColor
                ? hovered.color
                : null;
            },
            2000,
          );
          checker.check(
            `card-conversation-metadata: ${label} chip hover changes text color`,
            hoveredColor !== null && hoveredColor !== restColor,
            `rest=${restColor} hover=${String(hoveredColor)}`,
          );
          await page.mouse.move(2, 2);
        }

        await page
          .locator(
            `${cardModalPrefix}button[data-scope-task="${SEED_IDS.taskBuild}"]`,
          )
          .first()
          .click();
        checker.check(
          "card-conversation-metadata: task chip opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        checker.check(
          "card-conversation-metadata: task chip closes card modal",
          await waitForCardModalClosed(page),
        );
        checker.check(
          "card-conversation-metadata: task chip shows taskBuild detail",
          await waitForDetailTitle(page, SEED_TEXT.taskBuildTitle),
          `expected task detail title ${SEED_TEXT.taskBuildTitle}`,
        );
        checker.check(
          "card-conversation-metadata: task modal closes before returning to Cards",
          await closeTaskModalForRail(page),
        );

        await page.locator(CARDS_DESTINATION_SELECTOR).first().click();
        checker.check(
          "card-conversation-metadata: rail returns to Cards after task chip",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "card-conversation-metadata: card modal closes after task chip return",
          await closeCardModal(page),
        );
        checker.check(
          "card-conversation-metadata: card row renders after task chip return",
          await waitForCardRowTitle(
            page,
            CONVERSATION_CARD_ID,
            CONVERSATION_CARD_TITLE,
          ),
        );
        checker.check(
          "card-conversation-metadata: row reopens modal for drone chip",
          await openCardModal(
            page,
            CONVERSATION_CARD_ID,
            CONVERSATION_CARD_TITLE,
          ),
        );

        await page
          .locator(
            `${cardModalPrefix}button[data-scope-drone="${SEED_IDS.droneRunning}"]`,
          )
          .first()
          .click();
        checker.check(
          "card-conversation-metadata: drone chip opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        checker.check(
          "card-conversation-metadata: drone chip closes card modal",
          await waitForCardModalClosed(page),
        );
        checker.check(
          "card-conversation-metadata: drone chip activates drones panel",
          await waitForVisible(page, '[data-task-panel="drones"]'),
        );
        const dronesTabSelected = await waitForCondition(page, async () => {
          const tab = page.locator('[data-task-tab="drones"]').first();
          if ((await tab.count()) === 0) {
            return false;
          }
          return (await tab.getAttribute("aria-selected")) === "true";
        });
        checker.check(
          "card-conversation-metadata: drone chip selects drones tab",
          dronesTabSelected === true,
        );
        checker.check(
          "card-conversation-metadata: drone chip shows taskBlocked detail",
          await waitForDetailTitle(page, SEED_TEXT.taskBlockedTitle),
          `expected task detail title ${SEED_TEXT.taskBlockedTitle}`,
        );
        checker.check(
          "card-conversation-metadata: drone task modal closes before returning to Cards",
          await closeTaskModalForRail(page),
        );

        await page.locator(CARDS_DESTINATION_SELECTOR).first().click();
        checker.check(
          "card-conversation-metadata: rail returns to Cards after drone chip",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "card-conversation-metadata: card modal closes after drone chip return",
          await closeCardModal(page),
        );
        checker.check(
          "card-conversation-metadata: card row renders after drone chip return",
          await waitForCardRowTitle(
            page,
            CONVERSATION_CARD_ID,
            CONVERSATION_CARD_TITLE,
          ),
        );
        checker.check(
          "card-conversation-metadata: row reopens modal for project chip",
          await openCardModal(
            page,
            CONVERSATION_CARD_ID,
            CONVERSATION_CARD_TITLE,
          ),
        );

        await page
          .locator(
            `${cardModalPrefix}[data-project-chip][data-scope-project="${SEED_IDS.projectCore}"]`,
          )
          .first()
          .click();
        checker.check(
          "card-conversation-metadata: project chip opens Tasks view",
          await waitForShellView(page, "tasks"),
        );
        checker.check(
          "card-conversation-metadata: project chip closes card modal",
          await waitForCardModalClosed(page),
        );
        const focusCore = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectCore,
        );
        checker.check(
          "card-conversation-metadata: project chip focuses projectCore",
          focusCore === true,
          `focus=${await projectFocusValue(page)}`,
        );
      },
    );

    return checker.report;
  },
};
