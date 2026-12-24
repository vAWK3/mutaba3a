import { describe, expect, it } from 'vitest';
import { closureDeadline } from '../../accounts/closure.js';
import type { LedgerStore, NewSavingsGoal, NewSavingsGoalEntry, SavingsGoalPatch, SavingsGoalRecord } from '../ports.js';

/** MUT-2456 (ADR-750) storage contract: goals, their order, the money set aside, and the purchase that ends one. */
export function describeLedgerStoreSavingsGoalsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 10, 10, 0, 0, ms));
  const goal = (over: Partial<NewSavingsGoal> = {}): NewSavingsGoal => ({ name: 'Istanbul', kind: 'TRIP', currency: 'ILS', targetMinor: 700_000n, openingMinor: 340_000n, targetDate: '2027-08-15', monthlyMinor: null, planFrom: '2026-12', ...over });
  const month = (over: Partial<NewSavingsGoalEntry> = {}): NewSavingsGoalEntry => ({ kind: 'MONTH', amountMinor: 45_000n, occurredOn: '2026-12-10', original: null, ...over });
  const out = (amountMinor: bigint): NewSavingsGoalEntry => month({ kind: 'TAKE_OUT', amountMinor: -amountMinor });

  async function world() {
    const store = await makeStore();
    const org = (label: string) => store.organizations.create({ name: label, slug: `${label}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const [a, b] = [await org('you'), await org('other')];
    const { user } = await store.users.create({ email: `p-${unique()}@studio.ps`, displayName: 'Lina', passwordHash: 'x', locale: 'ar', organizationId: a.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const expense = (organizationId = a.id) => store.expenses.create({ organizationId, occurredOn: '2026-12-09', amountMinor: 650_000n, currency: 'ILS', title: 'Flight', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id }, at(0));
    const s = store.savingsGoals;
    const names = async () => (await s.list(a.id)).map((g) => `${g.name}:${g.position}:${g.status}`);
    const update = (g: SavingsGoalRecord, patch: SavingsGoalPatch) => s.update(a.id, g.id, g.version, patch, at(5));
    return { store, s, a, b, expense, names, update };
  }

  describe(`${name} LedgerStore savings goals contract (MUT-2456)`, () => {
    it('keeps goals in order, inside their profile only', async () => {
      const w = await world();
      const trip = await w.s.create(w.a.id, goal(), at(1));
      expect(trip).toMatchObject({ ...goal(), organizationId: w.a.id, status: 'ACTIVE', position: 0, boughtExpenseId: null, boughtRate: null, closedAt: null, stillSetAsideOn: null, version: 1, createdAt: at(1), updatedAt: at(1) });
      const car = await w.s.create(w.a.id, goal({ name: 'Car', kind: 'CAR', targetDate: null, monthlyMinor: 10n ** 15n - 1n }), at(2));
      expect(await w.names()).toEqual(['Istanbul:0:ACTIVE', 'Car:1:ACTIVE']);
      expect(await w.s.getById(w.a.id, car.id)).toEqual(car);
      expect(await w.s.getById(w.b.id, trip.id)).toBeNull();
      expect(await w.s.list(w.b.id)).toEqual([]);
      expect(await w.s.update(w.b.id, trip.id, 1, { name: 'x' }, at(3))).toEqual({ kind: 'not_found' });
      expect(await w.s.remove(w.b.id, trip.id, 1)).toEqual({ kind: 'not_found' });
      expect(await w.s.addEntry(w.b.id, trip.id, month(), at(3))).toEqual({ kind: 'not_found' });
      // The first goal of another profile is its own main one.
      expect((await w.s.create(w.b.id, goal(), at(4))).position).toBe(0);
    });

    it('edits at the version read, and moves a goal without staling the others', async () => {
      const w = await world();
      const [a, b, c] = [await w.s.create(w.a.id, goal({ name: 'A' }), at(1)), await w.s.create(w.a.id, goal({ name: 'B' }), at(2)), await w.s.create(w.a.id, goal({ name: 'C' }), at(3))];
      expect(await w.s.update(w.a.id, a.id, 9, { name: 'x' }, at(4))).toMatchObject({ kind: 'stale', record: { version: 1, name: 'A' } });
      expect(await w.update(a, { targetDate: null, monthlyMinor: 5_000n, planFrom: '2027-01' })).toMatchObject({ kind: 'updated', record: { targetDate: null, monthlyMinor: 5_000n, planFrom: '2027-01', version: 2, updatedAt: at(5) } });
      await w.update(c, { position: 0 });
      expect(await w.names()).toEqual(['C:0:ACTIVE', 'A:1:ACTIVE', 'B:2:ACTIVE']);
      expect((await w.s.getById(w.a.id, b.id))!.version).toBe(1);
      expect(await w.update(b, { position: 99 })).toMatchObject({ record: { position: 2 } });
    });

    it('closing takes a goal out of the order, opening it again puts it last, and removing one closes the gap', async () => {
      const w = await world();
      const [a, b] = [await w.s.create(w.a.id, goal({ name: 'A' }), at(1)), await w.s.create(w.a.id, goal({ name: 'B' }), at(2))];
      await w.s.create(w.a.id, goal({ name: 'C' }), at(3));
      const closed = await w.update(a, { status: 'CLOSED' });
      expect(closed).toMatchObject({ record: { status: 'CLOSED', closedAt: at(5) } });
      expect(await w.names()).toEqual(['B:0:ACTIVE', 'C:1:ACTIVE', 'A:0:CLOSED']);
      expect(await w.s.addEntry(w.a.id, a.id, month(), at(6))).toEqual({ kind: 'closed' });
      expect(await w.s.update(w.a.id, a.id, 2, { status: 'ACTIVE' }, at(7))).toMatchObject({ record: { position: 2, closedAt: null } });
      expect(await w.s.remove(w.a.id, b.id, 7)).toMatchObject({ kind: 'stale' });
      expect(await w.s.remove(w.a.id, b.id, 1)).toEqual({ kind: 'removed' });
      expect(await w.names()).toEqual(['C:0:ACTIVE', 'A:1:ACTIVE']);
      expect(await w.s.remove(w.a.id, b.id, 1)).toEqual({ kind: 'not_found' });
    });

    it('confirms a month once, undoes it, and keeps what was typed in another currency', async () => {
      const w = await world();
      const g = await w.s.create(w.a.id, goal(), at(1));
      const added = await w.s.addEntry(w.a.id, g.id, month(), at(2));
      if (added.kind !== 'added') throw new Error(added.kind);
      expect(added.entry).toMatchObject({ goalId: g.id, organizationId: w.a.id, kind: 'MONTH', amountMinor: 45_000n, occurredOn: '2026-12-10', original: null, createdAt: at(2) });
      expect(await w.s.addEntry(w.a.id, g.id, month({ occurredOn: '2026-12-31' }), at(3))).toEqual({ kind: 'month_done', entry: added.entry });
      expect(await w.s.addEntry(w.a.id, g.id, month({ occurredOn: '2027-01-01' }), at(3))).toMatchObject({ kind: 'added' });
      const original = { currency: 'USD', amountMinor: 10_000n, rate: '0.27000000', rateSource: 'ECB' as const, rateDate: '2026-12-09' };
      await w.s.addEntry(w.a.id, g.id, month({ kind: 'ADD', amountMinor: 37_037n, original }), at(4));
      const entries = await w.s.entriesOf(w.a.id);
      expect(entries.map((e) => e.occurredOn)).toEqual(['2027-01-01', '2026-12-10', '2026-12-10']);
      expect(entries[1]).toMatchObject({ amountMinor: 37_037n, original });
      expect(await w.s.entriesOf(w.b.id)).toEqual([]);
      expect(await w.s.removeEntry(w.b.id, g.id, added.entry.id)).toEqual({ kind: 'not_found' });
      expect(await w.s.removeEntry(w.a.id, g.id, added.entry.id)).toEqual({ kind: 'removed' });
      expect(await w.s.removeEntry(w.a.id, g.id, added.entry.id)).toEqual({ kind: 'not_found' });
      expect(await w.s.addEntry(w.a.id, g.id, month(), at(5))).toMatchObject({ kind: 'added' });
      // The goal's own version is for its own fields.
      expect((await w.s.getById(w.a.id, g.id))!.version).toBe(1);
      await w.s.remove(w.a.id, g.id, 1);
      expect(await w.s.entriesOf(w.a.id)).toEqual([]);
    });

    it('a month holds a MONTH or a SKIP: the month’s money takes a skip’s place, and never the reverse (MUT-2458)', async () => {
      const w = await world();
      const g = await w.s.create(w.a.id, goal(), at(1));
      const skip = (occurredOn = '2026-12-05') => month({ kind: 'SKIP', amountMinor: 0n, occurredOn });
      const kinds = async () => (await w.s.entriesOf(w.a.id)).map((e) => `${e.occurredOn}:${e.kind}`);
      const skipped = await w.s.addEntry(w.a.id, g.id, skip(), at(2));
      if (skipped.kind !== 'added') throw new Error(skipped.kind);
      expect(skipped.entry).toMatchObject({ kind: 'SKIP', amountMinor: 0n, original: null });
      expect(await w.s.addEntry(w.a.id, g.id, skip('2026-12-31'), at(3))).toEqual({ kind: 'month_done', entry: skipped.entry });
      // Money besides the month's amount leaves the skip.
      await w.s.addEntry(w.a.id, g.id, month({ kind: 'ADD', occurredOn: '2026-12-06' }), at(3));
      expect(await kinds()).toEqual(['2026-12-06:ADD', '2026-12-05:SKIP']);
      const done = await w.s.addEntry(w.a.id, g.id, month(), at(4));
      if (done.kind !== 'added') throw new Error(done.kind);
      expect(await kinds()).toEqual(['2026-12-10:MONTH', '2026-12-06:ADD']);
      expect(await w.s.addEntry(w.a.id, g.id, skip(), at(5))).toEqual({ kind: 'month_done', entry: done.entry });
      expect(await w.s.addEntry(w.a.id, g.id, skip('2027-01-01'), at(5))).toMatchObject({ kind: 'added' });
      expect(await w.s.removeEntry(w.a.id, g.id, done.entry.id)).toEqual({ kind: 'removed' });
      expect(await w.s.addEntry(w.a.id, g.id, skip(), at(6))).toMatchObject({ kind: 'added' });
    });

    it('two skips at once keep one (MUT-2458)', async () => {
      const w = await world();
      const g = await w.s.create(w.a.id, goal(), at(1));
      const skip = month({ kind: 'SKIP', amountMinor: 0n });
      const both = await Promise.all([w.s.addEntry(w.a.id, g.id, skip, at(2)), w.s.addEntry(w.a.id, g.id, skip, at(2))]);
      expect(both.map((r) => r.kind).sort()).toEqual(['added', 'month_done']);
    });

    it('keeps the day the money was last said to be there (MUT-2458)', async () => {
      const w = await world();
      const g = await w.s.create(w.a.id, goal(), at(1));
      expect(await w.update(g, { stillSetAsideOn: '2026-12-10' })).toMatchObject({ kind: 'updated', record: { stillSetAsideOn: '2026-12-10', version: 2 } });
      expect(await w.s.getById(w.a.id, g.id)).toMatchObject({ stillSetAsideOn: '2026-12-10' });
    });

    it('never goes below zero: taking out, undoing, or lowering what was saved before', async () => {
      const w = await world();
      const g = await w.s.create(w.a.id, goal({ openingMinor: 1_000n }), at(1));
      expect(await w.s.addEntry(w.a.id, g.id, out(1_001n), at(2))).toEqual({ kind: 'negative' });
      const added = await w.s.addEntry(w.a.id, g.id, month({ amountMinor: 500n }), at(2));
      expect(await w.s.addEntry(w.a.id, g.id, out(1_500n), at(3))).toMatchObject({ kind: 'added' });
      expect(await w.s.removeEntry(w.a.id, g.id, added.kind === 'added' ? added.entry.id : '')).toEqual({ kind: 'negative' });
      expect(await w.update(g, { openingMinor: 999n })).toEqual({ kind: 'negative' });
      expect(await w.update(g, { openingMinor: 1_000n })).toMatchObject({ kind: 'updated' });
    });

    it('two confirmations at once keep one', async () => {
      const w = await world();
      const g = await w.s.create(w.a.id, goal(), at(1));
      const both = await Promise.all([w.s.addEntry(w.a.id, g.id, month(), at(2)), w.s.addEntry(w.a.id, g.id, month(), at(2))]);
      expect(both.map((r) => r.kind).sort()).toEqual(['added', 'month_done']);
    });

    it('go with the person’s account, linked expense and all; another person’s stay', async () => {
      const w = await world();
      const kept = await w.s.create(w.a.id, goal(), at(1));
      const { user, personalOrganization: you } = await w.store.users.create({ email: `gone-${unique()}@studio.ps`, displayName: 'Gone', passwordHash: 'x', locale: 'ar', personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(1) });
      const g = await w.s.create(you.id, goal(), at(2));
      await w.s.addEntry(you.id, g.id, month(), at(3));
      expect(await w.s.buy(you.id, g.id, 1, { expenseId: (await w.expense(you.id)).id, rate: null }, at(4))).toMatchObject({ kind: 'updated' });
      const later = new Date(at(5).getTime() + 3_600_000);
      const session = await w.store.sessions.create({ userId: user.id, tokenDigest: `s-${unique()}`, kind: 'cookie', at: at(5), idleExpiresAt: later, absoluteExpiresAt: later, userAgent: null });
      expect(await w.store.users.requestClosure({ userId: user.id, at: at(5), deleteAfter: closureDeadline(at(5)), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] })).not.toBeNull();
      const due = new Date(closureDeadline(at(5)).getTime() + 60_000);
      expect(await w.store.accountPurge.claim(user.id, due)).not.toBeNull();
      expect(await w.store.accountPurge.purge(user.id, due)).not.toBeNull();
      expect([await w.s.list(you.id), await w.s.entriesOf(you.id)]).toEqual([[], []]);
      expect(await w.s.list(w.a.id)).toEqual([kept]);
    });

    it('a purchase closes the goal, belongs to one goal of the same profile, and can be undone', async () => {
      const w = await world();
      const [g, other] = [await w.s.create(w.a.id, goal(), at(1)), await w.s.create(w.a.id, goal({ name: 'Car' }), at(2))];
      const [flight, foreign] = [await w.expense(), await w.expense(w.b.id)];
      const rate = { rate: '3.70000000', rateSource: 'ECB' as const, rateDate: '2026-12-09' };
      const buy = (goalId: string, expenseId: string, version = 1) => w.s.buy(w.a.id, goalId, version, { expenseId, rate }, at(3));
      expect(await buy(g.id, foreign.id)).toEqual({ kind: 'expense_not_found' });
      expect(await buy(g.id, flight.id, 4)).toMatchObject({ kind: 'stale' });
      expect(await buy(g.id, flight.id)).toMatchObject({ kind: 'updated', record: { status: 'CLOSED', boughtExpenseId: flight.id, boughtRate: rate, closedAt: at(3), version: 2 } });
      expect(await w.names()).toEqual(['Car:0:ACTIVE', 'Istanbul:0:CLOSED']);
      expect(await buy(other.id, flight.id)).toEqual({ kind: 'expense_taken' });
      expect(await buy(g.id, (await w.expense()).id, 2)).toEqual({ kind: 'bought' });
      expect(await w.s.update(w.a.id, g.id, 2, { status: 'ACTIVE' }, at(4))).toEqual({ kind: 'bought' });
      expect(await w.s.unbuy(w.b.id, g.id, 2, at(4))).toEqual({ kind: 'not_found' });
      expect(await w.s.unbuy(w.a.id, g.id, 2, at(4))).toMatchObject({ kind: 'updated', record: { status: 'ACTIVE', boughtExpenseId: null, boughtRate: null, closedAt: null, position: 1, version: 3 } });
      expect(await buy(other.id, flight.id)).toMatchObject({ kind: 'updated' });
    });
  });
}
