import { describe, expect, it } from 'vitest';
import { defaultBusinessBrand } from '../../business-brand/defaults.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { BrandPackRecord, IssuerDetailsInput, IssuerDetailsRecord } from '../../repositories/ports.js';
import { importedStyle, planBrandImport, runImportBrandPack } from '../import-brand-pack.js';

/** MUT-1883 (ADR-542 d5): the one-time brand-pack import: its plan per field, the dry run, and the write. */

const AT = new Date('2026-12-17T10:00:00Z');

const pack = (organizationId: string, over: Partial<BrandPackRecord> = {}): BrandPackRecord => ({
  organizationId,
  version: new Date('2026-12-01T00:00:00Z'),
  firmName: 'Sader Law Office',
  address: 'Main St 1, Nazareth',
  phone: '0501234567',
  email: 'office@sader.law',
  website: null,
  footerNote: 'Thank you.',
  footerTooLong: false,
  documentStyle: 'MODERN',
  signatoryName: 'Basel Sader',
  links: { brand: 'https://m.app/b', invoicing: 'https://m.app/i' },
  locales: [
    { locale: 'ar', firmName: 'مكتب صادر', address: 'الناصرة' },
    { locale: 'he', firmName: 'משרד סאדר', address: null },
  ],
  updatedAt: new Date('2026-12-01T00:00:00Z'),
  ...over,
});

const ISSUER: IssuerDetailsInput = {
  legalName: 'Sader Law Ltd',
  vatId: '515251312',
  vatIdScheme: 'IL',
  country: 'IL',
  dealerType: 'COMPANY',
  address: 'Main St 1',
  city: 'Nazareth',
  phone: null,
  email: 'old@sader.law',
  website: 'https://sader.law',
  pricesIncludeVat: false,
  ink: 'BLACK',
  documentStyle: 'PROFESSIONAL',
  defaultLanguage: 'he',
  paymentTermsDays: 30,
  bankDetails: 'Bank 12',
  footerNote: null,
  offerAfterSave: true,
  defaultDocumentsPreference: 'TAX_INVOICE_RECEIPT' as IssuerDetailsInput['defaultDocumentsPreference'],
  offerSendAfterIssue: false,
  accent: null,
  signLine: false,
  signerName: null,
};

describe('importedStyle (D2)', () => {
  it('maps Malafat’s styles, keeps MTB3A’s, drops anything else', () => {
    expect(importedStyle('classic')).toBe('PROFESSIONAL');
    expect(importedStyle('modern')).toBe('MODERN');
    expect(importedStyle('prestige')).toBe('PROFESSIONAL');
    expect(importedStyle('MINIMAL')).toBe('MINIMAL');
    expect(importedStyle('baroque')).toBeNull();
    expect(importedStyle(null)).toBeNull();
  });
});

describe('planBrandImport', () => {
  const issuer = { ...ISSUER, organizationId: 'org', version: 4, createdAt: AT, updatedAt: AT } as IssuerDetailsRecord;

  it('writes what the pack printed, per field, and only what differs', () => {
    const plan = planBrandImport(pack('org'), issuer, defaultBusinessBrand('org', 'he'));
    expect(plan.issuer).toEqual([
      { field: 'phone', pack: '0501234567', current: null, writes: '0501234567' },
      { field: 'email', pack: 'office@sader.law', current: 'old@sader.law', writes: 'office@sader.law' },
      { field: 'website', pack: null, current: 'https://sader.law', writes: null },
      { field: 'footerNote', pack: 'Thank you.', current: null, writes: 'Thank you.' },
      { field: 'documentStyle', pack: 'MODERN', current: 'PROFESSIONAL', writes: 'MODERN' },
      { field: 'signerName', pack: 'Basel Sader', current: null, writes: 'Basel Sader' },
    ]);
    expect(plan.issuerWrites).toEqual({ phone: '0501234567', email: 'office@sader.law', website: null, footerNote: 'Thank you.', documentStyle: 'MODERN', signerName: 'Basel Sader' });
  });

  it('keeps the profile’s style and signer when the pack has none, and its taglines', () => {
    const brand = { ...defaultBusinessBrand('org', 'he'), locales: [{ locale: 'he' as const, firmName: null, address: 'הרחוב', tagline: 'עורכי דין' }] };
    const plan = planBrandImport(pack('org', { documentStyle: null, signatoryName: null }), { ...issuer, signerName: 'Rana' }, brand);
    expect(plan.issuerWrites).not.toHaveProperty('documentStyle');
    expect(plan.issuerWrites).not.toHaveProperty('signerName');
    expect(plan.nextLocales).toEqual([
      { locale: 'ar', firmName: 'مكتب صادر', address: 'الناصرة', tagline: null },
      { locale: 'he', firmName: 'משרד סאדר', address: 'הרחוב', tagline: 'עורכי דין' },
    ]);
    expect(plan.localesChanged).toBe(true);
  });

  it('without issuer details plans no issuer write', () => {
    expect(planBrandImport(pack('org'), null, defaultBusinessBrand('org', null)).issuerWrites).toEqual({});
  });
});

describe('runImportBrandPack', () => {
  async function seeded() {
    const store = new MemoryLedgerStore();
    const { personalOrganization } = await store.users.create({ email: 'basel@sader.law', displayName: 'Basel', passwordHash: null, locale: 'ar', personal: { name: 'Sader', slug: 'sader-import', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const id = personalOrganization.id;
    await store.issuing.putIssuer(id, ISSUER, null, AT);
    await store.integrations.connect({ organizationId: id, provider: 'MALAFAT', externalTenantId: `t-${id}`, displayName: 'Sader', connectedByApiKeyId: null, at: AT });
    store.seedBrandPack(pack(id));
    const lines: string[] = [];
    const deps = { store, now: () => AT, out: (l: string) => lines.push(l), err: (l: string) => lines.push(`ERR ${l}`) };
    return { store, id, lines, deps };
  }

  it('a dry run prints each field and writes nothing', async () => {
    const { store, id, lines, deps } = await seeded();
    expect(await runImportBrandPack(deps, { profileId: id, apply: false })).toBe(0);
    expect(lines).toContain('[import-brand-pack] email | "office@sader.law" | "old@sader.law" | "office@sader.law"');
    expect(lines).toContain('[import-brand-pack] locales.ar.firmName | "مكتب صادر" | — | "مكتب صادر"');
    expect(lines.at(-1)).toContain('dry run');
    expect(await store.brandPacks.get(id)).not.toBeNull();
    expect((await store.issuing.getIssuer(id))?.email).toBe('old@sader.law');
  });

  it('--apply writes the issuer fields and the locales, audits, tells partner apps and deletes the pack; again it is a no-op', async () => {
    const { store, id, lines, deps } = await seeded();
    const identity = await store.partnerEvents.businessIdentityVersion(id);
    expect(await runImportBrandPack(deps, { profileId: id, apply: true })).toBe(0);
    expect(await store.issuing.getIssuer(id)).toMatchObject({ phone: '0501234567', email: 'office@sader.law', website: null, footerNote: 'Thank you.', documentStyle: 'MODERN', signerName: 'Basel Sader', bankDetails: 'Bank 12', version: 2 });
    expect((await store.businessBrand.get(id))?.locales).toEqual([
      { locale: 'ar', firmName: 'مكتب صادر', address: 'الناصرة', tagline: null },
      { locale: 'he', firmName: 'משרד סאדר', address: null, tagline: null },
    ]);
    expect(await store.brandPacks.get(id)).toBeNull();
    // Malafat's link templates outlive the pack, on the profile's Malafat connection.
    expect(await store.integrations.fixLinksOf(id, 'MALAFAT')).toEqual({ brand: 'https://m.app/b', invoicing: 'https://m.app/i' });
    expect(await store.partnerEvents.businessIdentityVersion(id)).toBe(identity + 1);
    const audit = (await store.audit.listByOrganization(id, 20)).filter((r) => r.action === 'issuer_details.brand_imported');
    expect(audit).toEqual([expect.objectContaining({ actorType: 'SYSTEM', metadata: { fields: ['phone', 'email', 'website', 'footerNote', 'documentStyle', 'signerName', 'locales'], packVersion: '2026-12-01T00:00:00.000Z' } })]);
    expect(lines.at(-1)).toContain('the brand pack is deleted');
    expect(await runImportBrandPack(deps, { profileId: id, apply: true })).toBe(0);
    expect(lines.at(-1)).toContain('nothing to import');
  });

  it('refuses a profile id that is not a uuid (2) and an unknown profile (1)', async () => {
    const { deps } = await seeded();
    expect(await runImportBrandPack(deps, { profileId: 'sader', apply: false })).toBe(2);
    expect(await runImportBrandPack(deps, { profileId: '00000000-0000-4000-8000-000000000000', apply: false })).toBe(1);
  });
});
