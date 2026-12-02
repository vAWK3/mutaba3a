/**
 * MUT-1020: the Partners report's range chips. Days are UTC `YYYY-MM-DD`, as the API reads them (`from`/`to` inclusive).
 * Every range ends today; the chips differ in where they begin.
 */
export type PartnerRangeKey = 'month' | 'quarter' | 'year' | 'custom';
export const PARTNER_RANGE_KEYS: readonly PartnerRangeKey[] = ['month', 'quarter', 'year', 'custom'];

const MONTHS_BACK: Record<Exclude<PartnerRangeKey, 'custom'>, number> = { month: 0, quarter: 2, year: 11 };

export interface PartnerRange {
  from: string;
  to: string;
}

export function partnerRangeOf(key: Exclude<PartnerRangeKey, 'custom'>, today: string): PartnerRange {
  const start = new Date(`${today}T00:00:00Z`);
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth() - MONTHS_BACK[key];
  const first = new Date(Date.UTC(year, month, 1));
  return { from: first.toISOString().slice(0, 10), to: today };
}

export const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/** A custom range the API will take: both days well-formed and `from` not after `to`. */
export function validRange(range: PartnerRange): boolean {
  return DAY_SHAPE.test(range.from) && DAY_SHAPE.test(range.to) && range.from <= range.to;
}
