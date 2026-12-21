import { describe, expect, test } from "bun:test";

import { formatMessage, getMessage } from "../generated/messages";
import {
  clampPaletteIndex,
  filterPaletteCommands,
  formatPaletteShortcutHint,
  getModLabel,
  getPaletteShortcutHint,
  movePaletteIndex,
  PALETTE_COMMANDS,
} from "./paletteCommands";

describe("PALETTE_COMMANDS", () => {
  test("lists destinations then conversation in order", () => {
    expect(PALETTE_COMMANDS.map((command) => command.id)).toEqual([
      "cards",
      "tasks",
      "activity",
      "settings",
      "conversation",
    ]);
    expect(PALETTE_COMMANDS.map((command) => command.kind)).toEqual([
      "destination",
      "destination",
      "destination",
      "destination",
      "conversation",
    ]);
  });

  test("uses catalog label ids and text", () => {
    expect(PALETTE_COMMANDS.map((command) => command.labelId)).toEqual([
      "shell.destination.cards",
      "shell.destination.tasks",
      "shell.destination.activity",
      "shell.destination.settings",
      "shell.destination.conversation",
    ]);
    expect(PALETTE_COMMANDS.map((command) => getMessage(command.labelId))).toEqual([
      getMessage("shell.destination.cards"),
      getMessage("shell.destination.tasks"),
      getMessage("shell.destination.activity"),
      getMessage("shell.destination.settings"),
      getMessage("shell.destination.conversation"),
    ]);
  });
});

describe("filterPaletteCommands", () => {
  test("returns commands unchanged for an empty or blank query", () => {
    expect(filterPaletteCommands("")).toBe(PALETTE_COMMANDS);
    expect(filterPaletteCommands("   ")).toBe(PALETTE_COMMANDS);
  });

  test("matches case-insensitively after trimming and preserves order", () => {
    expect(filterPaletteCommands("  cArDs  ").map((command) => command.id)).toEqual([
      "cards",
    ]);
    expect(
      filterPaletteCommands("  a ").map((command) => command.id),
    ).toEqual(["cards", "tasks", "activity", "conversation"]);
  });

  test("returns an empty list when nothing matches", () => {
    expect(filterPaletteCommands("settings", [PALETTE_COMMANDS[0]])).toEqual([]);
    expect(filterPaletteCommands("zzzz")).toEqual([]);
  });
});

describe("clampPaletteIndex", () => {
  test("returns zero for empty collections", () => {
    expect(clampPaletteIndex(3, 0)).toBe(0);
    expect(clampPaletteIndex(-2, 0)).toBe(0);
  });

  test("clamps into range", () => {
    expect(clampPaletteIndex(-1, 5)).toBe(0);
    expect(clampPaletteIndex(2, 5)).toBe(2);
    expect(clampPaletteIndex(9, 5)).toBe(4);
  });
});

describe("movePaletteIndex", () => {
  test("returns zero for empty collections", () => {
    expect(movePaletteIndex(0, 1, 0)).toBe(0);
    expect(movePaletteIndex(2, -1, 0)).toBe(0);
  });

  test("wraps forward and backward", () => {
    expect(movePaletteIndex(4, 1, 5)).toBe(0);
    expect(movePaletteIndex(0, -1, 5)).toBe(4);
    expect(movePaletteIndex(2, 7, 5)).toBe(4);
    expect(movePaletteIndex(1, -7, 5)).toBe(4);
  });
});

describe("shortcut hints", () => {
  test("uses the platform modifier label", () => {
    expect(getModLabel(true)).toBe(formatMessage("shell.shortcut.modMac"));
    expect(getModLabel(false)).toBe(formatMessage("shell.shortcut.modOther"));
  });

  test("formats the palette shortcut hint", () => {
    expect(formatPaletteShortcutHint(true)).toBe(
      formatMessage("shell.shortcut.palette", { mod: getModLabel(true) }),
    );
    expect(formatPaletteShortcutHint(false)).toBe(
      formatMessage("shell.shortcut.palette", { mod: getModLabel(false) }),
    );
  });

  test("formats destination and conversation hints on Mac and non-Mac", () => {
    const destinationCommands = PALETTE_COMMANDS.filter(
      (command) => command.kind === "destination" && command.id !== "settings",
    );
    for (const isMac of [true, false]) {
      const mod = getModLabel(isMac);
      destinationCommands.forEach((command, index) => {
        expect(getPaletteShortcutHint(command, isMac)).toBe(
          formatMessage("shell.shortcut.destination", {
            mod,
            index: String(index + 1),
          }),
        );
      });
      const settings = PALETTE_COMMANDS.find(
        (command) => command.id === "settings",
      );
      expect(settings).toBeDefined();
      if (settings !== undefined) {
        expect(getPaletteShortcutHint(settings, isMac)).toBe(
          formatMessage("shell.shortcut.settings", { mod }),
        );
      }
      const conversation = PALETTE_COMMANDS[4];
      expect(getPaletteShortcutHint(conversation, isMac)).toBe(
        formatMessage("shell.shortcut.conversation", { mod }),
      );
    }
  });
});
