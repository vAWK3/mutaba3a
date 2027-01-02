import { describe, expect, it } from 'vitest';
import { defaultBusinessBrand } from '../../business-brand/defaults.js';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-1883 (ADR-542) contract, in memory and on Postgres: the business profile's brand (save with its version, the
 * locales replaced, the audit row, the business identity version moved in the same write) and a kept brand pack's
 * removal (the import script's last step). The Postgres store is shared with other suites, so each check reads only
 * what it wrote.
 */
export function describeBusinessBrandStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(1990, 4, 5, 8, minute));

  async function profile(store: LedgerStore) {
    const { personalOrganization } = await store.users.create({ email: `t-${unique()}@brand.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    return personalOrganization.id;
  }

  describe(`${name} business brand store (MUT-1883)`, () => {
    it('saves with the version it read, replaces the locales, writes the audit row and moves the business identity version', async () => {
      const store = await makeStore();
      const organizationId = await profile(store);
      expect(await store.businessBrand.get(organizationId)).toBeNull();
      const identity = await store.partnerEvents.businessIdentityVersion(organizationId);
      const brand = { ...defaultBusinessBrand(organizationId, 'he'), brandColor: '#112233', locales: [{ locale: 'he' as const, firmName: 'חדאד', address: null, tagline: 'עיצוב' }] };
      const audit = [{ organizationId, actorType: 'SYSTEM' as const, actorId: null, action: 'business_brand.saved', entityType: 'business_brand', entityId: organizationId, metadata: { fields: ['brandColor'] }, requestId: null }];
      const first = await store.businessBrand.save({ brand, expectedVersion: 0, at: at(1), audit });
      expect(first).toMatchObject({ kind: 'saved', record: { version: 1, brandColor: '#112233', documentLanguages: ['he'], locales: [{ locale: 'he', firmName: 'חדאד', address: null, tagline: 'עיצוב' }], pageLayout: { pageSize: 'A4', marginLeft: 2 } } });
      expect(await store.partnerEvents.businessIdentityVersion(organizationId)).toBe(identity + 1);
      expect((await store.audit.listByOrganization(organizationId, 10)).filter((r) => r.action === 'business_brand.saved')).toHaveLength(1);
      expect(await store.businessBrand.save({ brand, expectedVersion: 0, at: at(2), audit: [] })).toEqual({ kind: 'stale', version: 1 });
      const second = await store.businessBrand.save({ brand: { ...brand, locales: [{ locale: 'ar', firmName: 'حداد', address: 'الناصرة', tagline: null }] }, expectedVersion: 1, at: at(3), audit: [] });
      expect(second).toMatchObject({ kind: 'saved', record: { version: 2, locales: [{ locale: 'ar', firmName: 'حداد' }] } });
      expect((await store.businessBrand.get(organizationId))?.locales).toHaveLength(1);
      expect(await store.businessBrand.changed(organizationId, at(4))).toBe(identity + 3);
    });

    it('stores whether the page layout was customised (MUT-2298), false when never saved', async () => {
      const store = await makeStore();
      const organizationId = await profile(store);
      const brand = defaultBusinessBrand(organizationId, 'ar');
      const layout = { ...brand.pageLayout, pageSize: 'LETTER' as const, marginTop: 4, bodyFont: 'Serif' };
      expect(await store.businessBrand.save({ brand, expectedVersion: 0, at: at(1), audit: [] })).toMatchObject({ kind: 'saved', record: { pageLayoutCustomised: false } });
      expect(await store.businessBrand.save({ brand: { ...brand, pageLayout: layout, pageLayoutCustomised: true }, expectedVersion: 1, at: at(2), audit: [] })).toMatchObject({ kind: 'saved', record: { pageLayout: layout, pageLayoutCustomised: true } });
      expect(await store.businessBrand.get(organizationId)).toMatchObject({ pageLayout: layout, pageLayoutCustomised: true });
      await store.businessBrand.save({ brand, expectedVersion: 2, at: at(3), audit: [] });
      expect(await store.businessBrand.get(organizationId)).toMatchObject({ pageLayout: brand.pageLayout, pageLayoutCustomised: false });
    });

    it('keeps Malafat’s link templates on the profile’s Malafat connection', async () => {
      const store = await makeStore();
      const organizationId = await profile(store);
      expect(await store.integrations.fixLinksOf(organizationId, 'MALAFAT')).toBeNull();
      const integration = await store.integrations.connect({ organizationId, provider: 'MALAFAT', externalTenantId: `t-${unique()}`, displayName: 'Sader', connectedByApiKeyId: null, at: at(1) });
      const links = { brand: 'https://m.app/b?tab={tab}', invoicing: 'https://m.app/i?f={field}' };
      expect(await store.integrations.setFixLinks({ id: integration.id, links, at: at(2) })).toBe(true);
      expect(await store.integrations.fixLinksOf(organizationId, 'MALAFAT')).toEqual(links);
      expect(await store.integrations.fixLinksOf(organizationId, 'MTHOOL')).toBeNull();
    });

    const DETAILS = { legalName: 'Rana Haddad', vatId: '123456782', vatIdScheme: 'IL_VAT', country: 'IL', dealerType: 'LICENSED' as const, address: null, city: null, phone: null, email: null, website: null, pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, defaultDocumentsPreference: 'ON_PAYMENT' as const, accent: null, signLine: false, signerName: null };
    const none = { phone: null, email: null, website: null };

    it('holds the contacts until the details exist; the create takes them where it sends none and clears them (MUT-2791)', async () => {
      const store = await makeStore();
      const organizationId = await profile(store);
      expect(await store.issuing.getHeldContacts(organizationId)).toEqual(none);
      const identity = await store.partnerEvents.businessIdentityVersion(organizationId);
      expect(await store.issuing.holdContacts(organizationId, { phone: ' 04-1 ', email: 'a@b.ps' }, at(1))).toEqual({ kind: 'held', contacts: { phone: '04-1', email: 'a@b.ps', website: null }, changed: ['email', 'phone'] });
      expect(await store.issuing.holdContacts(organizationId, { website: 'https://b.ps', email: null }, at(2))).toMatchObject({ changed: ['email', 'website'] });
      expect(await store.issuing.holdContacts(organizationId, { phone: '04-1' }, at(3))).toMatchObject({ changed: [] });
      expect(await store.partnerEvents.businessIdentityVersion(organizationId)).toBe(identity + 2);
      const created = await store.issuing.putIssuer(organizationId, { ...DETAILS, email: 'own@b.ps' }, null, at(4));
      expect(created).toMatchObject({ kind: 'created', record: { phone: '04-1', email: 'own@b.ps', website: 'https://b.ps' } });
      expect(await store.issuing.getHeldContacts(organizationId)).toEqual(none);
      expect(await store.issuing.holdContacts(organizationId, { phone: '9' }, at(5))).toEqual({ kind: 'issuer_exists', version: 1 });
      expect((await store.issuing.getIssuer(organizationId))?.phone).toBe('04-1');
      // An update is taken as sent: a cleared contact stays cleared.
      expect(await store.issuing.putIssuer(organizationId, DETAILS, 1, at(6))).toMatchObject({ kind: 'updated', record: none });
    });

    it('a contact held while the details are being created is taken by them or refused, never left behind (MUT-2791)', async () => {
      const store = await makeStore();
      const organizationId = await profile(store);
      const [held] = await Promise.all([store.issuing.holdContacts(organizationId, { phone: '04-2' }, at(1)), store.issuing.putIssuer(organizationId, DETAILS, null, at(1))]);
      expect((await store.issuing.getIssuer(organizationId))?.phone).toBe(held.kind === 'held' ? '04-2' : null);
      expect(await store.issuing.getHeldContacts(organizationId)).toEqual(none);
    });

    it('holds the letterhead until the details exist; the create takes what it does not send itself and clears it (MUT-2898)', async () => {
      const store = await makeStore();
      const [a, b] = [await profile(store), await profile(store)];
      const empty = { documentStyle: null, signerName: null };
      expect(await store.issuing.getHeldLetterhead(a)).toEqual(empty);
      for (const id of [a, b]) expect(await store.issuing.holdLetterhead(id, { documentStyle: 'MODERN', signerName: 'Rana' })).toBe('held');
      expect(await store.issuing.getHeldLetterhead(a)).toEqual({ documentStyle: 'MODERN', signerName: 'Rana' });
      expect(await store.issuing.putIssuer(a, DETAILS, null, at(1))).toMatchObject({ kind: 'created', record: { documentStyle: 'MODERN', signerName: 'Rana' } });
      expect(await store.issuing.putIssuer(b, { ...DETAILS, documentStyle: 'MINIMAL', signerName: 'Sent' }, null, at(1))).toMatchObject({ kind: 'created', record: { documentStyle: 'MINIMAL', signerName: 'Sent' } });
      for (const id of [a, b]) expect(await store.issuing.getHeldLetterhead(id)).toEqual(empty);
      expect(await store.issuing.holdLetterhead(a, { documentStyle: 'MINIMAL', signerName: null })).toBe('issuer_exists');
      expect(await store.issuing.putIssuer(a, DETAILS, 1, at(2))).toMatchObject({ kind: 'updated', record: { documentStyle: 'PROFESSIONAL', signerName: null } });
    });

    it('brandPacks.remove answers false when there is none', async () => {
      const store = await makeStore();
      expect(await store.brandPacks.remove(await profile(store))).toBe(false);
    });
  });
}
