import { getMessage } from "./generated/messages";
import type { MessageId } from "./generated/messages";
import type { ParticleStateSignals } from "./particles/stateController";
import type { ParticleState } from "./particles/types";

interface PrototypeStateOption {
  readonly value: "auto" | ParticleState;
  readonly state: ParticleState | null;
  readonly messageId: MessageId;
}

const PROTOTYPE_STATE_OPTIONS: readonly PrototypeStateOption[] = [
  { value: "auto", state: null, messageId: "prototype.auto" },
  { value: "idle", state: "idle", messageId: "prototype.state.idle" },
  {
    value: "listening",
    state: "listening",
    messageId: "prototype.state.listening",
  },
  {
    value: "thinking",
    state: "thinking",
    messageId: "prototype.state.thinking",
  },
];

interface PrototypeDriverProps {
  readonly prototypeState: ParticleState | null;
  readonly signals: ParticleStateSignals;
  readonly onPrototypeStateChange: (state: ParticleState | null) => void;
  readonly onSignalsChange: (patch: Partial<ParticleStateSignals>) => void;
}

export default function PrototypeDriver({
  prototypeState,
  signals,
  onPrototypeStateChange,
  onSignalsChange,
}: PrototypeDriverProps) {
  return (
    <div className="app-prototype-controls" data-prototype-driver="">
      <div
        className="app-prototype-state-group"
        role="group"
        aria-label={getMessage("prototype.stateGroup")}
      >
        {PROTOTYPE_STATE_OPTIONS.map((option) => (
          <button
            key={option.value}
            className="app-prototype-state-button"
            type="button"
            data-prototype-state={option.value}
            aria-pressed={prototypeState === option.state}
            onClick={() => onPrototypeStateChange(option.state)}
          >
            {getMessage(option.messageId)}
          </button>
        ))}
      </div>
      <label className="app-prototype-option">
        <input
          className="app-prototype-checkbox"
          data-voice-listening=""
          type="checkbox"
          checked={signals.voiceListening}
          onChange={(event) =>
            onSignalsChange({
              voiceListening: event.currentTarget.checked,
            })
          }
        />
        <span>{getMessage("prototype.voiceListening")}</span>
      </label>
      <label className="app-prototype-option">
        <input
          className="app-prototype-checkbox"
          data-turn-active=""
          type="checkbox"
          checked={signals.turnActive}
          onChange={(event) =>
            onSignalsChange({ turnActive: event.currentTarget.checked })
          }
        />
        <span>{getMessage("prototype.mindThinking")}</span>
      </label>
    </div>
  );
}
