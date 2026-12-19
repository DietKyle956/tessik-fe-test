import { listeningPulseWeight, type ParticleRgb } from "./listeningMotion";
import { thinkingWaveSine, type ThinkingMotionParams } from "./thinkingMotion";
import type { ParticleState } from "./types";

export const PARTICLE_STATE_TRANSITION_MS = 450;
export const PARTICLE_STATE_TRANSITION_SECONDS =
  PARTICLE_STATE_TRANSITION_MS / 1000;

export interface ParticleStateWeights {
  idle: number;
  listening: number;
  thinking: number;
}

export interface StateTransition {
  targetState: ParticleState;
  fromWeights: ParticleStateWeights;
  weights: ParticleStateWeights;
  elapsedSeconds: number;
}

export const PARTICLE_STATE_TARGET_WEIGHTS: Readonly<
  Record<ParticleState, Readonly<ParticleStateWeights>>
> = {
  idle: { idle: 1, listening: 0, thinking: 0 },
  listening: { idle: 0, listening: 1, thinking: 0 },
  thinking: { idle: 0, listening: 0, thinking: 1 },
};

// Treat accumulation noise within this threshold of the fixed duration as
// completed so repeated small deltas still snap exactly onto the target.
const SETTLE_EPSILON = 1e-9;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function cloneParticleStateWeights(
  weights: ParticleStateWeights,
): ParticleStateWeights {
  return {
    idle: weights.idle,
    listening: weights.listening,
    thinking: weights.thinking,
  };
}

function assignTargetWeights(
  weights: ParticleStateWeights,
  state: ParticleState,
): void {
  const target = PARTICLE_STATE_TARGET_WEIGHTS[state];
  weights.idle = target.idle;
  weights.listening = target.listening;
  weights.thinking = target.thinking;
}

export function createStateTransition(
  initialState: ParticleState = "idle",
): StateTransition {
  const weights = cloneParticleStateWeights(
    PARTICLE_STATE_TARGET_WEIGHTS[initialState],
  );
  return {
    targetState: initialState,
    fromWeights: cloneParticleStateWeights(weights),
    weights,
    elapsedSeconds: PARTICLE_STATE_TRANSITION_SECONDS,
  };
}

export function retargetStateTransition(
  transition: StateTransition,
  nextState: ParticleState,
): boolean {
  if (nextState === transition.targetState) {
    return false;
  }
  transition.fromWeights = cloneParticleStateWeights(transition.weights);
  transition.targetState = nextState;
  transition.elapsedSeconds = 0;
  return true;
}

export function advanceStateTransition(
  transition: StateTransition,
  deltaSeconds: number,
): ParticleStateWeights {
  if (deltaSeconds <= 0 || isStateTransitionSettled(transition)) {
    return transition.weights;
  }

  transition.elapsedSeconds += deltaSeconds;
  const progress = Math.min(
    1,
    transition.elapsedSeconds / PARTICLE_STATE_TRANSITION_SECONDS,
  );
  const weights = transition.weights;
  if (progress >= 1 - SETTLE_EPSILON) {
    assignTargetWeights(weights, transition.targetState);
    transition.elapsedSeconds = PARTICLE_STATE_TRANSITION_SECONDS;
    return weights;
  }

  const eased = easeStateTransition(progress);
  const from = transition.fromWeights;
  const target = PARTICLE_STATE_TARGET_WEIGHTS[transition.targetState];
  weights.idle = from.idle + (target.idle - from.idle) * eased;
  weights.listening = from.listening + (target.listening - from.listening) * eased;
  weights.thinking = from.thinking + (target.thinking - from.thinking) * eased;
  return weights;
}

export function snapStateTransition(
  transition: StateTransition,
  state: ParticleState,
): ParticleStateWeights {
  transition.targetState = state;
  assignTargetWeights(transition.fromWeights, state);
  assignTargetWeights(transition.weights, state);
  transition.elapsedSeconds = PARTICLE_STATE_TRANSITION_SECONDS;
  return transition.weights;
}

export function isStateTransitionSettled(
  transition: StateTransition,
): boolean {
  return transition.elapsedSeconds >= PARTICLE_STATE_TRANSITION_SECONDS;
}

export function easeStateTransition(progress: number): number {
  const t = clamp01(progress);
  return t * t * (3 - 2 * t);
}

// Fills out[i*3..i*3+2] with the weighted blend of the idle, listening pulse,
// and thinking wave base colors, scaled by brightness[i] and clamped to [0, 1].
// No per-frame allocations.
export function writeParticleTransitionColors(
  weights: ParticleStateWeights,
  listeningTimeSeconds: number,
  thinkingTimeSeconds: number,
  thinkingParams: ThinkingMotionParams,
  stateColors: Record<ParticleState, ParticleRgb>,
  brightness: Float32Array,
  out: Float32Array,
): Float32Array {
  const count = brightness.length;
  const requiredLength = count * 3;
  if (out.length < requiredLength) {
    throw new RangeError(
      `writeParticleTransitionColors requires out length >= ${requiredLength}, got ${out.length}`,
    );
  }
  if (thinkingParams.phase.length < count) {
    throw new RangeError(
      `writeParticleTransitionColors requires thinking phase length >= ${count}, got ${thinkingParams.phase.length}`,
    );
  }

  const idle = stateColors.idle;
  const listening = stateColors.listening;
  const thinking = stateColors.thinking;
  const idleWeight = weights.idle;
  const listeningWeight = weights.listening;
  const thinkingWeight = weights.thinking;

  const pulse = listeningPulseWeight(listeningTimeSeconds);
  const pulseInverse = 1 - pulse;
  const listeningBaseR = listening.r * pulseInverse + idle.r * pulse;
  const listeningBaseG = listening.g * pulseInverse + idle.g * pulse;
  const listeningBaseB = listening.b * pulseInverse + idle.b * pulse;

  for (let i = 0; i < count; i += 1) {
    const sine = thinkingWaveSine(thinkingParams, i, thinkingTimeSeconds);
    const mix = clamp01(0.5 + 0.5 * sine);
    const waveR = thinking.r + (listening.r - thinking.r) * mix;
    const waveG = thinking.g + (listening.g - thinking.g) * mix;
    const waveB = thinking.b + (listening.b - thinking.b) * mix;

    const baseR =
      idle.r * idleWeight +
      listeningBaseR * listeningWeight +
      waveR * thinkingWeight;
    const baseG =
      idle.g * idleWeight +
      listeningBaseG * listeningWeight +
      waveG * thinkingWeight;
    const baseB =
      idle.b * idleWeight +
      listeningBaseB * listeningWeight +
      waveB * thinkingWeight;

    const factor = brightness[i] ?? 0;
    const offset = i * 3;
    out[offset] = clamp01(baseR * factor);
    out[offset + 1] = clamp01(baseG * factor);
    out[offset + 2] = clamp01(baseB * factor);
  }

  return out;
}
