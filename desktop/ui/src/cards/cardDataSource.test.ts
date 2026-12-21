import { describe, expect, test } from "bun:test";
import {
  CardStatus,
  decodeCardRevision,
  decodeCardSnapshot,
  decodeSnapshot,
  type AnswerCard,
  type CardRevision,
  type Command,
  type WithdrawCard,
} from "../contract/generated";
import type { ActivityEventRecord } from "../activity/activityWire";
import type {
  ComposerStreamUpdate,
  SendMessageCommand,
} from "../composer/composerState";
import type {
  ConversationItem,
  SendMessageResult,
} from "../conversation/conversationWire";
import type {
  CardReadOutcome,
  CommandOutcome,
  HubTransport,
} from "../transport/hubTransport";
import { createViewStore, selectShellActivity } from "../view/viewStore";
import type { ViewErrorInfo } from "../view/viewStore";
import type {
  ArtifactPayload,
  CardDetail,
  CardMessage,
} from "./cardWire";
import type {
  CancelDroneCommand,
  CancelDroneResult,
  DroneTranscriptEntry,
  SettleTaskCommand,
  SettleTaskResult,
  SteerDroneCommand,
  SteerDroneResult,
  TaskTimelineEntry,
} from "../tasks/taskWire";
import type {
  SettingsCommand,
  SettingsCommandResult,
  SettingsOverview,
  SettingsReadOutcome,
} from "../settings/settingsWire";
import { createTransportCardDataSource } from "./cardDataSource";

async function readFixture(name: string): Promise<unknown> {
  const text = await Bun.file(
    new URL(`../../../../contract/fixtures/${name}`, import.meta.url),
  ).text();
  return JSON.parse(text) as unknown;
}

const snapshotFixture = decodeSnapshot(await readFixture("snapshot.json"));
const cardSnapshotFixture = decodeCardSnapshot(
  await readFixture("card_snapshot.json"),
);
const cardRevisionFixture = decodeCardRevision(
  await readFixture("card_revision.json"),
);

const TRANSPORT_ERROR: ViewErrorInfo = {
  code: "not_found",
  message: "card request failed",
  retryable: false,
  generic: false,
};

const MESSAGE_FIXTURE: CardMessage = {
  id: "0190d8f0-0000-7000-8000-000000000201",
  cardId: cardSnapshotFixture.id,
  author: "citizen",
  body: "Thanks for the update.",
  createdAt: "2026-12-16T17:00:00.000Z",
};

const ARTIFACT_FIXTURE: ArtifactPayload = {
  artifactId: "0190d8f0-0000-7000-8000-000000000301",
  contentType: "image/png",
  bytes: new Uint8Array([1, 2, 3, 4]),
};

class FakeTransport implements HubTransport {
  detailCalls: string[] = [];
  revisionCalls: Array<{ cardId: string; revisionId: string }> = [];
  messageCalls: string[] = [];
  artifactCalls: string[] = [];
  markReadCalls: string[] = [];
  replyCalls: Array<{ cardId: string; body: string }> = [];
  commands: Command[] = [];

  detailOutcome: CardReadOutcome<CardDetail> = {
    kind: "ok",
    value: { card: cardSnapshotFixture, evidence: null },
  };
  revisionOutcome: CardReadOutcome<CardRevision> = {
    kind: "ok",
    value: cardRevisionFixture,
  };
  messagesOutcome: CardReadOutcome<CardMessage[]> = {
    kind: "ok",
    value: [MESSAGE_FIXTURE],
  };
  artifactOutcome: CardReadOutcome<ArtifactPayload> = {
    kind: "ok",
    value: ARTIFACT_FIXTURE,
  };
  markReadOutcome: CardReadOutcome<{ readAt: string }> = {
    kind: "ok",
    value: { readAt: "2026-12-16T17:05:00.000Z" },
  };
  replyOutcome: CardReadOutcome<{ messageId: string }> = {
    kind: "ok",
    value: { messageId: MESSAGE_FIXTURE.id },
  };
  commandOutcome: CommandOutcome | null = null;

  start(): void {}

  retry(): void {}

  async stop(): Promise<void> {}

  async sendCommand(command: Command): Promise<CommandOutcome> {
    this.commands.push(command);
    if (this.commandOutcome !== null) {
      return this.commandOutcome;
    }
    if (command.type === "answer_card") {
      return {
        kind: "result",
        commandId: "cmd-1",
        result: {
          type: "card_answered",
          content: {
            cardId: command.content.cardId,
            resolutionId: "0190d8f0-0000-7000-8000-000000000401",
          },
        },
      };
    }
    if (command.type === "withdraw_card") {
      return {
        kind: "result",
        commandId: "cmd-1",
        result: {
          type: "card_withdrawn",
          content: { cardId: command.content.cardId },
        },
      };
    }
    return {
      kind: "result",
      commandId: "cmd-1",
      result: { type: "hub_name_set", content: { hubName: "Workshop" } },
    };
  }

  async fetchCardDetail(cardId: string): Promise<CardReadOutcome<CardDetail>> {
    this.detailCalls.push(cardId);
    return this.detailOutcome;
  }

  async fetchCardRevision(
    cardId: string,
    revisionId: string,
  ): Promise<CardReadOutcome<CardRevision>> {
    this.revisionCalls.push({ cardId, revisionId });
    return this.revisionOutcome;
  }

  async fetchCardMessages(
    cardId: string,
  ): Promise<CardReadOutcome<CardMessage[]>> {
    this.messageCalls.push(cardId);
    return this.messagesOutcome;
  }

  async fetchArtifact(
    artifactId: string,
  ): Promise<CardReadOutcome<ArtifactPayload>> {
    this.artifactCalls.push(artifactId);
    return this.artifactOutcome;
  }

  async markCardRead(
    cardId: string,
  ): Promise<CardReadOutcome<{ readAt: string }>> {
    this.markReadCalls.push(cardId);
    return this.markReadOutcome;
  }

  async replyToCard(
    cardId: string,
    body: string,
  ): Promise<CardReadOutcome<{ messageId: string }>> {
    this.replyCalls.push({ cardId, body });
    return this.replyOutcome;
  }

  async fetchTaskTimeline(
    _taskId: string,
  ): Promise<CardReadOutcome<readonly TaskTimelineEntry[]>> {
    return { kind: "error", error: TRANSPORT_ERROR };
  }

  async fetchDroneTranscript(
    _droneId: string,
  ): Promise<CardReadOutcome<readonly DroneTranscriptEntry[]>> {
    return { kind: "error", error: TRANSPORT_ERROR };
  }

  async fetchActivityEvents(): Promise<
    CardReadOutcome<readonly ActivityEventRecord[]>
  > {
    throw new Error("activity events stub is unused");
  }

  subscribeTurnUpdates(
    _listener: (update: ComposerStreamUpdate) => void,
  ): () => void {
    return () => {};
  }

  async fetchConversationTranscript(
    _sessionId: string,
  ): Promise<CardReadOutcome<readonly ConversationItem[]>> {
    return { kind: "ok", value: [] };
  }

  setConversationSession(_sessionId: string | null): void {}

  async sendMessage(
    _command: SendMessageCommand,
  ): Promise<CardReadOutcome<SendMessageResult>> {
    return {
      kind: "error",
      error: {
        code: "unused",
        message: "unused",
        retryable: false,
        generic: false,
      },
    };
  }

  async settleTask(
    _command: SettleTaskCommand,
  ): Promise<CardReadOutcome<SettleTaskResult>> {
    return { kind: "error", error: TRANSPORT_ERROR };
  }

  async steerDrone(
    _command: SteerDroneCommand,
  ): Promise<CardReadOutcome<SteerDroneResult>> {
    return { kind: "error", error: TRANSPORT_ERROR };
  }

  async cancelDrone(
    _command: CancelDroneCommand,
  ): Promise<CardReadOutcome<CancelDroneResult>> {
    return { kind: "error", error: TRANSPORT_ERROR };
  }

  async fetchSettingsOverview(): Promise<SettingsReadOutcome<SettingsOverview>> {
    return { kind: "error", error: TRANSPORT_ERROR };
  }

  async sendSettingsCommand(
    _command: SettingsCommand,
  ): Promise<SettingsReadOutcome<SettingsCommandResult>> {
    return { kind: "error", error: TRANSPORT_ERROR };
  }
}

function seedReadStore() {
  const store = createViewStore();
  store.getState().applySnapshot({
    ...snapshotFixture,
    cards: [cardSnapshotFixture],
  });
  return store;
}

describe("createTransportCardDataSource reads", () => {
  test("fetchCardDetail returns transport detail", async () => {
    const transport = new FakeTransport();
    const store = createViewStore();
    const dataSource = createTransportCardDataSource(transport, store);

    const detail = await dataSource.fetchCardDetail(cardSnapshotFixture.id);

    expect(detail).toEqual({
      card: cardSnapshotFixture,
      evidence: null,
    });
    expect(transport.detailCalls).toEqual([cardSnapshotFixture.id]);
  });

  test("fetchCardRevision returns transport revision", async () => {
    const transport = new FakeTransport();
    const store = createViewStore();
    const dataSource = createTransportCardDataSource(transport, store);

    const revision = await dataSource.fetchCardRevision(
      cardRevisionFixture.cardId,
      cardRevisionFixture.revisionId,
    );

    expect(revision).toEqual(cardRevisionFixture);
    expect(transport.revisionCalls).toEqual([
      {
        cardId: cardRevisionFixture.cardId,
        revisionId: cardRevisionFixture.revisionId,
      },
    ]);
  });

  test("fetchCardMessages returns transport messages", async () => {
    const transport = new FakeTransport();
    const store = createViewStore();
    const dataSource = createTransportCardDataSource(transport, store);

    const messages = await dataSource.fetchCardMessages(
      cardSnapshotFixture.id,
    );

    expect(messages).toEqual([MESSAGE_FIXTURE]);
    expect(transport.messageCalls).toEqual([cardSnapshotFixture.id]);
  });

  test("fetchArtifact returns transport artifact bytes", async () => {
    const transport = new FakeTransport();
    const store = createViewStore();
    const dataSource = createTransportCardDataSource(transport, store);

    const artifact = await dataSource.fetchArtifact(
      ARTIFACT_FIXTURE.artifactId,
    );

    expect(artifact).toEqual(ARTIFACT_FIXTURE);
    expect(artifact.bytes).toBe(ARTIFACT_FIXTURE.bytes);
    expect(transport.artifactCalls).toEqual([ARTIFACT_FIXTURE.artifactId]);
  });

  test("read failures throw the transport error message", async () => {
    const transport = new FakeTransport();
    const store = createViewStore();
    const dataSource = createTransportCardDataSource(transport, store);
    const error: CardReadOutcome<never> = {
      kind: "error",
      error: TRANSPORT_ERROR,
    };
    transport.detailOutcome = error;
    transport.revisionOutcome = error;
    transport.messagesOutcome = error;
    transport.artifactOutcome = error;

    await expect(
      dataSource.fetchCardDetail(cardSnapshotFixture.id),
    ).rejects.toThrow(TRANSPORT_ERROR.message);
    await expect(
      dataSource.fetchCardRevision(
        cardSnapshotFixture.id,
        cardSnapshotFixture.currentRevisionId,
      ),
    ).rejects.toThrow(TRANSPORT_ERROR.message);
    await expect(
      dataSource.fetchCardMessages(cardSnapshotFixture.id),
    ).rejects.toThrow(TRANSPORT_ERROR.message);
    await expect(
      dataSource.fetchArtifact(ARTIFACT_FIXTURE.artifactId),
    ).rejects.toThrow(TRANSPORT_ERROR.message);
  });
});

describe("createTransportCardDataSource mutations", () => {
  test("answerCard sends answer_card command and does not mutate card locally", async () => {
    const transport = new FakeTransport();
    const store = seedReadStore();
    const dataSource = createTransportCardDataSource(transport, store);
    const command: AnswerCard = {
      cardId: cardSnapshotFixture.id,
      actionId: "action_acknowledge",
    };

    await dataSource.answerCard(command);

    expect(transport.commands).toEqual([
      { type: "answer_card", content: command },
    ]);
    const card = store.getState().cards[0];
    expect(card.status).toBe(CardStatus.Open);
    expect(card.answeredAt ?? null).toBeNull();
  });

  test("answerCard rejects errors and unexpected results", async () => {
    const transport = new FakeTransport();
    const store = seedReadStore();
    const dataSource = createTransportCardDataSource(transport, store);
    const command: AnswerCard = {
      cardId: cardSnapshotFixture.id,
      actionId: "action_acknowledge",
    };

    transport.commandOutcome = { kind: "error", error: TRANSPORT_ERROR };
    await expect(dataSource.answerCard(command)).rejects.toThrow(
      TRANSPORT_ERROR.message,
    );

    transport.commandOutcome = {
      kind: "result",
      commandId: "cmd-1",
      result: {
        type: "card_withdrawn",
        content: { cardId: cardSnapshotFixture.id },
      },
    };
    await expect(dataSource.answerCard(command)).rejects.toThrow(
      "unexpected command result",
    );
  });

  test("withdrawCard sends withdraw_card command and does not mutate card locally", async () => {
    const transport = new FakeTransport();
    const store = seedReadStore();
    const dataSource = createTransportCardDataSource(transport, store);
    const command: WithdrawCard = { cardId: cardSnapshotFixture.id };

    await dataSource.withdrawCard(command);

    expect(transport.commands).toEqual([
      { type: "withdraw_card", content: command },
    ]);
    const card = store.getState().cards[0];
    expect(card.status).toBe(CardStatus.Open);
    expect(card.withdrawnAt ?? null).toBeNull();
  });

  test("withdrawCard rejects errors and unexpected results", async () => {
    const transport = new FakeTransport();
    const store = seedReadStore();
    const dataSource = createTransportCardDataSource(transport, store);
    const command: WithdrawCard = { cardId: cardSnapshotFixture.id };

    transport.commandOutcome = { kind: "error", error: TRANSPORT_ERROR };
    await expect(dataSource.withdrawCard(command)).rejects.toThrow(
      TRANSPORT_ERROR.message,
    );

    transport.commandOutcome = {
      kind: "result",
      commandId: "cmd-1",
      result: {
        type: "card_answered",
        content: {
          cardId: cardSnapshotFixture.id,
          resolutionId: "0190d8f0-0000-7000-8000-000000000401",
        },
      },
    };
    await expect(dataSource.withdrawCard(command)).rejects.toThrow(
      "unexpected command result",
    );
  });

  test("markCardRead updates only readAt in the store", async () => {
    const transport = new FakeTransport();
    const store = seedReadStore();
    const dataSource = createTransportCardDataSource(transport, store);

    await dataSource.markCardRead(cardSnapshotFixture.id);

    expect(transport.markReadCalls).toEqual([cardSnapshotFixture.id]);
    const state = store.getState();
    const card = state.cards[0];
    expect(card.readAt).toBe("2026-12-16T17:05:00.000Z");
    expect(card.status).toBe(CardStatus.Open);
    expect(card.answeredAt ?? null).toBeNull();
    expect(state.snapshot?.cards[0].readAt).toBe("2026-12-16T17:05:00.000Z");
    expect(state.seq).toBe(snapshotFixture.seq);
    expect(selectShellActivity(state)).toEqual([]);
  });

  test("markCardRead throws on transport error and leaves state unchanged", async () => {
    const transport = new FakeTransport();
    const store = seedReadStore();
    const dataSource = createTransportCardDataSource(transport, store);
    const before = store.getState();
    transport.markReadOutcome = {
      kind: "error",
      error: TRANSPORT_ERROR,
    };

    await expect(
      dataSource.markCardRead(cardSnapshotFixture.id),
    ).rejects.toThrow(TRANSPORT_ERROR.message);

    expect(store.getState()).toBe(before);
    expect(store.getState().cards[0].readAt ?? null).toBeNull();
  });

  test("replyToCard posts body without resolving the card", async () => {
    const transport = new FakeTransport();
    const store = seedReadStore();
    const dataSource = createTransportCardDataSource(transport, store);
    const before = store.getState();

    await dataSource.replyToCard(cardSnapshotFixture.id, "Thanks for the update.");

    expect(transport.replyCalls).toEqual([
      { cardId: cardSnapshotFixture.id, body: "Thanks for the update." },
    ]);
    expect(store.getState()).toBe(before);
    const card = store.getState().cards[0];
    expect(card.status).toBe(CardStatus.Open);
    expect(card.answeredAt ?? null).toBeNull();
    expect(card.readAt ?? null).toBeNull();
  });

  test("replyToCard throws on transport error", async () => {
    const transport = new FakeTransport();
    const store = seedReadStore();
    const dataSource = createTransportCardDataSource(transport, store);
    transport.replyOutcome = { kind: "error", error: TRANSPORT_ERROR };

    await expect(
      dataSource.replyToCard(cardSnapshotFixture.id, "Hello"),
    ).rejects.toThrow(TRANSPORT_ERROR.message);
  });
});
