import * as THREE from "three";
import {
  createFibonacciSpherePositions,
  NUM_PARTICLES,
  SPHERE_RADIUS,
} from "./geometry";
import {
  applyDenseVolumePositions,
  createDenseVolumeParams,
} from "./denseVolume";
import {
  createIdleMotionParams,
  writeIdlePositions,
} from "./idleMotion";
import { particleMaterialOpacity } from "./particleAppearance";
import {
  targetLoosenessForState,
  writeParticleStateColors,
} from "./listeningMotion";
import type { ParticleRgb } from "./listeningMotion";
import {
  applyThinkingRipple,
  createThinkingMotionParams,
} from "./thinkingMotion";
import { readParticleStageTokens } from "./stageTokens";
import {
  advanceStateTransition,
  createStateTransition,
  retargetStateTransition,
  snapStateTransition,
  writeParticleTransitionColors,
} from "./stateTransition";
import type {
  ParticleStateWeights,
  StateTransition,
} from "./stateTransition";
import type { ParticleState, ParticleStageController } from "./types";

const MAX_FRAME_DELTA_SECONDS = 0.1;
const SOFT_PARTICLE_FRAGMENT = `
float particleRadius = length(gl_PointCoord - vec2(0.5));
diffuseColor.a *= 1.0 - smoothstep(0.18, 0.5, particleRadius);
`;
const MAP_PARTICLE_FRAGMENT_INCLUDE = "#include <map_particle_fragment>";
const SOFT_PARTICLE_CACHE_KEY = "tessik-soft-particle-v1";

function parseStateColor(hex: string): ParticleRgb {
  const color = new THREE.Color(hex);
  return { r: color.r, g: color.g, b: color.b };
}

function brightnessFactorForIndex(index: number): number {
  const raw = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
  const fraction = raw - Math.floor(raw);
  return 0.45 + fraction * 0.55;
}

export function createParticleStage(
  container: HTMLElement,
  options?: { state?: ParticleState },
): ParticleStageController {
  const tokens = readParticleStageTokens(container);
  const doc = container.ownerDocument;
  const win = doc.defaultView ?? window;

  const scene = new THREE.Scene();
  const canvasColor = new THREE.Color(tokens.canvasColor);
  scene.background = canvasColor;

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.z = 5;
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setClearColor(canvasColor, 1);
  container.appendChild(renderer.domElement);

  const homePositions = createFibonacciSpherePositions(
    NUM_PARTICLES,
    SPHERE_RADIUS,
  );
  const positionArray = new Float32Array(homePositions.length);
  const positionAttribute = new THREE.BufferAttribute(positionArray, 3);
  positionAttribute.setUsage(THREE.DynamicDrawUsage);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", positionAttribute);

  const idleParams = createIdleMotionParams(homePositions);
  const thinkingParams = createThinkingMotionParams(homePositions);
  const denseVolumeParams = createDenseVolumeParams(homePositions);
  const denseBasePositions = new Float32Array(homePositions.length);
  denseBasePositions.set(homePositions);
  applyDenseVolumePositions(
    homePositions,
    denseVolumeParams,
    1,
    denseBasePositions,
  );

  const brightness = new Float32Array(NUM_PARTICLES);
  for (let i = 0; i < NUM_PARTICLES; i++) {
    brightness[i] = brightnessFactorForIndex(i);
  }

  const colorArray = new Float32Array(NUM_PARTICLES * 3);
  const colorAttribute = new THREE.BufferAttribute(colorArray, 3);
  colorAttribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("color", colorAttribute);

  const material = new THREE.PointsMaterial({
    size: tokens.particleSize,
    vertexColors: true,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  material.onBeforeCompile = (shader) => {
    if (!shader.fragmentShader.includes(MAP_PARTICLE_FRAGMENT_INCLUDE)) {
      throw new Error(
        "PointsMaterial fragment shader is missing map_particle_fragment",
      );
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      MAP_PARTICLE_FRAGMENT_INCLUDE,
      SOFT_PARTICLE_FRAGMENT,
    );
  };
  material.customProgramCacheKey = () => SOFT_PARTICLE_CACHE_KEY;

  const points = new THREE.Points(geometry, material);
  scene.add(points);

  const stateColors: Record<ParticleState, ParticleRgb> = {
    idle: parseStateColor(tokens.stateColors.idle),
    listening: parseStateColor(tokens.stateColors.listening),
    thinking: parseStateColor(tokens.stateColors.thinking),
  };

  const transition: StateTransition = createStateTransition(
    options?.state ?? "idle",
  );
  let elapsedSeconds = 0;
  let listeningElapsedSeconds = 0;
  let lastWrittenIdle: number | null = null;
  let lastWrittenListening: number | null = null;
  let lastWrittenThinking: number | null = null;

  let disposed = false;
  let rafId: number | null = null;
  let lastFrameTime: number | null = null;
  let viewportWidth = 0;
  let viewportHeight = 0;

  const recordWrittenWeights = (weights: ParticleStateWeights): void => {
    lastWrittenIdle = weights.idle;
    lastWrittenListening = weights.listening;
    lastWrittenThinking = weights.thinking;
  };

  const applyMaterialOpacity = (weights: ParticleStateWeights): void => {
    material.opacity = particleMaterialOpacity(weights);
  };

  const writePositions = (weights: ParticleStateWeights): void => {
    writeIdlePositions(
      homePositions,
      idleParams,
      elapsedSeconds,
      weights.idle,
      positionArray,
    );
    applyDenseVolumePositions(
      homePositions,
      denseVolumeParams,
      weights.listening + weights.thinking,
      positionArray,
    );
    applyThinkingRipple(
      denseBasePositions,
      thinkingParams,
      elapsedSeconds,
      weights.thinking,
      positionArray,
    );
    positionAttribute.needsUpdate = true;
  };

  const writeColors = (weights: ParticleStateWeights): void => {
    writeParticleTransitionColors(
      weights,
      listeningElapsedSeconds,
      elapsedSeconds,
      thinkingParams,
      stateColors,
      brightness,
      colorArray,
    );
    colorAttribute.needsUpdate = true;
  };

  const writeReducedFrame = (): void => {
    writeIdlePositions(
      homePositions,
      idleParams,
      0,
      targetLoosenessForState(transition.targetState),
      positionArray,
    );
    applyDenseVolumePositions(
      homePositions,
      denseVolumeParams,
      transition.weights.listening + transition.weights.thinking,
      positionArray,
    );
    positionAttribute.needsUpdate = true;
    writeParticleStateColors(
      transition.targetState,
      0,
      stateColors,
      brightness,
      colorArray,
    );
    colorAttribute.needsUpdate = true;
    applyMaterialOpacity(transition.weights);
    recordWrittenWeights(transition.weights);
  };

  const writeNormalFrame = (): void => {
    const weights = transition.weights;
    writePositions(weights);
    writeColors(weights);
    applyMaterialOpacity(weights);
    recordWrittenWeights(weights);
  };

  const mediaQuery =
    typeof win.matchMedia === "function"
      ? win.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
  let reducedMotion = mediaQuery?.matches ?? false;

  const renderFrame = (): void => {
    if (disposed) return;
    if (viewportWidth <= 0 || viewportHeight <= 0) return;
    renderer.render(scene, camera);
  };

  const resize = (): void => {
    if (disposed) return;

    const rect = container.getBoundingClientRect();
    const width = Math.floor(rect.width > 0 ? rect.width : container.clientWidth);
    const height = Math.floor(
      rect.height > 0 ? rect.height : container.clientHeight,
    );

    if (width <= 0 || height <= 0) {
      viewportWidth = 0;
      viewportHeight = 0;
      return;
    }

    viewportWidth = width;
    viewportHeight = height;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(win.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderFrame();
  };

  const stopAnimation = (): void => {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastFrameTime = null;
  };

  function scheduleAnimation(): void {
    if (disposed || reducedMotion || doc.hidden || rafId !== null) return;
    rafId = win.requestAnimationFrame(tick);
  }

  function tick(time: number): void {
    rafId = null;
    if (disposed || reducedMotion || doc.hidden) {
      lastFrameTime = null;
      return;
    }

    if (lastFrameTime === null) {
      lastFrameTime = time;
    }

    const delta = Math.min(
      Math.max(0, (time - lastFrameTime) / 1000),
      MAX_FRAME_DELTA_SECONDS,
    );
    lastFrameTime = time;

    elapsedSeconds += delta;
    listeningElapsedSeconds += delta;
    const weights = advanceStateTransition(transition, delta);
    applyMaterialOpacity(weights);
    const weightsChanged =
      lastWrittenIdle === null ||
      lastWrittenListening === null ||
      lastWrittenThinking === null ||
      weights.idle !== lastWrittenIdle ||
      weights.listening !== lastWrittenListening ||
      weights.thinking !== lastWrittenThinking;
    if (
      weights.idle > 0 ||
      weights.thinking > 0 ||
      weightsChanged
    ) {
      writePositions(weights);
    }
    if (
      weights.listening > 0 ||
      weights.thinking > 0 ||
      weightsChanged
    ) {
      writeColors(weights);
    }
    if (weightsChanged) {
      recordWrittenWeights(weights);
    }
    renderFrame();
    scheduleAnimation();
  }

  const handleVisibilityChange = (): void => {
    if (doc.hidden) {
      stopAnimation();
      return;
    }

    lastFrameTime = null;
    resize();
    scheduleAnimation();
  };

  const handleReducedMotionChange = (event: MediaQueryListEvent): void => {
    reducedMotion = event.matches;
    if (reducedMotion) {
      stopAnimation();
      snapStateTransition(transition, transition.targetState);
      listeningElapsedSeconds = 0;
      writeReducedFrame();
      renderFrame();
      return;
    }

    lastFrameTime = null;
    writeNormalFrame();
    resize();
    scheduleAnimation();
  };

  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => resize())
      : null;
  resizeObserver?.observe(container);
  win.addEventListener("resize", resize);
  doc.addEventListener("visibilitychange", handleVisibilityChange);
  mediaQuery?.addEventListener("change", handleReducedMotionChange);

  if (reducedMotion) {
    elapsedSeconds = 0;
    listeningElapsedSeconds = 0;
    writeReducedFrame();
  } else {
    writeNormalFrame();
  }
  resize();
  if (!doc.hidden && !reducedMotion) {
    scheduleAnimation();
  }

  const setState = (next: ParticleState): void => {
    if (disposed) return;
    if (next !== transition.targetState) {
      if (reducedMotion) {
        snapStateTransition(transition, next);
        listeningElapsedSeconds = 0;
        writeReducedFrame();
      } else {
        retargetStateTransition(transition, next);
        if (next === "listening") {
          listeningElapsedSeconds = 0;
        }
        scheduleAnimation();
      }
    }
    renderFrame();
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;

    stopAnimation();
    doc.removeEventListener("visibilitychange", handleVisibilityChange);
    win.removeEventListener("resize", resize);
    mediaQuery?.removeEventListener("change", handleReducedMotionChange);
    resizeObserver?.disconnect();

    scene.remove(points);
    geometry.dispose();
    material.dispose();
    renderer.dispose();
    if (typeof renderer.forceContextLoss === "function") {
      renderer.forceContextLoss();
    }

    const canvas = renderer.domElement;
    canvas.parentNode?.removeChild(canvas);
  };

  return { setState, dispose };
}
