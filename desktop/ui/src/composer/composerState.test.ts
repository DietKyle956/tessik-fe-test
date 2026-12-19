import { describe, expect, test } from "bun:test";

import {
  beginComposerTurn,
  buildSendMessageCommand,
  createComposerTurnState,
  getComposerSteeringEntries,
  IDLE_STEERING_COUNTS,
  isComposerSendKey,
  reduceComposerStreamUpdate,
  type ComposerKeyInput,
  type ComposerTurnState,
} from "./composerState";

function keyInput(overrides: Partial<ComposerKeyInput> = {}): ComposerKeyInput {
  return {
    key: "Enter",
    shiftKey: false,
    ...overrides,
  };
}

describe("buildSendMessageCommand", () => {
  test("returns null for blank text", () => {
    expect(buildSendMessageCommand("")).toBeNull();
    expect(buildSendMessageCommand("   ")).toBeNull();
    expect(buildSendMessageCommand("\n\t  \n")).toBeNull();
  });

  test("trims outer whitespace while preserving internal newlines", () => {
    const command = buildSendMessageCommand("  first line\n\n  indented line  \n");
    expect(command).toEqual({
      type: "send_message",
      payload: { text: "first line\n\n  indented line" },
    });
  });

  test("omits scope keys when scope is omitted or unscoped", () => {
    expect(buildSendMessageCommand("hello")).toEqual({
      type: "send_message",
      payload: { text: "hello" },
    });
    expect(buildSendMessageCommand("hello", {})).toEqual({
      type: "send_message",
      payload: { text: "hello" },
    });
    const command = buildSendMessageCommand("hello", {});
    expect(command).not.toBeNull();
    expect(Object.keys(command?.payload ?? {}).sort()).toEqual(["text"]);
  });

  test("includes trimmed non-empty scope ids and omits empty ones", () => {
    expect(
      buildSendMessageCommand("hello", {
        projectId: "  project-1 ",
        taskId: " task-2 ",
        cardId: " card-3 ",
      }),
    ).toEqual({
      type: "send_message",
      payload: {
        text: "hello",
        projectId: "project-1",
        taskId: "task-2",
        cardId: "card-3",
      },
    });

    const command = buildSendMessageCommand("hello", {
      projectId: "   ",
      taskId: "",
      cardId: "  card-9 ",
    });
    expect(command).toEqual({
      type: "send_message",
      payload: { text: "hello", cardId: "card-9" },
    });
    expect(command?.payload).not.toHaveProperty("projectId");
    expect(command?.payload).not.toHaveProperty("taskId");
  });

  test("omits null and undefined project ids", () => {
    expect(buildSendMessageCommand("hello", { projectId: null })).toEqual({
      type: "send_message",
      payload: { text: "hello" },
    });
    const command = buildSendMessageCommand("hello", { projectId: undefined });
    expect(command?.payload).not.toHaveProperty("projectId");
  });
});

describe("isComposerSendKey", () => {
  test("accepts plain Enter", () => {
    expect(isComposerSendKey(keyInput())).toBe(true);
    expect(isComposerSendKey(keyInput({ shiftKey: false }))).toBe(true);
  });

  test("accepts Ctrl+Enter and Meta+Enter", () => {
    expect(isComposerSendKey(keyInput({ ctrlKey: true }))).toBe(true);
    expect(isComposerSendKey(keyInput({ metaKey: true }))).toBe(true);
    expect(isComposerSendKey(keyInput({ ctrlKey: true, metaKey: true }))).toBe(true);
  });

  test("rejects Shift+Enter, Alt+Enter, and composition", () => {
    expect(isComposerSendKey(keyInput({ shiftKey: true }))).toBe(false);
    expect(isComposerSendKey(keyInput({ altKey: true }))).toBe(false);
    expect(isComposerSendKey(keyInput({ isComposing: true }))).toBe(false);
  });

  test("rejects non-Enter keys regardless of modifiers", () => {
    expect(isComposerSendKey(keyInput({ key: "a" }))).toBe(false);
    expect(isComposerSendKey(keyInput({ key: "Escape" }))).toBe(false);
    expect(isComposerSendKey(keyInput({ key: "enter" }))).toBe(false);
    expect(isComposerSendKey(keyInput({ key: "NumpadEnter" }))).toBe(false);
    expect(isComposerSendKey(keyInput({ key: " ", ctrlKey: true }))).toBe(false);
  });
});

describe("createComposerTurnState", () => {
  test("returns a fresh idle state with idle steering counts", () => {
    const first = createComposerTurnState();
    const second = createComposerTurnState();
    expect(first).toEqual({
      status: "idle",
      steering: IDLE_STEERING_COUNTS,
    });
    expect(first).not.toBe(second);
    expect(first.steering).not.toBe(second.steering);
  });
});

describe("reduceComposerStreamUpdate", () => {
  test("sanitizes steering counts and marks busy when any count is positive", () => {
    const state = reduceComposerStreamUpdate(createComposerTurnState(), {
      type: "steering_updated",
      queuedSteering: 2.9,
      queuedFollowUp: -3,
      liveSteered: 0,
    });
    expect(state).toEqual({
      status: "busy",
      steering: {
        queuedSteering: 2,
        queuedFollowUp: 0,
        liveSteered: 0,
      },
    });
  });

  test("sanitizes non-finite counts to zero and keeps idle when all are zero", () => {
    const idle = createComposerTurnState();
    const state = reduceComposerStreamUpdate(idle, {
      type: "steering_updated",
      queuedSteering: Number.NaN,
      queuedFollowUp: Number.POSITIVE_INFINITY,
      liveSteered: Number.NEGATIVE_INFINITY,
    });
    expect(state).toEqual({
      status: "idle",
      steering: { ...IDLE_STEERING_COUNTS },
    });
  });

  test("preserves busy status when counts drop to zero", () => {
    const busy: ComposerTurnState = {
      status: "busy",
      steering: { queuedSteering: 1, queuedFollowUp: 0, liveSteered: 0 },
    };
    const state = reduceComposerStreamUpdate(busy, {
      type: "steering_updated",
      queuedSteering: 0,
      queuedFollowUp: 0,
      liveSteered: 0,
    });
    expect(state).toEqual({
      status: "busy",
      steering: { ...IDLE_STEERING_COUNTS },
    });
  });

  test("returns the same reference when a steering update changes nothing", () => {
    const idle = createComposerTurnState();
    expect(
      reduceComposerStreamUpdate(idle, {
        type: "steering_updated",
        queuedSteering: 0,
        queuedFollowUp: 0,
        liveSteered: 0,
      }),
    ).toBe(idle);

    const busy: ComposerTurnState = {
      status: "busy",
      steering: { queuedSteering: 1, queuedFollowUp: 2, liveSteered: 3 },
    };
    expect(
      reduceComposerStreamUpdate(busy, {
        type: "steering_updated",
        queuedSteering: 1,
        queuedFollowUp: 2,
        liveSteered: 3,
      }),
    ).toBe(busy);
  });

  test("resets to idle and clears steering on idle or exited status", () => {
    const busy: ComposerTurnState = {
      status: "busy",
      steering: { queuedSteering: 1, queuedFollowUp: 2, liveSteered: 3 },
    };
    expect(
      reduceComposerStreamUpdate(busy, { type: "session_status", state: "idle" }),
    ).toEqual({
      status: "idle",
      steering: { ...IDLE_STEERING_COUNTS },
    });
    expect(
      reduceComposerStreamUpdate(busy, { type: "session_status", state: "exited" }),
    ).toEqual({
      status: "idle",
      steering: { ...IDLE_STEERING_COUNTS },
    });
  });

  test("returns the same reference for idle/exited when already idle with zero steering", () => {
    const idle = createComposerTurnState();
    expect(
      reduceComposerStreamUpdate(idle, { type: "session_status", state: "idle" }),
    ).toBe(idle);
    expect(
      reduceComposerStreamUpdate(idle, { type: "session_status", state: "exited" }),
    ).toBe(idle);
  });

  test("marks busy on busy/compacting while keeping steering counts", () => {
    const idle = createComposerTurnState();
    expect(
      reduceComposerStreamUpdate(idle, { type: "session_status", state: "busy" }),
    ).toEqual({
      status: "busy",
      steering: { ...IDLE_STEERING_COUNTS },
    });

    const busyWithSteering: ComposerTurnState = {
      status: "busy",
      steering: { queuedSteering: 1, queuedFollowUp: 2, liveSteered: 3 },
    };
    expect(
      reduceComposerStreamUpdate(busyWithSteering, {
        type: "session_status",
        state: "compacting",
      }),
    ).toBe(busyWithSteering);
  });

  test("changes status from idle to busy with existing steering counts on busy status", () => {
    const idleWithSteering: ComposerTurnState = {
      status: "idle",
      steering: { queuedSteering: 4, queuedFollowUp: 5, liveSteered: 6 },
    };
    expect(
      reduceComposerStreamUpdate(idleWithSteering, {
        type: "session_status",
        state: "busy",
      }),
    ).toEqual({
      status: "busy",
      steering: { queuedSteering: 4, queuedFollowUp: 5, liveSteered: 6 },
    });
  });
});

describe("beginComposerTurn", () => {
  test("marks idle state busy and clears steering", () => {
    const idle = createComposerTurnState();
    const next = beginComposerTurn(idle);
    expect(next).toEqual({
      status: "busy",
      steering: { ...IDLE_STEERING_COUNTS },
    });
    expect(next).not.toBe(idle);
  });

  test("clears stale steering when beginning from idle", () => {
    const idleWithSteering: ComposerTurnState = {
      status: "idle",
      steering: { queuedSteering: 1, queuedFollowUp: 2, liveSteered: 3 },
    };
    expect(beginComposerTurn(idleWithSteering)).toEqual({
      status: "busy",
      steering: { ...IDLE_STEERING_COUNTS },
    });
  });

  test("keeps steering counts and returns the same state when already busy", () => {
    const busy: ComposerTurnState = {
      status: "busy",
      steering: { queuedSteering: 1, queuedFollowUp: 2, liveSteered: 3 },
    };
    const next = beginComposerTurn(busy);
    expect(next).toBe(busy);
    expect(next).toEqual(busy);

    const busyZero: ComposerTurnState = {
      status: "busy",
      steering: { ...IDLE_STEERING_COUNTS },
    };
    expect(beginComposerTurn(busyZero)).toBe(busyZero);
  });
});

describe("getComposerSteeringEntries", () => {
  test("returns no entries while idle even with steering counts", () => {
    const idle: ComposerTurnState = {
      status: "idle",
      steering: { queuedSteering: 1, queuedFollowUp: 2, liveSteered: 3 },
    };
    expect(getComposerSteeringEntries(idle)).toEqual([]);
    expect(getComposerSteeringEntries(createComposerTurnState())).toEqual([]);
  });

  test("returns entries in live_steered, queued_steering, queued_follow_up order", () => {
    const busy: ComposerTurnState = {
      status: "busy",
      steering: { queuedSteering: 2, queuedFollowUp: 4, liveSteered: 1 },
    };
    expect(getComposerSteeringEntries(busy)).toEqual([
      {
        kind: "live_steered",
        count: 1,
        messageId: "composer.steering.liveSteered",
      },
      {
        kind: "queued_steering",
        count: 2,
        messageId: "composer.steering.queuedSteering",
      },
      {
        kind: "queued_follow_up",
        count: 4,
        messageId: "composer.steering.queuedFollowUp",
      },
    ]);
  });

  test("omits zero counts and returns an empty list when busy with no steering", () => {
    const busy: ComposerTurnState = {
      status: "busy",
      steering: { queuedSteering: 0, queuedFollowUp: 3, liveSteered: 0 },
    };
    expect(getComposerSteeringEntries(busy)).toEqual([
      {
        kind: "queued_follow_up",
        count: 3,
        messageId: "composer.steering.queuedFollowUp",
      },
    ]);

    const busyZero: ComposerTurnState = {
      status: "busy",
      steering: { ...IDLE_STEERING_COUNTS },
    };
    expect(getComposerSteeringEntries(busyZero)).toEqual([]);
  });
});
