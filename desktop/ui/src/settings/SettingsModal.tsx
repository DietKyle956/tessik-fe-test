import { useRef, type ReactNode } from "react";

import { useModalFocus } from "../a11y/modalFocus";
import type { SettingsSection } from "../cards/cardWire";
import { getMessage } from "../generated/messages";
import { CloseIcon } from "../shell/Icons";

export interface SettingsModalProps {
  open: boolean;
  section: SettingsSection;
  onClose: () => void;
  children: ReactNode;
}

export default function SettingsModal({
  open,
  section,
  onClose,
  children,
}: SettingsModalProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useModalFocus(panelRef, open, {
    onEscape: onClose,
    initialFocusRef: headingRef,
  });

  if (!open) {
    return null;
  }

  return (
    <div
      className="settings-modal-layer"
      data-settings-modal-layer=""
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        className="settings-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        data-settings-modal=""
        data-settings-section={section}
      >
        <header className="settings-modal-header">
          <h1
            ref={headingRef}
            id="settings-modal-title"
            className="settings-modal-title"
            tabIndex={-1}
          >
            {getMessage("shell.destination.settings")}
          </h1>
          <button
            type="button"
            className="shell-sheet-close settings-modal-close"
            data-settings-modal-close=""
            aria-label={getMessage("settings.dialog.close")}
            onClick={onClose}
          >
            <CloseIcon className="shell-sheet-close-icon" />
          </button>
        </header>
        <div className="settings-modal-body">{children}</div>
      </div>
    </div>
  );
}
