import { describe, expect, test } from "bun:test";
import { parseParticleStageTokens } from "./stageTokens";

function createReader(values: Record<string, string>): (name: string) => string {
  return (name) => values[name] ?? "";
}

const baseValues: Record<string, string> = {
  "--surface-canvas": "var(--canvas-tone)",
  "--canvas-tone": "var(--canvas-base)",
  "--canvas-base": "#0a0b0c",
  "--particle-idle-color": "#102030",
  "--particle-listening-color": "rgb(17 34 51)",
  "--particle-thinking-color": "rgba(170, 187, 204, 0.25)",
  "--particle-size": "0.035",
};

describe("parseParticleStageTokens", () => {
  test("resolves var() chains and maps state colors and size", () => {
    const tokens = parseParticleStageTokens(createReader(baseValues));

    expect(tokens).toEqual({
      canvasColor: "#0a0b0c",
      stateColors: {
        idle: "#102030",
        listening: "#112233",
        thinking: "#aabbcc",
      },
      particleSize: 0.035,
    });
  });

  test("accepts shorthand hex and comma-separated rgb() colors", () => {
    const tokens = parseParticleStageTokens(
      createReader({
        ...baseValues,
        "--surface-canvas": "#abc",
        "--particle-idle-color": "rgb(1, 2, 3)",
        "--particle-listening-color": "rgba(4, 5, 6, 0.5)",
        "--particle-thinking-color": "#789",
      }),
    );

    expect(tokens.canvasColor).toBe("#aabbcc");
    expect(tokens.stateColors.idle).toBe("#010203");
    expect(tokens.stateColors.listening).toBe("#040506");
    expect(tokens.stateColors.thinking).toBe("#778899");
  });

  test("throws naming the variable when a color is missing", () => {
    const values = { ...baseValues };
    delete values["--particle-thinking-color"];

    expect(() => parseParticleStageTokens(createReader(values))).toThrow(
      /--particle-thinking-color/,
    );
  });

  test("throws naming the required variable when a var() chain is broken", () => {
    const values = { ...baseValues };
    delete values["--canvas-base"];

    expect(() => parseParticleStageTokens(createReader(values))).toThrow(
      /--surface-canvas/,
    );
  });

  test("throws naming the variable for an invalid color", () => {
    const tokens = { ...baseValues, "--particle-idle-color": "#12345" };

    expect(() => parseParticleStageTokens(createReader(tokens))).toThrow(
      /--particle-idle-color/,
    );
  });

  test("rejects zero, negative, NaN, and non-numeric particle sizes", () => {
    for (const value of ["0", "-0.5", "NaN", "abc", ""]) {
      const values = { ...baseValues, "--particle-size": value };
      expect(() => parseParticleStageTokens(createReader(values))).toThrow(
        /--particle-size/,
      );
    }
  });

  test("rejects cyclic var() references", () => {
    const values = {
      ...baseValues,
      "--surface-canvas": "var(--loop-a)",
      "--loop-a": "var(--loop-b)",
      "--loop-b": "var(--loop-a)",
    };

    expect(() => parseParticleStageTokens(createReader(values))).toThrow(
      /--surface-canvas/,
    );
  });
});
