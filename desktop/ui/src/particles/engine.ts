import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { GammaCorrectionShader } from "three/addons/shaders/GammaCorrectionShader.js";
import {
  createFibonacciSpherePositions,
  createShapeTargets,
  NUM_PARTICLES,
  SPHERE_RADIUS,
} from "./geometry";
import type { ParticleDemoController, ParticleShape } from "./types";

export type { ParticleDemoController, ParticleShape } from "./types";
export { PARTICLE_SHAPES } from "./types";

interface ParticleParams {
  particleSize: number;
  particleColor: number;
  rotationSpeed: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  ambientLightIntensity: number;
  directionalLightIntensity: number;
  motionTrail: number;
}

const ANIMATION_DURATION = 1.5;

export function createParticleDemo(
  container: HTMLElement,
): ParticleDemoController {
  const params: ParticleParams = {
    particleSize: 0.035,
    particleColor: 0xff5900,
    rotationSpeed: 0.1,
    bloomStrength: 0.8,
    bloomRadius: 0.5,
    bloomThreshold: 0.85,
    ambientLightIntensity: 0.7,
    directionalLightIntensity: 1,
    motionTrail: 0.3,
  };

  function getContainerSize(): { width: number; height: number } {
    const width = container.clientWidth || window.innerWidth || 1;
    const height = container.clientHeight || window.innerHeight || 1;
    return { width, height };
  }

  const initialSize = getContainerSize();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050505);
  scene.fog = new THREE.Fog(0x050505, 10, 50);

  const camera = new THREE.PerspectiveCamera(
    60,
    initialSize.width / initialSize.height,
    0.1,
    1000,
  );
  camera.position.z = 5;

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(initialSize.width, initialSize.height);
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  container.appendChild(renderer.domElement);

  const trailScene = new THREE.Scene();
  const trailCamera = camera.clone();
  const trailTexture = new THREE.WebGLRenderTarget(
    initialSize.width,
    initialSize.height,
    {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
    },
  );

  const ambientLight = new THREE.AmbientLight(
    0xffffff,
    params.ambientLightIntensity,
  );
  scene.add(ambientLight);

  const directionalLight = new THREE.DirectionalLight(
    0xffffff,
    params.directionalLightIntensity,
  );
  directionalLight.position.set(1, 3, 2);
  directionalLight.castShadow = true;
  scene.add(directionalLight);

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(initialSize.width, initialSize.height),
    params.bloomStrength,
    params.bloomRadius,
    params.bloomThreshold,
  );
  composer.addPass(bloomPass);

  const gammaCorrectionPass = new ShaderPass(GammaCorrectionShader);
  composer.addPass(gammaCorrectionPass);

  const trailComposer = new EffectComposer(renderer, trailTexture);
  const trailRenderPass = new RenderPass(trailScene, trailCamera);
  trailComposer.addPass(trailRenderPass);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.rotateSpeed = 0.5;
  controls.minDistance = 2;
  controls.maxDistance = 10;

  controls.addEventListener("start", () => {
    document.body.style.cursor = "grabbing";
  });
  controls.addEventListener("end", () => {
    document.body.style.cursor = "grab";
  });

  const positionsArray = createFibonacciSpherePositions(
    NUM_PARTICLES,
    SPHERE_RADIUS,
  );
  const colorsArray = new Float32Array(NUM_PARTICLES * 3);
  const sizesArray = new Float32Array(NUM_PARTICLES);
  let targetPositions: Float32Array = new Float32Array(positionsArray);

  const particleGeometry = new THREE.BufferGeometry();
  const positionAttribute = new THREE.BufferAttribute(positionsArray, 3);
  const colorAttribute = new THREE.BufferAttribute(colorsArray, 3);
  const sizeAttribute = new THREE.BufferAttribute(sizesArray, 1);
  particleGeometry.setAttribute("position", positionAttribute);
  particleGeometry.setAttribute("color", colorAttribute);
  particleGeometry.setAttribute("size", sizeAttribute);

  const particleMaterial = new THREE.PointsMaterial({
    size: params.particleSize,
    vertexColors: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    transparent: true,
    opacity: 0.9,
    sizeAttenuation: true,
  });

  const particleSystem = new THREE.Points(particleGeometry, particleMaterial);
  scene.add(particleSystem);

  const trailParticles = particleSystem.clone();
  trailScene.add(trailParticles);

  const trailMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      opacity: { value: 0.9 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float opacity;
      varying vec2 vUv;
      void main() {
        vec4 texel = texture2D(tDiffuse, vUv);
        gl_FragColor = opacity * texel;
      }
    `,
  });

  const trailPass = new ShaderPass(trailMaterial);
  trailPass.renderToScreen = true;
  composer.addPass(trailPass);

  const tempColor = new THREE.Color();
  const clock = new THREE.Clock();
  let animationProgress = 1;
  let disposed = false;
  let rafId = 0;

  function updateParticleSystem(): void {
    if (disposed) {
      return;
    }

    for (let i = 0; i < NUM_PARTICLES; i++) {
      tempColor.setHex(params.particleColor);
      tempColor.offsetHSL(0, 0, (Math.random() - 0.5) * 0.5);
      colorsArray[i * 3] = tempColor.r;
      colorsArray[i * 3 + 1] = tempColor.g;
      colorsArray[i * 3 + 2] = tempColor.b;

      sizesArray[i] = params.particleSize * (0.8 + Math.random() * 0.4);
    }

    colorAttribute.needsUpdate = true;
    sizeAttribute.needsUpdate = true;
    particleMaterial.size = params.particleSize;
  }

  function morphToShape(shape: ParticleShape): void {
    if (disposed) {
      return;
    }

    targetPositions = createShapeTargets(shape, NUM_PARTICLES);
    animationProgress = 0;
  }

  function onWindowResize(): void {
    if (disposed) {
      return;
    }

    const { width, height } = getContainerSize();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    composer.setSize(width, height);
    trailTexture.setSize(width, height);
    trailComposer.setSize(width, height);
  }

  function onDoubleClick(): void {
    if (disposed) {
      return;
    }

    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
    controls.reset();
  }

  function animate(): void {
    if (disposed) {
      return;
    }

    rafId = requestAnimationFrame(animate);

    const delta = clock.getDelta();
    particleSystem.rotation.y += delta * params.rotationSpeed;

    if (animationProgress < 1) {
      animationProgress += delta / ANIMATION_DURATION;
      animationProgress = Math.min(animationProgress, 1);

      const morphFactor = delta / ANIMATION_DURATION;
      for (let i = 0; i < NUM_PARTICLES * 3; i++) {
        positionsArray[i] =
          positionsArray[i]! +
          (targetPositions[i]! - positionsArray[i]!) * morphFactor;
      }
      positionAttribute.needsUpdate = true;
    }

    renderer.setRenderTarget(trailTexture);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);

    controls.update();
    composer.render();
  }

  function setParticleSize(size: number): void {
    if (disposed) {
      return;
    }

    params.particleSize = size;
    updateParticleSystem();
  }

  function setRotationSpeed(speed: number): void {
    if (disposed) {
      return;
    }

    params.rotationSpeed = speed;
  }

  function setParticleColor(hex: string): void {
    if (disposed) {
      return;
    }

    params.particleColor = new THREE.Color(hex).getHex();
    updateParticleSystem();
  }

  function setBloomStrength(strength: number): void {
    if (disposed) {
      return;
    }

    params.bloomStrength = strength;
    bloomPass.strength = strength;
  }

  function setMotionTrail(trail: number): void {
    if (disposed) {
      return;
    }

    params.motionTrail = trail;
  }

  function dispose(): void {
    if (disposed) {
      return;
    }

    disposed = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener("resize", onWindowResize, false);
    renderer.domElement.removeEventListener("dblclick", onDoubleClick);
    controls.dispose();

    scene.clear();
    trailScene.clear();
    particleGeometry.dispose();
    particleMaterial.dispose();
    trailMaterial.dispose();

    const disposePasses = (targetComposer: EffectComposer): void => {
      for (const pass of targetComposer.passes) {
        const maybeDisposable = pass as unknown as { dispose?: () => void };
        if (typeof maybeDisposable.dispose === "function") {
          maybeDisposable.dispose();
        }
      }
    };

    disposePasses(trailComposer);
    trailComposer.dispose();
    trailTexture.dispose();

    disposePasses(composer);
    composer.dispose();

    renderer.dispose();

    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    } else if (renderer.domElement.parentNode !== null) {
      renderer.domElement.remove();
    }
  }

  updateParticleSystem();
  window.addEventListener("resize", onWindowResize, false);
  renderer.domElement.addEventListener("dblclick", onDoubleClick);
  morphToShape("sphere");
  animate();

  return {
    setParticleSize,
    setRotationSpeed,
    setParticleColor,
    setBloomStrength,
    setMotionTrail,
    morphToShape,
    dispose,
  };
}
