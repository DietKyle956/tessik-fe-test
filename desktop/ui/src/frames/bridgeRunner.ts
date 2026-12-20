import React from "react";
import { createRoot, type Root } from "react-dom/client";

import CardBodyFrame, {
  cardFrameDocumentId,
  type CardBodyFrameHandle,
} from "./CardBodyFrame";
import {
  BRIDGE_PING_INTERVAL_MS,
  type BridgeControlValue,
  type BridgeDeclaredSurface,
  type BridgeHostActionEvent,
  type BridgeHostExpandEvent,
  type BridgeHostKeyPress,
  type BridgeHostOpenerEvent,
  type BridgeHostResizeInfo,
} from "../bridge";

export interface BridgeProtocolReport {
  ok: boolean;
  checks: Record<string, boolean>;
  failures: string[];
  details: Record<string, unknown>;
}

const LOOPBACK_URL_PATTERN =
  /^http:\/\/127\.0\.0\.1:\d+\/[A-Za-z0-9_-]{43}$/;
const PING_OBSERVATION_MS = BRIDGE_PING_INTERVAL_MS + 300;

const DATA_ONLY_CARD_ID = "card-bridge-data-only";
const DATA_ONLY_REVISION_ID = "rev-bridge-data-only";
const SCRIPTED_CARD_ID = "card-bridge-scripted";
const SCRIPTED_REVISION_ID = "rev-bridge-scripted";

const DATA_ONLY_BODY =
  '<p>alpha beta</p><input name="q1" value="initial">';

const DATA_ONLY_SURFACE: BridgeDeclaredSurface = {
  actionIds: [],
  questions: ["q1"],
  reads: [],
  expandParts: [],
  openerArtifacts: [],
  openerExternalLinks: [],
  openerDraftInsertion: false,
};

const SCRIPTED_SURFACE: BridgeDeclaredSurface = {
  actionIds: ["approve"],
  questions: ["q1"],
  reads: ["read-1"],
  expandParts: ["part-1"],
  openerArtifacts: ["artifact-1"],
  openerExternalLinks: ["https://example.com/docs"],
  openerDraftInsertion: true,
};

const SCRIPTED_BODY = `<input name="q1" value="Yes"><script>(function () {
  var bridge = window.tessikBridge;
  var meta = document.querySelector('meta[name="tessik-document-id"]');
  var documentId = meta ? meta.getAttribute('content') : null;
  var themes = [];
  function post(message) {
    window.parent.postMessage(message, '*');
  }
  function reportError(error) {
    post({
      tessikBridgeTest: 'script_error',
      message: error && error.message ? error.message : String(error),
    });
  }
  try {
    if (!bridge) {
      post({ tessikBridgeTest: 'missing_bridge' });
      return;
    }
    bridge.onTheme(function (theme) {
      themes.push(theme);
      post({ tessikBridgeTest: 'theme', themes: themes.slice() });
    });
    bridge.onFindMarks(function (marks) {
      post({ tessikBridgeTest: 'find_marks', marks: marks });
    });
    bridge.onKeyOffer(function (offer) {
      post({ tessikBridgeTest: 'key_offer', offer: offer });
    });
    post({ tessikBridgeTest: 'started' });
    var findResult = bridge.reportFindPage(0, ['alpha', 'beta', 'alpha']);
    post({ tessikBridgeTest: 'find_page_result', result: findResult });
    var approveResult = bridge.raiseAction('approve', 'yes-value');
    post({
      tessikBridgeTest: 'action_result',
      actionId: 'approve',
      result: approveResult,
    });
    var effectResult = bridge.raiseAction('effect-act', 'bad');
    post({
      tessikBridgeTest: 'action_result',
      actionId: 'effect-act',
      result: effectResult,
    });
    post({
      type: 'action',
      content: {
        documentId: documentId,
        actionId: 'effect-act',
        value: 'bad',
      },
    });
    var expandResult = bridge.requestExpand('part-1', 'expanded-state');
    post({ tessikBridgeTest: 'expand_result', result: expandResult });
    post({
      tessikBridgeTest: 'opener_result',
      kind: 'artifact_viewer',
      result: bridge.requestOpener('artifact_viewer', 'artifact-1'),
    });
    post({
      tessikBridgeTest: 'opener_result',
      kind: 'external_link',
      result: bridge.requestOpener(
        'external_link',
        'https://example.com/docs',
      ),
    });
    post({
      tessikBridgeTest: 'opener_result',
      kind: 'draft_insertion',
      result: bridge.requestOpener('draft_insertion', 'inserted words'),
    });
    bridge.requestReadText('read-1').then(
      function (text) {
        post({ tessikBridgeTest: 'read_text', text: text });
      },
      function (error) {
        post({
          tessikBridgeTest: 'read_text',
          text: null,
          error: String(error),
        });
      },
    );
    post({ tessikBridgeTest: 'done' });
  } catch (error) {
    reportError(error);
  }
})();</script>`;

function delay(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

function waitFor(predicate: () => boolean, timeoutMs: number): Promise<boolean> {
  const { promise, resolve } = Promise.withResolvers<boolean>();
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
  return promise;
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
  if (!passed) failures.push(`${name}: ${failure}`);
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

function findTestMessage(
  messages: Array<Record<string, unknown>>,
  kind: string,
): Record<string, unknown> | undefined {
  return messages.find((message) => message.tessikBridgeTest === kind);
}

function controlValue(
  values: BridgeControlValue[],
  name: string,
): string | undefined {
  const entry = values.find((value) => value.name === name);
  return entry?.value;
}

async function runDataOnlyCase(
  checks: Record<string, boolean>,
  failures: string[],
  details: Record<string, unknown>,
  timeoutFor: (fallback: number) => number,
): Promise<void> {
  const caseDetails: Record<string, unknown> = {};
  const pageErrors: string[] = [];
  const onWindowError = (event: ErrorEvent): void => {
    pageErrors.push(event.message || "window error");
  };
  const onUnhandledRejection = (event: PromiseRejectionEvent): void => {
    const reason = event.reason;
    pageErrors.push(
      `unhandled rejection: ${
        reason instanceof Error ? reason.message : String(reason)
      }`,
    );
  };

  const expectedDocumentId = cardFrameDocumentId(
    DATA_ONLY_CARD_ID,
    DATA_ONLY_REVISION_ID,
    "inline",
  );
  const resizeEvents: BridgeHostResizeInfo[] = [];
  const handleRef: { current: CardBodyFrameHandle | null } = {
    current: null,
  };
  let readyCount = 0;
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;
  let unmountError: unknown = null;

  window.addEventListener("error", onWindowError);
  window.addEventListener("unhandledrejection", onUnhandledRejection);

  try {
    container = appendTestContainer("data-tessik-bridge-case", "data_only");
    root = createRoot(container);
    root.render(
      React.createElement(CardBodyFrame, {
        cardId: DATA_ONLY_CARD_ID,
        revisionId: DATA_ONLY_REVISION_ID,
        body: DATA_ONLY_BODY,
        title: "Bridge data only frame",
        surface: "inline",
        visible: true,
        declaredSurface: DATA_ONLY_SURFACE,
        answers: { q1: "prefilled" },
        findQuery: "alpha",
        onFrameReady: () => {
          readyCount += 1;
        },
        onFrameResize: (info: BridgeHostResizeInfo) => {
          resizeEvents.push({ height: info.height });
        },
        onBridge: (next: CardBodyFrameHandle | null) => {
          handleRef.current = next;
        },
      }),
    );

    const ready = await waitFor(
      () => readyCount > 0,
      timeoutFor(5000),
    );
    recordCheck(
      checks,
      failures,
      "data_only.ready",
      ready,
      "frame did not reach ready",
    );

    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const sandbox = iframe?.getAttribute("sandbox") ?? null;
    recordCheck(
      checks,
      failures,
      "data_only.sandbox_exact",
      iframe !== null && sandbox === "allow-scripts",
      `iframe sandbox must be exactly allow-scripts, got ${String(sandbox)}`,
    );

    const vehicle = iframe?.getAttribute("data-frame-vehicle") ?? null;
    recordCheck(
      checks,
      failures,
      "data_only.vehicle_srcdoc",
      iframe !== null && vehicle === "srcdoc",
      `iframe data-frame-vehicle must be srcdoc, got ${String(vehicle)}`,
    );

    const srcdoc = iframe?.getAttribute("srcdoc") ?? "";
    const hasDocumentIdMeta =
      /<meta[^>]*name=["']tessik-document-id["']/i.test(srcdoc) &&
      srcdoc.includes(expectedDocumentId);
    recordCheck(
      checks,
      failures,
      "data_only.srcdoc_meta_document_id",
      iframe !== null && hasDocumentIdMeta,
      "srcdoc must contain meta tessik-document-id",
    );

    const resized = await waitFor(
      () => resizeEvents.some((event) => event.height > 0),
      timeoutFor(3000),
    );
    recordCheck(
      checks,
      failures,
      "data_only.resize",
      resized,
      "onFrameResize did not report a height greater than zero",
    );

    const handleAvailable = await waitFor(
      () => handleRef.current !== null,
      timeoutFor(3000),
    );
    recordCheck(
      checks,
      failures,
      "data_only.handle",
      handleAvailable,
      "onBridge did not provide a handle",
    );

    let collected: BridgeControlValue[] = [];
    let collectError: string | null = null;
    const collectHandle = handleRef.current;
    if (collectHandle) {
      try {
        collected = await collectHandle.collect(timeoutFor(2000));
      } catch (error) {
        collectError = errorMessage(error);
      }
    }
    recordCheck(
      checks,
      failures,
      "data_only.collect_prefilled",
      controlValue(collected, "q1") === "prefilled",
      `collect() must resolve q1=prefilled, got ${JSON.stringify(collected)}`,
    );

    let themeError: string | null = null;
    const themeHandle = handleRef.current;
    if (themeHandle) {
      try {
        themeHandle.setTheme("light");
      } catch (error) {
        themeError = errorMessage(error);
      }
    } else {
      themeError = "handle unavailable";
    }
    recordCheck(
      checks,
      failures,
      "data_only.set_theme",
      themeHandle !== null && themeError === null,
      `setTheme('light') threw ${String(themeError)}`,
    );

    const activeBeforePing = await waitFor(
      () => handleRef.current?.getState() === "active",
      timeoutFor(1500),
    );
    const stateBeforePing = handleRef.current?.getState() ?? "missing";
    await delay(PING_OBSERVATION_MS);
    const stateAfterPing = handleRef.current?.getState() ?? "missing";
    recordCheck(
      checks,
      failures,
      "data_only.watchdog_active",
      activeBeforePing && stateAfterPing === "active",
      `frame state must remain active past a ping interval, got ${stateBeforePing} then ${stateAfterPing}`,
    );

    caseDetails.ready = ready;
    caseDetails.iframePresent = iframe !== null;
    caseDetails.sandbox = sandbox;
    caseDetails.vehicle = vehicle;
    caseDetails.srcdocHasMeta = hasDocumentIdMeta;
    caseDetails.resizeHeights = resizeEvents.map((event) => event.height);
    caseDetails.collected = collected;
    caseDetails.collectError = collectError;
    caseDetails.setThemeError = themeError;
    caseDetails.stateBeforePing = stateBeforePing;
    caseDetails.stateAfterPing = stateAfterPing;
  } catch (error) {
    recordCheck(
      checks,
      failures,
      "data_only.case_error",
      false,
      errorMessage(error),
    );
  } finally {
    if (root) {
      try {
        root.unmount();
      } catch (error) {
        unmountError = error;
      }
      root = null;
    }
    const removed = await waitFor(
      () =>
        container !== null &&
        container.querySelector("iframe") === null,
      timeoutFor(1000),
    );
    recordCheck(
      checks,
      failures,
      "data_only.unmount_clean",
      unmountError === null && removed,
      unmountError !== null
        ? `root.unmount failed: ${errorMessage(unmountError)}`
        : "iframe remained mounted after unmount",
    );
    recordCheck(
      checks,
      failures,
      "data_only.no_page_errors",
      pageErrors.length === 0,
      `unexpected page errors: ${pageErrors.join("; ")}`,
    );

    window.removeEventListener("error", onWindowError);
    window.removeEventListener("unhandledrejection", onUnhandledRejection);
    if (container && container.parentNode) {
      container.parentNode.removeChild(container);
    }
    caseDetails.pageErrors = pageErrors.slice();
    caseDetails.unmountError =
      unmountError === null ? null : errorMessage(unmountError);
    details.data_only = caseDetails;
  }
}

async function runScriptedCase(
  checks: Record<string, boolean>,
  failures: string[],
  details: Record<string, unknown>,
  timeoutFor: (fallback: number) => number,
): Promise<void> {
  const caseDetails: Record<string, unknown> = {};
  const pageErrors: string[] = [];
  const testMessages: Array<Record<string, unknown>> = [];
  const actionEvents: BridgeHostActionEvent[] = [];
  const expandEvents: BridgeHostExpandEvent[] = [];
  const openerEvents: BridgeHostOpenerEvent[] = [];
  const resizeEvents: BridgeHostResizeInfo[] = [];

  const onMessage = (event: MessageEvent): void => {
    const data: unknown = event.data;
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      return;
    }
    if (!("tessikBridgeTest" in data)) return;
    if (typeof data.tessikBridgeTest !== "string") return;
    // Window message payloads are structured-cloned plain records.
    testMessages.push(data as Record<string, unknown>);
  };
  const onWindowError = (event: ErrorEvent): void => {
    pageErrors.push(event.message || "window error");
  };
  const onUnhandledRejection = (event: PromiseRejectionEvent): void => {
    const reason = event.reason;
    pageErrors.push(
      `unhandled rejection: ${
        reason instanceof Error ? reason.message : String(reason)
      }`,
    );
  };

  const expectedDocumentId = cardFrameDocumentId(
    SCRIPTED_CARD_ID,
    SCRIPTED_REVISION_ID,
    "inline",
  );
  const handleRef: { current: CardBodyFrameHandle | null } = {
    current: null,
  };
  let readyCount = 0;
  let pressesNoted = false;
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;
  let unmountError: unknown = null;

  const noteCitizenPresses = (target: CardBodyFrameHandle): void => {
    if (pressesNoted) return;
    pressesNoted = true;
    target.noteCitizenPress();
    target.noteCitizenPress();
    target.noteCitizenPress();
  };

  window.addEventListener("message", onMessage);
  window.addEventListener("error", onWindowError);
  window.addEventListener("unhandledrejection", onUnhandledRejection);

  try {
    container = appendTestContainer("data-tessik-bridge-case", "scripted");
    root = createRoot(container);
    root.render(
      React.createElement(CardBodyFrame, {
        cardId: SCRIPTED_CARD_ID,
        revisionId: SCRIPTED_REVISION_ID,
        body: SCRIPTED_BODY,
        title: "Bridge scripted frame",
        surface: "inline",
        visible: true,
        declaredSurface: SCRIPTED_SURFACE,
        findQuery: "alpha",
        readBodyText: (targetId: string) =>
          targetId === "read-1" ? "Read text" : null,
        onFrameReady: () => {
          readyCount += 1;
        },
        onFrameResize: (info: BridgeHostResizeInfo) => {
          resizeEvents.push({ height: info.height });
        },
        onFrameAction: (event: BridgeHostActionEvent) => {
          actionEvents.push(event);
        },
        onFrameExpand: (event: BridgeHostExpandEvent) => {
          expandEvents.push(event);
        },
        onFrameOpener: (event: BridgeHostOpenerEvent) => {
          openerEvents.push(event);
        },
        onBridge: (next: CardBodyFrameHandle | null) => {
          handleRef.current = next;
          if (next) noteCitizenPresses(next);
        },
      }),
    );

    const handleAvailable = await waitFor(
      () => handleRef.current !== null,
      timeoutFor(3000),
    );
    const initialHandle = handleRef.current;
    if (initialHandle) noteCitizenPresses(initialHandle);
    recordCheck(
      checks,
      failures,
      "scripted.handle",
      handleAvailable,
      "onBridge did not provide a handle",
    );

    const ready = await waitFor(
      () => readyCount > 0,
      timeoutFor(5000),
    );
    recordCheck(
      checks,
      failures,
      "scripted.ready",
      ready,
      "frame did not reach ready",
    );

    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    const sandbox = iframe?.getAttribute("sandbox") ?? null;
    recordCheck(
      checks,
      failures,
      "scripted.sandbox_exact",
      iframe !== null && sandbox === "allow-scripts",
      `iframe sandbox must be exactly allow-scripts, got ${String(sandbox)}`,
    );

    const vehicle = iframe?.getAttribute("data-frame-vehicle") ?? null;
    recordCheck(
      checks,
      failures,
      "scripted.vehicle_loopback",
      iframe !== null && vehicle === "loopback",
      `iframe data-frame-vehicle must be loopback, got ${String(vehicle)}`,
    );

    const src = iframe?.getAttribute("src") ?? null;
    recordCheck(
      checks,
      failures,
      "scripted.loopback_url",
      typeof src === "string" && LOOPBACK_URL_PATTERN.test(src),
      `scripted iframe src must be a loopback token url, got ${String(src)}`,
    );

    const started = await waitFor(
      () => findTestMessage(testMessages, "started") !== undefined,
      timeoutFor(5000),
    );
    recordCheck(
      checks,
      failures,
      "scripted.started",
      started,
      "scripted frame did not post its started message",
    );

    let focusError: string | null = null;
    let keyOfferAccepted: boolean | null = null;
    let themeError: string | null = null;
    const focusHandle = handleRef.current;
    if (focusHandle) {
      try {
        focusHandle.setFrameFocused(true);
      } catch (error) {
        focusError = errorMessage(error);
      }
      try {
        const press: BridgeHostKeyPress = {
          pressId: "press-1",
          trusted: true,
          focusedFrame: "current",
          key: "k",
          code: "KeyK",
          ctrlKey: true,
          shiftKey: true,
        };
        keyOfferAccepted = focusHandle.offerKeyPress(press);
      } catch (error) {
        keyOfferAccepted = false;
        focusError = `${focusError ?? ""}${focusError ? "; " : ""}${errorMessage(
          error,
        )}`;
      }
      try {
        focusHandle.setTheme("light");
      } catch (error) {
        themeError = errorMessage(error);
      }
    } else {
      keyOfferAccepted = false;
      themeError = "handle unavailable";
    }

    let collected: BridgeControlValue[] = [];
    let collectError: string | null = null;
    const collectHandle = handleRef.current;
    if (collectHandle) {
      try {
        collected = await collectHandle.collect(timeoutFor(2000));
      } catch (error) {
        collectError = errorMessage(error);
      }
    }

    await waitFor(() => {
      const hasDone = findTestMessage(testMessages, "done") !== undefined;
      const hasRead = findTestMessage(testMessages, "read_text") !== undefined;
      const hasTheme = findTestMessage(testMessages, "theme") !== undefined;
      const hasKey = findTestMessage(testMessages, "key_offer") !== undefined;
      const hasFind = findTestMessage(testMessages, "find_marks") !== undefined;
      return hasDone && hasRead && hasTheme && hasKey && hasFind;
    }, timeoutFor(5000));

    const themeMessages = testMessages.filter(
      (message) => message.tessikBridgeTest === "theme",
    );
    const themeReceived = themeMessages.some((message) => {
      const themes = message.themes;
      return Array.isArray(themes) && themes.includes("light");
    });
    recordCheck(
      checks,
      failures,
      "scripted.theme",
      themeError === null && themeReceived,
      themeError !== null
        ? `setTheme('light') threw ${themeError}`
        : "child onTheme listener did not receive light",
    );

    const findMessage = findTestMessage(testMessages, "find_marks");
    const rawMarks = findMessage?.marks;
    const marksPayload =
      typeof rawMarks === "object" &&
      rawMarks !== null &&
      !Array.isArray(rawMarks)
        ? (rawMarks as Record<string, unknown>)
        : null;
    const marksArray =
      marksPayload && Array.isArray(marksPayload.marks)
        ? marksPayload.marks
        : null;
    const marksSerialized =
      marksPayload === null ? "" : JSON.stringify(marksPayload);
    const findMarksCount =
      marksPayload && typeof marksPayload.count === "number"
        ? marksPayload.count
        : null;
    recordCheck(
      checks,
      failures,
      "scripted.find_marks",
      marksPayload !== null &&
        marksPayload.pageIndex === 0 &&
        findMarksCount === 2 &&
        marksArray !== null &&
        marksArray.length === 2 &&
        marksArray[0] === 0 &&
        marksArray[1] === 11 &&
        !marksSerialized.includes("alpha"),
      `find_marks must have pageIndex 0, count 2, marks [0,11] and no query string, got ${marksSerialized || "none"}`,
    );

    const approveEvents = actionEvents.filter(
      (event) => event.actionId === "approve",
    );
    const effectEvents = actionEvents.filter(
      (event) => event.actionId === "effect-act",
    );
    const approveMessage = testMessages.find(
      (message) =>
        message.tessikBridgeTest === "action_result" &&
        message.actionId === "approve",
    );
    const effectMessage = testMessages.find(
      (message) =>
        message.tessikBridgeTest === "action_result" &&
        message.actionId === "effect-act",
    );
    const approveEvent = approveEvents[0];
    recordCheck(
      checks,
      failures,
      "scripted.action_approve",
      actionEvents.length === 1 &&
        approveEvents.length === 1 &&
        approveEvent !== undefined &&
        approveEvent.actionId === "approve" &&
        approveEvent.value === "yes-value" &&
        approveEvent.source === "frame" &&
        approveEvent.documentId === expectedDocumentId &&
        approveMessage?.result === true,
      `onFrameAction must emit exactly one approve event, got ${JSON.stringify(actionEvents)}`,
    );
    recordCheck(
      checks,
      failures,
      "scripted.action_effect_refused",
      effectEvents.length === 0 && effectMessage?.result === false,
      `undeclared effect-act must be refused, events=${JSON.stringify(
        effectEvents,
      )} result=${String(effectMessage?.result)}`,
    );

    const expandEvent = expandEvents[0];
    recordCheck(
      checks,
      failures,
      "scripted.expand",
      expandEvents.length === 1 &&
        expandEvent !== undefined &&
        expandEvent.partId === "part-1" &&
        expandEvent.state === "expanded-state" &&
        expandEvent.source === "frame" &&
        expandEvent.documentId === expectedDocumentId,
      `onFrameExpand must emit one part-1 expanded-state event, got ${JSON.stringify(expandEvents)}`,
    );

    const expectedOpeners: Array<{ kind: string; value: string }> = [
      { kind: "artifact_viewer", value: "artifact-1" },
      { kind: "external_link", value: "https://example.com/docs" },
      { kind: "draft_insertion", value: "inserted words" },
    ];
    const openerKinds = new Set(openerEvents.map((event) => event.kind));
    const openersMatch =
      openerEvents.length === expectedOpeners.length &&
      openerKinds.size === expectedOpeners.length &&
      expectedOpeners.every((expected) =>
        openerEvents.some(
          (event) =>
            event.kind === expected.kind &&
            event.value === expected.value &&
            event.source === "frame" &&
            event.documentId === expectedDocumentId,
        ),
      );
    recordCheck(
      checks,
      failures,
      "scripted.openers",
      openersMatch,
      `onFrameOpener must emit three matching opener events, got ${JSON.stringify(openerEvents)}`,
    );

    const readMessage = findTestMessage(testMessages, "read_text");
    const readText = readMessage?.text;
    recordCheck(
      checks,
      failures,
      "scripted.read_text",
      readText === "Read text",
      `requestReadText must resolve to Read text, got ${String(readText)}`,
    );

    const keyMessage = findTestMessage(testMessages, "key_offer");
    const rawOffer = keyMessage?.offer;
    const offer =
      typeof rawOffer === "object" &&
      rawOffer !== null &&
      !Array.isArray(rawOffer)
        ? (rawOffer as Record<string, unknown>)
        : null;
    recordCheck(
      checks,
      failures,
      "scripted.key_offer",
      keyOfferAccepted === true &&
        offer !== null &&
        offer.key === "k" &&
        offer.code === "KeyK" &&
        offer.ctrlKey === true &&
        offer.shiftKey === true,
      `child onKeyOffer must receive key k/KeyK with ctrlKey and shiftKey, got ${JSON.stringify(
        offer,
      )} accepted=${String(keyOfferAccepted)}`,
    );

    recordCheck(
      checks,
      failures,
      "scripted.collect",
      controlValue(collected, "q1") === "Yes",
      `collect() must resolve q1=Yes, got ${JSON.stringify(collected)}`,
    );

    const activeBeforePing = await waitFor(
      () => handleRef.current?.getState() === "active",
      timeoutFor(1500),
    );
    const stateBeforePing = handleRef.current?.getState() ?? "missing";
    await delay(PING_OBSERVATION_MS);
    const stateAfterPing = handleRef.current?.getState() ?? "missing";
    recordCheck(
      checks,
      failures,
      "scripted.watchdog_active",
      activeBeforePing && stateAfterPing === "active",
      `frame state must remain active past a ping interval, got ${stateBeforePing} then ${stateAfterPing}`,
    );

    let pendingReadCount: number | null = null;
    try {
      pendingReadCount = handleRef.current?.pendingReadCount() ?? null;
    } catch {
      pendingReadCount = null;
    }

    caseDetails.ready = ready;
    caseDetails.iframePresent = iframe !== null;
    caseDetails.sandbox = sandbox;
    caseDetails.vehicle = vehicle;
    caseDetails.src = src;
    caseDetails.resizeHeights = resizeEvents.map((event) => event.height);
    caseDetails.testMessages = testMessages.slice();
    caseDetails.actionEvents = actionEvents.slice();
    caseDetails.expandEvents = expandEvents.slice();
    caseDetails.openerEvents = openerEvents.slice();
    caseDetails.collected = collected;
    caseDetails.collectError = collectError;
    caseDetails.setThemeError = themeError;
    caseDetails.focusError = focusError;
    caseDetails.keyOfferAccepted = keyOfferAccepted;
    caseDetails.pendingReadCount = pendingReadCount;
    caseDetails.stateBeforePing = stateBeforePing;
    caseDetails.stateAfterPing = stateAfterPing;
  } catch (error) {
    recordCheck(
      checks,
      failures,
      "scripted.case_error",
      false,
      errorMessage(error),
    );
  } finally {
    if (root) {
      try {
        root.unmount();
      } catch (error) {
        unmountError = error;
      }
      root = null;
    }
    const removed = await waitFor(
      () =>
        container !== null &&
        container.querySelector("iframe") === null,
      timeoutFor(1000),
    );
    recordCheck(
      checks,
      failures,
      "scripted.unmount_clean",
      unmountError === null && removed,
      unmountError !== null
        ? `root.unmount failed: ${errorMessage(unmountError)}`
        : "iframe remained mounted after unmount",
    );
    recordCheck(
      checks,
      failures,
      "scripted.no_page_errors",
      pageErrors.length === 0,
      `unexpected page errors: ${pageErrors.join("; ")}`,
    );

    window.removeEventListener("message", onMessage);
    window.removeEventListener("error", onWindowError);
    window.removeEventListener("unhandledrejection", onUnhandledRejection);
    if (container && container.parentNode) {
      container.parentNode.removeChild(container);
    }
    caseDetails.pageErrors = pageErrors.slice();
    caseDetails.unmountError =
      unmountError === null ? null : errorMessage(unmountError);
    details.scripted = caseDetails;
  }
}

export async function runBridgeProtocolSmoke(
  options: { timeoutMs?: number } = {},
): Promise<BridgeProtocolReport> {
  const checks: Record<string, boolean> = {};
  const failures: string[] = [];
  const details: Record<string, unknown> = {};

  if (typeof window === "undefined" || typeof document === "undefined") {
    return {
      ok: false,
      checks: { browser_environment: false },
      failures: ["runBridgeProtocolSmoke requires a browser environment"],
      details: {},
    };
  }

  const timeoutFor = (fallback: number): number =>
    options.timeoutMs ?? fallback;

  try {
    await runDataOnlyCase(checks, failures, details, timeoutFor);
    await runScriptedCase(checks, failures, details, timeoutFor);
  } catch (error) {
    checks.runner_error = false;
    failures.push(`runner_error: ${errorMessage(error)}`);
  }

  return {
    ok: failures.length === 0,
    checks,
    failures,
    details,
  };
}
