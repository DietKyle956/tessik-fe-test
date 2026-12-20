import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { getMessage } from "./generated/messages";
import { createTauriHubHost, type HubHost } from "./transport/hubHost";
import "./generated/tokens.css";
import "./styles.css";

document.title = getMessage("app.title");

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error('Unable to mount app: no element with id "root" was found.');
}

type DevHubGlobal = { __TESSIK_DEV_HUB_HOST__?: HubHost };
// Dev-only injected host lives on globalThis; single boundary read without a declared global augmentation.
const devGlobal = globalThis as unknown as DevHubGlobal;
const devHubHost = import.meta.env.DEV
  ? devGlobal.__TESSIK_DEV_HUB_HOST__
  : undefined;
const hubHost = devHubHost ?? createTauriHubHost();

createRoot(rootElement).render(
  <StrictMode>
    <App hubHost={hubHost} />
  </StrictMode>,
);
