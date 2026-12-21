import type { RefObject } from "react";

import { formatMessage, getMessage } from "../generated/messages";
import {
  getComposerSteeringEntries,
  isComposerSendKey,
  type ComposerTurnState,
} from "./composerState";

export interface ComposerProps {
  draft: string;
  scopeLabel: string;
  projectFocus: string | null;
  turnState: ComposerTurnState;
  onDraftChange: (value: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  onSubmit: () => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}

export default function Composer({
  draft,
  scopeLabel,
  projectFocus,
  turnState,
  onDraftChange,
  onFocus,
  onBlur,
  onSubmit,
  inputRef,
}: ComposerProps) {
  const steeringEntries = getComposerSteeringEntries(turnState);

  return (
    <>
      <form
        className="app-composer"
        data-composer=""
        aria-label={getMessage("shell.composer.region")}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div
          className="app-composer-scope"
          data-composer-scope={projectFocus ?? ""}
        >
          {scopeLabel}
        </div>
        <div className="app-composer-row">
          <textarea
            ref={inputRef}
            className="app-composer-input app-composer-textarea"
            data-composer-input=""
            rows={2}
            autoComplete="off"
            value={draft}
            aria-label={getMessage("composer.label")}
            placeholder={getMessage("composer.placeholder")}
            onChange={(event) => onDraftChange(event.currentTarget.value)}
            onFocus={onFocus}
            onBlur={onBlur}
            onKeyDown={(event) => {
              if (
                isComposerSendKey({
                  key: event.key,
                  shiftKey: event.shiftKey,
                  ctrlKey: event.ctrlKey,
                  metaKey: event.metaKey,
                  altKey: event.altKey,
                  isComposing: event.nativeEvent.isComposing,
                })
              ) {
                event.preventDefault();
                onSubmit();
              }
            }}
          />
          <button
            className="app-composer-send"
            type="submit"
            disabled={draft.trim().length === 0}
          >
            {getMessage("composer.send")}
          </button>
        </div>
      </form>
      {steeringEntries.length > 0 ? (
        <div
          className="app-composer-steering"
          role="status"
          aria-live="polite"
          aria-label={getMessage("composer.steering.region")}
          data-composer-steering-region=""
        >
          {steeringEntries.map((entry) => (
            <span
              key={entry.kind}
              className="app-composer-steering-item"
              data-composer-steering={entry.kind}
            >
              {formatMessage(entry.messageId, { count: entry.count })}
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}
