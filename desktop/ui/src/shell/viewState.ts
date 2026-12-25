import { buildActivityFeed } from "../activity/activityModel";
import type { ActivityEventRecord } from "../activity/activityWire";
import {
  orderHistoryCards,
  orderOpenCards,
  reconcileCardSelection,
} from "../cards/cardModel";
import {
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "../cards/cardWire";
import type { CardSnapshot } from "../contract/generated";
import {
  TASK_FILTERS,
  TASK_TABS,
  type DroneRecord,
  type TaskFilter,
  type TaskRecord,
  type TaskTab,
} from "../tasks/taskWire";
import {
  reconcileTaskViewSelection,
  type TaskViewTarget,
} from "./navigationTarget";

export interface CardsViewState {
  historyMode: boolean;
  openSelectedId: string | null;
  historySelectedId: string | null;
  findOpen: boolean;
  findQuery: string;
  findIndex: number;
}

export interface TasksViewState {
  filter: TaskFilter;
  selectedTaskId: string | null;
  activeTab: TaskTab;
}

export interface ConversationViewState {
  scrollTop: number;
  pinnedToBottom: boolean;
}

export interface ActivityViewState {
  selectedEventId: string | null;
}

export interface SettingsViewState {
  section: SettingsSection;
}

export interface ShellViewState {
  cards: CardsViewState;
  tasks: TasksViewState;
  activity: ActivityViewState;
  conversation: ConversationViewState;
  settings: SettingsViewState;
}

export const DEFAULT_CARDS_VIEW_STATE: CardsViewState = Object.freeze({
  historyMode: false,
  openSelectedId: null,
  historySelectedId: null,
  findOpen: false,
  findQuery: "",
  findIndex: 0,
});

export const DEFAULT_TASKS_VIEW_STATE: TasksViewState = Object.freeze({
  filter: "ready",
  selectedTaskId: null,
  activeTab: "overview",
});

export const DEFAULT_ACTIVITY_VIEW_STATE: ActivityViewState = Object.freeze({
  selectedEventId: null,
});

export const DEFAULT_CONVERSATION_VIEW_STATE: ConversationViewState =
  Object.freeze({
    scrollTop: 0,
    pinnedToBottom: true,
  });

export const DEFAULT_SETTINGS_VIEW_STATE: SettingsViewState = Object.freeze({
  section: "general",
});

export const DEFAULT_SHELL_VIEW_STATE: ShellViewState = Object.freeze({
  cards: DEFAULT_CARDS_VIEW_STATE,
  tasks: DEFAULT_TASKS_VIEW_STATE,
  activity: DEFAULT_ACTIVITY_VIEW_STATE,
  conversation: DEFAULT_CONVERSATION_VIEW_STATE,
  settings: DEFAULT_SETTINGS_VIEW_STATE,
});

function isTaskFilter(value: unknown): value is TaskFilter {
  return (
    typeof value === "string" &&
    (TASK_FILTERS as readonly string[]).includes(value)
  );
}

function isTaskTab(value: unknown): value is TaskTab {
  return (
    typeof value === "string" &&
    (TASK_TABS as readonly string[]).includes(value)
  );
}

function isSettingsSection(value: unknown): value is SettingsSection {
  return (
    typeof value === "string" &&
    (SETTINGS_SECTIONS as readonly string[]).includes(value)
  );
}

function normalizeSelectedId(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeFindIndex(value: unknown): number {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
    ? value
    : 0;
}

function normalizeScrollTop(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

export function createShellViewState(initial?: {
  settingsSection?: SettingsSection;
}): ShellViewState {
  const requested = initial?.settingsSection;
  const section = isSettingsSection(requested)
    ? requested
    : DEFAULT_SETTINGS_VIEW_STATE.section;
  return {
    cards: { ...DEFAULT_CARDS_VIEW_STATE },
    tasks: { ...DEFAULT_TASKS_VIEW_STATE },
    activity: { ...DEFAULT_ACTIVITY_VIEW_STATE },
    conversation: { ...DEFAULT_CONVERSATION_VIEW_STATE },
    settings: { section },
  };
}

export function patchCardsViewState(
  state: CardsViewState,
  patch: Partial<CardsViewState>,
): CardsViewState {
  const historyMode =
    typeof patch.historyMode === "boolean"
      ? patch.historyMode
      : state.historyMode;
  const openSelectedId = normalizeSelectedId(
    patch.openSelectedId !== undefined
      ? patch.openSelectedId
      : state.openSelectedId,
  );
  const historySelectedId = normalizeSelectedId(
    patch.historySelectedId !== undefined
      ? patch.historySelectedId
      : state.historySelectedId,
  );
  const findOpen =
    typeof patch.findOpen === "boolean" ? patch.findOpen : state.findOpen;
  const findQueryRaw =
    patch.findQuery !== undefined ? patch.findQuery : state.findQuery;
  const findQuery = typeof findQueryRaw === "string" ? findQueryRaw : "";
  const findIndex = normalizeFindIndex(
    patch.findIndex !== undefined ? patch.findIndex : state.findIndex,
  );

  if (
    state.historyMode === historyMode &&
    state.openSelectedId === openSelectedId &&
    state.historySelectedId === historySelectedId &&
    state.findOpen === findOpen &&
    state.findQuery === findQuery &&
    state.findIndex === findIndex
  ) {
    return state;
  }

  return {
    historyMode,
    openSelectedId,
    historySelectedId,
    findOpen,
    findQuery,
    findIndex,
  };
}

export function patchTasksViewState(
  state: TasksViewState,
  patch: Partial<TasksViewState>,
): TasksViewState {
  const filterRaw = patch.filter !== undefined ? patch.filter : state.filter;
  const filter = isTaskFilter(filterRaw)
    ? filterRaw
    : isTaskFilter(state.filter)
      ? state.filter
      : DEFAULT_TASKS_VIEW_STATE.filter;
  const selectedTaskId = normalizeSelectedId(
    patch.selectedTaskId !== undefined
      ? patch.selectedTaskId
      : state.selectedTaskId,
  );
  const activeTabRaw =
    patch.activeTab !== undefined ? patch.activeTab : state.activeTab;
  const activeTab = isTaskTab(activeTabRaw)
    ? activeTabRaw
    : isTaskTab(state.activeTab)
      ? state.activeTab
      : DEFAULT_TASKS_VIEW_STATE.activeTab;

  if (
    state.filter === filter &&
    state.selectedTaskId === selectedTaskId &&
    state.activeTab === activeTab
  ) {
    return state;
  }

  return { filter, selectedTaskId, activeTab };
}

export function patchActivityViewState(
  state: ActivityViewState,
  patch: Partial<ActivityViewState>,
): ActivityViewState {
  const selectedEventId = normalizeSelectedId(
    patch.selectedEventId !== undefined
      ? patch.selectedEventId
      : state.selectedEventId,
  );

  if (state.selectedEventId === selectedEventId) {
    return state;
  }

  return { selectedEventId };
}

export function patchConversationViewState(
  state: ConversationViewState,
  patch: Partial<ConversationViewState>,
): ConversationViewState {
  const scrollTop = normalizeScrollTop(
    patch.scrollTop !== undefined ? patch.scrollTop : state.scrollTop,
  );
  const pinnedRaw =
    patch.pinnedToBottom !== undefined
      ? patch.pinnedToBottom
      : state.pinnedToBottom;
  const pinnedToBottom =
    typeof pinnedRaw === "boolean"
      ? pinnedRaw
      : DEFAULT_CONVERSATION_VIEW_STATE.pinnedToBottom;

  if (
    state.scrollTop === scrollTop &&
    state.pinnedToBottom === pinnedToBottom
  ) {
    return state;
  }

  return { scrollTop, pinnedToBottom };
}

export function patchSettingsViewState(
  state: SettingsViewState,
  patch: Partial<SettingsViewState>,
): SettingsViewState {
  const raw = patch.section !== undefined ? patch.section : state.section;
  const section = isSettingsSection(raw)
    ? raw
    : isSettingsSection(state.section)
      ? state.section
      : DEFAULT_SETTINGS_VIEW_STATE.section;

  if (state.section === section) {
    return state;
  }

  return { section };
}

export function reconcileCardsViewState(
  view: CardsViewState,
  cards: readonly CardSnapshot[],
): CardsViewState {
  const openIds = orderOpenCards(cards).map((card) => card.id);
  const historyIds = orderHistoryCards(cards).map((card) => card.id);
  const openSelectedId = reconcileCardSelection(
    openIds,
    view.openSelectedId,
    openIds,
  );
  const historySelectedId = reconcileCardSelection(
    historyIds,
    view.historySelectedId,
    historyIds,
  );
  return patchCardsViewState(view, {
    openSelectedId,
    historySelectedId,
  });
}

export function reconcileTasksViewState(
  view: TasksViewState,
  context: {
    tasks: readonly TaskRecord[];
    drones: readonly DroneRecord[];
    projectFocus: string | null;
  },
): TasksViewState {
  const filter = isTaskFilter(view.filter)
    ? view.filter
    : DEFAULT_TASKS_VIEW_STATE.filter;
  const activeTab = isTaskTab(view.activeTab)
    ? view.activeTab
    : DEFAULT_TASKS_VIEW_STATE.activeTab;
  let next = patchTasksViewState(view, {
    filter,
    activeTab,
    selectedTaskId: view.selectedTaskId,
  });
  const selection = reconcileTaskViewSelection(next, context);
  if (selection !== next) {
    next = patchTasksViewState(next, selection);
  }
  return next;
}

export function reconcileActivityViewState(
  view: ActivityViewState,
  context: {
    events: readonly ActivityEventRecord[];
    cards: readonly CardSnapshot[];
    tasks: readonly TaskRecord[];
    drones: readonly DroneRecord[];
    projectFocus: string | null;
  },
): ActivityViewState {
  const selectedEventId = view.selectedEventId;
  if (selectedEventId === null) {
    return view;
  }
  const feed = buildActivityFeed(
    context.events,
    {
      cards: context.cards,
      tasks: context.tasks,
      drones: context.drones,
    },
    { projectFocus: context.projectFocus },
  );
  const present = feed.days.some((day) =>
    day.items.some((item) => item.id === selectedEventId),
  );
  if (present) {
    return view;
  }
  return patchActivityViewState(view, { selectedEventId: null });
}

export function reconcileShellViewState(
  view: ShellViewState,
  context: {
    events: readonly ActivityEventRecord[];
    cards: readonly CardSnapshot[];
    tasks: readonly TaskRecord[];
    drones: readonly DroneRecord[];
    projectFocus: string | null;
  },
): ShellViewState {
  const cards = reconcileCardsViewState(view.cards, context.cards);
  const tasks = reconcileTasksViewState(view.tasks, {
    tasks: context.tasks,
    drones: context.drones,
    projectFocus: context.projectFocus,
  });
  const activity = reconcileActivityViewState(view.activity, {
    events: context.events,
    cards: context.cards,
    tasks: context.tasks,
    drones: context.drones,
    projectFocus: context.projectFocus,
  });
  if (
    cards === view.cards &&
    tasks === view.tasks &&
    activity === view.activity
  ) {
    return view;
  }
  return {
    cards,
    tasks,
    activity,
    conversation: view.conversation,
    settings: view.settings,
  };
}

export function clearModalSelections(view: ShellViewState): ShellViewState {
  const cards = patchCardsViewState(view.cards, {
    openSelectedId: null,
    historySelectedId: null,
  });
  const tasks = patchTasksViewState(view.tasks, { selectedTaskId: null });
  const activity = patchActivityViewState(view.activity, {
    selectedEventId: null,
  });
  if (
    cards === view.cards &&
    tasks === view.tasks &&
    activity === view.activity
  ) {
    return view;
  }
  return {
    cards,
    tasks,
    activity,
    conversation: view.conversation,
    settings: view.settings,
  };
}

export function applyCardNavigationToViewState(
  view: CardsViewState,
  cards: readonly CardSnapshot[],
  cardId: string,
): CardsViewState {
  if (orderOpenCards(cards).some((card) => card.id === cardId)) {
    return patchCardsViewState(view, {
      historyMode: false,
      openSelectedId: cardId,
      historySelectedId: null,
    });
  }
  if (orderHistoryCards(cards).some((card) => card.id === cardId)) {
    return patchCardsViewState(view, {
      historyMode: true,
      historySelectedId: cardId,
      openSelectedId: null,
    });
  }
  return view;
}

export function applyTaskNavigationToViewState(
  view: TasksViewState,
  target: TaskViewTarget,
): TasksViewState {
  return patchTasksViewState(view, {
    filter: target.filter ?? view.filter,
    selectedTaskId: target.selectedTaskId,
    activeTab: target.activeTab,
  });
}
