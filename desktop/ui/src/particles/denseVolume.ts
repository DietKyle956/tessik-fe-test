import { hashUnit } from "./particleHash";

export interface DenseVolumeParams {
  radiusScale: Float32Array;
}

export const DENSE_VOLUME_OUTER_RADIUS_FACTOR = 1;

export function createDenseVolumeParams(
  homePositions: Float32Array,
): DenseVolumeParams {
  const count = Math.floor(homePositions.length / 3);
  const radiusScale = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const u = hashUnit(i, 0);
    radiusScale[i] = DENSE_VOLUME_OUTER_RADIUS_FACTOR * Math.cbrt(u);
  }

  return { radiusScale };
}

export function applyDenseVolumePositions(
  homePositions: Float32Array,
  params: DenseVolumeParams,
  weight: number,
  out: Float32Array,
): Float32Array {
  if (out.length < homePositions.length) {
    throw new RangeError(
      `applyDenseVolumePositions requires out length >= ${homePositions.length}, got ${out.length}`,
    );
  }

  const count = Math.floor(homePositions.length / 3);
  if (params.radiusScale.length < count) {
    throw new RangeError(
      `applyDenseVolumePositions requires radiusScale length >= ${count}, got ${params.radiusScale.length}`,
    );
  }

  const w = weight <= 0 ? 0 : weight >= 1 ? 1 : weight;
  if (w <= 0) {
    return out;
  }

  for (let i = 0; i < count; i += 1) {
    const base = i * 3;
    const hx = homePositions[base]!;
    const hy = homePositions[base + 1]!;
    const hz = homePositions[base + 2]!;
    const length = Math.sqrt(hx * hx + hy * hy + hz * hz);
    if (length <= 1e-12) {
      continue;
    }

    const radial = length * (params.radiusScale[i]! - 1) * w;
    out[base] += (hx / length) * radial;
    out[base + 1] += (hy / length) * radial;
    out[base + 2] += (hz / length) * radial;
  }

  return out;
}
