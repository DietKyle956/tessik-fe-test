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

const SETTINGS_SECTIONS = [
  "general",
  "modelRoles",
  "providers",
  "projects",
  "devices",
  "data",
] as const;

const LAST_SETTINGS_SECTION =
  SETTINGS_SECTIONS[SETTINGS_SECTIONS.length - 1];

const BASE_PALETTE_IDS = [
  "destination:cards",
  "destination:tasks",
  "destination:activity",
  "destination:settings",
  "conversation",
] as const;

const BASE_COMMAND_COUNT = BASE_PALETTE_IDS.length;
const DEFAULT_SEED_OPTION_COUNT =
  BASE_COMMAND_COUNT + 2 + 2 + 2 + SETTINGS_SECTIONS.length;
const EMPTY_DATA_OPTION_COUNT =
  BASE_COMMAND_COUNT + SETTINGS_SECTIONS.length;

const PALETTE_HISTORY_CARD_BODY =
  "<p>Review again: check again and retry again.</p>";
const PALETTE_HISTORY_CARD_SHA256 =
  "7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069";
const PALETTE_HISTORY_CARD_ID = "0190d8f0-0000-7000-8000-000000000641";
const PALETTE_HISTORY_CARD_REVISION_ID =
  "0190d8f0-0000-7000-8000-000000000642";
const PALETTE_HISTORY_CARD_TITLE = "Palette history card";
const PALETTE_OPEN_CARD_ID = "0190d8f0-0000-7000-8000-000000000651";
const PALETTE_OPEN_CARD_REVISION_ID =
  "0190d8f0-0000-7000-8000-000000000652";
const PALETTE_OPEN_CARD_TITLE = "Palette open card";

interface DynamicPaletteExpectation {
  id: string;
  kind: string;
}

interface PaletteCardFixtureSeed {
  id: string;
  revisionId: string;
  title: string;
  status: "open" | "answered";
  author: "host" | "mind";
  createdAt: string;
  closedAt?: string;
}

function buildPaletteCardFixture(seed: PaletteCardFixtureSeed) {
  const closedAt = seed.closedAt ?? null;
  const snapshot = {
    actions: [],
    answeredAt: seed.status === "answered" ? closedAt : null,
    author: seed.author,
    createdAt: seed.createdAt,
    currentRevisionId: seed.revisionId,
    droneId: null,
    id: seed.id,
    projectId: SEED_IDS.projectCore,
    readAt: null,
    sessionId: null,
    status: seed.status,
    taskId: null,
    title: seed.title,
    updatedAt: closedAt ?? seed.createdAt,
    withdrawnAt: null,
  };
  const detail = {
    ...snapshot,
    actions: [],
    evidence: null,
  };
  const revision = {
    body: PALETTE_HISTORY_CARD_BODY,
    cardId: seed.id,
    createdAt: seed.createdAt,
    revisionId: seed.revisionId,
    revisionNumber: 1,
    sha256: PALETTE_HISTORY_CARD_SHA256,
  };
  return {
    snapshot,
    detail,
    revision,
    revisionKey: `${seed.id}:${seed.revisionId}`,
  };
}

async function waitForCondition<T>(
  page: Page,
  condition: () => Promise<T | null | undefined | false>,
  timeoutMs = WAIT_TIMEOUT_MS,
  intervalMs = POLL_INTERVAL_MS,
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
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => {
      const element = page.locator(selector).first();
      if ((await element.count()) === 0) {
        return false;
      }
      return await element.isVisible();
    },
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

async function waitForPaletteDialog(page: Page): Promise<boolean> {
  return await waitForVisible(
    page,
    "[data-command-palette] [role='dialog']",
  );
}

async function waitForPaletteClosed(page: Page): Promise<boolean> {
  return await waitForAbsent(page, "[data-command-palette]");
}

async function isPaletteInputFocused(page: Page): Promise<boolean> {
  return await page.evaluate(
    () => document.activeElement?.matches(".shell-palette-input") ?? false,
  );
}

async function waitForPaletteOptionCount(
  page: Page,
  expectedCount: number,
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () =>
      (await page.locator("[data-palette-command]").count()) === expectedCount,
  );
  return result === true;
}

async function waitForOnlyPaletteOption(
  page: Page,
  commandId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const options = page.locator("[data-palette-command]");
    if ((await options.count()) !== 1) {
      return false;
    }
    return (await options.first().getAttribute("data-palette-command")) === commandId;
  });
  return result === true;
}

async function selectedOptionId(page: Page): Promise<string | null> {
  const selected = page.locator(
    '[data-palette-command][aria-selected="true"]',
  );
  if ((await selected.count()) !== 1) {
    return null;
  }
  return await selected.first().getAttribute("data-palette-command");
}

async function comboboxActiveDescendant(page: Page): Promise<string | null> {
  const input = page.locator(".shell-palette-input").first();
  if ((await input.count()) === 0) {
    return null;
  }
  return await input.getAttribute("aria-activedescendant");
}

async function readPaletteAriaState(page: Page) {
  return await page.evaluate(() => {
    const input = document.querySelector(".shell-palette-input");
    const options = Array.from(
      document.querySelectorAll("[data-palette-command]"),
    );
    const selected = options.filter(
      (option) => option.getAttribute("aria-selected") === "true",
    );
    const ariaControls = input?.getAttribute("aria-controls") ?? null;
    const listboxes = Array.from(
      document.querySelectorAll('[role="listbox"]'),
    );
    const listbox =
      ariaControls === null
        ? null
        : listboxes.find((element) => element.id === ariaControls) ?? null;
    return {
      comboboxRole: input?.getAttribute("role") ?? null,
      ariaExpanded: input?.getAttribute("aria-expanded") ?? null,
      ariaAutocomplete: input?.getAttribute("aria-autocomplete") ?? null,
      ariaLabel: input?.getAttribute("aria-label") ?? null,
      ariaControls,
      ariaActiveDescendant: input?.getAttribute("aria-activedescendant") ?? null,
      listboxExists: listbox !== null,
      listboxId: listbox?.id ?? null,
      listboxOptionCount:
        listbox === null
          ? 0
          : listbox.querySelectorAll("[data-palette-command]").length,
      optionRoles: options.map((option) => option.getAttribute("role")),
      optionIds: options.map((option) => option.id),
      selectedOptionCount: selected.length,
      selectedOptionId: selected.length === 1 ? selected[0].id : null,
      unselectedOptionCount: options.filter(
        (option) => option.getAttribute("aria-selected") === "false",
      ).length,
    };
  });
}

async function selectedOptionElementId(page: Page): Promise<string | null> {
  const selected = page.locator(
    '[data-palette-command][aria-selected="true"]',
  );
  if ((await selected.count()) !== 1) {
    return null;
  }
  return await selected.first().getAttribute("id");
}

async function waitForSelectedOption(
  page: Page,
  commandId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    if ((await selectedOptionId(page)) !== commandId) {
      return false;
    }
    return (
      (await comboboxActiveDescendant(page)) ===
      `shell-palette-option-${commandId}`
    );
  });
  return result === true;
}

async function optionKind(page: Page, commandId: string): Promise<string | null> {
  const option = page.locator(`[data-palette-command="${commandId}"]`).first();
  if ((await option.count()) === 0) {
    return null;
  }
  return await option.getAttribute("data-palette-kind");
}

async function optionShortcutCount(
  page: Page,
  commandId: string,
): Promise<number> {
  return await page
    .locator(`[data-palette-command="${commandId}"] kbd`)
    .count();
}

async function readOptionLabel(
  page: Page,
  commandId: string,
): Promise<string | null> {
  const option = page.locator(`[data-palette-command="${commandId}"]`).first();
  if ((await option.count()) === 0) {
    return null;
  }
  const label = option.locator(".shell-palette-option-label").first();
  if ((await label.count()) > 0) {
    return (await label.innerText()).trim();
  }
  return (await option.innerText()).trim();
}

async function readPaletteStatus(page: Page): Promise<string | null> {
  const status = page.locator('[data-command-palette] [role="status"]').first();
  if ((await status.count()) === 0) {
    return null;
  }
  return (await status.innerText()).trim();
}

async function waitForEmptyPalette(
  page: Page,
  expectedText: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    if (
      (await page.locator("[data-command-palette] [role='listbox']").count()) !==
      0
    ) {
      return false;
    }
    const status = page.locator('[data-command-palette] [role="status"]').first();
    if ((await status.count()) === 0 || !(await status.isVisible())) {
      return false;
    }
    return (await status.innerText()).trim() === expectedText;
  });
  return result === true;
}

function taskRailRowSelector(taskId: string): string {
  return `button[data-task-id="${taskId}"]`;
}

function taskListRowSelector(taskId: string): string {
  return `[data-tasks-list] ${taskRailRowSelector(taskId)}`;
}

function cardRailRowSelector(cardId: string): string {
  return `button[data-card-row][data-card-id="${cardId}"]`;
}

function cardListRowSelector(cardId: string): string {
  return `[data-cards-list] ${cardRailRowSelector(cardId)}`;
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

async function waitForRailFocus(
  page: Page,
  destination: string,
): Promise<boolean> {
  return await waitForActiveElement(
    page,
    `button[data-shell-destination="${destination}"]`,
  );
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
    const row = page.locator(taskListRowSelector(taskId)).first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    return (await row.getAttribute("data-task-selected")) !== null;
  });
  return result === true;
}

async function waitForRowDeselected(
  page: Page,
  selector: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page.locator(selector).first();
    if ((await row.count()) === 0) {
      return false;
    }
    if ((await row.getAttribute("aria-current")) === "true") {
      return false;
    }
    return (await row.getAttribute("data-task-selected")) === null;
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
    const heading = modal.locator(`h2[id="${labelledBy}"]`).first();
    if ((await heading.count()) === 0 || !(await heading.isVisible())) {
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
    const card = modal.locator(`.card-host[data-card-id="${cardId}"]`).first();
    if ((await card.count()) === 0 || !(await card.isVisible())) {
      return false;
    }
    const heading = card.locator("h2[data-card-title]").first();
    if ((await heading.count()) === 0 || !(await heading.isVisible())) {
      return false;
    }
    if ((await heading.getAttribute("id")) !== labelledBy) {
      return false;
    }
    return (await heading.innerText()).includes(title);
  });
  return result === true;
}

async function waitForActiveCard(
  page: Page,
  cardId: string,
  history: boolean,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page.locator(cardListRowSelector(cardId)).first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    if ((await row.getAttribute("aria-current")) !== "true") {
      return false;
    }
    const historyAttr = await row.getAttribute("data-card-history");
    return history ? historyAttr === "true" : historyAttr === null;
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

interface SettingsPaletteStackSnapshot {
  paletteVisible: boolean;
  paletteTopmostAtCenter: boolean;
  paletteFocused: boolean;
  paletteInert: boolean;
  settingsVisible: boolean;
  settingsInert: boolean;
}

async function readSettingsPaletteStack(
  page: Page,
): Promise<SettingsPaletteStackSnapshot> {
  return await page.evaluate(() => {
    const visible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const isInert = (element: Element | null): boolean =>
      element !== null &&
      (element.hasAttribute("inert") || element.closest("[inert]") !== null);
    const palette = document.querySelector("[data-command-palette]");
    const paletteDialog =
      palette === null ? null : palette.querySelector('[role="dialog"]');
    const settingsDialog = document.querySelector("[data-settings-dialog]");
    const active = document.activeElement;
    let paletteTopmostAtCenter = false;
    if (paletteDialog instanceof HTMLElement) {
      const bounds = paletteDialog.getBoundingClientRect();
      if (bounds.width > 0 && bounds.height > 0) {
        const hit = document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2,
        );
        paletteTopmostAtCenter = hit !== null && paletteDialog.contains(hit);
      }
    }
    return {
      paletteVisible: visible(palette),
      paletteTopmostAtCenter,
      paletteFocused:
        paletteDialog !== null &&
        active !== null &&
        paletteDialog.contains(active),
      paletteInert: isInert(palette),
      settingsVisible: visible(settingsDialog),
      settingsInert: isInert(settingsDialog),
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
    context.log(`palette ${label}: tolerated ${tolerated} sandbox noise error(s)`);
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

export const paletteSuite: BrowserSuite = {
  name: "palette",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("palette");

    // 1. Expanded palette content, keyboard navigation, query, focus, and close.
    await withApp(
      context,
      checker,
      "expanded-palette-keyboard",
      {},
      async ({ page }) => {
        checker.check(
          "expanded-palette-keyboard: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        const tasksRailButton = page
          .locator('button[data-shell-destination="tasks"]')
          .first();
        await tasksRailButton.focus();
        await page.keyboard.press("Control+K");
        const dialogOpen = await waitForPaletteDialog(page);
        const dialogRole = dialogOpen
          ? await page
              .locator("[data-command-palette] [role='dialog']")
              .first()
              .getAttribute("role")
          : null;
        checker.check(
          "expanded-palette-keyboard: Ctrl+K opens palette dialog",
          dialogOpen && dialogRole === "dialog",
          `open=${dialogOpen} role=${String(dialogRole)}`,
        );
        const inputFocused =
          (await waitForCondition(
            page,
            async () => await isPaletteInputFocused(page),
            1500,
          )) === true;
        checker.check(
          "expanded-palette-keyboard: focus moves into palette input",
          inputFocused,
        );

        const paletteReady = await waitForPaletteOptionCount(
          page,
          DEFAULT_SEED_OPTION_COUNT,
        );
        checker.check(
          "expanded-palette-keyboard: palette renders all default commands",
          paletteReady,
          `count=${await page.locator("[data-palette-command]").count()}`,
        );

        for (const id of BASE_PALETTE_IDS) {
          const exists =
            (await page.locator(`[data-palette-command="${id}"]`).count()) > 0;
          checker.check(
            `expanded-palette-keyboard: base option ${id} exists`,
            exists,
          );
        }

        const dynamicCommands: readonly DynamicPaletteExpectation[] = [
          { id: `project:${SEED_IDS.projectCore}`, kind: "project" },
          { id: `project:${SEED_IDS.projectHarbor}`, kind: "project" },
          { id: `task:${SEED_IDS.taskBuild}`, kind: "task" },
          { id: `task:${SEED_IDS.taskBlocked}`, kind: "task" },
          { id: `card:${SEED_IDS.cardDecision}`, kind: "card" },
          { id: `card:${SEED_IDS.cardNote}`, kind: "card" },
          ...SETTINGS_SECTIONS.map((section) => ({
            id: `settings-section:${section}`,
            kind: "settings-section",
          })),
        ];
        for (const expected of dynamicCommands) {
          const exists =
            (await page
              .locator(`[data-palette-command="${expected.id}"]`)
              .count()) > 0;
          checker.check(
            `expanded-palette-keyboard: dynamic option ${expected.id} exists`,
            exists,
          );
          const kind = await optionKind(page, expected.id);
          checker.check(
            `expanded-palette-keyboard: ${expected.id} kind matches`,
            kind === expected.kind,
            `kind=${String(kind)}`,
          );
          const shortcutCount = await optionShortcutCount(page, expected.id);
          checker.check(
            `expanded-palette-keyboard: ${expected.id} has no shortcut hint`,
            shortcutCount === 0,
            `kbd=${shortcutCount}`,
          );
        }

        const expectedLabels = [
          {
            id: `project:${SEED_IDS.projectHarbor}`,
            label: "Project: Harbor",
          },
          {
            id: `task:${SEED_IDS.taskBuild}`,
            label: "Task CORE-7: Ship verification gates",
          },
          {
            id: `card:${SEED_IDS.cardNote}`,
            label: "Card: Plan ready",
          },
          {
            id: "settings-section:providers",
            label: "Settings: Providers",
          },
        ];
        for (const expected of expectedLabels) {
          const label = await readOptionLabel(page, expected.id);
          checker.check(
            `expanded-palette-keyboard: ${expected.id} label`,
            label !== null && label.includes(expected.label),
            `label=${JSON.stringify(label)}`,
          );
        }
        const baseShortcutCount = await optionShortcutCount(
          page,
          "destination:cards",
        );
        checker.check(
          "expanded-palette-keyboard: base destination renders shortcut hint",
          baseShortcutCount > 0,
          `kbd=${baseShortcutCount}`,
        );

        const lastOptionId = `settings-section:${LAST_SETTINGS_SECTION}`;
        checker.check(
          "expanded-palette-keyboard: first command is active initially",
          await waitForSelectedOption(page, "destination:cards"),
        );
        const initialDescendant = await comboboxActiveDescendant(page);
        checker.check(
          "expanded-palette-keyboard: aria-activedescendant matches active option",
          initialDescendant === "shell-palette-option-destination:cards",
          `descendant=${String(initialDescendant)}`,
        );

        const paletteAria = await readPaletteAriaState(page);
        checker.check(
          "expanded-palette-keyboard: palette input exposes combobox ARIA attributes",
          paletteAria.comboboxRole === "combobox" &&
            paletteAria.ariaExpanded === "true" &&
            paletteAria.ariaAutocomplete === "list" &&
            paletteAria.ariaLabel !== null &&
            paletteAria.ariaLabel.trim().length > 0,
          `role=${String(paletteAria.comboboxRole)} expanded=${String(paletteAria.ariaExpanded)} autocomplete=${String(paletteAria.ariaAutocomplete)} label=${JSON.stringify(paletteAria.ariaLabel)}`,
        );
        checker.check(
          "expanded-palette-keyboard: input aria-controls references populated listbox",
          paletteAria.ariaControls !== null &&
            paletteAria.ariaControls.length > 0 &&
            paletteAria.listboxExists &&
            paletteAria.listboxId === paletteAria.ariaControls &&
            paletteAria.listboxOptionCount > 0 &&
            paletteAria.listboxOptionCount === paletteAria.optionIds.length,
          `controls=${String(paletteAria.ariaControls)} listbox=${String(paletteAria.listboxId)} listboxOptions=${paletteAria.listboxOptionCount} options=${paletteAria.optionIds.length}`,
        );
        checker.check(
          "expanded-palette-keyboard: every palette option has role=option and a unique id",
          paletteAria.optionRoles.length > 0 &&
            paletteAria.optionRoles.every((role) => role === "option") &&
            paletteAria.optionIds.every((id) => id.length > 0) &&
            new Set(paletteAria.optionIds).size === paletteAria.optionIds.length,
          `roles=${JSON.stringify(paletteAria.optionRoles)} ids=${JSON.stringify(paletteAria.optionIds)}`,
        );
        checker.check(
          "expanded-palette-keyboard: selected option exposes aria-selected wiring",
          paletteAria.selectedOptionCount === 1 &&
            paletteAria.selectedOptionId !== null &&
            paletteAria.unselectedOptionCount > 0 &&
            paletteAria.ariaActiveDescendant === paletteAria.selectedOptionId,
          `selected=${String(paletteAria.selectedOptionId)} selectedCount=${paletteAria.selectedOptionCount} unselected=${paletteAria.unselectedOptionCount} descendant=${String(paletteAria.ariaActiveDescendant)}`,
        );
        const initialSelectedOptionId = await selectedOptionElementId(page);
        checker.check(
          "expanded-palette-keyboard: aria-activedescendant equals selected option id",
          initialDescendant !== null &&
            initialDescendant === initialSelectedOptionId,
          `descendant=${String(initialDescendant)} selected=${String(initialSelectedOptionId)}`,
        );

        await page.keyboard.press("ArrowDown");
        const arrowDownSelected = await waitForSelectedOption(
          page,
          "destination:tasks",
        );
        checker.check(
          "expanded-palette-keyboard: ArrowDown moves to second command",
          arrowDownSelected,
        );
        const arrowDownDescendant = await comboboxActiveDescendant(page);
        const arrowDownSelectedOptionId = await selectedOptionElementId(page);
        checker.check(
          "expanded-palette-keyboard: ArrowDown aria-activedescendant equals selected option id",
          arrowDownDescendant !== null &&
            arrowDownDescendant === arrowDownSelectedOptionId,
          `descendant=${String(arrowDownDescendant)} selected=${String(arrowDownSelectedOptionId)}`,
        );
        await page.keyboard.press("ArrowUp");
        checker.check(
          "expanded-palette-keyboard: ArrowUp moves back to first command",
          await waitForSelectedOption(page, "destination:cards"),
        );
        await page.keyboard.press("ArrowUp");
        checker.check(
          "expanded-palette-keyboard: ArrowUp wraps first to last",
          await waitForSelectedOption(page, lastOptionId),
        );
        await page.keyboard.press("ArrowDown");
        checker.check(
          "expanded-palette-keyboard: ArrowDown wraps last to first",
          await waitForSelectedOption(page, "destination:cards"),
        );
        await page.keyboard.press("End");
        const endSelected = await waitForSelectedOption(page, lastOptionId);
        checker.check(
          "expanded-palette-keyboard: End selects last command",
          endSelected,
        );
        const endDescendant = await comboboxActiveDescendant(page);
        const endSelectedOptionId = await selectedOptionElementId(page);
        checker.check(
          "expanded-palette-keyboard: End aria-activedescendant equals selected option id",
          endDescendant !== null && endDescendant === endSelectedOptionId,
          `descendant=${String(endDescendant)} selected=${String(endSelectedOptionId)}`,
        );
        await page.keyboard.press("Home");
        checker.check(
          "expanded-palette-keyboard: Home selects first command",
          await waitForSelectedOption(page, "destination:cards"),
        );

        const hoverCommandId = `card:${SEED_IDS.cardNote}`;
        const hoverOption = page
          .locator(`[data-palette-command="${hoverCommandId}"]`)
          .first();
        const hoverOptionCount = await hoverOption.count();
        if (hoverOptionCount > 0) {
          await hoverOption.hover();
        }
        checker.check(
          "expanded-palette-keyboard: hover selects option",
          hoverOptionCount > 0 &&
            (await waitForSelectedOption(page, hoverCommandId)),
          `count=${hoverOptionCount}`,
        );
        const hoverDescendant = await comboboxActiveDescendant(page);
        checker.check(
          "expanded-palette-keyboard: hover updates aria-activedescendant",
          hoverDescendant === `shell-palette-option-${hoverCommandId}`,
          `descendant=${String(hoverDescendant)}`,
        );

        const input = page.locator(".shell-palette-input").first();
        await page.keyboard.press("End");
        await waitForSelectedOption(page, lastOptionId);
        await input.fill("core-7");
        const coreMatch = await waitForOnlyPaletteOption(
          page,
          `task:${SEED_IDS.taskBuild}`,
        );
        const coreMatchCount = await page
          .locator("[data-palette-command]")
          .count();
        checker.check(
          "expanded-palette-keyboard: core-7 matches only CORE-7 task",
          coreMatch,
          `count=${coreMatchCount}`,
        );
        checker.check(
          "expanded-palette-keyboard: core-7 task is active",
          await waitForSelectedOption(page, `task:${SEED_IDS.taskBuild}`),
        );

        await input.fill("zzzz");
        checker.check(
          "expanded-palette-keyboard: zzzz shows empty status",
          await waitForEmptyPalette(page, "No results match."),
        );
        const emptyListboxCount = await page
          .locator("[data-command-palette] [role='listbox']")
          .count();
        const emptyStatusText = await readPaletteStatus(page);
        checker.check(
          "expanded-palette-keyboard: empty query hides listbox",
          emptyListboxCount === 0,
          `listboxes=${emptyListboxCount}`,
        );
        checker.check(
          "expanded-palette-keyboard: empty status text",
          emptyStatusText === "No results match.",
          `text=${JSON.stringify(emptyStatusText)}`,
        );

        await input.fill("");
        await waitForPaletteOptionCount(page, DEFAULT_SEED_OPTION_COUNT);
        await page.keyboard.press("End");
        await waitForSelectedOption(page, lastOptionId);
        await input.fill("settings");
        const resetSelected = await waitForSelectedOption(
          page,
          "destination:settings",
        );
        const resetDescendant = await comboboxActiveDescendant(page);
        checker.check(
          "expanded-palette-keyboard: query change resets active to first result",
          resetSelected &&
            resetDescendant === "shell-palette-option-destination:settings",
          `descendant=${String(resetDescendant)}`,
        );

        await input.fill("");
        await waitForPaletteOptionCount(page, DEFAULT_SEED_OPTION_COUNT);
        await page.keyboard.press("Escape");
        const closedByEscape = await waitForPaletteClosed(page);
        const focusRestored = await waitForRailFocus(page, "tasks");
        checker.check(
          "expanded-palette-keyboard: Escape closes palette",
          closedByEscape,
        );
        checker.check(
          "expanded-palette-keyboard: Escape restores focus to Tasks rail button",
          focusRestored,
        );

        await page.keyboard.press("Control+K");
        const reopened = await waitForPaletteDialog(page);
        checker.check(
          "expanded-palette-keyboard: Ctrl+K reopens palette",
          reopened,
        );
        if (reopened) {
          await page.mouse.click(4, 4);
        }
        const closedByBackdrop = await waitForPaletteClosed(page);
        checker.check(
          "expanded-palette-keyboard: backdrop click closes palette",
          reopened && closedByBackdrop,
        );
      },
    );

    // 2. Data availability with empty projects, tasks, and cards.
    await withApp(
      context,
      checker,
      "data-availability",
      { hubProjects: [], hubTasks: [], hubCards: [] },
      async ({ page }) => {
        checker.check(
          "data-availability: app shell renders",
          await waitForVisible(page, "[data-shell-view]"),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "data-availability: palette opens",
          await waitForPaletteDialog(page),
        );
        const optionCountReady = await waitForPaletteOptionCount(
          page,
          EMPTY_DATA_OPTION_COUNT,
        );
        const optionCount = await page
          .locator("[data-palette-command]")
          .count();
        checker.check(
          "data-availability: palette shows five base and six settings commands",
          optionCountReady && optionCount === EMPTY_DATA_OPTION_COUNT,
          `count=${optionCount}`,
        );
        for (const id of BASE_PALETTE_IDS) {
          const exists =
            (await page.locator(`[data-palette-command="${id}"]`).count()) > 0;
          checker.check(
            `data-availability: base option ${id} exists`,
            exists,
          );
        }
        for (const section of SETTINGS_SECTIONS) {
          const id = `settings-section:${section}`;
          const exists =
            (await page.locator(`[data-palette-command="${id}"]`).count()) > 0;
          const kind = await optionKind(page, id);
          checker.check(
            `data-availability: settings option ${id} exists`,
            exists && kind === "settings-section",
            `exists=${exists} kind=${String(kind)}`,
          );
        }
        const projectOptions = await page
          .locator('[data-palette-kind="project"]')
          .count();
        const taskOptions = await page
          .locator('[data-palette-kind="task"]')
          .count();
        const cardOptions = await page
          .locator('[data-palette-kind="card"]')
          .count();
        checker.check(
          "data-availability: no project options",
          projectOptions === 0,
          `count=${projectOptions}`,
        );
        checker.check(
          "data-availability: no task options",
          taskOptions === 0,
          `count=${taskOptions}`,
        );
        checker.check(
          "data-availability: no card options",
          cardOptions === 0,
          `count=${cardOptions}`,
        );
      },
    );

    // 3. Selecting a task command reconciles focus, filter, selection, and detail.
    await withApp(
      context,
      checker,
      "task-command-selection",
      {},
      async ({ page }) => {
        checker.check(
          "task-command-selection: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "task-command-selection: header focus starts on Core",
          await selectProjectFocus(page, SEED_IDS.projectCore),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "task-command-selection: palette opens",
          await waitForPaletteDialog(page),
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill("HARBOR-2");
        const match = await waitForOnlyPaletteOption(
          page,
          `task:${SEED_IDS.taskBlocked}`,
        );
        checker.check(
          "task-command-selection: HARBOR-2 matches only taskBlocked",
          match,
        );
        await waitForSelectedOption(page, `task:${SEED_IDS.taskBlocked}`);
        await page.keyboard.press("Enter");
        checker.check(
          "task-command-selection: view switches to Tasks",
          await waitForShellView(page, "tasks"),
        );
        const focusReconciled = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
        );
        checker.check(
          "task-command-selection: project focus reconciles to Harbor",
          focusReconciled === true,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          "task-command-selection: blocked filter is active",
          await waitForFilterPressed(page, "blocked"),
        );
        checker.check(
          "task-command-selection: out-of-scope CORE-7 row reconciled out of list",
          await waitForAbsent(
            page,
            taskRailRowSelector(SEED_IDS.taskBuild),
          ),
        );
        checker.check(
          "task-command-selection: HARBOR-2 row selected",
          await waitForRowSelected(page, SEED_IDS.taskBlocked),
        );
        checker.check(
          "task-command-selection: HARBOR-2 row visible in Tasks list",
          await waitForVisible(
            page,
            taskListRowSelector(SEED_IDS.taskBlocked),
          ),
        );
        checker.check(
          "task-command-selection: palette closed after selection",
          await waitForPaletteClosed(page),
        );
        checker.check(
          "task-command-selection: task detail modal visible",
          await waitForVisible(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "task-command-selection: detail shows blocked task title",
          await waitForDetailTitle(page, SEED_TEXT.taskBlockedTitle),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "task-command-selection: Escape closes task detail modal",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        checker.check(
          "task-command-selection: focus returns to HARBOR-2 rail row",
          await waitForActiveElement(
            page,
            taskRailRowSelector(SEED_IDS.taskBlocked),
          ),
        );
        checker.check(
          "task-command-selection: HARBOR-2 row remains visible after close",
          await waitForVisible(
            page,
            taskListRowSelector(SEED_IDS.taskBlocked),
          ),
        );
        checker.check(
          "task-command-selection: palette stays closed after modal Escape",
          await waitForPaletteClosed(page),
        );
      },
    );

    // 4. Selecting a card command opens the card from the open queue.
    await withApp(
      context,
      checker,
      "card-command-selection",
      {},
      async ({ page }) => {
        checker.check(
          "card-command-selection: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .click();
        checker.check(
          "card-command-selection: Tasks view opens first",
          await waitForShellView(page, "tasks"),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "card-command-selection: palette opens",
          await waitForPaletteDialog(page),
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill("Plan ready");
        const match = await waitForOnlyPaletteOption(
          page,
          `card:${SEED_IDS.cardNote}`,
        );
        checker.check(
          "card-command-selection: Plan ready matches only note card",
          match,
        );
        await waitForSelectedOption(page, `card:${SEED_IDS.cardNote}`);
        await page.keyboard.press("Enter");
        checker.check(
          "card-command-selection: view switches to Cards",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "card-command-selection: note card is active open card",
          await waitForActiveCard(page, SEED_IDS.cardNote, false),
        );
        checker.check(
          "card-command-selection: card detail modal visible",
          await waitForVisible(page, '[data-detail-modal="card"]'),
        );
        checker.check(
          "card-command-selection: note card shows title",
          await waitForCardTitle(
            page,
            SEED_IDS.cardNote,
            SEED_TEXT.cardNoteTitle,
          ),
        );
        const row = page
          .locator(cardListRowSelector(SEED_IDS.cardNote))
          .first();
        const rowCount = await row.count();
        const rowHistoryAttr =
          rowCount > 0 ? await row.getAttribute("data-card-history") : "missing";
        const modalHost = page
          .locator(
            `[data-detail-modal="card"] .card-host[data-card-id="${SEED_IDS.cardNote}"]`,
          )
          .first();
        const modalHostCount = await modalHost.count();
        const modalHistoryAttr =
          modalHostCount > 0
            ? await modalHost.getAttribute("data-card-history")
            : "missing";
        checker.check(
          "card-command-selection: note card has no history marker",
          rowCount > 0 &&
            rowHistoryAttr === null &&
            modalHostCount > 0 &&
            modalHistoryAttr === null,
          `row=${rowCount}:${String(rowHistoryAttr)} modal=${modalHostCount}:${String(modalHistoryAttr)}`,
        );
        checker.check(
          "card-command-selection: palette closed after selection",
          await waitForPaletteClosed(page),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "card-command-selection: Escape closes card detail modal",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        checker.check(
          "card-command-selection: focus returns to note card rail row",
          await waitForActiveElement(
            page,
            cardRailRowSelector(SEED_IDS.cardNote),
          ),
        );
        checker.check(
          "card-command-selection: note card row remains visible after close",
          await waitForVisible(page, cardListRowSelector(SEED_IDS.cardNote)),
        );
        checker.check(
          "card-command-selection: note card selection cleared after close",
          await waitForRowDeselected(
            page,
            cardListRowSelector(SEED_IDS.cardNote),
          ),
        );
        checker.check(
          "card-command-selection: palette stays closed after modal Escape",
          await waitForPaletteClosed(page),
        );
      },
    );

    // 5. Selecting a project command sets project focus.
    await withApp(
      context,
      checker,
      "project-command-selection",
      {},
      async ({ page }) => {
        checker.check(
          "project-command-selection: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "project-command-selection: palette opens",
          await waitForPaletteDialog(page),
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill("Project: Harbor");
        const match = await waitForOnlyPaletteOption(
          page,
          `project:${SEED_IDS.projectHarbor}`,
        );
        checker.check(
          "project-command-selection: Project: Harbor matches Harbor project",
          match,
        );
        const option = page
          .locator(`[data-palette-command="project:${SEED_IDS.projectHarbor}"]`)
          .first();
        if ((await option.count()) > 0) {
          await option.click();
        }
        checker.check(
          "project-command-selection: view switches to Tasks",
          await waitForShellView(page, "tasks"),
        );
        const focusHarbor = await waitForCondition(
          page,
          async () =>
            (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
        );
        checker.check(
          "project-command-selection: header project focus is Harbor",
          focusHarbor === true,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          "project-command-selection: palette closed after selection",
          await waitForPaletteClosed(page),
        );
      },
    );

    // 6. Selecting a settings section command opens that settings section.
    await withApp(
      context,
      checker,
      "settings-section-command-selection",
      {},
      async ({ page }) => {
        checker.check(
          "settings-section-command-selection: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "settings-section-command-selection: palette opens",
          await waitForPaletteDialog(page),
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill("Model roles");
        const match = await waitForOnlyPaletteOption(
          page,
          "settings-section:modelRoles",
        );
        checker.check(
          "settings-section-command-selection: Model roles matches modelRoles section",
          match,
        );
        await waitForSelectedOption(page, "settings-section:modelRoles");
        await page.keyboard.press("Enter");
        checker.check(
          "settings-section-command-selection: view switches to Settings",
          await waitForShellView(page, "settings"),
        );
        checker.check(
          "settings-section-command-selection: modelRoles section active",
          await waitForSettingsSection(page, "modelRoles"),
        );
        const tab = page.locator('[data-settings-tab="modelRoles"]').first();
        const panel = page.locator('[data-settings-panel="modelRoles"]').first();
        const tabSelected =
          (await tab.count()) > 0
            ? await tab.getAttribute("aria-selected")
            : null;
        const panelVisible =
          (await panel.count()) > 0 && (await panel.isVisible());
        const sectionAttr = await page
          .locator('section[data-shell-destination="settings"]')
          .first()
          .getAttribute("data-settings-section");
        checker.check(
          "settings-section-command-selection: modelRoles tab selected",
          tabSelected === "true",
          `aria-selected=${String(tabSelected)}`,
        );
        checker.check(
          "settings-section-command-selection: modelRoles panel visible",
          panelVisible,
        );
        checker.check(
          "settings-section-command-selection: settings section attribute",
          sectionAttr === "modelRoles",
          `section=${String(sectionAttr)}`,
        );
        checker.check(
          "settings-section-command-selection: palette closed after selection",
          await waitForPaletteClosed(page),
        );
      },
    );

    // 7. Selecting a card command opens a History card in the history queue.
    const paletteCardFixtures = [
      buildPaletteCardFixture({
        id: PALETTE_OPEN_CARD_ID,
        revisionId: PALETTE_OPEN_CARD_REVISION_ID,
        title: PALETTE_OPEN_CARD_TITLE,
        status: "open",
        author: "mind",
        createdAt: "2026-12-16T17:20:00.000Z",
      }),
      buildPaletteCardFixture({
        id: PALETTE_HISTORY_CARD_ID,
        revisionId: PALETTE_HISTORY_CARD_REVISION_ID,
        title: PALETTE_HISTORY_CARD_TITLE,
        status: "answered",
        author: "host",
        createdAt: "2026-12-16T17:10:00.000Z",
        closedAt: "2026-12-16T17:30:00.000Z",
      }),
    ];
    const paletteCardOptions: AppPageOptions = {
      hubCards: paletteCardFixtures.map((fixture) => fixture.snapshot),
      cardDetails: Object.fromEntries(
        paletteCardFixtures.map((fixture) => [
          fixture.snapshot.id,
          fixture.detail,
        ]),
      ),
      cardRevisions: Object.fromEntries(
        paletteCardFixtures.map((fixture) => [
          fixture.revisionKey,
          fixture.revision,
        ]),
      ),
    };
    await withApp(
      context,
      checker,
      "history-card-command-selection",
      paletteCardOptions,
      async ({ page }) => {
        checker.check(
          "history-card-command-selection: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "history-card-command-selection: palette opens",
          await waitForPaletteDialog(page),
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill(PALETTE_HISTORY_CARD_TITLE);
        const match = await waitForOnlyPaletteOption(
          page,
          `card:${PALETTE_HISTORY_CARD_ID}`,
        );
        checker.check(
          "history-card-command-selection: title matches only history card",
          match,
        );
        await waitForSelectedOption(page, `card:${PALETTE_HISTORY_CARD_ID}`);
        await page.keyboard.press("Enter");
        checker.check(
          "history-card-command-selection: shell view is Cards",
          await waitForShellView(page, "cards"),
        );
        const historyTogglePressed = await waitForCondition(
          page,
          async () => {
            const toggle = page.locator("[data-history-toggle]").first();
            if ((await toggle.count()) === 0 || !(await toggle.isVisible())) {
              return false;
            }
            return (await toggle.getAttribute("aria-pressed")) === "true";
          },
        );
        checker.check(
          "history-card-command-selection: history mode toggle pressed",
          historyTogglePressed === true,
        );
        checker.check(
          "history-card-command-selection: history card active in history queue",
          await waitForActiveCard(page, PALETTE_HISTORY_CARD_ID, true),
        );
        checker.check(
          "history-card-command-selection: out-of-scope open card excluded from history list",
          await waitForAbsent(page, cardRailRowSelector(PALETTE_OPEN_CARD_ID)),
        );
        checker.check(
          "history-card-command-selection: card detail modal visible",
          await waitForVisible(page, '[data-detail-modal="card"]'),
        );
        checker.check(
          "history-card-command-selection: history card title matches",
          await waitForCardTitle(
            page,
            PALETTE_HISTORY_CARD_ID,
            PALETTE_HISTORY_CARD_TITLE,
          ),
        );
        const row = page
          .locator(cardListRowSelector(PALETTE_HISTORY_CARD_ID))
          .first();
        const rowCount = await row.count();
        const rowHistoryAttr =
          rowCount > 0 ? await row.getAttribute("data-card-history") : "missing";
        const modalHost = page
          .locator(
            `[data-detail-modal="card"] .card-host[data-card-id="${PALETTE_HISTORY_CARD_ID}"]`,
          )
          .first();
        const modalHostCount = await modalHost.count();
        const modalHistoryAttr =
          modalHostCount > 0
            ? await modalHost.getAttribute("data-card-history")
            : "missing";
        checker.check(
          "history-card-command-selection: history card has history marker",
          rowCount > 0 &&
            rowHistoryAttr === "true" &&
            modalHostCount > 0 &&
            modalHistoryAttr === "true",
          `row=${rowCount}:${String(rowHistoryAttr)} modal=${modalHostCount}:${String(modalHistoryAttr)}`,
        );
        checker.check(
          "history-card-command-selection: palette closed after selection",
          await waitForPaletteClosed(page),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "history-card-command-selection: Escape closes card detail modal",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        checker.check(
          "history-card-command-selection: focus returns to history card rail row",
          await waitForActiveElement(
            page,
            cardRailRowSelector(PALETTE_HISTORY_CARD_ID),
          ),
        );
        checker.check(
          "history-card-command-selection: history card row remains visible after close",
          await waitForVisible(
            page,
            cardListRowSelector(PALETTE_HISTORY_CARD_ID),
          ),
        );
        checker.check(
          "history-card-command-selection: history card selection cleared after close",
          await waitForRowDeselected(
            page,
            cardListRowSelector(PALETTE_HISTORY_CARD_ID),
          ),
        );
        checker.check(
          "history-card-command-selection: history row remains in history queue after close",
          (await page
            .locator(cardListRowSelector(PALETTE_HISTORY_CARD_ID))
            .first()
            .getAttribute("data-card-history")) === "true",
        );
        checker.check(
          "history-card-command-selection: palette stays closed after modal Escape",
          await waitForPaletteClosed(page),
        );
      },
    );

    // 8. Settings destination command selected from the palette opens Settings.
    await withApp(
      context,
      checker,
      "settings-destination-command",
      {},
      async ({ page }) => {
        checker.check(
          "settings-destination-command: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "settings-destination-command: palette opens",
          await waitForPaletteDialog(page),
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill("Settings");
        checker.check(
          "settings-destination-command: Settings destination command selected",
          await waitForSelectedOption(page, "destination:settings"),
        );
        await page.keyboard.press("Enter");
        checker.check(
          "settings-destination-command: palette closes after selection",
          await waitForPaletteClosed(page),
        );
        checker.check(
          "settings-destination-command: Settings destination opens",
          await waitForShellView(page, "settings"),
        );
        checker.check(
          "settings-destination-command: Settings dialog visible",
          await waitForSettingsDialog(page),
        );
        checker.check(
          "settings-destination-command: general section active",
          await waitForSettingsSection(page, "general"),
        );
        checker.check(
          "settings-destination-command: Settings rail item active",
          await waitForActiveRail(page, "settings"),
        );
        checker.check(
          "settings-destination-command: underlying Cards destination preserved",
          await waitForVisible(page, '[data-shell-destination="cards"]'),
        );
        checker.check(
          "settings-destination-command: underlying Cards list preserved",
          await waitForVisible(page, "[data-cards-list]"),
        );
        checker.check(
          "settings-destination-command: focus enters Settings dialog",
          await waitForSettingsFocus(page),
        );
      },
    );

    // 9. Palette stacks above Settings; section stays, destination navigates.
    await withApp(
      context,
      checker,
      "settings-palette-stacking",
      {},
      async ({ page }) => {
        checker.check(
          "settings-palette-stacking: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="settings"]')
          .first()
          .click();
        checker.check(
          "settings-palette-stacking: Settings dialog opens",
          (await waitForShellView(page, "settings")) &&
            (await waitForSettingsDialog(page)),
        );
        checker.check(
          "settings-palette-stacking: focus starts inside Settings dialog",
          await waitForSettingsFocus(page),
        );
        await page.keyboard.press("Control+K");
        checker.check(
          "settings-palette-stacking: palette opens above Settings",
          await waitForPaletteDialog(page),
        );
        const stackResult = await waitForCondition(page, async () => {
          const snapshot = await readSettingsPaletteStack(page);
          return snapshot.paletteVisible &&
            snapshot.paletteTopmostAtCenter &&
            snapshot.paletteFocused &&
            !snapshot.paletteInert &&
            snapshot.settingsVisible &&
            snapshot.settingsInert
            ? snapshot
            : false;
        });
        checker.check(
          "settings-palette-stacking: palette is topmost at center, focused, and Settings dialog is inert behind",
          stackResult !== null,
          JSON.stringify(stackResult),
        );
        const paletteInputFocused =
          (await waitForCondition(
            page,
            async () => await isPaletteInputFocused(page),
            1500,
          )) === true;
        checker.check(
          "settings-palette-stacking: focus moves into palette input",
          paletteInputFocused,
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill("Providers");
        checker.check(
          "settings-palette-stacking: Providers section command matched",
          await waitForOnlyPaletteOption(page, "settings-section:providers"),
        );
        await waitForSelectedOption(page, "settings-section:providers");
        await page.keyboard.press("Enter");
        checker.check(
          "settings-palette-stacking: palette closes after section command",
          await waitForPaletteClosed(page),
        );
        checker.check(
          "settings-palette-stacking: Settings stays open on section command",
          (await waitForShellView(page, "settings")) &&
            (await waitForSettingsDialog(page)),
        );
        checker.check(
          "settings-palette-stacking: providers section active",
          await waitForSettingsSection(page, "providers"),
        );
        checker.check(
          "settings-palette-stacking: Settings rail item remains active",
          await waitForActiveRail(page, "settings"),
        );
        await page.keyboard.press("Control+K");
        checker.check(
          "settings-palette-stacking: palette reopens over Settings",
          await waitForPaletteDialog(page),
        );
        const secondInput = page.locator(".shell-palette-input").first();
        await secondInput.fill("Tasks");
        checker.check(
          "settings-palette-stacking: Tasks destination command matched",
          await waitForOnlyPaletteOption(page, "destination:tasks"),
        );
        await waitForSelectedOption(page, "destination:tasks");
        await page.keyboard.press("Enter");
        checker.check(
          "settings-palette-stacking: palette closes after destination command",
          await waitForPaletteClosed(page),
        );
        checker.check(
          "settings-palette-stacking: destination command closes Settings dialog",
          await waitForAbsent(page, "[data-settings-dialog]"),
        );
        checker.check(
          "settings-palette-stacking: destination command navigates to Tasks",
          await waitForShellView(page, "tasks"),
        );
        checker.check(
          "settings-palette-stacking: Tasks rail item active",
          await waitForActiveRail(page, "tasks"),
        );
      },
    );

    // 10. Escape closes the palette above Settings before closing Settings.
    await withApp(
      context,
      checker,
      "settings-palette-escape",
      {},
      async ({ page }) => {
        checker.check(
          "settings-palette-escape: app opens on Cards",
          await waitForShellView(page, "cards"),
        );
        await page
          .locator('button[data-shell-destination="cards"]')
          .first()
          .focus();
        await page.keyboard.press("Control+K");
        checker.check(
          "settings-palette-escape: palette opens",
          await waitForPaletteDialog(page),
        );
        const input = page.locator(".shell-palette-input").first();
        await input.fill("Settings");
        await waitForSelectedOption(page, "destination:settings");
        await page.keyboard.press("Enter");
        checker.check(
          "settings-palette-escape: Settings opens from palette",
          (await waitForPaletteClosed(page)) &&
            (await waitForShellView(page, "settings")) &&
            (await waitForSettingsDialog(page)),
        );
        checker.check(
          "settings-palette-escape: focus inside Settings dialog before palette",
          await waitForSettingsFocus(page),
        );
        await page.keyboard.press("Control+K");
        checker.check(
          "settings-palette-escape: palette opens above Settings",
          await waitForPaletteDialog(page),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "settings-palette-escape: Escape closes palette first",
          await waitForPaletteClosed(page),
        );
        checker.check(
          "settings-palette-escape: Settings dialog stays visible and active",
          (await waitForSettingsDialog(page)) &&
            (await waitForShellView(page, "settings")) &&
            (await waitForActiveRail(page, "settings")) &&
            (await waitForSettingsFocus(page)),
        );
        await page.keyboard.press("Escape");
        checker.check(
          "settings-palette-escape: second Escape closes Settings",
          await waitForAbsent(page, "[data-settings-dialog]"),
        );
        checker.check(
          "settings-palette-escape: prior Cards destination restored",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "settings-palette-escape: Cards rail item active",
          await waitForActiveRail(page, "cards"),
        );
      },
    );

    return checker.report;
  },
};
