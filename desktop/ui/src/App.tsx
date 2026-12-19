import { useEffect, useRef, useState } from "react";

import DemoChrome from "./DemoChrome";
import {
  createParticleDemo,
  type ParticleDemoController,
  type ParticleShape,
} from "./particles/engine";

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [controller, setController] = useState<ParticleDemoController | null>(null);
  const [shape, setShape] = useState<ParticleShape>("sphere");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const demo = createParticleDemo(container);
    setController(demo);

    return () => {
      demo.dispose();
      setController(null);
    };
  }, []);

  return (
    <div className="app">
      <div className="container" ref={containerRef} />
      <DemoChrome
        controller={controller}
        shape={shape}
        onShapeChange={setShape}
      />
    </div>
  );
}
