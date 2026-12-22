import { describe, expect, test } from "bun:test";

import type { SendMessageCommand } from "../composer/composerState";
import { createViewStore } from "../view/viewStore";
import {
  ConversationReadError,
  createTransportConversationDataSource,
} from "./conversationDataSource";
import type { ConversationItem } from "./conversationWire";

const ERROR_INFO = {
  code: "hub_unavailable",
  message: "Hub is unavailable",
  retryable: true,
  generic: true,
};

const COMMAND: SendMessageCommand = {
  type: "send_message",
  payload: { text: "Hello mind" },
};

describe("createTransportConversationDataSource", () => {
  test("returns fetched transcript items without throwing", async () => {
    const items: readonly ConversationItem[] = [
      { kind: "message", id: "m1", speaker: "mind", text: "Hi there" },
    ];
    const calls: string[] = [];
    const transport = {
      async fetchConversationTranscript(sessionId: string) {
        calls.push(sessionId);
        return { kind: "ok" as const, value: items };
      },
      async sendMessage(_command: SendMessageCommand) {
        throw new Error("not used");
      },
    };
    const store = createViewStore();
    const dataSource = createTransportConversationDataSource(transport, store);

    const result = await dataSource.fetchTranscript("session-1");

    expect(result).toBe(items);
    expect(calls).toEqual(["session-1"]);
  });

  test("throws ConversationReadError with info on fetch errors", async () => {
    const transport = {
      async fetchConversationTranscript(_sessionId: string) {
        return { kind: "error" as const, error: ERROR_INFO };
      },
      async sendMessage(_command: SendMessageCommand) {
        throw new Error("not used");
      },
    };
    const store = createViewStore();
    const dataSource = createTransportConversationDataSource(transport, store);
    let caught: unknown;
    try {
      await dataSource.fetchTranscript("session-1");
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ConversationReadError);
    expect(caught).toBeInstanceOf(Error);
    const readError = caught as ConversationReadError;
    expect(readError.name).toBe("ConversationReadError");
    expect(readError.message).toBe("Hub is unavailable");
    expect(readError.info).toEqual(ERROR_INFO);
  });

  test("appends a citizen message to the store on send success", async () => {
    const sent: SendMessageCommand[] = [];
    const transport = {
      async fetchConversationTranscript(_sessionId: string) {
        return { kind: "ok" as const, value: [] };
      },
      async sendMessage(command: SendMessageCommand) {
        sent.push(command);
        return {
          kind: "ok" as const,
          value: { messageId: "msg-1", text: "Hello mind" },
        };
      },
    };
    const store = createViewStore();
    store.getState().applyConversationHistory([
      { kind: "message", id: "m0", speaker: "mind", text: "Existing" },
    ]);
    const dataSource = createTransportConversationDataSource(transport, store);

    const result = await dataSource.sendMessage(COMMAND);

    expect(result).toEqual({ messageId: "msg-1", text: "Hello mind" });
    expect(sent).toEqual([COMMAND]);
    expect(store.getState().conversationItems).toEqual([
      { kind: "message", id: "m0", speaker: "mind", text: "Existing" },
      {
        kind: "message",
        id: "msg-1",
        speaker: "citizen",
        text: "Hello mind",
      },
    ]);
  });

  test("attaches normalized send result createdAt to the citizen message", async () => {
    const transport = {
      async fetchConversationTranscript(_sessionId: string) {
        return { kind: "ok" as const, value: [] };
      },
      async sendMessage(_command: SendMessageCommand) {
        return {
          kind: "ok" as const,
          value: {
            messageId: "msg-2",
            text: "Hello mind",
            createdAt: "2026-12-20T10:00:00+02:00",
          },
        };
      },
    };
    const store = createViewStore();
    const dataSource = createTransportConversationDataSource(transport, store);

    await dataSource.sendMessage(COMMAND);

    expect(store.getState().conversationItems).toEqual([
      {
        kind: "message",
        id: "msg-2",
        speaker: "citizen",
        text: "Hello mind",
        createdAt: "2026-12-20T08:00:00.000Z",
      },
    ]);
  });

  test("omits an invalid send result createdAt", async () => {
    const transport = {
      async fetchConversationTranscript(_sessionId: string) {
        return { kind: "ok" as const, value: [] };
      },
      async sendMessage(_command: SendMessageCommand) {
        return {
          kind: "ok" as const,
          value: {
            messageId: "msg-3",
            text: "Hello mind",
            createdAt: "not-a-date",
          },
        };
      },
    };
    const store = createViewStore();
    const dataSource = createTransportConversationDataSource(transport, store);

    await dataSource.sendMessage(COMMAND);

    const items = store.getState().conversationItems;
    expect(items).toEqual([
      {
        kind: "message",
        id: "msg-3",
        speaker: "citizen",
        text: "Hello mind",
      },
    ]);
    expect("createdAt" in items[0]).toBe(false);
  });

  test("throws on send errors without mutating the store", async () => {
    const transport = {
      async fetchConversationTranscript(_sessionId: string) {
        return { kind: "ok" as const, value: [] };
      },
      async sendMessage(_command: SendMessageCommand) {
        return { kind: "error" as const, error: ERROR_INFO };
      },
    };
    const store = createViewStore();
    const existing: readonly ConversationItem[] = [
      { kind: "message", id: "m0", speaker: "mind", text: "Existing" },
    ];
    store.getState().applyConversationHistory(existing);
    const dataSource = createTransportConversationDataSource(transport, store);
    let caught: unknown;
    try {
      await dataSource.sendMessage(COMMAND);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ConversationReadError);
    const readError = caught as ConversationReadError;
    expect(readError.info).toEqual(ERROR_INFO);
    expect(store.getState().conversationItems).toEqual(existing);
  });
});
