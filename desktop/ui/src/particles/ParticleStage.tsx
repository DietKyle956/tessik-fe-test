import { useEffect, useRef } from "react";

import { createParticleStage } from "./engine";
import type { ParticleStageController, ParticleState } from "./types";

interface ParticleStageProps {
  state?: ParticleState;
}

export default function ParticleStage({
  state = "idle",
}: ParticleStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<ParticleStageController | null>(null);
  const stateRef = useRef<ParticleState>(state);

  stateRef.current = state;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const controller = createParticleStage(container, {
      state: stateRef.current,
    });
    controllerRef.current = controller;

    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setState(state);
  }, [state]);

  return (
    <div
      ref={containerRef}
      className="particle-stage"
      data-particle-state={state}
      aria-hidden="true"
    />
  );
}
