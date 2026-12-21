import type { ComponentType } from "react";

import { formatMessage, getMessage, type MessageId } from "../generated/messages";
import type { ViewConnectionStatus } from "../view/viewStore";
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
  connectionStatus?: ViewConnectionStatus;
  openCardCount?: number;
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

const CONNECTION_STATUS_LABELS: Record<ViewConnectionStatus, MessageId> = {
  live: "shell.rail.status.live",
  reconnecting: "shell.rail.status.reconnecting",
  resyncing: "shell.rail.status.reconnecting",
  error: "shell.rail.status.offline",
  idle: "shell.rail.status.connecting",
  loading_snapshot: "shell.rail.status.connecting",
  connecting: "shell.rail.status.connecting",
};

export default function ShellRail({
  activeDestination,
  onNavigate,
  connectionStatus = "idle",
  openCardCount = 0,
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
      <footer className="shell-rail-footer" data-rail-footer="">
        <span
          className="shell-rail-connection"
          data-rail-connection={connectionStatus}
        >
          {getMessage(CONNECTION_STATUS_LABELS[connectionStatus])}
        </span>
        <span className="shell-rail-open-count" data-rail-open-count="">
          {formatMessage("shell.rail.openCards", { count: openCardCount })}
        </span>
      </footer>
    </nav>
  );
}
