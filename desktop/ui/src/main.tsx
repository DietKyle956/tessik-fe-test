import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { createMockHubHost } from "./dev/mockHubHost";
import { getMessage } from "./generated/messages";
import type { NotificationHost } from "./notifications/notificationHost";
import { createTauriNotificationHost } from "./notifications/tauriNotificationHost";
import { isTauriRuntime } from "./shell/zoom";
import { createTauriHubHost, type HubHost } from "./transport/hubHost";
import "./generated/tokens.css";
import "./styles.css";

document.title = getMessage("app.title");

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error('Unable to mount app: no element with id "root" was found.');
}

type DevHubGlobal = {
  __TESSIK_DEV_HUB_HOST__?: HubHost;
  __TESSIK_DEV_NOTIFICATION_HOST__?: NotificationHost;
};
// Dev-only injected hosts live on globalThis; single boundary read without a declared global augmentation.
const devGlobal = globalThis as unknown as DevHubGlobal;
const devHubHost = import.meta.env.DEV
  ? devGlobal.__TESSIK_DEV_HUB_HOST__
  : undefined;
const devMockHubHost =
  import.meta.env.DEV && !isTauriRuntime() ? createMockHubHost() : undefined;
const hubHost = devHubHost ?? devMockHubHost ?? createTauriHubHost();
const devNotificationHost = import.meta.env.DEV
  ? devGlobal.__TESSIK_DEV_NOTIFICATION_HOST__
  : undefined;
const notificationHost = devNotificationHost ?? createTauriNotificationHost();

createRoot(rootElement).render(
  <StrictMode>
    <App hubHost={hubHost} notificationHost={notificationHost} />
  </StrictMode>,
);
