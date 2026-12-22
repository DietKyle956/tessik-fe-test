import { useState } from "react";

import { getMessage } from "./generated/messages";
import type { MessageId } from "./generated/messages";
import type { ComposerStreamUpdate } from "./composer/composerState";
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

interface PrototypeSteeringOption {
  readonly value:
    | "live_steered"
    | "queued_steering"
    | "queued_follow_up"
    | "clear";
  readonly update: ComposerStreamUpdate;
  readonly messageId: MessageId;
}

const PROTOTYPE_STEERING_OPTIONS: readonly PrototypeSteeringOption[] = [
  {
    value: "live_steered",
    update: {
      type: "steering_updated",
      queuedSteering: 0,
      queuedFollowUp: 0,
      liveSteered: 1,
    },
    messageId: "prototype.steering.liveSteered",
  },
  {
    value: "queued_steering",
    update: {
      type: "steering_updated",
      queuedSteering: 1,
      queuedFollowUp: 0,
      liveSteered: 0,
    },
    messageId: "prototype.steering.queuedSteering",
  },
  {
    value: "queued_follow_up",
    update: {
      type: "steering_updated",
      queuedSteering: 0,
      queuedFollowUp: 1,
      liveSteered: 0,
    },
    messageId: "prototype.steering.queuedFollowUp",
  },
  {
    value: "clear",
    update: {
      type: "steering_updated",
      queuedSteering: 0,
      queuedFollowUp: 0,
      liveSteered: 0,
    },
    messageId: "prototype.steering.clear",
  },
];

interface PrototypeDriverProps {
  readonly prototypeState: ParticleState | null;
  readonly signals: ParticleStateSignals;
  readonly onPrototypeStateChange: (state: ParticleState | null) => void;
  readonly onSignalsChange: (patch: Partial<ParticleStateSignals>) => void;
  readonly onStreamUpdate: (update: ComposerStreamUpdate) => void;
}

export default function PrototypeDriver({
  prototypeState,
  signals,
  onPrototypeStateChange,
  onSignalsChange,
  onStreamUpdate,
}: PrototypeDriverProps) {
  const [open, setOpen] = useState(false);

  return (
    <details
      className="app-prototype-controls app-prototype-drawer"
      data-prototype-driver=""
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        className="app-prototype-summary"
        tabIndex={open ? 0 : -1}
      >
        {getMessage("prototype.drawer")}
      </summary>
      <div className="app-prototype-content" inert={open ? undefined : true}>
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
              onStreamUpdate({
                type: "session_status",
                state: event.currentTarget.checked ? "busy" : "idle",
              })
            }
          />
          <span>{getMessage("prototype.mindThinking")}</span>
        </label>
        <div
          className="app-prototype-state-group"
          role="group"
          aria-label={getMessage("prototype.steeringGroup")}
        >
          {PROTOTYPE_STEERING_OPTIONS.map((option) => (
            <button
              key={option.value}
              className="app-prototype-state-button"
              type="button"
              data-prototype-steering={option.value}
              onClick={() => onStreamUpdate(option.update)}
            >
              {getMessage(option.messageId)}
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}
