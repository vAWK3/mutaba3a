import { describe, expect, it } from 'vitest';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/** MUT-1621: a customer is a Person or a Business; a business has a contact name printed "Attn"; the send-after-issue setting. */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function invoicing(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  return { owner, profileId, on };
}

const create = (h: AccountantHarness, on: Record<string, string>, body: Record<string, unknown>) => h.app.request('/v1/customers', json(body, { ...on, ...idem() }));
const textOf = async (res: Response) => pageText((await inspectPdf(new Uint8Array(await res.arrayBuffer()))).pages[0]!).replace(/\s+/g, '');

describe('customer kind and contact name (MUT-1621)', () => {
  it('a customer is a PERSON with no contact unless said otherwise', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    expect(await read(await create(h, w.on, { name: 'Dana' }))).toMatchObject({ kind: 'PERSON', contactName: null });
  });

  it('creates a BUSINESS with a contact name; a PERSON with one is 422 FIELD_NOT_FOR_KIND', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    expect(await read(await create(h, w.on, { name: 'Acme Ltd', kind: 'BUSINESS', contactName: 'Dana Levi' }))).toMatchObject({ kind: 'BUSINESS', contactName: 'Dana Levi' });
    const refused = await create(h, w.on, { name: 'Dana', contactName: 'Dana Levi' });
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ field: 'contactName', reason: 'FIELD_NOT_FOR_KIND' });
  });

  it('patches kind and contact name with If-Match; switching to PERSON clears the contact; a contact on a PERSON is refused', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const c = await read(await create(h, w.on, { name: 'Acme Ltd', kind: 'BUSINESS', contactName: 'Dana Levi' }));
    const renamed = await h.app.request(`/v1/customers/${c.id}`, json({ contactName: 'Omar Haddad' }, { ...w.on, 'if-match': String(c.version) }, 'PATCH'));
    expect(await read(renamed)).toMatchObject({ kind: 'BUSINESS', contactName: 'Omar Haddad', version: c.version + 1 });
    const cleared = await h.app.request(`/v1/customers/${c.id}`, json({ contactName: null }, { ...w.on, 'if-match': String(c.version + 1) }, 'PATCH'));
    expect(await read(cleared)).toMatchObject({ contactName: null });
    const withContact = await h.app.request(`/v1/customers/${c.id}`, json({ contactName: 'Dana' }, { ...w.on, 'if-match': String(c.version + 2) }, 'PATCH'));
    expect(withContact.status).toBe(200);
    const toPerson = await h.app.request(`/v1/customers/${c.id}`, json({ kind: 'PERSON' }, { ...w.on, 'if-match': String(c.version + 3) }, 'PATCH'));
    expect(await read(toPerson)).toMatchObject({ kind: 'PERSON', contactName: null });
    const refused = await h.app.request(`/v1/customers/${c.id}`, json({ contactName: 'Dana' }, { ...w.on, 'if-match': String(c.version + 4) }, 'PATCH'));
    expect(refused.status).toBe(422);
    const stale = await h.app.request(`/v1/customers/${c.id}`, json({ kind: 'BUSINESS' }, { ...w.on, 'if-match': '1' }, 'PATCH'));
    expect(stale.status).toBe(409);
  });

  it('prints «Attn» under the customer name in he, ar and en, and nothing when there is no contact', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const business = await read(await create(h, w.on, { name: 'Acme Digital Ltd.', kind: 'BUSINESS', contactName: 'Dana Levi' }));
    const plain = await read(await create(h, w.on, { name: 'Plain Ltd.', kind: 'BUSINESS' }));
    const body = (customerId: string, language: string) => ({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language, customerId, lines: [{ description: 'Flutter', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] });
    const marks = { he: 'לידי', ar: 'لعناية', en: 'Attn' } as const;
    for (const language of ['he', 'ar', 'en'] as const) {
      const issued = await h.app.request('/v1/issued-documents', json(body(business.id, language), { ...w.on, ...idem() }));
      expect(issued.status, await issued.clone().text()).toBe(201);
      const doc = await read(issued);
      const pdf = await textOf(await h.app.request(`/v1/issued-documents/${doc.id}/pdf`, { headers: w.on }));
      expect(pdf, language).toContain(marks[language]);
      expect(pdf, language).toContain('DanaLevi');
    }
    const issuedPlain = await read(await h.app.request('/v1/issued-documents', json(body(plain.id, 'en'), { ...w.on, ...idem() })));
    expect(await textOf(await h.app.request(`/v1/issued-documents/${issuedPlain.id}/pdf`, { headers: w.on }))).not.toContain('Attn');
  });
});

describe('offer to email after issuing (MUT-1621)', () => {
  it('is off by default, saved by PUT /v1/issuer/defaults, kept when omitted, and read on GET /v1/issuer', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const issuer = await read(await h.app.request('/v1/issuer', { headers: w.on }));
    expect(issuer.offerSendAfterIssue).toBe(false);
    const defaults = { documentStyle: 'PROFESSIONAL', ink: 'BLACK', defaultLanguage: 'he', pricesIncludeVat: false };
    const on = await h.app.request('/v1/issuer/defaults', json({ ...defaults, offerSendAfterIssue: true }, { ...w.on, 'if-match': String(issuer.version) }, 'PUT'));
    expect(on.status, await on.clone().text()).toBe(200);
    const saved = await read(on);
    expect(saved.offerSendAfterIssue).toBe(true);
    const kept = await read(await h.app.request('/v1/issuer/defaults', json(defaults, { ...w.on, 'if-match': String(saved.version) }, 'PUT')));
    expect(kept.offerSendAfterIssue).toBe(true);
    // Saving the details keeps it too.
    const details = await read(await h.app.request('/v1/issuer', json({ ...ISSUER, city: 'Haifa' }, { ...w.on, 'if-match': String(kept.version) }, 'PUT')));
    expect(details.offerSendAfterIssue).toBe(true);
  });

  it('shows on GET /v1/me profiles only while DOCUMENT_SEND is on', async () => {
    for (const documentSend of [false, true]) {
      const h = issuingHarness({ documentSend });
      const w = await invoicing(h);
      const issuer = await read(await h.app.request('/v1/issuer', { headers: w.on }));
      const defaults = { documentStyle: 'PROFESSIONAL', ink: 'BLACK', defaultLanguage: 'he', pricesIncludeVat: false, offerSendAfterIssue: true };
      expect((await h.app.request('/v1/issuer/defaults', json(defaults, { ...w.on, 'if-match': String(issuer.version) }, 'PUT'))).status).toBe(200);
      const me = await read(await h.app.request('/v1/me', { headers: w.owner.auth }));
      const profile = me.profiles.find((p: { id: string }) => p.id === w.profileId);
      if (documentSend) expect(profile.offerSendAfterIssue).toBe(true);
      else expect(profile).not.toHaveProperty('offerSendAfterIssue');
    }
  });
});
