import { describe, expect, it } from 'vitest';
import { inspectPdf, pageText } from '../issuing/pdf/__tests__/pdf-inspection.js';
import { ADMIN, businessOf, idem, json, person, read, shared, type Person } from './helpers/accountants.js';
import { memberAs } from './helpers/payroll.js';
import { downloadHarness, type DownloadHarness } from './helpers/period-downloads.js';

/**
 * MUT-2875: a read-only business downloads, prints and shares the documents it has issued, and nothing is written by it.
 * On an open business the same route records the copy and hands out the original once.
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
  for (const given of [true, false]) {
    it(`downloads, prints and shares a copy of a document whose original ${given ? 'already went out' : 'never went out'}, and nothing is recorded`, async () => {
      const { h, w } = await setup();
      const id = await issue(h, w);
      if (given) expect((await produce(h, w.on, id, { channel: 'DOWNLOAD' })).headers.get('x-document-mark')).toBe('ORIGINAL');
      await lapse(h, w);
      const before = await traces(h, w, id);
      const files: Buffer[] = [];
      for (const body of [{ channel: 'DOWNLOAD' }, { channel: 'PRINT' }, { channel: 'SHARE' }, { channel: 'DOWNLOAD', mark: 'CERTIFIED_COPY' }]) {
        const res = await produce(h, w.on, id, body);
        expect(res.status, JSON.stringify(body)).toBe(200);
        expect(res.headers.get('x-document-mark')).toBe('COPY');
        files.push(await bytesOf(res));
      }
      const view = await bytesOf(await h.app.request(`/v1/issued-documents/${id}/pdf`, { headers: w.on }));
      for (const file of files) expect(Buffer.compare(file, view)).toBe(0);
      expect(pageText((await inspectPdf(new Uint8Array(view))).pages[0]!).replace(/\s+/g, '')).toContain('העתק');
      expect(await traces(h, w, id)).toEqual(before);
      // Paid again: an original that never went out is still owed, and recording starts again.
      await reopen(h, w);
      expect((await produce(h, w.on, id, { channel: 'DOWNLOAD' })).headers.get('x-document-mark')).toBe(given ? 'COPY' : 'ORIGINAL');
      expect((await traces(h, w, id)).events.length).toBe(before.events.length + 1);
    }, 30_000);
  }

  it('the check before a download answers, and offers no choice of original or certified copy', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    const check = async () => h.app.request('/v1/issued-documents/download-check', json({ ids: [id] }, w.on));
    expect((await read(await check())).copies).toMatchObject({ original: 1 });
    await lapse(h, w);
    const res = await check();
    expect(res.status).toBe(200);
    expect((await read(res)).copies).toBeNull();
  });

  it('issuing, sending, adding an allocation number and cancelling stay refused, and write nothing', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    await lapse(h, w);
    const before = await traces(h, w, id);
    await lapsed(await issueAs(h, w));
    await lapsed(await produce(h, w.on, id, { channel: 'SEND', recipient: { email: 'client@example.test' } }));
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
    expect((await h.app.request(`/v1/issued-documents/${id}/pdf`, { headers: on })).status).toBe(200);
    const check = await h.app.request('/v1/issued-documents/download-check', json({ ids: [id] }, on));
    expect(check.status).toBe(200);
    expect((await read(check)).copies).toBeNull();
    expect((await h.app.request('/v1/issued-documents/zip-ticket', json({ ids: [id] }, on))).status).toBe(200);
    expect((await produce(h, on, id, { channel: 'DOWNLOAD' })).status).toBe(403);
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

  it('a bill that was not paid: a Bookkeeper downloads a copy, sends nothing, and nothing is recorded', async () => {
    const { h, w } = await setup();
    const id = await issue(h, w);
    const on = (await memberAs(h as unknown as Parameters<typeof memberAs>[0], w.profileId, 'BOOKKEEPER')).on(w.profileId);
    // Without the bill this old trial would be locked, so an answer below is the unpaid bill's.
    await h.store.billing.setTrialStart(w.owner.userId, new Date(h.now().getTime() - 47 * DAY));
    h.store.organizationLines = async (of) => (of.includes(w.profileId) ? [{ organizationId: w.profileId, tier: 'SOLO', until: null, unpaid: true }] : []);
    const before = await traces(h, w, id);
    const res = await produce(h, on, id, { channel: 'DOWNLOAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-document-mark')).toBe('COPY');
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
