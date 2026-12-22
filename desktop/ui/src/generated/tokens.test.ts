import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  GENERATED_HEADER,
  renderFrameHostStylesheet,
  renderFrameHostStylesheetModule,
  renderTokensCss,
} from "../../scripts/gen-tokens";
import { FRAME_HOST_STYLESHEET } from "./frameHostStylesheet";

const TEST_FILE = fileURLToPath(import.meta.url);
const TOKENS_CSS_FILE = fileURLToPath(new URL("./tokens.css", import.meta.url));
const FRAME_HOST_STYLESHEET_FILE = fileURLToPath(
  new URL("./frameHostStylesheet.ts", import.meta.url),
);
const TOKENS_JSON_FILE = fileURLToPath(
  new URL("../../../../design/tokens.json", import.meta.url),
);
const UI_SRC_DIR = fileURLToPath(new URL("..", import.meta.url));
const STYLES_FILE = fileURLToPath(new URL("../styles.css", import.meta.url));
const MAIN_FILE = fileURLToPath(new URL("../main.tsx", import.meta.url));

const PALETTE = {
  canvas: "#151313",
  panel: "#1c1b1a",
  elevated: "#282726",
  line: "#343331",
  lineStrong: "#7a7873",
  fg: "#e6dcc6",
  fgSecondary: "#b7b5ac",
  fgMuted: "#878580",
  spice: "#e8b04b",
  ember: "#cc6b49",
  teal: "#5ac8d8",
  fremen: "#5a96bc",
  oasis: "#7fb069",
  storm: "#e8806e",
  rose: "#c17b8d",
} as const;

const PALETTE_VARIABLES: Record<string, string> = {
  "--color-canvas": PALETTE.canvas,
  "--color-panel": PALETTE.panel,
  "--color-elevated": PALETTE.elevated,
  "--color-line": PALETTE.line,
  "--color-line-strong": PALETTE.lineStrong,
  "--color-fg": PALETTE.fg,
  "--color-fg-secondary": PALETTE.fgSecondary,
  "--color-fg-muted": PALETTE.fgMuted,
  "--color-spice": PALETTE.spice,
  "--color-ember": PALETTE.ember,
  "--color-teal": PALETTE.teal,
  "--color-fremen": PALETTE.fremen,
  "--color-oasis": PALETTE.oasis,
  "--color-storm": PALETTE.storm,
  "--color-rose": PALETTE.rose,
};

const SEMANTIC_VARIABLES: Record<string, string> = {
  "--surface-canvas": PALETTE.canvas,
  "--surface-panel": PALETTE.panel,
  "--surface-elevated": PALETTE.elevated,
  "--border-subtle": PALETTE.line,
  "--border-strong": PALETTE.lineStrong,
  "--text-primary": PALETTE.fg,
  "--text-secondary": PALETTE.fgSecondary,
  "--text-muted": PALETTE.fgMuted,
  "--text-on-accent": PALETTE.canvas,
  "--accent-primary": PALETTE.spice,
  "--accent-focus": PALETTE.spice,
  "--state-error": PALETTE.storm,
  "--state-warning": PALETTE.ember,
  "--state-success": PALETTE.oasis,
  "--state-info": PALETTE.fremen,
  "--state-review": PALETTE.rose,
  "--state-live": PALETTE.teal,
  "--selection-background": PALETTE.spice,
  "--selection-foreground": PALETTE.canvas,
};

const STATE_ACCENTS = [
  ["--state-error", PALETTE.storm],
  ["--state-warning", PALETTE.ember],
  ["--state-success", PALETTE.oasis],
  ["--state-info", PALETTE.fremen],
  ["--state-review", PALETTE.rose],
  ["--state-live", PALETTE.teal],
] as const;

const COMMITTED_CSS = readFileSync(TOKENS_CSS_FILE, "utf8");

function parseCustomProperties(css: string): Map<string, string> {
  const properties = new Map<string, string>();
  const declaration = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;

  for (const match of css.matchAll(declaration)) {
    const name = match[1]!;
    const value = match[2]!.trim();
    properties.set(name, value);
  }

  return properties;
}

const CUSTOM_PROPERTIES = parseCustomProperties(COMMITTED_CSS);

function resolveValue(name: string, value: string, depth = 0): string {
  if (depth > 16) {
    throw new Error(`CSS variable resolution exceeded depth for ${name}`);
  }

  const resolved = value.replace(
    /var\(\s*(--[a-z0-9-]+)\s*\)/gi,
    (_match, referenced: string) => {
      if (!CUSTOM_PROPERTIES.has(referenced)) {
        throw new Error(
          `CSS variable ${name} references undefined variable ${referenced}`,
        );
      }
      return resolveValue(
        referenced,
        CUSTOM_PROPERTIES.get(referenced)!,
        depth + 1,
      );
    },
  );

  if (/var\(/i.test(resolved)) {
    throw new Error(`Could not fully resolve CSS variable ${name}: ${resolved}`);
  }

  return resolved;
}

function variableValue(name: string): string {
  const value = CUSTOM_PROPERTIES.get(name);
  if (value === undefined) {
    throw new Error(`Missing CSS variable ${name}`);
  }
  return resolveValue(name, value);
}

function hexToRgb(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) {
    throw new Error(`Expected 6-digit hex color, got ${hex}`);
  }
  const digits = match[1]!;
  return [
    Number.parseInt(digits.slice(0, 2), 16),
    Number.parseInt(digits.slice(2, 4), 16),
    Number.parseInt(digits.slice(4, 6), 16),
  ];
}

function paletteRgbCss(hex: string): string {
  const [red, green, blue] = hexToRgb(hex);
  return `rgb(${red} ${green} ${blue})`;
}

function relativeLuminance(hex: string): number {
  const channels = hexToRgb(hex).map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return (
    0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
  );
}

function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function collectSourceFiles(dir: string, output: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      collectSourceFiles(fullPath, output);
    } else {
      output.push(fullPath);
    }
  }
  return output;
}

describe("generated design tokens drift", () => {
  const tokens = JSON.parse(
    readFileSync(TOKENS_JSON_FILE, "utf8"),
  ) as Parameters<typeof renderTokensCss>[0];

  test("committed tokens.css matches the generator output", () => {
    expect(COMMITTED_CSS).toBe(renderTokensCss(tokens));
  });

  test("committed tokens.css begins with the generated header on its first line", () => {
    expect(GENERATED_HEADER).toContain("@generated");
    expect(COMMITTED_CSS.startsWith(GENERATED_HEADER)).toBe(true);
    expect(COMMITTED_CSS.split("\n")[0]).toBe(GENERATED_HEADER);
    expect(COMMITTED_CSS.endsWith("\n")).toBe(true);
  });

  test("committed frameHostStylesheet.ts matches the generator output", () => {
    const committed = readFileSync(FRAME_HOST_STYLESHEET_FILE, "utf8");
    expect(committed).toBe(renderFrameHostStylesheetModule(tokens));
    expect(committed.startsWith(GENERATED_HEADER)).toBe(true);
    expect(committed.split("\n")[0]).toBe(GENERATED_HEADER);
    expect(committed.endsWith("\n")).toBe(true);
  });

  test("rendered frame host stylesheet is deterministic and token-derived", () => {
    const rendered = renderFrameHostStylesheet(tokens);
    expect(renderFrameHostStylesheet(tokens)).toBe(rendered);
    expect(FRAME_HOST_STYLESHEET).toBe(rendered);
    expect(rendered).toContain(":root { color-scheme: dark; }");
    expect(rendered).toContain(`background: ${paletteRgbCss(PALETTE.canvas)};`);
    expect(rendered).toContain(`color: ${paletteRgbCss(PALETTE.fg)};`);
    expect(rendered).toContain(paletteRgbCss(PALETTE.spice));
    expect(rendered).toContain("font-size: 13px;");
    expect(rendered).toContain("line-height: 20px;");
    expect(rendered).toContain("padding: 16px;");
    expect(rendered).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(rendered).not.toMatch(/url\(|@import|https?:\/\//i);
  });

  test("generated frame host stylesheet module escapes template literals", () => {
    const source = renderFrameHostStylesheetModule(tokens);
    const literal = /FRAME_HOST_STYLESHEET = `([\s\S]*)`;\n$/.exec(source);
    expect(literal).not.toBeNull();
    expect(literal![1]).not.toContain("${");
  });
});

describe("Curved dark palette tokens", () => {
  test("exposes all 15 ADR 0009 palette hexes", () => {
    expect(Object.keys(PALETTE_VARIABLES)).toHaveLength(15);

    for (const [name, hex] of Object.entries(PALETTE_VARIABLES)) {
      expect(variableValue(name)).toBe(hex);
    }

    const declaredPaletteVariables = [...CUSTOM_PROPERTIES.keys()].filter(
      (name) => name.startsWith("--color-"),
    );
    expect(declaredPaletteVariables.sort()).toEqual(
      Object.keys(PALETTE_VARIABLES).sort(),
    );
  });
});

describe("semantic role tokens", () => {
  test("map every semantic role to its exact palette hex", () => {
    for (const [name, hex] of Object.entries(SEMANTIC_VARIABLES)) {
      expect(variableValue(name)).toBe(hex);
    }
  });

  test("resolve semantic roles through var() chains to palette variables", () => {
    for (const name of Object.keys(SEMANTIC_VARIABLES)) {
      expect(CUSTOM_PROPERTIES.get(name)).toMatch(/^var\(--color-[a-z-]+\)$/);
    }
  });
});

describe("token scales", () => {
  test("spacing scale uses 4px increments", () => {
    expect(variableValue("--space-1")).toBe("4px");
    expect(variableValue("--space-2")).toBe("8px");
    expect(variableValue("--space-3")).toBe("12px");
    expect(variableValue("--space-4")).toBe("16px");
    expect(variableValue("--space-6")).toBe("24px");
    expect(variableValue("--space-8")).toBe("32px");
  });

  test("radius and border width tokens match the contract", () => {
    expect(variableValue("--radius-control")).toBe("5px");
    expect(variableValue("--radius-panel")).toBe("5px");
    expect(variableValue("--radius-chip")).toBe("5px");
    expect(variableValue("--border-width")).toBe("1px");
  });

  test("typography scale exposes sizes, line heights, and font stacks", () => {
    expect(variableValue("--font-size-metadata")).toBe("12px");
    expect(variableValue("--line-height-metadata")).toBe("16px");
    expect(variableValue("--font-size-body")).toBe("13px");
    expect(variableValue("--line-height-body")).toBe("20px");
    expect(variableValue("--font-size-title")).toBe("16px");
    expect(variableValue("--line-height-title")).toBe("24px");
    expect(variableValue("--font-size-section")).toBe("20px");
    expect(variableValue("--line-height-section")).toBe("28px");
    expect(variableValue("--font-size-display")).toBe("24px");
    expect(variableValue("--line-height-display")).toBe("32px");

    const sans = variableValue("--font-family-sans");
    const mono = variableValue("--font-family-mono");
    expect(sans).toContain("system-ui");
    expect(sans).toContain("sans-serif");
    expect(mono).toContain("monospace");
    expect(mono).toContain("ui-monospace");
  });

  test("motion tokens use fast/slow durations and ease-out", () => {
    expect(variableValue("--motion-duration-fast")).toBe("120ms");
    expect(variableValue("--motion-duration-slow")).toBe("180ms");
    expect(variableValue("--motion-easing")).toBe("ease-out");
  });

  test("elevation exposes exactly menu, dialog, and popover shadows", () => {
    const elevationNames = [...CUSTOM_PROPERTIES.keys()]
      .filter((name) => name.startsWith("--elevation-"))
      .sort();

    expect(elevationNames).toEqual([
      "--elevation-dialog",
      "--elevation-menu",
      "--elevation-popover",
    ]);
    expect(variableValue("--elevation-menu")).toBe(
      "0 8px 24px rgb(0 0 0 / 0.45)",
    );
    expect(variableValue("--elevation-dialog")).toBe(
      "0 16px 40px rgb(0 0 0 / 0.55)",
    );
    expect(variableValue("--elevation-popover")).toBe(
      "0 8px 24px rgb(0 0 0 / 0.45)",
    );
  });

  test("focus ring and icon tokens match the contract", () => {
    expect(variableValue("--focus-ring-width")).toBe("2px");
    expect(variableValue("--focus-ring-offset")).toBe("2px");
    expect(variableValue("--focus-ring-color")).toBe(PALETTE.spice);
    expect(variableValue("--icon-size-small")).toBe("16px");
    expect(variableValue("--icon-size-medium")).toBe("20px");
    expect(variableValue("--icon-stroke-width")).toBe("1.5px");
  });
});

describe("WCAG 2.2 AA contrast", () => {
  const surfaces = {
    canvas: PALETTE.canvas,
    panel: PALETTE.panel,
    elevated: PALETTE.elevated,
  } as const;

  test("contrast helper is symmetric and reaches 21:1 at the extremes", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio(PALETTE.fg, PALETTE.canvas)).toBeCloseTo(
      contrastRatio(PALETTE.canvas, PALETTE.fg),
      10,
    );
  });

  test("primary and secondary text meet 4.5:1 on all three surfaces", () => {
    for (const textVar of ["--text-primary", "--text-secondary"]) {
      const color = variableValue(textVar);
      for (const surface of Object.values(surfaces)) {
        expect(contrastRatio(color, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  test("muted text meets 4.5:1 on canvas and panel", () => {
    const muted = variableValue("--text-muted");
    expect(contrastRatio(muted, surfaces.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(muted, surfaces.panel)).toBeGreaterThanOrEqual(4.5);
  });

  test("text on accent meets 4.5:1 against accent primary and all state accents", () => {
    const onAccent = variableValue("--text-on-accent");
    const accents = [
      variableValue("--accent-primary"),
      ...STATE_ACCENTS.map(([name]) => variableValue(name)),
    ];

    for (const accent of accents) {
      expect(contrastRatio(onAccent, accent)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("state accents as non-text indicators meet 3:1 on all three surfaces", () => {
    for (const entry of STATE_ACCENTS) {
      const accent = variableValue(entry[0]);
      for (const surface of Object.values(surfaces)) {
        expect(contrastRatio(accent, surface)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  test("state accents as text meet 4.5:1 on canvas and panel", () => {
    for (const entry of STATE_ACCENTS) {
      const accent = variableValue(entry[0]);
      expect(contrastRatio(accent, surfaces.canvas)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(accent, surfaces.panel)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("focus ring meets 3:1 against all three surfaces", () => {
    const ring = variableValue("--focus-ring-color");
    for (const surface of Object.values(surfaces)) {
      expect(contrastRatio(ring, surface)).toBeGreaterThanOrEqual(3);
    }
  });

  test("control boundary token meets 3:1 against all three surfaces", () => {
    const controlBoundary = variableValue("--border-strong");
    expect(controlBoundary).toBe(PALETTE.lineStrong);
    for (const surface of Object.values(surfaces)) {
      expect(contrastRatio(controlBoundary, surface)).toBeGreaterThanOrEqual(3);
    }
  });

  test("subtle border remains the palette line token below control contrast", () => {
    const subtle = variableValue("--border-subtle");
    expect(subtle).toBe(PALETTE.line);
    expect(contrastRatio(subtle, surfaces.panel)).toBeLessThan(3);
  });
});

describe("particle color tokens", () => {
  const idle = variableValue("--particle-idle-color");
  const listening = variableValue("--particle-listening-color");
  const thinking = variableValue("--particle-thinking-color");

  test("idle color equals palette spice", () => {
    expect(idle).toBe(PALETTE.spice);
    expect(variableValue("--color-spice")).toBe(idle);
  });

  test("listening color is the tuned darker shade of idle", () => {
    expect(listening).toBe("#947135");
    expect(relativeLuminance(listening)).toBeLessThan(
      relativeLuminance(idle),
    );
  });

  test("thinking color is the tuned teal-derived shade", () => {
    expect(thinking).toBe("#428993");
  });

  test("idle, listening, and thinking colors are all distinct", () => {
    expect(new Set([idle, listening, thinking]).size).toBe(3);
  });

  test("particle size resolves to 0.055", () => {
    expect(variableValue("--particle-size")).toBe("0.055");
  });

  test("only the expected particle custom properties are declared", () => {
    const declaredParticleVariables = [...CUSTOM_PROPERTIES.keys()]
      .filter((name) => name.startsWith("--particle-"))
      .sort();

    expect(declaredParticleVariables).toEqual([
      "--particle-idle-color",
      "--particle-listening-color",
      "--particle-size",
      "--particle-thinking-color",
    ]);
  });

  test("particle color literals and custom properties are confined to generated tokens.css", () => {
    const forbiddenVariable =
      /--particle-(?:idle|listening|thinking)-color\s*:/i;
    const forbiddenHex = new RegExp(
      `#(?:${[idle, listening, thinking]
        .map((hex) => hex.slice(1))
        .join("|")})(?![0-9a-f])`,
      "i",
    );
    const violations: string[] = [];

    for (const file of collectSourceFiles(UI_SRC_DIR)) {
      if (resolve(file) === resolve(TOKENS_CSS_FILE)) continue;
      if (resolve(file) === resolve(TEST_FILE)) continue;

      const content = readFileSync(file, "utf8");
      if (forbiddenVariable.test(content)) {
        violations.push(`${file}: declares a particle color variable`);
      }
      if (forbiddenHex.test(content)) {
        violations.push(`${file}: contains a particle color literal`);
      }
    }

    expect(violations).toEqual([]);
  });

  test("UI sources contain no removed demo palette literals or fe.example reference", () => {
    const violations: string[] = [];

    for (const file of collectSourceFiles(UI_SRC_DIR)) {
      if (resolve(file) === resolve(TOKENS_CSS_FILE)) continue;
      if (resolve(file) === resolve(TEST_FILE)) continue;

      const content = readFileSync(file, "utf8");
      if (/#ff5900|#ffcc00/i.test(content)) {
        violations.push(`${file}: contains a removed demo palette literal`);
      }
      if (/fe\.example\.txt/i.test(content)) {
        violations.push(`${file}: references fe.example.txt`);
      }
    }

    expect(violations).toEqual([]);
  });
});

describe("design token consumption", () => {
  const styles = readFileSync(STYLES_FILE, "utf8");
  const main = readFileSync(MAIN_FILE, "utf8");

  test("styles.css contains no raw colors or glass/gradient effects", () => {
    const violations: string[] = [];
    const rules: [string, RegExp][] = [
      ["raw hex color", /#[0-9a-f]{3,8}(?![0-9a-f])/i],
      ["rgb/rgba/hsl/hsla literal", /\b(?:rgba?|hsla?)\s*\(/i],
      [
        "gradient",
        /\b(?:repeating-)?(?:linear|radial|conic)-gradient\s*\(/i,
      ],
      ["text-shadow", /(?:^|[;{\s])text-shadow\s*:/i],
      ["box-shadow", /(?:^|[;{\s])box-shadow\s*:/i],
      ["backdrop-filter", /(?:^|[;{\s])backdrop-filter\s*:/i],
    ];

    for (const [label, pattern] of rules) {
      if (pattern.test(styles)) {
        violations.push(label);
      }
    }

    expect(violations).toEqual([]);
  });

  test("main.tsx imports generated tokens.css before styles.css", () => {
    const tokensImport = /import\s+["']\.\/generated\/tokens\.css["']/.exec(
      main,
    );
    const stylesImport = /import\s+["']\.\/styles\.css["']/.exec(main);

    expect(tokensImport).not.toBeNull();
    expect(stylesImport).not.toBeNull();
    expect(tokensImport!.index).toBeLessThan(stylesImport!.index);
  });
});
