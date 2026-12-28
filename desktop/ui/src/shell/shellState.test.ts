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
  DEFAULT_SHELL_DESTINATION,
  SHELL_DESTINATIONS,
  SHELL_PAGE_DESTINATIONS,
  SHELL_PREFERENCES_KEY,
  createShellState,
  detectMacPlatform,
  getRailActiveDestination,
  isComposerVisible,
  isShellDestination,
  readShellPreferences,
  reduceShellState,
  resolveShellShortcut,
  writeShellPreferences,
  type ShellDestination,
  type ShellKeyInput,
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
      projectFocus: null,
      paletteOpen: false,
      settingsOpen: false,
      settingsSection: "general",
      viewState: DEFAULT_SHELL_VIEW_STATE,
    });
  });

  test("accepts an initial view and trimmed project focus", () => {
    expect(createShellState({ view: "tasks", projectFocus: "  Alpha  " })).toEqual({
      view: "tasks",
      returnDestination: "tasks",
      projectFocus: "Alpha",
      paletteOpen: false,
      settingsOpen: false,
      settingsSection: "general",
      viewState: DEFAULT_SHELL_VIEW_STATE,
    });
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
      projectFocus: "Alpha",
      paletteOpen: true,
      settingsOpen: false,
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
      projectFocus: "Alpha",
      paletteOpen: false,
      settingsOpen: false,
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

  test("navigate to settings opens the modal and preserves the previous destination and section", () => {
    const state = createShellState({ view: "cards" });

    const providers = reduceShellState(state, {
      type: "navigate",
      destination: "settings",
      settingsSection: "providers",
    });
    expect(providers.view).toBe("cards");
    expect(providers.settingsOpen).toBe(true);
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
    expect(preserved.settingsOpen).toBe(false);

    const settingsWithoutSection = reduceShellState(preserved, {
      type: "navigate",
      destination: "settings",
    });
    expect(settingsWithoutSection.settingsSection).toBe("devices");
    expect(settingsWithoutSection.settingsOpen).toBe(true);
    expect(settingsWithoutSection.view).toBe("activity");

    const paletteOpen = reduceShellState(settingsWithoutSection, {
      type: "openPalette",
    });
    expect(paletteOpen.settingsSection).toBe("devices");
    const paletteEscaped = reduceShellState(paletteOpen, { type: "escape" });
    expect(paletteEscaped.settingsSection).toBe("devices");
    expect(paletteEscaped.paletteOpen).toBe(false);
    expect(paletteEscaped.settingsOpen).toBe(true);

    const nonSettingsUpdate = reduceShellState(state, {
      type: "navigate",
      destination: "tasks",
      settingsSection: "providers",
    });
    expect(nonSettingsUpdate.settingsSection).toBe("general");
  });

  test("navigate to settings keeps the active destination and rail state", () => {
    const state = createShellState({ view: "tasks" });

    const opened = reduceShellState(state, {
      type: "navigate",
      destination: "settings",
    });

    expect(opened.view).toBe("tasks");
    expect(opened.returnDestination).toBe("tasks");
    expect(opened.settingsOpen).toBe(true);
    expect(getRailActiveDestination(opened)).toBe("tasks");

    const closed = reduceShellState(opened, { type: "closeSettings" });
    expect(closed.settingsOpen).toBe(false);
    expect(closed.view).toBe("tasks");
    expect(reduceShellState(closed, { type: "closeSettings" })).toBe(closed);
  });

  test("navigate away or openConversation closes the Settings modal", () => {
    const openSettings = reduceShellState(createShellState({ view: "cards" }), {
      type: "navigate",
      destination: "settings",
    });

    const tasks = reduceShellState(openSettings, {
      type: "navigate",
      destination: "tasks",
    });
    expect(tasks.settingsOpen).toBe(false);
    expect(tasks.view).toBe("tasks");

    const conversation = reduceShellState(openSettings, {
      type: "openConversation",
    });
    expect(conversation.settingsOpen).toBe(false);
    expect(conversation.view).toBe("conversation");
  });

  test("openConversation stores the destination to return to and closes the palette", () => {
    const state: ShellState = {
      view: "tasks",
      returnDestination: "cards",
      projectFocus: null,
      paletteOpen: true,
      settingsOpen: false,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    const next = reduceShellState(state, { type: "openConversation" });

    expect(next.view).toBe("conversation");
    expect(next.returnDestination).toBe("tasks");
    expect(next.paletteOpen).toBe(false);
    expect(next.settingsOpen).toBe(false);
  });

  test("openConversation while already in conversation keeps an earlier return destination", () => {
    const state: ShellState = {
      view: "conversation",
      returnDestination: "tasks",
      projectFocus: null,
      paletteOpen: false,
      settingsOpen: false,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    expect(reduceShellState(state, { type: "openConversation" })).toBe(state);
  });

  test("openConversation while in conversation closes an open palette or Settings modal", () => {
    const state: ShellState = {
      view: "conversation",
      returnDestination: "activity",
      projectFocus: null,
      paletteOpen: true,
      settingsOpen: false,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    const next = reduceShellState(state, { type: "openConversation" });

    expect(next).toEqual({ ...state, paletteOpen: false });
    expect(next.returnDestination).toBe("activity");

    const settingsOpen = reduceShellState(state, {
      type: "navigate",
      destination: "settings",
    });
    expect(settingsOpen.settingsOpen).toBe(true);
    expect(settingsOpen.paletteOpen).toBe(false);
    expect(settingsOpen.view).toBe("conversation");
    const closed = reduceShellState(settingsOpen, {
      type: "openConversation",
    });
    expect(closed).toEqual({ ...state, paletteOpen: false });
    expect(closed.settingsOpen).toBe(false);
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
      projectFocus: "Beta",
      paletteOpen: false,
      settingsOpen: false,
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
      projectFocus: null,
      paletteOpen: true,
      settingsOpen: false,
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

  test("escape closes an open Settings modal before leaving conversation", () => {
    const settingsOpen = reduceShellState(
      reduceShellState(createShellState({ view: "tasks" }), {
        type: "openConversation",
      }),
      { type: "navigate", destination: "settings" },
    );
    expect(settingsOpen.view).toBe("conversation");
    expect(settingsOpen.settingsOpen).toBe(true);

    const settingsClosed = reduceShellState(settingsOpen, { type: "escape" });
    expect(settingsClosed.settingsOpen).toBe(false);
    expect(settingsClosed.view).toBe("conversation");

    const conversationLeft = reduceShellState(settingsClosed, { type: "escape" });
    expect(conversationLeft.view).toBe("tasks");
  });

  test("escape closes the palette while staying on a destination", () => {
    const state: ShellState = {
      view: "cards",
      returnDestination: "cards",
      projectFocus: null,
      paletteOpen: true,
      settingsOpen: false,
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
    expect(settingsView.view).toBe("activity");
    expect(settingsView.settingsOpen).toBe(true);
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
    expect(cards.settingsOpen).toBe(false);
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

    expect(next.view).toBe("cards");
    expect(next.settingsOpen).toBe(true);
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

  test("settings section changes while the modal is open preserve view state", () => {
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

    expect(next.view).toBe("cards");
    expect(next.settingsOpen).toBe(true);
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
      projectFocus: "Alpha",
      paletteOpen: false,
      settingsOpen: false,
      settingsSection: "general",
      viewState: createShellViewState(),
    });

    expect(() => reduceShellState(state, { type: "navigate", destination: "settings" })).not.toThrow();
    expect(state.view).toBe("cards");
    expect(state.settingsOpen).toBe(false);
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

  test("isComposerVisible is false only for the Settings destination", () => {
    const expected: Record<Exclude<ShellView, "conversation">, boolean> = {
      cards: true,
      tasks: true,
      activity: true,
    };

    for (const view of Object.keys(expected) as Exclude<
      ShellView,
      "conversation"
    >[]) {
      expect(isComposerVisible(view)).toBe(expected[view]);
    }
    expect(isComposerVisible("conversation")).toBe(true);
    expect(isComposerVisible("settings")).toBe(false);
  });

  test("getRailActiveDestination mirrors destination views and is null in conversation", () => {
    for (const destination of ["cards", "tasks", "activity"] as const) {
      expect(
        getRailActiveDestination(createShellState({ view: destination })),
      ).toBe(destination);
    }

    const settingsOpen = reduceShellState(createShellState({ view: "tasks" }), {
      type: "navigate",
      destination: "settings",
    });
    expect(settingsOpen.view).toBe("tasks");
    expect(settingsOpen.settingsOpen).toBe(true);
    expect(getRailActiveDestination(settingsOpen)).toBe("tasks");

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
    const destination: ShellDestination = "activity";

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
      JSON.stringify({ destination: "tasks", projectFocus: 7 }),
    );
    expect(readShellPreferences(storage)).toEqual({
      destination: "tasks",
      projectFocus: null,
    });
  });

  test("rejects Settings as a stored destination", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      SHELL_PREFERENCES_KEY,
      JSON.stringify({ destination: "settings", projectFocus: "Alpha" }),
    );
    expect(readShellPreferences(storage)).toEqual({
      destination: DEFAULT_SHELL_DESTINATION,
      projectFocus: null,
    });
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

  test("validates each page destination on read and ignores Settings", () => {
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
    expect(readShellPreferences(storage)).toEqual({
      destination: DEFAULT_SHELL_DESTINATION,
      projectFocus: null,
    });
  });
});
