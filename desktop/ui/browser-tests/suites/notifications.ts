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
