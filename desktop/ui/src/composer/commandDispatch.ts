import type { SendMessageCommand } from "./composerState";

export const COMMAND_EVENT_NAME = "tessik:command";

export function dispatchSendMessageCommand(command: SendMessageCommand): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(COMMAND_EVENT_NAME, { detail: command }),
    );
  }
}
