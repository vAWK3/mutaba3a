import { describe, expect, it } from 'vitest';
import type { CreateExpenseInput, CreateUserInput, LedgerStore } from '../ports.js';

/**
 * MUT-305 storage contract (ADR-099 decision 2, O7; `.claude/designs/mut-305-firm-roles.md` §2.4, §2.5, §2.9):
 *  - a submitter's "own" rows are a repository check: expenses by `createdByUserId`, receipts by `uploadedByUserId`,
 *    in every read and in the two expense writes, so another person's row reads as absent;
 *  - the cross-profile feed keeps only the person's own expenses on the profiles named in `ownExpensesOnly`;
 *  - `memberships.setRole` changes a firm member's role under the organization's lock, never leaving a firm without
 *    an OWNER and never demoting an owned profile's creator, audited in the same transaction.
 */
export function describeLedgerStoreFirmRolesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 29, 9, minute, 0));
  const OPERATOR = { actorId: null, requestId: 'req-mut305-admin' };
  const userInput = (organizationId?: string): CreateUserInput => ({
    email: `role-${unique()}@studio.ps`,
    displayName: 'Omar Haddad',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    ...(organizationId ? { organizationId } : {}),
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: at(0),
  });

  /** An operator firm with firm features on: Rana is its OWNER, Omar and Lina its BOOKKEEPERs (MUT-300 D3). */
  async function firm(store: LedgerStore) {
    const org = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user: rana } = await store.users.create(userInput(org.id));
    const { user: omar } = await store.users.create(userInput(org.id));
    const { user: lina } = await store.users.create(userInput(org.id));
    const enabled = await store.organizations.setTeam(org.id, { enabled: true, ownerUserIds: [rana.id] }, at(1), OPERATOR);
    expect(enabled.kind).toBe('updated');
    return { org, rana, omar, lina };
  }

  const expenseBy = (organizationId: string, userId: string, title: string, amountMinor = 1_000n): CreateExpenseInput => ({
    organizationId,
    occurredOn: '2026-11-20',
    amountMinor,
    currency: 'ILS',
    title,
    vendor: null,
    categoryId: null,
    customerId: null,
    projectId: null,
    notes: null,
    vatTreatment: null,
    vatRateBasisPoints: null,
    netMinor: null,
    vatMinor: null,
    allocationNumber: null,
    createdByUserId: userId,
  });

  const setRole = (store: LedgerStore, organizationId: string, userId: string, role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER', minute = 5) =>
    store.memberships.setRole({
      organizationId,
      userId,
      role,
      at: at(minute),
      audit: { organizationId, actorType: 'ADMIN', actorId: null, action: 'membership.role_changed', entityType: 'user', entityId: userId, requestId: 'req-mut305-admin' },
    });

  const roleAudit = async (store: LedgerStore, organizationId: string) =>
    (await store.audit.list(organizationId, {}, { limit: 50, cursor: null })).items.filter((e) => e.action === 'membership.role_changed');

  describe(`${name} LedgerStore firm roles contract (MUT-305)`, () => {
    describe('own expenses (O7)', () => {
      it('narrows list, totals and getById to the creator, and leaves every read unchanged without the filter', async () => {
        const store = await makeStore();
        const { org, rana, omar } = await firm(store);
        const hers = await store.expenses.create(expenseBy(org.id, rana.id, 'Court fee', 5_000n), at(2));
        const his = await store.expenses.create(expenseBy(org.id, omar.id, 'Taxi', 700n), at(3));

        const titles = async (createdByUserId?: string) =>
          (await store.expenses.list(org.id, createdByUserId ? { createdByUserId } : {}, { limit: 50, cursor: null })).items.map((e) => e.title).sort();
        expect(await titles()).toEqual(['Court fee', 'Taxi']);
        expect(await titles(omar.id)).toEqual(['Taxi']);
        expect(await store.expenses.totalsByCurrency(org.id, { createdByUserId: omar.id })).toEqual([{ currency: 'ILS', totalMinor: 700n, count: 1 }]);
        expect(await store.expenses.totalsByCurrency(org.id, {})).toEqual([{ currency: 'ILS', totalMinor: 5_700n, count: 2 }]);
        expect(await store.expenses.getById(org.id, his.id, { createdByUserId: omar.id })).toMatchObject({ id: his.id });
        expect(await store.expenses.getById(org.id, hers.id, { createdByUserId: omar.id })).toBeNull();
        expect(await store.expenses.getById(org.id, hers.id)).toMatchObject({ id: hers.id });
      });

      it('update and softDelete under a scope treat another person’s expense as not found and change nothing', async () => {
        const store = await makeStore();
        const { org, rana, omar } = await firm(store);
        const hers = await store.expenses.create(expenseBy(org.id, rana.id, 'Court fee'), at(2));
        const his = await store.expenses.create(expenseBy(org.id, omar.id, 'Taxi'), at(3));
        const asOmar = { createdByUserId: omar.id };

        expect(await store.expenses.update(org.id, hers.id, 1, { title: 'Changed' }, at(4), asOmar)).toEqual({ kind: 'not_found' });
        expect(await store.expenses.getById(org.id, hers.id)).toMatchObject({ title: 'Court fee', version: 1 });
        expect(await store.expenses.update(org.id, his.id, 1, { title: 'Taxi to court' }, at(4), asOmar)).toMatchObject({ kind: 'updated', record: { title: 'Taxi to court', version: 2 } });

        expect(await store.expenses.softDelete(org.id, hers.id, at(5), 'unlink', asOmar)).toBeNull();
        expect(await store.expenses.getById(org.id, hers.id)).not.toBeNull();
        expect(await store.expenses.softDelete(org.id, his.id, at(5), 'unlink', asOmar)).toMatchObject({ changed: true });
        // Unscoped, as every caller before MUT-305: unchanged.
        expect(await store.expenses.softDelete(org.id, hers.id, at(6), 'unlink')).toMatchObject({ changed: true });
      });
    });

    describe('own receipts (O7)', () => {
      it('narrows the library list, getById and the filing counts to the uploader', async () => {
        const store = await makeStore();
        const { org, rana, omar } = await firm(store);
        const upload = async (userId: string, minute: number) => {
          const r = await store.expenseReceipts.create(
            { organizationId: org.id, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-20', uploadedByUserId: userId, requestId: null },
            at(minute),
          );
          await store.expenseReceipts.setKey(org.id, r.id, `org/${org.id}/receipts/${r.id}`);
          await store.expenseReceipts.complete(org.id, r.id, at(minute));
          return r.id;
        };
        const hers = await upload(rana.id, 2);
        const his = await upload(omar.id, 3);

        const ids = async (uploadedByUserId?: string) =>
          (await store.expenseReceipts.list(org.id, uploadedByUserId ? { uploadedByUserId } : {}, { limit: 50, cursor: null })).items.map((r) => r.id).sort();
        expect(await ids()).toEqual([hers, his].sort());
        expect(await ids(omar.id)).toEqual([his]);
        expect(await store.expenseReceipts.getById(org.id, hers, { uploadedByUserId: omar.id })).toBeNull();
        expect(await store.expenseReceipts.getById(org.id, his, { uploadedByUserId: omar.id })).toMatchObject({ id: his });
        expect(await store.expenseReceipts.getById(org.id, hers)).toMatchObject({ id: hers });
        expect(await store.expenseReceipts.countByFilingStatus(org.id, { uploadedByUserId: omar.id })).toEqual({ toReview: 1, filed: 0 });
        expect(await store.expenseReceipts.countByFilingStatus(org.id)).toEqual({ toReview: 2, filed: 0 });
      });
    });

    describe('the cross-profile feed (§2.5)', () => {
      it('keeps only the person’s own expenses on the named profiles, and every kind elsewhere', async () => {
        const store = await makeStore();
        const { org, rana, omar } = await firm(store);
        const omarPersonal = (await store.memberships.listByUser(omar.id)).map((m) => m.organizationId).find((id) => id !== org.id)!;
        const hers = await store.expenses.create(expenseBy(org.id, rana.id, 'Court fee'), at(2));
        const his = await store.expenses.create(expenseBy(org.id, omar.id, 'Taxi'), at(3));
        const conversion = await store.conversions.create(
          { organizationId: org.id, occurredOn: '2026-11-20', amountMinor: 1_000n, currency: 'USD', toAmountMinor: 3_700n, toCurrency: 'ILS', notes: null, createdByUserId: rana.id },
          at(4),
        );
        const mine = await store.expenses.create(expenseBy(omarPersonal, omar.id, 'Lunch'), at(5));

        const feed = async (restricted: boolean) =>
          (
            await store.entries.list([org.id, omarPersonal], {
              limit: 50,
              cursor: null,
              ...(restricted ? { ownExpensesOnly: { organizationIds: [org.id], userId: omar.id } } : {}),
            })
          ).items
            .map((row) => row.record.id)
            .sort();
        expect(await feed(false)).toEqual([hers.id, his.id, conversion.id, mine.id].sort());
        expect(await feed(true)).toEqual([his.id, mine.id].sort());
      });
    });

    describe('memberships.setRole (§2.9)', () => {
      it('changes a firm member’s role and audits it once, in the same transaction; the same role again writes nothing', async () => {
        const store = await makeStore();
        const { org, omar } = await firm(store);
        const result = await setRole(store, org.id, omar.id, 'SUBMITTER');
        expect(result).toMatchObject({ kind: 'updated', from: 'BOOKKEEPER', membership: { userId: omar.id, organizationId: org.id, role: 'SUBMITTER' } });
        expect(await store.memberships.find(omar.id, org.id)).toMatchObject({ role: 'SUBMITTER' });
        expect(await setRole(store, org.id, omar.id, 'SUBMITTER', 6)).toMatchObject({ kind: 'unchanged' });
        const events = await roleAudit(store, org.id);
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ actorType: 'ADMIN', entityId: omar.id, metadata: { from: 'BOOKKEEPER', to: 'SUBMITTER' } });
      });

      it('never demotes the last OWNER, and allows it once another OWNER exists', async () => {
        const store = await makeStore();
        const { org, rana, omar } = await firm(store);
        expect(await setRole(store, org.id, rana.id, 'BOOKKEEPER')).toEqual({ kind: 'last_owner' });
        expect(await store.memberships.find(rana.id, org.id)).toMatchObject({ role: 'OWNER' });
        expect(await setRole(store, org.id, omar.id, 'OWNER')).toMatchObject({ kind: 'updated' });
        expect(await setRole(store, org.id, rana.id, 'BOOKKEEPER', 6)).toMatchObject({ kind: 'updated', from: 'OWNER' });
        expect(await roleAudit(store, org.id)).toHaveLength(2);
      });

      it('refuses where roles don’t apply, the creator of an owned profile, and a non-member', async () => {
        const store = await makeStore();
        const { user: plainOwner } = await store.users.create(userInput());
        const plainMade = await store.organizations.createOwned(plainOwner.id, { name: 'Plain', slug: `plain-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(1) }, 6, { actorId: plainOwner.id, requestId: 'req' });
        if (plainMade.kind !== 'created') throw new Error(plainMade.kind);
        // MUT-960: where team features are off is now an owned Business profile whose owner has no team access.
        const plain = plainMade.organization;
        const { user: member } = await store.users.create(userInput());
        await store.memberships.grant(member.id, plain.id, at(1));
        expect(await setRole(store, plain.id, member.id, 'SUBMITTER')).toEqual({ kind: 'not_firm' });

        const { user: owner } = await store.users.create(userInput());
        const owned = await store.organizations.createOwned(owner.id, { name: 'Studio', slug: `s-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: at(1) }, 6, { actorId: owner.id, requestId: 'req' });
        if (owned.kind !== 'created') throw new Error(owned.kind);
        await store.organizations.setTeam(owned.organization.id, { enabled: true, ownerUserIds: [] }, at(2), OPERATOR);
        expect(await setRole(store, owned.organization.id, owner.id, 'BOOKKEEPER')).toEqual({ kind: 'creator' });

        const { org } = await firm(store);
        expect(await setRole(store, org.id, member.id, 'SUBMITTER')).toEqual({ kind: 'not_found' });
        expect(await setRole(store, '00000000-0000-4000-8000-000000000000', member.id, 'SUBMITTER')).toEqual({ kind: 'not_found' });
        expect(await roleAudit(store, org.id)).toHaveLength(0);
      });
    });
  });
}
