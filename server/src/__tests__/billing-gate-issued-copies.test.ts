import { describe, expect, it } from 'vitest';
import { ADMIN, businessOf, idem, json, person, read, shared, type Person } from './helpers/accountants.js';
import { memberAs } from './helpers/payroll.js';
import { downloadHarness, streamRequest, zipOf, type DownloadHarness } from './helpers/period-downloads.js';

/**
 * MUT-2875 (Basel, 2027-01-02): a read-only business downloads, prints and shares the documents it has issued as the zip
 * does: the original while it is owed, then copies, each recorded. Nothing else that writes is open to it.
 */
const DAY = 24 * 60 * 60 * 1000;
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function world(h: DownloadHarness, name = 'Barmajiyat') {
  const owner = await person(h, { displayName: 'Basel Sader' });
  await h.store.billing.setTrialStart(owner.userId, h.now());
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, name);
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Levant Design Ltd.', kind: 'BUSINESS' }, { ...on, ...idem() })));
  return { owner, profileId, on, customerId: customer.id as string };
}
type World = Awaited<ReturnType<typeof world>>;

const draft = (w: World) => ({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: w.customerId, lines: [{ description: 'פיתוח', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] });
const issueAs = (h: DownloadHarness, w: World) => h.app.request('/v1/issued-documents', json(draft(w), { ...w.on, ...idem() }));
async function issue(h: DownloadHarness, w: World) {
  const res = await issueAs(h, w);
  if (res.status !== 201) throw new Error(`issue failed: ${res.status} ${await res.text()}`);
  return (await read(res)).id as string;
}
const lapse = (h: DownloadHarness, w: World) => h.store.billing.setTrialStart(w.owner.userId, new Date(h.now().getTime() - 36 * DAY));
const reopen = (h: DownloadHarness, w: World) => h.store.billing.setTrialStart(w.owner.userId, h.now());
const produce = (h: DownloadHarness, on: Record<string, string>, id: string, body: Record<string, unknown>, key = idem()) => h.app.request(`/v1/issued-documents/${id}/pdf`, json(body, { ...on, ...key }));
const bytesOf = async (res: Response) => Buffer.from(await res.arrayBuffer());
/** What a produced or sent copy can leave behind. */
const traces = async (h: DownloadHarness, w: World, id: string) => ({
  document: await h.store.issuing.getById(w.profileId, id),
  events: (await read(await h.app.request(`/v1/issued-documents/${id}/events`, { headers: w.on }))).items,
  keeper: await h.store.issuing.originalCopyIndex(w.profileId, id),
  audit: (await h.store.audit.listByOrganization(w.profileId, 500)).length,
  mails: h.transport.list().length,
  originals: [...(await h.store.issuing.originalsOf(w.profileId, [id])).entries()],
});
const lapsed = async (res: Response) => {
  expect(res.status).toBe(402);
  expect((await read(res)).error.code).toBe('SUBSCRIPTION_LAPSED');
};
const setup = async () => {
  const h = downloadHarness({ billingGate: true });
  return { h, w: await world(h) };
};

describe('MUT-2875: a read-only business takes its issued documents with it', () => {
  it('an owed original goes out once, as the original, and is recorded; what follows is a copy', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    await lapse(h, w);
    const before = await traces(h, w, id);
    expect(before.events.filter((e: { kind: string }) => e.kind === 'DOWNLOADED')).toEqual([]);
    const key = idem();
    const first = await produce(h, w.on, id, { channel: 'DOWNLOAD' }, key);
    expect(first.status).toBe(200);
    expect(first.headers.get('x-document-mark')).toBe('ORIGINAL');
    const original = await bytesOf(first);
    expect(Buffer.compare(original, Buffer.from((await h.store.issuing.getOriginalPdf(w.profileId, id))!.bytes))).toBe(0);
    // A lost answer asked again with its key: the same file, no second copy.
    const again = await produce(h, w.on, id, { channel: 'DOWNLOAD' }, key);
    expect(again.headers.get('x-document-mark')).toBe('ORIGINAL');
    expect(Buffer.compare(await bytesOf(again), original)).toBe(0);
    for (const [body, mark] of [[{ channel: 'PRINT' }, 'COPY'], [{ channel: 'SHARE' }, 'COPY'], [{ channel: 'DOWNLOAD', mark: 'CERTIFIED_COPY' }, 'CERTIFIED_COPY']] as const) {
      const res = await produce(h, w.on, id, body);
      expect(res.status, JSON.stringify(body)).toBe(200);
      expect(res.headers.get('x-document-mark')).toBe(mark);
      expect(Buffer.compare(await bytesOf(res), original)).not.toBe(0);
    }
    const after = await traces(h, w, id);
    expect(after.events.length).toBe(before.events.length + 4);
    expect(after).toMatchObject({ document: before.document, audit: before.audit, mails: before.mails, keeper: 0 });
  }, 30_000);

  it('leaves what a zip of the same document leaves, and uses no document number', async () => {
    const { h, w } = await setup();
    const [one, zipped] = [await issue(h, w), await issue(h, w)];
    await lapse(h, w);
    const zip = async () => {
      const { ticket } = await read(await h.app.request('/v1/issued-documents/zip-ticket', json({ ids: [zipped], locale: 'en' }, w.on)));
      return Object.keys(await zipOf(await streamRequest(h, { ticket })));
    };
    const single = async () => (await produce(h, w.on, one, { channel: 'DOWNLOAD' })).headers.get('x-document-mark');
    expect([await single(), await zip()]).toEqual(['ORIGINAL', ['Tax invoice 2 - Original.pdf']]);
    expect([await single(), await zip()]).toEqual(['COPY', ['Tax invoice 2 - Copy.pdf']]);
    const left = async (id: string) => {
      const { events, keeper, originals } = await traces(h, w, id);
      return { events: events.filter((e: { kind: string }) => e.kind === 'DOWNLOADED').map((e: Record<string, unknown>) => [e.copyIndex, e.copyMark, e.certifiedCopy]), keeper, originals: originals.length };
    };
    expect(await left(one)).toEqual(await left(zipped));
    expect((await left(one)).events).toHaveLength(2);
    await reopen(h, w);
    const next = await h.store.issuing.getById(w.profileId, await issue(h, w));
    expect(next!.number).toBe(3);
  }, 30_000);

  it('an open business is as it was: the original, then a copy, with the channel EMAIL too', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    const marks = [];
    for (const channel of ['DOWNLOAD', 'DOWNLOAD', 'EMAIL']) marks.push((await produce(h, w.on, id, { channel })).headers.get('x-document-mark'));
    expect(marks).toEqual(['ORIGINAL', 'COPY', 'COPY']);
  });

  it('the check before a download answers as on an open business', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    await lapse(h, w);
    const check = async () => {
      const res = await h.app.request('/v1/issued-documents/download-check', json({ ids: [id] }, w.on));
      expect(res.status).toBe(200);
      return (await read(res)).copies;
    };
    expect(await check()).toMatchObject({ original: 1, given: 0, choices: [] });
    await produce(h, w.on, id, { channel: 'DOWNLOAD' });
    expect(await check()).toMatchObject({ original: 0, given: 1, choices: ['COPY', 'CERTIFIED_COPY'] });
  });

  it('issuing, sending, adding an allocation number and cancelling stay refused, and write nothing', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    await lapse(h, w);
    const before = await traces(h, w, id);
    await lapsed(await issueAs(h, w));
    await lapsed(await produce(h, w.on, id, { channel: 'SEND', recipient: { email: 'client@example.test' } }));
    await lapsed(await produce(h, w.on, id, { channel: 'EMAIL' }));
    await lapsed(await h.app.request(`/v1/issued-documents/${id}/send`, json({ channel: 'EMAIL', to: 'client@example.test' }, { ...w.on, ...idem() })));
    await lapsed(await h.app.request('/v1/issued-documents/send-batch', json({ ids: [id] }, { ...w.on, ...idem() })));
    await lapsed(await h.app.request(`/v1/issued-documents/${id}/allocation-number`, json({ allocationNumber: '123456789' }, w.on)));
    await lapsed(await h.app.request(`/v1/issued-documents/${id}/cancel`, json({}, { ...w.on, ...idem() })));
    expect(await traces(h, w, id)).toEqual(before);
  });

  it('their accountant still looks and checks, and still cannot produce a copy', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    const accountant: Person = await shared(h, w.owner, w.profileId);
    const on = accountant.on(w.profileId);
    await lapse(h, w);
    const before = await traces(h, w, id);
    expect((await h.app.request(`/v1/issued-documents/${id}/pdf`, { headers: on })).status).toBe(200);
    const check = await h.app.request('/v1/issued-documents/download-check', json({ ids: [id] }, on));
    expect(check.status).toBe(200);
    expect((await read(check)).copies).toBeNull();
    expect((await h.app.request('/v1/issued-documents/zip-ticket', json({ ids: [id] }, on))).status).toBe(200);
    expect((await produce(h, on, id, { channel: 'DOWNLOAD' })).status).toBe(403);
    // Their visit is logged for the owner, as on any client; the document is as it was.
    expect(await traces(h, w, id)).toEqual({ ...before, audit: expect.any(Number) });
  });

  it("another business's document stays hidden, read-only or not", async () => {
    const { h, w } = await setup();
    const other = await world(h, 'Other Ltd.');
    const id = await issue(h, other);
    // The other business looked at it first, so its view copy is cached.
    expect((await h.app.request(`/v1/issued-documents/${id}/pdf`, { headers: other.on })).status).toBe(200);
    await lapse(h, w);
    expect((await produce(h, w.on, id, { channel: 'DOWNLOAD' })).status).toBe(404);
    expect((await produce(h, w.owner.on(other.profileId), id, { channel: 'DOWNLOAD' })).status).toBe(404);
  });

  it('a bill that was not paid: a Bookkeeper downloads the original and sends nothing', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    const on = (await memberAs(h as unknown as Parameters<typeof memberAs>[0], w.profileId, 'BOOKKEEPER')).on(w.profileId);
    // Without the bill this old trial would be locked, so an answer below is the unpaid bill's.
    await h.store.billing.setTrialStart(w.owner.userId, new Date(h.now().getTime() - 47 * DAY));
    h.store.organizationLines = async (of) => (of.includes(w.profileId) ? [{ organizationId: w.profileId, tier: 'SOLO', until: null, unpaid: true }] : []);
    const res = await produce(h, on, id, { channel: 'DOWNLOAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-document-mark')).toBe('ORIGINAL');
    const before = await traces(h, w, id);
    await lapsed(await produce(h, on, id, { channel: 'SEND', recipient: { email: 'client@example.test' } }));
    expect(await traces(h, w, id)).toEqual(before);
  });

  it('a locked business is refused the download as before', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    await h.store.billing.setTrialStart(w.owner.userId, new Date(h.now().getTime() - 47 * DAY));
    await lapsed(await produce(h, w.on, id, { channel: 'DOWNLOAD' }));
    await lapsed(await h.app.request('/v1/issued-documents/download-check', json({ ids: [id] }, w.on)));
  });
});
