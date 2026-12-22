import { SETTINGS_SECTIONS } from "../cards/cardWire";
import type { SettingsSection } from "../cards/cardWire";
import { formatMessage, getMessage } from "../generated/messages";
import type { MessageId } from "../generated/messages";
import { SHELL_DESTINATIONS } from "./shellState";
import type { ShellDestination } from "./shellState";

export type PaletteCommandKind =
  | "destination"
  | "conversation"
  | "project"
  | "task"
  | "card"
  | "settings-section";

export type PaletteCommandId =
  | `destination:${ShellDestination}`
  | "conversation"
  | `project:${string}`
  | `task:${string}`
  | `card:${string}`
  | `settings-section:${SettingsSection}`;

interface PaletteCommandBase {
  id: PaletteCommandId;
  label: string;
  labelId: MessageId;
  searchText: string;
}

export type PaletteCommand =
  | (PaletteCommandBase & {
      kind: "destination";
      id: `destination:${ShellDestination}`;
      destination: ShellDestination;
    })
  | (PaletteCommandBase & { kind: "conversation"; id: "conversation" })
  | (PaletteCommandBase & {
      kind: "project";
      id: `project:${string}`;
      projectId: string;
    })
  | (PaletteCommandBase & {
      kind: "task";
      id: `task:${string}`;
      taskId: string;
    })
  | (PaletteCommandBase & {
      kind: "card";
      id: `card:${string}`;
      cardId: string;
    })
  | (PaletteCommandBase & {
      kind: "settings-section";
      id: `settings-section:${SettingsSection}`;
      section: SettingsSection;
    });

export interface PaletteProjectSource {
  id: string;
  key?: string | null;
  name: string;
}

export interface PaletteTaskSource {
  id: string;
  key: string;
  title: string;
}

export interface PaletteCardSource {
  id: string;
  title: string;
}

export interface PaletteCommandSource {
  projects?: readonly PaletteProjectSource[];
  tasks?: readonly PaletteTaskSource[];
  cards?: readonly PaletteCardSource[];
}

const SETTINGS_SECTION_LABEL_IDS: Record<SettingsSection, MessageId> = {
  general: "settings.section.general",
  modelRoles: "settings.section.modelRoles",
  providers: "settings.section.providers",
  projects: "settings.section.projects",
  devices: "settings.section.devices",
  data: "settings.section.data",
};

const DESTINATION_LABEL_IDS: Record<ShellDestination, MessageId> = {
  cards: "shell.destination.cards",
  tasks: "shell.destination.tasks",
  activity: "shell.destination.activity",
  settings: "shell.destination.settings",
};

function makeDestinationCommand(
  destination: ShellDestination,
): Extract<PaletteCommand, { kind: "destination" }> {
  const labelId = DESTINATION_LABEL_IDS[destination];
  const label = getMessage(labelId);
  return {
    id: `destination:${destination}`,
    kind: "destination",
    destination,
    label,
    labelId,
    searchText: label.toLowerCase(),
  };
}

function makeConversationCommand(): Extract<
  PaletteCommand,
  { kind: "conversation" }
> {
  const labelId: MessageId = "shell.destination.conversation";
  const label = getMessage(labelId);
  return {
    id: "conversation",
    kind: "conversation",
    label,
    labelId,
    searchText: label.toLowerCase(),
  };
}

export const PALETTE_COMMANDS: readonly PaletteCommand[] = [
  makeDestinationCommand("cards"),
  makeDestinationCommand("tasks"),
  makeDestinationCommand("activity"),
  makeDestinationCommand("settings"),
  makeConversationCommand(),
];

function combineSearchText(parts: readonly string[]): string {
  return parts
    .filter((part) => part.length > 0)
    .join(" ")
    .toLowerCase();
}

function buildProjectCommands(
  projects: readonly PaletteProjectSource[] | undefined,
): Extract<PaletteCommand, { kind: "project" }>[] {
  const result: Extract<PaletteCommand, { kind: "project" }>[] = [];
  for (const project of projects ?? []) {
    const id = project.id.trim();
    const name = project.name.trim();
    if (id.length === 0 || name.length === 0) {
      continue;
    }
    const key = project.key?.trim() ?? "";
    const label = formatMessage("shell.palette.project", { project: name });
    result.push({
      id: `project:${id}`,
      kind: "project",
      projectId: id,
      label,
      labelId: "shell.palette.project",
      searchText: combineSearchText([label, key, name]),
    });
  }
  return result;
}

function buildTaskCommands(
  tasks: readonly PaletteTaskSource[] | undefined,
): Extract<PaletteCommand, { kind: "task" }>[] {
  const result: Extract<PaletteCommand, { kind: "task" }>[] = [];
  for (const task of tasks ?? []) {
    const id = task.id.trim();
    const key = task.key.trim();
    const title = task.title.trim();
    if (id.length === 0 || key.length === 0 || title.length === 0) {
      continue;
    }
    const label = formatMessage("shell.palette.task", { key, title });
    result.push({
      id: `task:${id}`,
      kind: "task",
      taskId: id,
      label,
      labelId: "shell.palette.task",
      searchText: combineSearchText([label, key, title]),
    });
  }
  return result;
}

function buildCardCommands(
  cards: readonly PaletteCardSource[] | undefined,
): Extract<PaletteCommand, { kind: "card" }>[] {
  const result: Extract<PaletteCommand, { kind: "card" }>[] = [];
  for (const card of cards ?? []) {
    const id = card.id.trim();
    const title = card.title.trim();
    if (id.length === 0 || title.length === 0) {
      continue;
    }
    const label = formatMessage("shell.palette.card", { title });
    result.push({
      id: `card:${id}`,
      kind: "card",
      cardId: id,
      label,
      labelId: "shell.palette.card",
      searchText: combineSearchText([label, title]),
    });
  }
  return result;
}

function buildSettingsSectionCommands(): Extract<
  PaletteCommand,
  { kind: "settings-section" }
>[] {
  return SETTINGS_SECTIONS.map((section) => {
    const labelId = SETTINGS_SECTION_LABEL_IDS[section];
    const sectionLabel = getMessage(labelId);
    const label = formatMessage("shell.palette.settingsSection", {
      section: sectionLabel,
    });
    return {
      id: `settings-section:${section}`,
      kind: "settings-section",
      section,
      label,
      labelId: "shell.palette.settingsSection",
      searchText: combineSearchText([label, sectionLabel]),
    };
  });
}

export function buildPaletteCommands(
  source?: PaletteCommandSource,
): readonly PaletteCommand[] {
  const projects = buildProjectCommands(source?.projects);
  const tasks = buildTaskCommands(source?.tasks);
  const cards = buildCardCommands(source?.cards);
  return [
    ...PALETTE_COMMANDS,
    ...projects,
    ...tasks,
    ...cards,
    ...buildSettingsSectionCommands(),
  ];
}

export function filterPaletteCommands(
  query: string,
  commands: readonly PaletteCommand[] = PALETTE_COMMANDS,
): readonly PaletteCommand[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return commands;
  }
  return commands.filter((command) =>
    command.searchText.includes(normalized),
  );
}

export function getPaletteCommandLabel(command: PaletteCommand): string {
  return command.label;
}

export function clampPaletteIndex(index: number, count: number): number {
  if (count <= 0) {
    return 0;
  }
  return Math.min(Math.max(index, 0), count - 1);
}

export function movePaletteIndex(
  current: number,
  delta: number,
  count: number,
): number {
  if (count <= 0) {
    return 0;
  }
  return (((current + delta) % count) + count) % count;
}

export function getModLabel(isMac: boolean): string {
  return formatMessage(isMac ? "shell.shortcut.modMac" : "shell.shortcut.modOther");
}

export function formatPaletteShortcutHint(isMac: boolean): string {
  return formatMessage("shell.shortcut.palette", { mod: getModLabel(isMac) });
}

export function getPaletteShortcutHint(
  command: PaletteCommand,
  isMac: boolean,
): string | null {
  const mod = getModLabel(isMac);
  if (command.kind === "conversation") {
    return formatMessage("shell.shortcut.conversation", { mod });
  }
  if (command.kind === "destination") {
    if (command.destination === "settings") {
      return formatMessage("shell.shortcut.settings", { mod });
    }
    const index = SHELL_DESTINATIONS.indexOf(command.destination) + 1;
    return formatMessage("shell.shortcut.destination", {
      mod,
      index: String(index),
    });
  }
  return null;
}
