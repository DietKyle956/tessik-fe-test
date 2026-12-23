import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  CardAuthor,
  CardStatus,
  type CardSnapshot,
} from "../contract/generated";
import type { CardEvidence } from "../cards/cardWire";
import { formatMessage, getMessage } from "../generated/messages";
import type { ProjectOption } from "../shell/shellData";
import {
  patchTasksViewState,
  type TasksViewState,
} from "../shell/viewState";
import TasksStage, { TaskDetailChrome } from "./TasksStage";
import { TaskCommandError } from "./taskWire";
import type {
  DroneRecord,
  TaskDataSource,
  TaskRecord,
  TaskTimelineEntry,
} from "./taskWire";

const PROJECTS: readonly ProjectOption[] = [
  { id: "p1", name: "Alpha" },
  { id: "p2", name: "Beta" },
];

function makeTask(
  overrides: Partial<TaskRecord> & { id: string; key: string; title: string },
): TaskRecord {
  return {
    projectId: "p1",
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
    createdAt: "2026-12-16T09:00:00.000Z",
    updatedAt: "2026-12-16T09:00:00.000Z",
    settledAt: null,
    ...overrides,
  };
}

function makeDrone(
  overrides: Partial<DroneRecord> & { id: string; taskId: string },
): DroneRecord {
  return {
    status: "running",
    modelRole: "builder",
    report: null,
    evidence: null,
    createdAt: "2026-12-16T09:30:00.000Z",
    updatedAt: "2026-12-16T09:35:00.000Z",
    ...overrides,
  };
}

function makeCard(
  overrides: Partial<CardSnapshot> & { id: string; title: string },
): CardSnapshot {
  return {
    author: CardAuthor.Mind,
    status: CardStatus.Open,
    currentRevisionId: "rev-1",
    actions: [],
    createdAt: "2026-12-16T10:00:00.000Z",
    updatedAt: "2026-12-16T10:00:00.000Z",
    ...overrides,
  };
}

function makeEvidence(): CardEvidence {
  return {
    whatChanged: "Updated the parser",
    verified: "Ran parser checks",
    risk: "Low risk",
    notDone: "Docs not updated",
    pictures: {
      before: [
        {
          artifactId: "pic-before",
          caption: "Before caption",
          alt: "Before image",
        },
      ],
      after: [
        {
          artifactId: "pic-after",
          caption: "After caption",
          alt: "After image",
          isNew: true,
        },
      ],
    },
    checks: [
      {
        name: "unit",
        status: "passed",
        summary: "12 tests",
        logArtifactId: "log-1",
      },
      { name: "lint", status: "failed" },
    ],
  };
}

function seedFilterTasks(): {
  ready: TaskRecord;
  active: TaskRecord;
  blocked: TaskRecord;
  closed: TaskRecord;
  drones: DroneRecord[];
} {
  const ready = makeTask({
    id: "task-ready",
    key: "TSK-1",
    title: "Ready task",
  });
  const active = makeTask({
    id: "task-active",
    key: "TSK-2",
    title: "Active task",
    status: "active",
  });
  const blocked = makeTask({
    id: "task-blocked",
    key: "TSK-3",
    title: "Blocked task",
    held: true,
  });
  const closed = makeTask({
    id: "task-closed",
    key: "TSK-4",
    title: "Closed task",
    status: "done",
    outcome: "done",
    settledAt: "2026-12-16T12:00:00.000Z",
  });
  const drones = [
    makeDrone({ id: "drone-active", taskId: active.id, status: "running" }),
  ];
  return { ready, active, blocked, closed, drones };
}

function makeTimelineEntry(
  overrides: Partial<TaskTimelineEntry> & {
    id: string;
    seq: number;
    type: string;
  },
): TaskTimelineEntry {
  return {
    taskId: "task-1",
    actorKind: "host",
    createdAt: "2026-12-16T10:00:00.000Z",
    summary: null,
    droneId: null,
    outcome: null,
    fromStatus: null,
    toStatus: null,
    ...overrides,
  };
}

interface StageElement {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}

function isStageElement(value: unknown): value is StageElement {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    "props" in value
  );
}

function findStageElement(
  node: unknown,
  predicate: (element: StageElement) => boolean,
): StageElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findStageElement(child, predicate);
      if (match !== null) {
        return match;
      }
    }
    return null;
  }
  if (!isStageElement(node)) {
    return null;
  }
  if (predicate(node)) {
    return node;
  }
  return findStageElement(node.props.children, predicate);
}

type TasksStageInput = Parameters<typeof TasksStage>[0];

function createTasksStageTestHarness() {
  interface HookSlot {
    value: unknown;
    deps?: readonly unknown[];
    cleanup?: () => void;
  }
  const slots: HookSlot[] = [];
  let cursor = 0;
  let pendingEffects: Array<{
    slot: HookSlot;
    create: () => void | (() => void);
  }> = [];
  type ReactInternals = {
    __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: {
      H: unknown;
    };
  };
  const reactInternals = React as unknown as ReactInternals;
  const internals =
    reactInternals.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

  const depsChanged = (
    previous: readonly unknown[] | undefined,
    next: readonly unknown[] | undefined,
  ): boolean => {
    if (previous === undefined || next === undefined) {
      return true;
    }
    if (previous.length !== next.length) {
      return true;
    }
    return previous.some((dep, index) => !Object.is(dep, next[index]));
  };

  function useStateImpl<T>(
    initial: T | (() => T),
  ): [T, (action: T | ((previous: T) => T)) => void] {
    const index = cursor++;
    let slot: HookSlot | undefined = slots[index];
    if (slot === undefined) {
      const value =
        typeof initial === "function" ? (initial as () => T)() : initial;
      slot = { value };
      slots[index] = slot;
    }
    const stateSlot = slot;
    const setState = (action: T | ((previous: T) => T)) => {
      const previous = stateSlot.value as T;
      const next =
        typeof action === "function"
          ? (action as (state: T) => T)(previous)
          : action;
      if (!Object.is(previous, next)) {
        stateSlot.value = next;
      }
    };
    return [stateSlot.value as T, setState];
  }

  function useRefImpl<T>(initial: T): { current: T } {
    const index = cursor++;
    let slot: HookSlot | undefined = slots[index];
    if (slot === undefined) {
      slot = { value: { current: initial } };
      slots[index] = slot;
    }
    return slot.value as { current: T };
  }

  function useMemoImpl<T>(factory: () => T, deps: readonly unknown[]): T {
    const index = cursor++;
    const slot: HookSlot | undefined = slots[index];
    if (slot === undefined || depsChanged(slot.deps, deps)) {
      const value = factory();
      slots[index] = { value, deps };
      return value;
    }
    return slot.value as T;
  }

  function useCallbackImpl<T>(callback: T, deps: readonly unknown[]): T {
    return useMemoImpl(() => callback, deps);
  }

  function useEffectImpl(
    create: () => void | (() => void),
    deps?: readonly unknown[],
  ): void {
    const index = cursor++;
    const previous: HookSlot | undefined = slots[index];
    const shouldRun =
      previous === undefined ||
      deps === undefined ||
      depsChanged(previous.deps, deps);
    if (!shouldRun) {
      return;
    }
    const slot = previous ?? { value: undefined };
    slot.deps = deps;
    slots[index] = slot;
    pendingEffects.push({ slot, create });
  }

  const dispatcher = {
    useState: useStateImpl,
    useRef: useRefImpl,
    useMemo: useMemoImpl,
    useCallback: useCallbackImpl,
    useEffect: useEffectImpl,
    useLayoutEffect: useEffectImpl,
  };

  function render(props: TasksStageInput): unknown {
    cursor = 0;
    pendingEffects = [];
    const previousDispatcher = internals.H;
    internals.H = dispatcher;
    let tree: unknown;
    try {
      tree = TasksStage(props);
    } finally {
      internals.H = previousDispatcher;
    }
    const effects = pendingEffects;
    pendingEffects = [];
    for (const entry of effects) {
      if (typeof entry.slot.cleanup === "function") {
        entry.slot.cleanup();
      }
      const cleanup = entry.create();
      entry.slot.cleanup = typeof cleanup === "function" ? cleanup : undefined;
    }
    return tree;
  }

  function unmount(): void {
    for (const slot of slots) {
      if (typeof slot.cleanup === "function") {
        slot.cleanup();
        slot.cleanup = undefined;
      }
    }
  }

  return { render, unmount };
}

describe("TasksStage list and filters", () => {
  test("defaults to Ready with filter tabs, counts, and task button metadata", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[ready, active, blocked, closed]}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId={ready.id}
      />,
    );

    for (const [filter, messageId] of [
      ["ready", "tasks.filter.ready"],
      ["active", "tasks.filter.active"],
      ["blocked", "tasks.filter.blocked"],
      ["closed", "tasks.filter.closed"],
    ] as const) {
      expect(html).toContain(`data-task-filter="${filter}"`);
      expect(html).toContain(getMessage(messageId));
    }
    expect(html).toMatch(
      /<button(?=[^>]*data-task-filter="ready")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-filter="active")(?=[^>]*aria-pressed="false")[^>]*>/,
    );
    expect(html).toContain('data-tasks-list=""');
    expect(html).toMatch(
      new RegExp(
        `<aside(?=[^>]*class="tasks-list-pane")(?=[^>]*aria-label="${getMessage("tasks.list.region")}")[^>]*>`,
      ),
    );
    const filtersStart = html.indexOf('<div class="tasks-filters"');
    const asideStart = html.indexOf('<aside class="tasks-list-pane"');
    expect(filtersStart).toBeGreaterThanOrEqual(0);
    expect(asideStart).toBeGreaterThan(filtersStart);
    const filtersEnd = html.indexOf("</div>", filtersStart);
    const filtersHtml = html.slice(filtersStart, filtersEnd);
    expect(filtersHtml).toContain(getMessage("tasks.filter.label"));
    expect(filtersHtml).toContain("data-task-filter=");
    const listEnd = html.indexOf("</aside>", asideStart);
    const listPaneHtml = html.slice(asideStart, listEnd);
    expect(listPaneHtml).not.toContain("tasks-filters");
    expect(listPaneHtml).not.toContain("data-task-filter=");
    expect(html).toContain('data-task-id="task-ready"');
    expect(html).toContain('data-task-key="TSK-1"');
    expect(html).toContain('data-task-status="open"');
    expect(html).toContain('data-task-filter-state="ready"');
    expect(html).toMatch(
      /<button(?=[^>]*data-task-id="task-ready")(?=[^>]*aria-current="true")[^>]*>/,
    );
    expect(html).not.toContain('data-task-id="task-active"');
    expect(html).not.toContain('data-task-id="task-blocked"');
    expect(html).not.toContain('data-task-id="task-closed"');
    expect(html).toContain(getMessage("tasks.ready"));
    expect(html).toContain(getMessage("tasks.status.open"));
  });

  test("each initial filter shows only its matching tasks", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const tasks = [ready, active, blocked, closed];

    const activeHtml = renderToStaticMarkup(
      <TasksStage
        tasks={tasks}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="active"
      />,
    );
    expect(activeHtml).toContain('data-task-id="task-active"');
    expect(activeHtml).not.toContain('data-task-id="task-ready"');
    expect(activeHtml).toContain('data-task-filter-state="active"');

    const blockedHtml = renderToStaticMarkup(
      <TasksStage
        tasks={tasks}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="blocked"
      />,
    );
    expect(blockedHtml).toContain('data-task-id="task-blocked"');
    expect(blockedHtml).not.toContain('data-task-id="task-active"');
    expect(blockedHtml).toContain('data-task-filter-state="blocked"');
    expect(blockedHtml).toContain(getMessage("tasks.blocked"));

    const closedHtml = renderToStaticMarkup(
      <TasksStage
        tasks={tasks}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="closed"
      />,
    );
    expect(closedHtml).toContain('data-task-id="task-closed"');
    expect(closedHtml).not.toContain('data-task-id="task-blocked"');
    expect(closedHtml).toContain('data-task-filter-state="closed"');
    expect(closedHtml).toContain(getMessage("tasks.status.done"));
  });

  test("project focus filters tasks and shows the quiet project empty state", () => {
    const alphaTask = makeTask({
      id: "alpha-task",
      key: "ALP-1",
      title: "Alpha task",
      projectId: "p1",
    });
    const betaTask = makeTask({
      id: "beta-task",
      key: "BET-1",
      title: "Beta task",
      projectId: "p2",
    });

    const focusedHtml = renderToStaticMarkup(
      <TasksStage
        tasks={[alphaTask, betaTask]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus="p1"
      />,
    );
    expect(focusedHtml).toContain('data-task-id="alpha-task"');
    expect(focusedHtml).not.toContain('data-task-id="beta-task"');

    const emptyHtml = renderToStaticMarkup(
      <TasksStage
        tasks={[alphaTask]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus="p2"
      />,
    );
    expect(emptyHtml).toContain(
      `<p class="shell-stage-empty" data-stage-empty="" data-tasks-list-empty="scope">${getMessage("shell.stage.tasks.empty")}</p>`,
    );
  });

  test("initialSelectedTaskId selects the matching filter and opens its overview", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const tasks = [ready, active, blocked, closed];

    const closedHtml = renderToStaticMarkup(
      <TasksStage
        tasks={tasks}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId={closed.id}
      />,
    );

    expect(closedHtml).toMatch(
      /<button(?=[^>]*data-task-filter="closed")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(closedHtml).toContain('data-task-id="task-closed"');
    expect(closedHtml).toContain('data-task-detail=""');
    expect(closedHtml).toContain('data-task-panel="overview"');
    expect(closedHtml).toContain(
      `<h2 class="tasks-detail-title">${closed.title}</h2>`,
    );
    expect(closedHtml).not.toContain("tasks-overview-title");

    const activeHtml = renderToStaticMarkup(
      <TasksStage
        tasks={tasks}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId={active.id}
      />,
    );

    expect(activeHtml).toMatch(
      /<button(?=[^>]*data-task-filter="active")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(activeHtml).toContain('data-task-id="task-active"');
    expect(activeHtml).toContain('data-task-detail=""');
    expect(activeHtml).toContain(
      `<h2 class="tasks-detail-title">${active.title}</h2>`,
    );
    expect(activeHtml).not.toContain("tasks-overview-title");
  });

  test("shows the filter empty state and the select hint when nothing is selected", () => {
    const closed = makeTask({
      id: "only-closed",
      key: "TSK-9",
      title: "Closed only",
      status: "dropped",
      outcome: "dropped",
    });
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[closed]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="ready"
      />,
    );

    expect(html).toContain(
      `<p class="shell-stage-empty" data-stage-empty="" data-tasks-list-empty="filter">${getMessage("tasks.list.empty")}</p>`,
    );
    expect(html).toContain(getMessage("tasks.list.selectHint"));
    expect(html).not.toContain('data-task-detail=""');
  });

  test("filter empty message and select hint live in distinct panes and render once", () => {
    const closed = makeTask({
      id: "only-closed",
      key: "TSK-9",
      title: "Closed only",
      status: "dropped",
      outcome: "dropped",
    });
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[closed]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="ready"
      />,
    );

    expect(html).toContain('data-tasks-list-pane=""');
    expect(html).toContain('data-tasks-detail-pane=""');

    const listStart = html.indexOf('<aside class="tasks-list-pane"');
    const listEnd = html.indexOf("</aside>", listStart);
    const detailStart = html.indexOf(
      '<div class="tasks-detail-pane" data-tasks-detail-pane="">',
    );
    expect(listStart).toBeGreaterThanOrEqual(0);
    expect(listEnd).toBeGreaterThan(listStart);
    expect(detailStart).toBeGreaterThan(listEnd);

    const listPaneHtml = html.slice(listStart, listEnd);
    const detailPaneHtml = html.slice(detailStart);
    const listEmpty = getMessage("tasks.list.empty");
    const selectHint = getMessage("tasks.list.selectHint");

    expect(listPaneHtml).toContain('data-tasks-list-empty="filter"');
    expect(listPaneHtml).toContain(listEmpty);
    expect(listPaneHtml).not.toContain(selectHint);
    expect(detailPaneHtml).toContain('data-task-select-hint=""');
    expect(detailPaneHtml).toContain(selectHint);
    expect(detailPaneHtml).not.toContain(listEmpty);
    expect(detailPaneHtml).not.toContain("data-tasks-list-empty=");
    expect(html.split(listEmpty).length - 1).toBe(1);
    expect(html.split(selectHint).length - 1).toBe(1);
    expect(html).not.toContain('data-task-detail=""');
  });

  test("project focus empty state lives in the list pane with scope marker and preserves detail title hierarchy", () => {
    const alphaTask = makeTask({
      id: "alpha-task",
      key: "ALP-1",
      title: "Alpha task",
      projectId: "p1",
    });
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[alphaTask]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus="p2"
      />,
    );

    const listStart = html.indexOf('<aside class="tasks-list-pane"');
    const listEnd = html.indexOf("</aside>", listStart);
    const detailStart = html.indexOf(
      '<div class="tasks-detail-pane" data-tasks-detail-pane="">',
    );
    const listPaneHtml = html.slice(listStart, listEnd);
    const detailPaneHtml = html.slice(detailStart);
    const scopeEmpty = getMessage("shell.stage.tasks.empty");

    expect(listPaneHtml).toContain('data-tasks-list-empty="scope"');
    expect(listPaneHtml).toContain(scopeEmpty);
    expect(listPaneHtml).not.toContain('data-tasks-list-empty="filter"');
    expect(detailPaneHtml).toContain('data-task-select-hint=""');
    expect(detailPaneHtml).not.toContain(scopeEmpty);
    expect(html.split(scopeEmpty).length - 1).toBe(1);
  });

  test("detail title is the single h2 with tasks-detail-title class", () => {
    const task = makeTask({
      id: "title-task",
      key: "TSK-3",
      title: "Title hierarchy",
    });
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[task]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId={task.id}
      />,
    );

    expect(html).toContain(
      `<h2 class="tasks-detail-title">${task.title}</h2>`,
    );
    expect(html).not.toContain("tasks-overview-title");
    expect(html.split('class="tasks-detail-title"').length - 1).toBe(1);
  });

  test("selected task outside project focus renders the select hint and no detail", () => {
    const alpha = makeTask({
      id: "alpha-task",
      key: "TSK-1",
      title: "Alpha task",
      projectId: "p1",
    });
    const beta = makeTask({
      id: "beta-task",
      key: "TSK-2",
      title: "Beta task",
      projectId: "p2",
    });
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[alpha, beta]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus="p1"
        initialSelectedTaskId={beta.id}
      />,
    );

    expect(html).toContain('data-task-select-hint=""');
    expect(html).not.toContain('data-task-detail=""');
    expect(html).not.toContain('data-task-selected=""');
    expect(html).not.toContain('aria-current="true"');
  });

  test("nonexistent initial selection renders the select hint and no detail", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[ready, active, blocked, closed]}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId="missing-task"
      />,
    );

    expect(html).toContain('data-task-select-hint=""');
    expect(html).not.toContain('data-task-detail=""');
    expect(html).not.toContain('aria-current="true"');
  });

  test("controlled viewState overrides initial filter, selection, and tab", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const viewState: TasksViewState = {
      filter: "closed",
      selectedTaskId: closed.id,
      activeTab: "drones",
    };
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[ready, active, blocked, closed]}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="ready"
        initialSelectedTaskId={ready.id}
        initialTab="overview"
        viewState={viewState}
      />,
    );

    expect(html).toMatch(
      /<button(?=[^>]*data-task-filter="closed")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-filter="ready")(?=[^>]*aria-pressed="false")[^>]*>/,
    );
    expect(html).toContain('data-task-detail=""');
    expect(html).toContain('data-task-panel="drones"');
    expect(html).toContain(
      `<h2 class="tasks-detail-title">${closed.title}</h2>`,
    );
    expect(html).toContain(`data-task-id="${closed.id}"`);
    expect(html).not.toContain(`data-task-id="${ready.id}"`);
  });

  test("controlled viewState with null selection keeps its filter and shows the select hint", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const viewState: TasksViewState = {
      filter: "ready",
      selectedTaskId: null,
      activeTab: "overview",
    };
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[ready, active, blocked, closed]}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="closed"
        initialSelectedTaskId={active.id}
        viewState={viewState}
      />,
    );

    expect(html).toMatch(
      /<button(?=[^>]*data-task-filter="ready")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-filter="closed")(?=[^>]*aria-pressed="false")[^>]*>/,
    );
    expect(html).toContain('data-task-select-hint=""');
    expect(html).not.toContain('data-task-detail=""');
    expect(html).not.toContain('data-task-selected=""');
  });

  test("changing the controlled filter clears hidden selection and resets the tab in one patch", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const tasks = [ready, active, blocked, closed];
    let viewState: TasksViewState = {
      filter: "active",
      selectedTaskId: active.id,
      activeTab: "drones",
    };
    const patches: Array<Partial<TasksViewState>> = [];
    const harness = createTasksStageTestHarness();
    const renderStage = () =>
      harness.render({
        tasks,
        drones,
        cards: [],
        projects: PROJECTS,
        projectFocus: null,
        viewState,
        onViewStateChange: (patch) => {
          patches.push(patch);
          viewState = patchTasksViewState(viewState, patch);
        },
      });

    const tree = renderStage();
    expect(patches).toEqual([]);
    const filterButton = findStageElement(
      tree,
      (element) =>
        element.type === "button" &&
        element.props["data-task-filter"] === "ready",
    );
    expect(filterButton).not.toBeNull();
    const onClick = filterButton?.props.onClick;
    expect(typeof onClick).toBe("function");
    (onClick as () => void)();

    expect(patches).toEqual([
      { filter: "ready", selectedTaskId: null, activeTab: "overview" },
    ]);
    renderStage();
    expect(patches.length).toBe(1);

    const html = renderToStaticMarkup(
      <TasksStage
        tasks={tasks}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        viewState={viewState}
      />,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-filter="ready")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(html).toContain('data-task-select-hint=""');
    expect(html).not.toContain('data-task-detail=""');
  });

  test("changing project focus clears hidden controlled selection and resets the tab while preserving the filter", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const tasks = [ready, active, blocked, closed];
    let viewState: TasksViewState = {
      filter: "active",
      selectedTaskId: active.id,
      activeTab: "timeline",
    };
    const patches: Array<Partial<TasksViewState>> = [];
    const harness = createTasksStageTestHarness();
    const renderStage = (projectFocus: string) =>
      harness.render({
        tasks,
        drones,
        cards: [],
        projects: PROJECTS,
        projectFocus,
        viewState,
        onViewStateChange: (patch) => {
          patches.push(patch);
          viewState = patchTasksViewState(viewState, patch);
        },
      });

    renderStage("p1");
    expect(patches).toEqual([]);
    renderStage("p2");
    expect(patches).toEqual([
      { selectedTaskId: null, activeTab: "overview" },
    ]);
    expect(viewState.filter).toBe("active");
    renderStage("p2");
    expect(patches.length).toBe(1);

    const html = renderToStaticMarkup(
      <TasksStage
        tasks={tasks}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus="p2"
        viewState={viewState}
      />,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-filter="active")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(html).toContain('data-task-select-hint=""');
    expect(html).not.toContain('data-task-detail=""');
  });

  test("controlled task selection, tab change, and back emit expected patches", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const tasks = [ready, active, blocked, closed];
    let viewState: TasksViewState = {
      filter: "ready",
      selectedTaskId: null,
      activeTab: "overview",
    };
    const patches: Array<Partial<TasksViewState>> = [];
    const harness = createTasksStageTestHarness();
    const renderStage = () =>
      harness.render({
        tasks,
        drones,
        cards: [],
        projects: PROJECTS,
        projectFocus: null,
        viewState,
        onViewStateChange: (patch) => {
          patches.push(patch);
          viewState = patchTasksViewState(viewState, patch);
        },
      });

    let tree = renderStage();
    expect(patches).toEqual([]);
    const taskButton = findStageElement(
      tree,
      (element) =>
        element.type === "button" &&
        element.props["data-task-id"] === ready.id,
    );
    expect(taskButton).not.toBeNull();
    const onClick = taskButton?.props.onClick;
    expect(typeof onClick).toBe("function");
    (onClick as () => void)();
    expect(patches).toEqual([
      { selectedTaskId: ready.id, activeTab: "overview" },
    ]);

    tree = renderStage();
    expect(patches.length).toBe(1);
    let chrome = findStageElement(
      tree,
      (element) => element.type === TaskDetailChrome,
    );
    expect(chrome).not.toBeNull();
    const onTabChange = chrome?.props.onTabChange;
    expect(typeof onTabChange).toBe("function");
    (onTabChange as (tab: "cards") => void)("cards");
    expect(patches[1]).toEqual({ activeTab: "cards" });
    expect(patches.length).toBe(2);

    tree = renderStage();
    chrome = findStageElement(
      tree,
      (element) => element.type === TaskDetailChrome,
    );
    expect(chrome).not.toBeNull();
    const onBack = chrome?.props.onBack;
    expect(typeof onBack).toBe("function");
    (onBack as () => void)();
    expect(patches[2]).toEqual({
      selectedTaskId: null,
      activeTab: "overview",
    });
    expect(patches.length).toBe(3);
    renderStage();
    expect(patches.length).toBe(3);

    const html = renderToStaticMarkup(
      <TasksStage
        tasks={tasks}
        drones={drones}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        viewState={viewState}
      />,
    );
    expect(html).toContain('data-task-select-hint=""');
    expect(html).not.toContain('data-task-detail=""');
  });

  test("remount with persisted controlled viewState restores filter, selection, and tab", () => {
    const { ready, active, blocked, closed, drones } = seedFilterTasks();
    const tasks = [ready, active, blocked, closed];
    const viewState: TasksViewState = {
      filter: "closed",
      selectedTaskId: closed.id,
      activeTab: "cards",
    };
    for (let mount = 0; mount < 2; mount += 1) {
      const html = renderToStaticMarkup(
        <TasksStage
          tasks={tasks}
          drones={drones}
          cards={[]}
          projects={PROJECTS}
          projectFocus={null}
          initialFilter="ready"
          initialSelectedTaskId={ready.id}
          initialTab="overview"
          viewState={viewState}
        />,
      );
      expect(html).toMatch(
        /<button(?=[^>]*data-task-filter="closed")(?=[^>]*aria-pressed="true")[^>]*>/,
      );
      expect(html).toMatch(
        /<button(?=[^>]*data-task-filter="ready")(?=[^>]*aria-pressed="false")[^>]*>/,
      );
      expect(html).toContain(`data-task-id="${closed.id}"`);
      expect(html).toContain('data-task-detail=""');
      expect(html).toContain('data-task-panel="cards"');
      expect(html).toContain(
        `<h2 class="tasks-detail-title">${closed.title}</h2>`,
      );
    }
  });
});

describe("TaskDetailChrome overview", () => {
  test("renders key, title, status, description, blocked readiness, parent, children, links, repo, and Curved note", () => {
    const parent = makeTask({
      id: "parent",
      key: "TSK-0",
      title: "Parent task",
    });
    const blocker = makeTask({
      id: "blocker",
      key: "TSK-1",
      title: "Blocker task",
    });
    const target = makeTask({
      id: "target",
      key: "TSK-2",
      title: "Blocked target",
      description: "Do the thing",
      held: true,
      parentId: parent.id,
      repoName: "tessik-fe",
      repoId: "repo-1",
      curvedLinked: true,
      curvedStatus: "in_progress",
    });
    const child = makeTask({
      id: "child",
      key: "TSK-3",
      title: "Child task",
      parentId: target.id,
    });
    const downstream = makeTask({
      id: "downstream",
      key: "TSK-4",
      title: "Downstream task",
    });
    const related = makeTask({
      id: "related",
      key: "TSK-5",
      title: "Related task",
    });
    const linkedTarget: TaskRecord = {
      ...target,
      links: [
        {
          id: "l-block-in",
          kind: "blocks",
          subjectTaskId: blocker.id,
          objectTaskId: target.id,
        },
        {
          id: "l-block-out",
          kind: "blocks",
          subjectTaskId: target.id,
          objectTaskId: downstream.id,
        },
        {
          id: "l-related",
          kind: "related",
          subjectTaskId: target.id,
          objectTaskId: related.id,
        },
      ],
    };
    const allTasks = [parent, blocker, linkedTarget, child, downstream, related];

    const html = renderToStaticMarkup(
      <TasksStage
        tasks={allTasks}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId={linkedTarget.id}
      />,
    );

    expect(html).toContain('data-task-detail=""');
    expect(html).toContain(`aria-label="${getMessage("tasks.detail.region")}"`);
    expect(html).toContain('data-task-panel="overview"');
    expect(html).toContain('data-task-overview=""');
    expect(html).toMatch(
      /<div(?=[^>]*data-task-overview="")(?=[^>]*role="region")[^>]*>/,
    );
    expect(html).toContain('data-task-field="key"');
    expect(html).toContain("TSK-2");
    expect(html).toContain("Blocked target");
    expect(html).toContain('data-task-field="status"');
    expect(html).toContain(getMessage("tasks.status.open"));
    expect(html).toContain('data-task-field="description"');
    expect(html).toContain("Do the thing");
    expect(html).toContain('data-task-field="readiness"');
    expect(html).toContain(getMessage("tasks.blocked"));
    expect(html).toContain(getMessage("tasks.overview.hold"));
    expect(html).toContain(
      formatMessage("tasks.overview.waitingOn", {
        task: `${blocker.key} ${blocker.title}`,
      }),
    );
    expect(html).toContain('data-task-field="parent"');
    expect(html).toContain(`data-task-parent-id="${parent.id}"`);
    expect(html).toContain('data-task-field="children"');
    expect(html).toContain(`data-task-child-id="${child.id}"`);
    expect(html).toContain('data-task-field="links"');
    expect(html).toContain(getMessage("tasks.link.blocks"));
    expect(html).toContain(getMessage("tasks.link.blockedBy"));
    expect(html).toContain(getMessage("tasks.link.related"));
    expect(html).toContain(`${downstream.key} ${downstream.title}`);
    expect(html).toContain(`${related.key} ${related.title}`);
    expect(html).toContain('data-task-field="repo"');
    expect(html).toContain("tessik-fe");
    expect(html).toContain('data-task-field="curvedStatus"');
    expect(html).toContain(getMessage("tasks.overview.curvedStatus"));
    expect(html).toContain("in_progress");
    expect(html).toContain(getMessage("tasks.overview.curvedReadOnly"));

    const overviewStart = html.indexOf('data-task-overview=""');
    const overviewEnd = html.indexOf('data-task-actions=""', overviewStart);
    const overviewHtml = html.slice(
      overviewStart,
      overviewEnd === -1 ? undefined : overviewEnd,
    );
    expect(html).toContain(
      `<h2 class="tasks-detail-title">${target.title}</h2>`,
    );
    expect(html).not.toContain("tasks-overview-title");
    expect(html).not.toMatch(/<h[56]\b/);
    expect(overviewHtml).not.toContain("<h1");
    expect(overviewHtml).not.toContain("<input");
    expect(overviewHtml).not.toContain("<select");
    expect(overviewHtml).not.toContain("<textarea");
    expect(html).not.toContain("draggable");
  });

  test("renders outcome, settled time, summary, and no actions for a terminal task", () => {
    const done = makeTask({
      id: "done-task",
      key: "TSK-7",
      title: "Finished task",
      status: "done",
      outcome: "done",
      summary: "Finished the work",
      settledAt: "2026-12-16T12:30:00.000Z",
    });
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[done]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="closed"
        initialSelectedTaskId={done.id}
      />,
    );

    expect(html).toContain('data-task-field="outcome"');
    expect(html).toContain(getMessage("tasks.overview.outcome"));
    expect(html).toContain(getMessage("tasks.status.done"));
    expect(html).toContain('data-task-field="summary"');
    expect(html).toContain(getMessage("tasks.overview.summary"));
    expect(html).toContain("Finished the work");
    expect(html).toContain('data-task-settled=""');
    expect(html).toContain(getMessage("tasks.overview.settled"));
    expect(html).not.toContain('data-task-actions=""');
    expect(html).not.toContain('data-task-settle-done=""');
    expect(html).not.toContain('data-task-steer-submit=""');
  });

  test("renders Reason and the empty description fallback for a dropped task", () => {
    const dropped = makeTask({
      id: "dropped-task",
      key: "TSK-8",
      title: "Dropped task",
      status: "dropped",
      outcome: "dropped",
      summary: "No longer needed",
    });
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[dropped]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="closed"
        initialSelectedTaskId={dropped.id}
      />,
    );

    expect(html).toContain('data-task-field="reason"');
    expect(html).toContain(getMessage("tasks.overview.reason"));
    expect(html).toContain("No longer needed");
    expect(html).toContain(getMessage("tasks.overview.descriptionEmpty"));
  });
});

describe("TaskDetailChrome tabs and panels", () => {
  test("renders exactly four tabs and no Files tab anywhere", () => {
    const task = makeTask({ id: "task-1", key: "TSK-1", title: "Task" });
    const html = renderToStaticMarkup(
      <TaskDetailChrome
        task={task}
        allTasks={[task]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        activeTab="overview"
      />,
    );

    expect(html.match(/data-task-tab=/g)?.length).toBe(4);
    for (const [tab, messageId] of [
      ["overview", "tasks.tab.overview"],
      ["timeline", "tasks.tab.timeline"],
      ["cards", "tasks.tab.cards"],
      ["drones", "tasks.tab.drones"],
    ] as const) {
      expect(html).toContain(`data-task-tab="${tab}"`);
      expect(html).toContain(getMessage(messageId));
    }
    expect(html).not.toContain('data-task-tab="files"');
    expect(html).not.toContain("data-task-files");
    expect(html).not.toContain(">Files<");
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toMatch(
      /<button(?=[^>]*data-task-tab="overview")(?=[^>]*tabindex="0")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-tab="timeline")(?=[^>]*tabindex="-1")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-tab="cards")(?=[^>]*tabindex="-1")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-tab="drones")(?=[^>]*tabindex="-1")[^>]*>/,
    );
  });

  test("timeline renders entries, status transfer, actor labels, and loading/error/empty states", () => {
    const task = makeTask({ id: "task-1", key: "TSK-1", title: "Task" });
    const timeline: TaskTimelineEntry[] = [
      makeTimelineEntry({
        id: "ev-1",
        seq: 1,
        type: "task_created",
        actorKind: "host",
        summary: "Created the task",
      }),
      makeTimelineEntry({
        id: "ev-2",
        seq: 2,
        type: "task_status_changed",
        actorKind: "mind",
        fromStatus: "open",
        toStatus: "active",
      }),
      makeTimelineEntry({
        id: "ev-3",
        seq: 3,
        type: "mystery_event",
        actorKind: "drone",
      }),
      makeTimelineEntry({
        id: "ev-4",
        seq: 4,
        type: "task_created",
        actorKind: "citizen",
      }),
      makeTimelineEntry({
        id: "ev-5",
        seq: 5,
        type: "task_created",
        actorKind: "mystery",
      }),
    ];
    const baseProps = {
      task,
      allTasks: [task],
      drones: [] as readonly DroneRecord[],
      cards: [] as readonly CardSnapshot[],
      projects: PROJECTS,
      activeTab: "timeline" as const,
    };

    const html = renderToStaticMarkup(
      <TaskDetailChrome {...baseProps} timeline={timeline} />,
    );
    expect(html).toContain('data-task-panel="timeline"');
    expect(html).toContain('data-task-timeline=""');
    expect(html).toMatch(
      /<div(?=[^>]*data-task-timeline-region="")(?=[^>]*role="region")(?=[^>]*aria-label="[^"]+")[^>]*>/,
    );
    expect(html).toContain(`aria-label="${getMessage("tasks.timeline.region")}"`);
    expect(html).toContain('data-timeline-seq="1"');
    expect(html).toContain('data-timeline-seq="2"');
    expect(html).toContain('data-timeline-seq="3"');
    expect(html).toContain('data-timeline-seq="4"');
    expect(html).toContain('data-timeline-seq="5"');
    expect(html).toContain('data-timeline-actor="host"');
    expect(html).toContain('data-timeline-actor="mind"');
    expect(html).toContain('data-timeline-actor="drone"');
    expect(html).toContain('data-timeline-actor="citizen"');
    expect(html).toContain('data-timeline-actor="mystery"');
    expect(html).toContain('dateTime="2026-12-16T10:00:00.000Z"');
    expect(html).toContain(getMessage("tasks.timeline.kind.task_created"));
    expect(html).toContain(
      getMessage("tasks.timeline.kind.task_status_changed"),
    );
    expect(html).toContain(getMessage("tasks.timeline.kind.other"));
    expect(html).toContain("Created the task");
    expect(html).toContain(`>${getMessage("speakers.host")}<`);
    expect(html).toContain(`>${getMessage("speakers.mind")}<`);
    expect(html).toContain(`>${getMessage("speakers.drone")}<`);
    expect(html).toContain(`>${getMessage("speakers.citizen")}<`);
    expect(html).toContain(`>${getMessage("speakers.other")}<`);
    expect(html).not.toMatch(/>host</);
    expect(html).not.toMatch(/>mind</);
    expect(html).not.toMatch(/>citizen</);
    expect(html).not.toMatch(/>mystery</);
    expect(html).toContain(
      formatMessage("tasks.timeline.statusChange", {
        from: getMessage("tasks.status.open"),
        to: getMessage("tasks.status.active"),
      }),
    );

    const loadingHtml = renderToStaticMarkup(
      <TaskDetailChrome {...baseProps} timelineLoading={true} />,
    );
    expect(loadingHtml).toContain(getMessage("tasks.timeline.loading"));

    const errorHtml = renderToStaticMarkup(
      <TaskDetailChrome {...baseProps} timelineError={true} />,
    );
    expect(errorHtml).toContain(getMessage("tasks.timeline.error"));
    expect(errorHtml).toContain('data-task-timeline-retry=""');
    expect(errorHtml).toContain(getMessage("tasks.timeline.retry"));

    const emptyHtml = renderToStaticMarkup(
      <TaskDetailChrome {...baseProps} timeline={[]} />,
    );
    expect(emptyHtml).toContain(getMessage("tasks.timeline.empty"));
  });

  test("cards render open cards first, history toggle state, kinds, and empty state", () => {
    const task = makeTask({ id: "task-1", key: "TSK-1", title: "Task" });
    const openNote = makeCard({
      id: "open-note",
      taskId: task.id,
      title: "Open note",
      actions: [],
    });
    const openDecision = makeCard({
      id: "open-decision",
      taskId: task.id,
      title: "Open decision",
      actions: [{ id: "act-1", label: "Approve" }],
    });
    const historyCard = makeCard({
      id: "history-card",
      taskId: task.id,
      title: "Past card",
      status: CardStatus.Answered,
      answeredAt: "2026-12-17T10:00:00.000Z",
      actions: [],
    });

    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[task]}
        drones={[]}
        cards={[historyCard, openDecision, openNote]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId={task.id}
        initialTab="cards"
        initialCardsHistoryOpen={true}
      />,
    );

    expect(html).toContain('data-task-panel="cards"');
    expect(html).toMatch(
      /<div(?=[^>]*data-task-cards-region="")(?=[^>]*role="region")[^>]*>/,
    );
    expect(html).toContain('data-task-cards-open=""');
    expect(html).toContain('data-task-cards-history=""');
    expect(html).toContain('data-task-cards-history-toggle=""');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain(getMessage("cards.history.hide"));
    expect(html).toContain(getMessage("cards.kind.note"));
    expect(html).toContain(getMessage("cards.kind.decision"));
    expect(html).toContain(getMessage("cards.status.answered"));
    expect(html).toContain('data-task-scoped-card="open-note"');
    expect(html).toContain('data-task-scoped-card="history-card"');
    const openIndex = html.indexOf('data-task-cards-open=""');
    const historyIndex = html.indexOf('data-task-cards-history=""');
    expect(openIndex).toBeGreaterThan(-1);
    expect(historyIndex).toBeGreaterThan(openIndex);
    expect(html.indexOf("Open note")).toBeLessThan(html.indexOf("Past card"));
    expect(html.indexOf("Open decision")).toBeLessThan(
      html.indexOf("Past card"),
    );

    const onlyHistoryHtml = renderToStaticMarkup(
      <TasksStage
        tasks={[task]}
        drones={[]}
        cards={[historyCard]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId={task.id}
        initialTab="cards"
      />,
    );
    expect(onlyHistoryHtml).toContain('data-task-cards-history-toggle=""');
    expect(onlyHistoryHtml).toContain('aria-pressed="false"');
    expect(onlyHistoryHtml).toContain(getMessage("cards.history.show"));
    expect(onlyHistoryHtml).not.toContain("Past card");

    const emptyHtml = renderToStaticMarkup(
      <TasksStage
        tasks={[task]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId={task.id}
        initialTab="cards"
      />,
    );
    expect(emptyHtml).toContain(getMessage("tasks.cards.empty"));
  });

  test("drones render attempt, status, role, report, evidence, artifacts, and read-only transcript", () => {
    const task = makeTask({ id: "task-1", key: "TSK-1", title: "Task" });
    const drone = makeDrone({
      id: "drone-1",
      taskId: task.id,
      status: "done",
      modelRole: "builder",
      report: "Built the parser",
      evidence: makeEvidence(),
    });
    const html = renderToStaticMarkup(
      <TaskDetailChrome
        task={task}
        allTasks={[task]}
        drones={[drone]}
        cards={[]}
        projects={PROJECTS}
        activeTab="drones"
        artifactUrls={{
          "pic-before": "blob:before",
          "pic-after": "blob:after",
        }}
        transcripts={{
          "drone-1": {
            open: true,
            loading: false,
            error: false,
            loaded: true,
            entries: [
              {
                id: "tr-1",
                role: "user",
                text: "Hello there",
                createdAt: "2026-12-16T10:00:00.000Z",
              },
              {
                id: "tr-2",
                role: "assistant",
                text: "Assistant reply",
                createdAt: "2026-12-16T10:01:00.000Z",
              },
              {
                id: "tr-3",
                role: "drone",
                text: "Drone report",
                createdAt: "2026-12-16T10:02:00.000Z",
              },
              {
                id: "tr-4",
                role: "tool",
                text: "Tool output",
                createdAt: "2026-12-16T10:03:00.000Z",
              },
              {
                id: "tr-5",
                role: "system",
                text: "System notice",
                createdAt: null,
              },
              {
                id: "tr-6",
                role: "weird",
                text: "Unknown output",
                createdAt: null,
              },
            ],
          },
        }}
      />,
    );

    expect(html).toContain('data-task-panel="drones"');
    expect(html).toMatch(
      /<div(?=[^>]*data-task-drones-region="")(?=[^>]*role="region")[^>]*>/,
    );
    expect(html).toContain('data-drone-id="drone-1"');
    expect(html).toContain('data-drone-status="done"');
    expect(html).toContain(
      formatMessage("tasks.drones.attempt", { number: 1 }),
    );
    expect(html).toContain(getMessage("tasks.drones.status.done"));
    expect(html).toContain(getMessage("tasks.drones.role"));
    expect(html).toContain("builder");
    expect(html).toContain(getMessage("tasks.drones.report"));
    expect(html).toContain("Built the parser");
    expect(html).toContain(getMessage("cards.evidence.heading"));
    expect(html).toContain(getMessage("cards.evidence.whatChanged"));
    expect(html).toContain("Updated the parser");
    expect(html).toContain(getMessage("cards.evidence.verified"));
    expect(html).toContain(getMessage("cards.evidence.risk"));
    expect(html).toContain(getMessage("cards.evidence.notDone"));
    expect(html).toContain(getMessage("cards.checks.heading"));
    expect(html).toContain(getMessage("cards.checks.status.passed"));
    expect(html).toContain(getMessage("cards.checks.status.failed"));
    expect(html).toContain('data-check-status="passed"');
    expect(html).toContain(getMessage("cards.evidence.pictures"));
    expect(html).toContain(getMessage("cards.evidence.before"));
    expect(html).toContain(getMessage("cards.evidence.after"));
    expect(html).toContain('alt="Before image"');
    expect(html).toContain('alt="After image"');
    expect(html).toContain('src="blob:before"');
    expect(html).toContain('src="blob:after"');
    expect(html).toContain("Before caption");
    expect(html).toContain("After caption");
    expect(html).toContain(getMessage("cards.evidence.new"));
    expect(html.match(/data-picture-new/g)?.length).toBe(1);
    expect(html).toContain('data-drone-transcript-toggle="drone-1"');
    expect(html).toContain(getMessage("tasks.drones.transcript.hide"));
    expect(html).toContain('data-drone-transcript="drone-1"');
    expect(html).toContain(
      `aria-label="${getMessage("tasks.drones.transcript.region")}"`,
    );
    expect(html).toContain('<ol class="tasks-transcript-list" data-transcript-entries="">');
    expect(html.match(/class="tasks-transcript-entry"/g)?.length).toBe(6);
    expect(html).toContain('data-transcript-role="user"');
    expect(html).toContain('data-transcript-role="assistant"');
    expect(html).toContain('data-transcript-role="drone"');
    expect(html).toContain('data-transcript-role="tool"');
    expect(html).toContain('data-transcript-role="system"');
    expect(html).toContain('data-transcript-role="weird"');
    expect(html).toContain('dateTime="2026-12-16T10:00:00.000Z"');
    expect(html).toContain(`>${getMessage("speakers.citizen")}<`);
    expect(html).toContain(`>${getMessage("speakers.mind")}<`);
    expect(html).toContain(`>${getMessage("speakers.drone")}<`);
    expect(html).toContain(`>${getMessage("speakers.tool")}<`);
    expect(html).toContain(`>${getMessage("speakers.system")}<`);
    expect(html).toContain(`>${getMessage("speakers.other")}<`);
    expect(html).not.toMatch(/>User</);
    expect(html).not.toMatch(/>Assistant</);
    expect(html).not.toMatch(/>user</);
    expect(html).not.toMatch(/>assistant</);
    expect(html).not.toMatch(/>weird</);
    expect(html).not.toMatch(/>Weird</);
    expect(html).toContain("Hello there");
    expect(html).toContain("Assistant reply");
    expect(html).toContain("Drone report");
    expect(html).toContain("Tool output");
    expect(html).toContain("System notice");
    expect(html).toContain("Unknown output");
    const transcriptAttrStart = html.indexOf(
      'data-drone-transcript="drone-1"',
    );
    const transcriptStart = html.lastIndexOf("<div", transcriptAttrStart);
    let transcriptEnd = transcriptStart;
    let depth = 0;
    const remainder = html.slice(transcriptStart);
    const divTag = /<div\b|<\/div>/g;
    for (let match = divTag.exec(remainder); match !== null; match = divTag.exec(remainder)) {
      depth += match[0] === "</div>" ? -1 : 1;
      if (depth === 0) {
        transcriptEnd = transcriptStart + match.index + match[0].length;
        break;
      }
    }
    expect(transcriptEnd).toBeGreaterThan(transcriptStart);
    const transcriptHtml = html.slice(transcriptStart, transcriptEnd);
    expect(transcriptHtml).not.toContain("<input");
    expect(transcriptHtml).not.toContain("<textarea");
    expect(transcriptHtml).not.toContain("contenteditable");
  });

  test("drone transcript closed, loading, error, empty, and drones empty states", () => {
    const task = makeTask({ id: "task-1", key: "TSK-1", title: "Task" });
    const drone = makeDrone({ id: "drone-1", taskId: task.id });
    const baseProps = {
      task,
      allTasks: [task],
      drones: [drone] as readonly DroneRecord[],
      cards: [] as readonly CardSnapshot[],
      projects: PROJECTS,
      activeTab: "drones" as const,
    };

    const closedHtml = renderToStaticMarkup(
      <TaskDetailChrome {...baseProps} />,
    );
    expect(closedHtml).toContain(getMessage("tasks.drones.transcript.show"));
    expect(closedHtml).not.toContain('data-drone-transcript="drone-1"');
    expect(closedHtml).toContain(getMessage("tasks.drones.reportEmpty"));

    const loadingHtml = renderToStaticMarkup(
      <TaskDetailChrome
        {...baseProps}
        transcripts={{
          "drone-1": {
            open: true,
            loading: true,
            error: false,
            entries: [],
          },
        }}
      />,
    );
    expect(loadingHtml).toContain(getMessage("tasks.drones.transcript.loading"));

    const errorHtml = renderToStaticMarkup(
      <TaskDetailChrome
        {...baseProps}
        transcripts={{
          "drone-1": {
            open: true,
            loading: false,
            error: true,
            entries: [],
          },
        }}
      />,
    );
    expect(errorHtml).toContain(getMessage("tasks.drones.transcript.error"));
    expect(errorHtml).toContain('data-drone-transcript-retry="drone-1"');
    expect(errorHtml).toContain(getMessage("tasks.drones.transcript.retry"));

    const emptyHtml = renderToStaticMarkup(
      <TaskDetailChrome
        {...baseProps}
        transcripts={{
          "drone-1": {
            open: true,
            loading: false,
            error: false,
            entries: [],
            loaded: true,
          },
        }}
      />,
    );
    expect(emptyHtml).toContain(getMessage("tasks.drones.transcript.empty"));

    const noDronesHtml = renderToStaticMarkup(
      <TaskDetailChrome
        {...baseProps}
        drones={[]}
      />,
    );
    expect(noDronesHtml).toContain(getMessage("tasks.drones.empty"));
  });
});

describe("TaskDetailChrome actions", () => {
  test("open task renders settle controls and no steer or cancel controls without an active drone", () => {
    const task = makeTask({ id: "task-1", key: "TSK-1", title: "Task" });
    const html = renderToStaticMarkup(
      <TaskDetailChrome
        task={task}
        allTasks={[task]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        activeTab="overview"
      />,
    );

    expect(html).toContain('data-task-actions=""');
    expect(html).toContain(
      `aria-label="${getMessage("tasks.actions.region")}"`,
    );
    expect(html).toContain(getMessage("tasks.actions.settleHeading"));
    expect(html).toContain('data-task-settle-summary=""');
    expect(html).toContain(
      `aria-label="${getMessage("tasks.actions.doneSummary")}"`,
    );
    expect(html).toContain('data-task-settle-done=""');
    expect(html).toContain(getMessage("tasks.actions.settleDone"));
    expect(html).toContain('data-task-settle-dropped=""');
    expect(html).toContain(getMessage("tasks.actions.settleDropped"));
    expect(html).not.toContain('data-task-steer-message=""');
    expect(html).not.toContain('data-task-steer-submit=""');
    expect(html).not.toContain('data-task-cancel-drone=""');
  });

  test("active drone renders steer and cancel controls", () => {
    const task = makeTask({
      id: "task-1",
      key: "TSK-1",
      title: "Active task",
      status: "active",
    });
    const drone = makeDrone({
      id: "drone-running",
      taskId: task.id,
      status: "running",
    });
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[task]}
        drones={[drone]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialFilter="active"
        initialSelectedTaskId={task.id}
      />,
    );

    expect(html).toContain(getMessage("tasks.actions.droneHeading"));
    expect(html).toContain(getMessage("tasks.actions.steerHeading"));
    expect(html).toContain('data-task-steer-message=""');
    expect(html).toContain(
      `aria-label="${getMessage("tasks.actions.steerLabel")}"`,
    );
    expect(html).toContain(
      `placeholder="${getMessage("tasks.actions.steerPlaceholder")}"`,
    );
    expect(html).toContain('data-task-steer-submit=""');
    expect(html).toContain(getMessage("tasks.actions.steerSubmit"));
    expect(html).toContain('data-task-cancel-drone=""');
    expect(html).toContain(getMessage("tasks.actions.cancelDrone"));
    expect(html).not.toContain(getMessage("tasks.actions.cancelDroneConfirmTitle"));
    expect(html).not.toContain('data-task-cancel-drone-confirm=""');
  });

  test("drop confirmation dialog renders consequences and cancel/confirm controls", () => {
    const task = makeTask({ id: "task-1", key: "TSK-1", title: "Task" });
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[task]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        initialSelectedTaskId={task.id}
        initialDropConfirmOpen={true}
      />,
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="task-drop-confirm-title"');
    expect(html).toContain('id="task-drop-confirm-title"');
    expect(html).toContain(
      'aria-describedby="task-drop-confirm-consequences"',
    );
    expect(html).toContain('id="task-drop-confirm-consequences"');
    expect(html).toMatch(
      /<div(?=[^>]*class="tasks-dialog")(?=[^>]*tabindex="-1")[^>]*>/,
    );
    expect(html).toContain(getMessage("tasks.actions.dropConfirmTitle"));
    expect(html).toContain(
      getMessage("tasks.actions.dropConfirmConsequences"),
    );
    expect(html).toContain('data-task-drop-reason=""');
    expect(html).toContain(
      `aria-label="${getMessage("tasks.actions.dropReason")}"`,
    );
    expect(html).toContain('data-task-drop-cancel=""');
    expect(html).toContain(getMessage("tasks.actions.dropCancel"));
    expect(html).toContain('data-task-drop-confirm=""');
    expect(html).toContain(getMessage("tasks.actions.dropConfirm"));
  });

  test("typed action errors render mapped catalog copy in an alert", () => {
    const task = makeTask({ id: "task-1", key: "TSK-1", title: "Task" });
    const cases = [
      ["task_not_open", "tasks.error.taskNotOpen"],
      ["active_drone", "tasks.error.activeDrone"],
      ["open_children", "tasks.error.openChildren"],
      ["curved_owned_field", "tasks.error.curvedOwned"],
      ["drone_terminal", "tasks.error.droneTerminal"],
      ["drone_not_active", "tasks.error.droneNotActive"],
      ["empty_message", "tasks.error.emptyMessage"],
      ["invalid_input", "tasks.error.invalidInput"],
      ["refused", "tasks.error.refused"],
      ["generic", "tasks.error.generic"],
    ] as const;

    for (const [reason, messageId] of cases) {
      const html = renderToStaticMarkup(
        <TaskDetailChrome
          task={task}
          allTasks={[task]}
          drones={[]}
          cards={[]}
          projects={PROJECTS}
          activeTab="overview"
          actionError={reason}
        />,
      );
      expect(html).toContain('role="alert"');
      expect(html).toContain(`data-task-action-error="${reason}"`);
      expect(html).toContain(getMessage(messageId));
    }
  });

  test("pending actions disable action buttons", () => {
    const task = makeTask({ id: "task-1", key: "TSK-1", title: "Task" });
    const drone = makeDrone({
      id: "drone-running",
      taskId: task.id,
      status: "running",
    });
    const html = renderToStaticMarkup(
      <TaskDetailChrome
        task={task}
        allTasks={[task]}
        drones={[drone]}
        cards={[]}
        projects={PROJECTS}
        activeTab="overview"
        actionPending={true}
      />,
    );

    expect(html).toMatch(
      /<button(?=[^>]*data-task-settle-done="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-settle-dropped="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-steer-submit="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-cancel-drone="")(?=[^>]*disabled="")[^>]*>/,
    );
  });

  test("unresolved blocker, hold, and active drone disable settle with ordered explanation", () => {
    const blocker = makeTask({
      id: "blocker-1",
      key: "TSK-2",
      title: "Blocker task",
    });
    const task = makeTask({
      id: "task-gated",
      key: "TSK-1",
      title: "Gated task",
      held: true,
      links: [
        {
          id: "link-block",
          kind: "blocks",
          subjectTaskId: blocker.id,
          objectTaskId: "task-gated",
        },
      ],
    });
    const drone = makeDrone({
      id: "drone-active",
      taskId: task.id,
      status: "running",
    });
    const html = renderToStaticMarkup(
      <TaskDetailChrome
        task={task}
        allTasks={[blocker, task]}
        drones={[drone]}
        cards={[]}
        projects={PROJECTS}
        activeTab="overview"
      />,
    );

    for (const attribute of [
      'data-task-settle-done=""',
      'data-task-settle-dropped=""',
    ]) {
      expect(html).toMatch(
        new RegExp(
          `<button(?=[^>]*${attribute})(?=[^>]*disabled="")(?=[^>]*aria-describedby="task-settle-gate-reasons")[^>]*>`,
        ),
      );
    }
    expect(html).toContain('id="task-settle-gate-reasons"');
    expect(html).toContain('data-task-settle-gate="blocked"');
    expect(html).toContain('data-task-settle-explanation=""');
    expect(html).toContain(getMessage("tasks.actions.settleUnavailable"));

    const blockerCopy = formatMessage("tasks.overview.waitingOn", {
      task: `${blocker.key} ${blocker.title}`,
    });
    const holdCopy = getMessage("tasks.overview.hold");
    const droneCopy = getMessage("tasks.overview.activeDrone");
    expect(html).toContain(`data-task-settle-reason="blocker"`);
    expect(html).toContain(`data-task-settle-reason="hold"`);
    expect(html).toContain(`data-task-settle-reason="activeDrone"`);
    expect(html).toContain(blockerCopy);
    expect(html).toContain(holdCopy);
    expect(html).toContain(droneCopy);
    const blockerIndex = html.indexOf('data-task-settle-reason="blocker"');
    const holdIndex = html.indexOf('data-task-settle-reason="hold"');
    const droneIndex = html.indexOf('data-task-settle-reason="activeDrone"');
    expect(blockerIndex).toBeGreaterThan(-1);
    expect(holdIndex).toBeGreaterThan(blockerIndex);
    expect(droneIndex).toBeGreaterThan(holdIndex);
  });

  test("ready open task keeps settle enabled with no explanation or describedby", () => {
    const task = makeTask({ id: "task-ready", key: "TSK-1", title: "Task" });
    const html = renderToStaticMarkup(
      <TaskDetailChrome
        task={task}
        allTasks={[task]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        activeTab="overview"
      />,
    );

    expect(html).toMatch(
      /<button(?=[^>]*data-task-settle-done="")(?![^>]*disabled)[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-settle-dropped="")(?![^>]*disabled)[^>]*>/,
    );
    expect(html).not.toContain(
      'aria-describedby="task-settle-gate-reasons"',
    );
    expect(html).not.toContain("task-settle-gate-reasons");
    expect(html).not.toContain('data-task-settle-gate="blocked"');
    expect(html).not.toContain('data-task-settle-explanation=""');
    expect(html).not.toContain(getMessage("tasks.actions.settleUnavailable"));
  });

  test("Curved refusal alone does not gate settle actions", () => {
    const task = makeTask({
      id: "task-curved",
      key: "TSK-1",
      title: "Curved task",
      curvedLinked: true,
      curvedStatus: "in_progress",
    });
    const html = renderToStaticMarkup(
      <TaskDetailChrome
        task={task}
        allTasks={[task]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        activeTab="overview"
      />,
    );

    expect(html).toContain('data-task-readiness="blocked"');
    expect(html).toContain("data-task-blocked-reason=\"curvedRefusing\"");
    expect(html).toMatch(
      /<button(?=[^>]*data-task-settle-done="")(?![^>]*disabled)[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-task-settle-dropped="")(?![^>]*disabled)[^>]*>/,
    );
    expect(html).not.toContain(
      'aria-describedby="task-settle-gate-reasons"',
    );
    expect(html).not.toContain('data-task-settle-gate="blocked"');
    expect(html).not.toContain(getMessage("tasks.actions.settleUnavailable"));
  });

  test("readiness facts update settle gating across rerenders without stale state", () => {
    const blocker = makeTask({
      id: "blocker-1",
      key: "TSK-2",
      title: "Blocker task",
    });
    const blockedTask = makeTask({
      id: "task-rerender",
      key: "TSK-1",
      title: "Rerender task",
      held: true,
      links: [
        {
          id: "link-block",
          kind: "blocks",
          subjectTaskId: blocker.id,
          objectTaskId: "task-rerender",
        },
      ],
    });
    const readyTask = makeTask({
      id: "task-rerender",
      key: "TSK-1",
      title: "Rerender task",
    });
    const drone = makeDrone({
      id: "drone-active",
      taskId: blockedTask.id,
      status: "running",
    });
    let viewState: TasksViewState = {
      filter: "blocked",
      selectedTaskId: blockedTask.id,
      activeTab: "overview",
    };
    const harness = createTasksStageTestHarness();
    const renderStage = (tasks: TaskRecord[], drones: DroneRecord[]) => {
      const tree = harness.render({
        tasks,
        drones,
        cards: [],
        projects: PROJECTS,
        projectFocus: null,
        viewState,
        onViewStateChange: (patch) => {
          viewState = patchTasksViewState(viewState, patch);
        },
      });
      return renderToStaticMarkup(tree as React.ReactElement);
    };

    const blockedHtml = renderStage([blocker, blockedTask], [drone]);
    expect(blockedHtml).toMatch(
      /<button(?=[^>]*data-task-settle-done="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(blockedHtml).toContain('data-task-settle-gate="blocked"');
    expect(blockedHtml).toContain('data-task-settle-reason="blocker"');
    expect(blockedHtml).toContain('data-task-settle-reason="hold"');
    expect(blockedHtml).toContain('data-task-settle-reason="activeDrone"');
    expect(viewState.selectedTaskId).toBe(blockedTask.id);

    viewState = {
      filter: "ready",
      selectedTaskId: readyTask.id,
      activeTab: "overview",
    };
    const readyHtml = renderStage([blocker, readyTask], []);
    expect(readyHtml).toMatch(
      /<button(?=[^>]*data-task-settle-done="")(?![^>]*disabled)[^>]*>/,
    );
    expect(readyHtml).not.toContain('data-task-settle-gate="blocked"');
    expect(readyHtml).not.toContain('data-task-settle-reason="');
    expect(readyHtml).not.toContain(
      'aria-describedby="task-settle-gate-reasons"',
    );

    viewState = {
      filter: "blocked",
      selectedTaskId: blockedTask.id,
      activeTab: "overview",
    };
    const blockedAgainHtml = renderStage([blocker, blockedTask], [drone]);
    expect(blockedAgainHtml).toMatch(
      /<button(?=[^>]*data-task-settle-dropped="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(blockedAgainHtml).toContain('data-task-settle-gate="blocked"');
    expect(blockedAgainHtml).toContain('data-task-settle-reason="blocker"');
    expect(viewState.selectedTaskId).toBe(blockedTask.id);
  });

  test("race-time active drone refusal maps to the error alert after client gating", async () => {
    const task = makeTask({
      id: "task-race",
      key: "TSK-1",
      title: "Race task",
    });
    const dataSource: TaskDataSource = {
      fetchTaskTimeline: () => Promise.resolve([]),
      fetchDroneTranscript: () => Promise.resolve([]),
      fetchArtifact: () => Promise.reject(new Error("unused")),
      settleTask: () =>
        Promise.reject(
          new TaskCommandError("active_drone", "active drone", "active_drone"),
        ),
      steerDrone: () => Promise.reject(new Error("unused")),
      cancelDrone: () => Promise.reject(new Error("unused")),
    };
    const harness = createTasksStageTestHarness();
    const props: TasksStageInput = {
      tasks: [task],
      drones: [],
      cards: [],
      projects: PROJECTS,
      projectFocus: null,
      initialSelectedTaskId: task.id,
      dataSource,
    };
    const tree = harness.render(props);
    const chrome = findStageElement(
      tree,
      (element) => element.type === TaskDetailChrome,
    );
    expect(chrome).not.toBeNull();
    const onSettleDone = chrome?.props.onSettleDone;
    expect(typeof onSettleDone).toBe("function");
    (onSettleDone as () => void)();

    const flush = Promise.withResolvers<void>();
    setTimeout(flush.resolve, 0);
    await flush.promise;

    const updatedTree = harness.render(props);
    const html = renderToStaticMarkup(updatedTree as React.ReactElement);
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-task-action-error="active_drone"');
    expect(html).toContain(getMessage("tasks.error.activeDrone"));
  });
});

describe("TasksStage loading and error states", () => {
  const EMPTY_MESSAGE_IDS = [
    "shell.stage.tasks.empty",
    "tasks.list.empty",
    "tasks.list.selectHint",
  ] as const;

  function expectNoEmptyCopy(html: string) {
    for (const id of EMPTY_MESSAGE_IDS) {
      expect(html).not.toContain(getMessage(id));
    }
    expect(html).not.toContain("data-stage-empty");
    expect(html).not.toContain("data-tasks-list-pane");
    expect(html).not.toContain("data-tasks-detail-pane");
  }

  test("loading state shows status region, loading copy, and no empty copy", () => {
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        loading={true}
      />,
    );

    expect(html).toContain('role="status"');
    expect(html).toContain('data-tasks-loading=""');
    expect(html).toContain(getMessage("tasks.loading"));
    expect(html).not.toContain('data-tasks-error=""');
    expectNoEmptyCopy(html);
  });

  test("error state shows alert region, error copy, Retry button, and no empty copy", () => {
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        error={true}
        onRetry={() => {}}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('data-tasks-error=""');
    expect(html).toContain(getMessage("tasks.error"));
    expect(html).toContain('data-tasks-retry=""');
    expect(html).toContain(getMessage("tasks.retry"));
    expect(html).not.toContain('data-tasks-loading=""');
    expectNoEmptyCopy(html);
  });

  test("error wins over loading", () => {
    const html = renderToStaticMarkup(
      <TasksStage
        tasks={[]}
        drones={[]}
        cards={[]}
        projects={PROJECTS}
        projectFocus={null}
        loading={true}
        error={true}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('data-tasks-error=""');
    expect(html).toContain(getMessage("tasks.error"));
    expect(html).not.toContain('data-tasks-loading=""');
    expect(html).not.toContain(getMessage("tasks.loading"));
    expectNoEmptyCopy(html);
  });
});
