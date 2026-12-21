import { describe, expect, test } from "bun:test";

import {
  PARTICLE_DENSE_OPACITY,
  PARTICLE_IDLE_OPACITY,
  particleMaterialOpacity,
} from "./particleAppearance";

describe("particle material opacity", () => {
  test("target weights map to idle and dense state opacities", () => {
    expect(particleMaterialOpacity({ idle: 1, listening: 0, thinking: 0 })).toBe(
      PARTICLE_IDLE_OPACITY,
    );
    expect(
      particleMaterialOpacity({ idle: 0, listening: 1, thinking: 0 }),
    ).toBe(PARTICLE_DENSE_OPACITY);
    expect(
      particleMaterialOpacity({ idle: 0, listening: 0, thinking: 1 }),
    ).toBe(PARTICLE_DENSE_OPACITY);
    expect(PARTICLE_IDLE_OPACITY).toBe(0.9);
    expect(PARTICLE_DENSE_OPACITY).toBe(0.68);
  });

  test("half idle and half listening interpolates to 0.79", () => {
    expect(
      particleMaterialOpacity({ idle: 0.5, listening: 0.5, thinking: 0 }),
    ).toBeCloseTo(0.79, 10);
  });

  test("every convex combination stays within the dense and idle bounds", () => {
    const steps = [0, 0.25, 0.5, 0.75, 1];
    for (const idle of steps) {
      for (const listening of steps) {
        const thinking = 1 - idle - listening;
        if (thinking < 0) continue;
        const opacity = particleMaterialOpacity({ idle, listening, thinking });
        expect(opacity).toBeGreaterThanOrEqual(PARTICLE_DENSE_OPACITY - 1e-12);
        expect(opacity).toBeLessThanOrEqual(PARTICLE_IDLE_OPACITY + 1e-12);
      }
    }
  });

  test("listening and thinking share the same dense opacity", () => {
    expect(
      particleMaterialOpacity({ idle: 0, listening: 1, thinking: 0 }),
    ).toBe(particleMaterialOpacity({ idle: 0, listening: 0, thinking: 1 }));
  });
});
