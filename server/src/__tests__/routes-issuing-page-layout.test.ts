import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { cmToPt } from '../doc-layout/geometry.js';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2106 (epic MUT-2105, ADR-700 d1, d5): issued documents and previews draw the profile's page layout. A document
 * keeps the layout it was issued with; one issued before (or never customised, or the flag off) prints its style's own.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const ON = { documentLookV2: true, pageLayout: true };
const LETTER = { pageSize: 'LETTER', marginTop: 5, marginBottom: 2, marginLeft: 2, marginRight: 2, bodyFont: 'Serif', headingFont: 'Serif', baseFontSize: 11, lineHeight: 1.5, headingScale: 'FORMAL' };
const A4_BIG = { ...LETTER, pageSize: 'A4', marginTop: 3, bodyFont: 'Sans', headingFont: 'Plex', baseFontSize: 12 };

async function invoicing(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const body = { docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: customer.id, lines: [{ description: 'פיתוח Flutter', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] };
  let version = 0;
  const saveLayout = async (pageLayout: Record<string, unknown> | null) => {
    const res = await h.app.request('/v1/business-brand', json({ pageLayout }, { ...on, 'if-match': String(version) }, 'PUT'));
    expect(res.status, await res.clone().text()).toBe(200);
    version = (await read(res)).version;
  };
  return { profileId, on, body, saveLayout };
}

const sizeOf = async (res: Response) => {
  const doc = await PDFDocument.load(new Uint8Array(await res.arrayBuffer()));
  const { width, height } = doc.getPage(0).getSize();
  return { width: Math.round(width * 100) / 100, height: Math.round(height * 100) / 100, pages: doc.getPageCount() };
};
const issue = async (h: AccountantHarness, w: Awaited<ReturnType<typeof invoicing>>) => read(await h.app.request('/v1/issued-documents', json(w.body, { ...w.on, ...idem() })));
const view = (h: AccountantHarness, w: Awaited<ReturnType<typeof invoicing>>, id: string) => h.app.request(`/v1/issued-documents/${id}/pdf`, { headers: w.on });

describe('issued documents keep the layout they were issued with (MUT-2106)', () => {
  it('a document issued before any layout prints A4; one issued with Letter keeps Letter after the layout changes and after a reset', async () => {
    const h = issuingHarness(ON);
    const w = await invoicing(h);
    const before = await issue(h, w);
    await w.saveLayout(LETTER);
    const letter = await issue(h, w);
    expect((await h.store.issuing.getById(w.profileId, letter.id))?.issuer['pageLayout']).toMatchObject({ pageSize: 'LETTER', bodyFamily: 'Serif', headingFamily: 'Serif' });
    await w.saveLayout(A4_BIG);
    expect(await sizeOf(await view(h, w, letter.id))).toMatchObject({ width: 612, height: 792 });
    expect(await sizeOf(await view(h, w, before.id))).toMatchObject({ width: 595.28, height: 841.89 });
    await w.saveLayout(null);
    expect(await sizeOf(await view(h, w, letter.id))).toMatchObject({ width: 612, height: 792 });
    const after = await issue(h, w);
    expect((await h.store.issuing.getById(w.profileId, after.id))?.issuer).not.toHaveProperty('pageLayout');
  }, 60_000);

  it('the draft preview prints the profile’s current layout', async () => {
    const h = issuingHarness(ON);
    const w = await invoicing(h);
    await w.saveLayout(LETTER);
    const res = await h.app.request('/v1/issued-documents/preview/pdf', json(w.body, w.on));
    expect(res.status).toBe(200);
    expect(await sizeOf(res)).toMatchObject({ width: 612 });
  }, 30_000);

  it('PAGE_LAYOUT off: nothing is frozen and every PDF prints the style’s own layout', async () => {
    const on = issuingHarness(ON);
    const w = await invoicing(on);
    await w.saveLayout(LETTER);
    const doc = await issue(on, w);
    const off = issuingHarness({ documentLookV2: true, store: on.store });
    expect(await sizeOf(await view(off, w, doc.id))).toMatchObject({ width: 595.28 });
    const offIssued = await issue(off, w);
    expect((await off.store.issuing.getById(w.profileId, offIssued.id))?.issuer).not.toHaveProperty('pageLayout');
  }, 60_000);
});

describe('the letterhead preview takes an unsaved layout (MUT-2106)', () => {
  const PATH = '/v1/issuing/letterhead/preview/pdf';
  const sample = (over: Record<string, unknown> = {}) => ({ style: 'PROFESSIONAL', language: 'he', ...over });

  it('draws the posted layout, null the style’s own, absent the saved one; X-Page-Count counts the pages', async () => {
    const h = issuingHarness(ON);
    const w = await invoicing(h);
    const posted = await h.app.request(PATH, json(sample({ pageLayout: LETTER }), w.on));
    expect(posted.status, await posted.clone().text()).toBe(200);
    const count = posted.headers.get('x-page-count');
    expect(await sizeOf(posted)).toMatchObject({ width: 612, pages: Number(count) });
    await w.saveLayout(LETTER);
    expect(await sizeOf(await h.app.request(PATH, json(sample(), w.on)))).toMatchObject({ width: 612 });
    expect(await sizeOf(await h.app.request(PATH, json(sample({ pageLayout: null }), w.on)))).toMatchObject({ width: 595.28 });
  }, 60_000);

  it('refuses a layout out of bounds (422) and any layout while PAGE_LAYOUT is off (422 PAGE_LAYOUT_OFF)', async () => {
    const h = issuingHarness(ON);
    const w = await invoicing(h);
    expect((await h.app.request(PATH, json(sample({ pageLayout: { ...LETTER, marginTop: 9 } }), w.on))).status).toBe(422);
    const off = issuingHarness({ documentLookV2: true, store: h.store });
    const refused = await off.app.request(PATH, json(sample({ pageLayout: LETTER }), w.on));
    expect(refused.status).toBe(422);
    expect(await read(refused)).toMatchObject({ error: { details: { reason: 'PAGE_LAYOUT_OFF' } } });
    expect((await off.app.request(PATH, json(sample(), w.on))).headers.get('x-page-count')).toBe('1');
  }, 60_000);
});

describe('margins in cm print as pt', () => {
  it('5 cm is 141.73 pt', () => {
    expect(cmToPt(5)).toBeCloseTo(141.73, 2);
  });
});
