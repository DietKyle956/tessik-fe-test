import { describe, expect, test } from "bun:test";

import { parseActivityEvent } from "../activity/activityModel";
import type { ActivityEventRecord } from "../activity/activityWire";
import {
  CardAuthor,
  CardStatus,
  type CardSnapshot,
} from "../contract/generated";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import { resolveNavigationTarget } from "./navigationTarget";
import {
  applyCardNavigationToViewState,
  applyTaskNavigationToViewState,
  clearModalSelections,
  createShellViewState,
  DEFAULT_ACTIVITY_VIEW_STATE,
  DEFAULT_CARDS_VIEW_STATE,
  DEFAULT_CONVERSATION_VIEW_STATE,
  DEFAULT_SETTINGS_VIEW_STATE,
  DEFAULT_SHELL_VIEW_STATE,
  DEFAULT_TASKS_VIEW_STATE,
  patchActivityViewState,
  patchCardsViewState,
  patchConversationViewState,
  patchSettingsViewState,
  patchTasksViewState,
  reconcileActivityViewState,
  reconcileCardsViewState,
  reconcileShellViewState,
  reconcileTasksViewState,
  type ActivityViewState,
  type CardsViewState,
  type TasksViewState,
} from "./viewState";

function makeCard(
  overrides: Partial<CardSnapshot> & { id: string },
): CardSnapshot {
  return {
    author: CardAuthor.Host,
    title: `Card ${overrides.id}`,
    status: CardStatus.Open,
    currentRevisionId: `rev-${overrides.id}`,
    actions: [],
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    ...overrides,
  };
}

function makeTask(
  overrides: Partial<TaskRecord> & { id: string },
): TaskRecord {
  return {
    projectId: "proj-1",
    key: overrides.id.toUpperCase(),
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
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    settledAt: null,
    ...overrides,
  };
}

function makeDrone(
  overrides: Partial<DroneRecord> & { id: string },
): DroneRecord {
  return {
    taskId: "t1",
    status: "done",
    modelRole: "worker",
    report: null,
    evidence: null,
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    ...overrides,
  };
}

function makeActivityEvent(input: {
  seq: number;
  type?: string;
  projectId?: string | null;
  taskId?: string | null;
}): ActivityEventRecord {
  const outcome = parseActivityEvent({
    seq: input.seq,
    type: input.type ?? "task_created",
    actor: { kind: "host" },
    createdAt: "2026-12-20T12:00:00.000Z",
    refs: {
      projectId: input.projectId ?? null,
      taskId: input.taskId ?? null,
      droneId: null,
      cardId: null,
      sessionId: null,
    },
    payload: {},
  });
  if (outcome.kind !== "ok") {
    throw new Error(`expected ok, got ${outcome.reason}`);
  }
  return outcome.event;
}

describe("clearModalSelections", () => {
  test("clears only detail-modal selections and preserves non-modal view state", () => {
    const view = {
      cards: {
        historyMode: true,
        openSelectedId: "card-open",
        historySelectedId: "card-history",
        findOpen: true,
        findQuery: "needle",
        findIndex: 2,
      },
      tasks: {
        filter: "active" as const,
        selectedTaskId: "task-1",
        activeTab: "timeline" as const,
      },
      activity: { selectedEventId: "activity-seq-1" },
      conversation: { scrollTop: 240, pinnedToBottom: false },
      settings: { section: "providers" as const },
    };

    const next = clearModalSelections(view);

    expect(next).not.toBe(view);
    expect(next.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(next.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    expect(next.activity).toEqual({ selectedEventId: null });
    expect(next.conversation).toBe(view.conversation);
    expect(next.settings).toBe(view.settings);
    expect(view.cards.openSelectedId).toBe("card-open");
    expect(view.cards.historySelectedId).toBe("card-history");
    expect(view.tasks.selectedTaskId).toBe("task-1");
    expect(view.activity.selectedEventId).toBe("activity-seq-1");
    expect(clearModalSelections(next)).toBe(next);
  });

  test("returns the same reference when no modal selections are open", () => {
    const view = {
      ...createShellViewState({ settingsSection: "devices" }),
      cards: {
        ...DEFAULT_CARDS_VIEW_STATE,
        historyMode: true,
        findOpen: true,
        findQuery: "needle",
        findIndex: 3,
      },
      tasks: {
        ...DEFAULT_TASKS_VIEW_STATE,
        filter: "active" as const,
        activeTab: "timeline" as const,
      },
      conversation: { scrollTop: 120, pinnedToBottom: false },
    };

    const next = clearModalSelections(view);
    expect(next).toBe(view);
    expect(next.cards).toBe(view.cards);
    expect(next.tasks).toBe(view.tasks);
    expect(next.conversation).toBe(view.conversation);
    expect(next.settings).toBe(view.settings);
  });
});

describe("view state defaults", () => {
  test("exports documented default slices", () => {
    expect(DEFAULT_CARDS_VIEW_STATE).toEqual({
      historyMode: false,
      openSelectedId: null,
      historySelectedId: null,
      findOpen: false,
      findQuery: "",
      findIndex: 0,
    });
    expect(DEFAULT_TASKS_VIEW_STATE).toEqual({
      filter: "ready",
      selectedTaskId: null,
      activeTab: "overview",
    });
    expect(DEFAULT_ACTIVITY_VIEW_STATE).toEqual({ selectedEventId: null });
    expect(DEFAULT_CONVERSATION_VIEW_STATE).toEqual({
      scrollTop: 0,
      pinnedToBottom: true,
    });
    expect(DEFAULT_SETTINGS_VIEW_STATE).toEqual({ section: "general" });
    expect(DEFAULT_SHELL_VIEW_STATE).toEqual({
      cards: DEFAULT_CARDS_VIEW_STATE,
      tasks: DEFAULT_TASKS_VIEW_STATE,
      activity: DEFAULT_ACTIVITY_VIEW_STATE,
      conversation: DEFAULT_CONVERSATION_VIEW_STATE,
      settings: DEFAULT_SETTINGS_VIEW_STATE,
    });
  });

  test("createShellViewState returns fresh slice objects", () => {
    const first = createShellViewState();
    const second = createShellViewState();
    expect(first).toEqual(DEFAULT_SHELL_VIEW_STATE);
    expect(first).not.toBe(second);
    expect(first.cards).not.toBe(second.cards);
    expect(first.tasks).not.toBe(second.tasks);
    expect(first.activity).not.toBe(second.activity);
    expect(first.conversation).not.toBe(second.conversation);
    expect(first.settings).not.toBe(second.settings);
    expect(first.cards).not.toBe(DEFAULT_CARDS_VIEW_STATE);
  });

  test("normalizes invalid settings sections to general", () => {
    expect(createShellViewState({ settingsSection: "providers" }).settings.section).toBe(
      "providers",
    );
    expect(
      createShellViewState({ settingsSection: "bogus" as never }).settings.section,
    ).toBe("general");
    expect(createShellViewState({ settingsSection: undefined }).settings.section).toBe(
      "general",
    );
  });
});

describe("patchCardsViewState", () => {
  test("merges values and returns the same reference when unchanged", () => {
    const state = { ...DEFAULT_CARDS_VIEW_STATE };
    expect(patchCardsViewState(state, {})).toBe(state);
    expect(patchCardsViewState(state, { historyMode: false })).toBe(state);

    const next = patchCardsViewState(state, {
      historyMode: true,
      openSelectedId: "  card-1  ",
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(next).toEqual({
      historyMode: true,
      openSelectedId: "card-1",
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(patchCardsViewState(next, next)).toBe(next);
    expect(
      patchCardsViewState(next, {
        historyMode: true,
        openSelectedId: "card-1",
        historySelectedId: null,
        findOpen: true,
        findQuery: "needle",
        findIndex: 2,
      }),
    ).toBe(next);
  });

  test("sanitizes invalid values", () => {
    const state = { ...DEFAULT_CARDS_VIEW_STATE };
    const next = patchCardsViewState(state, {
      openSelectedId: "   ",
      historySelectedId: null,
      findQuery: 42 as never,
      findIndex: -3,
    });
    expect(next.openSelectedId).toBeNull();
    expect(next.historySelectedId).toBeNull();
    expect(next.findQuery).toBe("");
    expect(next.findIndex).toBe(0);

    expect(patchCardsViewState(state, { findIndex: 1.5 }).findIndex).toBe(0);
    expect(patchCardsViewState(state, { findIndex: Number.NaN }).findIndex).toBe(0);
    expect(
      patchCardsViewState(state, { findIndex: Number.POSITIVE_INFINITY }).findIndex,
    ).toBe(0);
    expect(patchCardsViewState(state, { findIndex: 0 }).findIndex).toBe(0);
  });
});

describe("patchTasksViewState", () => {
  test("validates filter and tab and keeps previous on invalid input", () => {
    const state: TasksViewState = {
      filter: "active",
      selectedTaskId: "task-1",
      activeTab: "timeline",
    };
    expect(patchTasksViewState(state, {})).toBe(state);
    expect(
      patchTasksViewState(state, {
        filter: "bogus" as never,
        activeTab: "bogus" as never,
      }),
    ).toBe(state);

    const next = patchTasksViewState(state, {
      filter: "closed",
      activeTab: "cards",
      selectedTaskId: "  task-2  ",
    });
    expect(next).toEqual({
      filter: "closed",
      selectedTaskId: "task-2",
      activeTab: "cards",
    });
    expect(
      patchTasksViewState(state, {
        filter: "closed",
        activeTab: "cards",
        selectedTaskId: "task-2",
      }),
    ).toEqual(next);
    expect(patchTasksViewState(next, { selectedTaskId: "   " }).selectedTaskId).toBeNull();
  });
});

describe("patchActivityViewState", () => {
  test("sanitizes selection with reference stability", () => {
    const state = { ...DEFAULT_ACTIVITY_VIEW_STATE };
    expect(patchActivityViewState(state, {})).toBe(state);
    expect(patchActivityViewState(state, { selectedEventId: null })).toBe(state);
    expect(patchActivityViewState(state, { selectedEventId: "   " })).toBe(state);

    const next = patchActivityViewState(state, {
      selectedEventId: "  activity-seq-1  ",
    });
    expect(next).toEqual({ selectedEventId: "activity-seq-1" });
    expect(
      patchActivityViewState(next, { selectedEventId: "activity-seq-1" }),
    ).toBe(next);

    const cleared = patchActivityViewState(next, { selectedEventId: null });
    expect(cleared).toEqual({ selectedEventId: null });
    expect(cleared).not.toBe(next);
  });
});

describe("patchConversationViewState", () => {
  test("sanitizes scroll and pin state with reference stability", () => {
    const state = { ...DEFAULT_CONVERSATION_VIEW_STATE };
    expect(patchConversationViewState(state, {})).toBe(state);
    expect(patchConversationViewState(state, { scrollTop: 0 })).toBe(state);

    const next = patchConversationViewState(state, {
      scrollTop: 120,
      pinnedToBottom: false,
    });
    expect(next).toEqual({ scrollTop: 120, pinnedToBottom: false });
    expect(patchConversationViewState(next, { scrollTop: 120, pinnedToBottom: false })).toBe(
      next,
    );

    expect(patchConversationViewState(state, { scrollTop: -5 }).scrollTop).toBe(0);
    expect(patchConversationViewState(state, { scrollTop: Number.NaN }).scrollTop).toBe(0);
    expect(
      patchConversationViewState(state, { pinnedToBottom: "no" as never }),
    ).toBe(state);
  });
});

describe("patchSettingsViewState", () => {
  test("validates sections with reference stability", () => {
    const state = { ...DEFAULT_SETTINGS_VIEW_STATE };
    expect(patchSettingsViewState(state, {})).toBe(state);
    expect(patchSettingsViewState(state, { section: "general" })).toBe(state);
    expect(patchSettingsViewState(state, { section: "bogus" as never })).toBe(state);

    const next = patchSettingsViewState(state, { section: "providers" });
    expect(next).toEqual({ section: "providers" });
    expect(patchSettingsViewState(next, { section: "providers" })).toBe(next);
  });
});

describe("reconcileCardsViewState", () => {
  test("keeps null selections null for open cards with reference stability", () => {
    const openA = makeCard({
      id: "open-a",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    const openB = makeCard({
      id: "open-b",
      createdAt: "2026-12-15T00:00:00.000Z",
    });
    const next = reconcileCardsViewState(DEFAULT_CARDS_VIEW_STATE, [
      openA,
      openB,
    ]);
    expect(next.openSelectedId).toBeNull();
    expect(next.historySelectedId).toBeNull();
    expect(next).toBe(DEFAULT_CARDS_VIEW_STATE);
  });

  test("keeps a selected id that is still present in its queue", () => {
    const openA = makeCard({
      id: "open-a",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    const openB = makeCard({
      id: "open-b",
      createdAt: "2026-12-15T00:00:00.000Z",
    });
    const state: CardsViewState = {
      ...DEFAULT_CARDS_VIEW_STATE,
      openSelectedId: "open-b",
      historySelectedId: null,
    };
    const next = reconcileCardsViewState(state, [openA, openB]);
    expect(next.openSelectedId).toBe("open-b");
    expect(next.historySelectedId).toBeNull();
    expect(next).toBe(state);
  });

  test("keeps null selections null in history mode when cards are present", () => {
    const open = makeCard({
      id: "open-a",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    const history = makeCard({
      id: "hist-a",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T00:00:00.000Z",
    });
    const state: CardsViewState = {
      ...DEFAULT_CARDS_VIEW_STATE,
      historyMode: true,
    };

    const next = reconcileCardsViewState(state, [open, history]);

    expect(next.historyMode).toBe(true);
    expect(next.openSelectedId).toBeNull();
    expect(next.historySelectedId).toBeNull();
    expect(next).toBe(state);
  });

  test("preserves a valid history selection when a new open card arrives", () => {
    const history = makeCard({
      id: "hist-a",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T00:00:00.000Z",
    });
    const newlyArrivedOpen = makeCard({
      id: "open-new",
      createdAt: "2026-12-17T00:00:00.000Z",
    });
    const state: CardsViewState = {
      ...DEFAULT_CARDS_VIEW_STATE,
      historyMode: true,
      historySelectedId: "hist-a",
    };

    const next = reconcileCardsViewState(state, [
      newlyArrivedOpen,
      history,
    ]);

    expect(next).toBe(state);
    expect(next.historyMode).toBe(true);
    expect(next.historySelectedId).toBe("hist-a");
    expect(next.openSelectedId).toBeNull();
  });

  test("reconciles a removed selected history card to the first remaining card or null", () => {
    const histNew = makeCard({
      id: "hist-new",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T00:00:00.000Z",
    });
    const histOld = makeCard({
      id: "hist-old",
      status: CardStatus.Answered,
      answeredAt: "2026-12-15T00:00:00.000Z",
    });
    const state: CardsViewState = {
      ...DEFAULT_CARDS_VIEW_STATE,
      historyMode: true,
      historySelectedId: "hist-old",
    };

    const present = reconcileCardsViewState(state, [histNew, histOld]);
    expect(present).toBe(state);
    expect(present.historySelectedId).toBe("hist-old");

    const removed = reconcileCardsViewState(state, [histNew]);
    expect(removed.historyMode).toBe(true);
    expect(removed.historySelectedId).toBe("hist-new");
    expect(removed.openSelectedId).toBeNull();

    const emptied = reconcileCardsViewState(state, []);
    expect(emptied.historySelectedId).toBeNull();
    expect(emptied.openSelectedId).toBeNull();
  });

  test("falls back to the first id of a queue and clears ids for empty queues", () => {
    const openA = makeCard({
      id: "open-a",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    const openB = makeCard({
      id: "open-b",
      createdAt: "2026-12-15T00:00:00.000Z",
    });
    const history = makeCard({
      id: "hist-a",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T00:00:00.000Z",
    });

    const withMissingOpen = reconcileCardsViewState(
      { ...DEFAULT_CARDS_VIEW_STATE, openSelectedId: "gone", historySelectedId: "gone" },
      [openA, openB, history],
    );
    expect(withMissingOpen.openSelectedId).toBe("open-b");
    expect(withMissingOpen.historySelectedId).toBe("hist-a");
    expect(withMissingOpen).not.toBe(DEFAULT_CARDS_VIEW_STATE);

    const empty = reconcileCardsViewState(withMissingOpen, []);
    expect(empty.openSelectedId).toBeNull();
    expect(empty.historySelectedId).toBeNull();
  });
});

describe("reconcileTasksViewState", () => {
  const tasks = [
    makeTask({ id: "t1", projectId: "p1", status: "open" }),
    makeTask({ id: "t2", projectId: "p2", status: "open" }),
  ];
  const drones: DroneRecord[] = [];

  test("keeps valid selection and reference stability", () => {
    const state: TasksViewState = {
      filter: "ready",
      selectedTaskId: "t1",
      activeTab: "timeline",
    };
    const next = reconcileTasksViewState(state, {
      tasks,
      drones,
      projectFocus: null,
    });
    expect(next).toBe(state);
  });

  test("clears selection hidden by project focus while preserving filter", () => {
    const state: TasksViewState = {
      filter: "ready",
      selectedTaskId: "t2",
      activeTab: "timeline",
    };
    const next = reconcileTasksViewState(state, {
      tasks,
      drones,
      projectFocus: "p1",
    });
    expect(next).toEqual({
      filter: "ready",
      selectedTaskId: null,
      activeTab: "overview",
    });
  });

  test("clears selection hidden by filter and validates invalid field values", () => {
    const closed = makeTask({ id: "t3", status: "done", outcome: "done" });
    const state: TasksViewState = {
      filter: "closed",
      selectedTaskId: "t1",
      activeTab: "cards",
    };
    const next = reconcileTasksViewState(state, {
      tasks: [...tasks, closed],
      drones,
      projectFocus: null,
    });
    expect(next).toEqual({
      filter: "closed",
      selectedTaskId: null,
      activeTab: "overview",
    });

    const invalid = reconcileTasksViewState(
      {
        filter: "bogus" as never,
        selectedTaskId: null,
        activeTab: "bogus" as never,
      },
      { tasks, drones, projectFocus: null },
    );
    expect(invalid).toEqual({
      filter: "ready",
      selectedTaskId: null,
      activeTab: "overview",
    });
  });
});

describe("reconcileActivityViewState", () => {
  const events = [
    makeActivityEvent({ seq: 1, projectId: "p1", taskId: "t1" }),
    makeActivityEvent({ seq: 2, projectId: "p2", taskId: "t2" }),
  ];
  const baseContext = {
    events,
    cards: [] as CardSnapshot[],
    tasks: [] as TaskRecord[],
    drones: [] as DroneRecord[],
  };

  test("keeps a selected event present in the feed with reference stability", () => {
    const state: ActivityViewState = { selectedEventId: "activity-seq-1" };
    expect(
      reconcileActivityViewState(state, { ...baseContext, projectFocus: null }),
    ).toBe(state);
    expect(
      reconcileActivityViewState(state, { ...baseContext, projectFocus: "p1" }),
    ).toBe(state);
  });

  test("clears a selected event excluded by project focus", () => {
    const state: ActivityViewState = { selectedEventId: "activity-seq-1" };
    const next = reconcileActivityViewState(state, {
      ...baseContext,
      projectFocus: "p2",
    });
    expect(next).toEqual({ selectedEventId: null });
  });

  test("clears a selected event that disappeared from the events", () => {
    const state: ActivityViewState = { selectedEventId: "activity-seq-1" };
    const next = reconcileActivityViewState(state, {
      ...baseContext,
      events: [events[1]!],
      projectFocus: null,
    });
    expect(next).toEqual({ selectedEventId: null });
  });

  test("leaves null selection stable even when the feed is empty", () => {
    const state: ActivityViewState = { selectedEventId: null };
    expect(
      reconcileActivityViewState(state, {
        ...baseContext,
        events: [],
        projectFocus: null,
      }),
    ).toBe(state);
  });
});

describe("reconcileShellViewState", () => {
  test("returns the same shell reference when neither slice changes", () => {
    const view = createShellViewState();
    expect(
      reconcileShellViewState(view, {
        events: [],
        cards: [],
        tasks: [],
        drones: [],
        projectFocus: null,
      }),
    ).toBe(view);
  });

  test("preserves unchanged slice references when one slice changes", () => {
    const view = {
      ...createShellViewState(),
      tasks: {
        filter: "ready" as const,
        selectedTaskId: "missing",
        activeTab: "timeline" as const,
      },
    };
    const card = makeCard({ id: "open-a" });
    const task = makeTask({ id: "t1", projectId: "p1" });
    const next = reconcileShellViewState(view, {
      events: [],
      cards: [card],
      tasks: [task],
      drones: [],
      projectFocus: null,
    });
    expect(next).not.toBe(view);
    expect(next.cards).toBe(view.cards);
    expect(next.cards.openSelectedId).toBeNull();
    expect(next.tasks).not.toBe(view.tasks);
    expect(next.tasks.selectedTaskId).toBeNull();
    expect(next.tasks.activeTab).toBe("overview");
    expect(next.activity).toBe(view.activity);
    expect(next.conversation).toBe(view.conversation);
    expect(next.settings).toBe(view.settings);
  });

  test("reconciles activity selection against project focus", () => {
    const events = [makeActivityEvent({ seq: 1, projectId: "p1", taskId: "t1" })];
    const view = {
      ...createShellViewState(),
      activity: { selectedEventId: "activity-seq-1" },
    };
    const next = reconcileShellViewState(view, {
      events,
      cards: [],
      tasks: [],
      drones: [],
      projectFocus: "p2",
    });
    expect(next.activity).toEqual({ selectedEventId: null });
    expect(next.cards).toBe(view.cards);
    expect(next.tasks).toBe(view.tasks);
  });

  test("project focus clears out-of-scope task and activity selections while keeping global card selections", () => {
    const tasks = [
      makeTask({ id: "t1", projectId: "p1" }),
      makeTask({ id: "t2", projectId: "p2" }),
    ];
    const events = [
      makeActivityEvent({ seq: 1, projectId: "p1", taskId: "t1" }),
      makeActivityEvent({ seq: 2, projectId: "p2", taskId: "t2" }),
    ];
    const openCard = makeCard({ id: "open-a" });
    const view = {
      ...createShellViewState(),
      cards: {
        ...DEFAULT_CARDS_VIEW_STATE,
        historyMode: true,
        openSelectedId: "open-a",
        findOpen: true,
        findQuery: "needle",
        findIndex: 2,
      },
      tasks: {
        filter: "active" as const,
        selectedTaskId: "t2",
        activeTab: "timeline" as const,
      },
      activity: { selectedEventId: "activity-seq-2" },
    };

    const next = reconcileShellViewState(view, {
      events,
      cards: [openCard],
      tasks,
      drones: [],
      projectFocus: "p1",
    });

    expect(next.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "overview",
    });
    expect(next.activity).toEqual({ selectedEventId: null });
    expect(next.cards).toBe(view.cards);
    expect(next.cards.openSelectedId).toBe("open-a");
    expect(next.cards.historyMode).toBe(true);
    expect(next.cards.findOpen).toBe(true);
    expect(next.cards.findQuery).toBe("needle");
    expect(next.cards.findIndex).toBe(2);
    expect(next.conversation).toBe(view.conversation);
    expect(next.settings).toBe(view.settings);
  });

  test("reconciles card selections that are no longer in their queue", () => {
    const openA = makeCard({
      id: "open-a",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    const openB = makeCard({
      id: "open-b",
      createdAt: "2026-12-15T00:00:00.000Z",
    });
    const view = {
      ...createShellViewState(),
      cards: {
        ...DEFAULT_CARDS_VIEW_STATE,
        openSelectedId: "missing",
      },
    };

    const next = reconcileShellViewState(view, {
      events: [],
      cards: [openA, openB],
      tasks: [],
      drones: [],
      projectFocus: null,
    });
    expect(next.cards.openSelectedId).toBe("open-b");

    const selectedA = {
      ...view,
      cards: { ...DEFAULT_CARDS_VIEW_STATE, openSelectedId: "open-a" },
    };
    const withoutA = reconcileShellViewState(selectedA, {
      events: [],
      cards: [openB],
      tasks: [],
      drones: [],
      projectFocus: null,
    });
    expect(withoutA.cards.openSelectedId).toBe("open-b");

    const empty = reconcileShellViewState(selectedA, {
      events: [],
      cards: [],
      tasks: [],
      drones: [],
      projectFocus: null,
    });
    expect(empty.cards.openSelectedId).toBeNull();
  });
});

describe("applyCardNavigationToViewState", () => {
  const open = makeCard({ id: "open-1" });
  const history = makeCard({
    id: "hist-1",
    status: CardStatus.Answered,
    answeredAt: "2026-12-16T00:00:00.000Z",
  });
  const cards = [open, history];

  test("selects an open card, clears history selection and leaves find state intact", () => {
    const view: CardsViewState = {
      ...DEFAULT_CARDS_VIEW_STATE,
      historyMode: true,
      historySelectedId: "hist-1",
      findOpen: true,
      findQuery: "query",
      findIndex: 3,
    };
    const next = applyCardNavigationToViewState(view, cards, "open-1");
    expect(next.historyMode).toBe(false);
    expect(next.openSelectedId).toBe("open-1");
    expect(next.historySelectedId).toBeNull();
    expect(next.findOpen).toBe(true);
    expect(next.findQuery).toBe("query");
    expect(next.findIndex).toBe(3);
  });

  test("selects a history card, clears open selection and leaves find state intact", () => {
    const view: CardsViewState = {
      ...DEFAULT_CARDS_VIEW_STATE,
      openSelectedId: "open-1",
      findOpen: true,
      findQuery: "query",
      findIndex: 1,
    };
    const next = applyCardNavigationToViewState(view, cards, "hist-1");
    expect(next.historyMode).toBe(true);
    expect(next.historySelectedId).toBe("hist-1");
    expect(next.openSelectedId).toBeNull();
    expect(next.findOpen).toBe(true);
    expect(next.findQuery).toBe("query");
    expect(next.findIndex).toBe(1);
  });

  test("returns the same reference for unknown cards or no-op navigation", () => {
    const view = { ...DEFAULT_CARDS_VIEW_STATE };
    expect(applyCardNavigationToViewState(view, cards, "missing")).toBe(view);

    const populated: CardsViewState = {
      ...DEFAULT_CARDS_VIEW_STATE,
      historyMode: true,
      openSelectedId: "open-1",
      historySelectedId: "hist-1",
    };
    expect(applyCardNavigationToViewState(populated, cards, "missing")).toBe(
      populated,
    );

    const openView = applyCardNavigationToViewState(view, cards, "open-1");
    expect(applyCardNavigationToViewState(openView, cards, "open-1")).toBe(
      openView,
    );
    const historyView = applyCardNavigationToViewState(
      view,
      cards,
      "hist-1",
    );
    expect(applyCardNavigationToViewState(historyView, cards, "hist-1")).toBe(
      historyView,
    );
  });
});

describe("applyTaskNavigationToViewState", () => {
  test("applies filter, selection and tab", () => {
    const view = { ...DEFAULT_TASKS_VIEW_STATE, filter: "active" as const };
    const next = applyTaskNavigationToViewState(view, {
      filter: "closed",
      selectedTaskId: "t2",
      activeTab: "drones",
    });
    expect(next).toEqual({
      filter: "closed",
      selectedTaskId: "t2",
      activeTab: "drones",
    });
  });

  test("preserves stored filter when target filter is null", () => {
    const view = { ...DEFAULT_TASKS_VIEW_STATE, filter: "blocked" as const };
    const next = applyTaskNavigationToViewState(view, {
      filter: null,
      selectedTaskId: "t1",
      activeTab: "overview",
    });
    expect(next.filter).toBe("blocked");
    expect(next.selectedTaskId).toBe("t1");
  });

  test("sanitizes selection and returns the same reference when unchanged", () => {
    const view: TasksViewState = {
      filter: "ready",
      selectedTaskId: null,
      activeTab: "overview",
    };
    expect(
      applyTaskNavigationToViewState(view, {
        filter: null,
        selectedTaskId: "   ",
        activeTab: "overview",
      }),
    ).toBe(view);

    expect(
      applyTaskNavigationToViewState(view, {
        filter: null,
        selectedTaskId: null,
        activeTab: "overview",
      }),
    ).toBe(view);
  });
});

describe("deep-link navigation reconciliation", () => {
  test("task target hidden by current focus and filter becomes selected in its classified filter", () => {
    const stale = makeTask({ id: "task-1", projectId: "p1", status: "open" });
    const target = makeTask({ id: "task-2", projectId: "p2", status: "active" });
    const tasks = [stale, target];
    const resolved = resolveNavigationTarget(
      { kind: "task", taskId: "task-2" },
      { tasks, drones: [], availableProjectIds: ["p1", "p2"] },
    );
    if (resolved.kind !== "task") throw new Error("expected task target");

    const view = {
      ...createShellViewState(),
      tasks: applyTaskNavigationToViewState(
        {
          ...DEFAULT_TASKS_VIEW_STATE,
          filter: "closed",
          selectedTaskId: "task-1",
          activeTab: "timeline",
        },
        resolved.taskView,
      ),
    };
    expect(view.tasks).toEqual({
      filter: "active",
      selectedTaskId: "task-2",
      activeTab: "overview",
    });

    const reconciled = reconcileShellViewState(view, {
      events: [],
      cards: [],
      tasks,
      drones: [],
      projectFocus: resolved.projectFocus,
    });
    expect(reconciled.tasks).toEqual(view.tasks);
  });

  test("history card target switches open mode to history mode and clears stale open selection", () => {
    const open = makeCard({ id: "open-1" });
    const history = makeCard({
      id: "hist-1",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T00:00:00.000Z",
    });
    const cards = [open, history];
    const view = {
      ...createShellViewState(),
      cards: applyCardNavigationToViewState(
        {
          ...DEFAULT_CARDS_VIEW_STATE,
          historyMode: false,
          openSelectedId: "open-1",
          findOpen: true,
          findQuery: "needle",
          findIndex: 2,
        },
        cards,
        "hist-1",
      ),
    };
    expect(view.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: "hist-1",
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });

    const reconciled = reconcileShellViewState(view, {
      events: [],
      cards,
      tasks: [],
      drones: [],
      projectFocus: null,
    });
    expect(reconciled.cards).toEqual(view.cards);
    expect(reconciled.cards.historySelectedId).toBe("hist-1");
    expect(reconciled.cards.openSelectedId).toBeNull();
  });

  test("reconcileShellViewState keeps a deep-linked open card selected", () => {
    const open = makeCard({ id: "open-1" });
    const history = makeCard({
      id: "hist-1",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T00:00:00.000Z",
    });
    const cards = [open, history];
    const view = {
      ...createShellViewState(),
      cards: applyCardNavigationToViewState(
        {
          ...DEFAULT_CARDS_VIEW_STATE,
          historyMode: true,
          historySelectedId: "hist-1",
        },
        cards,
        "open-1",
      ),
    };
    const reconciled = reconcileShellViewState(view, {
      events: [],
      cards,
      tasks: [],
      drones: [],
      projectFocus: null,
    });
    expect(reconciled.cards).toEqual(view.cards);
    expect(reconciled.cards.openSelectedId).toBe("open-1");
    expect(reconciled.cards.historyMode).toBe(false);
  });
});
