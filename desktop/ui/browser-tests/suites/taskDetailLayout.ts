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
const TASK_CREATED_AT = "2026-12-16T16:50:00.000Z";
const LONG_TASK_ID = SEED_IDS.taskBlocked;
const LONG_TASK_TITLE = "Blocked deployment task with long overview";
const BLOCKER_TASK_ID = SEED_IDS.taskBuild;
const BLOCKER_TASK_TITLE = "Ship verification gates";
const DRONE_TASK_ID = "0190d8f0-0000-7000-8000-000000000041";
const DRONE_TASK_TITLE = "Task with active Drone";
const ACTIVE_DRONE_ID = SEED_IDS.droneRunning;
const SIBLING_TASK_COUNT = 16;
const GEOMETRY_TOLERANCE = 1.5;

const TASK_MODAL = '[data-detail-modal="task"]';
const CARD_MODAL = '[data-detail-modal="card"]';
const CLOSE_SELECTOR = "[data-detail-modal-close]";
const RAIL_STATUS_LABELS: readonly string[] = [
  "Ready",
  "Blocked",
  "Active",
  "Closed",
];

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
  { width: 820, height: 768 },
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

interface RailRowInfo {
  id: string;
  key: string | null;
  rect: RectInfo;
  title: string;
  statusText: string;
  statusKind: string | null;
  statusChipCount: number;
  typeChipCount: number;
  metaChildCount: number;
  filterState: string | null;
  taskStatus: string | null;
  selected: boolean;
  ariaCurrent: string | null;
  railCurrent: string | null;
  fullyInsideList: boolean;
  centerHitIsRow: boolean;
  centerHitTaskId: string | null;
}

interface RailSnapshot {
  list: {
    exists: boolean;
    rect: RectInfo | null;
    clientWidth: number;
    clientHeight: number;
    scrollHeight: number;
  };
  rows: RailRowInfo[];
}

interface TabInfo {
  tab: string | null;
  text: string;
  selected: boolean;
  rect: RectInfo;
  visible: boolean;
}

interface ActionButtonInfo {
  selector: string;
  exists: boolean;
  visible: boolean;
  rect: RectInfo | null;
  disabled: boolean;
  describedBy: string | null;
  insideModal: boolean;
  insideViewport: boolean;
  centerHitReaches: boolean;
}

interface ModalActionsInfo {
  exists: boolean;
  visible: boolean;
  rect: RectInfo | null;
  insideModal: boolean;
  bottomGap: number | null;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  overflowY: string;
}

interface GateInfo {
  exists: boolean;
  visible: boolean;
  rect: RectInfo | null;
  reasonCount: number;
  insideModal: boolean;
  overlapsActionButtons: boolean;
}

interface SelectedRowInfo {
  exists: boolean;
  selected: boolean;
  ariaCurrent: string | null;
  railCurrent: string | null;
  filterState: string | null;
  statusText: string;
  statusChipCount: number;
  title: string;
  metaChildCount: number;
}

interface SheetRailInfo {
  visible: boolean;
  rect: RectInfo | null;
}

interface ModalSnapshot {
  viewport: {
    width: number;
    height: number;
    scrollX: number;
    scrollY: number;
  };
  documentOverflow: OverflowInfo;
  bodyOverflow: OverflowInfo;
  sheetRail: SheetRailInfo;
  modal: {
    exists: boolean;
    visible: boolean;
    rect: RectInfo | null;
    role: string | null;
    ariaModal: string | null;
    ariaLabelledBy: string | null;
    headingId: string | null;
    headingTag: string | null;
    headingText: string;
    headingVisible: boolean;
    closeExists: boolean;
    closeVisible: boolean;
    closeText: string;
    closeAriaLabel: string | null;
    closeRect: RectInfo | null;
    scrollTop: number;
    scrollHeight: number;
    clientHeight: number;
    overflow: string;
  };
  detail: { exists: boolean; visible: boolean; rect: RectInfo | null };
  tabs: {
    containerRect: RectInfo | null;
    containerHeight: number;
    flexWrap: string;
    items: TabInfo[];
  };
  panel: PaneInfo | null;
  panelTab: string | null;
  actions: ModalActionsInfo | null;
  buttons: ActionButtonInfo[];
  gate: GateInfo;
  selectedRow: SelectedRowInfo | null;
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
      `Paragraph ${index + 1}: this seeded description is intentionally long so the task overview panel overflows inside the Task modal while the pinned actions remain reachable.`,
  ).join("\n\n");
}

function createTaskDetailSeedTasks(): readonly Record<string, unknown>[] {
  const longDescription = createLongDescription();
  const tasks: Record<string, unknown>[] = [
    buildTaskFixture({
      id: BLOCKER_TASK_ID,
      projectId: SEED_IDS.projectCore,
      key: "CORE-7",
      title: BLOCKER_TASK_TITLE,
      description: "Ready task with default scoped Cards.",
    }),
    buildTaskFixture({
      id: DRONE_TASK_ID,
      projectId: SEED_IDS.projectHarbor,
      key: "HARBOR-19",
      title: DRONE_TASK_TITLE,
      description: "Blocked only because a Drone is active on it.",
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
        description: `Sibling task ${index + 1} keeps the blocked task rail scrollable.`,
        held: true,
      }),
    );
  }

  return tasks;
}

function createActiveDrone(): Record<string, unknown> {
  return {
    id: ACTIVE_DRONE_ID,
    taskId: DRONE_TASK_ID,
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
  if (loadingGone) {
    await page.waitForTimeout(60);
  }
  return loadingGone;
}

async function selectFilter(page: Page, filter: string): Promise<boolean> {
  const button = page.locator(`[data-task-filter="${filter}"]`).first();
  if ((await button.count()) === 0) {
    return false;
  }
  await button.click();
  const pressed = await waitForCondition(page, async () => {
    const current = page.locator(`[data-task-filter="${filter}"]`).first();
    if ((await current.count()) === 0) {
      return false;
    }
    return (await current.getAttribute("aria-pressed")) === "true";
  });
  return pressed === true;
}

async function taskModalOpen(
  page: Page,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    return await page.evaluate(
      (arg: { title: string }) => {
        const modal = document.querySelector('[data-detail-modal="task"]');
        if (!(modal instanceof HTMLElement)) {
          return false;
        }
        const style = window.getComputedStyle(modal);
        const bounds = modal.getBoundingClientRect();
        const visible =
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          bounds.width > 0 &&
          bounds.height > 0;
        if (!visible) {
          return false;
        }
        if (modal.getAttribute("role") !== "dialog") {
          return false;
        }
        if (modal.getAttribute("aria-modal") !== "true") {
          return false;
        }
        const labelledBy = modal.getAttribute("aria-labelledby");
        if (labelledBy === null) {
          return false;
        }
        const heading = document.getElementById(labelledBy);
        if (!(heading instanceof HTMLElement) || heading.tagName !== "H2") {
          return false;
        }
        if (!(heading.textContent ?? "").includes(arg.title)) {
          return false;
        }
        const detail = modal.querySelector("[data-task-detail]");
        if (!(detail instanceof HTMLElement)) {
          return false;
        }
        return (detail.innerText ?? "").includes(arg.title);
      },
      { title },
    );
  }, 10000);
  return result === true;
}

async function openTaskRow(
  page: Page,
  taskId: string,
  title: string,
): Promise<{ rowVisible: boolean; modalOpen: boolean }> {
  const row = page.locator(`button[data-task-id="${taskId}"]`).first();
  const rowVisible =
    (await waitForVisible(page, `button[data-task-id="${taskId}"]`, 10000)) &&
    (await row.count()) > 0;
  if (!rowVisible) {
    return { rowVisible: false, modalOpen: false };
  }
  await row.scrollIntoViewIfNeeded();
  await row.click();
  const modalOpen = await taskModalOpen(page, title);
  return { rowVisible, modalOpen };
}

async function closeTaskModal(page: Page): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if ((await page.locator(TASK_MODAL).count()) === 0) {
      return true;
    }
    await page.keyboard.press("Escape");
    const closed = await waitForCondition(
      page,
      async () => (await page.locator(TASK_MODAL).count()) === 0,
      1500,
    );
    if (closed === true) {
      return true;
    }
  }
  return (await page.locator(TASK_MODAL).count()) === 0;
}

interface ActiveElementInfo {
  tag: string;
  taskId: string | null;
  cardRow: string | null;
  hasCancelDrone: boolean;
  hasDropped: boolean;
  insideTaskModal: boolean;
  insideCardModal: boolean;
}

async function activeElementInfo(page: Page): Promise<ActiveElementInfo> {
  return await page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) {
      return {
        tag: "",
        taskId: null,
        cardRow: null,
        hasCancelDrone: false,
        hasDropped: false,
        insideTaskModal: false,
        insideCardModal: false,
      };
    }
    return {
      tag: active.tagName,
      taskId: active.getAttribute("data-task-id"),
      cardRow: active.getAttribute("data-task-card-row"),
      hasCancelDrone: active.hasAttribute("data-task-cancel-drone"),
      hasDropped: active.hasAttribute("data-task-settle-dropped"),
      insideTaskModal: active.closest('[data-detail-modal="task"]') !== null,
      insideCardModal: active.closest('[data-detail-modal="card"]') !== null,
    };
  });
}

async function waitForActiveElement(
  page: Page,
  predicate: (info: ActiveElementInfo) => boolean,
  timeoutMs = 3000,
): Promise<ActiveElementInfo> {
  const matched = await waitForCondition(page, async () => {
    const info = await activeElementInfo(page);
    return predicate(info) ? info : null;
  }, timeoutMs);
  return matched ?? (await activeElementInfo(page));
}

async function focusInside(page: Page, containerSelector: string): Promise<boolean> {
  return await page.evaluate((selector) => {
    const container = document.querySelector(selector);
    const active = document.activeElement;
    return (
      container !== null &&
      active !== null &&
      container.contains(active)
    );
  }, containerSelector);
}

async function waitForModalFocus(page: Page): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await focusInside(page, TASK_MODAL),
  );
  return result === true;
}

async function rowSelectionInfo(
  page: Page,
  taskId: string,
): Promise<{
  exists: boolean;
  selected: boolean;
  ariaCurrent: string | null;
  railCurrent: string | null;
  statusText: string;
  filterState: string | null;
}> {
  return await page.evaluate((id) => {
    const row = document.querySelector(`button[data-task-id="${id}"]`);
    if (!(row instanceof HTMLElement)) {
      return {
        exists: false,
        selected: false,
        ariaCurrent: null,
        railCurrent: null,
        statusText: "",
        filterState: null,
      };
    }
    const status = row.querySelector("[data-rail-status]");
    return {
      exists: true,
      selected: row.hasAttribute("data-task-selected"),
      ariaCurrent: row.getAttribute("aria-current"),
      railCurrent: row.getAttribute("data-rail-current"),
      statusText: (status?.textContent ?? "").trim(),
      filterState: row.getAttribute("data-task-filter-state"),
    };
  }, taskId);
}

async function measureRail(page: Page): Promise<RailSnapshot> {
  return await page.evaluate((): RailSnapshot => {
    const toRect = (rect: DOMRect): RectInfo => ({
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
    const tolerance = 1.5;
    const listEl = document.querySelector("[data-tasks-list]");
    if (!(listEl instanceof HTMLElement)) {
      return {
        list: {
          exists: false,
          rect: null,
          clientWidth: 0,
          clientHeight: 0,
          scrollHeight: 0,
        },
        rows: [],
      };
    }
    const listBounds = listEl.getBoundingClientRect();
    const listRect = toRect(listBounds);
    const rowEls = Array.from(
      listEl.querySelectorAll("button[data-rail-row][data-task-id]"),
    );
    const rows: RailRowInfo[] = rowEls.map((rowEl) => {
      const bounds = rowEl.getBoundingClientRect();
      const rect = toRect(bounds);
      const fullyInsideList =
        rect.width > 0 &&
        rect.height > 0 &&
        rect.left >= listRect.left - tolerance &&
        rect.right <= listRect.right + tolerance &&
        rect.top >= listRect.top - tolerance &&
        rect.bottom <= listRect.bottom + tolerance;
      const cx = bounds.left + bounds.width / 2;
      const cy = bounds.top + bounds.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      const hitRow =
        hit instanceof Element
          ? hit.closest("button[data-rail-row][data-task-id]")
          : null;
      const statusEls = rowEl.querySelectorAll("[data-rail-status]");
      const statusEl = statusEls[0];
      const metaEl = rowEl.querySelector(".rail-row-meta");
      return {
        id: rowEl.getAttribute("data-task-id") ?? "",
        key: rowEl.getAttribute("data-task-key"),
        rect,
        title: (rowEl.querySelector(".rail-row-title")?.textContent ?? "").trim(),
        statusText: (statusEl?.textContent ?? "").trim(),
        statusKind: statusEl?.getAttribute("data-rail-status") ?? null,
        statusChipCount: statusEls.length,
        typeChipCount: rowEl.querySelectorAll(".rail-row-type").length,
        metaChildCount:
          metaEl === null ? 0 : metaEl.children.length,
        filterState: rowEl.getAttribute("data-task-filter-state"),
        taskStatus: rowEl.getAttribute("data-task-status"),
        selected: rowEl.hasAttribute("data-task-selected"),
        ariaCurrent: rowEl.getAttribute("aria-current"),
        railCurrent: rowEl.getAttribute("data-rail-current"),
        fullyInsideList,
        centerHitIsRow: hitRow === rowEl,
        centerHitTaskId: hitRow?.getAttribute("data-task-id") ?? null,
      };
    });
    return {
      list: {
        exists: true,
        rect: listRect,
        clientWidth: listEl.clientWidth,
        clientHeight: listEl.clientHeight,
        scrollHeight: listEl.scrollHeight,
      },
      rows,
    };
  });
}

async function measureTaskModal(
  page: Page,
  taskId: string,
): Promise<ModalSnapshot> {
  return await page.evaluate(
    (arg: {
      taskId: string;
      selectors: readonly string[];
      explanationId: string;
    }): ModalSnapshot => {
      const { taskId, selectors, explanationId } = arg;
      const toRect = (rect: DOMRect): RectInfo => ({
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      });
      const isShown = (el: Element): boolean => {
        if (!(el instanceof HTMLElement)) {
          return false;
        }
        const style = window.getComputedStyle(el);
        const bounds = el.getBoundingClientRect();
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          Number.parseFloat(style.opacity || "1") > 0 &&
          bounds.width > 0 &&
          bounds.height > 0
        );
      };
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
      const tolerance = 1.5;
      const rectInside = (inner: RectInfo, outer: RectInfo): boolean =>
        inner.left >= outer.left - tolerance &&
        inner.right <= outer.right + tolerance &&
        inner.top >= outer.top - tolerance &&
        inner.bottom <= outer.bottom + tolerance;
      const rectsOverlap = (first: RectInfo, second: RectInfo): boolean =>
        first.left < second.right &&
        second.left < first.right &&
        first.top < second.bottom &&
        second.top < first.bottom;

      const doc = document.documentElement;
      const body = document.body;
      const viewport = {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      };
      const documentOverflow: OverflowInfo = {
        scrollWidth: doc.scrollWidth,
        scrollHeight: doc.scrollHeight,
        clientWidth: doc.clientWidth,
        clientHeight: doc.clientHeight,
      };
      const bodyOverflow: OverflowInfo = {
        scrollWidth: body.scrollWidth,
        scrollHeight: body.scrollHeight,
        clientWidth: body.clientWidth,
        clientHeight: body.clientHeight,
      };

      const sheetEl = document.querySelector(".shell-content-sheet");
      const sheetRailEl =
        sheetEl === null
          ? null
          : sheetEl.querySelector(":scope > .shell-content-rail");
      let sheetRail: SheetRailInfo = { visible: false, rect: null };
      if (
        sheetEl instanceof HTMLElement &&
        sheetRailEl instanceof HTMLElement &&
        window.getComputedStyle(sheetEl).position === "absolute" &&
        isShown(sheetEl) &&
        isShown(sheetRailEl)
      ) {
        sheetRail = {
          visible: true,
          rect: toRect(sheetRailEl.getBoundingClientRect()),
        };
      }

      const emptySnapshot = (): ModalSnapshot => ({
        viewport,
        documentOverflow,
        bodyOverflow,
        sheetRail,
        modal: {
          exists: false,
          visible: false,
          rect: null,
          role: null,
          ariaModal: null,
          ariaLabelledBy: null,
          headingId: null,
          headingTag: null,
          headingText: "",
          headingVisible: false,
          closeExists: false,
          closeVisible: false,
          closeText: "",
          closeAriaLabel: null,
          closeRect: null,
          scrollTop: 0,
          scrollHeight: 0,
          clientHeight: 0,
          overflow: "",
        },
        detail: { exists: false, visible: false, rect: null },
        tabs: { containerRect: null, containerHeight: 0, flexWrap: "", items: [] },
        panel: null,
        panelTab: null,
        actions: null,
        buttons: [],
        gate: {
          exists: false,
          visible: false,
          rect: null,
          reasonCount: 0,
          insideModal: false,
          overlapsActionButtons: false,
        },
        selectedRow: null,
      });

      const modalEl = document.querySelector('[data-detail-modal="task"]');
      if (!(modalEl instanceof HTMLElement)) {
        return emptySnapshot();
      }
      const modalRect = toRect(modalEl.getBoundingClientRect());
      const modalVisible = isShown(modalEl);
      const modalStyle = window.getComputedStyle(modalEl);
      const labelledBy = modalEl.getAttribute("aria-labelledby");
      const heading =
        labelledBy === null ? null : document.getElementById(labelledBy);
      const closeEl = modalEl.querySelector("[data-detail-modal-close]");
      const closeBounds =
        closeEl instanceof HTMLElement ? closeEl.getBoundingClientRect() : null;

      const detailEl = modalEl.querySelector("[data-task-detail]");
      const tabsEl = modalEl.querySelector(".tasks-tabs");
      const tabEls =
        tabsEl === null
          ? []
          : Array.from(tabsEl.querySelectorAll("[data-task-tab]"));
      const tabItems: TabInfo[] = tabEls.map((tabEl) => {
        const bounds = tabEl.getBoundingClientRect();
        return {
          tab: tabEl.getAttribute("data-task-tab"),
          text: (tabEl.textContent ?? "").trim(),
          selected: tabEl.getAttribute("aria-selected") === "true",
          rect: toRect(bounds),
          visible: isShown(tabEl),
        };
      });
      const panelEl = modalEl.querySelector("[data-task-panel]");
      const panel = toPane(panelEl);

      const actionsEl = modalEl.querySelector("[data-task-actions]");
      const actionsBounds =
        actionsEl instanceof HTMLElement
          ? actionsEl.getBoundingClientRect()
          : null;
      const actionsRect =
        actionsBounds === null ? null : toRect(actionsBounds);
      const insideModal = (rect: RectInfo | null): boolean =>
        rect !== null && rectInside(rect, modalRect);

      const buttons: ActionButtonInfo[] = selectors.map((selector) => {
        const el = modalEl.querySelector<HTMLElement>(selector);
        if (el === null) {
          return {
            selector,
            exists: false,
            visible: false,
            rect: null,
            disabled: false,
            describedBy: null,
            insideModal: false,
            insideViewport: false,
            centerHitReaches: false,
          };
        }
        const bounds = el.getBoundingClientRect();
        const rect = toRect(bounds);
        const visible = isShown(el);
        const insideViewport =
          rect.left >= -tolerance &&
          rect.top >= -tolerance &&
          rect.right <= window.innerWidth + tolerance &&
          rect.bottom <= window.innerHeight + tolerance;
        let centerHitReaches = false;
        if (rect.width > 0 && rect.height > 0) {
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          centerHitReaches =
            hit instanceof Element && (hit === el || el.contains(hit));
        }
        return {
          selector,
          exists: true,
          visible,
          rect,
          disabled: el instanceof HTMLButtonElement ? el.disabled : false,
          describedBy: el.getAttribute("aria-describedby"),
          insideModal: rectInside(rect, modalRect),
          insideViewport,
          centerHitReaches,
        };
      });

      let actions: ModalActionsInfo | null = null;
      if (actionsEl instanceof HTMLElement && actionsRect !== null) {
        const style = window.getComputedStyle(actionsEl);
        actions = {
          exists: true,
          visible: isShown(actionsEl),
          rect: actionsRect,
          insideModal: rectInside(actionsRect, modalRect),
          bottomGap: Math.max(0, modalRect.bottom - actionsRect.bottom),
          scrollTop: actionsEl.scrollTop,
          scrollHeight: actionsEl.scrollHeight,
          clientHeight: actionsEl.clientHeight,
          overflowY: style.overflowY,
        };
      }

      const gateEl = document.getElementById(explanationId);
      let gate: GateInfo = {
        exists: false,
        visible: false,
        rect: null,
        reasonCount: 0,
        insideModal: false,
        overlapsActionButtons: false,
      };
      if (gateEl !== null && modalEl.contains(gateEl)) {
        const rect = toRect(gateEl.getBoundingClientRect());
        const visible = isShown(gateEl);
        gate = {
          exists: true,
          visible,
          rect,
          reasonCount: gateEl.querySelectorAll("[data-task-settle-reason]")
            .length,
          insideModal: rectInside(rect, modalRect),
          overlapsActionButtons: buttons.some(
            (button) =>
              button.rect !== null && rectsOverlap(rect, button.rect),
          ),
        };
      }

      const rowEl = document.querySelector(`button[data-task-id="${taskId}"]`);
      let selectedRow: SelectedRowInfo | null = null;
      if (rowEl instanceof HTMLElement) {
        const statusEls = rowEl.querySelectorAll("[data-rail-status]");
        const metaEl = rowEl.querySelector(".rail-row-meta");
        selectedRow = {
          exists: true,
          selected: rowEl.hasAttribute("data-task-selected"),
          ariaCurrent: rowEl.getAttribute("aria-current"),
          railCurrent: rowEl.getAttribute("data-rail-current"),
          filterState: rowEl.getAttribute("data-task-filter-state"),
          statusText: (statusEls[0]?.textContent ?? "").trim(),
          statusChipCount: statusEls.length,
          title: (rowEl.querySelector(".rail-row-title")?.textContent ?? "").trim(),
          metaChildCount: metaEl === null ? 0 : metaEl.children.length,
        };
      }

      return {
        viewport,
        documentOverflow,
        bodyOverflow,
        sheetRail,
        modal: {
          exists: true,
          visible: modalVisible,
          rect: modalRect,
          role: modalEl.getAttribute("role"),
          ariaModal: modalEl.getAttribute("aria-modal"),
          ariaLabelledBy: labelledBy,
          headingId: heading?.id ?? null,
          headingTag: heading?.tagName ?? null,
          headingText: (heading?.textContent ?? "").trim(),
          headingVisible: heading !== null && isShown(heading),
          closeExists: closeEl !== null,
          closeVisible: closeEl !== null && isShown(closeEl),
          closeText: (closeEl?.textContent ?? "").trim(),
          closeAriaLabel: closeEl?.getAttribute("aria-label") ?? null,
          closeRect: closeBounds === null ? null : toRect(closeBounds),
          scrollTop: modalEl.scrollTop,
          scrollHeight: modalEl.scrollHeight,
          clientHeight: modalEl.clientHeight,
          overflow: modalStyle.overflow,
        },
        detail: {
          exists: detailEl !== null,
          visible: detailEl !== null && isShown(detailEl),
          rect:
            detailEl instanceof HTMLElement
              ? toRect(detailEl.getBoundingClientRect())
              : null,
        },
        tabs: {
          containerRect:
            tabsEl instanceof HTMLElement
              ? toRect(tabsEl.getBoundingClientRect())
              : null,
          containerHeight:
            tabsEl instanceof HTMLElement
              ? tabsEl.getBoundingClientRect().height
              : 0,
          flexWrap:
            tabsEl instanceof HTMLElement
              ? window.getComputedStyle(tabsEl).flexWrap
              : "",
          items: tabItems,
        },
        panel,
        panelTab: panelEl?.getAttribute("data-task-panel") ?? null,
        actions,
        buttons,
        gate,
        selectedRow,
      };
    },
    { taskId, selectors: [...ACTION_BUTTON_SELECTORS], explanationId: EXPLANATION_ID },
  );
}

async function scrollOverviewPanel(page: Page): Promise<boolean> {
  await page.evaluate(() => {
    const panel = document.querySelector(
      '[data-detail-modal="task"] [data-task-panel="overview"]',
    );
    if (panel instanceof HTMLElement) {
      const max = Math.max(0, panel.scrollHeight - panel.clientHeight);
      panel.scrollTop = Math.min(240, max);
    }
  });
  const result = await waitForCondition(page, async () => {
    const scrollTop = await page.evaluate(() => {
      const panel = document.querySelector(
        '[data-detail-modal="task"] [data-task-panel="overview"]',
      );
      return panel instanceof HTMLElement ? panel.scrollTop : 0;
    });
    return scrollTop > 0;
  }, 2000);
  return result === true;
}

function rectsEqual(first: RectInfo | null, second: RectInfo | null): boolean {
  if (first === null || second === null) {
    return first === second;
  }
  return (
    Math.abs(first.left - second.left) <= GEOMETRY_TOLERANCE &&
    Math.abs(first.top - second.top) <= GEOMETRY_TOLERANCE &&
    Math.abs(first.right - second.right) <= GEOMETRY_TOLERANCE &&
    Math.abs(first.bottom - second.bottom) <= GEOMETRY_TOLERANCE
  );
}

function findActionButton(
  snapshot: ModalSnapshot,
  selector: string,
): ActionButtonInfo | undefined {
  return snapshot.buttons.find((button) => button.selector === selector);
}

function checkRailSnapshot(
  checker: Checker,
  label: string,
  snapshot: RailSnapshot,
): void {
  checker.check(
    `${label}: rail renders a scrollable shared task list`,
    snapshot.list.exists &&
      snapshot.list.clientHeight > 0 &&
      snapshot.rows.length >= 9 &&
      snapshot.list.scrollHeight > snapshot.list.clientHeight + 1,
    JSON.stringify({
      list: snapshot.list,
      rowCount: snapshot.rows.length,
    }),
  );

  const invalidRows = snapshot.rows.filter(
    (row) =>
      row.title.length === 0 ||
      row.statusChipCount !== 1 ||
      !RAIL_STATUS_LABELS.includes(row.statusText) ||
      row.typeChipCount !== 0 ||
      row.metaChildCount !== 1 ||
      row.statusKind !== row.filterState,
  );
  checker.check(
    `${label}: every rail row has a title and one status affordance`,
    snapshot.rows.length > 0 && invalidRows.length === 0,
    JSON.stringify(invalidRows.slice(0, 4)),
  );

  const hitRows = snapshot.rows.filter(
    (row) =>
      row.fullyInsideList &&
      row.centerHitIsRow &&
      row.centerHitTaskId === row.id,
  );
  checker.check(
    `${label}: visible rail row hit-test reaches its row button`,
    hitRows.length > 0,
    JSON.stringify({ rows: snapshot.rows.slice(0, 4) }),
  );

  const longRow = snapshot.rows.find((row) => row.id === LONG_TASK_ID);
  checker.check(
    `${label}: long blocked task row has title, Blocked status, and full hit target`,
    longRow !== undefined &&
      longRow.title === LONG_TASK_TITLE &&
      longRow.statusText === "Blocked" &&
      longRow.filterState === "blocked" &&
      longRow.taskStatus === "open" &&
      longRow.fullyInsideList &&
      longRow.centerHitIsRow &&
      longRow.centerHitTaskId === LONG_TASK_ID,
    JSON.stringify(longRow ?? null),
  );
}

function checkModalLayout(
  checker: Checker,
  label: string,
  viewport: ViewportSize,
  snapshot: ModalSnapshot,
): void {
  const modal = snapshot.modal;
  checker.check(
    `${label}: Task detail opens in a labelled modal dialog`,
    modal.exists &&
      modal.visible &&
      modal.role === "dialog" &&
      modal.ariaModal === "true" &&
      modal.ariaLabelledBy !== null &&
      modal.ariaLabelledBy === modal.headingId &&
      modal.headingTag === "H2" &&
      modal.headingVisible &&
      modal.headingText === LONG_TASK_TITLE,
    JSON.stringify({
      role: modal.role,
      ariaModal: modal.ariaModal,
      ariaLabelledBy: modal.ariaLabelledBy,
      headingId: modal.headingId,
      headingTag: modal.headingTag,
      headingText: modal.headingText,
      headingVisible: modal.headingVisible,
    }),
  );
  checker.check(
    `${label}: Task modal close control is labelled Close Task`,
    modal.closeExists &&
      modal.closeVisible &&
      modal.closeText === "Close Task" &&
      (modal.closeAriaLabel === null ||
        modal.closeAriaLabel === "Close Task"),
    JSON.stringify({
      closeExists: modal.closeExists,
      closeVisible: modal.closeVisible,
      closeText: modal.closeText,
      closeAriaLabel: modal.closeAriaLabel,
    }),
  );
  const sheetRail =
    snapshot.sheetRail.visible && snapshot.sheetRail.rect !== null
      ? snapshot.sheetRail.rect
      : null;
  const fillContainer =
    sheetRail ?? {
      left: 0,
      top: 0,
      right: viewport.width,
      bottom: viewport.height,
      width: viewport.width,
      height: viewport.height,
    };
  checker.check(
    `${label}: Task modal fills the viewport height`,
    modal.rect !== null &&
      modal.rect.height >= fillContainer.height - 40 &&
      modal.rect.top <= fillContainer.top + 20 &&
      modal.rect.bottom >= fillContainer.bottom - 20,
    JSON.stringify({
      viewport,
      sheetRail: snapshot.sheetRail,
      container: fillContainer,
      modalRect: modal.rect,
      modalHeight: modal.rect?.height ?? null,
      modalTop: modal.rect?.top ?? null,
      modalBottom: modal.rect?.bottom ?? null,
    }),
  );
  checker.check(
    `${label}: no document or body overflow while Task modal is open`,
    snapshot.viewport.scrollX === 0 &&
      snapshot.viewport.scrollY === 0 &&
      snapshot.documentOverflow.scrollWidth <= snapshot.viewport.width + 1 &&
      snapshot.documentOverflow.scrollHeight <= snapshot.viewport.height + 1 &&
      snapshot.bodyOverflow.scrollWidth <= snapshot.viewport.width + 1 &&
      snapshot.bodyOverflow.scrollHeight <= snapshot.viewport.height + 1,
    JSON.stringify({
      viewport: snapshot.viewport,
      documentOverflow: snapshot.documentOverflow,
      bodyOverflow: snapshot.bodyOverflow,
    }),
  );
  checker.check(
    `${label}: Task detail sits inside the modal`,
    snapshot.detail.exists && snapshot.detail.visible,
    JSON.stringify(snapshot.detail),
  );

  const tabs = snapshot.tabs.items;
  checker.check(
    `${label}: four Task tabs are visible with Overview active`,
    tabs.length === 4 &&
      tabs.every((tab) => tab.visible) &&
      tabs.filter((tab) => tab.selected).length === 1 &&
      tabs.some(
        (tab) => tab.tab === "overview" && tab.selected && tab.text === "Overview",
      ) &&
      snapshot.panelTab === "overview",
    JSON.stringify({
      tabs: tabs.map((tab) => ({
        tab: tab.tab,
        text: tab.text,
        selected: tab.selected,
        visible: tab.visible,
      })),
      panelTab: snapshot.panelTab,
    }),
  );
  if (tabs.length === 4) {
    const tops = tabs.map((tab) => tab.rect.top);
    const bottoms = tabs.map((tab) => tab.rect.bottom);
    const maxTopDelta = Math.max(...tops) - Math.min(...tops);
    const maxBottomDelta = Math.max(...bottoms) - Math.min(...bottoms);
    const tabHeight = Math.max(...tabs.map((tab) => tab.rect.height));
    checker.check(
      `${label}: Task tabs stay on a single line`,
      maxTopDelta <= 2 &&
        maxBottomDelta <= 2 &&
        snapshot.tabs.flexWrap === "nowrap" &&
        snapshot.tabs.containerHeight <= tabHeight + 4,
      JSON.stringify({
        tops,
        bottoms,
        maxTopDelta,
        maxBottomDelta,
        containerHeight: snapshot.tabs.containerHeight,
        tabHeight,
        flexWrap: snapshot.tabs.flexWrap,
      }),
    );
  }

  const panel = snapshot.panel;
  checker.check(
    `${label}: long Task overview scrolls inside the panel`,
    panel !== null &&
      panel.overflowY === "auto" &&
      panel.scrollHeight > panel.clientHeight + 1 &&
      Math.abs(panel.scrollTop) <= 1,
    JSON.stringify({
      panel: panel,
    }),
  );

  checker.check(
    `${label}: Task modal itself does not scroll`,
    modal.rect !== null &&
      modal.scrollHeight <= modal.clientHeight + 1,
    JSON.stringify({
      scrollHeight: modal.scrollHeight,
      clientHeight: modal.clientHeight,
      overflow: modal.overflow,
    }),
  );

  const actions = snapshot.actions;
  checker.check(
    `${label}: Task actions region is pinned inside the modal viewport`,
    actions !== null &&
      actions.exists &&
      actions.visible &&
      actions.insideModal &&
      actions.rect !== null &&
      modal.rect !== null &&
      actions.bottomGap !== null &&
      actions.bottomGap <= 24,
    JSON.stringify({
      actions,
      modalRect: modal.rect,
    }),
  );

  for (const selector of [
    "[data-task-settle-done]",
    "[data-task-settle-dropped]",
  ] as const) {
    const button = findActionButton(snapshot, selector);
    checker.check(
      `${label}: ${selector} reachable inside the modal viewport at scroll origin`,
      button !== undefined &&
        button.exists &&
        button.visible &&
        button.insideModal &&
        button.insideViewport &&
        button.centerHitReaches,
      JSON.stringify(button ?? null),
    );
  }

  const done = findActionButton(snapshot, "[data-task-settle-done]");
  const dropped = findActionButton(snapshot, "[data-task-settle-dropped]");
  checker.check(
    `${label}: gated settle buttons are disabled and reference the gate`,
    done !== undefined &&
      dropped !== undefined &&
      done.disabled &&
      dropped.disabled &&
      (done.describedBy ?? "").split(/\s+/).includes(EXPLANATION_ID) &&
      (dropped.describedBy ?? "").split(/\s+/).includes(EXPLANATION_ID),
    JSON.stringify({ done, dropped }),
  );
  checker.check(
    `${label}: settle gate is visible with reasons and clear of action buttons`,
    snapshot.gate.exists &&
      snapshot.gate.visible &&
      snapshot.gate.reasonCount >= 2 &&
      !snapshot.gate.overlapsActionButtons,
    JSON.stringify(snapshot.gate),
  );

  checker.check(
    `${label}: originating rail row is marked selected and current`,
    snapshot.selectedRow !== null &&
      snapshot.selectedRow.exists &&
      snapshot.selectedRow.selected &&
      snapshot.selectedRow.ariaCurrent === "true" &&
      snapshot.selectedRow.railCurrent === "true" &&
      snapshot.selectedRow.filterState === "blocked" &&
      snapshot.selectedRow.statusText === "Blocked" &&
      snapshot.selectedRow.title === LONG_TASK_TITLE &&
      snapshot.selectedRow.statusChipCount === 1 &&
      snapshot.selectedRow.metaChildCount === 1,
    JSON.stringify(snapshot.selectedRow),
  );
}

function checkPinnedAfterScroll(
  checker: Checker,
  label: string,
  before: ModalSnapshot,
  after: ModalSnapshot,
): void {
  checker.check(
    `${label}: overview panel scrolled while actions stayed pinned`,
    after.panel !== null &&
      after.panel.scrollTop > 0 &&
      Math.abs(after.modal.scrollTop) <= 1 &&
      rectsEqual(before.actions?.rect ?? null, after.actions?.rect ?? null) &&
      after.actions !== null &&
      after.actions.insideModal &&
      after.actions.visible,
    JSON.stringify({
      beforePanelScrollTop: before.panel?.scrollTop ?? null,
      afterPanelScrollTop: after.panel?.scrollTop ?? null,
      modalScrollTop: after.modal.scrollTop,
      beforeActions: before.actions,
      afterActions: after.actions,
    }),
  );
  for (const selector of [
    "[data-task-settle-done]",
    "[data-task-settle-dropped]",
  ] as const) {
    const button = findActionButton(after, selector);
    checker.check(
      `${label}: ${selector} still reachable after overview scroll`,
      button !== undefined &&
        button.exists &&
        button.visible &&
        button.insideModal &&
        button.insideViewport &&
        button.centerHitReaches,
      JSON.stringify(button ?? null),
    );
  }
}

async function taskModalPresentAndVisible(page: Page): Promise<boolean> {
  return await page.evaluate(() => {
    const modal = document.querySelector('[data-detail-modal="task"]');
    if (!(modal instanceof HTMLElement)) {
      return false;
    }
    const style = window.getComputedStyle(modal);
    const bounds = modal.getBoundingClientRect();
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      bounds.width > 0 &&
      bounds.height > 0
    );
  });
}

async function confirmDialogSnapshot(
  page: Page,
  headingId: string,
): Promise<{
  exists: boolean;
  visible: boolean;
  role: string | null;
  ariaModal: string | null;
  title: string;
  focusInside: boolean;
  centerHitReaches: boolean;
  taskModalOpen: boolean;
}> {
  return await page.evaluate((id) => {
    const heading = document.getElementById(id);
    const dialog =
      heading instanceof HTMLElement
        ? heading.closest('[role="dialog"]')
        : null;
    const taskModal = document.querySelector('[data-detail-modal="task"]');
    const taskModalOpen =
      taskModal instanceof HTMLElement &&
      window.getComputedStyle(taskModal).display !== "none" &&
      taskModal.getBoundingClientRect().width > 0;
    if (!(dialog instanceof HTMLElement)) {
      return {
        exists: false,
        visible: false,
        role: null,
        ariaModal: null,
        title: "",
        focusInside: false,
        centerHitReaches: false,
        taskModalOpen,
      };
    }
    const style = window.getComputedStyle(dialog);
    const bounds = dialog.getBoundingClientRect();
    const visible =
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      bounds.width > 0 &&
      bounds.height > 0;
    const active = document.activeElement;
    const focusInside = active !== null && dialog.contains(active);
    const hit = document.elementFromPoint(
      bounds.left + bounds.width / 2,
      bounds.top + bounds.height / 2,
    );
    const centerHitReaches =
      hit instanceof Element && (hit === dialog || dialog.contains(hit));
    return {
      exists: true,
      visible,
      role: dialog.getAttribute("role"),
      ariaModal: dialog.getAttribute("aria-modal"),
      title: (heading?.textContent ?? "").trim(),
      focusInside,
      centerHitReaches,
      taskModalOpen,
    };
  }, headingId);
}

async function waitForConfirmDialog(
  page: Page,
  headingId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const state = await confirmDialogSnapshot(page, headingId);
    return (
      state.exists &&
      state.visible &&
      state.role === "dialog" &&
      state.ariaModal === "true" &&
      state.focusInside &&
      state.centerHitReaches &&
      state.taskModalOpen
    );
  });
  return result === true;
}

async function waitForConfirmDialogClosed(
  page: Page,
  headingId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const exists = await page.evaluate(
      (id) => document.getElementById(id) !== null,
      headingId,
    );
    return !exists;
  });
  return result === true;
}

async function cardModalState(
  page: Page,
  cardId: string,
): Promise<{
  exists: boolean;
  visible: boolean;
  role: string | null;
  ariaModal: string | null;
  hasCard: boolean;
  taskModalOpen: boolean;
  taskModalInert: boolean;
  cardModalInert: boolean;
  centerHitReaches: boolean;
  focusInside: boolean;
}> {
  return await page.evaluate((id) => {
    const modal = document.querySelector('[data-detail-modal="card"]');
    const taskModal = document.querySelector('[data-detail-modal="task"]');
    const taskModalOpen =
      taskModal instanceof HTMLElement &&
      window.getComputedStyle(taskModal).display !== "none" &&
      taskModal.getBoundingClientRect().width > 0;
    if (!(modal instanceof HTMLElement)) {
      return {
        exists: false,
        visible: false,
        role: null,
        ariaModal: null,
        hasCard: false,
        taskModalOpen,
        taskModalInert: false,
        cardModalInert: false,
        centerHitReaches: false,
        focusInside: false,
      };
    }
    const style = window.getComputedStyle(modal);
    const bounds = modal.getBoundingClientRect();
    const visible =
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      bounds.width > 0 &&
      bounds.height > 0;
    const card = modal.querySelector(
      `.card-host[data-card-id="${id}"]`,
    );
    const hit = document.elementFromPoint(
      bounds.left + bounds.width / 2,
      bounds.top + bounds.height / 2,
    );
    const active = document.activeElement;
    return {
      exists: true,
      visible,
      role: modal.getAttribute("role"),
      ariaModal: modal.getAttribute("aria-modal"),
      hasCard: card !== null,
      taskModalOpen,
      taskModalInert:
        taskModal !== null && taskModal.closest("[inert]") !== null,
      cardModalInert: modal.closest("[inert]") !== null,
      centerHitReaches:
        hit instanceof Element && (hit === modal || modal.contains(hit)),
      focusInside: active !== null && modal.contains(active),
    };
  }, cardId);
}

async function waitForCardModal(
  page: Page,
  cardId: string,
  expectedTaskModalOpen: boolean,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const state = await cardModalState(page, cardId);
    return (
      state.exists &&
      state.visible &&
      state.role === "dialog" &&
      state.ariaModal === "true" &&
      state.hasCard &&
      state.taskModalOpen === expectedTaskModalOpen &&
      state.taskModalInert &&
      !state.cardModalInert &&
      state.centerHitReaches &&
      state.focusInside
    );
  });
  return result === true;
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

      const blockedSelected = await selectFilter(page, "blocked");
      checker.check(
        `${label}: blocked filter active`,
        blockedSelected,
        "blocked filter aria-pressed never became true",
      );
      if (!blockedSelected) {
        return;
      }
      const listReady = await waitForVisible(
        page,
        '[data-tasks-list] button[data-rail-row][data-task-id]',
        10000,
      );
      checker.check(
        `${label}: rail renders task rows in blocked filter`,
        listReady,
        "task rail rows never became visible",
      );
      if (!listReady) {
        return;
      }
      await page
        .locator(`button[data-task-id="${LONG_TASK_ID}"]`)
        .first()
        .scrollIntoViewIfNeeded();
      await page.waitForTimeout(40);

      const rail = await measureRail(page);
      checkRailSnapshot(checker, label, rail);

      const axeReady = await installAxe(context, page, checker);
      if (axeReady) {
        await runAxeScan(context, page, checker, `${viewport.width}x${viewport.height} rail`);
      }

      const opened = await openTaskRow(page, LONG_TASK_ID, LONG_TASK_TITLE);
      checker.check(
        `${label}: long blocked task row visible`,
        opened.rowVisible,
        `button[data-task-id="${LONG_TASK_ID}"] missing or hidden`,
      );
      checker.check(
        `${label}: long blocked task opens in the Task modal`,
        opened.modalOpen,
        JSON.stringify(opened),
      );
      if (!opened.modalOpen) {
        return;
      }

      const layout = await measureTaskModal(page, LONG_TASK_ID);
      checkModalLayout(checker, label, viewport, layout);

      const scrolled = await scrollOverviewPanel(page);
      checker.check(
        `${label}: overview panel scrolls during pinned-actions check`,
        scrolled,
        "overview panel scrollTop never became positive",
      );
      const afterScroll = await measureTaskModal(page, LONG_TASK_ID);
      checkPinnedAfterScroll(checker, label, layout, afterScroll);

      if (axeReady) {
        await runAxeScan(
          context,
          page,
          checker,
          `${viewport.width}x${viewport.height} task modal`,
        );
      }

      // Close control dismisses the modal and returns focus to the row.
      const closeControl = page
        .locator(`${TASK_MODAL} ${CLOSE_SELECTOR}`)
        .first();
      checker.check(
        `${label}: Task modal close control exists`,
        (await closeControl.count()) === 1,
        "missing [data-detail-modal-close] inside Task modal",
      );
      await closeControl.click();
      const closedByControl = await waitForAbsent(page, TASK_MODAL, 3000);
      const focusAfterClose = await waitForActiveElement(
        page,
        (info) => info.tag === "BUTTON" && info.taskId === LONG_TASK_ID,
      );
      const rowAfterClose = await rowSelectionInfo(page, LONG_TASK_ID);
      checker.check(
        `${label}: close control dismisses Task modal`,
        closedByControl,
        "Task modal still present after close click",
      );
      checker.check(
        `${label}: close control returns focus to originating task row`,
        focusAfterClose.tag === "BUTTON" &&
          focusAfterClose.taskId === LONG_TASK_ID,
        JSON.stringify(focusAfterClose),
      );
      checker.check(
        `${label}: closing Task modal clears row selection`,
        rowAfterClose.exists &&
          !rowAfterClose.selected &&
          rowAfterClose.ariaCurrent === null &&
          rowAfterClose.railCurrent === null,
        JSON.stringify(rowAfterClose),
      );

      // Escape dismisses the Task modal and restores focus.
      const reopenedForEscape = await openTaskRow(
        page,
        LONG_TASK_ID,
        LONG_TASK_TITLE,
      );
      checker.check(
        `${label}: task reopens from rail for Escape check`,
        reopenedForEscape.modalOpen,
        JSON.stringify(reopenedForEscape),
      );
      if (reopenedForEscape.modalOpen) {
        await waitForModalFocus(page);
        await page.keyboard.press("Escape");
        const closedByEscape = await waitForAbsent(page, TASK_MODAL, 3000);
        const focusAfterEscape = await waitForActiveElement(
          page,
          (info) => info.tag === "BUTTON" && info.taskId === LONG_TASK_ID,
        );
        checker.check(
          `${label}: Escape dismisses topmost Task modal`,
          closedByEscape,
          "Task modal still present after Escape",
        );
        checker.check(
          `${label}: Escape returns focus to originating task row`,
          focusAfterEscape.tag === "BUTTON" &&
            focusAfterEscape.taskId === LONG_TASK_ID,
          JSON.stringify(focusAfterEscape),
        );
      }

      // Cancel-drone confirmation opens above the Task modal; Escape closes
      // only the confirmation and returns focus to its trigger.
      const droneOpened = await openTaskRow(
        page,
        DRONE_TASK_ID,
        DRONE_TASK_TITLE,
      );
      checker.check(
        `${label}: active-drone task opens in the Task modal`,
        droneOpened.modalOpen,
        JSON.stringify(droneOpened),
      );
      if (droneOpened.modalOpen) {
        const cancelDrone = page
          .locator(`${TASK_MODAL} [data-task-cancel-drone]`)
          .first();
        const cancelExists =
          (await cancelDrone.count()) === 1 &&
          (await cancelDrone.isVisible()) &&
          !(await cancelDrone.isDisabled());
        checker.check(
          `${label}: cancel drone action is available inside Task modal`,
          cancelExists,
          "missing or disabled [data-task-cancel-drone]",
        );
        if (cancelExists) {
          await cancelDrone.focus();
          await page.keyboard.press("Enter");
          const confirmOpen = await waitForConfirmDialog(
            page,
            "task-cancel-drone-title",
          );
          const confirmState = await confirmDialogSnapshot(
            page,
            "task-cancel-drone-title",
          );
          checker.check(
            `${label}: cancel drone confirmation opens above Task modal with focus inside`,
            confirmOpen &&
              confirmState.title === "Cancel this Drone?",
            JSON.stringify(confirmState),
          );
          await page.keyboard.press("Escape");
          const confirmClosed = await waitForConfirmDialogClosed(
            page,
            "task-cancel-drone-title",
          );
          const taskStillOpenAfterCancel = await taskModalPresentAndVisible(
            page,
          );
          const focusAfterCancelConfirm = await waitForActiveElement(
            page,
            (info) => info.hasCancelDrone && info.insideTaskModal,
          );
          checker.check(
            `${label}: Escape closes only cancel drone confirmation`,
            confirmClosed &&
              taskStillOpenAfterCancel &&
              (await page.locator(TASK_MODAL).count()) === 1,
            JSON.stringify({
              confirmClosed,
              taskStillOpenAfterCancel,
              taskModalCount: await page.locator(TASK_MODAL).count(),
            }),
          );
          checker.check(
            `${label}: cancel drone confirmation Escape restores focus to its trigger`,
            focusAfterCancelConfirm.hasCancelDrone &&
              focusAfterCancelConfirm.insideTaskModal,
            JSON.stringify(focusAfterCancelConfirm),
          );
        }
        await waitForModalFocus(page);
        await page.keyboard.press("Escape");
        const droneModalClosed = await waitForAbsent(page, TASK_MODAL, 3000);
        checker.check(
          `${label}: active-drone Task modal closes on Escape`,
          droneModalClosed,
          "Task modal still present after Escape",
        );
      }

      // Ready task: enabled drop confirmation, then scoped Cards tab modal.
      const readyFilter = await selectFilter(page, "ready");
      checker.check(
        `${label}: ready filter active`,
        readyFilter,
        "ready filter aria-pressed never became true",
      );
      await waitForVisible(
        page,
        `button[data-task-id="${BLOCKER_TASK_ID}"]`,
        8000,
      );
      const readyRow = await rowSelectionInfo(page, BLOCKER_TASK_ID);
      checker.check(
        `${label}: ready task row shows Ready status affordance`,
        readyRow.exists &&
          readyRow.statusText === "Ready" &&
          readyRow.filterState === "ready" &&
          !readyRow.selected,
        JSON.stringify(readyRow),
      );
      const readyOpened = await openTaskRow(
        page,
        BLOCKER_TASK_ID,
        BLOCKER_TASK_TITLE,
      );
      checker.check(
        `${label}: ready task opens in the Task modal`,
        readyOpened.modalOpen,
        JSON.stringify(readyOpened),
      );
      if (!readyOpened.modalOpen) {
        return;
      }

      const droppedButton = page
        .locator(`${TASK_MODAL} [data-task-settle-dropped]`)
        .first();
      const droppedReady =
        (await droppedButton.count()) === 1 &&
        (await droppedButton.isVisible()) &&
        !(await droppedButton.isDisabled());
      checker.check(
        `${label}: gate-free task has enabled settle dropped action`,
        droppedReady,
        "missing or disabled [data-task-settle-dropped] on ready task",
      );
      if (droppedReady) {
        await droppedButton.focus();
        await page.keyboard.press("Enter");
        const dropConfirmOpen = await waitForConfirmDialog(
          page,
          "task-drop-confirm-title",
        );
        const dropConfirmState = await confirmDialogSnapshot(
          page,
          "task-drop-confirm-title",
        );
        checker.check(
          `${label}: drop confirmation opens above Task modal with focus inside`,
          dropConfirmOpen && dropConfirmState.title === "Drop this Task?",
          JSON.stringify(dropConfirmState),
        );
        await page.keyboard.press("Escape");
        const dropConfirmClosed = await waitForConfirmDialogClosed(
          page,
          "task-drop-confirm-title",
        );
        const taskStillOpenAfterDrop = await taskModalPresentAndVisible(page);
        const focusAfterDropConfirm = await waitForActiveElement(
          page,
          (info) => info.hasDropped && info.insideTaskModal,
        );
        checker.check(
          `${label}: Escape closes only drop confirmation`,
          dropConfirmClosed &&
            taskStillOpenAfterDrop &&
            (await page.locator(TASK_MODAL).count()) === 1,
          JSON.stringify({
            dropConfirmClosed,
            taskStillOpenAfterDrop,
            taskModalCount: await page.locator(TASK_MODAL).count(),
          }),
        );
        checker.check(
          `${label}: drop confirmation Escape restores focus to its trigger`,
          focusAfterDropConfirm.hasDropped &&
            focusAfterDropConfirm.insideTaskModal,
          JSON.stringify(focusAfterDropConfirm),
        );
      }

      // Task Cards tab opens a Card modal above the Task modal.
      const cardsTab = page.locator(`${TASK_MODAL} [data-task-tab="cards"]`).first();
      await cardsTab.click();
      const cardsTabReady = await waitForCondition(page, async () => {
        const selected = await cardsTab.getAttribute("aria-selected");
        const panel = page
          .locator(`${TASK_MODAL} [data-task-panel="cards"]`)
          .first();
        const rows = page.locator(`${TASK_MODAL} [data-task-card-row]`);
        return (
          selected === "true" &&
          (await panel.count()) === 1 &&
          (await panel.isVisible()) &&
          (await rows.count()) > 0 &&
          (await rows.first().isVisible())
        );
      }, 8000);
      checker.check(
        `${label}: Task Cards tab shows scoped card row buttons`,
        cardsTabReady === true,
        "Cards tab panel or [data-task-card-row] buttons missing",
      );
      if (cardsTabReady === true) {
        const cardRow = page.locator(`${TASK_MODAL} [data-task-card-row]`).first();
        const cardId = await cardRow.getAttribute("data-task-card-row");
        checker.check(
          `${label}: scoped card row exposes a card id`,
          typeof cardId === "string" && cardId.length > 0,
          JSON.stringify({ cardId }),
        );
        if (typeof cardId === "string" && cardId.length > 0) {
          await cardRow.click();
          const cardModalOpen = await waitForCardModal(page, cardId, true);
          const cardState = await cardModalState(page, cardId);
          checker.check(
            `${label}: card modal opens above Task modal with Task modal inert`,
            cardModalOpen &&
              (await page.locator(CARD_MODAL).count()) === 1 &&
              (await page.locator(TASK_MODAL).count()) === 1,
            JSON.stringify(cardState),
          );

          await page.keyboard.press("Escape");
          const cardClosedByEscape = await waitForAbsent(page, CARD_MODAL, 3000);
          const taskOpenAfterCardEscape = await taskModalPresentAndVisible(page);
          const focusAfterCardEscape = await waitForActiveElement(
            page,
            (info) => info.tag === "BUTTON" && info.cardRow === cardId,
          );
          checker.check(
            `${label}: Escape closes only Card modal and leaves Task modal open`,
            cardClosedByEscape &&
              taskOpenAfterCardEscape &&
              (await page.locator(TASK_MODAL).count()) === 1,
            JSON.stringify({
              cardClosedByEscape,
              taskOpenAfterCardEscape,
              taskModalCount: await page.locator(TASK_MODAL).count(),
            }),
          );
          checker.check(
            `${label}: Card modal Escape returns focus to the card row`,
            focusAfterCardEscape.tag === "BUTTON" &&
              focusAfterCardEscape.cardRow === cardId &&
              focusAfterCardEscape.insideTaskModal,
            JSON.stringify(focusAfterCardEscape),
          );

          if (cardClosedByEscape && taskOpenAfterCardEscape) {
            const cardRowAgain = page
              .locator(`${TASK_MODAL} [data-task-card-row="${cardId}"]`)
              .first();
            await cardRowAgain.click();
            const cardReopened = await waitForCardModal(page, cardId, true);
            checker.check(
              `${label}: card modal reopens from card row`,
              cardReopened,
              JSON.stringify(await cardModalState(page, cardId)),
            );
            if (cardReopened) {
              const cardClose = page
                .locator(`${CARD_MODAL} ${CLOSE_SELECTOR}`)
                .first();
              await cardClose.click();
              const cardClosedByControl = await waitForAbsent(
                page,
                CARD_MODAL,
                3000,
              );
              const taskOpenAfterCardClose =
                await taskModalPresentAndVisible(page);
              const focusAfterCardClose = await waitForActiveElement(
                page,
                (info) => info.tag === "BUTTON" && info.cardRow === cardId,
              );
              checker.check(
                `${label}: Card modal close control dismisses only Card modal`,
                cardClosedByControl &&
                  taskOpenAfterCardClose &&
                  (await page.locator(TASK_MODAL).count()) === 1,
                JSON.stringify({
                  cardClosedByControl,
                  taskOpenAfterCardClose,
                  taskModalCount: await page.locator(TASK_MODAL).count(),
                }),
              );
              checker.check(
                `${label}: Card modal close returns focus to the card row`,
                focusAfterCardClose.tag === "BUTTON" &&
                  focusAfterCardClose.cardRow === cardId &&
                  focusAfterCardClose.insideTaskModal,
                JSON.stringify(focusAfterCardClose),
              );
            }
          }
        }
      }

      await closeTaskModal(page);
      checker.check(
        `${label}: Task modal closes cleanly at scenario end`,
        (await page.locator(TASK_MODAL).count()) === 0,
        "Task modal still present at scenario end",
      );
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
