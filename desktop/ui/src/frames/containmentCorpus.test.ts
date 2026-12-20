import { describe, expect, test } from "bun:test";

import { CONTAINMENT_CORPUS } from "./containmentCorpus";
import {
  CARD_BODY_MAX_BYTES,
  analyzeBodyScripts,
  assembleFrameDocument,
  frameBridgeCspSource,
  frameCsp,
  sha256Hex,
} from "./framePolicy";

function parseCsp(csp: string): Record<string, string[]> {
  const directives: Record<string, string[]> = {};
  for (const part of csp.split(";")) {
    const trimmed = part.trim();
    if (trimmed.length === 0) continue;
    const tokens = trimmed.split(/\s+/);
    const name = tokens.shift();
    if (!name) continue;
    directives[name.toLowerCase()] = tokens;
  }
  return directives;
}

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

describe("containment corpus", () => {
  test("has the expected unique case ids", () => {
    const ids = CONTAINMENT_CORPUS.map((corpusCase) => corpusCase.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      "data_only_markup",
      "scripted_marker",
      "held_probe",
      "network_attempts",
      "sandbox_probe",
      "unhashed_blocked",
    ]);
  });

  test("declares expected case expectations", () => {
    const byId = new Map(
      CONTAINMENT_CORPUS.map((corpusCase) => [corpusCase.id, corpusCase]),
    );
    expect(byId.get("data_only_markup")?.expectVehicle).toBe("srcdoc");
    expect(byId.get("data_only_markup")?.expectScriptExecution).toBe(false);
    expect(byId.get("scripted_marker")?.expectVehicle).toBe("loopback");
    expect(byId.get("scripted_marker")?.expectScriptExecution).toBe(true);
    expect(byId.get("held_probe")?.expectHeld).toBe(true);
    expect(byId.get("network_attempts")?.expectNetworkAttempts).toBe(true);
    expect(byId.get("sandbox_probe")?.expectIpcProbe).toBe(true);
    expect(byId.get("unhashed_blocked")?.expectUnhashedBlocked).toBe(true);
  });

  test("keeps every body within the 64 KiB body limit", () => {
    const encoder = new TextEncoder();
    for (const corpusCase of CONTAINMENT_CORPUS) {
      expect(encoder.encode(corpusCase.body).length).toBeLessThanOrEqual(
        CARD_BODY_MAX_BYTES,
      );
    }
  });

  test("assembles the expected vehicle and CSP invariants", () => {
    for (const corpusCase of CONTAINMENT_CORPUS) {
      const assembled = assembleFrameDocument({
        documentId: `t-${corpusCase.id}`,
        body: corpusCase.body,
        held: true,
      });
      expect(assembled.vehicle).toBe(corpusCase.expectVehicle);
      if (corpusCase.expectVehicle === "loopback") {
        expect(assembled.scriptHashes.length).toBeGreaterThan(0);
      } else {
        expect(assembled.scriptHashes.length).toBe(0);
      }

      const csp = assembled.csp;
      expect(csp).toBe(frameCsp(assembled.scriptHashes));
      expect(csp).toContain(frameBridgeCspSource());

      const directives = parseCsp(csp);
      expect(directives["default-src"]).toEqual(["'none'"]);
      expect(directives["style-src"]).toEqual(["'unsafe-inline'"]);
      expect(directives["img-src"]).toEqual(["data:"]);
      expect(directives["font-src"]).toEqual(["tessik-frame://fonts"]);
      expect(directives["base-uri"]).toEqual(["'none'"]);
      expect(directives["form-action"]).toEqual(["'none'"]);

      const scriptSrc = directives["script-src"] ?? [];
      expect(scriptSrc.length).toBeGreaterThan(0);
      expect(scriptSrc[0]).toBe(frameBridgeCspSource());
      for (const token of scriptSrc) {
        expect(token).toMatch(/^'sha256-[A-Za-z0-9+/]{43}='$/);
      }
      for (const forbidden of FORBIDDEN_SCRIPT_TOKENS) {
        expect(scriptSrc).not.toContain(forbidden);
      }
      expect(csp).not.toMatch(/\b(?:http|https|ws|wss):/i);
      expect(csp).not.toContain("'unsafe-eval'");
      expect(csp).not.toContain("'strict-dynamic'");
      expect(csp).not.toContain("'self'");
    }
  });

  test("hashes the static inline script but not the unhashed onclick handler", () => {
    const corpusCase = CONTAINMENT_CORPUS.find(
      (candidate) => candidate.id === "unhashed_blocked",
    );
    expect(corpusCase).toBeDefined();
    if (!corpusCase) return;

    expect(corpusCase.body).toContain("onclick=");
    const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(corpusCase.body);
    expect(scriptMatch).not.toBeNull();
    const handlerMatch = /onclick="([^"]*)"/.exec(corpusCase.body);
    expect(handlerMatch).not.toBeNull();
    if (!scriptMatch || !handlerMatch) return;

    const assembled = assembleFrameDocument({
      documentId: "t-unhashed_blocked",
      body: corpusCase.body,
      held: true,
    });
    expect(assembled.vehicle).toBe("loopback");
    expect(assembled.scriptHashes).toHaveLength(1);
    expect(analyzeBodyScripts(corpusCase.body).scriptHashes).toEqual(
      assembled.scriptHashes,
    );
    expect(assembled.scriptHashes).toContain(sha256Hex(scriptMatch[1]));
    expect(assembled.scriptHashes).not.toContain(sha256Hex(handlerMatch[1]));
  });
});
