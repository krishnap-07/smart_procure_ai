function parseTimestamp(value: string | Date): Date {
  if (value instanceof Date) return value;
  const trimmed = value.trim();
  // If ISO-like string has time 'T' or ' ' but no timezone offset/Z, treat as UTC
  const hasTime = trimmed.includes('T') || /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(trimmed);
  const hasTz = trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed);
  if (hasTime && !hasTz) {
    return new Date(trimmed.replace(' ', 'T') + 'Z');
  }
  return new Date(trimmed);
}

export function formatLocalDateTime(value?: string | Date | null): string {
  if (!value) return '—';
  const date = parseTimestamp(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatLocalDate(value?: string | Date | null): string {
  if (!value) return '—';
  const date = parseTimestamp(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatLiveClock(now: Date): string {
  return now.toLocaleString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}
