import { describe, expect, test } from "bun:test";

import type { ParticleRgb } from "./listeningMotion";
import {
  applyThinkingColorWave,
  applyThinkingRipple,
  approachThinkingWeight,
  createThinkingMotionParams,
  THINKING_EASE_TIME_CONSTANT_SECONDS,
  THINKING_MAX_RADIUS_FACTOR,
  THINKING_RIPPLE_AMPLITUDE,
  THINKING_RIPPLE_PERIOD_SECONDS,
  THINKING_RIPPLE_WAVENUMBER,
  thinkingWaveSine,
  type ThinkingColorTokens,
  type ThinkingMotionParams,
} from "./thinkingMotion";

const TWO_PI = Math.PI * 2;
const COLORS: ThinkingColorTokens = {
  listening: { r: 0.8, g: 0.3, b: 0.1 },
  thinking: { r: 0.5, g: 0.25, b: 0.75 },
};

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

function spherePoint(
  theta: number,
  phi = 0,
): [number, number, number] {
  const sinTheta = Math.sin(theta);
  return [
    sinTheta * Math.cos(phi),
    sinTheta * Math.sin(phi),
    Math.cos(theta),
  ];
}

function positionsFrom(
  points: ReadonlyArray<readonly [number, number, number]>,
): Float32Array {
  const out = new Float32Array(points.length * 3);
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i]!;
    const base = i * 3;
    out[base] = point[0];
    out[base + 1] = point[1];
    out[base + 2] = point[2];
  }
  return out;
}

function lengthAt(positions: Float32Array, index: number): number {
  const base = index * 3;
  const x = positions[base]!;
  const y = positions[base + 1]!;
  const z = positions[base + 2]!;
  return Math.sqrt(x * x + y * y + z * z);
}

function signedRadialDisplacement(
  home: Float32Array,
  out: Float32Array,
  index: number,
): number {
  const base = index * 3;
  const hx = home[base]!;
  const hy = home[base + 1]!;
  const hz = home[base + 2]!;
  const length = Math.sqrt(hx * hx + hy * hy + hz * hz);
  const dx = out[base]! - hx;
  const dy = out[base + 1]! - hy;
  const dz = out[base + 2]! - hz;
  return (dx * hx + dy * hy + dz * hz) / length;
}

function waveSine(phase: number, timeSeconds: number): number {
  return Math.sin(
    phase - (TWO_PI * timeSeconds) / THINKING_RIPPLE_PERIOD_SECONDS,
  );
}

function expectedThinkingWaveColor(
  timeSeconds: number,
  phase: number,
  factor: number,
): [number, number, number] {
  const mix = clamp01(0.5 + 0.5 * waveSine(phase, timeSeconds));
  return [
    clamp01(lerp(COLORS.thinking.r, COLORS.listening.r, mix) * factor),
    clamp01(lerp(COLORS.thinking.g, COLORS.listening.g, mix) * factor),
    clamp01(lerp(COLORS.thinking.b, COLORS.listening.b, mix) * factor),
  ];
}

function distanceToRgb(
  values: Float32Array,
  base: number,
  rgb: ParticleRgb,
): number {
  const dr = values[base]! - rgb.r;
  const dg = values[base + 1]! - rgb.g;
  const db = values[base + 2]! - rgb.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

const RIPPLE_HOME = positionsFrom([
  [0, 0, 1],
  spherePoint(Math.PI / 6),
  spherePoint(Math.PI / 2),
  spherePoint(Math.PI / 2, Math.PI / 2),
  spherePoint((2 * Math.PI) / 3, 1.1),
  [0, 0, -1],
]);

const COLOR_HOME = positionsFrom([
  [0, 0, 1],
  spherePoint(Math.PI / 12),
  spherePoint(Math.PI / 6),
  spherePoint(Math.PI / 2),
  spherePoint((9 * Math.PI) / 10),
  [0, 0, -1],
]);

const PHASE_LOCK_HOME = positionsFrom([
  spherePoint(Math.PI / 12),
  spherePoint(Math.PI / 6),
  spherePoint(Math.PI / 2),
  spherePoint((5 * Math.PI) / 12),
]);

describe("thinking motion constants", () => {
  test("period gives a 2-4 second cycle (0.25-0.5 Hz)", () => {
    expect(THINKING_RIPPLE_PERIOD_SECONDS).toBeGreaterThanOrEqual(2);
    expect(THINKING_RIPPLE_PERIOD_SECONDS).toBeLessThanOrEqual(4);
    const frequency = 1 / THINKING_RIPPLE_PERIOD_SECONDS;
    expect(frequency).toBeGreaterThanOrEqual(0.25);
    expect(frequency).toBeLessThanOrEqual(0.5);
  });

  test("amplitude, wavenumber, radius factor, and ease constant stay in bounds", () => {
    expect(THINKING_RIPPLE_AMPLITUDE).toBeGreaterThan(0);
    expect(THINKING_RIPPLE_AMPLITUDE).toBeLessThanOrEqual(0.1);
    expect(Number.isInteger(THINKING_RIPPLE_WAVENUMBER)).toBe(true);
    expect(THINKING_RIPPLE_WAVENUMBER).toBeGreaterThan(0);
    expect(THINKING_MAX_RADIUS_FACTOR).toBe(1 + THINKING_RIPPLE_AMPLITUDE);
    expect(THINKING_MAX_RADIUS_FACTOR).toBeCloseTo(1.04, 12);
    expect(THINKING_EASE_TIME_CONSTANT_SECONDS).toBeGreaterThan(0);
    expect(THINKING_EASE_TIME_CONSTANT_SECONDS).toBeLessThanOrEqual(0.3);
  });
});

describe("createThinkingMotionParams", () => {
  test("derives phase from the normalized polar angle", () => {
    const home = positionsFrom([
      [0, 0, 1],
      [Math.sqrt(3) / 2, 0, 0.5],
      [1, 0, 0],
      [0, 0, -1],
      [0, 0, -4],
    ]);
    const { phase } = createThinkingMotionParams(home);
    expect(phase.length).toBe(5);
    expect(phase[0]).toBeCloseTo(0, 5);
    expect(phase[1]).toBeCloseTo(
      THINKING_RIPPLE_WAVENUMBER * (Math.PI / 3),
      5,
    );
    expect(phase[2]).toBeCloseTo(
      THINKING_RIPPLE_WAVENUMBER * (Math.PI / 2),
      5,
    );
    expect(phase[3]).toBeCloseTo(THINKING_RIPPLE_WAVENUMBER * Math.PI, 5);
    expect(phase[4]).toBeCloseTo(THINKING_RIPPLE_WAVENUMBER * Math.PI, 5);
  });

  test("phases are bounded, deterministic, and sized to whole particles", () => {
    const points: Array<[number, number, number]> = [];
    for (let i = 0; i <= 24; i += 1) {
      points.push(spherePoint((i / 24) * Math.PI, i * 0.7));
    }
    const home = positionsFrom(points);
    const first = createThinkingMotionParams(home);
    const second = createThinkingMotionParams(home);

    expect(first.phase.length).toBe(points.length);
    for (let i = 0; i < first.phase.length; i += 1) {
      const value = first.phase[i]!;
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(
        THINKING_RIPPLE_WAVENUMBER * Math.PI + 1e-5,
      );
    }
    expect(Array.from(second.phase)).toEqual(Array.from(first.phase));

    const withTrailing = new Float32Array([0, 0, 1, 1, 0, 0, 9, 9]);
    expect(createThinkingMotionParams(withTrailing).phase.length).toBe(2);
  });

  test("collinear homes share a phase and zero-length homes fall back to the pole", () => {
    const home = positionsFrom([
      [0, 0, 2],
      [0, 0, 0.25],
      [0, 0, 0],
      [0, 0, -3],
      [0, 0, -0.5],
      [1, 0, 0],
      [2, 0, 0],
    ]);
    const { phase } = createThinkingMotionParams(home);

    expect(phase[0]).toBeCloseTo(phase[1]!, 6);
    expect(phase[2]).toBeCloseTo(phase[0]!, 6);
    expect(phase[3]).toBeCloseTo(phase[4]!, 6);
    expect(phase[5]).toBeCloseTo(phase[6]!, 6);
    expect(phase[0]).toBeCloseTo(0, 5);
    expect(phase[3]).toBeCloseTo(THINKING_RIPPLE_WAVENUMBER * Math.PI, 5);
  });
});

describe("thinkingWaveSine", () => {
  test("returns exact values at sample phases and times", () => {
    const params: ThinkingMotionParams = {
      phase: new Float32Array([0, Math.PI / 2]),
    };
    expect(thinkingWaveSine(params, 0, 0)).toBeCloseTo(0, 6);
    expect(thinkingWaveSine(params, 1, 0)).toBeCloseTo(1, 6);

    const quarter = THINKING_RIPPLE_PERIOD_SECONDS / 4;
    expect(thinkingWaveSine(params, 0, quarter)).toBeCloseTo(-1, 6);
    expect(thinkingWaveSine(params, 1, quarter)).toBeCloseTo(0, 6);

    const half = THINKING_RIPPLE_PERIOD_SECONDS / 2;
    expect(thinkingWaveSine(params, 0, half)).toBeCloseTo(0, 6);
    expect(thinkingWaveSine(params, 1, half)).toBeCloseTo(-1, 6);
  });

  test("is periodic over +period and -period", () => {
    const params = createThinkingMotionParams(
      positionsFrom([
        spherePoint(0.4),
        spherePoint(1.7),
        spherePoint(Math.PI),
      ]),
    );
    const period = THINKING_RIPPLE_PERIOD_SECONDS;
    for (const time of [-2.7, -0.3, 0, 0.8, 1.9, 4.4]) {
      for (let i = 0; i < params.phase.length; i += 1) {
        const base = thinkingWaveSine(params, i, time);
        expect(thinkingWaveSine(params, i, time + period)).toBeCloseTo(base, 5);
        expect(thinkingWaveSine(params, i, time - period)).toBeCloseTo(base, 5);
      }
    }
  });

  test("evolves smoothly with small time steps", () => {
    const params = createThinkingMotionParams(
      positionsFrom([spherePoint(1.2)]),
    );
    const dt = 0.001;
    let previous = thinkingWaveSine(params, 0, 0);
    for (let step = 1; step <= 500; step += 1) {
      const current = thinkingWaveSine(params, 0, step * dt);
      expect(Math.abs(current - previous)).toBeLessThan(0.005);
      previous = current;
    }
  });

  test("particles with nearly equal theta have nearly equal wave values", () => {
    const home = positionsFrom([
      spherePoint(1.1, 0),
      spherePoint(1.1, Math.PI / 2),
      spherePoint(1.1 + 1e-4, 2),
      spherePoint(1.1 - 1e-4, 4),
    ]);
    const params = createThinkingMotionParams(home);
    for (const time of [0, 0.4, 1.3, 2.2]) {
      const reference = thinkingWaveSine(params, 0, time);
      for (let i = 1; i < 4; i += 1) {
        expect(
          Math.abs(thinkingWaveSine(params, i, time) - reference),
        ).toBeLessThan(1e-3);
      }
    }
  });

  test("throws RangeError for invalid particle indices", () => {
    const params: ThinkingMotionParams = {
      phase: new Float32Array([0, 1]),
    };
    expect(() => thinkingWaveSine(params, -1, 0)).toThrow(RangeError);
    expect(() => thinkingWaveSine(params, 2, 0)).toThrow(RangeError);
    expect(() => thinkingWaveSine(params, 0.5, 0)).toThrow(RangeError);
  });
});

describe("applyThinkingRipple", () => {
  test("weight 0 leaves out untouched without copying", () => {
    const params = createThinkingMotionParams(RIPPLE_HOME);
    const out = new Float32Array(RIPPLE_HOME.length).fill(0.25);
    const before = Array.from(out);

    const result = applyThinkingRipple(RIPPLE_HOME, params, 0.7, 0, out);
    expect(result).toBe(out);
    expect(Array.from(out)).toEqual(before);

    const negative = applyThinkingRipple(RIPPLE_HOME, params, 0.7, -1, out);
    expect(negative).toBe(out);
    expect(Array.from(out)).toEqual(before);
  });

  test("weight 1 moves each particle radially by the wave amount", () => {
    const params = createThinkingMotionParams(RIPPLE_HOME);
    const time = 0.7;
    const out = new Float32Array(RIPPLE_HOME);
    const result = applyThinkingRipple(RIPPLE_HOME, params, time, 1, out);
    expect(result).toBe(out);

    for (let i = 0; i < params.phase.length; i += 1) {
      const base = i * 3;
      const length = lengthAt(RIPPLE_HOME, i);
      const expectedDisplacement =
        length *
        THINKING_RIPPLE_AMPLITUDE *
        waveSine(params.phase[i]!, time);
      const nx = RIPPLE_HOME[base]! / length;
      const ny = RIPPLE_HOME[base + 1]! / length;
      const nz = RIPPLE_HOME[base + 2]! / length;

      expect(out[base]).toBeCloseTo(
        RIPPLE_HOME[base]! + nx * expectedDisplacement,
        5,
      );
      expect(out[base + 1]).toBeCloseTo(
        RIPPLE_HOME[base + 1]! + ny * expectedDisplacement,
        5,
      );
      expect(out[base + 2]).toBeCloseTo(
        RIPPLE_HOME[base + 2]! + nz * expectedDisplacement,
        5,
      );
    }
  });

  test("radius stays within [R*(1-amp), R*(1+amp)] at every time", () => {
    const params = createThinkingMotionParams(RIPPLE_HOME);
    const scaled = new Float32Array(RIPPLE_HOME.length);
    for (let i = 0; i < scaled.length; i += 1) {
      scaled[i] = RIPPLE_HOME[i]! * 2.5;
    }
    const homes: Array<{ home: Float32Array; radius: number }> = [
      { home: RIPPLE_HOME, radius: 1 },
      { home: scaled, radius: 2.5 },
    ];

    for (const { home, radius } of homes) {
      for (let step = 0; step <= 90; step += 1) {
        const time = (step / 60) * THINKING_RIPPLE_PERIOD_SECONDS;
        const out = new Float32Array(home);
        applyThinkingRipple(home, params, time, 1, out);
        for (let i = 0; i < params.phase.length; i += 1) {
          const currentRadius = lengthAt(out, i);
          expect(currentRadius).toBeGreaterThanOrEqual(
            radius * (1 - THINKING_RIPPLE_AMPLITUDE) - 1e-5,
          );
          expect(currentRadius).toBeLessThanOrEqual(
            radius * (1 + THINKING_RIPPLE_AMPLITUDE) + 1e-5,
          );
        }
      }
    }

    const crest = new Float32Array(RIPPLE_HOME);
    applyThinkingRipple(RIPPLE_HOME, params, 0, 1, crest);
    expect(lengthAt(crest, 1)).toBeCloseTo(
      1 + THINKING_RIPPLE_AMPLITUDE,
      5,
    );

    const trough = new Float32Array(RIPPLE_HOME);
    applyThinkingRipple(
      RIPPLE_HOME,
      params,
      THINKING_RIPPLE_PERIOD_SECONDS / 2,
      1,
      trough,
    );
    expect(lengthAt(trough, 1)).toBeCloseTo(
      1 - THINKING_RIPPLE_AMPLITUDE,
      5,
    );
  });

  test("moves coherently with equal theta and a traveling ring crest", () => {
    const coherentHome = positionsFrom([
      spherePoint(Math.PI / 2, 0),
      spherePoint(Math.PI / 2, Math.PI / 3),
      spherePoint(Math.PI / 2, Math.PI),
    ]);
    const coherentParams = createThinkingMotionParams(coherentHome);
    for (const time of [0, 0.37, 1.4, 2.8]) {
      const out = new Float32Array(coherentHome);
      applyThinkingRipple(coherentHome, coherentParams, time, 1, out);
      const reference = signedRadialDisplacement(coherentHome, out, 0);
      expect(
        Math.abs(signedRadialDisplacement(coherentHome, out, 1) - reference),
      ).toBeLessThan(1e-6);
      expect(
        Math.abs(signedRadialDisplacement(coherentHome, out, 2) - reference),
      ).toBeLessThan(1e-6);
    }

    const ringPoints: Array<[number, number, number]> = [];
    for (let i = 0; i <= 16; i += 1) {
      ringPoints.push(spherePoint((i * Math.PI) / 16));
    }
    const ringHome = positionsFrom(ringPoints);
    const ringParams = createThinkingMotionParams(ringHome);

    const early = new Float32Array(ringHome);
    applyThinkingRipple(ringHome, ringParams, 0, 1, early);
    const later = new Float32Array(ringHome);
    applyThinkingRipple(ringHome, ringParams, 0.6, 1, later);

    // The crest starts near theta = pi/6 (index 3) and travels outward toward
    // larger theta, reaching near index 5 by t = 0.6s.
    expect(signedRadialDisplacement(ringHome, early, 3)).toBeGreaterThan(
      signedRadialDisplacement(ringHome, early, 5),
    );
    expect(signedRadialDisplacement(ringHome, later, 5)).toBeGreaterThan(
      signedRadialDisplacement(ringHome, later, 3),
    );
  });

  test("is deterministic", () => {
    const params = createThinkingMotionParams(RIPPLE_HOME);
    const first = applyThinkingRipple(
      RIPPLE_HOME,
      params,
      1.234,
      0.7,
      new Float32Array(RIPPLE_HOME),
    );
    const second = applyThinkingRipple(
      RIPPLE_HOME,
      params,
      1.234,
      0.7,
      new Float32Array(RIPPLE_HOME),
    );
    expect(Array.from(first)).toEqual(Array.from(second));
  });

  test("rejects short out buffers", () => {
    const params = createThinkingMotionParams(RIPPLE_HOME);
    const short = new Float32Array(RIPPLE_HOME.length - 1);
    expect(() =>
      applyThinkingRipple(RIPPLE_HOME, params, 0.5, 1, short),
    ).toThrow(RangeError);
    expect(() =>
      applyThinkingRipple(RIPPLE_HOME, params, 0.5, 0, short),
    ).toThrow(RangeError);
  });

  test("clamps weight and scales linearly with partial weight", () => {
    const params = createThinkingMotionParams(RIPPLE_HOME);
    const full = applyThinkingRipple(
      RIPPLE_HOME,
      params,
      0.9,
      1,
      new Float32Array(RIPPLE_HOME),
    );
    const over = applyThinkingRipple(
      RIPPLE_HOME,
      params,
      0.9,
      4,
      new Float32Array(RIPPLE_HOME),
    );
    expect(Array.from(over)).toEqual(Array.from(full));

    const half = applyThinkingRipple(
      RIPPLE_HOME,
      params,
      0.9,
      0.5,
      new Float32Array(RIPPLE_HOME),
    );
    for (let i = 0; i < RIPPLE_HOME.length; i += 1) {
      expect(half[i]).toBeCloseTo((RIPPLE_HOME[i]! + full[i]!) / 2, 5);
    }
  });

  test("adds displacement to non-zero base positions and skips zero-length homes", () => {
    const params = createThinkingMotionParams(RIPPLE_HOME);
    const time = 1.4;
    const fromHome = applyThinkingRipple(
      RIPPLE_HOME,
      params,
      time,
      1,
      new Float32Array(RIPPLE_HOME),
    );
    const offsets = new Float32Array(RIPPLE_HOME.length);
    for (let i = 0; i < offsets.length; i += 1) {
      offsets[i] = (i % 7) * 0.1 - 0.25;
    }
    const base = new Float32Array(RIPPLE_HOME.length);
    for (let i = 0; i < base.length; i += 1) {
      base[i] = RIPPLE_HOME[i]! + offsets[i]!;
    }
    const fromBase = applyThinkingRipple(RIPPLE_HOME, params, time, 1, base);
    for (let i = 0; i < base.length; i += 1) {
      expect(fromBase[i]).toBeCloseTo(fromHome[i]! + offsets[i]!, 5);
    }

    const withZero = positionsFrom([
      [0, 0, 0],
      [0, 0, 1],
    ]);
    const zeroParams = createThinkingMotionParams(withZero);
    const out = new Float32Array([1.5, -2.5, 3.5, 0, 0, 1]);
    applyThinkingRipple(withZero, zeroParams, 0.4, 1, out);
    expect(out[0]).toBe(1.5);
    expect(out[1]).toBe(-2.5);
    expect(out[2]).toBe(3.5);
  });
});

describe("applyThinkingColorWave", () => {
  test("weight 0 leaves out untouched without copying", () => {
    const params = createThinkingMotionParams(COLOR_HOME);
    const brightness = Float32Array.from([1, 0.8, 0.5, 0.3, 0.2, 0.9]);
    const out = new Float32Array(brightness.length * 3).fill(0.5);
    const before = Array.from(out);

    const result = applyThinkingColorWave(
      params,
      1.3,
      0,
      COLORS,
      brightness,
      out,
    );
    expect(result).toBe(out);
    expect(Array.from(out)).toEqual(before);

    const negative = applyThinkingColorWave(
      params,
      1.3,
      -2,
      COLORS,
      brightness,
      out,
    );
    expect(negative).toBe(out);
    expect(Array.from(out)).toEqual(before);
  });

  test("weight 1 writes the listening/thinking lerp times brightness", () => {
    const params = createThinkingMotionParams(COLOR_HOME);
    const brightness = Float32Array.from([1, 0.75, 0.5, 1, 0.25, 0.9]);
    const time = 0.65;
    const out = new Float32Array(brightness.length * 3).fill(0.9);
    applyThinkingColorWave(params, time, 1, COLORS, brightness, out);

    for (let i = 0; i < params.phase.length; i += 1) {
      const expected = expectedThinkingWaveColor(
        time,
        params.phase[i]!,
        brightness[i]!,
      );
      const base = i * 3;
      expect(out[base]).toBeCloseTo(expected[0], 5);
      expect(out[base + 1]).toBeCloseTo(expected[1], 5);
      expect(out[base + 2]).toBeCloseTo(expected[2], 5);
    }
  });

  test("color is phase-locked to the ripple wave", () => {
    const params = createThinkingMotionParams(PHASE_LOCK_HOME);
    const brightness = new Float32Array(
      PHASE_LOCK_HOME.length / 3,
    ).fill(1);

    for (const time of [0, 0.25, 0.75, 1.1]) {
      const ripple = new Float32Array(PHASE_LOCK_HOME);
      applyThinkingRipple(PHASE_LOCK_HOME, params, time, 1, ripple);
      const colors = new Float32Array(brightness.length * 3);
      applyThinkingColorWave(params, time, 1, COLORS, brightness, colors);

      for (let i = 0; i < params.phase.length; i += 1) {
        const sine = thinkingWaveSine(params, i, time);
        if (Math.abs(sine) <= 0.05) {
          continue;
        }
        const radial = signedRadialDisplacement(PHASE_LOCK_HOME, ripple, i);
        expect(Math.sign(radial)).toBe(Math.sign(sine));

        const base = i * 3;
        const listeningDistance = distanceToRgb(colors, base, COLORS.listening);
        const thinkingDistance = distanceToRgb(colors, base, COLORS.thinking);
        if (sine > 0) {
          expect(listeningDistance).toBeLessThan(thinkingDistance);
        } else {
          expect(thinkingDistance).toBeLessThan(listeningDistance);
        }
      }
    }

    const crestRipple = new Float32Array(PHASE_LOCK_HOME);
    applyThinkingRipple(PHASE_LOCK_HOME, params, 0, 1, crestRipple);
    expect(
      signedRadialDisplacement(PHASE_LOCK_HOME, crestRipple, 1),
    ).toBeGreaterThan(0);
    expect(
      signedRadialDisplacement(PHASE_LOCK_HOME, crestRipple, 2),
    ).toBeLessThan(0);

    const crestColors = new Float32Array(brightness.length * 3);
    applyThinkingColorWave(params, 0, 1, COLORS, brightness, crestColors);
    expect(crestColors[3]).toBeCloseTo(COLORS.listening.r, 5);
    expect(crestColors[4]).toBeCloseTo(COLORS.listening.g, 5);
    expect(crestColors[5]).toBeCloseTo(COLORS.listening.b, 5);
    expect(crestColors[6]).toBeCloseTo(COLORS.thinking.r, 5);
    expect(crestColors[7]).toBeCloseTo(COLORS.thinking.g, 5);
    expect(crestColors[8]).toBeCloseTo(COLORS.thinking.b, 5);
  });

  test("channels stay within the listening/thinking convex hull over time", () => {
    const params = createThinkingMotionParams(COLOR_HOME);
    const brightness = Float32Array.from([1, 0.9, 0.6, 0.4, 0.2, 0.75]);
    const channels = ["r", "g", "b"] as const;

    for (let step = 0; step <= 60; step += 1) {
      const time = (step / 60) * THINKING_RIPPLE_PERIOD_SECONDS;
      const out = new Float32Array(brightness.length * 3);
      applyThinkingColorWave(params, time, 1, COLORS, brightness, out);

      for (let i = 0; i < params.phase.length; i += 1) {
        const factor = brightness[i]!;
        const base = i * 3;
        for (let channel = 0; channel < 3; channel += 1) {
          const key = channels[channel]!;
          const low =
            Math.min(COLORS.thinking[key], COLORS.listening[key]) * factor;
          const high =
            Math.max(COLORS.thinking[key], COLORS.listening[key]) * factor;
          const value = out[base + channel]!;
          expect(value).toBeGreaterThanOrEqual(low - 1e-5);
          expect(value).toBeLessThanOrEqual(high + 1e-5);
        }
      }
    }
  });

  test("coherent output depends on phase and brightness, not index", () => {
    const home = positionsFrom([
      spherePoint(Math.PI / 2, 0),
      spherePoint(Math.PI / 2, Math.PI / 2),
      spherePoint(Math.PI / 2, Math.PI),
    ]);
    const params = createThinkingMotionParams(home);
    const brightness = Float32Array.from([0.8, 0.8, 0.8]);
    const out = new Float32Array(9);
    applyThinkingColorWave(params, 0.4, 1, COLORS, brightness, out);

    for (let channel = 0; channel < 3; channel += 1) {
      expect(out[channel]!).toBeCloseTo(out[3 + channel]!, 6);
      expect(out[channel]!).toBeCloseTo(out[6 + channel]!, 6);
    }
  });

  test("evolves smoothly and repeats over the period", () => {
    const params = createThinkingMotionParams(COLOR_HOME);
    const brightness = Float32Array.from([1, 0.8, 0.6, 0.5, 0.3, 0.9]);
    const length = brightness.length * 3;
    const previous = new Float32Array(length);
    const current = new Float32Array(length);
    const start = new Float32Array(length);

    applyThinkingColorWave(params, 0, 1, COLORS, brightness, start);
    previous.set(start);

    const dt = 0.005;
    for (let step = 1; step <= 600; step += 1) {
      applyThinkingColorWave(params, step * dt, 1, COLORS, brightness, current);
      for (let k = 0; k < length; k += 1) {
        expect(Math.abs(current[k]! - previous[k]!)).toBeLessThan(0.01);
      }
      previous.set(current);
    }

    const end = new Float32Array(length);
    applyThinkingColorWave(
      params,
      THINKING_RIPPLE_PERIOD_SECONDS,
      1,
      COLORS,
      brightness,
      end,
    );
    for (let k = 0; k < length; k += 1) {
      expect(end[k]!).toBeCloseTo(start[k]!, 4);
    }
  });

  test("is deterministic", () => {
    const params = createThinkingMotionParams(COLOR_HOME);
    const brightness = Float32Array.from([1, 0.8, 0.5, 0.2, 0.9, 0.7]);
    const first = new Float32Array(brightness.length * 3).fill(0.3);
    const second = new Float32Array(brightness.length * 3).fill(0.3);
    applyThinkingColorWave(params, 1.234, 0.8, COLORS, brightness, first);
    applyThinkingColorWave(params, 1.234, 0.8, COLORS, brightness, second);
    expect(Array.from(first)).toEqual(Array.from(second));
  });

  test("rejects short out and brightness buffers", () => {
    const params = createThinkingMotionParams(COLOR_HOME);
    const brightness = Float32Array.from([1, 0.8, 0.5, 0.2, 0.9, 0.7]);
    const shortOut = new Float32Array(brightness.length * 3 - 1);
    expect(() =>
      applyThinkingColorWave(params, 0.3, 1, COLORS, brightness, shortOut),
    ).toThrow(RangeError);

    const shortBrightness = brightness.subarray(0, params.phase.length - 1);
    const out = new Float32Array(brightness.length * 3);
    expect(() =>
      applyThinkingColorWave(params, 0.3, 1, COLORS, shortBrightness, out),
    ).toThrow(RangeError);
  });

  test("clamps weight and blends partial weight from the existing base color", () => {
    const params = createThinkingMotionParams(COLOR_HOME);
    const brightness = Float32Array.from([1, 0.8, 0.6, 0.5, 0.3, 0.9]);
    const full = new Float32Array(brightness.length * 3).fill(0.2);
    applyThinkingColorWave(params, 0.9, 1, COLORS, brightness, full);

    const over = new Float32Array(brightness.length * 3).fill(0.7);
    applyThinkingColorWave(params, 0.9, 3, COLORS, brightness, over);
    expect(Array.from(over)).toEqual(Array.from(full));

    const base = new Float32Array(brightness.length * 3);
    for (let i = 0; i < base.length; i += 1) {
      base[i] = 0.1 + 0.05 * (i % 5);
    }
    const before = Float32Array.from(base);
    const out = Float32Array.from(base);
    applyThinkingColorWave(params, 0.9, 0.4, COLORS, brightness, out);

    for (let i = 0; i < params.phase.length; i += 1) {
      const expectedWave = expectedThinkingWaveColor(
        0.9,
        params.phase[i]!,
        brightness[i]!,
      );
      const baseIndex = i * 3;
      expect(out[baseIndex]).toBeCloseTo(
        clamp01(before[baseIndex]! * 0.6 + expectedWave[0] * 0.4),
        5,
      );
      expect(out[baseIndex + 1]).toBeCloseTo(
        clamp01(before[baseIndex + 1]! * 0.6 + expectedWave[1] * 0.4),
        5,
      );
      expect(out[baseIndex + 2]).toBeCloseTo(
        clamp01(before[baseIndex + 2]! * 0.6 + expectedWave[2] * 0.4),
        5,
      );
    }
  });
});

describe("approachThinkingWeight", () => {
  test("returns the clamped current weight for non-positive deltas", () => {
    expect(approachThinkingWeight(0.3, 0.8, 0)).toBe(0.3);
    expect(approachThinkingWeight(0.3, 0.8, -1)).toBe(0.3);
    expect(approachThinkingWeight(1.5, 0.8, 0)).toBe(1);
    expect(approachThinkingWeight(-0.5, 0.8, 0)).toBe(0);
  });

  test("clamps out-of-range current and target", () => {
    const rising = approachThinkingWeight(-0.5, 1.5, 0.1);
    expect(rising).toBeGreaterThanOrEqual(0);
    expect(rising).toBeLessThanOrEqual(1);

    const falling = approachThinkingWeight(2, -3, 0.1);
    expect(falling).toBeGreaterThanOrEqual(0);
    expect(falling).toBeLessThanOrEqual(1);

    expect(approachThinkingWeight(-0.5, 1.5, 10)).toBeCloseTo(1, 6);
    expect(approachThinkingWeight(2, -3, 10)).toBeCloseTo(0, 6);
  });

  test("monotonically approaches the target without overshooting", () => {
    let value = 0;
    for (let step = 0; step < 100; step += 1) {
      const next = approachThinkingWeight(value, 1, 0.05);
      expect(next).toBeGreaterThan(value);
      expect(next).toBeLessThanOrEqual(1);
      value = next;
    }
    expect(value).toBeGreaterThan(0.99);

    let down = 1;
    for (let step = 0; step < 100; step += 1) {
      const next = approachThinkingWeight(down, 0, 0.05);
      expect(next).toBeLessThan(down);
      expect(next).toBeGreaterThanOrEqual(0);
      down = next;
    }
    expect(down).toBeLessThan(0.01);
  });

  test("uses the default time constant and is delta-time independent", () => {
    expect(
      approachThinkingWeight(0, 1, THINKING_EASE_TIME_CONSTANT_SECONDS),
    ).toBeCloseTo(1 - Math.exp(-1), 6);

    const oneStep = approachThinkingWeight(0, 1, 0.2);
    const twoSteps = approachThinkingWeight(
      approachThinkingWeight(0, 1, 0.1),
      1,
      0.1,
    );
    expect(Math.abs(twoSteps - oneStep)).toBeLessThan(1e-6);

    const sample = (hz: number): number => {
      const steps = hz;
      let sampled = 0;
      for (let step = 0; step < steps; step += 1) {
        sampled = approachThinkingWeight(sampled, 1, 1 / hz);
      }
      return sampled;
    };
    const at30 = sample(30);
    const at60 = sample(60);
    const at120 = sample(120);
    expect(Math.abs(at60 - at30)).toBeLessThan(1e-6);
    expect(Math.abs(at120 - at30)).toBeLessThan(1e-6);
    expect(Math.abs(at120 - at60)).toBeLessThan(1e-6);
  });

  test("snaps to the clamped target when timeConstantSeconds <= 0", () => {
    expect(approachThinkingWeight(0.2, 0.9, 0.1, 0)).toBe(0.9);
    expect(approachThinkingWeight(0.2, 0.9, 0.1, -0.5)).toBe(0.9);
    expect(approachThinkingWeight(0.2, 1.7, 0.1, 0)).toBe(1);
    expect(approachThinkingWeight(0.2, -0.4, 0.1, 0)).toBe(0);
  });
});

describe("full motion delta-time consistency", () => {
  test("ripple and color outputs agree across 30/60/120 Hz sampling", () => {
    const params = createThinkingMotionParams(COLOR_HOME);
    const brightness = Float32Array.from([1, 0.8, 0.6, 0.5, 0.3, 0.9]);
    const targetSeconds = [0.5, 1.5, 2];

    const sampleAtGrid = (
      hz: number,
    ): Array<{ ripple: Float32Array; color: Float32Array }> => {
      const dt = 1 / hz;
      let time = 0;
      const samples: Array<{ ripple: Float32Array; color: Float32Array }> = [];
      for (const target of targetSeconds) {
        while (time + 1e-9 < target) {
          time += dt;
        }
        const ripple = new Float32Array(COLOR_HOME);
        applyThinkingRipple(COLOR_HOME, params, time, 1, ripple);
        const color = new Float32Array(brightness.length * 3);
        applyThinkingColorWave(params, time, 1, COLORS, brightness, color);
        samples.push({ ripple, color });
      }
      return samples;
    };

    const reference = sampleAtGrid(120);
    for (const hz of [30, 60]) {
      const samples = sampleAtGrid(hz);
      for (let sample = 0; sample < samples.length; sample += 1) {
        const referenceSample = reference[sample]!;
        const current = samples[sample]!;
        for (let i = 0; i < referenceSample.ripple.length; i += 1) {
          expect(current.ripple[i]!).toBeCloseTo(
            referenceSample.ripple[i]!,
            5,
          );
        }
        for (let i = 0; i < referenceSample.color.length; i += 1) {
          expect(current.color[i]!).toBeCloseTo(referenceSample.color[i]!, 5);
        }
      }
    }
  });
});
