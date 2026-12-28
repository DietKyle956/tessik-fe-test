import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import { SEED_IDS } from "../lib/seed";
import type {
  AppPageHandle,
  AppPageOptions,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
} from "../lib/types";

const POLL_INTERVAL_MS = 40;
const WAIT_TIMEOUT_MS = 5000;

const NARROW_VIEWPORT = { width: 820, height: 768 };

type BorderSide = "top" | "right" | "bottom" | "left";

interface ColorTokens {
  strong: string;
  subtle: string;
  accent: string;
  error: string;
  canvas: string;
  panel: string;
  elevated: string;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface BorderInfo {
  found: boolean;
  visible: boolean;
  top: string;
  right: string;
  bottom: string;
  left: string;
  width: string;
  widths: Record<BorderSide, string>;
  color: string;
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

function parseRgb(color: string): RgbColor | null {
  const match =
    /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,\s/]\s*([0-9.]+%?))?\s*\)$/i.exec(
      color.trim(),
    );
  if (match === null) {
    return null;
  }
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const alphaPart = match[4];
  const a =
    alphaPart === undefined
      ? 1
      : alphaPart.endsWith("%")
        ? Number(alphaPart.slice(0, -1)) / 100
        : Number(alphaPart);
  if (
    !Number.isFinite(r) ||
    !Number.isFinite(g) ||
    !Number.isFinite(b) ||
    !Number.isFinite(a)
  ) {
    return null;
  }
  return { r, g, b, a };
}

function relativeLuminance(color: RgbColor): number {
  const linearize = (channel: number): number => {
    const normalized = channel / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  return (
    0.2126 * linearize(color.r) +
    0.7152 * linearize(color.g) +
    0.0722 * linearize(color.b)
  );
}

function contrastRatio(foreground: string, background: string): number | null {
  const fg = parseRgb(foreground);
  const bg = parseRgb(background);
  if (fg === null || bg === null) {
    return null;
  }
  const fgLuminance = relativeLuminance(fg);
  const bgLuminance = relativeLuminance(bg);
  const lighter = Math.max(fgLuminance, bgLuminance);
  const darker = Math.min(fgLuminance, bgLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

async function readTokens(page: Page): Promise<ColorTokens> {
  return await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.position = "absolute";
    probe.style.width = "1px";
    probe.style.height = "1px";
    probe.style.visibility = "hidden";
    document.body.appendChild(probe);
    const resolve = (token: string): string => {
      probe.style.borderTop = `1px solid var(${token})`;
      return getComputedStyle(probe).borderTopColor;
    };
    const resolveSurface = (token: string): string => {
      probe.style.backgroundColor = `var(${token})`;
      return getComputedStyle(probe).backgroundColor;
    };
    const tokens = {
      strong: resolve("--border-strong"),
      subtle: resolve("--border-subtle"),
      accent: resolve("--accent-primary"),
      error: resolve("--state-error"),
      canvas: resolveSurface("--surface-canvas"),
      panel: resolveSurface("--surface-panel"),
      elevated: resolveSurface("--surface-elevated"),
    };
    probe.remove();
    return tokens;
  });
}

function checkTokens(checker: Checker, tokens: ColorTokens): void {
  checker.check(
    "control-boundary: --border-strong resolves to rgb(122, 120, 115)",
    tokens.strong === "rgb(122, 120, 115)",
    `got ${tokens.strong}`,
  );
  checker.check(
    "control-boundary: --border-subtle resolves to rgb(52, 51, 49)",
    tokens.subtle === "rgb(52, 51, 49)",
    `got ${tokens.subtle}`,
  );
  checker.check(
    "control-boundary: --accent-primary resolves",
    tokens.accent.length > 0,
    `got ${tokens.accent}`,
  );
  checker.check(
    "control-boundary: --state-error resolves",
    tokens.error.length > 0,
    `got ${tokens.error}`,
  );

  const surfaces: Array<[string, string]> = [
    ["--surface-canvas", tokens.canvas],
    ["--surface-panel", tokens.panel],
    ["--surface-elevated", tokens.elevated],
  ];
  for (const [name, value] of surfaces) {
    const parsed = parseRgb(value);
    checker.check(
      `control-boundary: ${name} resolves`,
      parsed !== null && parsed.a > 0,
      `got ${value}`,
    );
  }

  for (const [name, value] of surfaces) {
    const ratio = contrastRatio(tokens.strong, value);
    checker.check(
      `control-boundary: --border-strong contrast against ${name} is >= 3:1`,
      ratio !== null && ratio >= 3,
      ratio === null
        ? `unable to parse ${tokens.strong} against ${value}`
        : `ratio=${ratio.toFixed(2)}:1`,
    );
  }
}

async function resolveTokens(
  page: Page,
  checker: Checker,
): Promise<ColorTokens> {
  const tokens = await readTokens(page);
  checkTokens(checker, tokens);
  return tokens;
}

async function readBorder(page: Page, selector: string): Promise<BorderInfo> {
  return await page.evaluate((target) => {
    const element = document.querySelector(target);
    if (!(element instanceof HTMLElement)) {
      return {
        found: false,
        visible: false,
        top: "",
        right: "",
        bottom: "",
        left: "",
        width: "",
        widths: { top: "", right: "", bottom: "", left: "" },
        color: "",
      };
    }
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const visible =
      rect.width > 0 &&
      rect.height > 0 &&
      style.display !== "none" &&
      style.visibility !== "hidden";
    return {
      found: true,
      visible,
      top: style.borderTopColor,
      right: style.borderRightColor,
      bottom: style.borderBottomColor,
      left: style.borderLeftColor,
      width: style.borderTopWidth,
      widths: {
        top: style.borderTopWidth,
        right: style.borderRightWidth,
        bottom: style.borderBottomWidth,
        left: style.borderLeftWidth,
      },
      color: style.borderTopColor,
    };
  }, selector);
}

async function waitForBorderColor(
  page: Page,
  selector: string,
  side: BorderSide,
  expected: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const info = await readBorder(page, selector);
    if (!info.found || !info.visible) {
      return false;
    }
    return info[side] === expected;
  });
  return result === true;
}

function checkBorder(
  checker: Checker,
  label: string,
  info: BorderInfo,
  expected: string,
  tokenName: string,
  options: { sides?: BorderSide[]; width?: boolean } = {},
): void {
  const sides = options.sides ?? ["top"];
  checker.check(
    `control-boundary: ${label} is present`,
    info.found && info.visible,
    JSON.stringify({ found: info.found, visible: info.visible }),
  );
  const actualColors = sides
    .map((side) => `${side}=${info[side]}`)
    .join(", ");
  checker.check(
    `control-boundary: ${label} border is ${tokenName}`,
    info.found && sides.every((side) => info[side] === expected),
    `expected ${expected} on ${sides.join("/")}, got ${actualColors}`,
  );
  if (options.width !== false) {
    const actualWidths = sides
      .map((side) => `${side}=${info.widths[side]}`)
      .join(", ");
    checker.check(
      `control-boundary: ${label} border is 1px`,
      info.found && sides.every((side) => info.widths[side] === "1px"),
      `expected 1px on ${sides.join("/")}, got ${actualWidths}`,
    );
  }
}

async function checkSelectorBorder(
  page: Page,
  checker: Checker,
  label: string,
  selector: string,
  expected: string,
  tokenName: string,
  options: { sides?: BorderSide[]; width?: boolean } = {},
): Promise<void> {
  await waitForVisible(page, selector);
  const info = await readBorder(page, selector);
  checkBorder(checker, label, info, expected, tokenName, options);
}

async function readEffectiveBackground(
  page: Page,
  selector: string,
  fallback: string,
): Promise<string> {
  return await page.evaluate(
    ({ target, fallbackColor }) => {
      const element = document.querySelector(target);
      if (!(element instanceof HTMLElement)) {
        return fallbackColor;
      }
      const isOpaque = (color: string): boolean => {
        const match = /^rgba?\(([^)]+)\)$/i.exec(color.trim());
        if (match === null) {
          return false;
        }
        const parts = match[1].split(/[\s,/]+/).filter((part) => part.length > 0);
        if (parts.length < 3) {
          return false;
        }
        if (parts.length < 4) {
          return true;
        }
        const alphaRaw = parts[3];
        const alpha = alphaRaw.endsWith("%")
          ? Number(alphaRaw.slice(0, -1)) / 100
          : Number(alphaRaw);
        return Number.isFinite(alpha) && alpha >= 1;
      };
      let current: Element | null = element;
      while (current !== null) {
        const background = getComputedStyle(current).backgroundColor;
        if (isOpaque(background)) {
          return background;
        }
        current = current.parentElement;
      }
      return fallbackColor;
    },
    { target: selector, fallbackColor: fallback },
  );
}

async function checkControlContrast(
  page: Page,
  checker: Checker,
  label: string,
  selector: string,
  tokens: ColorTokens,
): Promise<void> {
  await waitForVisible(page, selector);
  const info = await readBorder(page, selector);
  const background = await readEffectiveBackground(
    page,
    selector,
    tokens.panel,
  );
  const ratio = contrastRatio(info.color, background);
  checker.check(
    `control-boundary: ${label} border contrast against effective background is >= 3:1`,
    info.found && info.visible && ratio !== null && ratio >= 3,
    ratio === null
      ? `border=${JSON.stringify(info.color)} background=${JSON.stringify(background)}`
      : `border=${info.color} background=${background} ratio=${ratio.toFixed(2)}:1`,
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

async function openTaskDetail(page: Page): Promise<boolean> {
  await waitForVisible(page, "[data-tasks-stage]");
  const preferredSelector = `button[data-task-id="${SEED_IDS.taskBuild}"]`;
  const preferred = page.locator(preferredSelector).first();
  const preferredVisible = await waitForVisible(page, preferredSelector);
  if (preferredVisible && (await preferred.count()) > 0) {
    await preferred.click();
  } else {
    await page.locator("button[data-task-id]:visible").first().click();
  }
  const modalReady = await waitForVisible(page, '[data-detail-modal="task"]');
  return modalReady && (await waitForVisible(page, "[data-task-detail]"));
}

async function readSelectedTaskId(page: Page): Promise<string | null> {
  return await page.evaluate(
    () =>
      document
        .querySelector("button[data-task-id][data-task-selected]")
        ?.getAttribute("data-task-id") ?? null,
  );
}

async function taskRowHasFocus(page: Page, taskId: string): Promise<boolean> {
  return await page.evaluate((id: string) => {
    const active = document.activeElement;
    return (
      active instanceof HTMLElement &&
      active.matches(`button[data-task-id="${id}"]`)
    );
  }, taskId);
}

function buildActivityBorderEvents() {
  return {
    events: [
      {
        seq: 1,
        type: "card_created",
        actor: { kind: "host" },
        createdAt: "2026-12-16T12:00:00.000Z",
        refs: {
          projectId: SEED_IDS.projectCore,
          taskId: null,
          droneId: null,
          cardId: SEED_IDS.cardDecision,
          sessionId: null,
        },
        payload: {
          cardId: SEED_IDS.cardDecision,
          status: "open",
        },
      },
      {
        seq: 2,
        type: "card_created",
        actor: { kind: "mind" },
        createdAt: "2026-12-15T12:00:00.000Z",
        refs: {
          projectId: null,
          taskId: null,
          droneId: null,
          cardId: null,
          sessionId: null,
        },
        payload: {
          cardTitle: "Older border activity event",
          status: "open",
        },
      },
    ],
  };
}

export const controlBoundarySuite: BrowserSuite = {
  name: "control-boundary",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("control-boundary");

    // 1. Header/shell and Cards controls at the default 1440x900 viewport.
    await withApp(
      context,
      checker,
      "header-shell-and-cards",
      {},
      async ({ page }) => {
        checker.check(
          "control-boundary: cards view visible",
          await waitForShellView(page, "cards"),
        );
        checker.check(
          "control-boundary: cards stage visible",
          await waitForVisible(page, "[data-cards-stage]"),
        );
        const tokens = await resolveTokens(page, checker);

        await checkSelectorBorder(
          page,
          checker,
          "select[data-project-focus]",
          "select[data-project-focus]",
          tokens.strong,
          "border-strong",
        );
        await checkControlContrast(
          page,
          checker,
          "select[data-project-focus]",
          "select[data-project-focus]",
          tokens,
        );

        await waitForVisible(page, "button[data-open-conversation]");
        const conversationPressed = await page
          .locator("button[data-open-conversation]")
          .first()
          .getAttribute("aria-pressed");
        checker.check(
          "control-boundary: button[data-open-conversation] is resting",
          conversationPressed === "false",
          `aria-pressed=${JSON.stringify(conversationPressed)}`,
        );
        await checkSelectorBorder(
          page,
          checker,
          "button[data-open-conversation]",
          "button[data-open-conversation]",
          tokens.strong,
          "border-strong",
        );
        await checkControlContrast(
          page,
          checker,
          "button[data-open-conversation]",
          "button[data-open-conversation]",
          tokens,
        );

        await checkSelectorBorder(
          page,
          checker,
          'button[data-shell-destination="cards"]',
          'button[data-shell-destination="cards"]',
          tokens.strong,
          "border-strong",
        );

        await checkSelectorBorder(
          page,
          checker,
          ".shell-header",
          ".shell-header",
          tokens.subtle,
          "border-subtle",
          { sides: ["bottom"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          ".shell-rail",
          ".shell-rail",
          tokens.subtle,
          "border-subtle",
          { sides: ["right"] },
        );

        // Cards rail controls and list.
        await checkSelectorBorder(
          page,
          checker,
          ".cards-history-toggle",
          ".cards-history-toggle",
          tokens.strong,
          "border-strong",
        );
        await checkControlContrast(
          page,
          checker,
          ".cards-history-toggle",
          ".cards-history-toggle",
          tokens,
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-card-find-open]",
          "[data-card-find-open]",
          tokens.strong,
          "border-strong",
        );

        await page.locator("[data-card-find-open]").first().click();
        await waitForVisible(page, "[data-card-find-input]");
        await checkSelectorBorder(
          page,
          checker,
          ".cards-find",
          ".cards-find",
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-card-find-input]",
          "[data-card-find-input]",
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-find-close]",
          "[data-find-close]",
          tokens.strong,
          "border-strong",
        );
        await page.locator("[data-find-close]").first().click();
        checker.check(
          "control-boundary: card find closes",
          await waitForAbsent(page, "[data-card-find-input]"),
        );

        checker.check(
          "control-boundary: cards list visible",
          await waitForVisible(page, "[data-cards-list]"),
        );
        await waitForVisible(
          page,
          "button[data-card-row][data-card-id][data-card-kind]",
        );
        // Clearing the find input shifts the list back under the pointer;
        // park the mouse away so the rail rows are checked at rest.
        await page.mouse.move(0, 0);
        // Wait for the hover border transition to settle before checking.
        await waitForCondition(page, () =>
          page.evaluate((subtle) => {
            const rows = document.querySelectorAll(
              "button[data-card-row][data-card-id][data-card-kind]",
            );
            if (rows.length === 0) {
              return false;
            }
            return Array.from(rows).every(
              (row) =>
                row instanceof HTMLElement &&
                getComputedStyle(row).borderTopColor === subtle,
            );
          }, tokens.subtle),
        );
        checker.check(
          "control-boundary: cards modal closed initially",
          (await page.locator('[data-detail-modal="card"]').count()) === 0,
        );
        await checkSelectorBorder(
          page,
          checker,
          ".rail-row",
          "button[data-card-row][data-card-id][data-card-kind]",
          tokens.subtle,
          "border-subtle",
          { sides: ["top", "right", "bottom", "left"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          ".rail-row-type",
          ".rail-row-type",
          tokens.subtle,
          "border-subtle",
        );

        const decisionRowSelector = `button[data-card-row][data-card-id="${SEED_IDS.cardDecision}"]`;
        await waitForVisible(page, decisionRowSelector);
        await page.locator(decisionRowSelector).first().click();
        checker.check(
          "control-boundary: decision card modal opens",
          await waitForVisible(page, '[data-detail-modal="card"]'),
        );
        checker.check(
          "control-boundary: card modal is a labelled dialog",
          await page.evaluate(() => {
            const modal = document.querySelector(
              '[data-detail-modal="card"]',
            );
            if (!(modal instanceof HTMLElement)) {
              return false;
            }
            const labelledBy = modal.getAttribute("aria-labelledby");
            const title =
              labelledBy === null
                ? null
                : document.getElementById(labelledBy);
            return (
              modal.getAttribute("role") === "dialog" &&
              modal.getAttribute("aria-modal") === "true" &&
              title !== null &&
              title.matches("h2[data-card-title]")
            );
          }),
        );
        await page.mouse.move(0, 0);
        checker.check(
          "control-boundary: decision rail row is current",
          (await page
            .locator(decisionRowSelector)
            .first()
            .getAttribute("aria-current")) === "true",
        );
        await waitForBorderColor(
          page,
          decisionRowSelector,
          "top",
          tokens.accent,
        );
        await checkSelectorBorder(
          page,
          checker,
          ".rail-row-current",
          decisionRowSelector,
          tokens.accent,
          "accent-primary",
        );
        checker.check(
          "control-boundary: decision card host visible",
          await waitForVisible(
            page,
            `.card-host[data-card-id="${SEED_IDS.cardDecision}"]`,
          ),
        );

        await checkSelectorBorder(
          page,
          checker,
          "button[data-project-chip]",
          "button[data-project-chip]",
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          "button[data-scope-task]",
          "button[data-scope-task]",
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          '[data-card-action="action_retry"]',
          '[data-card-action="action_retry"]',
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          '[data-card-action="action_wait"]',
          '[data-card-action="action_wait"]',
          tokens.accent,
          "accent-primary",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-card-withdraw]",
          "[data-card-withdraw]",
          tokens.error,
          "state-error",
        );

        await waitForVisible(page, '[data-card-disclosure="replies"]');
        await checkSelectorBorder(
          page,
          checker,
          '[data-card-disclosure="replies"]',
          '[data-card-disclosure="replies"]',
          tokens.subtle,
          "border-subtle",
          { sides: ["top"] },
        );
        const repliesOpen = await page.evaluate(() => {
          const disclosure = document.querySelector(
            '[data-card-disclosure="replies"]',
          );
          return disclosure instanceof HTMLDetailsElement && disclosure.open;
        });
        if (!repliesOpen) {
          await page
            .locator('[data-card-disclosure="replies"] summary')
            .first()
            .click();
        }
        await waitForVisible(page, "[data-reply-input]");
        await checkSelectorBorder(
          page,
          checker,
          "textarea[data-reply-input]",
          "textarea[data-reply-input]",
          tokens.strong,
          "border-strong",
        );

        await checkSelectorBorder(
          page,
          checker,
          ".cards-stage",
          ".cards-stage",
          tokens.subtle,
          "border-subtle",
        );
        await checkSelectorBorder(
          page,
          checker,
          ".card-footer",
          "footer.card-footer[data-card-footer]",
          tokens.subtle,
          "border-subtle",
          { sides: ["top"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          ".card-section",
          ".card-host .card-section",
          tokens.subtle,
          "border-subtle",
          { sides: ["top"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          ".card-chip[data-card-chip]",
          ".card-chip[data-card-chip]",
          tokens.accent,
          "accent-primary",
        );
        await checkSelectorBorder(
          page,
          checker,
          ".card-chip[data-card-status]",
          ".card-chip[data-card-status]",
          tokens.subtle,
          "border-subtle",
        );
        await checkSelectorBorder(
          page,
          checker,
          ".card-body-preview",
          "[data-card-body]",
          tokens.subtle,
          "border-subtle",
        );

        await page.locator("[data-detail-modal-close]").first().click();
        checker.check(
          "control-boundary: card modal closes",
          await waitForAbsent(page, '[data-detail-modal="card"]'),
        );
        const focusReturned = await waitForCondition(page, () =>
          page.evaluate((cardId) => {
            const row = document.querySelector(
              `button[data-card-row][data-card-id="${cardId}"]`,
            );
            return (
              row instanceof HTMLElement && document.activeElement === row
            );
          }, SEED_IDS.cardDecision),
        );
        checker.check(
          "control-boundary: closing card modal returns focus to originating rail row",
          focusReturned === true,
        );
        checker.check(
          "control-boundary: rail row is no longer current after close",
          (await page
            .locator(`${decisionRowSelector}[aria-current="true"]`)
            .count()) === 0,
        );
      },
    );

    // 2. Tasks controls.
    await withApp(
      context,
      checker,
      "tasks-controls",
      {},
      async ({ page }) => {
        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .click();
        checker.check(
          "control-boundary: tasks view visible",
          await waitForShellView(page, "tasks"),
        );
        checker.check(
          "control-boundary: task detail opens",
          await openTaskDetail(page),
        );
        const tokens = await resolveTokens(page, checker);

        await checkSelectorBorder(
          page,
          checker,
          '.tasks-filter[data-task-filter="ready"]',
          '.tasks-filter[data-task-filter="ready"]',
          tokens.strong,
          "border-strong",
        );
        await checkControlContrast(
          page,
          checker,
          '.tasks-filter[data-task-filter="ready"]',
          '.tasks-filter[data-task-filter="ready"]',
          tokens,
        );
        checker.check(
          "control-boundary: task modal is a labelled dialog",
          await page.evaluate(() => {
            const modal = document.querySelector('[data-detail-modal="task"]');
            if (!(modal instanceof HTMLElement)) {
              return false;
            }
            const labelledBy = modal.getAttribute("aria-labelledby");
            const title =
              labelledBy === null ? null : document.getElementById(labelledBy);
            return (
              modal.getAttribute("role") === "dialog" &&
              modal.getAttribute("aria-modal") === "true" &&
              title !== null &&
              title.matches("h2.tasks-detail-title")
            );
          }),
        );
        await checkSelectorBorder(
          page,
          checker,
          '.tasks-tab[data-task-tab="overview"]',
          '.tasks-tab[data-task-tab="overview"]',
          tokens.strong,
          "border-strong",
          { sides: ["top", "left", "right"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          '.tasks-tab[data-task-tab="timeline"]',
          '.tasks-tab[data-task-tab="timeline"]',
          tokens.strong,
          "border-strong",
          { sides: ["top", "left", "right"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          "textarea[data-task-settle-summary]",
          "textarea[data-task-settle-summary]",
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-task-settle-done]",
          "[data-task-settle-done]",
          tokens.accent,
          "accent-primary",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-task-settle-dropped]",
          "[data-task-settle-dropped]",
          tokens.error,
          "state-error",
        );

        await checkSelectorBorder(
          page,
          checker,
          ".tasks-stage",
          ".tasks-stage",
          tokens.subtle,
          "border-subtle",
        );
        await checkSelectorBorder(
          page,
          checker,
          ".tasks-tabs",
          ".tasks-tabs",
          tokens.subtle,
          "border-subtle",
          { sides: ["bottom"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          ".tasks-actions",
          ".tasks-actions",
          tokens.subtle,
          "border-subtle",
          { sides: ["top"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          '[data-detail-modal="task"]',
          '[data-detail-modal="task"]',
          tokens.strong,
          "border-strong",
        );

        const selectedTaskId = await readSelectedTaskId(page);
        await page
          .locator('[data-detail-modal="task"] [data-detail-modal-close]')
          .click();
        checker.check(
          "control-boundary: task modal closes",
          await waitForAbsent(page, '[data-detail-modal="task"]'),
        );
        const focusReturned = await waitForCondition(page, async () =>
          selectedTaskId === null
            ? false
            : await taskRowHasFocus(page, selectedTaskId),
        );
        checker.check(
          "control-boundary: closing task modal returns focus to originating row",
          selectedTaskId !== null && focusReturned === true,
          JSON.stringify({ selectedTaskId, focusReturned }),
        );
        const taskRowUnselected = await page.evaluate(() => {
          const row = document.querySelector("button[data-task-id]");
          if (!(row instanceof HTMLElement)) {
            return false;
          }
          return (
            row.getAttribute("data-rail-current") !== "true" &&
            row.getAttribute("aria-current") !== "true" &&
            !row.hasAttribute("data-task-selected")
          );
        });
        checker.check(
          "control-boundary: task row is unselected after modal close",
          taskRowUnselected,
        );
        await waitForBorderColor(
          page,
          "button[data-task-id]",
          "top",
          tokens.subtle,
        );
        await checkSelectorBorder(
          page,
          checker,
          "button[data-task-id]",
          "button[data-task-id]",
          tokens.subtle,
          "border-subtle",
        );
      },
    );

    // 3. Activity controls.
    await withApp(
      context,
      checker,
      "activity-controls",
      { activityEvents: buildActivityBorderEvents() },
      async ({ page }) => {
        await page
          .locator('button[data-shell-destination="activity"]')
          .first()
          .click();
        checker.check(
          "control-boundary: activity view visible",
          await waitForShellView(page, "activity"),
        );
        checker.check(
          "control-boundary: activity stage visible",
          await waitForVisible(page, "[data-activity-stage]"),
        );
        checker.check(
          "control-boundary: activity shared rail rows visible",
          await waitForVisible(
            page,
            "button[data-activity-line][data-activity-id]",
          ),
        );
        checker.check(
          "control-boundary: activity loading cleared",
          await waitForAbsent(page, "[data-activity-loading]"),
        );
        const tokens = await resolveTokens(page, checker);

        await page.mouse.move(0, 0);
        await waitForCondition(page, () =>
          page.evaluate((subtle: string) => {
            const rows = document.querySelectorAll(
              "button[data-activity-line][data-activity-id]",
            );
            if (rows.length === 0) {
              return false;
            }
            return Array.from(rows).every(
              (row) =>
                row instanceof HTMLElement &&
                getComputedStyle(row).borderTopColor === subtle,
            );
          }, tokens.subtle),
        );
        await checkSelectorBorder(
          page,
          checker,
          "shared activity rail row",
          "button[data-activity-line][data-activity-id]",
          tokens.subtle,
          "border-subtle",
          { sides: ["top", "right", "bottom", "left"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          ".rail-row-type",
          ".rail-row-type",
          tokens.subtle,
          "border-subtle",
        );
        checker.check(
          "control-boundary: activity day separator visible",
          await waitForVisible(page, ".activity-day + .activity-day"),
        );
        await checkSelectorBorder(
          page,
          checker,
          ".activity-day separator",
          ".activity-day + .activity-day",
          tokens.subtle,
          "border-subtle",
          { sides: ["top"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          ".activity-stage",
          ".activity-stage",
          tokens.subtle,
          "border-subtle",
        );

        const targetRow = `button[data-activity-line][data-activity-target="card:${SEED_IDS.cardDecision}"]`;
        checker.check(
          "control-boundary: targeted activity row visible",
          await waitForVisible(page, targetRow),
        );
        await page.locator(targetRow).first().click();
        checker.check(
          "control-boundary: activity modal opens from shared row",
          await waitForVisible(page, '[data-detail-modal="activity"]'),
        );
        await page.mouse.move(0, 0);
        await waitForBorderColor(page, targetRow, "top", tokens.accent);
        await checkSelectorBorder(
          page,
          checker,
          ".rail-row-current",
          targetRow,
          tokens.accent,
          "accent-primary",
        );
        await checkSelectorBorder(
          page,
          checker,
          "activity modal panel",
          '[data-detail-modal="activity"]',
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-activity-open-target]",
          "[data-activity-open-target]",
          tokens.strong,
          "border-strong",
        );
        await checkControlContrast(
          page,
          checker,
          "[data-activity-open-target]",
          "[data-activity-open-target]",
          tokens,
        );
        await checkSelectorBorder(
          page,
          checker,
          ".activity-detail-field",
          ".activity-detail-field",
          tokens.subtle,
          "border-subtle",
          { sides: ["top"] },
        );
        await page
          .locator('[data-detail-modal="activity"] [data-detail-modal-close]')
          .first()
          .click();
        checker.check(
          "control-boundary: activity modal closes",
          await waitForAbsent(page, '[data-detail-modal="activity"]'),
        );
        await waitForBorderColor(page, targetRow, "top", tokens.subtle);
        await checkSelectorBorder(
          page,
          checker,
          "shared activity rail row after close",
          targetRow,
          tokens.subtle,
          "border-subtle",
          { sides: ["top", "right", "bottom", "left"] },
        );
        checker.check(
          "control-boundary: activity row current state clears after close",
          await page.evaluate((selector: string) => {
            const row = document.querySelector(selector);
            return (
              row !== null &&
              row.getAttribute("aria-current") !== "true" &&
              !row.hasAttribute("data-activity-selected")
            );
          }, targetRow),
        );
      },
    );

    // 4. Conversation controls.
    await withApp(
      context,
      checker,
      "conversation-controls",
      {},
      async ({ page }) => {
        await page.locator("button[data-open-conversation]").first().click();
        checker.check(
          "control-boundary: conversation stage visible",
          await waitForVisible(page, "[data-conversation-stage]"),
        );
        const tokens = await resolveTokens(page, checker);

        await checkSelectorBorder(
          page,
          checker,
          ".app-composer",
          ".app-composer",
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          "textarea[data-composer-input]",
          "textarea[data-composer-input]",
          tokens.strong,
          "border-strong",
        );
        await checkControlContrast(
          page,
          checker,
          "textarea[data-composer-input]",
          "textarea[data-composer-input]",
          tokens,
        );
        await checkSelectorBorder(
          page,
          checker,
          ".app-composer-send",
          ".app-composer-send",
          tokens.accent,
          "accent-primary",
        );
        await checkSelectorBorder(
          page,
          checker,
          ".conversation-stage",
          ".conversation-stage",
          tokens.subtle,
          "border-subtle",
        );
        await checkSelectorBorder(
          page,
          checker,
          ".conversation-item-citizen",
          ".conversation-item-citizen",
          tokens.subtle,
          "border-subtle",
          { sides: ["right"] },
        );
      },
    );

    // 5. Settings controls.
    await withApp(
      context,
      checker,
      "settings-controls",
      {},
      async ({ page }) => {
        await page
          .locator('button[data-shell-destination="settings"]')
          .first()
          .click();
        checker.check(
          "control-boundary: settings view visible",
          await waitForShellView(page, "settings"),
        );
        checker.check(
          "control-boundary: settings stage visible",
          await waitForVisible(page, "[data-settings-stage]"),
        );
        const tokens = await resolveTokens(page, checker);

        const dialogInfo = await page.evaluate(() => {
          const dialog = document.querySelector("[data-settings-dialog]");
          if (!(dialog instanceof HTMLElement)) {
            return null;
          }
          const labelledBy = dialog.getAttribute("aria-labelledby");
          const label =
            labelledBy === null
              ? null
              : document.getElementById(labelledBy)?.textContent?.trim() ?? null;
          return {
            role: dialog.getAttribute("role"),
            ariaModal: dialog.getAttribute("aria-modal"),
            label,
          };
        });
        checker.check(
          "control-boundary: settings dialog is a non-modal labelled dialog",
          dialogInfo !== null &&
            dialogInfo.role === "dialog" &&
            dialogInfo.ariaModal === null &&
            dialogInfo.label === "Settings",
          JSON.stringify(dialogInfo),
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-settings-dialog]",
          "[data-settings-dialog]",
          tokens.strong,
          "border-strong",
          { sides: ["top", "right", "bottom", "left"] },
        );
        await checkSelectorBorder(
          page,
          checker,
          ".settings-subnav",
          ".settings-subnav",
          tokens.subtle,
          "border-subtle",
          { sides: ["bottom"] },
        );

        await waitForVisible(page, '[data-settings-panel="general"]');
        await checkSelectorBorder(
          page,
          checker,
          '[data-settings-tab="general"]',
          '[data-settings-tab="general"]',
          tokens.strong,
          "border-strong",
        );
        await checkControlContrast(
          page,
          checker,
          '[data-settings-tab="general"]',
          '[data-settings-tab="general"]',
          tokens,
        );
        await checkSelectorBorder(
          page,
          checker,
          '[data-settings-tab="modelRoles"]',
          '[data-settings-tab="modelRoles"]',
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-settings-hub-name-input]",
          "[data-settings-hub-name-input]",
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-settings-hub-name-save]",
          "[data-settings-hub-name-save]",
          tokens.accent,
          "accent-primary",
        );

        await page.locator('[data-settings-tab="modelRoles"]').first().click();
        await waitForVisible(page, '[data-settings-panel="modelRoles"]');
        await checkSelectorBorder(
          page,
          checker,
          '[data-settings-model-role-row="drone"]',
          '[data-settings-model-role-row="drone"]',
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          '[data-settings-model-role-row="mind"]',
          '[data-settings-model-role-row="mind"]',
          tokens.accent,
          "accent-primary",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-settings-model-provider]",
          "[data-settings-model-provider]",
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-settings-model-id]",
          "[data-settings-model-id]",
          tokens.strong,
          "border-strong",
        );
        await checkSelectorBorder(
          page,
          checker,
          ".settings-model-role-fieldset",
          ".settings-model-role-fieldset",
          tokens.subtle,
          "border-subtle",
        );

        await page.locator('[data-settings-tab="providers"]').first().click();
        await waitForVisible(page, '[data-settings-panel="providers"]');
        await checkSelectorBorder(
          page,
          checker,
          "[data-settings-provider-sign-in]",
          "[data-settings-provider-sign-in]",
          tokens.strong,
          "border-strong",
        );

        await page.locator('[data-settings-tab="devices"]').first().click();
        await waitForVisible(page, '[data-settings-panel="devices"]');
        await checkSelectorBorder(
          page,
          checker,
          "[data-settings-device-revoke]",
          "[data-settings-device-revoke]",
          tokens.error,
          "state-error",
        );
        if ((await page.locator(".settings-device").count()) > 0) {
          await checkSelectorBorder(
            page,
            checker,
            ".settings-device",
            ".settings-device",
            tokens.subtle,
            "border-subtle",
          );
        }
      },
    );

    // 6. Narrow sub-860 sheet and resting content toggle.
    await withApp(
      context,
      checker,
      "narrow-sheet",
      { viewport: NARROW_VIEWPORT },
      async ({ page }) => {
        checker.check(
          "control-boundary: narrow cards stage visible",
          await waitForVisible(page, "[data-cards-stage]"),
        );
        checker.check(
          "control-boundary: narrow sheet close visible",
          await waitForVisible(page, ".shell-sheet-close"),
        );
        const tokens = await resolveTokens(page, checker);

        await checkSelectorBorder(
          page,
          checker,
          ".shell-sheet-close",
          ".shell-sheet-close",
          tokens.strong,
          "border-strong",
        );

        await page.locator("[data-sheet-close]").first().click();
        const sheetClosed = await waitForCondition(page, async () => {
          const closeCount = await page.locator("[data-sheet-close]").count();
          if (closeCount > 0) {
            return false;
          }
          const toggle = page.locator("[data-content-toggle]").first();
          if ((await toggle.count()) === 0) {
            return false;
          }
          return (await toggle.getAttribute("aria-expanded")) === "false";
        });
        checker.check(
          "control-boundary: narrow sheet closes",
          sheetClosed === true,
        );

        checker.check(
          "control-boundary: [data-content-toggle] enters resting border color",
          await waitForBorderColor(
            page,
            "[data-content-toggle]",
            "top",
            tokens.strong,
          ),
        );
        const expanded = await page
          .locator("[data-content-toggle]")
          .first()
          .getAttribute("aria-expanded");
        checker.check(
          "control-boundary: [data-content-toggle] is resting",
          expanded === "false",
          `aria-expanded=${JSON.stringify(expanded)}`,
        );
        await checkSelectorBorder(
          page,
          checker,
          "[data-content-toggle]",
          "[data-content-toggle]",
          tokens.strong,
          "border-strong",
        );
        await checkControlContrast(
          page,
          checker,
          "[data-content-toggle]",
          "[data-content-toggle]",
          tokens,
        );
      },
    );

    // 7. Narrow sub-860 Tasks detail opens in the shared Task modal.
    await withApp(
      context,
      checker,
      "narrow-tasks-modal",
      { viewport: NARROW_VIEWPORT },
      async ({ page }) => {
        const initialSheetClose = page.locator("[data-sheet-close]").first();
        if (
          (await initialSheetClose.count()) > 0 &&
          (await initialSheetClose.isVisible())
        ) {
          await initialSheetClose.click();
          await waitForCondition(
            page,
            async () =>
              (await page.locator("[data-sheet-close]").count()) === 0,
          );
        }

        await page
          .locator('button[data-shell-destination="tasks"]')
          .first()
          .click();
        checker.check(
          "control-boundary: narrow tasks view visible",
          await waitForShellView(page, "tasks"),
        );
        checker.check(
          "control-boundary: narrow task detail opens",
          await openTaskDetail(page),
        );
        const tokens = await resolveTokens(page, checker);
        const closeSelector =
          '[data-detail-modal="task"] [data-detail-modal-close]';
        checker.check(
          "control-boundary: narrow task modal close control visible",
          await isVisible(page, closeSelector),
        );
        await checkSelectorBorder(
          page,
          checker,
          closeSelector,
          closeSelector,
          tokens.strong,
          "border-strong",
        );

        const selectedTaskId = await readSelectedTaskId(page);
        await page.keyboard.press("Escape");
        const modalClosed = await waitForAbsent(
          page,
          '[data-detail-modal="task"]',
        );
        checker.check(
          "control-boundary: narrow Escape clears task modal",
          modalClosed,
        );
        const focusReturned = await waitForCondition(page, async () =>
          selectedTaskId === null
            ? false
            : await taskRowHasFocus(page, selectedTaskId),
        );
        checker.check(
          "control-boundary: narrow Escape returns focus to originating row",
          selectedTaskId !== null && focusReturned === true,
          JSON.stringify({ selectedTaskId, focusReturned }),
        );
        const sheetClose = page.locator("[data-sheet-close]").first();
        if ((await sheetClose.count()) > 0 && (await sheetClose.isVisible())) {
          await sheetClose.click();
          await waitForCondition(
            page,
            async () =>
              (await page.locator("[data-sheet-close]").count()) === 0,
          );
        }
      },
    );

    return checker.report;
  },
};
