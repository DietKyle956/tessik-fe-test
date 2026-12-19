import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MESSAGES_GENERATED_HEADER,
  extractPlaceholders,
  renderMessagesTs,
  type CatalogFile,
} from "../../scripts/gen-messages";
import {
  DEFAULT_LOCALE,
  LOCALES,
  MESSAGE_IDS,
  formatMessage,
  getMessage,
  messages,
  type Locale,
} from "./messages";

const MESSAGES_DIR = fileURLToPath(
  new URL("../../../../design/messages", import.meta.url),
);
const MESSAGES_TS_FILE = fileURLToPath(new URL("./messages.ts", import.meta.url));
const UI_SRC_DIR = fileURLToPath(new URL("..", import.meta.url));

const CATALOG_FILES = readdirSync(MESSAGES_DIR)
  .filter((entry) => entry.endsWith(".json"))
  .sort();

const CATALOGS: CatalogFile[] = CATALOG_FILES.map((entry) => {
  const parsed = JSON.parse(
    readFileSync(join(MESSAGES_DIR, entry), "utf8"),
  ) as CatalogFile;
  return parsed;
});

const COMMITTED_MESSAGES = readFileSync(MESSAGES_TS_FILE, "utf8");

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "generated") {
        continue;
      }
      collectSourceFiles(full, out);
      continue;
    }
    if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !entry.name.includes(".test.") &&
      !entry.name.includes(".spec.")
    ) {
      out.push(full);
    }
  }
  return out;
}

function skipQuoted(source: string, start: number): number {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    if (source[i] === "\\") {
      i += 2;
      continue;
    }
    if (source[i] === quote) {
      return i + 1;
    }
    i++;
  }
  return i;
}

function skipComment(source: string, start: number): number {
  if (source[start + 1] === "/") {
    const newline = source.indexOf("\n", start + 2);
    return newline === -1 ? source.length : newline + 1;
  }
  if (source[start + 1] === "*") {
    const end = source.indexOf("*/", start + 2);
    return end === -1 ? source.length : end + 2;
  }
  return start;
}

function skipBraced(source: string, openIndex: number): number {
  let depth = 1;
  let i = openIndex + 1;
  while (i < source.length && depth > 0) {
    const ch = source[i];
    if (ch === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) {
      i = skipComment(source, i);
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = skipQuoted(source, i);
      continue;
    }
    if (ch === "`") {
      i = skipTemplate(source, i);
      continue;
    }
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
    }
    i++;
  }
  return i;
}

function skipTemplate(source: string, start: number): number {
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "`") {
      return i + 1;
    }
    if (ch === "$" && source[i + 1] === "{") {
      i = skipBraced(source, i + 1);
      continue;
    }
    i++;
  }
  return i;
}

const JSX_PREDECESSOR_KEYWORDS: Record<string, true> = {
  return: true,
  yield: true,
  case: true,
  else: true,
  do: true,
  default: true,
  await: true,
  in: true,
  of: true,
  new: true,
  throw: true,
  typeof: true,
  void: true,
  delete: true,
};

function isJsxStart(source: string, index: number): boolean {
  const next = source[index + 1];
  if (next === undefined) {
    return false;
  }

  if (next === ">") {
    // Fragment; fall through to predecessor check.
  } else if (/[A-Za-z_$]/.test(next)) {
    let j = index + 2;
    while (j < source.length && /[A-Za-z0-9_$.-]/.test(source[j]!)) {
      j++;
    }
    const afterName = source[j];
    if (
      afterName !== undefined &&
      afterName !== ">" &&
      afterName !== "/" &&
      !/\s/.test(afterName)
    ) {
      return false;
    }
  } else {
    return false;
  }

  let j = index - 1;
  while (j >= 0 && /\s/.test(source[j]!)) {
    j--;
  }
  if (j < 0) {
    return true;
  }

  const prev = source[j]!;
  if (/[A-Za-z0-9_$]/.test(prev)) {
    let k = j;
    while (k >= 0 && /[A-Za-z0-9_$]/.test(source[k]!)) {
      k--;
    }
    return JSX_PREDECESSOR_KEYWORDS[source.slice(k + 1, j + 1)] === true;
  }

  return "([{,:=?&|!;>".includes(prev);
}

const STRING_LITERAL_ATTRIBUTE =
  /(?:^|\s)(?:title|aria-label|aria-description|alt|placeholder|label)\s*=\s*(?:"|'|\{\s*(?:"|'|`))/g;

function parseJsxElement(
  source: string,
  start: number,
  report: (reason: string) => void,
): number {
  let i = start + 1;
  let selfClosing = false;

  if (source[i] === ">") {
    // Fragment opening tag.
    i++;
  } else {
    // Tag name (possibly namespaced / member expression).
    while (i < source.length && /[A-Za-z0-9_$.:-]/.test(source[i]!)) {
      i++;
    }
    // Scan attributes until the opening tag closes.
    while (i < source.length) {
      const ch = source[i];
      if (ch === "/" && source[i + 1] === ">") {
        selfClosing = true;
        i += 2;
        break;
      }
      if (ch === ">") {
        i++;
        break;
      }
      if (ch === '"' || ch === "'") {
        i = skipQuoted(source, i);
        continue;
      }
      if (ch === "`") {
        i = skipTemplate(source, i);
        continue;
      }
      if (ch === "{") {
        i = skipBraced(source, i);
        continue;
      }
      i++;
    }

    const openingTag = source.slice(start, i);
    STRING_LITERAL_ATTRIBUTE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = STRING_LITERAL_ATTRIBUTE.exec(openingTag)) !== null) {
      report(`string-literal JSX attribute: ${match[0].trim()}`);
    }
  }

  if (selfClosing) {
    return i;
  }

  while (i < source.length) {
    const ch = source[i];
    if (ch === "<") {
      if (source[i + 1] === "/") {
        const closeEnd = source.indexOf(">", i + 2);
        return closeEnd === -1 ? source.length : closeEnd + 1;
      }
      if (source[i + 1] === "!") {
        if (source.startsWith("<!--", i)) {
          const end = source.indexOf("-->", i + 4);
          i = end === -1 ? source.length : end + 3;
          continue;
        }
        const end = source.indexOf(">", i + 2);
        i = end === -1 ? source.length : end + 1;
        continue;
      }
      i = parseJsxElement(source, i, report);
      continue;
    }
    if (ch === "{") {
      i = scanCode(source, i + 1, true, report);
      continue;
    }

    const textStart = i;
    while (
      i < source.length &&
      source[i] !== "<" &&
      source[i] !== "{"
    ) {
      i++;
    }
    const text = source.slice(textStart, i);
    if (/\p{L}/u.test(text)) {
      report(
        `JSX text contains literal letters: ${JSON.stringify(text.trim().slice(0, 60))}`,
      );
    }
  }

  return i;
}

function scanCode(
  source: string,
  start: number,
  stopAtBrace: boolean,
  report: (reason: string) => void,
): number {
  let i = start;
  let braceDepth = 0;

  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) {
      i = skipComment(source, i);
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = skipQuoted(source, i);
      continue;
    }
    if (ch === "`") {
      i = skipTemplate(source, i);
      continue;
    }
    if (stopAtBrace) {
      if (ch === "{") {
        braceDepth++;
        i++;
        continue;
      }
      if (ch === "}") {
        if (braceDepth === 0) {
          return i + 1;
        }
        braceDepth--;
        i++;
        continue;
      }
    }
    if (ch === "<" && isJsxStart(source, i)) {
      i = parseJsxElement(source, i, report);
      continue;
    }
    i++;
  }

  return i;
}

function scanSourceForViolations(source: string, file = "<source>"): string[] {
  const violations: string[] = [];
  const report = (reason: string) => {
    violations.push(`${file}: ${reason}`);
  };

  scanCode(source, 0, false, report);

  if (
    /\bdocument\s*\.\s*title\s*=\s*(?:"[^"\n]*"|'[^'\n]*'|`[^`$\n]*`)/.test(
      source,
    )
  ) {
    report("document.title is assigned a string literal");
  }

  if (/harness/i.test(source)) {
    report("source contains the word 'harness'");
  }

  return violations;
}

describe("generated message catalog drift", () => {
  test("committed messages.ts equals renderMessagesTs of JSON sources", () => {
    const rendered = renderMessagesTs(CATALOGS);

    expect(COMMITTED_MESSAGES).toBe(rendered);
    expect(COMMITTED_MESSAGES.startsWith(MESSAGES_GENERATED_HEADER)).toBe(true);
    expect(COMMITTED_MESSAGES.endsWith("\n")).toBe(true);
  });

  test("generator output is deterministic and order-independent", () => {
    const forward = renderMessagesTs(CATALOGS);
    const reversed = renderMessagesTs([...CATALOGS].reverse());

    expect(forward).toBe(reversed);
    expect(forward).toBe(renderMessagesTs(CATALOGS));
  });

  test("committed generated exports match catalogs", () => {
    expect([...LOCALES]).toEqual(
      CATALOGS.map((catalog) => catalog.locale as Locale).sort(),
    );
    expect(DEFAULT_LOCALE).toBe("en");
    expect(MESSAGE_IDS.length).toBeGreaterThan(0);

    for (const catalog of CATALOGS) {
      for (const id of MESSAGE_IDS) {
        expect(messages[catalog.locale as Locale][id]).toBe(
          catalog.messages[id],
        );
      }
    }
  });
});

describe("message catalog sources", () => {
  test("catalogs are non-empty with well-formed placeholders", () => {
    expect(CATALOGS.length).toBeGreaterThan(0);

    for (const catalog of CATALOGS) {
      expect(typeof catalog.locale).toBe("string");
      expect(catalog.locale.length).toBeGreaterThan(0);

      const entries = Object.entries(catalog.messages);
      expect(entries.length).toBeGreaterThan(0);

      for (const [id, text] of entries) {
        expect(id.length).toBeGreaterThan(0);
        expect(typeof text).toBe("string");
        expect(text.trim().length).toBeGreaterThan(0);

        const placeholders = extractPlaceholders(text);
        for (const name of placeholders) {
          expect(name).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/);
        }
        const leftover = text.replace(
          /\{[A-Za-z_][A-Za-z0-9_]*\}/g,
          "",
        );
        expect(leftover).not.toMatch(/[{}]/);
      }
    }
  });

  test("all catalogs share message ids and placeholders", () => {
    const expectedIds = Object.keys(CATALOGS[0]!.messages).sort();

    for (const catalog of CATALOGS) {
      expect(Object.keys(catalog.messages).sort()).toEqual(expectedIds);
      for (const id of expectedIds) {
        expect(extractPlaceholders(catalog.messages[id]!)).toEqual(
          extractPlaceholders(CATALOGS[0]!.messages[id]!),
        );
      }
    }
  });

  test("catalog vocabulary avoids implementation nouns", () => {
    const forbidden: RegExp[] = [
      /\bharness\b/i,
      /\brecord\b/i,
      /\bevent\b/i,
      /\bwake\b/i,
      /\bsession\b/i,
      /\bartifact\b/i,
      /\bworktree\b/i,
      /\bintegration\s+branch\b/i,
      /\bcard\s+revision\b/i,
      /\bcard\s+resolution\b/i,
    ];

    for (const catalog of CATALOGS) {
      for (const [id, text] of Object.entries(catalog.messages)) {
        for (const pattern of forbidden) {
          expect(pattern.test(text)).toBe(false);
          expect(pattern.test(id)).toBe(false);
        }
      }
    }
  });
});

describe("message accessors and formatting", () => {
  test("getMessage returns catalog text and supports locale", () => {
    expect(getMessage("app.title")).toBe("Tessik");
    expect(getMessage("demo.shapes.sphere", "en")).toBe("Sphere");
    expect(getMessage("demo.hint", "en")).toBe(
      "Drag to rotate | Scroll to zoom | Double-click to reset view",
    );
  });

  test("formatMessage replaces placeholders and supports locale", () => {
    expect(
      formatMessage("demo.controls.particleSize", { value: 0.5 }),
    ).toBe("Particle Size: 0.5");
    expect(
      formatMessage("demo.controls.rotationSpeed", { value: 0.1 }, "en"),
    ).toBe("Rotation Speed: 0.1");
    expect(
      formatMessage("demo.controls.bloomStrength", { value: "high" }),
    ).toBe("Bloom Strength: high");
    expect(formatMessage("app.title")).toBe("Tessik");
    expect(formatMessage("app.title", undefined, "en")).toBe("Tessik");
  });

  test("formatMessage throws on a missing placeholder parameter", () => {
    expect(() =>
      formatMessage(
        "demo.controls.particleSize",
        {} as { value: string | number },
      ),
    ).toThrow(/Missing parameter "value"/);
  });
});

describe("plain-language UI source scan", () => {
  test("UI sources contain no literal interface copy or 'harness'", () => {
    const files = collectSourceFiles(UI_SRC_DIR);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const relative = file.slice(UI_SRC_DIR.length + 1);
      const source = readFileSync(file, "utf8");
      violations.push(...scanSourceForViolations(source, relative));
    }

    expect(violations).toEqual([]);
  });

  test("generated messages module does not mention 'harness'", () => {
    expect(/harness/i.test(COMMITTED_MESSAGES)).toBe(false);
  });

  test("scanner flags literal JSX text, string attributes, and document.title", () => {
    const bad = [
      'const el = <div>Hardcoded copy</div>;',
      'const el = <button title="Reset">x</button>;',
      'const el = <img alt="Logo" src={url} />;',
      'document.title = "Tessik";',
      'const note = "harness internals";',
    ];
    for (const snippet of bad) {
      expect(scanSourceForViolations(snippet).length).toBeGreaterThan(0);
    }

    const good = `const el = <div className="card" data-id="demo" aria-label={getMessage("app.title")}>{"copy"} {value}</div>;`;
    expect(scanSourceForViolations(good)).toEqual([]);
  });
});
