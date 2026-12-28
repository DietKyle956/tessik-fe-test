import type { ActivityEventRecord } from "../activity/activityWire";
import { SETTINGS_SECTIONS, type SettingsSection } from "../cards/cardWire";
import type { CardSnapshot } from "../contract/generated";
import type { MessageId } from "../generated/messages";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import {
  clearModalSelections,
  createShellViewState,
  patchActivityViewState,
  patchCardsViewState,
  patchConversationViewState,
  patchSettingsViewState,
  patchTasksViewState,
  reconcileShellViewState,
  type ActivityViewState,
  type CardsViewState,
  type ConversationViewState,
  type ShellViewState,
  type TasksViewState,
} from "./viewState";

export type ShellPageDestination = "cards" | "tasks" | "activity";
export type ShellDestination = ShellPageDestination | "settings";
export type ShellView = ShellDestination | "conversation";
export type ShellWorkspaceView = Exclude<ShellView, "settings">;

export const SHELL_PAGE_DESTINATIONS: readonly ShellPageDestination[] = [
  "cards",
  "tasks",
  "activity",
] as const;

export const SHELL_VIEW_HEADING_IDS: Record<ShellView, MessageId> = {
  cards: "shell.destination.cards",
  tasks: "shell.destination.tasks",
  activity: "shell.destination.activity",
  settings: "shell.destination.settings",
  conversation: "shell.destination.conversation",
};

export const SHELL_DESTINATIONS: readonly ShellDestination[] = [
  "cards",
  "tasks",
  "activity",
  "settings",
] as const;

export const DEFAULT_SHELL_DESTINATION: ShellPageDestination = "cards";

export interface ShellState {
  view: ShellView;
  returnDestination: ShellPageDestination;
  settingsReturnView: ShellWorkspaceView | null;
  projectFocus: string | null;
  paletteOpen: boolean;
  settingsSection: SettingsSection;
  viewState: ShellViewState;
}

export type ShellAction =
  | {
      type: "navigate";
      destination: ShellDestination;
      settingsSection?: SettingsSection;
    }
  | { type: "dismissSettings" }
  | { type: "openConversation" }
  | { type: "closeConversation" }
  | { type: "setProjectFocus"; projectId: string | null }
  | { type: "openPalette" }
  | { type: "closePalette" }
  | { type: "togglePalette" }
  | { type: "escape" }
  | { type: "patchCardsView"; patch: Partial<CardsViewState> }
  | { type: "patchTasksView"; patch: Partial<TasksViewState> }
  | { type: "patchActivityView"; patch: Partial<ActivityViewState> }
  | { type: "patchConversationView"; patch: Partial<ConversationViewState> }
  | {
      type: "reconcileViewState";
      events: readonly ActivityEventRecord[];
      cards: readonly CardSnapshot[];
      tasks: readonly TaskRecord[];
      drones: readonly DroneRecord[];
    };

export interface ShellKeyInput {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  isMac: boolean;
}

export type ShellZoomAction = "in" | "out" | "reset";

export type ShellShortcut =
  | { type: "escape" }
  | { type: "togglePalette" }
  | { type: "navigate"; destination: ShellDestination }
  | { type: "openConversation" }
  | { type: "zoom"; action: ShellZoomAction };

export interface ShellPreferences {
  destination: ShellPageDestination;
  projectFocus: string | null;
}

export const SHELL_PREFERENCES_KEY = "tessik.shell.preferences.v1";

interface ShellPreferencesStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function normalizeProjectFocus(projectId: string | null | undefined): string | null {
  if (typeof projectId !== "string") {
    return null;
  }
  const trimmed = projectId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeSettingsSection(
  section: SettingsSection | undefined,
): SettingsSection {
  return section !== undefined &&
    (SETTINGS_SECTIONS as readonly string[]).includes(section)
    ? section
    : "general";
}

export function createShellState(
  initial: {
    view?: ShellDestination;
    projectFocus?: string | null;
    settingsSection?: SettingsSection;
  } = {},
): ShellState {
  const view: ShellPageDestination = isShellPageDestination(initial.view)
    ? initial.view
    : DEFAULT_SHELL_DESTINATION;
  const settingsSection = normalizeSettingsSection(initial.settingsSection);
  return {
    view,
    returnDestination: view,
    settingsReturnView: null,
    projectFocus: normalizeProjectFocus(initial.projectFocus),
    paletteOpen: false,
    settingsSection,
    viewState: createShellViewState({ settingsSection }),
  };
}

export function reduceShellState(state: ShellState, action: ShellAction): ShellState {
  switch (action.type) {
    case "navigate": {
      if (action.destination === "settings") {
        if (state.view === "settings") {
          if (action.settingsSection === undefined) {
            return {
              ...state,
              view: state.settingsReturnView ?? state.returnDestination,
              settingsReturnView: null,
              paletteOpen: false,
            };
          }
          const settingsSection = normalizeSettingsSection(
            action.settingsSection,
          );
          const settings = patchSettingsViewState(state.viewState.settings, {
            section: settingsSection,
          });
          if (
            settingsSection === state.settingsSection &&
            settings === state.viewState.settings &&
            !state.paletteOpen
          ) {
            return state;
          }
          return {
            ...state,
            settingsSection: settings.section,
            viewState:
              settings === state.viewState.settings
                ? state.viewState
                : { ...state.viewState, settings },
            paletteOpen: false,
          };
        }
        const settingsSection =
          action.settingsSection !== undefined
            ? normalizeSettingsSection(action.settingsSection)
            : state.settingsSection;
        const settings = patchSettingsViewState(state.viewState.settings, {
          section: settingsSection,
        });
        const patchedViewState =
          settings === state.viewState.settings
            ? state.viewState
            : { ...state.viewState, settings };
        return {
          ...state,
          view: "settings",
          settingsReturnView: state.view,
          returnDestination:
            state.view === "conversation"
              ? state.returnDestination
              : state.view,
          settingsSection: settings.section,
          viewState: clearModalSelections(patchedViewState),
          paletteOpen: false,
        };
      }

      if (
        state.view === action.destination &&
        state.settingsReturnView === null &&
        state.returnDestination === action.destination
      ) {
        if (state.paletteOpen) {
          return { ...state, paletteOpen: false };
        }
        return state;
      }
      const baseViewState =
        state.view === action.destination && state.settingsReturnView === null
          ? state.viewState
          : clearModalSelections(state.viewState);
      return {
        ...state,
        view: action.destination,
        returnDestination: action.destination,
        settingsReturnView: null,
        viewState: baseViewState,
        paletteOpen: false,
      };
    }
    case "dismissSettings": {
      if (state.view !== "settings") {
        return state;
      }
      return {
        ...state,
        view: state.settingsReturnView ?? state.returnDestination,
        settingsReturnView: null,
        paletteOpen: false,
      };
    }
    case "openConversation": {
      if (state.view === "settings") {
        const settingsReturnView = state.settingsReturnView;
        if (settingsReturnView === "conversation") {
          return {
            ...state,
            view: "conversation",
            settingsReturnView: null,
            paletteOpen: false,
          };
        }
        return {
          ...state,
          returnDestination: settingsReturnView ?? state.returnDestination,
          view: "conversation",
          settingsReturnView: null,
          viewState: clearModalSelections(state.viewState),
          paletteOpen: false,
        };
      }
      if (state.view === "conversation") {
        return state.paletteOpen ? { ...state, paletteOpen: false } : state;
      }
      return {
        ...state,
        returnDestination: state.view,
        view: "conversation",
        settingsReturnView: null,
        viewState: clearModalSelections(state.viewState),
        paletteOpen: false,
      };
    }
    case "closeConversation": {
      if (state.view !== "conversation") {
        return state;
      }
      return { ...state, view: state.returnDestination };
    }
    case "setProjectFocus": {
      const projectFocus = normalizeProjectFocus(action.projectId);
      if (state.view === "settings") {
        const view = state.settingsReturnView ?? state.returnDestination;
        if (state.projectFocus === projectFocus) {
          return { ...state, view, settingsReturnView: null };
        }
        const cleared = clearModalSelections(state.viewState);
        const tasks = patchTasksViewState(cleared.tasks, {
          activeTab: "overview",
        });
        const viewState =
          tasks === cleared.tasks ? cleared : { ...cleared, tasks };
        return {
          ...state,
          view,
          settingsReturnView: null,
          projectFocus,
          viewState,
        };
      }
      if (state.projectFocus === projectFocus) {
        return state;
      }
      const cleared = clearModalSelections(state.viewState);
      const tasks = patchTasksViewState(cleared.tasks, {
        activeTab: "overview",
      });
      const viewState =
        tasks === cleared.tasks ? cleared : { ...cleared, tasks };
      return { ...state, projectFocus, viewState };
    }
    case "openPalette": {
      if (state.paletteOpen) {
        return state;
      }
      return { ...state, paletteOpen: true };
    }
    case "closePalette": {
      if (!state.paletteOpen) {
        return state;
      }
      return { ...state, paletteOpen: false };
    }
    case "togglePalette": {
      return { ...state, paletteOpen: !state.paletteOpen };
    }
    case "escape": {
      if (state.paletteOpen) {
        return { ...state, paletteOpen: false };
      }
      if (state.view === "settings") {
        return {
          ...state,
          view: state.settingsReturnView ?? state.returnDestination,
          settingsReturnView: null,
          paletteOpen: false,
        };
      }
      if (state.view === "conversation") {
        return { ...state, view: state.returnDestination };
      }
      return state;
    }
    case "patchCardsView": {
      const cards = patchCardsViewState(state.viewState.cards, action.patch);
      if (cards === state.viewState.cards) {
        return state;
      }
      return { ...state, viewState: { ...state.viewState, cards } };
    }
    case "patchTasksView": {
      const tasks = patchTasksViewState(state.viewState.tasks, action.patch);
      if (tasks === state.viewState.tasks) {
        return state;
      }
      return { ...state, viewState: { ...state.viewState, tasks } };
    }
    case "patchActivityView": {
      const activity = patchActivityViewState(
        state.viewState.activity,
        action.patch,
      );
      if (activity === state.viewState.activity) {
        return state;
      }
      return { ...state, viewState: { ...state.viewState, activity } };
    }
    case "patchConversationView": {
      const conversation = patchConversationViewState(
        state.viewState.conversation,
        action.patch,
      );
      if (conversation === state.viewState.conversation) {
        return state;
      }
      return { ...state, viewState: { ...state.viewState, conversation } };
    }
    case "reconcileViewState": {
      const viewState = reconcileShellViewState(state.viewState, {
        events: action.events,
        cards: action.cards,
        tasks: action.tasks,
        drones: action.drones,
        projectFocus: state.projectFocus,
      });
      if (viewState === state.viewState) {
        return state;
      }
      return {
        ...state,
        settingsSection: viewState.settings.section,
        viewState,
      };
    }
    default:
      return state;
  }
}

export function isShellDestination(value: unknown): value is ShellDestination {
  return (
    typeof value === "string" &&
    (SHELL_DESTINATIONS as readonly string[]).includes(value)
  );
}

export function isShellPageDestination(
  value: unknown,
): value is ShellPageDestination {
  return (
    typeof value === "string" &&
    (SHELL_PAGE_DESTINATIONS as readonly string[]).includes(value)
  );
}

export function getWorkspaceView(state: ShellState): ShellWorkspaceView {
  if (state.view === "settings") {
    return state.settingsReturnView ?? state.returnDestination;
  }
  return state.view;
}

export function getPersistedDestination(
  state: ShellState,
): ShellPageDestination {
  const workspace = getWorkspaceView(state);
  if (workspace === "conversation") {
    return state.returnDestination;
  }
  return workspace;
}

export function isComposerVisible(view: ShellView): boolean {
  return view !== "settings";
}

export function isComposerVisibleForState(state: ShellState): boolean {
  return isComposerVisible(getWorkspaceView(state));
}

export function getRailActiveDestination(state: ShellState): ShellDestination | null {
  return isShellDestination(state.view) ? state.view : null;
}

export function resolveShellShortcut(input: ShellKeyInput): ShellShortcut | null {
  if (input.key === "Escape") {
    return { type: "escape" };
  }
  if (input.altKey) {
    return null;
  }
  const mod = input.isMac ? input.metaKey : input.ctrlKey;
  if (!mod) {
    return null;
  }
  const key = input.key.toLowerCase();
  if (key === "=" || key === "+") {
    return { type: "zoom", action: "in" };
  }
  if (key === "-" || key === "_") {
    return { type: "zoom", action: "out" };
  }
  if (key === "0") {
    return { type: "zoom", action: "reset" };
  }
  if (input.shiftKey) {
    return key === "m" ? { type: "openConversation" } : null;
  }
  if (key === "k") {
    return { type: "togglePalette" };
  }
  if (key === ",") {
    return { type: "navigate", destination: "settings" };
  }
  if (key.length === 1 && key >= "1" && key <= "4") {
    const destination = SHELL_DESTINATIONS[Number(key) - 1];
    if (destination) {
      return { type: "navigate", destination };
    }
  }
  return null;
}

export function detectMacPlatform(nav?: {
  platform?: string;
  userAgent?: string;
}): boolean {
  const source =
    nav ??
    (typeof globalThis.navigator !== "undefined"
      ? globalThis.navigator
      : undefined);
  if (!source) {
    return false;
  }
  const platform = typeof source.platform === "string" ? source.platform : "";
  const userAgent = typeof source.userAgent === "string" ? source.userAgent : "";
  return /mac|iphone|ipad|ipod/i.test(`${platform} ${userAgent}`);
}

export function readShellPreferences(
  storage: ShellPreferencesStorage | null | undefined,
): ShellPreferences {
  const fallback: ShellPreferences = {
    destination: DEFAULT_SHELL_DESTINATION,
    projectFocus: null,
  };
  if (!storage) {
    return fallback;
  }
  try {
    const raw = storage.getItem(SHELL_PREFERENCES_KEY);
    if (typeof raw !== "string") {
      return fallback;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return fallback;
    }
    const record = parsed as Record<string, unknown>;
    const destination = record.destination;
    if (destination === "settings") {
      return {
        destination: DEFAULT_SHELL_DESTINATION,
        projectFocus: normalizeProjectFocus(
          typeof record.projectFocus === "string" ? record.projectFocus : null,
        ),
      };
    }
    if (!isShellPageDestination(destination)) {
      return fallback;
    }
    return {
      destination,
      projectFocus: normalizeProjectFocus(
        typeof record.projectFocus === "string" ? record.projectFocus : null,
      ),
    };
  } catch {
    return fallback;
  }
}

export function writeShellPreferences(
  storage: ShellPreferencesStorage | null | undefined,
  preferences: ShellPreferences,
): void {
  if (!storage) {
    return;
  }
  try {
    const destination = isShellPageDestination(preferences.destination)
      ? preferences.destination
      : DEFAULT_SHELL_DESTINATION;
    storage.setItem(
      SHELL_PREFERENCES_KEY,
      JSON.stringify({
        destination,
        projectFocus: normalizeProjectFocus(preferences.projectFocus),
      }),
    );
  } catch {
    // Ignore storage failures; preferences are best-effort.
  }
}
