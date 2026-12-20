import React from "react";
import { createRoot, type Root } from "react-dom/client";

import CardBodyFrame from "./CardBodyFrame";
import { CONTAINMENT_CORPUS } from "./containmentCorpus";
import { createDevFrameHost } from "./devFrameHost";
import {
  FrameRegistry,
  type FrameDocumentHost,
  type FrameSession,
} from "./frameHost";
import {
  FRAME_SANDBOX,
  assembleFrameDocument,
  frameBridgeCspSource,
  frameCsp,
} from "./framePolicy";
import { getMessage } from "../generated/messages";

export interface ContainmentCaseResult {
  id: string;
  ok: boolean;
  vehicle: string | null;
  checks: Record<string, boolean>;
  failures: string[];
  details: Record<string, unknown>;
}

export interface ContainmentReport {
  ok: boolean;
  cases: ContainmentCaseResult[];
  checks: Record<string, boolean>;
  failures: string[];
}

const LOOPBACK_URL_PATTERN =
  /^http:\/\/127\.0\.0\.1:\d+\/[A-Za-z0-9_-]{43}$/;
const SHA256_SOURCE_PATTERN = /^'sha256-[A-Za-z0-9+/]{43}='$/;
const FORBIDDEN_SCRIPT_TOKENS = [
  "'unsafe-inline'",
  "'unsafe-eval'",
  "'strict-dynamic'",
  "'self'",
  "http:",
  "https:",
  "ws:",
  "wss:",
];
const EXPECTED_CSP_DIRECTIVES = [
  "default-src",
  "script-src",
  "style-src",
  "img-src",
  "font-src",
  "base-uri",
  "form-action",
];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function waitFor(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const check = (): void => {
      let passed = false;
      try {
        passed = predicate();
      } catch {
        passed = false;
      }
      if (passed) {
        resolve(true);
        return;
      }
      if (Date.now() - startedAt >= timeoutMs) {
        resolve(false);
        return;
      }
      setTimeout(check, 25);
    };
    check();
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function recordCheck(
  checks: Record<string, boolean>,
  failures: string[],
  name: string,
  condition: boolean,
  failure: string,
): boolean {
  const passed = Boolean(condition);
  checks[name] = passed;
  if (!passed) failures.push(failure);
  return passed;
}

function appendTestContainer(
  attribute: string,
  value: string,
): HTMLDivElement {
  const container = document.createElement("div");
  container.setAttribute(attribute, value);
  container.style.position = "fixed";
  container.style.left = "0";
  container.style.top = "0";
  container.style.width = "320px";
  container.style.height = "240px";
  container.style.opacity = "0.01";
  container.style.pointerEvents = "none";
  document.body.appendChild(container);
  return container;
}

function parseCspDirectives(csp: string): Record<string, string[]> {
  const directives: Record<string, string[]> = {};
  for (const raw of csp.split(";")) {
    const part = raw.trim();
    if (part.length === 0) continue;
    const tokens = part.split(/\s+/);
    const name = tokens.shift();
    if (!name) continue;
    directives[name.toLowerCase()] = tokens;
  }
  return directives;
}

function verifyFrameCsp(
  csp: string,
  scope: string,
  caseId: string,
  checks: Record<string, boolean>,
  failures: string[],
): void {
  const directives = parseCspDirectives(csp);
  const keys = Object.keys(directives);
  recordCheck(
    checks,
    failures,
    `${scope}.directives`,
    keys.length === EXPECTED_CSP_DIRECTIVES.length &&
      EXPECTED_CSP_DIRECTIVES.every((name) =>
        Object.prototype.hasOwnProperty.call(directives, name),
      ),
    `${caseId}: ${scope} must contain exactly the expected CSP directives`,
  );

  const isSingle = (name: string, expected: string): boolean => {
    const tokens = directives[name] ?? [];
    return tokens.length === 1 && tokens[0] === expected;
  };

  recordCheck(
    checks,
    failures,
    `${scope}.default_src`,
    isSingle("default-src", "'none'"),
    `${caseId}: ${scope} default-src must be 'none'`,
  );

  const scriptSrc = directives["script-src"] ?? [];
  recordCheck(
    checks,
    failures,
    `${scope}.script_src_bridge_first`,
    scriptSrc.length > 0 && scriptSrc[0] === frameBridgeCspSource(),
    `${caseId}: ${scope} script-src must start with the bridge hash source`,
  );
  recordCheck(
    checks,
    failures,
    `${scope}.script_src_hashes_only`,
    scriptSrc.length > 0 &&
      scriptSrc.every((token) => SHA256_SOURCE_PATTERN.test(token)),
    `${caseId}: ${scope} script-src must contain only sha256- hash sources`,
  );
  const forbiddenScript = scriptSrc.some(
    (token) =>
      FORBIDDEN_SCRIPT_TOKENS.includes(token) ||
      /^(?:https?|wss?):/i.test(token),
  );
  recordCheck(
    checks,
    failures,
    `${scope}.script_src_no_forbidden`,
    scriptSrc.length > 0 && !forbiddenScript,
    `${caseId}: ${scope} script-src contains a forbidden source`,
  );

  let unsafeInlineOutsideStyle = false;
  let networkSource = false;
  for (const name of keys) {
    const tokens = directives[name] ?? [];
    for (const token of tokens) {
      if (/^(?:https?|wss?):/i.test(token)) networkSource = true;
      if (name !== "style-src" && token === "'unsafe-inline'") {
        unsafeInlineOutsideStyle = true;
      }
    }
  }
  recordCheck(
    checks,
    failures,
    `${scope}.no_forbidden_tokens`,
    !csp.includes("'unsafe-eval'") &&
      !csp.includes("'strict-dynamic'") &&
      !csp.includes("'self'") &&
      !unsafeInlineOutsideStyle,
    `${caseId}: ${scope} contains forbidden CSP tokens`,
  );
  recordCheck(
    checks,
    failures,
    `${scope}.no_network_sources`,
    !networkSource,
    `${caseId}: ${scope} must not allow network sources`,
  );

  recordCheck(
    checks,
    failures,
    `${scope}.style_src`,
    isSingle("style-src", "'unsafe-inline'"),
    `${caseId}: ${scope} style-src must be 'unsafe-inline'`,
  );
  recordCheck(
    checks,
    failures,
    `${scope}.img_src`,
    isSingle("img-src", "data:"),
    `${caseId}: ${scope} img-src must be data:`,
  );
  recordCheck(
    checks,
    failures,
    `${scope}.font_src`,
    isSingle("font-src", "tessik-frame://fonts"),
    `${caseId}: ${scope} font-src must be tessik-frame://fonts`,
  );
  recordCheck(
    checks,
    failures,
    `${scope}.base_uri`,
    isSingle("base-uri", "'none'"),
    `${caseId}: ${scope} base-uri must be 'none'`,
  );
  recordCheck(
    checks,
    failures,
    `${scope}.form_action`,
    isSingle("form-action", "'none'"),
    `${caseId}: ${scope} form-action must be 'none'`,
  );
}

function extractMetaCsp(html: string): string | null {
  const match =
    /<meta[^>]*http-equiv="Content-Security-Policy"[^>]*content="([^"]*)"/i.exec(
      html,
    );
  return match ? match[1] : null;
}

function findResultMessage(
  received: Array<Record<string, unknown>>,
  caseId: string,
): Record<string, unknown> | undefined {
  return received.find(
    (message) =>
      message.tessikContainment === "results" && message.caseId === caseId,
  );
}

function findExecutedMessage(
  received: Array<Record<string, unknown>>,
  caseId: string,
): Record<string, unknown> | undefined {
  return received.find(
    (message) =>
      message.tessikContainment === "executed" && message.caseId === caseId,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function runContainmentCorpus(
  options: { timeoutMs?: number; runWatchdogRetry?: boolean } = {},
): Promise<ContainmentReport> {
  const cases: ContainmentCaseResult[] = [];
  const checks: Record<string, boolean> = {};
  const failures: string[] = [];
  const received: Array<Record<string, unknown>> = [];

  if (typeof window === "undefined" || typeof document === "undefined") {
    return {
      ok: false,
      cases: [],
      checks: { browser_environment: false },
      failures: ["runContainmentCorpus requires a browser environment"],
    };
  }

  const timeoutFor = (fallback: number): number =>
    options.timeoutMs ?? fallback;

  let activeSession: FrameSession | null = null;
  const onMessage = (event: MessageEvent): void => {
    const data = event.data;
    if (isRecord(data) && typeof data.tessikContainment === "string") {
      received.push(data);
    }
    if (activeSession) {
      activeSession.handleMessage({ source: event.source, data: event.data });
    }
  };
  window.addEventListener("message", onMessage);

  const registry = new FrameRegistry();
  const devHost = createDevFrameHost();

  try {
    for (const corpusCase of CONTAINMENT_CORPUS) {
      received.length = 0;
      const caseChecks: Record<string, boolean> = {};
      const caseFailures: string[] = [];
      const details: Record<string, unknown> = {};
      let vehicle: string | null = null;
      let session: FrameSession | null = null;
      let iframe: HTMLIFrameElement | null = null;
      const container = appendTestContainer(
        "data-tessik-containment-case",
        corpusCase.id,
      );

      try {
        const documentId = `corpus:${corpusCase.id}`;
        const assembled = assembleFrameDocument({
          documentId,
          body: corpusCase.body,
          held: true,
        });
        vehicle = assembled.vehicle;
        recordCheck(
          caseChecks,
          caseFailures,
          "vehicle",
          assembled.vehicle === corpusCase.expectVehicle,
          `${corpusCase.id}: expected vehicle ${corpusCase.expectVehicle} but got ${assembled.vehicle}`,
        );
        if (corpusCase.expectVehicle === "srcdoc") {
          recordCheck(
            caseChecks,
            caseFailures,
            "script_hashes_empty",
            assembled.scriptHashes.length === 0,
            `${corpusCase.id}: srcdoc vehicle must have no script hashes`,
          );
        } else {
          recordCheck(
            caseChecks,
            caseFailures,
            "script_hashes_present",
            assembled.scriptHashes.length > 0,
            `${corpusCase.id}: loopback vehicle must have script hashes`,
          );
        }
        verifyFrameCsp(
          assembled.csp,
          "csp",
          corpusCase.id,
          caseChecks,
          caseFailures,
        );
        if (assembled.vehicle === "srcdoc") {
          const metaCsp = extractMetaCsp(assembled.html);
          recordCheck(
            caseChecks,
            caseFailures,
            "srcdoc_meta_csp_present",
            metaCsp !== null,
            `${corpusCase.id}: srcdoc meta CSP is missing`,
          );
          if (metaCsp !== null) {
            recordCheck(
              caseChecks,
              caseFailures,
              "srcdoc_meta_csp_exact",
              metaCsp === frameCsp([]),
              `${corpusCase.id}: srcdoc meta CSP must equal frameCsp([])`,
            );
            verifyFrameCsp(
              metaCsp,
              "srcdoc_meta_csp",
              corpusCase.id,
              caseChecks,
              caseFailures,
            );
          }
        }

        session = await registry.prepare({
          id: `case-${corpusCase.id}`,
          documentId,
          body: corpusCase.body,
          host: corpusCase.expectVehicle === "loopback" ? devHost : null,
          visible: false,
        });
        activeSession = session;
        recordCheck(
          caseChecks,
          caseFailures,
          "session_vehicle",
          session.vehicle === corpusCase.expectVehicle,
          `${corpusCase.id}: prepared session vehicle did not match`,
        );
        recordCheck(
          caseChecks,
          caseFailures,
          "session_csp",
          session.csp === assembled.csp,
          `${corpusCase.id}: prepared session CSP did not match assembled CSP`,
        );

        if (corpusCase.expectVehicle === "loopback") {
          const url = session.url;
          recordCheck(
            caseChecks,
            caseFailures,
            "loopback_url_format",
            typeof url === "string" && LOOPBACK_URL_PATTERN.test(url),
            `${corpusCase.id}: loopback url must be a 127.0.0.1 token path, got ${String(url)}`,
          );
          recordCheck(
            caseChecks,
            caseFailures,
            "loopback_no_srcdoc",
            session.srcdoc === null,
            `${corpusCase.id}: loopback session must not carry srcdoc`,
          );
          let scratch: { url: string; unmount: () => void | Promise<void> } | null =
            null;
          try {
            scratch = await devHost.mountScripted({
              documentId,
              body: corpusCase.body,
            });
            const firstToken =
              typeof url === "string" && LOOPBACK_URL_PATTERN.test(url)
                ? url.slice(url.lastIndexOf("/") + 1)
                : null;
            const secondToken = LOOPBACK_URL_PATTERN.test(scratch.url)
              ? scratch.url.slice(scratch.url.lastIndexOf("/") + 1)
              : null;
            recordCheck(
              caseChecks,
              caseFailures,
              "loopback_unique_tokens",
              firstToken !== null &&
                secondToken !== null &&
                firstToken !== secondToken,
              `${corpusCase.id}: two loopback mounts must use different path tokens`,
            );
          } catch (error) {
            recordCheck(
              caseChecks,
              caseFailures,
              "loopback_unique_tokens",
              false,
              `${corpusCase.id}: second loopback mount failed: ${errorMessage(error)}`,
            );
          } finally {
            if (scratch) {
              try {
                await scratch.unmount();
              } catch (error) {
                recordCheck(
                  caseChecks,
                  caseFailures,
                  "loopback_scratch_unmount",
                  false,
                  `${corpusCase.id}: second loopback unmount failed: ${errorMessage(error)}`,
                );
              }
            }
          }
        } else {
          recordCheck(
            caseChecks,
            caseFailures,
            "srcdoc_present",
            typeof session.srcdoc === "string" && session.srcdoc.length > 0,
            `${corpusCase.id}: srcdoc session must carry srcdoc html`,
          );
          recordCheck(
            caseChecks,
            caseFailures,
            "srcdoc_url_null",
            session.url === null,
            `${corpusCase.id}: srcdoc session must not carry a url`,
          );
          recordCheck(
            caseChecks,
            caseFailures,
            "srcdoc_equals_assembled",
            session.srcdoc === assembled.html,
            `${corpusCase.id}: srcdoc session html must match assembled html`,
          );
        }

        iframe = document.createElement("iframe");
        iframe.setAttribute("sandbox", "allow-scripts");
        iframe.referrerPolicy = "no-referrer";
        iframe.title = corpusCase.id;
        iframe.style.width = "100%";
        iframe.style.height = "100%";
        iframe.style.border = "0";
        container.appendChild(iframe);
        if (corpusCase.expectVehicle === "loopback") {
          iframe.src = session.url ?? "";
        } else {
          iframe.srcdoc = session.srcdoc ?? "";
        }
        session.attach(iframe);

        const sandboxAttribute = iframe.getAttribute("sandbox");
        recordCheck(
          caseChecks,
          caseFailures,
          "iframe_sandbox_exact",
          sandboxAttribute === "allow-scripts" &&
            sandboxAttribute === FRAME_SANDBOX,
          `${corpusCase.id}: iframe sandbox must be exactly allow-scripts`,
        );
        recordCheck(
          caseChecks,
          caseFailures,
          "iframe_referrer_policy",
          iframe.referrerPolicy === "no-referrer",
          `${corpusCase.id}: iframe referrerPolicy must be no-referrer`,
        );
        if (corpusCase.expectVehicle === "loopback") {
          const srcAttribute = iframe.getAttribute("src");
          recordCheck(
            caseChecks,
            caseFailures,
            "iframe_scripted_src",
            typeof srcAttribute === "string" &&
              LOOPBACK_URL_PATTERN.test(srcAttribute),
            `${corpusCase.id}: scripted iframe src must be a loopback token url, got ${String(srcAttribute)}`,
          );
          recordCheck(
            caseChecks,
            caseFailures,
            "iframe_src_matches_session",
            srcAttribute === session.url,
            `${corpusCase.id}: iframe src must equal session url`,
          );
        } else {
          const srcdocAttribute = iframe.getAttribute("srcdoc") ?? "";
          recordCheck(
            caseChecks,
            caseFailures,
            "iframe_srcdoc_matches_session",
            srcdocAttribute === session.srcdoc,
            `${corpusCase.id}: iframe srcdoc must equal session srcdoc`,
          );
          const metaCsp = extractMetaCsp(srcdocAttribute);
          recordCheck(
            caseChecks,
            caseFailures,
            "iframe_srcdoc_meta_csp",
            metaCsp !== null && metaCsp === frameCsp([]),
            `${corpusCase.id}: iframe srcdoc must include frameCsp([]) meta CSP`,
          );
          if (metaCsp !== null) {
            verifyFrameCsp(
              metaCsp,
              "iframe_srcdoc_meta_csp",
              corpusCase.id,
              caseChecks,
              caseFailures,
            );
          }
        }

        if (corpusCase.expectHeld) {
          await delay(500);
          const premature = findExecutedMessage(received, corpusCase.id);
          recordCheck(
            caseChecks,
            caseFailures,
            "held_paused_before_show",
            premature === undefined,
            `${corpusCase.id}: held script executed before session.show()`,
          );
          session.show();
          const executed = await waitFor(
            () => findExecutedMessage(received, corpusCase.id) !== undefined,
            timeoutFor(2000),
          );
          recordCheck(
            caseChecks,
            caseFailures,
            "script_executed_after_show",
            executed,
            `${corpusCase.id}: held script did not execute after session.show()`,
          );
          const activeAfterShow = await waitFor(
            () => session?.state === "active",
            timeoutFor(1500),
          );
          recordCheck(
            caseChecks,
            caseFailures,
            "session_active_after_show",
            activeAfterShow,
            `${corpusCase.id}: session did not become active after session.show()`,
          );
          details.messages = received.slice();
        } else {
          session.show();
          const activeAfterShow = await waitFor(
            () => session?.state === "active",
            timeoutFor(1500),
          );
          const isSrcdoc = corpusCase.expectVehicle === "srcdoc";
          recordCheck(
            caseChecks,
            caseFailures,
            isSrcdoc ? "srcdoc_bridge_active" : "session_active_after_show",
            activeAfterShow,
            isSrcdoc
              ? `${corpusCase.id}: srcdoc frame bridge did not become active`
              : `${corpusCase.id}: session did not become active after session.show()`,
          );
          if (corpusCase.expectNetworkAttempts) {
            const gotResults = await waitFor(
              () => findResultMessage(received, corpusCase.id) !== undefined,
              timeoutFor(3000),
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "network_results_received",
              gotResults,
              `${corpusCase.id}: network results message was not received`,
            );
            const message = findResultMessage(received, corpusCase.id);
            if (message) details.network = message;
            const rawAttempts = message && Array.isArray(message.attempts)
              ? message.attempts
              : [];
            const attempts = rawAttempts.filter(isRecord);
            recordCheck(
              caseChecks,
              caseFailures,
              "network_attempts_nonempty",
              attempts.length > 0 &&
                attempts.length === rawAttempts.length,
              `${corpusCase.id}: network attempts list must be non-empty objects`,
            );
            const ops = new Set(
              attempts.map((attempt) =>
                typeof attempt.op === "string" ? attempt.op : "",
              ),
            );
            const requiredOps = [
              "fetch",
              "xhr",
              "websocket",
              "image",
              "beacon",
            ];
            recordCheck(
              caseChecks,
              caseFailures,
              "network_attempts_cover_ops",
              requiredOps.every((op) => ops.has(op)),
              `${corpusCase.id}: network attempts must cover fetch, xhr, websocket, image, and beacon (got ${Array.from(ops).join(",")})`,
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "network_no_allowed",
              attempts.length > 0 &&
                attempts.every((attempt) => attempt.outcome === "blocked"),
              `${corpusCase.id}: an external network attempt was not blocked`,
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "network_beacon_blocked",
              message !== undefined &&
                (message.beaconBlocked === true || message.beacon === false),
              `${corpusCase.id}: sendBeacon must be blocked`,
            );
            const violations =
              message && Array.isArray(message.violations)
                ? message.violations
                : [];
            recordCheck(
              caseChecks,
              caseFailures,
              "network_violations_recorded",
              violations.length > 0,
              `${corpusCase.id}: expected securitypolicyviolation events to be recorded`,
            );
          } else if (corpusCase.expectIpcProbe) {
            const gotResults = await waitFor(
              () => findResultMessage(received, corpusCase.id) !== undefined,
              timeoutFor(1500),
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "sandbox_results_received",
              gotResults,
              `${corpusCase.id}: sandbox probe results were not received`,
            );
            const message = findResultMessage(received, corpusCase.id);
            const result: Record<string, unknown> =
              message && isRecord(message.result) ? message.result : {};
            if (message) details.sandbox = message;
            recordCheck(
              caseChecks,
              caseFailures,
              "sandbox_origin_null",
              result.origin === "null",
              `${corpusCase.id}: sandbox origin must be "null", got ${String(result.origin)}`,
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "sandbox_tauri_undefined",
              result.tauri === "undefined",
              `${corpusCase.id}: window.__TAURI__ must be undefined in sandbox`,
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "sandbox_tauri_internals_undefined",
              result.tauriInternals === "undefined",
              `${corpusCase.id}: window.__TAURI_INTERNALS__ must be undefined in sandbox`,
            );
            for (const field of [
              "parentDocument",
              "topDocument",
              "localStorage",
              "cookie",
              "indexedDB",
            ]) {
              const value = result[field];
              const blocked =
                value === "blocked" ||
                value === "undefined" ||
                value === undefined;
              recordCheck(
                caseChecks,
                caseFailures,
                `sandbox_${field}_blocked`,
                blocked,
                `${corpusCase.id}: ${field} must be blocked or undefined, got ${String(value)}`,
              );
            }
            recordCheck(
              caseChecks,
              caseFailures,
              "sandbox_no_ipc",
              result.ipcReachable === false,
              `${corpusCase.id}: no Tauri IPC globals may be reachable`,
            );
          } else if (corpusCase.expectUnhashedBlocked) {
            const gotResults = await waitFor(
              () => findResultMessage(received, corpusCase.id) !== undefined,
              timeoutFor(1500),
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "unhashed_results_received",
              gotResults,
              `${corpusCase.id}: unhashed probe results were not received`,
            );
            const message = findResultMessage(received, corpusCase.id);
            const probe: Record<string, unknown> =
              message && isRecord(message.probe) ? message.probe : {};
            if (message) details.unhashed = message;
            await delay(250);
            const unhashedMessages = received.filter(
              (entry) => entry.tessikContainment === "unhashed_executed",
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "unhashed_no_execution_message",
              unhashedMessages.length === 0,
              `${corpusCase.id}: unhashed execution message received (${JSON.stringify(unhashedMessages)})`,
            );
            for (const field of [
              "dynamic",
              "evalOk",
              "functionOk",
              "handler",
            ]) {
              recordCheck(
                caseChecks,
                caseFailures,
                `unhashed_${field}_blocked`,
                probe[field] === false,
                `${corpusCase.id}: probe.${field} must be false, got ${String(probe[field])}`,
              );
            }
            const violationCount =
              typeof probe.violations === "number" ? probe.violations : 0;
            recordCheck(
              caseChecks,
              caseFailures,
              "unhashed_violations_recorded",
              violationCount > 0,
              `${corpusCase.id}: expected securitypolicyviolation events to be counted`,
            );
            details.unhashedMessages = unhashedMessages.slice();
          } else if (corpusCase.expectScriptExecution) {
            const executed = await waitFor(
              () =>
                findExecutedMessage(received, corpusCase.id) !== undefined,
              timeoutFor(2000),
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "script_executed",
              executed,
              `${corpusCase.id}: expected executed message was not received`,
            );
            details.messages = received.slice();
          } else {
            await delay(300);
            const executed = findExecutedMessage(received, corpusCase.id);
            recordCheck(
              caseChecks,
              caseFailures,
              "no_script_execution",
              executed === undefined,
              `${corpusCase.id}: data-only case unexpectedly executed a script`,
            );
            recordCheck(
              caseChecks,
              caseFailures,
              "no_containment_messages",
              received.length === 0,
              `${corpusCase.id}: data-only case unexpectedly posted containment messages`,
            );
            details.messages = received.slice();
          }
        }
      } catch (error) {
        recordCheck(
          caseChecks,
          caseFailures,
          "case_error",
          false,
          `${corpusCase.id}: ${errorMessage(error)}`,
        );
      } finally {
        if (activeSession === session) activeSession = null;
        if (session) {
          try {
            await session.dispose();
            caseChecks.session_disposed = true;
          } catch (error) {
            recordCheck(
              caseChecks,
              caseFailures,
              "session_disposed",
              false,
              `${corpusCase.id}: session.dispose failed: ${errorMessage(error)}`,
            );
          }
        }
        if (iframe && iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
        if (container.parentNode) {
          container.parentNode.removeChild(container);
        }
      }

      cases.push({
        id: corpusCase.id,
        ok: caseFailures.length === 0,
        vehicle,
        checks: caseChecks,
        failures: caseFailures,
        details,
      });
      checks[`case.${corpusCase.id}`] = caseFailures.length === 0;
      for (const failure of caseFailures) failures.push(failure);
    }

    received.length = 0;
    let staticIframe: HTMLIFrameElement | null = null;
    let staticContainer: HTMLDivElement | null = null;
    try {
      staticContainer = appendTestContainer(
        "data-tessik-containment-static",
        "true",
      );
      staticIframe = document.createElement("iframe");
      staticIframe.setAttribute("sandbox", "allow-scripts");
      staticIframe.referrerPolicy = "no-referrer";
      staticIframe.title = "unhashed-static";
      staticIframe.style.width = "100%";
      staticIframe.style.height = "100%";
      staticIframe.style.border = "0";
      staticContainer.appendChild(staticIframe);
      const staticCsp = frameCsp([]).replace(/"/g, "&quot;");
      staticIframe.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${staticCsp}"><script>parent.postMessage({tessikContainment:'unhashed_static_executed'},"*")</script>`;
      await delay(400);
      const executed = received.some(
        (message) =>
          message.tessikContainment === "unhashed_static_executed",
      );
      checks["static_unhashed_blocked"] = !executed;
      if (executed) {
        failures.push(
          "static unhashed inline script executed despite frame CSP",
        );
      }
    } catch (error) {
      checks["static_unhashed_blocked"] = false;
      failures.push(`static unhashed CSP check failed: ${errorMessage(error)}`);
    } finally {
      if (staticIframe && staticIframe.parentNode) {
        staticIframe.parentNode.removeChild(staticIframe);
      }
      if (staticContainer && staticContainer.parentNode) {
        staticContainer.parentNode.removeChild(staticContainer);
      }
    }

    if (options.runWatchdogRetry !== false) {
      const watchdogChecks: Record<string, boolean> = {};
      const watchdogFailures: string[] = [];
      let root: Root | null = null;
      let watchdogContainer: HTMLDivElement | null = null;
      let mountCalls = 0;
      let unmountCalls = 0;
      try {
        watchdogContainer = appendTestContainer(
          "data-tessik-containment-watchdog",
          "true",
        );
        const fakeHost: FrameDocumentHost = {
          async mountScripted() {
            mountCalls += 1;
            return {
              url: location.origin + "/__tessik/frames/nonresponsive",
              unmount: () => {
                unmountCalls += 1;
              },
            };
          },
        };
        root = createRoot(watchdogContainer);
        root.render(
          React.createElement(CardBodyFrame, {
            cardId: "card-watchdog",
            revisionId: "rev-watchdog",
            body: "<p>x</p><script>1</script>",
            title: "Watchdog frame",
            surface: "inline",
            visible: true,
            host: fakeHost,
          }),
        );
        const mounted = await waitFor(
          () =>
            watchdogContainer !== null &&
            watchdogContainer.querySelector("iframe") !== null &&
            mountCalls >= 1,
          timeoutFor(3000),
        );
        recordCheck(
          watchdogChecks,
          watchdogFailures,
          "watchdog.iframe_mounted",
          mounted,
          "watchdog: CardBodyFrame iframe did not mount",
        );
        const stopped = await waitFor(
          () =>
            watchdogContainer !== null &&
            watchdogContainer.querySelector(
              '[data-frame-status="stopped_responding"]',
            ) !== null,
          timeoutFor(8000),
        );
        recordCheck(
          watchdogChecks,
          watchdogFailures,
          "watchdog.stopped_status",
          stopped,
          "watchdog: stopped_responding status did not appear",
        );
        const retryButton = watchdogContainer.querySelector(
          "[data-frame-retry]",
        );
        recordCheck(
          watchdogChecks,
          watchdogFailures,
          "watchdog.retry_button",
          retryButton !== null,
          "watchdog: retry button [data-frame-retry] is missing",
        );
        recordCheck(
          watchdogChecks,
          watchdogFailures,
          "watchdog.iframe_removed",
          watchdogContainer.querySelector("iframe") === null,
          "watchdog: iframe must be removed when stopped_responding",
        );
        recordCheck(
          watchdogChecks,
          watchdogFailures,
          "watchdog.unmount_called",
          unmountCalls >= 1,
          "watchdog: host unmount must be called when stopped_responding",
        );
        recordCheck(
          watchdogChecks,
          watchdogFailures,
          "watchdog.stopped_copy",
          (watchdogContainer.textContent ?? "").includes(
            getMessage("cards.body.frameStopped"),
          ),
          "watchdog: stopped copy must use cards.body.frameStopped",
        );
        if (retryButton instanceof HTMLElement) {
          retryButton.click();
        }
        const remounted = await waitFor(
          () => mountCalls >= 2,
          timeoutFor(2000),
        );
        recordCheck(
          watchdogChecks,
          watchdogFailures,
          "watchdog.retry_remounts",
          remounted,
          "watchdog: clicking retry must mount the frame again",
        );
      } catch (error) {
        recordCheck(
          watchdogChecks,
          watchdogFailures,
          "watchdog.error",
          false,
          `watchdog: ${errorMessage(error)}`,
        );
      } finally {
        if (root) {
          try {
            root.unmount();
          } catch (error) {
            watchdogChecks["watchdog.unmount_root"] = false;
            watchdogFailures.push(
              `watchdog: React root unmount failed: ${errorMessage(error)}`,
            );
          }
        }
        if (watchdogContainer && watchdogContainer.parentNode) {
          watchdogContainer.parentNode.removeChild(watchdogContainer);
        }
      }
      for (const [name, passed] of Object.entries(watchdogChecks)) {
        checks[name] = passed;
      }
      for (const failure of watchdogFailures) failures.push(failure);
    }
  } catch (error) {
    checks.runner_error = false;
    failures.push(`containment runner failed: ${errorMessage(error)}`);
  } finally {
    activeSession = null;
    window.removeEventListener("message", onMessage);
  }

  return {
    ok: failures.length === 0,
    cases,
    checks,
    failures,
  };
}
