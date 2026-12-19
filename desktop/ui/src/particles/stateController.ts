import { deriveParticleState, type ParticleInputSignals } from "./inputState";
import type { ParticleState } from "./types";

export type ParticleStateSignals = ParticleInputSignals;

export interface ParticleStateSnapshot {
  readonly state: ParticleState;
  readonly signals: ParticleStateSignals;
  readonly prototypeState: ParticleState | null;
}

export interface ParticleStateController {
  getSnapshot(): ParticleStateSnapshot;
  subscribe(listener: () => void): () => void;
  updateSignals(patch: Partial<ParticleStateSignals>): void;
  setPrototypeState(state: ParticleState | null): void;
}

export const DEFAULT_PARTICLE_STATE_SIGNALS: ParticleStateSignals = {
  inputFocused: false,
  draft: "",
  hasRecentKeystroke: false,
  voiceListening: false,
  turnActive: false,
};

function signalsEqual(
  a: ParticleStateSignals,
  b: ParticleStateSignals,
): boolean {
  return (
    a.inputFocused === b.inputFocused &&
    a.draft === b.draft &&
    a.hasRecentKeystroke === b.hasRecentKeystroke &&
    a.voiceListening === b.voiceListening &&
    a.turnActive === b.turnActive
  );
}

function createSnapshot(
  signals: ParticleStateSignals,
  prototypeState: ParticleState | null,
): ParticleStateSnapshot {
  return {
    state: prototypeState ?? deriveParticleState(signals),
    signals,
    prototypeState,
  };
}

export function createParticleStateController(
  initialSignals: Partial<ParticleStateSignals> = {},
  initialPrototypeState: ParticleState | null = null,
): ParticleStateController {
  let signals: ParticleStateSignals = {
    ...DEFAULT_PARTICLE_STATE_SIGNALS,
    ...initialSignals,
  };
  let prototypeState: ParticleState | null = initialPrototypeState;
  let snapshot = createSnapshot(signals, prototypeState);
  const listeners = new Set<() => void>();

  function emit(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  return {
    getSnapshot(): ParticleStateSnapshot {
      return snapshot;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) {
          return;
        }
        subscribed = false;
        listeners.delete(listener);
      };
    },

    updateSignals(patch: Partial<ParticleStateSignals>): void {
      const nextSignals: ParticleStateSignals = { ...signals, ...patch };
      if (signalsEqual(signals, nextSignals)) {
        return;
      }
      signals = nextSignals;
      snapshot = createSnapshot(signals, prototypeState);
      emit();
    },

    setPrototypeState(state: ParticleState | null): void {
      if (state === prototypeState) {
        return;
      }
      prototypeState = state;
      snapshot = createSnapshot(signals, prototypeState);
      emit();
    },
  };
}
