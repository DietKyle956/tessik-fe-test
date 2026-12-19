import { describe, expect, test } from "bun:test";
import {
  createFibonacciSpherePositions,
  NUM_PARTICLES,
  SPHERE_RADIUS,
} from "./geometry";

describe("particle geometry constants", () => {
  test("exports the particle count and sphere radius", () => {
    expect(NUM_PARTICLES).toBe(25000);
    expect(SPHERE_RADIUS).toBe(1.5);
  });
});

describe("createFibonacciSpherePositions", () => {
  const count = 1024;
  const positions = createFibonacciSpherePositions(count, SPHERE_RADIUS);

  test("allocates three finite coordinates per particle", () => {
    expect(positions).toBeInstanceOf(Float32Array);
    expect(positions.length).toBe(count * 3);

    for (let i = 0; i < positions.length; i++) {
      expect(Number.isFinite(positions[i]!)).toBe(true);
    }
  });

  test("places every particle on the requested sphere radius", () => {
    for (let i = 0; i < count; i++) {
      const x = positions[i * 3]!;
      const y = positions[i * 3 + 1]!;
      const z = positions[i * 3 + 2]!;
      const distance = Math.sqrt(x * x + y * y + z * z);

      expect(Math.abs(distance - SPHERE_RADIUS)).toBeLessThan(1e-4);
      expect(Math.abs(x)).toBeLessThanOrEqual(SPHERE_RADIUS);
      expect(Math.abs(y)).toBeLessThanOrEqual(SPHERE_RADIUS);
      expect(Math.abs(z)).toBeLessThanOrEqual(SPHERE_RADIUS);
    }
  });

  test("is deterministic for the same count and radius", () => {
    const first = createFibonacciSpherePositions(256, 2);
    const second = createFibonacciSpherePositions(256, 2);

    expect(Array.from(first)).toEqual(Array.from(second));
  });

  test("respects the radius argument", () => {
    const radius = 2.5;
    const scaled = createFibonacciSpherePositions(128, radius);

    for (let i = 0; i < 128; i++) {
      const x = scaled[i * 3]!;
      const y = scaled[i * 3 + 1]!;
      const z = scaled[i * 3 + 2]!;
      const distance = Math.sqrt(x * x + y * y + z * z);

      expect(Math.abs(distance - radius)).toBeLessThan(1e-4);
    }
  });
});
