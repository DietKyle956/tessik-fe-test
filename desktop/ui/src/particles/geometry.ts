import * as THREE from "three";
import { TeapotGeometry } from "three/addons/geometries/TeapotGeometry.js";
import type { ParticleShape } from "./types";

export const NUM_PARTICLES = 25000;
export const SPHERE_RADIUS = 1.5;

export function createFibonacciSpherePositions(
  count: number,
  radius: number,
): Float32Array {
  const positions = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const phi = Math.acos(-1 + (2 * i) / count);
    const theta = Math.sqrt(count * Math.PI) * phi;
    const x = Math.sin(phi) * Math.cos(theta);
    const y = Math.sin(phi) * Math.sin(theta);
    const z = Math.cos(phi);

    positions[i * 3] = x * radius;
    positions[i * 3 + 1] = y * radius;
    positions[i * 3 + 2] = z * radius;
  }

  return positions;
}

function createDnaVertices(): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  const numPoints = 100;
  const radius = 1;
  const height = 3;
  const turns = 2;

  for (let i = 0; i < numPoints; i++) {
    const t = (i / numPoints) * Math.PI * 2 * turns;
    const x = Math.cos(t) * radius;
    const y = (i / numPoints) * height - height / 2;
    const z = Math.sin(t) * radius;
    points.push(new THREE.Vector3(x, y, z));

    const offset = Math.PI;
    const x2 = Math.cos(t + offset) * radius;
    const z2 = Math.sin(t + offset) * radius;
    points.push(new THREE.Vector3(x2, y, z2));
  }

  return points;
}

function createShapeGeometry(shape: Exclude<ParticleShape, "dna">): THREE.BufferGeometry {
  switch (shape) {
    case "sphere":
      return new THREE.SphereGeometry(SPHERE_RADIUS, 64, 64);
    case "cube":
      return new THREE.BoxGeometry(2.2, 2.2, 2.2);
    case "torus":
      return new THREE.TorusGeometry(1.2, 0.4, 32, 200);
    case "icosahedron":
      return new THREE.IcosahedronGeometry(1.7, 3);
    case "teapot":
      return new TeapotGeometry(1.2, 16);
    default: {
      const exhaustive: never = shape;
      throw new Error(`Unsupported particle shape: ${String(exhaustive)}`);
    }
  }
}

function createTargetVertices(shape: ParticleShape): THREE.Vector3[] {
  if (shape === "dna") {
    return createDnaVertices();
  }

  const geometry = createShapeGeometry(shape);
  try {
    geometry.computeVertexNormals();
    const positionAttribute = geometry.getAttribute("position");
    const vertices: THREE.Vector3[] = [];

    for (let i = 0; i < positionAttribute.count; i++) {
      vertices.push(
        new THREE.Vector3(
          positionAttribute.getX(i),
          positionAttribute.getY(i),
          positionAttribute.getZ(i),
        ),
      );
    }

    return vertices;
  } finally {
    geometry.dispose();
  }
}

export function createShapeTargets(
  shape: ParticleShape,
  count: number,
): Float32Array {
  const vertices = createTargetVertices(shape);
  if (vertices.length === 0) {
    throw new Error(`Particle shape "${shape}" produced no vertices`);
  }

  const targets = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const vertex = vertices[i % vertices.length]!;
    targets[i * 3] = vertex.x;
    targets[i * 3 + 1] = vertex.y;
    targets[i * 3 + 2] = vertex.z;
  }

  return targets;
}
