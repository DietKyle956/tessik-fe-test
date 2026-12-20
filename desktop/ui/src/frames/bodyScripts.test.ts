import { describe, expect, test } from "bun:test";

import {
  BodyScriptError,
  analyzeBodyScripts,
  normalizeNewlines,
  rewriteHeldScripts,
  sha256Hex,
  sha256HexBytes,
} from "./bodyScripts";

const EMPTY_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const ALERT_SHA256 =
  "6e11c72f7cf6bc383152dd16ddd5903aba6bb1c99d6b6639a4bb0b838185fa92";
const TWO_LINES_SHA256 =
  "c19cea1997435d52e1c2a0e919c58fb9a749b317027ba204102cd9daa1e252d2";

function expectBodyScriptError(
  action: () => unknown,
  code: "body_too_long" | "too_many_scripts",
  message: string,
): void {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(BodyScriptError);
  const bodyScriptError = caught as BodyScriptError;
  expect(bodyScriptError.code).toBe(code);
  expect(bodyScriptError.message).toBe(message);
}

describe("hashing", () => {
  test("sha256Hex matches known vectors", () => {
    expect(sha256Hex("")).toBe(EMPTY_SHA256);
    expect(sha256Hex("alert(1)")).toBe(ALERT_SHA256);
    expect(sha256Hex("let a = 1;\nlet b = 2;\n")).toBe(TWO_LINES_SHA256);
  });

  test("sha256HexBytes hashes raw UTF-8 bytes", () => {
    expect(sha256HexBytes(new Uint8Array())).toBe(EMPTY_SHA256);
    expect(sha256HexBytes(new TextEncoder().encode("alert(1)"))).toBe(
      ALERT_SHA256,
    );
    expect(
      sha256HexBytes(
        new TextEncoder().encode("let a = 1;\nlet b = 2;\n"),
      ),
    ).toBe(TWO_LINES_SHA256);
  });
});

describe("normalizeNewlines", () => {
  test("normalizes CRLF and lone CR to LF", () => {
    expect(normalizeNewlines("a\r\nb\rc\n")).toBe("a\nb\nc\n");
    expect(normalizeNewlines("a\r\r\nb")).toBe("a\n\nb");
    expect(normalizeNewlines("plain\nlines\n")).toBe("plain\nlines\n");
  });
});

describe("script type detection", () => {
  test("treats absent, empty, whitespace, and boolean type as classic JS", () => {
    for (const openTag of [
      "<script>",
      '<script type="">',
      '<script type="   ">',
      "<script type>",
    ]) {
      const body = `${openTag}run()</script>`;
      expect(analyzeBodyScripts(body).scriptHashes).toEqual([
        sha256Hex("run()"),
      ]);
    }
  });

  test("recognizes module with surrounding whitespace and case", () => {
    for (const type of ["module", " Module ", "MODULE", "MODULE "]) {
      const body = `<script type="${type}">run()</script>`;
      expect(analyzeBodyScripts(body).scriptHashes).toEqual([
        sha256Hex("run()"),
      ]);
    }
  });

  test("recognizes all executable MIME essences", () => {
    const mimeTypes = [
      "application/ecmascript",
      "application/javascript",
      "application/x-ecmascript",
      "application/x-javascript",
      "text/ecmascript",
      "text/javascript",
      "text/javascript1.0",
      "text/javascript1.1",
      "text/javascript1.2",
      "text/javascript1.3",
      "text/javascript1.4",
      "text/javascript1.5",
      "text/jscript",
      "text/livescript",
      "text/x-ecmascript",
      "text/x-javascript",
    ];
    for (const type of mimeTypes) {
      const body = `<script type="${type}">run()</script>`;
      expect(analyzeBodyScripts(body).scriptHashes).toEqual([
        sha256Hex("run()"),
      ]);
    }
  });

  test("uses the MIME essence before a semicolon and trims whitespace", () => {
    for (const type of [
      "text/javascript; charset=utf-8",
      " TEXT/JAVASCRIPT ; charset=utf-8 ",
      "application/javascript;version=1.8",
    ]) {
      const body = `<script type="${type}">run()</script>`;
      expect(analyzeBodyScripts(body).scriptHashes).toEqual([
        sha256Hex("run()"),
      ]);
    }
  });

  test("decodes HTML entities in type attributes", () => {
    for (const type of [
      "text&#47;javascript",
      "&#109;odule",
      "&#x6d;odule",
      "text&#x2f;javascript;charset=utf-8",
    ]) {
      const body = `<script type="${type}">run()</script>`;
      expect(analyzeBodyScripts(body).scriptHashes).toEqual([
        sha256Hex("run()"),
      ]);
    }
  });

  test("does not hash or count non-JS script types", () => {
    for (const type of [
      "application/json",
      "application/json; charset=utf-8",
      "text/plain",
      "importmap",
      "module;foo",
      "text/template",
      "text/javascriptx",
    ]) {
      const body = `<script type="${type}">{"x":1}</script>`;
      expect(analyzeBodyScripts(body).scriptHashes).toEqual([]);
    }
  });

  test("ignores event handlers and eval-like text outside scripts", () => {
    const body =
      '<button onclick="alert(1)">x</button><script>eval("alert(2)")</script>';
    expect(analyzeBodyScripts(body).scriptHashes).toEqual([
      sha256Hex('eval("alert(2)")'),
    ]);
  });
});

describe("limits", () => {
  test("allows 32 executable scripts and refuses 33", () => {
    const body = "<script>1</script>";
    expect(analyzeBodyScripts(body.repeat(32)).scriptHashes).toHaveLength(32);
    expectBodyScriptError(
      () => analyzeBodyScripts(body.repeat(33)),
      "too_many_scripts",
      "card body has too many inline scripts",
    );
  });

  test("does not count non-JS scripts toward the 32 script cap", () => {
    const body =
      "<script>1</script>".repeat(32) +
      '<script type="application/json">{}</script>';
    expect(analyzeBodyScripts(body).scriptHashes).toHaveLength(32);
  });

  test("enforces the 64 KiB UTF-8 byte cap", () => {
    expect(analyzeBodyScripts("a".repeat(65536)).scriptHashes).toEqual([]);
    expectBodyScriptError(
      () => analyzeBodyScripts("a".repeat(65537)),
      "body_too_long",
      "card body exceeds 64 KiB",
    );
  });

  test("counts multibyte UTF-8 bytes toward the cap", () => {
    expect(
      analyzeBodyScripts("\u00e9".repeat(32768)).scriptHashes,
    ).toEqual([]);
    expectBodyScriptError(
      () => analyzeBodyScripts("\u00e9".repeat(32769)),
      "body_too_long",
      "card body exceeds 64 KiB",
    );
  });
});

describe("script extraction", () => {
  test("normalizes CRLF and lone CR in script text before hashing", () => {
    const body = "<script>let a = 1;\r\nlet b = 2;\r</script>";
    expect(analyzeBodyScripts(body).scriptHashes).toEqual([
      TWO_LINES_SHA256,
    ]);
  });

  test("does not trim script text or decode entities", () => {
    expect(
      analyzeBodyScripts("<script>  alert(1)  </script>").scriptHashes,
    ).toEqual([sha256Hex("  alert(1)  ")]);
    expect(
      analyzeBodyScripts('<script>const s = "&amp;";</script>').scriptHashes,
    ).toEqual([sha256Hex('const s = "&amp;";')]);
  });

  test("hashes empty script text as the empty SHA-256", () => {
    expect(analyzeBodyScripts("<script></script>").scriptHashes).toEqual([
      EMPTY_SHA256,
    ]);
    expect(analyzeBodyScripts("<script> </script>").scriptHashes).toEqual([
      sha256Hex(" "),
    ]);
  });

  test("hashes duplicate scripts in document order", () => {
    const body =
      "<script>alert(1)</script>" +
      "<script>alert(2)</script>" +
      "<script>alert(1)</script>";
    expect(analyzeBodyScripts(body).scriptHashes).toEqual([
      ALERT_SHA256,
      sha256Hex("alert(2)"),
      ALERT_SHA256,
    ]);
  });

  test("follows WHATWG script data closing rules", () => {
    const cases: Array<[string, string]> = [
      [
        "<script><!--<script></script>--></script>",
        "<!--<script></script>-->",
      ],
      [
        "<script><!--<script>var a=1;-->x</script>more</script>",
        "<!--<script>var a=1;-->x",
      ],
      [
        "<script><!--<script/>a</script>b--></script>",
        "<!--<script/>a</script>b-->",
      ],
      [
        "<script><!--<script><script></script>--></script>",
        "<!--<script><script></script>-->",
      ],
      ['<script>const s = "&amp;";</script>', 'const s = "&amp;";'],
      ['<script>var x = "</scriptx>";</script>', 'var x = "</scriptx>";'],
      ["<SCRIPT>alert(1)</SCRIPT >", "alert(1)"],
      ["<script>let x = a < b;</script>", "let x = a < b;"],
      ['<script>const s = "</script>";</script>', 'const s = "'],
      ['<script>1</script data-x="a>b">2', "1"],
      ["<script>1</script/>", "1"],
      ['<script>1</SCRIPT foo="bar">2', "1"],
    ];
    for (const [body, text] of cases) {
      expect(analyzeBodyScripts(body).scriptHashes).toEqual([
        sha256Hex(text),
      ]);
    }
  });

  test("handles quoted, unquoted, boolean, and self-closing attributes", () => {
    const body = "<script type=module defer data-x='a>b'>run()</script>";
    expect(analyzeBodyScripts(body).scriptHashes).toEqual([
      sha256Hex("run()"),
    ]);
    const rewritten = rewriteHeldScripts(body);
    expect(rewritten).toContain("defer");
    expect(rewritten).toContain("data-x='a>b'");
    expect(rewritten).toContain('type="text/x-tessik-held"');
    expect(rewritten).toContain('data-tessik-original-type="module"');
  });

  test("skips comments, declarations, and stray end tags", () => {
    const body =
      "<!-- <script>alert(1)</script> -->" +
      "<!-- <script>alert(2)</script> --!>" +
      "<!DOCTYPE html>" +
      "<?pi <script>alert(3)</script>?>" +
      "</script>" +
      "<script>alert(4)</script>";
    expect(analyzeBodyScripts(body).scriptHashes).toEqual([
      sha256Hex("alert(4)"),
    ]);
  });

  test("skips HTML raw text elements", () => {
    const rawTextTags = [
      "style",
      "textarea",
      "title",
      "xmp",
      "iframe",
      "noembed",
      "noframes",
      "noscript",
    ];
    for (const tag of rawTextTags) {
      const body = `<${tag}><script>alert(1)</script></${tag}><script>alert(2)</script>`;
      expect(analyzeBodyScripts(body).scriptHashes).toEqual([
        sha256Hex("alert(2)"),
      ]);
    }
    expect(
      analyzeBodyScripts(
        "<plaintext><script>alert(1)</script></plaintext>",
      ).scriptHashes,
    ).toEqual([]);
  });

  test("hashes scripts in foreign content and keeps title raw-text HTML-only", () => {
    const svgTitle = "<svg><title><script>alert(1)</script></title></svg>";
    expect(analyzeBodyScripts(svgTitle).scriptHashes).toEqual([
      sha256Hex("alert(1)"),
    ]);

    const svgDirect = "<svg><script>alert(1)</script></svg>";
    expect(analyzeBodyScripts(svgDirect).scriptHashes).toEqual([
      sha256Hex("alert(1)"),
    ]);

    const mathScript = "<math><script>alert(1)</script></math>";
    expect(analyzeBodyScripts(mathScript).scriptHashes).toEqual([
      sha256Hex("alert(1)"),
    ]);

    const mixed =
      "<svg><title><script>alert(1)</script></title></svg>" +
      "<title><script>alert(2)</script></title>";
    expect(analyzeBodyScripts(mixed).scriptHashes).toEqual([
      sha256Hex("alert(1)"),
    ]);

    const selfClosedSvg =
      "<svg/><title><script>alert(1)</script></title>";
    expect(analyzeBodyScripts(selfClosedSvg).scriptHashes).toEqual([]);
  });

  test("hashes the media script fixture", async () => {
    const fixtureUrl = new URL(
      "../../../../contract/fixtures/card_revision_media_scripts.json",
      import.meta.url,
    );
    const fixture = JSON.parse(await Bun.file(fixtureUrl).text()) as {
      body: string;
    };
    expect(analyzeBodyScripts(fixture.body).scriptHashes).toEqual([
      "ea610f19adfb11a8a6dd69436d87fd22d345b66edafabd5cf6e175ac48b94c54",
      "a158c411b58eb731e43e1c4e05b00be95ae0db3e43a9cce1a496cdd61ab7f9c9",
    ]);
  });
});

describe("rewriteHeldScripts", () => {
  test("marks classic and module scripts and preserves attributes and text", () => {
    expect(rewriteHeldScripts("<script>run()</script>")).toBe(
      '<script type="text/x-tessik-held" data-tessik-held="true" data-tessik-original-type="">run()</script>',
    );

    const moduleBody =
      '<script id="m" type="module" data-k="v">export const x = 1;</script>';
    expect(rewriteHeldScripts(moduleBody)).toBe(
      '<script id="m" data-k="v" type="text/x-tessik-held" data-tessik-held="true" data-tessik-original-type="module">export const x = 1;</script>',
    );

    const booleanType = "<script type>run()</script>";
    expect(rewriteHeldScripts(booleanType)).toBe(
      '<script type="text/x-tessik-held" data-tessik-held="true" data-tessik-original-type="">run()</script>',
    );

    const typedBody =
      '<script type="text/javascript; charset=utf-8" src="https://example.com/a.js">run()</script>';
    expect(rewriteHeldScripts(typedBody)).toBe(
      '<script src="https://example.com/a.js" type="text/x-tessik-held" data-tessik-held="true" data-tessik-original-type="text/javascript; charset=utf-8">run()</script>',
    );
  });

  test("decodes and escapes the original type value", () => {
    const body =
      '<script type="text/javascript;x=&quot;&lt;&gt;&amp;">run()</script>';
    expect(rewriteHeldScripts(body)).toBe(
      '<script type="text/x-tessik-held" data-tessik-held="true" data-tessik-original-type="text/javascript;x=&quot;&lt;&gt;&amp;">run()</script>',
    );

    const entityType =
      '<script type="text&#47;javascript">run()</script>';
    expect(rewriteHeldScripts(entityType)).toBe(
      '<script type="text/x-tessik-held" data-tessik-held="true" data-tessik-original-type="text/javascript">run()</script>',
    );
  });

  test("leaves non-JS scripts and script-like text untouched", () => {
    const body =
      "<!-- <script>ignored()</script> -->" +
      "<textarea><script>ignored()</script></textarea>" +
      "<style>/* <script>ignored()</script> */</style>" +
      '<script type="application/json">{"x":1}</script>' +
      "<script>run()</script>";
    expect(rewriteHeldScripts(body)).toBe(
      "<!-- <script>ignored()</script> -->" +
        "<textarea><script>ignored()</script></textarea>" +
        "<style>/* <script>ignored()</script> */</style>" +
        '<script type="application/json">{"x":1}</script>' +
        '<script type="text/x-tessik-held" data-tessik-held="true" data-tessik-original-type="">run()</script>',
    );
  });

  test("does not rewrite the bridge script", () => {
    const body =
      '<script data-tessik-bridge="true">bridge()</script>' +
      "<script>run()</script>";
    expect(rewriteHeldScripts(body)).toBe(
      '<script data-tessik-bridge="true">bridge()</script>' +
        '<script type="text/x-tessik-held" data-tessik-held="true" data-tessik-original-type="">run()</script>',
    );
  });

  test("preserves byte-identical content including CRLF", () => {
    const body =
      "<p>x</p>\r\n<script>\r\nline1\r\nline2\r\n</script>\r\n<p>y</p>";
    expect(rewriteHeldScripts(body)).toBe(
      '<p>x</p>\r\n<script type="text/x-tessik-held" data-tessik-held="true" data-tessik-original-type="">\r\nline1\r\nline2\r\n</script>\r\n<p>y</p>',
    );
  });

  test("enforces the same body limits as analyzeBodyScripts", () => {
    expectBodyScriptError(
      () => rewriteHeldScripts("a".repeat(65537)),
      "body_too_long",
      "card body exceeds 64 KiB",
    );
    expectBodyScriptError(
      () => rewriteHeldScripts("<script>1</script>".repeat(33)),
      "too_many_scripts",
      "card body has too many inline scripts",
    );
  });
});
