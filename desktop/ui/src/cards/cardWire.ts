import type {
  AnswerCard,
  CardAuthor,
  CardRevision,
  CardSnapshot,
  WithdrawCard,
} from "../contract/generated";

export type CardKind = "decision" | "note";

export interface CardPicture {
  artifactId: string;
  caption: string;
  alt: string;
  isNew?: boolean;
}

export interface CardEvidencePictures {
  before: CardPicture[];
  after: CardPicture[];
}

export const CARD_CHECK_STATUSES = [
  "passed",
  "failed",
  "skipped",
  "running",
  "unknown",
] as const;

export type CardCheckStatus = (typeof CARD_CHECK_STATUSES)[number];

export interface CardCheckRow {
  name: string;
  status: CardCheckStatus;
  summary?: string;
  logArtifactId?: string;
}

export interface CardEvidence {
  whatChanged: string;
  verified: string;
  risk: string;
  notDone: string;
  pictures: CardEvidencePictures;
  checks: CardCheckRow[];
}

export interface CardDetail {
  card: CardSnapshot;
  evidence: CardEvidence | null;
}

export type CardMessageAuthor = CardAuthor | "citizen";

export interface CardMessage {
  id: string;
  cardId: string;
  author: CardMessageAuthor;
  body: string;
  createdAt: string;
}

export interface ArtifactPayload {
  artifactId: string;
  contentType: string;
  bytes: Uint8Array;
}

export const SETTINGS_SECTIONS = [
  "general",
  "modelRoles",
  "providers",
  "projects",
  "devices",
  "data",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const PROVIDER_SETTINGS_SECTION: SettingsSection = "providers";

export type CardEffectIntent =
  | { kind: "navigate_settings"; section: SettingsSection }
  | { kind: "retry_turn" }
  | { kind: "use_other_provider" }
  | { kind: "start_new_session" };

export interface MarkCardReadCommand {
  type: "mark_card_read";
  content: { cardId: string };
}

export interface ReplyToCardCommand {
  type: "reply_to_card";
  content: { cardId: string; body: string };
}

export type CardHostCommand = MarkCardReadCommand | ReplyToCardCommand;

export interface CardDataSource {
  fetchCardDetail(cardId: string): Promise<CardDetail>;
  fetchCardRevision(
    cardId: string,
    revisionId: string,
  ): Promise<CardRevision>;
  fetchCardMessages(cardId: string): Promise<CardMessage[]>;
  fetchArtifact(artifactId: string): Promise<ArtifactPayload>;
  answerCard(command: AnswerCard): Promise<void>;
  withdrawCard(command: WithdrawCard): Promise<void>;
  markCardRead(cardId: string): Promise<void>;
  replyToCard(cardId: string, body: string): Promise<void>;
}

export type CardActionRefusalReason =
  | "card_not_open"
  | "stale_revision"
  | "action_missing"
  | "unknown_effect"
  | "invalid_action";
