import type { ParticleStateWeights } from "./stateTransition";

export const PARTICLE_IDLE_OPACITY = 0.9;
export const PARTICLE_DENSE_OPACITY = 0.12;

export function particleMaterialOpacity(weights: ParticleStateWeights): number {
  return (
    weights.idle * PARTICLE_IDLE_OPACITY +
    weights.listening * PARTICLE_DENSE_OPACITY +
    weights.thinking * PARTICLE_DENSE_OPACITY
  );
}
