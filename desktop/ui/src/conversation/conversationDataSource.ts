import type { SendMessageCommand } from "../composer/composerState";
import type { HubTransport } from "../transport/hubTransport";
import type { ViewErrorInfo, ViewStore } from "../view/viewStore";
import type {
  ConversationItem,
  SendMessageResult,
} from "./conversationWire";
import { normalizeConversationTimestamp } from "./conversationModel";

export class ConversationReadError extends Error {
  readonly info: ViewErrorInfo;

  constructor(info: ViewErrorInfo) {
    super(info.message);
    this.name = "ConversationReadError";
    this.info = info;
  }
}

export interface ConversationDataSource {
  fetchTranscript(sessionId: string): Promise<readonly ConversationItem[]>;
  sendMessage(command: SendMessageCommand): Promise<SendMessageResult>;
}

export function createTransportConversationDataSource(
  transport: Pick<HubTransport, "fetchConversationTranscript" | "sendMessage">,
  store: ViewStore,
): ConversationDataSource {
  return {
    async fetchTranscript(
      sessionId: string,
    ): Promise<readonly ConversationItem[]> {
      const outcome = await transport.fetchConversationTranscript(sessionId);
      if (outcome.kind === "error") {
        throw new ConversationReadError(outcome.error);
      }
      return outcome.value;
    },

    async sendMessage(
      command: SendMessageCommand,
    ): Promise<SendMessageResult> {
      const outcome = await transport.sendMessage(command);
      if (outcome.kind === "error") {
        throw new ConversationReadError(outcome.error);
      }
      const result = outcome.value;
      const createdAt = normalizeConversationTimestamp(result.createdAt);
      store.getState().applyConversationUpdate({
        kind: "item",
        item: {
          kind: "message",
          id: result.messageId,
          speaker: "citizen",
          text: result.text,
          ...(createdAt !== undefined ? { createdAt } : {}),
        },
      });
      return result;
    },
  };
}
