import type { CardSnapshot } from "../contract/generated";
import type { BridgeDeclaredSurface } from "../bridge";
import type { CardEvidence } from "./cardWire";
import { extractSafeLinks } from "./cardModel";

const MAX_ACTION_IDS = 4;
const MAX_QUESTIONS = 64;
const MAX_EXPAND_PARTS = 64;
const MAX_OPENER_ARTIFACTS = 64;
const MAX_OPENER_LINKS = 64;
const MAX_DECLARED_ID_BYTES = 128;
const MAX_SAFE_LINK_BYTES = 4096;

const textEncoder = new TextEncoder();

const FORM_CONTROL_TAG_PATTERN = /<(?:input|textarea|select)\b([^>]*)>/gi;
const NAME_ATTRIBUTE_PATTERN =
  /(?:^|\s)name\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
const EXPAND_ATTRIBUTE_PATTERN =
  /(?:^|\s)data-tessik-expand\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;

function addBoundedId(
  target: string[],
  seen: Set<string>,
  candidate: string,
  maxCount: number,
  maxBytes: number,
): void {
  if (target.length >= maxCount) {
    return;
  }
  if (candidate.length === 0 || seen.has(candidate)) {
    return;
  }
  if (textEncoder.encode(candidate).length > maxBytes) {
    return;
  }
  seen.add(candidate);
  target.push(candidate);
}

export function extractFrameQuestions(body: string): string[] {
  const questions: string[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  FORM_CONTROL_TAG_PATTERN.lastIndex = 0;
  while ((match = FORM_CONTROL_TAG_PATTERN.exec(body)) !== null) {
    if (questions.length >= MAX_QUESTIONS) {
      break;
    }
    const attributes = match[1] ?? "";
    const nameMatch = NAME_ATTRIBUTE_PATTERN.exec(attributes);
    if (nameMatch === null) {
      continue;
    }
    const value = nameMatch[1] ?? nameMatch[2] ?? nameMatch[3] ?? "";
    addBoundedId(
      questions,
      seen,
      value,
      MAX_QUESTIONS,
      MAX_DECLARED_ID_BYTES,
    );
  }
  return questions;
}

export function extractFrameExpandParts(body: string): string[] {
  const parts: string[] = [];
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  EXPAND_ATTRIBUTE_PATTERN.lastIndex = 0;
  while ((match = EXPAND_ATTRIBUTE_PATTERN.exec(body)) !== null) {
    if (parts.length >= MAX_EXPAND_PARTS) {
      break;
    }
    const value = match[1] ?? match[2] ?? match[3] ?? "";
    addBoundedId(parts, seen, value, MAX_EXPAND_PARTS, MAX_DECLARED_ID_BYTES);
  }
  return parts;
}

export function collectFrameOpenerArtifacts(
  evidence: CardEvidence | null | undefined,
): string[] {
  if (evidence === null || evidence === undefined) {
    return [];
  }
  const artifacts: string[] = [];
  const seen = new Set<string>();
  const pictures = evidence.pictures;
  if (pictures !== null && pictures !== undefined) {
    for (const picture of pictures.before ?? []) {
      addBoundedId(
        artifacts,
        seen,
        picture?.artifactId ?? "",
        MAX_OPENER_ARTIFACTS,
        MAX_DECLARED_ID_BYTES,
      );
    }
    for (const picture of pictures.after ?? []) {
      addBoundedId(
        artifacts,
        seen,
        picture?.artifactId ?? "",
        MAX_OPENER_ARTIFACTS,
        MAX_DECLARED_ID_BYTES,
      );
    }
  }
  for (const check of evidence.checks ?? []) {
    if (typeof check?.logArtifactId !== "string") {
      continue;
    }
    addBoundedId(
      artifacts,
      seen,
      check.logArtifactId,
      MAX_OPENER_ARTIFACTS,
      MAX_DECLARED_ID_BYTES,
    );
  }
  return artifacts;
}

export function collectFrameOpenerLinks(body: string): string[] {
  const links: string[] = [];
  const seen = new Set<string>();
  for (const link of extractSafeLinks(body)) {
    if (links.length >= MAX_OPENER_LINKS) {
      break;
    }
    addBoundedId(
      links,
      seen,
      link,
      MAX_OPENER_LINKS,
      MAX_SAFE_LINK_BYTES,
    );
  }
  return links;
}

export function collectFrameActionIds(
  card: Pick<CardSnapshot, "actions">,
  allowActions: boolean,
): string[] {
  if (!allowActions) {
    return [];
  }
  const actionIds: string[] = [];
  const seen = new Set<string>();
  const actions = Array.isArray(card.actions) ? card.actions : [];
  for (const action of actions) {
    if (actionIds.length >= MAX_ACTION_IDS) {
      break;
    }
    if (action === null || action === undefined) {
      continue;
    }
    if (action.effect !== undefined) {
      continue;
    }
    if (typeof action.id !== "string" || action.id.length === 0) {
      continue;
    }
    addBoundedId(
      actionIds,
      seen,
      action.id,
      MAX_ACTION_IDS,
      MAX_DECLARED_ID_BYTES,
    );
  }
  return actionIds;
}

export interface CardFrameSurfaceInput {
  card: Pick<CardSnapshot, "actions">;
  body: string;
  evidence?: CardEvidence | null;
  allowActions: boolean;
  allowDraftInsertion: boolean;
}

export function buildCardFrameSurface({
  card,
  body,
  evidence,
  allowActions,
  allowDraftInsertion,
}: CardFrameSurfaceInput): BridgeDeclaredSurface {
  return {
    actionIds: collectFrameActionIds(card, allowActions),
    questions: extractFrameQuestions(body),
    reads: [],
    expandParts: extractFrameExpandParts(body),
    openerArtifacts: collectFrameOpenerArtifacts(evidence),
    openerExternalLinks: collectFrameOpenerLinks(body),
    openerDraftInsertion: Boolean(allowDraftInsertion),
  };
}
