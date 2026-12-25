import { describe, expect, test } from "bun:test";

import {
  CardAuthor,
  CardStatus,
  type CardSnapshot,
} from "../contract/generated";
import {
  ACTIVITY_QUIET_EVENT_TYPES,
  ACTIVITY_VISIBLE_EVENT_TYPES,
  type ActivityEventRecord,
  type ActivityVisibleEventType,
} from "./activityWire";
import { formatDate, formatTime } from "../lib/format";
import { formatMessage, getMessage } from "../generated/messages";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import {
  buildActivityFeed,
  mergeActivityEvents,
  parseActivityEvent,
  parseActivityEvents,
  type ActivityLookups,
} from "./activityModel";

function localIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): string {
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

function makeCard(
  overrides: Partial<CardSnapshot> & { id: string },
): CardSnapshot {
  return {
    author: CardAuthor.Host,
    title: `Card ${overrides.id}`,
    status: CardStatus.Open,
    currentRevisionId: `rev-${overrides.id}`,
    actions: [],
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  };
}

function makeTask(
  overrides: Partial<TaskRecord> & { id: string },
): TaskRecord {
  return {
    projectId: "proj-1",
    key: `T-${overrides.id}`,
    title: `Task ${overrides.id}`,
    description: "",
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
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    settledAt: null,
    ...overrides,
  };
}

function makeDrone(
  overrides: Partial<DroneRecord> & { id: string },
): DroneRecord {
  return {
    taskId: "task-1",
    status: "running",
    modelRole: "builder",
    report: null,
    evidence: null,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  };
}

function makeRawEvent(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    seq: 1,
    type: "task_created",
    actor: { kind: "host" },
    createdAt: "2026-12-20T12:00:00.000Z",
    refs: {
      projectId: "proj-1",
      taskId: "task-1",
      droneId: null,
      cardId: null,
      sessionId: null,
    },
    payload: {},
    ...overrides,
  };
}

function parseOk(input: unknown): ActivityEventRecord {
  const outcome = parseActivityEvent(input);
  if (outcome.kind !== "ok") {
    throw new Error(`expected ok, got ${outcome.reason}`);
  }
  return outcome.event;
}

function parseAllOk(input: unknown): ActivityEventRecord[] {
  const outcome = parseActivityEvents(input);
  if (outcome.kind !== "ok") {
    throw new Error(`expected ok, got ${outcome.reason}`);
  }
  return outcome.events;
}

function makeLookups(overrides: Partial<ActivityLookups> = {}): ActivityLookups {
  return {
    cards: [makeCard({ id: "card-1", title: "Renew TLS certificate", projectId: "proj-1" })],
    tasks: [
      makeTask({
        id: "task-1",
        projectId: "proj-1",
        key: "APP-1",
        title: "Fix login",
      }),
    ],
    drones: [makeDrone({ id: "drone-1", taskId: "task-1" })],
    ...overrides,
  };
}

describe("parseActivityEvent", () => {
  test("parses a visible camelCase event envelope", () => {
    const event = parseOk(
      makeRawEvent({
        seq: 7,
        type: "task_status_changed",
        actor: { kind: "mind" },
        createdAt: "2026-12-20T12:34:56.000Z",
        refs: {
          projectId: "proj-1",
          taskId: "task-1",
          droneId: "drone-1",
          cardId: "card-1",
          sessionId: "session-1",
        },
        payload: {
          taskId: "task-2",
          title: "Payload title",
          taskKey: "APP-2",
          fromStatus: "open",
          toStatus: "active",
          status: "active",
          outcome: "done",
          summary: "Did the work",
          droneId: "drone-2",
          droneTaskId: "task-3",
          cutoffKind: "idle",
          cutoffStatus: "open",
          extraIgnored: "ignored",
        },
      }),
    );

    expect(event).toEqual({
      seq: 7,
      type: "task_status_changed",
      createdAt: "2026-12-20T12:34:56.000Z",
      actorKind: "mind",
      refs: {
        projectId: "proj-1",
        taskId: "task-1",
        droneId: "drone-1",
        cardId: "card-1",
        sessionId: "session-1",
      },
      payload: {
        projectId: null,
        cardId: null,
        cardTitle: null,
        cardStatus: null,
        taskId: "task-2",
        taskKey: "APP-2",
        taskTitle: "Payload title",
        fromStatus: "open",
        toStatus: "active",
        status: "active",
        outcome: "done",
        summary: "Did the work",
        droneId: "drone-2",
        droneTaskId: "task-3",
        cutoffKind: "idle",
        cutoffStatus: "open",
      },
      visible: true,
    });
  });

  test("parses snake_case aliases and key alias", () => {
    const event = parseOk(
      makeRawEvent({
        seq: 3,
        type: "drone_dispatched",
        createdAt: "2026-12-20T12:00:00.000Z",
        refs: {
          project_id: "proj-a",
          task_id: "task-a",
          drone_id: "drone-a",
          card_id: "card-a",
          session_id: "session-a",
        },
        payload: {
          project_id: "proj-b",
          card_id: "card-b",
          task_id: "task-b",
          key: "KEY-1",
          title: "Snake title",
          from_status: "open",
          to_status: "active",
          task_title: "Explicit task title",
          card_title: "Explicit card title",
          drone_id: "drone-b",
          drone_task_id: "task-c",
          cutoff_kind: "budget",
          cutoff_status: "resolved",
          status: "done",
        },
      }),
    );

    expect(event.refs).toEqual({
      projectId: "proj-a",
      taskId: "task-a",
      droneId: "drone-a",
      cardId: "card-a",
      sessionId: "session-a",
    });
    expect(event.payload).toEqual({
      projectId: "proj-b",
      cardId: "card-b",
      cardTitle: "Explicit card title",
      cardStatus: null,
      taskId: "task-b",
      taskKey: "KEY-1",
      taskTitle: "Explicit task title",
      fromStatus: "open",
      toStatus: "active",
      status: "done",
      outcome: null,
      summary: null,
      droneId: "drone-b",
      droneTaskId: "task-c",
      cutoffKind: "budget",
      cutoffStatus: "resolved",
    });
  });

  test("maps card payload title and status to card fields", () => {
    const event = parseOk(
      makeRawEvent({
        type: "card_created",
        refs: { project_id: "proj-1" },
        payload: {
          card_id: "card-9",
          title: "Approve deploy",
          status: "open",
        },
      }),
    );

    expect(event.payload.cardId).toBe("card-9");
    expect(event.payload.cardTitle).toBe("Approve deploy");
    expect(event.payload.cardStatus).toBe("open");
    expect(event.payload.status).toBeNull();
    expect(event.payload.taskTitle).toBeNull();
    expect(event.visible).toBe(true);
  });

  test("maps droneTaskId to task id when drone task id is absent", () => {
    const event = parseOk(
      makeRawEvent({
        type: "drone_reported",
        payload: { task_id: "task-42" },
      }),
    );
    expect(event.payload.taskId).toBe("task-42");
    expect(event.payload.droneTaskId).toBe("task-42");
  });

  test("maps actor kinds host, mind, drone and falls back to other", () => {
    expect(parseOk(makeRawEvent({ actor: { kind: "host" } })).actorKind).toBe("host");
    expect(parseOk(makeRawEvent({ actor: { kind: "mind" } })).actorKind).toBe("mind");
    expect(parseOk(makeRawEvent({ actor: { kind: "drone" } })).actorKind).toBe("drone");
    expect(parseOk(makeRawEvent({ actor: { kind: "citizen" } })).actorKind).toBe("other");
    expect(parseOk(makeRawEvent({ actor: {} })).actorKind).toBe("other");
    expect(parseOk(makeRawEvent({ actor: "host" })).actorKind).toBe("other");
  });

  test("accepts missing refs and payload as empty", () => {
    const event = parseOk({
      seq: 0,
      type: "task_created",
      createdAt: "2026-12-20T00:00:00.000Z",
    });
    expect(event.refs).toEqual({
      projectId: null,
      taskId: null,
      droneId: null,
      cardId: null,
      sessionId: null,
    });
    expect(event.payload.taskId).toBeNull();
    expect(event.visible).toBe(true);
  });

  test("marks all quiet event types as known but not visible", () => {
    for (const type of ACTIVITY_QUIET_EVENT_TYPES) {
      const event = parseOk(makeRawEvent({ type }));
      expect(event.type).toBe(type);
      expect(event.visible).toBe(false);
    }
  });

  test("marks all visible event types as visible", () => {
    for (const type of ACTIVITY_VISIBLE_EVENT_TYPES) {
      const event = parseOk(makeRawEvent({ type }));
      expect(event.type).toBe(type);
      expect(event.visible).toBe(true);
    }
  });

  test("returns resync outcomes for malformed envelopes, seq, type and createdAt", () => {
    expect(parseActivityEvent(null)).toEqual({
      kind: "resync",
      reason: "malformed_event_envelope",
    });
    expect(parseActivityEvent("not an object")).toEqual({
      kind: "resync",
      reason: "malformed_event_envelope",
    });
    expect(parseActivityEvent([])).toEqual({
      kind: "resync",
      reason: "malformed_event_envelope",
    });

    for (const seq of [undefined, null, "1", -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(parseActivityEvent(makeRawEvent({ seq }))).toEqual({
        kind: "resync",
        reason: "missing_or_invalid_seq",
      });
    }

    expect(parseActivityEvent(makeRawEvent({ type: undefined }))).toEqual({
      kind: "resync",
      reason: "missing_or_invalid_event_type",
    });
    expect(parseActivityEvent(makeRawEvent({ type: "" }))).toEqual({
      kind: "resync",
      reason: "missing_or_invalid_event_type",
    });
    expect(parseActivityEvent(makeRawEvent({ type: 12 }))).toEqual({
      kind: "resync",
      reason: "missing_or_invalid_event_type",
    });
    expect(parseActivityEvent(makeRawEvent({ type: "mystery_event" }))).toEqual({
      kind: "resync",
      reason: "unknown_event_type:mystery_event",
    });

    expect(parseActivityEvent(makeRawEvent({ createdAt: undefined }))).toEqual({
      kind: "resync",
      reason: "missing_or_invalid_created_at",
    });
    expect(parseActivityEvent(makeRawEvent({ createdAt: "not-a-date" }))).toEqual({
      kind: "resync",
      reason: "missing_or_invalid_created_at",
    });
    expect(parseActivityEvent(makeRawEvent({ createdAt: "" }))).toEqual({
      kind: "resync",
      reason: "missing_or_invalid_created_at",
    });
  });

  test("returns resync outcomes for malformed refs or payload containers", () => {
    expect(parseActivityEvent(makeRawEvent({ refs: "bad" }))).toEqual({
      kind: "resync",
      reason: "malformed_event_refs",
    });
    expect(parseActivityEvent(makeRawEvent({ payload: "bad" }))).toEqual({
      kind: "resync",
      reason: "malformed_event_payload",
    });
  });
});

describe("parseActivityEvents", () => {
  test("parses arrays and event wrappers sorted by ascending seq", () => {
    const raw = [
      makeRawEvent({ seq: 3 }),
      makeRawEvent({ seq: 1 }),
      makeRawEvent({ seq: 2 }),
    ];

    const fromArray = parseAllOk(raw);
    expect(fromArray.map((event) => event.seq)).toEqual([1, 2, 3]);

    const fromWrapper = parseAllOk({ events: raw, extra: true });
    expect(fromWrapper.map((event) => event.seq)).toEqual([1, 2, 3]);
  });

  test("keeps equal seqs in stable input order", () => {
    const first = parseOk(makeRawEvent({ seq: 1, type: "task_created" }));
    const second = parseOk(makeRawEvent({ seq: 1, type: "task_settled" }));
    const events = parseAllOk([second, first]);
    expect(events.map((event) => event.type)).toEqual([
      "task_settled",
      "task_created",
    ]);
  });

  test("returns resync when any item is malformed or unknown", () => {
    expect(
      parseActivityEvents([
        makeRawEvent({ seq: 1 }),
        makeRawEvent({ seq: 2, type: "unknown_type" }),
      ]),
    ).toEqual({
      kind: "resync",
      reason: "unknown_event_type:unknown_type",
    });
    expect(parseActivityEvents([makeRawEvent({ seq: -2 })])).toEqual({
      kind: "resync",
      reason: "missing_or_invalid_seq",
    });
  });

  test("accepts an empty list and rejects malformed containers", () => {
    expect(parseActivityEvents([])).toEqual({ kind: "ok", events: [] });
    expect(parseActivityEvents({ events: [] })).toEqual({
      kind: "ok",
      events: [],
    });
    expect(parseActivityEvents(null)).toEqual({
      kind: "resync",
      reason: "malformed_events_envelope",
    });
    expect(parseActivityEvents({ events: "nope" })).toEqual({
      kind: "resync",
      reason: "malformed_events_envelope",
    });
  });
});

describe("mergeActivityEvents", () => {
  test("dedupes by seq with incoming replacing existing and sorts ascending", () => {
    const existing = [
      parseOk(makeRawEvent({ seq: 2, type: "task_created" })),
      parseOk(makeRawEvent({ seq: 1, type: "task_created" })),
    ];
    const incoming = [
      parseOk(makeRawEvent({ seq: 2, type: "task_settled" })),
      parseOk(makeRawEvent({ seq: 4, type: "drone_reported" })),
      parseOk(makeRawEvent({ seq: 3, type: "task_status_changed" })),
    ];
    const existingSnapshot = [...existing];
    const incomingSnapshot = [...incoming];

    const merged = mergeActivityEvents(existing, incoming);

    expect(merged.map((event) => event.seq)).toEqual([1, 2, 3, 4]);
    expect(merged[1]?.type).toBe("task_settled");
    expect(existing).toEqual(existingSnapshot);
    expect(incoming).toEqual(incomingSnapshot);
  });
});

describe("buildActivityFeed", () => {
  test("excludes every quiet event type and keeps visible events", () => {
    const quietRaw = ACTIVITY_QUIET_EVENT_TYPES.map((type, index) =>
      makeRawEvent({
        seq: index + 1,
        type,
        createdAt: localIso(2026, 12, 20, 10, index),
      }),
    );
    const visibleRaw = ACTIVITY_VISIBLE_EVENT_TYPES.map((type, index) =>
      makeRawEvent({
        seq: 100 + index,
        type,
        createdAt: localIso(2026, 12, 20, 11, index),
        refs: type.startsWith("card_")
          ? { projectId: "proj-1", cardId: "card-1" }
          : { projectId: "proj-1", taskId: "task-1" },
      }),
    );

    const result = buildActivityFeed(
      parseAllOk([...quietRaw, ...visibleRaw]),
      makeLookups(),
      { now: new Date(2026, 11, 20, 15, 0, 0) },
    );

    expect(result.itemCount).toBe(ACTIVITY_VISIBLE_EVENT_TYPES.length);
    const types = result.days.flatMap((day) => day.items.map((item) => item.type));
    for (const quietType of ACTIVITY_QUIET_EVENT_TYPES) {
      expect(types).not.toContain(quietType);
    }
    for (const visibleType of ACTIVITY_VISIBLE_EVENT_TYPES) {
      expect(types).toContain(visibleType);
    }
  });

  test("orders newest first by createdAt then seq and groups days", () => {
    const raw = [
      makeRawEvent({
        seq: 1,
        type: "task_created",
        createdAt: localIso(2026, 12, 17, 9, 0),
        refs: { projectId: "proj-1", taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 2,
        type: "task_created",
        createdAt: localIso(2026, 12, 19, 22, 0),
        refs: { projectId: "proj-1", taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 3,
        type: "task_created",
        createdAt: localIso(2026, 12, 20, 9, 0),
        refs: { projectId: "proj-1", taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 4,
        type: "task_created",
        createdAt: localIso(2026, 12, 20, 9, 0),
        refs: { projectId: "proj-1", taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 5,
        type: "task_created",
        createdAt: localIso(2026, 12, 20, 11, 0),
        refs: { projectId: "proj-1", taskId: "task-1" },
      }),
    ];
    const events = parseAllOk(raw);
    const now = new Date(2026, 11, 20, 15, 0, 0);
    const result = buildActivityFeed(events, makeLookups(), {
      now,
      locale: "en",
    });

    expect(result.itemCount).toBe(5);
    expect(result.days.map((day) => day.dayKey)).toEqual([
      "2026-12-20",
      "2026-12-19",
      "2026-12-17",
    ]);
    expect(result.days[0]?.label).toBe(getMessage("activity.day.today"));
    expect(result.days[1]?.label).toBe(getMessage("activity.day.yesterday"));
    expect(result.days[2]?.label).toBe(
      formatDate(localIso(2026, 12, 17, 9, 0), "en"),
    );

    const todayItems = result.days[0]?.items ?? [];
    expect(todayItems.map((item) => item.seq)).toEqual([5, 4, 3]);
    expect(todayItems[0]?.id).toBe("activity-seq-5");
    expect(todayItems[1]?.timeLabel).toBe(
      formatTime(localIso(2026, 12, 20, 9, 0), "en"),
    );
  });

  test("filters by trimmed project focus and treats empty focus as all", () => {
    const events = parseAllOk([
      makeRawEvent({
        seq: 1,
        type: "task_created",
        refs: { projectId: "proj-1", taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 2,
        type: "task_created",
        refs: { projectId: "proj-2", taskId: "task-2" },
      }),
      makeRawEvent({
        seq: 3,
        type: "task_created",
        refs: { taskId: "task-3" },
      }),
    ]);
    const lookups = makeLookups({
      tasks: [
        makeTask({ id: "task-1", projectId: "proj-1" }),
        makeTask({ id: "task-2", projectId: "proj-2" }),
        makeTask({ id: "task-3", projectId: "proj-3" }),
      ],
    });

    const focused = buildActivityFeed(events, lookups, {
      projectFocus: "  proj-2  ",
    });
    expect(focused.itemCount).toBe(1);
    expect(focused.days[0]?.items[0]?.seq).toBe(2);
    expect(focused.days[0]?.items[0]?.projectId).toBe("proj-2");

    const snakeTaskLookup = buildActivityFeed(events, lookups, {
      projectFocus: "proj-3",
    });
    expect(snakeTaskLookup.itemCount).toBe(1);
    expect(snakeTaskLookup.days[0]?.items[0]?.seq).toBe(3);

    for (const projectFocus of [null, undefined, "", "   "]) {
      const all = buildActivityFeed(events, lookups, { projectFocus });
      expect(all.itemCount).toBe(3);
    }
  });

  test("resolves project id from refs, payload, task, card and drone lookups", () => {
    const lookups = makeLookups({
      cards: [
        makeCard({ id: "card-1", projectId: "proj-card" }),
        makeCard({ id: "card-2", projectId: "proj-card" }),
      ],
      tasks: [
        makeTask({ id: "task-1", projectId: "proj-task" }),
        makeTask({ id: "task-2", projectId: "proj-drone-task" }),
      ],
      drones: [
        makeDrone({ id: "drone-1", taskId: "task-2" }),
      ],
    });
    const events = parseAllOk([
      makeRawEvent({
        seq: 1,
        type: "task_created",
        refs: { projectId: "proj-refs", taskId: "task-1" },
        payload: { projectId: "proj-payload" },
      }),
      makeRawEvent({
        seq: 2,
        type: "task_created",
        refs: { taskId: "task-1" },
        payload: { projectId: "proj-payload" },
      }),
      makeRawEvent({
        seq: 3,
        type: "task_created",
        refs: { taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 4,
        type: "card_created",
        refs: { cardId: "card-1" },
      }),
      makeRawEvent({
        seq: 5,
        type: "drone_reported",
        refs: { droneId: "drone-1" },
      }),
    ]);

    const result = buildActivityFeed(events, lookups);
    const bySeq = new Map(
      result.days.flatMap((day) => day.items).map((item) => [item.seq, item]),
    );

    expect(bySeq.get(1)?.projectId).toBe("proj-refs");
    expect(bySeq.get(2)?.projectId).toBe("proj-payload");
    expect(bySeq.get(3)?.projectId).toBe("proj-task");
    expect(bySeq.get(4)?.projectId).toBe("proj-card");
    expect(bySeq.get(5)?.projectId).toBe("proj-drone-task");
  });

  test("resolves card, task, drone and turn cutoff targets", () => {
    const lookups = makeLookups({
      cards: [makeCard({ id: "card-refs" }), makeCard({ id: "card-payload" })],
      tasks: [makeTask({ id: "task-1" }), makeTask({ id: "task-2" })],
      drones: [makeDrone({ id: "drone-1", taskId: "task-drone" })],
    });
    const events = parseAllOk([
      makeRawEvent({
        seq: 1,
        type: "card_created",
        refs: { cardId: "card-refs" },
        payload: { cardId: "card-payload" },
      }),
      makeRawEvent({
        seq: 2,
        type: "card_answered",
        refs: { cardId: "card-refs" },
      }),
      makeRawEvent({
        seq: 3,
        type: "task_created",
        refs: { taskId: "task-refs" },
        payload: { taskId: "task-payload" },
      }),
      makeRawEvent({
        seq: 4,
        type: "task_created",
        refs: {},
        payload: { taskId: "task-payload" },
      }),
      makeRawEvent({
        seq: 5,
        type: "drone_dispatched",
        refs: { droneId: "drone-1" },
      }),
      makeRawEvent({
        seq: 6,
        type: "drone_reported",
        refs: { droneId: "drone-1", taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 7,
        type: "turn_cutoff_opened",
        refs: { taskId: "task-1", cardId: "card-refs" },
      }),
      makeRawEvent({
        seq: 8,
        type: "turn_cutoff_resolved",
        refs: { taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 9,
        type: "turn_cutoff_dismissed",
        refs: {},
      }),
      makeRawEvent({
        seq: 10,
        type: "card_withdrawn",
        refs: {},
      }),
      makeRawEvent({
        seq: 11,
        type: "task_created",
        refs: {},
      }),
    ]);

    const result = buildActivityFeed(events, lookups);
    const bySeq = new Map(
      result.days.flatMap((day) => day.items).map((item) => [item.seq, item]),
    );

    expect(bySeq.get(1)?.target).toEqual({
      kind: "card",
      cardId: "card-payload",
    });
    expect(bySeq.get(2)?.target).toEqual({
      kind: "card",
      cardId: "card-refs",
    });
    expect(bySeq.get(3)?.target).toEqual({
      kind: "task",
      taskId: "task-refs",
    });
    expect(bySeq.get(4)?.target).toEqual({
      kind: "task",
      taskId: "task-payload",
    });
    expect(bySeq.get(5)?.target).toEqual({
      kind: "task",
      taskId: "task-drone",
    });
    expect(bySeq.get(6)?.target).toEqual({
      kind: "task",
      taskId: "task-1",
    });
    expect(bySeq.get(7)?.target).toEqual({
      kind: "card",
      cardId: "card-refs",
    });
    expect(bySeq.get(8)?.target).toEqual({
      kind: "task",
      taskId: "task-1",
    });
    expect(bySeq.get(9)?.target).toBeNull();
    expect(bySeq.get(10)?.target).toBeNull();
    expect(bySeq.get(11)?.target).toBeNull();
  });

  test("formats plain-language text for every visible event kind", () => {
    const lookups = makeLookups();
    const card = "Renew TLS certificate";
    const task = "APP-1 Fix login";
    const expectations: Array<{
      type: ActivityVisibleEventType;
      payload?: Record<string, unknown>;
      text: string;
    }> = [
      {
        type: "card_created",
        text: formatMessage("activity.kind.cardCreated", { card }),
      },
      {
        type: "card_answered",
        text: formatMessage("activity.kind.cardAnswered", { card }),
      },
      {
        type: "card_withdrawn",
        text: formatMessage("activity.kind.cardWithdrawn", { card }),
      },
      {
        type: "task_created",
        text: formatMessage("activity.kind.taskCreated", { task }),
      },
      {
        type: "task_status_changed",
        payload: { toStatus: "active" },
        text: formatMessage("activity.kind.taskStatusChanged", {
          task,
          status: getMessage("tasks.status.active"),
        }),
      },
      {
        type: "task_settled",
        payload: { outcome: "done" },
        text: formatMessage("activity.kind.taskSettled", {
          task,
          outcome: getMessage("tasks.status.done"),
        }),
      },
      {
        type: "drone_dispatched",
        text: formatMessage("activity.kind.droneDispatched", { task }),
      },
      {
        type: "drone_reported",
        text: formatMessage("activity.kind.droneReported", { task }),
      },
      {
        type: "drone_interrupted",
        text: formatMessage("activity.kind.droneInterrupted", { task }),
      },
      {
        type: "drone_finished",
        text: formatMessage("activity.kind.droneFinished", { task }),
      },
      {
        type: "drone_failed",
        text: formatMessage("activity.kind.droneFailed", { task }),
      },
      {
        type: "drone_cancelled",
        text: formatMessage("activity.kind.droneCancelled", { task }),
      },
      {
        type: "turn_cutoff_opened",
        text: formatMessage("activity.kind.turnCutoffOpened", { target: card }),
      },
      {
        type: "turn_cutoff_resolved",
        text: formatMessage("activity.kind.turnCutoffResolved", { target: task }),
      },
      {
        type: "turn_cutoff_dismissed",
        text: formatMessage("activity.kind.turnCutoffDismissed", {
          target: getMessage("activity.fallback.activity"),
        }),
      },
    ];

    const events = parseAllOk(
      expectations.map((expectation, index) =>
        makeRawEvent({
          seq: index + 1,
          type: expectation.type,
          refs:
            expectation.type.startsWith("card_") ||
            expectation.type === "turn_cutoff_opened"
              ? { cardId: "card-1" }
              : expectation.type === "turn_cutoff_dismissed"
                ? {}
                : { taskId: "task-1" },
          payload: expectation.payload ?? {},
        }),
      ),
    );

    const result = buildActivityFeed(events, lookups, {
      now: new Date(2026, 11, 20, 15, 0, 0),
    });
    const bySeq = new Map(
      result.days.flatMap((day) => day.items).map((item) => [item.seq, item]),
    );

    expectations.forEach((expectation, index) => {
      expect(bySeq.get(index + 1)?.text).toBe(expectation.text);
    });
  });

  test("formats fallback labels, raw statuses/outcomes, and cutoff targets", () => {
    const events = parseAllOk([
      makeRawEvent({
        seq: 1,
        type: "card_created",
        refs: { cardId: "missing-card" },
        payload: { cardTitle: "Payload card title" },
      }),
      makeRawEvent({
        seq: 2,
        type: "card_created",
        refs: { cardId: "missing-card-2" },
      }),
      makeRawEvent({
        seq: 3,
        type: "task_created",
        refs: { taskId: "missing-task" },
        payload: { taskKey: "KEY-9", taskTitle: "Payload task" },
      }),
      makeRawEvent({
        seq: 4,
        type: "task_created",
        refs: { taskId: "missing-task-2" },
        payload: { taskKey: "KEY-10" },
      }),
      makeRawEvent({
        seq: 5,
        type: "task_created",
        refs: { taskId: "missing-task-3" },
      }),
      makeRawEvent({
        seq: 6,
        type: "task_status_changed",
        refs: { taskId: "task-1" },
        payload: { toStatus: "waiting" },
      }),
      makeRawEvent({
        seq: 7,
        type: "task_settled",
        refs: { taskId: "task-1" },
        payload: { outcome: "dropped" },
      }),
      makeRawEvent({
        seq: 8,
        type: "task_settled",
        refs: { taskId: "task-1" },
        payload: { outcome: "cancelled" },
      }),
      makeRawEvent({
        seq: 9,
        type: "task_settled",
        refs: { taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 10,
        type: "turn_cutoff_dismissed",
        refs: {},
      }),
      makeRawEvent({
        seq: 11,
        type: "drone_reported",
        refs: { taskId: "missing-task-3" },
      }),
    ]);

    const lookups = makeLookups({
      tasks: [
        makeTask({ id: "task-1", key: "APP-1", title: "Fix login" }),
      ],
    });
    const result = buildActivityFeed(events, lookups);
    const bySeq = new Map(
      result.days.flatMap((day) => day.items).map((item) => [item.seq, item]),
    );

    expect(bySeq.get(1)?.text).toContain("Payload card title");
    expect(bySeq.get(2)?.text).toContain(getMessage("activity.fallback.card"));
    expect(bySeq.get(3)?.text).toContain("KEY-9 Payload task");
    expect(bySeq.get(4)?.text).toContain("KEY-10");
    expect(bySeq.get(5)?.text).toContain(getMessage("activity.fallback.task"));
    expect(bySeq.get(6)?.text).toContain("waiting");
    expect(bySeq.get(7)?.text).toContain(getMessage("tasks.status.dropped"));
    expect(bySeq.get(8)?.text).toContain("cancelled");
    expect(bySeq.get(9)?.text).toContain(getMessage("activity.fallback.activity"));
    expect(bySeq.get(10)?.text).toContain(
      getMessage("activity.fallback.activity"),
    );
    expect(bySeq.get(11)?.text).toContain(getMessage("activity.fallback.task"));
  });

  test("resolves task labels from snapshot key-only and title-only", () => {
    const events = parseAllOk([
      makeRawEvent({ seq: 1, type: "task_created", refs: { taskId: "task-key" } }),
      makeRawEvent({ seq: 2, type: "task_created", refs: { taskId: "task-title" } }),
    ]);
    const result = buildActivityFeed(
      events,
      {
        cards: [],
        tasks: [
          makeTask({ id: "task-key", key: "ONLY-KEY", title: "" }),
          makeTask({ id: "task-title", key: "", title: "Only title" }),
        ],
        drones: [],
      },
    );
    const bySeq = new Map(
      result.days.flatMap((day) => day.items).map((item) => [item.seq, item]),
    );
    expect(bySeq.get(1)?.text).toContain("ONLY-KEY");
    expect(bySeq.get(2)?.text).toContain("Only title");
  });

  test("returns empty days and zero count when nothing is visible", () => {
    const quiet = parseAllOk([
      makeRawEvent({ seq: 1, type: "card_read" }),
    ]);
    expect(buildActivityFeed(quiet, makeLookups())).toEqual({
      days: [],
      itemCount: 0,
    });
    expect(buildActivityFeed([], makeLookups())).toEqual({
      days: [],
      itemCount: 0,
    });
  });

  test("skips records whose visible flag contradicts the visible type set", () => {
    const record: ActivityEventRecord = {
      ...parseOk(makeRawEvent({ seq: 1, type: "task_created" })),
      visible: false,
    };
    expect(buildActivityFeed([record], makeLookups()).itemCount).toBe(0);

    const quietForcedVisible: ActivityEventRecord = {
      ...parseOk(makeRawEvent({ seq: 2, type: "task_updated" })),
      visible: true,
    };
    expect(buildActivityFeed([quietForcedVisible], makeLookups()).itemCount).toBe(0);
  });

  test("derives category, actor, timestamp, project and target labels", () => {
    const lookups = makeLookups({
      projects: [{ id: "proj-1", name: "Alpha" }],
      tasks: [
        makeTask({
          id: "task-1",
          projectId: "proj-1",
          key: "APP-1",
          title: "Fix login",
        }),
      ],
      cards: [
        makeCard({
          id: "card-1",
          title: "Renew TLS certificate",
          projectId: "proj-1",
        }),
      ],
      drones: [makeDrone({ id: "drone-1", taskId: "task-1" })],
    });
    const createdAt = localIso(2026, 12, 20, 9, 30);
    const events = parseAllOk([
      makeRawEvent({
        seq: 1,
        type: "task_created",
        actor: { kind: "host" },
        createdAt,
        refs: { projectId: "proj-1", taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 2,
        type: "card_created",
        actor: { kind: "mind" },
        createdAt,
        refs: { projectId: "proj-1", cardId: "card-1" },
      }),
      makeRawEvent({
        seq: 3,
        type: "drone_reported",
        actor: { kind: "drone" },
        createdAt,
        refs: { projectId: "proj-1", droneId: "drone-1" },
      }),
      makeRawEvent({
        seq: 4,
        type: "turn_cutoff_dismissed",
        actor: { kind: "other" },
        createdAt,
        refs: {},
      }),
      makeRawEvent({
        seq: 5,
        type: "task_created",
        createdAt,
        refs: { projectId: "proj-missing", taskId: "task-1" },
      }),
      makeRawEvent({
        seq: 6,
        type: "card_withdrawn",
        createdAt,
        refs: {},
      }),
    ]);

    const result = buildActivityFeed(events, lookups, {
      locale: "en",
      now: new Date(2026, 11, 20, 15, 0, 0),
    });
    const bySeq = new Map(
      result.days.flatMap((day) => day.items).map((item) => [item.seq, item]),
    );

    expect(bySeq.get(1)?.category).toBe("task");
    expect(bySeq.get(1)?.actorKind).toBe("host");
    expect(bySeq.get(1)?.exactTimestamp).toBe(
      `${formatDate(createdAt, "en")} ${formatTime(createdAt, "en")}`,
    );
    expect(bySeq.get(1)?.projectLabel).toBe("Alpha");
    expect(bySeq.get(1)?.targetLabel).toBe("APP-1 Fix login");

    expect(bySeq.get(2)?.category).toBe("card");
    expect(bySeq.get(2)?.actorKind).toBe("mind");
    expect(bySeq.get(2)?.targetLabel).toBe("Renew TLS certificate");

    expect(bySeq.get(3)?.category).toBe("drone");
    expect(bySeq.get(3)?.actorKind).toBe("drone");
    expect(bySeq.get(3)?.targetLabel).toBe("APP-1 Fix login");

    expect(bySeq.get(4)?.category).toBe("turn");
    expect(bySeq.get(4)?.actorKind).toBe("other");
    expect(bySeq.get(4)?.projectLabel).toBeNull();
    expect(bySeq.get(4)?.targetLabel).toBeNull();

    expect(bySeq.get(5)?.projectLabel).toBe(
      getMessage("activity.modal.unknownProject"),
    );

    expect(bySeq.get(6)?.category).toBe("card");
    expect(bySeq.get(6)?.projectLabel).toBeNull();
    expect(bySeq.get(6)?.targetLabel).toBeNull();
  });
});
