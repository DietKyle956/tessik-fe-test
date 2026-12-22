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

interface SettingsSnapshot {
  stageRect: Rect | null;
  stageContentWidth: number;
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
}

type ViewportSize = { width: number; height: number };

const MODEL_ROLES = [
  "mind",
  "drone",
  "special_circumstances",
  "sub_mind",
] as const;

const DESKTOP_VIEWPORTS: readonly ViewportSize[] = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1600, height: 900 },
];

const NARROW_VIEWPORT: ViewportSize = { width: 1024, height: 768 };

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
  if (size === null || size.width > 1180) {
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
  if (viewport.width <= 1180) {
    await closeNarrowSheetIfOpen(page);
  }
  await page
    .locator('button[data-shell-destination="settings"]')
    .first()
    .click();
  const stageVisible = await waitForVisible(page, "[data-settings-stage]", 10000);
  if (!stageVisible) {
    return false;
  }
  if (viewport.width <= 1180) {
    const drawerOpen = await waitForCondition(
      page,
      async () =>
        (await page.evaluate(
          () =>
            document.querySelector(".app")?.getAttribute("data-content-rail") ===
            "open",
        )) === true,
      1500,
    );
    if (drawerOpen === null) {
      const toggle = page.locator("[data-content-toggle]").first();
      if ((await toggle.count()) > 0) {
        await toggle.click();
      }
      await waitForCondition(
        page,
        async () =>
          (await page.evaluate(
            () =>
              document.querySelector(".app")?.getAttribute("data-content-rail") ===
              "open",
          )) === true,
        3000,
      );
    }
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

    return {
      stageRect: toRect(stage),
      stageContentWidth,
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
    };
  });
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

function checkFieldStackedLayout(
  checker: Checker,
  label: string,
  snapshot: SettingsSnapshot,
): void {
  const rects = snapshot.fields.map((field) => field.rect);
  const allPresent = rects.length >= 2 && rects.every((rect) => rect !== null);
  const first = rects[0] ?? null;
  const sharedLeft =
    allPresent &&
    first !== null &&
    rects.every(
      (rect) =>
        rect !== null && Math.abs(rect.left - first.left) <= GEOMETRY_TOLERANCE,
    );
  let increasingTop = true;
  for (let index = 1; index < rects.length; index += 1) {
    const previous = rects[index - 1];
    const current = rects[index];
    if (
      previous === null ||
      current === null ||
      current.top <= previous.top + 1
    ) {
      increasingTop = false;
    }
  }
  checker.check(
    `${label}: editor fields stack in one column`,
    allPresent && sharedLeft && increasingTop,
    JSON.stringify(rects),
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
      checker.check(`${label}: settings stage ready with drawer open`, opened);
      if (!opened) {
        return;
      }
      const drawerState = await waitForCondition(page, async () => {
        const state = await page.evaluate(() => ({
          contentRail: document
            .querySelector(".app")
            ?.getAttribute("data-content-rail"),
          panelVisible: (() => {
            const panel = document.querySelector(".settings-panel");
            if (!(panel instanceof HTMLElement)) {
              return false;
            }
            const rect = panel.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          })(),
        }));
        return state.contentRail === "open" && state.panelVisible
          ? state
          : null;
      }, 4000);
      checker.check(
        `${label}: content drawer is open`,
        drawerState !== null,
        JSON.stringify(drawerState),
      );
      if (drawerState === null) {
        return;
      }

      const modelRolesReady = await openModelRolesSection(page);
      checker.check(`${label}: model roles section opens`, modelRolesReady);
      if (!modelRolesReady) {
        return;
      }

      const stackedSnapshot = await waitForCondition(page, async () => {
        const next = await measureSettings(page);
        return next.fields.length >= 2 &&
          next.fields.every((field) => field.rect !== null)
          ? next
          : null;
      }, 4000);
      if (stackedSnapshot === null) {
        checker.fail(
          `${label}: editor fields rendered`,
          "model role editor fields were not measurable",
        );
        return;
      }
      checkFieldStackedLayout(checker, label, stackedSnapshot);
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
