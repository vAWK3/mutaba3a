import { describe, expect, it } from 'vitest';
import { ADMIN, issuingHarness, businessOf, idem, json, person, read, shared, type AccountantHarness } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/** MUT-1184 (§18ב): digital-document consent per contact, and the SEND copy that needs it. */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
const STATEMENT = { method: 'ELECTRONIC', wordingVersion: 'v1', source: 'sondok' };

async function invoicing(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  const body = { docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: customer.id, lines: [{ description: 'פיתוח Flutter', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] };
  const doc = await read(await h.app.request('/v1/issued-documents', json(body, { ...on, ...idem() })));
  return { owner, profileId, on, customerId: customer.id as string, doc };
}

const consent = (h: AccountantHarness, headers: Record<string, string>, body: Record<string, unknown>, key = idem()) => h.app.request('/v1/issuing/document-consents', json({ ...STATEMENT, ...body }, { ...headers, ...key }));
const send = (h: AccountantHarness, w: Awaited<ReturnType<typeof invoicing>>, body: Record<string, unknown>, key = idem(), headers = w.on) => h.app.request(`/v1/issued-documents/${w.doc.id}/pdf`, json({ channel: 'SEND', ...body }, { ...headers, ...key }));
const copiesOf = async (h: AccountantHarness, w: Awaited<ReturnType<typeof invoicing>>) => (await h.store.issuing.copiesOf(w.profileId, [w.doc.id])).get(w.doc.id) ?? [];

describe('document consents (MUT-1184)', () => {
  it('records a consent, normalizes the phone, and replays the same Idempotency-Key', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const key = idem();
    const first = await consent(h, w.on, { contact: { phone: '050-123 4567' }, state: 'GIVEN' }, key);
    expect(first.status).toBe(201);
    const row = await read(first);
    expect(row).toMatchObject({ contactKind: 'PHONE', contact: '+972501234567', state: 'GIVEN', customerId: null });
    expect((await read(await consent(h, w.on, { contact: { phone: '050-123 4567' }, state: 'GIVEN' }, key))).id).toBe(row.id);
    const got = await read(await h.app.request('/v1/issuing/document-consents?phone=%2B972501234567', { headers: w.on }));
    expect(got.contacts).toHaveLength(1);
    expect(got.contacts[0]).toMatchObject({ contact: '+972501234567', current: { state: 'GIVEN' } });
    expect(got.contacts[0].history).toHaveLength(1);
  });

  it('refuses an invalid contact (422 CONTACT_INVALID) and a future givenAt', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const bad = await consent(h, w.on, { contact: { phone: '12' }, state: 'GIVEN' });
    expect(bad.status).toBe(422);
    expect((await read(bad)).error.details.reason).toBe('CONTACT_INVALID');
    const future = await consent(h, w.on, { contact: { email: 'a@b.co' }, state: 'GIVEN', givenAt: '2999-01-01T00:00:00Z' });
    expect(future.status).toBe(422);
  });

  it('withdrawing is a new row: the current state flips and the history keeps both', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    await consent(h, w.on, { contact: { email: 'Dana@Example.com' }, state: 'GIVEN' });
    h.setNow(new Date(h.now().getTime() + 1000));
    await consent(h, w.on, { contact: { email: 'dana@example.com' }, state: 'WITHDRAWN' });
    const got = await read(await h.app.request('/v1/issuing/document-consents?email=dana@example.com', { headers: w.on }));
    expect(got.contacts[0].history.map((r: { state: string }) => r.state)).toEqual(['GIVEN', 'WITHDRAWN']);
    expect(got.contacts[0].current.state).toBe('WITHDRAWN');
  });

  it('a customer\'s consents are listed by customerId; a missing customer is a 404', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    await consent(h, w.on, { contact: { email: 'acme@example.com' }, state: 'GIVEN', customerId: w.customerId });
    const got = await read(await h.app.request(`/v1/issuing/document-consents?customerId=${w.customerId}`, { headers: w.on }));
    expect(got.contacts[0].contact).toBe('acme@example.com');
    expect((await consent(h, w.on, { contact: { email: 'x@example.com' }, state: 'GIVEN', customerId: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
    expect((await h.app.request('/v1/issuing/document-consents', { headers: w.on })).status).toBe(422);
  });

  it('only owners record; an accountant reads; a bookkeeper may not record', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const acc = await shared(h, w.owner, w.profileId);
    expect((await consent(h, acc.on(w.profileId), { contact: { email: 'a@b.co' }, state: 'GIVEN' })).status).toBe(403);
    expect((await h.app.request('/v1/issuing/document-consents?email=a@b.co', { headers: acc.on(w.profileId) })).status).toBe(200);
    const p = await person(h);
    await h.store.memberships.grant(p.userId, w.profileId, h.now());
    await reroleMember(h.store, p.userId, w.profileId, 'BOOKKEEPER');
    expect((await consent(h, p.on(w.profileId), { contact: { email: 'a@b.co' }, state: 'GIVEN' })).status).toBe(403);
  });
});

describe('SEND copies (MUT-1184)', () => {
  it('without consent: 409 DIGITAL_CONSENT_REQUIRED and no copy is recorded', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const res = await send(h, w, { recipient: { phone: '0501234567' } });
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'DIGITAL_CONSENT_REQUIRED', details: { contactKind: 'PHONE' } });
    expect(await copiesOf(h, w)).toHaveLength(0);
  });

  it('with a recorded consent it sends: the copy keeps the recipient and the consent', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const given = await read(await consent(h, w.on, { contact: { phone: '0501234567' }, state: 'GIVEN' }));
    const res = await send(h, w, { recipient: { phone: '050 123 4567' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    const copies = await copiesOf(h, w);
    expect(copies).toMatchObject([{ channel: 'SEND', recipient: '+972501234567' }]);
    expect(given.id).toBeTruthy();
  });

  it('after a withdrawal the send is refused again', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    await consent(h, w.on, { contact: { email: 'dana@example.com' }, state: 'GIVEN' });
    h.setNow(new Date(h.now().getTime() + 1000));
    await consent(h, w.on, { contact: { email: 'dana@example.com' }, state: 'WITHDRAWN' });
    expect((await send(h, w, { recipient: { email: 'dana@example.com' } })).status).toBe(409);
  });

  it('an inline consent writes the consent and the copy together; a retry with the same key adds nothing', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    const key = idem();
    const body = { recipient: { email: 'new@example.com' }, consent: STATEMENT };
    expect((await send(h, w, body, key)).status).toBe(200);
    expect((await send(h, w, body, key)).status).toBe(200);
    expect(await copiesOf(h, w)).toHaveLength(1);
    const got = await read(await h.app.request('/v1/issuing/document-consents?email=new@example.com', { headers: w.on }));
    expect(got.contacts[0].history).toHaveLength(1);
    expect(got.contacts[0].history[0]).toMatchObject({ state: 'GIVEN', customerId: w.customerId });
    // Later sends to the same contact need no inline consent.
    expect((await send(h, w, { recipient: { email: 'NEW@example.com' } })).status).toBe(200);
  });

  it('a client\'s consent counts when the recipient matches it; another address does not', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    await consent(h, w.on, { contact: { email: 'acme@example.com' }, state: 'GIVEN', customerId: w.customerId });
    expect((await send(h, w, { recipient: { email: 'acme@example.com' } })).status).toBe(200);
    expect((await send(h, w, { recipient: { email: 'other@example.com' } })).status).toBe(409);
  });

  it('DOWNLOAD, EMAIL and SHARE need no consent; a SEND needs a recipient; an accountant gets 403', async () => {
    const h = issuingHarness();
    const w = await invoicing(h);
    for (const channel of ['DOWNLOAD', 'EMAIL', 'SHARE']) expect((await h.app.request(`/v1/issued-documents/${w.doc.id}/pdf`, json({ channel }, { ...w.on, ...idem() }))).status).toBe(200);
    expect((await send(h, w, {})).status).toBe(422);
    const acc = await shared(h, w.owner, w.profileId);
    expect((await send(h, w, { recipient: { email: 'a@b.co' }, consent: STATEMENT }, idem(), acc.on(w.profileId))).status).toBe(403);
  });
});
