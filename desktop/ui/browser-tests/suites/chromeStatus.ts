import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import type {
  AppPageHandle,
  AppPageOptions,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
} from "../lib/types";

const DEFAULT_VIEWPORT = { width: 1280, height: 800 };
const NARROW_VIEWPORT = { width: 820, height: 768 };
const WAIT_TIMEOUT_MS = 5000;
const RECONNECTING_TIMEOUT_MS = 3000;
const POLL_INTERVAL_MS = 40;
const FAST_POLL_INTERVAL_MS = 20;

const DYNAMIC_CARD_ID = "0190d8f0-0000-7000-8000-000000000801";
const DYNAMIC_CARD_REVISION_ID = "0190d8f0-0000-7000-8000-000000000802";
const DYNAMIC_CARD_TITLE = "Chrome status card";
const DYNAMIC_CARD_CREATED_AT = "2026-12-16T16:49:00.000Z";

const DYNAMIC_CARD_DETAIL = {
  actions: [],
  answeredAt: null,
  author: "host",
  createdAt: DYNAMIC_CARD_CREATED_AT,
  currentRevisionId: DYNAMIC_CARD_REVISION_ID,
  droneId: null,
  evidence: null,
  id: DYNAMIC_CARD_ID,
  projectId: null,
  readAt: null,
  sessionId: null,
  status: "open",
  taskId: null,
  title: DYNAMIC_CARD_TITLE,
  updatedAt: DYNAMIC_CARD_CREATED_AT,
  withdrawnAt: null,
};

const DYNAMIC_CARD_REVISION = {
  body: "<p>Chrome status revision.</p>",
  cardId: DYNAMIC_CARD_ID,
  createdAt: DYNAMIC_CARD_CREATED_AT,
  revisionId: DYNAMIC_CARD_REVISION_ID,
  revisionNumber: 1,
  sha256:
    "4a8f86f0736c35aa5f61fb30e6f12374fab3bf969893c539e087f499cfa6962a",
};

interface HeaderControlSnapshot {
  controlCount: number;
  headerControlCount: number;
  headerStatus: string | null;
  state: string | null;
  label: string;
  role: string | null;
  ariaLive: string | null;
  ariaLabel: string | null;
  retryCount: number;
  retryText: string;
}

interface DestinationSnapshot {
  badgeCount: number;
  ariaLabel: string | null;
}

interface RailSnapshot {
  footerCount: number;
  footerClassCount: number;
  connectionCount: number;
  totalBadgeCount: number;
  cardsBadgeCount: number;
  cardsBadgeText: string;
  cardsBadgeAriaHidden: string | null;
  cardsBadgeClass: string;
  cardsAriaLabel: string | null;
  tasks: DestinationSnapshot;
  activity: DestinationSnapshot;
  settings: DestinationSnapshot;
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
      `chrome-status ${label}: tolerated ${tolerated} sandbox noise error(s)`,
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
    checkHandleErrors(handle, checker, context, label);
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

async function waitForCondition<T>(
  page: Page,
  condition: () => Promise<T | null | undefined | false>,
  timeoutMs = WAIT_TIMEOUT_MS,
  pollMs = POLL_INTERVAL_MS,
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
    await page.waitForTimeout(pollMs);
  }
  return null;
}

async function readHeaderControl(page: Page): Promise<HeaderControlSnapshot> {
  return await page.evaluate(() => {
    const controls = Array.from(
      document.querySelectorAll<HTMLElement>("[data-connection-control]"),
    );
    const header = document.querySelector<HTMLElement>("header.shell-header");
    const headerControls =
      header === null
        ? []
        : controls.filter((control) => header.contains(control));
    const control = controls[0] ?? null;
    const retries =
      control === null
        ? []
        : Array.from(
            control.querySelectorAll<HTMLElement>("[data-connection-retry]"),
          );
    const labelElement =
      control === null
        ? null
        : control.querySelector<HTMLElement>("[data-connection-label]");
    return {
      controlCount: controls.length,
      headerControlCount: headerControls.length,
      headerStatus:
        header === null
          ? null
          : header.getAttribute("data-connection-status"),
      state:
        control === null ? null : control.getAttribute("data-connection-state"),
      label: labelElement === null ? "" : (labelElement.textContent ?? "").trim(),
      role: control === null ? null : control.getAttribute("role"),
      ariaLive: control === null ? null : control.getAttribute("aria-live"),
      ariaLabel:
        control === null ? null : control.getAttribute("aria-label"),
      retryCount: retries.length,
      retryText:
        retries.length === 0
          ? ""
          : (retries[0]?.textContent ?? "").trim(),
    };
  });
}

async function readRail(page: Page): Promise<RailSnapshot> {
  return await page.evaluate(() => {
    const nav = document.querySelector<HTMLElement>("nav.shell-rail");
    const destination = (
      name: string,
    ): { badgeCount: number; ariaLabel: string | null } => {
      const button =
        nav === null
          ? null
          : nav.querySelector<HTMLElement>(
              `[data-shell-destination="${name}"]`,
            );
      if (button === null) {
        return { badgeCount: 0, ariaLabel: null };
      }
      return {
        badgeCount: button.querySelectorAll("[data-rail-open-count]").length,
        ariaLabel: button.getAttribute("aria-label"),
      };
    };
    if (nav === null) {
      return {
        footerCount: 0,
        footerClassCount: 0,
        connectionCount: 0,
        totalBadgeCount: 0,
        cardsBadgeCount: 0,
        cardsBadgeText: "",
        cardsBadgeAriaHidden: null,
        cardsBadgeClass: "",
        cardsAriaLabel: null,
        tasks: { badgeCount: 0, ariaLabel: null },
        activity: { badgeCount: 0, ariaLabel: null },
        settings: { badgeCount: 0, ariaLabel: null },
      };
    }
    const cards = nav.querySelector<HTMLElement>(
      '[data-shell-destination="cards"]',
    );
    const badges =
      cards === null
        ? []
        : Array.from(
            cards.querySelectorAll<HTMLElement>("[data-rail-open-count]"),
          );
    const badge = badges[0] ?? null;
    return {
      footerCount: nav.querySelectorAll("[data-rail-footer]").length,
      footerClassCount: nav.querySelectorAll(".shell-rail-footer").length,
      connectionCount: nav.querySelectorAll("[data-rail-connection]").length,
      totalBadgeCount: nav.querySelectorAll("[data-rail-open-count]").length,
      cardsBadgeCount: badges.length,
      cardsBadgeText:
        badge === null ? "" : (badge.textContent ?? "").trim(),
      cardsBadgeAriaHidden:
        badge === null ? null : badge.getAttribute("aria-hidden"),
      cardsBadgeClass: badge === null ? "" : badge.className,
      cardsAriaLabel:
        cards === null ? null : cards.getAttribute("aria-label"),
      tasks: destination("tasks"),
      activity: destination("activity"),
      settings: destination("settings"),
    };
  });
}

function countOccurrences(text: string, needle: string): number {
  if (needle.length === 0) {
    return 0;
  }
  return text.split(needle).length - 1;
}

function hasForbiddenRailText(text: string): boolean {
  const forbidden = [
    "Connected",
    "Reconnecting",
    "Offline",
    "Connecting",
    "open Cards",
  ];
  return forbidden.some((needle) => text.includes(needle));
}

async function waitForConnection(
  page: Page,
  expectedState: string,
  options: {
    expectedStatus?: string;
    timeoutMs?: number;
    pollMs?: number;
  } = {},
): Promise<HeaderControlSnapshot | null> {
  return await waitForCondition(
    page,
    async () => {
      const snapshot = await readHeaderControl(page);
      if (
        snapshot.controlCount !== 1 ||
        snapshot.headerControlCount !== 1 ||
        snapshot.state !== expectedState
      ) {
        return null;
      }
      if (
        options.expectedStatus !== undefined &&
        snapshot.headerStatus !== options.expectedStatus
      ) {
        return null;
      }
      return snapshot;
    },
    options.timeoutMs ?? WAIT_TIMEOUT_MS,
    options.pollMs ?? POLL_INTERVAL_MS,
  );
}

async function checkConnectedControl(
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  const header = await readHeaderControl(page);
  checker.check(
    `${label}: header has exactly one connection control`,
    header.controlCount === 1 &&
      header.headerControlCount === 1 &&
      header.controlCount === header.headerControlCount,
    JSON.stringify({
      controlCount: header.controlCount,
      headerControlCount: header.headerControlCount,
    }),
  );
  checker.check(
    `${label}: connection control is connected`,
    header.state === "connected" &&
      header.headerStatus === "live" &&
      header.label === "Connected",
    JSON.stringify({
      state: header.state,
      headerStatus: header.headerStatus,
      label: header.label,
    }),
  );
  checker.check(
    `${label}: connection control has status semantics`,
    header.role === "status" &&
      header.ariaLive === "polite" &&
      header.ariaLabel === "Hub connection",
    JSON.stringify({
      role: header.role,
      ariaLive: header.ariaLive,
      ariaLabel: header.ariaLabel,
    }),
  );
  checker.check(
    `${label}: connected control has no retry`,
    header.retryCount === 0,
    `retryCount=${header.retryCount}`,
  );
}

async function checkRailChrome(
  page: Page,
  checker: Checker,
  label: string,
  expectedCount: number,
): Promise<void> {
  const rail = await readRail(page);
  checker.check(
    `${label}: rail has no footer or connection status elements`,
    rail.footerCount === 0 &&
      rail.footerClassCount === 0 &&
      rail.connectionCount === 0,
    JSON.stringify({
      footerCount: rail.footerCount,
      footerClassCount: rail.footerClassCount,
      connectionCount: rail.connectionCount,
    }),
  );
  checker.check(
    `${label}: cards destination has exactly one badge`,
    rail.cardsBadgeCount === 1 &&
      rail.totalBadgeCount === 1 &&
      rail.cardsBadgeText === String(expectedCount),
    JSON.stringify({
      cardsBadgeCount: rail.cardsBadgeCount,
      totalBadgeCount: rail.totalBadgeCount,
      cardsBadgeText: rail.cardsBadgeText,
    }),
  );
  checker.check(
    `${label}: cards badge is hidden from assistive tech and styled`,
    rail.cardsBadgeAriaHidden === "true" &&
      rail.cardsBadgeClass.split(/\s+/).includes("shell-rail-badge"),
    JSON.stringify({
      ariaHidden: rail.cardsBadgeAriaHidden,
      className: rail.cardsBadgeClass,
    }),
  );
  const badgeLocator = page.locator(
    'nav.shell-rail [data-shell-destination="cards"] [data-rail-open-count]',
  );
  const badgeVisible =
    (await badgeLocator.count()) === 1 && (await badgeLocator.first().isVisible());
  checker.check(
    `${label}: cards badge is visible`,
    badgeVisible,
    `count=${await badgeLocator.count()}`,
  );
  const expectedAria = `Cards, ${expectedCount} open Cards`;
  checker.check(
    `${label}: cards destination aria-label reflects count`,
    rail.cardsAriaLabel === expectedAria,
    `ariaLabel=${JSON.stringify(rail.cardsAriaLabel)}`,
  );
  const roleCount = await page
    .getByRole("button", { name: expectedAria, exact: true })
    .count();
  checker.check(
    `${label}: cards destination reachable by accessible name`,
    roleCount === 1,
    `roleCount=${roleCount}`,
  );
  const nonCardBadges =
    rail.tasks.badgeCount + rail.activity.badgeCount + rail.settings.badgeCount;
  const nonCardLabels = [rail.tasks, rail.activity, rail.settings].filter(
    (destination) => destination.ariaLabel !== null,
  );
  checker.check(
    `${label}: non-cards destinations have no badge or aria-label override`,
    nonCardBadges === 0 && nonCardLabels.length === 0,
    JSON.stringify({
      tasks: rail.tasks,
      activity: rail.activity,
      settings: rail.settings,
    }),
  );
  const navText = await page.locator("nav.shell-rail").innerText();
  checker.check(
    `${label}: rail visible text has no connection status or open Cards line`,
    !hasForbiddenRailText(navText),
    JSON.stringify(navText),
  );
}

function dynamicCardCreatedEvent(): Record<string, unknown> {
  return {
    seq: 11,
    type: "card_created",
    actor: { kind: "host" },
    createdAt: DYNAMIC_CARD_CREATED_AT,
    refs: {
      cardId: DYNAMIC_CARD_ID,
      droneId: null,
      projectId: null,
      sessionId: null,
      taskId: null,
    },
    payload: {
      cardId: DYNAMIC_CARD_ID,
      revisionId: DYNAMIC_CARD_REVISION_ID,
      title: DYNAMIC_CARD_TITLE,
      status: "open",
    },
  };
}

export const chromeStatusSuite: BrowserSuite = {
  name: "chrome-status",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("chrome-status");

    // 1. Desktop default live app: single header connection control, rail badge.
    await withApp(
      context,
      checker,
      "desktop-default",
      { viewport: DEFAULT_VIEWPORT },
      async ({ page }) => {
        const header = await waitForConnection(page, "connected", {
          expectedStatus: "live",
        });
        checker.check(
          "desktop-default: connection reaches connected",
          header !== null,
          JSON.stringify(await readHeaderControl(page)),
        );
        await checkConnectedControl(page, checker, "desktop-default");

        await checkRailChrome(page, checker, "desktop-default", 2);

        const bodyText = await page.locator("body").innerText();
        const connectedCount = countOccurrences(bodyText, "Connected");
        checker.check(
          "desktop-default: shell body shows Connected exactly once",
          connectedCount === 1,
          `count=${connectedCount}`,
        );
      },
    );

    // 2. Dynamic open Card count update from pushed event.
    await withApp(
      context,
      checker,
      "dynamic-count",
      {
        viewport: DEFAULT_VIEWPORT,
        cardDetails: { [DYNAMIC_CARD_ID]: DYNAMIC_CARD_DETAIL },
        cardRevisions: {
          [`${DYNAMIC_CARD_ID}:${DYNAMIC_CARD_REVISION_ID}`]:
            DYNAMIC_CARD_REVISION,
        },
      },
      async (handle) => {
        const { page } = handle;
        await waitForConnection(page, "connected", {
          expectedStatus: "live",
        });
        await checkRailChrome(page, checker, "dynamic-count-initial", 2);

        await handle.pushEvent(dynamicCardCreatedEvent());

        const updated = await waitForCondition(page, async () => {
          const rail = await readRail(page);
          return rail.cardsBadgeText === "3" &&
            rail.cardsAriaLabel === "Cards, 3 open Cards"
            ? rail
            : null;
        });
        checker.check(
          "dynamic-count: cards badge and aria-label update to 3",
          updated !== null,
          JSON.stringify(await readRail(page)),
        );
        const header = await readHeaderControl(page);
        checker.check(
          "dynamic-count: connection control count stays one",
          header.controlCount === 1 && header.headerControlCount === 1,
          JSON.stringify({
            controlCount: header.controlCount,
            headerControlCount: header.headerControlCount,
          }),
        );
      },
    );

    // 3. Narrow viewport: sheet open, coherent rail and toggle badges, close sheet.
    await withApp(
      context,
      checker,
      "narrow",
      { viewport: NARROW_VIEWPORT },
      async ({ page }) => {
        const header = await waitForConnection(page, "connected", {
          expectedStatus: "live",
        });
        checker.check(
          "narrow: connection reaches connected",
          header !== null,
          JSON.stringify(await readHeaderControl(page)),
        );

        const railOpen = await waitForCondition(page, async () => {
          const state = await page
            .locator(".app")
            .getAttribute("data-content-rail");
          return state === "open" ? state : null;
        });
        checker.check(
          "narrow: content sheet starts open",
          railOpen === "open",
          `railOpen=${String(railOpen)}`,
        );

        const rail = await readRail(page);
        checker.check(
          "narrow: rail cards badge shows 2 while sheet is open",
          rail.cardsBadgeText === "2" &&
            rail.cardsAriaLabel === "Cards, 2 open Cards",
          JSON.stringify({
            badgeText: rail.cardsBadgeText,
            ariaLabel: rail.cardsAriaLabel,
          }),
        );

        const toggle = page.locator("[data-content-toggle]").first();
        const toggleCount = await page.locator("[data-content-toggle]").count();
        const toggleLabel = await toggle
          .locator(".shell-content-toggle-label")
          .innerText();
        const toggleAria = await toggle.getAttribute("aria-label");
        const toggleBadge = toggle.locator("[data-content-toggle-badge]");
        const toggleBadgeCount = await toggleBadge.count();
        const toggleBadgeText = await toggleBadge.first().innerText();
        checker.check(
          "narrow: content toggle label and aria-label are coherent",
          toggleCount === 1 &&
            toggleLabel.trim() === "Content" &&
            toggleAria === "Content panel, 2 open Cards",
          JSON.stringify({
            toggleCount,
            toggleLabel,
            toggleAria,
          }),
        );
        checker.check(
          "narrow: content toggle badge matches rail badge",
          toggleBadgeCount === 1 &&
            toggleBadgeText.trim() === "2" &&
            rail.cardsBadgeText === "2",
          JSON.stringify({
            toggleBadgeCount,
            toggleBadgeText,
            railBadgeText: rail.cardsBadgeText,
          }),
        );

        await page.keyboard.press("Escape");
        const closed = await waitForCondition(page, async () => {
          const state = await page
            .locator(".app")
            .getAttribute("data-content-rail");
          return state !== "open" ? state : null;
        });
        checker.check(
          "narrow: Escape closes the content sheet",
          closed !== null,
          `rail=${String(closed)}`,
        );

        await checkRailChrome(page, checker, "narrow-closed", 2);
        await checkConnectedControl(page, checker, "narrow-closed");
      },
    );

    // 4. Offline snapshot failure with Retry, then recovery.
    await withApp(
      context,
      checker,
      "offline-retry",
      {
        viewport: DEFAULT_VIEWPORT,
        snapshotFailing: true,
        waitForLive: false,
      },
      async (handle) => {
        const { page } = handle;
        const offline = await waitForCondition(page, async () => {
          const snapshot = await readHeaderControl(page);
          return snapshot.controlCount === 1 &&
            snapshot.headerControlCount === 1 &&
            snapshot.state === "offline" &&
            snapshot.label === "Offline"
            ? snapshot
            : null;
        });
        checker.check(
          "offline-retry: header reports offline with single control",
          offline !== null &&
            offline.state === "offline" &&
            offline.label === "Offline",
          JSON.stringify(offline ?? (await readHeaderControl(page))),
        );
        checker.check(
          "offline-retry: offline control offers Retry",
          offline !== null &&
            offline.retryCount === 1 &&
            offline.retryText === "Retry",
          JSON.stringify({
            retryCount: offline?.retryCount ?? null,
            retryText: offline?.retryText ?? null,
          }),
        );
        const navText = await page.locator("nav.shell-rail").innerText();
        checker.check(
          "offline-retry: rail has no Offline text",
          !navText.includes("Offline"),
          JSON.stringify(navText),
        );

        await page.evaluate(() => {
          const testWindow = window as unknown as {
            __tessikTest?: { setSnapshotFailure(failing: boolean): void };
          };
          const controls = testWindow.__tessikTest;
          if (controls === undefined) {
            throw new Error(
              "tessik browser fixture controls are not installed",
            );
          }
          controls.setSnapshotFailure(false);
          const retry = document.querySelector<HTMLElement>(
            "[data-connection-control] [data-connection-retry]",
          );
          if (retry === null) {
            throw new Error("connection retry control unavailable");
          }
          retry.click();
        });

        const recovered = await waitForConnection(page, "connected", {
          expectedStatus: "live",
        });
        checker.check(
          "offline-retry: retry recovers to connected live",
          recovered !== null && recovered.label === "Connected",
          JSON.stringify(recovered ?? (await readHeaderControl(page))),
        );
        const afterRecovery = await readHeaderControl(page);
        checker.check(
          "offline-retry: retry button disappears after recovery",
          afterRecovery.retryCount === 0 &&
            afterRecovery.controlCount === 1 &&
            afterRecovery.headerControlCount === 1,
          JSON.stringify({
            retryCount: afterRecovery.retryCount,
            controlCount: afterRecovery.controlCount,
            headerControlCount: afterRecovery.headerControlCount,
          }),
        );
      },
    );

    // 5. Reconnecting after websocket close, then recovery.
    await withApp(
      context,
      checker,
      "reconnecting",
      { viewport: DEFAULT_VIEWPORT },
      async (handle) => {
        const { page } = handle;
        await waitForConnection(page, "connected", {
          expectedStatus: "live",
        });

        await handle.closeWebSocket();

        const reconnecting = await waitForCondition(
          page,
          async () => {
            const snapshot = await readHeaderControl(page);
            return snapshot.controlCount === 1 &&
              snapshot.headerControlCount === 1 &&
              snapshot.state === "reconnecting" &&
              snapshot.label === "Reconnecting"
              ? snapshot
              : null;
          },
          RECONNECTING_TIMEOUT_MS,
          FAST_POLL_INTERVAL_MS,
        );
        checker.check(
          "reconnecting: header reports reconnecting without retry",
          reconnecting !== null &&
            reconnecting.state === "reconnecting" &&
            reconnecting.label === "Reconnecting" &&
            reconnecting.retryCount === 0,
          JSON.stringify(reconnecting ?? (await readHeaderControl(page))),
        );
        const navText = await page.locator("nav.shell-rail").innerText();
        checker.check(
          "reconnecting: rail has no Reconnecting text",
          !navText.includes("Reconnecting"),
          JSON.stringify(navText),
        );

        const recovered = await waitForConnection(page, "connected", {
          expectedStatus: "live",
        });
        checker.check(
          "reconnecting: header returns to connected live",
          recovered !== null && recovered.label === "Connected",
          JSON.stringify(recovered ?? (await readHeaderControl(page))),
        );
      },
    );

    return checker.report;
  },
};
