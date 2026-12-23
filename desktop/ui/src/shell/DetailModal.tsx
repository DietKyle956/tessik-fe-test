import { useRef, type ReactNode, type RefObject } from "react";

import { useModalFocus } from "../a11y/modalFocus";

export type DetailModalHeight = "fill" | "auto";

export interface DetailModalProps {
  open: boolean;
  labelledById: string;
  closeLabel: string;
  onClose: () => void;
  height?: DetailModalHeight;
  returnFocusRef?: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  dataModal?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function DetailModal({
  open,
  labelledById,
  closeLabel,
  onClose,
  height = "fill",
  returnFocusRef,
  initialFocusRef,
  dataModal,
  children,
  footer,
}: DetailModalProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useModalFocus(panelRef, open, {
    onEscape: onClose,
    returnFocusRef,
    initialFocusRef,
  });

  if (!open) {
    return null;
  }

  return (
    <div
      className="card-overlay-backdrop detail-modal-backdrop"
      data-detail-modal-backdrop=""
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        className={`card-overlay-panel detail-modal-panel detail-modal-${height}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledById}
        data-detail-modal={dataModal ?? ""}
      >
        <div className="detail-modal-bar">
          <button
            type="button"
            className="card-secondary-button detail-modal-close"
            data-detail-modal-close=""
            onClick={onClose}
          >
            {closeLabel}
          </button>
        </div>
        <div className="detail-modal-body">{children}</div>
        {footer !== undefined ? (
          <div className="detail-modal-footer" data-detail-modal-footer="">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default DetailModal;
