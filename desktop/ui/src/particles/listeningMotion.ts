import type { ParticleState } from "./types";

export interface ParticleRgb {
  r: number;
  g: number;
  b: number;
}

export const LISTENING_PULSE_PERIOD_SECONDS = 5;

const TWO_PI = Math.PI * 2;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

// Smooth raised-cosine pulse with period LISTENING_PULSE_PERIOD_SECONDS:
// 0 at phase 0 (listening color), 1 at half period (idle color), 0 at full
// period. Phase is normalized into [0, period) so negative times are periodic.
export function listeningPulseWeight(timeSeconds: number): number {
  const period = LISTENING_PULSE_PERIOD_SECONDS;
  const phase = ((timeSeconds % period) + period) % period;
  return clamp01(0.5 - 0.5 * Math.cos((TWO_PI * phase) / period));
}

// Listening and thinking share the dense state with zero idle looseness and a
// separate dense volume, so switching between them causes no expand/collapse
// motion.
export function targetLoosenessForState(state: ParticleState): number {
  switch (state) {
    case "idle":
      return 1;
    case "listening":
      return 0;
    case "thinking":
      return 0;
  }
}

// Fills out[i*3..i*3+2] = min(1, baseColor * brightness[i]) with one coherent
// base color per frame. No per-frame allocations.
export function writeParticleStateColors(
  state: ParticleState,
  stateTimeSeconds: number,
  stateColors: Record<ParticleState, ParticleRgb>,
  brightness: Float32Array,
  out: Float32Array,
): Float32Array {
  const count = brightness.length;
  const requiredLength = count * 3;
  if (out.length < requiredLength) {
    throw new RangeError(
      `writeParticleStateColors requires out length >= ${requiredLength}, got ${out.length}`,
    );
  }

  let baseR: number;
  let baseG: number;
  let baseB: number;
  if (state === "idle") {
    baseR = stateColors.idle.r;
    baseG = stateColors.idle.g;
    baseB = stateColors.idle.b;
  } else if (state === "thinking") {
    baseR = stateColors.thinking.r;
    baseG = stateColors.thinking.g;
    baseB = stateColors.thinking.b;
  } else {
    const listening = stateColors.listening;
    const idle = stateColors.idle;
    const weight = listeningPulseWeight(stateTimeSeconds);
    const inverse = 1 - weight;
    baseR = listening.r * inverse + idle.r * weight;
    baseG = listening.g * inverse + idle.g * weight;
    baseB = listening.b * inverse + idle.b * weight;
  }

  for (let i = 0; i < count; i += 1) {
    const factor = brightness[i] ?? 0;
    const offset = i * 3;
    out[offset] = Math.min(1, baseR * factor);
    out[offset + 1] = Math.min(1, baseG * factor);
    out[offset + 2] = Math.min(1, baseB * factor);
  }

  return out;
}
