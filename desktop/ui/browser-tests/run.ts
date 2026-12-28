import { readFile } from "node:fs/promises";
import * as net from "node:net";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import type { PreviewServer } from "vite";
import type { Browser } from "playwright";
import { createAppOpener } from "./lib/appFixture";
import { launchBrowser } from "./lib/browser";
import type {
  BrowserSuite,
  BrowserSuiteContext,
  SuiteReport,
} from "./lib/types";
import { particleSuite } from "./suites/particles";
import { accessibilitySuite } from "./suites/accessibility";
import { notificationSuite } from "./suites/notifications";
import { containmentBridgeSuite } from "./suites/containmentBridge";
import { navigationSuite } from "./suites/navigation";
import { layoutSuite } from "./suites/layout";
import { settingsSuite } from "./suites/settings";
import { settingsDestinationSuite } from "./suites/settingsDestination";
import { conversationSuite } from "./suites/conversation";
import { paletteSuite } from "./suites/palette";
import { settleGateSuite } from "./suites/settleGate";
import { controlBoundarySuite } from "./suites/borderContrast";
import { targetSizesSuite } from "./suites/targetSizes";
import { activityAffordanceSuite } from "./suites/activityAffordance";
import { cardConversationMetadataSuite } from "./suites/cardConversationMetadata";
import { expandedCardDecisionSuite } from "./suites/expandedCardDecision";
import { cardFindScopeSuite } from "./suites/cardFindScope";
import { chromeStatusSuite } from "./suites/chromeStatus";
import { narrowModalStackSuite } from "./suites/narrowModalStack";
import { speakershipSuite } from "./suites/speakership";
import { taskDetailLayoutSuite } from "./suites/taskDetailLayout";

const uiRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const appConfig = path.join(uiRoot, "vite.config.ts");
const harnessConfig = path.join(
  uiRoot,
  "scripts/browser-harness.vite.config.ts",
);

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function allocateFreePorts(count: number): Promise<number[]> {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`Invalid port count: ${String(count)}`);
  }

  const servers = await Promise.all(
    Array.from({ length: count }, () => listenOnEphemeralPort()),
  );

  try {
    return servers.map((server) => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        throw new Error("Failed to allocate a loopback port");
      }
      return address.port;
    });
  } finally {
    await Promise.all(servers.map((server) => closeNetServer(server)));
  }
}

function listenOnEphemeralPort(): Promise<net.Server> {
  const { promise, resolve, reject } = Promise.withResolvers<net.Server>();
  const server = net.createServer();
  server.unref();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    server.removeListener("error", reject);
    resolve(server);
  });
  return promise;
}

function closeNetServer(server: net.Server): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  server.close(() => resolve());
  return promise;
}

function resolvePreviewUrl(server: PreviewServer, port: number): string {
  const local = server.resolvedUrls?.local;
  const first = local !== undefined && local.length > 0 ? local[0] : undefined;
  const url = first !== undefined && first.length > 0
    ? first
    : `http://127.0.0.1:${port}/`;
  return url.endsWith("/") ? url : `${url}/`;
}

async function closePreviewServer(server: PreviewServer): Promise<void> {
  if (typeof server.close === "function") {
    await server.close();
    return;
  }

  const httpServer: PreviewServer["httpServer"] | null = server.httpServer;
  if (httpServer !== null) {
    const { promise, resolve } = Promise.withResolvers<void>();
    httpServer.close(() => resolve());
    await promise;
  }
}

async function main(): Promise<number> {
  await build({ root: uiRoot, logLevel: "warn" });
  await build({ configFile: harnessConfig, logLevel: "warn" });

  const [appPort, harnessPort] = await allocateFreePorts(2);

  let appPreview: PreviewServer | null = null;
  let harnessPreview: PreviewServer | null = null;
  let browser: Browser | null = null;

  try {
    appPreview = await preview({
      root: uiRoot,
      configFile: appConfig,
      preview: { host: "127.0.0.1", port: appPort, strictPort: true },
      logLevel: "warn",
    });
    harnessPreview = await preview({
      configFile: harnessConfig,
      preview: { host: "127.0.0.1", port: harnessPort, strictPort: true },
      logLevel: "warn",
    });

    const appUrl = resolvePreviewUrl(appPreview, appPort);
    const harnessUrl = resolvePreviewUrl(harnessPreview, harnessPort);

    const axeSource = await readFile(
      path.join(uiRoot, "node_modules/axe-core/axe.min.js"),
      "utf8",
    );

    browser = await launchBrowser();

    const log = (message: string): void => {
      console.log(`[browser] ${message}`);
    };

    const context: BrowserSuiteContext = {
      browser,
      appUrl,
      harnessUrl,
      axeSource,
      log,
      openApp: createAppOpener(appUrl, browser),
    };

    const allSuites: BrowserSuite[] = [
      particleSuite,
      accessibilitySuite,
      notificationSuite,
      containmentBridgeSuite,
      navigationSuite,
      layoutSuite,
      settingsSuite,
      settingsDestinationSuite,
      conversationSuite,
      paletteSuite,
      settleGateSuite,
      controlBoundarySuite,
      targetSizesSuite,
      activityAffordanceSuite,
      cardConversationMetadataSuite,
      expandedCardDecisionSuite,
      cardFindScopeSuite,
      chromeStatusSuite,
      narrowModalStackSuite,
      speakershipSuite,
      taskDetailLayoutSuite,
    ];

    const filter = process.env.TESSIK_BROWSER_SUITE?.trim();
    const suites =
      filter !== undefined && filter.length > 0
        ? allSuites.filter((suite) => suite.name === filter)
        : allSuites;

    if (suites.length === 0) {
      const available = allSuites.map((suite) => suite.name).join(", ");
      throw new Error(
        `No browser suite matches TESSIK_BROWSER_SUITE="${filter ?? ""}". Available suites: ${available}`,
      );
    }

    const reports: SuiteReport[] = [];
    for (const suite of suites) {
      log(`suite start: ${suite.name}`);
      let report: SuiteReport;
      try {
        report = await suite.run(context);
      } catch (error) {
        report = {
          name: suite.name,
          checks: 1,
          passed: 0,
          failures: [`threw: ${describeError(error)}`],
        };
      }

      reports.push(report);
      for (const failure of report.failures) {
        log(`failure [${report.name}]: ${failure}`);
      }
      log(
        `suite end: ${suite.name} (${report.passed}/${report.checks} checks, ${report.failures.length} failures)`,
      );
    }

    let totalChecks = 0;
    let totalPassed = 0;
    const failures: string[] = [];

    console.log("browser:tests suites:");
    for (const report of reports) {
      totalChecks += report.checks;
      totalPassed += report.passed;
      const status = report.failures.length === 0 ? "ok" : "failed";
      console.log(
        `  ${report.name}: ${report.passed}/${report.checks} checks, ${status}`,
      );
      for (const failure of report.failures) {
        failures.push(`${report.name}: ${failure}`);
      }
    }

    if (failures.length === 0) {
      console.log(
        `browser:tests ok (${totalPassed}/${totalChecks} checks across ${reports.length} suites)`,
      );
      return 0;
    }

    console.log(
      `browser:tests failed (${totalPassed}/${totalChecks} checks across ${reports.length} suites)`,
    );
    console.log("browser:tests failures:");
    for (const failure of failures) {
      console.log(`  - ${failure}`);
    }
    return 1;
  } finally {
    if (browser !== null) {
      try {
        await browser.close();
      } catch (error) {
        console.error(`[browser] failed to close browser: ${describeError(error)}`);
      }
    }

    if (harnessPreview !== null) {
      try {
        await closePreviewServer(harnessPreview);
      } catch (error) {
        console.error(
          `[browser] failed to close harness preview: ${describeError(error)}`,
        );
      }
    }

    if (appPreview !== null) {
      try {
        await closePreviewServer(appPreview);
      } catch (error) {
        console.error(`[browser] failed to close app preview: ${describeError(error)}`);
      }
    }
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`[browser] fatal: ${describeError(error)}`);
  process.exitCode = 1;
}
