export type ParticleShape =
  | "sphere"
  | "cube"
  | "torus"
  | "icosahedron"
  | "teapot"
  | "dna";

export interface ParticleDemoController {
  setParticleSize(size: number): void;
  setRotationSpeed(speed: number): void;
  setParticleColor(hex: string): void;
  setBloomStrength(strength: number): void;
  setMotionTrail(trail: number): void;
  morphToShape(shape: ParticleShape): void;
  dispose(): void;
}

export const PARTICLE_SHAPES = [
  "sphere",
  "cube",
  "torus",
  "icosahedron",
  "teapot",
  "dna",
] as const satisfies readonly ParticleShape[];
