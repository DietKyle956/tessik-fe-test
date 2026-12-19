import { useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";

import { getMessage } from "../generated/messages";
import {
  clampPaletteIndex,
  filterPaletteCommands,
  getPaletteShortcutHint,
  movePaletteIndex,
} from "./paletteCommands";
import type { PaletteCommandId } from "./paletteCommands";

type CommandPaletteProps = {
  isMac: boolean;
  onSelect: (id: PaletteCommandId) => void;
  onClose: () => void;
};

export default function CommandPalette({
  isMac,
  onSelect,
  onClose,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = filterPaletteCommands(query);
  const safeIndex = clampPaletteIndex(activeIndex, filtered.length);
  const activeCommand =
    safeIndex < filtered.length ? filtered[safeIndex] : undefined;

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    inputRef.current?.focus();
    return () => {
      if (
        previouslyFocused instanceof HTMLElement &&
        previouslyFocused.isConnected &&
        typeof previouslyFocused.focus === "function"
      ) {
        try {
          previouslyFocused.focus();
        } catch {
          // Ignore focus restoration failures.
        }
      }
    };
  }, []);

  function handleBackdropClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onClose();
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex(movePaletteIndex(safeIndex, 1, filtered.length));
        return;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex(movePaletteIndex(safeIndex, -1, filtered.length));
        return;
      case "Home":
        event.preventDefault();
        setActiveIndex(0);
        return;
      case "End":
        event.preventDefault();
        setActiveIndex(clampPaletteIndex(filtered.length - 1, filtered.length));
        return;
      case "Enter":
        if (activeCommand !== undefined) {
          event.preventDefault();
          onSelect(activeCommand.id);
        }
        return;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      default:
        return;
    }
  }

  return (
    <div
      className="shell-palette-backdrop"
      data-command-palette=""
      onClick={handleBackdropClick}
      onMouseDown={handleBackdropClick}
    >
      <div
        className="shell-palette"
        role="dialog"
        aria-modal={true}
        aria-label={getMessage("shell.palette.label")}
        onKeyDown={handleKeyDown}
      >
        <input
          ref={inputRef}
          className="shell-palette-input"
          type="text"
          role="combobox"
          aria-expanded={true}
          aria-controls="shell-palette-list"
          aria-autocomplete="list"
          aria-activedescendant={
            activeCommand === undefined
              ? undefined
              : `shell-palette-option-${activeCommand.id}`
          }
          aria-label={getMessage("shell.palette.label")}
          placeholder={getMessage("shell.palette.placeholder")}
          value={query}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setActiveIndex(0);
          }}
        />
        <button
          className="shell-palette-close"
          type="button"
          aria-label={getMessage("shell.palette.close")}
          onClick={onClose}
        >
          <span aria-hidden="true">{"\u00d7"}</span>
        </button>
        {filtered.length === 0 ? (
          <p className="shell-palette-empty" role="status">
            {getMessage("shell.palette.empty")}
          </p>
        ) : (
          <ul
            id="shell-palette-list"
            role="listbox"
            aria-label={getMessage("shell.palette.label")}
            className="shell-palette-list"
          >
            {filtered.map((command, index) => {
              const active = index === safeIndex;
              return (
                <li
                  key={command.id}
                  id={`shell-palette-option-${command.id}`}
                  role="option"
                  aria-selected={active}
                  data-palette-command={command.id}
                  className={
                    active
                      ? "shell-palette-option shell-palette-option-active"
                      : "shell-palette-option"
                  }
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onSelect(command.id)}
                >
                  <span className="shell-palette-option-label">
                    {getMessage(command.labelId)}
                  </span>
                  <kbd className="shell-palette-shortcut">
                    {getPaletteShortcutHint(command, isMac)}
                  </kbd>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
