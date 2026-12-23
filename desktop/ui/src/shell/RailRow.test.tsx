import { describe, expect, test } from "bun:test";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import RailRow, { RailRow as NamedRailRow, type RailRowProps } from "./RailRow";

function renderRow(overrides: Partial<RailRowProps> = {}): string {
  const props: RailRowProps = {
    title: "Quartz migration",
    typeLabel: "Card",
    statusLabel: "In progress",
    onSelect: () => {},
    ...overrides,
  };
  return renderToStaticMarkup(
    <ul>
      <RailRow {...props} />
    </ul>,
  );
}

describe("RailRow", () => {
  test("exports the same component as named and default export", () => {
    expect(RailRow).toBe(NamedRailRow);
  });

  test("renders row and button markup with text in accessible order", () => {
    const markup = renderRow();

    expect(markup).toContain(
      '<li class="rail-row-item" data-rail-row-item="">',
    );
    expect(markup).toContain("<button");
    expect(markup).toContain('type="button"');
    expect(markup).toContain('class="rail-row"');
    expect(markup).toContain('data-rail-row=""');
    expect(markup).toContain('<span class="rail-row-title">Quartz migration</span>');
    expect(markup).toContain('<span class="rail-row-meta">');
    expect(markup).toContain('<span class="rail-row-type">Card</span>');
    expect(markup).toContain(
      'class="rail-row-status rail-row-status-default" data-rail-status="default">In progress</span>',
    );

    const titleIndex = markup.indexOf("Quartz migration");
    const typeIndex = markup.indexOf("Card");
    const statusIndex = markup.indexOf("In progress");
    expect(titleIndex).toBeGreaterThan(-1);
    expect(typeIndex).toBeGreaterThan(titleIndex);
    expect(statusIndex).toBeGreaterThan(typeIndex);
  });

  test("omits optional state when current and unread are not set", () => {
    const markup = renderRow();

    expect(markup).not.toContain("rail-row-current");
    expect(markup).not.toContain("data-rail-current");
    expect(markup).not.toContain("aria-current");
    expect(markup).not.toContain("data-rail-unread");
    expect(markup).not.toContain("rail-row-unread-dot");
    expect(markup).not.toContain("disabled");
  });

  test("marks current and unread state with data attributes and class", () => {
    const markup = renderRow({ current: true, unread: true });

    expect(markup).toContain('class="rail-row rail-row-current"');
    expect(markup).toContain('data-rail-current="true"');
    expect(markup).toContain('aria-current="true"');
    expect(markup).toContain('data-rail-unread="true"');
    expect(markup).toContain(
      '<span class="rail-row-unread-dot" aria-hidden="true"></span>',
    );
  });

  test("renders the status kind class and data attribute", () => {
    const markup = renderRow({ statusKind: "warning" });

    expect(markup).toContain(
      'class="rail-row-status rail-row-status-warning" data-rail-status="warning">In progress</span>',
    );
  });

  test("omits the type chip when typeLabel is not provided", () => {
    const markup = renderRow({ typeLabel: undefined });

    expect(markup).toContain(
      '<span class="rail-row-title">Quartz migration</span>',
    );
    expect(markup).not.toContain("rail-row-type");
    expect(markup).not.toContain(">Card<");
    expect(markup).toContain(
      'class="rail-row-status rail-row-status-default" data-rail-status="default">In progress</span>',
    );
  });

  test("omits the type and status chips when both labels are absent", () => {
    const markup = renderRow({
      typeLabel: undefined,
      statusLabel: undefined,
    });

    expect(markup).toContain(
      '<span class="rail-row-title">Quartz migration</span>',
    );
    expect(markup).toContain('<span class="rail-row-meta"></span>');
    expect(markup).not.toContain("rail-row-type");
    expect(markup).not.toContain("rail-row-status");
    expect(markup).not.toContain("data-rail-status");
    expect(markup).not.toContain("In progress");
  });

  test("omits empty type and status labels", () => {
    const markup = renderRow({ typeLabel: "", statusLabel: "" });

    expect(markup).toContain('<span class="rail-row-meta"></span>');
    expect(markup).not.toContain("rail-row-type");
    expect(markup).not.toContain("rail-row-status");
    expect(markup).not.toContain("data-rail-status");
  });

  test("applies extra data attributes but core rail attributes win", () => {
    const markup = renderRow({
      current: false,
      dataAttributes: {
        "data-rail-row": "override",
        "data-rail-current": "true",
        "data-testid": "rail-row-quartz",
        "data-row-index": "3",
      },
    });

    expect(markup).toContain('data-rail-row=""');
    expect(markup).not.toContain('data-rail-row="override"');
    expect(markup).not.toContain("data-rail-current");
    expect(markup).not.toContain("aria-current");
    expect(markup).toContain('data-testid="rail-row-quartz"');
    expect(markup).toContain('data-row-index="3"');
  });

  test("core current state wins over a conflicting data attribute", () => {
    const markup = renderRow({
      current: true,
      dataAttributes: {
        "data-rail-current": "false",
      },
    });

    expect(markup).toContain('data-rail-current="true"');
    expect(markup).not.toContain('data-rail-current="false"');
    expect(markup.match(/data-rail-current=/g)?.length).toBe(1);
  });

  test("accepts a row ref and renders the button", () => {
    const rowRef = createRef<HTMLButtonElement>();
    const markup = renderRow({ rowRef });

    expect(markup).toContain("<button");
    expect(markup).toContain("Quartz migration");
    expect(rowRef.current).toBeNull();
  });

  test("renders disabled state when requested", () => {
    const markup = renderRow({ disabled: true });

    expect(markup).toContain('disabled=""');
  });
});
