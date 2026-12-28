import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { getMessage } from "../generated/messages";
import SettingsModal from "./SettingsModal";

describe("SettingsModal", () => {
  test("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      <SettingsModal open={false} section="general" onClose={() => {}}>
        <div data-test-settings-body="">settings</div>
      </SettingsModal>,
    );

    expect(html).toBe("");
  });

  test("renders a labeled modal over the workspace with title, close, and body", () => {
    const html = renderToStaticMarkup(
      <SettingsModal open section="providers" onClose={() => {}}>
        <div data-test-settings-body="">settings body</div>
      </SettingsModal>,
    );

    expect(html).toContain(
      'class="settings-modal-layer" data-settings-modal-layer=""',
    );
    expect(html).toMatch(
      /<div(?=[^>]*class="settings-modal-panel")(?=[^>]*role="dialog")(?=[^>]*aria-modal="true")(?=[^>]*aria-labelledby="settings-modal-title")(?=[^>]*data-settings-modal="")(?=[^>]*data-settings-section="providers")[^>]*>/,
    );
    expect(html).toContain(
      `<h1 id="settings-modal-title" class="settings-modal-title" tabindex="-1">${getMessage("shell.destination.settings")}</h1>`,
    );
    expect(html).toMatch(
      new RegExp(
        `<button(?=[^>]*class="shell-sheet-close settings-modal-close")(?=[^>]*data-settings-modal-close="")(?=[^>]*aria-label="${getMessage("settings.dialog.close")}")[^>]*>`,
      ),
    );
    expect(html).toContain(
      '<div class="settings-modal-body"><div data-test-settings-body="">settings body</div></div>',
    );
  });
});
