import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { getMessage } from "../generated/messages";
import CommandPalette from "./CommandPalette";
import { getPaletteShortcutHint, PALETTE_COMMANDS } from "./paletteCommands";

function renderPalette(isMac = false): string {
  return renderToStaticMarkup(
    <CommandPalette
      isMac={isMac}
      onSelect={() => {}}
      onClose={() => {}}
    />,
  );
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
      expect(html).toContain(getMessage(command.labelId));
      expect(html).toContain(getPaletteShortcutHint(command, false));
    }
    expect(html.match(/data-palette-command=/g)?.length).toBe(5);
  });
});
