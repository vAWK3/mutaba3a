/**
 * MUT-1245: the `datetime-local` value (the operator's own zone, "2026-12-15T10:30") and the instant it means. Never the
 * UTC reading of the instant: a callback time typed at 10:30 is 10:30 on the operator's clock.
 */
const pad = (n: number) => String(n).padStart(2, '0');

export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The instant as an ISO string, or null for an empty or unreadable value. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
