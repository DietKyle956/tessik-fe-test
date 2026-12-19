export interface IdleMotionParams {
  radialSpread: Float32Array;
  radialPhase: Float32Array;
  radialFreq: Float32Array;
  tangentPhaseU: Float32Array;
  tangentPhaseV: Float32Array;
  tangentFreqU: Float32Array;
  tangentFreqV: Float32Array;
  tangentAmpU: Float32Array;
  tangentAmpV: Float32Array;
  uX: Float32Array;
  uY: Float32Array;
  uZ: Float32Array;
  vX: Float32Array;
  vY: Float32Array;
  vZ: Float32Array;
}

export const IDLE_LOOSENESS_MIN = 0.15;
export const IDLE_LOOSENESS_MAX = 0.25;
export const IDLE_RADIAL_WOBBLE = 0.02;
export const IDLE_TANGENT_AMPLITUDE_MIN = 0.05;
export const IDLE_TANGENT_AMPLITUDE_MAX = 0.1;
export const IDLE_EASE_TIME_CONSTANT_SECONDS = 0.15;
export const IDLE_MAX_RADIUS_FACTOR = 1.3;

const TWO_PI = Math.PI * 2;
const RADIAL_FREQ_MIN = 0.25;
const RADIAL_FREQ_MAX = 0.6;
const TANGENT_FREQ_MIN = 0.18;
const TANGENT_FREQ_MAX = 0.55;

// Deterministic integer hash: remaps one (particle index, stream id) pair to
// a uniform value in [0, 1) without touching Math.random.
function hashUnit(index: number, stream: number): number {
  let h =
    Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(stream + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function lerp(min: number, max: number, t: number): number {
  return min + (max - min) * t;
}

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

export function createIdleMotionParams(
  homePositions: Float32Array,
): IdleMotionParams {
  const count = Math.floor(homePositions.length / 3);
  const params: IdleMotionParams = {
    radialSpread: new Float32Array(count),
    radialPhase: new Float32Array(count),
    radialFreq: new Float32Array(count),
    tangentPhaseU: new Float32Array(count),
    tangentPhaseV: new Float32Array(count),
    tangentFreqU: new Float32Array(count),
    tangentFreqV: new Float32Array(count),
    tangentAmpU: new Float32Array(count),
    tangentAmpV: new Float32Array(count),
    uX: new Float32Array(count),
    uY: new Float32Array(count),
    uZ: new Float32Array(count),
    vX: new Float32Array(count),
    vY: new Float32Array(count),
    vZ: new Float32Array(count),
  };

  for (let i = 0; i < count; i++) {
    const base = i * 3;
    const hx = homePositions[base]!;
    const hy = homePositions[base + 1]!;
    const hz = homePositions[base + 2]!;
    const length = Math.sqrt(hx * hx + hy * hy + hz * hz);

    let nx: number;
    let ny: number;
    let nz: number;
    if (length > 1e-12) {
      nx = hx / length;
      ny = hy / length;
      nz = hz / length;
    } else {
      nx = 0;
      ny = 0;
      nz = 1;
    }

    // Pick a reference axis that is never parallel to the home direction.
    let rx = 0;
    let ry = 0;
    let rz = 1;
    if (Math.abs(nz) >= 0.9) {
      rx = 0;
      ry = 1;
      rz = 0;
    }

    // u = normalize(n x ref), v = n x u; (u, v, n) is orthonormal.
    let ux = ny * rz - nz * ry;
    let uy = nz * rx - nx * rz;
    let uz = nx * ry - ny * rx;
    const uLength = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (uLength > 0) {
      ux /= uLength;
      uy /= uLength;
      uz /= uLength;
    } else {
      ux = 1;
      uy = 0;
      uz = 0;
    }

    const vx = ny * uz - nz * uy;
    const vy = nz * ux - nx * uz;
    const vz = nx * uy - ny * ux;

    // Reserve stream ids 0..PARAM_STREAMS-1 for the scalar fields.
    params.radialSpread[i] = lerp(
      IDLE_LOOSENESS_MIN,
      IDLE_LOOSENESS_MAX,
      hashUnit(i, 0),
    );
    params.radialPhase[i] = TWO_PI * hashUnit(i, 1);
    params.radialFreq[i] = lerp(
      RADIAL_FREQ_MIN,
      RADIAL_FREQ_MAX,
      hashUnit(i, 2),
    );
    params.tangentPhaseU[i] = TWO_PI * hashUnit(i, 3);
    params.tangentPhaseV[i] = TWO_PI * hashUnit(i, 4);
    params.tangentFreqU[i] = lerp(
      TANGENT_FREQ_MIN,
      TANGENT_FREQ_MAX,
      hashUnit(i, 5),
    );
    params.tangentFreqV[i] = lerp(
      TANGENT_FREQ_MIN,
      TANGENT_FREQ_MAX,
      hashUnit(i, 6),
    );
    params.tangentAmpU[i] = lerp(
      IDLE_TANGENT_AMPLITUDE_MIN,
      IDLE_TANGENT_AMPLITUDE_MAX,
      hashUnit(i, 7),
    );
    params.tangentAmpV[i] = lerp(
      IDLE_TANGENT_AMPLITUDE_MIN,
      IDLE_TANGENT_AMPLITUDE_MAX,
      hashUnit(i, 8),
    );

    params.uX[i] = ux;
    params.uY[i] = uy;
    params.uZ[i] = uz;
    params.vX[i] = vx;
    params.vY[i] = vy;
    params.vZ[i] = vz;
  }

  return params;
}

export function writeIdlePositions(
  homePositions: Float32Array,
  params: IdleMotionParams,
  timeSeconds: number,
  looseness: number,
  out: Float32Array,
): Float32Array {
  const l = clamp01(looseness);
  if (l === 0) {
    out.set(homePositions);
    return out;
  }

  const count = Math.floor(homePositions.length / 3);
  for (let i = 0; i < count; i++) {
    const base = i * 3;
    const hx = homePositions[base]!;
    const hy = homePositions[base + 1]!;
    const hz = homePositions[base + 2]!;
    const length = Math.sqrt(hx * hx + hy * hy + hz * hz);

    if (length === 0) {
      out[base] = 0;
      out[base + 1] = 0;
      out[base + 2] = 0;
      continue;
    }

    const nx = hx / length;
    const ny = hy / length;
    const nz = hz / length;

    const radialFactor =
      1 +
      l *
        (params.radialSpread[i]! +
          IDLE_RADIAL_WOBBLE *
            Math.sin(
              params.radialFreq[i]! * timeSeconds + params.radialPhase[i]!,
            ));
    const tangentU =
      l *
      length *
      params.tangentAmpU[i]! *
      Math.sin(
        params.tangentFreqU[i]! * timeSeconds + params.tangentPhaseU[i]!,
      );
    const tangentV =
      l *
      length *
      params.tangentAmpV[i]! *
      Math.sin(
        params.tangentFreqV[i]! * timeSeconds + params.tangentPhaseV[i]!,
      );
    const radial = length * radialFactor;

    out[base] =
      nx * radial + params.uX[i]! * tangentU + params.vX[i]! * tangentV;
    out[base + 1] =
      ny * radial + params.uY[i]! * tangentU + params.vY[i]! * tangentV;
    out[base + 2] =
      nz * radial + params.uZ[i]! * tangentU + params.vZ[i]! * tangentV;
  }

  return out;
}

export function approachIdleLooseness(
  current: number,
  target: number,
  deltaSeconds: number,
  timeConstantSeconds: number = IDLE_EASE_TIME_CONSTANT_SECONDS,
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
