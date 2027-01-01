import type { PaymentRecord } from '../repositories/ports.js';

/**
 * MUT-1322 (ADR-705): the withholding tax clients kept, per client and currency (ADR-004: never summed across
 * currencies), from the POSTED payments dated in the range (inclusive). For the annual return: what was withheld is a
 * credit against income tax. `settledMinor` is the gross those payments settled. Sorted by client id, then currency.
 */
export interface WithholdingRow {
  customerId: string | null;
  currency: string;
  withheldMinor: bigint;
  settledMinor: bigint;
  payments: number;
  /** MUT-2763: the payments behind the row, newest first. */
  items: PaymentRecord[];
}

export interface WithholdingTotal {
  currency: string;
  withheldMinor: bigint;
  settledMinor: bigint;
}

export function withholdingByClient(payments: readonly PaymentRecord[], range: { from: string; to: string }): WithholdingRow[] {
  const rows = new Map<string, WithholdingRow>();
  for (const p of payments) {
    const withheld = p.withheldMinor ?? 0n;
    if (p.status !== 'POSTED' || withheld <= 0n || p.receivedOn < range.from || p.receivedOn > range.to) continue;
    const key = `${p.customerId ?? ''}\u0000${p.currency}`;
    const row = rows.get(key) ?? { customerId: p.customerId, currency: p.currency, withheldMinor: 0n, settledMinor: 0n, payments: 0, items: [] };
    row.withheldMinor += withheld;
    row.settledMinor += p.amountMinor;
    row.payments += 1;
    row.items.push(p);
    rows.set(key, row);
  }
  for (const row of rows.values()) row.items.sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.number.localeCompare(a.number));
  return [...rows.values()].sort((a, b) => (a.customerId ?? '').localeCompare(b.customerId ?? '') || a.currency.localeCompare(b.currency));
}

/** MUT-2763: each currency's total, added from its rows, so the two can never differ. Never summed across currencies (ADR-004). */
export function withholdingTotals(rows: readonly WithholdingRow[]): WithholdingTotal[] {
  const totals = new Map<string, WithholdingTotal>();
  for (const r of rows) {
    const total = totals.get(r.currency) ?? { currency: r.currency, withheldMinor: 0n, settledMinor: 0n };
    total.withheldMinor += r.withheldMinor;
    total.settledMinor += r.settledMinor;
    totals.set(r.currency, total);
  }
  return [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}
