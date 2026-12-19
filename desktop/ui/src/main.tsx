import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import "./generated/tokens.css";
import "./styles.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error('Unable to mount app: no element with id "root" was found.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
