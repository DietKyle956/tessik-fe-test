import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";

import { getMessage } from "./generated/messages";
import { TYPING_AFTERGLOW_MS } from "./particles/inputState";
import ParticleStage from "./particles/ParticleStage";
import { createParticleStateController } from "./particles/stateController";
import PrototypeDriver from "./PrototypeDriver";

export default function App() {
  const [controller] = useState(() => createParticleStateController());
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const typingTimerRef = useRef<number | null>(null);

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

  return (
    <div className="app">
      <ParticleStage state={snapshot.state} />
      <div className="app-controls">
        <form
          className="app-composer"
          data-composer=""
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
      </div>
    </div>
  );
}
