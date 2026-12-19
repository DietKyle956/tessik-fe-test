import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";

import { getMessage } from "./generated/messages";
import {
  deriveParticleState,
  TYPING_AFTERGLOW_MS,
} from "./particles/inputState";
import ParticleStage from "./particles/ParticleStage";

export default function App() {
  const [draft, setDraft] = useState("");
  const [inputFocused, setInputFocused] = useState(false);
  const [recentKeystroke, setRecentKeystroke] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [turnActive, setTurnActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const typingTimerRef = useRef<number | null>(null);

  function clearTypingTimer() {
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
  }

  function markRecentKeystroke() {
    setRecentKeystroke(true);
    clearTypingTimer();
    typingTimerRef.current = window.setTimeout(() => {
      typingTimerRef.current = null;
      setRecentKeystroke(false);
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
    markRecentKeystroke();
  }

  function handleInputFocus() {
    setInputFocused(true);
  }

  function handleInputBlur() {
    setInputFocused(false);
    setRecentKeystroke(false);
    clearTypingTimer();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.trim().length === 0) {
      return;
    }
    setTurnActive(true);
    setDraft("");
    setRecentKeystroke(false);
    clearTypingTimer();
    setInputFocused(false);
    inputRef.current?.blur();
  }

  const stageState = deriveParticleState({
    inputFocused,
    draft,
    hasRecentKeystroke: recentKeystroke,
    voiceListening,
    turnActive,
  });

  return (
    <div className="app">
      <ParticleStage state={stageState} />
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
        <div className="app-prototype-controls">
          <label className="app-prototype-option">
            <input
              className="app-prototype-checkbox"
              data-voice-listening=""
              type="checkbox"
              checked={voiceListening}
              onChange={(event) =>
                setVoiceListening(event.currentTarget.checked)
              }
            />
            <span>{getMessage("prototype.voiceListening")}</span>
          </label>
          <label className="app-prototype-option">
            <input
              className="app-prototype-checkbox"
              data-turn-active=""
              type="checkbox"
              checked={turnActive}
              onChange={(event) => setTurnActive(event.currentTarget.checked)}
            />
            <span>{getMessage("prototype.mindThinking")}</span>
          </label>
        </div>
      </div>
    </div>
  );
}
