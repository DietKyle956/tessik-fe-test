import type { ReactNode, RefObject } from "react";

import type { SettingsSection } from "../cards/cardWire";
import { getMessage } from "../generated/messages";
import { CloseIcon } from "../shell/Icons";

export interface SettingsDialogProps {
  section: SettingsSection;
  onClose?: () => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  children?: ReactNode;
}

export default function SettingsDialog({
  section,
  onClose,
  headingRef,
  children,
}: SettingsDialogProps) {
  return (
    <div className="settings-dialog-layer" data-settings-dialog-layer="">
      <div
        className="settings-dialog-scrim"
        data-settings-scrim=""
        aria-hidden="true"
        onClick={() => onClose?.()}
      />
      <section
        className="settings-dialog"
        role="dialog"
        aria-labelledby="shell-stage-heading"
        data-settings-dialog=""
        data-shell-destination="settings"
        data-settings-section={section}
      >
        <header className="settings-dialog-header">
          <h1
            className="shell-stage-heading"
            id="shell-stage-heading"
            tabIndex={-1}
            ref={headingRef}
          >
            {getMessage("shell.destination.settings")}
          </h1>
          <button
            type="button"
            className="shell-sheet-close settings-dialog-close"
            data-settings-close=""
            aria-label={getMessage("settings.dialog.close")}
            onClick={() => onClose?.()}
          >
            <CloseIcon className="shell-sheet-close-icon" />
          </button>
        </header>
        <div className="settings-dialog-body">{children}</div>
      </section>
    </div>
  );
}
