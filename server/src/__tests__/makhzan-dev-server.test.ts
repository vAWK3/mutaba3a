import { createHash, randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { scanAll } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { createMakhzanClient } from '../makhzan/client.js';
import { businessOf, idem, issuingHarness, JOB, json, person, read, shared, type Loose } from './helpers/accountants.js';

/**
 * MUT-2688: from sending to the sealed PDF against Makhzan itself, not our stand-in. Skipped without its address. In the
 * Makhzan repo's server/: `PORT=18798 DEV_ORGS=<MAKHZAN_DEV_ORG> npx tsx src/dev.ts` (memory only, made-up mail), then
 * `MAKHZAN_DEV_URL=http://127.0.0.1:18798 MAKHZAN_DEV_ORG=<a uuid> npx vitest run src/__tests__/makhzan-dev-server.test.ts`.
 */
const url = process.env.MAKHZAN_DEV_URL;
const org = process.env.MAKHZAN_DEV_ORG;
const EMAIL = 'rami.signs@example.test';

describe.skipIf(!url || !org)('a signature through Makhzan’s own dev server', () => {
  async function asked() {
    const storage = new MemoryAttachmentStorage();
    const real = createMakhzanClient({ baseUrl: url!, serviceKey: 'mtb3a.dev-secret' });
    // Its dev server knows the business it was started with; ours gets a new id each time.
    const client = new Proxy(real, { get: (at, name) => (...args: unknown[]) => (at as Loose)[name](org, ...args.slice(1)) });
    const h = issuingHarness({ accountantWrite: true, clientAnswers: 'all', attachments: storage, attachmentUrlTtlSeconds: 600, makhzan: { client, webhookSecret: 'unused' } });
    h.setNow(new Date());
    const who = await person(h, { displayName: 'Hadi Accountant' });
    const officeId = await businessOf(h, who, 'Hadi Office');
    await h.store.accountantGrants.adoptOffice({ accountantUserId: who.userId, organizationId: officeId, at: h.now() });
    await h.store.integrations.connect({ organizationId: officeId, provider: 'DOCS', externalTenantId: officeId, displayName: 'Makhzan', connectedByApiKeyId: null, at: h.now() });
    for (const key of ['docs.signatures', 'docs.requests']) await h.store.entitlements.grant({ row: { id: randomUUID(), organizationId: officeId, key, limits: null, source: 'OPERATOR', sourceProvider: null, sourceRef: null, startsAt: h.now(), endsAt: null, revokedAt: null, grantedBy: 'operator', createdAt: h.now() } as Loose, audit: [] });
    const owner = await person(h, { displayName: 'Rami Owner' });
    const profileId = await businessOf(h, owner, 'Client Ltd');
    await shared(h, owner, profileId, who);
    const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
    await h.app.request(`/v1/profiles/${profileId}/accountants/${(grants.items ?? grants)[0].id}/write`, json({ canWrite: true }, owner.auth, 'PUT'));

    const pdf = await PDFDocument.create();
    pdf.addPage([595, 842]).drawText('Engagement letter', { x: 72, y: 700 });
    const bytes = await pdf.save();
    const send = (place: Loose) => {
      const form = new FormData();
      form.append('file', new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' }), 'letter.pdf');
      form.append('details', JSON.stringify({ name: 'Engagement letter', place, recipient: { name: 'Rami Owner', email: EMAIL }, language: 'en' }));
      return h.app.request(`/v1/clients/${profileId}/signature-requests`, { method: 'POST', body: form, headers: { ...who.auth, ...idem() } });
    };
    const base = `/v1/clients/${profileId}/document-requests`;
    const look = async (id: string) => {
      h.setNow(new Date(h.now().getTime() + 61_000));
      return read(await h.app.request(`${base}/${id}`, { headers: who.auth }));
    };
    return { h, storage, who, owner, profileId, send, base, look };
  }
  const PLACE = { page: 1, x: 72, y: 90, width: 180, height: 48 };

  it('sends, is signed on Makhzan’s side, and the sealed PDF opens here', async () => {
    const w = await asked();
    const off = await w.send({ ...PLACE, x: 500 });
    expect([off.status, (await read(off)).error.details]).toEqual([422, { reason: 'DOCUMENT_REFUSED', document: 'PLACE' }]);
    const res = await w.send(PLACE);
    expect(res.status).toBe(201);
    const made = await read(res);
    await fetch(`${url}/dev/scanner?down=0`);

    // The client opens the page from MTB3A, and signs there as its page does.
    const link = new URL((await read(await w.h.app.request(`/v1/document-requests/${made.id}/sign-link`, { method: 'POST', headers: { ...w.owner.auth, 'x-mutaba3a-profile': w.profileId } }))).url);
    const token = link.hash.slice(1);
    const theirs = (path: string, body: unknown, cookie = '') => fetch(`${url}/v1/r${path}`, { method: 'POST', headers: { origin: link.origin, 'content-type': 'application/json', 'x-link': token, cookie }, body: JSON.stringify(body) });
    expect((await theirs('/code', { link: token })).status).toBe(200);
    const { code } = await read(await fetch(`${url}/dev/code?email=${EMAIL}`));
    const cookie = (await theirs('/enter', { link: token, code })).headers.get('set-cookie')!.split(';')[0]!;
    const seen = await read(await fetch(`${url}/v1/r/request`, { headers: { 'x-link': token, cookie } }));
    const [item] = seen.items;
    expect(item).toMatchObject({ kind: 'SIGN', name: 'Engagement letter', state: 'OPEN', sign: { place: PLACE } });
    expect((await fetch(`${url}/v1/r/items/${item.id}/document`, { headers: { 'x-link': token, cookie } })).status).toBe(200);
    const ink = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="48"><path d="M8 36 L60 10 L110 38 L170 12" stroke="#111" stroke-width="4" fill="none"/></svg>')).png().toBuffer();
    const signed = await theirs(`/items/${item.id}/sign`, { sha256: item.sign.sha256, method: 'TYPED', typedName: 'Rami Owner', image: ink.toString('base64'), consent: item.sign.consent.version }, cookie);
    expect(signed.status).toBe(200);

    expect(await w.look(made.id)).toMatchObject({ status: 'COMPLETED', documents: [{ kind: 'SIGN', status: 'SIGNED' }] });
    const sweep = () => w.h.app.request('/jobs/v1/makhzan/sweep', { method: 'POST', headers: JOB });
    expect(await read(await sweep())).toMatchObject({ files: 1, failed: 0 });
    expect(await read(await sweep())).toMatchObject({ files: 0, failed: 0 });
    await scanAll(w.h.store, w.storage);
    const after = await w.look(made.id);
    expect(after.documents[0].file).toMatchObject({ state: 'READY', mimeType: 'application/pdf' });
    expect((await w.h.app.request(`${w.base}/${made.id}/documents/${after.documents[0].id}/file`, { headers: w.who.auth })).status).toBe(200);
    // What we keep is the file Makhzan sealed, byte for byte.
    const [held] = await w.h.store.documentRequests.filesOf(w.profileId, made.id);
    const row = (await w.h.store.documentRequests.get(w.profileId, (await w.h.store.accountantGrants.listByOrganization(w.profileId))[0]!.officeOrganizationId!, made.id))!;
    const at = await read(await fetch(`${url}/v1/orgs/${org}/requests/${row.makhzanId}`, { headers: { 'x-service-key': 'mtb3a.dev-secret' } }));
    const kept = Buffer.from(await new Response((await w.storage.read(held!.attachment!.storageKey)) as Loose).arrayBuffer());
    expect(createHash('sha256').update(kept).digest('hex')).toBe(at.items[0].sha256);
    expect(kept.includes('/ByteRange')).toBe(true);
  }, 30_000);

  it('says so when nobody signed in time', async () => {
    const w = await asked();
    const made = await read(await w.send(PLACE));
    await fetch(`${url}/dev/later?seconds=${86_400 * 100}`);
    expect(await w.look(made.id)).toMatchObject({ status: 'PENDING', documents: [{ tooLate: true }] });
    const cancelled = await w.h.app.request(`${w.base}/${made.id}/cancel`, json({}, { ...w.who.auth, ...idem() }));
    expect([cancelled.status, (await read(cancelled)).status]).toEqual([200, 'CANCELLED']);
  }, 30_000);

  it('takes a document from the client in MTB3A, once for one key, and a decline, after confirming (MUT-1851, MAKH-87, MAKH-99)', async () => {
    const w = await asked();
    const headers = { ...w.owner.auth, 'x-mutaba3a-profile': w.profileId };
    const ask = async () => read(await w.h.app.request(w.base, json({ documents: [{ documentType: 'id_card' }, { name: 'Lease' }], recipient: { name: 'Rami Owner', email: EMAIL }, language: 'en' }, { ...w.who.auth, ...idem() })));
    const made = await ask();
    const mine = async () => read(await w.h.app.request(`/v1/document-requests/${made.id}`, { headers }));
    const [id, lease] = (await mine()).documents as Loose[];
    const photo = new Uint8Array(await sharp({ create: { width: 600, height: 800, channels: 3, background: '#ddd' } }).jpeg().toBuffer());
    const pdf = await PDFDocument.create();
    pdf.addPage([595, 842]);
    const pdfBytes = await pdf.save();
    const send = (documentId: string, files: Uint8Array[], key = idem()) => {
      const form = new FormData();
      for (const bytes of files) form.append('files', new Blob([bytes.slice().buffer as ArrayBuffer]), '1.jpg');
      return w.h.app.request(`/v1/document-requests/${made.id}/documents/${documentId}/files`, { method: 'POST', body: form, headers: { ...headers, ...key } });
    };
    const why = async (res: Response) => [res.status, (await read(res)).error?.details?.reason];

    const key = idem();
    // The first answer to this office: MAKH-99's code comes first, and the refused key then stores it once.
    const refused = await send(id!.id, [photo, pdfBytes], key);
    const masked = expect.stringMatching(/^[^@]*•[^@]*@example\.test$/);
    expect([refused.status, (await read(refused)).error.details]).toEqual([409, { reason: 'CONFIRM_FIRST', ways: ['code'], email: masked }]);
    const at = `/v1/document-requests/${made.id}/confirmation`;
    const codeSent = await w.h.app.request(`${at}/code`, json({}, headers));
    expect([codeSent.status, await read(codeSent)]).toEqual([200, { confirmed: false, email: masked, minutes: 10 }]);
    const { code } = await read(await fetch(`${url}/dev/code?email=${EMAIL}`));
    const wrong = await w.h.app.request(at, json({ code: code === '111111' ? '222222' : '111111' }, headers));
    expect([wrong.status, (await read(wrong)).error.details]).toEqual([422, { reason: 'CODE_WRONG', triesLeft: expect.any(Number) }]);
    const confirmed = await w.h.app.request(at, json({ code }, headers));
    expect([confirmed.status, await read(confirmed)]).toEqual([200, { confirmed: true }]);

    const sent = await send(id!.id, [photo, pdfBytes], key);
    expect([sent.status, (await read(sent)).id]).toEqual([200, made.id]);
    expect((await send(id!.id, [photo, pdfBytes], key)).headers.get('idempotent-replayed')).toBe('true');
    expect(await why(await send(id!.id, [photo]))).toEqual([409, 'ALREADY_SENT']);
    expect(await why(await send(lease!.id, [new TextEncoder().encode('%PDF-1.7 broken')]))).toEqual([422, 'UNREADABLE']);
    await fetch(`${url}/dev/scanner?down=0`);
    w.h.setNow(new Date(w.h.now().getTime() + 61_000));
    expect((await mine()).documents[0]).toMatchObject({ status: 'SUBMITTED', checking: false });
    expect((await w.h.app.request(`/v1/document-requests/${made.id}/decline`, json({ reason: 'NOT_AVAILABLE', note: 'Closed' }, { ...headers, ...idem() }))).status).toBe(200);
    expect((await mine()).status).toBe('DECLINED');
    expect(await why(await send(lease!.id, [pdfBytes]))).toEqual([409, 'REQUEST_CLOSED']);
  }, 30_000);
});
