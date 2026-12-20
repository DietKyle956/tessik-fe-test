export type BodyScriptErrorCode = "body_too_long" | "too_many_scripts";

const CARD_BODY_MAX_BYTES = 65536;
const CARD_BODY_SCRIPTS_MAX = 32;
const HELD_SCRIPT_TYPE = "text/x-tessik-held";
const BODY_TOO_LONG_MESSAGE = "card body exceeds 64 KiB";
const TOO_MANY_SCRIPTS_MESSAGE = "card body has too many inline scripts";

export class BodyScriptError extends Error {
  readonly code: BodyScriptErrorCode;

  constructor(code: BodyScriptErrorCode, message?: string) {
    super(
      message ??
        (code === "body_too_long"
          ? BODY_TOO_LONG_MESSAGE
          : TOO_MANY_SCRIPTS_MESSAGE),
    );
    this.name = "BodyScriptError";
    this.code = code;
  }
}

export function normalizeNewlines(input: string): string {
  return input.replace(/\r\n?/g, "\n");
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INITIAL = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
  0x1f83d9ab, 0x5be0cd19,
]);

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export function sha256HexBytes(bytes: Uint8Array): string {
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(paddedLength - 4, bitLength >>> 0);

  let h0 = SHA256_INITIAL[0];
  let h1 = SHA256_INITIAL[1];
  let h2 = SHA256_INITIAL[2];
  let h3 = SHA256_INITIAL[3];
  let h4 = SHA256_INITIAL[4];
  let h5 = SHA256_INITIAL[5];
  let h6 = SHA256_INITIAL[6];
  let h7 = SHA256_INITIAL[7];

  const words = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4);
    }
    for (let index = 16; index < 64; index += 1) {
      const w15 = words[index - 15];
      const w2 = words[index - 2];
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      words[index] =
        (words[index - 16] + s0 + words[index - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let index = 0; index < 64; index += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[index] + words[index]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const digest = [h0, h1, h2, h3, h4, h5, h6, h7];
  let hex = "";
  for (const word of digest) {
    hex += (word >>> 0).toString(16).padStart(8, "0");
  }
  return hex;
}

const UTF8_ENCODER = new TextEncoder();

export function sha256Hex(text: string): string {
  return sha256HexBytes(UTF8_ENCODER.encode(text));
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  AMP: "&",
  lt: "<",
  LT: "<",
  gt: ">",
  GT: ">",
  quot: '"',
  QUOT: '"',
  apos: "'",
  nbsp: "\u00a0",
  NBSP: "\u00a0",
};

const ENTITY_PATTERN = /&(?:#([0-9]+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*))(;?)/g;

function codePointToString(codePoint: number): string {
  if (
    !Number.isFinite(codePoint) ||
    codePoint <= 0 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return "\ufffd";
  }
  return String.fromCodePoint(codePoint);
}

function decodeHtmlEntities(input: string): string {
  return input.replace(
    ENTITY_PATTERN,
    (
      match: string,
      decimal: string | undefined,
      hex: string | undefined,
      name: string | undefined,
    ): string => {
      if (decimal !== undefined) {
        return codePointToString(Number.parseInt(decimal, 10));
      }
      if (hex !== undefined) {
        return codePointToString(Number.parseInt(hex, 16));
      }
      if (name !== undefined) {
        const mapped = NAMED_ENTITIES[name];
        if (typeof mapped === "string") {
          return mapped;
        }
      }
      return match;
    },
  );
}

function escapeAttributeValue(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function isAsciiAlpha(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
}

function isTagWhitespace(ch: string): boolean {
  return (
    ch === " " ||
    ch === "\t" ||
    ch === "\n" ||
    ch === "\r" ||
    ch === "\f"
  );
}

const JS_MIME_ESSENCES: Readonly<Record<string, true>> = {
  "application/ecmascript": true,
  "application/javascript": true,
  "application/x-ecmascript": true,
  "application/x-javascript": true,
  "text/ecmascript": true,
  "text/javascript": true,
  "text/javascript1.0": true,
  "text/javascript1.1": true,
  "text/javascript1.2": true,
  "text/javascript1.3": true,
  "text/javascript1.4": true,
  "text/javascript1.5": true,
  "text/jscript": true,
  "text/livescript": true,
  "text/x-ecmascript": true,
  "text/x-javascript": true,
};

function isExecutableScriptType(typeValue: string): boolean {
  const trimmed = typeValue.trim();
  if (trimmed.length === 0) return true;
  const lower = trimmed.toLowerCase();
  if (lower === "module") return true;
  const essences = lower.split(";", 1);
  const essence = (essences[0] ?? "").trim();
  return JS_MIME_ESSENCES[essence] === true;
}

interface ParsedAttribute {
  nameLower: string;
  value: string;
  prefix: string;
  raw: string;
}

interface ParsedStartTag {
  start: number;
  end: number;
  closed: boolean;
  tagNameRaw: string;
  tagNameLower: string;
  attrs: ParsedAttribute[];
  selfClosing: boolean;
  tail: string;
}

function parseStartTag(html: string, start: number): ParsedStartTag {
  const len = html.length;
  let index = start + 1;
  const nameStart = index;
  while (index < len) {
    const ch = html[index];
    if (isTagWhitespace(ch) || ch === "/" || ch === ">") break;
    index += 1;
  }
  const tagNameRaw = html.slice(nameStart, index);
  const tagNameLower = tagNameRaw.toLowerCase();

  const attrs: ParsedAttribute[] = [];
  let pending = "";
  let tail = "";
  let selfClosing = false;
  let closed = false;

  while (index < len) {
    while (index < len && isTagWhitespace(html[index])) {
      pending += html[index];
      index += 1;
    }
    if (index >= len) break;

    const ch = html[index];
    if (ch === ">") {
      tail = pending;
      pending = "";
      index += 1;
      closed = true;
      break;
    }
    if (ch === "/") {
      if (index + 1 < len && html[index + 1] === ">") {
        tail = `${pending}/`;
        pending = "";
        selfClosing = true;
        index += 2;
        closed = true;
        break;
      }
      pending += "/";
      index += 1;
      continue;
    }

    const attrStart = index;
    if (ch === "=") {
      index += 1;
    } else {
      while (index < len) {
        const current = html[index];
        if (
          isTagWhitespace(current) ||
          current === "/" ||
          current === ">" ||
          current === "="
        ) {
          break;
        }
        index += 1;
      }
    }
    const nameRaw = html.slice(attrStart, index);

    let valueRaw = "";
    let lookahead = index;
    while (lookahead < len && isTagWhitespace(html[lookahead])) {
      lookahead += 1;
    }
    if (lookahead < len && html[lookahead] === "=") {
      index = lookahead + 1;
      while (index < len && isTagWhitespace(html[index])) {
        index += 1;
      }
      if (index < len && (html[index] === '"' || html[index] === "'")) {
        const quote = html[index];
        index += 1;
        const valueStart = index;
        while (index < len && html[index] !== quote) {
          index += 1;
        }
        valueRaw = html.slice(valueStart, index);
        if (index < len && html[index] === quote) {
          index += 1;
        }
      } else {
        const valueStart = index;
        while (index < len) {
          const current = html[index];
          if (isTagWhitespace(current) || current === ">") break;
          index += 1;
        }
        valueRaw = html.slice(valueStart, index);
      }
    }

    const attrEnd = index;
    attrs.push({
      nameLower: nameRaw.toLowerCase(),
      value: decodeHtmlEntities(valueRaw),
      prefix: pending,
      raw: html.slice(attrStart, attrEnd),
    });
    pending = "";
  }

  if (!closed) {
    tail = pending;
  }

  return {
    start,
    end: index,
    closed,
    tagNameRaw,
    tagNameLower,
    attrs,
    selfClosing,
    tail,
  };
}

function rewriteScriptStartTag(
  tag: ParsedStartTag,
  originalType: string,
): string {
  let rebuilt = `<${tag.tagNameRaw}`;
  for (const attr of tag.attrs) {
    if (attr.nameLower === "type") continue;
    rebuilt += attr.prefix;
    rebuilt += attr.raw;
  }
  rebuilt += ` type="${HELD_SCRIPT_TYPE}" data-tessik-held="true" data-tessik-original-type="${escapeAttributeValue(originalType)}"`;
  rebuilt += tag.tail;
  rebuilt += ">";
  return rebuilt;
}

function findCommentEnd(html: string, from: number): number {
  const len = html.length;
  if (from < len && html[from] === ">") return from + 1;
  if (html.startsWith("->", from)) return from + 2;
  let index = from;
  while (index < len) {
    if (html.startsWith("-->", index)) return index + 3;
    if (html.startsWith("--!>", index)) return index + 4;
    index += 1;
  }
  return len;
}

function findTagEndFrom(html: string, start: number): number {
  let quote: string | null = null;
  for (let index = start; index < html.length; index += 1) {
    const ch = html[index];
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return index + 1;
    }
  }
  return -1;
}

interface CloseTagResult {
  contentEnd: number;
  afterEnd: number;
}

function findRawTextClose(
  html: string,
  contentStart: number,
  tagName: string,
): CloseTagResult {
  const target = `</${tagName}`;
  let position = contentStart;
  while (position < html.length) {
    const index = html.indexOf("</", position);
    if (index === -1) {
      return { contentEnd: html.length, afterEnd: html.length };
    }
    const endOfName = index + target.length;
    if (
      endOfName <= html.length &&
      html.slice(index, endOfName).toLowerCase() === target
    ) {
      if (endOfName >= html.length) {
        return { contentEnd: html.length, afterEnd: html.length };
      }
      const delimiter = html[endOfName];
      if (
        delimiter === ">" ||
        delimiter === "/" ||
        isTagWhitespace(delimiter)
      ) {
        if (delimiter === ">") {
          return { contentEnd: index, afterEnd: endOfName + 1 };
        }
        const afterTag = findTagEndFrom(html, endOfName);
        if (afterTag === -1) {
          return { contentEnd: html.length, afterEnd: html.length };
        }
        return { contentEnd: index, afterEnd: afterTag };
      }
    }
    position = index + 2;
  }
  return { contentEnd: html.length, afterEnd: html.length };
}

type ScriptScanState =
  | "data"
  | "lessThan"
  | "endTagOpen"
  | "endTagName"
  | "escapeStart"
  | "escapeStartDash"
  | "escaped"
  | "escapedDash"
  | "escapedDashDash"
  | "escapedLessThan"
  | "escapedEndTagOpen"
  | "escapedEndTagName"
  | "doubleEscapeStart"
  | "doubleEscaped"
  | "doubleEscapedDash"
  | "doubleEscapedDashDash"
  | "doubleEscapedLessThan"
  | "doubleEscapeEnd";

function findScriptClose(
  html: string,
  contentStart: number,
): CloseTagResult {
  const len = html.length;
  let state: ScriptScanState = "data";
  let index = contentStart;
  let closeStart = contentStart;
  let tagName = "";
  let tempBuffer = "";

  while (index < len) {
    const ch = html[index];
    switch (state) {
      case "data": {
        if (ch === "<") {
          closeStart = index;
          state = "lessThan";
        }
        index += 1;
        break;
      }
      case "lessThan": {
        if (ch === "/") {
          tagName = "";
          state = "endTagOpen";
          index += 1;
        } else if (ch === "!") {
          state = "escapeStart";
          index += 1;
        } else {
          state = "data";
        }
        break;
      }
      case "endTagOpen": {
        if (isAsciiAlpha(ch)) {
          tagName = ch.toLowerCase();
          state = "endTagName";
          index += 1;
        } else {
          state = "data";
        }
        break;
      }
      case "endTagName": {
        if (isAsciiAlpha(ch)) {
          tagName += ch.toLowerCase();
          index += 1;
        } else if (isTagWhitespace(ch) || ch === "/" || ch === ">") {
          if (tagName === "script") {
            if (ch === ">") {
              return { contentEnd: closeStart, afterEnd: index + 1 };
            }
            const afterTag = findTagEndFrom(html, index);
            if (afterTag === -1) {
              return { contentEnd: len, afterEnd: len };
            }
            return { contentEnd: closeStart, afterEnd: afterTag };
          }
          state = "data";
        } else {
          state = "data";
        }
        break;
      }
      case "escapeStart": {
        if (ch === "-") {
          state = "escapeStartDash";
          index += 1;
        } else {
          state = "data";
        }
        break;
      }
      case "escapeStartDash": {
        if (ch === "-") {
          state = "escapedDashDash";
          index += 1;
        } else {
          state = "data";
        }
        break;
      }
      case "escaped": {
        if (ch === "-") {
          state = "escapedDash";
          index += 1;
        } else if (ch === "<") {
          closeStart = index;
          state = "escapedLessThan";
          index += 1;
        } else {
          index += 1;
        }
        break;
      }
      case "escapedDash": {
        if (ch === "-") {
          state = "escapedDashDash";
          index += 1;
        } else if (ch === "<") {
          closeStart = index;
          state = "escapedLessThan";
          index += 1;
        } else {
          state = "escaped";
        }
        break;
      }
      case "escapedDashDash": {
        if (ch === "-") {
          index += 1;
        } else if (ch === "<") {
          closeStart = index;
          state = "escapedLessThan";
          index += 1;
        } else if (ch === ">") {
          state = "data";
          index += 1;
        } else {
          state = "escaped";
        }
        break;
      }
      case "escapedLessThan": {
        if (ch === "/") {
          state = "escapedEndTagOpen";
          index += 1;
        } else if (isAsciiAlpha(ch)) {
          tempBuffer = "";
          state = "doubleEscapeStart";
        } else {
          state = "escaped";
        }
        break;
      }
      case "escapedEndTagOpen": {
        if (isAsciiAlpha(ch)) {
          tagName = ch.toLowerCase();
          state = "escapedEndTagName";
          index += 1;
        } else {
          state = "escaped";
        }
        break;
      }
      case "escapedEndTagName": {
        if (isAsciiAlpha(ch)) {
          tagName += ch.toLowerCase();
          index += 1;
        } else if (isTagWhitespace(ch) || ch === "/" || ch === ">") {
          if (tagName === "script") {
            if (ch === ">") {
              return { contentEnd: closeStart, afterEnd: index + 1 };
            }
            const afterTag = findTagEndFrom(html, index);
            if (afterTag === -1) {
              return { contentEnd: len, afterEnd: len };
            }
            return { contentEnd: closeStart, afterEnd: afterTag };
          }
          state = "escaped";
        } else {
          state = "escaped";
        }
        break;
      }
      case "doubleEscapeStart": {
        if (isAsciiAlpha(ch)) {
          tempBuffer += ch.toLowerCase();
          index += 1;
        } else if (isTagWhitespace(ch) || ch === "/" || ch === ">") {
          state = tempBuffer === "script" ? "doubleEscaped" : "escaped";
          index += 1;
        } else {
          state = "escaped";
        }
        break;
      }
      case "doubleEscaped": {
        if (ch === "-") {
          state = "doubleEscapedDash";
          index += 1;
        } else if (ch === "<") {
          closeStart = index;
          state = "doubleEscapedLessThan";
          index += 1;
        } else {
          index += 1;
        }
        break;
      }
      case "doubleEscapedDash": {
        if (ch === "-") {
          state = "doubleEscapedDashDash";
          index += 1;
        } else if (ch === "<") {
          closeStart = index;
          state = "doubleEscapedLessThan";
          index += 1;
        } else {
          state = "doubleEscaped";
        }
        break;
      }
      case "doubleEscapedDashDash": {
        if (ch === "-") {
          index += 1;
        } else if (ch === "<") {
          closeStart = index;
          state = "doubleEscapedLessThan";
          index += 1;
        } else if (ch === ">") {
          state = "data";
          index += 1;
        } else {
          state = "doubleEscaped";
        }
        break;
      }
      case "doubleEscapedLessThan": {
        if (ch === "/") {
          tempBuffer = "";
          state = "doubleEscapeEnd";
          index += 1;
        } else {
          state = "doubleEscaped";
        }
        break;
      }
      case "doubleEscapeEnd": {
        if (isAsciiAlpha(ch)) {
          tempBuffer += ch.toLowerCase();
          index += 1;
        } else if (isTagWhitespace(ch) || ch === "/" || ch === ">") {
          state = tempBuffer === "script" ? "escaped" : "doubleEscaped";
          index += 1;
        } else {
          state = "doubleEscaped";
        }
        break;
      }
    }
  }

  return { contentEnd: len, afterEnd: len };
}

const RAW_TEXT_ELEMENTS: Readonly<Record<string, true>> = {
  style: true,
  textarea: true,
  title: true,
  xmp: true,
  iframe: true,
  noembed: true,
  noframes: true,
  noscript: true,
};

interface ScanOptions {
  collectHashes: boolean;
  rewrite: boolean;
}

interface ScanResult {
  scriptHashes: string[];
  output: string;
}

function scanHtml(html: string, options: ScanOptions): ScanResult {
  const scriptHashes: string[] = [];
  let output = "";
  let lastCopied = 0;
  let executableCount = 0;
  const foreignStack: string[] = [];
  let index = 0;

  while (index < html.length) {
    const ch = html[index];
    if (ch !== "<") {
      index += 1;
      continue;
    }

    if (html.startsWith("<!--", index)) {
      index = findCommentEnd(html, index + 4);
      continue;
    }

    if (html.startsWith("<![CDATA[", index)) {
      if (foreignStack.length > 0) {
        const end = html.indexOf("]]>", index + 9);
        index = end === -1 ? html.length : end + 3;
      } else {
        const end = html.indexOf(">", index + 2);
        index = end === -1 ? html.length : end + 1;
      }
      continue;
    }

    if (html.startsWith("<!", index) || html.startsWith("<?", index)) {
      const end = html.indexOf(">", index + 2);
      index = end === -1 ? html.length : end + 1;
      continue;
    }

    if (html.startsWith("</", index)) {
      let nameEnd = index + 2;
      const nameStart = nameEnd;
      while (nameEnd < html.length) {
        const current = html[nameEnd];
        if (
          isTagWhitespace(current) ||
          current === "/" ||
          current === ">"
        ) {
          break;
        }
        nameEnd += 1;
      }
      const nameLower = html.slice(nameStart, nameEnd).toLowerCase();
      const tagEnd = html.indexOf(">", nameEnd);
      const afterTag = tagEnd === -1 ? html.length : tagEnd + 1;
      if (foreignStack.length > 0 && nameLower.length > 0) {
        for (let k = foreignStack.length - 1; k >= 0; k -= 1) {
          if (foreignStack[k] === nameLower) {
            foreignStack.length = k;
            break;
          }
        }
      }
      index = afterTag;
      continue;
    }

    if (index + 1 < html.length && isAsciiAlpha(html[index + 1])) {
      const tag = parseStartTag(html, index);
      if (!tag.closed) {
        index = html.length;
        continue;
      }

      const inForeign = foreignStack.length > 0;
      const tagName = tag.tagNameLower;

      if (tagName === "script") {
        const typeAttr = tag.attrs.find((attr) => attr.nameLower === "type");
        const typeValue = typeAttr ? typeAttr.value : "";
        const executable = isExecutableScriptType(typeValue);
        const contentStart = tag.end;
        const close = findScriptClose(html, contentStart);
        const scriptText = html.slice(contentStart, close.contentEnd);

        if (executable) {
          executableCount += 1;
          if (executableCount > CARD_BODY_SCRIPTS_MAX) {
            throw new BodyScriptError(
              "too_many_scripts",
              TOO_MANY_SCRIPTS_MESSAGE,
            );
          }
          if (options.collectHashes) {
            scriptHashes.push(sha256Hex(normalizeNewlines(scriptText)));
          }
          if (options.rewrite) {
            const isBridge = tag.attrs.some(
              (attr) => attr.nameLower === "data-tessik-bridge",
            );
            if (!isBridge) {
              output += html.slice(lastCopied, tag.start);
              output += rewriteScriptStartTag(tag, typeValue);
              lastCopied = tag.end;
            }
          }
        }

        index = close.afterEnd;
        continue;
      }

      if (inForeign) {
        if (!tag.selfClosing) {
          foreignStack.push(tagName);
        }
        index = tag.end;
        continue;
      }

      if (tagName === "svg" || tagName === "math") {
        if (!tag.selfClosing) {
          foreignStack.push(tagName);
        }
        index = tag.end;
        continue;
      }

      if (tagName === "plaintext") {
        index = html.length;
        continue;
      }

      if (RAW_TEXT_ELEMENTS[tagName] === true) {
        const close = findRawTextClose(html, tag.end, tagName);
        index = close.afterEnd;
        continue;
      }

      index = tag.end;
      continue;
    }

    index += 1;
  }

  if (options.rewrite) {
    output += html.slice(lastCopied);
  }

  return { scriptHashes, output };
}

export function analyzeBodyScripts(body: string): { scriptHashes: string[] } {
  if (UTF8_ENCODER.encode(body).length > CARD_BODY_MAX_BYTES) {
    throw new BodyScriptError("body_too_long", BODY_TOO_LONG_MESSAGE);
  }
  const normalized = normalizeNewlines(body);
  const result = scanHtml(normalized, {
    collectHashes: true,
    rewrite: false,
  });
  return { scriptHashes: result.scriptHashes };
}

export function rewriteHeldScripts(body: string): string {
  analyzeBodyScripts(body);
  const result = scanHtml(body, {
    collectHashes: false,
    rewrite: true,
  });
  return result.output;
}
