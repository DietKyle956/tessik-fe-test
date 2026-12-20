import { describe, expect, test } from "bun:test";
import {
  CardAuthor,
  CardStatus,
  decodeCardAnsweredEvent,
  decodeCardCreatedEvent,
  decodeCardSnapshot,
  decodeHubNameSetEvent,
  decodeSnapshot,
  type CardAnsweredEvent,
  type CardCreatedEvent,
  type CardSnapshot,
  type HubNameSetEvent,
  type Snapshot,
} from "../contract/generated";
import {
  createViewStore,
  mapCardSnapshotToShellItem,
  mapProjectSnapshotsToOptions,
  mapTaskSnapshotsToShellItems,
  selectShellActivity,
  selectShellCards,
  selectShellProjects,
  selectShellTasks,
  type ViewErrorInfo,
  type ViewEvent,
  type ViewStoreState,
} from "./viewStore";

async function readFixture(name: string): Promise<unknown> {
  const text = await Bun.file(
    new URL(`../../../../contract/fixtures/${name}`, import.meta.url),
  ).text();
  return JSON.parse(text) as unknown;
}

const snapshotFixture = decodeSnapshot(await readFixture("snapshot.json"));
const cardSnapshotFixture = decodeCardSnapshot(await readFixture("card_snapshot.json"));
const cardCreatedFixture = decodeCardCreatedEvent(await readFixture("card_created_event.json"));
const cardAnsweredFixture = decodeCardAnsweredEvent(await readFixture("card_answered_event.json"));
const hubNameSetFixture = decodeHubNameSetEvent(await readFixture("hub_name_set_event.json"));

function cardCreatedEvent(event: CardCreatedEvent): ViewEvent {
  return { eventType: "card_created", event };
}

function cardAnsweredEvent(event: CardAnsweredEvent): ViewEvent {
  return { eventType: "card_answered", event };
}

function hubNameSetEvent(event: HubNameSetEvent): ViewEvent {
  return { eventType: "hub_name_set", event };
}

function withSnapshotSeq(snapshot: Snapshot, seq: number): Snapshot {
  return { ...snapshot, seq };
}

describe("viewStore initial state", () => {
  test("starts idle with empty data and zero counters", () => {
    const store = createViewStore();
    const state = store.getState();

    expect(state.status).toBe("idle");
    expect(state.hubName).toBeNull();
    expect(state.protocolVersion).toBeNull();
    expect(state.recordId).toBeNull();
    expect(state.seq).toBe(0);
    expect(state.snapshot).toBeNull();
    expect(state.cards).toEqual([]);
    expect(state.projects).toEqual([]);
    expect(state.tasks).toEqual([]);
    expect(state.drones).toEqual([]);
    expect(state.sessions).toEqual([]);
    expect(state.devices).toEqual([]);
    expect(state.standingDirections).toEqual([]);
    expect(state.error).toBeNull();
    expect(state.lastResyncReason).toBeNull();
    expect(state.resyncCount).toBe(0);
    expect(state.reconnectCount).toBe(0);
  });
});

describe("viewStore status and snapshot", () => {
  test("setStatus updates status and is a no-op for the same status", () => {
    const store = createViewStore();
    const initial = store.getState();

    store.getState().setStatus("loading_snapshot");
    expect(store.getState().status).toBe("loading_snapshot");

    const before = store.getState();
    before.setStatus("loading_snapshot");
    expect(store.getState()).toBe(before);
    expect(store.getState().status).toBe("loading_snapshot");
  });

  test("applySnapshot copies snapshot data, clears error, and preserves status and counters", () => {
    const store = createViewStore();
    const error: ViewErrorInfo = {
      code: "network",
      message: "offline",
      retryable: true,
      generic: false,
    };

    store.getState().setStatus("resyncing");
    store.getState().setError(error);
    store.getState().noteResync("seq_gap");
    store.getState().noteReconnect();

    const richSnapshot: Snapshot = {
      ...snapshotFixture,
      hubName: "Workshop",
      seq: 7,
      projects: [{}],
      tasks: [{}],
      drones: [{}],
      sessions: [{}],
      cards: [cardSnapshotFixture],
      devices: [{}],
      standingDirections: [{}],
    };

    store.getState().applySnapshot(richSnapshot);
    const state = store.getState();

    expect(state.hubName).toBe("Workshop");
    expect(state.protocolVersion).toBe(richSnapshot.protocolVersion);
    expect(state.recordId).toBe(richSnapshot.recordId);
    expect(state.seq).toBe(7);
    expect(state.snapshot).toEqual(richSnapshot);
    expect(state.cards).toEqual([cardSnapshotFixture]);
    expect(state.projects).toHaveLength(1);
    expect(state.tasks).toHaveLength(1);
    expect(state.drones).toHaveLength(1);
    expect(state.sessions).toHaveLength(1);
    expect(state.devices).toHaveLength(1);
    expect(state.standingDirections).toHaveLength(1);
    expect(state.error).toBeNull();
    expect(state.status).toBe("resyncing");
    expect(state.lastResyncReason).toBe("seq_gap");
    expect(state.resyncCount).toBe(1);
    expect(state.reconnectCount).toBe(1);
  });

  test("applySnapshot copies collections rather than aliasing snapshot arrays", () => {
    const store = createViewStore();
    const input: Snapshot = {
      ...snapshotFixture,
      cards: [cardSnapshotFixture],
    };

    store.getState().applySnapshot(input);
    const state = store.getState();

    expect(state.cards).toEqual(input.cards);
    expect(state.cards).not.toBe(input.cards);
    expect(state.projects).not.toBe(input.projects);
    expect(state.tasks).not.toBe(input.tasks);
  });
});

describe("viewStore events", () => {
  test("hub_name_set updates hubName, seq, and the snapshot", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const before = store.getState();

    const result = store.getState().applyEvent(hubNameSetEvent(hubNameSetFixture));
    const state = store.getState();

    expect(result).toEqual({ outcome: "applied", seq: 1 });
    expect(state.hubName).toBe("Studio");
    expect(state.seq).toBe(1);
    expect(state.snapshot?.hubName).toBe("Studio");
    expect(state.snapshot?.seq).toBe(1);
    expect(state.snapshot?.recordId).toBe(before.snapshot?.recordId);
    expect(state.cards).toBe(before.cards);
    expect(state.projects).toBe(before.projects);
    expect(store.getState().recordId).toBe(before.recordId);
  });

  test("hub_name_set without a snapshot still updates hubName and seq", () => {
    const store = createViewStore();

    const result = store.getState().applyEvent(hubNameSetEvent(hubNameSetFixture));
    const state = store.getState();

    expect(result).toEqual({ outcome: "applied", seq: 1 });
    expect(state.hubName).toBe("Studio");
    expect(state.seq).toBe(1);
    expect(state.snapshot).toBeNull();
  });

  test("card_created appends a mapped card and exposes it through selectShellCards", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const before = store.getState();

    const result = store.getState().applyEvent(
      cardCreatedEvent(cardCreatedFixture),
    );
    const state = store.getState();

    expect(result).toEqual({ outcome: "applied", seq: 1 });
    expect(state.seq).toBe(1);
    expect(state.snapshot?.seq).toBe(1);
    expect(state.cards).toHaveLength(1);

    const card = state.cards[0];
    const expectedCard = {
      id: cardCreatedFixture.payload.cardId,
      projectId: cardCreatedFixture.refs.projectId ?? null,
      taskId: cardCreatedFixture.refs.taskId ?? null,
      droneId: cardCreatedFixture.refs.droneId ?? null,
      sessionId: cardCreatedFixture.refs.sessionId ?? null,
      author: CardAuthor.Host,
      title: cardCreatedFixture.payload.title,
      status: CardStatus.Open,
      currentRevisionId: cardCreatedFixture.payload.revisionId,
      actions: [],
      readAt: null,
      answeredAt: null,
      withdrawnAt: null,
      createdAt: cardCreatedFixture.createdAt,
      updatedAt: cardCreatedFixture.createdAt,
    } as unknown as CardSnapshot;
    expect(card).toEqual(expectedCard);
    expect(state.snapshot?.cards).toEqual([card]);
    expect(state.projects).toBe(before.projects);
    expect(state.tasks).toBe(before.tasks);
    expect(state.snapshot?.projects).toBe(before.snapshot?.projects);

    expect(selectShellCards(state)).toEqual([
      {
        id: cardCreatedFixture.payload.cardId,
        title: cardCreatedFixture.payload.title,
        projectId: cardCreatedFixture.refs.projectId ?? null,
      },
    ]);
  });

  test("card_answered updates status and timestamps while preserving unrelated cards", () => {
    const store = createViewStore();
    const snapshotWithExistingCard: Snapshot = {
      ...snapshotFixture,
      cards: [cardSnapshotFixture],
    };
    store.getState().applySnapshot(snapshotWithExistingCard);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));

    const beforeAnswer = store.getState();
    const existingCard = beforeAnswer.cards.find(
      (card) => card.id === cardSnapshotFixture.id,
    );
    const createdCard = beforeAnswer.cards.find(
      (card) => card.id === cardCreatedFixture.payload.cardId,
    );

    const result = store.getState().applyEvent(
      cardAnsweredEvent(cardAnsweredFixture),
    );
    const state = store.getState();

    expect(result).toEqual({ outcome: "applied", seq: 2 });
    expect(state.seq).toBe(2);
    expect(state.snapshot?.seq).toBe(2);

    const answered = state.cards.find(
      (card) => card.id === cardAnsweredFixture.payload.cardId,
    );
    expect(answered?.status).toBe(CardStatus.Answered);
    expect(answered?.updatedAt).toBe(cardAnsweredFixture.createdAt);
    expect(answered?.answeredAt).toBe(cardAnsweredFixture.createdAt);
    expect(answered?.withdrawnAt).toBe(createdCard?.withdrawnAt);
    expect(answered?.title).toBe(createdCard?.title);

    const untouched = state.cards.find(
      (card) => card.id === cardSnapshotFixture.id,
    );
    expect(untouched).toBe(existingCard);
    expect(state.cards).toHaveLength(2);
    expect(
      state.snapshot?.cards ? [...state.snapshot.cards] : null,
    ).toEqual([...state.cards]);
    expect(state.projects).toBe(beforeAnswer.projects);
    expect(state.tasks).toBe(beforeAnswer.tasks);
  });

  test("card_answered with withdrawn status sets withdrawnAt and updates timestamps", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));

    const withdrawn: CardAnsweredEvent = {
      ...cardAnsweredFixture,
      createdAt: "2026-12-16T17:00:00.000Z",
      payload: {
        ...cardAnsweredFixture.payload,
        status: CardStatus.Withdrawn,
      },
    };

    const result = store.getState().applyEvent(cardAnsweredEvent(withdrawn));
    const card = store.getState().cards[0];

    expect(result).toEqual({ outcome: "applied", seq: 2 });
    expect(card.status).toBe(CardStatus.Withdrawn);
    expect(card.withdrawnAt).toBe("2026-12-16T17:00:00.000Z");
    expect(card.answeredAt).toBeNull();
    expect(card.updatedAt).toBe("2026-12-16T17:00:00.000Z");
  });

  test("duplicate seq is ignored without changing state identity", () => {
    const store = createViewStore();
    store.getState().applySnapshot(withSnapshotSeq(snapshotFixture, 0));
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const before = store.getState();

    const result = store.getState().applyEvent(
      cardCreatedEvent(cardCreatedFixture),
    );

    expect(result).toEqual({ outcome: "duplicate", seq: 1 });
    expect(store.getState()).toBe(before);
  });

  test("older seq is treated as duplicate", () => {
    const store = createViewStore();
    store.getState().applySnapshot(withSnapshotSeq(snapshotFixture, 5));
    const before = store.getState();

    const older = withSnapshotSeq(snapshotFixture, 4);
    const result = store.getState().applyEvent(
      cardCreatedEvent({
        ...cardCreatedFixture,
        seq: older.seq,
      }),
    );

    expect(result).toEqual({ outcome: "duplicate", seq: 4 });
    expect(store.getState()).toBe(before);
  });

  test("gap reports expected and received seq without changing state", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const before = store.getState();

    const result = store.getState().applyEvent(
      cardAnsweredEvent({
        ...cardAnsweredFixture,
        seq: 3,
      }),
    );

    expect(result).toEqual({
      outcome: "gap",
      expectedSeq: 2,
      receivedSeq: 3,
    });
    expect(store.getState()).toBe(before);
  });

  test("card_created for an existing card id returns semantic_mismatch with no state change", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const before = store.getState();

    const duplicate: CardCreatedEvent = {
      ...cardCreatedFixture,
      seq: 2,
      payload: {
        ...cardCreatedFixture.payload,
        title: "Different title",
      },
    };
    const result = store.getState().applyEvent(cardCreatedEvent(duplicate));

    expect(result).toEqual({
      outcome: "semantic_mismatch",
      reason: `card_created_duplicate:${cardCreatedFixture.payload.cardId}`,
    });
    expect(store.getState()).toBe(before);
  });

  test("card_answered for a missing card returns semantic_mismatch with no state change", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const before = store.getState();

    const missingId = "0190d8f0-0000-7000-8000-000000000999";
    const missing: CardAnsweredEvent = {
      ...cardAnsweredFixture,
      seq: 2,
      payload: {
        ...cardAnsweredFixture.payload,
        cardId: missingId,
      },
    };
    const result = store.getState().applyEvent(cardAnsweredEvent(missing));

    expect(result).toEqual({
      outcome: "semantic_mismatch",
      reason: `card_answered_missing_card:${missingId}`,
    });
    expect(store.getState()).toBe(before);
  });
});

describe("viewStore error, resync, reconnect, reset", () => {
  test("setError sets and clears error", () => {
    const store = createViewStore();
    const error: ViewErrorInfo = {
      code: "protocol",
      message: "bad frame",
      retryable: false,
      requestId: "req-1",
      generic: true,
    };

    store.getState().setError(error);
    expect(store.getState().error).toBe(error);

    store.getState().setError(null);
    expect(store.getState().error).toBeNull();
  });

  test("noteResync records reason and increments count", () => {
    const store = createViewStore();

    store.getState().noteResync("seq_gap");
    expect(store.getState().lastResyncReason).toBe("seq_gap");
    expect(store.getState().resyncCount).toBe(1);

    store.getState().noteResync("welcome");
    expect(store.getState().lastResyncReason).toBe("welcome");
    expect(store.getState().resyncCount).toBe(2);
  });

  test("noteReconnect increments count", () => {
    const store = createViewStore();

    store.getState().noteReconnect();
    store.getState().noteReconnect();
    expect(store.getState().reconnectCount).toBe(2);
  });

  test("reset restores initial data and counters while keeping actions", () => {
    const store = createViewStore();
    store.getState().setStatus("error");
    store.getState().applySnapshot(snapshotFixture);
    store.getState().setError({
      code: "network",
      message: "offline",
      retryable: true,
      generic: false,
    });
    store.getState().noteResync("seq_gap");
    store.getState().noteReconnect();
    const actions = {
      setStatus: store.getState().setStatus,
      applySnapshot: store.getState().applySnapshot,
      applyEvent: store.getState().applyEvent,
      setError: store.getState().setError,
      noteResync: store.getState().noteResync,
      noteReconnect: store.getState().noteReconnect,
      reset: store.getState().reset,
    };

    store.getState().reset();
    const state = store.getState();

    expect(state.status).toBe("idle");
    expect(state.hubName).toBeNull();
    expect(state.protocolVersion).toBeNull();
    expect(state.recordId).toBeNull();
    expect(state.seq).toBe(0);
    expect(state.snapshot).toBeNull();
    expect(state.cards).toEqual([]);
    expect(state.projects).toEqual([]);
    expect(state.tasks).toEqual([]);
    expect(state.drones).toEqual([]);
    expect(state.sessions).toEqual([]);
    expect(state.devices).toEqual([]);
    expect(state.standingDirections).toEqual([]);
    expect(state.error).toBeNull();
    expect(state.lastResyncReason).toBeNull();
    expect(state.resyncCount).toBe(0);
    expect(state.reconnectCount).toBe(0);
    expect(state.setStatus).toBe(actions.setStatus);
    expect(state.applySnapshot).toBe(actions.applySnapshot);
    expect(state.applyEvent).toBe(actions.applyEvent);
    expect(state.setError).toBe(actions.setError);
    expect(state.noteResync).toBe(actions.noteResync);
    expect(state.noteReconnect).toBe(actions.noteReconnect);
    expect(state.reset).toBe(actions.reset);
  });
});

describe("viewStore mappers and selectors", () => {
  test("mapCardSnapshotToShellItem maps fields and null projectId", () => {
    const card = cardSnapshotFixture;
    expect(mapCardSnapshotToShellItem(card)).toEqual({
      id: card.id,
      title: card.title,
      projectId: card.projectId ?? null,
    });

    const scoped: CardSnapshot = {
      ...cardSnapshotFixture,
      projectId: "0190d8f0-0000-7000-8000-000000000003",
    };
    expect(mapCardSnapshotToShellItem(scoped).projectId).toBe(
      "0190d8f0-0000-7000-8000-000000000003",
    );
  });

  test("placeholder mappers and selectors return empty arrays", () => {
    const store = createViewStore();
    const state: ViewStoreState = store.getState();

    expect(mapProjectSnapshotsToOptions([{}])).toEqual([]);
    expect(mapTaskSnapshotsToShellItems([{}])).toEqual([]);
    expect(selectShellProjects(state)).toEqual([]);
    expect(selectShellTasks(state)).toEqual([]);
    expect(selectShellActivity(state)).toEqual([]);
  });

  test("selectShellCards maps state cards", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));

    const cards = selectShellCards(store.getState());
    expect(cards).toEqual([
      {
        id: cardCreatedFixture.payload.cardId,
        title: cardCreatedFixture.payload.title,
        projectId: cardCreatedFixture.refs.projectId ?? null,
      },
    ]);
  });
});
