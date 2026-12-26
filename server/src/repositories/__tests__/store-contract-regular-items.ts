import { describe, expect, it } from 'vitest';
import type { LedgerStore, NewRegularItem } from '../ports.js';

/** MUT-2462 (ADR-777) storage contract: regular items, one per suggestion, and the suggestions put away. */
export function describeLedgerStoreRegularItemsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 10, 10, 0, 0, ms));
  const item = (over: Partial<NewRegularItem> = {}): NewRegularItem => ({ kind: 'COST', name: 'Rent', currency: 'ILS', amountMinor: 420_000n, upToMinor: null, intervalMonths: 1, startMonth: '2026-12', endMonth: null, categoryId: null, vendorId: null, customerId: null, suggestionKey: null, moneyKind: null, payDay: null, businessId: null, ...over });

  async function world() {
    const store = await makeStore();
    const org = (label: string) => store.organizations.create({ name: label, slug: `${label}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const [a, b] = [(await org('you')).id, (await org('other')).id];
    return { s: store.regularItems, a, b };
  }

  describe(`${name} LedgerStore regular items contract (MUT-2462)`, () => {
    it('keeps items oldest first, inside their profile only', async () => {
      const { s, a, b } = await world();
      const added = await s.create(a, item(), at(1));
      expect(added).toEqual({ kind: 'created', record: { ...item(), id: expect.any(String), organizationId: a, version: 1, createdAt: at(1), updatedAt: at(1) } });
      const id = added.record.id;
      const range = (await s.create(a, item({ kind: 'INCOME', name: null, amountMinor: 0n, upToMinor: 900_000n }), at(2))).record;
      expect((await s.list(a)).map((i) => i.id)).toEqual([id, range.id]);
      expect(await s.getById(a, range.id)).toEqual(range);
      expect([await s.getById(b, id), await s.list(b)]).toEqual([null, []]);
      expect(await s.update(b, id, 1, { name: 'x' }, at(3))).toEqual({ kind: 'not_found' });
      expect(await s.remove(b, id, 1, at(3))).toEqual({ kind: 'not_found' });
    });

    it('answers a month once, inside the item’s own profile (MUT-2622)', async () => {
      const { s, a, b } = await world();
      const { record } = await s.create(a, item({ kind: 'INCOME', moneyKind: 'SALARY', payDay: 31 }), at(1));
      expect(record).toMatchObject({ moneyKind: 'SALARY', payDay: 31, businessId: null });
      expect(await s.claimMonth(b, record.id, '2026-12', 'RECEIVED', at(2))).toBeNull();
      const [first, second] = await Promise.all([s.claimMonth(a, record.id, '2026-12', 'RECEIVED', at(2)), s.claimMonth(a, record.id, '2026-12', 'NOT_RECEIVED', at(2))]);
      expect([first!.kind, second!.kind].sort()).toEqual(['claimed', 'held']);
      expect(first!.record.id).toBe(second!.record.id);
      const id = first!.record.id;
      await s.settleMonth(b, id, { paymentId: null, withdrawalId: null, madeMoney: true });
      await s.removeMonth(b, id);
      expect([await s.months(b), await s.months(a)]).toEqual([[], [{ ...first!.record, madeMoney: false }]]);
      await s.remove(a, record.id, 1, at(3));
      expect(await s.months(a)).toEqual([]);
    });

    it('changes at the version read, and refuses an old one', async () => {
      const { s, a } = await world();
      const { record } = await s.create(a, item(), at(1));
      const next = await s.update(a, record.id, 1, { amountMinor: null, endMonth: '2027-06' }, at(5));
      expect(next).toEqual({ kind: 'updated', record: { ...record, amountMinor: null, endMonth: '2027-06', version: 2, updatedAt: at(5) } });
      expect(await s.update(a, record.id, 1, { name: 'x' }, at(6))).toMatchObject({ kind: 'stale', record: { version: 2, name: 'Rent' } });
      expect(await s.remove(a, record.id, 1, at(6))).toMatchObject({ kind: 'stale' });
    });

    it('adds a suggestion once, also when asked twice at the same time', async () => {
      const { s, a, b } = await world();
      const from = item({ suggestionKey: 'yearly:car' });
      const both = await Promise.all([s.create(a, from, at(1)), s.create(a, from, at(1))]);
      expect(both.map((r) => r.kind).sort()).toEqual(['created', 'taken']);
      expect(both[0]!.record.id).toBe(both[1]!.record.id);
      expect((await s.create(b, from, at(2))).kind).toBe('created');
    });

    it('puts a suggestion away for its profile only, brings it back, and puts it away with its item', async () => {
      const { s, a, b } = await world();
      await s.setDismissed(a, 'yearly:school', true, at(1));
      await s.setDismissed(a, 'yearly:school', true, at(2));
      expect([await s.dismissed(a), await s.dismissed(b)]).toEqual([['yearly:school'], []]);
      await s.setDismissed(a, 'yearly:school', false, at(3));
      await s.setDismissed(a, 'yearly:school', false, at(3));
      expect(await s.dismissed(a)).toEqual([]);
      const [suggested, typed] = [(await s.create(a, item({ suggestionKey: 'yearly:car' }), at(4))).record, (await s.create(a, item(), at(5))).record];
      expect(await s.remove(a, suggested.id, 1, at(6))).toEqual({ kind: 'removed' });
      expect(await s.remove(a, typed.id, 1, at(6))).toEqual({ kind: 'removed' });
      expect([await s.list(a), await s.dismissed(a)]).toEqual([[], ['yearly:car']]);
    });
  });
}
