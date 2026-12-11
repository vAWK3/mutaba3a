import { describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import type { TaxIdentityWrite } from '../../tax-identity/records.js';
import type { CreateUserInput, LedgerStore } from '../ports.js';

/**
 * MUT-1406 storage contract (epic MUT-1400, ADR-474): a business profile's tax identity. Create and If-Match versions,
 * the issuer details mirrored in the same write (and the identity synced on an issuer save, a partnership kept), the
 * answered stamp kept once, Later and seen leaving the version, the ID backfill list and its guarded write, /v1/me's
 * states, VAT periods reading the identity first, and the profile purge. Run against the memory store and Postgres.
 */
export function describeLedgerStoreTaxIdentityContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 8, 9, 0, 0));
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const userInput = (): CreateUserInput => ({
    email: `tax-${unique()}@studio.ps`,
    displayName: 'Samer Haddad',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'ar',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });
  const ISSUER = { vatIdScheme: 'IL_TAX_ID', country: 'IL', address: null, city: null, phone: null, email: null, website: null, pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, accent: null, signLine: false, signerName: null, defaultDocumentsPreference: 'ON_PAYMENT' as const };

  async function owner(store: LedgerStore) {
    const { user } = await store.users.create(userInput());
    const created = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: T0 }, 6, { actorId: user.id, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    return { user, organization: created.organization };
  }
  const write = (over: Partial<TaxIdentityWrite> = {}): TaxIdentityWrite => ({ legalName: null, tradeName: null, businessType: null, incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null, ...over });

  describe(`${name} LedgerStore tax identity contract (MUT-1406)`, () => {
    it('creates, versions by If-Match, keeps the first answered stamp, and replaces or keeps the ID columns', async () => {
      const store = await makeStore();
      const { user, organization: o } = await owner(store);
      const sealed = { idNumberSealed: 'v1.sealed', idNumberDigest: 'd'.repeat(64), idNumberLast4: '6782' };
      const created = await store.taxIdentities.put(o.id, write({ businessType: 'LICENSED', sealed, answered: { at: T0, userId: user.id }, fieldChanges: { businessType: { at: T0.toISOString(), by: 'OWNER' } } }), null, T0);
      expect(created).toMatchObject({ kind: 'created', record: { businessType: 'LICENSED', activity: 'SERVICES', idNumberLast4: '6782', version: 1, answeredAt: T0, answeredByUserId: user.id, fieldChanges: { businessType: { by: 'OWNER' } } } });
      expect(await store.taxIdentities.put(o.id, write(), null, plus(1))).toMatchObject({ kind: 'stale', record: { version: 1 } });
      expect(await store.taxIdentities.put(o.id, write(), 5, plus(1))).toMatchObject({ kind: 'stale' });
      const updated = await store.taxIdentities.put(o.id, write({ businessType: 'EXEMPT', tradeName: 'Studio', activity: 'LIBERAL_PROFESSION', answered: { at: plus(2), userId: user.id } }), 1, plus(2));
      expect(updated).toMatchObject({ kind: 'updated', record: { businessType: 'EXEMPT', tradeName: 'Studio', activity: 'LIBERAL_PROFESSION', idNumberLast4: '6782', version: 2, answeredAt: T0 } });
      const cleared = await store.taxIdentities.put(o.id, write({ sealed: { idNumberSealed: null, idNumberDigest: null, idNumberLast4: null } }), 2, plus(3));
      expect(cleared).toMatchObject({ kind: 'updated', record: { idNumberSealed: null, idNumberLast4: null, version: 3 } });
      const other = await owner(store);
      expect(await store.taxIdentities.put(other.organization.id, write(), 1, plus(1))).toEqual({ kind: 'not_found' });
    });

    it('Later and seen stamp without a version change, creating the row when absent; statesOf reads both stamps', async () => {
      const store = await makeStore();
      const { user, organization: o } = await owner(store);
      expect((await store.taxIdentities.markLater(o.id, T0)).laterAt).toEqual(T0);
      expect(await store.taxIdentities.markOwnerSeen(o.id, plus(1))).toMatchObject({ ownerSeenAt: plus(1), laterAt: T0, version: 1 });
      const states = await store.taxIdentities.statesOf([o.id, user.id]);
      expect(states.get(o.id)).toEqual({ answeredAt: null, laterAt: T0, businessType: null, incomeTaxTrack: null });
      expect(states.has(user.id)).toBe(false);
      expect((await store.taxIdentities.statesOf([])).size).toBe(0);
      await store.taxIdentities.put(o.id, write({ businessType: 'EXEMPT', incomeTaxTrack: 'SMALL_BUSINESS', answered: { at: plus(2), userId: user.id } }), 1, plus(2));
      expect((await store.taxIdentities.statesOf([o.id])).get(o.id)).toEqual({ answeredAt: plus(2), laterAt: T0, businessType: 'EXEMPT', incomeTaxTrack: 'SMALL_BUSINESS' });
    });

    it('a write sets the issuer details’ legal name and dealer type (a partnership as LICENSED), their version up', async () => {
      const store = await makeStore();
      const { organization: o } = await owner(store);
      await store.issuing.putIssuer(o.id, { ...ISSUER, legalName: 'Haddad', vatId: '123456782', dealerType: 'LICENSED' }, null, T0);
      const identity = (await store.taxIdentities.get(o.id))!;
      expect(identity).toMatchObject({ legalName: 'Haddad', businessType: 'LICENSED', version: 1, answeredAt: T0, fieldChanges: { legalName: { by: 'OWNER' }, businessType: { by: 'OWNER' } } });
      await store.taxIdentities.put(o.id, write({ ...identity, legalName: 'Haddad & Sons', businessType: 'PARTNERSHIP', answered: null }), 1, plus(1));
      expect(await store.issuing.getIssuer(o.id)).toMatchObject({ legalName: 'Haddad & Sons', dealerType: 'LICENSED', version: 2 });
      // The same name and type again leaves the issuer details as they are.
      await store.taxIdentities.put(o.id, write({ legalName: 'Haddad & Sons', businessType: 'PARTNERSHIP' }), 2, plus(2));
      expect((await store.issuing.getIssuer(o.id))!.version).toBe(2);
    });

    it('an issuer save syncs the identity: a partnership saved as LICENSED stays; a company gets the COMPANY track; no change, no version', async () => {
      const store = await makeStore();
      const { organization: o } = await owner(store);
      await store.taxIdentities.put(o.id, write({ legalName: 'Haddad', businessType: 'PARTNERSHIP' }), null, T0);
      await store.issuing.putIssuer(o.id, { ...ISSUER, legalName: 'Haddad', vatId: '123456782', dealerType: 'LICENSED' }, null, plus(1));
      expect(await store.taxIdentities.get(o.id)).toMatchObject({ businessType: 'PARTNERSHIP', version: 1 });
      await store.issuing.putIssuer(o.id, { ...ISSUER, legalName: 'Haddad Ltd', vatId: '515251312', dealerType: 'COMPANY' }, 1, plus(2));
      const synced = (await store.taxIdentities.get(o.id))!;
      expect(synced).toMatchObject({ legalName: 'Haddad Ltd', businessType: 'COMPANY', incomeTaxTrack: 'COMPANY', version: 2 });
      expect(synced.fieldChanges.businessType).toEqual({ at: plus(2).toISOString(), by: 'OWNER' });
    });

    it('a personal profile’s issuer save writes no identity', async () => {
      const store = await makeStore();
      const { user } = await owner(store);
      const personal = (await store.organizations.list()).find((org) => org.personalOwnerUserId === user.id)!;
      await store.issuing.putIssuer(personal.id, { ...ISSUER, legalName: 'Me', vatId: '123456782', dealerType: 'EXEMPT' }, null, T0);
      expect(await store.taxIdentities.get(personal.id)).toBeNull();
    });

    it('the ID backfill lists rows with neither ID nor company number whose issuer number is a person’s, and writes only those', async () => {
      const store = await makeStore();
      const person = await owner(store);
      const company = await owner(store);
      await store.issuing.putIssuer(person.organization.id, { ...ISSUER, legalName: 'Haddad', vatId: '123456782', dealerType: 'EXEMPT' }, null, T0);
      await store.issuing.putIssuer(company.organization.id, { ...ISSUER, legalName: 'Haddad Ltd', vatId: '515251312', dealerType: 'COMPANY' }, null, T0);
      const ids = new Set([person.organization.id, company.organization.id]);
      const listed = (await store.taxIdentities.listIdBackfill(null, 10_000)).filter((r) => ids.has(r.organizationId));
      expect(listed).toEqual([{ organizationId: person.organization.id, vatId: '123456782' }]);
      const sealed = { idNumberSealed: 'v1.x', idNumberDigest: 'e'.repeat(64), idNumberLast4: '6782' };
      expect(await store.taxIdentities.setBackfilledId(person.organization.id, sealed, plus(1))).toBe(true);
      expect(await store.taxIdentities.setBackfilledId(person.organization.id, sealed, plus(2))).toBe(false);
      expect((await store.taxIdentities.listIdBackfill(null, 10_000)).some((r) => ids.has(r.organizationId))).toBe(false);
    });

    it('VAT periods read the identity’s business type first (a partnership as LICENSED), the issuer’s after', async () => {
      const store = await makeStore();
      const a = await owner(store);
      const b = await owner(store);
      await store.taxIdentities.put(a.organization.id, write({ businessType: 'PARTNERSHIP' }), null, T0);
      await store.issuing.putIssuer(b.organization.id, { ...ISSUER, legalName: 'B', vatId: '123456782', dealerType: 'EXEMPT' }, null, T0);
      const views = await store.vatPeriods.viewsOf([a.organization.id, b.organization.id]);
      expect(views.get(a.organization.id)!.dealerType).toBe('LICENSED');
      expect(views.get(b.organization.id)!.dealerType).toBe('EXEMPT');
    });

    it('the profile purge removes the identity', async () => {
      const store = await makeStore();
      const { user, organization: o } = await owner(store);
      await store.taxIdentities.put(o.id, write({ businessType: 'LICENSED', answered: { at: T0, userId: user.id } }), null, T0);
      const session = await store.sessions.create({ userId: user.id, tokenDigest: `${unique()}${unique()}`.padEnd(64, '0'), kind: 'cookie', at: T0, idleExpiresAt: plus(86_400_000), absoluteExpiresAt: plus(86_400_000), userAgent: null });
      await store.users.requestClosure({ userId: user.id, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = plus(GRACE_MS + 1000);
      await store.accountPurge.claim(user.id, due);
      expect((await store.accountPurge.purge(user.id, due))?.deleteProfileIds).toContain(o.id);
      expect(await store.taxIdentities.get(o.id)).toBeNull();
    });
  });
}
