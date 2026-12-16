import type { LocalSnapshotMaps } from '../../../../server/src/repositories/memory.js';
import { bigintToDecimal } from './money';

/**
 * The carry-over summary's totals (MUT-291 §3.6): what the old address's
 * records file holds, per currency, before anything is saved.
 */

export interface CurrencyTotals {
  /** Money received: settled Owed and Received entries. */
  paid: bigint;
  /** Owed less what was settled. */
  outstanding: bigint;
  expenses: bigint;
  convertedOut: bigint;
  convertedIn: bigint;
}

/** Totals per profile id, then per currency. */
export type Totals = Map<string, Map<string, CurrencyTotals>>;

const ZERO = (): CurrencyTotals => ({ paid: 0n, outstanding: 0n, expenses: 0n, convertedOut: 0n, convertedIn: 0n });

function slot(totals: Totals, profile: string, currency: string): CurrencyTotals {
  let byCurrency = totals.get(profile);
  if (!byCurrency) totals.set(profile, (byCurrency = new Map()));
  let entry = byCurrency.get(currency);
  if (!entry) byCurrency.set(currency, (entry = ZERO()));
  return entry;
}

/** What the records hold; keyed by profile id. */
export function snapshotTotals(maps: LocalSnapshotMaps): Totals {
  const totals: Totals = new Map();
  for (const r of maps.recs.values()) {
    if (r.deletedAt) continue;
    slot(totals, r.organizationId, r.currency).outstanding += r.grossMinor - r.paidMinor - r.creditedMinor;
  }
  for (const p of maps.pays.values()) if (p.status === 'POSTED') slot(totals, p.organizationId, p.currency).paid += p.amountMinor;
  for (const e of maps.exps.values()) if (!e.deletedAt) slot(totals, e.organizationId, e.currency).expenses += e.amountMinor;
  for (const c of maps.convs.values()) {
    if (c.deletedAt) continue;
    slot(totals, c.organizationId, c.currency).convertedOut += c.amountMinor;
    slot(totals, c.organizationId, c.toCurrency).convertedIn += c.toAmountMinor;
  }
  return totals;
}

/** All profiles together, per currency, as decimal strings: what the summary screen shows and `done` reports. */
export function totalsByCurrency(totals: Totals): Record<string, Record<keyof CurrencyTotals, string>> {
  const sum = new Map<string, CurrencyTotals>();
  for (const byCurrency of totals.values()) {
    for (const [currency, t] of byCurrency) {
      const entry = sum.get(currency) ?? ZERO();
      for (const field of Object.keys(t) as Array<keyof CurrencyTotals>) entry[field] += t[field];
      sum.set(currency, entry);
    }
  }
  return Object.fromEntries(
    [...sum].sort(([a], [b]) => a.localeCompare(b)).map(([currency, t]) => [currency, Object.fromEntries((Object.keys(t) as Array<keyof CurrencyTotals>).map((field) => [field, bigintToDecimal(t[field], currency)])) as Record<keyof CurrencyTotals, string>]),
  );
}

