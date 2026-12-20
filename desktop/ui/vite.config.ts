import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { frameDevServer } from "./scripts/frameDevServer";

export default defineConfig({
  plugins: [react(), frameDevServer()],
});
