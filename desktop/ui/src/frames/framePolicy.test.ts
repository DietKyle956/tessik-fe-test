import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  assertBridgeHashPinned,
  computeBridgeSha256,
} from "../../scripts/check-bridge";
import {
  renderFrameHostStylesheet,
  type TokensFile,
} from "../../scripts/gen-tokens";
import {
  FRAME_BRIDGE_PROTOCOL_VERSION,
  FRAME_BRIDGE_SHA256,
  FRAME_BRIDGE_SCRIPT,
} from "./bridgeScript";
import {
  FramePolicyError,
  FRAME_HOST_STYLESHEET,
  FRAME_SANDBOX,
  assembleFrameDocument,
  cspSha256Source,
  frameBridgeCspSource,
  frameCsp,
  normalizeNewlines,
  parentAppCsp,
  rejectBodyVehicleScheme,
  sha256Hex,
  sha256HexBytes,
  validateDocumentId,
  type FramePolicyErrorCode,
  type FrameVehicle,
} from "./framePolicy";

const EMPTY_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const HELLO_SHA256 =
  "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

const TOKENS = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../../../design/tokens.json", import.meta.url)),
    "utf8",
  ),
) as TokensFile;

function hexToRgbCss(hex: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) {
    throw new Error(`Expected 6-digit hex color, got ${hex}`);
  }
  const digits = match[1]!;
  const red = Number.parseInt(digits.slice(0, 2), 16);
  const green = Number.parseInt(digits.slice(2, 4), 16);
  const blue = Number.parseInt(digits.slice(4, 6), 16);
  return `rgb(${red} ${green} ${blue})`;
}

function ruleBlock(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(
    FRAME_HOST_STYLESHEET,
  );
  if (!match) {
    throw new Error(`Missing stylesheet rule for ${selector}`);
  }
  return match[0];
}

const ERROR_MESSAGES: Record<FramePolicyErrorCode, string> = {
  invalid_document_id: "frame document id is invalid",
  invalid_hash: "frame sha256 digest must be 64 lowercase hex characters",
  body_too_long: "card body exceeds 64 KiB",
  too_many_scripts: "card body has too many inline scripts",
  body_has_scripts:
    "data-only frame document must not contain inline scripts",
  forbidden_body_vehicle: "body vehicle is not allowed",
};

function expectPolicyError(
  action: () => unknown,
  code: FramePolicyErrorCode,
): void {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(FramePolicyError);
  const policyError = caught as FramePolicyError;
  expect(policyError.code).toBe(code);
  expect(policyError.message).toBe(ERROR_MESSAGES[code]);
}

function scriptSrcDirective(csp: string): string {
  const match = /(?:^|;\s*)script-src\s+([^;]*)/.exec(csp);
  if (!match) throw new Error(`csp has no script-src directive: ${csp}`);
  return match[1].trim();
}

describe("sha256 helpers", () => {
  test("known empty and hello digests", () => {
    expect(sha256Hex("")).toBe(EMPTY_SHA256);
    expect(sha256Hex("hello")).toBe(HELLO_SHA256);
    expect(sha256HexBytes(new TextEncoder().encode("hello"))).toBe(
      HELLO_SHA256,
    );
  });

  test("cspSha256Source known vectors", () => {
    expect(cspSha256Source(EMPTY_SHA256)).toBe(
      "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='",
    );
    expect(cspSha256Source(HELLO_SHA256)).toBe(
      "'sha256-LPJNul+wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ='",
    );
    expect(cspSha256Source(sha256Hex("alert(1)"))).toBe(
      "'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='",
    );
  });

  test("rejects invalid sha256 digests", () => {
    const invalid = [
      "",
      "a".repeat(63),
      "a".repeat(65),
      "A".repeat(64),
      "g".repeat(64),
      `sha256-${"a".repeat(64)}`,
      ` ${"a".repeat(64)}`,
    ];
    for (const hash of invalid) {
      expectPolicyError(() => cspSha256Source(hash), "invalid_hash");
      expectPolicyError(() => frameCsp([hash]), "invalid_hash");
    }
  });

  test("normalizes newlines", () => {
    expect(normalizeNewlines("a\r\nb\rc")).toBe("a\nb\nc");
  });
});

describe("frame csp", () => {
  test("bridge-only csp is exact", () => {
    const bridge = frameBridgeCspSource();
    expect(bridge).toBe(cspSha256Source(FRAME_BRIDGE_SHA256));
    expect(frameCsp([])).toBe(
      `default-src 'none'; script-src ${bridge}; style-src 'unsafe-inline'; img-src data:; font-src tessik-frame://fonts; base-uri 'none'; form-action 'none'`,
    );
  });

  test("body hashes keep first-seen order and dedupe by csp source", () => {
    const first = "a".repeat(64);
    const second = "b".repeat(64);
    const firstSource = cspSha256Source(first);
    const secondSource = cspSha256Source(second);
    const bridge = frameBridgeCspSource();

    expect(scriptSrcDirective(frameCsp([first, first, second]))).toBe(
      `${bridge} ${firstSource} ${secondSource}`,
    );
    expect(scriptSrcDirective(frameCsp([second, first]))).toBe(
      `${bridge} ${secondSource} ${firstSource}`,
    );
    expect(scriptSrcDirective(frameCsp([FRAME_BRIDGE_SHA256]))).toBe(bridge);
  });

  test("script-src forbids dangerous sources", () => {
    const body = frameCsp(["a".repeat(64)]);
    const bridgeOnly = frameCsp([]);
    const scriptSrcs = [
      scriptSrcDirective(body),
      scriptSrcDirective(bridgeOnly),
      scriptSrcDirective(parentAppCsp()),
    ];
    const hashSourcePattern = /^'sha256-[A-Za-z0-9+/]{43}='$/;
    const forbiddenTokens = [
      "'unsafe-inline'",
      "'unsafe-eval'",
      "'strict-dynamic'",
      "'self'",
      "self",
      "http:",
      "https:",
      "ws:",
      "wss:",
    ];
    for (const scriptSrc of scriptSrcs) {
      const tokens = scriptSrc.split(/\s+/);
      expect(tokens.length).toBeGreaterThan(0);
      for (const token of tokens) {
        expect(token).toMatch(hashSourcePattern);
      }
      for (const token of forbiddenTokens) {
        expect(tokens).not.toContain(token);
      }
      expect(scriptSrc).not.toMatch(/\b(?:http|https|ws|wss):/i);
    }
  });

  test("parent app csp is exact and has one frame-src", () => {
    const csp = parentAppCsp();
    expect(csp).toBe(
      `default-src 'none'; script-src ${frameBridgeCspSource()}; style-src 'unsafe-inline'; img-src data:; font-src tessik-frame://fonts; frame-src http://127.0.0.1:*; base-uri 'none'; form-action 'none'`,
    );
    expect(csp).toContain("frame-src http://127.0.0.1:*;");
    expect(csp.match(/frame-src/g)?.length).toBe(1);
  });
});

describe("document id validation", () => {
  test("accepts valid ids", () => {
    for (const id of [
      "card-1",
      "card_1.test:abc",
      "A".repeat(128),
      "x",
    ]) {
      expect(() => validateDocumentId(id)).not.toThrow();
    }
  });

  test("rejects invalid ids", () => {
    for (const id of [
      "",
      "A".repeat(129),
      "has space",
      "slash/id",
      "plus+",
      "caf\u00e9",
      "line\nbreak",
    ]) {
      expectPolicyError(() => validateDocumentId(id), "invalid_document_id");
    }
  });
});

describe("assembleFrameDocument", () => {
  test("assembles a data-only srcdoc document", () => {
    const body = "<h1>Hello</h1>\n<p>Body</p>";
    const doc = assembleFrameDocument({ documentId: "card-1", body });

    expect(doc.vehicle).toBe("srcdoc");
    expect(doc.scriptHashes).toEqual([]);
    expect(doc.csp).toBe(frameCsp([]));
    expect(doc.html).toContain("<!DOCTYPE html>");
    expect(doc.html).toContain('<html lang="en">');
    expect(doc.html).not.toContain("<html>\n");
    expect(doc.html).toContain('<meta charset="utf-8">');
    expect(doc.html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${doc.csp}">`,
    );
    expect(doc.html).toContain(
      '<meta name="tessik-document-id" content="card-1">',
    );
    expect(doc.html).toContain(
      `<style data-tessik-host-style="true">${FRAME_HOST_STYLESHEET}</style>`,
    );
    expect(doc.html).toContain(
      `<script data-tessik-bridge="true">${FRAME_BRIDGE_SCRIPT}</script>`,
    );
    expect(doc.html).toContain(`</head><body>\n${body}\n</body></html>`);

    expect(FRAME_HOST_STYLESHEET).toContain("color-scheme: dark");
    expect(FRAME_HOST_STYLESHEET).toContain("margin: 0");
    expect(FRAME_HOST_STYLESHEET).not.toMatch(/url\(|@import|https?:\/\//);
  });

  test("assembles scripted bodies over loopback and holds scripts", () => {
    const body =
      '<button>go</button><script>console.log("hi")</script>';
    const doc = assembleFrameDocument({ documentId: "card-2", body });

    expect(doc.vehicle).toBe("loopback");
    expect(doc.scriptHashes).toEqual([
      sha256Hex(normalizeNewlines('console.log("hi")')),
    ]);
    expect(doc.csp).toBe(frameCsp(doc.scriptHashes));
    expect(doc.csp).toContain(cspSha256Source(doc.scriptHashes[0]));
    expect(doc.html).toContain('<html lang="en">');
    expect(doc.html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${doc.csp}">`,
    );
    expect(doc.html).toMatch(/type=["']text\/x-tessik-held["']/);
    expect(doc.html).toMatch(/data-tessik-held=["']true["']/);
    expect(doc.html).toMatch(/data-tessik-original-type=/);
    expect(doc.html).toContain("console.log");
    expect(doc.html).not.toContain('<script>console.log("hi")</script>');
  });

  test("held:false leaves body scripts executable without held script markers", () => {
    const body = "<p>run</p><script>console.log(1)</script>";
    const doc = assembleFrameDocument({
      documentId: "card-3",
      body,
      held: false,
    });

    expect(doc.vehicle).toBe("loopback");
    expect(doc.html).toContain(`</head><body>\n${body}\n</body></html>`);
    expect(doc.html).toContain("<script>console.log(1)</script>");
    expect(doc.html).not.toContain('<style data-tessik-held-style="true">');
    expect(doc.html).not.toMatch(/<script\s[^>]*data-tessik-held=/);
    expect(doc.html).not.toContain("data-tessik-original-type=");
    expect(doc.html).not.toContain('type="text/x-tessik-held"');
  });

  test("data-only srcdoc rejects scripts", () => {
    expectPolicyError(
      () =>
        assembleFrameDocument({
          documentId: "card-4",
          body: "<script>1</script>",
          vehicle: "srcdoc",
        }),
      "body_has_scripts",
    );
  });

  test("rejects forbidden body vehicles", () => {
    for (const value of [
      "data:text/html,<h1>x</h1>",
      "  ASSET://example/card",
      "Blob:https://example/abc",
      " DATA:,",
    ]) {
      expectPolicyError(
        () => rejectBodyVehicleScheme(value),
        "forbidden_body_vehicle",
      );
    }
    expect(() => rejectBodyVehicleScheme("https://example.com")).not.toThrow();
    expect(() => rejectBodyVehicleScheme("srcdoc")).not.toThrow();

    for (const vehicle of ["asset://x", "blob:x", "data:text/html", "url"]) {
      expectPolicyError(
        () =>
          assembleFrameDocument({
            documentId: "card-5",
            body: "<p>x</p>",
            vehicle: vehicle as unknown as FrameVehicle,
          }),
        "forbidden_body_vehicle",
      );
    }
  });

  test("maps body size and script count limits", () => {
    expect(() =>
      assembleFrameDocument({
        documentId: "card-6",
        body: "a".repeat(65536),
      }),
    ).not.toThrow();
    expectPolicyError(
      () =>
        assembleFrameDocument({
          documentId: "card-6",
          body: "a".repeat(65537),
        }),
      "body_too_long",
    );

    expect(() =>
      assembleFrameDocument({
        documentId: "card-7",
        body: "<script>1</script>".repeat(32),
      }),
    ).not.toThrow();
    expectPolicyError(
      () =>
        assembleFrameDocument({
          documentId: "card-7",
          body: "<script>1</script>".repeat(33),
        }),
      "too_many_scripts",
    );
  });
});

describe("frame host stylesheet", () => {
  const palette = TOKENS.palette;
  const canvasRgb = hexToRgbCss(palette.canvas!);
  const panelRgb = hexToRgbCss(palette.panel!);
  const elevatedRgb = hexToRgbCss(palette.elevated!);
  const lineRgb = hexToRgbCss(palette.line!);
  const fgRgb = hexToRgbCss(palette.fg!);
  const fgSecondaryRgb = hexToRgbCss(palette.fgSecondary!);
  const fgMutedRgb = hexToRgbCss(palette.fgMuted!);
  const spiceRgb = hexToRgbCss(palette.spice!);
  const bodyType = TOKENS.typography.body as {
    size: string;
    lineHeight: string;
  };
  const titleType = TOKENS.typography.title as {
    size: string;
    lineHeight: string;
  };
  const metadataType = TOKENS.typography.metadata as {
    size: string;
    lineHeight: string;
  };

  test("matches the token-derived renderer", () => {
    expect(FRAME_HOST_STYLESHEET).toBe(renderFrameHostStylesheet(TOKENS));
  });

  test("uses warm token-derived colors without hex literals", () => {
    expect(FRAME_HOST_STYLESHEET).toContain(":root { color-scheme: dark; }");
    expect(ruleBlock("body")).toContain(`color: ${fgRgb};`);
    expect(ruleBlock("body")).toContain(`background: ${canvasRgb};`);
    expect(FRAME_HOST_STYLESHEET).toContain(fgSecondaryRgb);
    expect(FRAME_HOST_STYLESHEET).toContain(fgMutedRgb);
    expect(ruleBlock("a")).toContain(`color: ${spiceRgb};`);
    expect(FRAME_HOST_STYLESHEET).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    for (const cold of ["#0b0c0e", "#e6e8eb", "#8ab4f8"]) {
      expect(FRAME_HOST_STYLESHEET.toLowerCase()).not.toContain(cold);
    }
  });

  test("uses the token sans font, 13px body type, and visible padding", () => {
    const body = ruleBlock("body");
    expect(body).toContain(
      `font-family: ${TOKENS.typography.fontFamilySans};`,
    );
    expect(body).toContain(`font-size: ${bodyType.size};`);
    expect(body).toContain(`line-height: ${bodyType.lineHeight};`);
    expect(body).toContain(`padding: ${TOKENS.spacing["4"]};`);
    expect(body).toContain("padding: 16px;");
  });

  test("styles headings below the host Card title size", () => {
    for (const selector of ["h1", "h2", "h3", "h4"]) {
      const block = ruleBlock(selector);
      expect(block).toContain("font-weight: 600;");
      expect(block).toContain("margin:");
      const size = /font-size:\s*(\d+)px/.exec(block);
      expect(size).not.toBeNull();
      expect(Number(size![1])).toBeLessThanOrEqual(16);
    }
    expect(ruleBlock("h1")).toContain(`font-size: ${titleType.size};`);
    expect(ruleBlock("h2")).toContain(`font-size: ${titleType.size};`);
    expect(ruleBlock("h3")).toContain(`font-size: ${bodyType.size};`);
    expect(ruleBlock("h4")).toContain(`font-size: ${metadataType.size};`);
  });

  test("styles paragraphs, lists, tables, and blockquotes", () => {
    expect(ruleBlock("p")).toContain("margin:");
    expect(ruleBlock("ul, ol")).toContain(`padding-left:`);
    expect(ruleBlock("li")).toContain("margin:");
    expect(ruleBlock("table")).toContain("border-collapse: collapse;");
    expect(ruleBlock("th, td")).toContain(
      `border: ${TOKENS.border.width} solid ${lineRgb};`,
    );
    expect(ruleBlock("th, td")).toContain(
      `padding: ${TOKENS.spacing["2"]} ${TOKENS.spacing["3"]};`,
    );
    expect(ruleBlock("th")).toContain("font-weight: 600;");
    expect(ruleBlock("th")).toContain(`background: ${panelRgb};`);
    expect(ruleBlock("blockquote")).toContain(
      `border-left: ${TOKENS.focus.ringWidth} solid ${spiceRgb};`,
    );
    expect(ruleBlock("blockquote")).toContain(`color: ${fgSecondaryRgb};`);
    expect(ruleBlock("blockquote")).toContain(`background: ${panelRgb};`);
  });

  test("styles inline code and pre blocks", () => {
    const shared = ruleBlock("code, pre");
    expect(shared).toContain(
      `font-family: ${TOKENS.typography.fontFamilyMono};`,
    );
    expect(shared).toContain(`background: ${elevatedRgb};`);
    expect(shared).toContain(`border-radius: ${TOKENS.radius.control};`);
    expect(ruleBlock("code")).toContain("padding:");
    expect(ruleBlock("pre")).toContain(`padding: ${TOKENS.spacing["4"]};`);
    expect(ruleBlock("pre")).toContain(
      `border-radius: ${TOKENS.radius.panel};`,
    );
  });

  test("constrains media, focus, selection, and avoids network loads", () => {
    expect(FRAME_HOST_STYLESHEET).toContain("max-width: 100%");
    expect(ruleBlock(":focus-visible")).toContain(
      `outline: ${TOKENS.focus.ringWidth} solid ${spiceRgb};`,
    );
    expect(ruleBlock(":focus-visible")).toContain(
      `outline-offset: ${TOKENS.focus.ringOffset};`,
    );
    expect(ruleBlock("::selection")).toContain(`background: ${spiceRgb};`);
    expect(ruleBlock("::selection")).toContain(`color: ${canvasRgb};`);
    expect(FRAME_HOST_STYLESHEET).toContain(
      "@media (prefers-reduced-motion: reduce)",
    );
    expect(FRAME_HOST_STYLESHEET).toContain("animation: none !important");
    expect(FRAME_HOST_STYLESHEET).toContain("transition: none !important");
    expect(FRAME_HOST_STYLESHEET).not.toMatch(/url\(|@import|https?:\/\//i);
  });

  test("keeps author inline CSS allowed and CSP/sandbox unchanged", () => {
    const authorStyle = "<style>.author-note { color: inherit; }</style>";
    const body = `${authorStyle}<p class="author-note">Hello</p>`;
    const doc = assembleFrameDocument({ documentId: "card-style", body });

    expect(FRAME_SANDBOX).toBe("allow-scripts");
    expect(doc.vehicle).toBe("srcdoc");
    expect(doc.csp).toBe(frameCsp([]));
    expect(doc.csp).toContain("style-src 'unsafe-inline'");
    expect(doc.html).toContain(body);
    const hostStyleIndex = doc.html.indexOf(
      '<style data-tessik-host-style="true">',
    );
    const headEndIndex = doc.html.indexOf("</head>");
    const authorStyleIndex = doc.html.indexOf(authorStyle);
    expect(hostStyleIndex).toBeGreaterThanOrEqual(0);
    expect(hostStyleIndex).toBeLessThan(headEndIndex);
    expect(authorStyleIndex).toBeGreaterThan(headEndIndex);
    expect(doc.html).toContain(
      `<style data-tessik-host-style="true">${FRAME_HOST_STYLESHEET}</style>`,
    );
  });
});

describe("bridge script", () => {
  test("pin matches the actual script hash", () => {
    expect(FRAME_BRIDGE_PROTOCOL_VERSION).toBe("1.0.0");
    expect(FRAME_BRIDGE_SHA256).toMatch(/^[0-9a-f]{64}$/);
    expect(computeBridgeSha256()).toBe(FRAME_BRIDGE_SHA256);
    expect(() => assertBridgeHashPinned()).not.toThrow();
  });

  test("script is self-contained and inline-safe", () => {
    expect(FRAME_BRIDGE_SCRIPT).toContain("tessik-document-id");
    expect(FRAME_BRIDGE_SCRIPT).toContain("protocolVersion");
    expect(FRAME_BRIDGE_SCRIPT).toContain("pauseAnimations");
    expect(FRAME_BRIDGE_SCRIPT).toContain("unpauseAnimations");
    expect(FRAME_BRIDGE_SCRIPT).toContain('"ready"');
    expect(FRAME_BRIDGE_SCRIPT).toContain('"pong"');
    expect(FRAME_BRIDGE_SCRIPT).toContain("data-tessik-held");
    expect(FRAME_BRIDGE_SCRIPT).toContain("tessik-held-style");
    expect(FRAME_BRIDGE_SCRIPT.toLowerCase()).not.toContain("</script");
    expect(FRAME_BRIDGE_SCRIPT).not.toMatch(
      /\b(?:import|export|require)\b/,
    );
  });
});
