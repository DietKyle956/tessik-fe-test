import { formatMessage, getMessage } from "../generated/messages";
import type { MessageId } from "../generated/messages";
import { SHELL_DESTINATIONS } from "./shellState";
import type { ShellDestination } from "./shellState";

export type PaletteCommandId = ShellDestination | "conversation";

export type PaletteCommand = {
  id: PaletteCommandId;
  kind: "destination" | "conversation";
  labelId: MessageId;
};

export const PALETTE_COMMANDS: readonly PaletteCommand[] = [
  { id: "cards", kind: "destination", labelId: "shell.destination.cards" },
  { id: "tasks", kind: "destination", labelId: "shell.destination.tasks" },
  { id: "activity", kind: "destination", labelId: "shell.destination.activity" },
  { id: "settings", kind: "destination", labelId: "shell.destination.settings" },
  {
    id: "conversation",
    kind: "conversation",
    labelId: "shell.destination.conversation",
  },
];

export function filterPaletteCommands(
  query: string,
  commands: readonly PaletteCommand[] = PALETTE_COMMANDS,
): readonly PaletteCommand[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return commands;
  }
  return commands.filter((command) =>
    getMessage(command.labelId).toLowerCase().includes(normalized),
  );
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
): string {
  const mod = getModLabel(isMac);
  if (command.kind === "conversation") {
    return formatMessage("shell.shortcut.conversation", { mod });
  }
  if (command.id === "settings") {
    return formatMessage("shell.shortcut.settings", { mod });
  }
  const index = SHELL_DESTINATIONS.indexOf(command.id as ShellDestination) + 1;
  return formatMessage("shell.shortcut.destination", {
    mod,
    index: String(index),
  });
}
