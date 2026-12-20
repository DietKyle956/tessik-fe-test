import { describe, expect, test } from "bun:test";

import type { CardAction } from "../contract/generated";
import type { CardEvidence } from "./cardWire";
import {
  buildCardFrameSurface,
  collectFrameActionIds,
  collectFrameOpenerArtifacts,
  collectFrameOpenerLinks,
  extractFrameExpandParts,
  extractFrameQuestions,
} from "./cardFrameSurface";

function makeAction(
  overrides: Partial<CardAction> & { id: string },
): CardAction {
  return { label: `Action ${overrides.id}`, ...overrides };
}

function makeEvidence(overrides: Partial<CardEvidence> = {}): CardEvidence {
  return {
    whatChanged: "Changed",
    verified: "Verified",
    risk: "Low",
    notDone: "Nothing",
    pictures: { before: [], after: [] },
    checks: [],
    ...overrides,
  };
}

describe("collectFrameActionIds", () => {
  test("keeps unique non-empty effect-free action ids capped at four", () => {
    const actions = [
      makeAction({ id: "approve" }),
      makeAction({ id: "approve" }),
      makeAction({ id: "" }),
      makeAction({ id: "revise" }),
      makeAction({ id: "reject" }),
      makeAction({ id: "defer" }),
      makeAction({ id: "fifth" }),
    ];
    expect(collectFrameActionIds({ actions }, true)).toEqual([
      "approve",
      "revise",
      "reject",
      "defer",
    ]);
  });

  test("never declares effect-bearing action ids", () => {
    const actions = [
      makeAction({ id: "approve" }),
      makeAction({
        id: "open-settings",
        effect: { type: "open_provider_settings" },
      }),
      makeAction({
        id: "unknown-effect",
        effect: { type: "launch_missiles" } as unknown as CardAction["effect"],
      }),
      makeAction({ id: "reject" }),
    ];
    const surface = buildCardFrameSurface({
      card: { actions },
      body: "",
      evidence: null,
      allowActions: true,
      allowDraftInsertion: false,
    });
    expect(surface.actionIds).toEqual(["approve", "reject"]);
    expect(surface.actionIds).not.toContain("open-settings");
    expect(surface.actionIds).not.toContain("unknown-effect");
  });

  test("returns no action ids when actions are disabled", () => {
    const actions = [makeAction({ id: "approve" })];
    expect(collectFrameActionIds({ actions }, false)).toEqual([]);
  });
});

describe("extractFrameQuestions", () => {
  test("extracts named input, textarea, and select controls with all quote styles", () => {
    const body = [
      '<input type="text" name="email">',
      "<textarea name='notes'></textarea>",
      "<select name=choice></select>",
      '<input name="email">',
      '<input data-name="ignored-too">',
      '<input name="">',
      "<input name=   >",
      "<div name=\"ignored\"></div>",
    ].join("");
    expect(extractFrameQuestions(body)).toEqual(["email", "notes", "choice"]);
  });

  test("bounds question names by utf8 bytes and count", () => {
    const tooLong = "é".repeat(65);
    expect(extractFrameQuestions(`<input name="${tooLong}">`)).toEqual([]);

    const maxBytes = "é".repeat(64);
    expect(extractFrameQuestions(`<input name="${maxBytes}">`)).toEqual([
      maxBytes,
    ]);

    const many = Array.from(
      { length: 70 },
      (_, index) => `<input name="q${index}">`,
    ).join("");
    const questions = extractFrameQuestions(many);
    expect(questions).toHaveLength(64);
    expect(questions[0]).toBe("q0");
    expect(questions[63]).toBe("q63");
  });
});

describe("extractFrameExpandParts", () => {
  test("extracts unique non-empty expand part ids with attribute quote variants", () => {
    const body = [
      '<div data-tessik-expand="details">',
      "<div data-tessik-expand='details'>",
      '<div data-tessik-expand=checks>',
      '<div data-tessik-expand="">',
    ].join("");
    expect(extractFrameExpandParts(body)).toEqual(["details", "checks"]);
  });

  test("bounds expand parts by utf8 bytes and count", () => {
    const tooLong = "a".repeat(129);
    expect(extractFrameExpandParts(`<div data-tessik-expand="${tooLong}">`))
      .toEqual([]);

    const many = Array.from(
      { length: 70 },
      (_, index) => `<div data-tessik-expand="part${index}">`,
    ).join("");
    expect(extractFrameExpandParts(many)).toHaveLength(64);
  });
});

describe("collectFrameOpenerArtifacts", () => {
  test("collects unique artifact ids from pictures and check logs", () => {
    const evidence = makeEvidence({
      pictures: {
        before: [
          {
            artifactId: "artifact-before",
            caption: "Before",
            alt: "Before",
          },
        ],
        after: [
          {
            artifactId: "artifact-after",
            caption: "After",
            alt: "After",
          },
          {
            artifactId: "artifact-before",
            caption: "Duplicate",
            alt: "Duplicate",
          },
        ],
      },
      checks: [
        { name: "tests", status: "passed", logArtifactId: "artifact-log" },
        { name: "lint", status: "passed", logArtifactId: "artifact-before" },
        { name: "build", status: "passed" },
      ],
    });
    expect(collectFrameOpenerArtifacts(evidence)).toEqual([
      "artifact-before",
      "artifact-after",
      "artifact-log",
    ]);
    expect(collectFrameOpenerArtifacts(null)).toEqual([]);
  });

  test("drops empty and oversized artifact ids", () => {
    const evidence = makeEvidence({
      pictures: {
        before: [
          { artifactId: "", caption: "Empty", alt: "Empty" },
          { artifactId: "a".repeat(129), caption: "Long", alt: "Long" },
        ],
        after: [],
      },
      checks: [],
    });
    expect(collectFrameOpenerArtifacts(evidence)).toEqual([]);
  });
});

describe("collectFrameOpenerLinks", () => {
  test("collects deduped safe links only", () => {
    const body = [
      '<a href="https://example.com/a">A</a>',
      '<a href="https://example.com/a">A again</a>',
      '<a href="javascript:alert(1)">Bad</a>',
      "see http://example.com/b.",
    ].join(" ");
    expect(collectFrameOpenerLinks(body)).toEqual([
      "https://example.com/a",
      "http://example.com/b",
    ]);
  });

  test("drops links over 4096 utf8 bytes", () => {
    const oversized = `https://example.com/${"a".repeat(4096)}`;
    expect(collectFrameOpenerLinks(`<a href="${oversized}">x</a>`)).toEqual([]);
  });
});

describe("buildCardFrameSurface", () => {
  test("builds the full declared surface", () => {
    const body = [
      '<input name="email">',
      '<textarea data-tessik-expand="body">',
      '<a href="https://example.com">link</a>',
    ].join("");
    const evidence = makeEvidence({
      checks: [
        { name: "tests", status: "passed", logArtifactId: "artifact-log" },
      ],
    });
    const surface = buildCardFrameSurface({
      card: {
        actions: [
          makeAction({ id: "approve" }),
          makeAction({
            id: "settings",
            effect: { type: "open_provider_settings" },
          }),
        ],
      },
      body,
      evidence,
      allowActions: true,
      allowDraftInsertion: true,
    });
    expect(surface).toEqual({
      actionIds: ["approve"],
      questions: ["email"],
      reads: [],
      expandParts: ["body"],
      openerArtifacts: ["artifact-log"],
      openerExternalLinks: ["https://example.com"],
      openerDraftInsertion: true,
    });
  });

  test("disables draft insertion and actions when not allowed", () => {
    const surface = buildCardFrameSurface({
      card: { actions: [makeAction({ id: "approve" })] },
      body: "",
      evidence: null,
      allowActions: false,
      allowDraftInsertion: false,
    });
    expect(surface.actionIds).toEqual([]);
    expect(surface.openerDraftInsertion).toBe(false);
  });
});
