import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { frameDevServer } from "./frameDevServer";

const harnessRoot = fileURLToPath(
  new URL("../browser-tests/harness", import.meta.url),
);
const outDir = fileURLToPath(
  new URL("../dist-browser-tests", import.meta.url),
);

export default defineConfig({
  root: harnessRoot,
  base: "/",
  plugins: [react(), frameDevServer()],
  build: {
    outDir,
    emptyOutDir: true,
  },
});
