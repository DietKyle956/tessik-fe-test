import { describe, expect, test, vi } from "bun:test";

import { parseActivityEvents } from "../activity/activityModel";
import {
  parseCardDetail,
  parseCardMessages,
  parseCardRevision,
} from "../cards/cardModel";
import { parseConversationTranscript } from "../conversation/conversationModel";
import {
  CardStatus,
  decodeCommandResponse,
  decodeSnapshot,
  dispatchServerFrame,
} from "../contract/generated";
import { parseSettingsOverview } from "../settings/settingsModel";
import {
  parseDroneTranscript,
  parseTaskTimeline,
} from "../tasks/taskModel";
import { parseHubConfig } from "../transport/hubConfig";
import { MOCK_HUB_IDS, createMockHubData } from "./mockHubData";
import { createMockHubHost } from "./mockHubHost";

const FIXED_NOW = new Date("2026-12-22T12:00:00.000Z");

async function postCommand(
  host: ReturnType<typeof createMockHubHost>,
  commandId: string,
  command: Record<string, unknown>,
): Promise<string> {
  const response = await host.fetch({
    method: "POST",
    url: "http://127.0.0.1:1/api/commands",
    headers: {},
    body: JSON.stringify({ commandId, command }),
  });
  expect(response.status).toBe(200);
  return response.bodyText;
}

function parseJson(text: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("expected JSON object");
  }
  return parsed as Record<string, unknown>;
}

describe("dev mock Hub data", () => {
  test("seed covers ready, active, blocked, closed, and history surfaces", () => {
    const data = createMockHubData({ now: FIXED_NOW });
    const snapshot = decodeSnapshot(data.snapshot);
    expect(snapshot.hubName).toBe("Studio");
    expect(data.projects).toHaveLength(3);
    expect(data.tasks.length).toBeGreaterThanOrEqual(6);
    expect(data.drones.length).toBeGreaterThanOrEqual(2);
    expect(data.cards.length).toBeGreaterThanOrEqual(4);
    expect(
      data.sessions.some(
        (session) => session.id === MOCK_HUB_IDS.sessionMind,
      ),
    ).toBe(true);
    const openCards = data.cards.filter((card) => card.status === "open");
    const historyCards = data.cards.filter((card) => card.status !== "open");
    expect(openCards.length).toBeGreaterThanOrEqual(2);
    expect(historyCards.length).toBeGreaterThanOrEqual(2);
    expect(snapshot.seq).toBe(data.activityEvents.length);
  });

  test("serves decoder-valid endpoint payloads", async () => {
    const host = createMockHubHost({ now: () => FIXED_NOW });
    const seed = createMockHubData({ now: FIXED_NOW });
    const config = parseHubConfig(await host.readHubConfig());
    expect(config.baseUrl).toBe("http://127.0.0.1:1");

    const snapshotResponse = await host.fetch({
      method: "GET",
      url: "http://127.0.0.1:1/api/snapshot",
      headers: {},
    });
    expect(snapshotResponse.status).toBe(200);
    const snapshot = decodeSnapshot(snapshotResponse.bodyText);
    expect(snapshot.hubName).toBe("Studio");

    const eventsResponse = await host.fetch({
      method: "GET",
      url: "http://127.0.0.1:1/api/events",
      headers: {},
    });
    const eventsOutcome = parseActivityEvents(JSON.parse(eventsResponse.bodyText));
    expect(eventsOutcome.kind).toBe("ok");
    if (eventsOutcome.kind === "ok") {
      expect(eventsOutcome.events.length).toBeGreaterThan(0);
      expect(eventsOutcome.events.at(-1)?.seq).toBe(snapshot.seq);
    }

    const settingsResponse = await host.fetch({
      method: "GET",
      url: "http://127.0.0.1:1/api/settings",
      headers: {},
    });
    const settings = parseSettingsOverview(
      JSON.parse(settingsResponse.bodyText),
    );
    expect(settings.modelRoles).toHaveLength(4);
    expect(settings.providers).toHaveLength(2);
    expect(settings.devices).toHaveLength(1);

    for (const card of seed.cards) {
      const cardId = String(card.id);
      const detailResponse = await host.fetch({
        method: "GET",
        url: `http://127.0.0.1:1/api/cards/${cardId}`,
        headers: {},
      });
      expect(detailResponse.status).toBe(200);
      const detail = parseCardDetail(JSON.parse(detailResponse.bodyText));
      expect(detail.card.id).toBe(cardId);

      const revisionResponse = await host.fetch({
        method: "GET",
        url: `http://127.0.0.1:1/api/cards/${cardId}/revisions/${String(card.currentRevisionId)}`,
        headers: {},
      });
      expect(revisionResponse.status).toBe(200);
      const revision = parseCardRevision(JSON.parse(revisionResponse.bodyText));
      expect(revision.cardId).toBe(cardId);

      const messagesResponse = await host.fetch({
        method: "GET",
        url: `http://127.0.0.1:1/api/cards/${cardId}/messages`,
        headers: {},
      });
      expect(messagesResponse.status).toBe(200);
      const messages = parseCardMessages(JSON.parse(messagesResponse.bodyText));
      for (const message of messages) {
        expect(message.cardId).toBe(cardId);
      }
    }

    for (const task of seed.tasks) {
      const timelineResponse = await host.fetch({
        method: "GET",
        url: `http://127.0.0.1:1/api/tasks/${String(task.id)}/timeline`,
        headers: {},
      });
      expect(timelineResponse.status).toBe(200);
      const timeline = parseTaskTimeline(JSON.parse(timelineResponse.bodyText));
      expect(timeline.length).toBeGreaterThan(0);
    }

    for (const drone of seed.drones) {
      const transcriptResponse = await host.fetch({
        method: "GET",
        url: `http://127.0.0.1:1/api/drones/${String(drone.id)}/transcript`,
        headers: {},
      });
      expect(transcriptResponse.status).toBe(200);
      const transcript = parseDroneTranscript(
        JSON.parse(transcriptResponse.bodyText),
      );
      expect(transcript.length).toBeGreaterThan(0);
    }

    const transcriptResponse = await host.fetch({
      method: "GET",
      url: `http://127.0.0.1:1/api/sessions/${MOCK_HUB_IDS.sessionMind}/transcript`,
      headers: {},
    });
    expect(transcriptResponse.status).toBe(200);
    const transcriptOutcome = parseConversationTranscript(
      JSON.parse(transcriptResponse.bodyText),
    );
    expect(transcriptOutcome.kind).toBe("ok");
    if (transcriptOutcome.kind === "ok") {
      expect(transcriptOutcome.items.length).toBeGreaterThanOrEqual(6);
    }
  });

  test("answers Cards and emits durable events on the WebSocket", async () => {
    const host = createMockHubHost({ now: () => FIXED_NOW });
    const connection = await host.connectWebSocket({
      url: "ws://127.0.0.1:1/ws",
      headers: {},
    });
    const frames: Record<string, unknown>[] = [];
    connection.onMessage((data) => {
      const text = typeof data === "string" ? data : new TextDecoder().decode(data);
      frames.push(parseJson(text));
    });
    connection.send(
      JSON.stringify({
        kind: "hello",
        protocolVersion: "1.0.0",
        recordId: MOCK_HUB_IDS.record,
        afterSeq: 14,
      }),
    );
    expect(frames[0]?.kind).toBe("welcome");

    const responseText = await postCommand(host, "cmd-answer-1", {
      type: "answer_card",
      content: { cardId: MOCK_HUB_IDS.cardDecision, actionId: "action_wait" },
    });
    const decoded = decodeCommandResponse(responseText);
    expect(decoded.result.type).toBe("card_answered");

    const eventFrame = frames.find((frame) => frame.kind === "event");
    expect(eventFrame).toBeDefined();
    const dispatched = dispatchServerFrame(JSON.stringify(eventFrame));
    expect(dispatched.kind).toBe("event");
    if (dispatched.kind === "event") {
      expect(dispatched.event.kind).toBe("event");
      if (dispatched.event.kind === "event") {
        expect(dispatched.event.eventType).toBe("card_answered");
        if (dispatched.event.eventType === "card_answered") {
          expect(dispatched.event.event.payload.status).toBe(
            CardStatus.Answered,
          );
          expect(dispatched.event.event.seq).toBe(15);
        }
      }
    }

    const detailResponse = await host.fetch({
      method: "GET",
      url: `http://127.0.0.1:1/api/cards/${MOCK_HUB_IDS.cardDecision}`,
      headers: {},
    });
    const detail = parseCardDetail(JSON.parse(detailResponse.bodyText));
    expect(detail.card.status).toBe(CardStatus.Answered);
    connection.close();
  });

  test("streams a canned assistant reply for send_message", async () => {
    vi.useFakeTimers();
    try {
      const host = createMockHubHost({
        now: () => FIXED_NOW,
        replyDelayMs: 0,
        idleDelayMs: 0,
      });
      const connection = await host.connectWebSocket({
        url: "ws://127.0.0.1:1/ws",
        headers: {},
      });
      const frames: Record<string, unknown>[] = [];
      connection.onMessage((data) => {
        const text =
          typeof data === "string" ? data : new TextDecoder().decode(data);
        frames.push(parseJson(text));
      });
      connection.send(
        JSON.stringify({
          kind: "hello",
          protocolVersion: "1.0.0",
          recordId: MOCK_HUB_IDS.record,
          afterSeq: 14,
        }),
      );
      connection.send(
        JSON.stringify({
          kind: "subscribe_stream",
          streamId: "stream-conversation",
          topic: { kind: "session", sessionId: MOCK_HUB_IDS.sessionMind },
        }),
      );

      const responseText = await postCommand(host, "cmd-send-1", {
        type: "send_message",
        content: { text: "What is blocking Harbor?" },
      });
      const response = parseJson(responseText);
      const result = parseJson(JSON.stringify(response.result));
      expect(result.type).toBe("message_sent");

      vi.advanceTimersByTime(0);
      const streamFrames = frames.filter(
        (frame) =>
          frame.kind === "stream" &&
          frame.streamId === "stream-conversation",
      );
      expect(streamFrames.map((frame) => frame.streamSeq)).toEqual([1, 2, 3]);
      const payloads = streamFrames.map((frame) =>
        parseJson(JSON.stringify(frame.payload)),
      );
      expect(payloads[0]?.type).toBe("session_status");
      expect(payloads[1]?.type).toBe("assistant_message");
      expect(payloads[2]?.type).toBe("session_status");
      expect(JSON.stringify(payloads[1])).toContain("HARBOR-1");
      connection.close();
    } finally {
      vi.useRealTimers();
    }
  });

  test("updates task and drone state from task commands", async () => {
    const host = createMockHubHost({ now: () => FIXED_NOW });

    const settleResponse = parseJson(
      await postCommand(host, "cmd-settle-1", {
        type: "settle_task",
        content: {
          taskId: MOCK_HUB_IDS.taskTelemetry,
          outcome: "done",
          summary: "Telemetry shipped.",
        },
      }),
    );
    const settleResult = parseJson(JSON.stringify(settleResponse.result));
    expect(settleResult.type).toBe("task_settled");

    const steerResponse = parseJson(
      await postCommand(host, "cmd-steer-1", {
        type: "steer_drone",
        content: {
          droneId: MOCK_HUB_IDS.droneActivity,
          message: "Please verify the empty state copy next.",
        },
      }),
    );
    const steerResult = parseJson(JSON.stringify(steerResponse.result));
    expect(steerResult.type).toBe("drone_steered");

    const transcriptResponse = await host.fetch({
      method: "GET",
      url: `http://127.0.0.1:1/api/drones/${MOCK_HUB_IDS.droneActivity}/transcript`,
      headers: {},
    });
    const transcript = parseDroneTranscript(
      JSON.parse(transcriptResponse.bodyText),
    );
    expect(transcript.at(-1)?.text).toBe(
      "Please verify the empty state copy next.",
    );

    const cancelResponse = parseJson(
      await postCommand(host, "cmd-cancel-1", {
        type: "cancel_drone",
        content: { droneId: MOCK_HUB_IDS.droneActivity },
      }),
    );
    const cancelResult = parseJson(JSON.stringify(cancelResponse.result));
    expect(cancelResult.type).toBe("drone_cancelled");
    const cancelContent = parseJson(JSON.stringify(cancelResult.content));
    const cancelledDrone = parseJson(JSON.stringify(cancelContent.drone));
    expect(cancelledDrone.status).toBe("cancelled");
  });
});
