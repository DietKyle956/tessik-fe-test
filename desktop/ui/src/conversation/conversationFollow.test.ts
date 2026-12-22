import { describe, expect, test } from "bun:test";

import {
  CONVERSATION_PIN_THRESHOLD,
  clampConversationScrollTop,
  computePinnedToBottom,
  computeRestoredConversationView,
  computeScrollViewPatch,
  countNewConversationMessages,
  reduceUnseenMessageCount,
} from "./conversationFollow";
import type { ConversationItem } from "./conversationWire";

function message(
  id: string,
  text: string = "",
  streaming?: boolean,
): ConversationItem {
  return {
    kind: "message",
    id,
    speaker: "mind",
    text,
    ...(streaming === undefined ? {} : { streaming }),
  };
}

function marker(
  id: string,
  kind: "turn_failed" | "context_compacted" | "model_changed" | "notice",
): ConversationItem {
  return { kind: "marker", id, marker: kind };
}

describe("conversation follow model", () => {
  test("uses a 24px pin tolerance and pins fitting content", () => {
    expect(CONVERSATION_PIN_THRESHOLD).toBe(24);
    expect(
      computePinnedToBottom({
        scrollHeight: 1000,
        scrollTop: 600,
        clientHeight: 400,
      }),
    ).toBe(true);
    expect(
      computePinnedToBottom({
        scrollHeight: 1000,
        scrollTop: 576,
        clientHeight: 400,
      }),
    ).toBe(true);
    expect(
      computePinnedToBottom({
        scrollHeight: 1000,
        scrollTop: 575,
        clientHeight: 400,
      }),
    ).toBe(false);
    expect(
      computePinnedToBottom(
        {
          scrollHeight: 1000,
          scrollTop: 590,
          clientHeight: 400,
        },
        10,
      ),
    ).toBe(true);
    expect(
      computePinnedToBottom(
        {
          scrollHeight: 1000,
          scrollTop: 589,
          clientHeight: 400,
        },
        10,
      ),
    ).toBe(false);
    expect(
      computePinnedToBottom({
        scrollHeight: 300,
        scrollTop: 0,
        clientHeight: 400,
      }),
    ).toBe(true);
  });

  test("clamps saved scroll positions to the visible scroll range", () => {
    expect(clampConversationScrollTop(-20, 1000, 400)).toBe(0);
    expect(clampConversationScrollTop(900, 1000, 400)).toBe(600);
    expect(clampConversationScrollTop(250, 1000, 400)).toBe(250);
    expect(clampConversationScrollTop(50, 300, 400)).toBe(0);
    expect(clampConversationScrollTop(Number.NaN, 1000, 400)).toBe(0);
  });

  test("restores pinned bottom, clamped saved position, and fitting content", () => {
    expect(
      computeRestoredConversationView(
        { scrollTop: 120, pinnedToBottom: true },
        { scrollHeight: 1000, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 600, pinnedToBottom: true });
    expect(
      computeRestoredConversationView(
        { scrollTop: 120, pinnedToBottom: false },
        { scrollHeight: 1000, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 120, pinnedToBottom: false });
    expect(
      computeRestoredConversationView(
        { scrollTop: 900, pinnedToBottom: false },
        { scrollHeight: 1000, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 600, pinnedToBottom: false });
    expect(
      computeRestoredConversationView(
        { scrollTop: 120, pinnedToBottom: false },
        { scrollHeight: 300, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 0, pinnedToBottom: true });

    const persisted = { scrollTop: 120, pinnedToBottom: false };
    const firstMount = computeRestoredConversationView(persisted, {
      scrollHeight: 1000,
      clientHeight: 400,
    });
    const remount = computeRestoredConversationView(firstMount, {
      scrollHeight: 1000,
      clientHeight: 400,
    });
    expect(remount).toEqual(firstMount);
  });

  test("builds scroll patches only when rounded state changes", () => {
    expect(
      computeScrollViewPatch(
        { scrollTop: 500, pinnedToBottom: true },
        { scrollHeight: 1000, scrollTop: 600, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 600, pinnedToBottom: true });
    expect(
      computeScrollViewPatch(
        { scrollTop: 600, pinnedToBottom: true },
        { scrollHeight: 1000, scrollTop: 500, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 500, pinnedToBottom: false });
    expect(
      computeScrollViewPatch(
        { scrollTop: 500, pinnedToBottom: false },
        { scrollHeight: 1000, scrollTop: 576, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 576, pinnedToBottom: true });
    expect(
      computeScrollViewPatch(
        { scrollTop: 500, pinnedToBottom: false },
        { scrollHeight: 1000, scrollTop: 575, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 575, pinnedToBottom: false });
    expect(
      computeScrollViewPatch(
        { scrollTop: 500, pinnedToBottom: true },
        { scrollHeight: 1000, scrollTop: 500.4, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 500, pinnedToBottom: false });
    expect(
      computeScrollViewPatch(
        { scrollTop: 10, pinnedToBottom: false },
        { scrollHeight: 300, scrollTop: 0, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 0, pinnedToBottom: true });
    expect(
      computeScrollViewPatch(
        { scrollTop: 0, pinnedToBottom: true },
        { scrollHeight: 300, scrollTop: 0, clientHeight: 400 },
      ),
    ).toBeNull();
  });

  test("counts only newly added message ids and ignores markers and updates", () => {
    expect(
      countNewConversationMessages(
        [],
        [message("m1", "Hello"), marker("k1", "notice"), message("m2", "Hi")],
      ),
    ).toBe(2);

    expect(
      countNewConversationMessages(
        [message("m1", "Hello"), marker("k1", "notice")],
        [
          message("m1", "Hello again"),
          message("m2", "Streaming", true),
          marker("k1", "notice"),
          marker("k2", "model_changed"),
        ],
      ),
    ).toBe(1);

    expect(
      countNewConversationMessages(
        [message("m1", "Hello")],
        [message("m1", "Hello")],
      ),
    ).toBe(0);

    expect(
      countNewConversationMessages(
        [message("m1", "Hello")],
        [marker("k2", "context_compacted")],
      ),
    ).toBe(0);

    expect(
      countNewConversationMessages(
        [message("m1", "Hello")],
        [message("m1", "Hello"), message("m2", "New"), message("m3", "New")],
      ),
    ).toBe(2);
  });

  test("reduces unseen counts while pinned and ignores negative additions", () => {
    expect(reduceUnseenMessageCount(5, 3, true)).toBe(0);
    expect(reduceUnseenMessageCount(0, 3, false)).toBe(3);
    expect(reduceUnseenMessageCount(2, 1, false)).toBe(3);
    expect(reduceUnseenMessageCount(4, 0, false)).toBe(4);
    expect(reduceUnseenMessageCount(2, -4, false)).toBe(2);
    expect(reduceUnseenMessageCount(-2, 3, false)).toBe(3);
    expect(reduceUnseenMessageCount(-2, -3, false)).toBe(0);
  });
});
