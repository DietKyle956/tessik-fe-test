import {
  FRAME_BRIDGE_SHA256,
  FRAME_BRIDGE_SCRIPT,
} from "./bridgeScript";
import {
  BodyScriptError,
  analyzeBodyScripts,
  normalizeNewlines,
  rewriteHeldScripts,
  sha256Hex,
  sha256HexBytes,
} from "./bodyScripts";

export {
  analyzeBodyScripts,
  normalizeNewlines,
  sha256Hex,
  sha256HexBytes,
};

export const FRAME_SANDBOX = "allow-scripts";
export const FRAME_CSP_DEFAULT_SRC = "'none'";
export const FRAME_CSP_STYLE_SRC = "'unsafe-inline'";
export const FRAME_CSP_IMG_SRC = "data:";
export const FRAME_CSP_FONT_SRC = "tessik-frame://fonts";
export const FRAME_CSP_BASE_URI = "'none'";
export const FRAME_CSP_FORM_ACTION = "'none'";
export const FRAME_PARENT_FRAME_SRC = "http://127.0.0.1:*";
export const FRAME_PARENT_FRAME_META = "frame-src http://127.0.0.1:*";
export const FRAME_PATH_TOKEN_BYTES = 32;
export const CARD_BODY_MAX_BYTES = 65536;
export const CARD_BODY_SCRIPTS_MAX = 32;
export const CARD_MOUNTED_FRAMES_MAX = 8;
export const BRIDGE_PING_INTERVAL_MS = 2000;
export const BRIDGE_WATCHDOG_MAX_MISSES = 3;
export const HELD_SCRIPT_TYPE = "text/x-tessik-held";

export type FrameVehicle = "srcdoc" | "loopback";

export interface FrameAsset {
  name: string;
  contentType: string;
  bytes: Uint8Array;
}

export type FramePolicyErrorCode =
  | "invalid_document_id"
  | "invalid_hash"
  | "body_too_long"
  | "too_many_scripts"
  | "body_has_scripts"
  | "forbidden_body_vehicle";

const FRAME_POLICY_ERROR_MESSAGES: Record<FramePolicyErrorCode, string> = {
  invalid_document_id: "frame document id is invalid",
  invalid_hash: "frame sha256 digest must be 64 lowercase hex characters",
  body_too_long: "card body exceeds 64 KiB",
  too_many_scripts: "card body has too many inline scripts",
  body_has_scripts: "data-only frame document must not contain inline scripts",
  forbidden_body_vehicle: "body vehicle is not allowed",
};

export class FramePolicyError extends Error {
  readonly code: FramePolicyErrorCode;

  constructor(code: FramePolicyErrorCode) {
    super(FRAME_POLICY_ERROR_MESSAGES[code]);
    this.name = "FramePolicyError";
    this.code = code;
  }
}

export interface AssembledFrameDocument {
  vehicle: FrameVehicle;
  html: string;
  csp: string;
  scriptHashes: string[];
}

export interface AssembleFrameDocumentParams {
  documentId: string;
  body: string;
  vehicle?: FrameVehicle;
  held?: boolean;
}

const DOCUMENT_ID_MAX_BYTES = 128;
const DOCUMENT_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

const HELD_STYLE =
  "*,*::before,*::after{animation-play-state:paused!important;transition-duration:0s!important}";

export const FRAME_HOST_STYLESHEET = `:root { color-scheme: dark; }
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 14px;
  line-height: 1.5;
  color: #e6e8eb;
  background: #0b0c0e;
}
img, svg, video, canvas { max-width: 100%; height: auto; }
a { color: #8ab4f8; }`;

const utf8Encoder = new TextEncoder();

export function validateDocumentId(id: string): string {
  if (typeof id !== "string" || id.length === 0) {
    throw new FramePolicyError("invalid_document_id");
  }
  if (utf8Encoder.encode(id).length > DOCUMENT_ID_MAX_BYTES) {
    throw new FramePolicyError("invalid_document_id");
  }
  if (!DOCUMENT_ID_PATTERN.test(id)) {
    throw new FramePolicyError("invalid_document_id");
  }
  return id;
}

export function cspSha256Source(hex: string): string {
  if (typeof hex !== "string" || !SHA256_HEX_PATTERN.test(hex)) {
    throw new FramePolicyError("invalid_hash");
  }
  let binary = "";
  for (let index = 0; index < hex.length; index += 2) {
    binary += String.fromCharCode(Number.parseInt(hex.slice(index, index + 2), 16));
  }
  return `'sha256-${btoa(binary)}'`;
}

export function frameBridgeCspSource(): string {
  return cspSha256Source(FRAME_BRIDGE_SHA256);
}

export function frameCsp(bodyHashes: string[]): string {
  const sources: string[] = [];
  const seen = new Set<string>();
  const addSource = (source: string): void => {
    if (seen.has(source)) return;
    seen.add(source);
    sources.push(source);
  };
  addSource(frameBridgeCspSource());
  for (const hash of bodyHashes) {
    addSource(cspSha256Source(hash));
  }
  return `default-src ${FRAME_CSP_DEFAULT_SRC}; script-src ${sources.join(" ")}; style-src ${FRAME_CSP_STYLE_SRC}; img-src ${FRAME_CSP_IMG_SRC}; font-src ${FRAME_CSP_FONT_SRC}; base-uri ${FRAME_CSP_BASE_URI}; form-action ${FRAME_CSP_FORM_ACTION}`;
}

export function parentAppCsp(): string {
  return `default-src ${FRAME_CSP_DEFAULT_SRC}; script-src ${frameBridgeCspSource()}; style-src ${FRAME_CSP_STYLE_SRC}; img-src ${FRAME_CSP_IMG_SRC}; font-src ${FRAME_CSP_FONT_SRC}; ${FRAME_PARENT_FRAME_META}; base-uri ${FRAME_CSP_BASE_URI}; form-action ${FRAME_CSP_FORM_ACTION}`;
}

export function rejectBodyVehicleScheme(value: string): void {
  const normalized = value.trim().toLowerCase();
  if (
    normalized.startsWith("asset:") ||
    normalized.startsWith("blob:") ||
    normalized.startsWith("data:")
  ) {
    throw new FramePolicyError("forbidden_body_vehicle");
  }
}

function mapBodyScriptError(error: unknown): never {
  if (error instanceof BodyScriptError) {
    if (error.code === "body_too_long" || error.code === "too_many_scripts") {
      throw new FramePolicyError(error.code);
    }
  }
  throw error;
}

export function assembleFrameDocument(
  params: AssembleFrameDocumentParams,
): AssembledFrameDocument {
  const documentId = validateDocumentId(params.documentId);

  let scriptHashes: string[];
  try {
    scriptHashes = analyzeBodyScripts(params.body).scriptHashes;
  } catch (error) {
    mapBodyScriptError(error);
    throw error;
  }

  const rawVehicle = params.vehicle as string | undefined;
  if (
    rawVehicle !== undefined &&
    rawVehicle !== "srcdoc" &&
    rawVehicle !== "loopback"
  ) {
    throw new FramePolicyError("forbidden_body_vehicle");
  }

  let vehicle: FrameVehicle;
  if (rawVehicle === undefined) {
    vehicle = scriptHashes.length > 0 ? "loopback" : "srcdoc";
  } else {
    vehicle = rawVehicle;
  }

  if (vehicle === "srcdoc" && scriptHashes.length > 0) {
    throw new FramePolicyError("body_has_scripts");
  }

  const csp = frameCsp(vehicle === "loopback" ? scriptHashes : []);
  const held = params.held !== false;
  const bodyMarkup = held ? rewriteHeldScripts(params.body) : params.body;

  const headElements = [
    `<meta charset="utf-8">`,
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
    `<meta name="tessik-document-id" content="${documentId}">`,
    `<style data-tessik-host-style="true">${FRAME_HOST_STYLESHEET}</style>`,
  ];
  if (held) {
    headElements.push(
      `<style data-tessik-held-style="true">${HELD_STYLE}</style>`,
    );
  }
  headElements.push(
    `<script data-tessik-bridge="true">${FRAME_BRIDGE_SCRIPT}</script>`,
  );

  const html = `<!DOCTYPE html>
<html>
<head>
${headElements.join("\n")}
</head><body>
${bodyMarkup}
</body></html>`;

  return {
    vehicle,
    html,
    csp,
    scriptHashes,
  };
}
