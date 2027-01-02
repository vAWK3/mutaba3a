import { describe, expect, it } from 'vitest';
import { brandedIssuer, hasContact, lockedItems, missingItems, withFixUrls, type MissingItem } from '../malafat-brand.js';
import { assertUnchanged, brandImportPending, brandingInMtb3a, managedInMalafat } from '../managed-by.js';
import type { BrandPackRecord, IssuerDetailsRecord } from '../../repositories/ports.js';

/** MUT-1883 (ADR-542, D4): the contact rule, where each missing item is fixed, and the flipped lock's refusals. */

const issuer = (over: Partial<IssuerDetailsRecord> = {}) => ({ legalName: 'Sader', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: null, email: null, website: null, defaultLanguage: 'he', documentStyle: 'PROFESSIONAL', signerName: null, footerNote: null, ...over }) as unknown as IssuerDetailsRecord;
const pack = (over: Partial<BrandPackRecord> = {}) => ({ organizationId: 'org', firmName: 'Sader', address: 'Main St 1', phone: '050', email: null, website: null, footerNote: null, footerTooLong: false, documentStyle: null, signatoryName: null, links: { brand: 'https://m.app/b?tab={tab}&f={field}', invoicing: 'https://m.app/i?f={field}' }, locales: [], ...over }) as unknown as BrandPackRecord;
const answered = { numberingAnsweredAt: new Date() };

describe('hasContact (D4, MUT-1617’s rule for every profile)', () => {
  it('needs a phone or an email; a website alone does not count; blanks do not count', () => {
    expect(hasContact(null)).toBe(false);
    expect(hasContact({ phone: ' ', email: null })).toBe(false);
    expect(hasContact({ phone: null, email: null, website: 'https://x.example' } as never)).toBe(false);
    expect(hasContact({ phone: null, email: 'a@b.co' })).toBe(true);
  });
});

describe('missingItems', () => {
  it('names contact (brand, required, fixed in MTB3A) when the details carry none', () => {
    expect(missingItems(issuer(), answered, null, 'he')).toEqual([{ item: 'contact', source: 'brand', required: true, fixIn: 'MTB3A' }]);
    expect(missingItems(issuer({ email: 'a@b.c' }), answered, null, 'he')).toEqual([]);
  });

  it('reads the kept pack’s contacts while it exists', () => {
    expect(missingItems(issuer(), answered, pack(), 'he')).toEqual([]);
    expect(missingItems(issuer({ phone: '050' }), answered, pack({ phone: null }), 'he').map((i) => i.item)).toEqual(['contact']);
  });

  it('without a pack, the address is the details’ own', () => {
    expect(missingItems(issuer({ address: null, phone: '050' }), answered, null, 'he').map((i) => i.item)).toEqual(['address']);
  });

  it('marks Malafat’s invoicing items fixIn MALAFAT and the tax identity MTB3A', () => {
    const items = missingItems(issuer({ vatId: '', dealerType: null, phone: '050' } as unknown as Partial<IssuerDetailsRecord>), null, null, 'he', ['legalName']);
    expect(items.map((i) => [i.item, i.fixIn])).toEqual([
      ['vatId', 'MALAFAT'],
      ['dealerType', 'MALAFAT'],
      ['numbering', 'MALAFAT'],
      ['taxIdentity', 'MTB3A'],
    ]);
  });

  it('with one business identity, the VAT number and dealer type are Business details’: fixIn MTB3A; numbering stays Malafat’s', () => {
    const items = missingItems(issuer({ vatId: '', dealerType: null, phone: '050' } as unknown as Partial<IssuerDetailsRecord>), null, null, 'he', [], true);
    expect(items.map((i) => [i.item, i.fixIn])).toEqual([
      ['vatId', 'MTB3A'],
      ['dealerType', 'MTB3A'],
      ['numbering', 'MALAFAT'],
    ]);
  });

  it('a website alone is still a missing contact', () => {
    expect(missingItems(issuer({ website: 'https://s.law' }), answered, null, 'he').map((i) => i.item)).toEqual(['contact']);
  });
});

describe('withFixUrls', () => {
  const items: MissingItem[] = [
    { item: 'address', source: 'brand', required: true, fixIn: 'MTB3A' },
    { item: 'contact', source: 'brand', required: true, fixIn: 'MTB3A' },
    { item: 'footer', source: 'brand', required: false, fixIn: 'MTB3A' },
    { item: 'numbering', source: 'invoicing', required: true, fixIn: 'MALAFAT' },
  ];
  const base = { malafat: pack().links, partner: true, returnTo: null, portalOrigin: 'https://portal.test', profileId: 'p-1' };

  it('links MTB3A items to the portal page and Malafat items to Malafat’s field', () => {
    expect(withFixUrls(items, base).map((i) => i.fixUrl)).toEqual([
      'https://portal.test/p/p-1/profiles/p-1/business',
      'https://portal.test/p/p-1/profiles/p-1/brand?tab=identity',
      'https://portal.test/p/p-1/profiles/p-1/brand?tab=documents',
      'https://m.app/i?f=numbering',
    ]);
  });

  it('links vatId and dealerType fixed in MTB3A to Business details', () => {
    const mtb3a: MissingItem[] = [
      { item: 'vatId', source: 'invoicing', required: true, fixIn: 'MTB3A' },
      { item: 'dealerType', source: 'invoicing', required: true, fixIn: 'MTB3A' },
    ];
    expect(withFixUrls(mtb3a, base).map((i) => i.fixUrl)).toEqual(['https://portal.test/p/p-1/profiles/p-1/business', 'https://portal.test/p/p-1/profiles/p-1/business']);
  });

  it('a Malafat item keeps its link from the connection’s templates once the pack is gone', () => {
    const kept = withFixUrls([{ item: 'numbering', source: 'invoicing', required: true, fixIn: 'MALAFAT' }], { ...base, malafat: { brand: 'https://m.app/b', invoicing: 'https://m.app/settings/invoicing?focus={field}' } });
    expect(kept[0]?.fixUrl).toBe('https://m.app/settings/invoicing?focus=numbering');
  });

  it('gives a non-Partner the MTB3A links only', () => {
    expect(withFixUrls(items, { ...base, partner: false }).map((i) => i.fixUrl ?? null)).toEqual([expect.any(String), expect.any(String), expect.any(String), null]);
  });

  it('without PORTAL_ORIGIN keeps fixIn and drops the MTB3A fixUrl; without Malafat links drops Malafat’s', () => {
    const bare = withFixUrls(items, { ...base, portalOrigin: null, malafat: null });
    expect(bare).toEqual(items);
  });
});

describe('brandedIssuer', () => {
  it('lays a kept pack’s contacts over the details, and nothing without one', () => {
    expect(brandedIssuer(issuer(), null, 'he')).toEqual(issuer());
    expect(brandedIssuer(issuer(), pack({ email: 'o@s.law' }), 'he', true)).toMatchObject({ phone: '050', email: 'o@s.law', address: 'Main St 1' });
  });
});

describe('the lock’s refusals', () => {
  it('assertUnchanged refuses the first changed field with the refusal given; empty strings count as null', () => {
    expect(() => assertUnchanged({ phone: '' }, { phone: null }, brandingInMtb3a)).not.toThrow();
    expect(() => assertUnchanged({ phone: '1', email: undefined }, { phone: '2' }, brandingInMtb3a)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED', details: { field: 'phone', reason: 'BRANDING_IN_MTB3A' } }));
    expect(() => assertUnchanged({ vatId: '9' }, null, (f) => managedInMalafat(f))).toThrow(expect.objectContaining({ code: 'CONFLICT', details: { reason: 'MANAGED_IN_MALAFAT', field: 'vatId' } }));
    expect(brandImportPending('logo')).toMatchObject({ code: 'CONFLICT', details: { reason: 'BRAND_IMPORT_PENDING', field: 'logo' } });
  });
});

describe('someone who can’t change the printed details (MUT-2913)', () => {
  const base = { malafat: pack().links, partner: true, returnTo: null, portalOrigin: 'https://portal.test', profileId: 'p-1' };
  const items: MissingItem[] = (['firmName', 'taxIdentity', 'vatId', 'dealerType', 'address', 'contact'] as const).map((item) => ({ item, source: 'brand', required: true, fixIn: 'MTB3A' }));

  it('gets no link to Business details for the printed items, and keeps the others', () => {
    const out = lockedItems(withFixUrls(items, base));
    expect(out.map((i) => [i.item, i.fixIn, Boolean(i.fixUrl)])).toEqual([
      ['firmName', 'MALAFAT', false],
      ['taxIdentity', 'MALAFAT', false],
      ['vatId', 'MALAFAT', false],
      ['dealerType', 'MALAFAT', false],
      ['address', 'MTB3A', true],
      ['contact', 'MTB3A', true],
    ]);
  });
});
