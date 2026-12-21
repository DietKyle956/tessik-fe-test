import { describe, expect, test } from "bun:test";

import type { CardSnapshot } from "../contract/generated";
import { CardStatus } from "../contract/generated";
import type { CardAction } from "../contract/generated";
import type { CardDetail } from "../cards/cardWire";
import type {
  DecisionNotification,
  NotificationHost,
  NotificationPermissionState,
} from "./notificationHost";
import {
  createCardNotificationController,
  type CardNotificationController,
} from "./notificationController";

function makeCard(
  id: string,
  overrides: Partial<CardSnapshot> = {},
): CardSnapshot {
  const base: CardSnapshot = {
    id,
    author: "host" as CardSnapshot["author"],
    title: `Card ${id}`,
    status: CardStatus.Open,
    currentRevisionId: `rev-${id}`,
    actions: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  return { ...base, ...overrides };
}

function makeDecisionCard(
  id: string,
  overrides: Partial<CardSnapshot> = {},
): CardSnapshot {
  const action: CardAction = { id: `action-${id}`, label: "Approve" };
  return makeCard(id, { actions: [action], ...overrides });
}

function makeDetail(card: CardSnapshot): CardDetail {
  return { card, evidence: null };
}

interface FakeHost {
  host: NotificationHost;
  permissionCalls: number;
  requestCalls: number;
  shows: DecisionNotification[];
  focusCalls: number;
  permission: NotificationPermissionState;
  requestResult: NotificationPermissionState;
  focused: boolean;
  permissionError: boolean;
  requestError: boolean;
  focusError: boolean;
  showError: boolean;
}

function createFakeHost(): FakeHost {
  const state: FakeHost = {
    host: null as unknown as NotificationHost,
    permissionCalls: 0,
    requestCalls: 0,
    shows: [],
    focusCalls: 0,
    permission: "granted",
    requestResult: "granted",
    focused: false,
    permissionError: false,
    requestError: false,
    focusError: false,
    showError: false,
  };
  state.host = {
    async permissionState() {
      state.permissionCalls += 1;
      if (state.permissionError) throw new Error("permission failure");
      return state.permission;
    },
    async requestPermission() {
      state.requestCalls += 1;
      if (state.requestError) throw new Error("request failure");
      return state.requestResult;
    },
    async show(notification) {
      if (state.showError) throw new Error("show failure");
      state.shows.push(notification);
    },
    onActivate() {
      return () => {};
    },
    async isWindowFocused() {
      state.focusCalls += 1;
      if (state.focusError) throw new Error("focus failure");
      return state.focused;
    },
    async focusWindow() {},
  };
  return state;
}

function createDetailFetcher(
  cards: Record<string, CardSnapshot>,
): { fetch: (id: string) => Promise<CardDetail>; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    fetch: async (id) => {
      calls.push(id);
      const card = cards[id];
      if (!card) throw new Error(`unknown card ${id}`);
      return makeDetail(card);
    },
  };
}

function setup(cards: CardSnapshot[]): {
  fake: FakeHost;
  fetcher: (id: string) => Promise<CardDetail>;
  fetchCalls: string[];
  controller: CardNotificationController;
} {
  const fake = createFakeHost();
  const map: Record<string, CardSnapshot> = {};
  for (const card of cards) map[card.id] = card;
  const { fetch, calls } = createDetailFetcher(map);
  const controller = createCardNotificationController({
    host: fake.host,
    fetchCardDetail: fetch,
  });
  return { fake, fetcher: fetch, fetchCalls: calls, controller };
}

describe("createCardNotificationController", () => {
  test("shows exactly once with catalog title and card title body for unfocused granted decision", async () => {
    const card = makeDecisionCard("card-1", { title: "Ship the release?" });
    const { fake, controller } = setup([card]);
    fake.permission = "granted";
    fake.focused = false;

    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });

    expect(fake.shows).toEqual([
      {
        cardId: "card-1",
        title: "New decision Card",
        body: "Ship the release?",
      },
    ]);
    expect(fake.permissionCalls).toBe(1);
    expect(fake.requestCalls).toBe(0);
    expect(fake.focusCalls).toBe(1);
  });

  test("focused decision prompts lazily when undecided but does not notify", async () => {
    const card = makeDecisionCard("card-1");
    const { fake, controller } = setup([card]);
    fake.permission = "default";
    fake.requestResult = "granted";
    fake.focused = true;

    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });

    expect(fake.requestCalls).toBe(1);
    expect(fake.shows).toHaveLength(0);
  });

  test("unfocused decision with undecided permission requests once then notifies when granted", async () => {
    const card = makeDecisionCard("card-1", { title: "Pick an option" });
    const { fake, controller } = setup([card]);
    fake.permission = "default";
    fake.requestResult = "granted";
    fake.focused = false;

    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });

    expect(fake.permissionCalls).toBe(1);
    expect(fake.requestCalls).toBe(1);
    expect(fake.shows).toEqual([
      {
        cardId: "card-1",
        title: "New decision Card",
        body: "Pick an option",
      },
    ]);
  });

  test("denied permission makes no show and does not throw", async () => {
    const card = makeDecisionCard("card-1");
    const { fake, controller } = setup([card]);
    fake.permission = "denied";
    fake.focused = false;

    await expect(
      controller.handleNewCard({ id: "card-1", status: CardStatus.Open }),
    ).resolves.toBeUndefined();

    expect(fake.requestCalls).toBe(0);
    expect(fake.shows).toHaveLength(0);
  });

  test("still-default permission after request skips notification", async () => {
    const card = makeDecisionCard("card-1");
    const { fake, controller } = setup([card]);
    fake.permission = "default";
    fake.requestResult = "default";
    fake.focused = false;

    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });

    expect(fake.requestCalls).toBe(1);
    expect(fake.shows).toHaveLength(0);
  });

  test("permission revoked after granted skips notification", async () => {
    const card1 = makeDecisionCard("card-1");
    const card2 = makeDecisionCard("card-2");
    const { fake, controller } = setup([card1, card2]);
    fake.permission = "granted";
    fake.focused = false;

    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });
    expect(fake.shows).toHaveLength(1);

    fake.permission = "denied";
    await controller.handleNewCard({ id: "card-2", status: CardStatus.Open });
    expect(fake.shows).toHaveLength(1);
    expect(fake.requestCalls).toBe(0);
  });

  test("notes never prompt or notify", async () => {
    const note = makeCard("note-1", { actions: [] });
    const { fake, controller } = setup([note]);
    fake.permission = "default";
    fake.requestResult = "granted";
    fake.focused = false;

    await controller.handleNewCard({ id: "note-1", status: CardStatus.Open });

    expect(fake.permissionCalls).toBe(0);
    expect(fake.requestCalls).toBe(0);
    expect(fake.shows).toHaveLength(0);
  });

  test("duplicate card ids dedupe", async () => {
    const card = makeDecisionCard("card-1");
    const { fake, fetchCalls, controller } = setup([card]);
    fake.permission = "granted";
    fake.focused = false;

    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });
    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });
    await Promise.all([
      controller.handleNewCard({ id: "card-1", status: CardStatus.Open }),
      controller.handleNewCard({ id: "card-1", status: CardStatus.Open }),
    ]);

    expect(fetchCalls).toEqual(["card-1"]);
    expect(fake.shows).toHaveLength(1);
  });

  test("non-open snapshot cards are skipped", async () => {
    const card = makeDecisionCard("card-1", {
      status: CardStatus.Answered,
    });
    const { fake, fetchCalls, controller } = setup([card]);
    fake.permission = "default";

    await controller.handleNewCard({
      id: "card-1",
      status: CardStatus.Answered,
    });

    expect(fetchCalls).toHaveLength(0);
    expect(fake.permissionCalls).toBe(0);
    expect(fake.requestCalls).toBe(0);
    expect(fake.shows).toHaveLength(0);
  });

  test("non-open detail card is skipped", async () => {
    const card = makeDecisionCard("card-1", {
      status: CardStatus.Withdrawn,
    });
    const { fake, controller } = setup([card]);
    fake.permission = "default";

    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });

    expect(fake.permissionCalls).toBe(0);
    expect(fake.requestCalls).toBe(0);
    expect(fake.shows).toHaveLength(0);
  });

  test("detail fetch failure is swallowed", async () => {
    const fake = createFakeHost();
    fake.permission = "granted";
    fake.focused = false;
    const controller = createCardNotificationController({
      host: fake.host,
      fetchCardDetail: async () => {
        throw new Error("fetch failure");
      },
    });

    await expect(
      controller.handleNewCard({ id: "card-1", status: CardStatus.Open }),
    ).resolves.toBeUndefined();
    expect(fake.permissionCalls).toBe(0);
    expect(fake.shows).toHaveLength(0);
  });

  test("show failure is swallowed", async () => {
    const card = makeDecisionCard("card-1");
    const { fake, controller } = setup([card]);
    fake.permission = "granted";
    fake.focused = false;
    fake.showError = true;

    await expect(
      controller.handleNewCard({ id: "card-1", status: CardStatus.Open }),
    ).resolves.toBeUndefined();
    expect(fake.shows).toHaveLength(0);
  });

  test("permission failure is swallowed", async () => {
    const card = makeDecisionCard("card-1");
    const { fake, controller } = setup([card]);
    fake.permissionError = true;
    fake.focused = false;

    await expect(
      controller.handleNewCard({ id: "card-1", status: CardStatus.Open }),
    ).resolves.toBeUndefined();
    expect(fake.shows).toHaveLength(0);
  });

  test("request permission failure is swallowed", async () => {
    const card = makeDecisionCard("card-1");
    const { fake, controller } = setup([card]);
    fake.permission = "default";
    fake.requestError = true;
    fake.focused = false;

    await expect(
      controller.handleNewCard({ id: "card-1", status: CardStatus.Open }),
    ).resolves.toBeUndefined();
    expect(fake.shows).toHaveLength(0);
  });

  test("focus failure is treated as focused and does not notify", async () => {
    const card = makeDecisionCard("card-1");
    const { fake, controller } = setup([card]);
    fake.permission = "granted";
    fake.focusError = true;

    await expect(
      controller.handleNewCard({ id: "card-1", status: CardStatus.Open }),
    ).resolves.toBeUndefined();
    expect(fake.shows).toHaveLength(0);
  });

  test("concurrent undecided cards share a single permission prompt", async () => {
    const card1 = makeDecisionCard("card-1");
    const card2 = makeDecisionCard("card-2");
    const fake = createFakeHost();
    fake.permission = "default";
    fake.focused = false;
    const gate = Promise.withResolvers<NotificationPermissionState>();
    fake.host.requestPermission = async () => {
      fake.requestCalls += 1;
      return gate.promise;
    };
    const cards: Record<string, CardSnapshot> = {
      "card-1": card1,
      "card-2": card2,
    };
    const controller = createCardNotificationController({
      host: fake.host,
      fetchCardDetail: async (id) => makeDetail(cards[id]!),
    });

    const first = controller.handleNewCard({
      id: "card-1",
      status: CardStatus.Open,
    });
    const second = controller.handleNewCard({
      id: "card-2",
      status: CardStatus.Open,
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(fake.requestCalls).toBe(1);

    gate.resolve("granted");
    await Promise.all([first, second]);

    expect(fake.requestCalls).toBe(1);
    expect(fake.shows.map((n) => n.cardId).sort()).toEqual([
      "card-1",
      "card-2",
    ]);
  });

  test("duplicate prompts are not requested after an earlier prompt settles", async () => {
    const card1 = makeDecisionCard("card-1");
    const card2 = makeDecisionCard("card-2");
    const { fake, controller } = setup([card1, card2]);
    fake.permission = "default";
    fake.requestResult = "granted";
    fake.focused = false;

    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });
    await controller.handleNewCard({ id: "card-2", status: CardStatus.Open });

    expect(fake.requestCalls).toBe(1);
    expect(fake.shows.map((n) => n.cardId)).toEqual(["card-1", "card-2"]);
  });

  test("dispose during in-flight fetch prevents permission prompt and notification", async () => {
    const card = makeDecisionCard("card-1");
    const fake = createFakeHost();
    fake.permission = "default";
    fake.requestResult = "granted";
    fake.focused = false;
    const gate = Promise.withResolvers<CardDetail>();
    const controller = createCardNotificationController({
      host: fake.host,
      fetchCardDetail: () => gate.promise,
    });

    const pending = controller.handleNewCard({
      id: "card-1",
      status: CardStatus.Open,
    });
    controller.dispose();
    gate.resolve(makeDetail(card));
    await pending;

    expect(fake.permissionCalls).toBe(0);
    expect(fake.requestCalls).toBe(0);
    expect(fake.shows).toHaveLength(0);
  });

  test("dispose while permission prompt is in flight prevents notification", async () => {
    const card = makeDecisionCard("card-1");
    const fake = createFakeHost();
    fake.permission = "default";
    fake.focused = false;
    const gate = Promise.withResolvers<NotificationPermissionState>();
    fake.host.requestPermission = async () => {
      fake.requestCalls += 1;
      return gate.promise;
    };
    const controller = createCardNotificationController({
      host: fake.host,
      fetchCardDetail: async () => makeDetail(card),
    });

    const pending = controller.handleNewCard({
      id: "card-1",
      status: CardStatus.Open,
    });
    await Promise.resolve();
    await Promise.resolve();
    controller.dispose();
    gate.resolve("granted");
    await pending;

    expect(fake.shows).toHaveLength(0);
  });

  test("dispose while focus query is in flight prevents notification", async () => {
    const card = makeDecisionCard("card-1");
    const fake = createFakeHost();
    fake.permission = "granted";
    const gate = Promise.withResolvers<boolean>();
    const started = Promise.withResolvers<void>();
    fake.host.isWindowFocused = async () => {
      fake.focusCalls += 1;
      started.resolve();
      return gate.promise;
    };
    const controller = createCardNotificationController({
      host: fake.host,
      fetchCardDetail: async () => makeDetail(card),
    });

    const pending = controller.handleNewCard({
      id: "card-1",
      status: CardStatus.Open,
    });
    await started.promise;
    controller.dispose();
    gate.resolve(false);
    await expect(pending).resolves.toBeUndefined();

    expect(fake.focusCalls).toBe(1);
    expect(fake.shows).toHaveLength(0);
  });

  test("disposed controller does nothing for subsequent cards", async () => {
    const card = makeDecisionCard("card-1");
    const { fake, fetchCalls, controller } = setup([card]);
    fake.permission = "default";
    fake.focused = false;

    controller.dispose();
    await controller.handleNewCard({ id: "card-1", status: CardStatus.Open });

    expect(fetchCalls).toHaveLength(0);
    expect(fake.permissionCalls).toBe(0);
    expect(fake.requestCalls).toBe(0);
    expect(fake.shows).toHaveLength(0);
  });
});
