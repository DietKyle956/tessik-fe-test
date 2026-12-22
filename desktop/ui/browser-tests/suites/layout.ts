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

interface ViewportSize {
  width: number;
  height: number;
}

const VIEWS: readonly ViewName[] = [
  "cards",
  "tasks",
  "activity",
  "conversation",
  "settings",
];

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

const DESTINATION_CLAMPS: Record<
  ViewName,
  { min: number; percent: number; max: number }
> = {
  cards: { min: 480, percent: 46, max: 720 },
  tasks: { min: 560, percent: 48, max: 760 },
  activity: { min: 440, percent: 40, max: 640 },
  conversation: { min: 440, percent: 40, max: 640 },
  settings: { min: 520, percent: 48, max: 720 },
};

const PREFERENCES_KEY = "tessik.shell.preferences.v1";
const RAIL_WIDTH = 176;
const FIELD_MIN_WIDTH = 320;
const PANEL_INSET_PADDING = 16;
const RAIL_BORDER_WIDTH = 1;
const GEOMETRY_TOLERANCE = 1.5;
const NARROW_DRAWER_MAX_WIDTH = 1180;
const NARROW_DRAWER_VIEWPORT: ViewportSize = { width: 1024, height: 768 };
const SHEET_INSET = 16;
const DEFAULT_OPEN_CARD_COUNT = 2;

const DESKTOP_VIEWPORTS: readonly ViewportSize[] = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
];

const OVERFLOW_VIEWPORTS: readonly ViewportSize[] = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
];

const WAIT_TIMEOUT_MS = 5000;

interface RectInfo {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface ElementStyleInfo {
  display: string;
  visibility: string;
  opacity: number;
  cursor: string;
  borderRadius: string;
  borderTopWidth: string;
  borderRightWidth: string;
  borderBottomWidth: string;
  borderLeftWidth: string;
  backgroundColor: string;
}

interface ElementInfo {
  rect: RectInfo | null;
  style: ElementStyleInfo | null;
  visible: boolean;
}

interface LayoutSnapshot {
  viewport: {
    width: number;
    height: number;
    scrollX: number;
    scrollY: number;
  };
  documentOverflow: {
    scrollWidth: number;
    scrollHeight: number;
    clientWidth: number;
    clientHeight: number;
  };
  bodyOverflow: {
    scrollWidth: number;
    scrollHeight: number;
    clientWidth: number;
    clientHeight: number;
  };
  activeDestination: string | null;
  contentRailOpen: string | null;
  rail: ElementInfo;
  railItemCurrent: string | null;
  stage: ElementInfo;
  canvas: ElementInfo & { count: number };
  composerRegion: ElementInfo & { count: number };
  appComposer: ElementInfo & { count: number };
  panel: ElementInfo;
  section: ElementInfo;
  divider: {
    separatorCount: number;
    attrCount: number;
    colResizeCount: number;
    colResizeSamples: string[];
  };
}

interface CardWidthSnapshot {
  cardFound: boolean;
  hostWidth: number;
  hostHeight: number;
  iframeCount: number;
  iframeWidth: number;
  iframeHeight: number;
  iframeStatus: string | null;
}

interface CardChromeSnapshot {
  hostVisible: boolean;
  stage: ElementInfo;
  footer: ElementInfo;
  contentScroll: ElementInfo;
  actionCount: number;
  visibleActionCount: number;
  withdraw: ElementInfo & { count: number };
  expand: ElementInfo & { count: number; disabled: boolean };
  evidence: { exists: boolean; open: boolean; visible: boolean };
  checks: { exists: boolean; open: boolean; visible: boolean };
  evidenceRowCount: number;
  visibleEvidenceRowCount: number;
  checkRowCount: number;
  visibleCheckRowCount: number;
}

interface CssColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface PreferencesSnapshot {
  activeDestination: string | null;
  railCurrent: string | null;
  railCurrentCount: number;
  projectFocusValue: string | null;
  projectFocusLabel: string | null;
}

async function waitForCondition<T>(
  page: Page,
  condition: () => Promise<T | null | undefined | false>,
  timeoutMs = WAIT_TIMEOUT_MS,
  intervalMs = 40,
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
  timeoutMs = 10000,
): Promise<boolean> {
  try {
    await page
      .locator(selector)
      .first()
      .waitFor({ state: "visible", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function waitForDetached(
  page: Page,
  selector: string,
  timeoutMs = 5000,
): Promise<boolean> {
  try {
    await page
      .locator(selector)
      .first()
      .waitFor({ state: "detached", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function waitForNoSelector(
  page: Page,
  selector: string,
  timeoutMs = 8000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await page.locator(selector).count()) === 0) {
      return true;
    }
    await page.waitForTimeout(60);
  }
  return (await page.locator(selector).count()) === 0;
}

async function waitForStageReady(
  page: Page,
  view: ViewName,
): Promise<boolean> {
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

async function closeNarrowSheetIfOpen(page: Page): Promise<void> {
  const size = page.viewportSize();
  if (size === null || size.width > NARROW_DRAWER_MAX_WIDTH) {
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
  await page.keyboard.press("Escape");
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

function clampValue(view: ViewName, viewportWidth: number): number {
  const clamp = DESTINATION_CLAMPS[view];
  return Math.min(
    clamp.max,
    Math.max(clamp.min, (clamp.percent / 100) * viewportWidth),
  );
}

function expectedDesktopRailWidth(
  view: ViewName,
  viewportWidth: number,
): number {
  return Math.min(
    clampValue(view, viewportWidth),
    viewportWidth - RAIL_WIDTH - FIELD_MIN_WIDTH,
  );
}

function parseCssColor(value: string): CssColor | null {
  const match = value.match(/rgba?\(([^)]+)\)/i);
  if (match === null) {
    return null;
  }
  const parts = match[1]
    .split(/[,\s/]+/)
    .filter((part) => part.length > 0)
    .map((part) => Number(part));
  if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) {
    return null;
  }
  return {
    r: parts[0],
    g: parts[1],
    b: parts[2],
    a: parts.length > 3 ? parts[3] : 1,
  };
}

async function measureLayout(
  page: Page,
  view: ViewName,
): Promise<LayoutSnapshot> {
  return await page.evaluate(
    ({
      viewName,
      panelSelector,
    }: {
      viewName: ViewName;
      panelSelector: string;
    }): LayoutSnapshot => {
      const toInfo = (el: Element | null): ElementInfo => {
        if (el === null) {
          return { rect: null, style: null, visible: false };
        }
        const bounds = el.getBoundingClientRect();
        const computed = window.getComputedStyle(el);
        const style: ElementStyleInfo = {
          display: computed.display,
          visibility: computed.visibility,
          opacity: Number(computed.opacity),
          cursor: computed.cursor,
          borderRadius: computed.borderRadius,
          borderTopWidth: computed.borderTopWidth,
          borderRightWidth: computed.borderRightWidth,
          borderBottomWidth: computed.borderBottomWidth,
          borderLeftWidth: computed.borderLeftWidth,
          backgroundColor: computed.backgroundColor,
        };
        const visible =
          bounds.width > 0 &&
          bounds.height > 0 &&
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          style.opacity > 0;
        return {
          rect: {
            left: bounds.left,
            top: bounds.top,
            right: bounds.right,
            bottom: bounds.bottom,
            width: bounds.width,
            height: bounds.height,
          },
          style,
          visible,
        };
      };

      const app = document.querySelector(".app");
      const rail = document.querySelector("main[data-shell-content-rail]");
      const stage = document.querySelector(".shell-stage");
      const canvas = document.querySelector(".shell-stage canvas");
      const composerRegion = document.querySelector("[data-composer-region]");
      const appComposer = document.querySelector(".app-composer");
      const panel = document.querySelector(panelSelector);
      const section = document.querySelector(
        `section[data-shell-destination="${viewName}"]`,
      );
      const currentItem = document.querySelector(
        '.shell-rail-item[aria-current="page"]',
      );

      const shellElements = document.querySelectorAll(".app, .app *");
      let colResizeCount = 0;
      const colResizeSamples: string[] = [];
      for (const element of Array.from(shellElements)) {
        const cursor = window.getComputedStyle(element).cursor;
        if (cursor.includes("col-resize")) {
          colResizeCount += 1;
          if (colResizeSamples.length < 5) {
            const classes = (element.getAttribute("class") ?? "")
              .split(/\s+/)
              .filter((part) => part.length > 0)
              .slice(0, 2)
              .join(".");
            colResizeSamples.push(
              `${element.tagName.toLowerCase()}${classes.length > 0 ? `.${classes}` : ""}`,
            );
          }
        }
      }

      const documentElement = document.documentElement;
      const body = document.body;

      return {
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
          scrollX: window.scrollX,
          scrollY: window.scrollY,
        },
        documentOverflow: {
          scrollWidth: documentElement.scrollWidth,
          scrollHeight: documentElement.scrollHeight,
          clientWidth: documentElement.clientWidth,
          clientHeight: documentElement.clientHeight,
        },
        bodyOverflow: {
          scrollWidth: body.scrollWidth,
          scrollHeight: body.scrollHeight,
          clientWidth: body.clientWidth,
          clientHeight: body.clientHeight,
        },
        activeDestination: app?.getAttribute("data-active-destination") ?? null,
        contentRailOpen: app?.getAttribute("data-content-rail") ?? null,
        rail: toInfo(rail),
        railItemCurrent:
          currentItem?.getAttribute("data-shell-destination") ?? null,
        stage: toInfo(stage),
        canvas: {
          ...toInfo(canvas),
          count: document.querySelectorAll(".shell-stage canvas").length,
        },
        composerRegion: {
          ...toInfo(composerRegion),
          count: document.querySelectorAll("[data-composer-region]").length,
        },
        appComposer: {
          ...toInfo(appComposer),
          count: document.querySelectorAll(".app-composer").length,
        },
        panel: toInfo(panel),
        section: toInfo(section),
        divider: {
          separatorCount: document.querySelectorAll('[role="separator"]')
            .length,
          attrCount: document.querySelectorAll(
            "[data-resize-divider], [data-panel-resize]",
          ).length,
          colResizeCount,
          colResizeSamples,
        },
      };
    },
    { viewName: view, panelSelector: STAGE_SELECTORS[view] },
  );
}

function checkDesktopLayout(
  checker: Checker,
  label: string,
  view: ViewName,
  snapshot: LayoutSnapshot,
): void {
  const viewportWidth = snapshot.viewport.width;
  const railRect = snapshot.rail.rect;
  const stageRect = snapshot.stage.rect;
  const canvasRect = snapshot.canvas.rect;
  const panelRect = snapshot.panel.rect;
  const composerRegionRect = snapshot.composerRegion.rect;
  const appComposerRect = snapshot.appComposer.rect;

  const railWidth = railRect?.width ?? 0;
  const expectedRail = expectedDesktopRailWidth(view, viewportWidth);
  const maxRail = viewportWidth - RAIL_WIDTH - FIELD_MIN_WIDTH;
  const clamp = DESTINATION_CLAMPS[view];
  const clamped = clampValue(view, viewportWidth);
  const expectedPanelWidth =
    railRect === null
      ? 0
      : railRect.width - RAIL_BORDER_WIDTH - 2 * PANEL_INSET_PADDING;

  checker.check(
    `${label}: data-active-destination matches`,
    snapshot.activeDestination === view,
    JSON.stringify({
      view,
      activeDestination: snapshot.activeDestination,
    }),
  );

  checker.check(
    `${label}: content rail width matches destination clamp`,
    Math.abs(railWidth - expectedRail) <= GEOMETRY_TOLERANCE &&
      railWidth <= maxRail + GEOMETRY_TOLERANCE,
    JSON.stringify({
      viewportWidth,
      view,
      railWidth,
      expectedRail,
      maxRail,
      railRect,
    }),
  );

  checker.check(
    `${label}: destination panel visible with positive width`,
    snapshot.panel.visible && panelRect !== null && panelRect.width > 0,
    JSON.stringify({ panel: snapshot.panel }),
  );

  checker.check(
    `${label}: destination panel fills rail minus inset padding`,
    panelRect !== null &&
      Math.abs(panelRect.width - expectedPanelWidth) <= GEOMETRY_TOLERANCE,
    JSON.stringify({
      view,
      panelWidth: panelRect?.width ?? null,
      expectedPanelWidth,
      railWidth: railRect?.width ?? null,
      railRect,
      panelRect,
    }),
  );

  checker.check(
    `${label}: destination panel within destination clamp min/max`,
    panelRect !== null &&
      panelRect.width >= clamp.min - GEOMETRY_TOLERANCE &&
      panelRect.width <= clamp.max + GEOMETRY_TOLERANCE &&
      panelRect.width <= clamped + GEOMETRY_TOLERANCE,
    JSON.stringify({
      view,
      panelWidth: panelRect?.width ?? null,
      clampMin: clamp.min,
      clampMax: clamp.max,
      clamped,
      panelRect,
    }),
  );

  checker.check(
    `${label}: destination panel inside rail horizontal bounds`,
    railRect !== null &&
      panelRect !== null &&
      panelRect.left >= railRect.left - GEOMETRY_TOLERANCE &&
      panelRect.right <= railRect.right + GEOMETRY_TOLERANCE,
    JSON.stringify({ railRect, panelRect }),
  );

  checker.check(
    `${label}: particle stage visible with positive width`,
    snapshot.stage.visible && stageRect !== null && stageRect.width > 0,
    JSON.stringify({ stage: snapshot.stage }),
  );

  checker.check(
    `${label}: particle canvas has positive size`,
    snapshot.canvas.count > 0 &&
      snapshot.canvas.visible &&
      canvasRect !== null &&
      canvasRect.width > 0 &&
      canvasRect.height > 0,
    JSON.stringify({ canvas: snapshot.canvas }),
  );

  checker.check(
    `${label}: stage does not overlap content rail`,
    stageRect !== null &&
      railRect !== null &&
      railRect.left >= stageRect.right - GEOMETRY_TOLERANCE,
    JSON.stringify({ stageRect, railRect }),
  );

  if (view === "settings") {
    checker.check(
      `${label}: Settings hides composer`,
      !snapshot.composerRegion.visible && !snapshot.appComposer.visible,
      JSON.stringify({
        composerRegion: snapshot.composerRegion,
        appComposer: snapshot.appComposer,
      }),
    );
  } else {
    checker.check(
      `${label}: composer region and form visible with positive width`,
      snapshot.composerRegion.visible &&
        snapshot.appComposer.visible &&
        composerRegionRect !== null &&
        appComposerRect !== null &&
        composerRegionRect.width > 0 &&
        appComposerRect.width > 0,
      JSON.stringify({
        composerRegion: snapshot.composerRegion,
        appComposer: snapshot.appComposer,
      }),
    );

    checker.check(
      `${label}: composer sits inside stage and left of rail`,
      stageRect !== null &&
        railRect !== null &&
        composerRegionRect !== null &&
        appComposerRect !== null &&
        composerRegionRect.left >= stageRect.left - GEOMETRY_TOLERANCE &&
        composerRegionRect.right <= railRect.left + GEOMETRY_TOLERANCE &&
        appComposerRect.left >= stageRect.left - GEOMETRY_TOLERANCE &&
        appComposerRect.right <= railRect.left + GEOMETRY_TOLERANCE,
      JSON.stringify({
        stageRect,
        railRect,
        composerRegionRect,
        appComposerRect,
      }),
    );
  }

  checker.check(
    `${label}: no resize divider or col-resize cursor`,
    snapshot.divider.separatorCount === 0 &&
      snapshot.divider.attrCount === 0 &&
      snapshot.divider.colResizeCount === 0,
    JSON.stringify(snapshot.divider),
  );
}

function checkOverflow(
  checker: Checker,
  label: string,
  view: ViewName,
  viewport: ViewportSize,
  snapshot: LayoutSnapshot,
): void {
  const viewportWidth = snapshot.viewport.width;
  const viewportHeight = snapshot.viewport.height;
  const railRect = snapshot.rail.rect;
  const panelRect = snapshot.panel.rect;

  const detail = JSON.stringify({
    view,
    viewport,
    inner: {
      width: viewportWidth,
      height: viewportHeight,
      scrollX: snapshot.viewport.scrollX,
      scrollY: snapshot.viewport.scrollY,
    },
    documentOverflow: snapshot.documentOverflow,
    bodyOverflow: snapshot.bodyOverflow,
    contentRailOpen: snapshot.contentRailOpen,
    rail: snapshot.rail,
    panel: snapshot.panel,
  });

  checker.check(
    `${label}: no document horizontal overflow`,
    snapshot.documentOverflow.scrollWidth <= viewportWidth + 1 &&
      snapshot.bodyOverflow.scrollWidth <= viewportWidth + 1,
    detail,
  );

  checker.check(
    `${label}: no document vertical overflow`,
    snapshot.documentOverflow.scrollHeight <= viewportHeight + 1 &&
      snapshot.bodyOverflow.scrollHeight <= viewportHeight + 1,
    detail,
  );

  checker.check(
    `${label}: window scroll origin`,
    Math.abs(snapshot.viewport.scrollX) <= 1 &&
      Math.abs(snapshot.viewport.scrollY) <= 1,
    detail,
  );

  checker.check(
    `${label}: content rail stays inside viewport`,
    snapshot.rail.visible &&
      railRect !== null &&
      railRect.width > 0 &&
      railRect.left >= -1 &&
      railRect.right <= viewportWidth + 1,
    detail,
  );

  checker.check(
    `${label}: visible destination panel stays inside viewport`,
    snapshot.panel.visible &&
      panelRect !== null &&
      panelRect.width > 0 &&
      panelRect.left >= -1 &&
      panelRect.right <= viewportWidth + 1 &&
      panelRect.top >= -1 &&
      panelRect.bottom <= viewportHeight + 1,
    detail,
  );

  if (viewport.width <= 1180) {
    const expectedDrawerWidth = Math.min(
      clampValue(view, viewportWidth),
      viewportWidth - 2 * SHEET_INSET,
    );
    checker.check(
      `${label}: navigation opens content drawer`,
      snapshot.contentRailOpen === "open" &&
        snapshot.rail.visible &&
        railRect !== null &&
        railRect.width > 0 &&
        Math.abs(railRect.width - expectedDrawerWidth) <= GEOMETRY_TOLERANCE,
      JSON.stringify({
        contentRailOpen: snapshot.contentRailOpen,
        rail: snapshot.rail,
        expectedDrawerWidth,
        viewportWidth,
      }),
    );
  }
}

async function measureCardWidths(
  page: Page,
  cardId: string,
): Promise<CardWidthSnapshot> {
  return await page.evaluate((id: string): CardWidthSnapshot => {
    const host = document.querySelector(`.card-host[data-card-id="${id}"]`);
    const iframe = host?.querySelector(".card-frame-iframe") ?? null;
    const frame = host?.querySelector(".card-body-frame") ?? null;
    const hostRect = host?.getBoundingClientRect() ?? null;
    const iframeRect = iframe?.getBoundingClientRect() ?? null;
    return {
      cardFound: host !== null,
      hostWidth: hostRect?.width ?? 0,
      hostHeight: hostRect?.height ?? 0,
      iframeCount: host?.querySelectorAll(".card-frame-iframe").length ?? 0,
      iframeWidth: iframeRect?.width ?? 0,
      iframeHeight: iframeRect?.height ?? 0,
      iframeStatus: frame?.getAttribute("data-frame-status") ?? null,
    };
  }, cardId);
}

async function waitForCardsRailWidth(
  page: Page,
  viewportWidth: number,
): Promise<void> {
  const expected = expectedDesktopRailWidth("cards", viewportWidth);
  await waitForCondition(page, async () => {
    const width = await page.evaluate(() => {
      const rail = document.querySelector("main[data-shell-content-rail]");
      return rail === null ? 0 : rail.getBoundingClientRect().width;
    });
    return Math.abs(width - expected) <= GEOMETRY_TOLERANCE;
  });
  await page.waitForTimeout(80);
}

async function measureCardAtViewport(
  page: Page,
  viewport: ViewportSize,
): Promise<CardWidthSnapshot> {
  await page.setViewportSize(viewport);
  await waitForCardsRailWidth(page, viewport.width);
  const snapshot = await waitForCondition(page, async () => {
    const current = await measureCardWidths(page, SEED_IDS.cardDecision);
    return current.cardFound &&
      current.iframeWidth > 0 &&
      current.iframeHeight > 0
      ? current
      : null;
  });
  return (
    snapshot ?? {
      cardFound: false,
      hostWidth: 0,
      hostHeight: 0,
      iframeCount: 0,
      iframeWidth: 0,
      iframeHeight: 0,
      iframeStatus: null,
    }
  );
}

async function readCardChrome(
  page: Page,
  cardId: string,
): Promise<CardChromeSnapshot> {
  return await page.evaluate((id: string): CardChromeSnapshot => {
    const toInfo = (el: Element | null): ElementInfo => {
      if (el === null) {
        return { rect: null, style: null, visible: false };
      }
      const bounds = el.getBoundingClientRect();
      const computed = window.getComputedStyle(el);
      const style: ElementStyleInfo = {
        display: computed.display,
        visibility: computed.visibility,
        opacity: Number(computed.opacity),
        cursor: computed.cursor,
        borderRadius: computed.borderRadius,
        borderTopWidth: computed.borderTopWidth,
        borderRightWidth: computed.borderRightWidth,
        borderBottomWidth: computed.borderBottomWidth,
        borderLeftWidth: computed.borderLeftWidth,
        backgroundColor: computed.backgroundColor,
      };
      const visible =
        bounds.width > 0 &&
        bounds.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        style.opacity > 0;
      return {
        rect: {
          left: bounds.left,
          top: bounds.top,
          right: bounds.right,
          bottom: bounds.bottom,
          width: bounds.width,
          height: bounds.height,
        },
        style,
        visible,
      };
    };

    const host = document.querySelector(`.card-host[data-card-id="${id}"]`);
    const stage = document.querySelector("[data-cards-stage]");
    const footer = host?.querySelector(".card-footer") ?? null;
    const contentScroll =
      host?.querySelector(".card-content-scroll") ?? null;
    const actions =
      host === null
        ? []
        : Array.from(host.querySelectorAll("[data-card-action]"));
    const withdraw = host?.querySelector("[data-card-withdraw]") ?? null;
    const expand = host?.querySelector("[data-card-expand]") ?? null;
    const evidence =
      host?.querySelector('[data-card-disclosure="evidence"]') ?? null;
    const checks =
      host?.querySelector('[data-card-disclosure="checks"]') ?? null;
    const evidenceRows =
      host === null
        ? []
        : Array.from(host.querySelectorAll("[data-evidence-row]"));
    const checkRows =
      host === null
        ? []
        : Array.from(host.querySelectorAll("[data-check-row]"));

    const detailOpen = (el: Element | null): boolean => {
      if (el === null) {
        return false;
      }
      if (el instanceof HTMLDetailsElement) {
        return el.open;
      }
      return el.hasAttribute("open");
    };

    return {
      hostVisible: toInfo(host).visible,
      stage: toInfo(stage),
      footer: toInfo(footer),
      contentScroll: toInfo(contentScroll),
      actionCount: actions.length,
      visibleActionCount: actions.filter((row) => toInfo(row).visible).length,
      withdraw: {
        ...toInfo(withdraw),
        count: host?.querySelectorAll("[data-card-withdraw]").length ?? 0,
      },
      expand: {
        ...toInfo(expand),
        count: host?.querySelectorAll("[data-card-expand]").length ?? 0,
        disabled:
          expand instanceof HTMLButtonElement ? expand.disabled : true,
      },
      evidence: {
        exists: evidence !== null,
        open: detailOpen(evidence),
        visible: toInfo(evidence).visible,
      },
      checks: {
        exists: checks !== null,
        open: detailOpen(checks),
        visible: toInfo(checks).visible,
      },
      evidenceRowCount: evidenceRows.length,
      visibleEvidenceRowCount: evidenceRows.filter(
        (row) => toInfo(row).visible,
      ).length,
      checkRowCount: checkRows.length,
      visibleCheckRowCount: checkRows.filter((row) => toInfo(row).visible)
        .length,
    };
  }, cardId);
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
    context.log(`layout ${label}: tolerated ${tolerated} sandbox noise error(s)`);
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
      checkHandleErrors(handle, checker, context, label);
      await handle.close().catch(() => undefined);
    }
  }
}

async function runDesktopAllocationChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  for (const viewport of DESKTOP_VIEWPORTS) {
    const viewportLabel = `desktop ${viewport.width}x${viewport.height}`;
    await withApp(
      context,
      checker,
      viewportLabel,
      { viewport },
      async ({ page }) => {
        for (const view of VIEWS) {
          const label = `${viewportLabel} ${view}`;
          const ready = await navigateTo(page, view);
          checker.check(
            `${label}: stage ready`,
            ready,
            JSON.stringify({ view, viewport }),
          );
          if (!ready) {
            continue;
          }
          const snapshot = await measureLayout(page, view);
          checkDesktopLayout(checker, label, view, snapshot);
        }
      },
    );
  }
}

async function runOverflowChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  for (const viewport of OVERFLOW_VIEWPORTS) {
    const viewportLabel = `overflow ${viewport.width}x${viewport.height}`;
    await withApp(
      context,
      checker,
      viewportLabel,
      { viewport },
      async ({ page }) => {
        for (const view of VIEWS) {
          const label = `${viewportLabel} ${view}`;
          const ready = await navigateTo(page, view);
          checker.check(
            `${label}: stage ready`,
            ready,
            JSON.stringify({ view, viewport }),
          );
          if (!ready) {
            continue;
          }
          const snapshot = await measureLayout(page, view);
          checkOverflow(checker, label, view, viewport, snapshot);
        }
      },
    );
  }
}

async function runCardsChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "cards";
  await withApp(
    context,
    checker,
    label,
    { viewport: { width: 1440, height: 900 } },
    async ({ page }) => {
      const ready = await navigateTo(page, "cards");
      checker.check(
        `${label}: Cards stage ready`,
        ready,
        JSON.stringify({ view: "cards" }),
      );
      if (!ready) {
        return;
      }

      await waitForNoSelector(page, "[data-card-loading]", 8000);
      const cardReady = await waitForCondition(page, async () => {
        const current = await measureCardWidths(page, SEED_IDS.cardDecision);
        return current.cardFound &&
          current.iframeCount > 0 &&
          current.iframeWidth > 0 &&
          current.iframeHeight > 0
          ? current
          : null;
      }, 10000);
      checker.check(
        `${label}: default decision card iframe ready`,
        cardReady !== null,
        JSON.stringify({ cardReady }),
      );

      const widths1280 = await measureCardAtViewport(page, {
        width: 1280,
        height: 800,
      });
      const widths1600 = await measureCardAtViewport(page, {
        width: 1600,
        height: 900,
      });
      const widths1440 = await measureCardAtViewport(page, {
        width: 1440,
        height: 900,
      });

      const widthSnapshots: Array<[string, CardWidthSnapshot]> = [
        ["1280x800", widths1280],
        ["1440x900", widths1440],
        ["1600x900", widths1600],
      ];
      for (const [viewportName, snapshot] of widthSnapshots) {
        checker.check(
          `${label}: card host and iframe readable at ${viewportName}`,
          snapshot.cardFound &&
            snapshot.hostWidth >= 480 &&
            snapshot.iframeWidth >= 480,
          JSON.stringify({ viewport: viewportName, snapshot }),
        );
      }
      checker.check(
        `${label}: card host wider at 1600 than at 1280`,
        widths1600.hostWidth > widths1280.hostWidth,
        JSON.stringify({ at1280: widths1280, at1600: widths1600 }),
      );
      checker.check(
        `${label}: iframe wider at 1600 than at 1280`,
        widths1600.iframeWidth > widths1280.iframeWidth,
        JSON.stringify({ at1280: widths1280, at1600: widths1600 }),
      );

      const chrome = await readCardChrome(page, SEED_IDS.cardDecision);
      checker.check(
        `${label}: card host visible`,
        chrome.hostVisible,
        JSON.stringify(chrome),
      );
      checker.check(
        `${label}: pinned footer visible inside cards stage`,
        chrome.footer.visible &&
          chrome.footer.rect !== null &&
          chrome.stage.rect !== null &&
          chrome.footer.rect.top >= chrome.stage.rect.top - 1 &&
          chrome.footer.rect.bottom <= chrome.stage.rect.bottom + 1 &&
          chrome.footer.rect.left >= chrome.stage.rect.left - 1 &&
          chrome.footer.rect.right <= chrome.stage.rect.right + 1,
        JSON.stringify({
          footer: chrome.footer,
          stage: chrome.stage,
        }),
      );
      checker.check(
        `${label}: footer pinned below content scroll`,
        chrome.contentScroll.rect !== null &&
          chrome.footer.rect !== null &&
          chrome.contentScroll.rect.bottom <= chrome.footer.rect.top + 1,
        JSON.stringify({
          contentScroll: chrome.contentScroll,
          footer: chrome.footer,
        }),
      );
      checker.check(
        `${label}: primary action buttons visible`,
        chrome.actionCount > 0 &&
          chrome.visibleActionCount === chrome.actionCount,
        JSON.stringify({
          actionCount: chrome.actionCount,
          visibleActionCount: chrome.visibleActionCount,
        }),
      );
      checker.check(
        `${label}: Withdraw button visible`,
        chrome.withdraw.count > 0 && chrome.withdraw.visible,
        JSON.stringify({ withdraw: chrome.withdraw }),
      );
      checker.check(
        `${label}: Expand button visible and enabled`,
        chrome.expand.count > 0 && chrome.expand.visible && !chrome.expand.disabled,
        JSON.stringify({ expand: chrome.expand }),
      );
      checker.check(
        `${label}: Evidence and Checks disclosures open by default`,
        chrome.evidence.exists &&
          chrome.evidence.open &&
          chrome.checks.exists &&
          chrome.checks.open,
        JSON.stringify({ evidence: chrome.evidence, checks: chrome.checks }),
      );
      checker.check(
        `${label}: Evidence and Check rows visible`,
        chrome.evidenceRowCount > 0 &&
          chrome.visibleEvidenceRowCount === chrome.evidenceRowCount &&
          chrome.checkRowCount > 0 &&
          chrome.visibleCheckRowCount === chrome.checkRowCount,
        JSON.stringify({
          evidenceRowCount: chrome.evidenceRowCount,
          visibleEvidenceRowCount: chrome.visibleEvidenceRowCount,
          checkRowCount: chrome.checkRowCount,
          visibleCheckRowCount: chrome.visibleCheckRowCount,
        }),
      );

      const expandButton = page.locator("[data-card-expand]").first();
      const expandEnabled = await expandButton.isEnabled().catch(() => false);
      checker.check(
        `${label}: Expand button enabled before click`,
        expandEnabled,
        JSON.stringify({ count: await expandButton.count() }),
      );
      if (expandEnabled) {
        await expandButton.click();
        const expandedReady = await waitForCondition(page, async () => {
          return await page.evaluate(() => {
            const panel = document.querySelector("[data-expanded-body]");
            if (!(panel instanceof HTMLElement)) {
              return null;
            }
            const rect = panel.getBoundingClientRect();
            const style = window.getComputedStyle(panel);
            if (
              style.display === "none" ||
              style.visibility === "hidden" ||
              rect.width <= 0 ||
              rect.height <= 0
            ) {
              return null;
            }
            const iframe = panel.querySelector(
              ".card-expanded-body .card-frame-iframe",
            );
            if (!(iframe instanceof HTMLElement)) {
              return null;
            }
            const iframeRect = iframe.getBoundingClientRect();
            if (iframeRect.width <= 0 || iframeRect.height <= 0) {
              return null;
            }
            return {
              role: panel.getAttribute("role"),
              ariaModal: panel.getAttribute("aria-modal"),
              width: rect.width,
              height: rect.height,
              iframeWidth: iframeRect.width,
              iframeHeight: iframeRect.height,
              closeButton: panel.querySelector("[data-expanded-close]") !== null,
            };
          });
        });
        checker.check(
          `${label}: Expand opens expanded viewer dialog with body iframe`,
          expandedReady !== null &&
            expandedReady.role === "dialog" &&
            expandedReady.iframeWidth > 0 &&
            expandedReady.iframeHeight > 0 &&
            expandedReady.closeButton,
          JSON.stringify({ expandedReady }),
        );
        const closeButton = page.locator("[data-expanded-close]").first();
        const closeVisible = await closeButton.isVisible().catch(() => false);
        if (closeVisible) {
          await closeButton.click();
        }
        const closed = await waitForDetached(page, "[data-expanded-body]", 3000);
        const remaining = await page.locator("[data-expanded-body]").count();
        checker.check(
          `${label}: expanded viewer closes`,
          closed && remaining === 0,
          JSON.stringify({ closed, remaining }),
        );
      }

      const layout = await measureLayout(page, "cards");
      const panelStyle = layout.panel.style;
      checker.check(
        "visual-identity: representative panel borderRadius is 5px",
        panelStyle !== null && panelStyle.borderRadius === "5px",
        JSON.stringify({ panelStyle }),
      );
      checker.check(
        "visual-identity: representative panel border width is 1px",
        panelStyle !== null &&
          panelStyle.borderTopWidth === "1px" &&
          panelStyle.borderRightWidth === "1px" &&
          panelStyle.borderBottomWidth === "1px" &&
          panelStyle.borderLeftWidth === "1px",
        JSON.stringify({ panelStyle }),
      );
      const background = panelStyle
        ? parseCssColor(panelStyle.backgroundColor)
        : null;
      checker.check(
        "visual-identity: representative panel background is opaque warm rgb",
        background !== null &&
          background.a === 1 &&
          background.r > 0 &&
          background.g > 0 &&
          background.b > 0 &&
          background.r > background.b,
        JSON.stringify({
          backgroundColor: panelStyle?.backgroundColor ?? null,
          background,
        }),
      );
      checker.check(
        "visual-identity: particle canvas still present and visible",
        layout.canvas.count > 0 &&
          layout.canvas.visible &&
          layout.canvas.rect !== null &&
          layout.canvas.rect.width > 0 &&
          layout.canvas.rect.height > 0,
        JSON.stringify({ canvas: layout.canvas }),
      );
    },
  );
}

async function readPreferencesSnapshot(
  page: Page,
): Promise<PreferencesSnapshot> {
  return await page.evaluate((): PreferencesSnapshot => {
    const app = document.querySelector(".app");
    const currentItems = document.querySelectorAll(
      '.shell-rail-item[aria-current="page"]',
    );
    const current = currentItems[0] ?? null;
    const focusSelect = document.querySelector("select[data-project-focus]");
    const selectedOption =
      focusSelect instanceof HTMLSelectElement
        ? (focusSelect.selectedOptions[0] ?? null)
        : null;
    return {
      activeDestination: app?.getAttribute("data-active-destination") ?? null,
      railCurrent: current?.getAttribute("data-shell-destination") ?? null,
      railCurrentCount: currentItems.length,
      projectFocusValue:
        focusSelect instanceof HTMLSelectElement ? focusSelect.value : null,
      projectFocusLabel: selectedOption?.textContent?.trim() ?? null,
    };
  });
}

async function runPreferencesChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = "preferences";
  await withApp(
    context,
    checker,
    label,
    {
      viewport: { width: 1440, height: 900 },
      localStorage: {
        [PREFERENCES_KEY]: JSON.stringify({
          destination: "tasks",
          projectFocus: SEED_IDS.projectHarbor,
        }),
      },
    },
    async ({ page }) => {
      const ready = await waitForStageReady(page, "tasks");
      checker.check(
        `${label}: stored destination opens Tasks`,
        ready && (await waitForVisible(page, '[data-shell-view="tasks"]')),
        JSON.stringify({ ready, view: "tasks" }),
      );
      if (!ready) {
        return;
      }
      await page.waitForTimeout(80);
      const restored = await waitForCondition(page, async () => {
        const current = await readPreferencesSnapshot(page);
        return current.activeDestination === "tasks" &&
          current.railCurrent === "tasks" &&
          current.railCurrentCount === 1 &&
          current.projectFocusValue === SEED_IDS.projectHarbor &&
          current.projectFocusLabel === SEED_TEXT.projectHarborName
          ? current
          : null;
      });
      checker.check(
        `${label}: data-active-destination and rail aria-current match stored destination`,
        restored !== null &&
          restored.activeDestination === "tasks" &&
          restored.railCurrent === "tasks" &&
          restored.railCurrentCount === 1,
        JSON.stringify({ restored }),
      );
      checker.check(
        `${label}: Project focus select restores stored project`,
        restored !== null &&
          restored.projectFocusValue === SEED_IDS.projectHarbor &&
          restored.projectFocusLabel === SEED_TEXT.projectHarborName,
        JSON.stringify({
          expectedId: SEED_IDS.projectHarbor,
          expectedLabel: SEED_TEXT.projectHarborName,
          restored,
        }),
      );
    },
  );
}

const TASKS_LAYOUT_VIEWPORTS: readonly ViewportSize[] = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
];

const TASKS_LAYOUT_EMPTY_VIEWPORTS: readonly ViewportSize[] = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

const TASKS_LAYOUT_TOLERANCE = 1.5;
const TASKS_LAYOUT_LONG_TASK_ID =
  "0190d8f0-0000-7000-8000-100000000000";
const TASKS_LAYOUT_LONG_TASK_TITLE =
  "Long description task for detail scrolling";

interface TasksLayoutRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface TasksLayoutPaneInfo {
  rect: TasksLayoutRect;
  clientRect: TasksLayoutRect;
  scrollTop: number;
  scrollHeight: number;
  clientWidth: number;
  clientHeight: number;
  maxHeight: string;
  overflowY: string;
}

interface TasksLayoutRowInfo {
  id: string;
  rect: TasksLayoutRect;
  fullyInsideList: boolean;
  centerHitTaskId: string | null;
  centerHitIsRow: boolean;
}

interface TasksLayoutSnapshot {
  viewport: {
    width: number;
    height: number;
    scrollX: number;
    scrollY: number;
  };
  documentOverflow: {
    scrollWidth: number;
    scrollHeight: number;
    clientWidth: number;
    clientHeight: number;
  };
  bodyOverflow: {
    scrollWidth: number;
    scrollHeight: number;
    clientWidth: number;
    clientHeight: number;
  };
  contentRailOpen: string | null;
  containerWidth: number;
  stage: TasksLayoutRect | null;
  listPane: TasksLayoutPaneInfo | null;
  detailPane: TasksLayoutPaneInfo | null;
  rows: TasksLayoutRowInfo[];
}

interface TasksLayoutFocusSnapshot {
  focusedIsRow: boolean;
  focusedId: string | null;
  focusedFullyInside: boolean;
  focusedIsLast: boolean;
  scrollTop: number;
}

interface TasksLayoutEmptyGeometry {
  listPane: TasksLayoutRect | null;
  listPaneClient: TasksLayoutRect | null;
  detailPane: TasksLayoutRect | null;
  detailPaneClient: TasksLayoutRect | null;
  empty: TasksLayoutRect | null;
  hint: TasksLayoutRect | null;
  detailExists: boolean;
  emptyVisible: boolean;
  hintVisible: boolean;
}

function createTasksLayoutSeedTasks(): readonly Record<string, unknown>[] {
  const baseTime = Date.parse("2026-12-20T12:00:00.000Z");
  const titles: readonly string[] = [
    TASKS_LAYOUT_LONG_TASK_TITLE,
    "Verify split pane gutters",
    "Check keyboard focus ring",
    "Audit filter count badges",
    "Confirm drawer scroll lock",
    "Review empty filter copy",
    "Inspect row hit-test coverage",
    "Validate detail tab labels",
    "Exercise timeline placeholder",
    "Check task key sorting",
    "Verify pointer wheel scroll",
    "Confirm minimum list height",
    "Inspect narrow layout stacking",
    "Validate pane scroll stability",
    "Check selected row styling",
    "Review description wrapping",
    "Confirm project focus filtering",
    "Validate stage overflow bounds",
  ];
  const descriptionParagraphs = Array.from(
    { length: 48 },
    (_, index) =>
      `Paragraph ${index + 1}: this seeded description is intentionally long so the task overview detail pane must scroll independently from the task list while the surrounding stage geometry stays stable across pointer and keyboard interaction.`,
  );
  const longDescription = descriptionParagraphs.join("\n\n");

  return titles.map((title, index) => {
    const timestamp = new Date(baseTime + index * 60_000).toISOString();
    const idSuffix = String(index).padStart(2, "0");
    return {
      id: `0190d8f0-0000-7000-8000-1000000000${idSuffix}`,
      projectId:
        index % 2 === 0 ? SEED_IDS.projectCore : SEED_IDS.projectHarbor,
      key: `LAY-${String(index + 1).padStart(2, "0")}`,
      title,
      description: index === 0 ? longDescription : `Layout task ${index + 1}.`,
      status: "open",
      outcome: null,
      summary: null,
      parentId: null,
      repoId: null,
      repoName: null,
      links: [],
      held: false,
      curvedLinked: false,
      curvedStatus: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      settledAt: null,
    };
  });
}

async function measureTasksLayout(page: Page): Promise<TasksLayoutSnapshot> {
  return await page.evaluate((): TasksLayoutSnapshot => {
    const toRect = (rect: DOMRect): TasksLayoutRect => ({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
    const toClientRect = (el: HTMLElement): TasksLayoutRect => {
      const bounds = el.getBoundingClientRect();
      const left = bounds.left + el.clientLeft;
      const top = bounds.top + el.clientTop;
      return {
        left,
        top,
        right: left + el.clientWidth,
        bottom: top + el.clientHeight,
        width: el.clientWidth,
        height: el.clientHeight,
      };
    };
    const toPane = (el: Element | null): TasksLayoutPaneInfo | null => {
      if (!(el instanceof HTMLElement)) {
        return null;
      }
      const bounds = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return {
        rect: toRect(bounds),
        clientRect: toClientRect(el),
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
        maxHeight: style.maxHeight,
        overflowY: style.overflowY,
      };
    };

    const stageEl = document.querySelector("[data-tasks-stage]");
    const stageBodyEl = document.querySelector(".shell-stage-body");
    const listEl = document.querySelector("[data-tasks-list-pane]");
    const detailEl = document.querySelector("[data-tasks-detail-pane]");
    const listPane = toPane(listEl);
    const listClient = listPane?.clientRect ?? null;
    const rowEls =
      listEl === null
        ? []
        : Array.from(listEl.querySelectorAll("button[data-task-id]"));
    const rows: TasksLayoutRowInfo[] = rowEls.map((rowEl) => {
      const bounds = rowEl.getBoundingClientRect();
      const rect = toRect(bounds);
      const fullyInsideList =
        listClient !== null &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.left >= listClient.left - 1.5 &&
        rect.right <= listClient.right + 1.5 &&
        rect.top >= listClient.top - 1.5 &&
        rect.bottom <= listClient.bottom + 1.5;
      const cx = bounds.left + bounds.width / 2;
      const cy = bounds.top + bounds.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      const hitButton =
        hit instanceof Element ? hit.closest("button[data-task-id]") : null;
      const centerHitTaskId = hitButton?.getAttribute("data-task-id") ?? null;
      const id = rowEl.getAttribute("data-task-id") ?? "";
      return {
        id,
        rect,
        fullyInsideList,
        centerHitTaskId,
        centerHitIsRow: hitButton === rowEl,
      };
    });

    // Container width is measured on .shell-stage-body, the named container
    // queried by the Tasks stage two-pane/stacked rules.
    const containerWidth =
      stageBodyEl !== null
        ? stageBodyEl.getBoundingClientRect().width
        : stageEl !== null
          ? stageEl.getBoundingClientRect().width
          : 0;
    const app = document.querySelector(".app");
    const doc = document.documentElement;
    const body = document.body;
    return {
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      },
      documentOverflow: {
        scrollWidth: doc.scrollWidth,
        scrollHeight: doc.scrollHeight,
        clientWidth: doc.clientWidth,
        clientHeight: doc.clientHeight,
      },
      bodyOverflow: {
        scrollWidth: body.scrollWidth,
        scrollHeight: body.scrollHeight,
        clientWidth: body.clientWidth,
        clientHeight: body.clientHeight,
      },
      contentRailOpen: app?.getAttribute("data-content-rail") ?? null,
      containerWidth,
      stage: stageEl === null ? null : toRect(stageEl.getBoundingClientRect()),
      listPane,
      detailPane: toPane(detailEl),
      rows,
    };
  });
}

function tasksRectInside(
  inner: TasksLayoutRect,
  outer: TasksLayoutRect,
  tolerance = TASKS_LAYOUT_TOLERANCE,
): boolean {
  return (
    inner.left >= outer.left - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.top >= outer.top - tolerance &&
    inner.bottom <= outer.bottom + tolerance
  );
}

function tasksRectsIntersect(
  first: TasksLayoutRect,
  second: TasksLayoutRect,
): boolean {
  return (
    first.left < second.right &&
    second.left < first.right &&
    first.top < second.bottom &&
    second.top < first.bottom
  );
}

function tasksRectsClose(
  first: TasksLayoutRect | null,
  second: TasksLayoutRect | null,
  tolerance = TASKS_LAYOUT_TOLERANCE,
): boolean {
  if (first === null || second === null) {
    return first === second;
  }
  return (
    Math.abs(first.left - second.left) <= tolerance &&
    Math.abs(first.top - second.top) <= tolerance &&
    Math.abs(first.right - second.right) <= tolerance &&
    Math.abs(first.bottom - second.bottom) <= tolerance &&
    Math.abs(first.width - second.width) <= tolerance &&
    Math.abs(first.height - second.height) <= tolerance
  );
}

function tasksPaneGeometryStable(
  first: TasksLayoutSnapshot,
  second: TasksLayoutSnapshot,
  tolerance = TASKS_LAYOUT_TOLERANCE,
): boolean {
  return (
    tasksRectsClose(first.stage, second.stage, tolerance) &&
    tasksRectsClose(first.listPane?.rect ?? null, second.listPane?.rect ?? null, tolerance) &&
    tasksRectsClose(
      first.detailPane?.rect ?? null,
      second.detailPane?.rect ?? null,
      tolerance,
    )
  );
}

async function readTasksFocusSnapshot(
  page: Page,
): Promise<TasksLayoutFocusSnapshot> {
  return await page.evaluate((): TasksLayoutFocusSnapshot => {
    const active = document.activeElement;
    const list = document.querySelector("[data-tasks-list-pane]");
    const activeButton =
      active instanceof HTMLButtonElement &&
      active.matches("button[data-task-id]")
        ? active
        : null;
    const isRow =
      activeButton !== null && list !== null && list.contains(activeButton);
    let focusedFullyInside = false;
    if (activeButton !== null && isRow && list instanceof HTMLElement) {
      const bounds = list.getBoundingClientRect();
      const left = bounds.left + list.clientLeft;
      const top = bounds.top + list.clientTop;
      const right = left + list.clientWidth;
      const bottom = top + list.clientHeight;
      const rowRect = activeButton.getBoundingClientRect();
      focusedFullyInside =
        rowRect.width > 0 &&
        rowRect.height > 0 &&
        rowRect.left >= left - 1.5 &&
        rowRect.right <= right + 1.5 &&
        rowRect.top >= top - 1.5 &&
        rowRect.bottom <= bottom + 1.5;
    }
    const rows =
      list === null
        ? []
        : Array.from(list.querySelectorAll("button[data-task-id]"));
    const last = rows.length > 0 ? rows[rows.length - 1] : null;
    return {
      focusedIsRow: isRow,
      focusedId:
        isRow && activeButton !== null
          ? activeButton.getAttribute("data-task-id")
          : null,
      focusedFullyInside,
      focusedIsLast: isRow && activeButton !== null && activeButton === last,
      scrollTop: list instanceof HTMLElement ? list.scrollTop : 0,
    };
  });
}

async function setTasksPaneScrollTop(
  page: Page,
  selector: string,
  value: number,
): Promise<void> {
  await page.evaluate(
    ({ paneSelector, scrollTop }: { paneSelector: string; scrollTop: number }) => {
      const pane = document.querySelector(paneSelector);
      if (pane instanceof HTMLElement) {
        pane.scrollTop = scrollTop;
      }
    },
    { paneSelector: selector, scrollTop: value },
  );
}

async function readTasksEmptyGeometry(
  page: Page,
): Promise<TasksLayoutEmptyGeometry> {
  return await page.evaluate((): TasksLayoutEmptyGeometry => {
    const toRect = (rect: DOMRect): TasksLayoutRect => ({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
    const toClientRect = (el: HTMLElement): TasksLayoutRect => {
      const bounds = el.getBoundingClientRect();
      const left = bounds.left + el.clientLeft;
      const top = bounds.top + el.clientTop;
      return {
        left,
        top,
        right: left + el.clientWidth,
        bottom: top + el.clientHeight,
        width: el.clientWidth,
        height: el.clientHeight,
      };
    };
    const visible = (el: Element | null): boolean => {
      if (!(el instanceof HTMLElement)) {
        return false;
      }
      const bounds = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return (
        bounds.width > 0 &&
        bounds.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity) > 0
      );
    };
    const listPane = document.querySelector("[data-tasks-list-pane]");
    const detailPane = document.querySelector("[data-tasks-detail-pane]");
    const emptyEl = document.querySelector(
      '[data-tasks-list-empty="filter"]',
    );
    const hintEl = document.querySelector("[data-task-select-hint]");
    return {
      listPane:
        listPane instanceof HTMLElement
          ? toRect(listPane.getBoundingClientRect())
          : null,
      listPaneClient:
        listPane instanceof HTMLElement ? toClientRect(listPane) : null,
      detailPane:
        detailPane instanceof HTMLElement
          ? toRect(detailPane.getBoundingClientRect())
          : null,
      detailPaneClient:
        detailPane instanceof HTMLElement ? toClientRect(detailPane) : null,
      empty:
        emptyEl instanceof HTMLElement
          ? toRect(emptyEl.getBoundingClientRect())
          : null,
      hint:
        hintEl instanceof HTMLElement ? toRect(hintEl.getBoundingClientRect()) : null,
      detailExists: document.querySelector("[data-task-detail]") !== null,
      emptyVisible: visible(emptyEl),
      hintVisible: visible(hintEl),
    };
  });
}

async function runTasksLayoutChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const hubTasks = createTasksLayoutSeedTasks();

  for (const viewport of TASKS_LAYOUT_VIEWPORTS) {
    const label = `tasks-layout ${viewport.width}x${viewport.height}`;
    await withApp(
      context,
      checker,
      label,
      { viewport, hubTasks, hubDrones: [] },
      async ({ page }) => {
        const ready = await navigateTo(page, "tasks");
        checker.check(
          `${label}: Tasks stage ready`,
          ready,
          JSON.stringify({ viewport }),
        );
        if (!ready) {
          return;
        }
        const panesReady = await waitForCondition(page, async () => {
          if (!(await waitForVisible(page, "[data-tasks-list]", 5000))) {
            return null;
          }
          const current = await measureTasksLayout(page);
          return current.rows.length >= 18 &&
            current.listPane !== null &&
            current.detailPane !== null &&
            current.stage !== null
            ? current
            : null;
        }, 8000);
        checker.check(
          `${label}: task panes and rows ready`,
          panesReady !== null,
          JSON.stringify({ rowCount: panesReady?.rows.length ?? 0 }),
        );
        if (panesReady === null) {
          return;
        }
        const initial = panesReady;

        if (viewport.width <= 1180) {
          checker.check(
            `${label}: drawer open at narrow viewport`,
            initial.contentRailOpen === "open",
            JSON.stringify({
              contentRailOpen: initial.contentRailOpen,
              viewport,
            }),
          );
        }

        const containedHitRows = initial.rows.filter(
          (row) =>
            row.fullyInsideList &&
            row.centerHitIsRow &&
            row.centerHitTaskId === row.id,
        );
        checker.check(
          `${label}: visible task row sits fully inside list pane and hit-test reaches row button`,
          containedHitRows.length > 0,
          JSON.stringify({
            containerWidth: initial.containerWidth,
            paneClientRect: initial.listPane?.clientRect ?? null,
            rows: initial.rows.slice(0, 4),
          }),
        );

        checker.check(
          `${label}: no document horizontal overflow`,
          initial.documentOverflow.scrollWidth <= initial.viewport.width + 1 &&
            initial.bodyOverflow.scrollWidth <= initial.viewport.width + 1,
          JSON.stringify({
            viewport: initial.viewport,
            documentOverflow: initial.documentOverflow,
            bodyOverflow: initial.bodyOverflow,
          }),
        );
        checker.check(
          `${label}: no document vertical overflow`,
          initial.documentOverflow.scrollHeight <= initial.viewport.height + 1 &&
            initial.bodyOverflow.scrollHeight <= initial.viewport.height + 1,
          JSON.stringify({
            viewport: initial.viewport,
            documentOverflow: initial.documentOverflow,
            bodyOverflow: initial.bodyOverflow,
          }),
        );

        const listPane = initial.listPane;
        const detailPane = initial.detailPane;
        const twoPane = initial.containerWidth >= 560;
        const expectedTwoPane = viewport.width >= 1280;
        checker.check(
          `${label}: container width selects expected layout branch`,
          twoPane === expectedTwoPane,
          JSON.stringify({
            containerWidth: initial.containerWidth,
            twoPane,
            expectedTwoPane,
            viewport,
          }),
        );
        if (listPane !== null && detailPane !== null) {
          if (twoPane) {
            checker.check(
              `${label}: two-pane layout has list and detail side by side`,
              detailPane.rect.left >= listPane.rect.right - 2 &&
                listPane.rect.width >= 239 &&
                detailPane.rect.width >= 319 &&
                listPane.rect.height > 0 &&
                detailPane.rect.height > 0,
              JSON.stringify({
                containerWidth: initial.containerWidth,
                listPane: listPane.rect,
                detailPane: detailPane.rect,
              }),
            );
          } else {
            const listMaxHeight = listPane.maxHeight.trim();
            checker.check(
              `${label}: stacked layout keeps bounded list and detail rows`,
              detailPane.rect.top >= listPane.rect.bottom - 2 &&
                listPane.rect.height >= 199 &&
                detailPane.rect.height > 0 &&
                !listMaxHeight.endsWith("%"),
              JSON.stringify({
                containerWidth: initial.containerWidth,
                listPane: listPane.rect,
                detailPane: detailPane.rect,
                listMaxHeight: listPane.maxHeight,
                listOverflowY: listPane.overflowY,
              }),
            );
          }
        }

        // Pointer scrolling over the list pane.
        const wheelStart = listPane?.scrollTop ?? 0;
        const viewportRowIdsBefore = new Set(
          initial.rows
            .filter((row) => row.fullyInsideList)
            .map((row) => row.id),
        );
        if (listPane !== null) {
          const wheelX =
            listPane.clientRect.left + listPane.clientRect.width / 2;
          const wheelY =
            listPane.clientRect.top + listPane.clientRect.height / 2;
          await page.mouse.move(wheelX, wheelY);
          await page.mouse.wheel(0, 600);
        }
        const wheeled = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          return current.listPane !== null &&
            current.listPane.scrollTop > wheelStart + 1
            ? current
            : null;
        }, 3000, 50);
        checker.check(
          `${label}: pointer wheel scrolls list pane`,
          wheeled !== null,
          JSON.stringify({
            wheelStart,
            listScrollTop: wheeled?.listPane?.scrollTop ?? null,
          }),
        );
        const newlyVisibleRows =
          wheeled === null
            ? []
            : wheeled.rows.filter(
                (row) =>
                  row.fullyInsideList && !viewportRowIdsBefore.has(row.id),
              );
        checker.check(
          `${label}: pointer wheel reveals later task rows`,
          newlyVisibleRows.length > 0,
          JSON.stringify({
            before: Array.from(viewportRowIdsBefore),
            after: wheeled?.rows
              .filter((row) => row.fullyInsideList)
              .map((row) => row.id) ?? [],
          }),
        );

        // Keyboard scrolling: reset to top, focus first row, Tab until list scrolls.
        await setTasksPaneScrollTop(page, "[data-tasks-list-pane]", 0);
        await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          return current.listPane !== null &&
            Math.abs(current.listPane.scrollTop) <= 1
            ? current
            : null;
        }, 2000, 30);
        await page.locator("button[data-task-id]").first().focus();
        let focusResult: TasksLayoutFocusSnapshot | null = null;
        for (let step = 0; step < initial.rows.length + 2; step += 1) {
          await page.keyboard.press("Tab");
          const current = await readTasksFocusSnapshot(page);
          focusResult = current;
          if (
            !current.focusedIsRow ||
            current.scrollTop > 0 ||
            current.focusedIsLast
          ) {
            break;
          }
        }
        checker.check(
          `${label}: keyboard Tab scrolls list to a focused task row`,
          focusResult !== null &&
            focusResult.focusedIsRow &&
            focusResult.scrollTop > 0,
          JSON.stringify({ focusResult }),
        );
        checker.check(
          `${label}: keyboard-focused task row fully inside list pane`,
          focusResult !== null &&
            focusResult.focusedIsRow &&
            focusResult.focusedFullyInside,
          JSON.stringify({ focusResult }),
        );

        // Independent pane scrolling and geometry stability.
        await setTasksPaneScrollTop(page, "[data-tasks-list-pane]", 0);
        await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          return current.listPane !== null &&
            Math.abs(current.listPane.scrollTop) <= 1
            ? current
            : null;
        }, 2000, 30);
        const beforeSelection = await measureTasksLayout(page);
        await page
          .locator(`button[data-task-id="${TASKS_LAYOUT_LONG_TASK_ID}"]`)
          .first()
          .click();
        const detailReady = await waitForVisible(page, "[data-task-detail]", 5000);
        const detailOverflow = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          const detail = current.detailPane;
          return detail !== null && detail.scrollHeight > detail.clientHeight + 1
            ? current
            : null;
        }, 5000, 50);
        checker.check(
          `${label}: long-description task detail overflows detail pane`,
          detailReady && detailOverflow !== null,
          JSON.stringify({
            detailReady,
            detailPane: detailOverflow?.detailPane ?? null,
          }),
        );
        if (detailOverflow === null) {
          return;
        }
        checker.check(
          `${label}: selecting a task keeps stage and pane rects stable`,
          tasksPaneGeometryStable(beforeSelection, detailOverflow),
          JSON.stringify({
            before: {
              stage: beforeSelection.stage,
              list: beforeSelection.listPane?.rect ?? null,
              detail: beforeSelection.detailPane?.rect ?? null,
            },
            after: {
              stage: detailOverflow.stage,
              list: detailOverflow.listPane?.rect ?? null,
              detail: detailOverflow.detailPane?.rect ?? null,
            },
          }),
        );

        await setTasksPaneScrollTop(page, "[data-tasks-list-pane]", 0);
        await setTasksPaneScrollTop(page, "[data-tasks-detail-pane]", 0);
        const baseline = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          return current.listPane !== null &&
            current.detailPane !== null &&
            Math.abs(current.listPane.scrollTop) <= 1 &&
            Math.abs(current.detailPane.scrollTop) <= 1
            ? current
            : null;
        }, 2000, 30);
        checker.check(
          `${label}: task panes reset to scroll origin`,
          baseline !== null,
          JSON.stringify({
            listScrollTop: baseline?.listPane?.scrollTop ?? null,
            detailScrollTop: baseline?.detailPane?.scrollTop ?? null,
          }),
        );
        if (baseline === null) {
          return;
        }

        const baselineListScroll = baseline.listPane?.scrollTop ?? 0;
        const baselineDetailScroll = baseline.detailPane?.scrollTop ?? 0;
        const detailMax = Math.max(
          0,
          (baseline.detailPane?.scrollHeight ?? 0) -
            (baseline.detailPane?.clientHeight ?? 0),
        );
        const listMax = Math.max(
          0,
          (baseline.listPane?.scrollHeight ?? 0) -
            (baseline.listPane?.clientHeight ?? 0),
        );
        const detailFirstTarget = Math.min(detailMax, 60);
        await setTasksPaneScrollTop(
          page,
          "[data-tasks-detail-pane]",
          detailFirstTarget,
        );
        const detailScrolled = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          const detail = current.detailPane;
          return detail !== null &&
            Math.abs(detail.scrollTop - detailFirstTarget) <= 1
            ? current
            : null;
        }, 2000, 40);
        const detailAfterFirst = detailScrolled?.detailPane?.scrollTop ?? 0;
        checker.check(
          `${label}: detail pane scrolls independently`,
          detailScrolled !== null &&
            detailFirstTarget > 0 &&
            detailAfterFirst > baselineDetailScroll,
          JSON.stringify({
            detailFirstTarget,
            detailAfterFirst,
            detailScrollHeight: baseline.detailPane?.scrollHeight ?? null,
            detailClientHeight: baseline.detailPane?.clientHeight ?? null,
          }),
        );
        checker.check(
          `${label}: scrolling detail pane leaves list pane scroll position unchanged`,
          detailScrolled !== null &&
            Math.abs(
              (detailScrolled.listPane?.scrollTop ?? 0) - baselineListScroll,
            ) <= 1,
          JSON.stringify({
            baselineListScroll,
            listScrollAfterDetail: detailScrolled?.listPane?.scrollTop ?? null,
          }),
        );

        const listTarget = Math.min(
          listMax,
          Math.max(90, baselineListScroll + 40),
        );
        await setTasksPaneScrollTop(page, "[data-tasks-list-pane]", listTarget);
        const listScrolled = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          const list = current.listPane;
          return list !== null && Math.abs(list.scrollTop - listTarget) <= 1
            ? current
            : null;
        }, 2000, 40);
        const listAfter = listScrolled?.listPane?.scrollTop ?? 0;
        checker.check(
          `${label}: list pane scrolls independently`,
          listScrolled !== null && listAfter > baselineListScroll,
          JSON.stringify({
            listTarget,
            listAfter,
            listScrollHeight: baseline.listPane?.scrollHeight ?? null,
            listClientHeight: baseline.listPane?.clientHeight ?? null,
          }),
        );
        checker.check(
          `${label}: scrolling list pane leaves detail scroll position unchanged`,
          listScrolled !== null &&
            Math.abs(
              (listScrolled.detailPane?.scrollTop ?? 0) - detailAfterFirst,
            ) <= 1,
          JSON.stringify({
            detailAfterFirst,
            detailScrollAfterList:
              listScrolled?.detailPane?.scrollTop ?? null,
          }),
        );

        const detailSecondTarget = Math.min(
          detailMax,
          Math.max(120, detailAfterFirst + 40),
        );
        await setTasksPaneScrollTop(
          page,
          "[data-tasks-detail-pane]",
          detailSecondTarget,
        );
        const detailScrolledAgain = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          const detail = current.detailPane;
          return detail !== null &&
            Math.abs(detail.scrollTop - detailSecondTarget) <= 1
            ? current
            : null;
        }, 2000, 40);
        const detailAfterSecond =
          detailScrolledAgain?.detailPane?.scrollTop ?? 0;
        checker.check(
          `${label}: detail pane scrolls again without moving list pane`,
          detailScrolledAgain !== null &&
            detailSecondTarget > detailAfterFirst &&
            detailAfterSecond > detailAfterFirst &&
            Math.abs(
              (detailScrolledAgain.listPane?.scrollTop ?? 0) - listAfter,
            ) <= 1,
          JSON.stringify({
            detailSecondTarget,
            detailAfterSecond,
            listAfter,
            listScrollAfterDetail:
              detailScrolledAgain?.listPane?.scrollTop ?? null,
          }),
        );

        const finalSnapshot =
          detailScrolledAgain ?? listScrolled ?? detailScrolled ?? baseline;
        checker.check(
          `${label}: stage and panes keep geometry across scrolling`,
          tasksPaneGeometryStable(baseline, finalSnapshot),
          JSON.stringify({
            before: {
              stage: baseline.stage,
              list: baseline.listPane?.rect ?? null,
              detail: baseline.detailPane?.rect ?? null,
            },
            after: {
              stage: finalSnapshot.stage,
              list: finalSnapshot.listPane?.rect ?? null,
              detail: finalSnapshot.detailPane?.rect ?? null,
            },
          }),
        );
      },
    );
  }

  for (const viewport of TASKS_LAYOUT_EMPTY_VIEWPORTS) {
    const label = `tasks-layout empty ${viewport.width}x${viewport.height}`;
    await withApp(
      context,
      checker,
      label,
      { viewport, hubTasks, hubDrones: [] },
      async ({ page }) => {
        const ready = await navigateTo(page, "tasks");
        checker.check(
          `${label}: Tasks stage ready`,
          ready,
          JSON.stringify({ viewport }),
        );
        if (!ready) {
          return;
        }
        const hintBefore = await waitForVisible(page, "[data-task-select-hint]", 5000);
        const detailBefore = await page.locator("[data-task-detail]").count();
        checker.check(
          `${label}: fresh Tasks view has no selected task`,
          hintBefore && detailBefore === 0,
          JSON.stringify({ hintBefore, detailCount: detailBefore }),
        );

        const filterButton = page
          .locator('[data-task-filter="closed"]')
          .first();
        await filterButton.click();
        const emptyReady = await waitForCondition(page, async () => {
          const geometry = await readTasksEmptyGeometry(page);
          return geometry.emptyVisible &&
            geometry.hintVisible &&
            geometry.empty !== null &&
            geometry.hint !== null
            ? geometry
            : null;
        }, 5000, 50);
        const geometry =
          emptyReady ?? (await readTasksEmptyGeometry(page));
        checker.check(
          `${label}: Closed filter shows empty list copy and no-selection hint`,
          geometry.emptyVisible &&
            geometry.hintVisible &&
            geometry.empty !== null &&
            geometry.hint !== null &&
            !geometry.detailExists,
          JSON.stringify(geometry),
        );
        checker.check(
          `${label}: empty-filter copy sits inside list pane`,
          geometry.empty !== null &&
            geometry.listPaneClient !== null &&
            tasksRectInside(geometry.empty, geometry.listPaneClient),
          JSON.stringify({
            empty: geometry.empty,
            listPane: geometry.listPane,
            listPaneClient: geometry.listPaneClient,
          }),
        );
        checker.check(
          `${label}: no-selection hint sits inside detail pane`,
          geometry.hint !== null &&
            geometry.detailPaneClient !== null &&
            tasksRectInside(geometry.hint, geometry.detailPaneClient),
          JSON.stringify({
            hint: geometry.hint,
            detailPane: geometry.detailPane,
            detailPaneClient: geometry.detailPaneClient,
          }),
        );
        checker.check(
          `${label}: empty-filter copy and no-selection hint do not overlap`,
          geometry.empty !== null &&
            geometry.hint !== null &&
            !tasksRectsIntersect(geometry.empty, geometry.hint),
          JSON.stringify({
            empty: geometry.empty,
            hint: geometry.hint,
          }),
        );
      },
    );
  }
}

interface NarrowDrawerHitInfo {
  found: boolean;
  rect: RectInfo | null;
  hitTestable: boolean;
  hitTag: string | null;
  inertAncestor: boolean;
}

interface NarrowDrawerSnapshot {
  viewport: {
    width: number;
    height: number;
    scrollX: number;
    scrollY: number;
  };
  documentOverflow: {
    scrollWidth: number;
    scrollHeight: number;
    clientWidth: number;
    clientHeight: number;
  };
  bodyOverflow: {
    scrollWidth: number;
    scrollHeight: number;
    clientWidth: number;
    clientHeight: number;
  };
  contentRailOpen: string | null;
  activeDestination: string | null;
  sheet: {
    found: boolean;
    visible: boolean;
    rect: RectInfo | null;
    backgroundColor: string;
    coversWorkspace: boolean;
  };
  dialog: {
    found: boolean;
    visible: boolean;
    rect: RectInfo | null;
    role: string | null;
    ariaModal: string | null;
    ariaLabelledby: string | null;
    inertAncestor: boolean;
    labelledHeadingExists: boolean;
  };
  focus: {
    inSheet: boolean;
    isToggle: boolean;
    isComposerTextarea: boolean;
    id: string | null;
    tag: string | null;
  };
  headerInert: boolean;
  railInert: boolean;
  stageInert: boolean;
  toggle: {
    found: boolean;
    visible: boolean;
    rect: RectInfo | null;
    labelText: string;
    badgeText: string;
    ariaExpanded: string | null;
    ariaControls: string | null;
    ariaLabel: string | null;
  };
  closeButton: {
    found: boolean;
    visible: boolean;
    insideSheet: boolean;
  };
  composer: {
    textarea: NarrowDrawerHitInfo;
    send: NarrowDrawerHitInfo;
  };
  transitions: {
    sheetProperty: string;
    sheetDuration: string;
    railProperty: string;
    railDuration: string;
  };
}

async function readNarrowDrawerSnapshot(
  page: Page,
): Promise<NarrowDrawerSnapshot> {
  return await page.evaluate((): NarrowDrawerSnapshot => {
    const toRect = (el: Element | null): RectInfo | null => {
      if (el === null) {
        return null;
      }
      const bounds = el.getBoundingClientRect();
      return {
        left: bounds.left,
        top: bounds.top,
        right: bounds.right,
        bottom: bounds.bottom,
        width: bounds.width,
        height: bounds.height,
      };
    };
    const isVisible = (el: Element | null): boolean => {
      if (!(el instanceof HTMLElement)) {
        return false;
      }
      const bounds = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return (
        bounds.width > 0 &&
        bounds.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity) > 0
      );
    };
    const isInert = (el: Element | null): boolean =>
      el !== null &&
      (el.hasAttribute("inert") || el.closest("[inert]") !== null);
    const hitInfo = (selector: string): NarrowDrawerHitInfo => {
      const el = document.querySelector(selector);
      const rect = toRect(el);
      let hitTestable = false;
      let hitTag: string | null = null;
      if (el !== null && rect !== null && rect.width > 0 && rect.height > 0) {
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(cx, cy);
        if (hit !== null) {
          const className = hit.getAttribute("class");
          hitTag =
            className !== null && className.length > 0
              ? `${hit.tagName.toLowerCase()}.${className
                  .split(/\s+/)
                  .filter((part) => part.length > 0)
                  .slice(0, 2)
                  .join(".")}`
              : hit.tagName.toLowerCase();
          hitTestable = hit === el || el.contains(hit);
        }
      }
      return {
        found: el !== null,
        rect,
        hitTestable,
        hitTag,
        inertAncestor: isInert(el),
      };
    };

    const app = document.querySelector(".app");
    const dialog = document.getElementById("shell-content-rail");
    const sheet = document.querySelector("[data-content-sheet]");
    const stage = document.querySelector(".shell-stage");
    const rail = document.querySelector("nav.shell-rail");
    const header = document.querySelector("header.shell-header");
    const toggle = document.querySelector("[data-content-toggle]");
    const toggleLabel =
      toggle?.querySelector(".shell-content-toggle-label") ?? null;
    const toggleBadge =
      toggle?.querySelector("[data-content-toggle-badge]") ?? null;
    const closeButton =
      dialog?.querySelector("[data-sheet-close]") ?? null;
    const heading = document.getElementById("shell-stage-heading");
    const active = document.activeElement;
    const sheetRect = toRect(sheet);
    const sheetStyle =
      sheet instanceof HTMLElement ? window.getComputedStyle(sheet) : null;
    const railStyle =
      dialog instanceof HTMLElement ? window.getComputedStyle(dialog) : null;
    const documentElement = document.documentElement;
    const body = document.body;

    return {
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      },
      documentOverflow: {
        scrollWidth: documentElement.scrollWidth,
        scrollHeight: documentElement.scrollHeight,
        clientWidth: documentElement.clientWidth,
        clientHeight: documentElement.clientHeight,
      },
      bodyOverflow: {
        scrollWidth: body.scrollWidth,
        scrollHeight: body.scrollHeight,
        clientWidth: body.clientWidth,
        clientHeight: body.clientHeight,
      },
      contentRailOpen: app?.getAttribute("data-content-rail") ?? null,
      activeDestination: app?.getAttribute("data-active-destination") ?? null,
      sheet: {
        found: sheet !== null,
        visible: isVisible(sheet),
        rect: sheetRect,
        backgroundColor: sheetStyle?.backgroundColor ?? "",
        coversWorkspace:
          sheetRect !== null &&
          sheetRect.left <= 1 &&
          sheetRect.top <= 1 &&
          sheetRect.right >= window.innerWidth - 1 &&
          sheetRect.bottom >= window.innerHeight - 1,
      },
      dialog: {
        found: dialog !== null,
        visible: isVisible(dialog),
        rect: toRect(dialog),
        role: dialog?.getAttribute("role") ?? null,
        ariaModal: dialog?.getAttribute("aria-modal") ?? null,
        ariaLabelledby: dialog?.getAttribute("aria-labelledby") ?? null,
        inertAncestor: isInert(dialog),
        labelledHeadingExists:
          heading !== null && dialog !== null && dialog.contains(heading),
      },
      focus: {
        inSheet:
          dialog !== null &&
          active !== null &&
          dialog.contains(active),
        isToggle: toggle !== null && active === toggle,
        isComposerTextarea:
          active instanceof HTMLElement &&
          active.matches("[data-composer-input]"),
        id: active instanceof HTMLElement ? active.id || null : null,
        tag: active === null ? null : active.tagName.toLowerCase(),
      },
      headerInert: isInert(header),
      railInert: isInert(rail),
      stageInert: isInert(stage),
      toggle: {
        found: toggle !== null,
        visible: isVisible(toggle),
        rect: toRect(toggle),
        labelText: (toggleLabel?.textContent ?? "").trim(),
        badgeText: (toggleBadge?.textContent ?? "").trim(),
        ariaExpanded: toggle?.getAttribute("aria-expanded") ?? null,
        ariaControls: toggle?.getAttribute("aria-controls") ?? null,
        ariaLabel: toggle?.getAttribute("aria-label") ?? null,
      },
      closeButton: {
        found: closeButton !== null,
        visible: isVisible(closeButton),
        insideSheet:
          closeButton !== null &&
          dialog !== null &&
          dialog.contains(closeButton),
      },
      composer: {
        textarea: hitInfo("[data-composer-input]"),
        send: hitInfo(".app-composer-send"),
      },
      transitions: {
        sheetProperty: sheetStyle?.transitionProperty ?? "",
        sheetDuration: sheetStyle?.transitionDuration ?? "",
        railProperty: railStyle?.transitionProperty ?? "",
        railDuration: railStyle?.transitionDuration ?? "",
      },
    };
  });
}

function transitionDisabled(property: string, duration: string): boolean {
  const properties = property
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const propertyNone =
    properties.length > 0 && properties.every((part) => part === "none");
  const durations = duration
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const durationZero =
    durations.length > 0 &&
    durations.every((part) => {
      const value = Number.parseFloat(part);
      return !Number.isNaN(value) && value === 0;
    });
  return propertyNone || durationZero;
}

function checkNarrowDocumentOverflow(
  checker: Checker,
  label: string,
  snapshot: NarrowDrawerSnapshot,
): void {
  const width = snapshot.viewport.width;
  const height = snapshot.viewport.height;
  const detail = JSON.stringify({
    viewport: snapshot.viewport,
    documentOverflow: snapshot.documentOverflow,
    bodyOverflow: snapshot.bodyOverflow,
  });
  checker.check(
    `${label}: no document horizontal overflow`,
    snapshot.documentOverflow.scrollWidth <= width + 1 &&
      snapshot.bodyOverflow.scrollWidth <= width + 1,
    detail,
  );
  checker.check(
    `${label}: no document vertical overflow`,
    snapshot.documentOverflow.scrollHeight <= height + 1 &&
      snapshot.bodyOverflow.scrollHeight <= height + 1,
    detail,
  );
}

async function isFocusInsideContentSheet(page: Page): Promise<boolean> {
  return await page.evaluate(() => {
    const sheet = document.getElementById("shell-content-rail");
    const active = document.activeElement;
    return (
      sheet !== null &&
      active !== null &&
      sheet.contains(active)
    );
  });
}

async function runNarrowDrawerChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = `narrow-drawer ${NARROW_DRAWER_VIEWPORT.width}x${NARROW_DRAWER_VIEWPORT.height}`;
  await withApp(
    context,
    checker,
    label,
    { viewport: NARROW_DRAWER_VIEWPORT },
    async ({ page }) => {
      const ready = await waitForStageReady(page, "cards");
      checker.check(
        `${label}: Cards stage ready`,
        ready,
        JSON.stringify({ viewport: NARROW_DRAWER_VIEWPORT }),
      );
      if (!ready) {
        return;
      }

      const opened = await waitForCondition(page, async () => {
        const snapshot = await readNarrowDrawerSnapshot(page);
        return snapshot.contentRailOpen === "open" &&
          snapshot.dialog.role === "dialog" &&
          snapshot.focus.inSheet
          ? snapshot
          : null;
      }, 4000);
      const initial = opened ?? (await readNarrowDrawerSnapshot(page));

      checker.check(
        `${label}: content rail open by default on first load`,
        initial.contentRailOpen === "open",
        JSON.stringify({ contentRailOpen: initial.contentRailOpen }),
      );
      checker.check(
        `${label}: sheet main has dialog semantics labelled by stage heading`,
        initial.dialog.found &&
          initial.dialog.visible &&
          initial.dialog.role === "dialog" &&
          initial.dialog.ariaModal === "true" &&
          initial.dialog.ariaLabelledby === "shell-stage-heading" &&
          initial.dialog.labelledHeadingExists &&
          !initial.dialog.inertAncestor,
        JSON.stringify({ dialog: initial.dialog }),
      );
      checker.check(
        `${label}: sheet is inset from top, right, bottom by 16px`,
        initial.dialog.rect !== null &&
          Math.abs(initial.dialog.rect.top - SHEET_INSET) <= GEOMETRY_TOLERANCE &&
          Math.abs(
            initial.dialog.rect.right -
              (initial.viewport.width - SHEET_INSET),
          ) <= GEOMETRY_TOLERANCE &&
          Math.abs(
            initial.dialog.rect.bottom -
              (initial.viewport.height - SHEET_INSET),
          ) <= GEOMETRY_TOLERANCE &&
          Math.abs(
            initial.dialog.rect.width -
              Math.min(
                clampValue("cards", initial.viewport.width),
                initial.viewport.width - 2 * SHEET_INSET,
              ),
          ) <= GEOMETRY_TOLERANCE,
        JSON.stringify({
          dialogRect: initial.dialog.rect,
          viewport: initial.viewport,
          expectedWidth: Math.min(
            clampValue("cards", initial.viewport.width),
            initial.viewport.width - 2 * SHEET_INSET,
          ),
        }),
      );
      checker.check(
        `${label}: scrim wrapper visible with background covering workspace`,
        initial.sheet.found &&
          initial.sheet.visible &&
          initial.sheet.coversWorkspace &&
          initial.sheet.backgroundColor.length > 0 &&
          initial.sheet.backgroundColor !== "transparent" &&
          !/rgba\(0,\s*0,\s*0,\s*0\)/.test(initial.sheet.backgroundColor),
        JSON.stringify({ sheet: initial.sheet }),
      );
      checker.check(
        `${label}: header, rail, and stage are inert while sheet is open`,
        initial.headerInert && initial.railInert && initial.stageInert,
        JSON.stringify({
          headerInert: initial.headerInert,
          railInert: initial.railInert,
          stageInert: initial.stageInert,
        }),
      );
      checker.check(
        `${label}: initial focus lands inside the sheet`,
        initial.focus.inSheet,
        JSON.stringify({ focus: initial.focus }),
      );
      checker.check(
        `${label}: content toggle shows label, open Card badge, and expanded state`,
        initial.toggle.found &&
          initial.toggle.visible &&
          initial.toggle.labelText === "Content" &&
          initial.toggle.badgeText === String(DEFAULT_OPEN_CARD_COUNT) &&
          initial.toggle.ariaExpanded === "true" &&
          initial.toggle.ariaControls === "shell-content-rail" &&
          initial.toggle.ariaLabel !== null &&
          initial.toggle.ariaLabel.includes("Content") &&
          initial.toggle.ariaLabel.includes(
            String(DEFAULT_OPEN_CARD_COUNT),
          ) &&
          /open\s+cards/i.test(initial.toggle.ariaLabel),
        JSON.stringify({ toggle: initial.toggle }),
      );
      checker.check(
        `${label}: composer textarea and Send are not hit-testable and are inert while open`,
        initial.composer.textarea.found &&
          !initial.composer.textarea.hitTestable &&
          initial.composer.textarea.inertAncestor &&
          initial.composer.send.found &&
          !initial.composer.send.hitTestable &&
          initial.composer.send.inertAncestor,
        JSON.stringify({ composer: initial.composer }),
      );
      checker.check(
        `${label}: reduced motion disables sheet and rail transitions`,
        transitionDisabled(
          initial.transitions.sheetProperty,
          initial.transitions.sheetDuration,
        ) &&
          transitionDisabled(
            initial.transitions.railProperty,
            initial.transitions.railDuration,
          ),
        JSON.stringify({ transitions: initial.transitions }),
      );
      checkNarrowDocumentOverflow(checker, `${label} open`, initial);

      let tabTrapOk = true;
      for (let index = 0; index < 4; index += 1) {
        await page.keyboard.press("Tab");
        if (!(await isFocusInsideContentSheet(page))) {
          tabTrapOk = false;
        }
      }
      for (let index = 0; index < 3; index += 1) {
        await page.keyboard.press("Shift+Tab");
        if (!(await isFocusInsideContentSheet(page))) {
          tabTrapOk = false;
        }
      }
      checker.check(
        `${label}: Tab and Shift+Tab stay inside the sheet`,
        tabTrapOk,
      );

      await page.keyboard.press("Escape");
      const closed = await waitForCondition(page, async () => {
        const snapshot = await readNarrowDrawerSnapshot(page);
        return snapshot.contentRailOpen === "closed" &&
          snapshot.dialog.role !== "dialog" &&
          snapshot.focus.isToggle &&
          !snapshot.stageInert
          ? snapshot
          : null;
      }, 3000);
      const closedSnapshot = closed ?? (await readNarrowDrawerSnapshot(page));
      checker.check(
        `${label}: Escape closes the sheet and restores focus to the toggle`,
        closedSnapshot.contentRailOpen === "closed" &&
          closedSnapshot.dialog.role === null &&
          closedSnapshot.dialog.ariaModal === null &&
          closedSnapshot.toggle.ariaExpanded === "false" &&
          closedSnapshot.focus.isToggle,
        JSON.stringify({
          contentRailOpen: closedSnapshot.contentRailOpen,
          dialog: closedSnapshot.dialog,
          toggle: closedSnapshot.toggle,
          focus: closedSnapshot.focus,
        }),
      );
      checker.check(
        `${label}: closing the sheet removes inert from the workspace`,
        !closedSnapshot.headerInert &&
          !closedSnapshot.railInert &&
          !closedSnapshot.stageInert,
        JSON.stringify({
          headerInert: closedSnapshot.headerInert,
          railInert: closedSnapshot.railInert,
          stageInert: closedSnapshot.stageInert,
        }),
      );
      checkNarrowDocumentOverflow(checker, `${label} closed`, closedSnapshot);

      await page.locator("[data-composer-input]").first().click();
      const textareaFocused = await page.evaluate(() => {
        const textarea = document.querySelector("[data-composer-input]");
        return (
          textarea instanceof HTMLElement &&
          document.activeElement === textarea
        );
      });
      checker.check(
        `${label}: composer textarea is focusable after close`,
        textareaFocused,
      );
      await page.locator("[data-composer-input]").first().fill("draft");
      await waitForCondition(page, async () => {
        return await page.evaluate(() => {
          const button = document.querySelector(".app-composer-send");
          return button instanceof HTMLButtonElement && !button.disabled;
        });
      }, 2000);
      const closedAfterTyping = await readNarrowDrawerSnapshot(page);
      checker.check(
        `${label}: composer textarea and Send are hit-testable after close`,
        closedAfterTyping.composer.textarea.hitTestable &&
          closedAfterTyping.composer.send.hitTestable,
        JSON.stringify({ composer: closedAfterTyping.composer }),
      );

      await page.locator("[data-content-toggle]").first().click();
      const reopened = await waitForCondition(page, async () => {
        const snapshot = await readNarrowDrawerSnapshot(page);
        return snapshot.contentRailOpen === "open" &&
          snapshot.dialog.role === "dialog"
          ? snapshot
          : null;
      }, 3000);
      const reopenedSnapshot =
        reopened ?? (await readNarrowDrawerSnapshot(page));
      checker.check(
        `${label}: content toggle reopens the sheet`,
        reopenedSnapshot.contentRailOpen === "open" &&
          reopenedSnapshot.dialog.role === "dialog",
        JSON.stringify({
          contentRailOpen: reopenedSnapshot.contentRailOpen,
          dialog: reopenedSnapshot.dialog,
        }),
      );
      checker.check(
        `${label}: sheet close button is visible inside the sheet`,
        reopenedSnapshot.closeButton.found &&
          reopenedSnapshot.closeButton.visible &&
          reopenedSnapshot.closeButton.insideSheet,
        JSON.stringify({ closeButton: reopenedSnapshot.closeButton }),
      );

      const backdropPoint = await page.evaluate(() => {
        const sheet = document.querySelector("[data-content-sheet]");
        const dialog = document.getElementById("shell-content-rail");
        if (!(sheet instanceof HTMLElement) || !(dialog instanceof HTMLElement)) {
          return null;
        }
        const sheetRect = sheet.getBoundingClientRect();
        const dialogRect = dialog.getBoundingClientRect();
        return {
          x: sheetRect.left + Math.max(4, (dialogRect.left - sheetRect.left) / 2),
          y: sheetRect.top + sheetRect.height / 2,
        };
      });
      if (backdropPoint === null) {
        checker.fail(
          `${label}: backdrop point measurable`,
          "sheet or dialog was not measurable for backdrop click",
        );
      } else {
        await page.mouse.click(backdropPoint.x, backdropPoint.y);
        const closedByBackdrop = await waitForCondition(page, async () => {
          const snapshot = await readNarrowDrawerSnapshot(page);
          return snapshot.contentRailOpen === "closed" &&
            snapshot.focus.isToggle
            ? snapshot
            : null;
        }, 3000);
        const closedByBackdropSnapshot =
          closedByBackdrop ?? (await readNarrowDrawerSnapshot(page));
        checker.check(
          `${label}: backdrop click closes the sheet and restores focus to the toggle`,
          closedByBackdropSnapshot.contentRailOpen === "closed" &&
            closedByBackdropSnapshot.dialog.role === null &&
            closedByBackdropSnapshot.focus.isToggle,
          JSON.stringify({
            backdropPoint,
            contentRailOpen: closedByBackdropSnapshot.contentRailOpen,
            dialog: closedByBackdropSnapshot.dialog,
            focus: closedByBackdropSnapshot.focus,
          }),
        );
      }

      const stillOpen = await page.evaluate(
        () =>
          document.querySelector(".app")?.getAttribute("data-content-rail") ===
          "open",
      );
      if (stillOpen) {
        await page.keyboard.press("Escape");
        await waitForCondition(page, async () => {
          return await page.evaluate(
            () =>
              document
                .querySelector(".app")
                ?.getAttribute("data-content-rail") === "closed",
          );
        }, 3000);
      }
      await page.locator("[data-content-toggle]").first().click();
      await waitForCondition(page, async () => {
        const snapshot = await readNarrowDrawerSnapshot(page);
        return snapshot.contentRailOpen === "open" &&
          snapshot.dialog.role === "dialog";
      }, 3000);
      await page.locator("[data-sheet-close]").first().click();
      const closedByButton = await waitForCondition(page, async () => {
        const snapshot = await readNarrowDrawerSnapshot(page);
        return snapshot.contentRailOpen === "closed" &&
          snapshot.focus.isToggle
          ? snapshot
          : null;
      }, 3000);
      const closedByButtonSnapshot =
        closedByButton ?? (await readNarrowDrawerSnapshot(page));
      checker.check(
        `${label}: close button closes the sheet and restores focus to the toggle`,
        closedByButtonSnapshot.contentRailOpen === "closed" &&
          closedByButtonSnapshot.dialog.role === null &&
          closedByButtonSnapshot.focus.isToggle,
        JSON.stringify({
          contentRailOpen: closedByButtonSnapshot.contentRailOpen,
          dialog: closedByButtonSnapshot.dialog,
          focus: closedByButtonSnapshot.focus,
        }),
      );

      await page
        .locator('button[data-shell-destination="tasks"]')
        .first()
        .click();
      const tasksReady = await waitForStageReady(page, "tasks");
      const navigated = await waitForCondition(page, async () => {
        const snapshot = await readNarrowDrawerSnapshot(page);
        return snapshot.contentRailOpen === "open" &&
          snapshot.dialog.role === "dialog" &&
          snapshot.activeDestination === "tasks" &&
          snapshot.focus.inSheet
          ? snapshot
          : null;
      }, 4000);
      const navigatedSnapshot =
        navigated ?? (await readNarrowDrawerSnapshot(page));
      checker.check(
        `${label}: navigation from closed state opens the sheet with destination dialog and focus inside`,
        tasksReady &&
          navigatedSnapshot.contentRailOpen === "open" &&
          navigatedSnapshot.activeDestination === "tasks" &&
          navigatedSnapshot.dialog.role === "dialog" &&
          navigatedSnapshot.dialog.ariaModal === "true" &&
          navigatedSnapshot.focus.inSheet,
        JSON.stringify({
          tasksReady,
          contentRailOpen: navigatedSnapshot.contentRailOpen,
          activeDestination: navigatedSnapshot.activeDestination,
          dialog: navigatedSnapshot.dialog,
          focus: navigatedSnapshot.focus,
        }),
      );
      checkNarrowDocumentOverflow(
        checker,
        `${label} navigated open`,
        navigatedSnapshot,
      );

      await page.keyboard.press("Escape");
      const dismissed = await waitForCondition(page, async () => {
        const snapshot = await readNarrowDrawerSnapshot(page);
        return snapshot.contentRailOpen === "closed" &&
          snapshot.focus.isToggle
          ? snapshot
          : null;
      }, 3000);
      const dismissedSnapshot =
        dismissed ?? (await readNarrowDrawerSnapshot(page));
      await page
        .locator("select[data-project-focus]")
        .selectOption(SEED_IDS.projectHarbor);
      await page.waitForTimeout(120);
      const afterFocusChange = await readNarrowDrawerSnapshot(page);
      checker.check(
        `${label}: explicit closed state stays closed after changing Project focus`,
        dismissedSnapshot.contentRailOpen === "closed" &&
          afterFocusChange.contentRailOpen === "closed" &&
          afterFocusChange.dialog.role === null &&
          !afterFocusChange.focus.inSheet,
        JSON.stringify({
          dismissed: {
            contentRailOpen: dismissedSnapshot.contentRailOpen,
            focus: dismissedSnapshot.focus,
          },
          afterFocusChange: {
            contentRailOpen: afterFocusChange.contentRailOpen,
            dialog: afterFocusChange.dialog,
            focus: afterFocusChange.focus,
          },
        }),
      );
    },
  );
}

export const layoutSuite: BrowserSuite = {
  name: "layout",
  async run(context: BrowserSuiteContext): Promise<SuiteReport> {
    const checker = createChecker("layout");
    try {
      await runDesktopAllocationChecks(context, checker);
      await runOverflowChecks(context, checker);
      await runCardsChecks(context, checker);
      await runPreferencesChecks(context, checker);
      await runTasksLayoutChecks(context, checker);
      await runNarrowDrawerChecks(context, checker);
    } catch (error) {
      checker.fail(
        "layout suite unexpected error",
        error instanceof Error ? error.message : String(error),
      );
    }
    return checker.report;
  },
};
