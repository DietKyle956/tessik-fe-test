import { describe, expect, test } from "bun:test";

import { getMessage } from "../generated/messages";
import {
  SPEAKER_KINDS,
  resolveSpeakerKind,
  speakerLabel,
} from "./speakership";

describe("SPEAKER_KINDS", () => {
  test("lists the six canonical speaker kinds", () => {
    expect(SPEAKER_KINDS).toEqual([
      "citizen",
      "mind",
      "drone",
      "host",
      "tool",
      "system",
    ]);
  });
});

describe("resolveSpeakerKind", () => {
  test("resolves all six canonical kinds", () => {
    expect(resolveSpeakerKind("citizen")).toBe("citizen");
    expect(resolveSpeakerKind("mind")).toBe("mind");
    expect(resolveSpeakerKind("drone")).toBe("drone");
    expect(resolveSpeakerKind("host")).toBe("host");
    expect(resolveSpeakerKind("tool")).toBe("tool");
    expect(resolveSpeakerKind("system")).toBe("system");
  });

  test("resolves aliases", () => {
    expect(resolveSpeakerKind("user")).toBe("citizen");
    expect(resolveSpeakerKind("you")).toBe("citizen");
    expect(resolveSpeakerKind("assistant")).toBe("mind");
    expect(resolveSpeakerKind("tessik")).toBe("host");
  });

  test("normalizes case and surrounding whitespace", () => {
    expect(resolveSpeakerKind("  USER  ")).toBe("citizen");
    expect(resolveSpeakerKind("Assistant")).toBe("mind");
    expect(resolveSpeakerKind("\tTESSIK\n")).toBe("host");
    expect(resolveSpeakerKind(" Drone ")).toBe("drone");
  });

  test("returns null for unknown and empty values", () => {
    expect(resolveSpeakerKind("")).toBeNull();
    expect(resolveSpeakerKind("   ")).toBeNull();
    expect(resolveSpeakerKind("robot")).toBeNull();
    expect(resolveSpeakerKind("citizen user")).toBeNull();
  });

  test("never resolves prototype keys", () => {
    expect(resolveSpeakerKind("__proto__")).toBeNull();
    expect(resolveSpeakerKind("constructor")).toBeNull();
    expect(resolveSpeakerKind("toString")).toBeNull();
    expect(resolveSpeakerKind("hasOwnProperty")).toBeNull();
    expect(resolveSpeakerKind("valueOf")).toBeNull();
  });
});

describe("speakerLabel", () => {
  test("labels each canonical kind", () => {
    expect(speakerLabel("citizen")).toBe("You");
    expect(speakerLabel("mind")).toBe("Mind");
    expect(speakerLabel("drone")).toBe("Drone");
    expect(speakerLabel("host")).toBe("Tessik");
    expect(speakerLabel("tool")).toBe("Tool");
    expect(speakerLabel("system")).toBe("System");
  });

  test("labels aliases through their canonical kind", () => {
    expect(speakerLabel("user")).toBe("You");
    expect(speakerLabel("you")).toBe("You");
    expect(speakerLabel("assistant")).toBe("Mind");
    expect(speakerLabel("tessik")).toBe("Tessik");
  });

  test("falls back to Other for unknown and prototype-key input", () => {
    expect(speakerLabel("robot")).toBe("Other");
    expect(speakerLabel("")).toBe("Other");
    expect(speakerLabel("__proto__")).toBe("Other");
    expect(speakerLabel("constructor")).toBe("Other");
    expect(speakerLabel("toString")).toBe("Other");
  });
});

describe("speaker catalog", () => {
  test("contains all seven speakers.* entries with canonical values", () => {
    expect(getMessage("speakers.citizen")).toBe("You");
    expect(getMessage("speakers.mind")).toBe("Mind");
    expect(getMessage("speakers.drone")).toBe("Drone");
    expect(getMessage("speakers.host")).toBe("Tessik");
    expect(getMessage("speakers.tool")).toBe("Tool");
    expect(getMessage("speakers.system")).toBe("System");
    expect(getMessage("speakers.other")).toBe("Other");
  });
});
