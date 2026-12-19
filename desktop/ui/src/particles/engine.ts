import * as THREE from "three";
import {
  createFibonacciSpherePositions,
  NUM_PARTICLES,
  SPHERE_RADIUS,
} from "./geometry";
import {
  approachIdleLooseness,
  createIdleMotionParams,
  IDLE_EASE_TIME_CONSTANT_SECONDS,
  writeIdlePositions,
} from "./idleMotion";
import { readParticleStageTokens } from "./stageTokens";
import type { ParticleState, ParticleStageController } from "./types";

const MAX_FRAME_DELTA_SECONDS = 0.1;

function targetLoosenessForState(state: ParticleState): number {
  return state === "idle" ? 1 : 0;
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

  const points = new THREE.Points(geometry, material);
  scene.add(points);

  const baseColor = new THREE.Color();
  const applyStateColor = (state: ParticleState): void => {
    baseColor.set(tokens.stateColors[state]);
    for (let i = 0; i < NUM_PARTICLES; i++) {
      const factor = brightness[i]!;
      const offset = i * 3;
      colorArray[offset] = Math.min(1, baseColor.r * factor);
      colorArray[offset + 1] = Math.min(1, baseColor.g * factor);
      colorArray[offset + 2] = Math.min(1, baseColor.b * factor);
    }
    colorAttribute.needsUpdate = true;
  };

  let currentState: ParticleState = options?.state ?? "idle";
  applyStateColor(currentState);

  let disposed = false;
  let rafId: number | null = null;
  let lastFrameTime: number | null = null;
  let viewportWidth = 0;
  let viewportHeight = 0;
  let elapsedSeconds = 0;
  let idleLooseness = 0;

  const updateIdlePositions = (): void => {
    writeIdlePositions(
      homePositions,
      idleParams,
      elapsedSeconds,
      idleLooseness,
      positionArray,
    );
    positionAttribute.needsUpdate = true;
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
    idleLooseness = approachIdleLooseness(
      idleLooseness,
      targetLoosenessForState(currentState),
      delta,
      IDLE_EASE_TIME_CONSTANT_SECONDS,
    );
    updateIdlePositions();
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
      idleLooseness = targetLoosenessForState(currentState);
      updateIdlePositions();
      renderFrame();
      return;
    }

    lastFrameTime = null;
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
    idleLooseness = targetLoosenessForState(currentState);
    elapsedSeconds = 0;
  }
  updateIdlePositions();
  resize();
  if (!doc.hidden && !reducedMotion) {
    scheduleAnimation();
  }

  const setState = (next: ParticleState): void => {
    if (disposed) return;
    currentState = next;
    applyStateColor(currentState);
    if (reducedMotion) {
      idleLooseness = targetLoosenessForState(currentState);
      updateIdlePositions();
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
