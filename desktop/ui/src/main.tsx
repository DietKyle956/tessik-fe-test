import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { getMessage } from "./generated/messages";
import "./generated/tokens.css";
import "./styles.css";

document.title = getMessage("app.title");

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error('Unable to mount app: no element with id "root" was found.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
