import { describe, expect, test } from "bun:test";

import {
  LISTENING_PULSE_PERIOD_SECONDS,
  listeningPulseWeight,
  targetLoosenessForState,
  writeParticleStateColors,
  type ParticleRgb,
} from "./listeningMotion";
import type { ParticleState } from "./types";

const COLORS: Record<ParticleState, ParticleRgb> = {
  idle: { r: 0.2, g: 0.4, b: 0.6 },
  listening: { r: 0.8, g: 0.3, b: 0.1 },
  thinking: { r: 0.5, g: 0.25, b: 0.75 },
};

function expectRgb(actual: ArrayLike<number>, expected: ParticleRgb): void {
  expect(actual[0]).toBeCloseTo(expected.r, 6);
  expect(actual[1]).toBeCloseTo(expected.g, 6);
  expect(actual[2]).toBeCloseTo(expected.b, 6);
}

describe("listeningPulseWeight", () => {
  test("period is between 4 and 6 seconds", () => {
    expect(LISTENING_PULSE_PERIOD_SECONDS).toBeGreaterThanOrEqual(4);
    expect(LISTENING_PULSE_PERIOD_SECONDS).toBeLessThanOrEqual(6);
  });

  test("endpoints are 0, 1, 0 over one period", () => {
    const period = LISTENING_PULSE_PERIOD_SECONDS;
    expect(listeningPulseWeight(0)).toBeCloseTo(0, 12);
    expect(listeningPulseWeight(period / 2)).toBeCloseTo(1, 12);
    expect(listeningPulseWeight(period)).toBeCloseTo(0, 12);
  });

  test("is periodic including negative time", () => {
    const period = LISTENING_PULSE_PERIOD_SECONDS;
    for (const time of [0.1, 0.75, 1.9, 3.3, 4.99]) {
      const expected = listeningPulseWeight(time);
      expect(listeningPulseWeight(time + period)).toBeCloseTo(expected, 10);
      expect(listeningPulseWeight(time - period)).toBeCloseTo(expected, 10);
      expect(listeningPulseWeight(time + 3 * period)).toBeCloseTo(expected, 10);
    }
    expect(listeningPulseWeight(-period / 2)).toBeCloseTo(1, 10);
    expect(listeningPulseWeight(-period)).toBeCloseTo(0, 10);
  });

  test("rises monotonically and smoothly over the first quarter cycle", () => {
    const period = LISTENING_PULSE_PERIOD_SECONDS;
    const quarter = period / 4;
    const steps = 200;
    let previous = listeningPulseWeight(0);
    for (let step = 1; step <= steps; step += 1) {
      const current = listeningPulseWeight((step / steps) * quarter);
      expect(current).toBeGreaterThanOrEqual(previous);
      // Smooth: no large jump over a tiny step.
      expect(current - previous).toBeLessThan(0.02);
      previous = current;
    }
  });

  test("stays within [0, 1] and is continuous across the period seam", () => {
    const period = LISTENING_PULSE_PERIOD_SECONDS;
    for (let sample = -2 * period; sample <= 2 * period; sample += 0.01) {
      const value = listeningPulseWeight(sample);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    const epsilon = 1e-6;
    expect(listeningPulseWeight(period - epsilon)).toBeLessThan(0.001);
    expect(listeningPulseWeight(period + epsilon)).toBeLessThan(0.001);
    expect(listeningPulseWeight(-epsilon)).toBeLessThan(0.001);
  });
});

describe("targetLoosenessForState", () => {
  test("idle is loose while listening and thinking target zero idle looseness", () => {
    expect(targetLoosenessForState("idle")).toBe(1);
    expect(targetLoosenessForState("listening")).toBe(0);
    expect(targetLoosenessForState("thinking")).toBe(0);
    expect(targetLoosenessForState("listening")).toBe(
      targetLoosenessForState("thinking"),
    );
  });
});

describe("writeParticleStateColors", () => {
  test("listening pulses between listening and idle tokens", () => {
    const period = LISTENING_PULSE_PERIOD_SECONDS;
    const brightness = new Float32Array([1]);
    const out = new Float32Array(3);

    writeParticleStateColors("listening", 0, COLORS, brightness, out);
    expectRgb(out, COLORS.listening);

    writeParticleStateColors("listening", period / 2, COLORS, brightness, out);
    expectRgb(out, COLORS.idle);

    writeParticleStateColors("listening", period, COLORS, brightness, out);
    expectRgb(out, COLORS.listening);
  });

  test("idle and thinking outputs are exact", () => {
    const brightness = new Float32Array([1, 0.5]);
    const out = new Float32Array(6);

    writeParticleStateColors("idle", 1.234, COLORS, brightness, out);
    expectRgb(out.subarray(0, 3), COLORS.idle);
    expectRgb(out.subarray(3, 6), {
      r: COLORS.idle.r * 0.5,
      g: COLORS.idle.g * 0.5,
      b: COLORS.idle.b * 0.5,
    });

    writeParticleStateColors("thinking", 1.234, COLORS, brightness, out);
    expectRgb(out.subarray(0, 3), COLORS.thinking);
    expectRgb(out.subarray(3, 6), {
      r: COLORS.thinking.r * 0.5,
      g: COLORS.thinking.g * 0.5,
      b: COLORS.thinking.b * 0.5,
    });
  });

  test("coherence: per-particle ratio is constant across the pulse", () => {
    const period = LISTENING_PULSE_PERIOD_SECONDS;
    const brightness = new Float32Array([1, 0.25, 0.5]);
    const out = new Float32Array(9);

    for (const time of [0, 0.5, 1.25, 2.5, 3.75, 4.5, period]) {
      writeParticleStateColors("listening", time, COLORS, brightness, out);
      const base = out.subarray(0, 3);
      for (let i = 1; i < brightness.length; i += 1) {
        const factor = brightness[i];
        if (factor === undefined) throw new Error("unreachable");
        for (let channel = 0; channel < 3; channel += 1) {
          const value = out[i * 3 + channel];
          const reference = base[channel];
          if (value === undefined || reference === undefined) {
            throw new Error("unreachable");
          }
          if (reference !== 0) {
            expect(value / reference).toBeCloseTo(factor, 6);
          }
        }
      }
    }
  });

  test("clamps to [0, 1], returns out, and is deterministic", () => {
    const period = LISTENING_PULSE_PERIOD_SECONDS;
    const brightness = new Float32Array([0, 1, 2, 10]);
    const out = new Float32Array(12);
    const returned = writeParticleStateColors(
      "listening",
      period * 0.3,
      COLORS,
      brightness,
      out,
    );
    expect(returned).toBe(out);
    for (let i = 0; i < out.length; i += 1) {
      const value = out[i];
      if (value === undefined) throw new Error("unreachable");
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }

    const again = new Float32Array(12);
    writeParticleStateColors("listening", period * 0.3, COLORS, brightness, again);
    expect(Array.from(again)).toEqual(Array.from(out));
  });
});
