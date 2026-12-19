import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";

import { formatMessage, getMessage } from "./generated/messages";
import { TYPING_AFTERGLOW_MS } from "./particles/inputState";
import { createParticleStateController } from "./particles/stateController";
import PrototypeDriver from "./PrototypeDriver";
import CommandPalette from "./shell/CommandPalette";
import ShellHeader from "./shell/ShellHeader";
import ShellRail from "./shell/ShellRail";
import ShellStage from "./shell/ShellStage";
import type { PaletteCommandId } from "./shell/paletteCommands";
import {
  resolveComposerScope,
  type ProjectOption,
  type ShellActivityItem,
  type ShellCardItem,
  type ShellTaskItem,
} from "./shell/shellData";
import {
  createShellState,
  detectMacPlatform,
  getRailActiveDestination,
  isComposerVisible,
  readShellPreferences,
  reduceShellState,
  resolveShellShortcut,
  writeShellPreferences,
  type ShellState,
} from "./shell/shellState";

const EMPTY_PROJECTS: readonly ProjectOption[] = [];
const EMPTY_CARDS: readonly ShellCardItem[] = [];
const EMPTY_TASKS: readonly ShellTaskItem[] = [];
const EMPTY_ACTIVITY: readonly ShellActivityItem[] = [];

function safeStorage(): Storage | null {
  try {
    if (typeof window === "undefined") {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function createInitialShellState(): ShellState {
  const preferences = readShellPreferences(safeStorage());
  return createShellState({
    view: preferences.destination,
    projectFocus: preferences.projectFocus,
  });
}

export default function App() {
  const [controller] = useState(() => createParticleStateController());
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const [shellState, dispatchShell] = useReducer(
    reduceShellState,
    undefined,
    createInitialShellState,
  );
  const [isMac] = useState(() => detectMacPlatform());
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const typingTimerRef = useRef<number | null>(null);
  const stateRef = useRef(shellState);
  stateRef.current = shellState;

  function clearTypingTimer() {
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
  }

  function scheduleKeystrokeExpiry() {
    clearTypingTimer();
    typingTimerRef.current = window.setTimeout(() => {
      typingTimerRef.current = null;
      controller.updateSignals({ hasRecentKeystroke: false });
    }, TYPING_AFTERGLOW_MS);
  }

  useEffect(() => {
    return () => {
      if (typingTimerRef.current !== null) {
        window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    writeShellPreferences(safeStorage(), {
      destination:
        shellState.view === "conversation"
          ? shellState.returnDestination
          : shellState.view,
      projectFocus: shellState.projectFocus,
    });
  }, [shellState.view, shellState.returnDestination, shellState.projectFocus]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const shortcut = resolveShellShortcut({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        isMac,
      });
      if (shortcut === null) {
        return;
      }
      switch (shortcut.type) {
        case "navigate":
          event.preventDefault();
          dispatchShell({
            type: "navigate",
            destination: shortcut.destination,
          });
          break;
        case "openConversation":
          event.preventDefault();
          dispatchShell({ type: "openConversation" });
          break;
        case "togglePalette":
          event.preventDefault();
          dispatchShell({ type: "togglePalette" });
          break;
        case "escape":
          if (
            stateRef.current.paletteOpen ||
            stateRef.current.view === "conversation"
          ) {
            event.preventDefault();
            dispatchShell({ type: "escape" });
          }
          break;
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isMac]);

  const composerVisible = isComposerVisible(shellState.view);
  useEffect(() => {
    if (composerVisible) {
      return;
    }
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    controller.updateSignals({
      inputFocused: false,
      hasRecentKeystroke: false,
    });
  }, [composerVisible, controller]);

  function handleDraftChange(value: string) {
    setDraft(value);
    controller.updateSignals({ draft: value, hasRecentKeystroke: true });
    scheduleKeystrokeExpiry();
  }

  function handleInputFocus() {
    controller.updateSignals({ inputFocused: true });
  }

  function handleInputBlur() {
    clearTypingTimer();
    controller.updateSignals({
      inputFocused: false,
      hasRecentKeystroke: false,
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.trim().length === 0) {
      return;
    }
    clearTypingTimer();
    controller.updateSignals({
      turnActive: true,
      draft: "",
      hasRecentKeystroke: false,
      inputFocused: false,
    });
    setDraft("");
    inputRef.current?.blur();
  }

  function handlePaletteSelect(id: PaletteCommandId) {
    if (id === "conversation") {
      dispatchShell({ type: "openConversation" });
      return;
    }
    dispatchShell({ type: "navigate", destination: id });
  }

  const composerScope = resolveComposerScope(
    EMPTY_PROJECTS,
    shellState.projectFocus,
  );
  const scopeLabel =
    composerScope.projectId === null
      ? getMessage("shell.composer.scopeAll")
      : formatMessage("shell.composer.scope", {
          project: composerScope.projectName ?? composerScope.projectId,
        });

  const composerNode = (
    <>
      <span
        className="app-composer-scope"
        data-composer-scope={shellState.projectFocus ?? ""}
      >
        {scopeLabel}
      </span>
      <form
        className="app-composer"
        data-composer=""
        aria-label={getMessage("shell.composer.region")}
        onSubmit={handleSubmit}
      >
        <input
          ref={inputRef}
          className="app-composer-input"
          data-composer-input=""
          type="text"
          autoComplete="off"
          value={draft}
          aria-label={getMessage("composer.label")}
          placeholder={getMessage("composer.placeholder")}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
          onChange={(event) => handleDraftChange(event.currentTarget.value)}
        />
        <button className="app-composer-send" type="submit">
          {getMessage("composer.send")}
        </button>
      </form>
      {import.meta.env.DEV ? (
        <PrototypeDriver
          prototypeState={snapshot.prototypeState}
          signals={snapshot.signals}
          onPrototypeStateChange={(state) =>
            controller.setPrototypeState(state)
          }
          onSignalsChange={(patch) => controller.updateSignals(patch)}
        />
      ) : null}
    </>
  );

  return (
    <div className="app">
      <ShellHeader
        projects={EMPTY_PROJECTS}
        projectFocus={shellState.projectFocus}
        conversationActive={shellState.view === "conversation"}
        onProjectFocusChange={(focus) =>
          dispatchShell({ type: "setProjectFocus", projectId: focus })
        }
        onOpenConversation={() =>
          dispatchShell({ type: "openConversation" })
        }
      />
      <ShellRail
        activeDestination={getRailActiveDestination(shellState)}
        onNavigate={(destination) =>
          dispatchShell({ type: "navigate", destination })
        }
      />
      <ShellStage
        view={shellState.view}
        projectFocus={shellState.projectFocus}
        projects={EMPTY_PROJECTS}
        cards={EMPTY_CARDS}
        tasks={EMPTY_TASKS}
        activity={EMPTY_ACTIVITY}
        particleState={snapshot.state}
        composer={composerNode}
      />
      {shellState.paletteOpen ? (
        <CommandPalette
          isMac={isMac}
          onSelect={handlePaletteSelect}
          onClose={() => dispatchShell({ type: "closePalette" })}
        />
      ) : null}
    </div>
  );
}
