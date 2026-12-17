import { describe, expect, it } from 'vitest';
import type { DealerType } from '../../issuing/types.js';
import type { ExpenseRecord, Organization } from '../../repositories/ports.js';
import { loadVatAtRisk, type VatAtRiskRates, type VatAtRiskStore } from '../vat-at-risk-load.js';

/** MUT-1795 (ADR-635): what the loader reads around the calculator: who is registered, the Salaries category, the rates. */

const ORG = { id: 'org-1', timezone: 'Asia/Jerusalem', personalOwnerUserId: null, profileType: 'BUSINESS' } as unknown as Organization;
const NOW = new Date('2026-11-20T09:00:00Z');

const row = (over: Partial<ExpenseRecord>): ExpenseRecord => ({ id: 'e', occurredOn: '2026-11-10', amountMinor: 11800n, currency: 'ILS', categoryId: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, ...over }) as ExpenseRecord;

function fakeStore(rows: ExpenseRecord[], dealerType: DealerType | null = 'LICENSED', calls: Array<{ from?: string; to?: string }> = []): VatAtRiskStore {
  return {
    vatPeriods: { viewsOf: async () => new Map([[ORG.id, { chosenKind: 'MONTHLY', setBy: 'OWNER', recordsDueDay: null, dealerType, country: 'IL', latest: null }]]) },
    expenses: {
      needsReceipt: async (_org, _page, filter) => {
        calls.push({ ...(filter?.from ? { from: filter.from } : {}), ...(filter?.to ? { to: filter.to } : {}) });
        return { items: rows.map((expense) => ({ expense, statementMonth: expense.occurredOn.slice(0, 7) })), nextCursor: null };
      },
    },
    expenseCategories: { list: async () => [{ id: 'cat-sal', name: 'Salaries' }, { id: 'cat-sal-ar', name: 'رواتب' }, { id: 'cat-rent', name: 'Rent' }] as never },
  } as VatAtRiskStore;
}

describe('loadVatAtRisk', () => {
  it('reads Needs receipt for the period due only, and skips the Salaries category', async () => {
    const calls: Array<{ from?: string; to?: string }> = [];
    const r = await loadVatAtRisk(fakeStore([row({ id: 'a' }), row({ id: 'sal', categoryId: 'cat-sal', amountMinor: 725000n }), row({ id: 'rent', categoryId: 'cat-rent' })], 'LICENSED', calls), null, ORG, NOW);
    expect(calls).toEqual([{ from: '2026-11-01', to: '2026-11-30' }]);
    expect(r).toMatchObject({ state: 'OK', count: 2, expenseIds: ['a', 'rent'], estimatedMinor: 3600n });
  });

  it.each(['EXEMPT', 'NONPROFIT'] as const)('a %s dealer is NOT_REGISTERED and Needs receipt is not read', async (dealer) => {
    const calls: Array<{ from?: string; to?: string }> = [];
    expect(await loadVatAtRisk(fakeStore([row({ id: 'a' })], dealer, calls), null, ORG, NOW)).toMatchObject({ state: 'NOT_REGISTERED', count: 0 });
    expect(calls).toEqual([]);
  });

  it('a personal profile is NOT_REGISTERED', async () => {
    const personal = { ...ORG, personalOwnerUserId: 'u-1' } as Organization;
    expect(await loadVatAtRisk(fakeStore([row({ id: 'a' })]), null, personal, NOW)).toMatchObject({ state: 'NOT_REGISTERED' });
  });

  it('asks the official rate once per (day, currency) of a foreign expense with VAT recorded, and names it', async () => {
    const asked: string[] = [];
    const rates = {
      store: {
        representativeRates: {
          latestOnOrBefore: async (currency: string, date: string) => {
            asked.push(`${date}|${currency}`);
            return currency === 'USD' ? { currency, publishedOn: '2026-11-09', rate: '3.75000000', source: 'BOI' } : null;
          },
        },
      },
      url: null,
      timeoutMs: 1000,
      now: () => NOW,
    } as unknown as NonNullable<VatAtRiskRates>;
    const usd = (id: string) => row({ id, currency: 'USD', vatTreatment: 'STANDARD_RATED', vatMinor: 1800n });
    const r = await loadVatAtRisk(fakeStore([usd('u1'), usd('u2'), row({ id: 'eur', currency: 'EUR' }), row({ id: 'jod', currency: 'JOD', vatTreatment: 'STANDARD_RATED', vatMinor: 18000n })]), rates, ORG, NOW);
    expect(asked).toEqual(['2026-11-10|USD', '2026-11-10|JOD']);
    expect(r).toMatchObject({ state: 'OK', count: 4, recordedMinor: 13500n, unknownCount: 2 });
    expect(r.fx).toEqual([{ currency: 'USD', date: '2026-11-10', rate: '3.75000000', source: 'BOI', publishedOn: '2026-11-09' }]);
  });

  it('with no rate reader every foreign expense with VAT recorded is unknown', async () => {
    const r = await loadVatAtRisk(fakeStore([row({ id: 'u', currency: 'USD', vatTreatment: 'STANDARD_RATED', vatMinor: 1800n })]), null, ORG, NOW);
    expect(r).toMatchObject({ count: 1, unknownCount: 1, recordedMinor: 0n });
  });
});
