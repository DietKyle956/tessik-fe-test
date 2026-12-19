import type { ParticleState } from "./types";

export const TYPING_AFTERGLOW_MS = 1500;

export interface ParticleInputSignals {
  inputFocused: boolean;
  draft: string;
  hasRecentKeystroke: boolean;
  voiceListening: boolean;
  turnActive: boolean;
}

export function isListeningInputActive(signals: ParticleInputSignals): boolean {
  return (
    signals.voiceListening ||
    (signals.inputFocused &&
      (signals.draft.trim().length > 0 || signals.hasRecentKeystroke))
  );
}

export function deriveParticleState(
  signals: ParticleInputSignals,
): ParticleState {
  if (isListeningInputActive(signals)) {
    return "listening";
  }
  if (signals.turnActive) {
    return "thinking";
  }
  return "idle";
}
