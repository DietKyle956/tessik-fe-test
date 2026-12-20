import {
  CardAuthor,
  CardStatus,
  decodeCardRevision,
  decodeCardSnapshot,
  type AnswerCard,
  type CardAnswer,
  type CardEffect,
  type CardRevision,
  type CardSnapshot,
  type WithdrawCard,
} from "../contract/generated";
import {
  CARD_CHECK_STATUSES,
  PROVIDER_SETTINGS_SECTION,
  type CardActionRefusalReason,
  type CardCheckRow,
  type CardCheckStatus,
  type CardDetail,
  type CardEffectIntent,
  type CardEvidence,
  type CardKind,
  type CardMessage,
  type CardMessageAuthor,
  type CardPicture,
  type MarkCardReadCommand,
  type ReplyToCardCommand,
} from "./cardWire";

const MAX_EVIDENCE_TEXT_BYTES = 4096;
const MAX_PICTURES = 12;
const MAX_CHECKS = 32;
const MAX_MESSAGE_BODY_BYTES = 8192;
const MAX_SAFE_LINKS = 20;

const textEncoder = new TextEncoder();

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expectPlainObject(
  value: unknown,
  label: string,
): Record<string, unknown> {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value;
}

function expectNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
}

function expectEvidenceText(value: unknown, label: string): string {
  const text = expectNonEmptyString(value, label);
  if (utf8ByteLength(text) > MAX_EVIDENCE_TEXT_BYTES) {
    throw new Error(`${label} must be at most ${MAX_EVIDENCE_TEXT_BYTES} bytes`);
  }
  return text;
}

function isCardCheckStatus(value: unknown): value is CardCheckStatus {
  return (
    typeof value === "string" &&
    (CARD_CHECK_STATUSES as readonly string[]).includes(value)
  );
}

function parseCardPicture(
  input: unknown,
  label: string,
  allowNew: boolean,
): CardPicture {
  const raw = expectPlainObject(input, label);
  const artifactId = expectNonEmptyString(
    raw.artifactId,
    `${label}.artifactId`,
  );
  const caption = expectNonEmptyString(raw.caption, `${label}.caption`);
  const alt = expectNonEmptyString(raw.alt, `${label}.alt`);

  let isNew: boolean | undefined;
  if (raw.isNew !== undefined) {
    if (typeof raw.isNew !== "boolean") {
      throw new Error(`${label}.isNew must be a boolean`);
    }
    if (raw.isNew && !allowNew) {
      throw new Error(`${label}.isNew is only allowed on after pictures`);
    }
    isNew = raw.isNew;
  }

  const picture: CardPicture = { artifactId, caption, alt };
  if (isNew !== undefined) {
    picture.isNew = isNew;
  }
  return picture;
}

function parseEvidencePictures(
  input: unknown,
): CardEvidence["pictures"] {
  if (input === undefined) {
    return { before: [], after: [] };
  }
  const raw = expectPlainObject(input, "CardEvidence.pictures");

  let rawBefore: unknown[] = [];
  if (raw.before !== undefined) {
    if (!Array.isArray(raw.before)) {
      throw new Error("CardEvidence.pictures.before must be an array");
    }
    rawBefore = raw.before;
  }

  let rawAfter: unknown[] = [];
  if (raw.after !== undefined) {
    if (!Array.isArray(raw.after)) {
      throw new Error("CardEvidence.pictures.after must be an array");
    }
    rawAfter = raw.after;
  }

  if (rawBefore.length + rawAfter.length > MAX_PICTURES) {
    throw new Error(
      `CardEvidence.pictures must contain at most ${MAX_PICTURES} pictures`,
    );
  }

  return {
    before: rawBefore.map((item, index) =>
      parseCardPicture(
        item,
        `CardEvidence.pictures.before[${index}]`,
        false,
      ),
    ),
    after: rawAfter.map((item, index) =>
      parseCardPicture(item, `CardEvidence.pictures.after[${index}]`, true),
    ),
  };
}

function parseCheckRows(input: unknown): CardCheckRow[] {
  if (input === undefined) {
    return [];
  }
  if (!Array.isArray(input)) {
    throw new Error("CardEvidence.checks must be an array");
  }
  if (input.length > MAX_CHECKS) {
    throw new Error(
      `CardEvidence.checks must contain at most ${MAX_CHECKS} rows`,
    );
  }

  return input.map((item, index) => {
    const label = `CardEvidence.checks[${index}]`;
    const raw = expectPlainObject(item, label);
    const name = expectNonEmptyString(raw.name, `${label}.name`);
    if (!isCardCheckStatus(raw.status)) {
      throw new Error(
        `${label}.status must be one of ${CARD_CHECK_STATUSES.join(", ")}`,
      );
    }
    const row: CardCheckRow = { name, status: raw.status };
    if (raw.summary !== undefined) {
      row.summary = expectNonEmptyString(raw.summary, `${label}.summary`);
    }
    if (raw.logArtifactId !== undefined) {
      row.logArtifactId = expectNonEmptyString(
        raw.logArtifactId,
        `${label}.logArtifactId`,
      );
    }
    return row;
  });
}

export function parseCardEvidence(input: unknown): CardEvidence | null {
  if (input === null || input === undefined) {
    return null;
  }
  const raw = expectPlainObject(input, "CardEvidence");

  return {
    whatChanged: expectEvidenceText(
      raw.whatChanged,
      "CardEvidence.whatChanged",
    ),
    verified: expectEvidenceText(raw.verified, "CardEvidence.verified"),
    risk: expectEvidenceText(raw.risk, "CardEvidence.risk"),
    notDone: expectEvidenceText(raw.notDone, "CardEvidence.notDone"),
    pictures: parseEvidencePictures(raw.pictures),
    checks: parseCheckRows(raw.checks),
  };
}

export function parseCardDetail(input: unknown): CardDetail {
  const raw = expectPlainObject(input, "CardDetail");
  const card = decodeCardSnapshot(raw);
  const evidence = parseCardEvidence(raw.evidence);
  return { card, evidence };
}

export function parseCardRevision(input: unknown): CardRevision {
  return decodeCardRevision(input);
}

function parseMessageAuthor(
  value: unknown,
  label: string,
): CardMessageAuthor {
  switch (value) {
    case "mind":
      return CardAuthor.Mind;
    case "drone":
      return CardAuthor.Drone;
    case "host":
      return CardAuthor.Host;
    case "citizen":
      return "citizen";
    default:
      throw new Error(`${label} must be mind, drone, host, or citizen`);
  }
}

function parseCardMessage(input: unknown, label: string): CardMessage {
  const raw = expectPlainObject(input, label);
  const id = expectNonEmptyString(raw.id, `${label}.id`);
  const cardId = expectNonEmptyString(raw.cardId, `${label}.cardId`);
  const body = expectNonEmptyString(raw.body, `${label}.body`);
  if (utf8ByteLength(body) > MAX_MESSAGE_BODY_BYTES) {
    throw new Error(
      `${label}.body must be at most ${MAX_MESSAGE_BODY_BYTES} bytes`,
    );
  }
  const createdAt = expectNonEmptyString(raw.createdAt, `${label}.createdAt`);
  const author = parseMessageAuthor(raw.author, `${label}.author`);
  return { id, cardId, author, body, createdAt };
}

export function parseCardMessages(input: unknown): CardMessage[] {
  const raw = expectPlainObject(input, "CardMessages");
  if (!Array.isArray(raw.messages)) {
    throw new Error("CardMessages.messages must be an array");
  }
  return raw.messages.map((item, index) =>
    parseCardMessage(item, `CardMessages.messages[${index}]`),
  );
}

export function deriveCardKind(card: Pick<CardSnapshot, "actions">): CardKind {
  const actions = card.actions;
  return Array.isArray(actions) && actions.length > 0 ? "decision" : "note";
}

function compareStringsAsc(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function compareStringsDesc(a: string, b: string): number {
  return compareStringsAsc(b, a);
}

function isDecisionCard(card: Pick<CardSnapshot, "actions">): boolean {
  return deriveCardKind(card) === "decision";
}

export function orderOpenCards(
  cards: readonly CardSnapshot[],
): CardSnapshot[] {
  return cards
    .filter((card) => card.status === CardStatus.Open)
    .sort((a, b) => {
      const aRank = isDecisionCard(a) ? 0 : 1;
      const bRank = isDecisionCard(b) ? 0 : 1;
      if (aRank !== bRank) {
        return aRank - bRank;
      }
      const byCreatedAt = compareStringsAsc(a.createdAt, b.createdAt);
      if (byCreatedAt !== 0) {
        return byCreatedAt;
      }
      return compareStringsAsc(a.id, b.id);
    });
}

export function orderHistoryCards(
  cards: readonly CardSnapshot[],
): CardSnapshot[] {
  return cards
    .filter(
      (card) =>
        card.status === CardStatus.Answered ||
        card.status === CardStatus.Withdrawn,
    )
    .sort((a, b) => {
      const aClosedAt = a.answeredAt ?? a.withdrawnAt ?? a.updatedAt;
      const bClosedAt = b.answeredAt ?? b.withdrawnAt ?? b.updatedAt;
      const byClosedAt = compareStringsDesc(aClosedAt, bClosedAt);
      if (byClosedAt !== 0) {
        return byClosedAt;
      }
      const byCreatedAt = compareStringsDesc(a.createdAt, b.createdAt);
      if (byCreatedAt !== 0) {
        return byCreatedAt;
      }
      return compareStringsAsc(a.id, b.id);
    });
}

export function reconcileCardSelection(
  previousIds: readonly string[],
  previousSelectedId: string | null,
  currentIds: readonly string[],
): string | null {
  if (currentIds.length === 0) {
    return null;
  }
  if (
    previousSelectedId !== null &&
    currentIds.includes(previousSelectedId)
  ) {
    return previousSelectedId;
  }
  if (previousSelectedId !== null) {
    const previousIndex = previousIds.indexOf(previousSelectedId);
    if (previousIndex >= 0) {
      return currentIds[Math.min(previousIndex, currentIds.length - 1)] ?? null;
    }
    return currentIds[0] ?? null;
  }
  return currentIds[0] ?? null;
}

export function stepCardSelection(
  ids: readonly string[],
  selectedId: string | null,
  direction: -1 | 1,
): string | null {
  if (ids.length === 0) {
    return null;
  }
  const index = selectedId === null ? 0 : ids.indexOf(selectedId);
  const next = Math.min(Math.max(index + direction, 0), ids.length - 1);
  return ids[next] ?? null;
}

export function shouldMarkCardRead(
  card: Pick<CardSnapshot, "id" | "readAt">,
  displayedCardId: string | null,
  windowFocused: boolean,
): boolean {
  return (
    displayedCardId === card.id &&
    windowFocused &&
    (card.readAt === undefined || card.readAt === null)
  );
}

const SUPPORTED_EFFECT_TYPES: Record<string, true> = {
  open_provider_settings: true,
  retry_turn: true,
  use_other_provider: true,
  start_new_session: true,
};

export function isSupportedCardEffect(effect: unknown): effect is CardEffect {
  return (
    isPlainObject(effect) &&
    typeof effect.type === "string" &&
    SUPPORTED_EFFECT_TYPES[effect.type] === true
  );
}

export function resolveCardEffectIntent(
  effect: CardEffect,
): CardEffectIntent | null {
  switch (effect.type) {
    case "open_provider_settings":
      return {
        kind: "navigate_settings",
        section: PROVIDER_SETTINGS_SECTION,
      };
    case "retry_turn":
      return { kind: "retry_turn" };
    case "use_other_provider":
      return { kind: "use_other_provider" };
    case "start_new_session":
      return { kind: "start_new_session" };
    default:
      return null;
  }
}

export interface AcceptedCardActionPlan {
  kind: "accepted";
  command: AnswerCard;
  effect: CardEffect | null;
  effectIntent: CardEffectIntent | null;
}

export interface RefusedCardActionPlan {
  kind: "refused";
  reason: CardActionRefusalReason;
}

export type CardActionPlan = AcceptedCardActionPlan | RefusedCardActionPlan;

export function planCardAction(input: {
  card: CardSnapshot;
  renderedRevisionId: string;
  actionId: string;
  answers?: readonly CardAnswer[];
}): CardActionPlan {
  const { card, renderedRevisionId, actionId, answers } = input;

  if (card.status !== CardStatus.Open) {
    return { kind: "refused", reason: "card_not_open" };
  }
  if (card.currentRevisionId !== renderedRevisionId) {
    return { kind: "refused", reason: "stale_revision" };
  }

  const actions = Array.isArray(card.actions) ? card.actions : [];
  const action = actions.find((candidate) => candidate.id === actionId);
  if (action === undefined) {
    return { kind: "refused", reason: "action_missing" };
  }
  if (
    typeof action.id !== "string" ||
    action.id.length === 0 ||
    typeof action.label !== "string" ||
    action.label.length === 0
  ) {
    return { kind: "refused", reason: "invalid_action" };
  }
  if (action.effect !== undefined && !isSupportedCardEffect(action.effect)) {
    return { kind: "refused", reason: "unknown_effect" };
  }

  const effect = action.effect ?? null;
  const command: AnswerCard = { cardId: card.id, actionId: action.id };
  if (answers !== undefined && answers.length > 0) {
    command.answers = answers.map((answer) => ({
      name: answer.name,
      value: answer.value,
    }));
  }
  return {
    kind: "accepted",
    command,
    effect,
    effectIntent: effect === null ? null : resolveCardEffectIntent(effect),
  };
}

export function planCardWithdraw(input: {
  card: CardSnapshot;
  renderedRevisionId: string;
}):
  | { kind: "accepted"; command: WithdrawCard }
  | { kind: "refused"; reason: CardActionRefusalReason } {
  const { card, renderedRevisionId } = input;

  if (card.status !== CardStatus.Open) {
    return { kind: "refused", reason: "card_not_open" };
  }
  if (card.currentRevisionId !== renderedRevisionId) {
    return { kind: "refused", reason: "stale_revision" };
  }
  return { kind: "accepted", command: { cardId: card.id } };
}

export function buildReplyCommand(
  cardId: string,
  rawBody: string,
): ReplyToCardCommand | null {
  const body = rawBody.trim();
  if (body.length === 0) {
    return null;
  }
  if (utf8ByteLength(body) > MAX_MESSAGE_BODY_BYTES) {
    return null;
  }
  return { type: "reply_to_card", content: { cardId, body } };
}

export function buildMarkReadCommand(cardId: string): MarkCardReadCommand {
  return { type: "mark_card_read", content: { cardId } };
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function countCharacter(value: string, character: string): number {
  let count = 0;
  for (const item of value) {
    if (item === character) {
      count += 1;
    }
  }
  return count;
}

function trimTrailingPunctuation(value: string): string {
  let result = value;
  while (result.length > 0) {
    const last = result.charAt(result.length - 1);
    if (
      last === "." ||
      last === "," ||
      last === ";" ||
      last === ":" ||
      last === "!" ||
      last === "?"
    ) {
      result = result.slice(0, -1);
      continue;
    }
    if (last === ")" || last === "]" || last === "}") {
      const opener = last === ")" ? "(" : last === "]" ? "[" : "{";
      if (countCharacter(result, last) > countCharacter(result, opener)) {
        result = result.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return result;
}

function toSafeHttpUrl(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return null;
  }
  if (/\s/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.hostname.length === 0) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export function extractSafeLinks(body: string): string[] {
  const links: string[] = [];
  const seen = new Set<string>();
  const pattern =
    /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')|\b(https?:\/\/[^\s<>"'`]+)/gi;

  const addLink = (candidate: string, trimBare: boolean): void => {
    if (links.length >= MAX_SAFE_LINKS) {
      return;
    }
    const value = trimBare
      ? trimTrailingPunctuation(candidate.trim())
      : candidate.trim();
    const safe = toSafeHttpUrl(value);
    if (safe === null || seen.has(safe)) {
      return;
    }
    seen.add(safe);
    links.push(safe);
  };

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    if (match[1] !== undefined || match[2] !== undefined) {
      addLink(decodeHtmlEntities(match[1] ?? match[2] ?? ""), false);
    } else if (match[3] !== undefined) {
      addLink(match[3], true);
    }
  }

  return links;
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findTextRanges(
  text: string,
  query: string,
): Array<{ start: number; end: number }> {
  if (text.length === 0 || query.trim().length === 0) {
    return [];
  }
  const pattern = new RegExp(escapeRegexLiteral(query), "gi");
  const ranges: Array<{ start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    ranges.push({ start: match.index, end: match.index + match[0].length });
  }
  return ranges;
}
