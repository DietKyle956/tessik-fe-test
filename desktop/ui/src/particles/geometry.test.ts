import { describe, expect, test } from "bun:test";
import {
  createFibonacciSpherePositions,
  createShapeTargets,
  NUM_PARTICLES,
  SPHERE_RADIUS,
} from "./geometry";
import { PARTICLE_SHAPES } from "./types";

function axisSpreads(values: Float32Array): { x: number; y: number; z: number } {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < values.length; i += 3) {
    const x = values[i]!;
    const y = values[i + 1]!;
    const z = values[i + 2]!;

    expect(Number.isFinite(x)).toBe(true);
    expect(Number.isFinite(y)).toBe(true);
    expect(Number.isFinite(z)).toBe(true);

    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  return { x: maxX - minX, y: maxY - minY, z: maxZ - minZ };
}

describe("particle geometry constants", () => {
  test("exports the demo particle count and sphere radius", () => {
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

describe("createShapeTargets", () => {
  const count = 2000;

  for (const shape of PARTICLE_SHAPES) {
    test(`generates deterministic non-degenerate targets for ${shape}`, () => {
      const targets = createShapeTargets(shape, count);
      const repeated = createShapeTargets(shape, count);

      expect(targets).toBeInstanceOf(Float32Array);
      expect(targets.length).toBe(count * 3);
      expect(Array.from(targets)).toEqual(Array.from(repeated));

      const spreads = axisSpreads(targets);
      expect(spreads.x).toBeGreaterThan(0.1);
      expect(spreads.y).toBeGreaterThan(0.1);
      expect(spreads.z).toBeGreaterThan(0.1);
    });
  }

  test("reproduces the double-helix endpoint layout for dna", () => {
    const targets = createShapeTargets("dna", 200);

    for (let i = 0; i < 100; i++) {
      const t = (i / 100) * Math.PI * 2 * 2;
      const y = (i / 100) * 3 - 1.5;
      const firstIndex = i * 2 * 3;
      const secondIndex = (i * 2 + 1) * 3;

      expect(targets[firstIndex]!).toBeCloseTo(Math.cos(t), 4);
      expect(targets[firstIndex + 1]!).toBeCloseTo(y, 4);
      expect(targets[firstIndex + 2]!).toBeCloseTo(Math.sin(t), 4);

      expect(targets[secondIndex]!).toBeCloseTo(Math.cos(t + Math.PI), 4);
      expect(targets[secondIndex + 1]!).toBeCloseTo(y, 4);
      expect(targets[secondIndex + 2]!).toBeCloseTo(Math.sin(t + Math.PI), 4);
    }
  });

  test("maps particles through target vertices with modulo indexing", () => {
    const targets = createShapeTargets("dna", 500);

    for (let i = 0; i < 500; i++) {
      const vertexIndex = (i % 200) * 3;
      const targetIndex = i * 3;

      expect(targets[targetIndex]!).toBeCloseTo(targets[vertexIndex]!, 6);
      expect(targets[targetIndex + 1]!).toBeCloseTo(
        targets[vertexIndex + 1]!,
        6,
      );
      expect(targets[targetIndex + 2]!).toBeCloseTo(
        targets[vertexIndex + 2]!,
        6,
      );
    }
  });
});
