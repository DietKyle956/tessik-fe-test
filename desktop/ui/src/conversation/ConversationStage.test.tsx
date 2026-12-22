import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { getMessage } from "../generated/messages";
import { formatReplyTimestamp } from "../lib/format";
import ConversationStage, {
  CONVERSATION_PIN_THRESHOLD,
  clampConversationScrollTop,
  computePinnedToBottom,
  computeRestoredConversationView,
  computeScrollViewPatch,
  type ConversationStageProps,
} from "./ConversationStage";
import type { ConversationItem, ConversationStatus } from "./conversationWire";

function stageProps(
  overrides: Partial<ConversationStageProps> = {},
): ConversationStageProps {
  return {
    items: [],
    status: "idle",
    ...overrides,
  };
}

function message(
  id: string,
  speaker: "citizen" | "mind",
  text: string,
  streaming?: boolean,
  createdAt?: string,
): ConversationItem {
  const item = {
    kind: "message" as const,
    id,
    speaker,
    text,
    ...(streaming === undefined ? {} : { streaming }),
    ...(createdAt === undefined ? {} : { createdAt }),
  };
  return item as ConversationItem;
}

function marker(
  id: string,
  kind: "turn_failed" | "context_compacted" | "model_changed" | "notice",
  text?: string,
): ConversationItem {
  return text === undefined
    ? { kind: "marker", id, marker: kind }
    : { kind: "marker", id, marker: kind, text };
}

describe("ConversationStage", () => {
  test("renders the empty state when there are no items and idle", () => {
    const html = renderToStaticMarkup(<ConversationStage {...stageProps()} />);

    expect(html).toContain('class="conversation-stage"');
    expect(html).toContain('data-conversation-stage=""');
    expect(html).toContain('data-conversation-status="idle"');
    expect(html).toContain('role="region"');
    expect(html).toContain(
      `aria-label="${getMessage("conversation.region")}"`,
    );
    expect(html).toContain('data-conversation-empty=""');
    expect(html).toContain(getMessage("conversation.empty"));
    expect(html).not.toContain("data-conversation-list");
    expect(html).not.toContain("data-conversation-live-status");
    expect(html).not.toContain("data-conversation-loading");
    expect(html).not.toContain("data-conversation-error");
  });

  test("renders the loading state", () => {
    const html = renderToStaticMarkup(
      <ConversationStage
        {...stageProps({ items: [message("m1", "citizen", "Hi")] })}
        loading
      />,
    );

    expect(html).toContain('data-conversation-loading=""');
    expect(html).toContain('class="conversation-quiet"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(getMessage("conversation.loading"));
    expect(html).not.toContain("data-conversation-list");
    expect(html).not.toContain("data-conversation-empty");
    expect(html).not.toContain(getMessage("conversation.empty"));
    expect(html).not.toContain("data-conversation-error");
  });

  test("renders the error state with a retry button", () => {
    const html = renderToStaticMarkup(
      <ConversationStage
        {...stageProps()}
        error
        onRetry={() => {}}
      />,
    );

    expect(html).toContain('data-conversation-error=""');
    expect(html).toContain('role="alert"');
    expect(html).toContain(getMessage("conversation.error"));
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>/);
    expect(html).toMatch(/<button[^>]*data-conversation-retry=""[^>]*>/);
    expect(html).toContain(getMessage("conversation.retry"));
    expect(html).not.toContain("data-conversation-loading");
    expect(html).not.toContain("data-conversation-empty");
    expect(html).not.toContain(getMessage("conversation.empty"));
  });

  test("prefers the error state over loading when both are set", () => {
    const html = renderToStaticMarkup(
      <ConversationStage
        {...stageProps()}
        loading
        error
        onRetry={() => {}}
      />,
    );

    expect(html).toContain('data-conversation-error=""');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("data-conversation-loading");
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain(getMessage("conversation.loading"));
    expect(html).not.toContain("data-conversation-empty");
    expect(html).not.toContain(getMessage("conversation.empty"));
  });

  test("renders the error message without a retry button when onRetry is absent", () => {
    const html = renderToStaticMarkup(
      <ConversationStage {...stageProps()} error />,
    );

    expect(html).toContain('data-conversation-error=""');
    expect(html).toContain(getMessage("conversation.error"));
    expect(html).not.toContain("data-conversation-retry");
    expect(html).not.toContain("<button");
  });

  test("renders Citizen and Mind messages in order with labels and exact text", () => {
    const items: readonly ConversationItem[] = [
      message("m1", "citizen", "First line\nSecond line"),
      message("m2", "mind", "Mind reply"),
    ];
    const html = renderToStaticMarkup(
      <ConversationStage {...stageProps({ items })} />,
    );

    expect(html).toContain('data-conversation-list=""');
    expect(html).toContain(
      `aria-label="${getMessage("conversation.region")}"`,
    );

    const firstIndex = html.indexOf('data-message-id="m1"');
    const secondIndex = html.indexOf('data-message-id="m2"');
    expect(firstIndex).toBeGreaterThanOrEqual(0);
    expect(secondIndex).toBeGreaterThan(firstIndex);

    expect(html).toContain('data-conversation-item="message"');
    expect(html).toContain('data-conversation-speaker="citizen"');
    expect(html).toContain('data-conversation-speaker="mind"');
    expect(html).toContain(getMessage("conversation.speaker.citizen"));
    expect(html).toContain(getMessage("conversation.speaker.mind"));
    expect(html).toContain("First line\nSecond line");
    expect(html).toContain("Mind reply");
    expect(html).toContain('class="conversation-message-text"');
    expect(html).not.toContain("data-conversation-streaming");
  });

  test("renders shared formatted timestamps for timestamped messages", () => {
    const citizenAt = "2026-12-16T11:00:00.000Z";
    const mindAt = "2026-12-16T12:00:00.000Z";
    const items: readonly ConversationItem[] = [
      message("m1", "citizen", "Question", undefined, citizenAt),
      message("m2", "mind", "Answer", undefined, mindAt),
    ];
    const html = renderToStaticMarkup(
      <ConversationStage {...stageProps({ items })} />,
    );

    expect(html).toContain('class="conversation-meta"');
    expect(html).toContain('class="conversation-time"');
    expect(html).toContain('data-conversation-time=""');
    expect(html).toContain(`dateTime="${citizenAt}"`);
    expect(html).toContain(`dateTime="${mindAt}"`);
    expect(html).toContain(formatReplyTimestamp(citizenAt)!);
    expect(html).toContain(formatReplyTimestamp(mindAt)!);
  });

  test("renders no time for untimestamped or invalid messages", () => {
    const items: readonly ConversationItem[] = [
      message("m1", "citizen", "No timestamp"),
      message("m2", "mind", "Invalid timestamp", undefined, "not-a-date"),
    ];
    const html = renderToStaticMarkup(
      <ConversationStage {...stageProps({ items })} />,
    );

    expect(html).not.toContain("<time");
    expect(html).not.toContain("data-conversation-time");
    expect(html).not.toContain("not-a-date");
  });

  test("markers render no time even alongside timestamped messages", () => {
    const createdAt = "2026-12-16T12:00:00.000Z";
    const items: readonly ConversationItem[] = [
      message("m1", "mind", "Answer", undefined, createdAt),
      marker("k1", "turn_failed"),
      marker("n1", "notice", "Notice text"),
    ];
    const html = renderToStaticMarkup(
      <ConversationStage {...stageProps({ items })} />,
    );

    const times = html.match(/<time/g) ?? [];
    expect(times).toHaveLength(1);
    expect(html).toContain(`dateTime="${createdAt}"`);
  });

  test("marks streaming messages with data-conversation-streaming", () => {
    const html = renderToStaticMarkup(
      <ConversationStage
        {...stageProps({
          items: [
            message("m1", "citizen", "Question"),
            message("m2", "mind", "Partial answer", true),
          ],
          status: "busy",
        })}
      />,
    );

    const streaming = html.match(
      /<li[^>]*data-message-id="m2"[^>]*>/,
    );
    expect(streaming).not.toBeNull();
    expect(streaming![0]).toContain('data-conversation-streaming="true"');
    const citizen = html.match(/<li[^>]*data-message-id="m1"[^>]*>/);
    expect(citizen).not.toBeNull();
    expect(citizen![0]).not.toContain("data-conversation-streaming");
  });

  test("renders all four marker kinds with catalog labels", () => {
    const items: readonly ConversationItem[] = [
      marker("k1", "turn_failed"),
      marker("k2", "context_compacted"),
      marker("k3", "model_changed"),
      marker("k4", "notice"),
    ];
    const html = renderToStaticMarkup(
      <ConversationStage {...stageProps({ items })} />,
    );

    expect(html).toContain('data-conversation-item="marker"');
    expect(html).toContain('data-conversation-marker="turn_failed"');
    expect(html).toContain('data-conversation-marker="context_compacted"');
    expect(html).toContain('data-conversation-marker="model_changed"');
    expect(html).toContain('data-conversation-marker="notice"');
    expect(html).toContain(getMessage("conversation.marker.turnFailed"));
    expect(html).toContain(getMessage("conversation.marker.contextCompacted"));
    expect(html).toContain(getMessage("conversation.marker.modelChanged"));
    expect(html).toContain(getMessage("conversation.marker.notice"));
  });

  test("renders notice marker text when present and falls back when empty", () => {
    const withText = renderToStaticMarkup(
      <ConversationStage
        {...stageProps({ items: [marker("n1", "notice", "Heads up")] })}
      />,
    );
    expect(withText).toContain("Heads up");

    const emptyText = renderToStaticMarkup(
      <ConversationStage
        {...stageProps({ items: [marker("n2", "notice", "")] })}
      />,
    );
    expect(emptyText).toContain(getMessage("conversation.marker.notice"));
  });

  test("renders busy, compacting, and exited live statuses and omits idle", () => {
    const items: readonly ConversationItem[] = [
      message("m1", "mind", "Hello"),
    ];
    const statuses: readonly ConversationStatus[] = [
      "busy",
      "compacting",
      "exited",
    ];

    for (const status of statuses) {
      const html = renderToStaticMarkup(
        <ConversationStage {...stageProps({ items, status })} />,
      );
      expect(html).toContain(`data-conversation-status="${status}"`);
      expect(html).toContain(`data-conversation-live-status="${status}"`);
      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain(
        status === "busy"
          ? getMessage("conversation.status.busy")
          : status === "compacting"
            ? getMessage("conversation.status.compacting")
            : getMessage("conversation.status.exited"),
      );
    }

    const idle = renderToStaticMarkup(
      <ConversationStage {...stageProps({ items, status: "idle" })} />,
    );
    expect(idle).toContain('data-conversation-status="idle"');
    expect(idle).not.toContain("data-conversation-live-status");
  });

  test("renders a live status without items when not idle", () => {
    const html = renderToStaticMarkup(
      <ConversationStage {...stageProps({ status: "busy" })} />,
    );

    expect(html).toContain('data-conversation-list=""');
    expect(html).toContain('data-conversation-live-status="busy"');
    expect(html).toContain(getMessage("conversation.status.busy"));
    expect(html).not.toContain("data-conversation-empty");
  });

  test("stays read-only with no editable controls besides the retry button", () => {
    const html = renderToStaticMarkup(
      <ConversationStage
        {...stageProps({
          items: [
            message("m1", "citizen", "Question"),
            message("m2", "mind", "Answer", true),
            marker("k1", "context_compacted"),
            marker("n1", "notice", "Notice text"),
          ],
          status: "busy",
        })}
      />,
    );

    expect(html).not.toContain("<input");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("<form");
    expect(html.toLowerCase()).not.toContain("contenteditable");
  });

  test("renders statically with controlled view state props", () => {
    const items: readonly ConversationItem[] = [
      message("m1", "citizen", "Question"),
      message("m2", "mind", "Answer", true),
    ];
    const unpinned = renderToStaticMarkup(
      <ConversationStage
        {...stageProps({ items, status: "busy" })}
        viewState={{ scrollTop: 120, pinnedToBottom: false }}
        onViewStateChange={() => {}}
      />,
    );
    expect(unpinned).toContain('class="conversation-stage"');
    expect(unpinned).toContain('data-conversation-stage=""');
    expect(unpinned).toContain('data-conversation-status="busy"');
    expect(unpinned).toContain('data-conversation-list=""');
    expect(unpinned).toContain('data-conversation-streaming="true"');

    const pinned = renderToStaticMarkup(
      <ConversationStage
        {...stageProps({ items })}
        viewState={{ scrollTop: 0, pinnedToBottom: true }}
        onViewStateChange={() => {}}
      />,
    );
    expect(pinned).toContain('data-message-id="m1"');
    expect(pinned).toContain('data-message-id="m2"');
  });

  test("computes pinned-to-bottom with a small tolerance and for fitting content", () => {
    expect(CONVERSATION_PIN_THRESHOLD).toBe(4);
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
        scrollTop: 596,
        clientHeight: 400,
      }),
    ).toBe(true);
    expect(
      computePinnedToBottom({
        scrollHeight: 1000,
        scrollTop: 595,
        clientHeight: 400,
      }),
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
        { scrollHeight: 1000, scrollTop: 598, clientHeight: 400 },
      ),
    ).toEqual({ scrollTop: 598, pinnedToBottom: true });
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
});
