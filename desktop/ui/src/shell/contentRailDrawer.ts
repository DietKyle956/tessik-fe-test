import type { ShellAction } from "./shellState";

export type ContentRailDrawerChange = "open" | "close";

export function contentRailDrawerChange(
  isNarrow: boolean,
  action: ShellAction,
): ContentRailDrawerChange | null {
  if (!isNarrow) {
    return null;
  }
  if (action.type === "navigate") {
    return action.destination === "settings" ? "close" : "open";
  }
  if (action.type === "openConversation") {
    return "open";
  }
  return null;
}
