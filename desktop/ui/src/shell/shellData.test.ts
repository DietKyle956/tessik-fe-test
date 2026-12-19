import { describe, expect, test } from "bun:test";
import {
  filterActivityByProject,
  filterScopedItems,
  filterTasksByProject,
  getCardProjectChipLabel,
  normalizeProjectFocus,
  resolveComposerScope,
  resolveProjectName,
  selectVisibleCards,
  shouldShowCardProjectChip,
} from "./shellData";
import type {
  ProjectOption,
  ShellActivityItem,
  ShellCardItem,
  ShellTaskItem,
} from "./shellData";

const projects: ProjectOption[] = [
  { id: "p1", name: "Alpha" },
  { id: "p2", name: "Beta" },
];

const tasks: ShellTaskItem[] = [
  { id: "t1", title: "First", projectId: "p1" },
  { id: "t2", title: "Second", projectId: "p2" },
  { id: "t3", title: "Third", projectId: "p1" },
  { id: "t4", title: "Unscoped", projectId: null },
];

const activity: ShellActivityItem[] = [
  { id: "a1", text: "Did one", projectId: "p1" },
  { id: "a2", text: "Did two", projectId: "p2" },
  { id: "a3", text: "Did three", projectId: "p1" },
];

const cards: ShellCardItem[] = [
  { id: "c1", title: "Card one", projectId: "p1" },
  { id: "c2", title: "Card two", projectId: null },
  { id: "c3", title: "Card three", projectId: "p2" },
];

describe("normalizeProjectFocus", () => {
  test("returns null for null, empty, and whitespace", () => {
    expect(normalizeProjectFocus(null)).toBeNull();
    expect(normalizeProjectFocus("")).toBeNull();
    expect(normalizeProjectFocus("   ")).toBeNull();
  });

  test("trims non-empty focus", () => {
    expect(normalizeProjectFocus("p1")).toBe("p1");
    expect(normalizeProjectFocus("  p2  ")).toBe("p2");
  });
});

describe("filterScopedItems", () => {
  test("returns same array reference when focus is absent", () => {
    expect(filterScopedItems(tasks, null)).toBe(tasks);
    expect(filterScopedItems(tasks, "")).toBe(tasks);
    expect(filterScopedItems(tasks, "   ")).toBe(tasks);
  });

  test("filters by normalized focus preserving order", () => {
    const filtered = filterScopedItems(tasks, " p1 ");
    expect(filtered.map((item) => item.id)).toEqual(["t1", "t3"]);
  });

  test("returns empty for unknown focus", () => {
    expect(filterScopedItems(tasks, "missing")).toEqual([]);
  });

  test("does not include null project items in a focused view", () => {
    expect(filterScopedItems(tasks, "p1").some((item) => item.projectId === null)).toBe(false);
  });
});

describe("filterTasksByProject", () => {
  test("returns all tasks for All Projects", () => {
    const all = filterTasksByProject(tasks, null);
    expect(all).toBe(tasks);
    expect(all).toHaveLength(4);
  });

  test("filters tasks by project preserving order", () => {
    expect(filterTasksByProject(tasks, "p1").map((item) => item.id)).toEqual(["t1", "t3"]);
    expect(filterTasksByProject(tasks, "p2").map((item) => item.id)).toEqual(["t2"]);
  });

  test("yields empty for unknown project", () => {
    expect(filterTasksByProject(tasks, "unknown")).toEqual([]);
  });
});

describe("filterActivityByProject", () => {
  test("returns all activity for All Projects", () => {
    expect(filterActivityByProject(activity, null)).toBe(activity);
    expect(filterActivityByProject(activity, "  ")).toBe(activity);
  });

  test("filters activity by project preserving order", () => {
    expect(filterActivityByProject(activity, "p1").map((item) => item.id)).toEqual(["a1", "a3"]);
    expect(filterActivityByProject(activity, "p2").map((item) => item.id)).toEqual(["a2"]);
  });

  test("yields empty for unknown project", () => {
    expect(filterActivityByProject(activity, "unknown")).toEqual([]);
  });
});

describe("selectVisibleCards", () => {
  test("always returns all cards regardless of focus", () => {
    expect(selectVisibleCards(cards, null)).toBe(cards);
    expect(selectVisibleCards(cards, "p1")).toBe(cards);
    expect(selectVisibleCards(cards, "p2")).toBe(cards);
    expect(selectVisibleCards(cards, "unknown")).toBe(cards);
  });
});

describe("shouldShowCardProjectChip", () => {
  test("true only for non-empty trimmed projectId", () => {
    expect(shouldShowCardProjectChip({ projectId: "p1" })).toBe(true);
    expect(shouldShowCardProjectChip({ projectId: "  p1  " })).toBe(true);
    expect(shouldShowCardProjectChip({ projectId: null })).toBe(false);
    expect(shouldShowCardProjectChip({ projectId: "" })).toBe(false);
    expect(shouldShowCardProjectChip({ projectId: "   " })).toBe(false);
  });
});

describe("resolveProjectName", () => {
  test("resolves known project names", () => {
    expect(resolveProjectName(projects, "p1")).toBe("Alpha");
    expect(resolveProjectName(projects, "p2")).toBe("Beta");
  });

  test("returns null for unknown, null, or empty ids", () => {
    expect(resolveProjectName(projects, "p3")).toBeNull();
    expect(resolveProjectName(projects, null)).toBeNull();
    expect(resolveProjectName(projects, "")).toBeNull();
  });
});

describe("getCardProjectChipLabel", () => {
  test("returns null when card has no usable project id", () => {
    expect(getCardProjectChipLabel({ id: "c", title: "Card", projectId: null }, projects)).toBeNull();
    expect(getCardProjectChipLabel({ id: "c", title: "Card", projectId: "" }, projects)).toBeNull();
    expect(getCardProjectChipLabel({ id: "c", title: "Card", projectId: "   " }, projects)).toBeNull();
  });

  test("returns project name when chip is shown", () => {
    expect(getCardProjectChipLabel({ id: "c", title: "Card", projectId: "p1" }, projects)).toBe("Alpha");
  });

  test("falls back to raw project id when project is unknown", () => {
    expect(getCardProjectChipLabel({ id: "c", title: "Card", projectId: "p9" }, projects)).toBe("p9");
  });
});

describe("resolveComposerScope", () => {
  test("returns unscoped for null, empty, and whitespace focus", () => {
    expect(resolveComposerScope(projects, null)).toEqual({ projectId: null, projectName: null });
    expect(resolveComposerScope(projects, "")).toEqual({ projectId: null, projectName: null });
    expect(resolveComposerScope(projects, "   ")).toEqual({ projectId: null, projectName: null });
  });

  test("resolves known project with trimmed focus", () => {
    expect(resolveComposerScope(projects, " p1 ")).toEqual({ projectId: "p1", projectName: "Alpha" });
  });

  test("keeps focus with null name for unknown project", () => {
    expect(resolveComposerScope(projects, "p9")).toEqual({ projectId: "p9", projectName: null });
  });
});
