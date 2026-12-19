import type { ComponentType } from "react";

import { getMessage, type MessageId } from "../generated/messages";
import { SHELL_DESTINATIONS, type ShellDestination } from "./shellState";
import {
  ActivityIcon,
  CardsIcon,
  SettingsIcon,
  TasksIcon,
} from "./Icons";

interface ShellRailProps {
  activeDestination: ShellDestination | null;
  onNavigate: (destination: ShellDestination) => void;
}

const DESTINATION_LABELS: Record<ShellDestination, MessageId> = {
  cards: "shell.destination.cards",
  tasks: "shell.destination.tasks",
  activity: "shell.destination.activity",
  settings: "shell.destination.settings",
};

const DESTINATION_ICONS: Record<ShellDestination, ComponentType<{ className?: string }>> = {
  cards: CardsIcon,
  tasks: TasksIcon,
  activity: ActivityIcon,
  settings: SettingsIcon,
};

export default function ShellRail({
  activeDestination,
  onNavigate,
}: ShellRailProps) {
  return (
    <nav className="shell-rail" aria-label={getMessage("shell.rail.label")}>
      {SHELL_DESTINATIONS.map((destination) => {
        const Icon = DESTINATION_ICONS[destination];
        return (
          <button
            key={destination}
            type="button"
            className="shell-rail-item"
            data-shell-destination={destination}
            aria-current={activeDestination === destination ? "page" : undefined}
            onClick={() => onNavigate(destination)}
          >
            <Icon className="shell-rail-icon" />
            <span className="shell-rail-label">
              {getMessage(DESTINATION_LABELS[destination])}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
