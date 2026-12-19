import { describe, expect, test } from "bun:test";
import {
  createFibonacciSpherePositions,
  NUM_PARTICLES,
  SPHERE_RADIUS,
} from "./geometry";
import {
  approachIdleLooseness,
  createIdleMotionParams,
  IDLE_EASE_TIME_CONSTANT_SECONDS,
  IDLE_LOOSENESS_MAX,
  IDLE_LOOSENESS_MIN,
  IDLE_MAX_RADIUS_FACTOR,
  IDLE_RADIAL_WOBBLE,
  IDLE_TANGENT_AMPLITUDE_MAX,
  IDLE_TANGENT_AMPLITUDE_MIN,
  writeIdlePositions,
} from "./idleMotion";

const COUNT = 1024;
const TWO_PI = Math.PI * 2;
const PARAM_KEYS = [
  "radialSpread",
  "radialPhase",
  "radialFreq",
  "tangentPhaseU",
  "tangentPhaseV",
  "tangentFreqU",
  "tangentFreqV",
  "tangentAmpU",
  "tangentAmpV",
  "uX",
  "uY",
  "uZ",
  "vX",
  "vY",
  "vZ",
] as const;

const home = createFibonacciSpherePositions(COUNT, SPHERE_RADIUS);
const params = createIdleMotionParams(home);

function radiusAt(positions: Float32Array, index: number): number {
  const base = index * 3;
  const x = positions[base]!;
  const y = positions[base + 1]!;
  const z = positions[base + 2]!;
  return Math.sqrt(x * x + y * y + z * z);
}

function displacement(
  a: Float32Array,
  b: Float32Array,
  index: number,
): number {
  const base = index * 3;
  const dx = b[base]! - a[base]!;
  const dy = b[base + 1]! - a[base + 1]!;
  const dz = b[base + 2]! - a[base + 2]!;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function pairDistance(
  positions: Float32Array,
  a: number,
  b: number,
): number {
  const baseA = a * 3;
  const baseB = b * 3;
  const dx = positions[baseA]! - positions[baseB]!;
  const dy = positions[baseA + 1]! - positions[baseB + 1]!;
  const dz = positions[baseA + 2]! - positions[baseB + 2]!;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function renderAt(timeSeconds: number, looseness = 1): Float32Array {
  return writeIdlePositions(
    home,
    params,
    timeSeconds,
    looseness,
    new Float32Array(home.length),
  );
}

describe("idle motion constants", () => {
  test("exports the documented tuning values", () => {
    expect(IDLE_LOOSENESS_MIN).toBe(0.15);
    expect(IDLE_LOOSENESS_MAX).toBe(0.25);
    expect(IDLE_RADIAL_WOBBLE).toBe(0.02);
    expect(IDLE_TANGENT_AMPLITUDE_MIN).toBe(0.05);
    expect(IDLE_TANGENT_AMPLITUDE_MAX).toBe(0.1);
    expect(IDLE_EASE_TIME_CONSTANT_SECONDS).toBe(0.15);
    expect(IDLE_MAX_RADIUS_FACTOR).toBe(1.3);
  });
});

describe("createIdleMotionParams", () => {
  test("is deterministic for identical home positions", () => {
    const first = createIdleMotionParams(home);
    const second = createIdleMotionParams(home);

    for (const key of PARAM_KEYS) {
      expect(first[key].length).toBe(COUNT);
      expect(Array.from(second[key])).toEqual(Array.from(first[key]));
    }
  });

  test("derives parameters across the documented ranges", () => {
    const eps = 1e-5;
    const motion = createIdleMotionParams(home);

    for (let i = 0; i < COUNT; i++) {
      const spread = motion.radialSpread[i]!;
      expect(spread).toBeGreaterThanOrEqual(IDLE_LOOSENESS_MIN - eps);
      expect(spread).toBeLessThanOrEqual(IDLE_LOOSENESS_MAX + eps);

      expect(motion.radialPhase[i]!).toBeGreaterThanOrEqual(0);
      expect(motion.radialPhase[i]!).toBeLessThanOrEqual(TWO_PI + eps);
      expect(motion.radialFreq[i]!).toBeGreaterThanOrEqual(0.25 - eps);
      expect(motion.radialFreq[i]!).toBeLessThanOrEqual(0.6 + eps);

      expect(motion.tangentPhaseU[i]!).toBeGreaterThanOrEqual(0);
      expect(motion.tangentPhaseU[i]!).toBeLessThanOrEqual(TWO_PI + eps);
      expect(motion.tangentPhaseV[i]!).toBeGreaterThanOrEqual(0);
      expect(motion.tangentPhaseV[i]!).toBeLessThanOrEqual(TWO_PI + eps);
      expect(motion.tangentFreqU[i]!).toBeGreaterThanOrEqual(0.18 - eps);
      expect(motion.tangentFreqU[i]!).toBeLessThanOrEqual(0.55 + eps);
      expect(motion.tangentFreqV[i]!).toBeGreaterThanOrEqual(0.18 - eps);
      expect(motion.tangentFreqV[i]!).toBeLessThanOrEqual(0.55 + eps);

      const ampU = motion.tangentAmpU[i]!;
      const ampV = motion.tangentAmpV[i]!;
      expect(ampU).toBeGreaterThanOrEqual(IDLE_TANGENT_AMPLITUDE_MIN - eps);
      expect(ampU).toBeLessThanOrEqual(IDLE_TANGENT_AMPLITUDE_MAX + eps);
      expect(ampV).toBeGreaterThanOrEqual(IDLE_TANGENT_AMPLITUDE_MIN - eps);
      expect(ampV).toBeLessThanOrEqual(IDLE_TANGENT_AMPLITUDE_MAX + eps);
    }
  });

  test("builds an orthonormal tangent basis per particle", () => {
    const motion = createIdleMotionParams(home);
    const eps = 1e-4;

    for (let i = 0; i < COUNT; i++) {
      const base = i * 3;
      const hx = home[base]!;
      const hy = home[base + 1]!;
      const hz = home[base + 2]!;
      const length = Math.sqrt(hx * hx + hy * hy + hz * hz);
      const nx = hx / length;
      const ny = hy / length;
      const nz = hz / length;

      const ux = motion.uX[i]!;
      const uy = motion.uY[i]!;
      const uz = motion.uZ[i]!;
      const vx = motion.vX[i]!;
      const vy = motion.vY[i]!;
      const vz = motion.vZ[i]!;

      expect(Math.abs(nx * ux + ny * uy + nz * uz)).toBeLessThan(eps);
      expect(Math.abs(nx * vx + ny * vy + nz * vz)).toBeLessThan(eps);
      expect(Math.abs(ux * vx + uy * vy + uz * vz)).toBeLessThan(eps);
      expect(Math.abs(Math.sqrt(ux * ux + uy * uy + uz * uz) - 1)).toBeLessThan(
        eps,
      );
      expect(Math.abs(Math.sqrt(vx * vx + vy * vy + vz * vz) - 1)).toBeLessThan(
        eps,
      );

      // v = n x u
      const crossX = ny * uz - nz * uy;
      const crossY = nz * ux - nx * uz;
      const crossZ = nx * uy - ny * ux;
      expect(Math.abs(vx - crossX)).toBeLessThan(eps);
      expect(Math.abs(vy - crossY)).toBeLessThan(eps);
      expect(Math.abs(vz - crossZ)).toBeLessThan(eps);
    }
  });

  test("covers every particle in the full stage count", () => {
    const fullHome = createFibonacciSpherePositions(
      NUM_PARTICLES,
      SPHERE_RADIUS,
    );
    const full = createIdleMotionParams(fullHome);

    for (const key of PARAM_KEYS) {
      expect(full[key].length).toBe(NUM_PARTICLES);
    }
    for (let i = 0; i < NUM_PARTICLES; i += 97) {
      expect(full.radialSpread[i]!).toBeGreaterThanOrEqual(
        IDLE_LOOSENESS_MIN - 1e-5,
      );
      expect(full.radialSpread[i]!).toBeLessThanOrEqual(
        IDLE_LOOSENESS_MAX + 1e-5,
      );
    }
  });
});

describe("writeIdlePositions", () => {
  test("copies home positions exactly when looseness is zero or clamped to zero", () => {
    const out = new Float32Array(home.length);
    out.fill(123);
    const returned = writeIdlePositions(home, params, 3.2, 0, out);

    expect(returned).toBe(out);
    for (let i = 0; i < home.length; i++) {
      expect(out[i]).toBe(home[i]);
    }

    out.fill(456);
    writeIdlePositions(home, params, 3.2, -0.5, out);
    for (let i = 0; i < home.length; i++) {
      expect(out[i]).toBe(home[i]);
    }
  });

  test("keeps every particle in the loosened shell at looseness 1", () => {
    const eps = 1e-3;
    const minRadius = 1.1 * SPHERE_RADIUS;
    const maxRadius = IDLE_MAX_RADIUS_FACTOR * SPHERE_RADIUS;
    const out = new Float32Array(home.length);

    for (let sample = 0; sample < 20; sample++) {
      const time = sample * 0.33;
      writeIdlePositions(home, params, time, 1, out);

      for (let i = 0; i < COUNT; i++) {
        const r = radiusAt(out, i);
        expect(Number.isFinite(r)).toBe(true);
        expect(r).toBeGreaterThanOrEqual(minRadius - eps);
        expect(r).toBeLessThanOrEqual(maxRadius + eps);
      }
    }
  });

  test("clamps looseness above one to the full effect", () => {
    const atOne = renderAt(2.4, 1);
    const aboveOne = renderAt(2.4, 5);
    expect(Array.from(aboveOne)).toEqual(Array.from(atOne));
  });

  test("moves every particle independently over five seconds", () => {
    const start = renderAt(0);
    const end = renderAt(5);

    for (let i = 0; i < COUNT; i++) {
      expect(displacement(start, end, i)).toBeGreaterThan(
        1e-5 * SPHERE_RADIUS,
      );
    }

    const middle = renderAt(2.5);
    let moved = 0;
    for (let i = 0; i < COUNT; i++) {
      if (displacement(start, middle, i) > 1e-4 * SPHERE_RADIUS) {
        moved++;
      }
    }
    expect(moved).toBeGreaterThan(COUNT * 0.95);
    let maxDisplacement = 0;
    for (let i = 0; i < COUNT; i++) {
      maxDisplacement = Math.max(
        maxDisplacement,
        displacement(start, middle, i),
      );
    }
    expect(maxDisplacement).toBeGreaterThan(0.01 * SPHERE_RADIUS);
  });

  test("changes pairwise distances instead of rotating rigidly", () => {
    const samples = [0, 0.8, 1.7, 2.9, 4.3].map((time) => renderAt(time));
    const pairs: ReadonlyArray<readonly [number, number]> = [
      [0, 511],
      [1, 1023],
      [17, 800],
      [123, 900],
      [50, 300],
      [64, 777],
      [200, 600],
      [333, 999],
    ];

    for (const [a, b] of pairs) {
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (const positions of samples) {
        const distance = pairDistance(positions, a, b);
        min = Math.min(min, distance);
        max = Math.max(max, distance);
      }
      expect(max - min).toBeGreaterThan(1e-4 * SPHERE_RADIUS);
    }

    let radiusVaries = 0;
    for (let i = 0; i < COUNT; i++) {
      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (const positions of samples) {
        const r = radiusAt(positions, i);
        min = Math.min(min, r);
        max = Math.max(max, r);
      }
      if (max - min > 1e-4 * SPHERE_RADIUS) {
        radiusVaries++;
      }
    }
    expect(radiusVaries).toBeGreaterThan(COUNT * 0.5);
  });

  test("moves continuously without jumps at 30 fps", () => {
    const dt = 1 / 30;
    const maxStep = 0.01 * SPHERE_RADIUS;
    let previous = renderAt(0);
    let largest = 0;

    for (let step = 1; step <= 60; step++) {
      const next = renderAt(step * dt);
      for (let i = 0; i < COUNT; i++) {
        const move = displacement(previous, next, i);
        expect(Number.isFinite(move)).toBe(true);
        expect(move).toBeLessThanOrEqual(maxStep);
        largest = Math.max(largest, move);
      }
      previous = next;
    }
    expect(largest).toBeGreaterThan(1e-5 * SPHERE_RADIUS);
  });

  test("is a deterministic pure function of absolute time", () => {
    const homeBefore = new Float32Array(home);
    const paramSnapshots = PARAM_KEYS.map((key) => ({
      key,
      values: new Float32Array(params[key]),
    }));

    const first = renderAt(1.234);
    renderAt(9.9);
    const second = renderAt(1.234);
    expect(Array.from(second)).toEqual(Array.from(first));

    for (let i = 0; i < home.length; i++) {
      expect(home[i]).toBe(homeBefore[i]);
    }
    for (const snapshot of paramSnapshots) {
      expect(Array.from(params[snapshot.key])).toEqual(
        Array.from(snapshot.values),
      );
    }
  });
});

describe("approachIdleLooseness", () => {
  test("moves monotonically toward the target without overshooting", () => {
    let current = 0;
    let previous = 0;
    for (let frame = 0; frame < 120; frame++) {
      const next = approachIdleLooseness(current, 1, 1 / 60);
      expect(next).toBeGreaterThanOrEqual(previous);
      expect(next).toBeLessThanOrEqual(1);
      expect(next).toBeGreaterThanOrEqual(0);
      previous = next;
      current = next;
    }
    expect(current).toBeGreaterThan(0.99);

    let falling = 1;
    let prior = 1;
    for (let frame = 0; frame < 120; frame++) {
      const next = approachIdleLooseness(falling, 0, 1 / 60);
      expect(next).toBeLessThanOrEqual(prior);
      expect(next).toBeGreaterThanOrEqual(0);
      prior = next;
      falling = next;
    }
    expect(falling).toBeLessThan(0.01);
  });

  test("clamps current and target and handles non-positive elapsed time", () => {
    expect(approachIdleLooseness(-1, 2, 0.1)).toBe(
      approachIdleLooseness(0, 1, 0.1),
    );
    expect(approachIdleLooseness(2, -1, 0.1)).toBe(
      approachIdleLooseness(1, 0, 0.1),
    );
    expect(approachIdleLooseness(0.4, 1, 0)).toBe(0.4);
    expect(approachIdleLooseness(1.4, 0.2, -0.1)).toBe(1);
    expect(approachIdleLooseness(0.2, 0.8, 0.3)).toBe(
      approachIdleLooseness(
        0.2,
        0.8,
        0.3,
        IDLE_EASE_TIME_CONSTANT_SECONDS,
      ),
    );
  });

  test("gives the same looseness at 30, 60, and 120 Hz over two seconds", () => {
    function simulateLooseness(hz: number): number {
      let looseness = 0;
      const steps = hz * 2;
      for (let step = 0; step < steps; step++) {
        looseness = approachIdleLooseness(looseness, 1, 1 / hz);
      }
      return looseness;
    }

    const at30 = simulateLooseness(30);
    const at60 = simulateLooseness(60);
    const at120 = simulateLooseness(120);
    const analytic = 1 - Math.exp(-2 / IDLE_EASE_TIME_CONSTANT_SECONDS);

    expect(Math.abs(at30 - at60)).toBeLessThan(1e-9);
    expect(Math.abs(at60 - at120)).toBeLessThan(1e-9);
    expect(Math.abs(at120 - analytic)).toBeLessThan(1e-9);
  });

  test("stays consistent across frame rates with accumulated elapsed time", () => {
    function simulate(hz: number): {
      elapsed: number;
      looseness: number;
      positions: Float32Array;
    } {
      const out = new Float32Array(home.length);
      let elapsed = 0;
      let looseness = 0;
      const steps = hz * 2;
      for (let step = 0; step < steps; step++) {
        elapsed += 1 / hz;
        looseness = approachIdleLooseness(looseness, 1, 1 / hz);
        writeIdlePositions(home, params, elapsed, looseness, out);
      }
      return { elapsed, looseness, positions: out };
    }

    const at30 = simulate(30);
    const at60 = simulate(60);
    const at120 = simulate(120);

    expect(Math.abs(at30.elapsed - at60.elapsed)).toBeLessThan(1e-9);
    expect(Math.abs(at60.elapsed - at120.elapsed)).toBeLessThan(1e-9);
    expect(Math.abs(at30.looseness - at60.looseness)).toBeLessThan(1e-9);
    expect(Math.abs(at60.looseness - at120.looseness)).toBeLessThan(1e-9);

    for (let i = 0; i < at30.positions.length; i++) {
      expect(
        Math.abs(at30.positions[i]! - at60.positions[i]!),
      ).toBeLessThan(1e-4);
      expect(
        Math.abs(at60.positions[i]! - at120.positions[i]!),
      ).toBeLessThan(1e-4);
    }

    const referenceLooseness =
      1 - Math.exp(-2 / IDLE_EASE_TIME_CONSTANT_SECONDS);
    const reference = writeIdlePositions(
      home,
      params,
      2,
      referenceLooseness,
      new Float32Array(home.length),
    );
    for (let i = 0; i < reference.length; i++) {
      expect(
        Math.abs(at120.positions[i]! - reference[i]!),
      ).toBeLessThan(1e-4);
    }
  });
});
