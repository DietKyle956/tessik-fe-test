import { describe, expect, test } from "bun:test";

import { formatMessage, getMessage } from "../generated/messages";
import { SETTINGS_SECTIONS } from "../cards/cardWire";
import {
  buildPaletteCommands,
  clampPaletteIndex,
  filterPaletteCommands,
  formatPaletteShortcutHint,
  getModLabel,
  getPaletteCommandLabel,
  getPaletteShortcutHint,
  movePaletteIndex,
  PALETTE_COMMANDS,
} from "./paletteCommands";
import type { PaletteCommandSource } from "./paletteCommands";

const BASE_IDS = [
  "destination:cards",
  "destination:tasks",
  "destination:activity",
  "destination:settings",
  "conversation",
] as const;

const SOURCE: PaletteCommandSource = {
  projects: [
    { id: "p1", key: "PRJ-7", name: "Alpha Project" },
    { id: "p2", key: null, name: "Beta Project" },
  ],
  tasks: [{ id: "t1", key: "ZZZ-1", title: "Ship gates" }],
  cards: [{ id: "c1", title: "Fix login flow" }],
};

describe("PALETTE_COMMANDS", () => {
  test("lists base commands in order with ids and kinds", () => {
    expect(PALETTE_COMMANDS.map((command) => command.id)).toEqual([...BASE_IDS]);
    expect(PALETTE_COMMANDS.map((command) => command.kind)).toEqual([
      "destination",
      "destination",
      "destination",
      "destination",
      "conversation",
    ]);
  });

  test("uses catalog label ids and resolved labels", () => {
    expect(PALETTE_COMMANDS.map((command) => command.labelId)).toEqual([
      "shell.destination.cards",
      "shell.destination.tasks",
      "shell.destination.activity",
      "shell.destination.settings",
      "shell.destination.conversation",
    ]);
    expect(PALETTE_COMMANDS.map((command) => command.label)).toEqual([
      getMessage("shell.destination.cards"),
      getMessage("shell.destination.tasks"),
      getMessage("shell.destination.activity"),
      getMessage("shell.destination.settings"),
      getMessage("shell.destination.conversation"),
    ]);
    expect(PALETTE_COMMANDS.map((command) => command.searchText)).toEqual([
      getMessage("shell.destination.cards").toLowerCase(),
      getMessage("shell.destination.tasks").toLowerCase(),
      getMessage("shell.destination.activity").toLowerCase(),
      getMessage("shell.destination.settings").toLowerCase(),
      getMessage("shell.destination.conversation").toLowerCase(),
    ]);
  });

  test("getPaletteCommandLabel returns the resolved label", () => {
    for (const command of PALETTE_COMMANDS) {
      expect(getPaletteCommandLabel(command)).toBe(command.label);
    }
  });

  test("routes the Settings destination command to the settings destination", () => {
    const command = PALETTE_COMMANDS.find(
      (candidate) => candidate.id === "destination:settings",
    );
    expect(command).toMatchObject({
      kind: "destination",
      destination: "settings",
    });
  });
});

describe("buildPaletteCommands", () => {
  test("includes base commands and settings sections with no source or empty arrays", () => {
    const expectedIds = [
      ...BASE_IDS,
      ...SETTINGS_SECTIONS.map((section) => `settings-section:${section}`),
    ];
    expect(
      buildPaletteCommands().map((command) => String(command.id)),
    ).toEqual(expectedIds);
    expect(
      buildPaletteCommands({}).map((command) => String(command.id)),
    ).toEqual(expectedIds);
    expect(
      buildPaletteCommands({ projects: [], tasks: [], cards: [] }).map(
        (command) => String(command.id),
      ),
    ).toEqual(expectedIds);
  });

  test("creates a matching settings-section command for every Settings section", () => {
    const commands = buildPaletteCommands(SOURCE);
    for (const section of SETTINGS_SECTIONS) {
      const command = commands.find(
        (candidate) => candidate.id === `settings-section:${section}`,
      );
      expect(command).toMatchObject({
        kind: "settings-section",
        id: `settings-section:${section}`,
        section,
      });
    }
  });

  test("orders base, projects, tasks, cards, then settings sections", () => {
    const commands = buildPaletteCommands(SOURCE);
    expect(commands.map((command) => String(command.id))).toEqual([
      ...BASE_IDS,
      "project:p1",
      "project:p2",
      "task:t1",
      "card:c1",
      ...SETTINGS_SECTIONS.map((section) => `settings-section:${section}`),
    ]);
    expect(commands.map((command) => String(command.kind))).toEqual([
      "destination",
      "destination",
      "destination",
      "destination",
      "conversation",
      "project",
      "project",
      "task",
      "card",
      ...SETTINGS_SECTIONS.map(() => "settings-section"),
    ]);
  });

  test("produces dynamic commands only when their source has data", () => {
    const projectsOnly = buildPaletteCommands({
      projects: SOURCE.projects,
    });
    expect(
      projectsOnly
        .filter((command) => command.kind === "project")
        .map((command) => command.id),
    ).toEqual(["project:p1", "project:p2"]);
    expect(projectsOnly.some((command) => command.kind === "task")).toBe(false);
    expect(projectsOnly.some((command) => command.kind === "card")).toBe(false);

    const cardsOnly = buildPaletteCommands({ cards: SOURCE.cards });
    expect(cardsOnly.some((command) => command.kind === "project")).toBe(false);
    expect(cardsOnly.some((command) => command.kind === "task")).toBe(false);
    expect(
      cardsOnly
        .filter((command) => command.kind === "card")
        .map((command) => command.id),
    ).toEqual(["card:c1"]);

    const tasksOnly = buildPaletteCommands({ tasks: SOURCE.tasks });
    expect(
      tasksOnly
        .filter((command) => command.kind === "task")
        .map((command) => command.id),
    ).toEqual(["task:t1"]);
  });

  test("uses stable kind-discriminated ids", () => {
    const commands = buildPaletteCommands(SOURCE);
    const project = commands.find((command) => command.kind === "project");
    expect(project).toMatchObject({
      id: "project:p1",
      kind: "project",
      projectId: "p1",
    });
    const task = commands.find((command) => command.kind === "task");
    expect(task).toMatchObject({
      id: "task:t1",
      kind: "task",
      taskId: "t1",
    });
    const card = commands.find((command) => command.kind === "card");
    expect(card).toMatchObject({
      id: "card:c1",
      kind: "card",
      cardId: "c1",
    });
    const section = commands.find(
      (command) => command.id === "settings-section:modelRoles",
    );
    expect(section).toMatchObject({
      id: "settings-section:modelRoles",
      kind: "settings-section",
      section: "modelRoles",
    });
  });

  test("resolves catalog labels for dynamic commands", () => {
    const commands = buildPaletteCommands(SOURCE);
    const project = commands.find((command) => command.id === "project:p1");
    expect(project?.labelId).toBe("shell.palette.project");
    expect(project?.label).toBe(
      formatMessage("shell.palette.project", { project: "Alpha Project" }),
    );

    const task = commands.find((command) => command.id === "task:t1");
    expect(task?.labelId).toBe("shell.palette.task");
    expect(task?.label).toBe(
      formatMessage("shell.palette.task", {
        key: "ZZZ-1",
        title: "Ship gates",
      }),
    );

    const card = commands.find((command) => command.id === "card:c1");
    expect(card?.labelId).toBe("shell.palette.card");
    expect(card?.label).toBe(
      formatMessage("shell.palette.card", { title: "Fix login flow" }),
    );

    const section = commands.find(
      (command) => command.id === "settings-section:modelRoles",
    );
    expect(section?.labelId).toBe("shell.palette.settingsSection");
    expect(section?.label).toBe(
      formatMessage("shell.palette.settingsSection", {
        section: getMessage("settings.section.modelRoles"),
      }),
    );
  });

  test("skips malformed entries with empty id, name, key, or title", () => {
    const commands = buildPaletteCommands({
      projects: [
        { id: "", name: "No id" },
        { id: "p-empty", name: "   " },
        { id: "p-ok", name: "Valid Project" },
      ],
      tasks: [
        { id: "", key: "K-1", title: "No id" },
        { id: "t-empty-key", key: "", title: "No key" },
        { id: "t-empty-title", key: "K-2", title: "  " },
        { id: "t-ok", key: "K-3", title: "Valid task" },
      ],
      cards: [
        { id: "c-empty-id", title: "" },
        { id: "", title: "No id" },
        { id: "c-ok", title: "Valid card" },
      ],
    });
    expect(
      commands
        .filter((command) => command.kind === "project")
        .map((command) => command.id),
    ).toEqual(["project:p-ok"]);
    expect(
      commands
        .filter((command) => command.kind === "task")
        .map((command) => command.id),
    ).toEqual(["task:t-ok"]);
    expect(
      commands
        .filter((command) => command.kind === "card")
        .map((command) => command.id),
    ).toEqual(["card:c-ok"]);
  });
});

describe("filterPaletteCommands", () => {
  test("returns commands unchanged for an empty or blank query", () => {
    expect(filterPaletteCommands("")).toBe(PALETTE_COMMANDS);
    expect(filterPaletteCommands("   ")).toBe(PALETTE_COMMANDS);
    const commands = buildPaletteCommands(SOURCE);
    expect(filterPaletteCommands("", commands)).toBe(commands);
    expect(filterPaletteCommands("  \t ", commands)).toBe(commands);
  });

  test("matches case-insensitively after trimming and preserves order", () => {
    expect(
      filterPaletteCommands("  cArDs  ").map((command) => command.id),
    ).toEqual(["destination:cards"]);
    expect(
      filterPaletteCommands("  a ").map((command) => command.id),
    ).toEqual([
      "destination:cards",
      "destination:tasks",
      "destination:activity",
      "conversation",
    ]);
  });

  test("matches dynamic labels, names, keys, and titles case-insensitively", () => {
    const commands = buildPaletteCommands(SOURCE);
    expect(filterPaletteCommands("zzz-1", commands).map((c) => c.id)).toEqual([
      "task:t1",
    ]);
    expect(
      filterPaletteCommands("SHIP GATES", commands).map((c) => c.id),
    ).toEqual(["task:t1"]);
    expect(filterPaletteCommands("prj-7", commands).map((c) => c.id)).toEqual([
      "project:p1",
    ]);
    expect(filterPaletteCommands("alpha", commands).map((c) => c.id)).toEqual([
      "project:p1",
    ]);
    expect(
      filterPaletteCommands("fix login", commands).map((c) => c.id),
    ).toEqual(["card:c1"]);
    expect(
      filterPaletteCommands("model roles", commands).map((c) => c.id),
    ).toEqual(["settings-section:modelRoles"]);
  });

  test("matches project key and name independently", () => {
    const commands = buildPaletteCommands(SOURCE);
    const byKey = filterPaletteCommands("prj-7", commands);
    expect(byKey.map((command) => command.id)).toEqual(["project:p1"]);
    const byName = filterPaletteCommands("beta project", commands);
    expect(byName.map((command) => command.id)).toEqual(["project:p2"]);
  });

  test("matches task key and title independently", () => {
    const commands = buildPaletteCommands(SOURCE);
    expect(
      filterPaletteCommands("zzz-1", commands).map((command) => command.id),
    ).toEqual(["task:t1"]);
    expect(
      filterPaletteCommands("ship gates", commands).map((command) => command.id),
    ).toEqual(["task:t1"]);
  });

  test("matches card title and settings section labels", () => {
    const commands = buildPaletteCommands(SOURCE);
    expect(
      filterPaletteCommands("login flow", commands).map((c) => c.id),
    ).toEqual(["card:c1"]);
    expect(
      filterPaletteCommands("providers", commands).map((c) => c.id),
    ).toEqual(["settings-section:providers"]);
    expect(
      filterPaletteCommands("Settings: General", commands).map((c) => c.id),
    ).toEqual(["settings-section:general"]);
  });

  test("returns an empty list when nothing matches", () => {
    expect(filterPaletteCommands("settings", [PALETTE_COMMANDS[0]])).toEqual([]);
    expect(filterPaletteCommands("zzzz")).toEqual([]);
    expect(filterPaletteCommands("zzzz", buildPaletteCommands(SOURCE))).toEqual(
      [],
    );
  });
});

describe("clampPaletteIndex", () => {
  test("returns zero for empty collections", () => {
    expect(clampPaletteIndex(3, 0)).toBe(0);
    expect(clampPaletteIndex(-2, 0)).toBe(0);
  });

  test("clamps into range", () => {
    expect(clampPaletteIndex(-1, 5)).toBe(0);
    expect(clampPaletteIndex(2, 5)).toBe(2);
    expect(clampPaletteIndex(9, 5)).toBe(4);
  });
});

describe("movePaletteIndex", () => {
  test("returns zero for empty collections", () => {
    expect(movePaletteIndex(0, 1, 0)).toBe(0);
    expect(movePaletteIndex(2, -1, 0)).toBe(0);
  });

  test("wraps forward and backward", () => {
    expect(movePaletteIndex(4, 1, 5)).toBe(0);
    expect(movePaletteIndex(0, -1, 5)).toBe(4);
    expect(movePaletteIndex(2, 7, 5)).toBe(4);
    expect(movePaletteIndex(1, -7, 5)).toBe(4);
  });
});

describe("shortcut hints", () => {
  test("uses the platform modifier label", () => {
    expect(getModLabel(true)).toBe(formatMessage("shell.shortcut.modMac"));
    expect(getModLabel(false)).toBe(formatMessage("shell.shortcut.modOther"));
  });

  test("formats the palette shortcut hint", () => {
    expect(formatPaletteShortcutHint(true)).toBe(
      formatMessage("shell.shortcut.palette", { mod: getModLabel(true) }),
    );
    expect(formatPaletteShortcutHint(false)).toBe(
      formatMessage("shell.shortcut.palette", { mod: getModLabel(false) }),
    );
  });

  test("formats destination, settings, and conversation hints on Mac and non-Mac", () => {
    const destinationCommands = PALETTE_COMMANDS.filter(
      (command) =>
        command.kind === "destination" && command.destination !== "settings",
    );
    for (const isMac of [true, false]) {
      const mod = getModLabel(isMac);
      destinationCommands.forEach((command, index) => {
        expect(getPaletteShortcutHint(command, isMac)).toBe(
          formatMessage("shell.shortcut.destination", {
            mod,
            index: String(index + 1),
          }),
        );
      });
      const settings = PALETTE_COMMANDS.find(
        (command) =>
          command.kind === "destination" &&
          command.destination === "settings",
      );
      expect(settings).toBeDefined();
      if (settings !== undefined) {
        expect(getPaletteShortcutHint(settings, isMac)).toBe(
          formatMessage("shell.shortcut.settings", { mod }),
        );
      }
      const conversation = PALETTE_COMMANDS.find(
        (command) => command.kind === "conversation",
      );
      expect(conversation).toBeDefined();
      if (conversation !== undefined) {
        expect(getPaletteShortcutHint(conversation, isMac)).toBe(
          formatMessage("shell.shortcut.conversation", { mod }),
        );
      }
    }
  });

  test("returns null for dynamic command kinds", () => {
    const commands = buildPaletteCommands(SOURCE);
    const dynamic = commands.filter(
      (command) =>
        command.kind === "project" ||
        command.kind === "task" ||
        command.kind === "card" ||
        command.kind === "settings-section",
    );
    const kinds = dynamic
      .map((command) => command.kind)
      .filter((kind, index, all) => all.indexOf(kind) === index);
    expect(kinds.sort()).toEqual([
      "card",
      "project",
      "settings-section",
      "task",
    ]);
    for (const isMac of [true, false]) {
      for (const command of dynamic) {
        expect(getPaletteShortcutHint(command, isMac)).toBeNull();
      }
    }
  });
});
