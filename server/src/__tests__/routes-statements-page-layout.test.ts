import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, idem, json, person, read, SAME_ORIGIN, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2299 (epic MUT-2105, ADR-700 d1): statements are made on demand, so the customer statement PDF (both layouts) and
 * the live link's PDF print the profile's CURRENT page layout while PAGE_LAYOUT is on and the profile customised it;
 * with the flag off, or never customised, they print A4 exactly as before.
 */
const ON = { documentLookV2: true, pageLayout: true };
const LETTER = { pageSize: 'LETTER', marginTop: 3, marginBottom: 2, marginLeft: 2, marginRight: 2, bodyFont: 'Serif', headingFont: 'Serif', baseFontSize: 11, lineHeight: 1.5, headingScale: 'FORMAL' };

async function fixture(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Nour Haddad' });
  const profileId = await businessOf(h, owner, 'Nour Design Studio');
  const auth = owner.on(profileId);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Horizon Ltd' }, { ...auth, ...idem() })));
  let version = 0;
  const saveLayout = async (pageLayout: Record<string, unknown> | null) => {
    const res = await h.app.request('/v1/business-brand', json({ pageLayout }, { ...auth, 'if-match': String(version) }, 'PUT'));
    expect(res.status, await res.clone().text()).toBe(200);
    version = (await read(res)).version;
  };
  return { auth, customer, saveLayout };
}
type F = Awaited<ReturnType<typeof fixture>>;

const sizeOf = async (res: Response) => {
  expect(res.status).toBe(200);
  const { width, height } = (await PDFDocument.load(new Uint8Array(await res.arrayBuffer()))).getPage(0).getSize();
  return { width: Math.round(width * 100) / 100, height: Math.round(height * 100) / 100 };
};
const customerPdf = (h: AccountantHarness, f: F, layout: 'CLIENT' | 'ACCOUNTANT') => h.app.request(`/v1/customers/${f.customer.id}/statement/pdf`, json({ layout, currency: 'ILS', language: 'en' }, f.auth));
const linkPdf = async (h: AccountantHarness, f: F) => {
  const made = await read(await h.app.request(`/v1/customers/${f.customer.id}/statement-links`, json({ currency: 'ILS', language: 'en' }, f.auth)));
  const token = /\/s#([A-Za-z0-9_-]{22})$/.exec(made.url as string)![1]!;
  return h.app.request('/v1/statement-links/pdf', json({ token }, SAME_ORIGIN));
};

const A4 = { width: 595.28, height: 841.89 };

describe('statements follow the profile\'s current page layout (MUT-2299)', () => {
  it('PAGE_LAYOUT on, customised: the client, accountant and live-link PDFs are Letter (the accountant one landscape); a change shows on the next PDF; a reset is A4', async () => {
    const h = accountantHarness(ON);
    const f = await fixture(h);
    expect(await sizeOf(await customerPdf(h, f, 'CLIENT'))).toEqual(A4);
    await f.saveLayout(LETTER);
    expect(await sizeOf(await customerPdf(h, f, 'CLIENT'))).toEqual({ width: 612, height: 792 });
    expect(await sizeOf(await customerPdf(h, f, 'ACCOUNTANT'))).toEqual({ width: 792, height: 612 });
    expect(await sizeOf(await linkPdf(h, f))).toEqual({ width: 612, height: 792 });
    await f.saveLayout({ ...LETTER, pageSize: 'A4' });
    expect(await sizeOf(await customerPdf(h, f, 'CLIENT'))).toEqual(A4);
    await f.saveLayout(null);
    expect(await sizeOf(await customerPdf(h, f, 'CLIENT'))).toEqual(A4);
    expect(await sizeOf(await customerPdf(h, f, 'ACCOUNTANT'))).toEqual({ width: A4.height, height: A4.width });
  }, 60_000);

  it('PAGE_LAYOUT off: a customised profile\'s statements print A4', async () => {
    const on = accountantHarness(ON);
    const f = await fixture(on);
    await f.saveLayout(LETTER);
    expect(await sizeOf(await customerPdf(on, f, 'CLIENT'))).toEqual({ width: 612, height: 792 });
    const off = accountantHarness({ documentLookV2: true, store: on.store });
    expect(await sizeOf(await customerPdf(off, f, 'CLIENT'))).toEqual(A4);
    expect(await sizeOf(await customerPdf(off, f, 'ACCOUNTANT'))).toEqual({ width: A4.height, height: A4.width });
    expect(await sizeOf(await linkPdf(off, f))).toEqual(A4);
  }, 60_000);
});
