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
}

export function withholdingByClient(payments: readonly PaymentRecord[], range: { from: string; to: string }): WithholdingRow[] {
  const rows = new Map<string, WithholdingRow>();
  for (const p of payments) {
    const withheld = p.withheldMinor ?? 0n;
    if (p.status !== 'POSTED' || withheld <= 0n || p.receivedOn < range.from || p.receivedOn > range.to) continue;
    const key = `${p.customerId ?? ''}\u0000${p.currency}`;
    const row = rows.get(key) ?? { customerId: p.customerId, currency: p.currency, withheldMinor: 0n, settledMinor: 0n, payments: 0 };
    row.withheldMinor += withheld;
    row.settledMinor += p.amountMinor;
    row.payments += 1;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => (a.customerId ?? '').localeCompare(b.customerId ?? '') || a.currency.localeCompare(b.currency));
}
