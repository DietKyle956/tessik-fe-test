import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";

const SYSTEM_CHROMIUM_CANDIDATES = [
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
];

function resolveExecutablePath(): string | undefined {
  const configured = process.env.TESSIK_CHROMIUM_PATH;
  if (configured !== undefined && configured.trim().length > 0) {
    return configured;
  }
  for (const candidate of SYSTEM_CHROMIUM_CANDIDATES) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export async function launchBrowser(): Promise<Browser> {
  const executablePath = resolveExecutablePath();
  const args = ["--no-sandbox", "--disable-dev-shm-usage"];
  if (executablePath !== undefined) {
    return await chromium.launch({ headless: true, executablePath, args });
  }
  return await chromium.launch({ headless: true, args });
}
