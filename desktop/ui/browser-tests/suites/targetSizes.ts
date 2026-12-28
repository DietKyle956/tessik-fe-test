import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import { SEED_IDS, SEED_TEXT } from "../lib/seed";
import type {
  AppPageHandle,
  AppPageOptions,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
  SuiteReport,
} from "../lib/types";

type ViewName = "cards" | "tasks" | "activity" | "conversation" | "settings";

type SettingsSection =
  | "general"
  | "modelRoles"
  | "providers"
  | "projects"
  | "devices"
  | "data";

interface ViewportSize {
  width: number;
  height: number;
}

interface PreferredQuery {
  label: string;
  selector: string;
  required?: boolean;
}

interface IconQuery {
  label: string;
  selector: string;
  minWidth: number;
  minHeight: number;
  required?: boolean;
}

interface MeasureOptions {
  preferred: readonly PreferredQuery[];
  icons?: readonly IconQuery[];
}

interface MeasuredElement {
  tag: string;
  className: string;
  ariaLabel: string;
  text: string;
  width: number;
  height: number;
  singleLine: boolean;
}

interface MeasuredGroup {
  label: string;
  selector: string;
  required: boolean;
  items: MeasuredElement[];
}

interface MeasuredIconGroup extends MeasuredGroup {
  minWidth: number;
  minHeight: number;
}

interface OverlapViolation {
  first: string;
  second: string;
  overlapX: number;
  overlapY: number;
}

interface GapViolation {
  container: string;
  rowGap: string;
  columnGap: string;
}

interface SurfaceMeasure {
  targetCount: number;
  undersized: MeasuredElement[];
  overlapViolations: OverlapViolation[];
  gapViolations: GapViolation[];
  preferredGroups: MeasuredGroup[];
  iconGroups: MeasuredIconGroup[];
  overflow: {
    innerWidth: number;
    innerHeight: number;
    documentScrollWidth: number;
    documentScrollHeight: number;
    bodyScrollWidth: number;
    bodyScrollHeight: number;
  };
}

interface MeasureInput {
  preferred: readonly PreferredQuery[];
  icons: readonly IconQuery[];
}

interface PaletteSizes {
  input: { width: number; height: number } | null;
  close: { width: number; height: number } | null;
  options: Array<{ width: number; height: number }>;
}

interface JumpButtonSizes {
  width: number;
  height: number;
  text: string;
}

type SizeMode = "desktop" | "narrow-open" | "narrow-closed";

const POLL_INTERVAL_MS = 40;
const WAIT_TIMEOUT_MS = 5000;
const NARROW_MAX_WIDTH = 860;
const FLOOR_MIN = 24;
const PREFERRED_MIN_HEIGHT = 32;
const PREFERRED_MAX_HEIGHT = 44;
const TOLERANCE = 0.5;
const ICON_MIN = 32;

const VIEWS: readonly ViewName[] = [
  "cards",
  "tasks",
  "activity",
  "conversation",
  "settings",
];

const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  "general",
  "modelRoles",
  "providers",
  "projects",
  "devices",
  "data",
];

const VIEWPORTS: readonly ViewportSize[] = [
  { width: 820, height: 768 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
];

const PRIMARY_VIEWPORT: ViewportSize = { width: 1440, height: 900 };

const STAGE_SELECTORS: Record<ViewName, string> = {
  cards: "[data-cards-stage]",
  tasks: "[data-tasks-stage]",
  activity: "[data-activity-stage]",
  conversation: "[data-conversation-stage]",
  settings: "[data-settings-stage]",
};

const STAGE_LOADING_SELECTORS: Record<ViewName, readonly string[]> = {
  cards: ["[data-cards-loading]", "[data-card-loading]"],
  tasks: ["[data-tasks-loading]"],
  activity: ["[data-activity-loading]"],
  conversation: ["[data-conversation-loading]"],
  settings: ["[data-settings-loading]"],
};

const CONVERSATION_ENTRY_COUNT = 48;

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
          text: `${isUser ? "Citizen" : "Mind"} message ${
            index + 1
          }: this is a deliberately long conversation line so the transcript overflows the stage viewport and exercises follow, unseen, and jump-to-latest behavior.`,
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

async function waitForNoSelector(
  page: Page,
  selector: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await page.locator(selector).count()) === 0) {
        return true;
      }
    } catch {
      // Retry until the deadline.
    }
    await page.waitForTimeout(POLL_INTERVAL_MS);
  }
  return (await page.locator(selector).count()) === 0;
}

async function waitForStageReady(
  page: Page,
  view: ViewName,
): Promise<boolean> {
  if (view === "settings") {
    const modalStageReady = await waitForVisible(
      page,
      "[data-settings-modal] [data-settings-stage]",
      10000,
    );
    if (!modalStageReady) {
      return false;
    }
    await waitForNoSelector(page, "[data-settings-loading]", 8000);
    const modal = page.locator("[data-settings-modal]").first();
    const role = await modal.getAttribute("role");
    const ariaModal = await modal.getAttribute("aria-modal");
    const tabsReady = await waitForCondition(page, async () => {
      return (
        (await page.locator("[data-settings-tab]").count()) ===
        SETTINGS_SECTIONS.length
      );
    }, 8000);
    if (
      role !== "dialog" ||
      ariaModal !== "true" ||
      tabsReady !== true
    ) {
      return false;
    }
    await page.waitForTimeout(80);
    return true;
  }
  const sectionReady = await waitForVisible(
    page,
    `section[data-shell-destination="${view}"]`,
    10000,
  );
  if (!sectionReady) {
    return false;
  }
  const stageReady = await waitForVisible(page, STAGE_SELECTORS[view], 10000);
  if (!stageReady) {
    return false;
  }
  for (const selector of STAGE_LOADING_SELECTORS[view]) {
    await waitForNoSelector(page, selector, 8000);
  }
  await page.waitForTimeout(80);
  return true;
}

async function closeSettingsModal(page: Page): Promise<boolean> {
  const close = page.locator("[data-settings-modal-close]").first();
  if ((await close.count()) > 0 && (await close.isVisible())) {
    await close.click();
  } else {
    await page.keyboard.press("Escape");
  }
  return await waitForNoSelector(
    page,
    "[data-settings-modal]",
    WAIT_TIMEOUT_MS,
  );
}

async function closeNarrowSheetIfOpen(page: Page): Promise<void> {
  const size = page.viewportSize();
  if (size === null || size.width > NARROW_MAX_WIDTH) {
    return;
  }
  const open = await page.evaluate(
    () =>
      document.querySelector(".app")?.getAttribute("data-content-rail") ===
      "open",
  );
  if (!open) {
    return;
  }
  const closeButton = page.locator("[data-sheet-close]").first();
  if ((await closeButton.count()) > 0 && (await closeButton.isVisible())) {
    await closeButton.click();
  } else {
    await page.keyboard.press("Escape");
  }
  await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const app = document.querySelector(".app");
      if (app?.getAttribute("data-content-rail") === "open") {
        return false;
      }
      const rail = document.querySelector("nav.shell-rail");
      const stage = document.querySelector(".shell-stage");
      return (
        rail !== null &&
        rail.closest("[inert]") === null &&
        stage !== null &&
        stage.closest("[inert]") === null
      );
    });
  });
  await page.waitForTimeout(30);
}

async function navigateTo(page: Page, view: ViewName): Promise<boolean> {
  await closeNarrowSheetIfOpen(page);
  if (view === "conversation") {
    await page.locator("button[data-open-conversation]").first().click();
  } else {
    await page
      .locator(`button[data-shell-destination="${view}"]`)
      .first()
      .click();
  }
  const ready = await waitForStageReady(page, view);
  if (ready) {
    await page.waitForTimeout(60);
  }
  return ready;
}

async function measureSurface(
  page: Page,
  options: MeasureOptions,
): Promise<SurfaceMeasure> {
  const input: MeasureInput = {
    preferred: options.preferred,
    icons: options.icons ?? [],
  };
  return await page.evaluate((measureInput: MeasureInput): SurfaceMeasure => {
    const INTERACTIVE_SELECTOR = [
      "button",
      "select",
      'input:not([type="hidden"])',
      "textarea",
      "summary",
      '[role="button"]',
      '[role="tab"]',
      '[role="option"]',
      '[role="combobox"]',
      '[tabindex]:not([tabindex="-1"])',
    ].join(",");
    const ROUND = (value: number): number => Math.round(value * 100) / 100;
    const isHidden = (element: Element): boolean => {
      if (element.closest("[inert]") !== null) {
        return true;
      }
      if (element.closest(".sr-only") !== null) {
        return true;
      }
      if (element instanceof HTMLElement && element.hidden) {
        return true;
      }
      const style = window.getComputedStyle(element);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.visibility === "collapse"
      ) {
        return true;
      }
      if (Number.parseFloat(style.opacity) === 0) {
        return true;
      }
      const rect = element.getBoundingClientRect();
      return rect.width <= 0.01 || rect.height <= 0.01;
    };

    const classNameOf = (element: Element): string =>
      (element.getAttribute("class") ?? "").trim();

    const describe = (element: Element): string => {
      const rect = element.getBoundingClientRect();
      const className = classNameOf(element);
      const classSuffix =
        className.length > 0
          ? `.${className.split(/\s+/).filter((part) => part.length > 0).join(".")}`
          : "";
      const ariaLabel = element.getAttribute("aria-label") ?? "";
      const text = (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
      const ariaPart =
        ariaLabel.length > 0 ? ` aria-label=${JSON.stringify(ariaLabel)}` : "";
      const textPart = text.length > 0 ? ` text=${JSON.stringify(text)}` : "";
      return `${element.tagName.toLowerCase()}${classSuffix}${ariaPart}${textPart} ${ROUND(rect.width)}x${ROUND(rect.height)}`;
    };

    const isSingleLine = (element: Element): boolean => {
      if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) {
        return true;
      }
      if (element instanceof HTMLTextAreaElement) {
        return false;
      }
      const text = (element.textContent ?? "").trim();
      if (text.length === 0) {
        return true;
      }
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const tops: number[] = [];
      let node = walker.nextNode();
      while (node !== null) {
        const content = node.textContent ?? "";
        if (content.trim().length > 0) {
          range.selectNodeContents(node);
          const rects = Array.from(range.getClientRects()).filter(
            (rect) => rect.width > 0 && rect.height > 0,
          );
          for (const rect of rects) {
            tops.push(rect.top);
          }
        }
        node = walker.nextNode();
      }
      if (tops.length === 0) {
        return true;
      }
      const min = Math.min(...tops);
      const max = Math.max(...tops);
      return max - min <= 4;
    };

    const toMeasured = (element: Element): MeasuredElement => {
      const rect = element.getBoundingClientRect();
      const text = (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
      return {
        tag: element.tagName.toLowerCase(),
        className: classNameOf(element),
        ariaLabel: element.getAttribute("aria-label") ?? "",
        text,
        width: ROUND(rect.width),
        height: ROUND(rect.height),
        singleLine: isSingleLine(element),
      };
    };

    const candidates = Array.from(
      document.querySelectorAll(INTERACTIVE_SELECTOR),
    );
    const targets: Element[] = [];
    for (const candidate of candidates) {
      if (isHidden(candidate)) {
        continue;
      }
      targets.push(candidate);
    }

    const undersized: MeasuredElement[] = [];
    for (const target of targets) {
      const rect = target.getBoundingClientRect();
      if (
        rect.width < 24 - 0.5 ||
        rect.height < 24 - 0.5
      ) {
        undersized.push(toMeasured(target));
      }
    }

    const clippedRect = (element: Element): DOMRect => {
      const rect = element.getBoundingClientRect();
      let left = Math.max(rect.left, 0);
      let top = Math.max(rect.top, 0);
      let right = Math.min(rect.right, window.innerWidth);
      let bottom = Math.min(rect.bottom, window.innerHeight);
      let ancestor = element.parentElement;
      while (ancestor !== null) {
        const style = window.getComputedStyle(ancestor);
        const clipsX = style.overflowX !== "visible";
        const clipsY = style.overflowY !== "visible";
        if (clipsX || clipsY) {
          const ancestorRect = ancestor.getBoundingClientRect();
          if (clipsX) {
            left = Math.max(left, ancestorRect.left);
            right = Math.min(right, ancestorRect.right);
          }
          if (clipsY) {
            top = Math.max(top, ancestorRect.top);
            bottom = Math.min(bottom, ancestorRect.bottom);
          }
        }
        ancestor = ancestor.parentElement;
      }
      return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
    };

    const overlapViolations: OverlapViolation[] = [];
    for (let firstIndex = 0; firstIndex < targets.length; firstIndex += 1) {
      const first = targets[firstIndex];
      const firstRect = clippedRect(first);
      if (firstRect.width <= 0.5 || firstRect.height <= 0.5) {
        continue;
      }
      for (
        let secondIndex = firstIndex + 1;
        secondIndex < targets.length;
        secondIndex += 1
      ) {
        const second = targets[secondIndex];
        if (first.contains(second) || second.contains(first)) {
          continue;
        }
        const secondRect = clippedRect(second);
        if (secondRect.width <= 0.5 || secondRect.height <= 0.5) {
          continue;
        }
        const overlapX =
          Math.min(firstRect.right, secondRect.right) -
          Math.max(firstRect.left, secondRect.left);
        const overlapY =
          Math.min(firstRect.bottom, secondRect.bottom) -
          Math.max(firstRect.top, secondRect.top);
        if (overlapX > 0.5 && overlapY > 0.5) {
          overlapViolations.push({
            first: describe(first),
            second: describe(second),
            overlapX: ROUND(overlapX),
            overlapY: ROUND(overlapY),
          });
        }
      }
    }

    const containers = new Set<Element>();
    for (const target of targets) {
      let ancestor = target.parentElement;
      while (ancestor !== null) {
        containers.add(ancestor);
        ancestor = ancestor.parentElement;
      }
    }
    const parseGap = (value: string): number | null => {
      const trimmed = value.trim();
      if (trimmed === "" || trimmed === "normal" || trimmed === "0") {
        return 0;
      }
      if (trimmed.endsWith("px")) {
        const parsed = Number.parseFloat(trimmed);
        return Number.isFinite(parsed) ? parsed : null;
      }
      return null;
    };
    const onFourPxGrid = (value: number): boolean =>
      Math.abs(value - Math.round(value / 4) * 4) <= 0.5;
    const gapViolations: GapViolation[] = [];
    for (const container of containers) {
      if (isHidden(container)) {
        continue;
      }
      const style = window.getComputedStyle(container);
      if (
        style.display !== "flex" &&
        style.display !== "inline-flex" &&
        style.display !== "grid" &&
        style.display !== "inline-grid"
      ) {
        continue;
      }
      const rowGap = style.getPropertyValue("row-gap");
      const columnGap = style.getPropertyValue("column-gap");
      const rowValue = parseGap(rowGap);
      const columnValue = parseGap(columnGap);
      if (
        rowValue === null ||
        columnValue === null ||
        !onFourPxGrid(rowValue) ||
        !onFourPxGrid(columnValue)
      ) {
        const className = classNameOf(container);
        const classSuffix =
          className.length > 0
            ? `.${className.split(/\s+/).filter((part) => part.length > 0).join(".")}`
            : "";
        gapViolations.push({
          container: `${container.tagName.toLowerCase()}${classSuffix}`,
          rowGap,
          columnGap,
        });
      }
    }

    const measureGroup = (query: PreferredQuery): MeasuredGroup => ({
      label: query.label,
      selector: query.selector,
      required: query.required !== false,
      items: Array.from(document.querySelectorAll(query.selector))
        .filter((element) => !isHidden(element))
        .map(toMeasured),
    });
    const preferredGroups = measureInput.preferred.map(measureGroup);
    const iconGroups: MeasuredIconGroup[] = measureInput.icons.map((query) => ({
      ...measureGroup(query),
      minWidth: query.minWidth,
      minHeight: query.minHeight,
    }));

    const documentElement = document.documentElement;
    const body = document.body;
    return {
      targetCount: targets.length,
      undersized,
      overlapViolations,
      gapViolations,
      preferredGroups,
      iconGroups,
      overflow: {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        documentScrollWidth: documentElement.scrollWidth,
        documentScrollHeight: documentElement.scrollHeight,
        bodyScrollWidth: body?.scrollWidth ?? 0,
        bodyScrollHeight: body?.scrollHeight ?? 0,
      },
    };
  }, input);
}

function formatMeasured(element: MeasuredElement): string {
  const className = element.className.trim();
  const classSuffix =
    className.length > 0
      ? `.${className.split(/\s+/).filter((part) => part.length > 0).join(".")}`
      : "";
  return `<${element.tag}${classSuffix}> aria-label=${JSON.stringify(element.ariaLabel)} text=${JSON.stringify(element.text)} ${element.width.toFixed(1)}x${element.height.toFixed(1)}`;
}

function formatList(items: readonly string[], limit = 6): string {
  const shown = items.slice(0, limit).join(" | ");
  return items.length > limit
    ? `${shown} | +${items.length - limit} more`
    : shown;
}

function checkSurface(
  checker: Checker,
  label: string,
  measure: SurfaceMeasure,
): void {
  checker.check(
    `${label}: interactive targets collected`,
    measure.targetCount > 0,
    "no visible interactive targets found",
  );
  checker.check(
    `${label}: all interactive targets are at least 24x24px`,
    measure.undersized.length === 0,
    formatList(measure.undersized.map(formatMeasured), 8),
  );
  checker.check(
    `${label}: no overlapping interactive targets`,
    measure.overlapViolations.length === 0,
    formatList(
      measure.overlapViolations.map(
        (violation) =>
          `${violation.first} <> ${violation.second} overlap ${violation.overlapX}x${violation.overlapY}`,
      ),
      5,
    ),
  );
  checker.check(
    `${label}: flex/grid container gaps are on the 4px grid`,
    measure.gapViolations.length === 0,
    formatList(
      measure.gapViolations.map(
        (violation) =>
          `${violation.container} rowGap=${JSON.stringify(violation.rowGap)} columnGap=${JSON.stringify(violation.columnGap)}`,
      ),
      6,
    ),
  );
  for (const group of measure.preferredGroups) {
    if (group.required) {
      checker.check(
        `${label}: ${group.label} present`,
        group.items.length > 0,
        `selector=${group.selector}`,
      );
    }
    if (group.items.length === 0) {
      continue;
    }
    const badRange = group.items.filter(
      (item) =>
        item.height < PREFERRED_MIN_HEIGHT - TOLERANCE ||
        (item.singleLine && item.height > PREFERRED_MAX_HEIGHT + TOLERANCE),
    );
    checker.check(
      `${label}: ${group.label} height is at least 32px (32-44px single-line)`,
      badRange.length === 0,
      formatList(badRange.map(formatMeasured), 6),
    );
  }
  for (const group of measure.iconGroups) {
    if (group.required) {
      checker.check(
        `${label}: ${group.label} present`,
        group.items.length > 0,
        `selector=${group.selector}`,
      );
    }
    if (group.items.length === 0) {
      continue;
    }
    const badSize = group.items.filter(
      (item) =>
        item.width < group.minWidth - TOLERANCE ||
        item.height < group.minHeight - TOLERANCE,
    );
    checker.check(
      `${label}: ${group.label} is at least ${group.minWidth}x${group.minHeight}px`,
      badSize.length === 0,
      formatList(badSize.map(formatMeasured), 6),
    );
  }
  const overflow = measure.overflow;
  const overflowDetail = JSON.stringify(overflow);
  checker.check(
    `${label}: no horizontal document overflow`,
    overflow.documentScrollWidth <= overflow.innerWidth + 1 &&
      overflow.bodyScrollWidth <= overflow.innerWidth + 1,
    overflowDetail,
  );
  checker.check(
    `${label}: no vertical document overflow`,
    overflow.documentScrollHeight <= overflow.innerHeight + 1 &&
      overflow.bodyScrollHeight <= overflow.innerHeight + 1,
    overflowDetail,
  );
}

function shellPreferred(
  view: ViewName,
  mode: SizeMode,
): PreferredQuery[] {
  if (mode === "narrow-open") {
    return [];
  }
  const groups: PreferredQuery[] = [
    {
      label: "shell rail destination button",
      selector: "button[data-shell-destination]",
    },
    {
      label: "project focus select",
      selector: "[data-project-focus]",
    },
    {
      label: "conversation button",
      selector: "button[data-open-conversation]",
    },
  ];
  if (mode === "narrow-closed") {
    groups.push({
      label: "narrow content toggle",
      selector: "[data-content-toggle]",
    });
  }
  if (view !== "settings") {
    groups.push({
      label: "composer Send",
      selector: ".app-composer-send",
    });
  }
  return groups;
}

function settingsPreferred(
  section: SettingsSection,
): PreferredQuery[] {
  return [
    {
      label: "settings tab",
      selector: "[data-settings-tab]",
    },
    {
      label: "settings panel input",
      selector: '.settings-panel input:not([type="checkbox"]):not([type="radio"])',
      required: false,
    },
    {
      label: "settings panel select",
      selector: ".settings-panel select",
      required: false,
    },
    {
      label: "settings panel button",
      selector: ".settings-panel button:not([data-settings-model-role-row])",
    },
    {
      label: "settings model role row",
      selector: "[data-settings-model-role-row]",
      required: section === "modelRoles",
    },
  ];
}

function viewPreferred(
  view: ViewName,
  mode: SizeMode,
  section: SettingsSection | null,
): PreferredQuery[] {
  if (mode === "narrow-closed") {
    return [];
  }
  const groups: PreferredQuery[] = [];
  if (mode === "narrow-open") {
    groups.push({
      label: "narrow sheet close",
      selector: "[data-sheet-close]",
    });
  }
  switch (view) {
    case "cards": {
      groups.push(
        {
          label: "Cards history toggle",
          selector: "[data-history-toggle]",
        },
        {
          label: "Cards Find open button",
          selector: "[data-card-find-open]",
        },
        {
          label: "Cards rail row",
          selector: "button[data-card-row]",
        },
      );
      break;
    }
    case "tasks": {
      groups.push(
        {
          label: "Tasks filter button",
          selector: "[data-task-filter]",
        },
        {
          label: "Tasks rail row",
          selector: "[data-tasks-list] button[data-rail-row]",
        },
      );
      break;
    }
    case "activity": {
      groups.push({
        label: "Activity rail row",
        selector: "button[data-activity-line][data-activity-id]",
      });
      break;
    }
    case "conversation": {
      groups.push({
        label: "conversation jump-to-latest",
        selector: "[data-conversation-jump-to-latest]",
        required: false,
      });
      break;
    }
    case "settings": {
      if (section !== null) {
        groups.push(...settingsPreferred(section));
      }
      break;
    }
  }
  return groups;
}

function taskModalPreferred(): PreferredQuery[] {
  return [
    {
      label: "Tasks modal close button",
      selector: '[data-detail-modal="task"] [data-detail-modal-close]',
    },
    {
      label: "Tasks modal tab",
      selector: '[data-detail-modal="task"] [data-task-tab]',
    },
    {
      label: "Tasks modal action button",
      selector: '[data-detail-modal="task"] [data-task-detail] .tasks-button',
    },
  ];
}

function sheetIconQueries(mode: SizeMode): IconQuery[] {
  return mode === "narrow-open"
    ? [
        {
          label: "narrow sheet close icon",
          selector: "[data-sheet-close]",
          minWidth: ICON_MIN,
          minHeight: ICON_MIN,
        },
      ]
    : [];
}

async function waitForCardsReady(page: Page): Promise<boolean> {
  const ready = await waitForCondition(page, async () => {
    if (!(await isVisible(page, "[data-cards-stage]"))) {
      return false;
    }
    const loadingCount = await page
      .locator("[data-card-loading], [data-cards-loading]")
      .count();
    if (loadingCount > 0) {
      return false;
    }
    const toolbar = await page
      .locator("[data-history-toggle], [data-card-find-open]")
      .count();
    const rows = await page
      .locator("button[data-card-row][data-card-id][data-card-kind]")
      .count();
    const modal = await page.locator('[data-detail-modal="card"]').count();
    return toolbar >= 2 && rows > 0 && modal === 0;
  }, 10000);
  return ready === true;
}

async function waitForActivityRows(page: Page): Promise<boolean> {
  const ready = await waitForCondition(page, async () => {
    if (!(await isVisible(page, "[data-activity-stage]"))) {
      return false;
    }
    if ((await page.locator("[data-activity-loading]").count()) > 0) {
      return false;
    }
    return (
      (await page
        .locator("button[data-activity-line][data-activity-id]")
        .count()) > 0
    );
  }, 10000);
  return ready === true;
}

async function selectSeededTask(page: Page): Promise<boolean> {
  const stageVisible = await waitForVisible(page, "[data-tasks-stage]", 10000);
  if (!stageVisible) {
    return false;
  }
  await waitForNoSelector(page, "[data-tasks-loading]", 8000);
  const preferredSelector = `button[data-task-id="${SEED_IDS.taskBuild}"]`;
  const preferredVisible = await waitForVisible(
    page,
    preferredSelector,
    WAIT_TIMEOUT_MS,
  );
  if (preferredVisible) {
    await page.locator(preferredSelector).first().click();
  } else {
    const fallback = page.locator("button[data-task-id]:visible").first();
    if ((await fallback.count()) === 0) {
      return false;
    }
    await fallback.click();
  }
  const detailReady = await waitForCondition(page, async () => {
    const modal = '[data-detail-modal="task"]';
    if (!(await isVisible(page, modal))) {
      return false;
    }
    if (!(await isVisible(page, `${modal} [data-task-detail]`))) {
      return false;
    }
    return (await page.locator(`${modal} [data-task-tab]`).count()) > 0;
  }, 8000);
  if (detailReady !== true) {
    return false;
  }
  await page.waitForTimeout(60);
  return true;
}

async function waitForTaskModalClosed(page: Page): Promise<boolean> {
  const closed = await waitForNoSelector(
    page,
    '[data-detail-modal="task"]',
    WAIT_TIMEOUT_MS,
  );
  if (!closed) {
    return false;
  }
  const restored = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const sheetOpen =
        document.querySelector(".app")?.getAttribute("data-content-rail") ===
        "open";
      if (sheetOpen) {
        return true;
      }
      const rail = document.querySelector("nav.shell-rail");
      const stage = document.querySelector(".shell-stage");
      return (
        rail !== null &&
        rail.closest("[inert]") === null &&
        stage !== null &&
        stage.closest("[inert]") === null
      );
    });
  });
  return restored === true;
}

async function closeTaskModal(page: Page): Promise<boolean> {
  if (!(await isVisible(page, '[data-detail-modal="task"]'))) {
    return await waitForTaskModalClosed(page);
  }
  const closeButton = page
    .locator('[data-detail-modal="task"] [data-detail-modal-close]')
    .first();
  if ((await closeButton.count()) > 0 && (await closeButton.isVisible())) {
    await closeButton.click();
  } else {
    await page.keyboard.press("Escape");
  }
  return await waitForTaskModalClosed(page);
}

async function openSettingsSection(
  page: Page,
  section: SettingsSection,
): Promise<boolean> {
  const tab = page.locator(`[data-settings-tab="${section}"]`).first();
  if ((await tab.count()) === 0) {
    return false;
  }
  await tab.click();
  const ready = await waitForCondition(page, async () => {
    const panelVisible = await isVisible(
      page,
      `[data-settings-panel="${section}"]`,
    );
    if (!panelVisible) {
      return false;
    }
    if ((await page.locator("[data-settings-loading]").count()) > 0) {
      return false;
    }
    const tabSelected = await page
      .locator(`[data-settings-tab="${section}"]`)
      .first()
      .getAttribute("aria-selected");
    return tabSelected === "true";
  }, 8000);
  if (ready !== true) {
    return false;
  }
  await page.waitForTimeout(60);
  return true;
}

async function openCardFind(page: Page): Promise<boolean> {
  const trigger = page.locator("[data-card-find-open]").first();
  if ((await trigger.count()) === 0 || !(await trigger.isVisible())) {
    return false;
  }
  await trigger.click();
  return await waitForVisible(page, "[data-card-find]", WAIT_TIMEOUT_MS);
}

async function closeCardFind(page: Page): Promise<boolean> {
  if (!(await isVisible(page, "[data-card-find]"))) {
    return true;
  }
  const closeButton = page.locator("[data-find-close]").first();
  if ((await closeButton.count()) === 0) {
    return false;
  }
  await closeButton.click();
  return await waitForNoSelector(page, "[data-card-find]", WAIT_TIMEOUT_MS);
}

interface TargetSize {
  width: number;
  height: number;
}

interface CardRowSnapshot {
  id: string;
  title: string;
}

interface CardModalSnapshot {
  id: string;
  title: string;
  isDialog: boolean;
  labelledByTitle: boolean;
}

async function readTargetSizes(
  page: Page,
  selector: string,
): Promise<TargetSize[]> {
  return await page.evaluate((query: string): TargetSize[] => {
    const ROUND = (value: number): number => Math.round(value * 100) / 100;
    return Array.from(document.querySelectorAll(query))
      .filter((element) => {
        if (element.closest("[inert]") !== null) {
          return false;
        }
        const style = window.getComputedStyle(element);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.visibility === "collapse" ||
          Number.parseFloat(style.opacity) === 0
        ) {
          return false;
        }
        const rect = element.getBoundingClientRect();
        return rect.width > 0.01 && rect.height > 0.01;
      })
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          width: ROUND(rect.width),
          height: ROUND(rect.height),
        };
      });
  }, selector);
}

async function checkMinimumTargetSize(
  page: Page,
  checker: Checker,
  label: string,
  name: string,
  selector: string,
): Promise<boolean> {
  const sizes = await readTargetSizes(page, selector);
  checker.check(
    `${label}: ${name} present`,
    sizes.length > 0,
    `selector=${selector}`,
  );
  const undersized = sizes.filter(
    (size) =>
      size.width < FLOOR_MIN - TOLERANCE ||
      size.height < FLOOR_MIN - TOLERANCE,
  );
  checker.check(
    `${label}: ${name} is at least ${FLOOR_MIN}x${FLOOR_MIN}px`,
    sizes.length > 0 && undersized.length === 0,
    JSON.stringify(undersized.slice(0, 5)),
  );
  return sizes.length > 0 && undersized.length === 0;
}

async function readCardRows(page: Page): Promise<CardRowSnapshot[]> {
  return await page.evaluate(() => {
    return Array.from(
      document.querySelectorAll("button[data-card-row][data-card-id]"),
    ).map((row) => ({
      id: row.getAttribute("data-card-id") ?? "",
      title: (row.querySelector(".rail-row-title")?.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim(),
    }));
  });
}

async function readCardModal(
  page: Page,
): Promise<CardModalSnapshot | null> {
  return await page.evaluate(() => {
    const modal = document.querySelector('[data-detail-modal="card"]');
    if (!(modal instanceof HTMLElement)) {
      return null;
    }
    const title = modal.querySelector("h2[data-card-title]");
    const host = modal.querySelector(".card-host[data-card-id]");
    if (!(title instanceof HTMLElement) || !(host instanceof HTMLElement)) {
      return null;
    }
    const titleText = (title.textContent ?? "").replace(/\s+/g, " ").trim();
    if (titleText.length === 0) {
      return null;
    }
    const labelledBy = modal.getAttribute("aria-labelledby");
    return {
      id: host.getAttribute("data-card-id") ?? "",
      title: titleText,
      isDialog:
        modal.getAttribute("role") === "dialog" &&
        modal.getAttribute("aria-modal") === "true",
      labelledByTitle: labelledBy !== null && labelledBy === title.id,
    };
  });
}

async function waitForCardModal(
  page: Page,
  expected?: { id?: string; title?: string },
): Promise<CardModalSnapshot | null> {
  const result = await waitForCondition(page, async () => {
    const modal = await readCardModal(page);
    if (modal === null) {
      return null;
    }
    if (expected?.id !== undefined && modal.id !== expected.id) {
      return null;
    }
    if (expected?.title !== undefined && modal.title !== expected.title) {
      return null;
    }
    return modal;
  });
  return result ?? null;
}

async function waitForCardModalClosed(page: Page): Promise<boolean> {
  const closed = await waitForNoSelector(
    page,
    '[data-detail-modal="card"]',
    WAIT_TIMEOUT_MS,
  );
  if (!closed) {
    return false;
  }
  const restored = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const rail = document.querySelector("nav.shell-rail");
      const stage = document.querySelector(".shell-stage");
      return (
        rail !== null &&
        rail.closest("[inert]") === null &&
        stage !== null &&
        stage.closest("[inert]") === null
      );
    });
  });
  return restored === true;
}

async function closeCardModal(page: Page): Promise<boolean> {
  if (!(await isVisible(page, '[data-detail-modal="card"]'))) {
    return await waitForCardModalClosed(page);
  }
  const closeButton = page
    .locator('[data-detail-modal="card"] [data-detail-modal-close]')
    .first();
  if ((await closeButton.count()) > 0 && (await closeButton.isVisible())) {
    await closeButton.click();
  } else {
    await page.keyboard.press("Escape");
  }
  return await waitForCardModalClosed(page);
}

async function waitForCardRowFocus(
  page: Page,
  rowId: string,
): Promise<boolean> {
  const focused = await waitForCondition(page, async () => {
    return await page.evaluate((expectedId: string) => {
      const active = document.activeElement;
      return (
        active instanceof HTMLElement &&
        active.hasAttribute("data-card-row") &&
        active.getAttribute("data-card-id") === expectedId
      );
    }, rowId);
  });
  return focused === true;
}

async function runCardsSurface(
  page: Page,
  checker: Checker,
  label: string,
  view: ViewName,
  mode: SizeMode,
  primary: boolean,
): Promise<void> {
  const ready = await waitForCardsReady(page);
  checker.check(`${label}: Cards controls ready`, ready);
  if (!ready) {
    return;
  }
  await checkMinimumTargetSize(
    page,
    checker,
    label,
    "Cards rail row targets",
    "button[data-card-row]",
  );
  const findOpen = await openCardFind(page);
  checker.check(`${label}: Cards Find opens`, findOpen);
  if (findOpen) {
    await page.waitForTimeout(60);
  }
  const preferred = [
    ...shellPreferred(view, mode),
    ...viewPreferred(view, mode, null),
  ];
  const icons: IconQuery[] =
    mode === "narrow-closed"
      ? []
      : [
          ...sheetIconQueries(mode),
          {
            label: "Cards Find icon button",
            selector: ".cards-find-button",
            minWidth: ICON_MIN,
            minHeight: ICON_MIN,
            required: findOpen,
          },
        ];
  const measure = await measureSurface(page, { preferred, icons });
  checkSurface(checker, label, measure);
  if (findOpen) {
    const closed = await closeCardFind(page);
    checker.check(`${label}: Cards Find closes`, closed);
  }
  if (primary) {
    await runCardsActivation(page, checker, label);
  }
}

async function runTasksSurface(
  page: Page,
  checker: Checker,
  label: string,
  view: ViewName,
  mode: SizeMode,
  primary: boolean,
): Promise<void> {
  const selected = await selectSeededTask(page);
  checker.check(`${label}: seeded Task selected`, selected);
  if (selected) {
    const modalMeasure = await measureSurface(page, {
      preferred: taskModalPreferred(),
      icons: [],
    });
    checkSurface(checker, `${label} task-modal`, modalMeasure);
  }
  if (
    selected ||
    (await isVisible(page, '[data-detail-modal="task"]'))
  ) {
    const modalClosed = await closeTaskModal(page);
    checker.check(`${label}: Task modal closes after measurement`, modalClosed);
    if (!modalClosed) {
      return;
    }
  }
  const preferred = [
    ...shellPreferred(view, mode),
    ...viewPreferred(view, mode, null),
  ];
  const measure = await measureSurface(page, {
    preferred,
    icons: sheetIconQueries(mode),
  });
  checkSurface(checker, label, measure);
  if (primary && selected) {
    await runTasksActivation(page, checker, label);
  }
}

async function runActivitySurface(
  page: Page,
  checker: Checker,
  label: string,
  view: ViewName,
  mode: SizeMode,
  primary: boolean,
): Promise<void> {
  const ready = await waitForActivityRows(page);
  checker.check(`${label}: Activity rows ready`, ready);
  const preferred = [
    ...shellPreferred(view, mode),
    ...viewPreferred(view, mode, null),
  ];
  const measure = await measureSurface(page, {
    preferred,
    icons: sheetIconQueries(mode),
  });
  checkSurface(checker, label, measure);
  if (primary && ready) {
    await runActivityActivation(page, checker, label);
  }
}

async function runConversationSurface(
  page: Page,
  checker: Checker,
  label: string,
  view: ViewName,
  mode: SizeMode,
): Promise<void> {
  const stageReady = await waitForVisible(
    page,
    "[data-conversation-stage]",
    10000,
  );
  checker.check(`${label}: conversation stage ready`, stageReady);
  const preferred = [
    ...shellPreferred(view, mode),
    ...viewPreferred(view, mode, null),
  ];
  const measure = await measureSurface(page, {
    preferred,
    icons: sheetIconQueries(mode),
  });
  checkSurface(checker, label, measure);
}

async function runSettingsSurface(
  page: Page,
  checker: Checker,
  label: string,
  view: ViewName,
  mode: SizeMode,
  isNarrow: boolean,
  primary: boolean,
): Promise<void> {
  for (const section of SETTINGS_SECTIONS) {
    const sectionLabel = `${label} ${section}`;
    const opened = await openSettingsSection(page, section);
    checker.check(`${sectionLabel}: settings section opens`, opened);
    if (!opened) {
      continue;
    }
    const preferred = [
      {
        label: "settings modal close",
        selector: "[data-settings-modal-close]",
      },
      ...settingsPreferred(section),
    ];
    const measure = await measureSurface(page, {
      preferred,
      icons: [],
    });
    checkSurface(checker, sectionLabel, measure);
  }
  if (primary) {
    await runSettingsActivation(page, checker, label);
  }
  const closed = await closeSettingsModal(page);
  checker.check(`${label}: Settings modal closes after surface checks`, closed);
  if (isNarrow) {
    await runNarrowClosedShell(
      page,
      checker,
      label,
      view,
      "narrow-closed",
    );
  }
}

async function runCardsActivation(
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  const rows = await readCardRows(page);
  if (rows.length === 0) {
    checker.fail(
      `${label}: Cards rail rows present for activation`,
      "no rail rows",
    );
    return;
  }
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  const rowLocator = (id: string) =>
    page.locator(`button[data-card-row][data-card-id="${id}"]`).first();

  await rowLocator(first.id).click();
  const opened = await waitForCardModal(page, first);
  checker.check(
    `${label}: Cards row pointer click opens Card modal`,
    opened !== null,
    `expected=${JSON.stringify(first)}`,
  );
  if (opened === null) {
    await closeCardModal(page);
    return;
  }
  checker.check(
    `${label}: Card modal is a labelled dialog`,
    opened.isDialog && opened.labelledByTitle,
    JSON.stringify(opened),
  );
  const currentSelected = await waitForCondition(page, async () => {
    return await page.evaluate((rowId: string) => {
      const row = document.querySelector(
        `button[data-card-row][data-card-id="${rowId}"]`,
      );
      return row?.getAttribute("aria-current") === "true";
    }, first.id);
  });
  checker.check(
    `${label}: opened Card rail row is current`,
    currentSelected === true,
  );

  await checkMinimumTargetSize(
    page,
    checker,
    label,
    "Card modal close target",
    "[data-detail-modal-close]",
  );
  await checkMinimumTargetSize(
    page,
    checker,
    label,
    "Card modal action target",
    "[data-card-action]",
  );
  await checkMinimumTargetSize(
    page,
    checker,
    label,
    "Card modal withdraw target",
    "[data-card-withdraw]",
  );

  const closeButton = page.locator("[data-detail-modal-close]").first();
  await closeButton.click();
  const closedByButton = await waitForCardModalClosed(page);
  checker.check(
    `${label}: Card modal close button closes modal`,
    closedByButton,
  );
  if (!closedByButton) {
    return;
  }
  const buttonFocusReturned = await waitForCardRowFocus(page, first.id);
  checker.check(
    `${label}: Card modal close returns focus to rail row`,
    buttonFocusReturned,
  );

  await page.keyboard.press("]");
  const openedByBracket = await waitForCardModal(page, first);
  checker.check(
    `${label}: "]" opens first Card modal when none is open`,
    openedByBracket !== null,
    `expected=${JSON.stringify(first)}`,
  );
  if (openedByBracket === null) {
    await closeCardModal(page);
    return;
  }
  if (rows.length > 1) {
    const second = rows[1]!;
    await page.keyboard.press("]");
    const steppedForward = await waitForCardModal(page, second);
    checker.check(
      `${label}: "]" steps to the next Card modal`,
      steppedForward !== null,
      `expected=${JSON.stringify(second)}`,
    );
    if (steppedForward === null) {
      await closeCardModal(page);
      return;
    }
    await page.keyboard.press("[");
    const steppedBack = await waitForCardModal(page, first);
    checker.check(
      `${label}: "[" steps back to the previous Card modal`,
      steppedBack !== null,
      `expected=${JSON.stringify(first)}`,
    );
    if (steppedBack === null) {
      await closeCardModal(page);
      return;
    }
  }
  await page.keyboard.press("Escape");
  const closedByEscape = await waitForCardModalClosed(page);
  checker.check(`${label}: Escape closes Card modal`, closedByEscape);
  if (!closedByEscape) {
    return;
  }
  const escapeFocusReturned = await waitForCardRowFocus(page, first.id);
  checker.check(
    `${label}: Escape returns focus to originating rail row`,
    escapeFocusReturned,
  );

  await page.keyboard.press("[");
  const openedLastByBracket = await waitForCardModal(page, last);
  checker.check(
    `${label}: "[" opens last Card modal when none is open`,
    openedLastByBracket !== null,
    `expected=${JSON.stringify(last)}`,
  );
  const closedAtEnd = await closeCardModal(page);
  checker.check(`${label}: Card modal closed at scenario end`, closedAtEnd);
  if (closedAtEnd) {
    const lastFocusReturned = await waitForCardRowFocus(page, last.id);
    checker.check(
      `${label}: closing Card modal returns focus to rail row`,
      lastFocusReturned,
    );
  }
}

async function runTasksActivation(
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  const blockedFilter = page.locator('[data-task-filter="blocked"]').first();
  if ((await blockedFilter.count()) === 0) {
    checker.fail(`${label}: Tasks blocked filter present`, "selector missing");
    return;
  }
  await blockedFilter.click();
  const filtered = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const filter = document.querySelector('[data-task-filter="blocked"]');
      return filter?.getAttribute("aria-pressed") === "true";
    });
  });
  checker.check(
    `${label}: Tasks filter pointer click activates filter`,
    filtered === true,
  );
  const blockedSelector = `button[data-task-id="${SEED_IDS.taskBlocked}"]`;
  const rowVisible = await waitForVisible(
    page,
    blockedSelector,
    WAIT_TIMEOUT_MS,
  );
  checker.check(
    `${label}: blocked Task row appears after filter click`,
    rowVisible,
  );
  if (!rowVisible) {
    return;
  }
  const blockedRow = page.locator(blockedSelector).first();
  await blockedRow.focus();
  await page.keyboard.press("Enter");
  const selected = await waitForCondition(page, async () => {
    return await page.evaluate(
      ({ taskId, title }: { taskId: string; title: string }) => {
        const modal = document.querySelector('[data-detail-modal="task"]');
        if (modal === null) {
          return false;
        }
        if (
          modal.getAttribute("role") !== "dialog" ||
          modal.getAttribute("aria-modal") !== "true"
        ) {
          return false;
        }
        const detail = modal.querySelector("[data-task-detail]");
        const row = document.querySelector(
          `button[data-task-id="${taskId}"]`,
        );
        return (
          detail !== null &&
          row?.getAttribute("aria-current") === "true" &&
          (detail.textContent ?? "").includes(title)
        );
      },
      { taskId: SEED_IDS.taskBlocked, title: SEED_TEXT.taskBlockedTitle },
    );
  });
  checker.check(
    `${label}: keyboard Enter on Task row opens Task modal with detail`,
    selected === true,
  );
  const modalClosed = await closeTaskModal(page);
  checker.check(
    `${label}: Task modal closes after keyboard activation`,
    modalClosed,
  );
}

async function runActivityActivation(
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  const cardRowSelector =
    'button[data-activity-line][data-activity-target^="card:"]';
  const cardRowVisible = await waitForVisible(
    page,
    cardRowSelector,
    WAIT_TIMEOUT_MS,
  );
  checker.check(
    `${label}: Activity card row present`,
    cardRowVisible,
  );
  if (!cardRowVisible) {
    return;
  }
  await page.locator(cardRowSelector).first().click();
  const activityOpened = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const modal = document.querySelector('[data-detail-modal="activity"]');
      if (modal === null) {
        return false;
      }
      const title = modal.querySelector("h2[data-activity-modal-title]");
      return (
        title !== null &&
        (title.textContent ?? "").trim().length > 0 &&
        document.querySelector('[data-shell-view="activity"]') !== null
      );
    });
  });
  checker.check(
    `${label}: Activity row pointer click opens Activity modal without leaving Activity`,
    activityOpened === true,
  );
  if (activityOpened !== true) {
    return;
  }
  const openCard = page
    .locator(
      '[data-detail-modal="activity"] [data-activity-open-target^="card:"]',
    )
    .first();
  if ((await openCard.count()) === 0 || !(await openCard.isVisible())) {
    checker.check(
      `${label}: Activity Open Card action present`,
      false,
      "selector missing or hidden",
    );
    await page.keyboard.press("Escape");
    await waitForNoSelector(
      page,
      '[data-detail-modal="activity"]',
      WAIT_TIMEOUT_MS,
    );
  } else {
    await openCard.click();
    const nestedCard = await waitForCondition(page, async () => {
      return await page.evaluate(() => {
        const activity = document.querySelector(
          '[data-detail-modal="activity"]',
        );
        const card = document.querySelector('[data-detail-modal="card"]');
        const title =
          card === null ? null : card.querySelector("h2[data-card-title]");
        return (
          activity !== null &&
          card !== null &&
          title !== null &&
          (title.textContent ?? "").trim().length > 0 &&
          document.querySelector('[data-shell-view="activity"]') !== null
        );
      });
    });
    checker.check(
      `${label}: Activity Open Card opens nested Card modal above Activity modal`,
      nestedCard === true,
    );
    if (nestedCard === true) {
      await page.keyboard.press("Escape");
      const nestedClosed = await waitForCondition(page, async () => {
        return await page.evaluate(() => {
          return (
            document.querySelector('[data-detail-modal="card"]') === null &&
            document.querySelector('[data-detail-modal="activity"]') !==
              null &&
            document.querySelector('[data-shell-view="activity"]') !== null
          );
        });
      });
      checker.check(
        `${label}: Escape closes nested Card modal while Activity modal stays open`,
        nestedClosed === true,
      );
    }
    await page.keyboard.press("Escape");
    const activityClosed = await waitForNoSelector(
      page,
      '[data-detail-modal="activity"]',
      WAIT_TIMEOUT_MS,
    );
    checker.check(
      `${label}: Escape closes Activity modal after nested Card flow`,
      activityClosed,
    );
    if (!activityClosed) {
      return;
    }
  }

  const taskRowSelector =
    'button[data-activity-line][data-activity-target^="task:"]';
  const taskRowVisible = await waitForVisible(
    page,
    taskRowSelector,
    WAIT_TIMEOUT_MS,
  );
  checker.check(
    `${label}: Activity task row present`,
    taskRowVisible,
  );
  if (!taskRowVisible) {
    return;
  }
  const taskRow = page.locator(taskRowSelector).first();
  await taskRow.focus();
  await page.keyboard.press("Enter");
  const taskActivityOpened = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const modal = document.querySelector('[data-detail-modal="activity"]');
      if (modal === null) {
        return false;
      }
      const title = modal.querySelector("h2[data-activity-modal-title]");
      return (
        title !== null &&
        (title.textContent ?? "").trim().length > 0 &&
        document.querySelector('[data-shell-view="activity"]') !== null
      );
    });
  });
  checker.check(
    `${label}: Activity row keyboard Enter opens Activity modal without leaving Activity`,
    taskActivityOpened === true,
  );
  if (taskActivityOpened !== true) {
    return;
  }
  const openTask = page
    .locator(
      '[data-detail-modal="activity"] [data-activity-open-target^="task:"]',
    )
    .first();
  if ((await openTask.count()) === 0) {
    checker.check(
      `${label}: Activity Open Task action present`,
      false,
      "selector missing",
    );
    await page.keyboard.press("Escape");
    await waitForNoSelector(
      page,
      '[data-detail-modal="activity"]',
      WAIT_TIMEOUT_MS,
    );
    return;
  }
  await openTask.focus();
  await page.keyboard.press("Enter");
  const nestedTask = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const activity = document.querySelector(
        '[data-detail-modal="activity"]',
      );
      const task = document.querySelector('[data-detail-modal="task"]');
      return (
        activity !== null &&
        task !== null &&
        task.querySelector("[data-task-detail]") !== null &&
        document.querySelector('[data-shell-view="activity"]') !== null
      );
    });
  });
  checker.check(
    `${label}: keyboard Enter on Open Task opens nested Task modal above Activity modal`,
    nestedTask === true,
  );
  if (nestedTask === true) {
    await page.keyboard.press("Escape");
    const nestedClosed = await waitForCondition(page, async () => {
      return await page.evaluate(() => {
        return (
          document.querySelector('[data-detail-modal="task"]') === null &&
          document.querySelector('[data-detail-modal="activity"]') !== null &&
          document.querySelector('[data-shell-view="activity"]') !== null
        );
      });
    });
    checker.check(
      `${label}: Escape closes nested Task modal while Activity modal stays open`,
      nestedClosed === true,
    );
  }
  await page.keyboard.press("Escape");
  const activityClosed = await waitForNoSelector(
    page,
    '[data-detail-modal="activity"]',
    WAIT_TIMEOUT_MS,
  );
  checker.check(
    `${label}: Escape closes Activity modal after keyboard target flow`,
    activityClosed,
  );
}

async function runSettingsActivation(
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  const generalTab = page.locator('[data-settings-tab="general"]').first();
  if ((await generalTab.count()) === 0) {
    checker.fail(`${label}: Settings general tab present`, "selector missing");
    return;
  }
  await generalTab.click();
  const pointerPanel = await waitForVisible(
    page,
    '[data-settings-panel="general"]',
    WAIT_TIMEOUT_MS,
  );
  checker.check(
    `${label}: Settings tab pointer click switches to general`,
    pointerPanel,
  );
  await generalTab.focus();
  await page.keyboard.press("ArrowRight");
  const arrowSelected = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const tab = document.querySelector(
        '[data-settings-tab="modelRoles"]',
      );
      const panel = document.querySelector(
        '[data-settings-panel="modelRoles"]',
      );
      return (
        tab?.getAttribute("aria-selected") === "true" && panel !== null
      );
    });
  });
  checker.check(
    `${label}: Settings ArrowRight switches to modelRoles`,
    arrowSelected === true,
  );
  const providersTab = page.locator('[data-settings-tab="providers"]').first();
  await providersTab.focus();
  await page.keyboard.press("Enter");
  const enterSelected = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const tab = document.querySelector(
        '[data-settings-tab="providers"]',
      );
      const panel = document.querySelector(
        '[data-settings-panel="providers"]',
      );
      return (
        tab?.getAttribute("aria-selected") === "true" && panel !== null
      );
    });
  });
  checker.check(
    `${label}: Settings Enter switches to providers`,
    enterSelected === true,
  );
}

async function runNarrowClosedShell(
  page: Page,
  checker: Checker,
  label: string,
  view: ViewName,
  mode: SizeMode,
): Promise<void> {
  await closeNarrowSheetIfOpen(page);
  const closedLabel = `${label} closed-shell`;
  const closed = await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const app = document.querySelector(".app");
      return app?.getAttribute("data-content-rail") === "closed";
    });
  });
  checker.check(
    `${closedLabel}: narrow sheet closed for shell checks`,
    closed === true,
  );
  if (closed !== true) {
    return;
  }
  const preferred = shellPreferred(view, mode);
  const measure = await measureSurface(page, { preferred });
  checkSurface(checker, closedLabel, measure);
}

async function runPaletteSizeChecks(
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  const railButton = page
    .locator('button[data-shell-destination="cards"]')
    .first();
  if ((await railButton.count()) > 0 && (await railButton.isVisible())) {
    await railButton.focus();
  }
  await page.keyboard.press("Control+K");
  const dialogOpen = await waitForVisible(
    page,
    "[data-command-palette] [role='dialog']",
    WAIT_TIMEOUT_MS,
  );
  checker.check(
    `${label}: Command Palette opens with Ctrl+K`,
    dialogOpen,
  );
  if (!dialogOpen) {
    return;
  }
  const optionsReady = await waitForVisible(
    page,
    ".shell-palette-option",
    WAIT_TIMEOUT_MS,
  );
  checker.check(
    `${label}: Command Palette options render`,
    optionsReady,
  );
  const sizes = await page.evaluate((): PaletteSizes => {
    const rectOf = (
      element: Element | null,
    ): { width: number; height: number } | null => {
      if (!(element instanceof HTMLElement)) {
        return null;
      }
      const rect = element.getBoundingClientRect();
      return {
        width: Math.round(rect.width * 100) / 100,
        height: Math.round(rect.height * 100) / 100,
      };
    };
    const input = document.querySelector(".shell-palette-input");
    const close = document.querySelector(".shell-palette-close");
    const options = Array.from(
      document.querySelectorAll(".shell-palette-option"),
    )
      .map((element) => rectOf(element))
      .filter(
        (entry): entry is { width: number; height: number } => entry !== null,
      );
    return {
      input: rectOf(input),
      close: rectOf(close),
      options,
    };
  });
  checker.check(
    `${label}: palette input height is at least 24px`,
    sizes.input !== null &&
      sizes.input.height >= FLOOR_MIN - TOLERANCE,
    JSON.stringify(sizes.input),
  );
  checker.check(
    `${label}: palette close is at least 32x32px`,
    sizes.close !== null &&
      sizes.close.width >= ICON_MIN - TOLERANCE &&
      sizes.close.height >= ICON_MIN - TOLERANCE,
    JSON.stringify(sizes.close),
  );
  checker.check(
    `${label}: palette options height is at least 24px`,
    sizes.options.length > 0 &&
      sizes.options.every(
        (option) => option.height >= FLOOR_MIN - TOLERANCE,
      ),
    JSON.stringify(sizes.options.slice(0, 5)),
  );
  await page.keyboard.press("Escape");
  const closed = await waitForNoSelector(
    page,
    "[data-command-palette]",
    WAIT_TIMEOUT_MS,
  );
  checker.check(
    `${label}: Escape closes Command Palette`,
    closed,
  );
}

async function runViewportChecks(
  context: BrowserSuiteContext,
  checker: Checker,
  viewport: ViewportSize,
): Promise<void> {
  const viewportLabel = `target-sizes ${viewport.width}x${viewport.height}`;
  const primary =
    viewport.width === PRIMARY_VIEWPORT.width &&
    viewport.height === PRIMARY_VIEWPORT.height;
  await withApp(
    context,
    checker,
    viewportLabel,
    { viewport },
    async ({ page }) => {
      const isNarrow = viewport.width <= NARROW_MAX_WIDTH;
      const openMode: SizeMode = isNarrow ? "narrow-open" : "desktop";
      for (const view of VIEWS) {
        const label = `${viewportLabel} ${view}`;
        const ready = await navigateTo(page, view);
        checker.check(`${label}: stage ready`, ready);
        if (!ready) {
          continue;
        }
        switch (view) {
          case "cards": {
            await runCardsSurface(
              page,
              checker,
              label,
              view,
              openMode,
              primary,
            );
            break;
          }
          case "tasks": {
            await runTasksSurface(
              page,
              checker,
              label,
              view,
              openMode,
              primary,
            );
            break;
          }
          case "activity": {
            await runActivitySurface(
              page,
              checker,
              label,
              view,
              openMode,
              primary,
            );
            break;
          }
          case "conversation": {
            await runConversationSurface(
              page,
              checker,
              label,
              view,
              openMode,
            );
            break;
          }
          case "settings": {
            await runSettingsSurface(
              page,
              checker,
              label,
              view,
              openMode,
              isNarrow,
              primary,
            );
            break;
          }
        }
        if (isNarrow && view !== "settings") {
          await runNarrowClosedShell(
            page,
            checker,
            label,
            view,
            "narrow-closed",
          );
        }
      }
      if (primary) {
        await runPaletteSizeChecks(page, checker, viewportLabel);
      }
    },
  );
}

async function runJumpToLatestChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "target-sizes conversation jump-to-latest 1440x900";
  await withApp(
    context,
    checker,
    label,
    {
      viewport: PRIMARY_VIEWPORT,
      conversationTranscripts: {
        [SEED_IDS.sessionMind]: buildLongConversationTranscript(
          CONVERSATION_ENTRY_COUNT,
        ),
      },
    },
    async ({ page }) => {
      await page.locator("button[data-open-conversation]").first().click();
      const stageReady = await waitForVisible(
        page,
        "[data-conversation-stage]",
        WAIT_TIMEOUT_MS,
      );
      checker.check(`${label}: conversation stage ready`, stageReady);
      if (!stageReady) {
        return;
      }
      const itemsRendered = await waitForCondition(page, async () => {
        return await page.evaluate(
          (expected: number) =>
            document.querySelectorAll('[data-conversation-item="message"]')
              .length >= expected,
          CONVERSATION_ENTRY_COUNT,
        );
      }, 8000);
      checker.check(
        `${label}: seeded transcript renders`,
        itemsRendered === true,
      );
      const scrolled = await page.evaluate(() => {
        const stage = document.querySelector("[data-conversation-stage]");
        if (!(stage instanceof HTMLElement)) {
          return null;
        }
        const maxScroll = Math.max(
          0,
          stage.scrollHeight - stage.clientHeight,
        );
        stage.scrollTop = 0;
        stage.dispatchEvent(new Event("scroll"));
        return {
          maxScroll,
        };
      });
      checker.check(
        `${label}: transcript overflows stage`,
        scrolled !== null && scrolled.maxScroll > 40,
        JSON.stringify(scrolled),
      );
      const jumpVisible = await waitForVisible(
        page,
        "[data-conversation-jump-to-latest]",
        WAIT_TIMEOUT_MS,
      );
      checker.check(
        `${label}: jump-to-latest appears after scrolling up`,
        jumpVisible,
      );
      if (!jumpVisible) {
        return;
      }
      const size = await page.evaluate((): JumpButtonSizes | null => {
        const element = document.querySelector(
          "[data-conversation-jump-to-latest]",
        );
        if (!(element instanceof HTMLElement)) {
          return null;
        }
        const rect = element.getBoundingClientRect();
        return {
          width: Math.round(rect.width * 100) / 100,
          height: Math.round(rect.height * 100) / 100,
          text: (element.textContent ?? "").replace(/\s+/g, " ").trim(),
        };
      });
      checker.check(
        `${label}: jump-to-latest measured`,
        size !== null,
        "selector missing",
      );
      if (size === null) {
        return;
      }
      checker.check(
        `${label}: jump-to-latest is at least 24x24px`,
        size.width >= FLOOR_MIN - TOLERANCE &&
          size.height >= FLOOR_MIN - TOLERANCE,
        JSON.stringify(size),
      );
      checker.check(
        `${label}: jump-to-latest height is 32-44px`,
        size.height >= PREFERRED_MIN_HEIGHT - TOLERANCE &&
          size.height <= PREFERRED_MAX_HEIGHT + TOLERANCE,
        JSON.stringify(size),
      );
    },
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
    handle = await context.openApp({
      reducedMotion: "reduce",
      ...options,
    });
    handle.page.setDefaultTimeout(WAIT_TIMEOUT_MS);
    try {
      await body(handle);
    } catch (error) {
      checker.fail(
        `${label}: scenario threw`,
        error instanceof Error ? error.message : String(error),
      );
    }
  } catch (error) {
    checker.fail(
      `${label}: openApp threw`,
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    if (handle !== null) {
      checkHandleErrors(handle, checker, label);
      await handle.close().catch(() => undefined);
    }
  }
}

export const targetSizesSuite: BrowserSuite = {
  name: "target-sizes",
  async run(context: BrowserSuiteContext): Promise<SuiteReport> {
    const checker = createChecker("target-sizes");
    try {
      for (const viewport of VIEWPORTS) {
        await runViewportChecks(context, checker, viewport);
      }
      await runJumpToLatestChecks(context, checker);
    } catch (error) {
      checker.fail(
        "target-sizes suite unexpected error",
        error instanceof Error ? error.message : String(error),
      );
    }
    return checker.report;
  },
};
