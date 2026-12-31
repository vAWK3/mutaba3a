import { describe, expect, it } from 'vitest';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read } from './helpers/accountants.js';

/** MUT-1615: the letterhead picker's preview PDF: the real renderer over a fixed sample, a draft, nothing stored. */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
const PATH = '/v1/issuing/letterhead/preview/pdf';

async function profile(look: boolean) {
  const h = issuingHarness({ documentLookV2: look });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  return { h, on, profileId };
}

const text = async (res: Response) => pageText((await inspectPdf(new Uint8Array(await res.arrayBuffer()))).pages[0]!).replace(/\s+/g, '');
const body = (over: Record<string, unknown> = {}) => ({ style: 'MODERN', language: 'he', ...over });

describe('letterhead preview PDF (MUT-1615)', () => {
  it('answers 404 while DOCUMENT_LOOK_V2 is off, and /v1/me does not name document_look', async () => {
    const { h, on } = await profile(false);
    expect((await h.app.request(PATH, json(body(), on))).status).toBe(404);
    const me = await read(await h.app.request('/v1/me', { headers: on }));
    expect(me.user.features).not.toContain('document_look');
  }, 30_000);

  it('prints a draft sample from the saved details, takes no number and stores nothing', async () => {
    const { h, on, profileId } = await profile(true);
    const me = await read(await h.app.request('/v1/me', { headers: on }));
    expect(me.user.features).toContain('document_look');
    const before = await h.store.issuing.counters(profileId);
    const res = await h.app.request(PATH, json(body(), on));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    const printed = await text(res);
    expect(printed).toContain('טיוטה');
    expect(printed).toContain('Barmajiyat');
    expect(await h.store.issuing.counters(profileId)).toEqual(before);
  }, 30_000);

  it('applies the unsaved choices: the hand line, and the signer under a saved signature unless "none"', async () => {
    const { h, on } = await profile(true);
    expect((await h.app.request('/v1/issuer/signature', { method: 'PUT', headers: { ...on, 'content-type': 'image/png' }, body: PNG })).status).toBe(204);
    const withLine = await text(await h.app.request(PATH, json(body({ signLine: true, signerName: 'Basel Sader' }), on)));
    expect(withLine).toContain('חתימה');
    expect(withLine).toContain('BaselSader');
    const without = await text(await h.app.request(PATH, json(body({ signLine: false, signerName: 'Basel Sader', signature: 'none' }), on)));
    expect(without).not.toContain('BaselSader');
    expect(without).not.toContain('חתימה');
  }, 30_000);

  it('stamp current prints the saved stamp, none leaves it out (the file is smaller)', async () => {
    const { h, on } = await profile(true);
    expect((await h.app.request('/v1/issuer/stamp', { method: 'PUT', headers: { ...on, 'content-type': 'image/png' }, body: PNG })).status).toBe(204);
    const sizeOf = async (stamp: 'current' | 'none') => (await (await h.app.request(PATH, json(body({ stamp }), on))).arrayBuffer()).byteLength;
    expect(await sizeOf('current')).toBeGreaterThan(await sizeOf('none'));
  }, 30_000);

  it('works with no saved details (a neutral sample) and validates the body', async () => {
    const h = issuingHarness({ documentLookV2: true });
    const owner = await person(h);
    await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
    const on = owner.on(await businessOf(h, owner, 'Fresh'));
    const res = await h.app.request(PATH, json(body({ language: 'en', style: 'MINIMAL', sample: 'RECEIPT' }), on));
    expect(res.status).toBe(200);
    expect(await text(res)).toContain('SampleStudio');
    expect((await h.app.request(PATH, json({ style: 'NOPE', language: 'he' }, on))).status).toBe(422);
  }, 30_000);

  it('MUT-2809: carries the printed account while the switch is on, and nothing while it is off', async () => {
    const h = issuingHarness({ documentLookV2: true, businessDetails: true });
    const owner = await person(h);
    await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
    const created = await h.app.request('/v1/profiles', json({ name: 'Barmajiyat', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', customersPayByTransfer: true, transferAccount: { bankCode: '12', branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh' } }, { ...owner.auth, ...idem() }));
    const profileId = (await read(created)).id as string;
    const on = owner.on(profileId);
    const sample = async () => text(await h.app.request(PATH, json(body({ language: 'en' }), on)));
    expect(await sample()).toContain('284417');
    const profile = (await read(await h.app.request('/v1/me', { headers: owner.auth }))).profiles.find((p: { id: string }) => p.id === profileId);
    await h.app.request(`/v1/profiles/${profileId}`, json({ customersPayByTransfer: false }, { ...owner.auth, 'if-match': String(profile.version) }, 'PATCH'));
    expect(await sample()).not.toContain('284417');
  }, 30_000);
});
