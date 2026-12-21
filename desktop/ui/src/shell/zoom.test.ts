import { describe, expect, test } from "bun:test";

import {
  ZOOM_DEFAULT,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  applyZoomLevelToDocument,
  nextZoomLevel,
} from "./zoom";

describe("nextZoomLevel", () => {
  test("steps in and out by ZOOM_STEP with one-decimal rounding", () => {
    expect(ZOOM_MIN).toBe(0.5);
    expect(ZOOM_MAX).toBe(2);
    expect(ZOOM_DEFAULT).toBe(1);
    expect(ZOOM_STEP).toBe(0.1);

    expect(nextZoomLevel(1, "in")).toBe(1.1);
    expect(nextZoomLevel(1.1, "in")).toBe(1.2);
    expect(nextZoomLevel(1, "out")).toBe(0.9);
    expect(nextZoomLevel(0.9, "out")).toBe(0.8);
    expect(nextZoomLevel(0.3, "in")).toBe(ZOOM_MIN);
  });

  test("clamps to the supported range", () => {
    expect(nextZoomLevel(ZOOM_MIN, "out")).toBe(ZOOM_MIN);
    expect(nextZoomLevel(ZOOM_MAX, "in")).toBe(ZOOM_MAX);
    expect(nextZoomLevel(0.1, "in")).toBe(ZOOM_MIN);
    expect(nextZoomLevel(5, "out")).toBe(ZOOM_MAX);
  });

  test("resets to the default level", () => {
    expect(nextZoomLevel(1.7, "reset")).toBe(ZOOM_DEFAULT);
    expect(nextZoomLevel(0.5, "reset")).toBe(ZOOM_DEFAULT);
  });
});

describe("applyZoomLevelToDocument", () => {
  test("writes the zoom level onto the document root style", () => {
    const doc = {
      documentElement: { style: { zoom: "" } },
    } as unknown as Document;

    applyZoomLevelToDocument(doc, 1.2);

    expect(doc.documentElement.style.zoom).toBe("1.2");
  });
});
