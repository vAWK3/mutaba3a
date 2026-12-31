import { missingReceiptsOf } from './missing.js';
import type { IsoDate } from '../dates.js';
import type { LedgerStore, VatClientView, VatPeriodRecord } from '../repositories/ports.js';
import { effectiveKind, vatPackFor } from '../vat-periods/pack.js';
import type { VatPeriod, VatPeriodKind } from '../vat-periods/types.js';
import { currentPeriod, recordsDueDate } from './periods.js';

/**
 * MUT-603, lifted out of the period-status handler by MUT-2043 (ADR-630) so the business Home reads the same view:
 * a profile's current and previous reporting period, their bounds, the owner's due date, the state the sweep and the
 * accountant gave them, and counts (never an amount).
 */
export interface PeriodView {
  key: string;
  kind: VatPeriod['kind'];
  year: number;
  firstMonth: number;
  lastMonth: number;
  start: IsoDate;
  end: IsoDate;
  dueDate: IsoDate | null;
  state: VatPeriodRecord['state'] | null;
  note: string | null;
  askedCount: number;
  missingCount: number | null;
  counts: { expenses: number; withReceipt: number; toFile: number };
}

export interface PeriodBlock {
  current: PeriodView | null;
  previous: PeriodView | null;
}

export const NO_VAT_VIEW: VatClientView = { chosenKind: null, setBy: null, recordsDueDay: null, dealerType: null, country: null, latest: null };

/**
 * The period block of a business profile whose rhythm is `view` (null when it has none: kind NONE). `toFileExtra` is
 * what the person still has to file beside the period's expenses without a receipt (receipts to review, unsorted
 * captures), added to each period's `toFile`.
 */
export async function periodBlockOf(store: Pick<LedgerStore, 'reminders' | 'vatPeriods'>, organizationId: string, view: VatClientView, today: IsoDate, toFileExtra: number): Promise<{ kind: VatPeriodKind; block: PeriodBlock | null }> {
  const kind = effectiveKind(view);
  if (kind === 'NONE') return { kind, block: null };
  const periods = vatPackFor(view.country).vat.periods;
  const current = currentPeriod(kind, today, periods.latestEnded);
  const previous = periods.latestEnded(kind, today);
  const present = [current, previous].filter((p): p is VatPeriod => p !== null);
  const [counts, records] = await Promise.all([store.reminders.periodCounts(organizationId, present), Promise.all(present.map((p) => store.vatPeriods.recordOf(organizationId, p.key)))]);
  const out = (p: VatPeriod | null): PeriodView | null => {
    if (!p) return null;
    const i = present.indexOf(p);
    const record: VatPeriodRecord | null = records[i] ?? null;
    const count = counts[i]!;
    return {
      key: p.key,
      kind: p.kind,
      year: p.year,
      firstMonth: p.firstMonth,
      lastMonth: p.lastMonth,
      start: p.startDate,
      end: p.endDate,
      dueDate: recordsDueDate(p, view.recordsDueDay),
      state: record?.state ?? null,
      note: record?.note ?? null,
      askedCount: record?.askedCount ?? 0,
      missingCount: record?.missingCount ?? null,
      counts: { expenses: count.expenses, withReceipt: count.withReceipt, toFile: missingReceiptsOf(count) + toFileExtra },
    };
  };
  return { kind, block: { current: out(current), previous: out(previous) } };
}
