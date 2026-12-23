import { getMessage } from "../generated/messages";

export const SPEAKER_KINDS = [
  "citizen",
  "mind",
  "drone",
  "host",
  "tool",
  "system",
] as const;

export type SpeakerKind = (typeof SPEAKER_KINDS)[number];

const SPEAKER_ALIASES: Readonly<Record<string, SpeakerKind>> = {
  citizen: "citizen",
  user: "citizen",
  you: "citizen",
  mind: "mind",
  assistant: "mind",
  drone: "drone",
  host: "host",
  tessik: "host",
  tool: "tool",
  system: "system",
};

export function resolveSpeakerKind(value: string): SpeakerKind | null {
  const key = value.trim().toLowerCase();
  const kind: SpeakerKind | undefined = Object.hasOwn(SPEAKER_ALIASES, key)
    ? SPEAKER_ALIASES[key]
    : undefined;
  return kind ?? null;
}

export function speakerLabel(value: string): string {
  const kind = resolveSpeakerKind(value);
  return getMessage(kind === null ? "speakers.other" : `speakers.${kind}`);
}
