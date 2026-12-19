import { useState, type ChangeEvent } from "react";

import { formatMessage, type MessageId } from "./generated/messages";
import { formatNumber } from "./lib/format";
import type {
  ParticleDemoController,
  ParticleShape,
} from "./particles/engine";

const SHAPES: ReadonlyArray<{ value: ParticleShape; messageId: MessageId }> = [
  { value: "sphere", messageId: "demo.shapes.sphere" },
  { value: "cube", messageId: "demo.shapes.cube" },
  { value: "torus", messageId: "demo.shapes.torus" },
  { value: "icosahedron", messageId: "demo.shapes.icosahedron" },
  { value: "teapot", messageId: "demo.shapes.teapot" },
  { value: "dna", messageId: "demo.shapes.dna" },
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
        <div className="title">{formatMessage("demo.title")}</div>
        {SHAPES.map(({ value, messageId }) => {
          const active = shape === value;
          return (
            <button
              key={value}
              type="button"
              className={active ? "button active" : "button"}
              aria-pressed={active}
              onClick={() => handleShapeClick(value)}
            >
              {formatMessage(messageId)}
            </button>
          );
        })}
      </div>

      <div className="controls">
        <div className="control-group">
          <div className="slider-container">
            <label htmlFor="particle-size">
              {formatMessage("demo.controls.particleSize", {
                value: formatNumber(particleSize, undefined, {
                  minimumFractionDigits: 3,
                  maximumFractionDigits: 3,
                }),
              })}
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
              {formatMessage("demo.controls.rotationSpeed", {
                value: formatNumber(rotationSpeed, undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                }),
              })}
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
            <label htmlFor="particle-color">
              {formatMessage("demo.controls.particleColor")}
            </label>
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
              {formatMessage("demo.controls.bloomStrength", {
                value: formatNumber(bloomStrength, undefined, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                }),
              })}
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
              {formatMessage("demo.controls.motionTrail", {
                value: formatNumber(motionTrail, undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                }),
              })}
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

      <div className="info">{formatMessage("demo.hint")}</div>
    </>
  );
}
