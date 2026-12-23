import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import { SEED_IDS, SEED_TEXT } from "../lib/seed";
import type {
  AppPageHandle,
  BrowserSuite,
  BrowserSuiteContext,
  TauriNotificationOptions,
} from "../lib/types";

const DECISION_NOTIFICATION_TITLE = "New decision Card";
const SETTLE_MS = 450;
const POLL_INTERVAL_MS = 40;
const NOTIFICATION_TIMEOUT_MS = 5000;

const CARD_FIXTURE = {
  actions: [
    {
      danger: false,
      declines: false,
      effect: { type: "retry_turn" },
      id: "action_retry",
      label: "Try again",
    },
    { default: true, id: "action_wait", label: "Keep waiting" },
  ],
  answeredAt: null,
  author: "host",
  createdAt: "2026-12-16T16:50:20.617Z",
  currentRevisionId: "0190d8f0-0000-7000-8000-000000000102",
  droneId: null,
  id: "0190d8f0-0000-7000-8000-000000000101",
  projectId: "0190d8f0-0000-7000-8000-000000000003",
  readAt: null,
  sessionId: "0190d8f0-0000-7000-8000-000000000002",
  status: "open",
  taskId: "0190d8f0-0000-7000-8000-000000000004",
  title: "Could not reach DeepSeek",
  updatedAt: "2026-12-16T16:50:20.617Z",
  withdrawnAt: null,
};

const NOTE_CARD_FIXTURE = {
  actions: [],
  answeredAt: null,
  author: "mind",
  createdAt: "2026-12-16T16:50:20.617Z",
  currentRevisionId: "0190d8f0-0000-7000-8000-000000000112",
  droneId: null,
  id: "0190d8f0-0000-7000-8000-000000000111",
  projectId: "0190d8f0-0000-7000-8000-000000000003",
  readAt: "2026-12-16T16:52:00.000Z",
  sessionId: null,
  status: "open",
  taskId: "0190d8f0-0000-7000-8000-000000000004",
  title: "Plan ready",
  updatedAt: "2026-12-16T16:50:20.617Z",
  withdrawnAt: null,
};

const CARD_REVISION_FIXTURE = {
  body: "<p>Try again when ready.</p>",
  cardId: "0190d8f0-0000-7000-8000-000000000101",
  createdAt: "2026-12-16T16:50:20.617Z",
  revisionId: "0190d8f0-0000-7000-8000-000000000102",
  revisionNumber: 1,
  sha256:
    "4a8f86f0736c35aa5f61fb30e6f12374fab3bf969893c539e087f499cfa6962a",
};

interface NewCard {
  id: string;
  revisionId: string;
  title: string;
}

const DECISION_A: NewCard = {
  id: "0190d8f0-0000-7000-8000-000000000301",
  revisionId: "0190d8f0-0000-7000-8000-000000000302",
  title: "Ship the release?",
};

const NOTE_CARD: NewCard = {
  id: "0190d8f0-0000-7000-8000-000000000311",
  revisionId: "0190d8f0-0000-7000-8000-000000000312",
  title: "Build finished",
};

const FOCUSED_DECISION: NewCard = {
  id: "0190d8f0-0000-7000-8000-000000000321",
  revisionId: "0190d8f0-0000-7000-8000-000000000322",
  title: "Focused card",
};

const UNFOCUSED_DECISION: NewCard = {
  id: "0190d8f0-0000-7000-8000-000000000331",
  revisionId: "0190d8f0-0000-7000-8000-000000000332",
  title: "Unfocused card",
};

const DENIED_DECISION: NewCard = {
  id: "0190d8f0-0000-7000-8000-000000000341",
  revisionId: "0190d8f0-0000-7000-8000-000000000342",
  title: "Denied card",
};

function makeDecisionDetail(card: NewCard): Record<string, unknown> {
  return {
    ...CARD_FIXTURE,
    id: card.id,
    currentRevisionId: card.revisionId,
    title: card.title,
    actions: CARD_FIXTURE.actions.map((action) => ({ ...action })),
  };
}

function makeNoteDetail(card: NewCard): Record<string, unknown> {
  return {
    ...NOTE_CARD_FIXTURE,
    id: card.id,
    currentRevisionId: card.revisionId,
    title: card.title,
    actions: [],
  };
}

function makeRevision(card: NewCard): Record<string, unknown> {
  return {
    ...CARD_REVISION_FIXTURE,
    cardId: card.id,
    revisionId: card.revisionId,
  };
}

function buildDetails(cards: readonly NewCard[]): {
  cardDetails: Record<string, unknown>;
  cardRevisions: Record<string, unknown>;
} {
  const cardDetails: Record<string, unknown> = {};
  const cardRevisions: Record<string, unknown> = {};
  for (const card of cards) {
    cardDetails[card.id] =
      card === NOTE_CARD ? makeNoteDetail(card) : makeDecisionDetail(card);
    cardRevisions[`${card.id}:${card.revisionId}`] = makeRevision(card);
  }
  return { cardDetails, cardRevisions };
}

function cardRefs(cardId: string): Record<string, unknown> {
  return {
    cardId,
    droneId: null,
    projectId: null,
    sessionId: null,
    taskId: null,
  };
}

function cardCreatedEvent(
  seq: number,
  card: NewCard,
  createdAt: string,
): Record<string, unknown> {
  return {
    seq,
    type: "card_created",
    actor: { kind: "host" },
    createdAt,
    refs: cardRefs(card.id),
    payload: {
      cardId: card.id,
      revisionId: card.revisionId,
      title: card.title,
      status: "open",
    },
  };
}

function cardAnsweredEvent(
  seq: number,
  card: NewCard,
  createdAt: string,
): Record<string, unknown> {
  return {
    seq,
    type: "card_answered",
    actor: { kind: "host" },
    createdAt,
    refs: cardRefs(card.id),
    payload: {
      cardId: card.id,
      revisionId: card.revisionId,
      actionId: SEED_TEXT.decisionCardActionId,
      resolutionId: "0190d8f0-0000-7000-8000-000000000399",
      status: "answered",
    },
  };
}

function hubNameSetEvent(
  seq: number,
  createdAt: string,
): Record<string, unknown> {
  return {
    seq,
    type: "hub_name_set",
    actor: { kind: "host" },
    createdAt,
    refs: {
      cardId: null,
      droneId: null,
      projectId: null,
      sessionId: null,
      taskId: null,
    },
    payload: { hubName: SEED_TEXT.hubName },
  };
}

function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

async function waitForNotificationCount(
  handle: AppPageHandle,
  expected: number,
  timeoutMs: number = NOTIFICATION_TIMEOUT_MS,
): Promise<TauriNotificationOptions[]> {
  const deadline = Date.now() + timeoutMs;
  let latest = await handle.getNotifications();
  while (latest.length !== expected && Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    latest = await handle.getNotifications();
  }
  return latest;
}

async function waitForRequest(
  handle: AppPageHandle,
  pathFragment: string,
  timeoutMs: number = NOTIFICATION_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const requests = await handle.getRequests();
    if (
      requests.some(
        (request) =>
          request.path.includes(pathFragment) ||
          request.url.includes(pathFragment),
      )
    ) {
      return true;
    }
    await sleep(POLL_INTERVAL_MS);
  }
  return false;
}

async function waitForCondition<T>(
  page: Page,
  condition: () => Promise<T | null | undefined | false>,
  timeoutMs: number = NOTIFICATION_TIMEOUT_MS,
  intervalMs: number = POLL_INTERVAL_MS,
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

async function waitForDestination(
  page: Page,
  destination: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const active = await page.evaluate(
      () => document.querySelector(".app")?.getAttribute("data-active-destination") ?? null,
    );
    if (active !== destination) {
      return false;
    }
    const section = page
      .locator(`section[data-shell-destination="${destination}"]`)
      .first();
    if ((await section.count()) === 0) {
      return false;
    }
    return await section.isVisible();
  });
  return result === true;
}

async function waitForCardModal(
  page: Page,
  cardId: string,
  title: string,
  history: boolean | null,
): Promise<boolean> {
  const result = await waitForCondition(page, async () =>
    await page.evaluate(
      ({ expectedId, expectedTitle, expectHistory }) => {
        const modal = document.querySelector('[data-detail-modal="card"]');
        if (!(modal instanceof HTMLElement)) {
          return false;
        }
        const style = window.getComputedStyle(modal);
        if (style.display === "none" || style.visibility === "hidden") {
          return false;
        }
        const host = modal.querySelector(
          `.card-host[data-card-id="${expectedId}"]`,
        );
        if (!(host instanceof HTMLElement)) {
          return false;
        }
        const heading = host.querySelector("h2[data-card-title]");
        const headingText = (heading?.textContent ?? "").replace(/\s+/g, " ").trim();
        if (!headingText.includes(expectedTitle)) {
          return false;
        }
        const historyAttr = host.getAttribute("data-card-history");
        if (expectHistory === true) {
          return historyAttr === "true";
        }
        if (expectHistory === false) {
          return historyAttr === null;
        }
        return true;
      },
      {
        expectedId: cardId,
        expectedTitle: title,
        expectHistory: history,
      },
    ),
  );
  return result === true;
}

async function waitForCurrentCardRow(
  page: Page,
  cardId: string,
  history: boolean | null,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page
      .locator(`button[data-card-row][data-card-id="${cardId}"]`)
      .first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    if ((await row.getAttribute("aria-current")) !== "true") {
      return false;
    }
    const historyAttr = await row.getAttribute("data-card-history");
    if (history === true) {
      return historyAttr === "true";
    }
    if (history === false) {
      return historyAttr === null;
    }
    return true;
  });
  return result === true;
}

async function waitForCardRowVisible(
  page: Page,
  cardId: string,
  history: boolean | null,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page
      .locator(`button[data-card-row][data-card-id="${cardId}"]`)
      .first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    const historyAttr = await row.getAttribute("data-card-history");
    if (history === true) {
      return historyAttr === "true";
    }
    if (history === false) {
      return historyAttr === null;
    }
    return true;
  });
  return result === true;
}

async function waitForHistoryTogglePressed(
  page: Page,
  pressed: boolean,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const toggle = page.locator("[data-history-toggle]").first();
    if ((await toggle.count()) === 0 || !(await toggle.isVisible())) {
      return false;
    }
    return (await toggle.getAttribute("aria-pressed")) === String(pressed);
  });
  return result === true;
}

async function waitForCardModalAbsent(page: Page): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => (await page.locator('[data-detail-modal="card"]').count()) === 0,
  );
  return result === true;
}

async function activeCardRowId(page: Page): Promise<string | null> {
  return await page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) {
      return null;
    }
    if (!active.matches("button[data-card-row]")) {
      return null;
    }
    return active.getAttribute("data-card-id");
  });
}

async function waitForCardRowFocus(
  page: Page,
  cardId: string,
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => (await activeCardRowId(page)) === cardId,
  );
  return result === true;
}

function isToleratedSandboxError(message: string): boolean {
  return (
    message.includes("SecurityError") &&
    /sandbox|frame/i.test(message)
  );
}

function unexpectedErrors(handle: AppPageHandle, context: BrowserSuiteContext): string[] {
  const all = [
    ...handle.pageErrors.map((message) => `page: ${message}`),
    ...handle.consoleErrors.map((message) => `console: ${message}`),
  ];
  const unexpected: string[] = [];
  for (const message of all) {
    if (isToleratedSandboxError(message)) {
      context.log(`notifications: tolerated sandbox SecurityError noise: ${message}`);
      continue;
    }
    unexpected.push(message);
  }
  return unexpected;
}

function describeNotifications(notifications: readonly TauriNotificationOptions[]): string {
  return JSON.stringify(notifications);
}

export const notificationSuite: BrowserSuite = {
  name: "notifications",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("notifications");
    const details = buildDetails([
      DECISION_A,
      NOTE_CARD,
      FOCUSED_DECISION,
      UNFOCUSED_DECISION,
      DENIED_DECISION,
    ]);

    let handle: AppPageHandle | null = null;
    let deniedHandle: AppPageHandle | null = null;
    try {
      handle = await context.openApp({
        hubName: SEED_TEXT.hubName,
        seq: SEED_IDS.seq,
        windowFocused: false,
        notificationPermission: "granted",
        cardDetails: details.cardDetails,
        cardRevisions: details.cardRevisions,
      });

      const initial = await handle.getNotifications();
      checker.check(
        "seeded snapshot produces no notifications",
        initial.length === 0,
        describeNotifications(initial),
      );

      const decisionDetailPath = `/api/cards/${DECISION_A.id}`;
      const requestsBefore = await handle.getRequests();
      checker.check(
        "new decision detail has not been fetched before its event",
        !requestsBefore.some(
          (request) =>
            request.path.includes(decisionDetailPath) ||
            request.url.includes(decisionDetailPath),
        ),
        `unexpected early request for ${DECISION_A.id}`,
      );

      await handle.pushEvent(
        cardCreatedEvent(11, DECISION_A, "2026-12-16T16:51:00.000Z"),
      );
      const afterDecision = await waitForNotificationCount(handle, 1);
      const requestsAfterDecision = await handle.getRequests();
      const detailFetched = requestsAfterDecision.some(
        (request) =>
          request.path.includes(decisionDetailPath) ||
          request.url.includes(decisionDetailPath),
      );
      checker.check(
        "unfocused decision card_created notifies after detail fetch",
        afterDecision.length === 1,
        describeNotifications(afterDecision),
      );
      checker.check(
        "decision notification fetched card detail before showing",
        detailFetched,
        `no request to ${decisionDetailPath}`,
      );
      const decisionNotification = afterDecision[0];
      if (decisionNotification !== undefined) {
        checker.check(
          "decision notification uses catalog title",
          decisionNotification.title === DECISION_NOTIFICATION_TITLE,
          `title=${JSON.stringify(decisionNotification.title)}`,
        );
        checker.check(
          "decision notification body is card title",
          decisionNotification.body === DECISION_A.title,
          `body=${JSON.stringify(decisionNotification.body)}`,
        );
        checker.check(
          "decision notification extra carries card id",
          decisionNotification.extra?.["cardId"] === DECISION_A.id,
          `extra=${JSON.stringify(decisionNotification.extra)}`,
        );
      } else {
        checker.fail(
          "decision notification fields",
          "no decision notification was created",
        );
      }

      await handle.pushEvent(
        cardCreatedEvent(12, NOTE_CARD, "2026-12-16T16:51:01.000Z"),
      );
      await sleep(SETTLE_MS);
      const afterNote = await handle.getNotifications();
      checker.check(
        "note card_created never notifies",
        afterNote.length === 1,
        describeNotifications(afterNote),
      );

      await handle.pushEvent(
        cardAnsweredEvent(13, DECISION_A, "2026-12-16T16:51:02.000Z"),
      );
      await sleep(SETTLE_MS);
      const afterAnswered = await handle.getNotifications();
      checker.check(
        "card_answered does not notify",
        afterAnswered.length === 1,
        describeNotifications(afterAnswered),
      );

      await handle.pushEvent(
        hubNameSetEvent(14, "2026-12-16T16:51:03.000Z"),
      );
      await sleep(SETTLE_MS);
      const afterHubName = await handle.getNotifications();
      checker.check(
        "hub_name_set does not notify",
        afterHubName.length === 1,
        describeNotifications(afterHubName),
      );

      await handle.setWindowFocused(true);
      await handle.pushEvent(
        cardCreatedEvent(15, FOCUSED_DECISION, "2026-12-16T16:51:04.000Z"),
      );
      const focusedDetailFetched = await waitForRequest(
        handle,
        `/api/cards/${FOCUSED_DECISION.id}`,
      );
      checker.check(
        "focused decision card_created fetches detail before focus check",
        focusedDetailFetched,
        `no request to /api/cards/${FOCUSED_DECISION.id}`,
      );
      await sleep(SETTLE_MS);
      const whileFocused = await handle.getNotifications();
      checker.check(
        "focused window suppresses decision notification",
        whileFocused.length === 1,
        describeNotifications(whileFocused),
      );

      await handle.setWindowFocused(false);
      await handle.pushEvent(
        cardCreatedEvent(16, UNFOCUSED_DECISION, "2026-12-16T16:51:05.000Z"),
      );
      const afterUnfocused = await waitForNotificationCount(handle, 2);
      checker.check(
        "unfocused decision card_created notifies again",
        afterUnfocused.length === 2,
        describeNotifications(afterUnfocused),
      );
      const secondNotification = afterUnfocused[1];
      checker.check(
        "second decision notification identifies its card",
        secondNotification !== undefined &&
          secondNotification.extra?.["cardId"] === UNFOCUSED_DECISION.id &&
          secondNotification.body === UNFOCUSED_DECISION.title,
        `notification=${JSON.stringify(secondNotification)}`,
      );

      await handle.page
        .locator('button[data-shell-destination="tasks"]')
        .first()
        .click();
      checker.check(
        "notification tap setup: Tasks destination active",
        await waitForDestination(handle.page, "tasks"),
      );
      await handle.triggerNotificationAction({
        actionId: "tap",
        notification: { extra: { cardId: UNFOCUSED_DECISION.id } },
      });
      checker.check(
        "tapping open decision notification opens Cards destination",
        await waitForDestination(handle.page, "cards"),
      );
      checker.check(
        "tapping open decision notification opens target Card modal",
        await waitForCardModal(
          handle.page,
          UNFOCUSED_DECISION.id,
          UNFOCUSED_DECISION.title,
          false,
        ),
      );
      checker.check(
        "open decision target row is visible and current in Cards list",
        await waitForCurrentCardRow(
          handle.page,
          UNFOCUSED_DECISION.id,
          false,
        ),
      );
      checker.check(
        "open decision activation leaves no palette open",
        (await handle.page.locator("[data-command-palette]").count()) === 0,
      );

      await handle.page.keyboard.press("Escape");
      checker.check(
        "Escape closes notification-opened Card modal",
        await waitForCardModalAbsent(handle.page),
      );
      checker.check(
        "Escape returns focus to selected rail row",
        await waitForCardRowFocus(handle.page, UNFOCUSED_DECISION.id),
      );
      checker.check(
        "selected rail row stays visible after Card modal closes",
        await waitForCardRowVisible(
          handle.page,
          UNFOCUSED_DECISION.id,
          false,
        ),
      );

      await handle.pushEvent(
        cardCreatedEvent(17, DECISION_A, "2026-12-16T16:51:06.000Z"),
      );
      await sleep(SETTLE_MS);
      const afterDuplicate = await handle.getNotifications();
      checker.check(
        "duplicate decision card_created does not notify twice",
        afterDuplicate.length === 2,
        describeNotifications(afterDuplicate),
      );

      const mainErrors = unexpectedErrors(handle, context);
      checker.check(
        "granted app page has no console or page errors",
        mainErrors.length === 0,
        mainErrors.join(" | "),
      );
      await handle.close();
      handle = null;

      const answeredAt = "2026-12-16T16:51:02.000Z";
      const answeredCardSnapshot = {
        actions: CARD_FIXTURE.actions.map((action) => ({ ...action })),
        answeredAt,
        author: "host",
        createdAt: CARD_FIXTURE.createdAt,
        currentRevisionId: DECISION_A.revisionId,
        droneId: null,
        id: DECISION_A.id,
        projectId: CARD_FIXTURE.projectId,
        readAt: null,
        sessionId: null,
        status: "answered",
        taskId: CARD_FIXTURE.taskId,
        title: DECISION_A.title,
        updatedAt: answeredAt,
        withdrawnAt: null,
      };
      handle = await context.openApp({
        hubName: SEED_TEXT.hubName,
        seq: SEED_IDS.seq,
        windowFocused: false,
        notificationPermission: "granted",
        hubCards: [answeredCardSnapshot],
        cardDetails: {
          ...details.cardDetails,
          [DECISION_A.id]: {
            ...makeDecisionDetail(DECISION_A),
            status: "answered",
            answeredAt,
            updatedAt: answeredAt,
          },
        },
        cardRevisions: details.cardRevisions,
      });
      await handle.page
        .locator('button[data-shell-destination="tasks"]')
        .first()
        .click();
      checker.check(
        "answered notification setup: Tasks destination active",
        await waitForDestination(handle.page, "tasks"),
      );
      await handle.triggerNotificationAction({
        actionId: "tap",
        notification: { extra: { cardId: DECISION_A.id } },
      });
      checker.check(
        "tapping answered decision notification opens Cards destination",
        await waitForDestination(handle.page, "cards"),
      );
      checker.check(
        "answered decision notification selects Cards history mode",
        await waitForHistoryTogglePressed(handle.page, true),
      );
      checker.check(
        "answered decision notification opens target Card modal in history",
        await waitForCardModal(
          handle.page,
          DECISION_A.id,
          DECISION_A.title,
          true,
        ),
      );
      checker.check(
        "answered decision row is visible and current in history list",
        await waitForCurrentCardRow(handle.page, DECISION_A.id, true),
      );
      checker.check(
        "answered decision activation leaves no palette open",
        (await handle.page.locator("[data-command-palette]").count()) === 0,
      );
      const answeredErrors = unexpectedErrors(handle, context);
      checker.check(
        "answered app page has no console or page errors",
        answeredErrors.length === 0,
        answeredErrors.join(" | "),
      );
      await handle.close();
      handle = null;

      deniedHandle = await context.openApp({
        hubName: SEED_TEXT.hubName,
        seq: SEED_IDS.seq,
        windowFocused: false,
        notificationPermission: "denied",
        cardDetails: details.cardDetails,
        cardRevisions: details.cardRevisions,
      });
      await deniedHandle.pushEvent(
        cardCreatedEvent(11, DENIED_DECISION, "2026-12-16T16:52:00.000Z"),
      );
      await sleep(SETTLE_MS);
      const deniedNotifications = await deniedHandle.getNotifications();
      checker.check(
        "denied permission suppresses notification",
        deniedNotifications.length === 0,
        describeNotifications(deniedNotifications),
      );
      const permissionAfter = await deniedHandle.page.evaluate(() => {
        const testWindow = window as unknown as {
          __tessikTest?: { notificationPermission?: string };
        };
        const fixturePermission =
          testWindow.__tessikTest?.notificationPermission;
        if (typeof fixturePermission === "string") {
          return fixturePermission;
        }
        return "Notification" in window
          ? window.Notification.permission
          : "unavailable";
      });
      checker.check(
        "denied permission stays denied without prompt",
        permissionAfter === "denied",
        `permission=${permissionAfter}`,
      );
      const deniedErrors = unexpectedErrors(deniedHandle, context);
      checker.check(
        "denied app page has no console or page errors",
        deniedErrors.length === 0,
        deniedErrors.join(" | "),
      );
    } finally {
      if (handle !== null) {
        try {
          await handle.close();
        } catch {
          // Best-effort cleanup.
        }
      }
      if (deniedHandle !== null) {
        try {
          await deniedHandle.close();
        } catch {
          // Best-effort cleanup.
        }
      }
    }

    return checker.report;
  },
};
