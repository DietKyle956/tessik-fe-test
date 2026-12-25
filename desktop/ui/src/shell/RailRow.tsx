import type { ButtonHTMLAttributes, Ref } from "react";

export interface RailRowProps {
  title: string;
  typeLabel?: string;
  statusLabel?: string;
  statusKind?: string;
  current?: boolean;
  unread?: boolean;
  onSelect: () => void;
  rowRef?: Ref<HTMLButtonElement>;
  dataAttributes?: Record<string, string | boolean | undefined>;
  disabled?: boolean;
}

type ButtonSpreadAttributes = ButtonHTMLAttributes<HTMLButtonElement>;

export function RailRow({
  title,
  typeLabel,
  statusLabel,
  statusKind,
  current = false,
  unread = false,
  onSelect,
  rowRef,
  dataAttributes,
  disabled = false,
}: RailRowProps) {
  const statusKey = statusKind ?? "default";
  const buttonClassName = current ? "rail-row rail-row-current" : "rail-row";
  const extraAttributes = dataAttributes as unknown as
    | ButtonSpreadAttributes
    | undefined;

  return (
    <li className="rail-row-item" data-rail-row-item="">
      <button
        type="button"
        ref={rowRef}
        className={buttonClassName}
        {...extraAttributes}
        data-rail-row=""
        data-rail-current={current ? "true" : undefined}
        data-rail-unread={unread ? "true" : undefined}
        aria-current={current ? "true" : undefined}
        disabled={disabled}
        onClick={onSelect}
      >
        <span className="rail-row-title">{title}</span>
        <span className="rail-row-meta">
          {typeLabel !== undefined && typeLabel.length > 0 ? (
            <span className="rail-row-type">{typeLabel}</span>
          ) : null}
          {statusLabel !== undefined && statusLabel.length > 0 ? (
            <span
              className={`rail-row-status rail-row-status-${statusKey}`}
              data-rail-status={statusKey}
            >
              {statusLabel}
            </span>
          ) : null}
          {unread ? (
            <span className="rail-row-unread-dot" aria-hidden="true" />
          ) : null}
        </span>
      </button>
    </li>
  );
}

export default RailRow;
