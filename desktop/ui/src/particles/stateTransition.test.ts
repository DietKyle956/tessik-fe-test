import { describe, expect, test } from "bun:test";

import {
  listeningPulseWeight,
  writeParticleStateColors,
  type ParticleRgb,
} from "./listeningMotion";
import {
  PARTICLE_STATE_TARGET_WEIGHTS,
  PARTICLE_STATE_TRANSITION_MS,
  PARTICLE_STATE_TRANSITION_SECONDS,
  advanceStateTransition,
  cloneParticleStateWeights,
  createStateTransition,
  easeStateTransition,
  isStateTransitionSettled,
  retargetStateTransition,
  snapStateTransition,
  writeParticleTransitionColors,
  type ParticleStateWeights,
} from "./stateTransition";
import {
  applyThinkingColorWave,
  type ThinkingMotionParams,
} from "./thinkingMotion";
import type { ParticleState } from "./types";

const STATES: readonly ParticleState[] = ["idle", "listening", "thinking"];

const COLORS: Record<ParticleState, ParticleRgb> = {
  idle: { r: 0.2, g: 0.4, b: 0.6 },
  listening: { r: 0.8, g: 0.3, b: 0.1 },
  thinking: { r: 0.5, g: 0.25, b: 0.75 },
};

const BRIGHTNESS = new Float32Array([0.5, 0.8, 0.35, 1]);
const PHASE = new Float32Array([0, 0.7, 1.4, 2.1]);
const THINKING_PARAMS: ThinkingMotionParams = { phase: PHASE };
const CANNED: ParticleStateWeights = { idle: 1, listening: 0, thinking: 0 };

function weightSum(weights: ParticleStateWeights): number {
  return weights.idle + weights.listening + weights.thinking;
}

function expectWeights(actual: ParticleStateWeights, expected: ParticleStateWeights): void {
  expect(actual.idle).toBeCloseTo(expected.idle, 10);
  expect(actual.listening).toBeCloseTo(expected.listening, 10);
  expect(actual.thinking).toBeCloseTo(expected.thinking, 10);
}

describe("state transition constants", () => {
  test("fixed duration is 450ms within the 300-600ms window", () => {
    expect(PARTICLE_STATE_TRANSITION_MS).toBe(450);
    expect(PARTICLE_STATE_TRANSITION_MS).toBeGreaterThanOrEqual(300);
    expect(PARTICLE_STATE_TRANSITION_MS).toBeLessThanOrEqual(600);
    expect(PARTICLE_STATE_TRANSITION_SECONDS).toBe(0.45);
  });

  test("target weight map is exact one-hot per state", () => {
    expect(PARTICLE_STATE_TARGET_WEIGHTS.idle).toEqual({
      idle: 1,
      listening: 0,
      thinking: 0,
    });
    expect(PARTICLE_STATE_TARGET_WEIGHTS.listening).toEqual({
      idle: 0,
      listening: 1,
      thinking: 0,
    });
    expect(PARTICLE_STATE_TARGET_WEIGHTS.thinking).toEqual({
      idle: 0,
      listening: 0,
      thinking: 1,
    });
  });

  test("cloneParticleStateWeights copies values into a fresh object", () => {
    const source: ParticleStateWeights = { idle: 0.2, listening: 0.3, thinking: 0.5 };
    const copy = cloneParticleStateWeights(source);
    expect(copy).toEqual(source);
    expect(copy).not.toBe(source);
    copy.idle = 0.9;
    expect(source.idle).toBe(0.2);
  });
});

describe("easeStateTransition", () => {
  test("hits endpoints and midpoint", () => {
    expect(easeStateTransition(0)).toBe(0);
    expect(easeStateTransition(0.5)).toBe(0.5);
    expect(easeStateTransition(1)).toBe(1);
  });

  test("clamps input outside [0, 1]", () => {
    expect(easeStateTransition(-2)).toBe(0);
    expect(easeStateTransition(2)).toBe(1);
  });

  test("is monotonic over [0, 1]", () => {
    let previous = easeStateTransition(0);
    for (let step = 1; step <= 100; step += 1) {
      const current = easeStateTransition(step / 100);
      expect(current).toBeGreaterThanOrEqual(previous);
      expect(current).toBeGreaterThanOrEqual(0);
      expect(current).toBeLessThanOrEqual(1);
      previous = current;
    }
  });
});

describe("createStateTransition", () => {
  test("defaults to settled idle", () => {
    const transition = createStateTransition();
    expect(transition.targetState).toBe("idle");
    expect(transition.weights).toEqual({ idle: 1, listening: 0, thinking: 0 });
    expect(transition.fromWeights).toEqual({ idle: 1, listening: 0, thinking: 0 });
    expect(transition.elapsedSeconds).toBe(PARTICLE_STATE_TRANSITION_SECONDS);
    expect(isStateTransitionSettled(transition)).toBe(true);
  });

  test("is settled one-hot for every initial state", () => {
    for (const state of STATES) {
      const transition = createStateTransition(state);
      expect(transition.targetState).toBe(state);
      expect(transition.weights).toEqual(PARTICLE_STATE_TARGET_WEIGHTS[state]);
      expect(transition.fromWeights).toEqual(PARTICLE_STATE_TARGET_WEIGHTS[state]);
      expect(isStateTransitionSettled(transition)).toBe(true);

      const before = cloneParticleStateWeights(transition.weights);
      const advanced = advanceStateTransition(transition, 0.2);
      expect(advanced).toBe(transition.weights);
      expectWeights(advanced, before);
      expect(transition.elapsedSeconds).toBe(PARTICLE_STATE_TRANSITION_SECONDS);
    }
  });
});

describe("advanceStateTransition", () => {
  test("interpolates smoothly over the fixed duration and settles exactly at 450ms", () => {
    const transition = createStateTransition("idle");
    expect(retargetStateTransition(transition, "listening")).toBe(true);
    expect(isStateTransitionSettled(transition)).toBe(false);

    const result = advanceStateTransition(transition, PARTICLE_STATE_TRANSITION_SECONDS / 2);
    expect(result).toBe(transition.weights);
    expect(transition.elapsedSeconds).toBeCloseTo(PARTICLE_STATE_TRANSITION_SECONDS / 2, 12);
    expect(weightSum(result)).toBeCloseTo(1, 10);
    expectWeights(result, { idle: 0.5, listening: 0.5, thinking: 0 });
    expect(isStateTransitionSettled(transition)).toBe(false);

    const settled = advanceStateTransition(transition, PARTICLE_STATE_TRANSITION_SECONDS);
    expect(settled).toEqual({ idle: 0, listening: 1, thinking: 0 });
    expect(transition.elapsedSeconds).toBe(PARTICLE_STATE_TRANSITION_SECONDS);
    expect(isStateTransitionSettled(transition)).toBe(true);

    const again = advanceStateTransition(transition, 1);
    expect(again).toBe(transition.weights);
    expect(again).toEqual({ idle: 0, listening: 1, thinking: 0 });
    expect(transition.elapsedSeconds).toBe(PARTICLE_STATE_TRANSITION_SECONDS);
  });

  test("progresses smoothly and monotonically across small steps", () => {
    const transition = createStateTransition("idle");
    retargetStateTransition(transition, "thinking");
    let previousIdle = transition.weights.idle;
    let previousThinking = transition.weights.thinking;
    const steps = 10;
    const delta = PARTICLE_STATE_TRANSITION_SECONDS / steps;

    for (let step = 1; step <= steps; step += 1) {
      const weights = advanceStateTransition(transition, delta);
      expect(weightSum(weights)).toBeCloseTo(1, 10);
      expect(weights.idle).toBeLessThanOrEqual(previousIdle + 1e-12);
      expect(weights.thinking).toBeGreaterThanOrEqual(previousThinking - 1e-12);
      expect(weights.thinking - previousThinking).toBeLessThan(0.5);
      previousIdle = weights.idle;
      previousThinking = weights.thinking;
    }

    expect(isStateTransitionSettled(transition)).toBe(true);
    expect(transition.weights).toEqual({ idle: 0, listening: 0, thinking: 1 });
    expect(transition.elapsedSeconds).toBe(PARTICLE_STATE_TRANSITION_SECONDS);
  });

  test("ignores non-positive deltas and already settled transitions", () => {
    const transition = createStateTransition("idle");
    retargetStateTransition(transition, "listening");
    expect(advanceStateTransition(transition, 0)).toBe(transition.weights);
    expect(advanceStateTransition(transition, -0.2)).toBe(transition.weights);
    expect(transition.elapsedSeconds).toBe(0);
    expect(transition.weights).toEqual({ idle: 1, listening: 0, thinking: 0 });
  });
});

describe("retargetStateTransition", () => {
  test("returns false without modifying when target is unchanged", () => {
    const transition = createStateTransition("idle");
    const weightsRef = transition.weights;
    const fromRef = transition.fromWeights;
    expect(retargetStateTransition(transition, "idle")).toBe(false);
    expect(transition.weights).toBe(weightsRef);
    expect(transition.fromWeights).toBe(fromRef);
    expect(transition.elapsedSeconds).toBe(PARTICLE_STATE_TRANSITION_SECONDS);

    expect(retargetStateTransition(transition, "listening")).toBe(true);
    advanceStateTransition(transition, 0.1);
    const elapsed = transition.elapsedSeconds;
    const fromSnapshot = cloneParticleStateWeights(transition.fromWeights);
    expect(retargetStateTransition(transition, "listening")).toBe(false);
    expect(transition.elapsedSeconds).toBe(elapsed);
    expectWeights(transition.fromWeights, fromSnapshot);
    expect(transition.weights).toBe(weightsRef);
  });

  test("captures current weights for continuity and settles within a fresh 450ms", () => {
    const transition = createStateTransition("idle");
    expect(retargetStateTransition(transition, "listening")).toBe(true);
    advanceStateTransition(transition, 0.2);
    const midSnapshot = cloneParticleStateWeights(transition.weights);
    const weightsRef = transition.weights;
    const fromRef = transition.fromWeights;

    expect(retargetStateTransition(transition, "thinking")).toBe(true);
    expect(transition.targetState).toBe("thinking");
    expect(transition.elapsedSeconds).toBe(0);
    expect(transition.weights).toBe(weightsRef);
    expect(transition.fromWeights).not.toBe(fromRef);
    expectWeights(transition.weights, midSnapshot);
    expect(transition.fromWeights).toEqual(midSnapshot);
    expect(isStateTransitionSettled(transition)).toBe(false);

    advanceStateTransition(transition, PARTICLE_STATE_TRANSITION_SECONDS - 0.01);
    expect(isStateTransitionSettled(transition)).toBe(false);
    expect(transition.weights.thinking).toBeGreaterThan(0.99);

    advanceStateTransition(transition, 0.01);
    expect(isStateTransitionSettled(transition)).toBe(true);
    expect(transition.elapsedSeconds).toBe(PARTICLE_STATE_TRANSITION_SECONDS);
    expect(transition.weights).toEqual({ idle: 0, listening: 0, thinking: 1 });
  });
});

describe("snapStateTransition", () => {
  test("snaps target, fromWeights, and weights directly to one-hot", () => {
    const transition = createStateTransition("idle");
    retargetStateTransition(transition, "thinking");
    advanceStateTransition(transition, 0.1);

    const snapped = snapStateTransition(transition, "listening");
    expect(snapped).toBe(transition.weights);
    expect(transition.targetState).toBe("listening");
    expect(transition.weights).toEqual({ idle: 0, listening: 1, thinking: 0 });
    expect(transition.fromWeights).toEqual({ idle: 0, listening: 1, thinking: 0 });
    expect(transition.elapsedSeconds).toBe(PARTICLE_STATE_TRANSITION_SECONDS);
    expect(isStateTransitionSettled(transition)).toBe(true);

    expect(advanceStateTransition(transition, 0.2)).toEqual({
      idle: 0,
      listening: 1,
      thinking: 0,
    });
  });
});

describe("writeParticleTransitionColors", () => {
  test("matches writeParticleStateColors for all-idle weights", () => {
    const out = new Float32Array(BRIGHTNESS.length * 3);
    writeParticleTransitionColors(
      PARTICLE_STATE_TARGET_WEIGHTS.idle,
      1.3,
      0.7,
      THINKING_PARAMS,
      COLORS,
      BRIGHTNESS,
      out,
    );
    const expected = writeParticleStateColors(
      "idle",
      1.3,
      COLORS,
      BRIGHTNESS,
      new Float32Array(BRIGHTNESS.length * 3),
    );
    for (let i = 0; i < out.length; i += 1) {
      expect(out[i]).toBeCloseTo(expected[i]!, 12);
    }
    expect(Array.from(out)).toEqual(Array.from(expected));
  });

  test("matches writeParticleStateColors for all-listening weights", () => {
    for (const listeningTime of [0, 1.3, 2.5]) {
      const out = new Float32Array(BRIGHTNESS.length * 3);
      writeParticleTransitionColors(
        PARTICLE_STATE_TARGET_WEIGHTS.listening,
        listeningTime,
        0.7,
        THINKING_PARAMS,
        COLORS,
        BRIGHTNESS,
        out,
      );
      const expected = writeParticleStateColors(
        "listening",
        listeningTime,
        COLORS,
        BRIGHTNESS,
        new Float32Array(BRIGHTNESS.length * 3),
      );
      for (let i = 0; i < out.length; i += 1) {
        expect(out[i]).toBeCloseTo(expected[i]!, 12);
      }
    }
    expect(listeningPulseWeight(0)).toBeCloseTo(0, 12);
  });

  test("matches applyThinkingColorWave for all-thinking weights", () => {
    const out = new Float32Array(BRIGHTNESS.length * 3);
    writeParticleTransitionColors(
      PARTICLE_STATE_TARGET_WEIGHTS.thinking,
      1.3,
      0.7,
      THINKING_PARAMS,
      COLORS,
      BRIGHTNESS,
      out,
    );
    const expected = applyThinkingColorWave(
      THINKING_PARAMS,
      0.7,
      1,
      { listening: COLORS.listening, thinking: COLORS.thinking },
      BRIGHTNESS,
      new Float32Array(BRIGHTNESS.length * 3),
    );
    for (let i = 0; i < out.length; i += 1) {
      expect(out[i]).toBeCloseTo(expected[i]!, 12);
    }
    expect(Array.from(out)).toEqual(Array.from(expected));
  });

  test("blends steady-state bases according to weights", () => {
    const weights: ParticleStateWeights = { idle: 0.2, listening: 0.5, thinking: 0.3 };
    const listeningTime = 1.1;
    const thinkingTime = 0.65;
    const out = new Float32Array(BRIGHTNESS.length * 3);
    writeParticleTransitionColors(
      weights,
      listeningTime,
      thinkingTime,
      THINKING_PARAMS,
      COLORS,
      BRIGHTNESS,
      out,
    );

    const idleOut = writeParticleStateColors(
      "idle",
      listeningTime,
      COLORS,
      BRIGHTNESS,
      new Float32Array(BRIGHTNESS.length * 3),
    );
    const listeningOut = writeParticleStateColors(
      "listening",
      listeningTime,
      COLORS,
      BRIGHTNESS,
      new Float32Array(BRIGHTNESS.length * 3),
    );
    const thinkingOut = applyThinkingColorWave(
      THINKING_PARAMS,
      thinkingTime,
      1,
      { listening: COLORS.listening, thinking: COLORS.thinking },
      BRIGHTNESS,
      new Float32Array(BRIGHTNESS.length * 3),
    );

    for (let i = 0; i < out.length; i += 1) {
      const expected =
        idleOut[i]! * weights.idle +
        listeningOut[i]! * weights.listening +
        thinkingOut[i]! * weights.thinking;
      expect(out[i]).toBeGreaterThanOrEqual(0);
      expect(out[i]).toBeLessThanOrEqual(1);
      expect(Math.abs(out[i]! - expected)).toBeLessThan(1e-6);
    }
  });

  test("varies continuously as weights interpolate", () => {
    const steps = 50;
    const out = new Float32Array(BRIGHTNESS.length * 3);
    const previous = new Float32Array(BRIGHTNESS.length * 3);
    let hasPrevious = false;

    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const weights: ParticleStateWeights = {
        idle: 1 - t,
        listening: 0,
        thinking: t,
      };
      writeParticleTransitionColors(
        weights,
        0.9,
        0.4,
        THINKING_PARAMS,
        COLORS,
        BRIGHTNESS,
        out,
      );

      for (let i = 0; i < out.length; i += 1) {
        expect(out[i]).toBeGreaterThanOrEqual(0);
        expect(out[i]).toBeLessThanOrEqual(1);
        if (hasPrevious) {
          expect(Math.abs(out[i]! - previous[i]!)).toBeLessThan(0.1);
        }
      }

      const repeated = new Float32Array(BRIGHTNESS.length * 3);
      writeParticleTransitionColors(
        weights,
        0.9,
        0.4,
        THINKING_PARAMS,
        COLORS,
        BRIGHTNESS,
        repeated,
      );
      expect(Array.from(repeated)).toEqual(Array.from(out));

      previous.set(out);
      hasPrevious = true;
    }
  });

  test("writes coherent per-particle colors and clamps to [0, 1]", () => {
    const params: ThinkingMotionParams = { phase: new Float32Array([0.5, 0.5, 1.5, 0.5]) };
    const brightness = new Float32Array([0.6, 0.6, 0.6, 0.6]);
    const out = new Float32Array(12);
    writeParticleTransitionColors(
      PARTICLE_STATE_TARGET_WEIGHTS.thinking,
      0,
      0.3,
      params,
      COLORS,
      brightness,
      out,
    );

    expect(out[0]).toBeCloseTo(out[3]!, 12);
    expect(out[1]).toBeCloseTo(out[4]!, 12);
    expect(out[2]).toBeCloseTo(out[5]!, 12);
    expect(out[9]).toBeCloseTo(out[0]!, 12);
    expect(out[10]).toBeCloseTo(out[1]!, 12);
    expect(out[11]).toBeCloseTo(out[2]!, 12);
    const differsFromOtherPhase =
      Math.abs(out[6]! - out[0]!) > 1e-6 ||
      Math.abs(out[7]! - out[1]!) > 1e-6 ||
      Math.abs(out[8]! - out[2]!) > 1e-6;
    expect(differsFromOtherPhase).toBe(true);

    const bright = new Float32Array([5, 5, 5, 5]);
    const clamped = new Float32Array(12);
    writeParticleTransitionColors(
      PARTICLE_STATE_TARGET_WEIGHTS.idle,
      0,
      0,
      params,
      COLORS,
      bright,
      clamped,
    );
    for (let i = 0; i < clamped.length; i += 1) {
      expect(clamped[i]).toBe(1);
    }

    const zero = new Float32Array(12);
    writeParticleTransitionColors(
      PARTICLE_STATE_TARGET_WEIGHTS.idle,
      0,
      0,
      params,
      COLORS,
      new Float32Array(4),
      zero,
    );
    for (let i = 0; i < zero.length; i += 1) {
      expect(zero[i]).toBe(0);
    }
  });

  test("validates out and phase lengths with RangeError", () => {
    const out = new Float32Array(11);
    expect(() =>
      writeParticleTransitionColors(
        CANNED,
        0,
        0,
        THINKING_PARAMS,
        COLORS,
        BRIGHTNESS,
        out,
      ),
    ).toThrow(RangeError);
    expect(() =>
      writeParticleTransitionColors(
        CANNED,
        0,
        0,
        THINKING_PARAMS,
        COLORS,
        BRIGHTNESS,
        out,
      ),
    ).toThrow(/writeParticleTransitionColors/);

    const shortPhase: ThinkingMotionParams = { phase: new Float32Array([0, 0.5, 1]) };
    const validOut = new Float32Array(BRIGHTNESS.length * 3);
    expect(() =>
      writeParticleTransitionColors(
        CANNED,
        0,
        0,
        shortPhase,
        COLORS,
        BRIGHTNESS,
        validOut,
      ),
    ).toThrow(RangeError);
    expect(() =>
      writeParticleTransitionColors(
        CANNED,
        0,
        0,
        shortPhase,
        COLORS,
        BRIGHTNESS,
        validOut,
      ),
    ).toThrow(/writeParticleTransitionColors/);

    const longerPhase: ThinkingMotionParams = {
      phase: new Float32Array([0, 0.5, 1, 1.5, 2, 2.5]),
    };
    const longerOut = new Float32Array(BRIGHTNESS.length * 3);
    expect(
      writeParticleTransitionColors(
        CANNED,
        0,
        0,
        longerPhase,
        COLORS,
        BRIGHTNESS,
        longerOut,
      ),
    ).toBe(longerOut);
  });
});
