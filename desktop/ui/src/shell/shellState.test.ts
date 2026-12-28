import { describe, expect, test } from "bun:test";

import { parseActivityEvent } from "../activity/activityModel";
import type { ActivityEventRecord } from "../activity/activityWire";
import { resolveCardEffectIntent } from "../cards/cardModel";
import {
  CardAuthor,
  CardStatus,
  type CardSnapshot,
} from "../contract/generated";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import { resolveNavigationTarget } from "./navigationTarget";
import { buildPaletteCommands } from "./paletteCommands";
import {
  DEFAULT_SHELL_DESTINATION,
  SHELL_DESTINATIONS,
  SHELL_PAGE_DESTINATIONS,
  SHELL_PREFERENCES_KEY,
  createShellState,
  detectMacPlatform,
  getPersistedDestination,
  getRailActiveDestination,
  getWorkspaceView,
  isComposerVisible,
  isComposerVisibleForState,
  isShellDestination,
  isShellPageDestination,
  readShellPreferences,
  reduceShellState,
  resolveShellShortcut,
  writeShellPreferences,
  type ShellKeyInput,
  type ShellPageDestination,
  type ShellPreferences,
  type ShellState,
  type ShellView,
} from "./shellState";
import {
  applyCardNavigationToViewState,
  applyTaskNavigationToViewState,
  createShellViewState,
  DEFAULT_SHELL_VIEW_STATE,
  reconcileShellViewState,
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
    projectId: "p1",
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

function makeActivityEvent(input: {
  seq: number;
  projectId: string | null;
  taskId: string | null;
}): ActivityEventRecord {
  const outcome = parseActivityEvent({
    seq: input.seq,
    type: "task_created",
    actor: { kind: "host" },
    createdAt: "2026-12-20T12:00:00.000Z",
    refs: {
      projectId: input.projectId,
      taskId: input.taskId,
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

function keyInput(overrides: Partial<ShellKeyInput> = {}): ShellKeyInput {
  return {
    key: "",
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    isMac: true,
    ...overrides,
  };
}

class MemoryStorage {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.has(key) ? (this.values.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function seedViewSelections(state: ShellState): ShellState {
  let next = reduceShellState(state, {
    type: "patchCardsView",
    patch: {
      historyMode: true,
      openSelectedId: "card-open",
      historySelectedId: "card-history",
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    },
  });
  next = reduceShellState(next, {
    type: "patchTasksView",
    patch: {
      filter: "active",
      selectedTaskId: "task-1",
      activeTab: "timeline",
    },
  });
  next = reduceShellState(next, {
    type: "patchActivityView",
    patch: { selectedEventId: "activity-seq-1" },
  });
  return reduceShellState(next, {
    type: "patchConversationView",
    patch: { scrollTop: 240, pinnedToBottom: false },
  });
}

describe("createShellState", () => {
  test("returns the documented defaults", () => {
    expect(createShellState()).toEqual({
      view: "cards",
      returnDestination: "cards",
      settingsReturnView: null,
      projectFocus: null,
      paletteOpen: false,
      settingsSection: "general",
      viewState: DEFAULT_SHELL_VIEW_STATE,
    });
  });

  test("accepts an initial view and trimmed project focus", () => {
    expect(createShellState({ view: "tasks", projectFocus: "  Alpha  " })).toEqual({
      view: "tasks",
      returnDestination: "tasks",
      settingsReturnView: null,
      projectFocus: "Alpha",
      paletteOpen: false,
      settingsSection: "general",
      viewState: DEFAULT_SHELL_VIEW_STATE,
    });
  });

  test("never starts on settings and falls back to the default page destination", () => {
    const settings = createShellState({
      view: "settings",
      projectFocus: "  Alpha  ",
      settingsSection: "providers",
    });
    expect(settings.view).toBe(DEFAULT_SHELL_DESTINATION);
    expect(settings.returnDestination).toBe(DEFAULT_SHELL_DESTINATION);
    expect(settings.settingsReturnView).toBeNull();
    expect(settings.projectFocus).toBe("Alpha");
    expect(settings.settingsSection).toBe("providers");

    const invalid = createShellState({ view: "bogus" as never });
    expect(invalid.view).toBe(DEFAULT_SHELL_DESTINATION);
    expect(invalid.returnDestination).toBe(DEFAULT_SHELL_DESTINATION);
    expect(invalid.settingsReturnView).toBeNull();
  });

  test("normalizes whitespace-only project focus to null", () => {
    expect(createShellState({ projectFocus: " \t\n " }).projectFocus).toBeNull();
  });

  test("defaults settingsSection to general and accepts a valid initial section", () => {
    expect(createShellState().settingsSection).toBe("general");
    expect(createShellState({ settingsSection: "providers" }).settingsSection).toBe(
      "providers",
    );
  });

  test("falls back to general for an invalid initial settings section", () => {
    expect(
      createShellState({ settingsSection: "bogus" as never }).settingsSection,
    ).toBe("general");
  });

  test("initializes viewState and mirrors settingsSection", () => {
    const defaults = createShellState();
    expect(defaults.viewState).toEqual(DEFAULT_SHELL_VIEW_STATE);
    expect(defaults.viewState.settings.section).toBe(defaults.settingsSection);

    const providers = createShellState({ settingsSection: "providers" });
    expect(providers.settingsSection).toBe("providers");
    expect(providers.viewState.settings.section).toBe("providers");

    const invalid = createShellState({ settingsSection: "bogus" as never });
    expect(invalid.settingsSection).toBe("general");
    expect(invalid.viewState.settings.section).toBe("general");
  });
});

describe("reduceShellState", () => {
  test("navigate sets view and return destination and closes the palette", () => {
    const state: ShellState = {
      view: "conversation",
      returnDestination: "cards",
      settingsReturnView: null,
      projectFocus: "Alpha",
      paletteOpen: true,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    const next = reduceShellState(state, {
      type: "navigate",
      destination: "activity",
    });

    expect(next).toEqual({
      view: "activity",
      returnDestination: "activity",
      settingsReturnView: null,
      projectFocus: "Alpha",
      paletteOpen: false,
      settingsSection: "general",
      viewState: DEFAULT_SHELL_VIEW_STATE,
    });
    expect(state.view).toBe("conversation");
    expect(state.paletteOpen).toBe(true);
  });

  test("navigate to the current destination without palette open is a no-op reference", () => {
    const state = createShellState({ view: "tasks" });
    expect(reduceShellState(state, { type: "navigate", destination: "tasks" })).toBe(state);
  });

  test("navigate to settings updates the requested section and preserves it elsewhere", () => {
    const state = createShellState({ view: "cards" });

    const providers = reduceShellState(state, {
      type: "navigate",
      destination: "settings",
      settingsSection: "providers",
    });
    expect(providers.view).toBe("settings");
    expect(providers.settingsSection).toBe("providers");

    const sameSection = reduceShellState(providers, {
      type: "navigate",
      destination: "settings",
      settingsSection: "providers",
    });
    expect(sameSection).toBe(providers);

    const nextSection = reduceShellState(providers, {
      type: "navigate",
      destination: "settings",
      settingsSection: "devices",
    });
    expect(nextSection.settingsSection).toBe("devices");

    const preserved = reduceShellState(nextSection, {
      type: "navigate",
      destination: "activity",
    });
    expect(preserved.settingsSection).toBe("devices");

    const settingsWithoutSection = reduceShellState(preserved, {
      type: "navigate",
      destination: "settings",
    });
    expect(settingsWithoutSection.settingsSection).toBe("devices");

    const paletteOpen = reduceShellState(settingsWithoutSection, {
      type: "openPalette",
    });
    expect(paletteOpen.settingsSection).toBe("devices");
    expect(reduceShellState(paletteOpen, { type: "escape" }).settingsSection).toBe(
      "devices",
    );

    const nonSettingsUpdate = reduceShellState(state, {
      type: "navigate",
      destination: "tasks",
      settingsSection: "providers",
    });
    expect(nonSettingsUpdate.settingsSection).toBe("general");
  });

  test("openConversation stores the destination to return to and closes the palette", () => {
    const state: ShellState = {
      view: "tasks",
      returnDestination: "cards",
      settingsReturnView: null,
      projectFocus: null,
      paletteOpen: true,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    const next = reduceShellState(state, { type: "openConversation" });

    expect(next.view).toBe("conversation");
    expect(next.returnDestination).toBe("tasks");
    expect(next.paletteOpen).toBe(false);
  });

  test("openConversation while already in conversation keeps an earlier return destination", () => {
    const state: ShellState = {
      view: "conversation",
      returnDestination: "tasks",
      settingsReturnView: null,
      projectFocus: null,
      paletteOpen: false,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    expect(reduceShellState(state, { type: "openConversation" })).toBe(state);
  });

  test("openConversation while in conversation closes an open palette", () => {
    const state: ShellState = {
      view: "conversation",
      returnDestination: "tasks",
      settingsReturnView: null,
      projectFocus: null,
      paletteOpen: true,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    const next = reduceShellState(state, { type: "openConversation" });

    expect(next).toEqual({ ...state, paletteOpen: false });
    expect(next.returnDestination).toBe("tasks");
  });

  test("openConversation clears modal selections when leaving another view", () => {
    const state = seedViewSelections(
      createShellState({ view: "tasks", settingsSection: "providers" }),
    );
    const before = state.viewState;

    const next = reduceShellState(state, { type: "openConversation" });

    expect(next.view).toBe("conversation");
    expect(next.returnDestination).toBe("tasks");
    expect(next.paletteOpen).toBe(false);
    expect(next.settingsSection).toBe("providers");
    expect(next.viewState.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(next.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    expect(next.viewState.activity).toEqual({ selectedEventId: null });
    expect(next.viewState.conversation).toBe(before.conversation);
    expect(next.viewState.settings).toBe(before.settings);
  });

  test("openConversation keeps modal selections when already in conversation", () => {
    const inConversation = seedViewSelections(
      reduceShellState(createShellState({ view: "tasks" }), {
        type: "openConversation",
      }),
    );
    expect(
      reduceShellState(inConversation, { type: "openConversation" }),
    ).toBe(inConversation);

    const paletteOpen = reduceShellState(inConversation, {
      type: "openPalette",
    });
    const closed = reduceShellState(paletteOpen, {
      type: "openConversation",
    });

    expect(closed.paletteOpen).toBe(false);
    expect(closed.viewState).toBe(paletteOpen.viewState);
    expect(closed.viewState.cards.openSelectedId).toBe("card-open");
    expect(closed.viewState.cards.historySelectedId).toBe("card-history");
    expect(closed.viewState.tasks.selectedTaskId).toBe("task-1");
    expect(closed.viewState.activity.selectedEventId).toBe("activity-seq-1");
  });

  test("closeConversation restores returnDestination", () => {
    const state: ShellState = {
      view: "conversation",
      returnDestination: "activity",
      settingsReturnView: null,
      projectFocus: "Beta",
      paletteOpen: false,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    const next = reduceShellState(state, { type: "closeConversation" });

    expect(next.view).toBe("activity");
    expect(next.returnDestination).toBe("activity");
    expect(next.projectFocus).toBe("Beta");
  });

  test("closeConversation is a no-op reference when no conversation is active", () => {
    const state = createShellState({ view: "tasks" });
    expect(reduceShellState(state, { type: "closeConversation" })).toBe(state);
  });

  test("setProjectFocus trims values and collapses whitespace-only values to null", () => {
    const state = createShellState();

    const focused = reduceShellState(state, { type: "setProjectFocus", projectId: "  Alpha  " });
    expect(focused.projectFocus).toBe("Alpha");
    expect(state.projectFocus).toBeNull();

    const cleared = reduceShellState(focused, { type: "setProjectFocus", projectId: "   " });
    expect(cleared.projectFocus).toBeNull();

    const nulled = reduceShellState(focused, { type: "setProjectFocus", projectId: null });
    expect(nulled.projectFocus).toBeNull();
  });

  test("setProjectFocus is a no-op reference when normalized focus is unchanged", () => {
    const state = seedViewSelections(createShellState({ projectFocus: "Alpha" }));
    const next = reduceShellState(state, {
      type: "setProjectFocus",
      projectId: " Alpha ",
    });
    expect(next).toBe(state);
    expect(next.viewState.cards.openSelectedId).toBe("card-open");
    expect(next.viewState.cards.historySelectedId).toBe("card-history");
    expect(next.viewState.tasks.selectedTaskId).toBe("task-1");
    expect(next.viewState.activity.selectedEventId).toBe("activity-seq-1");
  });

  test("setProjectFocus clears modal selections and resets the task tab while preserving view preferences", () => {
    const state = seedViewSelections(
      createShellState({
        view: "tasks",
        projectFocus: "p1",
        settingsSection: "providers",
      }),
    );
    const before = state.viewState;

    const focused = reduceShellState(state, {
      type: "setProjectFocus",
      projectId: "  p2  ",
    });

    expect(focused.projectFocus).toBe("p2");
    expect(focused.settingsSection).toBe("providers");
    expect(focused.viewState.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(focused.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "overview",
    });
    expect(focused.viewState.activity).toEqual({ selectedEventId: null });
    expect(focused.viewState.conversation).toBe(before.conversation);
    expect(focused.viewState.settings).toBe(before.settings);
  });

  test("clearing project focus clears modal selections with the same reconciliation", () => {
    const state = seedViewSelections(
      createShellState({ view: "tasks", projectFocus: "p1" }),
    );

    const cleared = reduceShellState(state, {
      type: "setProjectFocus",
      projectId: null,
    });

    expect(cleared.projectFocus).toBeNull();
    expect(cleared.viewState.cards.openSelectedId).toBeNull();
    expect(cleared.viewState.cards.historySelectedId).toBeNull();
    expect(cleared.viewState.cards.historyMode).toBe(true);
    expect(cleared.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "overview",
    });
    expect(cleared.viewState.activity.selectedEventId).toBeNull();
  });

  test("setProjectFocus preserves slice references when no selection needs clearing", () => {
    const state = createShellState({ view: "tasks", projectFocus: "p1" });

    const focused = reduceShellState(state, {
      type: "setProjectFocus",
      projectId: "p2",
    });

    expect(focused.projectFocus).toBe("p2");
    expect(focused.viewState.cards).toBe(state.viewState.cards);
    expect(focused.viewState.tasks).toBe(state.viewState.tasks);
    expect(focused.viewState.activity).toBe(state.viewState.activity);
    expect(focused.viewState.conversation).toBe(state.viewState.conversation);
    expect(focused.viewState.settings).toBe(state.viewState.settings);
  });

  test("openPalette, closePalette and togglePalette transition palette state", () => {
    const closed = createShellState();

    expect(reduceShellState(closed, { type: "closePalette" })).toBe(closed);

    const opened = reduceShellState(closed, { type: "openPalette" });
    expect(opened.paletteOpen).toBe(true);
    expect(reduceShellState(opened, { type: "openPalette" })).toBe(opened);

    const toggledClosed = reduceShellState(opened, { type: "togglePalette" });
    expect(toggledClosed.paletteOpen).toBe(false);

    const toggledOpen = reduceShellState(toggledClosed, { type: "togglePalette" });
    expect(toggledOpen.paletteOpen).toBe(true);

    expect(reduceShellState(toggledOpen, { type: "closePalette" }).paletteOpen).toBe(false);
  });

  test("escape closes the palette before leaving conversation", () => {
    const state: ShellState = {
      view: "conversation",
      returnDestination: "tasks",
      settingsReturnView: null,
      projectFocus: null,
      paletteOpen: true,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    const paletteClosed = reduceShellState(state, { type: "escape" });
    expect(paletteClosed.view).toBe("conversation");
    expect(paletteClosed.paletteOpen).toBe(false);

    const conversationLeft = reduceShellState(paletteClosed, { type: "escape" });
    expect(conversationLeft.view).toBe("tasks");
    expect(conversationLeft.returnDestination).toBe("tasks");
  });

  test("escape closes the palette while staying on a destination", () => {
    const state: ShellState = {
      view: "cards",
      returnDestination: "cards",
      settingsReturnView: null,
      projectFocus: null,
      paletteOpen: true,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    const next = reduceShellState(state, { type: "escape" });
    expect(next).toEqual({ ...state, paletteOpen: false });
  });

  test("escape with no palette and no conversation is a no-op reference", () => {
    const state = createShellState({ view: "activity" });
    expect(reduceShellState(state, { type: "escape" })).toBe(state);
  });

  test("navigate to settings keeps viewState.settings synced with settingsSection", () => {
    const state = createShellState();

    const providers = reduceShellState(state, {
      type: "navigate",
      destination: "settings",
      settingsSection: "providers",
    });
    expect(providers.settingsSection).toBe("providers");
    expect(providers.viewState.settings).toEqual({ section: "providers" });

    const same = reduceShellState(providers, {
      type: "navigate",
      destination: "settings",
      settingsSection: "providers",
    });
    expect(same).toBe(providers);

    const devices = reduceShellState(providers, {
      type: "navigate",
      destination: "settings",
      settingsSection: "devices",
    });
    expect(devices.settingsSection).toBe("devices");
    expect(devices.viewState.settings).toEqual({ section: "devices" });
  });

  test("patchCardsView updates the cards slice and is reference stable on no-op", () => {
    const state = createShellState();
    const next = reduceShellState(state, {
      type: "patchCardsView",
      patch: { findOpen: true, findQuery: "needle", openSelectedId: "card-1" },
    });
    expect(next.viewState.cards).toEqual({
      ...state.viewState.cards,
      findOpen: true,
      findQuery: "needle",
      openSelectedId: "card-1",
    });
    expect(next.viewState.tasks).toBe(state.viewState.tasks);
    expect(
      reduceShellState(next, {
        type: "patchCardsView",
        patch: { findOpen: true, findQuery: "needle", openSelectedId: "card-1" },
      }),
    ).toBe(next);
    expect(reduceShellState(next, { type: "patchCardsView", patch: {} })).toBe(next);
  });

  test("patchTasksView updates the tasks slice and is reference stable on no-op", () => {
    const state = createShellState();
    const next = reduceShellState(state, {
      type: "patchTasksView",
      patch: { filter: "active", selectedTaskId: "task-1", activeTab: "timeline" },
    });
    expect(next.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: "task-1",
      activeTab: "timeline",
    });
    expect(next.viewState.cards).toBe(state.viewState.cards);
    expect(
      reduceShellState(next, {
        type: "patchTasksView",
        patch: { filter: "active", selectedTaskId: "task-1", activeTab: "timeline" },
      }),
    ).toBe(next);
    expect(
      reduceShellState(next, {
        type: "patchTasksView",
        patch: { filter: "bogus" as never, activeTab: "bogus" as never },
      }),
    ).toBe(next);
  });

  test("patchActivityView updates the activity slice and is reference stable on no-op", () => {
    const state = createShellState();
    const next = reduceShellState(state, {
      type: "patchActivityView",
      patch: { selectedEventId: "activity-seq-1" },
    });
    expect(next.viewState.activity).toEqual({ selectedEventId: "activity-seq-1" });
    expect(next.viewState.cards).toBe(state.viewState.cards);
    expect(next.viewState.tasks).toBe(state.viewState.tasks);
    expect(
      reduceShellState(next, {
        type: "patchActivityView",
        patch: { selectedEventId: "activity-seq-1" },
      }),
    ).toBe(next);
    expect(
      reduceShellState(next, { type: "patchActivityView", patch: {} }),
    ).toBe(next);
  });

  test("patchConversationView updates the conversation slice and is reference stable on no-op", () => {
    const state = createShellState();
    const next = reduceShellState(state, {
      type: "patchConversationView",
      patch: { scrollTop: 240, pinnedToBottom: false },
    });
    expect(next.viewState.conversation).toEqual({
      scrollTop: 240,
      pinnedToBottom: false,
    });
    expect(next.viewState.cards).toBe(state.viewState.cards);
    expect(
      reduceShellState(next, {
        type: "patchConversationView",
        patch: { scrollTop: 240, pinnedToBottom: false },
      }),
    ).toBe(next);
  });

  test("reconcileViewState clears a stored task selection when project focus changes", () => {
    const tasks = [
      makeTask({ id: "t1", projectId: "p1" }),
      makeTask({ id: "t2", projectId: "p2" }),
    ];
    const drones: DroneRecord[] = [];
    const cards: CardSnapshot[] = [];

    let state = createShellState({ projectFocus: "p1" });
    state = reduceShellState(state, {
      type: "patchTasksView",
      patch: { selectedTaskId: "t1", activeTab: "timeline" },
    });

    const unchanged = reduceShellState(state, {
      type: "reconcileViewState",
      events: [],
      cards,
      tasks,
      drones,
    });
    expect(unchanged).toBe(state);

    const focused = reduceShellState(state, {
      type: "setProjectFocus",
      projectId: "p2",
    });
    const reconciled = reduceShellState(focused, {
      type: "reconcileViewState",
      events: [],
      cards,
      tasks,
      drones,
    });
    expect(reconciled.viewState.tasks).toEqual({
      filter: "ready",
      selectedTaskId: null,
      activeTab: "overview",
    });
    expect(reconciled.viewState.cards).toBe(focused.viewState.cards);
    expect(reconciled.viewState.settings.section).toBe(reconciled.settingsSection);
    expect(
      reduceShellState(reconciled, {
        type: "reconcileViewState",
        events: [],
        cards,
        tasks,
        drones,
      }),
    ).toBe(reconciled);
  });

  test("reconcileViewState clears an out-of-scope selected activity event", () => {
    const events = [
      makeActivityEvent({ seq: 1, projectId: "p1", taskId: "t1" }),
    ];
    let state = createShellState({ projectFocus: "p1" });
    state = reduceShellState(state, {
      type: "patchActivityView",
      patch: { selectedEventId: "activity-seq-1" },
    });

    const unchanged = reduceShellState(state, {
      type: "reconcileViewState",
      events,
      cards: [],
      tasks: [],
      drones: [],
    });
    expect(unchanged).toBe(state);

    const focused = reduceShellState(state, {
      type: "setProjectFocus",
      projectId: "p2",
    });
    const reconciled = reduceShellState(focused, {
      type: "reconcileViewState",
      events,
      cards: [],
      tasks: [],
      drones: [],
    });
    expect(reconciled.viewState.activity).toEqual({ selectedEventId: null });
    expect(reconciled.viewState.cards).toBe(focused.viewState.cards);
    expect(
      reduceShellState(reconciled, {
        type: "reconcileViewState",
        events,
        cards: [],
        tasks: [],
        drones: [],
      }),
    ).toBe(reconciled);
  });

  test("reconcileViewState keeps null card selections null with open cards", () => {
    const cards = [
      makeCard({
        id: "card-open",
        createdAt: "2026-12-16T00:00:00.000Z",
      }),
    ];
    const state = createShellState();
    const next = reduceShellState(state, {
      type: "reconcileViewState",
      events: [],
      cards,
      tasks: [],
      drones: [],
    });
    expect(next.viewState.cards).toEqual({
      ...DEFAULT_SHELL_VIEW_STATE.cards,
      openSelectedId: null,
      historySelectedId: null,
    });
    expect(next.viewState.cards).toBe(state.viewState.cards);
    expect(next).toBe(state);
  });

  test("destination switches clear modal selections while preserving view preferences", () => {
    const seeded = seedViewSelections(
      createShellState({ settingsSection: "providers" }),
    );
    const conversation = seeded.viewState.conversation;
    const settings = seeded.viewState.settings;

    const tasks = reduceShellState(seeded, {
      type: "navigate",
      destination: "tasks",
    });
    expect(tasks.view).toBe("tasks");
    expect(tasks.returnDestination).toBe("tasks");
    expect(tasks.settingsSection).toBe("providers");
    expect(tasks.viewState.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(tasks.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    expect(tasks.viewState.activity).toEqual({ selectedEventId: null });
    expect(tasks.viewState.conversation).toBe(conversation);
    expect(tasks.viewState.settings).toBe(settings);

    const activity = reduceShellState(seedViewSelections(tasks), {
      type: "navigate",
      destination: "activity",
    });
    expect(activity.view).toBe("activity");
    expect(activity.viewState.cards.openSelectedId).toBeNull();
    expect(activity.viewState.cards.historySelectedId).toBeNull();
    expect(activity.viewState.cards.historyMode).toBe(true);
    expect(activity.viewState.cards.findOpen).toBe(true);
    expect(activity.viewState.cards.findQuery).toBe("needle");
    expect(activity.viewState.cards.findIndex).toBe(2);
    expect(activity.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    expect(activity.viewState.activity).toEqual({ selectedEventId: null });
    expect(activity.viewState.conversation).toBe(conversation);
    expect(activity.viewState.settings).toBe(settings);

    const settingsView = reduceShellState(seedViewSelections(activity), {
      type: "navigate",
      destination: "settings",
    });
    expect(settingsView.view).toBe("settings");
    expect(settingsView.settingsSection).toBe("providers");
    expect(settingsView.viewState.cards.openSelectedId).toBeNull();
    expect(settingsView.viewState.cards.historySelectedId).toBeNull();
    expect(settingsView.viewState.tasks.selectedTaskId).toBeNull();
    expect(settingsView.viewState.activity.selectedEventId).toBeNull();
    expect(settingsView.viewState.conversation).toBe(conversation);
    expect(settingsView.viewState.settings).toBe(settings);

    const cards = reduceShellState(seedViewSelections(settingsView), {
      type: "navigate",
      destination: "cards",
    });
    expect(cards.view).toBe("cards");
    expect(cards.settingsSection).toBe("providers");
    expect(cards.viewState.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(cards.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    expect(cards.viewState.activity).toEqual({ selectedEventId: null });
    expect(cards.viewState.conversation).toBe(conversation);
    expect(cards.viewState.settings).toBe(settings);
  });

  test("navigate to settings with a new section clears modal selections", () => {
    const state = seedViewSelections(createShellState());

    const next = reduceShellState(state, {
      type: "navigate",
      destination: "settings",
      settingsSection: "providers",
    });

    expect(next.view).toBe("settings");
    expect(next.settingsSection).toBe("providers");
    expect(next.viewState.settings).toEqual({ section: "providers" });
    expect(next.viewState.cards.openSelectedId).toBeNull();
    expect(next.viewState.cards.historySelectedId).toBeNull();
    expect(next.viewState.cards.findQuery).toBe("needle");
    expect(next.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    expect(next.viewState.activity).toEqual({ selectedEventId: null });
  });

  test("same-destination navigate keeps modal selections and reference stability", () => {
    const state = seedViewSelections(createShellState({ view: "tasks" }));

    expect(
      reduceShellState(state, { type: "navigate", destination: "tasks" }),
    ).toBe(state);
    expect(state.viewState.cards.openSelectedId).toBe("card-open");
    expect(state.viewState.cards.historySelectedId).toBe("card-history");
    expect(state.viewState.tasks.selectedTaskId).toBe("task-1");
    expect(state.viewState.activity.selectedEventId).toBe("activity-seq-1");
  });

  test("same-destination navigate closes an open palette without clearing selections", () => {
    const state = seedViewSelections(createShellState({ view: "tasks" }));
    const paletteOpen = reduceShellState(state, { type: "openPalette" });

    const next = reduceShellState(paletteOpen, {
      type: "navigate",
      destination: "tasks",
    });

    expect(next).not.toBe(paletteOpen);
    expect(next.paletteOpen).toBe(false);
    expect(next.viewState).toBe(paletteOpen.viewState);
    expect(next.viewState.cards.openSelectedId).toBe("card-open");
    expect(next.viewState.tasks.selectedTaskId).toBe("task-1");
    expect(next.viewState.activity.selectedEventId).toBe("activity-seq-1");
  });

  test("settings section changes on the settings destination keep modal selections", () => {
    const settingsState = seedViewSelections(
      reduceShellState(createShellState(), {
        type: "navigate",
        destination: "settings",
        settingsSection: "providers",
      }),
    );
    const before = settingsState.viewState;

    const next = reduceShellState(settingsState, {
      type: "navigate",
      destination: "settings",
      settingsSection: "devices",
    });

    expect(next.view).toBe("settings");
    expect(next.settingsSection).toBe("devices");
    expect(next.viewState.settings).toEqual({ section: "devices" });
    expect(next.viewState.cards).toBe(before.cards);
    expect(next.viewState.tasks).toBe(before.tasks);
    expect(next.viewState.activity).toBe(before.activity);
    expect(next.viewState.conversation).toBe(before.conversation);
    expect(next.viewState.cards.openSelectedId).toBe("card-open");
    expect(next.viewState.cards.historySelectedId).toBe("card-history");
    expect(next.viewState.tasks.selectedTaskId).toBe("task-1");
    expect(next.viewState.activity.selectedEventId).toBe("activity-seq-1");
  });

  test("does not mutate the input state", () => {
    const state = Object.freeze({
      view: "cards" as const,
      returnDestination: "cards" as const,
      settingsReturnView: null,
      projectFocus: "Alpha",
      paletteOpen: false,
      settingsSection: "general",
      viewState: createShellViewState(),
    });

    expect(() => reduceShellState(state, { type: "navigate", destination: "settings" })).not.toThrow();
    expect(state.view).toBe("cards");
  });
});

describe("deep-link navigation sequences", () => {
  test("task navigateToTarget from another destination restores modal selection after focus and filter reconciliation", () => {
    const stale = makeTask({ id: "task-1", projectId: "p1", status: "open" });
    const target = makeTask({ id: "task-2", projectId: "p2", status: "active" });
    const context = {
      tasks: [stale, target],
      drones: [],
      availableProjectIds: ["p1", "p2"],
    };
    const resolved = resolveNavigationTarget(
      { kind: "task", taskId: "task-2" },
      context,
    );
    if (resolved.kind !== "task") throw new Error("expected task target");

    let state = createShellState({ view: "cards", projectFocus: "p1" });
    state = reduceShellState(state, {
      type: "patchTasksView",
      patch: {
        filter: "closed",
        selectedTaskId: "task-1",
        activeTab: "timeline",
      },
    });
    state = reduceShellState(state, {
      type: "patchCardsView",
      patch: {
        openSelectedId: "card-open",
        findOpen: true,
        findQuery: "needle",
        findIndex: 2,
      },
    });
    state = reduceShellState(state, { type: "openPalette" });

    const nextTasks = applyTaskNavigationToViewState(
      state.viewState.tasks,
      resolved.taskView,
    );
    state = reduceShellState(state, {
      type: "navigate",
      destination: resolved.destination,
    });
    state = reduceShellState(state, {
      type: "setProjectFocus",
      projectId: resolved.projectFocus,
    });
    state = reduceShellState(state, {
      type: "patchTasksView",
      patch: nextTasks,
    });

    expect(state.view).toBe("tasks");
    expect(state.returnDestination).toBe("tasks");
    expect(state.projectFocus).toBe("p2");
    expect(state.paletteOpen).toBe(false);
    expect(state.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: "task-2",
      activeTab: "overview",
    });
    expect(state.viewState.cards.openSelectedId).toBeNull();
    expect(state.viewState.cards.findOpen).toBe(true);
    expect(state.viewState.cards.findQuery).toBe("needle");
    expect(state.viewState.cards.findIndex).toBe(2);

    const reconciled = reconcileShellViewState(state.viewState, {
      events: [],
      cards: [],
      tasks: context.tasks,
      drones: context.drones,
      projectFocus: state.projectFocus,
    });
    expect(reconciled.tasks).toEqual(state.viewState.tasks);
    expect(reconciled.cards).toBe(state.viewState.cards);
  });

  test("task navigateToTarget on tasks destination replaces conflicting focus, filter and selection", () => {
    const stale = makeTask({ id: "task-1", projectId: "p1", status: "active" });
    const target = makeTask({ id: "task-2", projectId: "p2", status: "active" });
    const context = {
      tasks: [stale, target],
      drones: [],
      availableProjectIds: ["p1", "p2"],
    };
    const resolved = resolveNavigationTarget(
      { kind: "task", taskId: "task-2", tab: "drones" },
      context,
    );
    if (resolved.kind !== "task") throw new Error("expected task target");

    let state = createShellState({ view: "tasks", projectFocus: "p1" });
    state = reduceShellState(state, {
      type: "patchTasksView",
      patch: {
        filter: "active",
        selectedTaskId: "task-1",
        activeTab: "timeline",
      },
    });
    const nextTasks = applyTaskNavigationToViewState(
      state.viewState.tasks,
      resolved.taskView,
    );
    state = reduceShellState(state, {
      type: "navigate",
      destination: resolved.destination,
    });
    state = reduceShellState(state, {
      type: "setProjectFocus",
      projectId: resolved.projectFocus,
    });
    state = reduceShellState(state, {
      type: "patchTasksView",
      patch: nextTasks,
    });

    expect(state.projectFocus).toBe("p2");
    expect(state.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: "task-2",
      activeTab: "drones",
    });
    const reconciled = reconcileShellViewState(state.viewState, {
      events: [],
      cards: [],
      tasks: context.tasks,
      drones: context.drones,
      projectFocus: state.projectFocus,
    });
    expect(reconciled.tasks).toEqual(state.viewState.tasks);
  });

  test("missing task navigateToTarget leaves no task modal selection", () => {
    const existing = makeTask({ id: "task-1", projectId: "p1", status: "open" });
    const context = {
      tasks: [existing],
      drones: [],
      availableProjectIds: ["p1"],
    };
    const resolved = resolveNavigationTarget(
      { kind: "task", taskId: "missing", tab: "timeline" },
      context,
    );
    if (resolved.kind !== "task") throw new Error("expected task target");

    let state = createShellState({ view: "tasks", projectFocus: "p1" });
    state = reduceShellState(state, {
      type: "patchTasksView",
      patch: {
        filter: "ready",
        selectedTaskId: "task-1",
        activeTab: "overview",
      },
    });
    const nextTasks = applyTaskNavigationToViewState(
      state.viewState.tasks,
      resolved.taskView,
    );
    state = reduceShellState(state, {
      type: "navigate",
      destination: resolved.destination,
    });
    state = reduceShellState(state, {
      type: "setProjectFocus",
      projectId: resolved.projectFocus,
    });
    state = reduceShellState(state, {
      type: "patchTasksView",
      patch: nextTasks,
    });

    expect(state.projectFocus).toBeNull();
    expect(state.viewState.tasks).toEqual({
      filter: "ready",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    const reconciled = reconcileShellViewState(state.viewState, {
      events: [],
      cards: [],
      tasks: context.tasks,
      drones: context.drones,
      projectFocus: state.projectFocus,
    });
    expect(reconciled.tasks.selectedTaskId).toBeNull();
  });

  test("card notification sequence selects an open card and preserves find state", () => {
    const open = makeCard({ id: "open-1" });
    const history = makeCard({
      id: "hist-1",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T00:00:00.000Z",
    });
    const cards = [open, history];
    const resolved = resolveNavigationTarget(
      { kind: "card", cardId: "open-1" },
      { tasks: [], drones: [], availableProjectIds: [] },
    );
    if (resolved.kind !== "card") throw new Error("expected card target");

    let state = createShellState({ view: "tasks", projectFocus: "p1" });
    state = reduceShellState(state, {
      type: "patchTasksView",
      patch: {
        filter: "active",
        selectedTaskId: "task-1",
        activeTab: "timeline",
      },
    });
    state = reduceShellState(state, {
      type: "patchCardsView",
      patch: {
        historyMode: true,
        historySelectedId: "hist-1",
        findOpen: true,
        findQuery: "needle",
        findIndex: 2,
      },
    });
    const nextCards = applyCardNavigationToViewState(
      state.viewState.cards,
      cards,
      resolved.cardId,
    );
    state = reduceShellState(state, {
      type: "navigate",
      destination: resolved.destination,
    });
    state = reduceShellState(state, {
      type: "patchCardsView",
      patch: nextCards,
    });

    expect(state.view).toBe("cards");
    expect(state.returnDestination).toBe("cards");
    expect(state.viewState.cards).toEqual({
      historyMode: false,
      openSelectedId: "open-1",
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(state.viewState.tasks.selectedTaskId).toBeNull();

    const reconciled = reconcileShellViewState(state.viewState, {
      events: [],
      cards,
      tasks: [],
      drones: [],
      projectFocus: state.projectFocus,
    });
    expect(reconciled.cards).toEqual(state.viewState.cards);
  });

  test("deep-linked history card switches open mode to history mode and keeps selection valid", () => {
    const open = makeCard({ id: "open-1" });
    const history = makeCard({
      id: "hist-1",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T00:00:00.000Z",
    });
    const cards = [open, history];
    const resolved = resolveNavigationTarget(
      { kind: "card", cardId: "hist-1" },
      { tasks: [], drones: [], availableProjectIds: [] },
    );
    if (resolved.kind !== "card") throw new Error("expected card target");

    let state = createShellState({ view: "tasks" });
    state = reduceShellState(state, {
      type: "patchCardsView",
      patch: {
        historyMode: false,
        openSelectedId: "open-1",
        findOpen: true,
        findQuery: "needle",
        findIndex: 1,
      },
    });
    const nextCards = applyCardNavigationToViewState(
      state.viewState.cards,
      cards,
      resolved.cardId,
    );
    state = reduceShellState(state, {
      type: "navigate",
      destination: resolved.destination,
    });
    state = reduceShellState(state, {
      type: "patchCardsView",
      patch: nextCards,
    });

    expect(state.view).toBe("cards");
    expect(state.viewState.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: "hist-1",
      findOpen: true,
      findQuery: "needle",
      findIndex: 1,
    });

    const reconciled = reconcileShellViewState(state.viewState, {
      events: [],
      cards,
      tasks: [],
      drones: [],
      projectFocus: state.projectFocus,
    });
    expect(reconciled.cards).toEqual(state.viewState.cards);
  });

  test("settings deep link opens the requested section while preserving workspace state", () => {
    const seeded = seedViewSelections(
      createShellState({
        view: "tasks",
        projectFocus: "Alpha",
        settingsSection: "general",
      }),
    );
    const resolved = resolveNavigationTarget(
      { kind: "settings", section: "providers" },
      { tasks: [], drones: [], availableProjectIds: [] },
    );
    if (resolved.kind !== "settings") {
      throw new Error("expected settings target");
    }

    const next = reduceShellState(seeded, {
      type: "navigate",
      destination: resolved.destination,
      ...(resolved.section === undefined
        ? {}
        : { settingsSection: resolved.section }),
    });

    expect(next.view).toBe("settings");
    expect(next.settingsReturnView).toBe("tasks");
    expect(next.returnDestination).toBe("tasks");
    expect(getRailActiveDestination(next)).toBe("settings");
    expect(next.settingsSection).toBe("providers");
    expect(next.viewState.settings).toEqual({ section: "providers" });
    expect(next.projectFocus).toBe("Alpha");
    expect(next.paletteOpen).toBe(false);
    expect(next.viewState.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(next.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    expect(next.viewState.activity).toEqual({ selectedEventId: null });
    expect(next.viewState.conversation).toBe(seeded.viewState.conversation);
  });
});

describe("settings destination state", () => {
  const workspaceViews = [
    "cards",
    "tasks",
    "activity",
    "conversation",
  ] as const;

  test("opening settings from every workspace view preserves the workspace and clears only modal selections", () => {
    for (const workspaceView of workspaceViews) {
      const base = createShellState({
        view: workspaceView === "conversation" ? "cards" : workspaceView,
        projectFocus: "Alpha",
        settingsSection: "providers",
      });
      const inWorkspace =
        workspaceView === "conversation"
          ? reduceShellState(base, { type: "openConversation" })
          : base;
      const seeded = seedViewSelections(inWorkspace);
      const before = seeded.viewState;
      const expectedDestination =
        workspaceView === "conversation" ? seeded.returnDestination : workspaceView;

      const next = reduceShellState(seeded, {
        type: "navigate",
        destination: "settings",
        settingsSection: "devices",
      });

      expect(next.view).toBe("settings");
      expect(next.settingsReturnView).toBe(workspaceView);
      expect(next.returnDestination).toBe(expectedDestination);
      expect(getRailActiveDestination(next)).toBe("settings");
      expect(getWorkspaceView(next)).toBe(workspaceView);
      expect(getPersistedDestination(next)).toBe(expectedDestination);
      expect(isComposerVisibleForState(next)).toBe(true);
      expect(next.projectFocus).toBe("Alpha");
      expect(next.settingsSection).toBe("devices");
      expect(next.viewState.cards).toEqual({
        historyMode: true,
        openSelectedId: null,
        historySelectedId: null,
        findOpen: true,
        findQuery: "needle",
        findIndex: 2,
      });
      expect(next.viewState.tasks).toEqual({
        filter: "active",
        selectedTaskId: null,
        activeTab: "timeline",
      });
      expect(next.viewState.activity).toEqual({ selectedEventId: null });
      expect(next.viewState.conversation).toBe(before.conversation);
      expect(next.viewState.settings).toEqual({ section: "devices" });
    }
  });

  test("opening settings without an explicit section keeps the current section", () => {
    const seeded = seedViewSelections(
      createShellState({ view: "tasks", settingsSection: "providers" }),
    );
    const next = reduceShellState(seeded, {
      type: "navigate",
      destination: "settings",
    });

    expect(next.view).toBe("settings");
    expect(next.settingsReturnView).toBe("tasks");
    expect(next.returnDestination).toBe("tasks");
    expect(next.settingsSection).toBe("providers");
    expect(next.viewState.settings).toBe(seeded.viewState.settings);
    expect(next.viewState.cards.openSelectedId).toBeNull();
    expect(next.viewState.cards.historySelectedId).toBeNull();
    expect(next.viewState.cards.findOpen).toBe(true);
    expect(next.viewState.cards.findQuery).toBe("needle");
    expect(next.viewState.cards.findIndex).toBe(2);
  });

  test("dismissSettings and Escape restore the prior workspace with preserved view state", () => {
    const seeded = seedViewSelections(
      createShellState({
        view: "tasks",
        projectFocus: "Alpha",
        settingsSection: "providers",
      }),
    );
    const opened = reduceShellState(seeded, {
      type: "navigate",
      destination: "settings",
    });
    const openedState = opened.viewState;

    const dismissed = reduceShellState(opened, { type: "dismissSettings" });
    expect(dismissed.view).toBe("tasks");
    expect(dismissed.settingsReturnView).toBeNull();
    expect(dismissed.returnDestination).toBe("tasks");
    expect(dismissed.projectFocus).toBe("Alpha");
    expect(dismissed.settingsSection).toBe("providers");
    expect(dismissed.paletteOpen).toBe(false);
    expect(dismissed.viewState).toBe(openedState);

    const paletteOpen = reduceShellState(opened, { type: "openPalette" });
    const paletteClosed = reduceShellState(paletteOpen, { type: "escape" });
    expect(paletteClosed.view).toBe("settings");
    expect(paletteClosed.settingsReturnView).toBe("tasks");
    expect(paletteClosed.paletteOpen).toBe(false);
    expect(paletteClosed.viewState).toBe(openedState);

    const escaped = reduceShellState(paletteClosed, { type: "escape" });
    expect(escaped.view).toBe("tasks");
    expect(escaped.settingsReturnView).toBeNull();
    expect(escaped.paletteOpen).toBe(false);
    expect(escaped.viewState).toBe(openedState);

    const conversationSeeded = seedViewSelections(
      reduceShellState(createShellState({ view: "activity", projectFocus: "Alpha" }), {
        type: "openConversation",
      }),
    );
    const conversationOpened = reduceShellState(conversationSeeded, {
      type: "navigate",
      destination: "settings",
    });
    const conversationDismissed = reduceShellState(conversationOpened, {
      type: "dismissSettings",
    });
    expect(conversationDismissed.view).toBe("conversation");
    expect(conversationDismissed.settingsReturnView).toBeNull();
    expect(conversationDismissed.returnDestination).toBe("activity");
    expect(conversationDismissed.projectFocus).toBe("Alpha");
    expect(conversationDismissed.viewState).toBe(conversationOpened.viewState);
  });

  test("dismissSettings is a no-op reference outside settings", () => {
    const state = createShellState({ view: "tasks" });
    expect(reduceShellState(state, { type: "dismissSettings" })).toBe(state);
  });

  test("settings rail toggle returns to the prior destination and explicit section stays open", () => {
    const seeded = seedViewSelections(
      createShellState({
        view: "activity",
        projectFocus: "Alpha",
        settingsSection: "providers",
      }),
    );
    const opened = reduceShellState(seeded, {
      type: "navigate",
      destination: "settings",
    });
    const openedState = opened.viewState;

    const toggled = reduceShellState(
      reduceShellState(opened, { type: "openPalette" }),
      { type: "navigate", destination: "settings" },
    );
    expect(toggled.view).toBe("activity");
    expect(toggled.settingsReturnView).toBeNull();
    expect(toggled.returnDestination).toBe("activity");
    expect(toggled.projectFocus).toBe("Alpha");
    expect(toggled.settingsSection).toBe("providers");
    expect(toggled.paletteOpen).toBe(false);
    expect(toggled.viewState).toBe(openedState);

    const sectionChanged = reduceShellState(opened, {
      type: "navigate",
      destination: "settings",
      settingsSection: "devices",
    });
    expect(sectionChanged.view).toBe("settings");
    expect(sectionChanged.settingsReturnView).toBe("activity");
    expect(sectionChanged.settingsSection).toBe("devices");
    expect(sectionChanged.viewState.settings).toEqual({ section: "devices" });
    expect(sectionChanged.viewState.cards).toBe(openedState.cards);
    expect(sectionChanged.viewState.tasks).toBe(openedState.tasks);
    expect(sectionChanged.viewState.activity).toBe(openedState.activity);
    expect(sectionChanged.viewState.conversation).toBe(openedState.conversation);
    expect(sectionChanged.paletteOpen).toBe(false);

    expect(
      reduceShellState(opened, {
        type: "navigate",
        destination: "settings",
        settingsSection: "providers",
      }),
    ).toBe(opened);

    const sameSectionPalette = reduceShellState(
      reduceShellState(opened, { type: "openPalette" }),
      {
        type: "navigate",
        destination: "settings",
        settingsSection: "providers",
      },
    );
    expect(sameSectionPalette).not.toBe(opened);
    expect(sameSectionPalette.view).toBe("settings");
    expect(sameSectionPalette.settingsReturnView).toBe("activity");
    expect(sameSectionPalette.settingsSection).toBe("providers");
    expect(sameSectionPalette.paletteOpen).toBe(false);
    expect(sameSectionPalette.viewState).toBe(openedState);
  });

  test("palette stacks above settings without dismissing it", () => {
    const opened = reduceShellState(createShellState(), {
      type: "navigate",
      destination: "settings",
    });
    const palette = reduceShellState(opened, { type: "openPalette" });
    expect(palette.view).toBe("settings");
    expect(palette.settingsReturnView).toBe("cards");
    expect(palette.paletteOpen).toBe(true);
    expect(reduceShellState(palette, { type: "closePalette" }).view).toBe(
      "settings",
    );
    expect(reduceShellState(palette, { type: "togglePalette" }).view).toBe(
      "settings",
    );
  });

  test("navigate to another destination while settings is open closes settings and clears modal selections", () => {
    const opened = seedViewSelections(
      reduceShellState(
        createShellState({
          view: "tasks",
          projectFocus: "Alpha",
          settingsSection: "providers",
        }),
        { type: "navigate", destination: "settings" },
      ),
    );

    const next = reduceShellState(opened, {
      type: "navigate",
      destination: "activity",
    });
    expect(next.view).toBe("activity");
    expect(next.settingsReturnView).toBeNull();
    expect(next.returnDestination).toBe("activity");
    expect(next.settingsSection).toBe("providers");
    expect(next.paletteOpen).toBe(false);
    expect(next.projectFocus).toBe("Alpha");
    expect(next.viewState.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(next.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    expect(next.viewState.activity).toEqual({ selectedEventId: null });

    const backToTasks = reduceShellState(opened, {
      type: "navigate",
      destination: "tasks",
    });
    expect(backToTasks.view).toBe("tasks");
    expect(backToTasks.settingsReturnView).toBeNull();
    expect(backToTasks.returnDestination).toBe("tasks");
    expect(backToTasks.viewState.cards.openSelectedId).toBeNull();
    expect(backToTasks.viewState.tasks.selectedTaskId).toBeNull();
    expect(backToTasks.viewState.cards.findQuery).toBe("needle");
  });

  test("openConversation while settings is open closes settings and performs the action", () => {
    const opened = seedViewSelections(
      reduceShellState(createShellState({ view: "tasks", projectFocus: "Alpha" }), {
        type: "navigate",
        destination: "settings",
      }),
    );

    const conversation = reduceShellState(opened, { type: "openConversation" });
    expect(conversation.view).toBe("conversation");
    expect(conversation.settingsReturnView).toBeNull();
    expect(conversation.returnDestination).toBe("tasks");
    expect(conversation.paletteOpen).toBe(false);
    expect(conversation.projectFocus).toBe("Alpha");
    expect(conversation.viewState.cards.openSelectedId).toBeNull();
    expect(conversation.viewState.cards.historySelectedId).toBeNull();
    expect(conversation.viewState.cards.findOpen).toBe(true);
    expect(conversation.viewState.cards.findQuery).toBe("needle");
    expect(conversation.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "timeline",
    });
    expect(conversation.viewState.activity).toEqual({ selectedEventId: null });

    const conversationBase = reduceShellState(
      createShellState({ view: "activity" }),
      { type: "openConversation" },
    );
    const conversationSettings = reduceShellState(conversationBase, {
      type: "navigate",
      destination: "settings",
    });
    const result = reduceShellState(
      reduceShellState(conversationSettings, { type: "openPalette" }),
      { type: "openConversation" },
    );
    expect(result.view).toBe("conversation");
    expect(result.settingsReturnView).toBeNull();
    expect(result.returnDestination).toBe("activity");
    expect(result.paletteOpen).toBe(false);
    expect(result.viewState).toBe(conversationSettings.viewState);
  });

  test("setProjectFocus while settings is open closes settings and applies the focus", () => {
    const opened = seedViewSelections(
      reduceShellState(
        createShellState({
          view: "tasks",
          projectFocus: "Alpha",
          settingsSection: "providers",
        }),
        { type: "navigate", destination: "settings" },
      ),
    );

    const unchanged = reduceShellState(opened, {
      type: "setProjectFocus",
      projectId: "  Alpha  ",
    });
    expect(unchanged.view).toBe("tasks");
    expect(unchanged.settingsReturnView).toBeNull();
    expect(unchanged.projectFocus).toBe("Alpha");
    expect(unchanged.settingsSection).toBe("providers");
    expect(unchanged.viewState).toBe(opened.viewState);

    const changed = reduceShellState(opened, {
      type: "setProjectFocus",
      projectId: "  Beta  ",
    });
    expect(changed.view).toBe("tasks");
    expect(changed.settingsReturnView).toBeNull();
    expect(changed.projectFocus).toBe("Beta");
    expect(changed.settingsSection).toBe("providers");
    expect(changed.viewState.cards).toEqual({
      historyMode: true,
      openSelectedId: null,
      historySelectedId: null,
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(changed.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "overview",
    });
    expect(changed.viewState.activity).toEqual({ selectedEventId: null });

    const conversationOpened = reduceShellState(
      reduceShellState(createShellState({ view: "cards", projectFocus: "Alpha" }), {
        type: "openConversation",
      }),
      { type: "navigate", destination: "settings" },
    );
    const conversationFocus = reduceShellState(conversationOpened, {
      type: "setProjectFocus",
      projectId: "Alpha",
    });
    expect(conversationFocus.view).toBe("conversation");
    expect(conversationFocus.settingsReturnView).toBeNull();
    expect(conversationFocus.returnDestination).toBe("cards");
  });

  test("escape ordering handles palette then settings then conversation", () => {
    const conversation = reduceShellState(createShellState({ view: "cards" }), {
      type: "openConversation",
    });
    const settings = reduceShellState(conversation, {
      type: "navigate",
      destination: "settings",
    });
    const stacked = reduceShellState(settings, { type: "openPalette" });

    const paletteClosed = reduceShellState(stacked, { type: "escape" });
    expect(paletteClosed.view).toBe("settings");
    expect(paletteClosed.settingsReturnView).toBe("conversation");
    expect(paletteClosed.paletteOpen).toBe(false);
    expect(paletteClosed.viewState).toBe(settings.viewState);

    const settingsClosed = reduceShellState(paletteClosed, { type: "escape" });
    expect(settingsClosed.view).toBe("conversation");
    expect(settingsClosed.settingsReturnView).toBeNull();
    expect(settingsClosed.returnDestination).toBe("cards");
    expect(settingsClosed.viewState).toBe(settings.viewState);

    const conversationClosed = reduceShellState(settingsClosed, {
      type: "escape",
    });
    expect(conversationClosed.view).toBe("cards");
    expect(conversationClosed.returnDestination).toBe("cards");
    expect(conversationClosed.viewState).toBe(settings.viewState);
  });

  test("settings keyboard shortcut opens settings destination from workspace state", () => {
    const shortcuts = [
      resolveShellShortcut(keyInput({ key: ",", metaKey: true })),
      resolveShellShortcut(
        keyInput({ key: ",", ctrlKey: true, isMac: false }),
      ),
    ];
    for (const shortcut of shortcuts) {
      if (shortcut === null || shortcut.type !== "navigate") {
        throw new Error("expected navigate shortcut");
      }
      expect(shortcut.destination).toBe("settings");
      const opened = reduceShellState(
        createShellState({
          view: "tasks",
          projectFocus: "Alpha",
          settingsSection: "devices",
        }),
        shortcut,
      );
      expect(opened.view).toBe("settings");
      expect(opened.settingsReturnView).toBe("tasks");
      expect(opened.returnDestination).toBe("tasks");
      expect(getRailActiveDestination(opened)).toBe("settings");
      expect(opened.projectFocus).toBe("Alpha");
      expect(opened.settingsSection).toBe("devices");
    }
  });

  test("palette commands route through the settings destination and sections", () => {
    const byId = new Map(
      buildPaletteCommands().map((command) => [String(command.id), command]),
    );
    const settingsCommand = byId.get("destination:settings");
    if (
      settingsCommand === undefined ||
      settingsCommand.kind !== "destination"
    ) {
      throw new Error("expected destination:settings command");
    }
    expect(settingsCommand.destination).toBe("settings");

    const fromClosed = reduceShellState(
      reduceShellState(createShellState({ view: "cards" }), {
        type: "openPalette",
      }),
      { type: "navigate", destination: settingsCommand.destination },
    );
    expect(fromClosed.view).toBe("settings");
    expect(fromClosed.settingsReturnView).toBe("cards");
    expect(fromClosed.paletteOpen).toBe(false);

    for (const destination of ["cards", "tasks", "activity"] as const) {
      const command = byId.get(`destination:${destination}`);
      if (command === undefined || command.kind !== "destination") {
        throw new Error(`expected destination:${destination} command`);
      }
      const settingsOpen = reduceShellState(
        createShellState({ view: "cards" }),
        {
          type: "navigate",
          destination: "settings",
          settingsSection: "providers",
        },
      );
      const next = reduceShellState(
        reduceShellState(settingsOpen, { type: "openPalette" }),
        { type: "navigate", destination: command.destination },
      );
      expect(next.view).toBe(destination);
      expect(next.settingsReturnView).toBeNull();
      expect(next.returnDestination).toBe(destination);
      expect(next.paletteOpen).toBe(false);
    }

    const sectionCommand = byId.get("settings-section:devices");
    if (
      sectionCommand === undefined ||
      sectionCommand.kind !== "settings-section"
    ) {
      throw new Error("expected settings-section:devices command");
    }
    const settingsOpen = reduceShellState(
      createShellState({ view: "tasks" }),
      {
        type: "navigate",
        destination: "settings",
        settingsSection: "providers",
      },
    );
    const sectionSwitch = reduceShellState(
      reduceShellState(settingsOpen, { type: "openPalette" }),
      {
        type: "navigate",
        destination: "settings",
        settingsSection: sectionCommand.section,
      },
    );
    expect(sectionSwitch.view).toBe("settings");
    expect(sectionSwitch.settingsReturnView).toBe("tasks");
    expect(sectionSwitch.settingsSection).toBe("devices");
    expect(sectionSwitch.viewState.settings).toEqual({ section: "devices" });
    expect(sectionSwitch.paletteOpen).toBe(false);
  });

  test("open_provider_settings card effect lands settings on Providers", () => {
    const intent = resolveCardEffectIntent({ type: "open_provider_settings" });
    if (intent === null || intent.kind !== "navigate_settings") {
      throw new Error("expected navigate_settings intent");
    }
    expect(intent.section).toBe("providers");

    const seeded = seedViewSelections(
      createShellState({ view: "cards", projectFocus: "Alpha" }),
    );
    const next = reduceShellState(seeded, {
      type: "navigate",
      destination: "settings",
      settingsSection: intent.section,
    });
    expect(next.view).toBe("settings");
    expect(next.settingsReturnView).toBe("cards");
    expect(next.returnDestination).toBe("cards");
    expect(next.settingsSection).toBe("providers");
    expect(next.viewState.settings).toEqual({ section: "providers" });
    expect(next.projectFocus).toBe("Alpha");
    expect(next.viewState.cards.openSelectedId).toBeNull();
    expect(next.viewState.cards.findOpen).toBe(true);
  });
});

describe("view helpers", () => {
  test("isShellDestination accepts only the four destinations", () => {
    for (const destination of SHELL_DESTINATIONS) {
      expect(isShellDestination(destination)).toBe(true);
    }
    expect(isShellDestination("conversation")).toBe(false);
    expect(isShellDestination("settings ")).toBe(false);
    expect(isShellDestination(null)).toBe(false);
    expect(isShellDestination(1)).toBe(false);
  });

  test("isShellPageDestination accepts only the three page destinations", () => {
    for (const destination of SHELL_PAGE_DESTINATIONS) {
      expect(isShellPageDestination(destination)).toBe(true);
    }
    expect(isShellPageDestination("settings")).toBe(false);
    expect(isShellPageDestination("conversation")).toBe(false);
    expect(isShellPageDestination("cards ")).toBe(false);
    expect(isShellPageDestination(null)).toBe(false);
    expect(isShellPageDestination(1)).toBe(false);
  });

  test("isComposerVisible is false only for settings", () => {
    const expected: Record<ShellView, boolean> = {
      cards: true,
      tasks: true,
      activity: true,
      settings: false,
      conversation: true,
    };

    for (const view of Object.keys(expected) as ShellView[]) {
      expect(isComposerVisible(view)).toBe(expected[view]);
    }
  });

  test("isComposerVisibleForState uses the preserved workspace view while settings is open", () => {
    for (const destination of SHELL_PAGE_DESTINATIONS) {
      const state = reduceShellState(
        createShellState({ view: destination }),
        { type: "navigate", destination: "settings" },
      );
      expect(isComposerVisibleForState(state)).toBe(true);
    }

    const conversation = reduceShellState(
      reduceShellState(createShellState({ view: "tasks" }), {
        type: "openConversation",
      }),
      { type: "navigate", destination: "settings" },
    );
    expect(isComposerVisibleForState(conversation)).toBe(true);
    expect(isComposerVisible("settings")).toBe(false);
  });

  test("getWorkspaceView returns the prior workspace view while settings is open", () => {
    for (const destination of SHELL_PAGE_DESTINATIONS) {
      const state = reduceShellState(
        createShellState({ view: destination }),
        { type: "navigate", destination: "settings" },
      );
      expect(getWorkspaceView(state)).toBe(destination);
    }

    const conversation = reduceShellState(
      reduceShellState(createShellState({ view: "activity" }), {
        type: "openConversation",
      }),
      { type: "navigate", destination: "settings" },
    );
    expect(getWorkspaceView(conversation)).toBe("conversation");

    const fallback = reduceShellState(createShellState({ view: "tasks" }), {
      type: "navigate",
      destination: "settings",
    });
    expect(
      getWorkspaceView({
        ...fallback,
        settingsReturnView: null,
        returnDestination: "cards",
      }),
    ).toBe("cards");
  });

  test("getPersistedDestination excludes settings and conversation", () => {
    for (const destination of SHELL_PAGE_DESTINATIONS) {
      const state = createShellState({ view: destination });
      expect(getPersistedDestination(state)).toBe(destination);

      const settings = reduceShellState(state, {
        type: "navigate",
        destination: "settings",
      });
      expect(getPersistedDestination(settings)).toBe(destination);
    }

    const conversation = reduceShellState(createShellState({ view: "tasks" }), {
      type: "openConversation",
    });
    expect(getPersistedDestination(conversation)).toBe("tasks");

    const settingsOverConversation = reduceShellState(conversation, {
      type: "navigate",
      destination: "settings",
    });
    expect(getPersistedDestination(settingsOverConversation)).toBe("tasks");
  });

  test("getRailActiveDestination mirrors destination views, includes settings, and is null in conversation", () => {
    for (const destination of SHELL_PAGE_DESTINATIONS) {
      expect(
        getRailActiveDestination(createShellState({ view: destination })),
      ).toBe(destination);
    }

    const settings = reduceShellState(createShellState(), {
      type: "navigate",
      destination: "settings",
    });
    expect(getRailActiveDestination(settings)).toBe("settings");

    const conversation = reduceShellState(createShellState({ view: "tasks" }), {
      type: "openConversation",
    });
    expect(getRailActiveDestination(conversation)).toBeNull();
  });
});

describe("resolveShellShortcut", () => {
  test("Escape always resolves regardless of modifiers and platform", () => {
    for (const isMac of [true, false]) {
      expect(
        resolveShellShortcut(
          keyInput({
            key: "Escape",
            isMac,
            metaKey: true,
            ctrlKey: true,
            shiftKey: true,
            altKey: true,
          }),
        ),
      ).toEqual({ type: "escape" });
    }
  });

  test("ignores shortcuts when alt is held", () => {
    expect(
      resolveShellShortcut(keyInput({ key: "k", metaKey: true, altKey: true })),
    ).toBeNull();
  });

  test("uses Cmd on Mac and Ctrl elsewhere", () => {
    expect(resolveShellShortcut(keyInput({ key: "k", metaKey: true }))).toEqual({
      type: "togglePalette",
    });
    expect(resolveShellShortcut(keyInput({ key: "k", ctrlKey: true }))).toBeNull();

    expect(
      resolveShellShortcut(keyInput({ key: "k", ctrlKey: true, isMac: false })),
    ).toEqual({ type: "togglePalette" });
    expect(
      resolveShellShortcut(keyInput({ key: "k", metaKey: true, isMac: false })),
    ).toBeNull();
  });

  test("maps mod+K and mod+k to togglePalette", () => {
    expect(resolveShellShortcut(keyInput({ key: "k", metaKey: true }))).toEqual({
      type: "togglePalette",
    });
    expect(resolveShellShortcut(keyInput({ key: "K", metaKey: true }))).toEqual({
      type: "togglePalette",
    });
  });

  test("maps mod+1..4 to destinations in order", () => {
    SHELL_DESTINATIONS.forEach((destination, index) => {
      expect(
        resolveShellShortcut(keyInput({ key: String(index + 1), metaKey: true })),
      ).toEqual({ type: "navigate", destination });
      expect(
        resolveShellShortcut(
          keyInput({ key: String(index + 1), ctrlKey: true, isMac: false }),
        ),
      ).toEqual({ type: "navigate", destination });
    });

    expect(resolveShellShortcut(keyInput({ key: "0", metaKey: true }))).toEqual({
      type: "zoom",
      action: "reset",
    });
    expect(resolveShellShortcut(keyInput({ key: "5", metaKey: true }))).toBeNull();
  });

  test("maps zoom shortcuts on Mac and elsewhere", () => {
    for (const isMac of [true, false]) {
      const mod = isMac ? { metaKey: true } : { ctrlKey: true };
      expect(resolveShellShortcut(keyInput({ key: "=", isMac, ...mod }))).toEqual({
        type: "zoom",
        action: "in",
      });
      expect(resolveShellShortcut(keyInput({ key: "+", isMac, ...mod }))).toEqual({
        type: "zoom",
        action: "in",
      });
      expect(resolveShellShortcut(keyInput({ key: "-", isMac, ...mod }))).toEqual({
        type: "zoom",
        action: "out",
      });
      expect(resolveShellShortcut(keyInput({ key: "_", isMac, ...mod }))).toEqual({
        type: "zoom",
        action: "out",
      });
      expect(resolveShellShortcut(keyInput({ key: "0", isMac, ...mod }))).toEqual({
        type: "zoom",
        action: "reset",
      });
    }
  });

  test("maps shifted zoom keys and keeps other shifted shortcuts suppressed", () => {
    expect(
      resolveShellShortcut(keyInput({ key: "+", metaKey: true, shiftKey: true })),
    ).toEqual({ type: "zoom", action: "in" });
    expect(
      resolveShellShortcut(
        keyInput({ key: "=", metaKey: true, shiftKey: true }),
      ),
    ).toEqual({ type: "zoom", action: "in" });
    expect(
      resolveShellShortcut(keyInput({ key: "_", metaKey: true, shiftKey: true })),
    ).toEqual({ type: "zoom", action: "out" });
    expect(
      resolveShellShortcut(keyInput({ key: "-", metaKey: true, shiftKey: true })),
    ).toEqual({ type: "zoom", action: "out" });
    expect(
      resolveShellShortcut(keyInput({ key: "+", metaKey: true, altKey: true })),
    ).toBeNull();
  });

  test("maps mod+, to settings", () => {
    expect(resolveShellShortcut(keyInput({ key: ",", metaKey: true }))).toEqual({
      type: "navigate",
      destination: "settings",
    });
    expect(
      resolveShellShortcut(keyInput({ key: ",", ctrlKey: true, isMac: false })),
    ).toEqual({ type: "navigate", destination: "settings" });
  });

  test("maps mod+shift+M and mod+shift+m to openConversation", () => {
    expect(
      resolveShellShortcut(keyInput({ key: "m", metaKey: true, shiftKey: true })),
    ).toEqual({ type: "openConversation" });
    expect(
      resolveShellShortcut(
        keyInput({ key: "M", ctrlKey: true, shiftKey: true, isMac: false }),
      ),
    ).toEqual({ type: "openConversation" });
  });

  test("shift suppresses plain shortcuts and plain keys without mod do nothing", () => {
    expect(
      resolveShellShortcut(keyInput({ key: "k", metaKey: true, shiftKey: true })),
    ).toBeNull();
    expect(
      resolveShellShortcut(keyInput({ key: "K", metaKey: true, shiftKey: true })),
    ).toBeNull();
    expect(
      resolveShellShortcut(keyInput({ key: "1", metaKey: true, shiftKey: true })),
    ).toBeNull();
    expect(
      resolveShellShortcut(keyInput({ key: ",", metaKey: true, shiftKey: true })),
    ).toBeNull();
    expect(
      resolveShellShortcut(keyInput({ key: "m", metaKey: true })),
    ).toBeNull();
    expect(resolveShellShortcut(keyInput({ key: "k" }))).toBeNull();
    expect(resolveShellShortcut(keyInput({ key: "M", shiftKey: true }))).toBeNull();
    expect(
      resolveShellShortcut(keyInput({ key: "k", ctrlKey: true, isMac: false, shiftKey: true })),
    ).toBeNull();
  });
});

describe("detectMacPlatform", () => {
  test("detects Apple platforms from platform or user agent", () => {
    for (const platform of ["MacIntel", "iPhone", "iPad", "iPod touch"]) {
      expect(detectMacPlatform({ platform })).toBe(true);
    }
    expect(
      detectMacPlatform({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }),
    ).toBe(true);
  });

  test("returns false for non-Apple platforms", () => {
    expect(
      detectMacPlatform({
        platform: "Win32",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      }),
    ).toBe(false);
    expect(detectMacPlatform({ platform: "Linux x86_64" })).toBe(false);
  });

  test("handles empty or missing fields", () => {
    expect(detectMacPlatform({})).toBe(false);
    expect(detectMacPlatform({ platform: undefined, userAgent: undefined })).toBe(false);
  });

  test("defaults safely when called without an argument", () => {
    expect(typeof detectMacPlatform()).toBe("boolean");
  });
});

describe("shell preferences", () => {
  test("uses the versioned storage key and round-trips preferences", () => {
    const storage = new MemoryStorage();
    const preferences: ShellPreferences = {
      destination: "tasks",
      projectFocus: "Alpha",
    };

    writeShellPreferences(storage, preferences);

    expect(SHELL_PREFERENCES_KEY).toBe("tessik.shell.preferences.v1");
    expect(storage.getItem(SHELL_PREFERENCES_KEY)).toBe(JSON.stringify(preferences));
    expect(readShellPreferences(storage)).toEqual(preferences);
  });

  test("trims project focus on read and normalizes whitespace to null", () => {
    const storage = new MemoryStorage();
    const destination: ShellPageDestination = "activity";

    storage.setItem(
      SHELL_PREFERENCES_KEY,
      JSON.stringify({ destination, projectFocus: "  Beta  " }),
    );
    expect(readShellPreferences(storage)).toEqual({
      destination: "activity",
      projectFocus: "Beta",
    });

    storage.setItem(
      SHELL_PREFERENCES_KEY,
      JSON.stringify({ destination, projectFocus: "   " }),
    );
    expect(readShellPreferences(storage)).toEqual({
      destination: "activity",
      projectFocus: null,
    });
  });

  test("returns defaults for missing, malformed or invalid data", () => {
    const defaults: ShellPreferences = {
      destination: DEFAULT_SHELL_DESTINATION,
      projectFocus: null,
    };
    const storage = new MemoryStorage();

    expect(readShellPreferences(null)).toEqual(defaults);
    expect(readShellPreferences(undefined)).toEqual(defaults);
    expect(readShellPreferences(storage)).toEqual(defaults);

    storage.setItem(SHELL_PREFERENCES_KEY, "{not json");
    expect(readShellPreferences(storage)).toEqual(defaults);

    storage.setItem(SHELL_PREFERENCES_KEY, "null");
    expect(readShellPreferences(storage)).toEqual(defaults);

    storage.setItem(SHELL_PREFERENCES_KEY, JSON.stringify("cards"));
    expect(readShellPreferences(storage)).toEqual(defaults);

    storage.setItem(
      SHELL_PREFERENCES_KEY,
      JSON.stringify({ destination: "conversation", projectFocus: "Alpha" }),
    );
    expect(readShellPreferences(storage)).toEqual(defaults);

    storage.setItem(
      SHELL_PREFERENCES_KEY,
      JSON.stringify({ destination: 42, projectFocus: "Alpha" }),
    );
    expect(readShellPreferences(storage)).toEqual(defaults);
  });

  test("treats non-string project focus as null", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      SHELL_PREFERENCES_KEY,
      JSON.stringify({ destination: "settings", projectFocus: 7 }),
    );
    expect(readShellPreferences(storage)).toEqual({
      destination: DEFAULT_SHELL_DESTINATION,
      projectFocus: null,
    });
  });

  test("ignores a stored settings destination while preserving project focus", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      SHELL_PREFERENCES_KEY,
      JSON.stringify({ destination: "settings", projectFocus: "  Alpha  " }),
    );
    expect(readShellPreferences(storage)).toEqual({
      destination: DEFAULT_SHELL_DESTINATION,
      projectFocus: "Alpha",
    });
  });

  test("coerces non-page destinations and normalizes focus when writing", () => {
    for (const destination of ["settings", "conversation", "bogus"]) {
      const storage = new MemoryStorage();
      writeShellPreferences(storage, {
        destination: destination as unknown as ShellPageDestination,
        projectFocus: "  Beta  ",
      });
      expect(storage.getItem(SHELL_PREFERENCES_KEY)).toBe(
        JSON.stringify({ destination: DEFAULT_SHELL_DESTINATION, projectFocus: "Beta" }),
      );
      expect(readShellPreferences(storage)).toEqual({
        destination: DEFAULT_SHELL_DESTINATION,
        projectFocus: "Beta",
      });
    }
  });

  test("round-trips every page destination and normalizes written focus", () => {
    for (const destination of SHELL_PAGE_DESTINATIONS) {
      const storage = new MemoryStorage();
      writeShellPreferences(storage, {
        destination,
        projectFocus: "   ",
      });
      expect(readShellPreferences(storage)).toEqual({
        destination,
        projectFocus: null,
      });
    }
  });

  test("swallows throwing storage on read and write", () => {
    const throwing = {
      getItem(): string | null {
        throw new Error("read blocked");
      },
      setItem(): void {
        throw new Error("write blocked");
      },
    };
    const preferences: ShellPreferences = { destination: "cards", projectFocus: null };

    expect(readShellPreferences(throwing)).toEqual({
      destination: "cards",
      projectFocus: null,
    });
    expect(() => writeShellPreferences(throwing, preferences)).not.toThrow();

    expect(readShellPreferences(null)).toEqual(preferences);
    expect(() => writeShellPreferences(undefined, preferences)).not.toThrow();
  });

  test("validates each shell page destination on read and ignores settings", () => {
    const storage = new MemoryStorage();
    for (const destination of SHELL_PAGE_DESTINATIONS) {
      storage.setItem(
        SHELL_PREFERENCES_KEY,
        JSON.stringify({ destination, projectFocus: null }),
      );
      expect(readShellPreferences(storage).destination).toBe(destination);
    }

    storage.setItem(
      SHELL_PREFERENCES_KEY,
      JSON.stringify({ destination: "settings", projectFocus: null }),
    );
    expect(readShellPreferences(storage).destination).toBe(
      DEFAULT_SHELL_DESTINATION,
    );
  });
});
