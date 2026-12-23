import { describe, expect, test } from "bun:test";

import {
  CardAuthor,
  CardStatus,
  type CardSnapshot,
} from "../contract/generated";
import { getMessage } from "../generated/messages";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import {
  buildCardFindModel,
  cardAuthorLabel,
  cardCheckStatusLabel,
  cardKindLabel,
  cardStatusLabel,
  deriveCardMetaLabels,
  matchesForField,
  sortCardMessages,
  taskHumanLabel,
  type CardFindMatch,
} from "./cardFind";
import type { CardEvidence, CardMessage } from "./cardWire";

const PROJECTS = [{ id: "p1", name: "Alpha" }];

function makeCard(overrides: Partial<CardSnapshot> = {}): CardSnapshot {
  return {
    id: "card-1",
    author: CardAuthor.Host,
    title: "Needle card",
    status: CardStatus.Open,
    currentRevisionId: "rev-1",
    actions: [],
    projectId: "p1",
    taskId: "t1",
    droneId: "d1",
    sessionId: "s1",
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
    key: "T-1",
    title: "Fix pipeline",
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
    taskId: "t2",
    status: "idle",
    modelRole: "default",
    report: null,
    evidence: null,
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    ...overrides,
  };
}

const TASKS: TaskRecord[] = [
  makeTask({ id: "t1", key: "T-1", title: "Fix pipeline" }),
  makeTask({ id: "t2", key: "T-2", title: "Watch needle" }),
];

const DRONES: DroneRecord[] = [makeDrone({ id: "d1", taskId: "t2" })];

function makeEvidence(overrides: Partial<CardEvidence> = {}): CardEvidence {
  return {
    whatChanged: "changed needle",
    verified: "Ran the tests",
    risk: "Low",
    notDone: "No browser",
    pictures: { before: [], after: [] },
    checks: [
      { name: "needle-check", status: "passed", summary: "summary needle" },
      { name: "other", status: "skipped" },
    ],
    ...overrides,
  };
}

function makeMessage(
  overrides: Partial<CardMessage> & { id: string },
): CardMessage {
  return {
    cardId: "card-1",
    author: CardAuthor.Host,
    body: "hello",
    createdAt: "2026-12-16T00:00:00.000Z",
    ...overrides,
  };
}

describe("label helpers", () => {
  test("maps author labels with fallback", () => {
    expect(cardAuthorLabel("host")).toBe(getMessage("speakers.host"));
    expect(cardAuthorLabel("mind")).toBe(getMessage("speakers.mind"));
    expect(cardAuthorLabel("drone")).toBe(getMessage("speakers.drone"));
    expect(cardAuthorLabel("citizen")).toBe(getMessage("speakers.citizen"));
    expect(cardAuthorLabel("stranger")).toBe(getMessage("speakers.other"));
  });

  test("maps status labels with open fallback", () => {
    expect(cardStatusLabel("answered")).toBe("Answered");
    expect(cardStatusLabel("withdrawn")).toBe("Withdrawn");
    expect(cardStatusLabel("open")).toBe("Open");
    expect(cardStatusLabel("other")).toBe("Open");
  });

  test("maps kind labels", () => {
    expect(cardKindLabel("decision")).toBe("Decision");
    expect(cardKindLabel("note")).toBe("Note");
  });

  test("maps check status labels with unknown fallback", () => {
    expect(cardCheckStatusLabel("passed")).toBe("Passed");
    expect(cardCheckStatusLabel("failed")).toBe("Failed");
    expect(cardCheckStatusLabel("skipped")).toBe("Skipped");
    expect(cardCheckStatusLabel("running")).toBe("Running");
    expect(cardCheckStatusLabel("bogus")).toBe("Unknown");
  });

  test("builds task human label", () => {
    expect(taskHumanLabel(makeTask({ id: "t", key: "T-1", title: "Fix" }))).toBe(
      "T-1 Fix",
    );
    expect(taskHumanLabel(makeTask({ id: "t", key: " T-1 ", title: "  " }))).toBe(
      "T-1",
    );
    expect(taskHumanLabel(makeTask({ id: "t", key: "", title: " Fix " }))).toBe(
      "Fix",
    );
    expect(taskHumanLabel(makeTask({ id: "t", key: " ", title: "" }))).toBeNull();
  });

  test("sorts messages stably by createdAt", () => {
    const messages = [
      makeMessage({ id: "late", createdAt: "2026-12-17T00:00:00.000Z" }),
      makeMessage({ id: "bad-a", createdAt: "not-a-date" }),
      makeMessage({ id: "early", createdAt: "2026-12-15T00:00:00.000Z" }),
      makeMessage({ id: "bad-b", createdAt: "also-bad" }),
    ];
    expect(sortCardMessages(messages).map((message) => message.id)).toEqual([
      "bad-a",
      "bad-b",
      "early",
      "late",
    ]);
  });
});

describe("deriveCardMetaLabels", () => {
  test("derives labels from catalog and records", () => {
    const labels = deriveCardMetaLabels({
      card: makeCard(),
      projects: PROJECTS,
      tasks: TASKS,
      drones: DRONES,
    });
    expect(labels).toEqual({
      kind: "Note",
      status: "Open",
      author: "Tessik",
      project: "Project: Alpha",
      task: "Task: T-1 Fix pipeline",
      drone: "Drone: T-2 Watch needle",
      conversation: "Conversation",
    });
  });

  test("uses unknown fallbacks and null for absent scopes", () => {
    const labels = deriveCardMetaLabels({
      card: makeCard({
        projectId: "missing",
        taskId: "missing",
        droneId: "missing",
        sessionId: undefined,
      }),
      projects: PROJECTS,
      tasks: TASKS,
      drones: DRONES,
    });
    expect(labels.project).toBe("Project");
    expect(labels.task).toBe("Task");
    expect(labels.drone).toBe("Drone");
    expect(labels.conversation).toBeNull();
  });

  test("falls back to unknown when drone task is missing", () => {
    const labels = deriveCardMetaLabels({
      card: makeCard(),
      projects: PROJECTS,
      tasks: TASKS,
      drones: [makeDrone({ id: "d1", taskId: "missing" })],
    });
    expect(labels.drone).toBe("Drone");
  });
});

describe("buildCardFindModel", () => {
  const messages: CardMessage[] = [
    makeMessage({
      id: "m-late",
      author: "citizen",
      body: "later second",
      createdAt: "2026-12-17T00:00:00.000Z",
    }),
    makeMessage({
      id: "m-early",
      author: CardAuthor.Host,
      body: "reply needle",
      createdAt: "2026-12-15T00:00:00.000Z",
    }),
  ];

  test("builds fields in exact order with exact keys and regions", () => {
    const model = buildCardFindModel({
      card: makeCard(),
      body: "Body with needle twice needle",
      evidence: makeEvidence(),
      messages,
      projects: PROJECTS,
      tasks: TASKS,
      drones: DRONES,
      query: "",
    });

    expect(model.fields).toEqual([
      {
        key: "title",
        region: "title",
        text: "Needle card",
        hostRendered: true,
      },
      { key: "meta:kind", region: "meta", text: "Note", hostRendered: true },
      { key: "meta:status", region: "meta", text: "Open", hostRendered: true },
      {
        key: "meta:author",
        region: "meta",
        text: "Tessik",
        hostRendered: true,
      },
      {
        key: "meta:project",
        region: "meta",
        text: "Project: Alpha",
        hostRendered: true,
      },
      {
        key: "meta:task",
        region: "meta",
        text: "Task: T-1 Fix pipeline",
        hostRendered: true,
      },
      {
        key: "meta:drone",
        region: "meta",
        text: "Drone: T-2 Watch needle",
        hostRendered: true,
      },
      {
        key: "meta:conversation",
        region: "meta",
        text: "Conversation",
        hostRendered: true,
      },
      {
        key: "body",
        region: "body",
        text: "Body with needle twice needle",
        hostRendered: false,
      },
      {
        key: "evidence:whatChanged:label",
        region: "evidence",
        text: "What changed",
        hostRendered: true,
      },
      {
        key: "evidence:whatChanged:value",
        region: "evidence",
        text: "changed needle",
        hostRendered: true,
      },
      {
        key: "evidence:verified:label",
        region: "evidence",
        text: "Verified",
        hostRendered: true,
      },
      {
        key: "evidence:verified:value",
        region: "evidence",
        text: "Ran the tests",
        hostRendered: true,
      },
      {
        key: "evidence:risk:label",
        region: "evidence",
        text: "Risk",
        hostRendered: true,
      },
      {
        key: "evidence:risk:value",
        region: "evidence",
        text: "Low",
        hostRendered: true,
      },
      {
        key: "evidence:notDone:label",
        region: "evidence",
        text: "Not done",
        hostRendered: true,
      },
      {
        key: "evidence:notDone:value",
        region: "evidence",
        text: "No browser",
        hostRendered: true,
      },
      {
        key: "checks:0:name",
        region: "checks",
        text: "needle-check",
        hostRendered: true,
      },
      {
        key: "checks:0:status",
        region: "checks",
        text: "Passed",
        hostRendered: true,
      },
      {
        key: "checks:0:summary",
        region: "checks",
        text: "summary needle",
        hostRendered: true,
      },
      {
        key: "checks:1:name",
        region: "checks",
        text: "other",
        hostRendered: true,
      },
      {
        key: "checks:1:status",
        region: "checks",
        text: "Skipped",
        hostRendered: true,
      },
      {
        key: "replies:0:author",
        region: "replies",
        text: "Tessik",
        hostRendered: true,
      },
      {
        key: "replies:0:body",
        region: "replies",
        text: "reply needle",
        hostRendered: true,
      },
      {
        key: "replies:1:author",
        region: "replies",
        text: "You",
        hostRendered: true,
      },
      {
        key: "replies:1:body",
        region: "replies",
        text: "later second",
        hostRendered: true,
      },
    ]);
    expect(model.matches).toEqual([]);
  });

  test("matches across regions with sequential global indices", () => {
    const model = buildCardFindModel({
      card: makeCard(),
      body: "Body with needle twice needle",
      evidence: makeEvidence(),
      messages,
      projects: PROJECTS,
      tasks: TASKS,
      drones: DRONES,
      query: "needle",
    });

    const expected: CardFindMatch[] = [
      { fieldKey: "title", region: "title", start: 0, end: 6, index: 0 },
      {
        fieldKey: "meta:drone",
        region: "meta",
        start: "Drone: T-2 Watch needle".indexOf("needle"),
        end: "Drone: T-2 Watch needle".indexOf("needle") + 6,
        index: 1,
      },
      {
        fieldKey: "body",
        region: "body",
        start: "Body with needle twice needle".indexOf("needle"),
        end: "Body with needle twice needle".indexOf("needle") + 6,
        index: 2,
      },
      {
        fieldKey: "body",
        region: "body",
        start: "Body with needle twice needle".lastIndexOf("needle"),
        end: "Body with needle twice needle".lastIndexOf("needle") + 6,
        index: 3,
      },
      {
        fieldKey: "evidence:whatChanged:value",
        region: "evidence",
        start: "changed needle".indexOf("needle"),
        end: "changed needle".indexOf("needle") + 6,
        index: 4,
      },
      {
        fieldKey: "checks:0:name",
        region: "checks",
        start: 0,
        end: 6,
        index: 5,
      },
      {
        fieldKey: "checks:0:summary",
        region: "checks",
        start: "summary needle".indexOf("needle"),
        end: "summary needle".indexOf("needle") + 6,
        index: 6,
      },
      {
        fieldKey: "replies:0:body",
        region: "replies",
        start: "reply needle".indexOf("needle"),
        end: "reply needle".indexOf("needle") + 6,
        index: 7,
      },
    ];
    expect(model.matches).toEqual(expected);
  });

  test("is case-insensitive", () => {
    const lower = buildCardFindModel({
      card: makeCard(),
      body: "Body NEEDLE",
      evidence: null,
      messages: [],
      query: "needle",
    });
    const upper = buildCardFindModel({
      card: makeCard(),
      body: "Body NEEDLE",
      evidence: null,
      messages: [],
      query: "NeEdLe",
    });
    expect(lower.matches).toEqual(upper.matches);
    expect(lower.matches.map((match) => match.fieldKey)).toEqual([
      "title",
      "body",
    ]);
  });

  test("matches reply authors and evidence labels", () => {
    const authorModel = buildCardFindModel({
      card: makeCard(),
      body: "",
      evidence: null,
      messages: [makeMessage({ id: "m1", author: "citizen", body: "hi" })],
      query: "you",
    });
    expect(authorModel.matches).toEqual([
      {
        fieldKey: "replies:0:author",
        region: "replies",
        start: 0,
        end: 3,
        index: 0,
      },
    ]);

    const labelModel = buildCardFindModel({
      card: makeCard({ title: "" }),
      body: "",
      evidence: makeEvidence(),
      messages: [],
      query: "verified",
    });
    expect(labelModel.matches.map((match) => match.fieldKey)).toContain(
      "evidence:verified:label",
    );
  });

  test("returns no matches for empty, whitespace, or non-matching queries", () => {
    const base = {
      card: makeCard(),
      body: "Body text",
      evidence: makeEvidence(),
      messages,
      query: "",
    };
    expect(buildCardFindModel(base).matches).toEqual([]);
    expect(buildCardFindModel({ ...base, query: "   " }).matches).toEqual([]);
    expect(buildCardFindModel({ ...base, query: "zzzz" }).matches).toEqual([]);
  });

  test("omits evidence and checks when evidence is null", () => {
    const model = buildCardFindModel({
      card: makeCard(),
      body: "body",
      evidence: null,
      messages: [],
      query: "",
    });
    expect(
      model.fields.some(
        (field) =>
          field.region === "evidence" || field.region === "checks",
      ),
    ).toBe(false);
  });

  test("omits empty fields", () => {
    const model = buildCardFindModel({
      card: makeCard({ title: "", sessionId: undefined }),
      body: "",
      evidence: null,
      messages: [],
      query: "",
    });
    expect(model.fields.map((field) => field.key)).toEqual([
      "meta:kind",
      "meta:status",
      "meta:author",
      "meta:project",
      "meta:task",
      "meta:drone",
    ]);
  });

  test("matchesForField filters preserving order", () => {
    const model = buildCardFindModel({
      card: makeCard(),
      body: "Body with needle twice needle",
      evidence: null,
      messages: [],
      query: "needle",
    });
    const bodyMatches = matchesForField(model.matches, "body");
    expect(bodyMatches.map((match) => match.index)).toEqual([1, 2]);
    expect(matchesForField(model.matches, "missing")).toEqual([]);
  });
});
