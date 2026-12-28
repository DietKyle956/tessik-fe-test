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
type WorkspaceViewName = Exclude<ViewName, "settings">;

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

const RAIL_WIDTH = 176;
const FIXED_DESTINATION_RAIL_WIDTH = RAIL_WIDTH * 2;

const DESTINATION_CLAMPS: Record<
  WorkspaceViewName,
  { min: number; percent: number; max: number }
> = {
  cards: {
    min: FIXED_DESTINATION_RAIL_WIDTH,
    percent: 0,
    max: FIXED_DESTINATION_RAIL_WIDTH,
  },
  tasks: {
    min: FIXED_DESTINATION_RAIL_WIDTH,
    percent: 0,
    max: FIXED_DESTINATION_RAIL_WIDTH,
  },
  activity: {
    min: FIXED_DESTINATION_RAIL_WIDTH,
    percent: 0,
    max: FIXED_DESTINATION_RAIL_WIDTH,
  },
  conversation: { min: 440, percent: 40, max: 640 },
};

const PREFERENCES_KEY = "tessik.shell.preferences.v1";
const FIELD_MIN_WIDTH = 320;
const PANEL_INSET_PADDING = 16;
const RAIL_BORDER_WIDTH = 1;
const GEOMETRY_TOLERANCE = 1.5;
const NARROW_DRAWER_MAX_WIDTH = 860;
const NARROW_DRAWER_VIEWPORT: ViewportSize = { width: 820, height: 768 };
const NARROW_SETTINGS_VIEWPORTS: readonly ViewportSize[] = [
  { width: 820, height: 768 },
  { width: 820, height: 540 },
];
const SHEET_INSET = 16;
const DEFAULT_OPEN_CARD_COUNT = 2;
const CARD_MODAL_MAX_WIDTH = 768;
const SETTINGS_DIALOG_MAX_WIDTH = 960;
const CARD_ROW_TYPE_LABELS: Record<string, string> = {
  decision: "Decision",
  note: "Note",
};
const CARD_ROW_STATUS_LABELS: Record<string, string> = {
  unread: "Unread",
  open: "Open",
  answered: "Answered",
  withdrawn: "Withdrawn",
};

const DESKTOP_VIEWPORTS: readonly ViewportSize[] = [
  { width: 1024, height: 768 },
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

interface ScrollMetricsSnapshot {
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
}

interface SettingsPanelMetricsSnapshot extends ScrollMetricsSnapshot {
  overflowX: string;
  overflowY: string;
  scrollTop: number;
}

interface SettingsControlSnapshot {
  tag: string;
  control: string;
  visible: boolean;
  rect: RectInfo | null;
}

interface ShellHitControlSnapshot {
  found: boolean;
  visible: boolean;
  inert: boolean;
  rect: RectInfo | null;
  hitInsideTarget: boolean;
  hitTarget: string | null;
}

interface ShellHitTestSnapshot {
  headerControl: ShellHitControlSnapshot;
  projectFocus: ShellHitControlSnapshot;
  railDestination: ShellHitControlSnapshot;
}

interface SettingsDialogSnapshot {
  layer: ElementInfo;
  scrim: ElementInfo;
  dialog: ElementInfo & {
    role: string | null;
    ariaModal: string | null;
    labelledBy: string | null;
  };
  header: ElementInfo;
  body: ElementInfo;
  stage: ElementInfo;
  subnav: ElementInfo;
  panel: ElementInfo;
  panelMetrics: SettingsPanelMetricsSnapshot;
  overflow: {
    dialog: ScrollMetricsSnapshot | null;
    header: ScrollMetricsSnapshot | null;
    body: ScrollMetricsSnapshot | null;
    stage: ScrollMetricsSnapshot | null;
    subnav: ScrollMetricsSnapshot | null;
    panel: ScrollMetricsSnapshot | null;
  };
  controls: SettingsControlSnapshot[];
  stageInsideDialog: boolean;
  headingInsideDialog: boolean;
}

interface ShellInertSnapshot {
  shellStage: boolean;
  contentSheet: boolean;
  header: boolean;
  rail: boolean;
  composerRegion: boolean;
}

interface UnderlyingWorkspaceSnapshot {
  sectionDestination: string | null;
  sectionFound: boolean;
  sectionVisible: boolean;
  stage: ElementInfo;
  stageInsideSection: boolean;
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
  workspaceView: string | null;
  contentRailOpen: string | null;
  railRole: string | null;
  railAriaModal: string | null;
  rail: ElementInfo;
  contentToggle: ElementInfo;
  railItemCurrent: string | null;
  stage: ElementInfo;
  contentSheet: ElementInfo;
  shellHeader: ElementInfo;
  shellRail: ElementInfo;
  shellHitTest: ShellHitTestSnapshot;
  canvas: ElementInfo & { count: number };
  composerRegion: ElementInfo & { count: number };
  appComposer: ElementInfo & { count: number };
  panel: ElementInfo;
  section: ElementInfo;
  settingsDialog: SettingsDialogSnapshot | null;
  inert: ShellInertSnapshot;
  underlying: UnderlyingWorkspaceSnapshot;
  divider: {
    separatorCount: number;
    attrCount: number;
    colResizeCount: number;
    colResizeSamples: string[];
  };
}

interface CardsRailRowSnapshot {
  cardId: string | null;
  cardKind: string | null;
  rowVisible: boolean;
  rowRect: RectInfo | null;
  rowScrollWidth: number;
  rowClientWidth: number;
  titleFound: boolean;
  titleText: string;
  titleVisible: boolean;
  titleRect: RectInfo | null;
  titleLineClamp: string;
  titleOverflow: string;
  titleBoxOrient: string;
  titleLineHeight: number;
  titleInsideRow: boolean;
  typeFound: boolean;
  typeText: string;
  typeVisible: boolean;
  statusFound: boolean;
  statusKind: string | null;
  statusText: string;
  statusVisible: boolean;
  unread: boolean;
  ariaCurrent: string | null;
  railCurrent: string | null;
}

interface CardsRailSnapshot {
  viewport: { width: number; height: number };
  contentRailOpen: string | null;
  railRole: string | null;
  railAriaModal: string | null;
  modalCount: number;
  historyToggleVisible: boolean;
  findOpenVisible: boolean;
  railVisible: boolean;
  railRect: RectInfo | null;
  railScrollWidth: number;
  railClientWidth: number;
  stageVisible: boolean;
  stageRect: RectInfo | null;
  stageScrollWidth: number;
  stageClientWidth: number;
  stageScrollHeight: number;
  stageClientHeight: number;
  listFound: boolean;
  listVisible: boolean;
  listRect: RectInfo | null;
  listScrollWidth: number;
  listClientWidth: number;
  listScrollHeight: number;
  listClientHeight: number;
  rows: CardsRailRowSnapshot[];
}

interface CardModalFrameSnapshot {
  found: boolean;
  visible: boolean;
  iframeCount: number;
  iframeWidth: number;
  iframeHeight: number;
  iframeVisible: boolean;
  status: string | null;
}

interface CardModalDisclosureSnapshot {
  exists: boolean;
  open: boolean;
  visible: boolean;
  rowCount: number;
  visibleRowCount: number;
}

interface CardModalSnapshot {
  viewport: { width: number; height: number };
  modalFound: boolean;
  modalVisible: boolean;
  role: string | null;
  ariaModal: string | null;
  ariaLabelledBy: string | null;
  dialogRect: RectInfo | null;
  hostFound: boolean;
  hostVisible: boolean;
  headerVisible: boolean;
  titleVisible: boolean;
  titleId: string | null;
  titleText: string;
  titleMatchesLabelledBy: boolean;
  chipCount: number;
  visibleChipCount: number;
  authorVisible: boolean;
  scopeCount: number;
  visibleScopeCount: number;
  body: CardModalFrameSnapshot;
  evidence: CardModalDisclosureSnapshot;
  checks: CardModalDisclosureSnapshot;
  replies: {
    exists: boolean;
    visible: boolean;
    formFound: boolean;
    replyCount: number;
  };
  modalFooterFound: boolean;
  modalFooterVisible: boolean;
  footerFound: boolean;
  footerVisible: boolean;
  footerRect: RectInfo | null;
  footerInsideModalFooter: boolean;
  contentScrollFound: boolean;
  contentScrollVisible: boolean;
  contentScrollRect: RectInfo | null;
  contentScrollTop: number;
  contentScrollHeight: number;
  contentClientHeight: number;
  actionCount: number;
  visibleActionCount: number;
  enabledActionCount: number;
  withdrawCount: number;
  withdrawVisible: boolean;
  withdrawEnabled: boolean;
  closeFound: boolean;
  closeVisible: boolean;
  closeLabel: string;
  decisionRowAriaCurrent: string | null;
  decisionRowRailCurrent: string | null;
}

interface CardsReturnSnapshot {
  modalCount: number;
  listFound: boolean;
  listVisible: boolean;
  rowCount: number;
  decisionFound: boolean;
  decisionVisible: boolean;
  focusOnDecision: boolean;
  decisionAriaCurrent: string | null;
  decisionRailCurrent: string | null;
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

function clampValue(view: WorkspaceViewName, viewportWidth: number): number {
  const clamp = DESTINATION_CLAMPS[view];
  return Math.min(
    clamp.max,
    Math.max(clamp.min, (clamp.percent / 100) * viewportWidth),
  );
}

function isWorkspaceViewName(
  value: string | null,
): value is WorkspaceViewName {
  return (
    value === "cards" ||
    value === "tasks" ||
    value === "activity" ||
    value === "conversation"
  );
}

function expectedDesktopRailWidth(
  view: WorkspaceViewName,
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
      stageSelectors,
    }: {
      viewName: ViewName;
      panelSelector: string;
      stageSelectors: Record<ViewName, string>;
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
      const contentToggle = document.querySelector("[data-content-toggle]");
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
      const workspaceView = app?.getAttribute("data-workspace-view") ?? null;
      const contentSheet = document.querySelector(".shell-content-sheet");
      const shellHeader = document.querySelector(".shell-header");
      const shellRail = document.querySelector("nav.shell-rail");
      const settingsDialogLayer = document.querySelector(
        "[data-settings-dialog-layer]",
      );
      const settingsScrim = document.querySelector("[data-settings-scrim]");
      const settingsDialogElement = document.querySelector(
        "[data-settings-dialog]",
      );
      const settingsStageElement = document.querySelector(
        "[data-settings-stage]",
      );
      const preservedSection =
        contentSheet?.querySelector("section[data-shell-destination]") ?? null;
      const preservedDestination =
        preservedSection?.getAttribute("data-shell-destination") ?? null;
      const preservedStageSelector =
        preservedDestination !== null
          ? (stageSelectors[preservedDestination as ViewName] ?? null)
          : null;
      const preservedStageElement =
        preservedSection !== null && preservedStageSelector !== null
          ? preservedSection.querySelector(preservedStageSelector)
          : null;
      const hasInertAncestor = (el: Element | null): boolean =>
        el !== null && el.closest("[inert]") !== null;
      const toBasicRect = (el: Element | null): RectInfo | null => {
        if (el === null) {
          return null;
        }
        const bounds = el.getBoundingClientRect();
        if (bounds.width <= 0 || bounds.height <= 0) {
          return null;
        }
        return {
          left: bounds.left,
          top: bounds.top,
          right: bounds.right,
          bottom: bounds.bottom,
          width: bounds.width,
          height: bounds.height,
        };
      };
      const toScrollMetrics = (
        el: Element | null,
      ): ScrollMetricsSnapshot | null => {
        if (el === null) {
          return null;
        }
        const html = el as HTMLElement;
        return {
          scrollWidth: html.scrollWidth,
          clientWidth: html.clientWidth,
          scrollHeight: html.scrollHeight,
          clientHeight: html.clientHeight,
        };
      };
      const hitTestControl = (
        control: Element | null,
        container: Element | null,
      ): ShellHitControlSnapshot => {
        if (control === null) {
          return {
            found: false,
            visible: false,
            inert: false,
            rect: null,
            hitInsideTarget: false,
            hitTarget: null,
          };
        }
        const bounds = control.getBoundingClientRect();
        const computed = window.getComputedStyle(control);
        const visible =
          bounds.width > 0 &&
          bounds.height > 0 &&
          computed.display !== "none" &&
          computed.visibility !== "hidden" &&
          Number(computed.opacity) > 0;
        const hit = visible
          ? document.elementFromPoint(
              bounds.left + bounds.width / 2,
              bounds.top + bounds.height / 2,
            )
          : null;
        const hitClasses =
          hit !== null && typeof hit.className === "string"
            ? hit.className.trim().split(/\s+/).filter((part) => part.length > 0)
            : [];
        const hitTarget =
          hit === null
            ? null
            : `${hit.tagName.toLowerCase()}${hitClasses.length > 0 ? `.${hitClasses[0]}` : ""}`;
        return {
          found: true,
          visible,
          inert: hasInertAncestor(control),
          rect: toBasicRect(control),
          hitInsideTarget:
            hit !== null &&
            container !== null &&
            (container === hit || container.contains(hit)),
          hitTarget,
        };
      };

      const settingsDialogHeader =
        settingsDialogElement === null
          ? null
          : settingsDialogElement.querySelector(".settings-dialog-header");
      const settingsDialogBody =
        settingsDialogElement === null
          ? null
          : settingsDialogElement.querySelector(".settings-dialog-body");
      const settingsDialogStage =
        settingsDialogElement === null
          ? null
          : settingsDialogElement.querySelector("[data-settings-stage]");
      const settingsSubnav =
        settingsDialogElement === null
          ? null
          : settingsDialogElement.querySelector(".settings-subnav");
      const settingsPanelElement =
        settingsDialogElement === null
          ? null
          : settingsDialogElement.querySelector("[data-settings-panel]");
      const settingsPanelHtml = settingsPanelElement as HTMLElement | null;
      const settingsPanelComputed =
        settingsPanelElement === null
          ? null
          : window.getComputedStyle(settingsPanelElement);
      const settingsPanelMetrics: SettingsPanelMetricsSnapshot = {
        overflowX: settingsPanelComputed?.overflowX ?? "",
        overflowY: settingsPanelComputed?.overflowY ?? "",
        scrollTop: settingsPanelHtml?.scrollTop ?? 0,
        scrollWidth: settingsPanelHtml?.scrollWidth ?? 0,
        clientWidth: settingsPanelHtml?.clientWidth ?? 0,
        scrollHeight: settingsPanelHtml?.scrollHeight ?? 0,
        clientHeight: settingsPanelHtml?.clientHeight ?? 0,
      };
      const settingsControlElements =
        settingsDialogElement === null
          ? []
          : Array.from(
              settingsDialogElement.querySelectorAll(
                "button, input, select, textarea, [role='tab']",
              ),
            );
      const settingsControls: SettingsControlSnapshot[] =
        settingsControlElements.map((el) => {
          const bounds = el.getBoundingClientRect();
          const computed = window.getComputedStyle(el);
          const visible =
            bounds.width > 0 &&
            bounds.height > 0 &&
            computed.display !== "none" &&
            computed.visibility !== "hidden" &&
            Number(computed.opacity) > 0;
          const labelCandidates = [
            el.getAttribute("data-settings-tab"),
            el.getAttribute("data-settings-close"),
            el.getAttribute("aria-label"),
            (el.textContent ?? "").trim().slice(0, 24),
          ];
          const control =
            labelCandidates.find(
              (value) => value !== null && value.length > 0,
            ) ??
            el.getAttribute("type") ??
            "control";
          return {
            tag: el.tagName.toLowerCase(),
            control,
            visible,
            rect: toBasicRect(el),
          };
        });
      const headerControl = document.querySelector(
        ".shell-header button[data-open-conversation]",
      );
      const projectFocusControl = document.querySelector(
        ".shell-header select[data-project-focus]",
      );
      const railDestination = document.querySelector(
        'nav.shell-rail button[data-shell-destination="cards"]',
      );
      const settingsHeadingElement = document.getElementById(
        "shell-stage-heading",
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
        workspaceView,
        contentRailOpen: app?.getAttribute("data-content-rail") ?? null,
        railRole: rail?.getAttribute("role") ?? null,
        railAriaModal: rail?.getAttribute("aria-modal") ?? null,
        rail: toInfo(rail),
        contentToggle: toInfo(contentToggle),
        railItemCurrent:
          currentItem?.getAttribute("data-shell-destination") ?? null,
        stage: toInfo(stage),
        contentSheet: toInfo(contentSheet),
        shellHeader: toInfo(shellHeader),
        shellRail: toInfo(shellRail),
        shellHitTest: {
          headerControl: hitTestControl(headerControl, shellHeader),
          projectFocus: hitTestControl(projectFocusControl, shellHeader),
          railDestination: hitTestControl(railDestination, shellRail),
        },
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
        settingsDialog:
          settingsDialogElement === null
            ? null
            : {
                layer: toInfo(settingsDialogLayer),
                scrim: toInfo(settingsScrim),
                dialog: {
                  ...toInfo(settingsDialogElement),
                  role: settingsDialogElement.getAttribute("role"),
                  ariaModal: settingsDialogElement.getAttribute("aria-modal"),
                  labelledBy:
                    settingsDialogElement.getAttribute("aria-labelledby"),
                },
                header: toInfo(settingsDialogHeader),
                body: toInfo(settingsDialogBody),
                stage: toInfo(settingsDialogStage),
                subnav: toInfo(settingsSubnav),
                panel: toInfo(settingsPanelElement),
                panelMetrics: settingsPanelMetrics,
                overflow: {
                  dialog: toScrollMetrics(settingsDialogElement),
                  header: toScrollMetrics(settingsDialogHeader),
                  body: toScrollMetrics(settingsDialogBody),
                  stage: toScrollMetrics(settingsDialogStage),
                  subnav: toScrollMetrics(settingsSubnav),
                  panel: toScrollMetrics(settingsPanelElement),
                },
                controls: settingsControls,
                stageInsideDialog:
                  settingsStageElement !== null &&
                  settingsDialogElement.contains(settingsStageElement),
                headingInsideDialog:
                  settingsHeadingElement !== null &&
                  settingsDialogElement.contains(settingsHeadingElement),
              },
        inert: {
          shellStage: hasInertAncestor(stage),
          contentSheet: hasInertAncestor(contentSheet),
          header: hasInertAncestor(shellHeader),
          rail: hasInertAncestor(shellRail),
          composerRegion: hasInertAncestor(composerRegion),
        },
        underlying: {
          sectionDestination: preservedDestination,
          sectionFound: preservedSection !== null,
          sectionVisible: toInfo(preservedSection).visible,
          stage: toInfo(preservedStageElement),
          stageInsideSection:
            preservedSection !== null &&
            preservedStageElement !== null &&
            preservedSection.contains(preservedStageElement),
        },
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
    {
      viewName: view,
      panelSelector: STAGE_SELECTORS[view],
      stageSelectors: STAGE_SELECTORS,
    },
  );
}

function rectUnion(
  first: RectInfo | null,
  second: RectInfo | null,
): RectInfo | null {
  if (first === null || second === null) {
    return null;
  }
  const left = Math.min(first.left, second.left);
  const top = Math.min(first.top, second.top);
  const right = Math.max(first.right, second.right);
  const bottom = Math.max(first.bottom, second.bottom);
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

function rectEdgesClose(
  first: RectInfo | null,
  second: RectInfo | null,
  tolerance = GEOMETRY_TOLERANCE,
): boolean {
  return (
    first !== null &&
    second !== null &&
    Math.abs(first.left - second.left) <= tolerance &&
    Math.abs(first.top - second.top) <= tolerance &&
    Math.abs(first.right - second.right) <= tolerance &&
    Math.abs(first.bottom - second.bottom) <= tolerance
  );
}

function settingsHorizontalFits(snapshot: LayoutSnapshot): boolean {
  const settingsDialog = snapshot.settingsDialog;
  if (settingsDialog === null) {
    return false;
  }
  const overflow = settingsDialog.overflow;
  const metrics = [
    overflow.dialog,
    overflow.header,
    overflow.body,
    overflow.stage,
    overflow.subnav,
    overflow.panel,
  ];
  return metrics.every(
    (entry) =>
      entry !== null && entry.scrollWidth <= entry.clientWidth + 1,
  );
}

function settingsClippedControls(
  snapshot: LayoutSnapshot,
  dialogRect: RectInfo | null,
): SettingsControlSnapshot[] {
  const settingsDialog = snapshot.settingsDialog;
  if (settingsDialog === null || dialogRect === null) {
    return [];
  }
  return settingsDialog.controls.filter(
    (control) =>
      control.visible &&
      (control.rect === null ||
        control.rect.width <= 0 ||
        control.rect.height <= 0 ||
        control.rect.left < dialogRect.left - GEOMETRY_TOLERANCE ||
        control.rect.right > dialogRect.right + GEOMETRY_TOLERANCE),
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
  const railView: WorkspaceViewName =
    view === "settings"
      ? isWorkspaceViewName(snapshot.workspaceView)
        ? snapshot.workspaceView
        : "conversation"
      : view;
  const expectedRail = expectedDesktopRailWidth(railView, viewportWidth);
  const maxRail = viewportWidth - RAIL_WIDTH - FIELD_MIN_WIDTH;
  const clampInset = RAIL_BORDER_WIDTH + 2 * PANEL_INSET_PADDING;
  const expectedPanelWidth =
    railRect === null ? 0 : railRect.width - clampInset;

  checker.check(
    `${label}: data-active-destination matches`,
    snapshot.activeDestination === view,
    JSON.stringify({
      view,
      activeDestination: snapshot.activeDestination,
    }),
  );

  checker.check(
    `${label}: data-workspace-view ${view === "settings" ? "preserves conversation behind Settings" : "matches destination"}`,
    view === "settings"
      ? snapshot.workspaceView === "conversation"
      : snapshot.workspaceView === view,
    JSON.stringify({
      view,
      workspaceView: snapshot.workspaceView,
    }),
  );

  checker.check(
    `${label}: content rail width matches destination clamp`,
    Math.abs(railWidth - expectedRail) <= GEOMETRY_TOLERANCE &&
      railWidth <= maxRail + GEOMETRY_TOLERANCE,
    JSON.stringify({
      viewportWidth,
      view,
      railView,
      workspaceView: snapshot.workspaceView,
      railWidth,
      expectedRail,
      maxRail,
      railRect,
    }),
  );

  if (view === "cards" || view === "tasks" || view === "activity") {
    checker.check(
      `${label}: ${view} content rail is fixed at 2 * RAIL_WIDTH (352px)`,
      Math.abs(railWidth - FIXED_DESTINATION_RAIL_WIDTH) <=
        GEOMETRY_TOLERANCE,
      JSON.stringify({
        view,
        viewportWidth,
        railWidth,
        expectedRailWidth: FIXED_DESTINATION_RAIL_WIDTH,
        railRect,
      }),
    );
  }

  if (viewportWidth > NARROW_DRAWER_MAX_WIDTH) {
    checker.check(
      `${label}: docked content rail is not an open sheet or modal dialog`,
      snapshot.contentRailOpen !== "open" &&
        snapshot.railRole !== "dialog" &&
        snapshot.railAriaModal !== "true" &&
        !snapshot.contentToggle.visible,
      JSON.stringify({
        viewportWidth,
        contentRailOpen: snapshot.contentRailOpen,
        railRole: snapshot.railRole,
        railAriaModal: snapshot.railAriaModal,
        contentToggle: snapshot.contentToggle,
      }),
    );
  }

  checker.check(
    `${label}: destination panel visible with positive width`,
    snapshot.panel.visible && panelRect !== null && panelRect.width > 0,
    JSON.stringify({ panel: snapshot.panel }),
  );

  if (view === "settings") {
    const settingsDialog = snapshot.settingsDialog;
    const settingsDialogRect = settingsDialog?.dialog.rect ?? null;
    checker.check(
      `${label}: Settings dialog visible with role dialog and no aria-modal`,
      settingsDialog !== null &&
        settingsDialog.layer.visible &&
        settingsDialog.scrim.visible &&
        settingsDialog.dialog.visible &&
        settingsDialog.dialog.role === "dialog" &&
        settingsDialog.dialog.ariaModal === null &&
        settingsDialog.dialog.labelledBy === "shell-stage-heading",
      JSON.stringify({ settingsDialog }),
    );

    checker.check(
      `${label}: Settings dialog within 960px max width and inside viewport`,
      settingsDialogRect !== null &&
        settingsDialogRect.width > 0 &&
        settingsDialogRect.width <=
          SETTINGS_DIALOG_MAX_WIDTH + GEOMETRY_TOLERANCE &&
        settingsDialogRect.left >= -GEOMETRY_TOLERANCE &&
        settingsDialogRect.right <= viewportWidth + GEOMETRY_TOLERANCE &&
        settingsDialogRect.top >= -GEOMETRY_TOLERANCE &&
        settingsDialogRect.bottom <=
          snapshot.viewport.height + GEOMETRY_TOLERANCE,
      JSON.stringify({
        settingsDialogRect,
        maxWidth: SETTINGS_DIALOG_MAX_WIDTH,
        viewport: snapshot.viewport,
      }),
    );

    checker.check(
      `${label}: settings-stage visible inside Settings dialog`,
      settingsDialog !== null &&
        settingsDialog.stageInsideDialog &&
        settingsDialog.dialog.visible &&
        snapshot.panel.visible &&
        panelRect !== null &&
        panelRect.width > 0 &&
        settingsDialogRect !== null &&
        panelRect.left >= settingsDialogRect.left - GEOMETRY_TOLERANCE &&
        panelRect.right <= settingsDialogRect.right + GEOMETRY_TOLERANCE &&
        panelRect.top >= settingsDialogRect.top - GEOMETRY_TOLERANCE &&
        panelRect.bottom <= settingsDialogRect.bottom + GEOMETRY_TOLERANCE,
      JSON.stringify({
        settingsStage: snapshot.panel,
        stageInsideDialog: settingsDialog?.stageInsideDialog ?? false,
        settingsDialogRect,
      }),
    );

    const settingsScrimRect = settingsDialog?.scrim.rect ?? null;
    const contentSheetRect = snapshot.contentSheet.rect;
    const scrimUnion = rectUnion(stageRect, contentSheetRect);
    checker.check(
      `${label}: Settings scrim matches stage and content-sheet union`,
      settingsDialog !== null &&
        settingsDialog.scrim.visible &&
        scrimUnion !== null &&
        rectEdgesClose(settingsScrimRect, scrimUnion),
      JSON.stringify({
        scrimRect: settingsScrimRect,
        stageRect,
        contentSheetRect,
        scrimUnion,
      }),
    );

    const shellHeaderRect = snapshot.shellHeader.rect;
    const shellRailRect = snapshot.shellRail.rect;
    checker.check(
      `${label}: shell header and rail sit outside Settings scrim`,
      settingsScrimRect !== null &&
        shellHeaderRect !== null &&
        shellRailRect !== null &&
        snapshot.shellHeader.visible &&
        snapshot.shellRail.visible &&
        shellHeaderRect.bottom <=
          settingsScrimRect.top + GEOMETRY_TOLERANCE &&
        shellRailRect.right <= settingsScrimRect.left + GEOMETRY_TOLERANCE,
      JSON.stringify({
        shellHeaderRect,
        shellRailRect,
        scrimRect: settingsScrimRect,
      }),
    );

    checker.check(
      `${label}: header control and rail destination hit-test outside scrim`,
      !snapshot.inert.header &&
        !snapshot.inert.rail &&
        snapshot.shellHitTest.headerControl.found &&
        snapshot.shellHitTest.headerControl.visible &&
        !snapshot.shellHitTest.headerControl.inert &&
        snapshot.shellHitTest.headerControl.hitInsideTarget &&
        snapshot.shellHitTest.railDestination.found &&
        snapshot.shellHitTest.railDestination.visible &&
        !snapshot.shellHitTest.railDestination.inert &&
        snapshot.shellHitTest.railDestination.hitInsideTarget,
      JSON.stringify({
        inert: snapshot.inert,
        shellHitTest: snapshot.shellHitTest,
      }),
    );

    checker.check(
      `${label}: Settings dialog centered in scrim and bounded by scrim`,
      settingsDialogRect !== null &&
        settingsScrimRect !== null &&
        settingsDialogRect.width > 0 &&
        settingsDialogRect.height > 0 &&
        settingsDialogRect.left >=
          settingsScrimRect.left - GEOMETRY_TOLERANCE &&
        settingsDialogRect.right <=
          settingsScrimRect.right + GEOMETRY_TOLERANCE &&
        settingsDialogRect.top >=
          settingsScrimRect.top - GEOMETRY_TOLERANCE &&
        settingsDialogRect.bottom <=
          settingsScrimRect.bottom + GEOMETRY_TOLERANCE &&
        Math.abs(
          (settingsDialogRect.left + settingsDialogRect.right) / 2 -
            (settingsScrimRect.left + settingsScrimRect.right) / 2,
        ) <= GEOMETRY_TOLERANCE &&
        Math.abs(
          (settingsDialogRect.top + settingsDialogRect.bottom) / 2 -
            (settingsScrimRect.top + settingsScrimRect.bottom) / 2,
        ) <= GEOMETRY_TOLERANCE,
      JSON.stringify({ settingsDialogRect, settingsScrimRect }),
    );

    checker.check(
      `${label}: Settings dialog, header, body, stage, subnav, and panel fit horizontally`,
      settingsDialog !== null && settingsHorizontalFits(snapshot),
      JSON.stringify({ overflow: settingsDialog?.overflow ?? null }),
    );

    checker.check(
      `${label}: Settings panel is an internal vertical scroll container`,
      settingsDialog !== null &&
        settingsDialog.panel.visible &&
        (settingsDialog.panelMetrics.overflowY === "auto" ||
          settingsDialog.panelMetrics.overflowY === "scroll") &&
        settingsDialog.panelMetrics.clientHeight > 0 &&
        settingsDialog.panelMetrics.clientWidth > 0,
      JSON.stringify({
        panel: settingsDialog?.panel ?? null,
        panelMetrics: settingsDialog?.panelMetrics ?? null,
      }),
    );

    const clippedControls = settingsClippedControls(
      snapshot,
      settingsDialogRect,
    );
    const visibleControlCount =
      settingsDialog?.controls.filter((control) => control.visible).length ??
      0;
    checker.check(
      `${label}: visible Settings controls have positive size and sit inside dialog horizontally`,
      settingsDialog !== null &&
        settingsDialogRect !== null &&
        visibleControlCount > 0 &&
        clippedControls.length === 0,
      JSON.stringify({
        settingsDialogRect,
        visibleControlCount,
        clippedControls,
      }),
    );

    checker.check(
      `${label}: underlying workspace content remains visible and mounted`,
      snapshot.rail.visible &&
        snapshot.underlying.sectionFound &&
        snapshot.underlying.sectionDestination === snapshot.workspaceView &&
        snapshot.underlying.sectionVisible &&
        snapshot.underlying.stage.visible &&
        snapshot.underlying.stage.rect !== null &&
        snapshot.underlying.stage.rect.width > 0 &&
        snapshot.underlying.stageInsideSection,
      JSON.stringify({
        rail: snapshot.rail,
        workspaceView: snapshot.workspaceView,
        underlying: snapshot.underlying,
      }),
    );
  } else {
    const clamp = DESTINATION_CLAMPS[view];
    const clamped = clampValue(view, viewportWidth);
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
      `${label}: destination panel within destination clamp min/max minus rail inset`,
      panelRect !== null &&
        panelRect.width >=
          clamp.min - clampInset - GEOMETRY_TOLERANCE &&
        panelRect.width <=
          clamp.max - clampInset + GEOMETRY_TOLERANCE &&
        panelRect.width <=
          clamped - clampInset + GEOMETRY_TOLERANCE,
      JSON.stringify({
        view,
        panelWidth: panelRect?.width ?? null,
        expectedPanelWidth,
        clampInset,
        clampMinPanel: clamp.min - clampInset,
        clampMaxPanel: clamp.max - clampInset,
        clampedPanel: clamped - clampInset,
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
  }

  checker.check(
    `${label}: particle stage visible with positive width`,
    snapshot.stage.visible && stageRect !== null && stageRect.width > 0,
    JSON.stringify({ stage: snapshot.stage }),
  );

  checker.check(
    `${label}: stage keeps at least FIELD_MIN_WIDTH (320px)`,
    stageRect !== null &&
      stageRect.width >= FIELD_MIN_WIDTH - GEOMETRY_TOLERANCE,
    JSON.stringify({
      viewportWidth,
      stageWidth: stageRect?.width ?? null,
      fieldMinWidth: FIELD_MIN_WIDTH,
      stageRect,
    }),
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
      `${label}: composer region and form remain visible in underlying stage`,
      snapshot.composerRegion.visible &&
        snapshot.appComposer.visible &&
        composerRegionRect !== null &&
        appComposerRect !== null &&
        composerRegionRect.width > 0 &&
        appComposerRect.width > 0 &&
        stageRect !== null &&
        composerRegionRect.left >= stageRect.left - GEOMETRY_TOLERANCE &&
        composerRegionRect.right <= stageRect.right + GEOMETRY_TOLERANCE &&
        appComposerRect.left >= stageRect.left - GEOMETRY_TOLERANCE &&
        appComposerRect.right <= stageRect.right + GEOMETRY_TOLERANCE,
      JSON.stringify({
        stageRect,
        composerRegion: snapshot.composerRegion,
        appComposer: snapshot.appComposer,
      }),
    );

    checker.check(
      `${label}: shell stage and content sheet inert behind Settings dialog`,
      snapshot.inert.shellStage &&
        snapshot.inert.contentSheet &&
        snapshot.inert.composerRegion,
      JSON.stringify({ inert: snapshot.inert }),
    );

    checker.check(
      `${label}: header and rail stay interactive while Settings is open`,
      !snapshot.inert.header && !snapshot.inert.rail,
      JSON.stringify({ inert: snapshot.inert }),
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

  if (viewport.width <= NARROW_DRAWER_MAX_WIDTH) {
    const drawerView: WorkspaceViewName = isWorkspaceViewName(
      snapshot.workspaceView,
    )
      ? snapshot.workspaceView
      : isWorkspaceViewName(view)
        ? view
        : "conversation";
    const expectedDrawerWidth = Math.min(
      clampValue(drawerView, viewportWidth),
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

async function readCardsRailSnapshot(
  page: Page,
): Promise<CardsRailSnapshot> {
  return await page.evaluate(
    (tolerance: number): CardsRailSnapshot => {
      const visible = (el: Element | null): boolean => {
        if (el === null) {
          return false;
        }
        const bounds = el.getBoundingClientRect();
        if (bounds.width <= 0 || bounds.height <= 0) {
          return false;
        }
        const style = window.getComputedStyle(el);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) > 0
        );
      };
      const rectOf = (el: Element | null): RectInfo | null => {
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
      const app = document.querySelector(".app");
      const rail = document.querySelector("main[data-shell-content-rail]");
      const stage = document.querySelector("[data-cards-stage]");
      const list = document.querySelector("[data-cards-list]");
      const rows =
        list === null
          ? []
          : Array.from(list.querySelectorAll("button[data-card-row]"));
      const rowSnapshots = rows.map((row): CardsRailRowSnapshot => {
        const rowRect = rectOf(row);
        const title = row.querySelector(".rail-row-title");
        const titleRect = rectOf(title);
        const titleStyle =
          title === null ? null : window.getComputedStyle(title);
        const rawLineHeight =
          titleStyle === null
            ? Number.NaN
            : Number.parseFloat(titleStyle.lineHeight);
        const titleLineHeight = Number.isFinite(rawLineHeight)
          ? rawLineHeight
          : 0;
        const titleInsideRow =
          rowRect !== null &&
          titleRect !== null &&
          titleRect.left >= rowRect.left - tolerance &&
          titleRect.top >= rowRect.top - tolerance &&
          titleRect.right <= rowRect.right + tolerance &&
          titleRect.bottom <= rowRect.bottom + tolerance;
        const type = row.querySelector(".rail-row-type");
        const status = row.querySelector(".rail-row-status");
        return {
          cardId: row.getAttribute("data-card-id"),
          cardKind: row.getAttribute("data-card-kind"),
          rowVisible: visible(row),
          rowRect,
          rowScrollWidth: row.scrollWidth,
          rowClientWidth: row.clientWidth,
          titleFound: title !== null,
          titleText: title?.textContent?.trim() ?? "",
          titleVisible: visible(title),
          titleRect,
          titleLineClamp:
            titleStyle === null
              ? ""
              : (titleStyle.getPropertyValue("-webkit-line-clamp") ||
                titleStyle.getPropertyValue("line-clamp")),
          titleOverflow: titleStyle?.overflowY ?? "",
          titleBoxOrient:
            titleStyle?.getPropertyValue("-webkit-box-orient") ?? "",
          titleLineHeight,
          titleInsideRow,
          typeFound: type !== null,
          typeText: type?.textContent?.trim() ?? "",
          typeVisible: visible(type),
          statusFound:
            status !== null && status.hasAttribute("data-rail-status"),
          statusKind: status?.getAttribute("data-rail-status") ?? null,
          statusText: status?.textContent?.trim() ?? "",
          statusVisible: visible(status),
          unread: row.getAttribute("data-rail-unread") === "true",
          ariaCurrent: row.getAttribute("aria-current"),
          railCurrent: row.getAttribute("data-rail-current"),
        };
      });
      return {
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
        },
        contentRailOpen:
          app?.getAttribute("data-content-rail") ?? null,
        railRole: rail?.getAttribute("role") ?? null,
        railAriaModal: rail?.getAttribute("aria-modal") ?? null,
        modalCount: document.querySelectorAll('[data-detail-modal="card"]')
          .length,
        historyToggleVisible: visible(
          document.querySelector("[data-history-toggle]"),
        ),
        findOpenVisible: visible(
          document.querySelector("[data-card-find-open]"),
        ),
        railVisible: visible(rail),
        railRect: rectOf(rail),
        railScrollWidth: rail?.scrollWidth ?? 0,
        railClientWidth: rail?.clientWidth ?? 0,
        stageVisible: visible(stage),
        stageRect: rectOf(stage),
        stageScrollWidth: stage?.scrollWidth ?? 0,
        stageClientWidth: stage?.clientWidth ?? 0,
        stageScrollHeight: stage?.scrollHeight ?? 0,
        stageClientHeight: stage?.clientHeight ?? 0,
        listFound: list !== null,
        listVisible: visible(list),
        listRect: rectOf(list),
        listScrollWidth: list?.scrollWidth ?? 0,
        listClientWidth: list?.clientWidth ?? 0,
        listScrollHeight: list?.scrollHeight ?? 0,
        listClientHeight: list?.clientHeight ?? 0,
        rows: rowSnapshots,
      };
    },
    GEOMETRY_TOLERANCE,
  );
}

async function readCardModalSnapshot(
  page: Page,
  cardId: string,
): Promise<CardModalSnapshot> {
  return await page.evaluate(
    (id: string): CardModalSnapshot => {
      const visible = (el: Element | null): boolean => {
        if (el === null) {
          return false;
        }
        const bounds = el.getBoundingClientRect();
        if (bounds.width <= 0 || bounds.height <= 0) {
          return false;
        }
        const style = window.getComputedStyle(el);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number(style.opacity) > 0
        );
      };
      const rectOf = (el: Element | null): RectInfo | null => {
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
      const detailOpen = (el: Element | null): boolean => {
        if (el === null) {
          return false;
        }
        if (el instanceof HTMLDetailsElement) {
          return el.open;
        }
        return el.hasAttribute("open");
      };
      const modal = document.querySelector('[data-detail-modal="card"]');
      const host = modal?.querySelector(
        `.card-host[data-card-id="${id}"]`,
      ) ?? null;
      const header = host?.querySelector(".card-header") ?? null;
      const title =
        host?.querySelector("h2[data-card-title]") ??
        host?.querySelector("[data-card-title]") ??
        null;
      const labelledBy = modal?.getAttribute("aria-labelledby") ?? null;
      const titleId = title?.getAttribute("id") ?? null;
      const labelledTitle =
        labelledBy === null ? null : document.getElementById(labelledBy);
      const chips =
        host === null
          ? []
          : Array.from(host.querySelectorAll(".card-chips .card-chip"));
      const author = host?.querySelector("[data-card-author]") ?? null;
      const scopes =
        host === null
          ? []
          : Array.from(
              host.querySelectorAll(
                "[data-project-chip], [data-scope-task], [data-scope-drone], [data-scope-conversation]",
              ),
            );
      const body = host?.querySelector("[data-card-body]") ?? null;
      const frame = body?.querySelector(".card-body-frame") ?? null;
      const iframe = body?.querySelector(".card-frame-iframe") ?? null;
      const iframeRect = rectOf(iframe);
      const evidence =
        host?.querySelector('[data-card-disclosure="evidence"]') ?? null;
      const checks =
        host?.querySelector('[data-card-disclosure="checks"]') ?? null;
      const replies =
        host?.querySelector('[data-card-disclosure="replies"]') ?? null;
      const evidenceRows =
        host === null
          ? []
          : Array.from(host.querySelectorAll("[data-evidence-row]"));
      const checkRows =
        host === null
          ? []
          : Array.from(host.querySelectorAll("[data-check-row]"));
      const replyForm = host?.querySelector("[data-reply-form]") ?? null;
      const replyMessages =
        host === null
          ? []
          : Array.from(host.querySelectorAll("[data-reply-message]"));
      const disclosure = (
        el: Element | null,
        rows: readonly Element[],
      ): CardModalDisclosureSnapshot => ({
        exists: el !== null,
        open: detailOpen(el),
        visible: visible(el),
        rowCount: rows.length,
        visibleRowCount: rows.filter((row) => visible(row)).length,
      });
      const modalFooter =
        modal?.querySelector("[data-detail-modal-footer]") ?? null;
      const footer =
        modalFooter?.querySelector(
          "footer.card-footer[data-card-footer]",
        ) ?? null;
      const contentScroll =
        host?.querySelector("[data-card-content-scroll]") ?? null;
      const scroller =
        contentScroll instanceof HTMLElement ? contentScroll : null;
      const actionElements =
        footer === null
          ? []
          : Array.from(footer.querySelectorAll("[data-card-action]"));
      const withdrawElements =
        footer === null
          ? []
          : Array.from(footer.querySelectorAll("[data-card-withdraw]"));
      const withdraw = withdrawElements[0] ?? null;
      const close =
        modal?.querySelector("[data-detail-modal-close]") ?? null;
      const decisionRow = document.querySelector(
        `button[data-card-row][data-card-id="${id}"]`,
      );
      return {
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
        },
        modalFound: modal !== null,
        modalVisible: visible(modal),
        role: modal?.getAttribute("role") ?? null,
        ariaModal: modal?.getAttribute("aria-modal") ?? null,
        ariaLabelledBy: labelledBy,
        dialogRect: rectOf(modal),
        hostFound: host !== null,
        hostVisible: visible(host),
        headerVisible: visible(header),
        titleVisible: visible(title),
        titleId,
        titleText: title?.textContent?.trim() ?? "",
        titleMatchesLabelledBy:
          title !== null &&
          labelledBy !== null &&
          titleId === labelledBy &&
          labelledTitle === title,
        chipCount: chips.length,
        visibleChipCount: chips.filter((chip) => visible(chip)).length,
        authorVisible: visible(author),
        scopeCount: scopes.length,
        visibleScopeCount: scopes.filter((scope) => visible(scope)).length,
        body: {
          found: body !== null,
          visible: visible(body),
          iframeCount:
            body === null
              ? 0
              : body.querySelectorAll(".card-frame-iframe").length,
          iframeWidth: iframeRect?.width ?? 0,
          iframeHeight: iframeRect?.height ?? 0,
          iframeVisible: visible(iframe),
          status: frame?.getAttribute("data-frame-status") ?? null,
        },
        evidence: disclosure(evidence, evidenceRows),
        checks: disclosure(checks, checkRows),
        replies: {
          exists: replies !== null,
          visible: visible(replies),
          formFound: replyForm !== null,
          replyCount: replyMessages.length,
        },
        modalFooterFound: modalFooter !== null,
        modalFooterVisible: visible(modalFooter),
        footerFound: footer !== null,
        footerVisible: visible(footer),
        footerRect: rectOf(footer),
        footerInsideModalFooter:
          footer !== null &&
          modalFooter !== null &&
          modalFooter.contains(footer),
        contentScrollFound: contentScroll !== null,
        contentScrollVisible: visible(contentScroll),
        contentScrollRect: rectOf(contentScroll),
        contentScrollTop: scroller?.scrollTop ?? 0,
        contentScrollHeight: scroller?.scrollHeight ?? 0,
        contentClientHeight: scroller?.clientHeight ?? 0,
        actionCount: actionElements.length,
        visibleActionCount: actionElements.filter((action) => visible(action))
          .length,
        enabledActionCount: actionElements.filter(
          (action) =>
            action instanceof HTMLButtonElement && !action.disabled,
        ).length,
        withdrawCount: withdrawElements.length,
        withdrawVisible: visible(withdraw),
        withdrawEnabled:
          withdraw instanceof HTMLButtonElement && !withdraw.disabled,
        closeFound: close !== null,
        closeVisible: visible(close),
        closeLabel: close?.textContent?.trim() ?? "",
        decisionRowAriaCurrent:
          decisionRow?.getAttribute("aria-current") ?? null,
        decisionRowRailCurrent:
          decisionRow?.getAttribute("data-rail-current") ?? null,
      };
    },
    cardId,
  );
}

async function readCardsReturnSnapshot(
  page: Page,
  cardId: string,
): Promise<CardsReturnSnapshot> {
  return await page.evaluate((id: string): CardsReturnSnapshot => {
    const visible = (el: Element | null): boolean => {
      if (el === null) {
        return false;
      }
      const bounds = el.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(el);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity) > 0
      );
    };
    const list = document.querySelector("[data-cards-list]");
    const decision = document.querySelector(
      `button[data-card-row][data-card-id="${id}"]`,
    );
    const active = document.activeElement;
    const rows =
      list === null
        ? []
        : Array.from(list.querySelectorAll("button[data-card-row]"));
    return {
      modalCount: document.querySelectorAll('[data-detail-modal="card"]')
        .length,
      listFound: list !== null,
      listVisible: visible(list),
      rowCount: rows.length,
      decisionFound: decision !== null,
      decisionVisible: visible(decision),
      focusOnDecision: decision !== null && active === decision,
      decisionAriaCurrent: decision?.getAttribute("aria-current") ?? null,
      decisionRailCurrent:
        decision?.getAttribute("data-rail-current") ?? null,
    };
  }, cardId);
}

async function scrollCardContentToBottom(page: Page): Promise<boolean> {
  return await page.evaluate(() => {
    const scroller = document.querySelector(
      '[data-detail-modal="card"] [data-card-content-scroll]',
    );
    if (!(scroller instanceof HTMLElement)) {
      return false;
    }
    scroller.scrollTop = scroller.scrollHeight;
    return true;
  });
}

function cardRectInside(
  inner: RectInfo,
  outer: RectInfo,
  tolerance = GEOMETRY_TOLERANCE,
): boolean {
  return (
    inner.left >= outer.left - tolerance &&
    inner.top >= outer.top - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.bottom <= outer.bottom + tolerance
  );
}

function cardRectsClose(
  first: RectInfo | null,
  second: RectInfo | null,
  tolerance = GEOMETRY_TOLERANCE,
): boolean {
  if (first === null || second === null) {
    return false;
  }
  return (
    Math.abs(first.left - second.left) <= tolerance &&
    Math.abs(first.top - second.top) <= tolerance &&
    Math.abs(first.right - second.right) <= tolerance &&
    Math.abs(first.bottom - second.bottom) <= tolerance
  );
}

function cardRailRowContract(row: CardsRailRowSnapshot): boolean {
  const expectedType =
    row.cardKind === null
      ? null
      : (CARD_ROW_TYPE_LABELS[row.cardKind] ?? null);
  const expectedStatus =
    row.statusKind === null
      ? null
      : (CARD_ROW_STATUS_LABELS[row.statusKind] ?? null);
  return (
    row.cardId !== null &&
    row.cardId.length > 0 &&
    expectedType !== null &&
    row.rowVisible &&
    row.titleFound &&
    row.titleVisible &&
    row.titleText.length > 0 &&
    row.typeFound &&
    row.typeVisible &&
    row.typeText === expectedType &&
    row.statusFound &&
    row.statusVisible &&
    expectedStatus !== null &&
    row.statusText === expectedStatus &&
    row.unread === (row.statusKind === "unread") &&
    row.ariaCurrent === null &&
    row.railCurrent === null
  );
}

function cardRowTitleClamped(row: CardsRailRowSnapshot): boolean {
  return (
    row.titleVisible &&
    row.titleLineClamp === "2" &&
    row.titleOverflow === "hidden" &&
    row.titleBoxOrient === "vertical" &&
    row.titleLineHeight > 0 &&
    row.titleRect !== null &&
    row.titleRect.height <= row.titleLineHeight * 2 + GEOMETRY_TOLERANCE &&
    row.titleInsideRow
  );
}

function cardsRailRowsFit(snapshot: CardsRailSnapshot): boolean {
  if (
    !snapshot.railVisible ||
    !snapshot.stageVisible ||
    !snapshot.listFound ||
    !snapshot.listVisible ||
    snapshot.railRect === null ||
    snapshot.stageRect === null ||
    snapshot.listRect === null ||
    snapshot.rows.length === 0
  ) {
    return false;
  }
  const { railRect, stageRect, listRect } = snapshot;
  return (
    cardRectInside(listRect, stageRect) &&
    cardRectInside(stageRect, railRect) &&
    snapshot.rows.every(
      (row) =>
        row.rowVisible &&
        row.rowRect !== null &&
        cardRectInside(row.rowRect, listRect),
    )
  );
}

function cardsRailNoOverflow(snapshot: CardsRailSnapshot): boolean {
  return (
    snapshot.railScrollWidth <= snapshot.railClientWidth + 1 &&
    snapshot.stageScrollWidth <= snapshot.stageClientWidth + 1 &&
    snapshot.stageScrollHeight <= snapshot.stageClientHeight + 1 &&
    snapshot.listScrollWidth <= snapshot.listClientWidth + 1 &&
    snapshot.listScrollHeight <= snapshot.listClientHeight + 1 &&
    snapshot.rows.every(
      (row) => row.rowScrollWidth <= row.rowClientWidth + 1,
    )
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

const SETTINGS_LAYOUT_SECTIONS = [
  "general",
  "modelRoles",
  "providers",
  "projects",
  "devices",
  "data",
] as const;

const SETTINGS_OVERFLOW_DEVICE_COUNT = 14;

function createSettingsLayoutOverview(): Record<string, unknown> {
  const devices = Array.from(
    { length: SETTINGS_OVERFLOW_DEVICE_COUNT },
    (_, index) => {
      const number = index + 1;
      const status =
        index === 1 ? "pending" : index === 4 ? "revoked" : "paired";
      return {
        id: `0190d8f0-0000-7000-8000-0000000002${String(number).padStart(2, "0")}`,
        name: `Workstation ${number}`,
        model: "Framework 13",
        status,
        pairedAt: "2026-12-16T16:00:00.000Z",
        lastSeenAt: "2026-12-16T16:50:00.000Z",
        revokedAt:
          status === "revoked" ? "2026-12-17T09:00:00.000Z" : null,
      };
    },
  );
  return {
    modelRoles: [
      {
        role: "mind",
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
        thinkingLevel: "high",
      },
      {
        role: "drone",
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
        thinkingLevel: "high",
      },
      {
        role: "special_circumstances",
        provider: "zai",
        modelId: "glm-5.3-flashx",
        thinkingLevel: "high",
      },
      {
        role: "sub_mind",
        provider: "local_jev",
        modelId: "jev-1.14",
        thinkingLevel: null,
      },
    ],
    providers: [
      { provider: "deepseek", configured: true, verification: "verified" },
      { provider: "zai", configured: false, verification: "unverified" },
    ],
    devices,
    relay: { status: "unconfigured", url: null },
  };
}

async function runSettingsDialogGeometryChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const settingsOverview = createSettingsLayoutOverview();
  for (const viewport of DESKTOP_VIEWPORTS) {
    const label = `settings-dialog ${viewport.width}x${viewport.height}`;
    await withApp(
      context,
      checker,
      label,
      { viewport, settingsOverview },
      async ({ page }) => {
        const ready = await navigateTo(page, "settings");
        checker.check(
          `${label}: Settings stage ready`,
          ready,
          JSON.stringify({ viewport }),
        );
        if (!ready) {
          return;
        }
        const heights: Record<string, number> = {};
        let baseDialogRect: RectInfo | null = null;
        let baseScrimRect: RectInfo | null = null;
        let minHeight = Number.POSITIVE_INFINITY;
        let maxHeight = 0;
        for (const section of SETTINGS_LAYOUT_SECTIONS) {
          const sectionLabel = `${label} ${section}`;
          await page
            .locator(`[data-settings-tab="${section}"]`)
            .first()
            .click();
          const panelReady = await waitForVisible(
            page,
            `[data-settings-panel="${section}"]`,
            5000,
          );
          const contentReady = await waitForVisible(
            page,
            `[data-settings-section-content="${section}"]`,
            5000,
          );
          await waitForNoSelector(page, "[data-settings-loading]", 5000);
          await page.waitForTimeout(60);
          const snapshot = await measureLayout(page, "settings");
          const settingsDialog = snapshot.settingsDialog;
          const dialogRect = settingsDialog?.dialog.rect ?? null;
          const scrimRect = settingsDialog?.scrim.rect ?? null;
          const panelMetrics = settingsDialog?.panelMetrics ?? null;
          const sectionClipped = settingsClippedControls(
            snapshot,
            dialogRect,
          );
          const sectionControls =
            settingsDialog?.controls.filter((control) => control.visible) ??
            [];
          checker.check(
            `${sectionLabel}: active Settings panel visible`,
            panelReady &&
              contentReady &&
              settingsDialog !== null &&
              settingsDialog.panel.visible &&
              dialogRect !== null,
            JSON.stringify({
              panelReady,
              contentReady,
              panel: settingsDialog?.panel ?? null,
              dialogRect,
            }),
          );
          checker.check(
            `${sectionLabel}: Settings dialog bounded inside scrim`,
            dialogRect !== null &&
              scrimRect !== null &&
              dialogRect.width > 0 &&
              dialogRect.height > 0 &&
              dialogRect.left >= scrimRect.left - GEOMETRY_TOLERANCE &&
              dialogRect.right <= scrimRect.right + GEOMETRY_TOLERANCE &&
              dialogRect.top >= scrimRect.top - GEOMETRY_TOLERANCE &&
              dialogRect.bottom <= scrimRect.bottom + GEOMETRY_TOLERANCE,
            JSON.stringify({ dialogRect, scrimRect }),
          );
          checker.check(
            `${sectionLabel}: Settings panel is internal vertical scroll container`,
            settingsDialog !== null &&
              settingsDialog.panel.visible &&
              (panelMetrics?.overflowY === "auto" ||
                panelMetrics?.overflowY === "scroll") &&
              panelMetrics !== null &&
              panelMetrics.clientHeight > 0 &&
              panelMetrics.clientWidth > 0,
            JSON.stringify({
              panel: settingsDialog?.panel ?? null,
              panelMetrics,
            }),
          );
          checker.check(
            `${sectionLabel}: dialog, header, body, stage, subnav, and panel fit horizontally`,
            settingsDialog !== null && settingsHorizontalFits(snapshot),
            JSON.stringify({ overflow: settingsDialog?.overflow ?? null }),
          );
          checker.check(
            `${sectionLabel}: visible Settings controls sit inside dialog horizontally`,
            settingsDialog !== null &&
              dialogRect !== null &&
              sectionControls.length > 0 &&
              sectionClipped.length === 0,
            JSON.stringify({
              dialogRect,
              visibleControlCount: sectionControls.length,
              clippedControls: sectionClipped,
            }),
          );
          checker.check(
            `${sectionLabel}: no document or body overflow`,
            snapshot.documentOverflow.scrollWidth <= viewport.width + 1 &&
              snapshot.documentOverflow.scrollHeight <=
                viewport.height + 1 &&
              snapshot.bodyOverflow.scrollWidth <= viewport.width + 1 &&
              snapshot.bodyOverflow.scrollHeight <= viewport.height + 1,
            JSON.stringify({
              viewport,
              documentOverflow: snapshot.documentOverflow,
              bodyOverflow: snapshot.bodyOverflow,
            }),
          );
          if (dialogRect !== null) {
            heights[section] = dialogRect.height;
            minHeight = Math.min(minHeight, dialogRect.height);
            maxHeight = Math.max(maxHeight, dialogRect.height);
            if (baseDialogRect === null) {
              baseDialogRect = dialogRect;
            }
          }
          if (baseScrimRect === null && scrimRect !== null) {
            baseScrimRect = scrimRect;
          }
          if (section === "devices") {
            checker.check(
              `${sectionLabel}: seeded devices genuinely overflow the internal panel`,
              panelMetrics !== null &&
                panelMetrics.scrollHeight > panelMetrics.clientHeight,
              JSON.stringify({ panelMetrics }),
            );
            const beforeScroll = {
              dialogRect,
              scrimRect,
              headerRect: snapshot.shellHeader.rect,
              railRect: snapshot.shellRail.rect,
            };
            const assignedScrollTop = await page.evaluate(() => {
              const panelElement = document.querySelector(
                "[data-settings-panel]",
              );
              if (!(panelElement instanceof HTMLElement)) {
                return null;
              }
              panelElement.scrollTop = panelElement.scrollHeight;
              return panelElement.scrollTop;
            });
            await page.waitForTimeout(80);
            const afterSnapshot = await measureLayout(page, "settings");
            const afterPanel =
              afterSnapshot.settingsDialog?.panelMetrics ?? null;
            const afterScroll = {
              dialogRect: afterSnapshot.settingsDialog?.dialog.rect ?? null,
              scrimRect: afterSnapshot.settingsDialog?.scrim.rect ?? null,
              headerRect: afterSnapshot.shellHeader.rect,
              railRect: afterSnapshot.shellRail.rect,
            };
            checker.check(
              `${sectionLabel}: Settings panel scrolls internally via scrollTop`,
              assignedScrollTop !== null &&
                assignedScrollTop > 0 &&
                afterPanel !== null &&
                afterPanel.scrollTop > 0 &&
                afterPanel.scrollHeight > afterPanel.clientHeight,
              JSON.stringify({
                assignedScrollTop,
                before: panelMetrics,
                after: afterPanel,
              }),
            );
            checker.check(
              `${sectionLabel}: scrolling Settings keeps dialog, scrim, header, and rail geometry fixed`,
              rectEdgesClose(
                beforeScroll.dialogRect,
                afterScroll.dialogRect,
              ) &&
                rectEdgesClose(beforeScroll.scrimRect, afterScroll.scrimRect) &&
                rectEdgesClose(
                  beforeScroll.headerRect,
                  afterScroll.headerRect,
                ) &&
                rectEdgesClose(beforeScroll.railRect, afterScroll.railRect),
              JSON.stringify({
                before: beforeScroll,
                after: afterScroll,
              }),
            );
          }
        }
        checker.check(
          `${label}: Settings dialog height stable across sections and bounded inside scrim`,
          minHeight !== Number.POSITIVE_INFINITY &&
            minHeight > 0 &&
            maxHeight - minHeight <= GEOMETRY_TOLERANCE &&
            baseDialogRect !== null &&
            baseScrimRect !== null &&
            baseDialogRect.top >=
              baseScrimRect.top - GEOMETRY_TOLERANCE &&
            baseDialogRect.bottom <=
              baseScrimRect.bottom + GEOMETRY_TOLERANCE,
          JSON.stringify({
            heights,
            minHeight,
            maxHeight,
            baseDialogRect,
            baseScrimRect,
          }),
        );
      },
    );
  }
}

interface NarrowCardsRestoredSnapshot {
  layout: LayoutSnapshot;
  narrow: NarrowDrawerSnapshot;
}

async function waitForNarrowSettingsReady(page: Page): Promise<boolean> {
  const dialogVisible = await waitForVisible(
    page,
    "[data-settings-dialog]",
    8000,
  );
  if (!dialogVisible) {
    return false;
  }
  await waitForNoSelector(page, "[data-settings-loading]", 8000);
  const ready = await waitForCondition(page, async () => {
    const tabCount = await page.locator("[data-settings-tab]").count();
    return tabCount === SETTINGS_LAYOUT_SECTIONS.length ? true : null;
  }, 4000);
  return ready === true;
}

async function dispatchShellRailActivation(
  page: Page,
  destination: ViewName,
): Promise<void> {
  await page
    .locator(`.shell-rail button[data-shell-destination="${destination}"]`)
    .first()
    .dispatchEvent("click");
}

async function waitForNarrowCardsDrawerClosed(
  page: Page,
): Promise<NarrowCardsRestoredSnapshot | null> {
  return await waitForCondition(page, async () => {
    const layout = await measureLayout(page, "cards");
    const narrow = await readNarrowDrawerSnapshot(page);
    const counts = await page.evaluate(() => ({
      dialogs: document.querySelectorAll("[data-settings-dialog]").length,
      layers: document.querySelectorAll("[data-settings-dialog-layer]").length,
    }));
    return layout.activeDestination === "cards" &&
      layout.workspaceView === "cards" &&
      layout.contentRailOpen === "closed" &&
      layout.settingsDialog === null &&
      !layout.contentSheet.visible &&
      layout.contentSheet.style?.visibility === "hidden" &&
      narrow.activeDestination === "cards" &&
      narrow.contentRailOpen === "closed" &&
      !narrow.sheet.visible &&
      narrow.dialog.role === null &&
      counts.dialogs === 0 &&
      counts.layers === 0
      ? { layout, narrow }
      : null;
  }, 4000);
}

async function waitForSettingsRailTriggerFocus(
  page: Page,
  timeoutMs = 2000,
): Promise<boolean> {
  const focused = await waitForCondition(page, async () => {
    const isFocused = await page.evaluate(() => {
      const active = document.activeElement;
      return (
        active instanceof HTMLElement &&
        active.matches(
          '.shell-rail button[data-shell-destination="settings"]',
        )
      );
    });
    return isFocused ? true : null;
  }, timeoutMs);
  return focused === true;
}

async function runNarrowSettingsDialogChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const settingsOverview = createSettingsLayoutOverview();
  for (const viewport of NARROW_SETTINGS_VIEWPORTS) {
    const label = `narrow-settings ${viewport.width}x${viewport.height}`;
    await withApp(
      context,
      checker,
      label,
      { viewport, settingsOverview },
      async ({ page }) => {
        const cardsReady = await waitForStageReady(page, "cards");
        checker.check(
          `${label}: Cards stage ready`,
          cardsReady,
          JSON.stringify({ viewport }),
        );
        if (!cardsReady) {
          return;
        }

        const openedDrawer = await waitForCondition(page, async () => {
          const snapshot = await readNarrowDrawerSnapshot(page);
          return snapshot.contentRailOpen === "open" &&
            snapshot.dialog.role === "dialog" &&
            snapshot.focus.inSheet
            ? snapshot
            : null;
        }, 4000);
        const initial = openedDrawer ?? (await readNarrowDrawerSnapshot(page));
        checker.check(
          `${label}: narrow drawer starts open before opening Settings`,
          initial.contentRailOpen === "open" &&
            initial.dialog.role === "dialog" &&
            initial.focus.inSheet,
          JSON.stringify({
            contentRailOpen: initial.contentRailOpen,
            dialog: initial.dialog,
            focus: initial.focus,
          }),
        );

        // The open narrow drawer modal-inerts the rail, so dispatch activation
        // on the Settings trigger directly to exercise opening from the drawer.
        await dispatchShellRailActivation(page, "settings");
        const settingsReady = await waitForNarrowSettingsReady(page);
        const tabCount = await page.locator("[data-settings-tab]").count();
        const loadingCount = await page
          .locator("[data-settings-loading]")
          .count();
        const openLayout = await measureLayout(page, "settings");
        const openNarrow = await readNarrowDrawerSnapshot(page);
        const settingsDialog = openLayout.settingsDialog;
        const dialogRect = settingsDialog?.dialog.rect ?? null;
        const scrimRect = settingsDialog?.scrim.rect ?? null;
        const stageRect = openLayout.stage.rect;
        const headerRect = openLayout.shellHeader.rect;
        const railRect = openLayout.shellRail.rect;
        const openPanelMetrics = settingsDialog?.panelMetrics ?? null;

        checker.check(
          `${label}: Settings dialog opens with six tabs and no loading`,
          settingsReady &&
            tabCount === SETTINGS_LAYOUT_SECTIONS.length &&
            loadingCount === 0,
          JSON.stringify({ settingsReady, tabCount, loadingCount }),
        );
        checker.check(
          `${label}: opening Settings closes and hides the narrow drawer`,
          openLayout.contentRailOpen === "closed" &&
            openNarrow.contentRailOpen === "closed" &&
            !openLayout.contentSheet.visible &&
            openLayout.contentSheet.style?.visibility === "hidden" &&
            !openNarrow.sheet.visible &&
            openLayout.railRole === null &&
            openLayout.railAriaModal === null &&
            openNarrow.dialog.role === null &&
            openNarrow.dialog.ariaModal === null,
          JSON.stringify({
            contentRailOpen: openLayout.contentRailOpen,
            contentSheet: openLayout.contentSheet,
            railRole: openLayout.railRole,
            railAriaModal: openLayout.railAriaModal,
            narrowSheet: openNarrow.sheet,
            narrowDialog: openNarrow.dialog,
          }),
        );
        checker.check(
          `${label}: Settings is the active destination over preserved Cards`,
          openLayout.activeDestination === "settings" &&
            openLayout.workspaceView === "cards",
          JSON.stringify({
            activeDestination: openLayout.activeDestination,
            workspaceView: openLayout.workspaceView,
          }),
        );
        checker.check(
          `${label}: Settings dialog is visible, non-modal, and labelled by the Settings heading`,
          settingsDialog !== null &&
            settingsDialog.layer.visible &&
            settingsDialog.scrim.visible &&
            settingsDialog.dialog.visible &&
            settingsDialog.dialog.role === "dialog" &&
            settingsDialog.dialog.ariaModal === null &&
            settingsDialog.dialog.labelledBy === "shell-stage-heading" &&
            settingsDialog.headingInsideDialog,
          JSON.stringify({ settingsDialog }),
        );
        checker.check(
          `${label}: shell stage and content sheet are inert behind Settings`,
          openLayout.inert.shellStage && openLayout.inert.contentSheet,
          JSON.stringify({ inert: openLayout.inert }),
        );
        checker.check(
          `${label}: header and rail stay live and hit-testable while Settings is open`,
          !openLayout.inert.header &&
            !openLayout.inert.rail &&
            openLayout.shellHitTest.headerControl.found &&
            openLayout.shellHitTest.headerControl.visible &&
            !openLayout.shellHitTest.headerControl.inert &&
            openLayout.shellHitTest.headerControl.hitInsideTarget &&
            openLayout.shellHitTest.projectFocus.found &&
            openLayout.shellHitTest.projectFocus.visible &&
            !openLayout.shellHitTest.projectFocus.inert &&
            openLayout.shellHitTest.projectFocus.hitInsideTarget &&
            openLayout.shellHitTest.railDestination.found &&
            openLayout.shellHitTest.railDestination.visible &&
            !openLayout.shellHitTest.railDestination.inert &&
            openLayout.shellHitTest.railDestination.hitInsideTarget,
          JSON.stringify({
            inert: openLayout.inert,
            shellHitTest: openLayout.shellHitTest,
          }),
        );
        checker.check(
          `${label}: Settings scrim covers the stage area only`,
          settingsDialog !== null &&
            settingsDialog.scrim.visible &&
            scrimRect !== null &&
            stageRect !== null &&
            rectEdgesClose(scrimRect, stageRect) &&
            headerRect !== null &&
            railRect !== null &&
            openLayout.shellHeader.visible &&
            openLayout.shellRail.visible &&
            headerRect.bottom <= scrimRect.top + GEOMETRY_TOLERANCE &&
            railRect.right <= scrimRect.left + GEOMETRY_TOLERANCE,
          JSON.stringify({ scrimRect, stageRect, headerRect, railRect }),
        );
        checker.check(
          `${label}: Settings dialog is centered, bounded in the scrim, and at most 960px wide`,
          dialogRect !== null &&
            scrimRect !== null &&
            dialogRect.width > 0 &&
            dialogRect.height > 0 &&
            dialogRect.width <=
              SETTINGS_DIALOG_MAX_WIDTH + GEOMETRY_TOLERANCE &&
            dialogRect.left >= scrimRect.left - GEOMETRY_TOLERANCE &&
            dialogRect.right <= scrimRect.right + GEOMETRY_TOLERANCE &&
            dialogRect.top >= scrimRect.top - GEOMETRY_TOLERANCE &&
            dialogRect.bottom <= scrimRect.bottom + GEOMETRY_TOLERANCE &&
            Math.abs(
              (dialogRect.left + dialogRect.right) / 2 -
                (scrimRect.left + scrimRect.right) / 2,
            ) <= GEOMETRY_TOLERANCE &&
            Math.abs(
              (dialogRect.top + dialogRect.bottom) / 2 -
                (scrimRect.top + scrimRect.bottom) / 2,
            ) <= GEOMETRY_TOLERANCE,
          JSON.stringify({
            dialogRect,
            scrimRect,
            maxWidth: SETTINGS_DIALOG_MAX_WIDTH,
          }),
        );
        checker.check(
          `${label}: Settings panel is an internal vertical scroll container`,
          settingsDialog !== null &&
            settingsDialog.panel.visible &&
            openPanelMetrics !== null &&
            (openPanelMetrics.overflowY === "auto" ||
              openPanelMetrics.overflowY === "scroll") &&
            openPanelMetrics.clientHeight > 0 &&
            openPanelMetrics.clientWidth > 0,
          JSON.stringify({
            panel: settingsDialog?.panel ?? null,
            panelMetrics: openPanelMetrics,
          }),
        );
        checkNarrowDocumentOverflow(checker, `${label} settings open`, openNarrow);
        if (!settingsReady || settingsDialog === null) {
          return;
        }

        const heights: Record<string, number> = {};
        let baseDialogRect: RectInfo | null = null;
        let baseScrimRect: RectInfo | null = null;
        let minHeight = Number.POSITIVE_INFINITY;
        let maxHeight = 0;
        for (const section of SETTINGS_LAYOUT_SECTIONS) {
          const sectionLabel = `${label} ${section}`;
          await page
            .locator(`[data-settings-tab="${section}"]`)
            .first()
            .click();
          const panelReady = await waitForVisible(
            page,
            `[data-settings-panel="${section}"]`,
            5000,
          );
          const contentReady = await waitForVisible(
            page,
            `[data-settings-section-content="${section}"]`,
            5000,
          );
          await waitForNoSelector(page, "[data-settings-loading]", 5000);
          await page.waitForTimeout(60);
          const snapshot = await measureLayout(page, "settings");
          const sectionDialog = snapshot.settingsDialog;
          const sectionDialogRect = sectionDialog?.dialog.rect ?? null;
          const sectionScrimRect = sectionDialog?.scrim.rect ?? null;
          const sectionPanelMetrics = sectionDialog?.panelMetrics ?? null;
          const sectionClipped = settingsClippedControls(
            snapshot,
            sectionDialogRect,
          );
          const sectionControls =
            sectionDialog?.controls.filter((control) => control.visible) ??
            [];
          checker.check(
            `${sectionLabel}: active Settings panel, header, and subnav visible`,
            panelReady &&
              contentReady &&
              sectionDialog !== null &&
              sectionDialog.panel.visible &&
              sectionDialog.header.visible &&
              sectionDialog.subnav.visible &&
              sectionDialogRect !== null,
            JSON.stringify({
              panelReady,
              contentReady,
              panel: sectionDialog?.panel ?? null,
              header: sectionDialog?.header ?? null,
              subnav: sectionDialog?.subnav ?? null,
              dialogRect: sectionDialogRect,
            }),
          );
          checker.check(
            `${sectionLabel}: Settings dialog bounded inside scrim`,
            sectionDialogRect !== null &&
              sectionScrimRect !== null &&
              sectionDialogRect.width > 0 &&
              sectionDialogRect.height > 0 &&
              sectionDialogRect.left >=
                sectionScrimRect.left - GEOMETRY_TOLERANCE &&
              sectionDialogRect.right <=
                sectionScrimRect.right + GEOMETRY_TOLERANCE &&
              sectionDialogRect.top >=
                sectionScrimRect.top - GEOMETRY_TOLERANCE &&
              sectionDialogRect.bottom <=
                sectionScrimRect.bottom + GEOMETRY_TOLERANCE,
            JSON.stringify({
              dialogRect: sectionDialogRect,
              scrimRect: sectionScrimRect,
            }),
          );
          checker.check(
            `${sectionLabel}: dialog, header, body, stage, subnav, and panel fit horizontally`,
            sectionDialog !== null && settingsHorizontalFits(snapshot),
            JSON.stringify({ overflow: sectionDialog?.overflow ?? null }),
          );
          checker.check(
            `${sectionLabel}: visible Settings controls sit inside dialog horizontally`,
            sectionDialog !== null &&
              sectionDialogRect !== null &&
              sectionControls.length > 0 &&
              sectionClipped.length === 0,
            JSON.stringify({
              dialogRect: sectionDialogRect,
              visibleControlCount: sectionControls.length,
              clippedControls: sectionClipped,
            }),
          );
          checker.check(
            `${sectionLabel}: no document or body overflow`,
            snapshot.documentOverflow.scrollWidth <= viewport.width + 1 &&
              snapshot.documentOverflow.scrollHeight <= viewport.height + 1 &&
              snapshot.bodyOverflow.scrollWidth <= viewport.width + 1 &&
              snapshot.bodyOverflow.scrollHeight <= viewport.height + 1,
            JSON.stringify({
              viewport,
              documentOverflow: snapshot.documentOverflow,
              bodyOverflow: snapshot.bodyOverflow,
            }),
          );
          if (sectionDialogRect !== null) {
            heights[section] = sectionDialogRect.height;
            minHeight = Math.min(minHeight, sectionDialogRect.height);
            maxHeight = Math.max(maxHeight, sectionDialogRect.height);
            if (baseDialogRect === null) {
              baseDialogRect = sectionDialogRect;
            }
          }
          if (baseScrimRect === null && sectionScrimRect !== null) {
            baseScrimRect = sectionScrimRect;
          }
          if (section === "devices") {
            checker.check(
              `${sectionLabel}: seeded devices genuinely overflow the internal panel`,
              sectionPanelMetrics !== null &&
                sectionPanelMetrics.scrollHeight >
                  sectionPanelMetrics.clientHeight,
              JSON.stringify({ panelMetrics: sectionPanelMetrics }),
            );
            const beforeScroll = {
              dialogRect: sectionDialogRect,
              scrimRect: sectionScrimRect,
              headerRect: snapshot.shellHeader.rect,
              railRect: snapshot.shellRail.rect,
            };
            const assignedScrollTop = await page.evaluate(() => {
              const panelElement = document.querySelector(
                "[data-settings-panel]",
              );
              if (!(panelElement instanceof HTMLElement)) {
                return null;
              }
              panelElement.scrollTop = panelElement.scrollHeight;
              return panelElement.scrollTop;
            });
            await page.waitForTimeout(80);
            const afterSnapshot = await measureLayout(page, "settings");
            const afterPanel =
              afterSnapshot.settingsDialog?.panelMetrics ?? null;
            const afterScroll = {
              dialogRect: afterSnapshot.settingsDialog?.dialog.rect ?? null,
              scrimRect: afterSnapshot.settingsDialog?.scrim.rect ?? null,
              headerRect: afterSnapshot.shellHeader.rect,
              railRect: afterSnapshot.shellRail.rect,
            };
            checker.check(
              `${sectionLabel}: Settings panel scrolls internally via scrollTop`,
              assignedScrollTop !== null &&
                assignedScrollTop > 0 &&
                afterPanel !== null &&
                afterPanel.scrollTop > 0 &&
                afterPanel.scrollHeight > afterPanel.clientHeight,
              JSON.stringify({
                assignedScrollTop,
                before: sectionPanelMetrics,
                after: afterPanel,
              }),
            );
            checker.check(
              `${sectionLabel}: scrolling Settings keeps dialog, scrim, header, and rail geometry fixed`,
              rectEdgesClose(beforeScroll.dialogRect, afterScroll.dialogRect) &&
                rectEdgesClose(beforeScroll.scrimRect, afterScroll.scrimRect) &&
                rectEdgesClose(
                  beforeScroll.headerRect,
                  afterScroll.headerRect,
                ) &&
                rectEdgesClose(beforeScroll.railRect, afterScroll.railRect),
              JSON.stringify({
                before: beforeScroll,
                after: afterScroll,
              }),
            );
          }
        }
        checker.check(
          `${label}: Settings dialog height stable across sections and bounded inside scrim`,
          minHeight !== Number.POSITIVE_INFINITY &&
            minHeight > 0 &&
            maxHeight - minHeight <= GEOMETRY_TOLERANCE &&
            baseDialogRect !== null &&
            baseScrimRect !== null &&
            baseDialogRect.top >=
              baseScrimRect.top - GEOMETRY_TOLERANCE &&
            baseDialogRect.bottom <=
              baseScrimRect.bottom + GEOMETRY_TOLERANCE,
          JSON.stringify({
            heights,
            minHeight,
            maxHeight,
            baseDialogRect,
            baseScrimRect,
          }),
        );

        await page
          .locator("[data-settings-dialog] [data-settings-close]")
          .first()
          .click();
        const closedAfterSettings = await waitForNarrowCardsDrawerClosed(page);
        const closedLayout =
          closedAfterSettings?.layout ?? (await measureLayout(page, "cards"));
        const closedNarrow =
          closedAfterSettings?.narrow ?? (await readNarrowDrawerSnapshot(page));
        const closedCounts = await page.evaluate(() => ({
          dialogs: document.querySelectorAll("[data-settings-dialog]").length,
          layers: document.querySelectorAll("[data-settings-dialog-layer]")
            .length,
        }));
        const focusRestored = await waitForSettingsRailTriggerFocus(page);
        checker.check(
          `${label}: closing Settings restores Cards without reopening the narrow drawer`,
          closedAfterSettings !== null &&
            closedLayout.activeDestination === "cards" &&
            closedLayout.workspaceView === "cards" &&
            closedNarrow.contentRailOpen === "closed" &&
            !closedNarrow.sheet.visible &&
            closedCounts.dialogs === 0 &&
            closedCounts.layers === 0,
          JSON.stringify({
            restored: closedAfterSettings !== null,
            activeDestination: closedLayout.activeDestination,
            workspaceView: closedLayout.workspaceView,
            contentRailOpen: closedNarrow.contentRailOpen,
            sheetVisible: closedNarrow.sheet.visible,
            counts: closedCounts,
          }),
        );
        checker.check(
          `${label}: closing Settings returns focus to the Settings rail trigger`,
          focusRestored,
          JSON.stringify({ focusRestored }),
        );

        await page.locator("[data-content-toggle]").first().click();
        const drawerBeforeReopen = await waitForCondition(page, async () => {
          const snapshot = await readNarrowDrawerSnapshot(page);
          return snapshot.contentRailOpen === "open" &&
            snapshot.dialog.role === "dialog" &&
            snapshot.focus.inSheet
            ? snapshot
            : null;
        }, 4000);
        checker.check(
          `${label}: content toggle opens the drawer after Settings closes`,
          drawerBeforeReopen !== null,
          JSON.stringify({ opened: drawerBeforeReopen !== null }),
        );
        await dispatchShellRailActivation(page, "settings");
        const settingsReadyAgain = await waitForNarrowSettingsReady(page);
        const secondLayout = await measureLayout(page, "settings");
        const secondNarrow = await readNarrowDrawerSnapshot(page);
        checker.check(
          `${label}: reopening Settings from the open drawer closes the drawer again`,
          settingsReadyAgain &&
            secondLayout.activeDestination === "settings" &&
            secondLayout.workspaceView === "cards" &&
            secondLayout.contentRailOpen === "closed" &&
            secondLayout.settingsDialog?.dialog.visible === true &&
            secondNarrow.contentRailOpen === "closed" &&
            !secondNarrow.sheet.visible &&
            secondNarrow.dialog.role === null,
          JSON.stringify({
            settingsReadyAgain,
            activeDestination: secondLayout.activeDestination,
            workspaceView: secondLayout.workspaceView,
            contentRailOpen: secondLayout.contentRailOpen,
            dialogVisible: secondLayout.settingsDialog?.dialog.visible ?? false,
            narrowSheetVisible: secondNarrow.sheet.visible,
            narrowDialogRole: secondNarrow.dialog.role,
          }),
        );

        await page
          .locator("[data-settings-dialog] [data-settings-close]")
          .first()
          .click();
        const dismissedSettings = await waitForNarrowCardsDrawerClosed(page);
        checker.check(
          `${label}: closing Settings restores Cards before the drawer and Escape flow`,
          dismissedSettings !== null,
          JSON.stringify({ restored: dismissedSettings !== null }),
        );

        await page.locator("[data-content-toggle]").first().click();
        const drawerBeforeEscape = await waitForCondition(page, async () => {
          const snapshot = await readNarrowDrawerSnapshot(page);
          return snapshot.contentRailOpen === "open" &&
            snapshot.dialog.role === "dialog"
            ? snapshot
            : null;
        }, 3000);
        await page.keyboard.press("Escape");
        const drawerClosedByEscape = await waitForCondition(page, async () => {
          const snapshot = await readNarrowDrawerSnapshot(page);
          return snapshot.contentRailOpen === "closed" &&
            snapshot.dialog.role === null &&
            snapshot.focus.isToggle
            ? snapshot
            : null;
        }, 3000);
        checker.check(
          `${label}: Escape closes the reopened drawer before Settings opens with drawer closed`,
          drawerBeforeEscape !== null && drawerClosedByEscape !== null,
          JSON.stringify({
            opened:
              drawerBeforeEscape !== null
                ? drawerBeforeEscape.contentRailOpen
                : null,
            closed:
              drawerClosedByEscape !== null
                ? drawerClosedByEscape.contentRailOpen
                : null,
            focus: drawerClosedByEscape?.focus ?? null,
          }),
        );

        await page
          .locator('.shell-rail button[data-shell-destination="settings"]')
          .first()
          .click();
        const settingsWithClosedDrawerReady =
          await waitForNarrowSettingsReady(page);
        const closedDrawerLayout = await measureLayout(page, "settings");
        const closedDrawerNarrow = await readNarrowDrawerSnapshot(page);
        checker.check(
          `${label}: Settings opened via rail with drawer closed keeps the drawer closed`,
          settingsWithClosedDrawerReady &&
            closedDrawerLayout.activeDestination === "settings" &&
            closedDrawerLayout.workspaceView === "cards" &&
            closedDrawerLayout.contentRailOpen === "closed" &&
            closedDrawerLayout.settingsDialog?.dialog.visible === true &&
            !closedDrawerLayout.contentSheet.visible &&
            closedDrawerLayout.contentSheet.style?.visibility === "hidden" &&
            closedDrawerNarrow.contentRailOpen === "closed" &&
            !closedDrawerNarrow.sheet.visible &&
            closedDrawerNarrow.dialog.role === null,
          JSON.stringify({
            settingsWithClosedDrawerReady,
            activeDestination: closedDrawerLayout.activeDestination,
            workspaceView: closedDrawerLayout.workspaceView,
            contentRailOpen: closedDrawerLayout.contentRailOpen,
            contentSheet: closedDrawerLayout.contentSheet,
            narrowSheetVisible: closedDrawerNarrow.sheet.visible,
            narrowDialogRole: closedDrawerNarrow.dialog.role,
          }),
        );

        await page
          .locator('.shell-rail button[data-shell-destination="settings"]')
          .first()
          .click();
        const toggledClosed = await waitForNarrowCardsDrawerClosed(page);
        const toggledLayout =
          toggledClosed?.layout ?? (await measureLayout(page, "cards"));
        const toggledNarrow =
          toggledClosed?.narrow ?? (await readNarrowDrawerSnapshot(page));
        checker.check(
          `${label}: Settings rail toggle restores prior Cards with drawer still closed`,
          toggledClosed !== null &&
            toggledLayout.activeDestination === "cards" &&
            toggledLayout.workspaceView === "cards" &&
            toggledLayout.contentRailOpen === "closed" &&
            toggledNarrow.contentRailOpen === "closed" &&
            !toggledNarrow.sheet.visible,
          JSON.stringify({
            restored: toggledClosed !== null,
            activeDestination: toggledLayout.activeDestination,
            workspaceView: toggledLayout.workspaceView,
            contentRailOpen: toggledLayout.contentRailOpen,
            narrowContentRailOpen: toggledNarrow.contentRailOpen,
            narrowSheetVisible: toggledNarrow.sheet.visible,
          }),
        );

        await page
          .locator('.shell-rail button[data-shell-destination="settings"]')
          .first()
          .click();
        const readyForTasks = await waitForNarrowSettingsReady(page);
        checker.check(
          `${label}: Settings ready before switching to Tasks via rail`,
          readyForTasks,
          JSON.stringify({ readyForTasks }),
        );
        if (!readyForTasks) {
          return;
        }
        await page
          .locator('.shell-rail button[data-shell-destination="tasks"]')
          .first()
          .click();
        const tasksReady = await waitForStageReady(page, "tasks");
        const tasksOpen = await waitForCondition(page, async () => {
          const narrow = await readNarrowDrawerSnapshot(page);
          const layout = await measureLayout(page, "tasks");
          return narrow.contentRailOpen === "open" &&
            narrow.activeDestination === "tasks" &&
            narrow.dialog.role === "dialog" &&
            narrow.dialog.ariaModal === "true" &&
            narrow.focus.inSheet &&
            layout.activeDestination === "tasks" &&
            layout.workspaceView === "tasks" &&
            layout.contentRailOpen === "open" &&
            layout.railRole === "dialog" &&
            layout.railAriaModal === "true" &&
            layout.settingsDialog === null
            ? { narrow, layout }
            : null;
        }, 4000);
        const tasksNarrow =
          tasksOpen?.narrow ?? (await readNarrowDrawerSnapshot(page));
        const tasksLayout =
          tasksOpen?.layout ?? (await measureLayout(page, "tasks"));
        const taskSettingsCounts = await page.evaluate(() => ({
          dialogs: document.querySelectorAll("[data-settings-dialog]").length,
          layers: document.querySelectorAll("[data-settings-dialog-layer]")
            .length,
        }));
        checker.check(
          `${label}: switching to Tasks closes Settings and opens the narrow destination sheet`,
          tasksReady &&
            tasksNarrow.activeDestination === "tasks" &&
            tasksNarrow.contentRailOpen === "open" &&
            tasksNarrow.dialog.role === "dialog" &&
            tasksNarrow.dialog.ariaModal === "true" &&
            tasksNarrow.focus.inSheet &&
            tasksLayout.activeDestination === "tasks" &&
            tasksLayout.workspaceView === "tasks" &&
            taskSettingsCounts.dialogs === 0 &&
            taskSettingsCounts.layers === 0,
          JSON.stringify({
            tasksReady,
            narrow: {
              activeDestination: tasksNarrow.activeDestination,
              contentRailOpen: tasksNarrow.contentRailOpen,
              dialog: tasksNarrow.dialog,
              focus: tasksNarrow.focus,
            },
            layout: {
              activeDestination: tasksLayout.activeDestination,
              workspaceView: tasksLayout.workspaceView,
              contentRailOpen: tasksLayout.contentRailOpen,
              railRole: tasksLayout.railRole,
              railAriaModal: tasksLayout.railAriaModal,
              settingsDialog: tasksLayout.settingsDialog,
            },
            counts: taskSettingsCounts,
          }),
        );
        checkNarrowDocumentOverflow(
          checker,
          `${label} tasks drawer open`,
          tasksNarrow,
        );

        await page.keyboard.press("Escape");
        const cleanupClosed = await waitForCondition(page, async () => {
          const snapshot = await readNarrowDrawerSnapshot(page);
          return snapshot.contentRailOpen === "closed" &&
            snapshot.dialog.role === null &&
            snapshot.focus.isToggle
            ? snapshot
            : null;
        }, 3000);
        checker.check(
          `${label}: cleanup closes the Tasks drawer`,
          cleanupClosed !== null,
          JSON.stringify({
            closed: cleanupClosed !== null,
            contentRailOpen: cleanupClosed?.contentRailOpen ?? null,
          }),
        );
      },
    );
  }
}

async function runCardsChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const viewports: readonly ViewportSize[] = [
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    { width: 1600, height: 900 },
  ];
  for (const viewport of viewports) {
    const label = `cards ${viewport.width}x${viewport.height}`;
    const narrow = viewport.width <= NARROW_DRAWER_MAX_WIDTH;
    await withApp(
      context,
      checker,
      label,
      { viewport },
      async ({ page }) => {
        const ready = await navigateTo(page, "cards");
        checker.check(
          `${label}: Cards stage ready`,
          ready,
          JSON.stringify({ view: "cards", viewport }),
        );
        if (!ready) {
          return;
        }

        await waitForNoSelector(page, "[data-card-loading]", 8000);
        await waitForCardsRailWidth(page, viewport.width);
        const railOpened = await waitForCondition(page, async () => {
          const current = await readCardsRailSnapshot(page);
          return current.stageVisible &&
            current.listVisible &&
            current.rows.length >= 2
            ? current
            : null;
        }, 10000, 50);
        const rail =
          railOpened ?? (await readCardsRailSnapshot(page));

        checker.check(
          `${label}: Cards toolbar and rail list visible with no modal open`,
          rail.historyToggleVisible &&
            rail.findOpenVisible &&
            rail.stageVisible &&
            rail.listFound &&
            rail.listVisible &&
            rail.rows.length >= 2 &&
            rail.modalCount === 0,
          JSON.stringify({
            historyToggleVisible: rail.historyToggleVisible,
            findOpenVisible: rail.findOpenVisible,
            stageVisible: rail.stageVisible,
            listFound: rail.listFound,
            listVisible: rail.listVisible,
            rowCount: rail.rows.length,
            modalCount: rail.modalCount,
          }),
        );
        checker.check(
          `${label}: Cards content rail is docked without an open sheet or dialog`,
          rail.contentRailOpen !== "open" &&
            rail.railRole !== "dialog" &&
            rail.railAriaModal !== "true",
          JSON.stringify({
            contentRailOpen: rail.contentRailOpen,
            railRole: rail.railRole,
            railAriaModal: rail.railAriaModal,
          }),
        );
        checker.check(
          `${label}: rail rows fit Cards stage and content rail without overflow`,
          cardsRailRowsFit(rail) && cardsRailNoOverflow(rail),
          JSON.stringify({
            rail: rail.railRect,
            stage: rail.stageRect,
            list: rail.listRect,
            rows: rail.rows.map((row) => row.rowRect),
            railOverflow: {
              scrollWidth: rail.railScrollWidth,
              clientWidth: rail.railClientWidth,
            },
            stageOverflow: {
              scrollWidth: rail.stageScrollWidth,
              clientWidth: rail.stageClientWidth,
              scrollHeight: rail.stageScrollHeight,
              clientHeight: rail.stageClientHeight,
            },
            listOverflow: {
              scrollWidth: rail.listScrollWidth,
              clientWidth: rail.listClientWidth,
              scrollHeight: rail.listScrollHeight,
              clientHeight: rail.listClientHeight,
            },
            rowOverflow: rail.rows.map((row) => ({
              cardId: row.cardId,
              scrollWidth: row.rowScrollWidth,
              clientWidth: row.rowClientWidth,
            })),
          }),
        );
        checker.check(
          `${label}: rail rows expose title, type, status, unread, and current attributes`,
          rail.rows.length > 0 && rail.rows.every(cardRailRowContract),
          JSON.stringify({ rows: rail.rows }),
        );
        checker.check(
          `${label}: rail row titles clamp to two lines`,
          rail.rows.length > 0 && rail.rows.every(cardRowTitleClamped),
          JSON.stringify({
            rows: rail.rows.map((row) => ({
              cardId: row.cardId,
              titleLineClamp: row.titleLineClamp,
              titleOverflow: row.titleOverflow,
              titleBoxOrient: row.titleBoxOrient,
              titleLineHeight: row.titleLineHeight,
              titleRect: row.titleRect,
              titleInsideRow: row.titleInsideRow,
            })),
          }),
        );
        const decisionRow =
          rail.rows.find((row) => row.cardId === SEED_IDS.cardDecision) ??
          null;
        checker.check(
          `${label}: seeded decision and note rows present`,
          decisionRow !== null &&
            decisionRow.cardKind === "decision" &&
            decisionRow.titleText === SEED_TEXT.cardDecisionTitle &&
            rail.rows.some(
              (row) =>
                row.cardId === SEED_IDS.cardNote &&
                row.cardKind === "note" &&
                row.titleText === SEED_TEXT.cardNoteTitle,
            ),
          JSON.stringify({
            rows: rail.rows.map((row) => ({
              cardId: row.cardId,
              cardKind: row.cardKind,
              titleText: row.titleText,
            })),
          }),
        );

        if (!narrow) {
          const decisionRowCount = await page
            .locator(
              `button[data-card-row][data-card-id="${SEED_IDS.cardDecision}"]`,
            )
            .count();
          if (decisionRowCount > 0) {
            const rowCountBefore = rail.rows.length;
            await page
              .locator(
                `button[data-card-row][data-card-id="${SEED_IDS.cardDecision}"]`,
              )
              .first()
              .click();
            const modalOpened = await waitForCondition(page, async () => {
              const current = await readCardModalSnapshot(
                page,
                SEED_IDS.cardDecision,
              );
              return current.modalFound &&
                current.modalVisible &&
                current.role === "dialog" &&
                current.ariaModal === "true" &&
                current.hostFound &&
                current.titleVisible &&
                current.footerFound &&
                current.footerVisible &&
                current.body.iframeCount > 0 &&
                current.body.iframeWidth > 0 &&
                current.body.iframeHeight > 0 &&
                current.body.status === "active"
                ? current
                : null;
            }, 10000, 50);
            const modal =
              modalOpened ??
              (await readCardModalSnapshot(page, SEED_IDS.cardDecision));

            checker.check(
              `${label}: decision Card opens in modal dialog labelled by card title`,
              modal.modalFound &&
                modal.modalVisible &&
                modal.role === "dialog" &&
                modal.ariaModal === "true" &&
                modal.ariaLabelledBy !== null &&
                modal.titleMatchesLabelledBy &&
                modal.hostFound &&
                modal.hostVisible &&
                modal.headerVisible &&
                modal.titleVisible &&
                modal.titleText.includes(SEED_TEXT.cardDecisionTitle),
              JSON.stringify({
                modalFound: modal.modalFound,
                modalVisible: modal.modalVisible,
                role: modal.role,
                ariaModal: modal.ariaModal,
                ariaLabelledBy: modal.ariaLabelledBy,
                titleId: modal.titleId,
                titleText: modal.titleText,
                titleMatchesLabelledBy: modal.titleMatchesLabelledBy,
                hostFound: modal.hostFound,
                hostVisible: modal.hostVisible,
                headerVisible: modal.headerVisible,
                titleVisible: modal.titleVisible,
              }),
            );
            checker.check(
              `${label}: modal dialog width capped at 768px within viewport`,
              modal.dialogRect !== null &&
                modal.dialogRect.width > 0 &&
                modal.dialogRect.width <=
                  CARD_MODAL_MAX_WIDTH + GEOMETRY_TOLERANCE &&
                modal.dialogRect.left >= -GEOMETRY_TOLERANCE &&
                modal.dialogRect.right <=
                  viewport.width + GEOMETRY_TOLERANCE,
              JSON.stringify({
                dialog: modal.dialogRect,
                maxWidth: CARD_MODAL_MAX_WIDTH,
                viewport,
              }),
            );
            checker.check(
              `${label}: modal dialog height fits within viewport`,
              modal.dialogRect !== null &&
                modal.dialogRect.height > 0 &&
                modal.dialogRect.height <=
                  viewport.height + GEOMETRY_TOLERANCE &&
                modal.dialogRect.top >= -GEOMETRY_TOLERANCE &&
                modal.dialogRect.bottom <=
                  viewport.height + GEOMETRY_TOLERANCE,
              JSON.stringify({ dialog: modal.dialogRect, viewport }),
            );
            checker.check(
              `${label}: modal shows complete Card header, chips, and scope metadata`,
              modal.chipCount > 0 &&
                modal.visibleChipCount === modal.chipCount &&
                modal.authorVisible &&
                modal.scopeCount > 0 &&
                modal.visibleScopeCount === modal.scopeCount,
              JSON.stringify({
                chipCount: modal.chipCount,
                visibleChipCount: modal.visibleChipCount,
                authorVisible: modal.authorVisible,
                scopeCount: modal.scopeCount,
                visibleScopeCount: modal.visibleScopeCount,
              }),
            );
            checker.check(
              `${label}: modal Card body frame ready with iframe`,
              modal.body.found &&
                modal.body.visible &&
                modal.body.iframeCount > 0 &&
                modal.body.iframeVisible &&
                modal.body.iframeWidth > 0 &&
                modal.body.iframeHeight > 0 &&
                modal.body.status === "active",
              JSON.stringify({ body: modal.body }),
            );
            checker.check(
              `${label}: modal Evidence and Checks disclosures open with visible rows`,
              modal.evidence.exists &&
                modal.evidence.open &&
                modal.evidence.visible &&
                modal.evidence.rowCount > 0 &&
                modal.evidence.visibleRowCount === modal.evidence.rowCount &&
                modal.checks.exists &&
                modal.checks.open &&
                modal.checks.visible &&
                modal.checks.rowCount > 0 &&
                modal.checks.visibleRowCount === modal.checks.rowCount,
              JSON.stringify({
                evidence: modal.evidence,
                checks: modal.checks,
              }),
            );
            checker.check(
              `${label}: modal shows replies disclosure and form`,
              modal.replies.exists &&
                modal.replies.visible &&
                modal.replies.formFound &&
                modal.replies.replyCount > 0,
              JSON.stringify({ replies: modal.replies }),
            );
            checker.check(
              `${label}: modal footer actions and Withdraw are visible and enabled`,
              modal.actionCount > 0 &&
                modal.visibleActionCount === modal.actionCount &&
                modal.enabledActionCount === modal.actionCount &&
                modal.withdrawCount === 1 &&
                modal.withdrawVisible &&
                modal.withdrawEnabled,
              JSON.stringify({
                actionCount: modal.actionCount,
                visibleActionCount: modal.visibleActionCount,
                enabledActionCount: modal.enabledActionCount,
                withdrawCount: modal.withdrawCount,
                withdrawVisible: modal.withdrawVisible,
                withdrawEnabled: modal.withdrawEnabled,
              }),
            );
            checker.check(
              `${label}: modal close control is visible and labelled Close Card`,
              modal.closeFound &&
                modal.closeVisible &&
                modal.closeLabel === "Close Card",
              JSON.stringify({
                closeFound: modal.closeFound,
                closeVisible: modal.closeVisible,
                closeLabel: modal.closeLabel,
              }),
            );
            checker.check(
              `${label}: decision row marked current while modal open`,
              modal.decisionRowAriaCurrent === "true" &&
                modal.decisionRowRailCurrent === "true",
              JSON.stringify({
                ariaCurrent: modal.decisionRowAriaCurrent,
                railCurrent: modal.decisionRowRailCurrent,
              }),
            );
            checker.check(
              `${label}: pinned footer sits inside modal viewport below content scroll`,
              modal.modalFooterFound &&
                modal.modalFooterVisible &&
                modal.footerFound &&
                modal.footerVisible &&
                modal.footerInsideModalFooter &&
                modal.contentScrollFound &&
                modal.contentScrollVisible &&
                modal.footerRect !== null &&
                modal.contentScrollRect !== null &&
                modal.dialogRect !== null &&
                modal.contentScrollRect.bottom <=
                  modal.footerRect.top + GEOMETRY_TOLERANCE &&
                modal.footerRect.top >=
                  modal.dialogRect.top - GEOMETRY_TOLERANCE &&
                modal.footerRect.bottom <=
                  modal.dialogRect.bottom + GEOMETRY_TOLERANCE &&
                modal.footerRect.left >=
                  modal.dialogRect.left - GEOMETRY_TOLERANCE &&
                modal.footerRect.right <=
                  modal.dialogRect.right + GEOMETRY_TOLERANCE &&
                modal.footerRect.top >= -GEOMETRY_TOLERANCE &&
                modal.footerRect.bottom <=
                  viewport.height + GEOMETRY_TOLERANCE,
              JSON.stringify({
                modalFooterFound: modal.modalFooterFound,
                modalFooterVisible: modal.modalFooterVisible,
                footerFound: modal.footerFound,
                footerVisible: modal.footerVisible,
                footerInsideModalFooter: modal.footerInsideModalFooter,
                footer: modal.footerRect,
                contentScroll: modal.contentScrollRect,
                dialog: modal.dialogRect,
                viewport,
              }),
            );

            const footerBefore = modal.footerRect;
            const contentScrollable =
              modal.contentScrollHeight > modal.contentClientHeight + 1;
            const scrolledTo = await scrollCardContentToBottom(page);
            const scrolled = await waitForCondition(page, async () => {
              const current = await readCardModalSnapshot(
                page,
                SEED_IDS.cardDecision,
              );
              const scrollable =
                current.contentScrollHeight >
                current.contentClientHeight + 1;
              if (!scrollable || current.contentScrollTop <= 0) {
                return null;
              }
              if (
                current.contentScrollHeight -
                  current.contentClientHeight -
                  current.contentScrollTop >
                2
              ) {
                return null;
              }
              return current;
            }, 3000, 40);
            const scrolledModal =
              scrolled ??
              (await readCardModalSnapshot(page, SEED_IDS.cardDecision));
            checker.check(
              `${label}: modal card body content scrolls`,
              scrolledTo && contentScrollable && scrolled !== null,
              JSON.stringify({
                scrolledTo,
                contentScrollable,
                scrollTop: scrolledModal.contentScrollTop,
                scrollHeight: scrolledModal.contentScrollHeight,
                clientHeight: scrolledModal.contentClientHeight,
              }),
            );
            checker.check(
              `${label}: pinned footer stays fixed while body scrolls`,
              scrolled !== null &&
                cardRectsClose(footerBefore, scrolledModal.footerRect, 2) &&
                scrolledModal.footerVisible &&
                scrolledModal.footerInsideModalFooter &&
                scrolledModal.footerRect !== null &&
                scrolledModal.contentScrollRect !== null &&
                scrolledModal.dialogRect !== null &&
                scrolledModal.contentScrollRect.bottom <=
                  scrolledModal.footerRect.top + GEOMETRY_TOLERANCE &&
                scrolledModal.footerRect.bottom <=
                  scrolledModal.dialogRect.bottom + GEOMETRY_TOLERANCE &&
                scrolledModal.footerRect.bottom <=
                  viewport.height + GEOMETRY_TOLERANCE,
              JSON.stringify({
                before: footerBefore,
                after: scrolledModal.footerRect,
                footerVisible: scrolledModal.footerVisible,
                footerInsideModalFooter:
                  scrolledModal.footerInsideModalFooter,
                contentScroll: scrolledModal.contentScrollRect,
                dialog: scrolledModal.dialogRect,
                scrollTop: scrolledModal.contentScrollTop,
                viewport,
              }),
            );

            const closeButton = page
              .locator(
                '[data-detail-modal="card"] [data-detail-modal-close]',
              )
              .first();
            const closeVisible = await closeButton
              .isVisible()
              .catch(() => false);
            if (closeVisible) {
              await closeButton.click();
            }
            const returned = await waitForCondition(page, async () => {
              const current = await readCardsReturnSnapshot(
                page,
                SEED_IDS.cardDecision,
              );
              return current.modalCount === 0 &&
                current.listFound &&
                current.listVisible &&
                current.decisionFound &&
                current.decisionVisible &&
                current.focusOnDecision
                ? current
                : null;
            }, 3000, 40);
            const returnState =
              returned ??
              (await readCardsReturnSnapshot(page, SEED_IDS.cardDecision));
            checker.check(
              `${label}: closing modal restores focus to row and keeps list intact`,
              returnState.modalCount === 0 &&
                returnState.listFound &&
                returnState.listVisible &&
                returnState.rowCount === rowCountBefore &&
                returnState.decisionFound &&
                returnState.decisionVisible &&
                returnState.focusOnDecision &&
                returnState.decisionAriaCurrent === null &&
                returnState.decisionRailCurrent === null,
              JSON.stringify({ returnState, rowCountBefore }),
            );
          } else {
            checker.fail(
              `${label}: decision row available to open Card modal`,
              "decision row was not present in the rail list",
            );
          }
        }

        if (viewport.width === 1440) {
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
        }
      },
    );
  }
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
  { width: 820, height: 768 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

const TASKS_LAYOUT_TOLERANCE = 1.5;
const TASKS_LAYOUT_LONG_TASK_ID =
  "0190d8f0-0000-7000-8000-100000000000";
const TASKS_LAYOUT_LONG_TASK_TITLE =
  "Long description task for detail scrolling";
const TASKS_LAYOUT_EMPTY_PROJECT_ID =
  "0190d8f0-0000-7000-8000-100000000001";

function createTasksLayoutSeedProjects(): readonly Record<string, unknown>[] {
  return [
    {
      id: SEED_IDS.projectCore,
      key: SEED_TEXT.projectCoreKey,
      name: SEED_TEXT.projectCoreName,
      kind: "standard",
      autonomy: "open-pr",
      defaultRepoName: null,
      curvedProjectKey: null,
    },
    {
      id: SEED_IDS.projectHarbor,
      key: SEED_TEXT.projectHarborKey,
      name: SEED_TEXT.projectHarborName,
      kind: "standard",
      autonomy: "ask",
      defaultRepoName: null,
      curvedProjectKey: null,
    },
    {
      id: TASKS_LAYOUT_EMPTY_PROJECT_ID,
      key: "EMPTY",
      name: "Empty",
      kind: "standard",
      autonomy: "open-pr",
      defaultRepoName: null,
      curvedProjectKey: null,
    },
  ];
}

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

interface TasksLayoutModalInfo {
  rect: TasksLayoutRect;
  role: string | null;
  ariaModal: string | null;
  ariaLabelledBy: string | null;
  labelledHeadingMatches: boolean;
  detailExists: boolean;
  closeVisible: boolean;
  panel: TasksLayoutPaneInfo | null;
  actions: TasksLayoutRect | null;
  actionsVisible: boolean;
  actionsInsideModal: boolean;
}

interface TasksLayoutSheetRail {
  visible: boolean;
  rect: TasksLayoutRect | null;
}

interface TasksLayoutSnapshot {
  viewport: {
    width: number;
    height: number;
    scrollX: number;
    scrollY: number;
  };
  sheetRail: TasksLayoutSheetRail;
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
  railRole: string | null;
  railAriaModal: string | null;
  contentToggleVisible: boolean;
  containerWidth: number;
  stage: TasksLayoutRect | null;
  filters: TasksLayoutRect | null;
  list: TasksLayoutPaneInfo | null;
  rows: TasksLayoutRowInfo[];
  modal: TasksLayoutModalInfo | null;
}

interface TasksLayoutFocusSnapshot {
  focusedIsRow: boolean;
  focusedId: string | null;
  focusedFullyInside: boolean;
  focusedIsLast: boolean;
  scrollTop: number;
}

interface TasksLayoutEmptyGeometry {
  stage: TasksLayoutRect | null;
  empty: TasksLayoutRect | null;
  emptyKind: string | null;
  listExists: boolean;
  modalExists: boolean;
  emptyVisible: boolean;
}

function createTasksLayoutSeedTasks(): readonly Record<string, unknown>[] {
  const baseTime = Date.parse("2026-12-20T12:00:00.000Z");
  const titles: readonly string[] = [
    TASKS_LAYOUT_LONG_TASK_TITLE,
    "Verify Task modal scroll boundaries",
    "Check keyboard focus ring",
    "Audit filter count badges",
    "Confirm modal scroll lock",
    "Review empty filter copy",
    "Inspect row hit-test coverage",
    "Validate detail tab labels",
    "Exercise timeline placeholder",
    "Check task key sorting",
    "Verify pointer wheel scroll",
    "Confirm minimum list height",
    "Inspect narrow layout stacking",
    "Validate modal scroll stability",
    "Check selected row styling",
    "Review description wrapping",
    "Confirm project focus filtering",
    "Validate stage overflow bounds",
  ];
  const descriptionParagraphs = Array.from(
    { length: 48 },
    (_, index) =>
      `Paragraph ${index + 1}: this seeded description is intentionally long so the shared Task modal panel must scroll independently from the task list while the surrounding stage geometry stays stable across pointer and keyboard interaction.`,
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

    const sheetEl = document.querySelector(".shell-content-sheet");
    const sheetRailEl =
      sheetEl === null
        ? null
        : sheetEl.querySelector(":scope > .shell-content-rail");
    let sheetRail: TasksLayoutSheetRail = { visible: false, rect: null };
    if (
      sheetEl instanceof HTMLElement &&
      sheetRailEl instanceof HTMLElement &&
      window.getComputedStyle(sheetEl).position === "absolute" &&
      isVisible(sheetEl) &&
      isVisible(sheetRailEl)
    ) {
      sheetRail = {
        visible: true,
        rect: toRect(sheetRailEl.getBoundingClientRect()),
      };
    }

    const stageEl = document.querySelector("[data-tasks-stage]");
    const stageBodyEl = document.querySelector(".shell-stage-body");
    const filtersEl = document.querySelector(".tasks-filters");
    const listEl = document.querySelector("[data-tasks-list]");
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

    let modal: TasksLayoutModalInfo | null = null;
    const modalEl = document.querySelector('[data-detail-modal="task"]');
    if (modalEl instanceof HTMLElement) {
      const modalRect = toRect(modalEl.getBoundingClientRect());
      const labelledBy = modalEl.getAttribute("aria-labelledby");
      const labelledHeading =
        labelledBy === null || labelledBy.length === 0
          ? null
          : document.getElementById(labelledBy);
      const closeEl = modalEl.querySelector("[data-detail-modal-close]");
      const panelEl = modalEl.querySelector("[data-task-panel]");
      const actionsEl = modalEl.querySelector("[data-task-actions]");
      const actionsRect =
        actionsEl instanceof HTMLElement
          ? toRect(actionsEl.getBoundingClientRect())
          : null;
      const modalClient = toClientRect(modalEl);
      modal = {
        rect: modalRect,
        role: modalEl.getAttribute("role"),
        ariaModal: modalEl.getAttribute("aria-modal"),
        ariaLabelledBy: labelledBy,
        labelledHeadingMatches:
          labelledHeading instanceof HTMLElement &&
          labelledHeading.matches("h2.tasks-detail-title"),
        detailExists: modalEl.querySelector("[data-task-detail]") !== null,
        closeVisible: isVisible(closeEl),
        panel: toPane(panelEl),
        actions: actionsRect,
        actionsVisible: isVisible(actionsEl),
        actionsInsideModal:
          actionsRect !== null &&
          actionsRect.left >= modalClient.left - 1.5 &&
          actionsRect.right <= modalClient.right + 1.5 &&
          actionsRect.top >= modalClient.top - 1.5 &&
          actionsRect.bottom <= modalClient.bottom + 1.5,
      };
    }

    // Container width is measured on .shell-stage-body, the named container
    // queried by the Tasks stage rules.
    const containerWidth =
      stageBodyEl !== null
        ? stageBodyEl.getBoundingClientRect().width
        : stageEl !== null
          ? stageEl.getBoundingClientRect().width
          : 0;
    const app = document.querySelector(".app");
    const rail = document.getElementById("shell-content-rail");
    const contentToggle = document.querySelector("[data-content-toggle]");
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
      railRole: rail?.getAttribute("role") ?? null,
      railAriaModal: rail?.getAttribute("aria-modal") ?? null,
      contentToggleVisible: isVisible(contentToggle),
      sheetRail,
      containerWidth,
      stage: stageEl === null ? null : toRect(stageEl.getBoundingClientRect()),
      filters:
        filtersEl instanceof HTMLElement
          ? toRect(filtersEl.getBoundingClientRect())
          : null,
      list: listPane,
      rows,
      modal,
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
    tasksRectsClose(first.filters, second.filters, tolerance) &&
    tasksRectsClose(first.list?.rect ?? null, second.list?.rect ?? null, tolerance)
  );
}

async function readTasksFocusSnapshot(
  page: Page,
): Promise<TasksLayoutFocusSnapshot> {
  return await page.evaluate((): TasksLayoutFocusSnapshot => {
    const active = document.activeElement;
    const list = document.querySelector("[data-tasks-list]");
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
    const stageEl = document.querySelector("[data-tasks-stage]");
    const emptyEl =
      document.querySelector('[data-tasks-list-empty="filter"]') ??
      document.querySelector('[data-tasks-list-empty="scope"]');
    return {
      stage:
        stageEl instanceof HTMLElement
          ? toRect(stageEl.getBoundingClientRect())
          : null,
      empty:
        emptyEl instanceof HTMLElement
          ? toRect(emptyEl.getBoundingClientRect())
          : null,
      emptyKind: emptyEl?.getAttribute("data-tasks-list-empty") ?? null,
      listExists: document.querySelector("[data-tasks-list]") !== null,
      modalExists:
        document.querySelector('[data-detail-modal="task"]') !== null,
      emptyVisible: visible(emptyEl),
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
        const listReady = await waitForCondition(page, async () => {
          if (!(await waitForVisible(page, "[data-tasks-list]", 5000))) {
            return null;
          }
          const current = await measureTasksLayout(page);
          return current.rows.length >= 18 &&
            current.list !== null &&
            current.filters !== null &&
            current.stage !== null
            ? current
            : null;
        }, 8000);
        checker.check(
          `${label}: task list and rows ready`,
          listReady !== null,
          JSON.stringify({ rowCount: listReady?.rows.length ?? 0 }),
        );
        if (listReady === null) {
          return;
        }
        const initial = listReady;

        if (viewport.width <= NARROW_DRAWER_MAX_WIDTH) {
          checker.check(
            `${label}: drawer open at narrow viewport`,
            initial.contentRailOpen === "open" &&
              initial.railRole === "dialog" &&
              initial.railAriaModal === "true" &&
              initial.sheetRail.visible,
            JSON.stringify({
              contentRailOpen: initial.contentRailOpen,
              railRole: initial.railRole,
              railAriaModal: initial.railAriaModal,
              sheetRail: initial.sheetRail,
              viewport,
            }),
          );
        } else {
          checker.check(
            `${label}: content rail is docked without an open sheet or dialog`,
            initial.contentRailOpen !== "open" &&
              !initial.sheetRail.visible &&
              initial.railRole !== "dialog" &&
              initial.railAriaModal !== "true" &&
              !initial.contentToggleVisible,
            JSON.stringify({
              contentRailOpen: initial.contentRailOpen,
              sheetRail: initial.sheetRail,
              railRole: initial.railRole,
              railAriaModal: initial.railAriaModal,
              contentToggleVisible: initial.contentToggleVisible,
              viewport,
            }),
          );
        }

        const listCount = await page.locator("[data-tasks-list]").count();
        const modalCountBeforeSelection = await page
          .locator('[data-detail-modal="task"]')
          .count();
        checker.check(
          `${label}: Tasks rail uses one list with no open modal`,
          listCount === 1 && modalCountBeforeSelection === 0,
          JSON.stringify({ listCount, modalCountBeforeSelection }),
        );

        const list = initial.list;
        const filters = initial.filters;
        const stage = initial.stage;
        checker.check(
          `${label}: tasks filters sit fixed above the single scrollable list`,
          filters !== null &&
            list !== null &&
            stage !== null &&
            tasksRectInside(filters, stage) &&
            tasksRectInside(list.rect, stage) &&
            list.rect.top >= filters.bottom - TASKS_LAYOUT_TOLERANCE &&
            (list.overflowY === "auto" || list.overflowY === "scroll") &&
            list.scrollHeight > list.clientHeight + 1,
          JSON.stringify({
            filters,
            list: list?.rect ?? null,
            listClient: list?.clientRect ?? null,
            listOverflowY: list?.overflowY ?? null,
            listScrollHeight: list?.scrollHeight ?? null,
            listClientHeight: list?.clientHeight ?? null,
            stage,
          }),
        );

        const containedHitRows = initial.rows.filter(
          (row) =>
            row.fullyInsideList &&
            row.centerHitIsRow &&
            row.centerHitTaskId === row.id,
        );
        checker.check(
          `${label}: visible task row sits fully inside list and hit-test reaches row button`,
          containedHitRows.length > 0,
          JSON.stringify({
            containerWidth: initial.containerWidth,
            listClientRect: list?.clientRect ?? null,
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
        if (list === null || filters === null) {
          return;
        }

        // Pointer scrolling over the single task list.
        const wheelStart = list.scrollTop;
        const viewportRowIdsBefore = new Set(
          initial.rows
            .filter((row) => row.fullyInsideList)
            .map((row) => row.id),
        );
        const wheelX = list.clientRect.left + list.clientRect.width / 2;
        const wheelY = list.clientRect.top + list.clientRect.height / 2;
        await page.mouse.move(wheelX, wheelY);
        await page.mouse.wheel(0, 600);
        const wheeled = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          return current.list !== null &&
            current.list.scrollTop > wheelStart + 1
            ? current
            : null;
        }, 3000, 50);
        checker.check(
          `${label}: pointer wheel scrolls task list`,
          wheeled !== null,
          JSON.stringify({
            wheelStart,
            listScrollTop: wheeled?.list?.scrollTop ?? null,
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
        checker.check(
          `${label}: wheel scrolling keeps filters fixed above the list`,
          wheeled !== null &&
            tasksRectsClose(wheeled.filters, filters) &&
            tasksRectsClose(wheeled.list?.rect ?? null, list.rect),
          JSON.stringify({
            filtersBefore: filters,
            filtersAfter: wheeled?.filters ?? null,
            listBefore: list.rect,
            listAfter: wheeled?.list?.rect ?? null,
          }),
        );

        // Keyboard scrolling: reset to top, focus first row, Tab until list scrolls.
        await setTasksPaneScrollTop(page, "[data-tasks-list]", 0);
        await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          return current.list !== null &&
            Math.abs(current.list.scrollTop) <= 1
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
          `${label}: keyboard-focused task row fully inside list`,
          focusResult !== null &&
            focusResult.focusedIsRow &&
            focusResult.focusedFullyInside,
          JSON.stringify({ focusResult }),
        );

        // Task modal and panel scrolling geometry.
        await setTasksPaneScrollTop(page, "[data-tasks-list]", 0);
        await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          return current.list !== null &&
            Math.abs(current.list.scrollTop) <= 1
            ? current
            : null;
        }, 2000, 30);
        const beforeSelection = await measureTasksLayout(page);
        await page
          .locator(`button[data-task-id="${TASKS_LAYOUT_LONG_TASK_ID}"]`)
          .first()
          .click();
        const detailReady = await waitForVisible(page, "[data-task-detail]", 5000);
        const modalReady = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          const modal = current.modal;
          return modal !== null &&
            modal.detailExists &&
            modal.panel !== null &&
            modal.panel.scrollHeight > modal.panel.clientHeight + 1
            ? current
            : null;
        }, 5000, 50);
        checker.check(
          `${label}: long-description task opens a scrollable Task modal`,
          detailReady && modalReady !== null,
          JSON.stringify({
            detailReady,
            modal: modalReady?.modal ?? null,
          }),
        );
        if (modalReady === null) {
          return;
        }
        const modal = modalReady.modal;
        if (modal === null) {
          return;
        }
        const sheetRail =
          modalReady.sheetRail.visible && modalReady.sheetRail.rect !== null
            ? modalReady.sheetRail.rect
            : null;
        const modalContainer: TasksLayoutRect = sheetRail ?? {
          left: 0,
          top: 0,
          right: modalReady.viewport.width,
          bottom: modalReady.viewport.height,
          width: modalReady.viewport.width,
          height: modalReady.viewport.height,
        };
        const modalContainerSource =
          sheetRail === null ? "viewport" : "sheet-rail";
        const expectedModalWidth = Math.min(modalContainer.width - 32, 768);
        const expectedModalHeight = modalContainer.height - 32;
        checker.check(
          `${label}: Task modal is a labelled fill-height dialog`,
          modal.role === "dialog" &&
            modal.ariaModal === "true" &&
            modal.labelledHeadingMatches &&
            modal.closeVisible,
          JSON.stringify({
            role: modal.role,
            ariaModal: modal.ariaModal,
            ariaLabelledBy: modal.ariaLabelledBy,
            labelledHeadingMatches: modal.labelledHeadingMatches,
            closeVisible: modal.closeVisible,
          }),
        );
        checker.check(
          `${label}: Task modal width is bounded to min(100%, 768px)`,
          Math.abs(modal.rect.width - expectedModalWidth) <= 2 &&
            modal.rect.width <= 768 + TASKS_LAYOUT_TOLERANCE &&
            tasksRectInside(modal.rect, modalContainer),
          JSON.stringify({
            modalWidth: modal.rect.width,
            expectedModalWidth,
            modalContainerSource,
            modalContainer,
            modalRect: modal.rect,
            sheetRail: modalReady.sheetRail,
            viewport,
          }),
        );
        checker.check(
          `${label}: Task modal fills viewport height inside backdrop padding`,
          Math.abs(modal.rect.height - expectedModalHeight) <= 2 &&
            tasksRectInside(modal.rect, modalContainer),
          JSON.stringify({
            modalRect: modal.rect,
            expectedModalHeight,
            modalContainerSource,
            modalContainer,
            sheetRail: modalReady.sheetRail,
            viewport: modalReady.viewport,
          }),
        );
        checker.check(
          `${label}: Task modal panel scrolls with pinned actions reachable`,
          modal.panel !== null &&
            (modal.panel.overflowY === "auto" ||
              modal.panel.overflowY === "scroll") &&
            modal.panel.scrollHeight > modal.panel.clientHeight + 1 &&
            modal.actions !== null &&
            modal.actionsVisible &&
            modal.actionsInsideModal,
          JSON.stringify({
            panel: modal.panel,
            actions: modal.actions,
            actionsVisible: modal.actionsVisible,
            actionsInsideModal: modal.actionsInsideModal,
          }),
        );
        checker.check(
          `${label}: selecting a task keeps stage, filters, and list rects stable`,
          tasksPaneGeometryStable(beforeSelection, modalReady),
          JSON.stringify({
            before: {
              stage: beforeSelection.stage,
              filters: beforeSelection.filters,
              list: beforeSelection.list?.rect ?? null,
            },
            after: {
              stage: modalReady.stage,
              filters: modalReady.filters,
              list: modalReady.list?.rect ?? null,
            },
          }),
        );
        checker.check(
          `${label}: Task modal open keeps page free of horizontal and vertical overflow`,
          modalReady.documentOverflow.scrollWidth <=
            modalReady.viewport.width + 1 &&
            modalReady.bodyOverflow.scrollWidth <=
              modalReady.viewport.width + 1 &&
            modalReady.documentOverflow.scrollHeight <=
              modalReady.viewport.height + 1 &&
            modalReady.bodyOverflow.scrollHeight <=
              modalReady.viewport.height + 1,
          JSON.stringify({
            viewport: modalReady.viewport,
            documentOverflow: modalReady.documentOverflow,
            bodyOverflow: modalReady.bodyOverflow,
          }),
        );

        const panelSelector = '[data-detail-modal="task"] [data-task-panel]';
        await setTasksPaneScrollTop(page, panelSelector, 0);
        const baseline = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          return current.modal !== null &&
            current.modal.panel !== null &&
            Math.abs(current.modal.panel.scrollTop) <= 1
            ? current
            : null;
        }, 2000, 30);
        checker.check(
          `${label}: Task modal panel resets to scroll origin`,
          baseline !== null,
          JSON.stringify({
            panelScrollTop: baseline?.modal?.panel?.scrollTop ?? null,
          }),
        );
        if (baseline === null) {
          return;
        }
        const baselineModal = baseline.modal;
        const baselinePanel = baselineModal?.panel ?? null;
        const baselineActions = baselineModal?.actions ?? null;
        if (baselineModal === null || baselinePanel === null) {
          return;
        }
        const baselineListScroll = baseline.list?.scrollTop ?? 0;
        const panelMax = Math.max(
          0,
          baselinePanel.scrollHeight - baselinePanel.clientHeight,
        );
        const panelFirstTarget = Math.min(panelMax, 60);
        await setTasksPaneScrollTop(page, panelSelector, panelFirstTarget);
        const panelScrolled = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          const panel = current.modal?.panel ?? null;
          return panel !== null &&
            Math.abs(panel.scrollTop - panelFirstTarget) <= 1
            ? current
            : null;
        }, 2000, 40);
        const panelAfterFirst =
          panelScrolled?.modal?.panel?.scrollTop ?? 0;
        checker.check(
          `${label}: Task modal panel scrolls independently`,
          panelScrolled !== null &&
            panelFirstTarget > 0 &&
            panelAfterFirst > 0,
          JSON.stringify({
            panelFirstTarget,
            panelAfterFirst,
            panelScrollHeight: baselinePanel.scrollHeight,
            panelClientHeight: baselinePanel.clientHeight,
          }),
        );
        checker.check(
          `${label}: scrolling Task modal panel leaves list scroll position unchanged`,
          panelScrolled !== null &&
            Math.abs((panelScrolled.list?.scrollTop ?? 0) - baselineListScroll) <= 1,
          JSON.stringify({
            baselineListScroll,
            listScrollAfterPanel: panelScrolled?.list?.scrollTop ?? null,
          }),
        );
        checker.check(
          `${label}: scrolling Task modal panel keeps actions pinned and reachable`,
          panelScrolled !== null &&
            panelScrolled.modal !== null &&
            panelScrolled.modal.actionsVisible &&
            panelScrolled.modal.actionsInsideModal &&
            tasksRectsClose(panelScrolled.modal.actions, baselineActions),
          JSON.stringify({
            actionsBefore: baselineActions,
            actionsAfter: panelScrolled?.modal?.actions ?? null,
            actionsVisible: panelScrolled?.modal?.actionsVisible ?? null,
            actionsInsideModal:
              panelScrolled?.modal?.actionsInsideModal ?? null,
          }),
        );

        await setTasksPaneScrollTop(page, panelSelector, panelMax);
        const panelBottom = await waitForCondition(page, async () => {
          const current = await measureTasksLayout(page);
          const panel = current.modal?.panel ?? null;
          return panel !== null &&
            Math.abs(panel.scrollTop - panelMax) <= 1
            ? current
            : null;
        }, 2000, 40);
        checker.check(
          `${label}: scrolling Task modal panel to bottom keeps actions reachable`,
          panelBottom !== null &&
            panelBottom.modal !== null &&
            panelBottom.modal.actionsVisible &&
            panelBottom.modal.actionsInsideModal &&
            tasksRectsClose(panelBottom.modal.actions, baselineActions),
          JSON.stringify({
            panelMax,
            panelScrollTop: panelBottom?.modal?.panel?.scrollTop ?? null,
            actionsBefore: baselineActions,
            actionsAfter: panelBottom?.modal?.actions ?? null,
          }),
        );
        checker.check(
          `${label}: Task modal and stage keep geometry across panel scrolling`,
          panelBottom !== null &&
            tasksRectsClose(panelBottom.modal?.rect ?? null, baselineModal.rect) &&
            tasksPaneGeometryStable(baseline, panelBottom),
          JSON.stringify({
            modalBefore: baselineModal.rect,
            modalAfter: panelBottom?.modal?.rect ?? null,
            stageBefore: baseline.stage,
            stageAfter: panelBottom?.stage ?? null,
            filtersBefore: baseline.filters,
            filtersAfter: panelBottom?.filters ?? null,
            listBefore: baseline.list?.rect ?? null,
            listAfter: panelBottom?.list?.rect ?? null,
          }),
        );

        const selectedTaskId = await page.evaluate(
          () =>
            document
              .querySelector("button[data-task-id][data-task-selected]")
              ?.getAttribute("data-task-id") ?? null,
        );
        await page
          .locator('[data-detail-modal="task"] [data-detail-modal-close]')
          .click();
        const modalClosed = await waitForCondition(page, async () =>
          (await page.locator('[data-detail-modal="task"]').count()) === 0
            ? true
            : null,
        );
        checker.check(
          `${label}: Task modal close control clears the dialog`,
          modalClosed === true,
          JSON.stringify({ modalClosed, selectedTaskId }),
        );
        const focusReturned = await waitForCondition(
          page,
          async () =>
            await page.evaluate((taskId: string) => {
              const active = document.activeElement;
              return (
                active instanceof HTMLElement &&
                active.matches(`button[data-task-id="${taskId}"]`)
              );
            }, TASKS_LAYOUT_LONG_TASK_ID),
        );
        checker.check(
          `${label}: closing Task modal returns focus to originating row`,
          selectedTaskId === TASKS_LAYOUT_LONG_TASK_ID &&
            focusReturned === true,
          JSON.stringify({ selectedTaskId, focusReturned }),
        );

        await page
          .locator(`button[data-task-id="${TASKS_LAYOUT_LONG_TASK_ID}"]`)
          .first()
          .click();
        await waitForVisible(page, '[data-detail-modal="task"]', 5000);
        await page.keyboard.press("Escape");
        const modalEscaped = await waitForCondition(page, async () =>
          (await page.locator('[data-detail-modal="task"]').count()) === 0
            ? true
            : null,
        );
        const focusReturnedOnEscape = await waitForCondition(
          page,
          async () =>
            await page.evaluate((taskId: string) => {
              const active = document.activeElement;
              return (
                active instanceof HTMLElement &&
                active.matches(`button[data-task-id="${taskId}"]`)
              );
            }, TASKS_LAYOUT_LONG_TASK_ID),
        );
        checker.check(
          `${label}: Escape closes Task modal and restores row focus`,
          modalEscaped === true && focusReturnedOnEscape === true,
          JSON.stringify({ modalEscaped, focusReturnedOnEscape }),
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
      {
        viewport,
        hubTasks,
        hubProjects: createTasksLayoutSeedProjects(),
        hubDrones: [],
      },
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
        const listVisible = await waitForVisible(
          page,
          "[data-tasks-list]",
          5000,
        );
        const fresh = await measureTasksLayout(page);
        checker.check(
          `${label}: fresh Tasks view has a single list and no selected task modal`,
          listVisible &&
            fresh.list !== null &&
            fresh.rows.length > 0 &&
            fresh.modal === null,
          JSON.stringify({
            listVisible,
            rowCount: fresh.rows.length,
            modal: fresh.modal,
          }),
        );

        const narrow = viewport.width <= NARROW_DRAWER_MAX_WIDTH;
        if (narrow) {
          checker.check(
            `${label}: content rail opens as a sheet at narrow viewport`,
            fresh.contentRailOpen === "open" &&
              fresh.railRole === "dialog" &&
              fresh.railAriaModal === "true" &&
              fresh.sheetRail.visible,
            JSON.stringify({
              contentRailOpen: fresh.contentRailOpen,
              railRole: fresh.railRole,
              railAriaModal: fresh.railAriaModal,
              sheetRail: fresh.sheetRail,
              viewport,
            }),
          );
        } else {
          checker.check(
            `${label}: content rail is docked without an open sheet or dialog`,
            fresh.contentRailOpen !== "open" &&
              !fresh.sheetRail.visible &&
              fresh.railRole !== "dialog" &&
              fresh.railAriaModal !== "true" &&
              !fresh.contentToggleVisible,
            JSON.stringify({
              contentRailOpen: fresh.contentRailOpen,
              sheetRail: fresh.sheetRail,
              railRole: fresh.railRole,
              railAriaModal: fresh.railAriaModal,
              contentToggleVisible: fresh.contentToggleVisible,
              viewport,
            }),
          );
        }

        const filterButton = page
          .locator('[data-task-filter="closed"]')
          .first();
        await filterButton.click();
        const emptyReady = await waitForCondition(page, async () => {
          const geometry = await readTasksEmptyGeometry(page);
          return geometry.emptyVisible &&
            geometry.emptyKind === "filter" &&
            geometry.empty !== null
            ? geometry
            : null;
        }, 5000, 50);
        const geometry =
          emptyReady ?? (await readTasksEmptyGeometry(page));
        const filterSnapshot = await measureTasksLayout(page);
        checker.check(
          `${label}: Closed filter shows empty list copy with no list or modal`,
          geometry.emptyVisible &&
            geometry.emptyKind === "filter" &&
            geometry.empty !== null &&
            !geometry.listExists &&
            !geometry.modalExists &&
            filterSnapshot.modal === null,
          JSON.stringify({ geometry, modal: filterSnapshot.modal }),
        );
        checker.check(
          `${label}: empty-filter copy sits inside Tasks stage`,
          geometry.empty !== null &&
            geometry.stage !== null &&
            tasksRectInside(geometry.empty, geometry.stage),
          JSON.stringify({
            empty: geometry.empty,
            stage: geometry.stage,
          }),
        );
        checker.check(
          `${label}: empty-filter state has no page overflow`,
          filterSnapshot.documentOverflow.scrollWidth <=
            filterSnapshot.viewport.width + 1 &&
            filterSnapshot.bodyOverflow.scrollWidth <=
              filterSnapshot.viewport.width + 1 &&
            filterSnapshot.documentOverflow.scrollHeight <=
              filterSnapshot.viewport.height + 1 &&
            filterSnapshot.bodyOverflow.scrollHeight <=
              filterSnapshot.viewport.height + 1,
          JSON.stringify({
            viewport: filterSnapshot.viewport,
            documentOverflow: filterSnapshot.documentOverflow,
            bodyOverflow: filterSnapshot.bodyOverflow,
          }),
        );

        const projectFocus = page.locator("[data-project-focus]").first();
        if (narrow) {
          await closeNarrowSheetIfOpen(page);
          await waitForCondition(page, async () =>
            await page.evaluate(() => {
              const app = document.querySelector(".app");
              const header = document.querySelector("header.shell-header");
              return (
                app?.getAttribute("data-content-rail") === "closed" &&
                header !== null &&
                header.closest("[inert]") === null
              );
            }),
          );
        }
        await projectFocus.selectOption(TASKS_LAYOUT_EMPTY_PROJECT_ID);
        if (narrow) {
          await page.locator("[data-content-toggle]").first().click();
          await waitForCondition(page, async () =>
            await page.evaluate(() => {
              const app = document.querySelector(".app");
              const sheet = document.querySelector(".shell-content-sheet");
              const rail = document.querySelector("#shell-content-rail");
              if (
                app?.getAttribute("data-content-rail") !== "open" ||
                !(sheet instanceof HTMLElement) ||
                !(rail instanceof HTMLElement)
              ) {
                return false;
              }
              const style = window.getComputedStyle(sheet);
              const railStyle = window.getComputedStyle(rail);
              let translateX = 0;
              if (railStyle.transform !== "none") {
                const match = railStyle.transform.match(
                  /^matrix(3d)?\((.+)\)$/,
                );
                const parts =
                  match?.[2].split(",").map((part) => Number(part)) ?? [];
                translateX = match?.[1] === "3d" ? parts[12] : parts[4];
              }
              return (
                style.visibility !== "hidden" &&
                Number(style.opacity) > 0 &&
                rail.getAttribute("role") === "dialog" &&
                railStyle.visibility !== "hidden" &&
                Number.isFinite(translateX) &&
                Math.abs(translateX) <= 1
              );
            }),
          );
          await page.waitForTimeout(30);
        }
        const scopeReady = await waitForCondition(page, async () => {
          const geometry = await readTasksEmptyGeometry(page);
          return geometry.emptyVisible &&
            geometry.emptyKind === "scope" &&
            geometry.empty !== null
            ? geometry
            : null;
        }, 5000, 50);
        const scopeGeometry =
          scopeReady ?? (await readTasksEmptyGeometry(page));
        const scopeSnapshot = await measureTasksLayout(page);
        checker.check(
          `${label}: empty project scope shows scope empty copy with no list or modal`,
          scopeGeometry.emptyVisible &&
            scopeGeometry.emptyKind === "scope" &&
            scopeGeometry.empty !== null &&
            !scopeGeometry.listExists &&
            !scopeGeometry.modalExists &&
            scopeSnapshot.modal === null,
          JSON.stringify({
            geometry: scopeGeometry,
            modal: scopeSnapshot.modal,
          }),
        );
        checker.check(
          `${label}: empty-scope copy sits inside Tasks stage`,
          scopeGeometry.empty !== null &&
            scopeGeometry.stage !== null &&
            tasksRectInside(scopeGeometry.empty, scopeGeometry.stage),
          JSON.stringify({
            empty: scopeGeometry.empty,
            stage: scopeGeometry.stage,
          }),
        );
        checker.check(
          `${label}: empty-scope state has no page overflow`,
          scopeSnapshot.documentOverflow.scrollWidth <=
            scopeSnapshot.viewport.width + 1 &&
            scopeSnapshot.bodyOverflow.scrollWidth <=
              scopeSnapshot.viewport.width + 1 &&
            scopeSnapshot.documentOverflow.scrollHeight <=
              scopeSnapshot.viewport.height + 1 &&
            scopeSnapshot.bodyOverflow.scrollHeight <=
              scopeSnapshot.viewport.height + 1,
          JSON.stringify({
            viewport: scopeSnapshot.viewport,
            documentOverflow: scopeSnapshot.documentOverflow,
            bodyOverflow: scopeSnapshot.bodyOverflow,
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
      await runSettingsDialogGeometryChecks(context, checker);
      await runNarrowSettingsDialogChecks(context, checker);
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
