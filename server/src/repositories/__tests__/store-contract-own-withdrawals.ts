import { describe, expect, it } from 'vitest';
import { closureDeadline } from '../../accounts/closure.js';
import type { LedgerStore, NewOwnWithdrawal, ProfileExportRecords } from '../ports.js';

/** MUT-2452 (ADR-750 d5) storage contract: one withdrawal read by the business and by the person. */
export function describeLedgerStoreOwnWithdrawalsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 10, 10, 0, 0, ms));

  async function world() {
    const store = await makeStore();
    const person = (label: string) => store.users.create({ email: `${label}-${unique()}@studio.ps`, displayName: label, passwordHash: 'x', locale: 'ar', personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const [lina, rana] = [await person('lina'), await person('rana')];
    const org = (label: string) => store.organizations.create({ name: label, slug: `${label}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const [studio, shop] = [await org('studio'), await org('shop')];
    const s = store.ownWithdrawals;
    const take = (over: Partial<NewOwnWithdrawal> = {}, ms = 1) => s.create({ organizationId: studio.id, personUserId: lina.user.id, amountMinor: 1_000_000n, currency: 'ILS', occurredOn: '2026-12-09', note: null, noteFrom: null, ...over }, at(ms));
    return { store, s, lina, rana, studio, shop, take };
  }

  describe(`${name} LedgerStore own withdrawals contract (MUT-2452)`, () => {
    it('is one record on both sides, newest first, and on no other', async () => {
      const w = await world();
      const first = await w.take({ note: 'December', noteFrom: 'BUSINESS' });
      expect(first).toMatchObject({ organizationId: w.studio.id, personUserId: w.lina.user.id, amountMinor: 1_000_000n, currency: 'ILS', occurredOn: '2026-12-09', note: 'December', noteFrom: 'BUSINESS', version: 1, createdAt: at(1), updatedAt: at(1) });
      const partner = await w.take({ personUserId: w.rana.user.id, occurredOn: '2026-12-10' }, 2);
      const elsewhere = await w.take({ organizationId: w.shop.id, occurredOn: '2026-11-01' }, 3);
      expect(await w.s.listByBusiness(w.studio.id, {})).toEqual([partner, first]);
      expect(await w.s.listByPerson(w.lina.user.id, {})).toEqual([first, elsewhere]);
      expect(await w.s.listByPerson(w.lina.user.id, { from: '2026-11-01', to: '2026-12-08' })).toEqual([elsewhere]);
      expect(await w.s.listByBusiness(w.studio.id, { from: '2026-12-10', to: '2026-12-10' })).toEqual([partner]);
      expect(await w.s.getById({ organizationId: w.studio.id }, first.id)).toEqual(first);
      expect(await w.s.getById({ personUserId: w.lina.user.id }, first.id)).toEqual(first);
      expect(await w.s.getById({ organizationId: w.shop.id }, first.id)).toBeNull();
      expect(await w.s.getById({ personUserId: w.rana.user.id }, first.id)).toBeNull();
    });

    it('is changed and undone from either side, at the version read; the other side follows', async () => {
      const w = await world();
      const { id } = await w.take();
      const [business, person] = [{ organizationId: w.studio.id }, { personUserId: w.lina.user.id }];
      expect(await w.s.update(person, id, 1, { amountMinor: 900_000n, note: 'Less', noteFrom: 'YOU' }, at(5))).toMatchObject({ kind: 'updated', record: { amountMinor: 900_000n, note: 'Less', noteFrom: 'YOU', version: 2, createdAt: at(1), updatedAt: at(5) } });
      expect(await w.s.getById(business, id)).toMatchObject({ amountMinor: 900_000n, version: 2 });
      expect(await w.s.update(business, id, 1, { amountMinor: 1n }, at(6))).toMatchObject({ kind: 'stale', record: { version: 2 } });
      expect(await w.s.update(business, id, 2, { note: null, noteFrom: null, occurredOn: '2026-12-01' }, at(6))).toMatchObject({ kind: 'updated', record: { note: null, noteFrom: null, occurredOn: '2026-12-01', version: 3 } });
      for (const side of [{ organizationId: w.shop.id }, { personUserId: w.rana.user.id }]) {
        expect(await w.s.update(side, id, 3, { amountMinor: 1n }, at(7))).toEqual({ kind: 'not_found' });
        expect(await w.s.remove(side, id, 3)).toEqual({ kind: 'not_found' });
      }
      expect(await w.s.remove(business, id, 2)).toMatchObject({ kind: 'stale' });
      expect(await w.s.remove(business, id, 3)).toEqual({ kind: 'removed' });
      expect(await w.s.listByPerson(w.lina.user.id, {})).toEqual([]);
      expect(await w.s.remove(person, id, 3)).toEqual({ kind: 'not_found' });
    });

    it('two changes at once: one wins', async () => {
      const w = await world();
      const { id } = await w.take();
      const both = await Promise.all([w.s.update({ organizationId: w.studio.id }, id, 1, { amountMinor: 1n }, at(2)), w.s.update({ personUserId: w.lina.user.id }, id, 1, { amountMinor: 2n }, at(2))]);
      expect(both.map((r) => r.kind).sort()).toEqual(['stale', 'updated']);
    });

    it('exports what the business’s owners took without a note written on You, and on You everything the person took', async () => {
      const w = await world();
      const secret = await w.take({ note: 'Ring for Noor', noteFrom: 'YOU' });
      const open = await w.take({ note: 'December', noteFrom: 'BUSINESS' }, 2);
      const partner = await w.take({ personUserId: w.rana.user.id }, 3);
      const elsewhere = await w.take({ organizationId: w.shop.id }, 4);
      const pageOf = async (organizationId: string) => {
        const snapshot = await w.store.recordsExport.snapshot();
        try {
          const { entries } = await snapshot.pages.profilePage(organizationId, 'ownWithdrawals', null, 50);
          return new Map<string, ProfileExportRecords['ownWithdrawals']>(entries);
        } finally {
          await snapshot.close();
        }
      };
      expect(await pageOf(w.studio.id)).toEqual(new Map([secret, open, partner].map((r) => [r.id, r.id === secret.id ? { ...r, note: null, noteFrom: null } : r] as const)));
      expect(await pageOf(w.lina.personalOrganization.id)).toEqual(new Map([secret, open, elsewhere].map((r) => [r.id, r] as const)));
      // The stored note is untouched by the export.
      expect((await w.s.getById({ personUserId: w.lina.user.id }, secret.id))!.note).toBe('Ring for Noor');
    });

    it('when the person’s account goes, the business keeps the money and forgets who, and the note written on You', async () => {
      const w = await world();
      const secret = await w.take({ note: 'Ring for Noor', noteFrom: 'YOU' });
      const open = await w.take({ note: 'December', noteFrom: 'BUSINESS' }, 2);
      const partner = await w.take({ personUserId: w.rana.user.id, note: 'Hers', noteFrom: 'YOU' }, 3);
      const later = new Date(at(5).getTime() + 3_600_000);
      const userId = w.lina.user.id;
      const session = await w.store.sessions.create({ userId, tokenDigest: `s-${unique()}`, kind: 'cookie', at: at(5), idleExpiresAt: later, absoluteExpiresAt: later, userAgent: null });
      expect(await w.store.users.requestClosure({ userId, at: at(5), deleteAfter: closureDeadline(at(5)), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] })).not.toBeNull();
      const due = new Date(closureDeadline(at(5)).getTime() + 60_000);
      expect(await w.store.accountPurge.claim(userId, due)).not.toBeNull();
      expect(await w.store.accountPurge.purge(userId, due)).not.toBeNull();
      const left = new Map((await w.s.listByBusiness(w.studio.id, {})).map((r) => [r.id, r]));
      expect(left.get(secret.id)).toMatchObject({ personUserId: null, amountMinor: 1_000_000n, note: null, noteFrom: null });
      expect(left.get(open.id)).toMatchObject({ personUserId: null, note: 'December', noteFrom: 'BUSINESS' });
      expect(left.get(partner.id)).toMatchObject({ personUserId: w.rana.user.id, note: 'Hers' });
      expect(await w.s.listByPerson(userId, {})).toEqual([]);
    });

    it('goes with its business', async () => {
      const w = await world();
      const { user, personalOrganization } = await w.store.users.create({ email: `sole-${unique()}@studio.ps`, displayName: 'Sole', passwordHash: 'x', locale: 'ar', personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
      // Any profile the purge deletes does: the person's own built-in one is always among them.
      const gone = await w.take({ organizationId: personalOrganization.id }, 1);
      const later = new Date(at(5).getTime() + 3_600_000);
      const session = await w.store.sessions.create({ userId: user.id, tokenDigest: `s-${unique()}`, kind: 'cookie', at: at(5), idleExpiresAt: later, absoluteExpiresAt: later, userAgent: null });
      await w.store.users.requestClosure({ userId: user.id, at: at(5), deleteAfter: closureDeadline(at(5)), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = new Date(closureDeadline(at(5)).getTime() + 60_000);
      await w.store.accountPurge.claim(user.id, due);
      await w.store.accountPurge.purge(user.id, due);
      expect(await w.s.getById({ personUserId: w.lina.user.id }, gone.id)).toBeNull();
    });
  });
}
