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
const GEOMETRY_TOLERANCE = 2;
const DEFAULT_VIEWPORT = { width: 1440, height: 900 };
const NARROW_SETTINGS_VIEWPORT = { width: 820, height: 768 };
const PREFERENCES_KEY = "tessik.shell.preferences.v1";
const SHORT_CONTENT_WIDTH = 352;
const CONVERSATION_CONTENT_MIN = 440;
const CONVERSATION_CONTENT_MAX = 640;

type WorkspaceView = "cards" | "tasks" | "activity" | "conversation";
type RailPageDestination = "cards" | "tasks" | "activity";

const STAGE_SELECTOR: Record<WorkspaceView, string> = {
  cards: "[data-cards-stage]",
  tasks: "[data-tasks-stage]",
  activity: "[data-activity-stage]",
  conversation: "[data-conversation-stage]",
};

const PRESERVATION_CARD_IDS = {
  open: "0190d8f0-0000-7000-8000-000000000701",
  historyNewest: "0190d8f0-0000-7000-8000-000000000711",
  historyOlder: "0190d8f0-0000-7000-8000-000000000721",
} as const;

const PRESERVATION_CARD_SHA256 =
  "7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069";
const PRESERVATION_CARD_BODY =
  "<p>Review again: check again and retry again.</p>";

interface PreservationCardSeed {
  id: string;
  revisionId: string;
  title: string;
  status: "open" | "answered";
  author: "host" | "mind";
  createdAt: string;
  closedAt?: string;
}

function makePreservationCard(seed: PreservationCardSeed) {
  const closed = seed.closedAt ?? null;
  const snapshot = {
    actions: [],
    answeredAt: seed.status === "answered" ? closed : null,
    author: seed.author,
    createdAt: seed.createdAt,
    currentRevisionId: seed.revisionId,
    droneId: null,
    id: seed.id,
    projectId: SEED_IDS.projectCore,
    readAt: null,
    sessionId: null,
    status: seed.status,
    taskId: SEED_IDS.taskBuild,
    title: seed.title,
    updatedAt: closed ?? seed.createdAt,
    withdrawnAt: null,
  };
  const detail = { ...snapshot, actions: [], evidence: null };
  const revision = {
    body: PRESERVATION_CARD_BODY,
    cardId: seed.id,
    createdAt: seed.createdAt,
    revisionId: seed.revisionId,
    revisionNumber: 1,
    sha256: PRESERVATION_CARD_SHA256,
  };
  return {
    snapshot,
    detail,
    revision,
    revisionKey: `${seed.id}:${seed.revisionId}`,
  };
}

const PRESERVATION_CARDS = [
  makePreservationCard({
    id: PRESERVATION_CARD_IDS.open,
    revisionId: "0190d8f0-0000-7000-8000-000000000702",
    title: "Open preservation card",
    status: "open",
    author: "host",
    createdAt: "2026-12-16T17:00:00.000Z",
  }),
  makePreservationCard({
    id: PRESERVATION_CARD_IDS.historyNewest,
    revisionId: "0190d8f0-0000-7000-8000-000000000712",
    title: "History newest card",
    status: "answered",
    author: "host",
    createdAt: "2026-12-16T17:02:00.000Z",
    closedAt: "2026-12-16T17:10:00.000Z",
  }),
  makePreservationCard({
    id: PRESERVATION_CARD_IDS.historyOlder,
    revisionId: "0190d8f0-0000-7000-8000-000000000722",
    title: "History older card",
    status: "answered",
    author: "mind",
    createdAt: "2026-12-16T17:03:00.000Z",
    closedAt: "2026-12-16T17:05:00.000Z",
  }),
];

const PRESERVATION_CARD_SEED: AppPageOptions = {
  hubCards: PRESERVATION_CARDS.map((fixture) => fixture.snapshot),
  cardDetails: Object.fromEntries(
    PRESERVATION_CARDS.map((fixture) => [
      fixture.snapshot.id,
      fixture.detail,
    ]),
  ),
  cardRevisions: Object.fromEntries(
    PRESERVATION_CARDS.map((fixture) => [
      fixture.revisionKey,
      fixture.revision,
    ]),
  ),
};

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
          text: `${isUser ? "Citizen" : "Mind"} message ${index + 1}: this is a deliberately long conversation line so the transcript overflows the stage viewport and exercises state preservation across Settings.`,
        },
        createdAt: new Date(
          Date.UTC(2026, 11, 16, 17, 0, index),
        ).toISOString(),
      };
    }),
  };
}

interface SettingsOpenSnapshot {
  activeDestination: string | null;
  workspaceView: string | null;
  currentRailDestinations: string[];
  dialogPresent: boolean;
  dialogRole: string | null;
  dialogLabelledBy: string | null;
  dialogAriaModal: string | null;
  headingId: string | null;
  headingText: string;
  headingInsideDialog: boolean;
  closeVisible: boolean;
  settingsStageVisible: boolean;
  shellStageInert: boolean;
  contentSheetInert: boolean;
  headerInert: boolean;
  railInert: boolean;
  headerControlInert: boolean;
  railControlInert: boolean;
  underlyingSectionVisible: boolean;
  underlyingStageVisible: boolean;
  modalCount: number;
}

interface SettingsOpenResult {
  ready: boolean;
  snapshot: SettingsOpenSnapshot | null;
}

interface ActiveElementSnapshot {
  tag: string;
  shellDestination: string | null;
  cardRow: boolean;
  cardId: string | null;
  insideSettingsDialog: boolean;
}

interface WorkspaceSnapshot {
  activeDestination: string | null;
  workspaceView: string | null;
  dialogCount: number;
  layerCount: number;
  stageVisible: boolean;
  currentRailDestinations: string[];
  modalCount: number;
  conversationPressed: string | null;
}

interface CardsPreservedState {
  historyPressed: string | null;
  findOpen: boolean;
  findValue: string;
  findCount: string;
  historyRowCount: number;
  findCurrentCount: number;
  selectedRowCount: number;
  cardsStageVisible: boolean;
}

interface TasksPreservedState {
  filters: Record<string, string | null>;
  rowCount: number;
  specificRowCount: number;
  specificRowVisible: boolean;
  stageVisible: boolean;
  selectedRowCount: number;
}

interface ActivityPreservedState {
  rowCount: number;
  taskBlockedRowCount: number;
  taskBlockedRowVisible: boolean;
  stageVisible: boolean;
  selectedRowCount: number;
  firstRowText: string;
}

interface ConversationPreservedState {
  stageVisible: boolean;
  listVisible: boolean;
  scrollTop: number;
  messageCount: number;
}

interface NarrowSettingsSnapshot {
  activeDestination: string | null;
  workspaceView: string | null;
  currentRailDestinations: string[];
  conversationPressed: string | null;
  settingsDialogCount: number;
  settingsLayerCount: number;
  settingsDialogVisible: boolean;
  settingsDialogRole: string | null;
  settingsDialogAriaModal: string | null;
  settingsDialogLabelledBy: string | null;
  settingsCloseVisible: boolean;
  underlyingSectionPresent: boolean;
  underlyingStagePresent: boolean;
  underlyingStageInert: boolean;
  underlyingSectionInert: boolean;
  shellStageInert: boolean;
  contentSheetInert: boolean;
  headerInert: boolean;
  railInert: boolean;
  headerControlInert: boolean;
  railControlInert: boolean;
  modalCount: number;
  focusInContentSheet: boolean;
  contentRailState: string | null;
  sheetPresent: boolean;
  sheetVisible: boolean;
  sheetDialogRole: string | null;
  sheetDialogAriaModal: string | null;
  sheetDialogLabelledBy: string | null;
  sheetClosePresent: boolean;
  sheetDestination: string | null;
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
      // Retry until the deadline.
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
      const locator = page.locator(selector).first();
      if ((await locator.count()) === 0) {
        return false;
      }
      return await locator.isVisible();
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

async function waitForText(
  page: Page,
  selector: string,
  expected: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => {
      const locator = page.locator(selector).first();
      if ((await locator.count()) === 0 || !(await locator.isVisible())) {
        return false;
      }
      return (await locator.innerText()).trim() === expected;
    },
    timeoutMs,
  );
  return result === true;
}

async function snapshotActiveElement(
  page: Page,
): Promise<ActiveElementSnapshot> {
  return await page.evaluate(() => {
    const active = document.activeElement;
    const dialog = document.querySelector("section[data-settings-dialog]");
    if (!(active instanceof HTMLElement)) {
      return {
        tag: "none",
        shellDestination: null,
        cardRow: false,
        cardId: null,
        insideSettingsDialog: false,
      };
    }
    const isCardRow = active.matches("button[data-card-row]");
    return {
      tag: active.tagName.toLowerCase(),
      shellDestination: active.getAttribute("data-shell-destination"),
      cardRow: isCardRow,
      cardId: isCardRow ? active.getAttribute("data-card-id") : null,
      insideSettingsDialog: dialog !== null && dialog.contains(active),
    };
  });
}

async function waitForActiveElement(
  page: Page,
  predicate: (snapshot: ActiveElementSnapshot) => boolean,
  timeoutMs = 2000,
): Promise<ActiveElementSnapshot | null> {
  return await waitForCondition(page, async () => {
    const snapshot = await snapshotActiveElement(page);
    return predicate(snapshot) ? snapshot : null;
  }, timeoutMs);
}

async function checkFocusOnSettingsRailTrigger(
  checker: Checker,
  page: Page,
  label: string,
): Promise<void> {
  const focus = await waitForActiveElement(
    page,
    (snapshot) =>
      snapshot.tag === "button" &&
      snapshot.shellDestination === "settings" &&
      !snapshot.insideSettingsDialog,
  );
  checker.check(
    label,
    focus !== null,
    JSON.stringify(focus ?? (await snapshotActiveElement(page))),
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

async function composerValue(page: Page): Promise<string> {
  const input = page.locator("[data-composer-input]").first();
  if ((await input.count()) === 0) {
    return "";
  }
  return await input.inputValue();
}

async function fillComposerDraft(
  page: Page,
  text: string,
): Promise<boolean> {
  const input = page.locator("[data-composer-input]").first();
  await input.fill(text);
  const result = await waitForCondition(
    page,
    async () => (await input.inputValue()) === text,
  );
  return result === true;
}

async function contentRailWidth(page: Page): Promise<number | null> {
  return await page.evaluate(() => {
    const rail = document.querySelector("main[data-shell-content-rail]");
    if (!(rail instanceof HTMLElement)) {
      return null;
    }
    return rail.getBoundingClientRect().width;
  });
}

function expectedContentWidth(
  view: WorkspaceView,
  viewportWidth: number,
): number {
  if (view === "conversation") {
    return Math.min(
      CONVERSATION_CONTENT_MAX,
      Math.max(CONVERSATION_CONTENT_MIN, 0.4 * viewportWidth),
    );
  }
  return SHORT_CONTENT_WIDTH;
}

function checkWidth(
  checker: Checker,
  label: string,
  actual: number | null,
  expected: number,
): void {
  const ok =
    actual !== null && Math.abs(actual - expected) <= GEOMETRY_TOLERANCE;
  checker.check(
    label,
    ok,
    `actual=${actual === null ? "null" : actual.toFixed(1)} expected=${expected.toFixed(1)}`,
  );
}

async function waitForCardsReady(page: Page): Promise<boolean> {
  const stageVisible = await waitForVisible(page, "[data-cards-stage]");
  if (!stageVisible) {
    return false;
  }
  return await waitForAbsent(page, "[data-cards-loading]");
}

async function waitForTasksReady(page: Page): Promise<boolean> {
  const stageVisible = await waitForVisible(page, "[data-tasks-stage]");
  if (!stageVisible) {
    return false;
  }
  const loadingGone = await waitForAbsent(page, "[data-tasks-loading]");
  if (!loadingGone) {
    return false;
  }
  return await waitForVisible(page, '[data-task-filter="ready"]');
}

async function waitForActivityReady(page: Page): Promise<boolean> {
  const stageVisible = await waitForVisible(page, "[data-activity-stage]");
  if (!stageVisible) {
    return false;
  }
  const loadingGone = await waitForAbsent(page, "[data-activity-loading]");
  if (!loadingGone) {
    return false;
  }
  return await waitForVisible(page, "[data-activity-list]");
}

async function waitForConversationReady(page: Page): Promise<boolean> {
  const stageVisible = await waitForVisible(page, "[data-conversation-stage]");
  if (!stageVisible) {
    return false;
  }
  const loadingGone = await waitForAbsent(page, "[data-conversation-loading]");
  if (!loadingGone) {
    return false;
  }
  return await waitForVisible(page, "[data-conversation-list]");
}

async function navigateViaRail(
  page: Page,
  destination: RailPageDestination,
): Promise<boolean> {
  await page
    .locator(`.shell-rail button[data-shell-destination="${destination}"]`)
    .first()
    .click();
  const viewReady = await waitForCondition(
    page,
    async () =>
      await page.evaluate((expected: string) => {
        const app = document.querySelector(".app");
        const stage = document.querySelector(".shell-stage");
        return (
          app?.getAttribute("data-active-destination") === expected &&
          app?.getAttribute("data-workspace-view") === expected &&
          stage?.getAttribute("data-shell-view") === expected
        );
      }, destination),
  );
  if (viewReady !== true) {
    return false;
  }
  if (destination === "cards") {
    return await waitForCardsReady(page);
  }
  if (destination === "tasks") {
    return await waitForTasksReady(page);
  }
  return await waitForActivityReady(page);
}

async function openConversationViaHeader(page: Page): Promise<boolean> {
  await page.locator("button[data-open-conversation]").first().click();
  const viewReady = await waitForCondition(
    page,
    async () =>
      await page.evaluate(() => {
        const app = document.querySelector(".app");
        const stage = document.querySelector(".shell-stage");
        return (
          app?.getAttribute("data-active-destination") === "conversation" &&
          app?.getAttribute("data-workspace-view") === "conversation" &&
          stage?.getAttribute("data-shell-view") === "conversation"
        );
      }),
  );
  if (viewReady !== true) {
    return false;
  }
  return await waitForConversationReady(page);
}

async function snapshotSettingsOpen(
  page: Page,
  priorView: WorkspaceView,
): Promise<SettingsOpenSnapshot> {
  return await page.evaluate(
    ({
      priorView,
      stageSelector,
    }: {
      priorView: WorkspaceView;
      stageSelector: string;
    }) => {
      const isVisible = (element: Element | null): boolean => {
        if (!(element instanceof HTMLElement)) {
          return false;
        }
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return false;
        }
        const style = window.getComputedStyle(element);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          style.opacity !== "0"
        );
      };
      const hasInertAncestor = (element: Element | null): boolean =>
        element !== null && element.closest("[inert]") !== null;

      const app = document.querySelector(".app");
      const dialog = document.querySelector("section[data-settings-dialog]");
      const close = document.querySelector(
        "[data-settings-dialog] [data-settings-close]",
      );
      const heading = document.getElementById("shell-stage-heading");
      const header = document.querySelector(".shell-header");
      const rail = document.querySelector(".shell-rail");
      const headerSelect = document.querySelector(
        ".shell-header select[data-project-focus]",
      );
      const railSettingsButton = document.querySelector(
        '.shell-rail button[data-shell-destination="settings"]',
      );
      const shellStage = document.querySelector(".shell-stage");
      const contentSheet = document.querySelector(".shell-content-sheet");
      const underlyingSection = document.querySelector(
        `.shell-content-sheet section[data-shell-destination="${priorView}"]`,
      );
      const underlyingStage = document.querySelector(stageSelector);
      const currentRailDestinations = Array.from(
        document.querySelectorAll(
          '.shell-rail button[data-shell-destination][aria-current="page"]',
        ),
      )
        .map((element) => element.getAttribute("data-shell-destination"))
        .filter((value): value is string => value !== null);

      return {
        activeDestination: app?.getAttribute("data-active-destination") ?? null,
        workspaceView: app?.getAttribute("data-workspace-view") ?? null,
        currentRailDestinations,
        dialogPresent: dialog !== null && isVisible(dialog),
        dialogRole: dialog?.getAttribute("role") ?? null,
        dialogLabelledBy: dialog?.getAttribute("aria-labelledby") ?? null,
        dialogAriaModal: dialog?.getAttribute("aria-modal") ?? null,
        headingId: heading?.id ?? null,
        headingText: heading?.textContent?.trim() ?? "",
        headingInsideDialog:
          heading !== null && dialog !== null && dialog.contains(heading),
        closeVisible: close !== null && isVisible(close),
        settingsStageVisible: isVisible(
          document.querySelector(
            "[data-settings-dialog] .settings-dialog-body > .settings-stage",
          ),
        ),
        shellStageInert: shellStage?.hasAttribute("inert") === true,
        contentSheetInert: contentSheet?.hasAttribute("inert") === true,
        headerInert: header?.hasAttribute("inert") === true,
        railInert: rail?.hasAttribute("inert") === true,
        headerControlInert: hasInertAncestor(headerSelect),
        railControlInert: hasInertAncestor(railSettingsButton),
        underlyingSectionVisible: isVisible(underlyingSection),
        underlyingStageVisible: isVisible(underlyingStage),
        modalCount: document.querySelectorAll("[data-detail-modal]").length,
      };
    },
    { priorView, stageSelector: STAGE_SELECTOR[priorView] },
  );
}

async function waitForSettingsOpen(
  page: Page,
  priorView: WorkspaceView,
): Promise<SettingsOpenResult> {
  const ready = await waitForCondition(page, async () => {
    const snapshot = await snapshotSettingsOpen(page, priorView);
    const coreReady =
      snapshot.activeDestination === "settings" &&
      snapshot.workspaceView === priorView &&
      snapshot.dialogPresent &&
      snapshot.dialogRole === "dialog" &&
      snapshot.closeVisible;
    return coreReady ? snapshot : null;
  });
  if (ready === null) {
    const snapshot = await snapshotSettingsOpen(page, priorView).catch(
      () => null,
    );
    return { ready: false, snapshot };
  }
  await waitForCondition(
    page,
    async () => {
      const snapshot = await snapshotSettingsOpen(page, priorView);
      return snapshot.modalCount === 0 &&
        !snapshot.headerInert &&
        !snapshot.railInert
        ? snapshot
        : null;
    },
    2500,
  );
  const settled = await snapshotSettingsOpen(page, priorView);
  return { ready: true, snapshot: settled };
}

async function openSettingsViaRail(
  page: Page,
  priorView: WorkspaceView,
): Promise<SettingsOpenResult> {
  await page
    .locator('.shell-rail button[data-shell-destination="settings"]')
    .first()
    .click();
  return await waitForSettingsOpen(page, priorView);
}

async function openSettingsViaShortcut(
  page: Page,
  priorView: WorkspaceView,
  options: { preserveFocus?: boolean } = {},
): Promise<SettingsOpenResult> {
  if (options.preserveFocus !== true) {
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        active.blur();
      }
    });
  }
  await page.keyboard.press("Control+,");
  return await waitForSettingsOpen(page, priorView);
}

function checkSettingsOpenPresentation(
  checker: Checker,
  label: string,
  priorView: WorkspaceView,
  result: SettingsOpenResult,
): void {
  const snapshot = result.snapshot;
  checker.check(
    `${label}: Settings opens as the active rail destination over ${priorView}`,
    result.ready &&
      snapshot !== null &&
      snapshot.activeDestination === "settings" &&
      snapshot.workspaceView === priorView,
    JSON.stringify({
      ready: result.ready,
      activeDestination: snapshot?.activeDestination ?? null,
      workspaceView: snapshot?.workspaceView ?? null,
    }),
  );
  if (snapshot === null) {
    return;
  }
  checker.check(
    `${label}: only the Settings rail button is current`,
    snapshot.currentRailDestinations.length === 1 &&
      snapshot.currentRailDestinations[0] === "settings",
    JSON.stringify(snapshot.currentRailDestinations),
  );
  checker.check(
    `${label}: Settings dialog is non-modal and labelled by shell-stage-heading`,
    snapshot.dialogPresent &&
      snapshot.dialogRole === "dialog" &&
      snapshot.dialogLabelledBy === "shell-stage-heading" &&
      snapshot.dialogAriaModal === null &&
      snapshot.headingId === "shell-stage-heading" &&
      snapshot.headingText === "Settings" &&
      snapshot.headingInsideDialog,
    JSON.stringify({
      dialogPresent: snapshot.dialogPresent,
      dialogRole: snapshot.dialogRole,
      dialogLabelledBy: snapshot.dialogLabelledBy,
      dialogAriaModal: snapshot.dialogAriaModal,
      headingId: snapshot.headingId,
      headingText: snapshot.headingText,
      headingInsideDialog: snapshot.headingInsideDialog,
    }),
  );
  checker.check(
    `${label}: Settings close control is visible`,
    snapshot.closeVisible,
    `closeVisible=${snapshot.closeVisible}`,
  );
  checker.check(
    `${label}: Settings stage renders inside the dialog body`,
    snapshot.settingsStageVisible,
    `settingsStageVisible=${snapshot.settingsStageVisible}`,
  );
  checker.check(
    `${label}: underlying ${priorView} section and stage stay rendered`,
    snapshot.underlyingSectionVisible && snapshot.underlyingStageVisible,
    JSON.stringify({
      underlyingSectionVisible: snapshot.underlyingSectionVisible,
      underlyingStageVisible: snapshot.underlyingStageVisible,
    }),
  );
  checker.check(
    `${label}: shell stage and content sheet are inert under Settings`,
    snapshot.shellStageInert && snapshot.contentSheetInert,
    JSON.stringify({
      shellStageInert: snapshot.shellStageInert,
      contentSheetInert: snapshot.contentSheetInert,
    }),
  );
  checker.check(
    `${label}: header and rail stay non-inert under Settings`,
    !snapshot.headerInert &&
      !snapshot.railInert &&
      !snapshot.headerControlInert &&
      !snapshot.railControlInert,
    JSON.stringify({
      headerInert: snapshot.headerInert,
      railInert: snapshot.railInert,
      headerControlInert: snapshot.headerControlInert,
      railControlInert: snapshot.railControlInert,
    }),
  );
  checker.check(
    `${label}: no detail modal remains while Settings is open`,
    snapshot.modalCount === 0,
    `modalCount=${snapshot.modalCount}`,
  );
}

async function snapshotWorkspace(
  page: Page,
  view: WorkspaceView,
): Promise<WorkspaceSnapshot> {
  return await page.evaluate(
    ({ view, selector }: { view: WorkspaceView; selector: string }) => {
      const isVisible = (element: Element | null): boolean => {
        if (!(element instanceof HTMLElement)) {
          return false;
        }
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return false;
        }
        const style = window.getComputedStyle(element);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          style.opacity !== "0"
        );
      };
      const app = document.querySelector(".app");
      const stage = document.querySelector(selector);
      const currentRailDestinations = Array.from(
        document.querySelectorAll(
          '.shell-rail button[data-shell-destination][aria-current="page"]',
        ),
      )
        .map((element) => element.getAttribute("data-shell-destination"))
        .filter((value): value is string => value !== null);
      return {
        activeDestination: app?.getAttribute("data-active-destination") ?? null,
        workspaceView: app?.getAttribute("data-workspace-view") ?? null,
        dialogCount: document.querySelectorAll("[data-settings-dialog]").length,
        layerCount: document.querySelectorAll("[data-settings-dialog-layer]")
          .length,
        stageVisible: isVisible(stage),
        currentRailDestinations,
        modalCount: document.querySelectorAll("[data-detail-modal]").length,
        conversationPressed:
          document
            .querySelector("button[data-open-conversation]")
            ?.getAttribute("aria-pressed") ?? null,
      };
    },
    { view, selector: STAGE_SELECTOR[view] },
  );
}

function isWorkspaceRestored(
  snapshot: WorkspaceSnapshot,
  view: WorkspaceView,
): boolean {
  if (
    snapshot.activeDestination !== view ||
    snapshot.workspaceView !== view ||
    snapshot.dialogCount !== 0 ||
    snapshot.layerCount !== 0 ||
    snapshot.modalCount !== 0 ||
    !snapshot.stageVisible
  ) {
    return false;
  }
  if (view === "conversation") {
    return (
      snapshot.currentRailDestinations.length === 0 &&
      snapshot.conversationPressed === "true"
    );
  }
  return (
    snapshot.currentRailDestinations.length === 1 &&
    snapshot.currentRailDestinations[0] === view
  );
}

async function waitForWorkspaceRestored(
  page: Page,
  view: WorkspaceView,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<WorkspaceSnapshot | null> {
  const ready = await waitForCondition(
    page,
    async () => {
      const snapshot = await snapshotWorkspace(page, view);
      return isWorkspaceRestored(snapshot, view) ? snapshot : null;
    },
    timeoutMs,
  );
  if (ready !== null) {
    return ready;
  }
  return await snapshotWorkspace(page, view).catch(() => null);
}

function checkWorkspaceRestored(
  checker: Checker,
  label: string,
  view: WorkspaceView,
  snapshot: WorkspaceSnapshot | null,
): void {
  if (snapshot === null) {
    checker.fail(
      `${label}: ${view} workspace restores after Settings closes`,
      "timed out waiting for workspace snapshot",
    );
    return;
  }
  checker.check(
    `${label}: Settings closes and restores ${view} destination`,
    snapshot.activeDestination === view && snapshot.workspaceView === view,
    JSON.stringify({
      activeDestination: snapshot.activeDestination,
      workspaceView: snapshot.workspaceView,
    }),
  );
  checker.check(
    `${label}: no Settings dialog, layer, or stale modal remains`,
    snapshot.dialogCount === 0 &&
      snapshot.layerCount === 0 &&
      snapshot.modalCount === 0,
    JSON.stringify({
      dialogCount: snapshot.dialogCount,
      layerCount: snapshot.layerCount,
      modalCount: snapshot.modalCount,
    }),
  );
  checker.check(
    `${label}: ${view} rail current state restores`,
    view === "conversation"
      ? snapshot.currentRailDestinations.length === 0 &&
          snapshot.conversationPressed === "true"
      : snapshot.currentRailDestinations.length === 1 &&
          snapshot.currentRailDestinations[0] === view,
    JSON.stringify({
      currentRailDestinations: snapshot.currentRailDestinations,
      conversationPressed: snapshot.conversationPressed,
    }),
  );
  checker.check(
    `${label}: ${view} stage stays visible after Settings closes`,
    snapshot.stageVisible,
    `stageVisible=${snapshot.stageVisible}`,
  );
}

async function prepareCardsHistoryAndFind(page: Page): Promise<boolean> {
  const historyToggle = page.locator("[data-history-toggle]").first();
  if ((await historyToggle.count()) === 0) {
    return false;
  }
  await historyToggle.click();
  const historyOn = await waitForCondition(
    page,
    async () => (await historyToggle.getAttribute("aria-pressed")) === "true",
  );
  if (historyOn !== true) {
    return false;
  }
  await page.locator("[data-card-find-open]").first().click();
  if (!(await waitForVisible(page, "[data-card-find-input]"))) {
    return false;
  }
  await page.locator("[data-card-find-input]").first().fill("History");
  const countReady = await waitForText(page, "[data-find-count]", "1 of 2");
  const newestVisible = await waitForVisible(
    page,
    `button[data-card-row][data-card-id="${PRESERVATION_CARD_IDS.historyNewest}"]`,
  );
  const olderVisible = await waitForVisible(
    page,
    `button[data-card-row][data-card-id="${PRESERVATION_CARD_IDS.historyOlder}"]`,
  );
  return countReady && newestVisible && olderVisible;
}

async function snapshotCardsState(page: Page): Promise<CardsPreservedState> {
  return await page.evaluate(() => {
    const isVisible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const historyToggle = document.querySelector("[data-history-toggle]");
    const findInput = document.querySelector("[data-card-find-input]");
    const findCount = document.querySelector("[data-find-count]");
    const find = document.querySelector("[data-card-find]");
    return {
      historyPressed: historyToggle?.getAttribute("aria-pressed") ?? null,
      findOpen: find !== null,
      findValue: findInput instanceof HTMLInputElement ? findInput.value : "",
      findCount: findCount?.textContent?.trim() ?? "",
      historyRowCount: document.querySelectorAll(
        'button[data-card-row][data-card-history="true"]',
      ).length,
      findCurrentCount: document.querySelectorAll("[data-find-current]").length,
      selectedRowCount: document.querySelectorAll(
        'button[data-card-row][aria-current="true"]',
      ).length,
      cardsStageVisible: isVisible(
        document.querySelector("[data-cards-stage]"),
      ),
    };
  });
}

function checkCardsHistoryPreserved(
  checker: Checker,
  label: string,
  when: string,
  state: CardsPreservedState,
): void {
  checker.check(
    `${label}: ${when} keeps Cards stage rendered with no selected modal row`,
    state.cardsStageVisible && state.selectedRowCount === 0,
    JSON.stringify(state),
  );
  checker.check(
    `${label}: ${when} keeps Cards history toggle pressed`,
    state.historyPressed === "true",
    `aria-pressed=${String(state.historyPressed)}`,
  );
  checker.check(
    `${label}: ${when} keeps Cards find query and matching history rows`,
    state.findOpen &&
      state.findValue === "History" &&
      state.findCount === "1 of 2" &&
      state.historyRowCount === 2 &&
      state.findCurrentCount === 1,
    JSON.stringify(state),
  );
}

async function snapshotTasksState(
  page: Page,
  taskId: string,
): Promise<TasksPreservedState> {
  return await page.evaluate((taskId: string) => {
    const isVisible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const filters: Record<string, string | null> = {};
    for (const element of Array.from(
      document.querySelectorAll("[data-task-filter]"),
    )) {
      const name = element.getAttribute("data-task-filter");
      if (name !== null) {
        filters[name] = element.getAttribute("aria-pressed");
      }
    }
    const rows = Array.from(
      document.querySelectorAll("button[data-task-id]"),
    );
    const specificRows = Array.from(
      document.querySelectorAll(`button[data-task-id="${taskId}"]`),
    );
    return {
      filters,
      rowCount: rows.length,
      specificRowCount: specificRows.length,
      specificRowVisible: specificRows.some((row) => isVisible(row)),
      stageVisible: isVisible(document.querySelector("[data-tasks-stage]")),
      selectedRowCount: document.querySelectorAll(
        "button[data-task-id][data-task-selected]",
      ).length,
    };
  }, taskId);
}

async function snapshotActivityState(
  page: Page,
): Promise<ActivityPreservedState> {
  return await page.evaluate((target: string) => {
    const isVisible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const rows = Array.from(
      document.querySelectorAll("button[data-activity-line]"),
    );
    const taskRows = rows.filter(
      (row) => row.getAttribute("data-activity-target") === target,
    );
    return {
      rowCount: rows.length,
      taskBlockedRowCount: taskRows.length,
      taskBlockedRowVisible: taskRows.some((row) => isVisible(row)),
      stageVisible: isVisible(
        document.querySelector("[data-activity-stage]"),
      ),
      selectedRowCount: document.querySelectorAll("[data-activity-selected]")
        .length,
      firstRowText: rows[0]?.textContent?.trim() ?? "",
    };
  }, `task:${SEED_IDS.taskBlocked}`);
}

async function snapshotConversationState(
  page: Page,
): Promise<ConversationPreservedState> {
  return await page.evaluate(() => {
    const isVisible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement)) {
        return false;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return false;
      }
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const stage = document.querySelector("[data-conversation-stage]");
    return {
      stageVisible: isVisible(stage),
      listVisible: isVisible(
        document.querySelector("[data-conversation-list]"),
      ),
      scrollTop:
        stage instanceof HTMLElement ? Math.round(stage.scrollTop) : -1,
      messageCount: document.querySelectorAll("[data-conversation-item]")
        .length,
    };
  });
}

async function scrollConversationMiddle(page: Page): Promise<number | null> {
  const result = await page.evaluate(async () => {
    const stage = document.querySelector("[data-conversation-stage]");
    if (!(stage instanceof HTMLElement)) {
      return null;
    }
    const waitFrame = (): Promise<void> => {
      const { promise, resolve } = Promise.withResolvers<void>();
      window.requestAnimationFrame(() => resolve());
      return promise;
    };
    await waitFrame();
    await waitFrame();
    const maxScroll = Math.max(0, stage.scrollHeight - stage.clientHeight);
    if (maxScroll <= 16) {
      return null;
    }
    const target = Math.floor(maxScroll / 2);
    stage.scrollTop = target;
    stage.dispatchEvent(new Event("scroll"));
    await waitFrame();
    await waitFrame();
    return { target, actual: Math.round(stage.scrollTop), maxScroll };
  });
  if (result === null) {
    return null;
  }
  const target = result.target;
  const settled = await waitForCondition(
    page,
    async () => {
      const state = await snapshotConversationState(page);
      if (Math.abs(state.scrollTop - target) <= GEOMETRY_TOLERANCE) {
        return state.scrollTop;
      }
      return null;
    },
    2000,
  );
  return settled;
}

async function snapshotScrimPoint(
  page: Page,
): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const scrim = document.querySelector("[data-settings-scrim]");
    const dialog = document.querySelector("section[data-settings-dialog]");
    if (!(scrim instanceof HTMLElement) || !(dialog instanceof HTMLElement)) {
      return null;
    }
    const scrimRect = scrim.getBoundingClientRect();
    const dialogRect = dialog.getBoundingClientRect();
    const leftGap = dialogRect.left - scrimRect.left;
    const topGap = dialogRect.top - scrimRect.top;
    if (leftGap >= 12) {
      return { x: Math.min(8, leftGap - 4), y: 8 };
    }
    if (topGap >= 12) {
      return { x: 8, y: Math.min(8, topGap - 4) };
    }
    return null;
  });
  return point ?? { x: 2, y: 2 };
}

async function readStoredPreferences(
  page: Page,
): Promise<Record<string, unknown> | null> {
  return await page.evaluate((key: string) => {
    const raw = window.localStorage.getItem(key);
    if (raw === null) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
    return null;
  }, PREFERENCES_KEY);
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
      `settings-destination ${label}: tolerated ${tolerated} sandbox noise error(s)`,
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

async function readNarrowSettingsSnapshot(
  page: Page,
  view: WorkspaceView,
): Promise<NarrowSettingsSnapshot> {
  return await page.evaluate(
    ({
      view,
      stageSelector,
    }: {
      view: WorkspaceView;
      stageSelector: string;
    }): NarrowSettingsSnapshot => {
      const isVisible = (element: Element | null): boolean => {
        if (!(element instanceof HTMLElement)) {
          return false;
        }
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return false;
        }
        const style = window.getComputedStyle(element);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          style.opacity !== "0"
        );
      };
      const hasInertAncestor = (element: Element | null): boolean =>
        element !== null && element.closest("[inert]") !== null;

      const app = document.querySelector(".app");
      const dialog = document.querySelector("section[data-settings-dialog]");
      const close = document.querySelector(
        "[data-settings-dialog] [data-settings-close]",
      );
      const contentSheet = document.querySelector(".shell-content-sheet");
      const contentRail = document.querySelector(
        "main[data-shell-content-rail]",
      );
      const sheetClose = document.querySelector("[data-sheet-close]");
      const sheetSection = document.querySelector(
        ".shell-content-sheet section[data-shell-destination]",
      );
      const stage = document.querySelector(stageSelector);
      const underlyingSection = document.querySelector(
        `.shell-content-sheet section[data-shell-destination="${view}"]`,
      );
      const header = document.querySelector(".shell-header");
      const rail = document.querySelector(".shell-rail");
      const headerSelect = document.querySelector(
        ".shell-header select[data-project-focus]",
      );
      const railSettingsButton = document.querySelector(
        '.shell-rail button[data-shell-destination="settings"]',
      );
      const shellStage = document.querySelector(".shell-stage");
      const active = document.activeElement;
      const currentRailDestinations = Array.from(
        document.querySelectorAll(
          '.shell-rail button[data-shell-destination][aria-current="page"]',
        ),
      )
        .map((element) => element.getAttribute("data-shell-destination"))
        .filter((value): value is string => value !== null);

      return {
        activeDestination: app?.getAttribute("data-active-destination") ?? null,
        workspaceView: app?.getAttribute("data-workspace-view") ?? null,
        currentRailDestinations,
        conversationPressed:
          document
            .querySelector("button[data-open-conversation]")
            ?.getAttribute("aria-pressed") ?? null,
        settingsDialogCount: document.querySelectorAll(
          "[data-settings-dialog]",
        ).length,
        settingsLayerCount: document.querySelectorAll(
          "[data-settings-dialog-layer]",
        ).length,
        settingsDialogVisible: isVisible(dialog),
        settingsDialogRole: dialog?.getAttribute("role") ?? null,
        settingsDialogAriaModal: dialog?.getAttribute("aria-modal") ?? null,
        settingsDialogLabelledBy:
          dialog?.getAttribute("aria-labelledby") ?? null,
        settingsCloseVisible: close !== null && isVisible(close),
        underlyingSectionPresent: underlyingSection !== null,
        underlyingStagePresent: stage !== null,
        underlyingStageInert: hasInertAncestor(stage),
        underlyingSectionInert: hasInertAncestor(underlyingSection),
        shellStageInert: shellStage?.hasAttribute("inert") === true,
        contentSheetInert: contentSheet?.hasAttribute("inert") === true,
        headerInert: header?.hasAttribute("inert") === true,
        railInert: rail?.hasAttribute("inert") === true,
        headerControlInert: hasInertAncestor(headerSelect),
        railControlInert: hasInertAncestor(railSettingsButton),
        modalCount: document.querySelectorAll("[data-detail-modal]").length,
        focusInContentSheet:
          active !== null &&
          contentRail !== null &&
          contentRail.contains(active),
        contentRailState: app?.getAttribute("data-content-rail") ?? null,
        sheetPresent: contentSheet !== null,
        sheetVisible: isVisible(contentSheet),
        sheetDialogRole: contentRail?.getAttribute("role") ?? null,
        sheetDialogAriaModal:
          contentRail?.getAttribute("aria-modal") ?? null,
        sheetDialogLabelledBy:
          contentRail?.getAttribute("aria-labelledby") ?? null,
        sheetClosePresent: sheetClose !== null,
        sheetDestination:
          sheetSection?.getAttribute("data-shell-destination") ?? null,
      };
    },
    { view, stageSelector: STAGE_SELECTOR[view] },
  );
}

async function waitForNarrowSettingsOpen(
  page: Page,
  priorView: WorkspaceView,
): Promise<NarrowSettingsSnapshot | null> {
  return await waitForCondition(page, async () => {
    const snapshot = await readNarrowSettingsSnapshot(page, priorView);
    const ready =
      snapshot.activeDestination === "settings" &&
      snapshot.workspaceView === priorView &&
      snapshot.settingsDialogVisible &&
      snapshot.settingsDialogRole === "dialog" &&
      snapshot.settingsDialogAriaModal === null &&
      snapshot.settingsDialogLabelledBy === "shell-stage-heading" &&
      snapshot.settingsCloseVisible &&
      snapshot.contentRailState === "closed" &&
      snapshot.sheetPresent &&
      !snapshot.sheetVisible &&
      snapshot.sheetDialogRole === null &&
      snapshot.sheetDialogAriaModal === null &&
      !snapshot.sheetClosePresent &&
      snapshot.underlyingStagePresent &&
      snapshot.underlyingSectionPresent &&
      snapshot.underlyingStageInert &&
      snapshot.underlyingSectionInert &&
      snapshot.shellStageInert &&
      snapshot.contentSheetInert &&
      snapshot.modalCount === 0 &&
      !snapshot.headerInert &&
      !snapshot.railInert &&
      !snapshot.headerControlInert &&
      !snapshot.railControlInert;
    return ready ? snapshot : null;
  });
}

async function openNarrowSettingsViaRail(
  page: Page,
  priorView: WorkspaceView,
): Promise<NarrowSettingsSnapshot | null> {
  const opened = await openSettingsViaRail(page, priorView);
  if (!opened.ready) {
    return null;
  }
  return await waitForNarrowSettingsOpen(page, priorView);
}

function isNarrowWorkspaceRestored(
  snapshot: NarrowSettingsSnapshot,
  view: WorkspaceView,
): boolean {
  if (
    snapshot.activeDestination !== view ||
    snapshot.workspaceView !== view ||
    snapshot.settingsDialogCount !== 0 ||
    snapshot.settingsLayerCount !== 0 ||
    snapshot.settingsDialogVisible ||
    snapshot.modalCount !== 0
  ) {
    return false;
  }
  if (
    snapshot.contentRailState !== "closed" ||
    !snapshot.sheetPresent ||
    snapshot.sheetVisible ||
    snapshot.sheetDialogRole !== null ||
    snapshot.sheetDialogAriaModal !== null ||
    snapshot.sheetClosePresent
  ) {
    return false;
  }
  if (view === "conversation") {
    return (
      snapshot.currentRailDestinations.length === 0 &&
      snapshot.conversationPressed === "true"
    );
  }
  return (
    snapshot.currentRailDestinations.length === 1 &&
    snapshot.currentRailDestinations[0] === view
  );
}

async function waitForNarrowWorkspaceRestored(
  page: Page,
  view: WorkspaceView,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<NarrowSettingsSnapshot | null> {
  return await waitForCondition(
    page,
    async () => {
      const snapshot = await readNarrowSettingsSnapshot(page, view);
      return isNarrowWorkspaceRestored(snapshot, view) ? snapshot : null;
    },
    timeoutMs,
  );
}

function checkNarrowDrawerClosed(
  checker: Checker,
  label: string,
  snapshot: NarrowSettingsSnapshot,
): void {
  checker.check(
    `${label}: narrow content drawer is closed, hidden, and non-modal`,
    snapshot.contentRailState === "closed" &&
      snapshot.sheetPresent &&
      !snapshot.sheetVisible &&
      snapshot.sheetDialogRole === null &&
      snapshot.sheetDialogAriaModal === null &&
      !snapshot.sheetClosePresent,
    JSON.stringify({
      contentRailState: snapshot.contentRailState,
      sheetPresent: snapshot.sheetPresent,
      sheetVisible: snapshot.sheetVisible,
      sheetDialogRole: snapshot.sheetDialogRole,
      sheetDialogAriaModal: snapshot.sheetDialogAriaModal,
      sheetClosePresent: snapshot.sheetClosePresent,
    }),
  );
}

function checkNarrowSettingsOpenState(
  checker: Checker,
  label: string,
  priorView: WorkspaceView,
  snapshot: NarrowSettingsSnapshot | null,
): void {
  if (snapshot === null) {
    checker.fail(
      `${label}: narrow Settings opens over ${priorView} with drawer closed`,
      "timed out waiting for narrow Settings snapshot",
    );
    return;
  }
  checker.check(
    `${label}: Settings opens as active destination over ${priorView}`,
    snapshot.activeDestination === "settings" &&
      snapshot.workspaceView === priorView,
    JSON.stringify({
      activeDestination: snapshot.activeDestination,
      workspaceView: snapshot.workspaceView,
    }),
  );
  checker.check(
    `${label}: Settings dialog is present and non-modal`,
    snapshot.settingsDialogVisible &&
      snapshot.settingsDialogRole === "dialog" &&
      snapshot.settingsDialogAriaModal === null &&
      snapshot.settingsDialogLabelledBy === "shell-stage-heading" &&
      snapshot.settingsCloseVisible,
    JSON.stringify({
      settingsDialogVisible: snapshot.settingsDialogVisible,
      settingsDialogRole: snapshot.settingsDialogRole,
      settingsDialogAriaModal: snapshot.settingsDialogAriaModal,
      settingsDialogLabelledBy: snapshot.settingsDialogLabelledBy,
      settingsCloseVisible: snapshot.settingsCloseVisible,
    }),
  );
  checkNarrowDrawerClosed(checker, label, snapshot);
  checker.check(
    `${label}: only the Settings rail button is current`,
    snapshot.currentRailDestinations.length === 1 &&
      snapshot.currentRailDestinations[0] === "settings",
    JSON.stringify(snapshot.currentRailDestinations),
  );
  checker.check(
    `${label}: underlying ${priorView} stage and section stay rendered and inert`,
    snapshot.underlyingStagePresent &&
      snapshot.underlyingSectionPresent &&
      snapshot.underlyingStageInert &&
      snapshot.underlyingSectionInert &&
      snapshot.shellStageInert &&
      snapshot.contentSheetInert,
    JSON.stringify({
      underlyingStagePresent: snapshot.underlyingStagePresent,
      underlyingSectionPresent: snapshot.underlyingSectionPresent,
      underlyingStageInert: snapshot.underlyingStageInert,
      underlyingSectionInert: snapshot.underlyingSectionInert,
      shellStageInert: snapshot.shellStageInert,
      contentSheetInert: snapshot.contentSheetInert,
    }),
  );
  checker.check(
    `${label}: header Project select and rail stay non-inert while Settings is open`,
    !snapshot.headerInert &&
      !snapshot.railInert &&
      !snapshot.headerControlInert &&
      !snapshot.railControlInert,
    JSON.stringify({
      headerInert: snapshot.headerInert,
      railInert: snapshot.railInert,
      headerControlInert: snapshot.headerControlInert,
      railControlInert: snapshot.railControlInert,
    }),
  );
  checker.check(
    `${label}: no detail modal remains while Settings is open`,
    snapshot.modalCount === 0,
    `modalCount=${snapshot.modalCount}`,
  );
}

function checkNarrowWorkspaceClosedState(
  checker: Checker,
  label: string,
  view: WorkspaceView,
  snapshot: NarrowSettingsSnapshot | null,
): void {
  if (snapshot === null) {
    checker.fail(
      `${label}: Settings closes and restores ${view} with drawer left closed`,
      "timed out waiting for narrow restored snapshot",
    );
    return;
  }
  checker.check(
    `${label}: Settings closes and restores ${view} destination`,
    snapshot.activeDestination === view && snapshot.workspaceView === view,
    JSON.stringify({
      activeDestination: snapshot.activeDestination,
      workspaceView: snapshot.workspaceView,
    }),
  );
  checker.check(
    `${label}: no Settings dialog, layer, or stale modal remains`,
    snapshot.settingsDialogCount === 0 &&
      snapshot.settingsLayerCount === 0 &&
      !snapshot.settingsDialogVisible &&
      snapshot.modalCount === 0,
    JSON.stringify({
      settingsDialogCount: snapshot.settingsDialogCount,
      settingsLayerCount: snapshot.settingsLayerCount,
      settingsDialogVisible: snapshot.settingsDialogVisible,
      modalCount: snapshot.modalCount,
    }),
  );
  checker.check(
    `${label}: ${view} rail current state restores`,
    view === "conversation"
      ? snapshot.currentRailDestinations.length === 0 &&
          snapshot.conversationPressed === "true"
      : snapshot.currentRailDestinations.length === 1 &&
          snapshot.currentRailDestinations[0] === view,
    JSON.stringify({
      currentRailDestinations: snapshot.currentRailDestinations,
      conversationPressed: snapshot.conversationPressed,
    }),
  );
  checker.check(
    `${label}: underlying ${view} stage and section stay rendered after Settings closes`,
    snapshot.underlyingStagePresent && snapshot.underlyingSectionPresent,
    JSON.stringify({
      underlyingStagePresent: snapshot.underlyingStagePresent,
      underlyingSectionPresent: snapshot.underlyingSectionPresent,
    }),
  );
  checkNarrowDrawerClosed(checker, label, snapshot);
  checker.check(
    `${label}: underlying workspace is no longer inert after Settings closes`,
    !snapshot.shellStageInert &&
      !snapshot.contentSheetInert &&
      !snapshot.underlyingStageInert &&
      !snapshot.underlyingSectionInert,
    JSON.stringify({
      shellStageInert: snapshot.shellStageInert,
      contentSheetInert: snapshot.contentSheetInert,
      underlyingStageInert: snapshot.underlyingStageInert,
      underlyingSectionInert: snapshot.underlyingSectionInert,
    }),
  );
}

function checkNarrowDestinationDrawerOpen(
  checker: Checker,
  label: string,
  destination: "tasks" | "conversation",
  snapshot: NarrowSettingsSnapshot | null,
  destinationReady: boolean,
): void {
  if (snapshot === null) {
    checker.fail(
      `${label}: Settings closes and opens the ${destination} drawer`,
      JSON.stringify({ destinationReady }),
    );
    return;
  }
  checker.check(
    `${label}: Settings dialog and layer are gone after ${destination} navigation`,
    snapshot.activeDestination === destination &&
      snapshot.workspaceView === destination &&
      snapshot.settingsDialogCount === 0 &&
      snapshot.settingsLayerCount === 0 &&
      !snapshot.settingsDialogVisible &&
      snapshot.modalCount === 0,
    JSON.stringify({
      activeDestination: snapshot.activeDestination,
      workspaceView: snapshot.workspaceView,
      settingsDialogCount: snapshot.settingsDialogCount,
      settingsLayerCount: snapshot.settingsLayerCount,
      settingsDialogVisible: snapshot.settingsDialogVisible,
      modalCount: snapshot.modalCount,
    }),
  );
  checker.check(
    `${label}: narrow navigation opens the ${destination} drawer as a modal dialog with focus inside`,
    destinationReady &&
      snapshot.contentRailState === "open" &&
      snapshot.sheetPresent &&
      snapshot.sheetVisible &&
      snapshot.sheetDialogRole === "dialog" &&
      snapshot.sheetDialogAriaModal === "true" &&
      snapshot.sheetDialogLabelledBy === "shell-stage-heading" &&
      snapshot.sheetClosePresent &&
      snapshot.sheetDestination === destination &&
      snapshot.focusInContentSheet,
    JSON.stringify({
      destinationReady,
      contentRailState: snapshot.contentRailState,
      sheetVisible: snapshot.sheetVisible,
      sheetDialogRole: snapshot.sheetDialogRole,
      sheetDialogAriaModal: snapshot.sheetDialogAriaModal,
      sheetDialogLabelledBy: snapshot.sheetDialogLabelledBy,
      sheetClosePresent: snapshot.sheetClosePresent,
      sheetDestination: snapshot.sheetDestination,
      focusInContentSheet: snapshot.focusInContentSheet,
    }),
  );
  if (destination === "tasks") {
    checker.check(
      `${label}: Tasks rail button is the only current destination`,
      snapshot.currentRailDestinations.length === 1 &&
        snapshot.currentRailDestinations[0] === "tasks",
      JSON.stringify(snapshot.currentRailDestinations),
    );
  } else {
    checker.check(
      `${label}: Conversation navigation leaves no rail destination current`,
      snapshot.currentRailDestinations.length === 0 &&
        snapshot.conversationPressed === "true",
      JSON.stringify({
        currentRailDestinations: snapshot.currentRailDestinations,
        conversationPressed: snapshot.conversationPressed,
      }),
    );
  }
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
      viewport: DEFAULT_VIEWPORT,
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

export const settingsDestinationSuite: BrowserSuite = {
  name: "settings-destination",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("settings-destination");

    // 1. Cards: rail open, history plus find preservation, geometry, focus, draft.
    await withApp(
      context,
      checker,
      "settings-destination cards",
      PRESERVATION_CARD_SEED,
      async ({ page }) => {
        const label = "settings-destination cards";
        const ready = await waitForCardsReady(page);
        checker.check(`${label}: app boots Cards with seeded cards`, ready);
        if (!ready) {
          return;
        }
        const focusReady = await selectProjectFocus(
          page,
          SEED_IDS.projectHarbor,
        );
        checker.check(`${label}: project focus selects Harbor`, focusReady);
        const draft = "cards draft preserved across Settings";
        const draftReady = await fillComposerDraft(page, draft);
        checker.check(`${label}: composer draft types in Cards`, draftReady);
        const prepared = await prepareCardsHistoryAndFind(page);
        checker.check(
          `${label}: Cards history mode and find query prepare`,
          prepared,
        );
        if (!prepared) {
          return;
        }
        const expectedWidth = expectedContentWidth(
          "cards",
          DEFAULT_VIEWPORT.width,
        );
        const beforeWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Cards content sheet width before Settings`,
          beforeWidth,
          expectedWidth,
        );

        const opened = await openSettingsViaRail(page, "cards");
        checkSettingsOpenPresentation(
          checker,
          `${label} rail-open`,
          "cards",
          opened,
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        const duringWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Cards content sheet width during Settings`,
          duringWidth,
          expectedWidth,
        );
        checker.check(
          `${label}: project focus stays Harbor during Settings`,
          (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          `${label}: composer draft stays during Settings`,
          (await composerValue(page)) === draft,
          `draft=${JSON.stringify(await composerValue(page))}`,
        );
        const duringCards = await snapshotCardsState(page);
        checkCardsHistoryPreserved(
          checker,
          label,
          "during Settings",
          duringCards,
        );

        await page
          .locator("[data-settings-dialog] [data-settings-close]")
          .first()
          .click();
        const restored = await waitForWorkspaceRestored(page, "cards");
        checkWorkspaceRestored(
          checker,
          `${label}: close control`,
          "cards",
          restored,
        );
        if (restored === null) {
          return;
        }
        const afterWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Cards content sheet width after Settings closes`,
          afterWidth,
          expectedWidth,
        );
        checker.check(
          `${label}: project focus stays Harbor after Settings closes`,
          (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          `${label}: composer draft stays after Settings closes`,
          (await composerValue(page)) === draft,
          `draft=${JSON.stringify(await composerValue(page))}`,
        );
        const afterCards = await snapshotCardsState(page);
        checkCardsHistoryPreserved(
          checker,
          label,
          "after Settings closes",
          afterCards,
        );
      },
    );

    // 2. Tasks: rail open, filter preservation, geometry, focus, draft.
    await withApp(
      context,
      checker,
      "settings-destination tasks",
      {},
      async ({ page }) => {
        const label = "settings-destination tasks";
        const bootReady = await waitForCardsReady(page);
        checker.check(`${label}: app boots Cards`, bootReady);
        if (!bootReady) {
          return;
        }
        const navigated = await navigateViaRail(page, "tasks");
        checker.check(`${label}: rail opens Tasks`, navigated);
        if (!navigated) {
          return;
        }
        const focusReady = await selectProjectFocus(
          page,
          SEED_IDS.projectHarbor,
        );
        checker.check(`${label}: project focus selects Harbor`, focusReady);
        const draft = "tasks draft preserved across Settings";
        const draftReady = await fillComposerDraft(page, draft);
        checker.check(`${label}: composer draft types in Tasks`, draftReady);
        await page.locator('[data-task-filter="blocked"]').first().click();
        const filterReady = await waitForCondition(
          page,
          async () =>
            (await page
              .locator('[data-task-filter="blocked"]')
              .first()
              .getAttribute("aria-pressed")) === "true",
        );
        checker.check(
          `${label}: blocked filter becomes pressed`,
          filterReady === true,
        );
        const rowReady = await waitForVisible(
          page,
          `button[data-task-id="${SEED_IDS.taskBlocked}"]`,
        );
        checker.check(`${label}: Harbor blocked task row is visible`, rowReady);
        if (!rowReady) {
          return;
        }
        const expectedWidth = expectedContentWidth(
          "tasks",
          DEFAULT_VIEWPORT.width,
        );
        const beforeWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Tasks content sheet width before Settings`,
          beforeWidth,
          expectedWidth,
        );
        const beforeTasks = await snapshotTasksState(
          page,
          SEED_IDS.taskBlocked,
        );

        const opened = await openSettingsViaRail(page, "tasks");
        checkSettingsOpenPresentation(
          checker,
          `${label} rail-open`,
          "tasks",
          opened,
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        const duringWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Tasks content sheet width during Settings`,
          duringWidth,
          expectedWidth,
        );
        checker.check(
          `${label}: project focus stays Harbor during Settings`,
          (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          `${label}: composer draft stays during Settings`,
          (await composerValue(page)) === draft,
          `draft=${JSON.stringify(await composerValue(page))}`,
        );
        const duringTasks = await snapshotTasksState(
          page,
          SEED_IDS.taskBlocked,
        );
        checker.check(
          `${label}: Tasks blocked filter stays pressed during Settings`,
          duringTasks.filters.blocked === "true" &&
            duringTasks.filters.ready === "false",
          JSON.stringify(duringTasks.filters),
        );
        checker.check(
          `${label}: Tasks blocked row and stage stay rendered during Settings`,
          duringTasks.stageVisible &&
            duringTasks.specificRowCount === 1 &&
            duringTasks.specificRowVisible &&
            duringTasks.selectedRowCount === 0,
          JSON.stringify(duringTasks),
        );
        checker.check(
          `${label}: Tasks visible row count stays stable during Settings`,
          beforeTasks.rowCount === duringTasks.rowCount,
          `before=${beforeTasks.rowCount} during=${duringTasks.rowCount}`,
        );

        await page.keyboard.press("Escape");
        const restored = await waitForWorkspaceRestored(page, "tasks");
        checkWorkspaceRestored(
          checker,
          `${label}: Escape`,
          "tasks",
          restored,
        );
        if (restored === null) {
          return;
        }
        const afterWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Tasks content sheet width after Settings closes`,
          afterWidth,
          expectedWidth,
        );
        checker.check(
          `${label}: project focus stays Harbor after Settings closes`,
          (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          `${label}: composer draft stays after Settings closes`,
          (await composerValue(page)) === draft,
          `draft=${JSON.stringify(await composerValue(page))}`,
        );
        const afterTasks = await snapshotTasksState(
          page,
          SEED_IDS.taskBlocked,
        );
        checker.check(
          `${label}: Tasks filter and row persist after Settings closes`,
          afterTasks.filters.blocked === "true" &&
            afterTasks.filters.ready === "false" &&
            afterTasks.stageVisible &&
            afterTasks.specificRowCount === 1 &&
            afterTasks.specificRowVisible &&
            afterTasks.selectedRowCount === 0,
          JSON.stringify(afterTasks),
        );
      },
    );

    // 3. Activity: rail open, stage preservation, geometry, focus, draft.
    await withApp(
      context,
      checker,
      "settings-destination activity",
      {},
      async ({ page }) => {
        const label = "settings-destination activity";
        const bootReady = await waitForCardsReady(page);
        checker.check(`${label}: app boots Cards`, bootReady);
        if (!bootReady) {
          return;
        }
        const navigated = await navigateViaRail(page, "activity");
        checker.check(`${label}: rail opens Activity`, navigated);
        if (!navigated) {
          return;
        }
        const focusReady = await selectProjectFocus(
          page,
          SEED_IDS.projectHarbor,
        );
        checker.check(`${label}: project focus selects Harbor`, focusReady);
        const rowVisible = await waitForVisible(
          page,
          `button[data-activity-line][data-activity-target="task:${SEED_IDS.taskBlocked}"]`,
        );
        checker.check(
          `${label}: Harbor activity row is visible after focus`,
          rowVisible,
        );
        if (!rowVisible) {
          return;
        }
        const draft = "activity draft preserved across Settings";
        const draftReady = await fillComposerDraft(page, draft);
        checker.check(
          `${label}: composer draft types in Activity`,
          draftReady,
        );
        const beforeActivity = await snapshotActivityState(page);
        checker.check(
          `${label}: Activity stage and Harbor row render before Settings`,
          beforeActivity.stageVisible &&
            beforeActivity.rowCount >= 1 &&
            beforeActivity.taskBlockedRowVisible,
          JSON.stringify(beforeActivity),
        );
        const expectedWidth = expectedContentWidth(
          "activity",
          DEFAULT_VIEWPORT.width,
        );
        const beforeWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Activity content sheet width before Settings`,
          beforeWidth,
          expectedWidth,
        );

        const opened = await openSettingsViaRail(page, "activity");
        checkSettingsOpenPresentation(
          checker,
          `${label} rail-open`,
          "activity",
          opened,
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        const duringWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Activity content sheet width during Settings`,
          duringWidth,
          expectedWidth,
        );
        checker.check(
          `${label}: project focus stays Harbor during Settings`,
          (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          `${label}: composer draft stays during Settings`,
          (await composerValue(page)) === draft,
          `draft=${JSON.stringify(await composerValue(page))}`,
        );
        const duringActivity = await snapshotActivityState(page);
        checker.check(
          `${label}: Activity stage and rows stay rendered during Settings`,
          duringActivity.stageVisible &&
            duringActivity.rowCount === beforeActivity.rowCount &&
            duringActivity.taskBlockedRowVisible &&
            duringActivity.selectedRowCount === 0,
          JSON.stringify({ before: beforeActivity, during: duringActivity }),
        );

        await page
          .locator('.shell-rail button[data-shell-destination="settings"]')
          .first()
          .click();
        const restored = await waitForWorkspaceRestored(page, "activity");
        checkWorkspaceRestored(
          checker,
          `${label}: rail toggle`,
          "activity",
          restored,
        );
        if (restored === null) {
          return;
        }
        const afterWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Activity content sheet width after Settings closes`,
          afterWidth,
          expectedWidth,
        );
        checker.check(
          `${label}: project focus stays Harbor after Settings closes`,
          (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          `${label}: composer draft stays after Settings closes`,
          (await composerValue(page)) === draft,
          `draft=${JSON.stringify(await composerValue(page))}`,
        );
        const afterActivity = await snapshotActivityState(page);
        checker.check(
          `${label}: Activity stage and rows persist after Settings closes`,
          afterActivity.stageVisible &&
            afterActivity.rowCount === beforeActivity.rowCount &&
            afterActivity.taskBlockedRowVisible &&
            afterActivity.selectedRowCount === 0,
          JSON.stringify({ before: beforeActivity, after: afterActivity }),
        );
      },
    );

    // 4. Conversation: rail open, scroll/draft/focus preservation, width clamp.
    await withApp(
      context,
      checker,
      "settings-destination conversation",
      {
        conversationTranscripts: {
          [SEED_IDS.sessionMind]: buildLongConversationTranscript(48),
        },
      },
      async ({ page }) => {
        const label = "settings-destination conversation";
        const bootReady = await waitForCardsReady(page);
        checker.check(`${label}: app boots Cards`, bootReady);
        if (!bootReady) {
          return;
        }
        const openedConversation = await openConversationViaHeader(page);
        checker.check(
          `${label}: header opens Conversation`,
          openedConversation,
        );
        if (!openedConversation) {
          return;
        }
        const focusReady = await selectProjectFocus(
          page,
          SEED_IDS.projectHarbor,
        );
        checker.check(`${label}: project focus selects Harbor`, focusReady);
        const draft = "conversation draft preserved across Settings";
        const draftReady = await fillComposerDraft(page, draft);
        checker.check(
          `${label}: composer draft types in Conversation`,
          draftReady,
        );
        const scrolledTop = await scrollConversationMiddle(page);
        checker.check(
          `${label}: long conversation scrolls to a mid offset`,
          scrolledTop !== null && scrolledTop > 0,
          `scrollTop=${String(scrolledTop)}`,
        );
        if (scrolledTop === null) {
          return;
        }
        const jumpVisible = await waitForVisible(
          page,
          "[data-conversation-jump-to-latest]",
          2000,
        );
        checker.check(
          `${label}: scrolled conversation exposes jump to latest`,
          jumpVisible,
        );
        const beforeConversation = await snapshotConversationState(page);
        checker.check(
          `${label}: Conversation stage and list render before Settings`,
          beforeConversation.stageVisible &&
            beforeConversation.listVisible &&
            beforeConversation.messageCount > 0,
          JSON.stringify(beforeConversation),
        );
        const expectedWidth = expectedContentWidth(
          "conversation",
          DEFAULT_VIEWPORT.width,
        );
        const beforeWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Conversation content sheet width before Settings`,
          beforeWidth,
          expectedWidth,
        );

        const opened = await openSettingsViaRail(page, "conversation");
        checkSettingsOpenPresentation(
          checker,
          `${label} rail-open`,
          "conversation",
          opened,
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        const duringWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Conversation content sheet width during Settings`,
          duringWidth,
          expectedWidth,
        );
        checker.check(
          `${label}: project focus stays Harbor during Settings`,
          (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          `${label}: composer draft stays during Settings`,
          (await composerValue(page)) === draft,
          `draft=${JSON.stringify(await composerValue(page))}`,
        );
        const duringConversation = await snapshotConversationState(page);
        checker.check(
          `${label}: Conversation stage and scroll position stay during Settings`,
          duringConversation.stageVisible &&
            duringConversation.listVisible &&
            duringConversation.messageCount ===
              beforeConversation.messageCount &&
            Math.abs(duringConversation.scrollTop - beforeConversation.scrollTop) <=
              GEOMETRY_TOLERANCE,
          JSON.stringify({
            before: beforeConversation,
            during: duringConversation,
          }),
        );

        await page
          .locator("[data-settings-dialog] [data-settings-close]")
          .first()
          .click();
        const restored = await waitForWorkspaceRestored(page, "conversation");
        checkWorkspaceRestored(
          checker,
          `${label}: close control`,
          "conversation",
          restored,
        );
        if (restored === null) {
          return;
        }
        const afterWidth = await contentRailWidth(page);
        checkWidth(
          checker,
          `${label}: Conversation content sheet width after Settings closes`,
          afterWidth,
          expectedWidth,
        );
        checker.check(
          `${label}: project focus stays Harbor after Settings closes`,
          (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
          `focus=${await projectFocusValue(page)}`,
        );
        checker.check(
          `${label}: composer draft stays after Settings closes`,
          (await composerValue(page)) === draft,
          `draft=${JSON.stringify(await composerValue(page))}`,
        );
        const afterConversation = await snapshotConversationState(page);
        checker.check(
          `${label}: Conversation stage and scroll position persist after Settings closes`,
          afterConversation.stageVisible &&
            afterConversation.listVisible &&
            afterConversation.messageCount ===
              beforeConversation.messageCount &&
            Math.abs(afterConversation.scrollTop - beforeConversation.scrollTop) <=
              GEOMETRY_TOLERANCE,
          JSON.stringify({
            before: beforeConversation,
            after: afterConversation,
          }),
        );
      },
    );

    // 5. Modal-open flows: Control+Comma closes Card, Task, and Activity modals.
    await withApp(
      context,
      checker,
      "settings-destination modal flows",
      {},
      async ({ page }) => {
        const label = "settings-destination modal flows";
        const bootReady = await waitForCardsReady(page);
        checker.check(`${label}: app boots Cards`, bootReady);
        if (!bootReady) {
          return;
        }

        // Card detail modal flow.
        await page.locator("[data-card-find-open]").first().click();
        const findReady = await waitForVisible(
          page,
          "[data-card-find-input]",
        );
        checker.check(`${label}: Cards find input opens before modal`, findReady);
        if (!findReady) {
          return;
        }
        await page.locator("[data-card-find-input]").first().fill("DeepSeek");
        const findCountReady = await waitForText(
          page,
          "[data-find-count]",
          "1 of 1",
        );
        checker.check(
          `${label}: Cards find filters to the decision card`,
          findCountReady,
        );
        const cardRow = `button[data-card-row][data-card-id="${SEED_IDS.cardDecision}"]`;
        const cardRowReady = await waitForVisible(page, cardRow);
        checker.check(`${label}: decision card row visible`, cardRowReady);
        if (!cardRowReady) {
          return;
        }
        await page.locator(cardRow).first().click();
        const cardModalReady = await waitForCondition(
          page,
          async () =>
            await page.evaluate(
              ({
                cardId,
                title,
              }: {
                cardId: string;
                title: string;
              }) => {
                const modal = document.querySelector(
                  '[data-detail-modal="card"]',
                );
                if (!(modal instanceof HTMLElement)) {
                  return false;
                }
                const rect = modal.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) {
                  return false;
                }
                if (
                  modal.getAttribute("role") !== "dialog" ||
                  modal.getAttribute("aria-modal") !== "true"
                ) {
                  return false;
                }
                const host = modal.querySelector(
                  `.card-host[data-card-id="${cardId}"]`,
                );
                if (!(host instanceof HTMLElement)) {
                  return false;
                }
                const heading = host.querySelector("[data-card-title]");
                return (
                  heading !== null &&
                  (heading.textContent?.includes(title) ?? false)
                );
              },
              {
                cardId: SEED_IDS.cardDecision,
                title: SEED_TEXT.cardDecisionTitle,
              },
            ),
        );
        checker.check(
          `${label}: Card detail modal opens from card row`,
          cardModalReady === true,
        );
        if (cardModalReady !== true) {
          return;
        }
        const cardOpened = await openSettingsViaShortcut(page, "cards");
        checkSettingsOpenPresentation(
          checker,
          `${label} Card modal shortcut`,
          "cards",
          cardOpened,
        );
        if (!cardOpened.ready || cardOpened.snapshot === null) {
          return;
        }
        const cardsDuring = await snapshotCardsState(page);
        checker.check(
          `${label}: Card modal closes and Cards find state stays during Settings`,
          cardsDuring.cardsStageVisible &&
            cardsDuring.findOpen &&
            cardsDuring.findValue === "DeepSeek" &&
            cardsDuring.findCount === "1 of 1" &&
            cardsDuring.selectedRowCount === 0,
          JSON.stringify(cardsDuring),
        );
        await page
          .locator("[data-settings-dialog] [data-settings-close]")
          .first()
          .click();
        const cardsRestored = await waitForWorkspaceRestored(page, "cards");
        checkWorkspaceRestored(
          checker,
          `${label}: Card modal flow`,
          "cards",
          cardsRestored,
        );
        if (cardsRestored === null) {
          return;
        }
        const cardsAfter = await snapshotCardsState(page);
        checker.check(
          `${label}: Card modal flow returns to Cards with no stale modal or selection`,
          cardsAfter.cardsStageVisible &&
            cardsAfter.findOpen &&
            cardsAfter.findValue === "DeepSeek" &&
            cardsAfter.findCount === "1 of 1" &&
            cardsAfter.selectedRowCount === 0 &&
            cardsRestored.modalCount === 0,
          JSON.stringify({ cardsAfter, restored: cardsRestored }),
        );

        // Task detail modal flow.
        const tasksNavigated = await navigateViaRail(page, "tasks");
        checker.check(`${label}: rail opens Tasks after Card flow`, tasksNavigated);
        if (!tasksNavigated) {
          return;
        }
        const taskRow = `button[data-task-id="${SEED_IDS.taskBuild}"]`;
        const taskRowReady = await waitForVisible(page, taskRow);
        checker.check(`${label}: ready task row visible`, taskRowReady);
        if (!taskRowReady) {
          return;
        }
        await page.locator(taskRow).first().click();
        const taskModalReady = await waitForCondition(
          page,
          async () =>
            await page.evaluate((title: string) => {
              const modal = document.querySelector(
                '[data-detail-modal="task"]',
              );
              if (!(modal instanceof HTMLElement)) {
                return false;
              }
              const rect = modal.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) {
                return false;
              }
              if (
                modal.getAttribute("role") !== "dialog" ||
                modal.getAttribute("aria-modal") !== "true"
              ) {
                return false;
              }
              const detail = modal.querySelector("[data-task-detail]");
              if (!(detail instanceof HTMLElement)) {
                return false;
              }
              return detail.textContent?.includes(title) === true;
            }, SEED_TEXT.taskBuildTitle),
        );
        checker.check(
          `${label}: Task detail modal opens from task row`,
          taskModalReady === true,
        );
        if (taskModalReady !== true) {
          return;
        }
        const taskOpened = await openSettingsViaShortcut(page, "tasks");
        checkSettingsOpenPresentation(
          checker,
          `${label} Task modal shortcut`,
          "tasks",
          taskOpened,
        );
        if (!taskOpened.ready || taskOpened.snapshot === null) {
          return;
        }
        const tasksDuring = await snapshotTasksState(page, SEED_IDS.taskBuild);
        checker.check(
          `${label}: Task modal closes and Tasks filter state stays during Settings`,
          tasksDuring.stageVisible &&
            tasksDuring.filters.ready === "true" &&
            tasksDuring.specificRowCount === 1 &&
            tasksDuring.specificRowVisible &&
            tasksDuring.selectedRowCount === 0,
          JSON.stringify(tasksDuring),
        );
        await page
          .locator("[data-settings-dialog] [data-settings-close]")
          .first()
          .click();
        const tasksRestored = await waitForWorkspaceRestored(page, "tasks");
        checkWorkspaceRestored(
          checker,
          `${label}: Task modal flow`,
          "tasks",
          tasksRestored,
        );
        if (tasksRestored === null) {
          return;
        }
        const tasksAfter = await snapshotTasksState(page, SEED_IDS.taskBuild);
        checker.check(
          `${label}: Task modal flow returns to Tasks with no stale modal or selection`,
          tasksAfter.stageVisible &&
            tasksAfter.filters.ready === "true" &&
            tasksAfter.selectedRowCount === 0 &&
            tasksRestored.modalCount === 0,
          JSON.stringify({ tasksAfter, restored: tasksRestored }),
        );

        // Activity detail modal flow.
        const activityNavigated = await navigateViaRail(page, "activity");
        checker.check(
          `${label}: rail opens Activity after Task flow`,
          activityNavigated,
        );
        if (!activityNavigated) {
          return;
        }
        const activityRow = `button[data-activity-line][data-activity-target="task:${SEED_IDS.taskBlocked}"]`;
        const activityRowReady = await waitForVisible(page, activityRow);
        checker.check(
          `${label}: activity event row visible`,
          activityRowReady,
        );
        if (!activityRowReady) {
          return;
        }
        await page.locator(activityRow).first().click();
        const activityModalReady = await waitForCondition(
          page,
          async () =>
            await page.evaluate(() => {
              const modal = document.querySelector(
                '[data-detail-modal="activity"]',
              );
              if (!(modal instanceof HTMLElement)) {
                return false;
              }
              const rect = modal.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) {
                return false;
              }
              if (
                modal.getAttribute("role") !== "dialog" ||
                modal.getAttribute("aria-modal") !== "true"
              ) {
                return false;
              }
              const title = modal.querySelector(
                "h2[data-activity-modal-title]",
              );
              return (
                title !== null &&
                (title.textContent?.trim().length ?? 0) > 0
              );
            }),
        );
        checker.check(
          `${label}: Activity detail modal opens from event row`,
          activityModalReady === true,
        );
        if (activityModalReady !== true) {
          return;
        }
        const activityOpened = await openSettingsViaShortcut(
          page,
          "activity",
        );
        checkSettingsOpenPresentation(
          checker,
          `${label} Activity modal shortcut`,
          "activity",
          activityOpened,
        );
        if (!activityOpened.ready || activityOpened.snapshot === null) {
          return;
        }
        const activityDuring = await snapshotActivityState(page);
        checker.check(
          `${label}: Activity modal closes and stage state stays during Settings`,
          activityDuring.stageVisible &&
            activityDuring.rowCount >= 1 &&
            activityDuring.taskBlockedRowVisible &&
            activityDuring.selectedRowCount === 0,
          JSON.stringify(activityDuring),
        );
        await page
          .locator("[data-settings-dialog] [data-settings-close]")
          .first()
          .click();
        const activityRestored = await waitForWorkspaceRestored(
          page,
          "activity",
        );
        checkWorkspaceRestored(
          checker,
          `${label}: Activity modal flow`,
          "activity",
          activityRestored,
        );
        if (activityRestored === null) {
          return;
        }
        const activityAfter = await snapshotActivityState(page);
        checker.check(
          `${label}: Activity modal flow returns to Activity with no stale modal or selection`,
          activityAfter.stageVisible &&
            activityAfter.taskBlockedRowVisible &&
            activityAfter.selectedRowCount === 0 &&
            activityRestored.modalCount === 0,
          JSON.stringify({ activityAfter, restored: activityRestored }),
        );
      },
    );

    // 6. Dismissal paths: close control, Escape, scrim, rail toggle, rail navigate.
    await withApp(
      context,
      checker,
      "settings-destination dismissals",
      {},
      async ({ page }) => {
        const label = "settings-destination dismissals";
        const bootReady = await waitForCardsReady(page);
        checker.check(`${label}: app boots Cards`, bootReady);
        if (!bootReady) {
          return;
        }
        const focusReady = await selectProjectFocus(
          page,
          SEED_IDS.projectHarbor,
        );
        checker.check(`${label}: project focus selects Harbor`, focusReady);
        const draft = "dismissal draft preserved across Settings";
        const draftReady = await fillComposerDraft(page, draft);
        checker.check(`${label}: composer draft types`, draftReady);
        await page.locator("[data-card-find-open]").first().click();
        const findReady = await waitForVisible(
          page,
          "[data-card-find-input]",
        );
        checker.check(`${label}: Cards find input opens`, findReady);
        if (!findReady) {
          return;
        }
        await page.locator("[data-card-find-input]").first().fill("Plan");
        const findCountReady = await waitForText(
          page,
          "[data-find-count]",
          "1 of 1",
        );
        checker.check(
          `${label}: Cards find filters to one card`,
          findCountReady,
        );

        const checkCardsStateAfterDismiss = async (
          pathLabel: string,
        ): Promise<void> => {
          const state = await snapshotCardsState(page);
          checker.check(
            `${label}: ${pathLabel} preserves Cards find state`,
            state.cardsStageVisible &&
              state.findOpen &&
              state.findValue === "Plan" &&
              state.findCount === "1 of 1" &&
              state.selectedRowCount === 0,
            JSON.stringify(state),
          );
          checker.check(
            `${label}: ${pathLabel} preserves project focus`,
            (await projectFocusValue(page)) === SEED_IDS.projectHarbor,
            `focus=${await projectFocusValue(page)}`,
          );
          checker.check(
            `${label}: ${pathLabel} preserves composer draft`,
            (await composerValue(page)) === draft,
            `draft=${JSON.stringify(await composerValue(page))}`,
          );
        };

        // Close control dismissal.
        let opened = await openSettingsViaRail(page, "cards");
        checkSettingsOpenPresentation(
          checker,
          `${label} control rail-open`,
          "cards",
          opened,
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        await page
          .locator("[data-settings-dialog] [data-settings-close]")
          .first()
          .click();
        let restored = await waitForWorkspaceRestored(page, "cards");
        checkWorkspaceRestored(
          checker,
          `${label}: close control`,
          "cards",
          restored,
        );
        if (restored === null) {
          return;
        }
        await checkCardsStateAfterDismiss("close control");
        await checkFocusOnSettingsRailTrigger(
          checker,
          page,
          `${label}: close control returns focus to the Settings rail trigger`,
        );

        // Escape dismissal.
        opened = await openSettingsViaRail(page, "cards");
        checker.check(
          `${label}: Settings reopens for Escape dismissal`,
          opened.ready && opened.snapshot !== null,
          JSON.stringify({ ready: opened.ready }),
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        await page.keyboard.press("Escape");
        restored = await waitForWorkspaceRestored(page, "cards");
        checkWorkspaceRestored(
          checker,
          `${label}: Escape`,
          "cards",
          restored,
        );
        if (restored !== null) {
          await checkCardsStateAfterDismiss("Escape");
        }
        await checkFocusOnSettingsRailTrigger(
          checker,
          page,
          `${label}: Escape returns focus to the Settings rail trigger`,
        );

        // Scrim dismissal.
        opened = await openSettingsViaRail(page, "cards");
        checker.check(
          `${label}: Settings reopens for scrim dismissal`,
          opened.ready && opened.snapshot !== null,
          JSON.stringify({ ready: opened.ready }),
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        const scrimPoint = await snapshotScrimPoint(page);
        await page
          .locator("[data-settings-scrim]")
          .first()
          .click({ position: scrimPoint });
        restored = await waitForWorkspaceRestored(page, "cards");
        checkWorkspaceRestored(
          checker,
          `${label}: scrim click`,
          "cards",
          restored,
        );
        if (restored !== null) {
          await checkCardsStateAfterDismiss("scrim click");
        }
        await checkFocusOnSettingsRailTrigger(
          checker,
          page,
          `${label}: scrim click returns focus to the Settings rail trigger`,
        );

        // Settings rail toggle dismissal.
        opened = await openSettingsViaRail(page, "cards");
        checker.check(
          `${label}: Settings reopens for rail toggle dismissal`,
          opened.ready && opened.snapshot !== null,
          JSON.stringify({ ready: opened.ready }),
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        await page
          .locator('.shell-rail button[data-shell-destination="settings"]')
          .first()
          .click();
        restored = await waitForWorkspaceRestored(page, "cards");
        checkWorkspaceRestored(
          checker,
          `${label}: settings rail toggle`,
          "cards",
          restored,
        );
        if (restored !== null) {
          await checkCardsStateAfterDismiss("settings rail toggle");
        }
        await checkFocusOnSettingsRailTrigger(
          checker,
          page,
          `${label}: settings rail toggle returns focus to the Settings rail trigger`,
        );

        // Shortcut-opened Settings without a focused opener falls back to the rail trigger.
        await page.evaluate(() => {
          const active = document.activeElement;
          if (active instanceof HTMLElement) {
            active.blur();
          }
        });
        opened = await openSettingsViaShortcut(page, "cards");
        checker.check(
          `${label}: Settings opens from shortcut with no focused opener`,
          opened.ready && opened.snapshot !== null,
          JSON.stringify({ ready: opened.ready }),
        );
        if (opened.ready && opened.snapshot !== null) {
          await page.keyboard.press("Escape");
          restored = await waitForWorkspaceRestored(page, "cards");
          checkWorkspaceRestored(
            checker,
            `${label}: shortcut without opener Escape`,
            "cards",
            restored,
          );
          await checkFocusOnSettingsRailTrigger(
            checker,
            page,
            `${label}: shortcut without a focused opener dismisses back to the Settings rail trigger`,
          );
        }

        // Shortcut-opened Settings restores focus to the previously focused control.
        const openerRow = page.locator("button[data-card-row]").first();
        const openerId = await openerRow.getAttribute("data-card-id");
        await openerRow.focus();
        opened = await openSettingsViaShortcut(page, "cards", {
          preserveFocus: true,
        });
        checker.check(
          `${label}: Settings opens from shortcut for opener focus restoration`,
          opened.ready && opened.snapshot !== null,
          JSON.stringify({ ready: opened.ready }),
        );
        if (opened.ready && opened.snapshot !== null) {
          await page.keyboard.press("Escape");
          restored = await waitForWorkspaceRestored(page, "cards");
          checkWorkspaceRestored(
            checker,
            `${label}: shortcut Escape`,
            "cards",
            restored,
          );
          if (restored !== null) {
            await checkCardsStateAfterDismiss("shortcut Escape");
          }
          const restoredOpener = await waitForActiveElement(
            page,
            (snapshot) =>
              snapshot.cardRow &&
              snapshot.cardId !== null &&
              snapshot.cardId === openerId,
          );
          checker.check(
            `${label}: shortcut Escape returns focus to the previously focused control`,
            restoredOpener !== null,
            JSON.stringify(
              restoredOpener ?? (await snapshotActiveElement(page)),
            ),
          );
        }

        // Another rail destination closes Settings and navigates.
        opened = await openSettingsViaRail(page, "cards");
        checker.check(
          `${label}: Settings reopens for rail navigation dismissal`,
          opened.ready && opened.snapshot !== null,
          JSON.stringify({ ready: opened.ready }),
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        await page
          .locator('.shell-rail button[data-shell-destination="tasks"]')
          .first()
          .click();
        const tasksRestored = await waitForWorkspaceRestored(page, "tasks");
        checkWorkspaceRestored(
          checker,
          `${label}: another rail destination`,
          "tasks",
          tasksRestored,
        );
        if (tasksRestored !== null) {
          const tasksReady = await waitForTasksReady(page);
          checker.check(
            `${label}: navigating to Tasks while Settings is open closes Settings and renders Tasks`,
            tasksReady &&
              tasksRestored.dialogCount === 0 &&
              tasksRestored.layerCount === 0 &&
              tasksRestored.activeDestination === "tasks" &&
              tasksRestored.workspaceView === "tasks",
            JSON.stringify({ tasksReady, restored: tasksRestored }),
          );
        }
      },
    );

    // 7. Startup persistence: stored Settings destination boots Cards and is never saved.
    await withApp(
      context,
      checker,
      "settings-destination startup",
      {
        localStorage: {
          [PREFERENCES_KEY]: JSON.stringify({
            destination: "settings",
            projectFocus: null,
          }),
        },
      },
      async ({ page }) => {
        const label = "settings-destination startup";
        const bootReady = await waitForCardsReady(page);
        checker.check(`${label}: app boots with Cards stage`, bootReady);
        if (!bootReady) {
          return;
        }
        const boot = await waitForCondition(
          page,
          async () =>
            await page.evaluate(() => {
              const app = document.querySelector(".app");
              if (!(app instanceof HTMLElement)) {
                return null;
              }
              const activeDestination = app.getAttribute(
                "data-active-destination",
              );
              const workspaceView = app.getAttribute("data-workspace-view");
              if (activeDestination !== "cards" || workspaceView !== "cards") {
                return null;
              }
              if (
                document.querySelector("[data-settings-dialog]") !== null ||
                document.querySelector("[data-settings-dialog-layer]") !== null
              ) {
                return null;
              }
              const current = Array.from(
                document.querySelectorAll(
                  '.shell-rail button[data-shell-destination][aria-current="page"]',
                ),
              )
                .map((element) => element.getAttribute("data-shell-destination"))
                .filter((value): value is string => value !== null);
              if (current.length !== 1 || current[0] !== "cards") {
                return null;
              }
              const heading = document.getElementById("shell-stage-heading");
              if (heading?.textContent?.trim() !== "Cards") {
                return null;
              }
              return { activeDestination, workspaceView, current };
            }),
        );
        checker.check(
          `${label}: stored settings destination boots Cards without a Settings dialog`,
          boot !== null,
          JSON.stringify(boot),
        );
        const bootFocus = await projectFocusValue(page);
        checker.check(
          `${label}: stored settings destination boots with All Projects focus`,
          bootFocus === "",
          `focus=${bootFocus}`,
        );
        const storedAfterBoot = await waitForCondition(page, async () => {
          const preferences = await readStoredPreferences(page);
          if (preferences === null) {
            return null;
          }
          if (preferences.destination === "settings") {
            return null;
          }
          return preferences;
        });
        checker.check(
          `${label}: stored destination is not settings after boot`,
          storedAfterBoot !== null &&
            storedAfterBoot.destination !== "settings",
          JSON.stringify(storedAfterBoot),
        );

        const opened = await openSettingsViaRail(page, "cards");
        checkSettingsOpenPresentation(
          checker,
          `${label} rail-open`,
          "cards",
          opened,
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        const storedWhileOpen = await waitForCondition(page, async () => {
          const preferences = await readStoredPreferences(page);
          if (preferences === null) {
            return null;
          }
          const destination = preferences.destination;
          if (destination === "settings") {
            return null;
          }
          if (
            destination !== "cards" &&
            destination !== "tasks" &&
            destination !== "activity"
          ) {
            return null;
          }
          return preferences;
        }, 2000);
        checker.check(
          `${label}: localStorage destination stays a page destination while Settings is open`,
          storedWhileOpen !== null &&
            storedWhileOpen.destination !== "settings",
          JSON.stringify(storedWhileOpen),
        );
      },
    );

    // 8. Palette stacking above Settings: geometry, inert/focus, layered Escape.
    await withApp(
      context,
      checker,
      "settings-destination palette stacking",
      {},
      async ({ page }) => {
        const label = "settings-destination palette stacking";
        const bootReady = await waitForCardsReady(page);
        checker.check(`${label}: app boots Cards`, bootReady);
        if (!bootReady) {
          return;
        }
        const opened = await openSettingsViaRail(page, "cards");
        checkSettingsOpenPresentation(
          checker,
          `${label} rail-open`,
          "cards",
          opened,
        );
        if (!opened.ready || opened.snapshot === null) {
          return;
        }
        const providersTab = page
          .locator('[data-settings-tab="providers"]')
          .first();
        await providersTab.click();
        const providersReady = await waitForCondition(page, async () =>
          await page.evaluate(() => {
            const dialog = document.querySelector(
              "section[data-settings-dialog]",
            );
            const tab = document.querySelector(
              '[data-settings-tab="providers"]',
            );
            const panel = document.querySelector(
              '[data-settings-panel="providers"]',
            );
            if (
              !(dialog instanceof HTMLElement) ||
              !(tab instanceof HTMLElement) ||
              !(panel instanceof HTMLElement)
            ) {
              return false;
            }
            const rect = panel.getBoundingClientRect();
            return (
              dialog.getAttribute("data-settings-section") === "providers" &&
              tab.getAttribute("aria-selected") === "true" &&
              rect.width > 0 &&
              rect.height > 0
            );
          }),
        );
        checker.check(
          `${label}: Settings switches to Providers before opening the palette`,
          providersReady === true,
        );
        if (providersReady !== true) {
          return;
        }
        await providersTab.focus();
        const openerFocused = await page.evaluate(
          () =>
            document.activeElement?.matches(
              '[data-settings-tab="providers"]',
            ) ?? false,
        );
        checker.check(
          `${label}: Providers tab holds focus as the palette opener`,
          openerFocused,
        );

        await page.keyboard.press("Control+K");
        const paletteOpen = await waitForVisible(
          page,
          "[data-command-palette] [role='dialog']",
          3000,
        );
        checker.check(
          `${label}: Ctrl+K opens the command palette above Settings`,
          paletteOpen,
        );
        if (!paletteOpen) {
          return;
        }
        const inputFocused =
          (await waitForCondition(
            page,
            async () =>
              await page.evaluate(
                () =>
                  document.activeElement?.matches(".shell-palette-input") ??
                  false,
              ),
            1500,
          )) === true;
        const paletteState = await page.evaluate(() => {
          const palette = document.querySelector(
            "[data-command-palette] [role='dialog']",
          );
          const backdrop = document.querySelector("[data-command-palette]");
          const settings = document.querySelector(
            "section[data-settings-dialog]",
          );
          const layer = document.querySelector("[data-settings-dialog-layer]");
          if (
            !(palette instanceof HTMLElement) ||
            !(backdrop instanceof HTMLElement) ||
            !(settings instanceof HTMLElement) ||
            !(layer instanceof HTMLElement)
          ) {
            return null;
          }
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          const header = document.querySelector("header.shell-header");
          const rail = document.querySelector("nav.shell-rail");
          const settingsClose = document.querySelector("[data-settings-close]");
          const settingsTab = document.querySelector(
            '[data-settings-tab="providers"]',
          );
          const paletteRect = palette.getBoundingClientRect();
          const settingsRect = settings.getBoundingClientRect();
          const left = Math.max(paletteRect.left, settingsRect.left);
          const right = Math.min(paletteRect.right, settingsRect.right);
          const top = Math.max(paletteRect.top, settingsRect.top);
          const bottom = Math.min(paletteRect.bottom, settingsRect.bottom);
          const overlaps = right > left && bottom > top;
          const sharedPoint = overlaps
            ? document.elementFromPoint(
                (left + right) / 2,
                (top + bottom) / 2,
              )
            : null;
          const paletteCenterPoint = document.elementFromPoint(
            paletteRect.left + paletteRect.width / 2,
            paletteRect.top + paletteRect.height / 2,
          );
          const paletteZ = Number.parseInt(
            window.getComputedStyle(backdrop).zIndex,
            10,
          );
          const layerZ = Number.parseInt(
            window.getComputedStyle(layer).zIndex,
            10,
          );
          return {
            overlaps,
            sharedPointInPalette:
              sharedPoint !== null && palette.contains(sharedPoint),
            paletteCenterInPalette:
              paletteCenterPoint !== null &&
              palette.contains(paletteCenterPoint),
            paletteCenteredHorizontally:
              Math.abs(
                paletteRect.left +
                  paletteRect.width / 2 -
                  window.innerWidth / 2,
              ) <= 2,
            paletteZ,
            layerZ,
            paletteAboveSettings:
              Number.isFinite(paletteZ) &&
              Number.isFinite(layerZ) &&
              paletteZ > layerZ,
            paletteAriaModal: palette.getAttribute("aria-modal"),
            paletteInert: isInert(palette),
            focusInsidePalette:
              document.activeElement !== null &&
              palette.contains(document.activeElement),
            settingsInert: isInert(settings),
            settingsCloseInert: isInert(settingsClose),
            settingsTabInert: isInert(settingsTab),
            headerInert: isInert(header),
            railInert: isInert(rail),
          };
        });
        checker.check(
          `${label}: palette renders as a topmost modal at the viewport center above the Settings dialog`,
          paletteState !== null &&
            paletteState.overlaps &&
            paletteState.sharedPointInPalette &&
            paletteState.paletteCenterInPalette &&
            paletteState.paletteCenteredHorizontally &&
            paletteState.paletteAboveSettings &&
            paletteState.paletteAriaModal === "true",
          JSON.stringify(paletteState),
        );
        checker.check(
          `${label}: focus moves inside the palette input`,
          inputFocused &&
            paletteState !== null &&
            paletteState.focusInsidePalette,
          `inputFocused=${inputFocused} state=${JSON.stringify(paletteState)}`,
        );
        checker.check(
          `${label}: Settings dialog, header, and rail are inert while the palette is open`,
          paletteState !== null &&
            !paletteState.paletteInert &&
            paletteState.settingsInert &&
            paletteState.settingsCloseInert &&
            paletteState.settingsTabInert &&
            paletteState.headerInert &&
            paletteState.railInert,
          JSON.stringify(paletteState),
        );

        await page.keyboard.press("Escape");
        const paletteClosed = await waitForAbsent(
          page,
          "[data-command-palette]",
          3000,
        );
        const openerFocusRestored =
          (await waitForCondition(
            page,
            async () =>
              await page.evaluate(() => {
                const active = document.activeElement;
                const tab = document.querySelector(
                  '[data-settings-tab="providers"]',
                );
                return active instanceof HTMLElement && active === tab;
              }),
            2000,
          )) === true;
        const afterPaletteEscape = await page.evaluate(() => {
          const isInert = (element: Element | null): boolean =>
            element !== null &&
            (element.hasAttribute("inert") ||
              element.closest("[inert]") !== null);
          const dialog = document.querySelector("section[data-settings-dialog]");
          const app = document.querySelector(".app");
          const header = document.querySelector("header.shell-header");
          const rail = document.querySelector("nav.shell-rail");
          const settingsClose = document.querySelector("[data-settings-close]");
          const stage = document.querySelector(".shell-stage");
          const sheet = document.querySelector(".shell-content-sheet");
          const inertElements = Array.from(
            document.querySelectorAll("[inert]"),
          );
          return {
            dialogOpen:
              dialog instanceof HTMLElement &&
              dialog.getAttribute("role") === "dialog",
            section:
              dialog instanceof HTMLElement
                ? dialog.getAttribute("data-settings-section")
                : null,
            activeDestination:
              app?.getAttribute("data-active-destination") ?? null,
            workspaceView: app?.getAttribute("data-workspace-view") ?? null,
            dialogInert: isInert(dialog),
            headerInert: isInert(header),
            railInert: isInert(rail),
            settingsCloseInert: isInert(settingsClose),
            onlyCoveredWorkspaceInert:
              inertElements.length === 2 &&
              inertElements.every(
                (element) =>
                  element.classList.contains("shell-stage") ||
                  element.classList.contains("shell-content-sheet"),
              ),
            stageInert: stage !== null && stage.hasAttribute("inert"),
            sheetInert: sheet !== null && sheet.hasAttribute("inert"),
          };
        });
        checker.check(
          `${label}: Escape closes only the palette, keeps Settings open on Providers, and restores opener focus`,
          paletteClosed &&
            afterPaletteEscape.dialogOpen &&
            afterPaletteEscape.section === "providers" &&
            afterPaletteEscape.activeDestination === "settings" &&
            afterPaletteEscape.workspaceView === "cards" &&
            openerFocusRestored,
          JSON.stringify({ ...afterPaletteEscape, openerFocusRestored }),
        );
        checker.check(
          `${label}: palette close restores inert to only the workspace covered by Settings`,
          afterPaletteEscape.onlyCoveredWorkspaceInert &&
            afterPaletteEscape.stageInert &&
            afterPaletteEscape.sheetInert &&
            !afterPaletteEscape.dialogInert &&
            !afterPaletteEscape.headerInert &&
            !afterPaletteEscape.railInert &&
            !afterPaletteEscape.settingsCloseInert,
          JSON.stringify(afterPaletteEscape),
        );

        await page.keyboard.press("Escape");
        const restored = await waitForWorkspaceRestored(page, "cards");
        checkWorkspaceRestored(
          checker,
          `${label}: second Escape`,
          "cards",
          restored,
        );
        await checkFocusOnSettingsRailTrigger(
          checker,
          page,
          `${label}: second Escape returns focus to the Settings rail trigger`,
        );
      },
    );

    // 9. Narrow width (<=860px): drawer coordination, state preservation, and focus flow.
    await withApp(
      context,
      checker,
      "settings-destination narrow flow",
      { viewport: NARROW_SETTINGS_VIEWPORT },
      async ({ page }) => {
        const label = "settings-destination narrow flow";
        const ready = await waitForCardsReady(page);
        checker.check(`${label}: app boots Cards at narrow width`, ready);
        if (!ready) {
          return;
        }

        const initialDrawer = await waitForCondition(page, async () => {
          const snapshot = await readNarrowSettingsSnapshot(page, "cards");
          const ok =
            snapshot.activeDestination === "cards" &&
            snapshot.workspaceView === "cards" &&
            snapshot.contentRailState === "open" &&
            snapshot.sheetVisible &&
            snapshot.sheetDialogRole === "dialog" &&
            snapshot.sheetDialogAriaModal === "true" &&
            snapshot.sheetClosePresent;
          return ok ? snapshot : null;
        });
        checker.check(
          `${label}: narrow drawer opens by default with content sheet as modal dialog`,
          initialDrawer !== null &&
            initialDrawer.contentRailState === "open" &&
            initialDrawer.sheetDialogRole === "dialog" &&
            initialDrawer.sheetDialogAriaModal === "true",
          JSON.stringify(
            initialDrawer === null
              ? null
              : {
                  contentRailState: initialDrawer.contentRailState,
                  sheetDialogRole: initialDrawer.sheetDialogRole,
                  sheetDialogAriaModal: initialDrawer.sheetDialogAriaModal,
                  sheetVisible: initialDrawer.sheetVisible,
                },
          ),
        );
        if (initialDrawer === null) {
          return;
        }

        // The open narrow drawer modal-inerts the rail per existing drawer
        // behavior; dispatch activation on the Settings trigger as in the
        // narrow accessibility axe check.
        await page
          .locator('.shell-rail button[data-shell-destination="settings"]')
          .first()
          .dispatchEvent("click");
        const openedWhileDrawerOpen = await waitForNarrowSettingsOpen(
          page,
          "cards",
        );
        checkNarrowSettingsOpenState(
          checker,
          `${label} rail-while-drawer-open`,
          "cards",
          openedWhileDrawerOpen,
        );
        if (openedWhileDrawerOpen === null) {
          return;
        }

        await page.keyboard.press("Escape");
        const restoredAfterEscape = await waitForNarrowWorkspaceRestored(
          page,
          "cards",
        );
        checkNarrowWorkspaceClosedState(
          checker,
          `${label} Escape`,
          "cards",
          restoredAfterEscape,
        );
        await checkFocusOnSettingsRailTrigger(
          checker,
          page,
          `${label}: Escape returns focus to the Settings rail trigger`,
        );
        if (restoredAfterEscape === null) {
          return;
        }

        await page.locator("[data-content-toggle]").first().click();
        const drawerOpenedByToggle = await waitForCondition(page, async () => {
          const snapshot = await readNarrowSettingsSnapshot(page, "cards");
          const ok =
            snapshot.contentRailState === "open" &&
            snapshot.sheetVisible &&
            snapshot.sheetDialogRole === "dialog" &&
            snapshot.sheetDialogAriaModal === "true" &&
            snapshot.sheetClosePresent;
          return ok ? snapshot : null;
        });
        checker.check(
          `${label}: content toggle opens the narrow drawer before shortcut entry`,
          drawerOpenedByToggle !== null,
          JSON.stringify(
            drawerOpenedByToggle === null
              ? null
              : {
                  contentRailState: drawerOpenedByToggle.contentRailState,
                  sheetVisible: drawerOpenedByToggle.sheetVisible,
                },
          ),
        );
        if (drawerOpenedByToggle === null) {
          return;
        }

        const shortcutOpened = await openSettingsViaShortcut(page, "cards");
        const openedByShortcut = shortcutOpened.ready
          ? await waitForNarrowSettingsOpen(page, "cards")
          : null;
        checkNarrowSettingsOpenState(
          checker,
          `${label} shortcut`,
          "cards",
          openedByShortcut,
        );
        checker.check(
          `${label}: shortcut closes the drawer and keeps header Project select and rail non-inert`,
          openedByShortcut !== null &&
            openedByShortcut.contentRailState === "closed" &&
            !openedByShortcut.sheetVisible &&
            !openedByShortcut.headerInert &&
            !openedByShortcut.headerControlInert &&
            !openedByShortcut.railInert &&
            !openedByShortcut.railControlInert,
          JSON.stringify(
            openedByShortcut === null
              ? null
              : {
                  contentRailState: openedByShortcut.contentRailState,
                  sheetVisible: openedByShortcut.sheetVisible,
                  headerInert: openedByShortcut.headerInert,
                  headerControlInert: openedByShortcut.headerControlInert,
                  railInert: openedByShortcut.railInert,
                  railControlInert: openedByShortcut.railControlInert,
                },
          ),
        );
        if (openedByShortcut === null) {
          return;
        }

        await page
          .locator("[data-settings-dialog] [data-settings-close]")
          .first()
          .click();
        const restoredAfterShortcut = await waitForNarrowWorkspaceRestored(
          page,
          "cards",
        );
        checkNarrowWorkspaceClosedState(
          checker,
          `${label} shortcut close control`,
          "cards",
          restoredAfterShortcut,
        );
        if (restoredAfterShortcut === null) {
          return;
        }

        const openedForTasks = await openNarrowSettingsViaRail(page, "cards");
        checkNarrowSettingsOpenState(
          checker,
          `${label} tasks rail-open`,
          "cards",
          openedForTasks,
        );
        if (openedForTasks === null) {
          return;
        }
        await page
          .locator('.shell-rail button[data-shell-destination="tasks"]')
          .first()
          .click();
        const tasksReady = await waitForTasksReady(page);
        const tasksDrawerOpen = await waitForCondition(page, async () => {
          const snapshot = await readNarrowSettingsSnapshot(page, "tasks");
          const ok =
            snapshot.activeDestination === "tasks" &&
            snapshot.workspaceView === "tasks" &&
            snapshot.settingsDialogCount === 0 &&
            snapshot.settingsLayerCount === 0 &&
            !snapshot.settingsDialogVisible &&
            snapshot.modalCount === 0 &&
            snapshot.contentRailState === "open" &&
            snapshot.sheetVisible &&
            snapshot.sheetDialogRole === "dialog" &&
            snapshot.sheetDialogAriaModal === "true" &&
            snapshot.sheetDialogLabelledBy === "shell-stage-heading" &&
            snapshot.sheetClosePresent &&
            snapshot.sheetDestination === "tasks" &&
            snapshot.focusInContentSheet &&
            snapshot.currentRailDestinations.length === 1 &&
            snapshot.currentRailDestinations[0] === "tasks";
          return ok ? snapshot : null;
        });
        checkNarrowDestinationDrawerOpen(
          checker,
          `${label} tasks navigation`,
          "tasks",
          tasksDrawerOpen,
          tasksReady,
        );
        if (tasksDrawerOpen === null) {
          return;
        }

        await page.keyboard.press("Escape");
        const tasksDrawerClosed = await waitForCondition(page, async () => {
          const snapshot = await readNarrowSettingsSnapshot(page, "tasks");
          const ok =
            snapshot.activeDestination === "tasks" &&
            snapshot.workspaceView === "tasks" &&
            snapshot.settingsDialogCount === 0 &&
            snapshot.settingsLayerCount === 0 &&
            snapshot.contentRailState === "closed" &&
            snapshot.sheetPresent &&
            !snapshot.sheetVisible &&
            snapshot.sheetDialogRole === null &&
            snapshot.sheetDialogAriaModal === null &&
            !snapshot.sheetClosePresent;
          return ok ? snapshot : null;
        });
        checker.check(
          `${label}: Escape closes the reopened Tasks drawer`,
          tasksDrawerClosed !== null,
          JSON.stringify(
            tasksDrawerClosed === null
              ? null
              : {
                  contentRailState: tasksDrawerClosed.contentRailState,
                  sheetVisible: tasksDrawerClosed.sheetVisible,
                  sheetDialogRole: tasksDrawerClosed.sheetDialogRole,
                },
          ),
        );
        if (tasksDrawerClosed === null) {
          return;
        }

        const openedForConversation = await openNarrowSettingsViaRail(
          page,
          "tasks",
        );
        checkNarrowSettingsOpenState(
          checker,
          `${label} conversation rail-open`,
          "tasks",
          openedForConversation,
        );
        if (openedForConversation === null) {
          return;
        }
        await page.locator("button[data-open-conversation]").first().click();
        const conversationReady = await waitForConversationReady(page);
        const conversationDrawerOpen = await waitForCondition(
          page,
          async () => {
            const snapshot = await readNarrowSettingsSnapshot(
              page,
              "conversation",
            );
            const ok =
              snapshot.activeDestination === "conversation" &&
              snapshot.workspaceView === "conversation" &&
              snapshot.settingsDialogCount === 0 &&
              snapshot.settingsLayerCount === 0 &&
              !snapshot.settingsDialogVisible &&
              snapshot.modalCount === 0 &&
              snapshot.contentRailState === "open" &&
              snapshot.sheetVisible &&
              snapshot.sheetDialogRole === "dialog" &&
              snapshot.sheetDialogAriaModal === "true" &&
              snapshot.sheetDialogLabelledBy === "shell-stage-heading" &&
              snapshot.sheetClosePresent &&
              snapshot.sheetDestination === "conversation" &&
              snapshot.focusInContentSheet &&
              snapshot.conversationPressed === "true" &&
              snapshot.currentRailDestinations.length === 0;
            return ok ? snapshot : null;
          },
        );
        checkNarrowDestinationDrawerOpen(
          checker,
          `${label} conversation header navigation`,
          "conversation",
          conversationDrawerOpen,
          conversationReady,
        );
        if (conversationDrawerOpen === null) {
          return;
        }

        await page.locator("[data-sheet-close]").first().click();
        const conversationDrawerClosed = await waitForCondition(
          page,
          async () => {
            const snapshot = await readNarrowSettingsSnapshot(
              page,
              "conversation",
            );
            const ok =
              snapshot.activeDestination === "conversation" &&
              snapshot.workspaceView === "conversation" &&
              snapshot.settingsDialogCount === 0 &&
              snapshot.settingsLayerCount === 0 &&
              snapshot.contentRailState === "closed" &&
              snapshot.sheetPresent &&
              !snapshot.sheetVisible &&
              snapshot.sheetDialogRole === null &&
              snapshot.sheetDialogAriaModal === null &&
              !snapshot.sheetClosePresent;
            return ok ? snapshot : null;
          },
        );
        checker.check(
          `${label}: closing the Conversation drawer leaves Settings closed`,
          conversationDrawerClosed !== null,
          JSON.stringify(
            conversationDrawerClosed === null
              ? null
              : {
                  activeDestination:
                    conversationDrawerClosed.activeDestination,
                  workspaceView: conversationDrawerClosed.workspaceView,
                  contentRailState:
                    conversationDrawerClosed.contentRailState,
                  sheetVisible: conversationDrawerClosed.sheetVisible,
                },
          ),
        );
      },
    );

    return checker.report;
  },
};
