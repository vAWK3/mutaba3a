import type { IsoDate } from '../dates.js';
import type { Currency } from '../money.js';
import type { AgreementRecord, InstallmentRecord, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { bucketize, countsOn, projectFigures, unallocatedOf } from '../summaries/compute.js';

/**
 * MUT-2612 (ADR-791): one matter's figures per currency, never summed (ADR-004).
 * - fee: the agreed fixed total, or the monthly amount of a running monthly fee; null with no fee;
 * - collected: paid on its Owed, plus the part of its Received no Owed holds;
 * - to collect: on a fixed fee, the fee less collected and credited (never below zero); otherwise what was billed and
 *   is unpaid; null where nothing was billed and there is no fixed fee;
 * - expenses: its approved expenses.
 */
export interface MatterCurrencyFigures {
  currency: Currency;
  fee: { minor: bigint; monthly: boolean } | null;
  collectedMinor: bigint;
  toCollectMinor: bigint | null;
  expensesMinor: bigint;
}

export interface MatterEntries {
  agreements: readonly AgreementRecord[];
  installments: readonly InstallmentRecord[];
  /** The running monthly amount per agreement id (its latest terms). */
  monthly: ReadonlyMap<string, bigint>;
  receivables: readonly ReceivableRecord[];
  payments: readonly PaymentRecord[];
  expenses: ReadonlyArray<{ currency: string; amountMinor: bigint }>;
}

export function matterFigures(entries: MatterEntries, today: IsoDate): MatterCurrencyFigures[] {
  const counted = entries.receivables.filter((r) => countsOn(r, today));
  const posted = entries.payments.filter((p) => p.status === 'POSTED');
  const currencies = [...new Set([...entries.agreements.map((a) => a.currency), ...counted.map((r) => r.currency), ...posted.map((p) => p.currency), ...entries.expenses.map((e) => e.currency)])].sort();
  return currencies.map((currency) => {
    const agreements = entries.agreements.filter((a) => a.currency === currency);
    const ids = new Set(agreements.map((a) => a.id));
    const receivables = counted.filter((r) => r.currency === currency);
    const running = agreements.find((a) => a.type === 'RECURRING' && a.status === 'ACTIVE');
    const figures = projectFigures({ agreements, installments: entries.installments.filter((i) => ids.has(i.agreementId)), receivables, monthlyMinor: running ? (entries.monthly.get(running.id) ?? null) : null, today });
    const fee = figures.agreedMinor !== null ? { minor: figures.agreedMinor, monthly: false } : running && figures.monthlyMinor !== null ? { minor: figures.monthlyMinor, monthly: true } : null;
    const collectedMinor = figures.paidMinor + unallocatedOf(posted.filter((p) => p.currency === currency)).amount;
    const left = fee && !fee.monthly ? fee.minor - collectedMinor - figures.creditedMinor : null;
    return {
      currency: currency as Currency,
      fee,
      collectedMinor,
      toCollectMinor: left !== null ? (left > 0n ? left : 0n) : receivables.length > 0 ? bucketize(receivables, today).outstanding : null,
      expensesMinor: entries.expenses.filter((e) => e.currency === currency).reduce((sum, e) => sum + e.amountMinor, 0n),
    };
  });
}
