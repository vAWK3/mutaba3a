import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CreateUserInput, LedgerStore } from '../ports.js';

/**
 * MUT-950 storage contract: the plan-limit change rows and each person's "change seen" cursor. The Prisma runner shares
 * one database with other suites, so every row this writes takes effect in 2099 and is cancelled before the test ends:
 * no other suite ever sees a changed limit.
 */
export function describeLedgerStorePlanLimitsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const at = (day: number) => new Date(Date.UTC(2026, 10, day, 9, 0, 0));
  const FAR = new Date(Date.UTC(2099, 0, 1));
  const FARTHER = new Date(Date.UTC(2099, 5, 1));
  const userInput = (): CreateUserInput => ({
    email: `limits-${randomUUID().slice(0, 8)}@studio.ps`,
    displayName: 'Rana Saleh',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    personal: { name: 'Personal', slug: `personal-${randomUUID().slice(0, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: at(1),
  });

  describe(`${name} LedgerStore plan limits contract (MUT-950)`, () => {
    it('appends changes with who and when, and reads them back with the batch', async () => {
      const store = await makeStore();
      const batchId = randomUUID();
      const appended = await store.planLimits.apply({
        changes: [
          { plan: 'solo', field: 'documentsPerMonth', value: 70, previousValue: 50, effectiveFrom: FAR },
          { plan: 'solo', field: 'scansPerMonth', value: 120, previousValue: 100, effectiveFrom: FAR },
        ],
        cancel: [],
        createdBy: 'operator:test',
        batchId,
        at: at(2),
      });
      expect(appended).toHaveLength(2);
      // Rows of one batch share an instant, so their order among themselves is not part of the contract.
      const mine = (await store.planLimits.rows()).filter((r) => r.batchId === batchId).sort((a, b) => a.field.localeCompare(b.field));
      expect(mine.map((r) => [r.plan, r.field, r.value, r.previousValue, r.createdBy, r.cancelledAt])).toEqual([
        ['solo', 'documentsPerMonth', 70, 50, 'operator:test', null],
        ['solo', 'scansPerMonth', 120, 100, 'operator:test', null],
      ]);
      expect(mine.map((r) => r.field)).toEqual(['documentsPerMonth', 'scansPerMonth']);
      expect(mine[0]?.effectiveFrom).toEqual(FAR);
      expect(mine[0]?.createdAt).toEqual(at(2));
      await store.planLimits.apply({ changes: [], cancel: [{ plan: 'solo', field: 'documentsPerMonth' }, { plan: 'solo', field: 'scansPerMonth' }], createdBy: 'operator:test', batchId: randomUUID(), at: at(3) });
    });

    it('cancels only the pending rows of the named plan and field, and keeps them in history', async () => {
      const store = await makeStore();
      const batchId = randomUUID();
      await store.planLimits.apply({
        changes: [
          { plan: 'firm', field: 'partners', value: 3, previousValue: 2, effectiveFrom: FAR },
          { plan: 'firm', field: 'businesses', value: 7, previousValue: 6, effectiveFrom: FAR },
        ],
        cancel: [],
        createdBy: 'operator:test',
        batchId,
        at: at(2),
      });
      const second = randomUUID();
      await store.planLimits.apply({ changes: [{ plan: 'firm', field: 'partners', value: 4, previousValue: 2, effectiveFrom: FARTHER }], cancel: [{ plan: 'firm', field: 'partners' }], createdBy: 'operator:test', batchId: second, at: at(3) });
      const rows = (await store.planLimits.rows()).filter((r) => r.batchId === batchId || r.batchId === second);
      const partners = rows.filter((r) => r.field === 'partners');
      expect(partners.map((r) => [r.value, r.cancelledAt !== null])).toEqual([[3, true], [4, false]]);
      expect(partners[0]?.cancelledAt).toEqual(at(3));
      expect(rows.find((r) => r.field === 'businesses')?.cancelledAt).toBeNull();
      await store.planLimits.apply({ changes: [], cancel: [{ plan: 'firm', field: 'partners' }, { plan: 'firm', field: 'businesses' }], createdBy: 'operator:test', batchId: randomUUID(), at: at(4) });
    });

    it('never cancels a row that is already in force', async () => {
      const store = await makeStore();
      const batchId = randomUUID();
      const inForce = new Date(Date.UTC(2026, 10, 1));
      await store.planLimits.apply({ changes: [{ plan: 'starter', field: 'documentsPerMonth', value: 3, previousValue: 3, effectiveFrom: inForce }], cancel: [], createdBy: 'operator:test', batchId, at: at(2) });
      await store.planLimits.apply({ changes: [], cancel: [{ plan: 'starter', field: 'documentsPerMonth' }], createdBy: 'operator:test', batchId: randomUUID(), at: at(5) });
      const row = (await store.planLimits.rows()).find((r) => r.batchId === batchId);
      expect(row?.cancelledAt).toBeNull();
      // Same value as the code's own, so leaving the row behind changes no limit.
    });

    it('keeps a person\'s seen cursor: null at first, moves forward only', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      expect(await store.planLimits.seenAtOf(user.id)).toBeNull();
      await store.planLimits.markSeen(user.id, at(10));
      expect(await store.planLimits.seenAtOf(user.id)).toEqual(at(10));
      await store.planLimits.markSeen(user.id, at(5));
      expect(await store.planLimits.seenAtOf(user.id)).toEqual(at(10));
      await store.planLimits.markSeen(user.id, at(12));
      expect(await store.planLimits.seenAtOf(user.id)).toEqual(at(12));
    });
  });
}
