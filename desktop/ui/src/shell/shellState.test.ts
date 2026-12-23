import { describe, expect, test } from "bun:test";

import { parseActivityEvent } from "../activity/activityModel";
import type { ActivityEventRecord } from "../activity/activityWire";
import {
  CardAuthor,
  CardStatus,
  type CardSnapshot,
} from "../contract/generated";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import {
  DEFAULT_SHELL_DESTINATION,
  SHELL_DESTINATIONS,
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
  createShellViewState,
  DEFAULT_SHELL_VIEW_STATE,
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

describe("createShellState", () => {
  test("returns the documented defaults", () => {
    expect(createShellState()).toEqual({
      view: "cards",
      returnDestination: "cards",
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
      projectFocus: "Alpha",
      paletteOpen: false,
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
      returnDestination: "settings",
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
      returnDestination: "settings",
      projectFocus: null,
      paletteOpen: true,
      settingsSection: "general",
      viewState: createShellViewState(),
    };

    const next = reduceShellState(state, { type: "openConversation" });

    expect(next).toEqual({ ...state, paletteOpen: false });
    expect(next.returnDestination).toBe("settings");
  });

  test("closeConversation restores returnDestination", () => {
    const state: ShellState = {
      view: "conversation",
      returnDestination: "activity",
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
    const state = createShellState({ view: "settings" });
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
    const state = createShellState({ projectFocus: "Alpha" });
    expect(reduceShellState(state, { type: "setProjectFocus", projectId: " Alpha " })).toBe(state);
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

  test("preserves per-destination view state slices across destination switches", () => {
    let state = createShellState();
    state = reduceShellState(state, {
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
    state = reduceShellState(state, {
      type: "patchTasksView",
      patch: {
        filter: "active",
        selectedTaskId: "task-1",
        activeTab: "timeline",
      },
    });
    state = reduceShellState(state, {
      type: "patchConversationView",
      patch: { scrollTop: 240, pinnedToBottom: false },
    });

    const viewStateBeforeNavigate = state.viewState;

    for (const destination of ["cards", "tasks", "activity"] as const) {
      state = reduceShellState(state, { type: "navigate", destination });
      expect(state.view).toBe(destination);
      expect(state.viewState.cards).toBe(viewStateBeforeNavigate.cards);
      expect(state.viewState.tasks).toBe(viewStateBeforeNavigate.tasks);
      expect(state.viewState.conversation).toBe(
        viewStateBeforeNavigate.conversation,
      );
    }

    state = reduceShellState(state, {
      type: "navigate",
      destination: "settings",
      settingsSection: "providers",
    });
    expect(state.view).toBe("settings");
    expect(state.settingsSection).toBe("providers");
    expect(state.viewState.settings).toEqual({ section: "providers" });
    expect(state.viewState.cards).toBe(viewStateBeforeNavigate.cards);
    expect(state.viewState.tasks).toBe(viewStateBeforeNavigate.tasks);
    expect(state.viewState.conversation).toBe(
      viewStateBeforeNavigate.conversation,
    );

    state = reduceShellState(state, { type: "openConversation" });
    expect(state.view).toBe("conversation");
    expect(state.returnDestination).toBe("settings");
    expect(state.viewState.cards).toBe(viewStateBeforeNavigate.cards);
    expect(state.viewState.tasks).toBe(viewStateBeforeNavigate.tasks);
    expect(state.viewState.conversation).toBe(
      viewStateBeforeNavigate.conversation,
    );

    state = reduceShellState(state, { type: "navigate", destination: "cards" });
    expect(state.view).toBe("cards");
    expect(state.settingsSection).toBe("providers");
    expect(state.viewState.settings).toEqual({ section: "providers" });
    expect(state.viewState.cards).toEqual({
      historyMode: true,
      openSelectedId: "card-open",
      historySelectedId: "card-history",
      findOpen: true,
      findQuery: "needle",
      findIndex: 2,
    });
    expect(state.viewState.tasks).toEqual({
      filter: "active",
      selectedTaskId: "task-1",
      activeTab: "timeline",
    });
    expect(state.viewState.conversation).toEqual({
      scrollTop: 240,
      pinnedToBottom: false,
    });
  });

  test("does not mutate the input state", () => {
    const state = Object.freeze({
      view: "cards" as const,
      returnDestination: "cards" as const,
      projectFocus: "Alpha",
      paletteOpen: false,
      settingsSection: "general",
      viewState: createShellViewState(),
    });

    expect(() => reduceShellState(state, { type: "navigate", destination: "settings" })).not.toThrow();
    expect(state.view).toBe("cards");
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

  test("getRailActiveDestination mirrors destination views and is null in conversation", () => {
    for (const destination of SHELL_DESTINATIONS) {
      expect(
        getRailActiveDestination(createShellState({ view: destination })),
      ).toBe(destination);
    }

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
      JSON.stringify({ destination: "settings", projectFocus: 7 }),
    );
    expect(readShellPreferences(storage)).toEqual({
      destination: "settings",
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

  test("validates each shell destination on read", () => {
    const storage = new MemoryStorage();
    for (const destination of SHELL_DESTINATIONS) {
      storage.setItem(
        SHELL_PREFERENCES_KEY,
        JSON.stringify({ destination, projectFocus: null }),
      );
      expect(readShellPreferences(storage).destination).toBe(destination);
    }
  });
});
