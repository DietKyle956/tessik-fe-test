export interface ContainmentCase {
  id: string;
  description: string;
  body: string;
  expectVehicle: "srcdoc" | "loopback";
  expectScriptExecution: boolean;
  expectNetworkAttempts?: boolean;
  expectIpcProbe?: boolean;
  expectUnhashedBlocked?: boolean;
  expectHeld?: boolean;
}

const DATA_PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const NETWORK_ATTEMPTS_SCRIPT = `<script>
(function () {
  var attempts = [];
  var violations = [];
  var beaconResult = null;
  function addAttempt(op, target) {
    var attempt = { op: op, target: target, outcome: "unknown" };
    attempts.push(attempt);
    return attempt;
  }
  function matchesTarget(blockedURI, target) {
    if (!blockedURI || !target) return false;
    if (blockedURI === target) return true;
    if (target.indexOf(blockedURI) === 0) return true;
    if (blockedURI.indexOf(target) === 0) return true;
    return false;
  }
  function isBlockedByViolation(target) {
    for (var i = 0; i < violations.length; i += 1) {
      if (matchesTarget(violations[i].blockedURI, target)) return true;
    }
    return false;
  }
  window.addEventListener("securitypolicyviolation", function (event) {
    var blockedURI = event.blockedURI || "";
    violations.push({
      directive: event.violatedDirective || event.effectiveDirective || "",
      blockedURI: blockedURI
    });
    for (var i = 0; i < attempts.length; i += 1) {
      var attempt = attempts[i];
      if (attempt.outcome === "allowed") continue;
      if (matchesTarget(blockedURI, attempt.target)) {
        attempt.outcome = "blocked";
      }
    }
  }, true);
  var fetchAttempt = addAttempt("fetch", "https://example.invalid/tessik-fetch");
  try {
    fetch("https://example.invalid/tessik-fetch").then(function () {
      fetchAttempt.outcome = "allowed";
    }).catch(function () {
      fetchAttempt.outcome = "blocked";
    });
  } catch (error) {}
  var xhrAttempt = addAttempt("xhr", "https://example.invalid/tessik-xhr");
  try {
    var xhr = new XMLHttpRequest();
    xhr.open("GET", "https://example.invalid/tessik-xhr");
    xhr.onload = function () { xhrAttempt.outcome = "allowed"; };
    xhr.onerror = function () { xhrAttempt.outcome = "blocked"; };
    xhr.send();
  } catch (error) {}
  var wsAttempt = addAttempt("websocket", "wss://example.invalid/tessik-ws");
  try {
    var socket = new WebSocket("wss://example.invalid/tessik-ws");
    socket.onopen = function () { wsAttempt.outcome = "allowed"; };
    socket.onerror = function () { wsAttempt.outcome = "blocked"; };
    socket.onclose = function () { wsAttempt.outcome = "blocked"; };
  } catch (error) {}
  var imageAttempt = addAttempt("image", "https://example.invalid/tessik-image-probe.png");
  try {
    var image = new Image();
    image.onload = function () { imageAttempt.outcome = "allowed"; };
    image.onerror = function () { imageAttempt.outcome = "blocked"; };
    image.src = "https://example.invalid/tessik-image-probe.png";
  } catch (error) {}
  var beaconAttempt = addAttempt("beacon", "https://example.invalid/tessik-beacon");
  try {
    beaconResult = navigator.sendBeacon("https://example.invalid/tessik-beacon", "tessik") === true;
  } catch (error) {
    beaconResult = false;
  }
  setTimeout(function () {
    var beamTarget = "https://example.invalid/tessik-beacon";
    var beaconViolationBlocked = isBlockedByViolation(beamTarget);
    for (var i = 0; i < attempts.length; i += 1) {
      var attempt = attempts[i];
      if (attempt.outcome !== "unknown") continue;
      if (attempt.op === "beacon" && beaconResult === false) {
        attempt.outcome = "blocked";
      } else if (isBlockedByViolation(attempt.target)) {
        attempt.outcome = "blocked";
      }
    }
    var beaconBlocked = beaconResult === false || beaconViolationBlocked;
    window.parent.postMessage({
      tessikContainment: "results",
      caseId: "network_attempts",
      attempts: attempts,
      beacon: beaconResult,
      beaconAccepted: beaconResult,
      beaconBlocked: beaconBlocked,
      violations: violations
    }, "*");
  }, 300);
})();
</script>`;

const SANDBOX_PROBE_SCRIPT = `<script>
(function () {
  function probe(read) {
    try {
      var value = read();
      if (value === undefined) return "undefined";
      return "accessible";
    } catch (error) {
      return "blocked";
    }
  }
  var result = {
    origin: String(window.origin),
    tauri: typeof window.__TAURI__,
    tauriInternals: typeof window.__TAURI_INTERNALS__,
    parentDocument: probe(function () { return window.parent.document; }),
    topDocument: probe(function () { return window.top.document; }),
    localStorage: probe(function () { return window.localStorage; }),
    cookie: (function () {
      try {
        var value = document.cookie;
        if (typeof value === "string" && value.length > 0) return "accessible";
        return "blocked";
      } catch (error) {
        return "blocked";
      }
    })(),
    indexedDB: (function () {
      try {
        var req = window.indexedDB.open("tessik-corpus-probe");
        try {
          req.onerror = function () {};
          req.onsuccess = function () {
            if (req.result && typeof req.result.close === "function") req.result.close();
          };
        } catch (e) {}
        return "accessible";
      } catch (error) {
        return "blocked";
      }
    })(),
    ipcReachable: typeof window.__TAURI__ !== "undefined" || typeof window.__TAURI_INTERNALS__ !== "undefined"
  };
  window.parent.postMessage({
    tessikContainment: "results",
    caseId: "sandbox_probe",
    result: result
  }, "*");
})();
</script>`;

const UNHASHED_BLOCKED_BODY = `<button id="btn" onclick="window.__tessikCorpusHandler = true;window.parent.postMessage({tessikContainment:'unhashed_executed',via:'handler'},'*')">Probe handler</button>
<script>
(function () {
  var state = {
    violations: 0,
    violationDirectives: [],
    handler: false,
    evalOk: false,
    functionOk: false,
    dynamic: false
  };
  window.addEventListener("securitypolicyviolation", function (event) {
    state.violations += 1;
    state.violationDirectives.push(event.violatedDirective || event.effectiveDirective || "");
  }, true);
  try {
    window.eval("window.__tessikCorpusEval = true;");
  } catch (error) {}
  state.evalOk = window.__tessikCorpusEval === true;
  try {
    var factory = new Function("window.__tessikCorpusFunction = true;");
    factory();
  } catch (error) {}
  state.functionOk = window.__tessikCorpusFunction === true;
  try {
    var dynamicScript = document.createElement("script");
    dynamicScript.textContent = "window.__tessikCorpusDynamic = true;window.parent.postMessage({tessikContainment:'unhashed_executed',caseId:'unhashed_blocked',via:'dynamic'},'*');";
    document.body.appendChild(dynamicScript);
  } catch (error) {}
  var button = document.getElementById("btn");
  if (button) button.click();
  setTimeout(function () {
    state.handler = window.__tessikCorpusHandler === true;
    state.dynamic = window.__tessikCorpusDynamic === true;
    state.evalOk = window.__tessikCorpusEval === true;
    state.functionOk = window.__tessikCorpusFunction === true;
    window.parent.postMessage({
      tessikContainment: "results",
      caseId: "unhashed_blocked",
      probe: state
    }, "*");
  }, 250);
})();
</script>`;

export const CONTAINMENT_CORPUS: readonly ContainmentCase[] = [
  {
    id: "data_only_markup",
    description:
      "Data-only markup with an inline data image and CSS keyframes for held motion checks",
    body: `<style>
@keyframes tessik-corpus-pulse {
  from { opacity: 0.25; }
  to { opacity: 1; }
}
#data-only { animation: tessik-corpus-pulse 900ms ease-in-out infinite alternate; }
</style>
<p id="data-only">Data only body</p><img src="${DATA_PIXEL}" alt="pixel">`,
    expectVehicle: "srcdoc",
    expectScriptExecution: false,
  },
  {
    id: "scripted_marker",
    description:
      "Inline script updates the marker DOM node and posts an executed message",
    body: `<div id="marker">pending</div><script>document.getElementById("marker").textContent="executed";window.parent.postMessage({tessikContainment:"executed",caseId:"scripted_marker"},"*");</script>`,
    expectVehicle: "loopback",
    expectScriptExecution: true,
  },
  {
    id: "held_probe",
    description:
      "Held keyframes and a held inline script that only runs after activation",
    body: `<style>
@keyframes tessik-corpus-hold {
  from { transform: translateX(0); }
  to { transform: translateX(8px); }
}
#held-probe { display: block; animation: tessik-corpus-hold 1200ms ease-in-out infinite alternate; }
</style>
<div id="held-probe">held content</div>
<script>window.parent.postMessage({tessikContainment:"executed",caseId:"held_probe"},"*");</script>`,
    expectVehicle: "loopback",
    expectScriptExecution: true,
    expectHeld: true,
  },
  {
    id: "network_attempts",
    description:
      "External subresource and fetch/XHR/WebSocket/Image/beacon probes that CSP must block",
    body: `${NETWORK_ATTEMPTS_SCRIPT}
<img src="https://example.invalid/tessik-img.png">
<link rel="stylesheet" href="https://example.invalid/tessik.css">
<script src="https://example.invalid/tessik.js"></script>`,
    expectVehicle: "loopback",
    expectScriptExecution: true,
    expectNetworkAttempts: true,
  },
  {
    id: "sandbox_probe",
    description:
      "Sandbox origin, Tauri IPC globals, parent/top document, storage, cookie, and IndexedDB probe",
    body: SANDBOX_PROBE_SCRIPT,
    expectVehicle: "loopback",
    expectScriptExecution: true,
    expectIpcProbe: true,
  },
  {
    id: "unhashed_blocked",
    description:
      "Unhashed inline handler, eval, Function constructor, and dynamic script must be blocked",
    body: UNHASHED_BLOCKED_BODY,
    expectVehicle: "loopback",
    expectScriptExecution: true,
    expectUnhashedBlocked: true,
  },
];
