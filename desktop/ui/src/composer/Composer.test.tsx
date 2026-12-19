import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { formatMessage, getMessage } from "../generated/messages";
import Composer, { type ComposerProps } from "./Composer";
import {
  beginComposerTurn,
  createComposerTurnState,
  reduceComposerStreamUpdate,
  type ComposerTurnState,
} from "./composerState";

function baseProps(overrides: Partial<ComposerProps> = {}): ComposerProps {
  return {
    draft: "",
    scopeLabel: getMessage("shell.composer.scopeAll"),
    projectFocus: null,
    turnState: createComposerTurnState(),
    onDraftChange: () => {},
    onFocus: () => {},
    onBlur: () => {},
    onSubmit: () => {},
    ...overrides,
  };
}

function renderComposer(overrides: Partial<ComposerProps> = {}): string {
  return renderToStaticMarkup(<Composer {...baseProps(overrides)} />);
}

function busyStateWithCounts(counts: {
  queuedSteering: number;
  queuedFollowUp: number;
  liveSteered: number;
}): ComposerTurnState {
  const busy = beginComposerTurn(createComposerTurnState());
  return reduceComposerStreamUpdate(busy, {
    type: "steering_updated",
    ...counts,
  });
}

describe("Composer", () => {
  test("renders a two-row textarea labeled from the catalog", () => {
    const html = renderComposer();

    expect(html).toContain("<textarea");
    expect(html).toContain('data-composer-input=""');
    expect(html).toContain('rows="2"');
    expect(html).toContain(
      `aria-label="${getMessage("composer.label")}"`,
    );
    expect(html).toContain(
      `placeholder="${getMessage("composer.placeholder")}"`,
    );
    expect(html).toContain('class="app-composer-input app-composer-textarea"');
    expect(html).toContain(
      `aria-label="${getMessage("shell.composer.region")}"`,
    );
    expect(html).toContain(getMessage("composer.send"));
  });

  test("disables send for blank or whitespace drafts and enables it for content", () => {
    const blank = renderComposer({ draft: "" });
    expect(blank).toMatch(
      /<button(?=[^>]*class="app-composer-send")(?=[^>]*type="submit")(?=[^>]*disabled="")[^>]*>/,
    );

    const whitespace = renderComposer({ draft: "   \n\t " });
    expect(whitespace).toMatch(
      /<button(?=[^>]*class="app-composer-send")(?=[^>]*type="submit")(?=[^>]*disabled="")[^>]*>/,
    );

    const content = renderComposer({ draft: "hello" });
    expect(content).toMatch(
      /<button(?=[^>]*class="app-composer-send")(?=[^>]*type="submit")(?![^>]*disabled)[^>]*>/,
    );
  });

  test("renders the scope chip with project focus value and label", () => {
    const html = renderComposer({
      projectFocus: "p1",
      scopeLabel: formatMessage("shell.composer.scope", { project: "Alpha" }),
    });

    expect(html).toContain('data-composer-scope="p1"');
    expect(html).toContain(
      formatMessage("shell.composer.scope", { project: "Alpha" }),
    );

    const unscoped = renderComposer();
    expect(unscoped).toContain('data-composer-scope=""');
    expect(unscoped).toContain(getMessage("shell.composer.scopeAll"));
  });

  test("renders no single-line input, file input, or attachment and voice controls", () => {
    const html = renderComposer();

    expect(html).not.toContain("<input");
    expect(html).not.toContain('type="file"');
    expect(html).not.toContain("accept=");
    expect(html).not.toContain("data-composer-attachment");
    expect(html).not.toContain("data-composer-voice");
  });

  test("hides the steering status for idle and busy turns with zero counts", () => {
    const idle = renderComposer({ turnState: createComposerTurnState() });
    expect(idle).not.toContain("data-composer-steering-region");
    expect(idle).not.toContain('role="status"');

    const busy = renderComposer({
      turnState: beginComposerTurn(createComposerTurnState()),
    });
    expect(busy).not.toContain("data-composer-steering-region");
    expect(busy).not.toContain('role="status"');
  });

  test("renders steering entries in order with formatted counts and live region attributes", () => {
    const counts = {
      queuedSteering: 1,
      queuedFollowUp: 3,
      liveSteered: 2,
    };
    const html = renderComposer({ turnState: busyStateWithCounts(counts) });

    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(
      `aria-label="${getMessage("composer.steering.region")}"`,
    );
    expect(html).toContain('data-composer-steering-region=""');

    const kinds = [
      ...html.matchAll(/data-composer-steering="([^"]+)"/g),
    ].map((match) => match[1]);
    expect(kinds).toEqual([
      "live_steered",
      "queued_steering",
      "queued_follow_up",
    ]);

    const liveText = formatMessage("composer.steering.liveSteered", {
      count: counts.liveSteered,
    });
    const queuedText = formatMessage("composer.steering.queuedSteering", {
      count: counts.queuedSteering,
    });
    const followUpText = formatMessage("composer.steering.queuedFollowUp", {
      count: counts.queuedFollowUp,
    });

    expect(html).toContain(liveText);
    expect(html).toContain(queuedText);
    expect(html).toContain(followUpText);
    expect(html.indexOf(liveText)).toBeLessThan(html.indexOf(queuedText));
    expect(html.indexOf(queuedText)).toBeLessThan(html.indexOf(followUpText));
    expect(html.match(/class="app-composer-steering-item"/g)?.length).toBe(3);
  });
});
