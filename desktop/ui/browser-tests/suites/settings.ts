import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import type {
  AppPageHandle,
  AppPageOptions,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
  SuiteReport,
} from "../lib/types";

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface RoleRowSnapshot {
  role: string | null;
  pressed: boolean;
  visible: boolean;
  rect: Rect | null;
  name: string;
  provider: string;
  providerFound: boolean;
  model: string;
  modelFound: boolean;
  thinkingFound: boolean;
  thinking: string;
}

interface FieldSnapshot {
  rect: Rect | null;
}

interface DockedRailSnapshot {
  contentRailState: string | null;
  railFound: boolean;
  railRole: string | null;
  railAriaModal: string | null;
  sheetClosePresent: boolean;
  contentToggleVisible: boolean;
  panelVisible: boolean;
}

interface SettingsSnapshot {
  stageRect: Rect | null;
  stageContentWidth: number;
  activeDestination: string | null;
  settingsOpen: string | null;
  modalRole: string | null;
  modalAriaModal: string | null;
  modalLabelledBy: string | null;
  modalHeadingText: string;
  closeButtonPresent: boolean;
  layerRect: Rect | null;
  modalPanelRect: Rect | null;
  shellStageRect: Rect | null;
  sheetRect: Rect | null;
  headerRect: Rect | null;
  navRailRect: Rect | null;
  contentRailWidth: number;
  tablist: {
    found: boolean;
    role: string | null;
    ariaOrientation: string | null;
    ariaLabel: string | null;
    display: string;
    flexDirection: string;
    rect: Rect | null;
  };
  panel: {
    found: boolean;
    rect: Rect | null;
  };
  rowsGroup: {
    found: boolean;
    role: string | null;
    ariaLabel: string | null;
    rect: Rect | null;
  };
  rows: RoleRowSnapshot[];
  editorCount: number;
  editorRole: string | null;
  editorRect: Rect | null;
  fields: FieldSnapshot[];
  providerDisabled: boolean;
  thinkingFieldPresent: boolean;
  saveButtonPresent: boolean;
  docked: DockedRailSnapshot;
}

type ViewportSize = { width: number; height: number };

const MODEL_ROLES = [
  "mind",
  "drone",
  "special_circumstances",
  "sub_mind",
] as const;

const DESKTOP_VIEWPORTS: readonly ViewportSize[] = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
];

const NARROW_VIEWPORT: ViewportSize = { width: 820, height: 768 };
const NARROW_VIEWPORT_MAX_WIDTH = 860;

const WAIT_TIMEOUT_MS = 5000;
const GEOMETRY_TOLERANCE = 2;
const COMPACT_ROW_MAX_HEIGHT = 72;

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

async function closeNarrowSheetIfOpen(page: Page): Promise<void> {
  const size = page.viewportSize();
  if (size === null || size.width > 860) {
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
    const closed = await page.evaluate(() => {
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
    return closed === true;
  });
  await page.waitForTimeout(30);
}

async function ensureSettingsOpen(
  page: Page,
  viewport: ViewportSize,
): Promise<boolean> {
  if (viewport.width <= 860) {
    await closeNarrowSheetIfOpen(page);
  }
  await page
    .locator('button[data-shell-destination="settings"]')
    .first()
    .click();
  const modalVisible = await waitForVisible(
    page,
    "[data-settings-modal] [data-settings-stage]",
    10000,
  );
  if (!modalVisible) {
    return false;
  }
  await waitForNoSelector(page, "[data-settings-loading]", 8000);
  const tabCount = await page.locator("[data-settings-tab]").count();
  return tabCount === 6;
}

async function openModelRolesSection(page: Page): Promise<boolean> {
  const tab = page.locator('[data-settings-tab="modelRoles"]').first();
  if ((await tab.count()) === 0) {
    return false;
  }
  await tab.click();
  const ready = await waitForCondition(page, async () => {
    const panel = page.locator('[data-settings-panel="modelRoles"]').first();
    if ((await panel.count()) === 0 || !(await panel.isVisible())) {
      return false;
    }
    const rows = await page.locator("[data-settings-model-role-row]").count();
    const editors = await page.locator("[data-settings-model-role]").count();
    return rows === MODEL_ROLES.length && editors === 1;
  }, 8000);
  return ready === true;
}

async function measureSettings(page: Page): Promise<SettingsSnapshot> {
  return await page.evaluate((): SettingsSnapshot => {
    const toRect = (el: Element | null): Rect | null => {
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
        Number.parseFloat(style.opacity) > 0
      );
    };
    const text = (el: Element | null): string =>
      el === null ? "" : (el.textContent ?? "").trim();

    const stage = document.querySelector(".settings-stage");
    const stageElement = stage instanceof HTMLElement ? stage : null;
    let stageContentWidth = 0;
    if (stageElement !== null) {
      const style = window.getComputedStyle(stageElement);
      const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
      const paddingRight = Number.parseFloat(style.paddingRight) || 0;
      stageContentWidth = stageElement.clientWidth - paddingLeft - paddingRight;
    }

    const tablist = document.querySelector(".settings-subnav");
    const tablistStyle =
      tablist instanceof HTMLElement ? window.getComputedStyle(tablist) : null;
    const panel = document.querySelector(".settings-panel");
    const rowsGroup = document.querySelector(".settings-model-role-rows");

    const rows: RoleRowSnapshot[] = Array.from(
      document.querySelectorAll("[data-settings-model-role-row]"),
    ).map((row) => {
      const providerEl = row.querySelector(
        '[data-settings-model-summary="provider"]',
      );
      const modelEl = row.querySelector('[data-settings-model-summary="model"]');
      const thinkingEl = row.querySelector(
        '[data-settings-model-summary="thinking"]',
      );
      return {
        role: row.getAttribute("data-settings-model-role-row"),
        pressed: row.getAttribute("aria-pressed") === "true",
        visible: isVisible(row),
        rect: toRect(row),
        name: text(row.querySelector(".settings-model-role-row-name")),
        provider: text(providerEl),
        providerFound: providerEl !== null,
        model: text(modelEl),
        modelFound: modelEl !== null,
        thinkingFound: thinkingEl !== null,
        thinking: text(thinkingEl),
      };
    });

    const editors = Array.from(
      document.querySelectorAll("[data-settings-model-role]"),
    );
    const editor = editors[0] ?? null;
    const providerSelect = editor?.querySelector(
      "[data-settings-model-provider]",
    );
    const fields: FieldSnapshot[] = Array.from(
      editor?.querySelectorAll(".settings-model-role-fields > .settings-field") ??
        [],
    ).map((field) => ({ rect: toRect(field) }));

    const app = document.querySelector(".app");
    const rail = document.querySelector(".shell-content-rail");
    const contentToggle = document.querySelector("[data-content-toggle]");
    const sheetClose = document.querySelector("[data-sheet-close]");
    const modal = document.querySelector("[data-settings-modal]");
    const layer = document.querySelector("[data-settings-modal-layer]");
    const modalHeading = document.querySelector("#settings-modal-title");

    return {
      stageRect: toRect(stage),
      stageContentWidth,
      activeDestination: app?.getAttribute("data-active-destination") ?? null,
      settingsOpen: app?.getAttribute("data-settings-open") ?? null,
      modalRole: modal?.getAttribute("role") ?? null,
      modalAriaModal: modal?.getAttribute("aria-modal") ?? null,
      modalLabelledBy: modal?.getAttribute("aria-labelledby") ?? null,
      modalHeadingText: text(modalHeading),
      closeButtonPresent:
        document.querySelector("[data-settings-modal-close]") !== null,
      layerRect: toRect(layer),
      modalPanelRect: toRect(modal),
      shellStageRect: toRect(document.querySelector(".shell-stage")),
      sheetRect: toRect(document.querySelector(".shell-content-sheet")),
      headerRect: toRect(document.querySelector(".shell-header")),
      navRailRect: toRect(document.querySelector(".shell-rail")),
      contentRailWidth: rail instanceof HTMLElement ? rail.getBoundingClientRect().width : 0,
      tablist: {
        found: tablist !== null,
        role: tablist?.getAttribute("role") ?? null,
        ariaOrientation: tablist?.getAttribute("aria-orientation") ?? null,
        ariaLabel: tablist?.getAttribute("aria-label") ?? null,
        display: tablistStyle?.display ?? "",
        flexDirection: tablistStyle?.flexDirection ?? "",
        rect: toRect(tablist),
      },
      panel: {
        found: panel !== null,
        rect: toRect(panel),
      },
      rowsGroup: {
        found: rowsGroup !== null,
        role: rowsGroup?.getAttribute("role") ?? null,
        ariaLabel: rowsGroup?.getAttribute("aria-label") ?? null,
        rect: toRect(rowsGroup),
      },
      rows,
      editorCount: editors.length,
      editorRole: editor?.getAttribute("data-settings-model-role") ?? null,
      editorRect: toRect(editor),
      fields,
      providerDisabled:
        providerSelect !== null &&
        (providerSelect.hasAttribute("disabled") ||
          ((providerSelect instanceof HTMLSelectElement ||
            providerSelect instanceof HTMLButtonElement) &&
            providerSelect.disabled)),
      thinkingFieldPresent:
        editor !== null &&
        editor.querySelector("[data-settings-model-thinking]") !== null,
      saveButtonPresent:
        editor !== null &&
        editor.querySelector("[data-settings-model-save]") !== null,
      docked: {
        contentRailState: app?.getAttribute("data-content-rail") ?? null,
        railFound: rail !== null,
        railRole: rail?.getAttribute("role") ?? null,
        railAriaModal: rail?.getAttribute("aria-modal") ?? null,
        sheetClosePresent: sheetClose !== null,
        contentToggleVisible: isVisible(contentToggle),
        panelVisible: isVisible(panel),
      },
    };
  });
}

interface RoleSummaryState {
  pressed: boolean;
  provider: string;
  model: string;
  thinking: string | null;
}

interface ModelRoleEditorState {
  role: string | null;
  provider: string;
  providerDisabled: boolean;
  modelId: string;
  thinkingPresent: boolean;
  thinkingLevel: string | null;
  savePresent: boolean;
  saveDisabled: boolean;
  feedback: string;
  summaries: Record<string, RoleSummaryState>;
}

async function readModelRoleEditorState(
  page: Page,
): Promise<ModelRoleEditorState> {
  return await page.evaluate((): ModelRoleEditorState => {
    const text = (el: Element | null | undefined): string =>
      el === null || el === undefined ? "" : (el.textContent ?? "").trim();
    const editor = document.querySelector("[data-settings-model-role]");
    const providerEl = editor?.querySelector(
      "[data-settings-model-provider]",
    );
    const modelEl = editor?.querySelector("[data-settings-model-id]");
    const thinkingEl = editor?.querySelector(
      "[data-settings-model-thinking]",
    );
    const saveEl = editor?.querySelector("[data-settings-model-save]");
    const feedbackEl = editor?.querySelector(".settings-feedback");

    const summaries: Record<string, RoleSummaryState> = {};
    for (const row of Array.from(
      document.querySelectorAll("[data-settings-model-role-row]"),
    )) {
      const role = row.getAttribute("data-settings-model-role-row");
      if (role === null) {
        continue;
      }
      const thinkingSummary = row.querySelector(
        '[data-settings-model-summary="thinking"]',
      );
      summaries[role] = {
        pressed: row.getAttribute("aria-pressed") === "true",
        provider: text(
          row.querySelector('[data-settings-model-summary="provider"]'),
        ),
        model: text(row.querySelector('[data-settings-model-summary="model"]')),
        thinking:
          thinkingSummary === null ? null : text(thinkingSummary),
      };
    }

    return {
      role: editor?.getAttribute("data-settings-model-role") ?? null,
      provider:
        providerEl instanceof HTMLSelectElement ? providerEl.value : "",
      providerDisabled:
        providerEl instanceof HTMLSelectElement
          ? providerEl.disabled || providerEl.hasAttribute("disabled")
          : false,
      modelId: modelEl instanceof HTMLInputElement ? modelEl.value : "",
      thinkingPresent: thinkingEl !== null,
      thinkingLevel:
        thinkingEl instanceof HTMLSelectElement ? thinkingEl.value : null,
      savePresent: saveEl !== null,
      saveDisabled:
        saveEl instanceof HTMLButtonElement
          ? saveEl.disabled || saveEl.hasAttribute("disabled")
          : false,
      feedback: text(feedbackEl),
      summaries,
    };
  });
}

async function waitForModelRoleEditorState(
  page: Page,
  predicate: (state: ModelRoleEditorState) => boolean,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<ModelRoleEditorState | null> {
  return await waitForCondition(page, async () => {
    const state = await readModelRoleEditorState(page);
    return predicate(state) ? state : null;
  }, timeoutMs);
}

function checkSubnavLayout(
  checker: Checker,
  label: string,
  snapshot: SettingsSnapshot,
): void {
  checker.check(
    `${label}: subnav is a horizontal tablist`,
    snapshot.tablist.found &&
      snapshot.tablist.role === "tablist" &&
      snapshot.tablist.ariaOrientation === "horizontal" &&
      snapshot.tablist.ariaLabel !== null &&
      snapshot.tablist.ariaLabel.length > 0 &&
      snapshot.tablist.display === "flex" &&
      snapshot.tablist.flexDirection === "row",
    JSON.stringify(snapshot.tablist),
  );
  checker.check(
    `${label}: subnav sits above the panel`,
    snapshot.tablist.rect !== null &&
      snapshot.panel.rect !== null &&
      snapshot.tablist.rect.bottom <=
        snapshot.panel.rect.top + GEOMETRY_TOLERANCE,
    JSON.stringify({
      tablist: snapshot.tablist.rect,
      panel: snapshot.panel.rect,
    }),
  );
  checker.check(
    `${label}: panel spans stage content width`,
    snapshot.panel.found &&
      snapshot.panel.rect !== null &&
      snapshot.stageContentWidth > 0 &&
      Math.abs(
        snapshot.panel.rect.width - snapshot.stageContentWidth,
      ) <= GEOMETRY_TOLERANCE,
    JSON.stringify({
      panelWidth: snapshot.panel.rect?.width ?? null,
      stageContentWidth: snapshot.stageContentWidth,
      stageRect: snapshot.stageRect,
    }),
  );
}

function checkModelRoleRows(
  checker: Checker,
  label: string,
  snapshot: SettingsSnapshot,
): void {
  const roles = snapshot.rows.map((row) => row.role);
  checker.check(
    `${label}: four model role rows in contract order`,
    roles.length === MODEL_ROLES.length &&
      MODEL_ROLES.every((role, index) => roles[index] === role),
    JSON.stringify(roles),
  );
  checker.check(
    `${label}: model role rows group has group semantics`,
    snapshot.rowsGroup.found &&
      snapshot.rowsGroup.role === "group" &&
      snapshot.rowsGroup.ariaLabel !== null &&
      snapshot.rowsGroup.ariaLabel.length > 0,
    JSON.stringify(snapshot.rowsGroup),
  );

  for (const row of snapshot.rows) {
    const roleLabel = row.role ?? "unknown";
    checker.check(
      `${label}: ${roleLabel} row is visible and compact`,
      row.visible &&
        row.rect !== null &&
        row.rect.width > 0 &&
        row.rect.height > 0 &&
        row.rect.height <= COMPACT_ROW_MAX_HEIGHT,
      JSON.stringify(row),
    );
    checker.check(
      `${label}: ${roleLabel} row has name, provider, and model summaries`,
      row.name.length > 0 &&
        row.providerFound &&
        row.provider.length > 0 &&
        row.modelFound &&
        row.model.length > 0,
      JSON.stringify(row),
    );
    const expectsThinking = row.role !== "sub_mind";
    checker.check(
      `${label}: ${roleLabel} row ${
        expectsThinking ? "has" : "omits"
      } thinking summary`,
      expectsThinking
        ? row.thinkingFound && row.thinking.length > 0
        : !row.thinkingFound,
      JSON.stringify(row),
    );
  }

  let rowsNonOverlapping = true;
  for (let index = 1; index < snapshot.rows.length; index += 1) {
    const previous = snapshot.rows[index - 1].rect;
    const current = snapshot.rows[index].rect;
    if (
      previous === null ||
      current === null ||
      previous.bottom > current.top + GEOMETRY_TOLERANCE
    ) {
      rowsNonOverlapping = false;
    }
  }
  checker.check(
    `${label}: model role rows do not overlap`,
    rowsNonOverlapping,
    JSON.stringify(snapshot.rows.map((row) => row.rect)),
  );

  const pressed = snapshot.rows.filter((row) => row.pressed);
  checker.check(
    `${label}: exactly one model role row is pressed initially (mind)`,
    pressed.length === 1 && pressed[0].role === "mind",
    JSON.stringify(snapshot.rows.map((row) => ({ role: row.role, pressed: row.pressed }))),
  );

  checker.check(
    `${label}: rows sit above the single editor`,
    snapshot.editorCount === 1 &&
      snapshot.rowsGroup.rect !== null &&
      snapshot.editorRect !== null &&
      snapshot.rowsGroup.rect.bottom <=
        snapshot.editorRect.top + GEOMETRY_TOLERANCE,
    JSON.stringify({
      editorCount: snapshot.editorCount,
      rowsGroup: snapshot.rowsGroup.rect,
      editor: snapshot.editorRect,
    }),
  );
  checker.check(
    `${label}: editor opens on mind role`,
    snapshot.editorRole === "mind",
    JSON.stringify({ editorRole: snapshot.editorRole }),
  );
}

function checkFieldRowLayout(
  checker: Checker,
  label: string,
  snapshot: SettingsSnapshot,
): void {
  const rects = snapshot.fields.map((field) => field.rect);
  const allPresent = rects.length >= 2 && rects.every((rect) => rect !== null);
  const first = rects[0] ?? null;
  const sharedTop =
    allPresent &&
    first !== null &&
    rects.every(
      (rect) =>
        rect !== null && Math.abs(rect.top - first.top) <= GEOMETRY_TOLERANCE,
    );
  let increasingLeft = true;
  for (let index = 1; index < rects.length; index += 1) {
    const previous = rects[index - 1];
    const current = rects[index];
    if (
      previous === null ||
      current === null ||
      current.left <= previous.left + 1
    ) {
      increasingLeft = false;
    }
  }
  checker.check(
    `${label}: editor fields share one row`,
    allPresent && sharedTop && increasingLeft,
    JSON.stringify(rects),
  );
}

function checkDockedRail(
  checker: Checker,
  label: string,
  snapshot: SettingsSnapshot,
): void {
  const docked = snapshot.docked;
  checker.check(
    `${label}: content rail is docked, not an open sheet`,
    docked.contentRailState !== "open" &&
      docked.railFound &&
      docked.railRole !== "dialog" &&
      docked.railAriaModal === null &&
      !docked.sheetClosePresent,
    JSON.stringify(docked),
  );
  checker.check(
    `${label}: content toggle is hidden in docked layout`,
    !docked.contentToggleVisible,
    JSON.stringify({ contentToggleVisible: docked.contentToggleVisible }),
  );
  checker.check(
    `${label}: settings panel is visible`,
    docked.panelVisible,
    JSON.stringify({ panelVisible: docked.panelVisible }),
  );
}

function checkSettingsModal(
  checker: Checker,
  label: string,
  snapshot: SettingsSnapshot,
  viewportWidth: number,
): void {
  checker.check(
    `${label}: Settings opens as a modal dialog`,
    snapshot.modalRole === "dialog" &&
      snapshot.modalAriaModal === "true" &&
      snapshot.modalLabelledBy === "settings-modal-title" &&
      snapshot.modalHeadingText === "Settings" &&
      snapshot.closeButtonPresent &&
      snapshot.settingsOpen === "open" &&
      snapshot.layerRect !== null &&
      snapshot.modalPanelRect !== null,
    JSON.stringify({
      role: snapshot.modalRole,
      ariaModal: snapshot.modalAriaModal,
      labelledBy: snapshot.modalLabelledBy,
      heading: snapshot.modalHeadingText,
      close: snapshot.closeButtonPresent,
      settingsOpen: snapshot.settingsOpen,
      layerRect: snapshot.layerRect,
      panelRect: snapshot.modalPanelRect,
    }),
  );

  const layer = snapshot.layerRect;
  const stage = snapshot.shellStageRect;
  const sheet = snapshot.sheetRect;
  const union =
    stage !== null && sheet !== null
      ? {
          left: Math.min(stage.left, sheet.left),
          top: Math.min(stage.top, sheet.top),
          right: Math.max(stage.right, sheet.right),
          bottom: Math.max(stage.bottom, sheet.bottom),
        }
      : null;
  checker.check(
    `${label}: Settings modal layer covers shell-stage and shell-content-sheet`,
    layer !== null &&
      union !== null &&
      layer.left <= union.left + GEOMETRY_TOLERANCE &&
      layer.top <= union.top + GEOMETRY_TOLERANCE &&
      layer.right >= union.right - GEOMETRY_TOLERANCE &&
      layer.bottom >= union.bottom - GEOMETRY_TOLERANCE,
    JSON.stringify({ layer, union, stage, sheet }),
  );

  const panel = snapshot.modalPanelRect;
  checker.check(
    `${label}: Settings modal panel sits inside the overlay layer`,
    layer !== null &&
      panel !== null &&
      panel.left >= layer.left - GEOMETRY_TOLERANCE &&
      panel.top >= layer.top - GEOMETRY_TOLERANCE &&
      panel.right <= layer.right + GEOMETRY_TOLERANCE &&
      panel.bottom <= layer.bottom + GEOMETRY_TOLERANCE,
    JSON.stringify({ layer, panel }),
  );

  if (viewportWidth > NARROW_VIEWPORT_MAX_WIDTH) {
    const header = snapshot.headerRect;
    const navRail = snapshot.navRailRect;
    checker.check(
      `${label}: desktop Settings modal leaves header and rail outside the scrim`,
      layer !== null &&
        header !== null &&
        navRail !== null &&
        layer.top >= header.bottom - GEOMETRY_TOLERANCE &&
        layer.left >= navRail.right - GEOMETRY_TOLERANCE,
      JSON.stringify({ layer, header, navRail }),
    );
  }

  checker.check(
    `${label}: Settings modal keeps Cards active and its 352px content rail`,
    snapshot.activeDestination === "cards" &&
      Math.abs(snapshot.contentRailWidth - 352) <= GEOMETRY_TOLERANCE,
    JSON.stringify({
      activeDestination: snapshot.activeDestination,
      contentRailWidth: snapshot.contentRailWidth,
    }),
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
      `settings ${label}: tolerated ${tolerated} sandbox noise error(s)`,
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

async function runDesktopViewportChecks(
  context: BrowserSuiteContext,
  checker: Checker,
  viewport: ViewportSize,
): Promise<void> {
  const label = `settings ${viewport.width}x${viewport.height}`;
  await withApp(
    context,
    checker,
    label,
    { viewport },
    async ({ page }) => {
      const opened = await ensureSettingsOpen(page, viewport);
      checker.check(`${label}: settings stage ready`, opened);
      if (!opened) {
        return;
      }

      const modelRolesReady = await openModelRolesSection(page);
      checker.check(`${label}: model roles section opens`, modelRolesReady);
      if (!modelRolesReady) {
        return;
      }

      const snapshot = await measureSettings(page);
      checkDockedRail(checker, label, snapshot);
      checkSettingsModal(checker, label, snapshot, viewport.width);
      checkSubnavLayout(checker, label, snapshot);
      checkModelRoleRows(checker, label, snapshot);
      checkFieldRowLayout(checker, label, snapshot);
      checker.check(
        `${label}: single model role editor renders`,
        snapshot.editorCount === 1,
        `editorCount=${snapshot.editorCount}`,
      );

      if (viewport.width !== DESKTOP_VIEWPORTS[0].width) {
        return;
      }

      // Exercise active editor switching once on the smallest desktop viewport.
      const droneRow = page
        .locator('[data-settings-model-role-row="drone"]')
        .first();
      await droneRow.click();
      const droneSnapshot = await waitForCondition(page, async () => {
        const next = await measureSettings(page);
        const pressed = next.rows.filter((row) => row.pressed);
        if (
          next.editorCount === 1 &&
          next.editorRole === "drone" &&
          pressed.length === 1 &&
          pressed[0].role === "drone"
        ) {
          return next;
        }
        return null;
      }, 4000);
      checker.check(
        `${label}: clicking Drone moves aria-pressed and renders the Drone editor`,
        droneSnapshot !== null &&
          droneSnapshot.editorCount === 1 &&
          droneSnapshot.editorRole === "drone" &&
          droneSnapshot.rows.filter((row) => row.pressed).length === 1 &&
          droneSnapshot.rows.find((row) => row.pressed)?.role === "drone" &&
          droneSnapshot.saveButtonPresent,
        JSON.stringify(droneSnapshot?.rows.map((row) => ({ role: row.role, pressed: row.pressed }))) +
          ` editorRole=${String(droneSnapshot?.editorRole ?? null)} editorCount=${String(droneSnapshot?.editorCount ?? null)}`,
      );

      const subMindRow = page
        .locator('[data-settings-model-role-row="sub_mind"]')
        .first();
      await subMindRow.click();
      const subMindSnapshot = await waitForCondition(page, async () => {
        const next = await measureSettings(page);
        const pressed = next.rows.filter((row) => row.pressed);
        if (
          next.editorCount === 1 &&
          next.editorRole === "sub_mind" &&
          pressed.length === 1 &&
          pressed[0].role === "sub_mind"
        ) {
          return next;
        }
        return null;
      }, 4000);
      checker.check(
        `${label}: clicking Sub-Mind switches editor with disabled provider and no thinking field`,
        subMindSnapshot !== null &&
          subMindSnapshot.editorCount === 1 &&
          subMindSnapshot.editorRole === "sub_mind" &&
          subMindSnapshot.providerDisabled &&
          !subMindSnapshot.thinkingFieldPresent &&
          subMindSnapshot.saveButtonPresent,
        JSON.stringify({
          editorRole: subMindSnapshot?.editorRole ?? null,
          editorCount: subMindSnapshot?.editorCount ?? null,
          providerDisabled: subMindSnapshot?.providerDisabled ?? null,
          thinkingFieldPresent:
            subMindSnapshot?.thinkingFieldPresent ?? null,
          saveButtonPresent: subMindSnapshot?.saveButtonPresent ?? null,
        }),
      );

      // Exercise Save role dirty-gating on the active Model role editor.
      const mindRow = page
        .locator('[data-settings-model-role-row="mind"]')
        .first();
      const droneRowAgain = page
        .locator('[data-settings-model-role-row="drone"]')
        .first();
      const subMindRowAgain = page
        .locator('[data-settings-model-role-row="sub_mind"]')
        .first();
      const activeEditor = page.locator("[data-settings-model-role]").first();
      const activeProvider = activeEditor
        .locator("select[data-settings-model-provider]")
        .first();
      const activeModel = activeEditor
        .locator("input[data-settings-model-id]")
        .first();
      const activeThinking = activeEditor
        .locator("select[data-settings-model-thinking]")
        .first();
      const activeSave = activeEditor
        .locator("[data-settings-model-save]")
        .first();

      await mindRow.click();
      const initialMind = await waitForModelRoleEditorState(
        page,
        (state) => state.role === "mind",
      );
      checker.check(
        `${label}: Save role disabled initially on unchanged mind editor`,
        initialMind !== null &&
          initialMind.provider === "deepseek" &&
          initialMind.modelId === "deepseek-v4-flash" &&
          initialMind.thinkingLevel === "high" &&
          initialMind.savePresent &&
          initialMind.saveDisabled,
        JSON.stringify(initialMind),
      );

      await activeThinking.selectOption("low");
      const thinkingLow = await waitForModelRoleEditorState(
        page,
        (state) => state.thinkingLevel === "low" && !state.saveDisabled,
      );
      checker.check(
        `${label}: changing thinking level enables Save role`,
        thinkingLow !== null && !thinkingLow.saveDisabled,
        JSON.stringify(thinkingLow),
      );
      await activeThinking.selectOption("high");
      const thinkingRestored = await waitForModelRoleEditorState(
        page,
        (state) => state.thinkingLevel === "high" && state.saveDisabled,
      );
      checker.check(
        `${label}: restoring thinking level disables Save role`,
        thinkingRestored !== null && thinkingRestored.saveDisabled,
        JSON.stringify(thinkingRestored),
      );

      await activeModel.fill("deepseek-v4-other");
      const modelChanged = await waitForModelRoleEditorState(
        page,
        (state) =>
          state.modelId === "deepseek-v4-other" && !state.saveDisabled,
      );
      checker.check(
        `${label}: changing model id enables Save role`,
        modelChanged !== null && !modelChanged.saveDisabled,
        JSON.stringify(modelChanged),
      );
      await activeModel.fill("deepseek-v4-flash");
      const modelRestored = await waitForModelRoleEditorState(
        page,
        (state) =>
          state.modelId === "deepseek-v4-flash" && state.saveDisabled,
      );
      checker.check(
        `${label}: restoring model id disables Save role`,
        modelRestored !== null && modelRestored.saveDisabled,
        JSON.stringify(modelRestored),
      );

      await activeProvider.selectOption("zai");
      const providerChanged = await waitForModelRoleEditorState(
        page,
        (state) =>
          state.provider === "zai" &&
          state.modelId === "glm-5.3-flashx" &&
          !state.saveDisabled,
      );
      checker.check(
        `${label}: changing provider resets model and enables Save role`,
        providerChanged !== null && !providerChanged.saveDisabled,
        JSON.stringify(providerChanged),
      );

      await droneRowAgain.click();
      await waitForModelRoleEditorState(
        page,
        (state) => state.role === "drone",
      );
      await mindRow.click();
      const mindAfterSwitch = await waitForModelRoleEditorState(
        page,
        (state) =>
          state.role === "mind" &&
          state.provider === "deepseek" &&
          state.modelId === "deepseek-v4-flash" &&
          state.thinkingLevel === "high" &&
          state.saveDisabled,
      );
      checker.check(
        `${label}: switching roles resets dirty mind editor and disables Save role`,
        mindAfterSwitch !== null && mindAfterSwitch.saveDisabled,
        JSON.stringify(mindAfterSwitch),
      );

      await activeProvider.selectOption("zai");
      const dirtyMind = await waitForModelRoleEditorState(
        page,
        (state) =>
          state.role === "mind" &&
          state.provider === "zai" &&
          state.modelId === "glm-5.3-flashx" &&
          !state.saveDisabled,
      );
      checker.check(
        `${label}: dirty mind editor enables Save role before saving`,
        dirtyMind !== null && !dirtyMind.saveDisabled,
        JSON.stringify(dirtyMind),
      );
      await activeSave.click();
      const savedMind = await waitForModelRoleEditorState(
        page,
        (state) =>
          state.saveDisabled && state.feedback === "Role updated.",
      );
      checker.check(
        `${label}: saving mind role disables Save role and shows feedback`,
        savedMind !== null &&
          savedMind.saveDisabled &&
          savedMind.feedback === "Role updated." &&
          savedMind.summaries.mind?.provider === "z.AI" &&
          savedMind.summaries.mind?.model === "glm-5.3-flashx",
        JSON.stringify(savedMind),
      );

      await droneRowAgain.click();
      await waitForModelRoleEditorState(
        page,
        (state) => state.role === "drone",
      );
      await mindRow.click();
      const mindAfterSavedSwitch = await waitForModelRoleEditorState(
        page,
        (state) =>
          state.role === "mind" &&
          state.provider === "zai" &&
          state.modelId === "glm-5.3-flashx" &&
          state.saveDisabled,
      );
      checker.check(
        `${label}: switching away and back preserves saved mind role with Save role disabled`,
        mindAfterSavedSwitch !== null && mindAfterSavedSwitch.saveDisabled,
        JSON.stringify(mindAfterSavedSwitch),
      );

      await subMindRowAgain.click();
      const initialSubMind = await waitForModelRoleEditorState(
        page,
        (state) => state.role === "sub_mind",
      );
      checker.check(
        `${label}: Sub-Mind editor starts clean with locked provider and no thinking field`,
        initialSubMind !== null &&
          initialSubMind.provider === "local_jev" &&
          initialSubMind.providerDisabled &&
          !initialSubMind.thinkingPresent &&
          initialSubMind.modelId === "jev-1.14" &&
          initialSubMind.saveDisabled,
        JSON.stringify(initialSubMind),
      );

      await activeModel.fill("jev-2.0");
      const subMindDirty = await waitForModelRoleEditorState(
        page,
        (state) => state.modelId === "jev-2.0" && !state.saveDisabled,
      );
      checker.check(
        `${label}: changing Sub-Mind model id enables Save role`,
        subMindDirty !== null && !subMindDirty.saveDisabled,
        JSON.stringify(subMindDirty),
      );

      await mindRow.click();
      await waitForModelRoleEditorState(
        page,
        (state) => state.role === "mind",
      );
      await subMindRowAgain.click();
      const subMindAfterSwitch = await waitForModelRoleEditorState(
        page,
        (state) =>
          state.role === "sub_mind" &&
          state.modelId === "jev-1.14" &&
          state.saveDisabled,
      );
      checker.check(
        `${label}: switching roles resets dirty Sub-Mind editor and disables Save role`,
        subMindAfterSwitch !== null && subMindAfterSwitch.saveDisabled,
        JSON.stringify(subMindAfterSwitch),
      );

      await activeModel.fill("jev-2.0");
      await waitForModelRoleEditorState(
        page,
        (state) => state.modelId === "jev-2.0" && !state.saveDisabled,
      );
      await activeSave.click();
      const savedSubMind = await waitForModelRoleEditorState(
        page,
        (state) =>
          state.role === "sub_mind" &&
          state.saveDisabled &&
          state.feedback === "Role updated.",
      );
      checker.check(
        `${label}: saving Sub-Mind role disables Save role and updates summary model`,
        savedSubMind !== null &&
          savedSubMind.saveDisabled &&
          savedSubMind.summaries.sub_mind?.model === "jev-2.0" &&
          savedSubMind.summaries.sub_mind?.provider === "Local JEV" &&
          savedSubMind.summaries.sub_mind?.thinking === null,
        JSON.stringify(savedSubMind),
      );
    },
  );
}

async function runNarrowViewportChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  const label = `settings ${NARROW_VIEWPORT.width}x${NARROW_VIEWPORT.height}`;
  await withApp(
    context,
    checker,
    label,
    { viewport: NARROW_VIEWPORT },
    async ({ page }) => {
      const opened = await ensureSettingsOpen(page, NARROW_VIEWPORT);
      checker.check(`${label}: settings modal ready`, opened);
      if (!opened) {
        return;
      }
      const modalState = await waitForCondition(page, async () => {
        const state = await page.evaluate(() => {
          const layer = document.querySelector("[data-settings-modal-layer]");
          const layerRect =
            layer instanceof HTMLElement ? layer.getBoundingClientRect() : null;
          const panel = document.querySelector(".settings-panel");
          const panelRect =
            panel instanceof HTMLElement ? panel.getBoundingClientRect() : null;
          return {
            contentRail: document
              .querySelector(".app")
              ?.getAttribute("data-content-rail"),
            settingsOpen: document
              .querySelector(".app")
              ?.getAttribute("data-settings-open"),
            layerRect:
              layerRect === null
                ? null
                : {
                    width: layerRect.width,
                    height: layerRect.height,
                  },
            panelVisible:
              panelRect !== null && panelRect.width > 0 && panelRect.height > 0,
          };
        });
        return state.contentRail === "closed" &&
          state.settingsOpen === "open" &&
          state.layerRect !== null &&
          state.layerRect.width >= NARROW_VIEWPORT.width - 1 &&
          state.layerRect.height >= NARROW_VIEWPORT.height - 1 &&
          state.panelVisible
          ? state
          : null;
      }, 4000);
      checker.check(
        `${label}: Settings modal covers the narrow app while the content drawer stays closed`,
        modalState !== null,
        JSON.stringify(modalState),
      );
      if (modalState === null) {
        return;
      }

      const modelRolesReady = await openModelRolesSection(page);
      checker.check(`${label}: model roles section opens`, modelRolesReady);
      if (!modelRolesReady) {
        return;
      }

      const rowSnapshot = await waitForCondition(page, async () => {
        const next = await measureSettings(page);
        return next.fields.length >= 2 &&
          next.fields.every((field) => field.rect !== null)
          ? next
          : null;
      }, 4000);
      if (rowSnapshot === null) {
        checker.fail(
          `${label}: editor fields rendered`,
          "model role editor fields were not measurable",
        );
        return;
      }
      checkSettingsModal(checker, label, rowSnapshot, NARROW_VIEWPORT.width);
      checkSubnavLayout(checker, label, rowSnapshot);
      checkFieldRowLayout(checker, label, rowSnapshot);
    },
  );
}

async function runSettingsChecks(
  context: BrowserSuiteContext,
  checker: Checker,
): Promise<void> {
  for (const viewport of DESKTOP_VIEWPORTS) {
    await runDesktopViewportChecks(context, checker, viewport);
  }
  await runNarrowViewportChecks(context, checker);
}

export const settingsSuite: BrowserSuite = {
  name: "settings",
  async run(context: BrowserSuiteContext): Promise<SuiteReport> {
    const checker = createChecker("settings");
    try {
      await runSettingsChecks(context, checker);
    } catch (error) {
      checker.fail(
        "settings suite unexpected error",
        error instanceof Error ? error.message : String(error),
      );
    }
    return checker.report;
  },
};
