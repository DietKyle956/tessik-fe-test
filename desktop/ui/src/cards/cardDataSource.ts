import type {
  AnswerCard,
  CardRevision,
  WithdrawCard,
} from "../contract/generated";
import type { CardReadOutcome, HubTransport } from "../transport/hubTransport";
import type { ViewErrorInfo, ViewStore } from "../view/viewStore";
import type {
  ArtifactPayload,
  CardDataSource,
  CardDetail,
  CardMessage,
} from "./cardWire";

function throwTransportError(error: ViewErrorInfo): never {
  throw new Error(error.message);
}

function unwrapOutcome<T>(outcome: CardReadOutcome<T>): T {
  if (outcome.kind === "error") {
    throwTransportError(outcome.error);
  }
  return outcome.value;
}

export function createTransportCardDataSource(
  transport: HubTransport,
  store: ViewStore,
): CardDataSource {
  return {
    async fetchCardDetail(cardId: string): Promise<CardDetail> {
      return unwrapOutcome(await transport.fetchCardDetail(cardId));
    },

    async fetchCardRevision(
      cardId: string,
      revisionId: string,
    ): Promise<CardRevision> {
      return unwrapOutcome(
        await transport.fetchCardRevision(cardId, revisionId),
      );
    },

    async fetchCardMessages(cardId: string): Promise<CardMessage[]> {
      return unwrapOutcome(await transport.fetchCardMessages(cardId));
    },

    async fetchArtifact(artifactId: string): Promise<ArtifactPayload> {
      return unwrapOutcome(await transport.fetchArtifact(artifactId));
    },

    async answerCard(command: AnswerCard): Promise<void> {
      const outcome = await transport.sendCommand({
        type: "answer_card",
        content: command,
      });
      if (outcome.kind === "error") {
        throwTransportError(outcome.error);
      }
      if (outcome.result.type !== "card_answered") {
        throw new Error("unexpected command result");
      }
    },

    async withdrawCard(command: WithdrawCard): Promise<void> {
      const outcome = await transport.sendCommand({
        type: "withdraw_card",
        content: command,
      });
      if (outcome.kind === "error") {
        throwTransportError(outcome.error);
      }
      if (outcome.result.type !== "card_withdrawn") {
        throw new Error("unexpected command result");
      }
    },

    async markCardRead(cardId: string): Promise<void> {
      const outcome = await transport.markCardRead(cardId);
      if (outcome.kind === "error") {
        throwTransportError(outcome.error);
      }
      store.getState().markCardRead(cardId, outcome.value.readAt);
    },

    async replyToCard(cardId: string, body: string): Promise<void> {
      const outcome = await transport.replyToCard(cardId, body);
      if (outcome.kind === "error") {
        throwTransportError(outcome.error);
      }
    },
  };
}
