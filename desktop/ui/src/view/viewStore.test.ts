import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CardAuthor,
  CardStatus,
  decodeCardAnsweredEvent,
  decodeCardCreatedEvent,
  decodeCardRevisedEvent,
  decodeCardSnapshot,
  decodeCardWithdrawnEvent,
  decodeHubNameSetEvent,
  decodeSnapshot,
  type CardAnsweredEvent,
  type CardCreatedEvent,
  type CardRevisedEvent,
  type CardSnapshot,
  type CardWithdrawnEvent,
  type HubNameSetEvent,
  type Snapshot,
} from "../contract/generated";
import {
  createViewStore,
  mapCardSnapshotToShellItem,
  mapDroneSnapshotsToDroneRecords,
  mapProjectSnapshotsToOptions,
  mapTaskSnapshotsToShellItems,
  mapTaskSnapshotsToTaskRecords,
  selectActivityEvents,
  selectConversationItems,
  selectConversationStatus,
  selectDroneRecords,
  selectShellActivity,
  selectShellCards,
  selectShellProjects,
  selectShellTasks,
  selectTaskRecords,
  useViewStore,
  type EventApplyResult,
  type ViewErrorInfo,
  type ViewEvent,
  type ViewStoreState,
} from "./viewStore";
import type {
  DroneRecord,
  ProjectRecord,
  TaskRecord,
} from "../tasks/taskWire";
import {
  createEmptyActivityPayload,
  type ActivityEventRecord,
} from "../activity/activityWire";
import type { ConversationItem } from "../conversation/conversationWire";

function makeActivityRecord(
  overrides: Partial<ActivityEventRecord> = {},
): ActivityEventRecord {
  return {
    seq: 1,
    type: "task_created",
    createdAt: "2026-12-20T00:00:00.000Z",
    actorKind: "host",
    refs: {
      projectId: null,
      taskId: null,
      droneId: null,
      cardId: null,
      sessionId: null,
    },
    payload: createEmptyActivityPayload(),
    visible: true,
    ...overrides,
  };
}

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
const cardRevisedFixture = decodeCardRevisedEvent(await readFixture("card_revised_event.json"));
const cardWithdrawnFixture = decodeCardWithdrawnEvent(await readFixture("card_withdrawn_event.json"));
const hubNameSetFixture = decodeHubNameSetEvent(await readFixture("hub_name_set_event.json"));

const projectRecordFixture: ProjectRecord = {
  id: "0190d8f0-0000-7000-8000-000000000050",
  key: "CORE",
  name: "Core",
};

const taskRecordFixture: TaskRecord = {
  id: "0190d8f0-0000-7000-8000-000000000060",
  projectId: projectRecordFixture.id,
  key: "CORE-1",
  title: "First task",
  description: "Task description",
  status: "open",
  outcome: null,
  summary: null,
  parentId: null,
  repoId: null,
  repoName: null,
  links: [],
  held: false,
  curvedLinked: false,
  curvedStatus: null,
  createdAt: "2026-12-16T16:50:20.617Z",
  updatedAt: "2026-12-16T16:50:20.617Z",
  settledAt: null,
};

const droneRecordFixture: DroneRecord = {
  id: "0190d8f0-0000-7000-8000-000000000070",
  taskId: taskRecordFixture.id,
  status: "running",
  modelRole: "builder",
  report: null,
  evidence: null,
  createdAt: "2026-12-16T16:50:20.617Z",
  updatedAt: "2026-12-16T16:50:20.617Z",
};

function cardCreatedEvent(event: CardCreatedEvent): ViewEvent {
  return { eventType: "card_created", event };
}

function cardAnsweredEvent(event: CardAnsweredEvent): ViewEvent {
  return { eventType: "card_answered", event };
}

function cardRevisedEvent(event: CardRevisedEvent): ViewEvent {
  return { eventType: "card_revised", event };
}

function cardWithdrawnEvent(event: CardWithdrawnEvent): ViewEvent {
  return { eventType: "card_withdrawn", event };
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
    expect(state.activityEvents).toEqual([]);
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

  test("card_answered updates currentRevisionId from the event payload", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const revisedRevisionId = "0190d8f0-0000-7000-8000-000000000199";

    const result = store.getState().applyEvent(
      cardAnsweredEvent({
        ...cardAnsweredFixture,
        payload: {
          ...cardAnsweredFixture.payload,
          revisionId: revisedRevisionId,
        },
      }),
    );

    expect(result).toEqual({ outcome: "applied", seq: 2 });
    expect(store.getState().cards[0].currentRevisionId).toBe(
      revisedRevisionId,
    );
    expect(store.getState().snapshot?.cards[0].currentRevisionId).toBe(
      revisedRevisionId,
    );
  });

  test("card_revised updates title, status, revision, and timestamps", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const before = store.getState();
    const beforeCard = before.cards[0];

    const result = store.getState().applyEvent(
      cardRevisedEvent(cardRevisedFixture),
    );
    const state = store.getState();
    const card = state.cards[0];

    expect(result).toEqual({ outcome: "applied", seq: 2 });
    expect(state.seq).toBe(2);
    expect(state.snapshot?.seq).toBe(2);
    expect(card.title).toBe(cardRevisedFixture.payload.title);
    expect(card.status).toBe(cardRevisedFixture.payload.status);
    expect(card.currentRevisionId).toBe(cardRevisedFixture.payload.revisionId);
    expect(card.updatedAt).toBe(cardRevisedFixture.createdAt);
    expect(card.actions).toBe(beforeCard.actions);
    expect(card.readAt).toBe(beforeCard.readAt);
    expect(card.answeredAt).toBe(beforeCard.answeredAt);
    expect(card.withdrawnAt).toBe(beforeCard.withdrawnAt);
    expect(card.projectId).toBe(beforeCard.projectId);
    expect(state.snapshot?.cards).toEqual([...state.cards]);
    expect(state.projects).toBe(before.projects);
  });

  test("card_revised for a missing card returns semantic_mismatch", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const before = store.getState();
    const missingId = "0190d8f0-0000-7000-8000-000000000999";

    const result = store.getState().applyEvent(
      cardRevisedEvent({
        ...cardRevisedFixture,
        seq: 1,
        payload: {
          ...cardRevisedFixture.payload,
          cardId: missingId,
        },
      }),
    );

    expect(result).toEqual({
      outcome: "semantic_mismatch",
      reason: `card_revised_missing_card:${missingId}`,
    });
    expect(store.getState()).toBe(before);
  });

  test("card_withdrawn marks the card withdrawn and updates snapshot", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const before = store.getState();

    const result = store.getState().applyEvent(
      cardWithdrawnEvent({
        ...cardWithdrawnFixture,
        seq: 2,
      }),
    );
    const state = store.getState();
    const card = state.cards[0];

    expect(result).toEqual({ outcome: "applied", seq: 2 });
    expect(state.seq).toBe(2);
    expect(state.snapshot?.seq).toBe(2);
    expect(card.title).toBe(cardWithdrawnFixture.payload.title);
    expect(card.status).toBe(CardStatus.Withdrawn);
    expect(card.currentRevisionId).toBe(
      cardWithdrawnFixture.payload.revisionId,
    );
    expect(card.withdrawnAt).toBe(cardWithdrawnFixture.createdAt);
    expect(card.updatedAt).toBe(cardWithdrawnFixture.createdAt);
    expect(card.answeredAt).toBeNull();
    expect(state.snapshot?.cards).toEqual([...state.cards]);
    expect(state.projects).toBe(before.projects);
  });

  test("card_withdrawn for a missing card returns semantic_mismatch", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const before = store.getState();
    const missingId = "0190d8f0-0000-7000-8000-000000000999";

    const result = store.getState().applyEvent(
      cardWithdrawnEvent({
        ...cardWithdrawnFixture,
        seq: 1,
        payload: {
          ...cardWithdrawnFixture.payload,
          cardId: missingId,
        },
      }),
    );

    expect(result).toEqual({
      outcome: "semantic_mismatch",
      reason: `card_withdrawn_missing_card:${missingId}`,
    });
    expect(store.getState()).toBe(before);
  });
});

describe("viewStore new-card subscription", () => {
  test("applySnapshot and other events do not notify new-card listeners", () => {
    const store = createViewStore();
    const received: CardSnapshot[] = [];
    store.getState().subscribeNewCard((card) => received.push(card));

    store.getState().applySnapshot(snapshotFixture);
    expect(received).toEqual([]);

    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    expect(received).toHaveLength(1);

    store.getState().applyEvent(
      cardAnsweredEvent({ ...cardAnsweredFixture, seq: 2 }),
    );
    store.getState().applyEvent(
      cardRevisedEvent({ ...cardRevisedFixture, seq: 3 }),
    );
    store.getState().applyEvent(
      cardWithdrawnEvent({ ...cardWithdrawnFixture, seq: 4 }),
    );
    expect(received).toHaveLength(1);
  });

  test("card_created notifies once with the created card", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const received: CardSnapshot[] = [];
    store.getState().subscribeNewCard((card) => received.push(card));

    const result = store.getState().applyEvent(
      cardCreatedEvent(cardCreatedFixture),
    );

    expect(result).toEqual({ outcome: "applied", seq: 1 });
    expect(received).toHaveLength(1);
    expect(received[0]).toBe(store.getState().cards[0]);
    expect(received[0].id).toBe(cardCreatedFixture.payload.cardId);
    expect(received[0].title).toBe(cardCreatedFixture.payload.title);
    expect(received[0].status).toBe(CardStatus.Open);
  });

  test("duplicate, gap, and semantic mismatch card_created events do not notify", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const received: CardSnapshot[] = [];
    store.getState().subscribeNewCard((card) => received.push(card));

    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    expect(received).toHaveLength(1);

    const duplicate = store.getState().applyEvent(
      cardCreatedEvent(cardCreatedFixture),
    );
    expect(duplicate.outcome).toBe("duplicate");

    const gap = store.getState().applyEvent(
      cardCreatedEvent({ ...cardCreatedFixture, seq: 3 }),
    );
    expect(gap.outcome).toBe("gap");

    const mismatch = store.getState().applyEvent(
      cardCreatedEvent({ ...cardCreatedFixture, seq: 2 }),
    );
    expect(mismatch).toEqual({
      outcome: "semantic_mismatch",
      reason: `card_created_duplicate:${cardCreatedFixture.payload.cardId}`,
    });

    expect(received).toHaveLength(1);
    expect(store.getState().cards).toHaveLength(1);
  });

  test("unsubscribe is idempotent and stops future notifications", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const received: CardSnapshot[] = [];
    const unsubscribe = store.getState().subscribeNewCard((card) =>
      received.push(card),
    );

    unsubscribe();
    unsubscribe();
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));

    expect(received).toEqual([]);
    expect(store.getState().cards).toHaveLength(1);
  });

  test("a throwing listener does not break event application or other listeners", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const received: CardSnapshot[] = [];
    store.getState().subscribeNewCard(() => {
      throw new Error("listener boom");
    });
    store.getState().subscribeNewCard((card) => received.push(card));

    let result: EventApplyResult | undefined;
    expect(() => {
      result = store.getState().applyEvent(
        cardCreatedEvent(cardCreatedFixture),
      );
    }).not.toThrow();

    expect(result).toEqual({ outcome: "applied", seq: 1 });
    expect(store.getState().cards).toHaveLength(1);
    expect(store.getState().seq).toBe(1);
    expect(received).toHaveLength(1);
    expect(received[0].id).toBe(cardCreatedFixture.payload.cardId);
  });
});

describe("viewStore activity events", () => {
  test("applyActivityEvents merges visible events without touching seq or snapshot", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const before = store.getState();

    store.getState().applyActivityEvents([
      makeActivityRecord({ seq: 3 }),
      makeActivityRecord({ seq: 1 }),
      makeActivityRecord({
        seq: 2,
        type: "card_read",
        visible: false,
      }),
    ]);

    const state = store.getState();
    expect(selectActivityEvents(state)).toEqual(state.activityEvents);
    expect(state.activityEvents.map((event) => event.seq)).toEqual([1, 3]);
    expect(state.seq).toBe(before.seq);
    expect(state.snapshot).toBe(before.snapshot);

    store.getState().applyActivityEvents([
      makeActivityRecord({ seq: 2, type: "drone_reported" }),
      makeActivityRecord({ seq: 1, type: "task_created" }),
    ]);
    expect(
      store.getState().activityEvents.map((event) => event.seq),
    ).toEqual([1, 2, 3]);
  });

  test("applyActivityEvent gates seq, advances state and snapshot, and skips duplicate or gap", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);

    expect(
      store.getState().applyActivityEvent(makeActivityRecord({ seq: 2 })),
    ).toEqual({ outcome: "gap", expectedSeq: 1, receivedSeq: 2 });
    expect(store.getState().seq).toBe(0);
    expect(store.getState().activityEvents).toEqual([]);

    const visible = makeActivityRecord({ seq: 1 });
    expect(store.getState().applyActivityEvent(visible)).toEqual({
      outcome: "applied",
      seq: 1,
    });
    expect(store.getState().seq).toBe(1);
    expect(store.getState().snapshot?.seq).toBe(1);
    expect(store.getState().activityEvents).toEqual([visible]);

    expect(store.getState().applyActivityEvent(visible)).toEqual({
      outcome: "duplicate",
      seq: 1,
    });
    expect(
      store.getState().applyActivityEvent(makeActivityRecord({ seq: 0 })),
    ).toEqual({ outcome: "duplicate", seq: 0 });
    expect(store.getState().activityEvents).toEqual([visible]);

    const quiet = makeActivityRecord({
      seq: 2,
      type: "card_read",
      visible: false,
    });
    expect(store.getState().applyActivityEvent(quiet)).toEqual({
      outcome: "applied",
      seq: 2,
    });
    expect(store.getState().seq).toBe(2);
    expect(store.getState().snapshot?.seq).toBe(2);
    expect(store.getState().activityEvents).toEqual([visible]);
  });

  test("applyActivityEvent without a snapshot still advances seq", () => {
    const store = createViewStore();
    const record = makeActivityRecord({ seq: 1 });

    expect(store.getState().applyActivityEvent(record)).toEqual({
      outcome: "applied",
      seq: 1,
    });
    expect(store.getState().seq).toBe(1);
    expect(store.getState().snapshot).toBeNull();
    expect(store.getState().activityEvents).toEqual([record]);
  });

  test("applySnapshot and reset clear activityEvents", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyActivityEvents([makeActivityRecord({ seq: 1 })]);

    store.getState().applySnapshot(snapshotFixture);
    expect(store.getState().activityEvents).toEqual([]);

    store.getState().applyActivityEvents([makeActivityRecord({ seq: 1 })]);
    store.getState().reset();
    expect(store.getState().activityEvents).toEqual([]);
  });

  test("generated card events append visible activity records", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);

    expect(
      store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture)),
    ).toEqual({ outcome: "applied", seq: 1 });
    expect(store.getState().activityEvents).toHaveLength(1);
    expect(store.getState().activityEvents[0]).toEqual({
      seq: 1,
      type: "card_created",
      createdAt: cardCreatedFixture.createdAt,
      actorKind: "host",
      refs: {
        projectId: cardCreatedFixture.refs.projectId ?? null,
        taskId: cardCreatedFixture.refs.taskId ?? null,
        droneId: cardCreatedFixture.refs.droneId ?? null,
        cardId: cardCreatedFixture.refs.cardId ?? null,
        sessionId: cardCreatedFixture.refs.sessionId ?? null,
      },
      payload: {
        ...createEmptyActivityPayload(),
        projectId: cardCreatedFixture.refs.projectId ?? null,
        cardId: cardCreatedFixture.payload.cardId,
        cardTitle: cardCreatedFixture.payload.title,
        cardStatus: String(cardCreatedFixture.payload.status),
      },
      visible: true,
    });

    expect(
      store.getState().applyEvent(cardAnsweredEvent(cardAnsweredFixture)),
    ).toEqual({ outcome: "applied", seq: 2 });
    expect(store.getState().activityEvents).toHaveLength(2);
    expect(store.getState().activityEvents[1]).toMatchObject({
      seq: 2,
      type: "card_answered",
      createdAt: cardAnsweredFixture.createdAt,
      actorKind: "host",
      visible: true,
      payload: {
        projectId: cardAnsweredFixture.refs.projectId ?? null,
        cardId: cardAnsweredFixture.payload.cardId,
        cardTitle: cardCreatedFixture.payload.title,
        cardStatus: String(cardAnsweredFixture.payload.status),
      },
    });

    expect(
      store.getState().applyEvent(cardWithdrawnEvent(cardWithdrawnFixture)),
    ).toEqual({ outcome: "applied", seq: 3 });
    expect(store.getState().activityEvents).toHaveLength(3);
    expect(store.getState().activityEvents[2]).toMatchObject({
      seq: 3,
      type: "card_withdrawn",
      payload: {
        cardTitle: cardWithdrawnFixture.payload.title,
        cardStatus: String(cardWithdrawnFixture.payload.status),
      },
      visible: true,
    });
  });

  test("quiet generated events do not add activity entries", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));

    const revised: CardRevisedEvent = {
      ...cardRevisedFixture,
      seq: 2,
    };
    expect(store.getState().applyEvent(cardRevisedEvent(revised))).toEqual({
      outcome: "applied",
      seq: 2,
    });
    expect(store.getState().activityEvents).toHaveLength(1);

    const hubName: HubNameSetEvent = {
      ...hubNameSetFixture,
      seq: 3,
    };
    expect(store.getState().applyEvent(hubNameSetEvent(hubName))).toEqual({
      outcome: "applied",
      seq: 3,
    });
    expect(store.getState().activityEvents).toHaveLength(1);
    expect(store.getState().activityEvents[0]?.type).toBe("card_created");
  });
});

describe("viewStore card reads and details", () => {
  test("markCardRead sets readAt once without touching seq or activity", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const before = store.getState();
    const beforeShellCards = selectShellCards(before);
    const readAt = "2026-12-16T17:05:00.000Z";

    store.getState().markCardRead(cardCreatedFixture.payload.cardId, readAt);
    const state = store.getState();

    expect(state.cards[0].readAt).toBe(readAt);
    expect(state.snapshot?.cards[0].readAt).toBe(readAt);
    expect(state.seq).toBe(before.seq);
    expect(state.snapshot?.seq).toBe(before.snapshot?.seq);
    expect(selectShellCards(state)).toEqual(beforeShellCards);
    expect(selectShellActivity(state)).toEqual([]);
    expect(state.projects).toBe(before.projects);
    expect(state.tasks).toBe(before.tasks);

    const afterFirstRead = store.getState();
    store
      .getState()
      .markCardRead(
        cardCreatedFixture.payload.cardId,
        "2026-12-16T17:06:00.000Z",
      );
    expect(store.getState()).toBe(afterFirstRead);
    expect(store.getState().cards[0].readAt).toBe(readAt);
  });

  test("markCardRead is a no-op for a missing card", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    const before = store.getState();

    store.getState().markCardRead("missing-card", "2026-12-16T17:05:00.000Z");

    expect(store.getState()).toBe(before);
  });

  test("applyCardDetail updates actions, scope, and timestamps matching revision", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const before = store.getState();
    const existing = before.cards[0];
    const detail: CardSnapshot = {
      ...existing,
      projectId: "0190d8f0-0000-7000-8000-000000000003",
      title: "Detailed title",
      actions: [
        {
          id: "action_wait",
          label: "Keep waiting",
          default: true,
        },
      ],
      readAt: "2026-12-16T17:05:00.000Z",
    };

    store.getState().applyCardDetail(detail);
    const state = store.getState();
    const card = state.cards[0];

    expect(card.title).toBe("Detailed title");
    expect(card.projectId).toBe("0190d8f0-0000-7000-8000-000000000003");
    expect(card.actions).toEqual(detail.actions);
    expect(card.actions).not.toBe(detail.actions);
    expect(card.readAt).toBe("2026-12-16T17:05:00.000Z");
    expect(card.createdAt).toBe(existing.createdAt);
    expect(card.updatedAt).toBe(existing.updatedAt);
    expect(state.snapshot?.cards[0]).toEqual(card);
    expect(state.seq).toBe(before.seq);
    expect(state.snapshot?.seq).toBe(before.snapshot?.seq);
    expect(selectShellActivity(state)).toEqual([]);

    const afterDetail = store.getState();
    store.getState().applyCardDetail({ ...detail, actions: [...detail.actions] });
    expect(store.getState()).toBe(afterDetail);
  });

  test("applyCardDetail ignores mismatched revisions and missing cards", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const before = store.getState();
    const existing = before.cards[0];

    store.getState().applyCardDetail({
      ...existing,
      currentRevisionId: "0190d8f0-0000-7000-8000-000000000199",
      title: "Stale detail",
      actions: [{ id: "action_stale", label: "Stale" }],
    });
    expect(store.getState()).toBe(before);
    expect(store.getState().cards[0].title).toBe(existing.title);

    const missingId = "0190d8f0-0000-7000-8000-000000000999";
    store.getState().applyCardDetail({
      ...existing,
      id: missingId,
      title: "Missing detail",
    });
    expect(store.getState()).toBe(before);
  });

  test("applyCardDetail preserves an existing readAt", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));
    const firstRead = "2026-12-16T17:05:00.000Z";
    store
      .getState()
      .markCardRead(cardCreatedFixture.payload.cardId, firstRead);
    const existing = store.getState().cards[0];

    store.getState().applyCardDetail({
      ...existing,
      title: "Detail with newer read time",
      readAt: "2026-12-16T18:00:00.000Z",
      actions: [{ id: "action_wait", label: "Keep waiting" }],
    });

    const card = store.getState().cards[0];
    expect(card.title).toBe("Detail with newer read time");
    expect(card.readAt).toBe(firstRead);
    expect(store.getState().snapshot?.cards[0].readAt).toBe(firstRead);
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
    expect(state.activityEvents).toEqual([]);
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

  test("useViewStore reads current store state during server rendering", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture);
    store.getState().applyEvent(cardCreatedEvent(cardCreatedFixture));

    function Probe() {
      const hubName = useViewStore(store, (state) => state.hubName);
      const cardCount = useViewStore(store, (state) => state.cards.length);
      return createElement("div", null, `${hubName}:${cardCount}`);
    }

    expect(renderToStaticMarkup(createElement(Probe))).toBe(
      `<div>${snapshotFixture.hubName}:1</div>`,
    );
  });

  test("mappers parse raw lookup records and skip invalid entries", () => {
    expect(
      mapProjectSnapshotsToOptions([projectRecordFixture, {}]),
    ).toEqual([
      { id: projectRecordFixture.id, name: projectRecordFixture.name },
    ]);
    expect(
      mapTaskSnapshotsToShellItems([taskRecordFixture, {}]),
    ).toEqual([
      {
        id: taskRecordFixture.id,
        title: taskRecordFixture.title,
        projectId: taskRecordFixture.projectId,
      },
    ]);
    expect(
      mapTaskSnapshotsToTaskRecords([taskRecordFixture, {}]),
    ).toEqual([taskRecordFixture]);
    expect(
      mapDroneSnapshotsToDroneRecords([droneRecordFixture, {}]),
    ).toEqual([droneRecordFixture]);
  });
});

describe("viewStore task and drone records", () => {
  test("applySnapshot uses supplied raw entity arrays instead of placeholders and copies them", () => {
    const store = createViewStore();
    const snapshot: Snapshot = {
      ...snapshotFixture,
      projects: [{}],
      tasks: [{}],
      drones: [{}],
    };
    const entities = {
      projects: [projectRecordFixture],
      tasks: [taskRecordFixture],
      drones: [droneRecordFixture],
    };

    store.getState().applySnapshot(snapshot, entities);
    const state = store.getState();

    expect(state.snapshot).toBe(snapshot);
    expect(state.projects).toEqual(entities.projects);
    expect(state.projects).not.toBe(entities.projects);
    expect(state.tasks).toEqual(entities.tasks);
    expect(state.tasks).not.toBe(entities.tasks);
    expect(state.drones).toEqual(entities.drones);
    expect(state.drones).not.toBe(entities.drones);

    expect(selectShellProjects(state)).toEqual([
      { id: projectRecordFixture.id, name: projectRecordFixture.name },
    ]);
    expect(selectShellTasks(state)).toEqual([
      {
        id: taskRecordFixture.id,
        title: taskRecordFixture.title,
        projectId: taskRecordFixture.projectId,
      },
    ]);
    expect(selectTaskRecords(state)).toEqual([taskRecordFixture]);
    expect(selectDroneRecords(state)).toEqual([droneRecordFixture]);
  });

  test("applySnapshot preserves raw sessions supplied through entities", () => {
    const store = createViewStore();
    const snapshot: Snapshot = {
      ...snapshotFixture,
      sessions: [{}],
    };
    const rawSessions = [
      { id: "session-1", kind: "mind", status: "open" },
    ];

    store.getState().applySnapshot(snapshot, { sessions: rawSessions });
    const state = store.getState();

    expect(state.snapshot).toBe(snapshot);
    expect(state.sessions).toEqual(rawSessions);
    expect(state.sessions).not.toBe(rawSessions);
    expect(state.sessions[0]).toEqual({
      id: "session-1",
      kind: "mind",
      status: "open",
    });
  });

  test("upsertTaskRecord replaces an existing task and appends new tasks without touching snapshot", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture, {
      tasks: [taskRecordFixture],
    });
    const before = store.getState();
    const updated: TaskRecord = {
      ...taskRecordFixture,
      title: "Updated task",
      status: "active",
    };

    store.getState().upsertTaskRecord(updated);
    const afterUpdate = store.getState();

    expect(afterUpdate.tasks).not.toBe(before.tasks);
    expect(afterUpdate.tasks).toHaveLength(1);
    expect(afterUpdate.snapshot).toBe(before.snapshot);
    expect(selectTaskRecords(afterUpdate)).toEqual([updated]);

    const appended: TaskRecord = {
      ...taskRecordFixture,
      id: "0190d8f0-0000-7000-8000-000000000061",
      key: "CORE-2",
      title: "Second task",
    };
    store.getState().upsertTaskRecord(appended);

    expect(store.getState().tasks).toHaveLength(2);
    expect(selectTaskRecords(store.getState())).toEqual([updated, appended]);
    expect(store.getState().snapshot).toBe(before.snapshot);
  });

  test("upsertDroneRecord replaces an existing drone and appends new drones without touching snapshot", () => {
    const store = createViewStore();
    store.getState().applySnapshot(snapshotFixture, {
      drones: [droneRecordFixture],
    });
    const before = store.getState();
    const updated: DroneRecord = {
      ...droneRecordFixture,
      status: "done",
      report: "Finished",
    };

    store.getState().upsertDroneRecord(updated);
    const afterUpdate = store.getState();

    expect(afterUpdate.drones).not.toBe(before.drones);
    expect(afterUpdate.drones).toHaveLength(1);
    expect(afterUpdate.snapshot).toBe(before.snapshot);
    expect(selectDroneRecords(afterUpdate)).toEqual([updated]);

    const appended: DroneRecord = {
      ...droneRecordFixture,
      id: "0190d8f0-0000-7000-8000-000000000071",
      status: "pending",
      modelRole: "reviewer",
    };
    store.getState().upsertDroneRecord(appended);

    expect(store.getState().drones).toHaveLength(2);
    expect(selectDroneRecords(store.getState())).toEqual([updated, appended]);
    expect(store.getState().snapshot).toBe(before.snapshot);
  });
});

describe("viewStore conversation", () => {
  test("starts with an empty conversation and idle status", () => {
    const store = createViewStore();
    const state = store.getState();

    expect(state.conversationItems).toEqual([]);
    expect(state.conversationStatus).toBe("idle");
    expect(selectConversationItems(state)).toEqual([]);
    expect(selectConversationStatus(state)).toBe("idle");
  });

  test("applyConversationHistory replaces items with a shallow copy", () => {
    const store = createViewStore();
    const first: ConversationItem[] = [
      { kind: "message", id: "msg-1", speaker: "citizen", text: "Hello" },
      { kind: "marker", id: "marker-1", marker: "notice", text: "Note" },
    ];
    const second: ConversationItem[] = [
      { kind: "message", id: "msg-2", speaker: "mind", text: "Hi" },
    ];

    store.getState().applyConversationHistory(first);
    const afterFirst = store.getState();
    expect(afterFirst.conversationItems).toEqual(first);
    expect(afterFirst.conversationItems).not.toBe(first);
    expect(selectConversationItems(afterFirst)).toBe(
      afterFirst.conversationItems,
    );

    store.getState().applyConversationHistory(second);
    const afterSecond = store.getState();
    expect(afterSecond.conversationItems).toEqual(second);
    expect(afterSecond.conversationItems).not.toBe(second);
    expect(afterSecond.conversationStatus).toBe("idle");
  });

  test("applyConversationUpdate applies item, delta, and status updates", () => {
    const store = createViewStore();

    store.getState().applyConversationUpdate({
      kind: "item",
      item: { kind: "message", id: "msg-1", speaker: "mind", text: "Hel" },
    });
    expect(store.getState().conversationItems).toEqual([
      { kind: "message", id: "msg-1", speaker: "mind", text: "Hel" },
    ]);

    store.getState().applyConversationUpdate({
      kind: "delta",
      messageId: "msg-1",
      delta: "lo",
    });
    expect(store.getState().conversationItems).toEqual([
      {
        kind: "message",
        id: "msg-1",
        speaker: "mind",
        text: "Hello",
        streaming: true,
      },
    ]);
    expect(store.getState().conversationStatus).toBe("idle");

    store.getState().applyConversationUpdate({
      kind: "status",
      status: "busy",
    });
    expect(store.getState().conversationStatus).toBe("busy");
    expect(selectConversationStatus(store.getState())).toBe("busy");

    store.getState().applyConversationUpdate({
      kind: "status",
      status: "busy",
    });
    const unchanged = store.getState();
    store.getState().applyConversationUpdate({
      kind: "status",
      status: "busy",
    });
    expect(store.getState()).toBe(unchanged);
  });

  test("applySnapshot and reset clear conversation items and status", () => {
    const store = createViewStore();
    store.getState().applyConversationHistory([
      { kind: "message", id: "msg-1", speaker: "citizen", text: "Hello" },
    ]);
    store.getState().applyConversationUpdate({
      kind: "status",
      status: "compacting",
    });
    expect(store.getState().conversationItems).toHaveLength(1);
    expect(store.getState().conversationStatus).toBe("compacting");

    store.getState().applySnapshot(snapshotFixture);
    expect(store.getState().conversationItems).toEqual([]);
    expect(store.getState().conversationStatus).toBe("idle");

    store.getState().applyConversationHistory([
      { kind: "message", id: "msg-2", speaker: "mind", text: "Again" },
    ]);
    store.getState().applyConversationUpdate({
      kind: "status",
      status: "busy",
    });
    store.getState().reset();
    expect(store.getState().conversationItems).toEqual([]);
    expect(store.getState().conversationStatus).toBe("idle");
  });
});

describe("viewStore settings actions", () => {
  test("applySnapshot uses raw devices from entities when provided", () => {
    const store = createViewStore();
    const rawDevices: readonly unknown[] = [
      { id: "device-1", name: "Laptop", secret: "device-secret" },
    ];

    store.getState().applySnapshot(
      { ...snapshotFixture, devices: [{}] },
      { devices: rawDevices },
    );

    expect(store.getState().devices).toEqual(rawDevices as never);
    expect(store.getState().devices[0]).toBe(rawDevices[0] as never);
  });

  test("applyHubName updates hubName and snapshot without changing seq", () => {
    const store = createViewStore();
    store.getState().applyHubName("Studio");
    expect(store.getState().hubName).toBe("Studio");
    expect(store.getState().snapshot).toBeNull();
    expect(store.getState().seq).toBe(0);

    const unchanged = store.getState();
    unchanged.applyHubName("Studio");
    expect(store.getState()).toBe(unchanged);
  });

  test("applyHubName updates snapshot hubName and settings hubName", () => {
    const store = createViewStore();
    store.getState().applySnapshot({
      ...snapshotFixture,
      seq: 5,
      hubName: "Old",
      settings: { hubName: "Old" },
    });
    const before = store.getState();

    store.getState().applyHubName("New");

    const state = store.getState();
    expect(state.hubName).toBe("New");
    expect(state.snapshot?.hubName).toBe("New");
    expect(state.snapshot?.settings.hubName).toBe("New");
    expect(state.seq).toBe(5);
    expect(state.snapshot?.seq).toBe(5);
    expect(state.cards).toBe(before.cards);
  });

  test("applyProjectSettings merges the patch into state and snapshot raw projects", () => {
    const store = createViewStore();
    const rawProjects = [
      {
        id: "proj-1",
        key: "CORE",
        name: "Old",
        autonomy: "open-pr",
        defaultRepoName: "core-repo",
        extra: "keep",
      },
      { id: "proj-2", key: "OTHER", name: "Other", autonomy: "ask" },
    ];
    store.getState().applySnapshot({
      ...snapshotFixture,
      seq: 4,
      projects: rawProjects as never,
    });

    store.getState().applyProjectSettings("proj-1", {
      name: "Updated",
      autonomy: "ask",
    });

    const state = store.getState();
    expect(state.seq).toBe(4);
    expect(state.projects[0]).toEqual({
      id: "proj-1",
      key: "CORE",
      name: "Updated",
      autonomy: "ask",
      defaultRepoName: "core-repo",
      extra: "keep",
    });
    expect(state.projects[1]).toBe(rawProjects[1] as never);
    expect(state.snapshot?.projects[0]).toEqual({
      id: "proj-1",
      key: "CORE",
      name: "Updated",
      autonomy: "ask",
      defaultRepoName: "core-repo",
      extra: "keep",
    });
    expect(state.snapshot?.seq).toBe(4);

    const unchanged = store.getState();
    unchanged.applyProjectSettings("proj-1", {
      name: "Updated",
      autonomy: "ask",
    });
    expect(store.getState()).toBe(unchanged);

    unchanged.applyProjectSettings("missing", { name: "Ignored" });
    expect(store.getState()).toBe(unchanged);

    unchanged.applyProjectSettings("proj-1", {});
    expect(store.getState()).toBe(unchanged);
  });

  test("applyProjectSettings with a name-only patch preserves autonomy", () => {
    const store = createViewStore();
    store.getState().applySnapshot({
      ...snapshotFixture,
      projects: [
        { id: "proj-1", key: "CORE", name: "Old", autonomy: "open-pr" },
      ] as never,
    });

    store.getState().applyProjectSettings("proj-1", { name: "Renamed" });

    expect(store.getState().projects[0]).toEqual({
      id: "proj-1",
      key: "CORE",
      name: "Renamed",
      autonomy: "open-pr",
    });
    expect(store.getState().snapshot?.projects[0]).toEqual({
      id: "proj-1",
      key: "CORE",
      name: "Renamed",
      autonomy: "open-pr",
    });
  });
});
