import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { getMessage } from "../generated/messages";
import CardBodyFrame, {
  cardFrameDocumentId,
  type CardBodyFrameProps,
} from "./CardBodyFrame";

function renderCardBodyFrame(
  overrides: Partial<CardBodyFrameProps> = {},
): string {
  return renderToStaticMarkup(
    <CardBodyFrame
      cardId="card-1"
      revisionId="rev-1"
      body="<p>Hello</p>"
      title="Card content"
      surface="inline"
      {...overrides}
    />,
  );
}

describe("CardBodyFrame SSR", () => {
  test("exposes the inline surface on the root frame", () => {
    const html = renderCardBodyFrame({ surface: "inline" });

    expect(html).toContain('data-frame-surface="inline"');
    expect(html).not.toContain("<iframe");
  });

  test("exposes the cover surface on the root frame", () => {
    const html = renderCardBodyFrame({ surface: "cover" });

    expect(html).toContain('data-frame-surface="cover"');
  });

  test("renders data-only bodies as a pending srcdoc frame", () => {
    const html = renderCardBodyFrame();

    expect(html).toContain('data-card-frame=""');
    expect(html).toContain('data-frame-vehicle="srcdoc"');
    expect(html).toContain('data-frame-status="preparing"');
    expect(html).toContain('data-frame-pending=""');
    expect(html).toContain(getMessage("cards.body.frameLoading"));
    expect(html).not.toContain("Hello");
    expect(html).not.toContain("<iframe");
  });

  test("classifies scripted bodies as loopback", () => {
    const html = renderCardBodyFrame({
      body: '<p>run</p><script>console.log("hi")</script>',
    });

    expect(html).toContain('data-frame-vehicle="loopback"');
    expect(html).toContain('data-frame-pending=""');
    expect(html).toContain(getMessage("cards.body.frameLoading"));
  });

  test("shows a policy error for an invalid document id", () => {
    const html = renderCardBodyFrame({ cardId: "bad card" });

    expect(html).toContain('data-frame-error="policy"');
    expect(html).toContain('role="alert"');
    expect(html).toContain(getMessage("cards.body.frameError"));
    expect(html).not.toContain("data-frame-retry");
  });

  test("shows a policy error for oversized bodies", () => {
    const html = renderCardBodyFrame({ body: "a".repeat(65537) });

    expect(html).toContain('data-frame-error="policy"');
    expect(html).toContain(getMessage("cards.body.frameError"));
    expect(html).not.toContain("data-frame-retry");
  });

  test("resolves the frame catalog messages", () => {
    expect(getMessage("cards.body.frameTitle")).toBe("Card content");
    expect(getMessage("cards.expanded.frameTitle")).toBe(
      "Expanded Card content",
    );
    expect(getMessage("cards.body.frameLoading")).toBe(
      "Loading Card content...",
    );
    expect(getMessage("cards.body.frameError")).toBe(
      "Could not show this Card content.",
    );
    expect(getMessage("cards.body.frameStopped")).toBe(
      "Card content stopped responding.",
    );
    expect(getMessage("cards.body.frameRetry")).toBe("Retry");
  });
});

describe("cardFrameDocumentId", () => {
  test("builds distinct safe colon-separated ids per surface", () => {
    const cardId = "3f0c1a2e-7b4d-4c1e-9f2a-1b2c3d4e5f60";
    const revisionId = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
    const inline = cardFrameDocumentId(cardId, revisionId, "inline");
    const cover = cardFrameDocumentId(cardId, revisionId, "cover");

    expect(inline).toBe(`card:${cardId}:${revisionId}:inline`);
    expect(cover).toBe(`card:${cardId}:${revisionId}:cover`);
    expect(inline).not.toBe(cover);
    expect(inline).toMatch(/^[A-Za-z0-9._:-]+$/);
    expect(cover).toMatch(/^[A-Za-z0-9._:-]+$/);
    expect(inline.length).toBeLessThanOrEqual(128);
    expect(cover.length).toBeLessThanOrEqual(128);
  });
});
