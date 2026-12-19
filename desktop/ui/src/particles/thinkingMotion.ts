import type { ParticleRgb } from "./listeningMotion";

export interface ThinkingMotionParams {
  phase: Float32Array;
}

export interface ThinkingColorTokens {
  listening: ParticleRgb;
  thinking: ParticleRgb;
}

export const THINKING_RIPPLE_PERIOD_SECONDS = 3;
export const THINKING_RIPPLE_AMPLITUDE = 0.04;
export const THINKING_RIPPLE_WAVENUMBER = 3;
export const THINKING_EASE_TIME_CONSTANT_SECONDS = 0.15;
export const THINKING_MAX_RADIUS_FACTOR = 1.04;

const TWO_PI = Math.PI * 2;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

export function createThinkingMotionParams(
  homePositions: Float32Array,
): ThinkingMotionParams {
  const count = Math.floor(homePositions.length / 3);
  const phase = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const base = i * 3;
    const hx = homePositions[base]!;
    const hy = homePositions[base + 1]!;
    const hz = homePositions[base + 2]!;
    const length = Math.sqrt(hx * hx + hy * hy + hz * hz);

    // Concentric rings around the z axis: every particle's phase comes from
    // its polar angle, so equal z shares the same ripple position.
    let nz: number;
    if (length > 1e-12) {
      nz = hz / length;
    } else {
      nz = 1;
    }
    const theta = Math.acos(Math.min(1, Math.max(-1, nz)));
    phase[i] = THINKING_RIPPLE_WAVENUMBER * theta;
  }

  return { phase };
}

export function thinkingWaveSine(
  params: ThinkingMotionParams,
  index: number,
  timeSeconds: number,
): number {
  const value: number | undefined = params.phase[index];
  if (value === undefined) {
    throw new RangeError(
      `thinkingWaveSine requires a valid particle index, got ${index} for ${params.phase.length} particles`,
    );
  }
  return Math.sin(
    value - TWO_PI * (timeSeconds / THINKING_RIPPLE_PERIOD_SECONDS),
  );
}

export function applyThinkingRipple(
  homePositions: Float32Array,
  params: ThinkingMotionParams,
  timeSeconds: number,
  weight: number,
  out: Float32Array,
): Float32Array {
  if (out.length < homePositions.length) {
    throw new RangeError(
      `applyThinkingRipple requires out length >= ${homePositions.length}, got ${out.length}`,
    );
  }

  const w = clamp01(weight);
  if (w <= 0) {
    return out;
  }

  const count = Math.floor(homePositions.length / 3);
  for (let i = 0; i < count; i += 1) {
    const base = i * 3;
    const hx = homePositions[base]!;
    const hy = homePositions[base + 1]!;
    const hz = homePositions[base + 2]!;
    const length = Math.sqrt(hx * hx + hy * hy + hz * hz);
    if (length <= 1e-12) {
      continue;
    }

    const nx = hx / length;
    const ny = hy / length;
    const nz = hz / length;
    const displacement =
      length *
      THINKING_RIPPLE_AMPLITUDE *
      w *
      thinkingWaveSine(params, i, timeSeconds);

    out[base] += nx * displacement;
    out[base + 1] += ny * displacement;
    out[base + 2] += nz * displacement;
  }

  return out;
}

export function applyThinkingColorWave(
  params: ThinkingMotionParams,
  timeSeconds: number,
  weight: number,
  stateColors: ThinkingColorTokens,
  brightness: Float32Array,
  out: Float32Array,
): Float32Array {
  const requiredLength = brightness.length * 3;
  if (out.length < requiredLength) {
    throw new RangeError(
      `applyThinkingColorWave requires out length >= ${requiredLength}, got ${out.length}`,
    );
  }
  if (brightness.length < params.phase.length) {
    throw new RangeError(
      `applyThinkingColorWave requires brightness length >= ${params.phase.length}, got ${brightness.length}`,
    );
  }

  const w = clamp01(weight);
  if (w <= 0) {
    return out;
  }

  const listening = stateColors.listening;
  const thinking = stateColors.thinking;
  const inverse = 1 - w;
  const count = params.phase.length;

  for (let i = 0; i < count; i += 1) {
    const sine = thinkingWaveSine(params, i, timeSeconds);
    const mix = clamp01(0.5 + 0.5 * sine);
    const factor = brightness[i] ?? 0;
    const waveR = clamp01(lerp(thinking.r, listening.r, mix) * factor);
    const waveG = clamp01(lerp(thinking.g, listening.g, mix) * factor);
    const waveB = clamp01(lerp(thinking.b, listening.b, mix) * factor);
    const base = i * 3;

    out[base] = clamp01(out[base]! * inverse + waveR * w);
    out[base + 1] = clamp01(out[base + 1]! * inverse + waveG * w);
    out[base + 2] = clamp01(out[base + 2]! * inverse + waveB * w);
  }

  return out;
}

export function approachThinkingWeight(
  current: number,
  target: number,
  deltaSeconds: number,
  timeConstantSeconds: number = THINKING_EASE_TIME_CONSTANT_SECONDS,
): number {
  const clampedCurrent = clamp01(current);
  const clampedTarget = clamp01(target);
  if (deltaSeconds <= 0) {
    return clampedCurrent;
  }
  if (timeConstantSeconds <= 0) {
    return clampedTarget;
  }
  const alpha = 1 - Math.exp(-deltaSeconds / timeConstantSeconds);
  return clampedCurrent + (clampedTarget - clampedCurrent) * alpha;
}
