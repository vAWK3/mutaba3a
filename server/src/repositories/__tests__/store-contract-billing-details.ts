import { describe, expect, it } from 'vitest';
import type { BillingDetailsInput } from '../../billing-details/records.js';
import { composeDocument } from '../../issuing/compose.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import type { IssueDocumentInput, LedgerStore } from '../ports.js';

/** MUT-2418 (ADR-785) storage contract: a business's billing details, and the country the first document locks. */
export function describeLedgerStoreBillingDetailsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (s: number) => new Date(Date.UTC(2026, 11, 29, 10, 0, s));
  const USER = '7c0f4c2e-7c56-4a55-9d0c-0c6a6f0b2418';
  const UK: BillingDetailsInput = { legalName: 'Olive Ltd', addressLine1: '1 High St', city: 'Leeds', postalCode: 'LS1 1AA', country: 'GB', taxNumber: 'GB 12' };

  async function world() {
    const store = await makeStore();
    const org = async (label: string) => (await store.organizations.create({ name: label, slug: `${label}-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
    const [a, b] = [await org('a'), await org('b')];
    const save = (organizationId: string, details: BillingDetailsInput, expectedVersion: number, s: number) => store.billingDetails.save({ organizationId, details, expectedVersion, userId: USER, at: at(s) });
    const issue = async (organizationId: string, s: number, jurisdiction = 'IL') => {
      const customer = await store.customers.create({ organizationId, name: 'Acme', email: null, phone: null, notes: null, vatTreatment: 'STANDARD_RATED' }, at(s));
      return store.issuing.issue({ ...document(organizationId, customer.id), jurisdiction }, at(s));
    };
    return { store, a, b, save, issue };
  }

  const document = (organizationId: string, customerId: string): IssueDocumentInput => ({
    organizationId, docType: 'PAYMENT_REQUEST', documentDate: '2026-12-29', currency: 'ILS',
    composed: composeDocument({ pack: IL_PACK, docType: 'PAYMENT_REQUEST', currency: 'ILS', documentDate: '2026-12-29', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: 'Work', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 100_000n, discountMinor: 0n }] } as never),
    issuer: { legalName: 'Olive', vatId: '123456782', dealerType: 'COMPANY' }, customerId, customer: { name: 'Acme' }, language: 'he', style: 'PROFESSIONAL', ink: 'BLACK', notes: null,
    dueDate: '2027-01-29', originalId: null, payment: null, appliesToDocumentId: null, fromEntry: null, allocationNumber: null, titlePrefix: 'x', coreVersion: '1.0.0', jurisdiction: 'IL', jurisdictionPackVersion: '1.0.0',
    createdByUserId: USER, requestKey: `key-${unique()}`, requestId: null,
  });

  describe(`${name} LedgerStore billing details contract (MUT-2418)`, () => {
    it('is null until saved; a save confirms, inside its business only, at the version read', async () => {
      const { store, a, b, save } = await world();
      expect(await store.billingDetails.get(a)).toBeNull();
      expect(await save(a, UK, 3, 1)).toEqual({ kind: 'stale', record: null });
      const first = await save(a, UK, 0, 1);
      expect(first).toEqual({ kind: 'saved', record: { organizationId: a, ...UK, confirmedAt: at(1), confirmedByUserId: USER, countryLockedAt: null, version: 1, createdAt: at(1), updatedAt: at(1) } });
      expect(await store.billingDetails.get(b)).toBeNull();
      expect(await save(a, UK, 0, 2)).toMatchObject({ kind: 'stale', record: { version: 1 } });
      expect(await save(a, { ...UK, country: 'EE', taxNumber: null }, 1, 2)).toMatchObject({ kind: 'saved', record: { country: 'EE', taxNumber: null, version: 2, createdAt: at(1) } });
    });

    it('tells each connected app when the country, or that it is confirmed, changes; nothing for the rest (MUT-2438)', async () => {
      const { store, a, save } = await world();
      await store.integrations.connect({ organizationId: a, provider: 'MTHOOL', externalTenantId: `mt-${unique()}`, displayName: 'a', connectedByApiKeyId: null, at: at(0) });
      const version = () => store.partnerEvents.businessIdentityVersion(a);
      const start = await version();
      await save(a, UK, 0, 1);
      expect(await version()).toBe(start + 1);
      await save(a, { ...UK, city: 'York' }, 1, 2);
      expect(await version()).toBe(start + 1);
      await save(a, { ...UK, country: 'EE' }, 2, 3);
      expect(await version()).toBe(start + 2);
    });

    it('names the businesses that owe their details, and makes a new one with them confirmed (MUT-2420)', async () => {
      const { store, a } = await world();
      const { user } = await store.users.create({
        email: `o-${unique()}@example.test`,
        displayName: 'Owner',
        passwordHash: null,
        locale: 'en',
        personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        at: at(0),
      });
      const make = async (profileType: 'BUSINESS' | 'PERSONAL', billingDetails: BillingDetailsInput | null, s: number) => {
        const made = await store.organizations.createOwned(user.id, { name: 'x', slug: `x-${unique()}`, defaultCurrency: 'USD', timezone: 'UTC', profileType, billingDetails, at: at(s) }, 10, { actorId: user.id, requestId: null });
        if (made.kind !== 'created') throw new Error(made.kind);
        return made.organization.id;
      };
      const [owes, confirmed, personal] = [await make('BUSINESS', null, 1), await make('BUSINESS', UK, 2), await make('PERSONAL', null, 3)];
      expect(await store.billingDetails.get(confirmed)).toMatchObject({ ...UK, confirmedAt: at(2), confirmedByUserId: user.id, countryLockedAt: null, version: 1 });
      // An operator's firm (`a`) has no owner to confirm them.
      expect(await store.billingDetails.owing([a, owes, confirmed, personal])).toEqual([owes]);
      expect(await store.billingDetails.owing([])).toEqual([]);
      expect((await store.issuing.rulesFactsOf([confirmed])).get(confirmed)).toMatchObject({ country: 'GB', confirmed: true });
    });

    it('lets one of two first saves win', async () => {
      const { a, save } = await world();
      const both = await Promise.all([save(a, UK, 0, 1), save(a, { ...UK, country: 'JO' }, 0, 1)]);
      expect(both.map((r) => r.kind).sort()).toEqual(['saved', 'stale']);
    });

    it('locks the country with the first document, and nothing else', async () => {
      const { store, a, b, save, issue } = await world();
      await save(a, UK, 0, 1);
      await save(b, UK, 0, 1);
      expect((await issue(a, 2, 'GB')).kind).toBe('issued');
      expect((await issue(a, 3, 'GB')).kind).toBe('issued');
      expect(await store.billingDetails.get(a)).toMatchObject({ countryLockedAt: at(2), version: 1 });
      expect(await store.billingDetails.get(b)).toMatchObject({ countryLockedAt: null });
      expect(await save(a, { ...UK, country: 'IL' }, 1, 4)).toMatchObject({ kind: 'country_locked', record: { country: 'GB' } });
      expect(await save(a, { ...UK, city: 'York' }, 1, 5)).toMatchObject({ kind: 'saved', record: { city: 'York', country: 'GB', countryLockedAt: at(2), version: 2 } });
    });

    it('MUT-2743: a business that already issued confirms the country of its documents, no other, and it is locked', async () => {
      const { store, a, save, issue } = await world();
      expect((await issue(a, 1)).kind).toBe('issued');
      expect(await store.billingDetails.get(a)).toBeNull();
      expect(await save(a, UK, 0, 2)).toEqual({ kind: 'country_locked', record: null });
      expect(await store.billingDetails.get(a)).toBeNull();
      expect(await save(a, { ...UK, country: 'IL' }, 0, 2)).toMatchObject({ kind: 'saved', record: { country: 'IL', countryLockedAt: at(2) } });
      expect(await save(a, UK, 1, 3)).toMatchObject({ kind: 'country_locked' });
    });

    it('MUT-2743: a document composed for another country than the one confirmed meanwhile is refused, no number taken', async () => {
      const { store, a, save, issue } = await world();
      await save(a, UK, 0, 1);
      expect(await issue(a, 2)).toEqual({ kind: 'country_changed', country: 'GB' });
      expect(await store.billingDetails.get(a)).toMatchObject({ countryLockedAt: null });
      const done = await issue(a, 3, 'GB');
      expect(done).toMatchObject({ kind: 'issued', document: { number: 1, jurisdiction: 'GB' } });
    });

    it('MUT-2743: confirming a country while a document goes out never leaves the two apart', async () => {
      for (let round = 0; round < 5; round += 1) {
        const { store, a, save, issue } = await world();
        const [saved, issued] = await Promise.all([save(a, UK, 0, 1), issue(a, 1)]);
        expect([saved.kind, issued.kind]).toSatisfy((kinds: string[]) => ['saved,country_changed', 'country_locked,issued'].includes(kinds.join()));
        expect((await store.billingDetails.get(a))?.country ?? 'IL').toBe(issued.kind === 'issued' ? 'IL' : 'GB');
      }
    });
  });
}
