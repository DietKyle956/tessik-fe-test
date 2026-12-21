export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;
export const ZOOM_DEFAULT = 1;

export type ZoomAction = "in" | "out" | "reset";

export function nextZoomLevel(current: number, action: ZoomAction): number {
  if (action === "reset") {
    return ZOOM_DEFAULT;
  }
  const delta = action === "in" ? ZOOM_STEP : -ZOOM_STEP;
  const rounded = Math.round((current + delta) * 10) / 10;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, rounded));
}

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in window &&
    window.__TAURI_INTERNALS__ != null
  );
}

export function applyZoomLevelToDocument(doc: Document, level: number): void {
  doc.documentElement.style.zoom = String(level);
}
