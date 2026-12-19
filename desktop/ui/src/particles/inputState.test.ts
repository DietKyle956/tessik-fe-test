import { describe, expect, test } from "bun:test";

import {
  deriveParticleState,
  isListeningInputActive,
  TYPING_AFTERGLOW_MS,
  type ParticleInputSignals,
} from "./inputState";

function signals(
  overrides: Partial<ParticleInputSignals> = {},
): ParticleInputSignals {
  return {
    inputFocused: false,
    draft: "",
    hasRecentKeystroke: false,
    voiceListening: false,
    turnActive: false,
    ...overrides,
  };
}

describe("isListeningInputActive", () => {
  test("focused non-empty draft activates listening", () => {
    const value = signals({ inputFocused: true, draft: "hello" });
    expect(isListeningInputActive(value)).toBe(true);
    expect(deriveParticleState(value)).toBe("listening");
  });

  test("focused empty draft with recent keystroke activates listening", () => {
    const value = signals({ inputFocused: true, hasRecentKeystroke: true });
    expect(isListeningInputActive(value)).toBe(true);
    expect(deriveParticleState(value)).toBe("listening");
  });

  test("unfocused draft does not activate listening", () => {
    const value = signals({ inputFocused: false, draft: "hello" });
    expect(isListeningInputActive(value)).toBe(false);
    expect(deriveParticleState(value)).toBe("idle");
    expect(deriveParticleState({ ...value, turnActive: true })).toBe(
      "thinking",
    );
  });

  test("unfocused recent keystroke does not activate listening", () => {
    const value = signals({
      inputFocused: false,
      hasRecentKeystroke: true,
    });
    expect(isListeningInputActive(value)).toBe(false);
    expect(deriveParticleState(value)).toBe("idle");
  });

  test("voice listening activates listening regardless of focus and draft", () => {
    const value = signals({
      inputFocused: false,
      draft: "",
      voiceListening: true,
    });
    expect(isListeningInputActive(value)).toBe(true);
    expect(deriveParticleState(value)).toBe("listening");
  });

  test("voice listening overrides active turn", () => {
    const value = signals({ voiceListening: true, turnActive: true });
    expect(isListeningInputActive(value)).toBe(true);
    expect(deriveParticleState(value)).toBe("listening");
  });

  test("focused draft overrides active turn", () => {
    const value = signals({
      inputFocused: true,
      draft: "hello",
      turnActive: true,
    });
    expect(isListeningInputActive(value)).toBe(true);
    expect(deriveParticleState(value)).toBe("listening");
  });

  test("typist keystroke overrides active turn", () => {
    const value = signals({
      inputFocused: true,
      hasRecentKeystroke: true,
      turnActive: true,
    });
    expect(deriveParticleState(value)).toBe("listening");
  });

  test("active turn without listening input selects thinking", () => {
    const value = signals({ turnActive: true });
    expect(isListeningInputActive(value)).toBe(false);
    expect(deriveParticleState(value)).toBe("thinking");
  });

  test("all signals false selects idle", () => {
    const value = signals();
    expect(isListeningInputActive(value)).toBe(false);
    expect(deriveParticleState(value)).toBe("idle");
  });

  test("whitespace-only focused draft is not listening without keystroke", () => {
    const value = signals({ inputFocused: true, draft: "   \t\n" });
    expect(isListeningInputActive(value)).toBe(false);
    expect(deriveParticleState(value)).toBe("idle");
  });

  test("whitespace-only focused draft is listening with recent keystroke", () => {
    const value = signals({
      inputFocused: true,
      draft: "   ",
      hasRecentKeystroke: true,
    });
    expect(isListeningInputActive(value)).toBe(true);
    expect(deriveParticleState(value)).toBe("listening");
  });

  test("typing afterglow window is positive and reasonable", () => {
    expect(TYPING_AFTERGLOW_MS).toBeGreaterThanOrEqual(1000);
    expect(TYPING_AFTERGLOW_MS).toBeLessThanOrEqual(3000);
  });
});
