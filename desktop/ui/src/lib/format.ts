const DEFAULT_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  dateStyle: "medium",
};

const DEFAULT_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  timeStyle: "short",
};

function toDate(value: Date | number | string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date value: ${String(value)}`);
  }
  return date;
}

export function formatDate(
  value: Date | number | string,
  locale?: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(locale, {
    ...DEFAULT_DATE_OPTIONS,
    ...options,
  }).format(toDate(value));
}

export function formatTime(
  value: Date | number | string,
  locale?: string,
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(locale, {
    ...DEFAULT_TIME_OPTIONS,
    ...options,
  }).format(toDate(value));
}

export function formatReplyTimestamp(value: string): string | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return `${formatDate(date)} ${formatTime(date)}`;
}

export function formatNumber(
  value: number,
  locale?: string,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(locale, options).format(value);
}
