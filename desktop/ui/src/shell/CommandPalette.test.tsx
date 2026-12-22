import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { getMessage } from "../generated/messages";
import CommandPalette from "./CommandPalette";
import {
  buildPaletteCommands,
  getPaletteShortcutHint,
  PALETTE_COMMANDS,
  type PaletteCommand,
} from "./paletteCommands";

function renderPalette(
  isMac = false,
  commands?: readonly PaletteCommand[],
): string {
  return renderToStaticMarkup(
    <CommandPalette
      isMac={isMac}
      {...(commands === undefined ? {} : { commands })}
      onSelect={() => {}}
      onClose={() => {}}
    />,
  );
}

function optionMarkup(html: string, commandId: string): string {
  const marker = `data-palette-command="${commandId}"`;
  const markerIndex = html.indexOf(marker);
  expect(markerIndex).toBeGreaterThanOrEqual(0);
  const start = html.lastIndexOf("<li", markerIndex);
  const end = html.indexOf("</li>", markerIndex);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(markerIndex);
  return html.slice(start, end);
}

describe("CommandPalette", () => {
  test("renders dialog, combobox input, close button, and listbox", () => {
    const html = renderPalette();

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain(`aria-label="${getMessage("shell.palette.label")}"`);
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-controls="shell-palette-list"');
    expect(html).toContain('aria-autocomplete="list"');
    expect(html).toContain(
      `placeholder="${getMessage("shell.palette.placeholder")}"`,
    );
    expect(html).toContain('role="listbox"');
    expect(html).toContain(`id="shell-palette-list"`);
    expect(html).toContain(
      `aria-label="${getMessage("shell.palette.close")}"`,
    );
    expect(html).toContain('class="shell-palette-close"');
    expect(html).toContain('data-command-palette=""');
  });

  test("renders five options in order with labels and shortcut hints", () => {
    const html = renderPalette();
    const positions = PALETTE_COMMANDS.map((command) =>
      html.indexOf(`data-palette-command="${command.id}"`),
    );

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);

    for (const command of PALETTE_COMMANDS) {
      expect(html).toContain(
        `id="shell-palette-option-${command.id}"`,
      );
      expect(html).toContain(command.label);
      const hint = getPaletteShortcutHint(command, false);
      expect(hint).not.toBeNull();
      expect(html).toContain(hint as string);
      const option = optionMarkup(html, command.id);
      expect(option).toContain(`data-palette-kind="${command.kind}"`);
      expect(option).toContain('<kbd class="shell-palette-shortcut">');
    }
    expect(html.match(/data-palette-command=/g)?.length).toBe(5);
  });

  test("renders dynamic project, task, card, and settings commands without shortcut hints", () => {
    const commands = buildPaletteCommands({
      projects: [{ id: "p1", key: "APP", name: "Alpha" }],
      tasks: [{ id: "t1", key: "APP-1", title: "First task" }],
      cards: [{ id: "c1", title: "First card" }],
    });
    const html = renderPalette(false, commands);
    const dynamicCommands = commands.filter(
      (command) => command.kind !== "destination" && command.kind !== "conversation",
    );

    expect(html.match(/data-palette-command=/g)?.length).toBe(commands.length);
    expect(html).toContain("Project: Alpha");
    expect(html).toContain("Task APP-1: First task");
    expect(html).toContain("Card: First card");
    expect(html).toContain("Settings: General");
    expect(html).toContain("Settings: Model roles");
    expect(html).toContain("Settings: Providers");
    expect(html).toContain("Settings: Projects");
    expect(html).toContain("Settings: Devices");
    expect(html).toContain("Settings: Data");

    for (const command of dynamicCommands) {
      expect(html).toContain(`id="shell-palette-option-${command.id}"`);
      expect(getPaletteShortcutHint(command, false)).toBeNull();
      const option = optionMarkup(html, command.id);
      expect(option).toContain(command.label);
      expect(option).toContain(`data-palette-kind="${command.kind}"`);
      expect(option).not.toContain("<kbd");
      expect(option).not.toContain("shell-palette-shortcut");
    }

    for (const command of PALETTE_COMMANDS) {
      const option = optionMarkup(html, command.id);
      expect(option).toContain('<kbd class="shell-palette-shortcut">');
    }
  });
});
