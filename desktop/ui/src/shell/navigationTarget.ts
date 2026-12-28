import {
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "../cards/cardWire";
import {
  classifyTaskFilter,
  filterAndOrderTasks,
} from "../tasks/taskModel";
import type {
  DroneRecord,
  TaskFilter,
  TaskRecord,
  TaskTab,
} from "../tasks/taskWire";
import { normalizeProjectFocus } from "./shellData";

export type NavigationTarget =
  | { kind: "task"; taskId: string; tab?: TaskTab }
  | { kind: "card"; cardId: string }
  | { kind: "project"; projectId: string }
  | { kind: "conversation" }
  | { kind: "settings"; section?: SettingsSection };

export interface NavigationContext {
  tasks: readonly TaskRecord[];
  drones: readonly DroneRecord[];
  availableProjectIds: readonly string[];
}

export interface TaskViewTarget {
  filter: TaskFilter | null;
  selectedTaskId: string | null;
  activeTab: TaskTab;
}

export type ResolvedNavigationTarget =
  | {
      kind: "task";
      destination: "tasks";
      projectFocus: string | null;
      taskView: TaskViewTarget;
    }
  | { kind: "card"; destination: "cards"; cardId: string }
  | { kind: "project"; destination: "tasks"; projectFocus: string | null }
  | { kind: "conversation"; destination: "conversation" }
  | {
      kind: "settings";
      destination: "settings";
      section?: SettingsSection;
    };

export interface TaskViewSelection {
  filter: TaskFilter;
  selectedTaskId: string | null;
  activeTab: TaskTab;
}

export function resolveNavigationTarget(
  target: NavigationTarget,
  context: NavigationContext,
): ResolvedNavigationTarget {
  switch (target.kind) {
    case "task": {
      const task = context.tasks.find((candidate) => candidate.id === target.taskId);
      const activeTab: TaskTab = target.tab ?? "overview";
      if (task === undefined) {
        return {
          kind: "task",
          destination: "tasks",
          projectFocus: null,
          taskView: {
            filter: null,
            selectedTaskId: null,
            activeTab,
          },
        };
      }
      const projectFocus =
        task.projectId.length > 0 &&
        context.availableProjectIds.includes(task.projectId)
          ? task.projectId
          : null;
      return {
        kind: "task",
        destination: "tasks",
        projectFocus,
        taskView: {
          filter: classifyTaskFilter(task, context.tasks, context.drones),
          selectedTaskId: task.id,
          activeTab,
        },
      };
    }
    case "card":
      return {
        kind: "card",
        destination: "cards",
        cardId: target.cardId,
      };
    case "project":
      return {
        kind: "project",
        destination: "tasks",
        projectFocus: normalizeProjectFocus(target.projectId),
      };
    case "conversation":
      return {
        kind: "conversation",
        destination: "conversation",
      };
    case "settings": {
      const section =
        target.section !== undefined &&
        SETTINGS_SECTIONS.includes(target.section)
          ? target.section
          : undefined;
      return section === undefined
        ? { kind: "settings", destination: "settings" }
        : { kind: "settings", destination: "settings", section };
    }
  }
}

export function reconcileTaskViewSelection(
  view: TaskViewSelection,
  context: {
    tasks: readonly TaskRecord[];
    drones: readonly DroneRecord[];
    projectFocus: string | null;
  },
): TaskViewSelection {
  if (view.selectedTaskId === null) {
    return view;
  }
  const visible = filterAndOrderTasks(
    context.tasks,
    context.drones,
    view.filter,
    context.projectFocus,
  );
  if (visible.some((task) => task.id === view.selectedTaskId)) {
    return view;
  }
  return {
    filter: view.filter,
    selectedTaskId: null,
    activeTab: "overview",
  };
}
