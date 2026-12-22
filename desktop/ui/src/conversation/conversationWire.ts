import type { ComposerStreamUpdate } from "../composer/composerState";

export type ConversationStatus = "idle" | "busy" | "compacting" | "exited";

export type ConversationSpeaker = "citizen" | "mind";

export interface ConversationMessageItem {
  kind: "message";
  id: string;
  speaker: ConversationSpeaker;
  text: string;
  streaming?: boolean;
  createdAt?: string;
}

export type ConversationMarkerKind =
  | "turn_failed"
  | "context_compacted"
  | "model_changed"
  | "notice";

export interface ConversationMarkerItem {
  kind: "marker";
  id: string;
  marker: ConversationMarkerKind;
  text?: string;
}

export type ConversationItem = ConversationMessageItem | ConversationMarkerItem;

export interface ConversationState {
  status: ConversationStatus;
  items: readonly ConversationItem[];
}

export type ConversationLiveUpdate =
  | { kind: "item"; item: ConversationItem }
  | { kind: "delta"; messageId: string; delta: string }
  | { kind: "status"; status: ConversationStatus };

export interface SendMessageResult {
  messageId: string;
  text: string;
  createdAt?: string;
}

export type ConversationTranscriptParseOutcome =
  | { kind: "ok"; items: ConversationItem[] }
  | { kind: "error"; reason: string };

export type ConversationStreamParseOutcome =
  | {
      kind: "ok";
      updates: ConversationLiveUpdate[];
      composerUpdates: ComposerStreamUpdate[];
    }
  | { kind: "malformed"; reason: string };
