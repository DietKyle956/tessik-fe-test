import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import DetailModal, {
  DetailModal as NamedDetailModal,
  type DetailModalProps,
} from "./DetailModal";

function renderModal(overrides: Partial<DetailModalProps> = {}): string {
  const props: DetailModalProps = {
    open: true,
    labelledById: "detail-modal-heading",
    closeLabel: "Close details",
    onClose: () => {},
    children: <p data-detail-child="">Quartz detail body</p>,
    ...overrides,
  };
  return renderToStaticMarkup(<DetailModal {...props} />);
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe("DetailModal", () => {
  test("exports the same component as named and default export", () => {
    expect(DetailModal).toBe(NamedDetailModal);
  });

  test("renders nothing when closed", () => {
    expect(renderModal({ open: false })).toBe("");
  });

  test("renders backdrop and dialog semantics when open", () => {
    const markup = renderModal();

    expect(markup).toContain(
      'class="card-overlay-backdrop detail-modal-backdrop" data-detail-modal-backdrop=""',
    );
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain('aria-labelledby="detail-modal-heading"');
    expect(markup).toContain(
      'class="card-overlay-panel detail-modal-panel detail-modal-fill"',
    );
    expect(markup).toContain('data-detail-modal=""');
    expect(markup).toContain('<div class="detail-modal-body">');
    expect(markup).toContain('<p data-detail-child="">Quartz detail body</p>');
  });

  test("renders the close button with the provided label", () => {
    const markup = renderModal({
      closeLabel: "Dismiss panel",
      dataModal: "cards",
    });

    expect(markup).toContain('data-detail-modal="cards"');
    expect(markup).toContain('class="detail-modal-bar"');
    expect(markup).toContain(
      'class="card-secondary-button detail-modal-close" data-detail-modal-close=""',
    );
    expect(markup).toContain(">Dismiss panel</button>");
    expect(countOccurrences(markup, "Dismiss panel")).toBe(1);
  });

  test("uses the auto height class when requested", () => {
    const markup = renderModal({ height: "auto" });

    expect(markup).toContain(
      'class="card-overlay-panel detail-modal-panel detail-modal-auto"',
    );
    expect(markup).not.toContain("detail-modal-fill");
  });

  test("defaults to the fill height class", () => {
    const markup = renderModal();

    expect(markup).toContain("detail-modal-fill");
    expect(markup).not.toContain("detail-modal-auto");
  });

  test("renders the footer only when provided", () => {
    const withoutFooter = renderModal();
    expect(withoutFooter).not.toContain("detail-modal-footer");
    expect(withoutFooter).not.toContain("data-detail-modal-footer");

    const withFooter = renderModal({
      footer: <button type="button">Footer action</button>,
    });
    expect(withFooter).toContain(
      '<div class="detail-modal-footer" data-detail-modal-footer="">',
    );
    expect(withFooter).toContain("Footer action");
    expect(countOccurrences(withFooter, "Footer action")).toBe(1);
  });

  test("renders children exactly once", () => {
    const markup = renderModal();

    expect(countOccurrences(markup, "Quartz detail body")).toBe(1);
    expect(countOccurrences(markup, "data-detail-child")).toBe(1);
  });
});
