import type { Posting, Proposal, SourceRef, SourceRule } from '../journal.js';
import { refKey } from '../journal.js';

/** MUT-1281's rule for tests: an income, and a payment that settles it at the income's own home value. */
export interface TestIncome {
  date: string;
  minor: bigint;
  currency?: string;
  customerId?: string | null;
  documentRate?: Proposal['documentRate'];
  documentRef?: string | null;
}
export interface TestPayment extends TestIncome {
  settles?: string;
}

export class TestSources {
  readonly rows = new Map<string, TestIncome | TestPayment>();
  readonly income = (id: string): SourceRef => ({ type: 'receivable', id });
  readonly payment = (id: string): SourceRef => ({ type: 'payment', id });

  set(ref: SourceRef, row: TestIncome | TestPayment | null): SourceRef {
    if (row) this.rows.set(refKey(ref), row);
    else this.rows.delete(refKey(ref));
    return ref;
  }

  readonly posting: Posting = {
    reader: {
      load: async (_organizationId, ref) => this.rows.get(refKey(ref)) ?? null,
      dependents: async (_organizationId, ref) => (ref.type === 'receivable' ? [...this.rows].filter(([key, row]) => key.startsWith('payment:') && (row as TestPayment).settles === ref.id).map(([key]) => this.payment(key.slice(8))) : []),
    },
    rules: {
      receivable: {
        propose: (r) => {
          const currency = r.currency ?? 'ILS';
          return {
            entryDate: r.date, gap: 'ROUNDING', documentRate: r.documentRate, documentRef: r.documentRef,
            lines: [
              { to: { role: 'CUSTOMERS_CONTROL' }, side: 'DEBIT', amountMinor: r.minor, currency, dimensions: { customerId: r.customerId ?? null } },
              { to: { map: 'INCOME_RATE', key: '1800' }, side: 'CREDIT', amountMinor: r.minor - r.minor / 3n, currency },
              { to: { role: 'VAT_OUTPUT' }, side: 'CREDIT', amountMinor: r.minor / 3n, currency },
            ],
          };
        },
      } satisfies SourceRule<TestIncome>,
      payment: {
        needs: (p) => (p.settles ? [this.income(p.settles)] : []),
        propose: (p, context) => {
          const currency = p.currency ?? 'ILS';
          const income = p.settles ? context.entryOf(this.income(p.settles)) : null;
          return {
            entryDate: p.date, gap: 'FX_DIFFERENCE',
            lines: [
              { to: { role: 'BANK_DEFAULT' }, side: 'DEBIT', amountMinor: p.minor, currency },
              { to: { role: 'CUSTOMERS_CONTROL' }, side: 'CREDIT', amountMinor: p.minor, currency, homeMinor: income && currency !== context.homeCurrency ? income.lines[0]!.debitMinor : undefined, dimensions: { customerId: p.customerId ?? null }, settles: true },
            ],
          };
        },
      } satisfies SourceRule<TestPayment>,
    },
  };
}
