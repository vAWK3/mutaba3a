import type { Currency, CustomerSummary, ExpenseListItem, Project } from '../api/client';
import { sumDecimals } from './reminderRules';

/** MUT-2251 / MUT-2252 / MUT-2253: the pure parts of the entity homes (vendor page, account page, client Matters tab). */

export const VENDOR_TABS = ['ledger', 'documents', 'details'] as const;
/** MUT-2551: with the Suppliers page the supplier's page also holds its bills and cheques. */
export type VendorTab = (typeof VENDOR_TABS)[number] | 'bills' | 'cheques';

type Total = { currency: Currency; total: string };

/** Spending per currency over the expenses dated in `prefix` (a year "2026" or a month "2026-12"). */
function totalsWithin(expenses: readonly ExpenseListItem[], prefix: string): Total[] {
  const by = new Map<Currency, string[]>();
  for (const e of expenses) if (e.occurredOn.startsWith(prefix)) by.set(e.currency as Currency, [...(by.get(e.currency as Currency) ?? []), e.amount]);
  return [...by].map(([currency, values]) => ({ currency, total: sumDecimals(values) }));
}

export const monthTotals = (expenses: readonly ExpenseListItem[], today: string): Total[] => totalsWithin(expenses, today.slice(0, 7));
export const yearTotals = (expenses: readonly ExpenseListItem[], today: string): Total[] => totalsWithin(expenses, today.slice(0, 4));

export interface MatterMoneyRow {
  key: string;
  projectId: string;
  name: string;
  currency: Currency;
  agreed: string | null;
  outstanding: string;
  paid: string;
}

/** A decimal string in minor units, for ordering only (amounts stay strings everywhere else). */
export const minorOf = (value: string): bigint => {
  const [whole = '0', fraction = ''] = value.replace('-', '').split('.');
  const minor = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
  return value.startsWith('-') ? -minor : minor;
};

/** One row per matter and currency, the most left to collect first, then by name. */
export function matterMoneyRows(summary: CustomerSummary, matters: Map<string, Project>): MatterMoneyRow[] {
  const rows = summary.currencies.flatMap((block) =>
    (block.projects ?? []).map((p) => ({
      key: `${p.projectId}:${block.currency}`,
      projectId: p.projectId,
      name: matters.get(p.projectId)?.name ?? '—',
      currency: block.currency as Currency,
      agreed: p.agreed ?? p.monthly ?? null,
      outstanding: p.outstanding,
      paid: p.paid,
    })),
  );
  return rows.sort((a, b) => {
    const diff = minorOf(b.outstanding) - minorOf(a.outstanding);
    return diff > 0n ? 1 : diff < 0n ? -1 : a.name.localeCompare(b.name);
  });
}

/** Whether the client has a matter with money on it: the Matters tab shows only then. */
export const hasMatterMoney = (summary: CustomerSummary | undefined): boolean => (summary?.currencies ?? []).some((b) => (b.projects ?? []).length > 0);
