import { describe, expect, test } from "bun:test";

import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import {
  reconcileTaskViewSelection,
  resolveNavigationTarget,
  type NavigationContext,
  type TaskViewSelection,
} from "./navigationTarget";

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
  overrides: Partial<DroneRecord> & { id: string; taskId: string },
): DroneRecord {
  return {
    status: "running",
    modelRole: "worker",
    report: null,
    evidence: null,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  };
}

function makeContext(overrides: Partial<NavigationContext> = {}): NavigationContext {
  return {
    tasks: [],
    drones: [],
    availableProjectIds: ["proj-1", "proj-2"],
    ...overrides,
  };
}

describe("resolveNavigationTarget", () => {
  test("resolves task target with available project and classifies filter", () => {
    const task = makeTask({ id: "task-1", projectId: "proj-1", status: "open" });
    const result = resolveNavigationTarget(
      { kind: "task", taskId: "task-1" },
      makeContext({ tasks: [task] }),
    );
    expect(result).toEqual({
      kind: "task",
      destination: "tasks",
      projectFocus: "proj-1",
      taskView: {
        filter: "ready",
        selectedTaskId: "task-1",
        activeTab: "overview",
      },
    });
  });

  test("clears projectFocus when task project is unavailable", () => {
    const task = makeTask({ id: "task-1", projectId: "proj-unknown" });
    const result = resolveNavigationTarget(
      { kind: "task", taskId: "task-1" },
      makeContext({ tasks: [task] }),
    );
    expect(result).toEqual({
      kind: "task",
      destination: "tasks",
      projectFocus: null,
      taskView: {
        filter: "ready",
        selectedTaskId: "task-1",
        activeTab: "overview",
      },
    });
  });

  test("clears projectFocus when task has blank projectId", () => {
    const task = makeTask({ id: "task-1", projectId: "" });
    const result = resolveNavigationTarget(
      { kind: "task", taskId: "task-1" },
      makeContext({ tasks: [task] }),
    );
    expect(result).toEqual({
      kind: "task",
      destination: "tasks",
      projectFocus: null,
      taskView: {
        filter: "ready",
        selectedTaskId: "task-1",
        activeTab: "overview",
      },
    });
  });

  test("missing task clears focus, filter, selection and preserves requested tab", () => {
    const result = resolveNavigationTarget(
      { kind: "task", taskId: "missing", tab: "timeline" },
      makeContext({ tasks: [makeTask({ id: "task-1" })] }),
    );
    expect(result).toEqual({
      kind: "task",
      destination: "tasks",
      projectFocus: null,
      taskView: {
        filter: null,
        selectedTaskId: null,
        activeTab: "timeline",
      },
    });
  });

  test("preserves requested tab for task target", () => {
    const task = makeTask({ id: "task-1", status: "active" });
    const result = resolveNavigationTarget(
      { kind: "task", taskId: "task-1", tab: "drones" },
      makeContext({ tasks: [task], drones: [] }),
    );
    expect(result).toEqual({
      kind: "task",
      destination: "tasks",
      projectFocus: "proj-1",
      taskView: {
        filter: "active",
        selectedTaskId: "task-1",
        activeTab: "drones",
      },
    });
  });

  test("resolves target task from another project and survives selection reconciliation", () => {
    const current = makeTask({ id: "task-1", projectId: "proj-1", status: "open" });
    const target = makeTask({ id: "task-2", projectId: "proj-2", status: "active" });
    const context = makeContext({ tasks: [current, target] });
    const result = resolveNavigationTarget(
      { kind: "task", taskId: "task-2", tab: "drones" },
      context,
    );
    if (result.kind !== "task") throw new Error("expected task result");
    expect(result.projectFocus).toBe("proj-2");
    expect(result.taskView).toEqual({
      filter: "active",
      selectedTaskId: "task-2",
      activeTab: "drones",
    });
    const filter = result.taskView.filter;
    if (filter === null) throw new Error("expected task filter");
    const reconciled = reconcileTaskViewSelection(
      {
        filter,
        selectedTaskId: result.taskView.selectedTaskId,
        activeTab: result.taskView.activeTab,
      },
      {
        tasks: context.tasks,
        drones: context.drones,
        projectFocus: result.projectFocus,
      },
    );
    expect(reconciled).toEqual({
      filter,
      selectedTaskId: result.taskView.selectedTaskId,
      activeTab: result.taskView.activeTab,
    });
  });

  test("classifies active task with drone-style views", () => {
    const task = makeTask({ id: "task-1", status: "active" });
    const drone = makeDrone({ id: "drone-1", taskId: "task-1" });
    const result = resolveNavigationTarget(
      { kind: "task", taskId: "task-1", tab: "drones" },
      makeContext({ tasks: [task], drones: [drone] }),
    );
    if (result.kind !== "task") throw new Error("expected task result");
    expect(result.taskView.filter).toBe("active");
    expect(result.taskView.activeTab).toBe("drones");
  });

  test("resolves project target with trimmed projectId", () => {
    expect(
      resolveNavigationTarget(
        { kind: "project", projectId: "  proj-2  " },
        makeContext(),
      ),
    ).toEqual({ kind: "project", destination: "tasks", projectFocus: "proj-2" });
  });

  test("resolves project target with blank projectId to null", () => {
    expect(
      resolveNavigationTarget(
        { kind: "project", projectId: "   " },
        makeContext(),
      ),
    ).toEqual({ kind: "project", destination: "tasks", projectFocus: null });
  });

  test("resolves project target with empty projectId to null", () => {
    expect(
      resolveNavigationTarget(
        { kind: "project", projectId: "" },
        makeContext(),
      ),
    ).toEqual({ kind: "project", destination: "tasks", projectFocus: null });
  });

  test("resolves card target", () => {
    expect(
      resolveNavigationTarget({ kind: "card", cardId: "card-9" }, makeContext()),
    ).toEqual({ kind: "card", destination: "cards", cardId: "card-9" });
  });

  test("resolves conversation target", () => {
    expect(
      resolveNavigationTarget({ kind: "conversation" }, makeContext()),
    ).toEqual({ kind: "conversation", destination: "conversation" });
  });

  test("resolves settings target with an explicit section", () => {
    expect(
      resolveNavigationTarget(
        { kind: "settings", section: "providers" },
        makeContext(),
      ),
    ).toEqual({
      kind: "settings",
      destination: "settings",
      section: "providers",
    });
    expect(
      resolveNavigationTarget(
        { kind: "settings", section: "devices" },
        makeContext(),
      ),
    ).toEqual({
      kind: "settings",
      destination: "settings",
      section: "devices",
    });
  });

  test("resolves settings target without a section", () => {
    expect(
      resolveNavigationTarget({ kind: "settings" }, makeContext()),
    ).toEqual({ kind: "settings", destination: "settings" });
  });

  test("normalizes an invalid runtime settings section to omitted", () => {
    expect(
      resolveNavigationTarget(
        { kind: "settings", section: "bogus" as never },
        makeContext(),
      ),
    ).toEqual({ kind: "settings", destination: "settings" });
  });

  test("does not mutate inputs", () => {
    const task = makeTask({ id: "task-1" });
    const context = makeContext({ tasks: [task] });
    resolveNavigationTarget({ kind: "task", taskId: "task-1", tab: "cards" }, context);
    expect(context.tasks).toEqual([task]);
    expect(context.availableProjectIds).toEqual(["proj-1", "proj-2"]);
  });
});

describe("reconcileTaskViewSelection", () => {
  const tasks = [
    makeTask({ id: "task-1", projectId: "proj-1", status: "open" }),
    makeTask({ id: "task-2", projectId: "proj-2", status: "active" }),
  ];

  test("returns same reference when selected task is visible", () => {
    const view: TaskViewSelection = {
      filter: "ready",
      selectedTaskId: "task-1",
      activeTab: "timeline",
    };
    const result = reconcileTaskViewSelection(view, {
      tasks,
      drones: [],
      projectFocus: null,
    });
    expect(result).toBe(view);
  });

  test("returns same reference when selection is null", () => {
    const view: TaskViewSelection = {
      filter: "blocked",
      selectedTaskId: null,
      activeTab: "cards",
    };
    const result = reconcileTaskViewSelection(view, {
      tasks,
      drones: [],
      projectFocus: "proj-1",
    });
    expect(result).toBe(view);
  });

  test("clears selection and resets activeTab when filter hides selected task", () => {
    const view: TaskViewSelection = {
      filter: "active",
      selectedTaskId: "task-1",
      activeTab: "timeline",
    };
    const result = reconcileTaskViewSelection(view, {
      tasks,
      drones: [],
      projectFocus: null,
    });
    expect(result).toEqual({
      filter: "active",
      selectedTaskId: null,
      activeTab: "overview",
    });
    expect(view.selectedTaskId).toBe("task-1");
  });

  test("clears selection and resets activeTab when project focus hides selected task", () => {
    const view: TaskViewSelection = {
      filter: "ready",
      selectedTaskId: "task-1",
      activeTab: "drones",
    };
    const result = reconcileTaskViewSelection(view, {
      tasks,
      drones: [],
      projectFocus: "proj-2",
    });
    expect(result).toEqual({
      filter: "ready",
      selectedTaskId: null,
      activeTab: "overview",
    });
  });

  test("clears selection when selected task is missing", () => {
    const view: TaskViewSelection = {
      filter: "ready",
      selectedTaskId: "missing",
      activeTab: "cards",
    };
    const result = reconcileTaskViewSelection(view, {
      tasks,
      drones: [],
      projectFocus: null,
    });
    expect(result).toEqual({
      filter: "ready",
      selectedTaskId: null,
      activeTab: "overview",
    });
  });

  test("preserves filter while resetting activeTab", () => {
    const view: TaskViewSelection = {
      filter: "blocked",
      selectedTaskId: "task-1",
      activeTab: "timeline",
    };
    const result = reconcileTaskViewSelection(view, {
      tasks,
      drones: [],
      projectFocus: null,
    });
    expect(result.filter).toBe("blocked");
    expect(result.activeTab).toBe("overview");
    expect(result.selectedTaskId).toBeNull();
  });
});
