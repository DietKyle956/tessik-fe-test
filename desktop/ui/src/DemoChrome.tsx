import { useState, type ChangeEvent } from "react";

import type {
  ParticleDemoController,
  ParticleShape,
} from "./particles/engine";

const SHAPES: ReadonlyArray<{ value: ParticleShape; label: string }> = [
  { value: "sphere", label: "Sphere" },
  { value: "cube", label: "Cube" },
  { value: "torus", label: "Torus" },
  { value: "icosahedron", label: "Icosahedron" },
  { value: "teapot", label: "Teapot" },
  { value: "dna", label: "DNA" },
];

interface DemoChromeProps {
  controller: ParticleDemoController | null;
  shape: ParticleShape;
  onShapeChange: (shape: ParticleShape) => void;
}

export default function DemoChrome({
  controller,
  shape,
  onShapeChange,
}: DemoChromeProps) {
  const [particleSize, setParticleSize] = useState(0.035);
  const [rotationSpeed, setRotationSpeed] = useState(0.1);
  const [particleColor, setParticleColor] = useState(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue("--color-spice")
      .trim(),
  );
  const [bloomStrength, setBloomStrength] = useState(0.8);
  const [motionTrail, setMotionTrail] = useState(0.3);

  function handleShapeClick(nextShape: ParticleShape) {
    onShapeChange(nextShape);
    controller?.morphToShape(nextShape);
  }

  function handleParticleSizeChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.currentTarget.valueAsNumber;
    setParticleSize(value);
    controller?.setParticleSize(value);
  }

  function handleRotationSpeedChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.currentTarget.valueAsNumber;
    setRotationSpeed(value);
    controller?.setRotationSpeed(value);
  }

  function handleParticleColorChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.currentTarget.value;
    setParticleColor(value);
    controller?.setParticleColor(value);
  }

  function handleBloomStrengthChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.currentTarget.valueAsNumber;
    setBloomStrength(value);
    controller?.setBloomStrength(value);
  }

  function handleMotionTrailChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.currentTarget.valueAsNumber;
    setMotionTrail(value);
    controller?.setMotionTrail(value);
  }

  return (
    <>
      <div className="ui">
        <div className="title">Shape Morpher</div>
        {SHAPES.map(({ value, label }) => {
          const active = shape === value;
          return (
            <button
              key={value}
              type="button"
              className={active ? "button active" : "button"}
              aria-pressed={active}
              onClick={() => handleShapeClick(value)}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="controls">
        <div className="control-group">
          <div className="slider-container">
            <label htmlFor="particle-size">
              Particle Size: <span>{particleSize.toFixed(3)}</span>
            </label>
            <input
              id="particle-size"
              type="range"
              min={0.01}
              max={0.1}
              step={0.001}
              value={particleSize}
              onChange={handleParticleSizeChange}
            />
          </div>
          <div className="slider-container">
            <label htmlFor="rotation-speed">
              Rotation Speed: <span>{rotationSpeed.toFixed(2)}</span>
            </label>
            <input
              id="rotation-speed"
              type="range"
              min={0}
              max={0.5}
              step={0.01}
              value={rotationSpeed}
              onChange={handleRotationSpeedChange}
            />
          </div>
          <div className="slider-container">
            <label htmlFor="particle-color">Particle Color:</label>
            <input
              id="particle-color"
              type="color"
              value={particleColor}
              onChange={handleParticleColorChange}
            />
          </div>
        </div>
        <div className="control-group">
          <div className="slider-container">
            <label htmlFor="bloom-strength">
              Bloom Strength: <span>{bloomStrength.toFixed(1)}</span>
            </label>
            <input
              id="bloom-strength"
              type="range"
              min={0}
              max={2}
              step={0.1}
              value={bloomStrength}
              onChange={handleBloomStrengthChange}
            />
          </div>
          <div className="slider-container">
            <label htmlFor="motion-trail">
              Motion Trail: <span>{motionTrail.toFixed(2)}</span>
            </label>
            <input
              id="motion-trail"
              type="range"
              min={0}
              max={0.95}
              step={0.05}
              value={motionTrail}
              onChange={handleMotionTrailChange}
            />
          </div>
        </div>
      </div>

      <div className="info">
        Drag to rotate | Scroll to zoom | Double-click to reset view
      </div>
    </>
  );
}
