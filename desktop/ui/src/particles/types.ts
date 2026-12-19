export type ParticleState = "idle" | "listening" | "thinking";

export interface ParticleStageController {
  setState(state: ParticleState): void;
  dispose(): void;
}
