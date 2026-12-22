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

async function navigateTo(page: Page, view: ViewName): Promise<boolean> {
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
      viewportWidth - RAIL_WIDTH,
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

export const layoutSuite: BrowserSuite = {
  name: "layout",
  async run(context: BrowserSuiteContext): Promise<SuiteReport> {
    const checker = createChecker("layout");
    try {
      await runDesktopAllocationChecks(context, checker);
      await runOverflowChecks(context, checker);
      await runCardsChecks(context, checker);
      await runPreferencesChecks(context, checker);
    } catch (error) {
      checker.fail(
        "layout suite unexpected error",
        error instanceof Error ? error.message : String(error),
      );
    }
    return checker.report;
  },
};
