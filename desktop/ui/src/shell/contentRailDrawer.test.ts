import { describe, expect, test } from "bun:test";

import { contentRailDrawerChange } from "./contentRailDrawer";
import type { ShellAction, ShellDestination } from "./shellState";

describe("contentRailDrawerChange", () => {
  test("closes the drawer when navigating to settings while narrow", () => {
    expect(
      contentRailDrawerChange(true, {
        type: "navigate",
        destination: "settings",
      }),
    ).toBe("close");
    expect(
      contentRailDrawerChange(true, {
        type: "navigate",
        destination: "settings",
        settingsSection: "projects",
      }),
    ).toBe("close");
  });

  test("opens the drawer for other destinations and conversations while narrow", () => {
    const destinations: readonly ShellDestination[] = [
      "cards",
      "tasks",
      "activity",
    ];
    for (const destination of destinations) {
      expect(
        contentRailDrawerChange(true, {
          type: "navigate",
          destination,
        }),
      ).toBe("open");
    }
    expect(
      contentRailDrawerChange(true, { type: "openConversation" }),
    ).toBe("open");
  });

  test("leaves the drawer unchanged for dismiss and non-navigation actions while narrow", () => {
    const actions: readonly ShellAction[] = [
      { type: "dismissSettings" },
      { type: "closeConversation" },
      { type: "setProjectFocus", projectId: "project-1" },
      { type: "openPalette" },
      { type: "closePalette" },
      { type: "togglePalette" },
      { type: "escape" },
      { type: "patchCardsView", patch: {} },
      { type: "patchTasksView", patch: {} },
      { type: "patchActivityView", patch: {} },
      { type: "patchConversationView", patch: {} },
      { type: "reconcileViewState", events: [], cards: [], tasks: [], drones: [] },
    ];
    for (const action of actions) {
      expect(contentRailDrawerChange(true, action)).toBeNull();
    }
  });

  test("is a no-op at wide widths", () => {
    const actions: readonly ShellAction[] = [
      { type: "navigate", destination: "settings" },
      { type: "navigate", destination: "tasks" },
      { type: "openConversation" },
      { type: "dismissSettings" },
      { type: "setProjectFocus", projectId: null },
    ];
    for (const action of actions) {
      expect(contentRailDrawerChange(false, action)).toBeNull();
    }
  });
});
