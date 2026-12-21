import { describe, expect, test } from "bun:test";

import {
  applyDenseVolumePositions,
  createDenseVolumeParams,
  DENSE_VOLUME_OUTER_RADIUS_FACTOR,
} from "./denseVolume";
import {
  createFibonacciSpherePositions,
  SPHERE_RADIUS,
} from "./geometry";
import {
  createIdleMotionParams,
  IDLE_MAX_RADIUS_FACTOR,
  writeIdlePositions,
} from "./idleMotion";
import {
  applyThinkingRipple,
  createThinkingMotionParams,
  THINKING_MAX_RADIUS_FACTOR,
} from "./thinkingMotion";

const COUNT = 1024;
const home = createFibonacciSpherePositions(COUNT, SPHERE_RADIUS);

interface RadiusStats {
  min: number;
  max: number;
  span: number;
  mean: number;
  std: number;
}

function radiiOf(positions: Float32Array): Float64Array {
  const count = Math.floor(positions.length / 3);
  const radii = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    const base = i * 3;
    const x = positions[base]!;
    const y = positions[base + 1]!;
    const z = positions[base + 2]!;
    radii[i] = Math.sqrt(x * x + y * y + z * z);
  }
  return radii;
}

function statsOf(values: Float64Array): RadiusStats {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i]!;
    min = Math.min(min, value);
    max = Math.max(max, value);
    sum += value;
  }
  const mean = sum / values.length;
  let squared = 0;
  for (let i = 0; i < values.length; i += 1) {
    const diff = values[i]! - mean;
    squared += diff * diff;
  }
  const std = Math.sqrt(squared / values.length);
  return { min, max, span: max - min, mean, std };
}

function lengthAt(positions: Float32Array, index: number): number {
  const base = index * 3;
  const x = positions[base]!;
  const y = positions[base + 1]!;
  const z = positions[base + 2]!;
  return Math.sqrt(x * x + y * y + z * z);
}

function densePositions(homePositions: Float32Array): Float32Array {
  const out = new Float32Array(homePositions.length);
  out.set(homePositions);
  return applyDenseVolumePositions(
    homePositions,
    createDenseVolumeParams(homePositions),
    1,
    out,
  );
}

describe("createDenseVolumeParams", () => {
  test("exports a unit outer radius factor", () => {
    expect(DENSE_VOLUME_OUTER_RADIUS_FACTOR).toBe(1);
  });

  test("is deterministic for identical home positions", () => {
    const fullHome = createFibonacciSpherePositions(4096, SPHERE_RADIUS);
    const first = createDenseVolumeParams(fullHome);
    const second = createDenseVolumeParams(fullHome);

    expect(first.radiusScale.length).toBe(4096);
    expect(Array.from(second.radiusScale)).toEqual(
      Array.from(first.radiusScale),
    );
  });

  test("samples radius uniformly by volume over the home sphere", () => {
    const fullHome = createFibonacciSpherePositions(4096, SPHERE_RADIUS);
    const scale = createDenseVolumeParams(fullHome).radiusScale;
    const stats = statsOf(Float64Array.from(scale));

    for (let i = 0; i < scale.length; i += 1) {
      expect(scale[i]!).toBeGreaterThanOrEqual(0);
      expect(scale[i]!).toBeLessThanOrEqual(1);
    }
    expect(stats.min).toBeLessThan(0.2);
    expect(stats.max).toBeGreaterThan(0.95);
    expect(stats.mean).toBeGreaterThanOrEqual(0.7);
    expect(stats.mean).toBeLessThanOrEqual(0.8);
    expect(stats.std).toBeGreaterThanOrEqual(0.15);
    expect(stats.std).toBeLessThanOrEqual(0.23);
  });
});

describe("applyDenseVolumePositions", () => {
  test("weight zero and negative leave out untouched and return out", () => {
    const denseParams = createDenseVolumeParams(home);
    const sentinel = new Float32Array(home.length);
    for (let i = 0; i < sentinel.length; i += 1) {
      sentinel[i] = 123.5 + i;
    }
    const snapshot = new Float32Array(sentinel);

    const zeroOut = new Float32Array(sentinel);
    const zeroResult = applyDenseVolumePositions(
      home,
      denseParams,
      0,
      zeroOut,
    );
    expect(zeroResult).toBe(zeroOut);
    expect(Array.from(zeroOut)).toEqual(Array.from(snapshot));

    const negativeOut = new Float32Array(sentinel);
    const negativeResult = applyDenseVolumePositions(
      home,
      denseParams,
      -0.75,
      negativeOut,
    );
    expect(negativeResult).toBe(negativeOut);
    expect(Array.from(negativeOut)).toEqual(Array.from(snapshot));
  });

  test("weight one sets radius to home length times radius scale with direction unchanged", () => {
    const denseParams = createDenseVolumeParams(home);
    const out = new Float32Array(home);
    const result = applyDenseVolumePositions(home, denseParams, 1, out);
    expect(result).toBe(out);

    for (let i = 0; i < COUNT; i += 1) {
      const base = i * 3;
      const homeLength = lengthAt(home, i);
      const expectedRadius = homeLength * denseParams.radiusScale[i]!;
      expect(lengthAt(out, i)).toBeCloseTo(expectedRadius, 5);

      for (let axis = 0; axis < 3; axis += 1) {
        expect(out[base + axis]! / expectedRadius).toBeCloseTo(
          home[base + axis]! / homeLength,
          5,
        );
      }
    }
  });

  test("weight 0.5 produces the midpoint between base and full displacement", () => {
    const denseParams = createDenseVolumeParams(home);
    const base = new Float32Array(home);
    const full = new Float32Array(home);
    const half = new Float32Array(home);
    applyDenseVolumePositions(home, denseParams, 1, full);
    applyDenseVolumePositions(home, denseParams, 0.5, half);

    for (let i = 0; i < base.length; i += 1) {
      const midpoint =
        base[i]! + (full[i]! - base[i]!) * 0.5;
      expect(Math.abs(half[i]! - midpoint)).toBeLessThan(1e-5);
    }
  });

  test("weight above one clamps to the full effect", () => {
    const denseParams = createDenseVolumeParams(home);
    const full = new Float32Array(home);
    const aboveOne = new Float32Array(home);
    applyDenseVolumePositions(home, denseParams, 1, full);
    applyDenseVolumePositions(home, denseParams, 5, aboveOne);

    expect(Array.from(aboveOne)).toEqual(Array.from(full));
  });

  test("repeated calls are deterministic", () => {
    const denseParams = createDenseVolumeParams(home);
    const first = new Float32Array(home);
    const second = new Float32Array(home);
    applyDenseVolumePositions(home, denseParams, 0.6, first);
    applyDenseVolumePositions(home, denseParams, 0.6, second);

    expect(Array.from(first)).toEqual(Array.from(second));
  });

  test("leaves zero-length home entries untouched", () => {
    const mixedHome = new Float32Array([0, 0, 0, 1.5, 0, 0, 0, 0, 0]);
    const denseParams = createDenseVolumeParams(mixedHome);
    const out = new Float32Array([7, 8, 9, 0.5, 0.25, -0.25, 11, 12, 13]);
    applyDenseVolumePositions(mixedHome, denseParams, 1, out);

    expect(Array.from(out.slice(0, 3))).toEqual([7, 8, 9]);
    expect(Array.from(out.slice(6, 9))).toEqual([11, 12, 13]);
    expect(out[3]).not.toBe(0.5);
  });

  test("throws RangeError for short out even at weight zero", () => {
    const denseParams = createDenseVolumeParams(home);
    const shortOut = new Float32Array(home.length - 1);
    expect(() =>
      applyDenseVolumePositions(home, denseParams, 0, shortOut),
    ).toThrow(RangeError);
    expect(() =>
      applyDenseVolumePositions(home, denseParams, 1, shortOut),
    ).toThrow(RangeError);
  });

  test("throws RangeError for a short radiusScale array", () => {
    const denseParams = createDenseVolumeParams(home);
    const shortParams = {
      radiusScale: denseParams.radiusScale.slice(0, COUNT - 1),
    };
    const out = new Float32Array(home.length);
    expect(() =>
      applyDenseVolumePositions(home, shortParams, 1, out),
    ).toThrow(RangeError);
    expect(() =>
      applyDenseVolumePositions(home, shortParams, 0, out),
    ).toThrow(RangeError);
  });
});

describe("dense volume with thinking ripple", () => {
  test("keeps a volumetric radial span and bounded outer radius across a ripple period", () => {
    const denseParams = createDenseVolumeParams(home);
    const thinkingParams = createThinkingMotionParams(home);
    const denseBase = new Float32Array(home.length);
    denseBase.set(home);
    applyDenseVolumePositions(home, denseParams, 1, denseBase);

    const maxAllowed =
      THINKING_MAX_RADIUS_FACTOR * SPHERE_RADIUS + 1e-4;
    for (const time of [0, 0.375, 0.75, 1.5, 2.25, 3]) {
      const out = new Float32Array(denseBase);
      applyThinkingRipple(denseBase, thinkingParams, time, 1, out);
      const stats = statsOf(radiiOf(out));

      expect(stats.span).toBeGreaterThan(0.75 * SPHERE_RADIUS);
      expect(stats.max).toBeLessThanOrEqual(maxAllowed);
    }
  });

  test("same-ray particles share relative radial displacement across depth", () => {
    const rayHome = new Float32Array([1, 0, 0, 3, 0, 0]);
    const denseParams = createDenseVolumeParams(rayHome);
    const thinkingParams = createThinkingMotionParams(rayHome);
    const denseBase = new Float32Array(rayHome.length);
    denseBase.set(rayHome);
    applyDenseVolumePositions(rayHome, denseParams, 1, denseBase);

    const denseLength0 = lengthAt(denseBase, 0);
    const denseLength1 = lengthAt(denseBase, 1);
    expect(denseLength0).not.toBeCloseTo(denseLength1, 5);

    for (const time of [0, 0.5, 1.1]) {
      const out = new Float32Array(denseBase);
      applyThinkingRipple(denseBase, thinkingParams, time, 1, out);
      const relative0 =
        (lengthAt(out, 0) - denseLength0) / denseLength0;
      const relative1 =
        (lengthAt(out, 1) - denseLength1) / denseLength1;

      expect(Math.abs(relative0 - relative1)).toBeLessThan(1e-5);
      expect(Math.abs(relative0)).toBeGreaterThan(1e-5);
    }
  });
});

describe("idle to dense transition blend", () => {
  test("never flattens into a disc at any blend step", () => {
    const idleParams = createIdleMotionParams(home);
    const denseParams = createDenseVolumeParams(home);
    const maxAllowed = IDLE_MAX_RADIUS_FACTOR * SPHERE_RADIUS + 1e-4;

    for (let k = 0; k <= 20; k += 1) {
      const idleWeight = 1 - k / 20;
      const denseWeight = k / 20;
      const out = new Float32Array(home.length);
      writeIdlePositions(home, idleParams, 0.4, idleWeight, out);
      applyDenseVolumePositions(home, denseParams, denseWeight, out);

      for (let i = 0; i < out.length; i += 1) {
        expect(Number.isFinite(out[i]!)).toBe(true);
      }
      const stats = statsOf(radiiOf(out));
      expect(stats.span).toBeGreaterThanOrEqual(0.08 * SPHERE_RADIUS);
      expect(stats.std).toBeGreaterThanOrEqual(0.02 * SPHERE_RADIUS);
      expect(stats.max).toBeLessThanOrEqual(maxAllowed);
    }
  });
});
