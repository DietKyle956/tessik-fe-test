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

const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

const EXPLANATION_ID = "task-settle-gate-reasons";
const TWO_PANE_MIN_WIDTH = 560;
const TASK_CREATED_AT = "2026-12-16T16:50:00.000Z";
const LONG_TASK_ID = SEED_IDS.taskBlocked;
const LONG_TASK_TITLE = "Blocked deployment task with long overview";
const BLOCKER_TASK_ID = SEED_IDS.taskBuild;
const ACTIVE_DRONE_ID = SEED_IDS.droneRunning;
const SIBLING_TASK_COUNT = 16;
const GEOMETRY_TOLERANCE = 1.5;

const ACTION_BUTTON_SELECTORS = [
  "[data-task-settle-done]",
  "[data-task-settle-dropped]",
  "[data-task-steer-submit]",
  "[data-task-cancel-drone]",
] as const;

interface ViewportSize {
  width: number;
  height: number;
}

const VIEWPORTS: readonly ViewportSize[] = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
];

interface RectInfo {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface OverflowInfo {
  scrollWidth: number;
  scrollHeight: number;
  clientWidth: number;
  clientHeight: number;
}

interface PaneInfo {
  rect: RectInfo;
  clientRect: RectInfo;
  clientWidth: number;
  clientHeight: number;
  scrollTop: number;
  scrollHeight: number;
  overflowY: string;
}

interface TabInfo {
  tab: string | null;
  rect: RectInfo;
  visible: boolean;
  display: string;
  visibility: string;
}

interface TabsInfo {
  containerRect: RectInfo | null;
  containerHeight: number;
  flexWrap: string;
  tabs: TabInfo[];
}

interface BackInfo {
  exists: boolean;
  rect: RectInfo | null;
  display: string;
  visibility: string;
  tabIndex: number;
  inTabOrder: boolean;
  visible: boolean;
}

interface RowInfo {
  id: string;
  rect: RectInfo;
  fullyInsideList: boolean;
  centerHitTaskId: string | null;
  centerHitIsRow: boolean;
}

interface DetailLayoutSnapshot {
  viewport: {
    width: number;
    height: number;
    scrollX: number;
    scrollY: number;
  };
  documentOverflow: OverflowInfo;
  bodyOverflow: OverflowInfo;
  containerWidth: number;
  stage: RectInfo | null;
  listPane: PaneInfo | null;
  detailPane: PaneInfo | null;
  tabs: TabsInfo;
  back: BackInfo;
  rows: RowInfo[];
  detailOpen: boolean;
  selectHintVisible: boolean;
}

interface ActionButtonInfo {
  selector: string;
  exists: boolean;
  visible: boolean;
  rect: RectInfo | null;
  display: string;
  visibility: string;
  opacity: string;
  disabled: boolean;
  describedBy: string | null;
  insideDetailPane: boolean;
  insideViewport: boolean;
  centerHitReaches: boolean;
}

interface GateInfo {
  exists: boolean;
  visible: boolean;
  rect: RectInfo | null;
  reasonCount: number;
  insideDetailPane: boolean;
  overlapsActionButtons: boolean;
}

interface ActionsRegionInfo {
  exists: boolean;
  rect: RectInfo | null;
  position: string;
  bottom: string;
  display: string;
  visibility: string;
  opacity: string;
}

interface ActionsSnapshot {
  detailPane: PaneInfo | null;
  detailScrollTop: number;
  detailScrollHeight: number;
  detailClientHeight: number;
  actions: ActionsRegionInfo | null;
  buttons: ActionButtonInfo[];
  gate: GateInfo;
}

interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string; failureSummary: string }>;
}

interface TaskFixtureLink {
  id: string;
  kind: "blocks";
  subjectTaskId: string;
  objectTaskId: string;
}

interface TaskFixtureOverrides {
  id: string;
  projectId: string;
  key: string;
  title: string;
  description?: string;
  links?: readonly TaskFixtureLink[];
  held?: boolean;
}

function buildTaskFixture(overrides: TaskFixtureOverrides): Record<string, unknown> {
  return {
    id: overrides.id,
    projectId: overrides.projectId,
    key: overrides.key,
    title: overrides.title,
    description: overrides.description ?? "",
    status: "open",
    outcome: null,
    summary: null,
    parentId: null,
    repoId: null,
    repoName: null,
    links: overrides.links !== undefined ? [...overrides.links] : [],
    held: overrides.held ?? false,
    curvedLinked: false,
    curvedStatus: null,
    createdAt: TASK_CREATED_AT,
    updatedAt: TASK_CREATED_AT,
    settledAt: null,
  };
}

function createLongDescription(): string {
  return Array.from(
    { length: 48 },
    (_, index) =>
      `Paragraph ${index + 1}: this seeded description is intentionally long so the task overview detail pane overflows while the pinned settle and steer actions remain reachable at scroll origin.`,
  ).join("\n\n");
}

function createTaskDetailSeedTasks(): readonly Record<string, unknown>[] {
  const longDescription = createLongDescription();
  const tasks: Record<string, unknown>[] = [
    buildTaskFixture({
      id: BLOCKER_TASK_ID,
      projectId: SEED_IDS.projectCore,
      key: "CORE-7",
      title: "Ship verification gates",
      description: "Blocker task referenced by the blocked long task.",
    }),
    buildTaskFixture({
      id: LONG_TASK_ID,
      projectId: SEED_IDS.projectHarbor,
      key: "HARBOR-2",
      title: LONG_TASK_TITLE,
      description: longDescription,
      held: true,
      links: [
        {
          id: `blocks:${BLOCKER_TASK_ID}:${LONG_TASK_ID}`,
          kind: "blocks",
          subjectTaskId: BLOCKER_TASK_ID,
          objectTaskId: LONG_TASK_ID,
        },
      ],
    }),
  ];

  for (let index = 0; index < SIBLING_TASK_COUNT; index += 1) {
    const ordinal = index + 3;
    tasks.push(
      buildTaskFixture({
        id: `0190d8f0-0000-7000-8000-2100000000${String(index).padStart(2, "0")}`,
        projectId:
          index % 2 === 0 ? SEED_IDS.projectHarbor : SEED_IDS.projectCore,
        key: `HARBOR-${ordinal}`,
        title: `Blocked sibling task ${index + 1}`,
        description: `Sibling task ${index + 1} keeps the blocked task list scrollable.`,
        held: true,
      }),
    );
  }

  return tasks;
}

function createActiveDrone(): Record<string, unknown> {
  return {
    id: ACTIVE_DRONE_ID,
    taskId: LONG_TASK_ID,
    status: "running",
    modelRole: "builder",
    report: null,
    evidence: null,
    createdAt: TASK_CREATED_AT,
    updatedAt: TASK_CREATED_AT,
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

async function closeNarrowSheetIfOpen(page: Page): Promise<void> {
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

async function navigateToTasks(page: Page): Promise<boolean> {
  await closeNarrowSheetIfOpen(page);
  const destination = page
    .locator('button[data-shell-destination="tasks"]')
    .first();
  if ((await destination.count()) === 0) {
    return false;
  }
  await destination.click();
  const sectionReady = await waitForVisible(
    page,
    'section[data-shell-destination="tasks"]',
    10000,
  );
  if (!sectionReady) {
    return false;
  }
  const stageReady = await waitForVisible(page, "[data-tasks-stage]", 10000);
  if (!stageReady) {
    return false;
  }
  const loadingGone = await waitForAbsent(page, "[data-tasks-loading]", 8000);
  if (!loadingGone) {
    return false;
  }
  await page.waitForTimeout(60);
  return true;
}

async function openBlockedDetail(page: Page): Promise<{
  filterPressed: boolean;
  rowVisible: boolean;
  rowSelected: boolean;
  detailOpen: boolean;
}> {
  const filter = page.locator('[data-task-filter="blocked"]').first();
  const filterExists = (await filter.count()) > 0;
  if (filterExists) {
    await filter.click();
  }
  const filterPressed =
    filterExists &&
    (await waitForCondition(page, async () => {
      const current = page.locator('[data-task-filter="blocked"]').first();
      if ((await current.count()) === 0) {
        return false;
      }
      return (await current.getAttribute("aria-pressed")) === "true";
    })) === true;

  const rowSelector = `button[data-task-id="${LONG_TASK_ID}"]`;
  const rowVisible = await waitForVisible(page, rowSelector, 10000);
  if (rowVisible) {
    await page.locator(rowSelector).first().click();
  }
  const rowSelected =
    (await waitForCondition(page, async () => {
      const row = page.locator(rowSelector).first();
      if ((await row.count()) === 0) {
        return false;
      }
      return (await row.getAttribute("data-task-selected")) !== null;
    })) === true;

  const detailOpen =
    (await waitForCondition(page, async () => {
      const detail = page.locator("[data-task-detail]").first();
      if ((await detail.count()) === 0 || !(await detail.isVisible())) {
        return false;
      }
      const actions = page.locator("[data-task-actions]").first();
      if ((await actions.count()) === 0 || !(await actions.isVisible())) {
        return false;
      }
      return (await detail.innerText()).includes(LONG_TASK_TITLE);
    }, 10000)) === true;

  return { filterPressed, rowVisible, rowSelected, detailOpen };
}

async function measureLayout(page: Page): Promise<DetailLayoutSnapshot> {
  return await page.evaluate((): DetailLayoutSnapshot => {
    const toRect = (rect: DOMRect): RectInfo => ({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
    const toPane = (el: Element | null): PaneInfo | null => {
      if (!(el instanceof HTMLElement)) {
        return null;
      }
      const bounds = el.getBoundingClientRect();
      const left = bounds.left + el.clientLeft;
      const top = bounds.top + el.clientTop;
      return {
        rect: toRect(bounds),
        clientRect: {
          left,
          top,
          right: left + el.clientWidth,
          bottom: top + el.clientHeight,
          width: el.clientWidth,
          height: el.clientHeight,
        },
        clientWidth: el.clientWidth,
        clientHeight: el.clientHeight,
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        overflowY: window.getComputedStyle(el).overflowY,
      };
    };

    const stageEl = document.querySelector("[data-tasks-stage]");
    const stageBodyEl = document.querySelector(".shell-stage-body");
    const listEl = document.querySelector("[data-tasks-list-pane]");
    const detailEl = document.querySelector("[data-tasks-detail-pane]");
    const listPane = toPane(listEl);
    const detailPane = toPane(detailEl);
    const listClient = listPane?.clientRect ?? null;
    const detailClient = detailPane?.clientRect ?? null;

    const rowEls =
      listEl === null
        ? []
        : Array.from(listEl.querySelectorAll("button[data-task-id]"));
    const rows: RowInfo[] = rowEls.map((rowEl) => {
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

    const tabsEl = document.querySelector(".tasks-tabs");
    const tabEls =
      tabsEl === null
        ? []
        : Array.from(tabsEl.querySelectorAll("[data-task-tab]"));
    const tabs: TabInfo[] = tabEls.map((tabEl) => {
      const bounds = tabEl.getBoundingClientRect();
      const style = window.getComputedStyle(tabEl);
      const rect = toRect(bounds);
      return {
        tab: tabEl.getAttribute("data-task-tab"),
        rect,
        visible:
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          rect.width > 0 &&
          rect.height > 0,
        display: style.display,
        visibility: style.visibility,
      };
    });
    const tabsInfo: TabsInfo = {
      containerRect:
        tabsEl === null ? null : toRect(tabsEl.getBoundingClientRect()),
      containerHeight:
        tabsEl === null ? 0 : tabsEl.getBoundingClientRect().height,
      flexWrap:
        tabsEl === null ? "" : window.getComputedStyle(tabsEl).flexWrap,
      tabs,
    };

    const backEl = document.querySelector("[data-task-back]");
    let back: BackInfo = {
      exists: false,
      rect: null,
      display: "",
      visibility: "",
      tabIndex: -1,
      inTabOrder: false,
      visible: false,
    };
    if (backEl instanceof HTMLElement) {
      const bounds = backEl.getBoundingClientRect();
      const style = window.getComputedStyle(backEl);
      const rect = toRect(bounds);
      const visible =
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        rect.width > 0 &&
        rect.height > 0;
      back = {
        exists: true,
        rect,
        display: style.display,
        visibility: style.visibility,
        tabIndex: backEl.tabIndex,
        inTabOrder: visible && backEl.tabIndex >= 0,
        visible,
      };
    }

    const detailRoot = document.querySelector("[data-task-detail]");
    let detailOpen = false;
    if (detailRoot instanceof HTMLElement) {
      const bounds = detailRoot.getBoundingClientRect();
      const style = window.getComputedStyle(detailRoot);
      detailOpen =
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        bounds.width > 0 &&
        bounds.height > 0;
    }
    const hintEl = document.querySelector("[data-task-select-hint]");
    let selectHintVisible = false;
    if (hintEl instanceof HTMLElement) {
      const bounds = hintEl.getBoundingClientRect();
      const style = window.getComputedStyle(hintEl);
      selectHintVisible =
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        bounds.width > 0 &&
        bounds.height > 0;
    }

    const containerWidth =
      stageBodyEl !== null
        ? stageBodyEl.getBoundingClientRect().width
        : stageEl !== null
          ? stageEl.getBoundingClientRect().width
          : 0;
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
      containerWidth,
      stage: stageEl === null ? null : toRect(stageEl.getBoundingClientRect()),
      listPane,
      detailPane,
      tabs: tabsInfo,
      back,
      rows,
      detailOpen,
      selectHintVisible,
    };
  });
}

async function measureActions(
  page: Page,
  buttonSelectors: readonly string[],
  gateId: string,
): Promise<ActionsSnapshot> {
  return await page.evaluate(
    (arg: {
      selectors: string[];
      explanationId: string;
    }): ActionsSnapshot => {
      const { selectors, explanationId } = arg;
      const toRect = (rect: DOMRect): RectInfo => ({
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      });
      const toPane = (el: Element | null): PaneInfo | null => {
        if (!(el instanceof HTMLElement)) {
          return null;
        }
        const bounds = el.getBoundingClientRect();
        const left = bounds.left + el.clientLeft;
        const top = bounds.top + el.clientTop;
        return {
          rect: toRect(bounds),
          clientRect: {
            left,
            top,
            right: left + el.clientWidth,
            bottom: top + el.clientHeight,
            width: el.clientWidth,
            height: el.clientHeight,
          },
          clientWidth: el.clientWidth,
          clientHeight: el.clientHeight,
          scrollTop: el.scrollTop,
          scrollHeight: el.scrollHeight,
          overflowY: window.getComputedStyle(el).overflowY,
        };
      };
      const rectInside = (inner: RectInfo, outer: RectInfo): boolean =>
        inner.left >= outer.left - 1.5 &&
        inner.right <= outer.right + 1.5 &&
        inner.top >= outer.top - 1.5 &&
        inner.bottom <= outer.bottom + 1.5;
      const rectsOverlap = (first: RectInfo, second: RectInfo): boolean =>
        first.left < second.right &&
        second.left < first.right &&
        first.top < second.bottom &&
        second.top < first.bottom;

      const detailPane = toPane(
        document.querySelector("[data-tasks-detail-pane]"),
      );
      const detailClient = detailPane?.clientRect ?? null;

      const actionsEl = document.querySelector("[data-task-actions]");
      let actions: ActionsRegionInfo | null = null;
      if (actionsEl instanceof HTMLElement) {
        const bounds = actionsEl.getBoundingClientRect();
        const style = window.getComputedStyle(actionsEl);
        actions = {
          exists: true,
          rect: toRect(bounds),
          position: style.position,
          bottom: style.bottom,
          display: style.display,
          visibility: style.visibility,
          opacity: style.opacity,
        };
      }

      const buttons: ActionButtonInfo[] = selectors.map((selector) => {
        const el = document.querySelector<HTMLElement>(selector);
        if (el === null) {
          return {
            selector,
            exists: false,
            visible: false,
            rect: null,
            display: "",
            visibility: "",
            opacity: "",
            disabled: false,
            describedBy: null,
            insideDetailPane: false,
            insideViewport: false,
            centerHitReaches: false,
          };
        }
        const bounds = el.getBoundingClientRect();
        const rect = toRect(bounds);
        const style = window.getComputedStyle(el);
        const opacity = Number.parseFloat(style.opacity || "1");
        const visible =
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          opacity > 0 &&
          rect.width > 0 &&
          rect.height > 0;
        const insideDetailPane =
          detailClient !== null && rectInside(rect, detailClient);
        const insideViewport =
          rect.left >= -1.5 &&
          rect.top >= -1.5 &&
          rect.right <= window.innerWidth + 1.5 &&
          rect.bottom <= window.innerHeight + 1.5;
        let centerHitReaches = false;
        if (rect.width > 0 && rect.height > 0) {
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          centerHitReaches =
            hit instanceof Element && (hit === el || el.contains(hit));
        }
        const disabled =
          el instanceof HTMLButtonElement ? el.disabled : false;
        return {
          selector,
          exists: true,
          visible,
          rect,
          display: style.display,
          visibility: style.visibility,
          opacity: style.opacity,
          disabled,
          describedBy: el.getAttribute("aria-describedby"),
          insideDetailPane,
          insideViewport,
          centerHitReaches,
        };
      });

      const gateEl = document.getElementById(explanationId);
      let gate: GateInfo = {
        exists: false,
        visible: false,
        rect: null,
        reasonCount: 0,
        insideDetailPane: false,
        overlapsActionButtons: false,
      };
      if (gateEl !== null) {
        const bounds = gateEl.getBoundingClientRect();
        const rect = toRect(bounds);
        const style = window.getComputedStyle(gateEl);
        const reasonCount = gateEl.querySelectorAll(
          "[data-task-settle-reason]",
        ).length;
        const visible =
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          rect.width > 0 &&
          rect.height > 0;
        const insideDetailPane =
          detailClient !== null && rectInside(rect, detailClient);
        const overlapsActionButtons = buttons.some(
          (button) =>
            button.rect !== null && rectsOverlap(rect, button.rect),
        );
        gate = {
          exists: true,
          visible,
          rect,
          reasonCount,
          insideDetailPane,
          overlapsActionButtons,
        };
      }

      return {
        detailPane,
        detailScrollTop: detailPane?.scrollTop ?? 0,
        detailScrollHeight: detailPane?.scrollHeight ?? 0,
        detailClientHeight: detailPane?.clientHeight ?? 0,
        actions,
        buttons,
        gate,
      };
    },
    { selectors: [...buttonSelectors], explanationId: gateId },
  );
}

function rectsIntersect(first: RectInfo, second: RectInfo): boolean {
  return (
    first.left < second.right &&
    second.left < first.right &&
    first.top < second.bottom &&
    second.top < first.bottom
  );
}

function rectInside(
  inner: RectInfo,
  outer: RectInfo,
  tolerance = GEOMETRY_TOLERANCE,
): boolean {
  return (
    inner.left >= outer.left - tolerance &&
    inner.right <= outer.right + tolerance &&
    inner.top >= outer.top - tolerance &&
    inner.bottom <= outer.bottom + tolerance
  );
}

function findActionButton(
  snapshot: ActionsSnapshot,
  selector: string,
): ActionButtonInfo | undefined {
  return snapshot.buttons.find((button) => button.selector === selector);
}

function referencesExplanation(describedBy: string | null): boolean {
  if (describedBy === null) {
    return false;
  }
  return describedBy
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .includes(EXPLANATION_ID);
}

function checkLayoutGeometry(
  checker: Checker,
  label: string,
  viewport: ViewportSize,
  snapshot: DetailLayoutSnapshot,
): boolean {
  const twoPane = snapshot.containerWidth >= TWO_PANE_MIN_WIDTH;
  const expectedTwoPane = viewport.width >= 1280;
  checker.check(
    `${label}: container width selects expected layout branch`,
    twoPane === expectedTwoPane,
    JSON.stringify({
      containerWidth: snapshot.containerWidth,
      twoPane,
      expectedTwoPane,
      viewport,
    }),
  );

  checker.check(
    `${label}: no document horizontal overflow`,
    snapshot.documentOverflow.scrollWidth <= snapshot.viewport.width + 1 &&
      snapshot.bodyOverflow.scrollWidth <= snapshot.viewport.width + 1,
    JSON.stringify({
      viewport: snapshot.viewport,
      documentOverflow: snapshot.documentOverflow,
      bodyOverflow: snapshot.bodyOverflow,
    }),
  );
  checker.check(
    `${label}: no document vertical overflow`,
    snapshot.documentOverflow.scrollHeight <= snapshot.viewport.height + 1 &&
      snapshot.bodyOverflow.scrollHeight <= snapshot.viewport.height + 1,
    JSON.stringify({
      viewport: snapshot.viewport,
      documentOverflow: snapshot.documentOverflow,
      bodyOverflow: snapshot.bodyOverflow,
    }),
  );

  const listRect = snapshot.listPane?.rect ?? null;
  const detailRect = snapshot.detailPane?.rect ?? null;
  checker.check(
    `${label}: list and detail panes do not intersect`,
    listRect !== null &&
      detailRect !== null &&
      !rectsIntersect(listRect, detailRect),
    JSON.stringify({ listRect, detailRect }),
  );
  checker.check(
    `${label}: detail pane sits inside tasks stage`,
    snapshot.stage !== null &&
      detailRect !== null &&
      rectInside(detailRect, snapshot.stage),
    JSON.stringify({ stage: snapshot.stage, detailRect }),
  );

  const hitRows = snapshot.rows.filter(
    (row) =>
      row.fullyInsideList &&
      row.centerHitIsRow &&
      row.centerHitTaskId === row.id,
  );
  checker.check(
    `${label}: task list row fully inside list pane and center hit-test reaches row button`,
    hitRows.length > 0,
    JSON.stringify({ rows: snapshot.rows.slice(0, 4) }),
  );
  checker.check(
    `${label}: task list scrolls with seeded sibling tasks`,
    snapshot.rows.length >= 9 &&
      snapshot.listPane !== null &&
      snapshot.listPane.scrollHeight > snapshot.listPane.clientHeight + 1,
    JSON.stringify({
      rowCount: snapshot.rows.length,
      listScrollHeight: snapshot.listPane?.scrollHeight ?? null,
      listClientHeight: snapshot.listPane?.clientHeight ?? null,
    }),
  );

  const tabs = snapshot.tabs.tabs;
  checker.check(
    `${label}: four detail tabs are visible`,
    tabs.length === 4 && tabs.every((tab) => tab.visible),
    JSON.stringify({ tabs }),
  );
  if (tabs.length === 4) {
    const tops = tabs.map((tab) => tab.rect.top);
    const bottoms = tabs.map((tab) => tab.rect.bottom);
    const maxTopDelta = Math.max(...tops) - Math.min(...tops);
    const maxBottomDelta = Math.max(...bottoms) - Math.min(...bottoms);
    const tabHeight = Math.max(...tabs.map((tab) => tab.rect.height));
    checker.check(
      `${label}: detail tabs stay on a single line`,
      maxTopDelta <= 2 && maxBottomDelta <= 2,
      JSON.stringify({ tops, bottoms, maxTopDelta, maxBottomDelta }),
    );
    const detailClient = snapshot.detailPane?.clientRect ?? null;
    const containerRect = snapshot.tabs.containerRect;
    checker.check(
      `${label}: detail tabs fit horizontally inside detail pane`,
      detailClient !== null &&
        containerRect !== null &&
        containerRect.left >= detailClient.left - GEOMETRY_TOLERANCE &&
        containerRect.right <= detailClient.right + GEOMETRY_TOLERANCE &&
        tabs.every(
          (tab) =>
            tab.rect.left >= detailClient.left - GEOMETRY_TOLERANCE &&
            tab.rect.right <= detailClient.right + GEOMETRY_TOLERANCE,
        ),
      JSON.stringify({
        containerRect,
        detailClient,
        tabRects: tabs.map((tab) => tab.rect),
      }),
    );
    checker.check(
      `${label}: detail tabs container height matches one tab row`,
      snapshot.tabs.flexWrap === "nowrap" &&
        snapshot.tabs.containerHeight <= tabHeight + 4,
      JSON.stringify({
        containerHeight: snapshot.tabs.containerHeight,
        tabHeight,
        flexWrap: snapshot.tabs.flexWrap,
      }),
    );
  }

  if (twoPane) {
    const detailPane = snapshot.detailPane;
    checker.check(
      `${label}: two-pane detail pane has readable width`,
      detailPane !== null && detailPane.clientWidth >= 320,
      JSON.stringify({
        containerWidth: snapshot.containerWidth,
        stage: snapshot.stage,
        listRect: snapshot.listPane?.rect ?? null,
        detailRect: detailPane?.rect ?? null,
        detailClientWidth: detailPane?.clientWidth ?? null,
      }),
    );
    if (viewport.width === 1280) {
      checker.check(
        `${label}: detail content width exceeds previous 291px visible width`,
        detailPane !== null &&
          detailPane.clientWidth >= 320 &&
          detailPane.clientWidth > 291,
        JSON.stringify({
          detailClientWidth: detailPane?.clientWidth ?? null,
          detailRect: detailPane?.rect ?? null,
          previousVisibleWidth: 291,
          containerWidth: snapshot.containerWidth,
        }),
      );
    }
  }

  return twoPane;
}

async function resetDetailScrollTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    const pane = document.querySelector("[data-tasks-detail-pane]");
    if (pane instanceof HTMLElement) {
      pane.scrollTop = 0;
    }
  });
  await waitForCondition(page, async () => {
    return await page.evaluate(() => {
      const pane = document.querySelector("[data-tasks-detail-pane]");
      return pane instanceof HTMLElement && Math.abs(pane.scrollTop) <= 1;
    });
  }, 2000);
}

function checkGateAssociation(
  checker: Checker,
  label: string,
  snapshot: ActionsSnapshot,
  requireInsideDetailPane: boolean,
): void {
  const done = findActionButton(snapshot, "[data-task-settle-done]");
  const dropped = findActionButton(snapshot, "[data-task-settle-dropped]");
  checker.check(
    `${label}: settle done disabled while gated`,
    done !== undefined && done.exists && done.disabled,
    JSON.stringify(done ?? null),
  );
  checker.check(
    `${label}: settle dropped disabled while gated`,
    dropped !== undefined && dropped.exists && dropped.disabled,
    JSON.stringify(dropped ?? null),
  );
  checker.check(
    `${label}: settle done aria-describedby references gate`,
    referencesExplanation(done?.describedBy ?? null),
    JSON.stringify({ describedBy: done?.describedBy ?? null }),
  );
  checker.check(
    `${label}: settle dropped aria-describedby references gate`,
    referencesExplanation(dropped?.describedBy ?? null),
    JSON.stringify({ describedBy: dropped?.describedBy ?? null }),
  );
  checker.check(
    `${label}: settle gate visible with at least two reasons`,
    snapshot.gate.exists &&
      snapshot.gate.visible &&
      snapshot.gate.reasonCount >= 2,
    JSON.stringify(snapshot.gate),
  );
  checker.check(
    `${label}: settle gate does not overlap action buttons`,
    snapshot.gate.exists && !snapshot.gate.overlapsActionButtons,
    JSON.stringify({
      gate: snapshot.gate,
      buttons: snapshot.buttons.map((button) => ({
        selector: button.selector,
        rect: button.rect,
      })),
    }),
  );
  if (requireInsideDetailPane) {
    checker.check(
      `${label}: settle gate sits within sticky detail pane region`,
      snapshot.gate.exists && snapshot.gate.insideDetailPane,
      JSON.stringify(snapshot.gate),
    );
  }
}

function checkStickyActions(
  checker: Checker,
  label: string,
  snapshot: ActionsSnapshot,
): void {
  const actions = snapshot.actions;
  checker.check(
    `${label}: actions region is sticky in two-pane mode`,
    actions !== null &&
      actions.exists &&
      actions.position === "sticky" &&
      Number.parseFloat(actions.bottom) <= 1,
    JSON.stringify(actions),
  );
  const detailBottom = snapshot.detailPane?.clientRect.bottom ?? null;
  const actionsBottom = actions?.rect?.bottom ?? null;
  checker.check(
    `${label}: detail overview overflows at scrollTop 0`,
    snapshot.detailScrollHeight > snapshot.detailClientHeight + 1 &&
      Math.abs(snapshot.detailScrollTop) <= 1,
    JSON.stringify({
      detailScrollTop: snapshot.detailScrollTop,
      detailScrollHeight: snapshot.detailScrollHeight,
      detailClientHeight: snapshot.detailClientHeight,
    }),
  );
  checker.check(
    `${label}: actions region stays pinned to detail bottom without scrolling`,
    Math.abs(snapshot.detailScrollTop) <= 1 &&
      detailBottom !== null &&
      actionsBottom !== null &&
      Math.abs(actionsBottom - detailBottom) <= 2,
    JSON.stringify({
      detailScrollTop: snapshot.detailScrollTop,
      detailBottom,
      actionsBottom,
      actionsRect: actions?.rect ?? null,
    }),
  );
  for (const button of snapshot.buttons) {
    checker.check(
      `${label}: ${button.selector} reachable at detail scrollTop 0`,
      button.exists &&
        button.visible &&
        button.insideDetailPane &&
        button.insideViewport &&
        button.centerHitReaches,
      JSON.stringify(button),
    );
  }
}

async function checkCancelDroneKeyboard(
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  const steer = page.locator("[data-task-steer-submit]").first();
  if ((await steer.count()) === 0) {
    checker.fail(
      `${label}: steer submit focusable`,
      "missing [data-task-steer-submit]",
    );
  } else {
    await steer.focus();
    const steerFocused = await page.evaluate(() => {
      const active = document.activeElement;
      const target = document.querySelector("[data-task-steer-submit]");
      return active !== null && target !== null && active === target;
    });
    checker.check(
      `${label}: steer submit receives keyboard focus`,
      steerFocused,
      JSON.stringify({ steerFocused }),
    );
  }

  const cancel = page.locator("[data-task-cancel-drone]").first();
  if ((await cancel.count()) === 0) {
    checker.fail(
      `${label}: cancel drone focusable`,
      "missing [data-task-cancel-drone]",
    );
    return;
  }
  await cancel.focus();
  const cancelFocused = await page.evaluate(() => {
    const active = document.activeElement;
    const target = document.querySelector("[data-task-cancel-drone]");
    return active !== null && target !== null && active === target;
  });
  checker.check(
    `${label}: cancel drone receives keyboard focus`,
    cancelFocused,
    JSON.stringify({ cancelFocused }),
  );

  await page.keyboard.press("Enter");
  const dialogTitle = await waitForCondition(page, async () => {
    const dialog = page.locator('[role="dialog"][aria-modal="true"]').first();
    if ((await dialog.count()) === 0 || !(await dialog.isVisible())) {
      return null;
    }
    const titleLocator = dialog.locator(".tasks-dialog-title").first();
    const title =
      (await titleLocator.count()) > 0
        ? (await titleLocator.innerText()).trim()
        : "";
    const focusInside = await page.evaluate(() => {
      const activeDialog = document.querySelector(
        '[role="dialog"][aria-modal="true"]',
      );
      if (activeDialog === null) {
        return false;
      }
      const active = document.activeElement;
      return active !== null && activeDialog.contains(active);
    });
    return title.length > 0 && focusInside ? title : null;
  }, 5000);
  checker.check(
    `${label}: Enter on cancel drone opens modality dialog with title and focus inside`,
    dialogTitle !== null,
    JSON.stringify({ dialogTitle }),
  );

  if (dialogTitle === null) {
    const dialogCount = await page
      .locator('[role="dialog"][aria-modal="true"]')
      .count();
    if (dialogCount > 0) {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(100);
    }
    return;
  }

  await page.keyboard.press("Escape");
  const restored = await waitForCondition(page, async () => {
    const dialogs = await page
      .locator('[role="dialog"][aria-modal="true"]')
      .count();
    if (dialogs > 0) {
      return false;
    }
    return await page.evaluate(() => {
      const active = document.activeElement;
      const trigger = document.querySelector("[data-task-cancel-drone]");
      return active !== null && trigger !== null && active === trigger;
    });
  }, 5000);
  const evidence = {
    dialogCount: await page
      .locator('[role="dialog"][aria-modal="true"]')
      .count(),
    active: await page.evaluate(() => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) {
        return null;
      }
      return {
        tag: active.tagName,
        isCancelDrone: active.hasAttribute("data-task-cancel-drone"),
      };
    }),
  };
  checker.check(
    `${label}: Escape closes dialog and restores focus to cancel drone trigger`,
    restored === true,
    JSON.stringify(evidence),
  );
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
  if (violations.length === 0) {
    checker.check(`axe ${label}: no violations`, true);
    context.log(`task-detail-layout axe ${label}: clean`);
    return;
  }
  const detail = violations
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
    `task-detail-layout axe ${label}: ${violations.length} failing violation(s): ${detail}`,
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
      `task-detail-layout ${label}: tolerated ${tolerated} sandbox noise error(s)`,
    );
  }
  checker.check(
    `${label}: zero page errors`,
    pageErrors.length === 0,
    pageErrors.slice(0, 5).join(" | "),
  );
  checker.check(
    `${label}: zero console errors`,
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

async function runViewportChecks(
  context: BrowserSuiteContext,
  checker: Checker,
  viewport: ViewportSize,
): Promise<void> {
  const label = `task-detail-layout ${viewport.width}x${viewport.height}`;
  const hubTasks = createTaskDetailSeedTasks();
  const hubDrones = [createActiveDrone()];

  await withApp(
    context,
    checker,
    label,
    { viewport, hubTasks, hubDrones },
    async ({ page }) => {
      const navigated = await navigateToTasks(page);
      checker.check(
        `${label}: Tasks stage opens`,
        navigated,
        JSON.stringify({ viewport }),
      );
      if (!navigated) {
        return;
      }

      const selection = await openBlockedDetail(page);
      checker.check(
        `${label}: blocked filter active`,
        selection.filterPressed,
        "blocked filter aria-pressed never became true",
      );
      checker.check(
        `${label}: long blocked task row visible`,
        selection.rowVisible,
        `row button[data-task-id="${LONG_TASK_ID}"] missing or hidden`,
      );
      checker.check(
        `${label}: long blocked task row selected`,
        selection.rowSelected,
        "task row never gained data-task-selected",
      );
      checker.check(
        `${label}: long blocked task detail visible with actions`,
        selection.detailOpen,
        JSON.stringify(selection),
      );
      if (!selection.detailOpen) {
        return;
      }

      const layout = await measureLayout(page);
      checker.check(
        `${label}: task detail is open for layout checks`,
        layout.detailOpen,
        JSON.stringify({ detailOpen: layout.detailOpen }),
      );

      const twoPane = checkLayoutGeometry(
        checker,
        label,
        viewport,
        layout,
      );

      if (twoPane) {
        checker.check(
          `${label}: back to tasks hidden in two-pane mode`,
          layout.back.exists &&
            !layout.back.visible &&
            !layout.back.inTabOrder &&
            (layout.back.display === "none" ||
              layout.back.rect === null ||
              layout.back.rect.width === 0 ||
              layout.back.rect.height === 0),
          JSON.stringify(layout.back),
        );
      } else {
        checker.check(
          `${label}: back to tasks visible in stacked mode`,
          layout.back.exists &&
            layout.back.visible &&
            layout.back.inTabOrder,
          JSON.stringify(layout.back),
        );
        const backHit = await page.evaluate(() => {
          const back = document.querySelector("[data-task-back]");
          if (!(back instanceof HTMLElement)) {
            return false;
          }
          const bounds = back.getBoundingClientRect();
          const hit = document.elementFromPoint(
            bounds.left + bounds.width / 2,
            bounds.top + bounds.height / 2,
          );
          return hit instanceof Element && (hit === back || back.contains(hit));
        });
        checker.check(
          `${label}: back to tasks is hit-testable in stacked mode`,
          backHit,
          JSON.stringify({ backHit }),
        );

        await page.locator("[data-task-back]").first().click();
        const cleared =
          (await waitForCondition(page, async () => {
            const hintVisible = await isVisible(
              page,
              "[data-task-select-hint]",
            );
            if (!hintVisible) {
              return false;
            }
            return (await page.locator("[data-task-detail]").count()) === 0;
          })) === true;
        checker.check(
          `${label}: back clears detail and shows select hint in stacked mode`,
          cleared,
          JSON.stringify({
            hintVisible: await isVisible(page, "[data-task-select-hint]"),
            detailCount: await page.locator("[data-task-detail]").count(),
          }),
        );

        const rowSelector = `button[data-task-id="${LONG_TASK_ID}"]`;
        const rowVisible = await waitForVisible(page, rowSelector, 5000);
        if (rowVisible) {
          await page.locator(rowSelector).first().click();
        }
        const reopened =
          (await waitForCondition(page, async () => {
            const detailVisible = await isVisible(page, "[data-task-detail]");
            const actionsVisible = await isVisible(
              page,
              "[data-task-actions]",
            );
            return detailVisible && actionsVisible;
          }, 8000)) === true;
        checker.check(
          `${label}: long task detail reopens after stacked back`,
          rowVisible && reopened,
          JSON.stringify({ rowVisible, reopened }),
        );
        if (!rowVisible || !reopened) {
          return;
        }
      }

      if (twoPane) {
        await resetDetailScrollTop(page);
      }
      const readiness = await waitForCondition(page, async () => {
        const current = await measureActions(
          page,
          ACTION_BUTTON_SELECTORS,
          EXPLANATION_ID,
        );
        const done = findActionButton(current, "[data-task-settle-done]");
        const dropped = findActionButton(
          current,
          "[data-task-settle-dropped]",
        );
        if (
          done === undefined ||
          dropped === undefined ||
          !done.exists ||
          !dropped.exists ||
          !done.disabled ||
          !dropped.disabled
        ) {
          return null;
        }
        if (!current.gate.exists || current.gate.reasonCount < 2) {
          return null;
        }
        if (
          twoPane &&
          (Math.abs(current.detailScrollTop) > 1 ||
            current.detailScrollHeight <= current.detailClientHeight + 1)
        ) {
          return null;
        }
        return current;
      }, 8000);
      checker.check(
        `${label}: settle actions and gate reasons ready`,
        readiness !== null,
        JSON.stringify({
          detailScrollTop: readiness?.detailScrollTop ?? null,
          detailScrollHeight: readiness?.detailScrollHeight ?? null,
          detailClientHeight: readiness?.detailClientHeight ?? null,
          gate: readiness?.gate ?? null,
        }),
      );
      const actions =
        readiness ??
        (await measureActions(page, ACTION_BUTTON_SELECTORS, EXPLANATION_ID));

      checkGateAssociation(checker, label, actions, twoPane);

      if (twoPane) {
        checkStickyActions(checker, label, actions);
        await checkCancelDroneKeyboard(page, checker, label);
      }

      if (viewport.width === 1024 || viewport.width === 1280) {
        const axeReady = await installAxe(context, page, checker);
        if (axeReady) {
          await runAxeScan(
            context,
            page,
            checker,
            `${viewport.width}x${viewport.height}`,
          );
        }
      }
    },
  );
}

export const taskDetailLayoutSuite: BrowserSuite = {
  name: "task-detail-layout",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("task-detail-layout");
    for (const viewport of VIEWPORTS) {
      await runViewportChecks(context, checker, viewport);
    }
    return checker.report;
  },
};
