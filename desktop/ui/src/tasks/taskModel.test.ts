import { describe, expect, test } from "bun:test";

import {
  CardAuthor,
  CardStatus,
  type CardAction,
  type CardSnapshot,
} from "../contract/generated";
import {
  classifyTaskFilter,
  classifyTaskRefusal,
  createTaskCommandError,
  deriveTaskReadiness,
  deriveSettleGate,
  filterAndOrderTasks,
  getActiveDroneForTask,
  getTaskLinkViews,
  getTaskParentChildren,
  getTaskScopedCards,
  isActiveDroneStatus,
  orderDronesForTask,
  parseDroneRecord,
  parseDroneRecords,
  parseDroneTranscript,
  parseProjectRecord,
  parseProjectRecords,
  parseTaskRecord,
  parseTaskRecords,
  parseTaskTimeline,
  planCancelDrone,
  planSettleTask,
  planSteerDrone,
} from "./taskModel";
import { TaskCommandError, type TaskRecord, type DroneRecord } from "./taskWire";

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
    taskId: "t1",
    status: "running",
    modelRole: "builder",
    report: null,
    evidence: null,
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  };
}

function makeEvidenceInput(): Record<string, unknown> {
  return {
    whatChanged: "Updated task model",
    verified: "Ran unit tests",
    risk: "Low risk",
    notDone: "No browser checks",
  };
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

function makeAction(id: string): CardAction {
  return { id, label: `Action ${id}` };
}

describe("record parsers", () => {
  test("parses a project record and falls back key and name", () => {
    expect(
      parseProjectRecord({ id: "p1", key: "APP", name: "App" }),
    ).toEqual({ id: "p1", key: "APP", name: "App" });
    expect(parseProjectRecord({ id: "p1" })).toEqual({
      id: "p1",
      key: "p1",
      name: "p1",
    });
    expect(parseProjectRecord({ id: "p1", key: "APP" })).toEqual({
      id: "p1",
      key: "APP",
      name: "APP",
    });
    expect(parseProjectRecord(null)).toBeNull();
    expect(parseProjectRecord({ id: "" })).toBeNull();
    expect(parseProjectRecord({ key: "APP" })).toBeNull();
  });

  test("parses a snake_case task record with aliases and link fallbacks", () => {
    const parsed = parseTaskRecord({
      id: "task-1",
      project_id: "proj-1",
      key: "T-1",
      title: "Task one",
      description: "Some description",
      status: "open",
      parent_id: "task-0",
      repo_id: "repo-1",
      repo_name: "Repo one",
      links: [
        {
          id: "link-1",
          kind: "blocks",
          subject_task_id: "task-2",
          object_task_id: "task-1",
        },
        {
          kind: "related",
          subject_task_id: "task-3",
          object_task_id: "task-1",
        },
        { kind: "bogus", subject_task_id: "a", object_task_id: "b" },
        { kind: "blocks", subject_task_id: "", object_task_id: "task-1" },
        "not-an-object",
      ],
      held: true,
      curved_status: "in_progress",
      curved_linked: true,
      created_at: "2026-12-20T01:00:00.000Z",
      updated_at: "2026-12-20T02:00:00.000Z",
      settled_at: "2026-12-20T03:00:00.000Z",
    });
    expect(parsed).not.toBeNull();
    expect(parsed).toEqual({
      id: "task-1",
      projectId: "proj-1",
      key: "T-1",
      title: "Task one",
      description: "Some description",
      status: "open",
      outcome: null,
      summary: null,
      parentId: "task-0",
      repoId: "repo-1",
      repoName: "Repo one",
      links: [
        {
          id: "link-1",
          kind: "blocks",
          subjectTaskId: "task-2",
          objectTaskId: "task-1",
        },
        {
          id: "related:task-3:task-1",
          kind: "related",
          subjectTaskId: "task-3",
          objectTaskId: "task-1",
        },
      ],
      held: true,
      curvedLinked: true,
      curvedStatus: "in_progress",
      createdAt: "2026-12-20T01:00:00.000Z",
      updatedAt: "2026-12-20T02:00:00.000Z",
      settledAt: "2026-12-20T03:00:00.000Z",
    });
  });

  test("applies task defaults, nested repo, outcome derivation, and timestamps", () => {
    const base = {
      id: "task-1",
      projectId: "proj-1",
      key: "T-1",
      title: "Task one",
      status: "done",
      repo: { id: "repo-9", name: "Nested repo" },
      curvedStatus: "in_progress",
    };
    const parsed = parseTaskRecord({
      ...base,
      updatedAt: "2026-12-20T05:00:00.000Z",
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.description).toBe("");
    expect(parsed?.outcome).toBe("done");
    expect(parsed?.repoId).toBe("repo-9");
    expect(parsed?.repoName).toBe("Nested repo");
    expect(parsed?.held).toBe(false);
    expect(parsed?.curvedLinked).toBe(true);
    expect(parsed?.createdAt).toBe("2026-12-20T05:00:00.000Z");
    expect(parsed?.updatedAt).toBe("2026-12-20T05:00:00.000Z");
    expect(parsed?.settledAt).toBeNull();

    const dropped = parseTaskRecord({
      ...base,
      status: "dropped",
      outcome: "dropped",
      createdAt: "2026-12-20T04:00:00.000Z",
    });
    expect(dropped?.outcome).toBe("dropped");
    expect(dropped?.updatedAt).toBe("2026-12-20T04:00:00.000Z");
    expect(dropped?.curvedLinked).toBe(true);

    expect(
      parseTaskRecord({
        ...base,
        curvedStatus: undefined,
        updatedAt: "2026-12-20T05:00:00.000Z",
      })?.curvedLinked,
    ).toBe(false);
  });

  test("rejects invalid task records", () => {
    const valid = {
      id: "task-1",
      projectId: "proj-1",
      key: "T-1",
      title: "Task one",
      status: "open",
      createdAt: "2026-12-20T00:00:00.000Z",
    };
    expect(parseTaskRecord(null)).toBeNull();
    expect(parseTaskRecord({ ...valid, id: "" })).toBeNull();
    expect(parseTaskRecord({ ...valid, projectId: "" })).toBeNull();
    expect(parseTaskRecord({ ...valid, key: "" })).toBeNull();
    expect(parseTaskRecord({ ...valid, title: "" })).toBeNull();
    expect(parseTaskRecord({ ...valid, status: "bogus" })).toBeNull();
    expect(
      parseTaskRecord({
        ...valid,
        createdAt: undefined,
        updatedAt: undefined,
      }),
    ).toBeNull();
    expect(parseTaskRecord(valid)).not.toBeNull();
  });

  test("parses a drone record with evidence and snake_case aliases", () => {
    const parsed = parseDroneRecord({
      id: "d1",
      task_id: "t1",
      status: "running",
      model_role: "reviewer",
      report: "Working on it",
      evidence: makeEvidenceInput(),
      created_at: "2026-12-20T01:00:00.000Z",
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.taskId).toBe("t1");
    expect(parsed?.modelRole).toBe("reviewer");
    expect(parsed?.report).toBe("Working on it");
    expect(parsed?.updatedAt).toBe("2026-12-20T01:00:00.000Z");
    expect(parsed?.evidence?.whatChanged).toBe("Updated task model");

    const fallback = parseDroneRecord({
      id: "d2",
      taskId: "t1",
      status: "done",
      updatedAt: "2026-12-20T02:00:00.000Z",
    });
    expect(fallback?.modelRole).toBe("drone");
    expect(fallback?.report).toBeNull();
    expect(fallback?.evidence).toBeNull();
    expect(fallback?.createdAt).toBe("2026-12-20T02:00:00.000Z");
    expect(fallback?.updatedAt).toBe("2026-12-20T02:00:00.000Z");
  });

  test("rejects invalid drone records", () => {
    const valid = {
      id: "d1",
      taskId: "t1",
      status: "running",
      createdAt: "2026-12-20T00:00:00.000Z",
    };
    expect(parseDroneRecord(null)).toBeNull();
    expect(parseDroneRecord({ ...valid, id: "" })).toBeNull();
    expect(parseDroneRecord({ ...valid, taskId: "" })).toBeNull();
    expect(parseDroneRecord({ ...valid, status: "weird" })).toBeNull();
    expect(
      parseDroneRecord({ ...valid, createdAt: undefined }),
    ).toBeNull();
    expect(
      parseDroneRecord({ ...valid, evidence: { whatChanged: "" } }),
    ).toBeNull();
  });

  test("parses collections and filters invalid entries in order", () => {
    expect(parseProjectRecords(null as unknown as readonly unknown[])).toEqual(
      [],
    );
    expect(parseProjectRecords([null, { id: "p1" }, { id: "" }])).toEqual([
      { id: "p1", key: "p1", name: "p1" },
    ]);
    expect(parseTaskRecords(null as unknown as readonly unknown[])).toEqual(
      [],
    );
    const taskInput = {
      id: "t1",
      projectId: "p1",
      key: "T-1",
      title: "Task",
      status: "open",
      createdAt: "2026-12-20T00:00:00.000Z",
    };
    expect(
      parseTaskRecords([null, taskInput, { ...taskInput, id: "" }]).map(
        (task) => task.id,
      ),
    ).toEqual(["t1"]);
    expect(parseDroneRecords(null as unknown as readonly unknown[])).toEqual(
      [],
    );
    expect(
      parseDroneRecords([
        { id: "d1", taskId: "t1", status: "idle" },
        {
          id: "d2",
          taskId: "t1",
          status: "running",
          createdAt: "2026-12-20T00:00:00.000Z",
        },
        null,
      ]).map((drone) => drone.id),
    ).toEqual(["d2"]);
  });
});

describe("timeline and transcript parsers", () => {
  test("parses timeline entries, applies defaults, and sorts by seq then id", () => {
    const entries = parseTaskTimeline({
      events: [
        {
          seq: 2,
          type: "task_settled",
          created_at: "2026-12-20T02:00:00.000Z",
          task_id: "t1",
          actor_kind: "citizen",
          summary: "Settled",
          drone_id: "d1",
          outcome: "done",
          from_status: "active",
          to_status: "done",
        },
        {
          seq: 1,
          type: "task_created",
          createdAt: "2026-12-20T01:00:00.000Z",
          fromStatus: "bogus",
          toStatus: "open",
          outcome: "nope",
        },
        {
          id: "a-entry",
          seq: 1,
          type: "task_updated",
          createdAt: "2026-12-20T01:30:00.000Z",
        },
      ],
    });
    expect(entries.map((entry) => entry.id)).toEqual([
      "a-entry",
      "seq-1",
      "seq-2",
    ]);
    expect(entries[0]?.actorKind).toBe("host");
    expect(entries[0]?.taskId).toBeNull();
    expect(entries[1]?.outcome).toBeNull();
    expect(entries[1]?.fromStatus).toBeNull();
    expect(entries[1]?.toStatus).toBe("open");
    expect(entries[2]?.actorKind).toBe("citizen");
    expect(entries[2]?.taskId).toBe("t1");
    expect(entries[2]?.droneId).toBe("d1");
    expect(entries[2]?.outcome).toBe("done");
    expect(entries[2]?.fromStatus).toBe("active");
    expect(entries[2]?.toStatus).toBe("done");
    expect(entries[2]?.summary).toBe("Settled");

    expect(
      parseTaskTimeline([
        { seq: 3, type: "task_created", createdAt: "2026-12-20T00:00:00.000Z" },
      ]),
    ).toHaveLength(1);
    expect(
      parseTaskTimeline({
        entries: [
          { seq: 1, type: "task_created", createdAt: "2026-12-20T00:00:00.000Z" },
        ],
      }),
    ).toHaveLength(1);
  });

  test("throws on invalid timeline containers and entries", () => {
    expect(() => parseTaskTimeline({})).toThrow();
    expect(() => parseTaskTimeline("nope")).toThrow();
    expect(() => parseTaskTimeline({ events: "nope" })).toThrow();
    expect(() =>
      parseTaskTimeline([
        { seq: "1", type: "task_created", createdAt: "2026-12-20T00:00:00.000Z" },
      ]),
    ).toThrow();
    expect(() =>
      parseTaskTimeline([
        { seq: 1, type: "", createdAt: "2026-12-20T00:00:00.000Z" },
      ]),
    ).toThrow();
    expect(() =>
      parseTaskTimeline([{ seq: 1, type: "task_created" }]),
    ).toThrow();
  });

  test("parses transcript entries and preserves order", () => {
    const entries = parseDroneTranscript([
      { role: "assistant", text: "Hello" },
      {
        id: "m2",
        role: "user",
        text: "",
        createdAt: "2026-12-20T01:00:00.000Z",
      },
    ]);
    expect(entries).toEqual([
      { id: "entry-0", role: "assistant", text: "Hello", createdAt: null },
      {
        id: "m2",
        role: "user",
        text: "",
        createdAt: "2026-12-20T01:00:00.000Z",
      },
    ]);

    expect(
      parseDroneTranscript({
        messages: [{ role: "user", text: "Hi", created_at: "2026-12-20T02:00:00.000Z" }],
      }),
    ).toEqual([
      {
        id: "entry-0",
        role: "user",
        text: "Hi",
        createdAt: "2026-12-20T02:00:00.000Z",
      },
    ]);
    expect(
      parseDroneTranscript({
        entries: [{ role: "user", text: "Hi" }],
      }),
    ).toHaveLength(1);
  });

  test("throws on invalid transcript containers and entries", () => {
    expect(() => parseDroneTranscript({})).toThrow();
    expect(() => parseDroneTranscript(null)).toThrow();
    expect(() => parseDroneTranscript({ messages: "nope" })).toThrow();
    expect(() => parseDroneTranscript([{ role: "", text: "x" }])).toThrow();
    expect(() => parseDroneTranscript([{ role: "user", text: 1 }])).toThrow();
  });
});

describe("drone status and ordering", () => {
  test("detects active drone statuses", () => {
    expect(isActiveDroneStatus("pending")).toBe(true);
    expect(isActiveDroneStatus("running")).toBe(true);
    expect(isActiveDroneStatus("idle")).toBe(true);
    expect(isActiveDroneStatus("interrupted")).toBe(true);
    expect(isActiveDroneStatus("done")).toBe(false);
    expect(isActiveDroneStatus("failed")).toBe(false);
    expect(isActiveDroneStatus("cancelled")).toBe(false);
  });

  test("chooses the earliest active drone deterministically", () => {
    const drones = [
      makeDrone({
        id: "d3",
        status: "idle",
        createdAt: "2026-12-20T02:00:00.000Z",
      }),
      makeDrone({
        id: "d2",
        status: "running",
        createdAt: "2026-12-20T01:00:00.000Z",
      }),
      makeDrone({
        id: "d1",
        status: "pending",
        createdAt: "2026-12-20T01:00:00.000Z",
      }),
      makeDrone({
        id: "d0",
        status: "done",
        createdAt: "2026-12-20T00:00:00.000Z",
      }),
      makeDrone({
        id: "d4",
        taskId: "t2",
        status: "running",
        createdAt: "2026-12-20T00:00:00.000Z",
      }),
    ];
    expect(getActiveDroneForTask("t1", drones)?.id).toBe("d1");
    expect(getActiveDroneForTask("t2", drones)?.id).toBe("d4");
    expect(getActiveDroneForTask("missing", drones)).toBeNull();
  });

  test("orders drones for a task by createdAt then id", () => {
    const drones = [
      makeDrone({
        id: "d3",
        createdAt: "2026-12-20T02:00:00.000Z",
      }),
      makeDrone({
        id: "d2",
        createdAt: "2026-12-20T01:00:00.000Z",
      }),
      makeDrone({
        id: "d1",
        createdAt: "2026-12-20T01:00:00.000Z",
      }),
      makeDrone({
        id: "d4",
        taskId: "t2",
        createdAt: "2026-12-20T00:00:00.000Z",
      }),
    ];
    expect(orderDronesForTask("t1", drones).map((drone) => drone.id)).toEqual([
      "d1",
      "d2",
      "d3",
    ]);
  });
});

describe("task readiness and classification", () => {
  test("marks an open task with no blockers ready", () => {
    const task = makeTask({ id: "t1" });
    expect(deriveTaskReadiness(task, [task], [])).toEqual({
      ready: true,
      blocked: false,
      reasons: { unresolvedBlockerIds: [], hold: false, curvedRefusing: false },
      activeDrone: false,
    });
    expect(classifyTaskFilter(task, [task], [])).toBe("ready");
  });

  test("collects unresolved blockers from all tasks and ignores done or dropped ones", () => {
    const task = makeTask({ id: "t1" });
    const openBlocker = makeTask({
      id: "t2",
      links: [
        {
          id: "link-1",
          kind: "blocks",
          subjectTaskId: "t2",
          objectTaskId: "t1",
        },
      ],
    });
    const doneBlocker = makeTask({
      id: "t3",
      status: "done",
      outcome: "done",
      links: [
        {
          id: "link-2",
          kind: "blocks",
          subjectTaskId: "t3",
          objectTaskId: "t1",
        },
      ],
    });
    const droppedBlocker = makeTask({
      id: "t4",
      status: "dropped",
      outcome: "dropped",
      links: [
        {
          id: "link-3",
          kind: "blocks",
          subjectTaskId: "t4",
          objectTaskId: "t1",
        },
      ],
    });
    const missingBlockerLink = {
      id: "link-4",
      kind: "blocks" as const,
      subjectTaskId: "t9",
      objectTaskId: "t1",
    };
    const selfLink = {
      id: "link-5",
      kind: "blocks" as const,
      subjectTaskId: "t1",
      objectTaskId: "t1",
    };
    const relatedLink = {
      id: "link-6",
      kind: "related" as const,
      subjectTaskId: "t5",
      objectTaskId: "t1",
    };
    const blockedTask = makeTask({
      id: "t1",
      links: [missingBlockerLink, selfLink, relatedLink],
    });
    const allTasks = [
      blockedTask,
      openBlocker,
      doneBlocker,
      droppedBlocker,
    ];
    const readiness = deriveTaskReadiness(blockedTask, allTasks, []);
    expect(readiness.ready).toBe(false);
    expect(readiness.blocked).toBe(true);
    expect(readiness.reasons.unresolvedBlockerIds).toEqual(["t2", "t9"]);
    expect(classifyTaskFilter(blockedTask, allTasks, [])).toBe("blocked");

    const duped = makeTask({
      id: "t1",
      links: [
        {
          id: "link-1",
          kind: "blocks",
          subjectTaskId: "t2",
          objectTaskId: "t1",
        },
      ],
    });
    const readinessDuped = deriveTaskReadiness(
      duped,
      [duped, openBlocker, openBlocker],
      [],
    );
    expect(readinessDuped.reasons.unresolvedBlockerIds).toEqual(["t2"]);
  });

  test("reports hold and curved refusal reasons", () => {
    const held = makeTask({ id: "t1", held: true });
    const heldReadiness = deriveTaskReadiness(held, [held], []);
    expect(heldReadiness.ready).toBe(false);
    expect(heldReadiness.blocked).toBe(true);
    expect(heldReadiness.reasons.hold).toBe(true);

    const curved = makeTask({
      id: "t2",
      curvedLinked: true,
      curvedStatus: "in_progress",
    });
    const curvedReadiness = deriveTaskReadiness(curved, [curved], []);
    expect(curvedReadiness.ready).toBe(false);
    expect(curvedReadiness.reasons.curvedRefusing).toBe(true);

    const curvedTodo = makeTask({
      id: "t3",
      curvedLinked: true,
      curvedStatus: "todo",
    });
    expect(deriveTaskReadiness(curvedTodo, [curvedTodo], []).ready).toBe(true);

    const unlinkedCurved = makeTask({
      id: "t4",
      curvedLinked: false,
      curvedStatus: "in_progress",
    });
    expect(
      deriveTaskReadiness(unlinkedCurved, [unlinkedCurved], []).ready,
    ).toBe(true);
  });

  test("treats an active drone as blocking readiness", () => {
    const task = makeTask({ id: "t1" });
    const drone = makeDrone({ id: "d1", taskId: "t1", status: "running" });
    const readiness = deriveTaskReadiness(task, [task], [drone]);
    expect(readiness.ready).toBe(false);
    expect(readiness.blocked).toBe(true);
    expect(readiness.activeDrone).toBe(true);
    expect(readiness.reasons).toEqual({
      unresolvedBlockerIds: [],
      hold: false,
      curvedRefusing: false,
    });
  });

  test("classifies active and closed tasks", () => {
    const active = makeTask({ id: "t1", status: "active" });
    const done = makeTask({ id: "t2", status: "done", outcome: "done" });
    const dropped = makeTask({
      id: "t3",
      status: "dropped",
      outcome: "dropped",
    });
    const all = [active, done, dropped];
    expect(classifyTaskFilter(active, all, [])).toBe("active");
    expect(classifyTaskFilter(done, all, [])).toBe("closed");
    expect(classifyTaskFilter(dropped, all, [])).toBe("closed");
  });
});

describe("settle readiness gate", () => {
  test("allows a ready task with empty reasons", () => {
    const task = makeTask({ id: "t1" });
    const readiness = deriveTaskReadiness(task, [task], []);
    expect(deriveSettleGate(readiness)).toEqual({
      allowed: true,
      unresolvedBlockerIds: [],
      hold: false,
      activeDrone: false,
    });
  });

  test("blocks unsettled tasks with unresolved blockers and copies sorted ids", () => {
    const task = makeTask({ id: "t1" });
    const blockerB = makeTask({
      id: "t3",
      links: [
        {
          id: "link-2",
          kind: "blocks",
          subjectTaskId: "t3",
          objectTaskId: "t1",
        },
      ],
    });
    const blockerA = makeTask({
      id: "t2",
      links: [
        {
          id: "link-1",
          kind: "blocks",
          subjectTaskId: "t2",
          objectTaskId: "t1",
        },
      ],
    });
    const readiness = deriveTaskReadiness(
      task,
      [task, blockerB, blockerA],
      [],
    );
    const gate = deriveSettleGate(readiness);
    expect(gate.allowed).toBe(false);
    expect(gate.unresolvedBlockerIds).toEqual(["t2", "t3"]);
    expect(gate.hold).toBe(false);
    expect(gate.activeDrone).toBe(false);
  });

  test("blocks a held task", () => {
    const task = makeTask({ id: "t1", held: true });
    const readiness = deriveTaskReadiness(task, [task], []);
    const gate = deriveSettleGate(readiness);
    expect(gate.allowed).toBe(false);
    expect(gate.hold).toBe(true);
    expect(gate.unresolvedBlockerIds).toEqual([]);
    expect(gate.activeDrone).toBe(false);
  });

  test("blocks a task with an active drone", () => {
    const task = makeTask({ id: "t1" });
    const drone = makeDrone({ id: "d1", taskId: "t1", status: "running" });
    const readiness = deriveTaskReadiness(task, [task], [drone]);
    const gate = deriveSettleGate(readiness);
    expect(gate.allowed).toBe(false);
    expect(gate.activeDrone).toBe(true);
    expect(gate.unresolvedBlockerIds).toEqual([]);
    expect(gate.hold).toBe(false);
  });

  test("blocks when multiple reasons combine", () => {
    const task = makeTask({ id: "t1", held: true });
    const blocker = makeTask({
      id: "t2",
      links: [
        {
          id: "link-1",
          kind: "blocks",
          subjectTaskId: "t2",
          objectTaskId: "t1",
        },
      ],
    });
    const drone = makeDrone({ id: "d1", taskId: "t1", status: "running" });
    const readiness = deriveTaskReadiness(task, [task, blocker], [drone]);
    expect(deriveSettleGate(readiness)).toEqual({
      allowed: false,
      unresolvedBlockerIds: ["t2"],
      hold: true,
      activeDrone: true,
    });
  });

  test("remains allowed when only curved refusal applies", () => {
    const task = makeTask({
      id: "t1",
      curvedLinked: true,
      curvedStatus: "in_progress",
    });
    const readiness = deriveTaskReadiness(task, [task], []);
    expect(readiness.reasons.curvedRefusing).toBe(true);
    expect(deriveSettleGate(readiness)).toEqual({
      allowed: true,
      unresolvedBlockerIds: [],
      hold: false,
      activeDrone: false,
    });
  });

  test("updates the gate from current readiness facts as each blocker clears", () => {
    const task = makeTask({ id: "t1" });
    const blockerLink = {
      id: "link-1",
      kind: "blocks" as const,
      subjectTaskId: "t2",
      objectTaskId: "t1",
    };
    const openBlocker = makeTask({ id: "t2", links: [blockerLink] });

    const blockedReadiness = deriveTaskReadiness(
      task,
      [task, openBlocker],
      [],
    );
    expect(blockedReadiness.blocked).toBe(true);
    expect(blockedReadiness.reasons.unresolvedBlockerIds).toEqual(["t2"]);
    expect(deriveSettleGate(blockedReadiness)).toEqual({
      allowed: false,
      unresolvedBlockerIds: ["t2"],
      hold: false,
      activeDrone: false,
    });

    for (const closedStatus of ["done", "dropped"] as const) {
      const closedBlocker = makeTask({
        id: "t2",
        status: closedStatus,
        outcome: closedStatus,
        links: [blockerLink],
      });
      const clearedReadiness = deriveTaskReadiness(
        task,
        [task, closedBlocker],
        [],
      );
      expect(clearedReadiness.blocked).toBe(false);
      expect(clearedReadiness.reasons.unresolvedBlockerIds).toEqual([]);
      expect(deriveSettleGate(clearedReadiness)).toEqual({
        allowed: true,
        unresolvedBlockerIds: [],
        hold: false,
        activeDrone: false,
      });
    }

    const heldTask = makeTask({ id: "t1", held: true });
    const heldReadiness = deriveTaskReadiness(heldTask, [heldTask], []);
    expect(heldReadiness.reasons.hold).toBe(true);
    expect(deriveSettleGate(heldReadiness)).toEqual({
      allowed: false,
      unresolvedBlockerIds: [],
      hold: true,
      activeDrone: false,
    });

    const releasedTask = makeTask({ id: "t1", held: false });
    const releasedReadiness = deriveTaskReadiness(
      releasedTask,
      [releasedTask],
      [],
    );
    expect(releasedReadiness.reasons.hold).toBe(false);
    expect(deriveSettleGate(releasedReadiness)).toEqual({
      allowed: true,
      unresolvedBlockerIds: [],
      hold: false,
      activeDrone: false,
    });

    const runningDrone = makeDrone({
      id: "d1",
      taskId: "t1",
      status: "running",
    });
    const runningReadiness = deriveTaskReadiness(task, [task], [runningDrone]);
    expect(runningReadiness.activeDrone).toBe(true);
    expect(deriveSettleGate(runningReadiness)).toEqual({
      allowed: false,
      unresolvedBlockerIds: [],
      hold: false,
      activeDrone: true,
    });

    const cancelledDrone = makeDrone({
      id: "d1",
      taskId: "t1",
      status: "cancelled",
    });
    const cancelledReadiness = deriveTaskReadiness(
      task,
      [task],
      [cancelledDrone],
    );
    expect(cancelledReadiness.activeDrone).toBe(false);
    expect(deriveSettleGate(cancelledReadiness)).toEqual({
      allowed: true,
      unresolvedBlockerIds: [],
      hold: false,
      activeDrone: false,
    });
  });

  test("copies the readiness blocker array without sharing or mutating it", () => {
    const blockers = ["t2"];
    const readiness = {
      ready: false,
      blocked: true,
      reasons: { unresolvedBlockerIds: blockers, hold: false, curvedRefusing: false },
      activeDrone: false,
    };
    const gate = deriveSettleGate(readiness);
    expect(gate.unresolvedBlockerIds).not.toBe(blockers);
    gate.unresolvedBlockerIds.push("t3");
    expect(blockers).toEqual(["t2"]);
  });
});

describe("task filtering and ordering", () => {
  const tasks: TaskRecord[] = [
    makeTask({ id: "a10", projectId: "projA", key: "APP-10" }),
    makeTask({ id: "a2", projectId: "projA", key: "APP-2" }),
    makeTask({ id: "a1", projectId: "projA", key: "APP-1" }),
    makeTask({
      id: "a20",
      projectId: "projA",
      key: "APP-20",
      status: "done",
      outcome: "done",
    }),
    makeTask({ id: "a3", projectId: "projA", key: "APP-3", status: "active" }),
    makeTask({ id: "a4", projectId: "projA", key: "APP-4", held: true }),
    makeTask({ id: "b5", projectId: "projB", key: "APP-5" }),
  ];

  test("filters by project focus and orders by project then natural key", () => {
    const before = tasks.map((task) => task.id);
    const readyInA = filterAndOrderTasks(tasks, [], "ready", " projA ");
    expect(readyInA.map((task) => task.key)).toEqual([
      "APP-1",
      "APP-2",
      "APP-10",
    ]);
    expect(tasks.map((task) => task.id)).toEqual(before);

    const allReady = filterAndOrderTasks(tasks, [], "ready", null);
    expect(allReady.map((task) => task.key)).toEqual([
      "APP-1",
      "APP-2",
      "APP-10",
      "APP-5",
    ]);
    expect(filterAndOrderTasks(tasks, [], "ready", "   ")).toHaveLength(4);
  });

  test("filters closed, active, and blocked tasks", () => {
    expect(
      filterAndOrderTasks(tasks, [], "closed", null).map((task) => task.key),
    ).toEqual(["APP-20"]);
    expect(
      filterAndOrderTasks(tasks, [], "active", null).map((task) => task.key),
    ).toEqual(["APP-3"]);
    expect(
      filterAndOrderTasks(tasks, [], "blocked", "projA").map((task) => task.key),
    ).toEqual(["APP-4"]);
  });

  test("uses plain string fallback for non-numeric suffixes", () => {
    const mixed = [
      makeTask({ id: "t1", key: "TASK-2" }),
      makeTask({ id: "t2", key: "TASK-10" }),
      makeTask({ id: "t3", key: "TASK-beta" }),
      makeTask({ id: "t4", key: "ALPHA-9" }),
    ];
    expect(
      filterAndOrderTasks(mixed, [], "ready", null).map((task) => task.key),
    ).toEqual(["ALPHA-9", "TASK-2", "TASK-10", "TASK-beta"]);
  });
});

describe("task hierarchy and links", () => {
  test("resolves parent and naturally ordered children while ignoring self", () => {
    const parent = makeTask({ id: "p1", key: "T-1" });
    const child10 = makeTask({ id: "c1", key: "T-10", parentId: "p1" });
    const child2 = makeTask({ id: "c2", key: "T-2", parentId: "p1" });
    const selfParent = makeTask({ id: "s1", parentId: "s1" });
    const all = [parent, child10, child2, selfParent];

    const parentResult = getTaskParentChildren(parent, all);
    expect(parentResult.parent).toBeNull();
    expect(parentResult.children.map((task) => task.id)).toEqual(["c2", "c1"]);

    const childResult = getTaskParentChildren(child10, all);
    expect(childResult.parent?.id).toBe("p1");
    expect(childResult.children).toEqual([]);

    expect(getTaskParentChildren(selfParent, all).parent).toBeNull();
    expect(
      getTaskParentChildren(makeTask({ id: "x", parentId: "missing" }), all)
        .parent,
    ).toBeNull();
  });

  test("computes link views with directions, dedupe, resolution, and ordering", () => {
    const linkOut = {
      id: "link-out",
      kind: "blocks" as const,
      subjectTaskId: "t1",
      objectTaskId: "t2",
    };
    const linkIn = {
      id: "link-in",
      kind: "blocks" as const,
      subjectTaskId: "t2",
      objectTaskId: "t1",
    };
    const linkRelated = {
      id: "link-related",
      kind: "related" as const,
      subjectTaskId: "t3",
      objectTaskId: "t1",
    };
    const task = makeTask({ id: "t1", key: "T-1", links: [linkOut] });
    const task2 = makeTask({ id: "t2", key: "T-2", title: "Two", links: [linkOut, linkIn] });
    const task3 = makeTask({ id: "t3", key: "T-3", title: "Three", links: [linkRelated] });

    const views = getTaskLinkViews(task, [task, task2, task3]);
    expect(views.map((view) => view.id)).toEqual([
      "link-in",
      "link-out",
      "link-related",
    ]);
    expect(views[0]).toEqual({
      id: "link-in",
      kind: "blocks",
      direction: "incoming",
      otherTaskId: "t2",
      otherTaskKey: "T-2",
      otherTaskTitle: "Two",
    });
    expect(views[1]).toEqual({
      id: "link-out",
      kind: "blocks",
      direction: "outgoing",
      otherTaskId: "t2",
      otherTaskKey: "T-2",
      otherTaskTitle: "Two",
    });
    expect(views[2]).toEqual({
      id: "link-related",
      kind: "related",
      direction: "incoming",
      otherTaskId: "t3",
      otherTaskKey: "T-3",
      otherTaskTitle: "Three",
    });

    const missingOther = makeTask({
      id: "t4",
      key: "T-4",
      links: [
        {
          id: "link-missing",
          kind: "related",
          subjectTaskId: "t9",
          objectTaskId: "t4",
        },
      ],
    });
    expect(getTaskLinkViews(missingOther, [missingOther])).toEqual([
      {
        id: "link-missing",
        kind: "related",
        direction: "incoming",
        otherTaskId: "t9",
        otherTaskKey: null,
        otherTaskTitle: null,
      },
    ]);
  });
});

describe("task-scoped cards", () => {
  test("returns task-scoped open cards decision-first and history newest-closed-first", () => {
    const openNote = makeCard({
      id: "c1",
      taskId: "t1",
      status: CardStatus.Open,
      createdAt: "2026-12-20T00:02:00.000Z",
    });
    const openDecision = makeCard({
      id: "c2",
      taskId: "t1",
      status: CardStatus.Open,
      actions: [makeAction("a1")],
      createdAt: "2026-12-20T00:03:00.000Z",
    });
    const answered = makeCard({
      id: "c3",
      taskId: "t1",
      status: CardStatus.Answered,
      createdAt: "2026-12-20T00:01:00.000Z",
      answeredAt: "2026-12-20T00:05:00.000Z",
    });
    const withdrawn = makeCard({
      id: "c4",
      taskId: "t1",
      status: CardStatus.Withdrawn,
      createdAt: "2026-12-20T00:01:00.000Z",
      withdrawnAt: "2026-12-20T00:04:00.000Z",
    });
    const otherTask = makeCard({
      id: "c5",
      taskId: "t2",
      status: CardStatus.Open,
    });

    const scoped = getTaskScopedCards("t1", [
      openNote,
      answered,
      otherTask,
      openDecision,
      withdrawn,
    ]);
    expect(scoped.open.map((card) => card.id)).toEqual(["c2", "c1"]);
    expect(scoped.history.map((card) => card.id)).toEqual(["c3", "c4"]);
    expect(getTaskScopedCards("missing", [openNote])).toEqual({
      open: [],
      history: [],
    });
  });
});

describe("action plans", () => {
  test("plans settle task with trimmed summary and refuses closed tasks", () => {
    const open = makeTask({ id: "t1" });
    const accepted = planSettleTask({
      task: open,
      outcome: "done",
      summary: "  finished it  ",
    });
    expect(accepted).toEqual({
      kind: "accepted",
      command: {
        type: "settle_task",
        content: { taskId: "t1", outcome: "done", summary: "finished it" },
      },
    });

    const withoutSummary = planSettleTask({
      task: open,
      outcome: "dropped",
      summary: "   ",
    });
    expect(withoutSummary.kind).toBe("accepted");
    if (withoutSummary.kind === "accepted") {
      expect(withoutSummary.command).toEqual({
        type: "settle_task",
        content: { taskId: "t1", outcome: "dropped" },
      });
      expect("summary" in withoutSummary.command.content).toBe(false);
    }

    expect(
      planSettleTask({
        task: makeTask({ id: "t2", status: "done", outcome: "done" }),
        outcome: "done",
      }),
    ).toEqual({ kind: "refused", reason: "task_not_open" });
    expect(
      planSettleTask({
        task: makeTask({ id: "t3", status: "dropped", outcome: "dropped" }),
        outcome: "dropped",
      }),
    ).toEqual({ kind: "refused", reason: "task_not_open" });

    expect(
      planSettleTask({
        task: open,
        outcome: "done",
        summary: "x".repeat(4097),
      }),
    ).toEqual({ kind: "refused", reason: "invalid_input" });
    expect(
      planSettleTask({
        task: open,
        outcome: "done",
        summary: "é".repeat(2049),
      }),
    ).toEqual({ kind: "refused", reason: "invalid_input" });
    expect(
      planSettleTask({
        task: open,
        outcome: "done",
        summary: "x".repeat(4096),
      }).kind,
    ).toBe("accepted");
  });

  test("does not pre-refuse settle for active drones or open children", () => {
    const parent = makeTask({ id: "t1" });
    const child = makeTask({ id: "c1", parentId: "t1" });
    const drone = makeDrone({ id: "d1", taskId: "t1", status: "running" });
    const plan = planSettleTask({
      task: parent,
      outcome: "done",
      summary: "closing",
    });
    expect(plan.kind).toBe("accepted");
    expect(child.parentId).toBe("t1");
    expect(drone.status).toBe("running");
  });

  test("plans steer drone refusals and trimmed command", () => {
    expect(
      planSteerDrone({ drone: null, message: "hello" }),
    ).toEqual({ kind: "refused", reason: "drone_not_active" });
    expect(
      planSteerDrone({
        drone: makeDrone({ id: "d1", status: "done" }),
        message: "hello",
      }),
    ).toEqual({ kind: "refused", reason: "drone_terminal" });
    expect(
      planSteerDrone({
        drone: makeDrone({ id: "d1", status: "running" }),
        message: "   ",
      }),
    ).toEqual({ kind: "refused", reason: "empty_message" });
    expect(
      planSteerDrone({
        drone: makeDrone({ id: "d1", status: "running" }),
        message: "x".repeat(4097),
      }),
    ).toEqual({ kind: "refused", reason: "invalid_input" });
    expect(
      planSteerDrone({
        drone: makeDrone({ id: "d1", status: "idle" }),
        message: "  continue  ",
      }),
    ).toEqual({
      kind: "accepted",
      command: {
        type: "steer_drone",
        content: { droneId: "d1", message: "continue" },
      },
    });
  });

  test("plans cancel drone refusals and command", () => {
    expect(planCancelDrone({ drone: null })).toEqual({
      kind: "refused",
      reason: "drone_not_active",
    });
    expect(
      planCancelDrone({ drone: makeDrone({ id: "d1", status: "cancelled" }) }),
    ).toEqual({ kind: "refused", reason: "drone_terminal" });
    expect(
      planCancelDrone({ drone: makeDrone({ id: "d1", status: "running" }) }),
    ).toEqual({
      kind: "accepted",
      command: { type: "cancel_drone", content: { droneId: "d1" } },
    });
  });
});

describe("refusal mapping", () => {
  test("maps priority tokens from code and message", () => {
    expect(
      classifyTaskRefusal({
        code: "conflict",
        message: "open_children: task has open children",
      }),
    ).toBe("open_children");
    expect(
      classifyTaskRefusal({
        code: "conflict",
        message: "active_drone: a drone is running",
      }),
    ).toBe("active_drone");
    expect(
      classifyTaskRefusal({
        code: "forbidden",
        message: "curved_owned_field: field is owned by Curved",
      }),
    ).toBe("curved_owned_field");
    expect(
      classifyTaskRefusal({
        code: "conflict",
        message: "curved_owned_field and curved_owned both present",
      }),
    ).toBe("curved_owned_field");
    expect(
      classifyTaskRefusal({
        code: "conflict",
        message: "task_not_open",
      }),
    ).toBe("task_not_open");
    expect(
      classifyTaskRefusal({
        code: "conflict",
        message: "drone_terminal",
      }),
    ).toBe("drone_terminal");
    expect(
      classifyTaskRefusal({
        code: "conflict",
        message: "drone_not_active",
      }),
    ).toBe("drone_not_active");
    expect(
      classifyTaskRefusal({
        code: "conflict",
        message: "drone_not_found",
      }),
    ).toBe("drone_not_active");
    expect(
      classifyTaskRefusal({
        code: "invalid_command",
        message: "empty_message",
      }),
    ).toBe("empty_message");
    expect(
      classifyTaskRefusal({
        code: "conflict",
        message: "OPEN_CHILDREN active_drone",
      }),
    ).toBe("open_children");
  });

  test("maps code fallbacks and defaults", () => {
    expect(
      classifyTaskRefusal({ code: "invalid_command", message: "bad" }),
    ).toBe("invalid_input");
    expect(
      classifyTaskRefusal({ code: "network_error", message: "offline" }),
    ).toBe("generic");
    expect(
      classifyTaskRefusal({ code: "invalid_response", message: "bad json" }),
    ).toBe("generic");
    expect(
      classifyTaskRefusal({
        code: "conflict",
        message: "something else",
        generic: true,
      }),
    ).toBe("generic");
    expect(
      classifyTaskRefusal({ code: "conflict", message: "already exists" }),
    ).toBe("refused");
    expect(
      classifyTaskRefusal({ code: "forbidden", message: "nope" }),
    ).toBe("refused");
    expect(
      classifyTaskRefusal({ code: "unknown_code", message: "?" }),
    ).toBe("generic");
  });

  test("creates a TaskCommandError with mapped reason and original code", () => {
    const error = createTaskCommandError({
      code: "conflict",
      message: "active_drone: busy",
      retryable: false,
    });
    expect(error).toBeInstanceOf(TaskCommandError);
    expect(error).toBeInstanceOf(Error);
    expect(error.reason).toBe("active_drone");
    expect(error.code).toBe("conflict");
    expect(error.message).toBe("active_drone: busy");
    expect(error.name).toBe("TaskCommandError");
  });
});
