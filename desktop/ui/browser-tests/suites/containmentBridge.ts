import type { BrowserContext } from "playwright";

import { createChecker } from "../lib/checks";
import type { BrowserSuite, BrowserSuiteContext, Checker } from "../lib/types";

interface ContainmentCaseResult {
  id: string;
  ok: boolean;
  checks: Record<string, boolean>;
  failures: string[];
}

interface ContainmentReport {
  ok: boolean;
  cases: ContainmentCaseResult[];
  checks: Record<string, boolean>;
  failures: string[];
}

interface BridgeProtocolReport {
  ok: boolean;
  checks: Record<string, boolean>;
  failures: string[];
}

interface HarnessApi {
  ready?: boolean;
  runContainment: () => Promise<ContainmentReport>;
  runBridge: () => Promise<BridgeProtocolReport>;
}

type HarnessWindow = Window & { __tessikHarness?: HarnessApi };

const HARNESS_LOAD_TIMEOUT_MS = 60_000;
const HARNESS_READY_TIMEOUT_MS = 60_000;

const EXPECTED_CONTAINMENT_CASE_IDS = [
  "data_only_markup",
  "scripted_marker",
  "held_probe",
  "network_attempts",
  "sandbox_probe",
  "unhashed_blocked",
] as const;

const REQUIRED_DATA_ONLY_CHECKS = [
  "data_only.handle",
  "data_only.ready",
  "data_only.sandbox_exact",
  "data_only.vehicle_srcdoc",
  "data_only.srcdoc_meta_document_id",
  "data_only.resize",
  "data_only.collect_prefilled",
  "data_only.set_theme",
  "data_only.watchdog_active",
  "data_only.unmount_clean",
  "data_only.no_page_errors",
] as const;

const REQUIRED_SCRIPTED_CHECKS = [
  "scripted.handle",
  "scripted.ready",
  "scripted.sandbox_exact",
  "scripted.vehicle_loopback",
  "scripted.loopback_url",
  "scripted.started",
  "scripted.theme",
  "scripted.find_marks",
  "scripted.action_approve",
  "scripted.action_effect_refused",
  "scripted.expand",
  "scripted.openers",
  "scripted.read_text",
  "scripted.key_offer",
  "scripted.collect",
  "scripted.watchdog_active",
  "scripted.unmount_clean",
  "scripted.no_page_errors",
] as const;

/**
 * Chromium logs CSP violations and blocked probe requests from the containment
 * corpus to the console as errors. These are expected negative-probe noise;
 * every other console error is treated as a harness failure.
 */
const EXPECTED_SECURITY_NOISE_PATTERNS: readonly RegExp[] = [
  /content security policy/i,
  /refused to (?:execute|evaluate|load|connect|send|apply|form|navigate|frame|open)/i,
  /net::ERR_BLOCKED_BY_CSP/i,
  /blocked script execution in .*sandboxed/i,
  /example\.invalid/i,
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isBooleanRecord(value: unknown): value is Record<string, boolean> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === "boolean")
  );
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((entry) => typeof entry === "string")
  );
}

function isContainmentCaseResult(
  value: unknown,
): value is ContainmentCaseResult {
  return (
    value !== null &&
    typeof value === "object" &&
    "id" in value &&
    typeof value.id === "string" &&
    "ok" in value &&
    typeof value.ok === "boolean" &&
    "checks" in value &&
    isBooleanRecord(value.checks) &&
    "failures" in value &&
    isStringArray(value.failures)
  );
}

function isContainmentReport(value: unknown): value is ContainmentReport {
  if (value === null || typeof value !== "object") return false;
  if (!("ok" in value) || typeof value.ok !== "boolean") return false;
  if (!("checks" in value) || !isBooleanRecord(value.checks)) return false;
  if (!("failures" in value) || !isStringArray(value.failures)) return false;
  if (!("cases" in value) || !Array.isArray(value.cases)) return false;
  const cases: unknown[] = value.cases;
  return cases.every(isContainmentCaseResult);
}

function isBridgeProtocolReport(
  value: unknown,
): value is BridgeProtocolReport {
  return (
    value !== null &&
    typeof value === "object" &&
    "ok" in value &&
    typeof value.ok === "boolean" &&
    "checks" in value &&
    isBooleanRecord(value.checks) &&
    "failures" in value &&
    isStringArray(value.failures)
  );
}

function describeValue(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  try {
    const serialized = JSON.stringify(value);
    if (serialized !== undefined) {
      return serialized.length > 400
        ? `${serialized.slice(0, 400)}...`
        : serialized;
    }
  } catch {
    // Fall through to String() for unserializable values.
  }
  return String(value);
}

function formatFailures(failures: readonly string[]): string {
  return failures.length === 0 ? "none" : failures.join(" | ");
}

function validateContainmentReport(
  checker: Checker,
  report: ContainmentReport,
  log: (message: string) => void,
): void {
  checker.check(
    "containment.ok",
    report.ok === true,
    `report.ok=${String(report.ok)}; failures: ${formatFailures(report.failures)}`,
  );
  checker.check(
    "containment.failures_empty",
    report.failures.length === 0,
    `failures (${report.failures.length}): ${formatFailures(report.failures)}`,
  );
  checker.check(
    "containment.cases_count",
    report.cases.length >= EXPECTED_CONTAINMENT_CASE_IDS.length,
    `expected at least ${EXPECTED_CONTAINMENT_CASE_IDS.length} containment cases, got ${report.cases.length}`,
  );

  const reportCheckCount = Object.keys(report.checks).length;
  const caseCheckCount = report.cases.reduce(
    (total, caseResult) => total + Object.keys(caseResult.checks).length,
    0,
  );
  log(
    `containment-bridge: containment report checks=${reportCheckCount}, case checks=${caseCheckCount}, cases=${report.cases.length}`,
  );
  checker.check(
    "containment.checks_recorded",
    reportCheckCount > 0,
    `expected report.checks to record at least one check, got ${reportCheckCount}`,
  );
  checker.check(
    "containment.browser_environment",
    report.checks.browser_environment !== false,
    `report.checks.browser_environment=${String(
      report.checks.browser_environment,
    )}; failures: ${formatFailures(report.failures)}`,
  );

  const failedReportChecks = Object.entries(report.checks)
    .filter(([, passed]) => passed !== true)
    .map(([name]) => name);
  checker.check(
    "containment.report_checks_all_true",
    failedReportChecks.length === 0,
    `false report checks (${failedReportChecks.length}): ${failedReportChecks.join(", ")}`,
  );

  const casesNotOk = report.cases.filter(
    (caseResult) => caseResult.ok !== true,
  );
  checker.check(
    "containment.cases_ok",
    report.cases.length > 0 && casesNotOk.length === 0,
    `cases with ok !== true: ${
      casesNotOk.length === 0
        ? "none"
        : casesNotOk
            .map(
              (caseResult) =>
                `${caseResult.id} (failures: ${formatFailures(caseResult.failures)})`,
            )
            .join(" | ")
    }`,
  );

  const casesWithFailures = report.cases.filter(
    (caseResult) => caseResult.failures.length > 0,
  );
  checker.check(
    "containment.cases_failures_empty",
    report.cases.length > 0 && casesWithFailures.length === 0,
    `cases with failures (${casesWithFailures.length}): ${
      casesWithFailures.length === 0
        ? "none"
        : casesWithFailures
            .map(
              (caseResult) =>
                `${caseResult.id}: ${formatFailures(caseResult.failures)}`,
            )
            .join(" | ")
    }`,
  );

  const casesWithEmptyChecks = report.cases
    .filter((caseResult) => Object.keys(caseResult.checks).length === 0)
    .map((caseResult) => caseResult.id);
  const failedCaseChecks = report.cases.flatMap((caseResult) =>
    Object.entries(caseResult.checks)
      .filter(([, passed]) => passed !== true)
      .map(([name]) => `${caseResult.id}.${name}`),
  );
  checker.check(
    "containment.case_checks_all_true",
    casesWithEmptyChecks.length === 0 && failedCaseChecks.length === 0,
    `cases without checks: ${
      casesWithEmptyChecks.length === 0 ? "none" : casesWithEmptyChecks.join(", ")
    }; false case checks: ${
      failedCaseChecks.length === 0 ? "none" : failedCaseChecks.join(", ")
    }`,
  );

  const caseIds = new Set(report.cases.map((caseResult) => caseResult.id));
  const missingCaseIds = EXPECTED_CONTAINMENT_CASE_IDS.filter(
    (id) => !caseIds.has(id),
  );
  checker.check(
    "containment.expected_case_ids",
    missingCaseIds.length === 0,
    `missing expected case ids: ${
      missingCaseIds.length === 0 ? "none" : missingCaseIds.join(", ")
    }; observed: ${
      caseIds.size === 0 ? "none" : Array.from(caseIds).join(", ")
    }`,
  );
}

function validateBridgeReport(
  checker: Checker,
  report: BridgeProtocolReport,
  log: (message: string) => void,
): void {
  checker.check(
    "bridge.ok",
    report.ok === true,
    `report.ok=${String(report.ok)}; failures: ${formatFailures(report.failures)}`,
  );
  checker.check(
    "bridge.failures_empty",
    report.failures.length === 0,
    `failures (${report.failures.length}): ${formatFailures(report.failures)}`,
  );

  const bridgeCheckCount = Object.keys(report.checks).length;
  log(`containment-bridge: bridge report checks=${bridgeCheckCount}`);
  checker.check(
    "bridge.checks_recorded",
    bridgeCheckCount > 0,
    `expected bridge report checks to contain at least one entry, got ${bridgeCheckCount}`,
  );

  const failedChecks = Object.entries(report.checks)
    .filter(([, passed]) => passed !== true)
    .map(([name]) => name);
  checker.check(
    "bridge.checks_all_true",
    bridgeCheckCount > 0 && failedChecks.length === 0,
    `false/missing bridge checks (${failedChecks.length}): ${
      failedChecks.length === 0 ? "none" : failedChecks.join(", ")
    }; failures: ${formatFailures(report.failures)}`,
  );

  const dataOnlyKeys = Object.keys(report.checks).filter((key) =>
    key.startsWith("data_only."),
  );
  const dataOnlyMissingOrFalse = REQUIRED_DATA_ONLY_CHECKS.filter(
    (key) => report.checks[key] !== true,
  );
  checker.check(
    "bridge.data_only_section",
    dataOnlyKeys.length > 0 && dataOnlyMissingOrFalse.length === 0,
    `data_only checks=${dataOnlyKeys.length}; missing/false required checks: ${
      dataOnlyMissingOrFalse.length === 0
        ? "none"
        : dataOnlyMissingOrFalse.join(", ")
    }; failures: ${formatFailures(report.failures)}`,
  );

  const scriptedKeys = Object.keys(report.checks).filter((key) =>
    key.startsWith("scripted."),
  );
  const scriptedMissingOrFalse = REQUIRED_SCRIPTED_CHECKS.filter(
    (key) => report.checks[key] !== true,
  );
  checker.check(
    "bridge.scripted_section",
    scriptedKeys.length > 0 && scriptedMissingOrFalse.length === 0,
    `scripted checks=${scriptedKeys.length}; missing/false required checks: ${
      scriptedMissingOrFalse.length === 0
        ? "none"
        : scriptedMissingOrFalse.join(", ")
    }; failures: ${formatFailures(report.failures)}`,
  );
}

export const containmentBridgeSuite: BrowserSuite = {
  name: "containment-bridge",
  async run(suiteContext: BrowserSuiteContext) {
    const checker = createChecker("containment-bridge");
    let pageContext: BrowserContext | null = null;

    try {
      pageContext = await suiteContext.browser.newContext({
        viewport: { width: 1280, height: 800 },
        colorScheme: "dark",
      });
      const page = await pageContext.newPage();
      const pageErrors: string[] = [];
      const consoleErrors: string[] = [];

      page.on("pageerror", (error) => {
        pageErrors.push(
          error instanceof Error ? error.message : String(error),
        );
      });
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        const text = message.text();
        const url = message.location().url;
        consoleErrors.push(url.length > 0 ? `${text} [${url}]` : text);
      });

      let loadError: string | null = null;
      try {
        await page.goto(suiteContext.harnessUrl, {
          waitUntil: "load",
          timeout: HARNESS_LOAD_TIMEOUT_MS,
        });
      } catch (error) {
        loadError = errorMessage(error);
      }
      checker.check(
        "harness.load",
        loadError === null,
        loadError ?? `page.goto failed for ${suiteContext.harnessUrl}`,
      );

      let harnessReady = false;
      let readyFailureDetail = "";
      if (loadError === null) {
        try {
          await page.waitForFunction(
            () => {
              // Harness page contract exposes its readiness on window.
              const harnessWindow = window as unknown as HarnessWindow;
              return harnessWindow.__tessikHarness?.ready === true;
            },
            undefined,
            { timeout: HARNESS_READY_TIMEOUT_MS },
          );
          harnessReady = true;
        } catch (error) {
          readyFailureDetail = `window.__tessikHarness.ready was not true within ${HARNESS_READY_TIMEOUT_MS}ms: ${errorMessage(error)}`;
        }
      } else {
        readyFailureDetail = `skipped because page load failed: ${loadError}`;
      }
      checker.check("harness.ready", harnessReady, readyFailureDetail);

      if (harnessReady) {
        try {
          const containmentRaw: unknown = await page.evaluate(() => {
            // Harness page contract exposes its runners on window.
            const harnessWindow = window as unknown as HarnessWindow;
            return harnessWindow.__tessikHarness?.runContainment();
          });
          if (isContainmentReport(containmentRaw)) {
            validateContainmentReport(
              checker,
              containmentRaw,
              suiteContext.log,
            );
          } else {
            checker.fail(
              "containment.report_shape",
              `runContainment returned an unexpected value: ${describeValue(containmentRaw)}`,
            );
          }
        } catch (error) {
          checker.fail("containment.evaluate", errorMessage(error));
        }

        try {
          const bridgeRaw: unknown = await page.evaluate(() => {
            // Harness page contract exposes its runners on window.
            const harnessWindow = window as unknown as HarnessWindow;
            return harnessWindow.__tessikHarness?.runBridge();
          });
          if (isBridgeProtocolReport(bridgeRaw)) {
            validateBridgeReport(checker, bridgeRaw, suiteContext.log);
          } else {
            checker.fail(
              "bridge.report_shape",
              `runBridge returned an unexpected value: ${describeValue(bridgeRaw)}`,
            );
          }
        } catch (error) {
          checker.fail("bridge.evaluate", errorMessage(error));
        }
      } else {
        checker.fail(
          "containment.evaluate",
          "skipped: harness page was not ready",
        );
        checker.fail("bridge.evaluate", "skipped: harness page was not ready");
      }

      const expectedNoise: string[] = [];
      const unexpectedConsoleErrors: string[] = [];
      for (const message of consoleErrors) {
        const isExpectedNoise = EXPECTED_SECURITY_NOISE_PATTERNS.some(
          (pattern) => pattern.test(message),
        );
        if (isExpectedNoise) {
          expectedNoise.push(message);
        } else {
          unexpectedConsoleErrors.push(message);
        }
      }
      checker.check(
        "harness.page_errors_empty",
        pageErrors.length === 0,
        `page errors (${pageErrors.length}): ${
          pageErrors.length === 0 ? "none" : pageErrors.join(" | ")
        }`,
      );
      checker.check(
        "harness.console_errors_empty",
        unexpectedConsoleErrors.length === 0,
        `unexpected console errors (${unexpectedConsoleErrors.length}): ${
          unexpectedConsoleErrors.length === 0
            ? "none"
            : unexpectedConsoleErrors.join(" | ")
        }; ignored expected security noise (${expectedNoise.length}): ${
          expectedNoise.length === 0
            ? "none"
            : expectedNoise.slice(0, 5).join(" | ")
        }`,
      );
    } catch (error) {
      checker.fail("containment-bridge.error", errorMessage(error));
    } finally {
      if (pageContext !== null) {
        try {
          await pageContext.close();
        } catch {
          // Context teardown must not mask suite results.
        }
      }
    }

    return checker.report;
  },
};
