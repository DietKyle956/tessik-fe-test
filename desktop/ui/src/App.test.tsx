import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import App from "./App";
import { getMessage } from "./generated/messages";

function renderApp(): string {
  return renderToStaticMarkup(<App />);
}

function railDestinations(html: string): string[] {
  return [
    ...html.matchAll(
      /<button(?=[^>]*class="shell-rail-item")(?=[^>]*data-shell-destination="([^"]+)")[^>]*>/g,
    ),
  ].map((match) => match[1]!);
}

describe("App shell", () => {
  test("boots on Cards with the rail destinations in order and no conversation entry", () => {
    const html = renderApp();

    expect(railDestinations(html)).toEqual([
      "cards",
      "tasks",
      "activity",
      "settings",
    ]);
    expect(railDestinations(html)).not.toContain("conversation");
    expect(html.match(/aria-current="page"/g)?.length).toBe(1);
    expect(html).toMatch(
      /<button(?=[^>]*class="shell-rail-item")(?=[^>]*data-shell-destination="cards")(?=[^>]*aria-current="page")[^>]*>/,
    );
    expect(html).toContain(getMessage("shell.rail.label"));
    for (const messageId of [
      "shell.destination.cards",
      "shell.destination.tasks",
      "shell.destination.activity",
      "shell.destination.settings",
    ] as const) {
      expect(html).toContain(getMessage(messageId));
    }
  });

  test("renders the header with project focus and conversation controls", () => {
    const html = renderApp();

    expect(html).toContain(`<span class="shell-brand">${getMessage("app.title")}</span>`);
    expect(html).toContain(getMessage("shell.header.projectFocus"));
    expect(html).toContain(
      `<option value="" selected="">${getMessage("shell.project.all")}</option>`,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-open-conversation="")(?=[^>]*aria-pressed="false")[^>]*>/,
    );
    expect(html).toContain(getMessage("shell.destination.conversation"));
  });

  test("renders the composer with unscoped copy and the particle stage", () => {
    const html = renderApp();

    expect(html).toContain('data-composer=""');
    expect(html).toContain('data-composer-region=""');
    expect(html).toContain('data-composer-input=""');
    expect(html).toContain('data-composer-scope=""');
    expect(html).toContain(getMessage("shell.composer.scopeAll"));
    expect(html).toContain(
      `aria-label="${getMessage("shell.composer.region")}"`,
    );
    expect(html).toContain('class="particle-stage"');
    expect(html).toContain('data-particle-state="idle"');
  });

  test("renders the quiet cards empty state", () => {
    const html = renderApp();

    expect(html).toContain(
      `data-stage-empty="">${getMessage("shell.stage.cards.empty")}</p>`,
    );
    expect(html).not.toContain("data-cards-list");
    expect(html).toContain(`data-shell-view="cards"`);
  });
});
