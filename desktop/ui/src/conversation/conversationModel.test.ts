import { describe, expect, test } from "bun:test";

import {
  applyConversationUpdate,
  createEmptyConversationState,
  normalizeConversationTimestamp,
  parseConversationSessionId,
  parseConversationStreamEvent,
  parseConversationTranscript,
} from "./conversationModel";
import type {
  ConversationItem,
  ConversationState,
  ConversationTranscriptParseOutcome,
} from "./conversationWire";

function parseTranscriptOk(input: unknown): ConversationItem[] {
  const outcome = parseConversationTranscript(input);
  if (outcome.kind !== "ok") {
    throw new Error(`expected ok, got ${outcome.kind}: ${outcome.reason}`);
  }
  return outcome.items;
}

function parseStreamOk(input: unknown) {
  const outcome = parseConversationStreamEvent(input);
  if (outcome.kind !== "ok") {
    throw new Error(`expected ok, got ${outcome.kind}: ${outcome.reason}`);
  }
  return outcome;
}

describe("createEmptyConversationState", () => {
  test("returns idle state with no items", () => {
    expect(createEmptyConversationState()).toEqual({
      status: "idle",
      items: [],
    });
  });
});

describe("normalizeConversationTimestamp", () => {
  test("normalizes valid strings to ISO and rejects invalid values", () => {
    expect(normalizeConversationTimestamp("2026-12-20T10:00:00+02:00")).toBe(
      "2026-12-20T08:00:00.000Z",
    );
    expect(normalizeConversationTimestamp("2026-12-20T10:00:00Z")).toBe(
      "2026-12-20T10:00:00.000Z",
    );
    expect(normalizeConversationTimestamp("")).toBeUndefined();
    expect(normalizeConversationTimestamp("not-a-date")).toBeUndefined();
    expect(normalizeConversationTimestamp(123)).toBeUndefined();
    expect(normalizeConversationTimestamp(null)).toBeUndefined();
    expect(normalizeConversationTimestamp(undefined)).toBeUndefined();
  });
});

describe("parseConversationSessionId", () => {
  test("returns null for invalid or empty inputs", () => {
    expect(parseConversationSessionId([])).toBeNull();
    expect(
      parseConversationSessionId([null, 42, {}, { id: "" }]),
    ).toBeNull();
    expect(
      parseConversationSessionId(null as unknown as readonly unknown[]),
    ).toBeNull();
  });

  test("prefers open mind sessions over newer closed ones", () => {
    const sessions = [
      {
        id: "closed-newer",
        kind: "mind",
        status: "closed",
        updatedAt: "2026-12-20T12:00:00.000Z",
      },
      {
        id: "open-older",
        kind: "mind",
        status: "open",
        updatedAt: "2026-12-20T09:00:00.000Z",
      },
      {
        id: "open-newest",
        sessionKind: "mind",
        status: "open",
        updated_at: "2026-12-20T11:00:00.000Z",
      },
      {
        id: "drone-open",
        kind: "drone",
        status: "open",
        updatedAt: "2026-12-20T13:00:00.000Z",
      },
    ];
    expect(parseConversationSessionId(sessions)).toBe("open-newest");
  });

  test("falls back to all mind sessions when none are open", () => {
    const sessions = [
      {
        id: "closed-older",
        kind: "mind",
        status: "closed",
        updatedAt: "2026-12-20T01:00:00.000Z",
      },
      {
        id: "closed-newer",
        session_kind: "mind",
        updatedAt: "2026-12-20T02:00:00.000Z",
      },
      {
        id: "closed-no-time",
        kind: "mind",
        status: "closed",
      },
    ];
    expect(parseConversationSessionId(sessions)).toBe("closed-newer");
  });

  test("uses updatedAt before createdAt and supports snake_case aliases", () => {
    const sessions = [
      {
        id: "created-later",
        kind: "mind",
        status: "open",
        createdAt: "2026-12-20T10:00:00.000Z",
      },
      {
        id: "updated-snake",
        session_kind: "mind",
        status: "open",
        updated_at: "2026-12-20T09:00:00.000Z",
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ];
    expect(parseConversationSessionId(sessions)).toBe("created-later");

    const snakeOnly = [
      {
        id: "snake-created",
        session_kind: "mind",
        status: "closed",
        created_at: "2026-12-20T08:00:00.000Z",
      },
    ];
    expect(parseConversationSessionId(snakeOnly)).toBe("snake-created");
  });

  test("keeps earliest array order on timestamp ties", () => {
    const sessions = [
      {
        id: "first",
        kind: "mind",
        status: "open",
        updatedAt: "2026-12-20T10:00:00.000Z",
      },
      {
        id: "second",
        kind: "mind",
        status: "open",
        updatedAt: "2026-12-20T10:00:00.000Z",
      },
    ];
    expect(parseConversationSessionId(sessions)).toBe("first");
  });

  test("ignores invalid ids, non-mind kinds, and invalid timestamps", () => {
    const sessions = [
      { id: "", kind: "mind", status: "open", updatedAt: "2026-12-20T12:00:00.000Z" },
      { id: "drone", kind: "drone", status: "open", updatedAt: "2026-12-20T12:00:00.000Z" },
      { id: "unknown-kind", kind: "other", status: "open", updatedAt: "2026-12-20T12:00:00.000Z" },
      { id: "bad-time", kind: "mind", status: "open", updatedAt: "not-a-date" },
      { id: "valid", sessionKind: "mind", status: "open", updatedAt: "2026-12-20T05:00:00.000Z" },
    ];
    expect(parseConversationSessionId(sessions)).toBe("valid");
  });
});

describe("parseConversationTranscript", () => {
  test("accepts all supported container shapes", () => {
    const rawEvents = [
      { type: "user_message", content: { messageId: "u1", text: "Hello" } },
    ];
    const expected: ConversationTranscriptParseOutcome = {
      kind: "ok",
      items: [
        {
          kind: "message",
          id: "u1",
          speaker: "citizen",
          text: "Hello",
        },
      ],
    };
    expect(parseConversationTranscript(rawEvents)).toEqual(expected);
    for (const key of [
      "entries",
      "events",
      "items",
      "messages",
      "transcript",
    ] as const) {
      expect(parseConversationTranscript({ [key]: rawEvents })).toEqual(
        expected,
      );
    }
  });

  test("rejects malformed transcript containers", () => {
    expect(parseConversationTranscript(null)).toEqual({
      kind: "error",
      reason: "malformed_transcript",
    });
    expect(parseConversationTranscript("nope")).toEqual({
      kind: "error",
      reason: "malformed_transcript",
    });
    expect(parseConversationTranscript({ entries: "nope" })).toEqual({
      kind: "error",
      reason: "malformed_transcript",
    });
    expect(parseConversationTranscript({ foo: [] })).toEqual({
      kind: "error",
      reason: "malformed_transcript",
    });
  });

  test("preserves transcript order across citizen and mind messages", () => {
    const items = parseTranscriptOk({
      entries: [
        { type: "user_message", content: { messageId: "u1", text: "First" } },
        {
          type: "assistant_message",
          content: {
            messageId: "m1",
            blocks: [{ type: "text", text: "Reply" }],
          },
        },
        {
          type: "user_message",
          content: { message_id: "u2", text: "Second" },
        },
      ],
    });
    expect(items).toEqual([
      { kind: "message", id: "u1", speaker: "citizen", text: "First" },
      { kind: "message", id: "m1", speaker: "mind", text: "Reply" },
      { kind: "message", id: "u2", speaker: "citizen", text: "Second" },
    ]);
  });

  test("unwraps payload entries and reads entry metadata ids", () => {
    const items = parseTranscriptOk({
      entries: [
        {
          id: "e1",
          createdAt: "2026-12-20T00:00:00.000Z",
          type: "turn_failed",
          content: { messageId: "m1", errorMessage: "secret error" },
        },
        {
          entryId: "e2",
          payload: {
            type: "model_changed",
            content: { provider: "provider-x", modelId: "model-y" },
          },
        },
        {
          entry_id: "e3",
          payload: {
            type: "notice",
            content: { level: "warn", message: "Heads up" },
          },
        },
      ],
    });
    expect(items).toEqual([
      { kind: "marker", id: "e1", marker: "turn_failed" },
      { kind: "marker", id: "e2", marker: "model_changed" },
      { kind: "marker", id: "e3", marker: "notice", text: "Heads up" },
    ]);
  });

  test("joins assistant text blocks and hides thinking, usage, and tools", () => {
    const items = parseTranscriptOk({
      entries: [
        {
          type: "assistant_message",
          content: {
            messageId: "m1",
            stopReason: "end_turn",
            usage: { inputTokens: 987654, outputTokens: 12345 },
            blocks: [
              { type: "thinking", text: "SECRET_THINKING" },
              { type: "text", text: "Line one" },
              { kind: "text", content: "Line two" },
              { type: "tool_use", id: "t1", input: { cmd: "SECRET_TOOL" } },
              { type: "text", text: 42 },
            ],
          },
        },
        {
          type: "assistant_message",
          content: {
            messageId: "m2",
            blocks: [{ type: "thinking", text: "only hidden" }],
          },
        },
        {
          type: "assistant_message",
          content: { message_id: "m3", text: "Fallback text" },
        },
        {
          type: "assistant_message",
          content: { messageId: "m4", text: "" },
        },
        {
          type: "tool_call_started",
          content: { toolName: "bash", args: { command: "SECRET_ARGS" } },
        },
        {
          type: "tool_call_finished",
          content: "not-even-an-object",
        },
      ],
    });
    expect(items).toEqual([
      {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "Line one\n\nLine two",
      },
      {
        kind: "message",
        id: "m3",
        speaker: "mind",
        text: "Fallback text",
      },
    ]);
    const serialized = JSON.stringify(items);
    expect(serialized).not.toContain("SECRET_THINKING");
    expect(serialized).not.toContain("SECRET_TOOL");
    expect(serialized).not.toContain("SECRET_ARGS");
    expect(serialized).not.toContain("end_turn");
    expect(serialized).not.toContain("987654");
    expect(serialized).not.toContain("12345");
  });

  test("ignores empty citizen messages", () => {
    const items = parseTranscriptOk([
      { type: "user_message", content: { messageId: "u1", text: "" } },
    ]);
    expect(items).toEqual([]);
  });

  test("normalizes createdAt from raw entries, payloads, and content", () => {
    const items = parseTranscriptOk({
      entries: [
        {
          createdAt: "2026-12-20T10:00:00+02:00",
          type: "user_message",
          content: {
            messageId: "u1",
            text: "From raw entry",
            timestamp: "2026-01-01T00:00:00Z",
          },
        },
        {
          payload: {
            type: "assistant_message",
            created_at: "2026-12-20T11:00:00Z",
            content: {
              messageId: "m1",
              text: "From payload",
            },
          },
        },
        {
          type: "user_message",
          content: {
            message_id: "u2",
            text: "From content",
            timestamp: "2026-12-20T12:30:00Z",
          },
        },
        {
          type: "assistant_message",
          content: {
            messageId: "m2",
            text: "Snake content",
            created_at: "2026-12-20T13:00:00Z",
          },
        },
        {
          updated_at: "2026-12-20T14:00:00Z",
          type: "assistant_message",
          content: {
            messageId: "m3",
            text: "Updated alias",
          },
        },
      ],
    });
    expect(items).toEqual([
      {
        kind: "message",
        id: "u1",
        speaker: "citizen",
        text: "From raw entry",
        createdAt: "2026-12-20T08:00:00.000Z",
      },
      {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "From payload",
        createdAt: "2026-12-20T11:00:00.000Z",
      },
      {
        kind: "message",
        id: "u2",
        speaker: "citizen",
        text: "From content",
        createdAt: "2026-12-20T12:30:00.000Z",
      },
      {
        kind: "message",
        id: "m2",
        speaker: "mind",
        text: "Snake content",
        createdAt: "2026-12-20T13:00:00.000Z",
      },
      {
        kind: "message",
        id: "m3",
        speaker: "mind",
        text: "Updated alias",
        createdAt: "2026-12-20T14:00:00.000Z",
      },
    ]);
  });

  test("omits invalid or missing timestamps without failing the parse", () => {
    const items = parseTranscriptOk({
      entries: [
        {
          createdAt: "not-a-date",
          type: "user_message",
          content: { messageId: "u1", text: "Invalid entry time" },
        },
        {
          created_at: 42,
          type: "assistant_message",
          content: {
            messageId: "m1",
            text: "Invalid payload time",
            updatedAt: "also-bad",
          },
        },
        {
          type: "user_message",
          content: { messageId: "u2", text: "No time" },
        },
      ],
    });
    expect(items).toEqual([
      {
        kind: "message",
        id: "u1",
        speaker: "citizen",
        text: "Invalid entry time",
      },
      {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "Invalid payload time",
      },
      {
        kind: "message",
        id: "u2",
        speaker: "citizen",
        text: "No time",
      },
    ]);
    for (const item of items) {
      expect("createdAt" in item).toBe(false);
    }
  });

  test("maps markers without raw error, token, or model fields", () => {
    const items = parseTranscriptOk({
      entries: [
        {
          type: "turn_failed",
          content: {
            messageId: "m1",
            stopReason: "max_tokens",
            errorStatus: 500,
            errorId: "err_abc",
            errorMessage: "road runner exploded",
            retryable: true,
          },
        },
        {
          type: "turn_failed",
          content: {},
        },
        {
          type: "context_compacted",
          content: {
            reason: "overflow",
            action: "summarize",
            tokensBefore: 123456,
            tokensAfter: 7890,
          },
        },
        {
          type: "model_changed",
          content: {
            provider: "provider-secret",
            modelId: "model-secret",
          },
        },
        {
          type: "notice",
          content: { level: "warning", message: "Visible notice" },
        },
        {
          type: "notice",
          content: { level: "info", message: "" },
        },
      ],
    });
    expect(items).toEqual([
      { kind: "marker", id: "turn_failed:m1", marker: "turn_failed" },
      { kind: "marker", id: "turn_failed:turn", marker: "turn_failed" },
      { kind: "marker", id: "context_compacted", marker: "context_compacted" },
      { kind: "marker", id: "model_changed", marker: "model_changed" },
      {
        kind: "marker",
        id: "notice:4",
        marker: "notice",
        text: "Visible notice",
      },
    ]);
    const serialized = JSON.stringify(items);
    for (const hidden of [
      "max_tokens",
      "500",
      "err_abc",
      "road runner exploded",
      "overflow",
      "summarize",
      "123456",
      "7890",
      "provider-secret",
      "model-secret",
      "warning",
    ]) {
      expect(serialized).not.toContain(hidden);
    }
  });

  test("ignores unknown events and hidden machinery silently", () => {
    const items = parseTranscriptOk({
      entries: [
        { type: "usage_recorded", content: { inputTokens: 55 } },
        { type: "future_event", content: "odd payload" },
        { content: { messageId: "u0", text: "no type" } },
        { type: "assistant_delta", content: { messageId: "m1", delta: "x" } },
        {
          type: "assistant_message",
          content: {
            messageId: "m1",
            blocks: [{ type: "text", text: "Kept" }],
          },
        },
      ],
    });
    expect(items).toEqual([
      { kind: "message", id: "m1", speaker: "mind", text: "Kept" },
    ]);
  });

  test("errors on malformed payloads for known visible variants", () => {
    expect(
      parseConversationTranscript([
        { type: "user_message", content: { text: "missing id" } },
      ]),
    ).toEqual({ kind: "error", reason: "malformed_user_message" });
    expect(
      parseConversationTranscript([
        { type: "user_message", content: { messageId: "u1", text: 5 } },
      ]),
    ).toEqual({ kind: "error", reason: "malformed_user_message" });
    expect(
      parseConversationTranscript([
        { type: "user_message", content: "not an object" },
      ]),
    ).toEqual({ kind: "error", reason: "malformed_user_message" });
    expect(
      parseConversationTranscript([
        { type: "assistant_message", content: { messageId: "m1" } },
      ]),
    ).toEqual({ kind: "error", reason: "malformed_assistant_message" });
    expect(
      parseConversationTranscript([
        {
          type: "assistant_message",
          content: { messageId: "m1", blocks: "not an array" },
        },
      ]),
    ).toEqual({ kind: "error", reason: "malformed_assistant_message" });
    expect(
      parseConversationTranscript([
        { type: "notice", content: { level: "info" } },
      ]),
    ).toEqual({ kind: "error", reason: "malformed_notice" });
    expect(
      parseConversationTranscript([{ type: "notice", content: "raw" }]),
    ).toEqual({ kind: "error", reason: "malformed_notice" });
  });
});

describe("parseConversationStreamEvent", () => {
  test("rejects malformed envelopes", () => {
    for (const input of [null, 42, "x", [], {}, { type: "" }]) {
      expect(parseConversationStreamEvent(input)).toEqual({
        kind: "malformed",
        reason: "malformed_event",
      });
    }
  });

  test("emits items for persisted visible variants", () => {
    expect(
      parseStreamOk({
        type: "user_message",
        content: { messageId: "u1", text: "Hi" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [
        {
          kind: "item",
          item: { kind: "message", id: "u1", speaker: "citizen", text: "Hi" },
        },
      ],
      composerUpdates: [],
    });

    expect(
      parseStreamOk({
        type: "assistant_message",
        content: {
          messageId: "m1",
          blocks: [{ type: "text", text: "Hello" }],
          usage: { inputTokens: 777 },
        },
      }),
    ).toEqual({
      kind: "ok",
      updates: [
        {
          kind: "item",
          item: { kind: "message", id: "m1", speaker: "mind", text: "Hello" },
        },
      ],
      composerUpdates: [],
    });

    expect(
      parseStreamOk({
        entryId: "evt-9",
        type: "turn_failed",
        content: { messageId: "m1", errorMessage: "hidden" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [
        { kind: "item", item: { kind: "marker", id: "evt-9", marker: "turn_failed" } },
      ],
      composerUpdates: [],
    });

    expect(
      parseStreamOk({
        type: "notice",
        content: { level: "warn", message: "Careful" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [
        {
          kind: "item",
          item: { kind: "marker", id: "notice", marker: "notice", text: "Careful" },
        },
      ],
      composerUpdates: [],
    });

    expect(
      parseStreamOk({
        type: "user_message",
        content: { messageId: "u2", text: "" },
      }),
    ).toEqual({ kind: "ok", updates: [], composerUpdates: [] });
  });

  test("attaches normalized createdAt to persisted stream messages", () => {
    expect(
      parseStreamOk({
        createdAt: "2026-12-20T10:00:00+02:00",
        type: "user_message",
        content: { messageId: "u1", text: "Hi" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [
        {
          kind: "item",
          item: {
            kind: "message",
            id: "u1",
            speaker: "citizen",
            text: "Hi",
            createdAt: "2026-12-20T08:00:00.000Z",
          },
        },
      ],
      composerUpdates: [],
    });

    expect(
      parseStreamOk({
        type: "assistant_message",
        content: {
          message_id: "m1",
          text: "Hello",
          created_at: "2026-12-20T11:00:00Z",
        },
      }),
    ).toEqual({
      kind: "ok",
      updates: [
        {
          kind: "item",
          item: {
            kind: "message",
            id: "m1",
            speaker: "mind",
            text: "Hello",
            createdAt: "2026-12-20T11:00:00.000Z",
          },
        },
      ],
      composerUpdates: [],
    });

    expect(
      parseStreamOk({
        payload: { timestamp: "2026-12-20T12:00:00Z" },
        type: "user_message",
        content: { messageId: "u2", text: "Payload time" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [
        {
          kind: "item",
          item: {
            kind: "message",
            id: "u2",
            speaker: "citizen",
            text: "Payload time",
            createdAt: "2026-12-20T12:00:00.000Z",
          },
        },
      ],
      composerUpdates: [],
    });
  });

  test("omits invalid or missing stream timestamps and markers never carry them", () => {
    expect(
      parseStreamOk({
        createdAt: "nope",
        type: "user_message",
        content: { messageId: "u1", text: "No time" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [
        {
          kind: "item",
          item: { kind: "message", id: "u1", speaker: "citizen", text: "No time" },
        },
      ],
      composerUpdates: [],
    });

    expect(
      parseStreamOk({
        entryId: "notice-1",
        createdAt: "2026-12-20T10:00:00Z",
        type: "notice",
        content: { message: "Careful", timestamp: "2026-12-20T11:00:00Z" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [
        {
          kind: "item",
          item: {
            kind: "marker",
            id: "notice-1",
            marker: "notice",
            text: "Careful",
          },
        },
      ],
      composerUpdates: [],
    });
  });

  test("maps malformed visible persisted payloads", () => {
    expect(
      parseConversationStreamEvent({
        type: "assistant_message",
        content: { messageId: "m1" },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_assistant_message" });
    expect(
      parseConversationStreamEvent({
        type: "user_message",
        content: "nope",
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_user_message" });
    expect(
      parseConversationStreamEvent({
        type: "notice",
        content: { message: 7 },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_notice" });
  });

  test("emits assistant deltas and ignores empty deltas", () => {
    expect(
      parseStreamOk({
        type: "assistant_delta",
        content: { messageId: "m1", delta: "Hel" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [{ kind: "delta", messageId: "m1", delta: "Hel" }],
      composerUpdates: [],
    });
    expect(
      parseStreamOk({
        type: "assistant_delta",
        content: { message_id: "m2", delta: "lo" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [{ kind: "delta", messageId: "m2", delta: "lo" }],
      composerUpdates: [],
    });
    expect(
      parseStreamOk({
        type: "assistant_delta",
        content: { messageId: "m1", delta: "" },
      }),
    ).toEqual({ kind: "ok", updates: [], composerUpdates: [] });
    expect(
      parseConversationStreamEvent({
        type: "assistant_delta",
        content: { delta: "no id" },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_assistant_delta" });
    expect(
      parseConversationStreamEvent({
        type: "assistant_delta",
        content: { messageId: "m1", delta: 5 },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_assistant_delta" });
  });

  test("keeps thinking, tool, and unknown events hidden", () => {
    for (const type of [
      "thinking_delta",
      "tool_call_started",
      "tool_call_finished",
      "unknown_future",
    ]) {
      expect(
        parseConversationStreamEvent({
          type,
          content: { messageId: "m1", delta: "SECRET", args: "SECRET" },
        }),
      ).toEqual({ kind: "ok", updates: [], composerUpdates: [] });
    }
  });

  test("maps steering_updated into composer updates", () => {
    expect(
      parseStreamOk({
        type: "steering_updated",
        content: { queuedSteering: 1, queuedFollowUp: 2, liveSteered: 3 },
      }),
    ).toEqual({
      kind: "ok",
      updates: [],
      composerUpdates: [
        {
          type: "steering_updated",
          queuedSteering: 1,
          queuedFollowUp: 2,
          liveSteered: 3,
        },
      ],
    });
    expect(
      parseConversationStreamEvent({
        type: "steering_updated",
        content: { queuedSteering: 1, queuedFollowUp: 2 },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_steering_updated" });
    expect(
      parseConversationStreamEvent({
        type: "steering_updated",
        content: {
          queuedSteering: Number.NaN,
          queuedFollowUp: 0,
          liveSteered: 0,
        },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_steering_updated" });
    expect(
      parseConversationStreamEvent({
        type: "steering_updated",
        content: {
          queuedSteering: "1",
          queuedFollowUp: 0,
          liveSteered: 0,
        },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_steering_updated" });
  });

  test("maps session_status into transcript and composer updates", () => {
    expect(
      parseStreamOk({
        type: "session_status",
        content: { state: "busy" },
      }),
    ).toEqual({
      kind: "ok",
      updates: [{ kind: "status", status: "busy" }],
      composerUpdates: [{ type: "session_status", state: "busy" }],
    });
    expect(
      parseConversationStreamEvent({
        type: "session_status",
        content: { state: "running" },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_session_status" });
    expect(
      parseConversationStreamEvent({
        type: "session_status",
        content: {},
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_session_status" });
  });

  test("maps session_snapshot status and active message", () => {
    const snapshot = parseStreamOk({
      type: "session_snapshot",
      content: {
        state: "busy",
        activeMessage: {
          messageId: "m1",
          blocks: [
            { type: "thinking", text: "SECRET_THINKING" },
            { type: "text", text: "Partial" },
          ],
        },
        pendingTools: [{ id: "tool-1", args: "SECRET_TOOL_ARGS" }],
      },
    });
    expect(snapshot.updates).toEqual([
      { kind: "status", status: "busy" },
      {
        kind: "item",
        item: {
          kind: "message",
          id: "m1",
          speaker: "mind",
          text: "Partial",
          streaming: true,
        },
      },
    ]);
    expect(snapshot.composerUpdates).toEqual([
      { type: "session_status", state: "busy" },
    ]);
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("SECRET_THINKING");
    expect(serialized).not.toContain("SECRET_TOOL_ARGS");

    const snakeSnapshot = parseStreamOk({
      type: "session_snapshot",
      content: {
        state: "idle",
        active_message: { message_id: "m2", text: "Fallback" },
      },
    });
    expect(snakeSnapshot.updates).toEqual([
      { kind: "status", status: "idle" },
      {
        kind: "item",
        item: {
          kind: "message",
          id: "m2",
          speaker: "mind",
          text: "Fallback",
          streaming: true,
        },
      },
    ]);

    const noActive = parseStreamOk({
      type: "session_snapshot",
      content: { state: "idle", pendingTools: [] },
    });
    expect(noActive.updates).toEqual([{ kind: "status", status: "idle" }]);

    const emptyActive = parseStreamOk({
      type: "session_snapshot",
      content: {
        state: "compacting",
        activeMessage: { messageId: "m3", text: "" },
      },
    });
    expect(emptyActive.updates).toEqual([
      { kind: "status", status: "compacting" },
    ]);
  });

  test("attaches normalized createdAt to session snapshot active messages", () => {
    expect(
      parseStreamOk({
        type: "session_snapshot",
        content: {
          state: "busy",
          activeMessage: {
            messageId: "m1",
            text: "Partial",
            createdAt: "2026-12-20T10:00:00+02:00",
          },
        },
      }).updates,
    ).toEqual([
      { kind: "status", status: "busy" },
      {
        kind: "item",
        item: {
          kind: "message",
          id: "m1",
          speaker: "mind",
          text: "Partial",
          streaming: true,
          createdAt: "2026-12-20T08:00:00.000Z",
        },
      },
    ]);

    expect(
      parseStreamOk({
        type: "session_snapshot",
        created_at: "2026-12-20T11:00:00Z",
        content: {
          state: "busy",
          activeMessage: { messageId: "m2", text: "From event" },
        },
      }).updates,
    ).toEqual([
      { kind: "status", status: "busy" },
      {
        kind: "item",
        item: {
          kind: "message",
          id: "m2",
          speaker: "mind",
          text: "From event",
          streaming: true,
          createdAt: "2026-12-20T11:00:00.000Z",
        },
      },
    ]);

    expect(
      parseStreamOk({
        type: "session_snapshot",
        content: {
          state: "busy",
          timestamp: "2026-12-20T12:00:00Z",
          activeMessage: {
            messageId: "m3",
            text: "From content",
            createdAt: "not-a-date",
          },
        },
      }).updates,
    ).toEqual([
      { kind: "status", status: "busy" },
      {
        kind: "item",
        item: {
          kind: "message",
          id: "m3",
          speaker: "mind",
          text: "From content",
          streaming: true,
          createdAt: "2026-12-20T12:00:00.000Z",
        },
      },
    ]);
  });

  test("rejects malformed session_snapshot payloads", () => {
    expect(
      parseConversationStreamEvent({
        type: "session_snapshot",
        content: { state: "nope" },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_session_snapshot" });
    expect(
      parseConversationStreamEvent({
        type: "session_snapshot",
        content: { state: "busy", activeMessage: "nope" },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_session_snapshot" });
    expect(
      parseConversationStreamEvent({
        type: "session_snapshot",
        content: { state: "busy", activeMessage: {} },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_session_snapshot" });
    expect(
      parseConversationStreamEvent({
        type: "session_snapshot",
        content: {
          state: "busy",
          activeMessage: { messageId: "m1", blocks: "nope" },
        },
      }),
    ).toEqual({ kind: "malformed", reason: "malformed_session_snapshot" });
  });
});

describe("applyConversationUpdate", () => {
  const initial: ConversationState = {
    status: "idle",
    items: [
      { kind: "message", id: "u1", speaker: "citizen", text: "Hi" },
      { kind: "message", id: "m1", speaker: "mind", text: "Hello", streaming: false },
    ],
  };

  test("returns the same reference when status is unchanged", () => {
    const result = applyConversationUpdate(initial, {
      kind: "status",
      status: "idle",
    });
    expect(result).toBe(initial);
  });

  test("updates status while reusing items array", () => {
    const result = applyConversationUpdate(initial, {
      kind: "status",
      status: "busy",
    });
    expect(result).not.toBe(initial);
    expect(result).toEqual({ status: "busy", items: initial.items });
    expect(result.items).toBe(initial.items);
  });

  test("appends new items and dedupes equal items", () => {
    const appended = applyConversationUpdate(initial, {
      kind: "item",
      item: { kind: "marker", id: "n1", marker: "notice", text: "Note" },
    });
    expect(appended.items.map((item) => item.id)).toEqual(["u1", "m1", "n1"]);
    expect(appended.items[0]).toBe(initial.items[0]);
    expect(appended.items[1]).toBe(initial.items[1]);
    expect(appended.status).toBe("idle");

    const same = applyConversationUpdate(initial, {
      kind: "item",
      item: { kind: "message", id: "u1", speaker: "citizen", text: "Hi" },
    });
    expect(same).toBe(initial);

    const withMarker = applyConversationUpdate(initial, {
      kind: "item",
      item: { kind: "marker", id: "c1", marker: "context_compacted" },
    });
    const sameMarker = applyConversationUpdate(withMarker, {
      kind: "item",
      item: { kind: "marker", id: "c1", marker: "context_compacted" },
    });
    expect(sameMarker).toBe(withMarker);
  });

  test("replaces matching items in place without mutating inputs", () => {
    const originalFirst = initial.items[0];
    const replaced = applyConversationUpdate(initial, {
      kind: "item",
      item: { kind: "message", id: "u1", speaker: "citizen", text: "Edited" },
    });
    expect(replaced).not.toBe(initial);
    expect(replaced.items.map((item) => item.id)).toEqual(["u1", "m1"]);
    expect(replaced.items[0]).toEqual({
      kind: "message",
      id: "u1",
      speaker: "citizen",
      text: "Edited",
    });
    expect(replaced.items[1]).toBe(initial.items[1]);
    expect(initial.items.length).toBe(2);
    expect(initial.items[0]).toBe(originalFirst);
    expect(initial.items[0]).toEqual({
      kind: "message",
      id: "u1",
      speaker: "citizen",
      text: "Hi",
    });
  });

  test("appends deltas to existing messages and creates new mind messages", () => {
    const seeded = applyConversationUpdate(initial, {
      kind: "delta",
      messageId: "m1",
      delta: "!",
    });
    expect(seeded.items[0]).toBe(initial.items[0]);
    expect(seeded.items[1]).toEqual({
      kind: "message",
      id: "m1",
      speaker: "mind",
      text: "Hello!",
      streaming: true,
    });
    expect(initial.items[1]).toEqual({
      kind: "message",
      id: "m1",
      speaker: "mind",
      text: "Hello",
      streaming: false,
    });

    const emptyState = createEmptyConversationState();
    const fixedClock = () => "2026-12-20T15:00:00Z";
    const first = applyConversationUpdate(
      emptyState,
      {
        kind: "delta",
        messageId: "m2",
        delta: "Hel",
      },
      fixedClock,
    );
    expect(first.items).toEqual([
      {
        kind: "message",
        id: "m2",
        speaker: "mind",
        text: "Hel",
        streaming: true,
        createdAt: "2026-12-20T15:00:00.000Z",
      },
    ]);
    const second = applyConversationUpdate(
      first,
      {
        kind: "delta",
        messageId: "m2",
        delta: "lo",
      },
      () => "2026-12-20T16:00:00Z",
    );
    expect(second.items).toEqual([
      {
        kind: "message",
        id: "m2",
        speaker: "mind",
        text: "Hello",
        streaming: true,
        createdAt: "2026-12-20T15:00:00.000Z",
      },
    ]);
    expect(second.items[0]).not.toBe(first.items[0]);
    expect(first.items[0]).toEqual({
      kind: "message",
      id: "m2",
      speaker: "mind",
      text: "Hel",
      streaming: true,
      createdAt: "2026-12-20T15:00:00.000Z",
    });
  });

  test("compares and merges createdAt when item updates replace messages", () => {
    const withTime = applyConversationUpdate(
      createEmptyConversationState(),
      {
        kind: "item",
        item: {
          kind: "message",
          id: "m1",
          speaker: "mind",
          text: "Hello",
          createdAt: "2026-12-20T10:00:00.000Z",
        },
      },
    );
    const same = applyConversationUpdate(withTime, {
      kind: "item",
      item: { kind: "message", id: "m1", speaker: "mind", text: "Hello" },
    });
    expect(same).toBe(withTime);

    const differentText = applyConversationUpdate(withTime, {
      kind: "item",
      item: { kind: "message", id: "m1", speaker: "mind", text: "Edited" },
    });
    expect(differentText.items).toEqual([
      {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "Edited",
        createdAt: "2026-12-20T10:00:00.000Z",
      },
    ]);

    const differentTime = applyConversationUpdate(withTime, {
      kind: "item",
      item: {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "Hello",
        createdAt: "2026-12-20T11:00:00.000Z",
      },
    });
    expect(differentTime).not.toBe(withTime);
    expect(differentTime.items).toEqual([
      {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "Hello",
        createdAt: "2026-12-20T11:00:00.000Z",
      },
    ]);
    const sameTime = applyConversationUpdate(differentTime, {
      kind: "item",
      item: {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "Hello",
        createdAt: "2026-12-20T11:00:00.000Z",
      },
    });
    expect(sameTime).toBe(differentTime);
  });

  test("ignores empty deltas and marker id collisions", () => {
    const empty = applyConversationUpdate(initial, {
      kind: "delta",
      messageId: "m1",
      delta: "",
    });
    expect(empty).toBe(initial);

    const markerState = applyConversationUpdate(
      createEmptyConversationState(),
      {
        kind: "item",
        item: { kind: "marker", id: "x", marker: "turn_failed" },
      },
    );
    const collision = applyConversationUpdate(markerState, {
      kind: "delta",
      messageId: "x",
      delta: "oops",
    });
    expect(collision).toBe(markerState);
  });

  test("replaces a streaming message with the finalized assistant message", () => {
    const fixedClock = () => "2026-12-20T15:00:00Z";
    const streaming = parseStreamOk({
      type: "assistant_delta",
      content: { messageId: "m1", delta: "partial" },
    }).updates.reduce(
      (state, update) => applyConversationUpdate(state, update, fixedClock),
      createEmptyConversationState(),
    );
    expect(streaming.items).toEqual([
      {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "partial",
        streaming: true,
        createdAt: "2026-12-20T15:00:00.000Z",
      },
    ]);

    const finalizedUpdate = parseStreamOk({
      type: "assistant_message",
      content: {
        messageId: "m1",
        blocks: [{ type: "text", text: "final answer" }],
      },
    }).updates[0];
    const finalized = applyConversationUpdate(streaming, finalizedUpdate);
    expect(finalized.items).toEqual([
      {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "final answer",
        createdAt: "2026-12-20T15:00:00.000Z",
      },
    ]);
    expect(streaming.items[0]).toEqual({
      kind: "message",
      id: "m1",
      speaker: "mind",
      text: "partial",
      streaming: true,
      createdAt: "2026-12-20T15:00:00.000Z",
    });
  });

  test("prefers an incoming finalized timestamp over the streaming timestamp", () => {
    const fixedClock = () => "2026-12-20T15:00:00Z";
    const streaming = applyConversationUpdate(
      createEmptyConversationState(),
      { kind: "delta", messageId: "m1", delta: "partial" },
      fixedClock,
    );
    const finalized = applyConversationUpdate(streaming, {
      kind: "item",
      item: {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "final answer",
        createdAt: "2026-12-20T15:05:00Z",
      },
    });
    expect(finalized.items).toEqual([
      {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "final answer",
        createdAt: "2026-12-20T15:05:00.000Z",
      },
    ]);
  });
});
