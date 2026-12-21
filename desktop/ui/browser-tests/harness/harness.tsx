import { createRoot } from "react-dom/client";

import {
  runBridgeProtocolSmoke,
  type BridgeProtocolReport,
} from "../../src/frames/bridgeRunner";
import {
  runContainmentCorpus,
  type ContainmentReport,
} from "../../src/frames/containmentRunner";

interface TessikHarness {
  ready: true;
  runContainment: () => Promise<ContainmentReport>;
  runBridge: () => Promise<BridgeProtocolReport>;
}

declare global {
  interface Window {
    __tessikHarness: TessikHarness;
  }
}

window.__tessikHarness = {
  ready: true,
  runContainment: () => runContainmentCorpus(),
  runBridge: () => runBridgeProtocolSmoke(),
};

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error(
    'Unable to mount harness: no element with id "root" was found.',
  );
}

createRoot(rootElement).render(
  <main>
    <p>Tessik browser verification harness</p>
  </main>,
);
