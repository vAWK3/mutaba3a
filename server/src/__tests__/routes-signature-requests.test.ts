import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { AppDependencies } from '../app.js';
import { memoryServerEvents } from '../analytics/server-events.js';
import { scanAll } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { DOCUMENT_REFUSALS } from '../makhzan/contract.js';
import { businessOf, idem, issuingHarness, JOB, json, person, read, shared, type Loose, type Person } from './helpers/accountants.js';
import { delivery, FakeMakhzan, HOOK_SECRET, NEXT_MONTH, PDF, sha256 } from './helpers/makhzan.js';

/** MUT-2688 (ADR-803): an accountant asks a client to sign one PDF through Makhzan, and gets the sealed copy back. */
const NAME = 'Engagement letter';
const EMAIL = 'quentin.recipient@example.test';
const SEALED = new TextEncoder().encode('%PDF-1.4 a made-up document, sealed');
const PLACE = { page: 1, x: 72, y: 90.5, width: 180, height: 48 };
const DETAILS = { name: NAME, place: PLACE, recipient: { name: 'Quentin Recipient', email: EMAIL }, language: 'ar', dueOn: '2026-11-20' };

async function officeOf(h: ReturnType<typeof issuingHarness>, keys: string[]) {
  const who = await person(h, { displayName: 'Hadi Accountant' });
  const officeId = await businessOf(h, who, `Office ${randomUUID().slice(0, 6)}`);
  expect(await h.store.accountantGrants.adoptOffice({ accountantUserId: who.userId, organizationId: officeId, at: h.now() })).toBe(true);
  await h.store.integrations.connect({ organizationId: officeId, provider: 'DOCS', externalTenantId: officeId, displayName: 'Makhzan', connectedByApiKeyId: null, at: h.now() });
  for (const key of keys) await h.store.entitlements.grant({ row: { id: randomUUID(), organizationId: officeId, key, limits: null, source: 'OPERATOR', sourceProvider: null, sourceRef: null, startsAt: h.now(), endsAt: null, revokedAt: null, grantedBy: 'operator', createdAt: h.now() } as Loose, audit: [] });
  return { who, officeId };
}
async function world({ keys = ['docs.signatures'], canWrite = true, ...over }: Partial<AppDependencies> & { keys?: string[]; canWrite?: boolean } = {}) {
  const makhzan = new FakeMakhzan();
  const storage = new MemoryAttachmentStorage();
  const lines: string[] = [];
  const events = memoryServerEvents();
  const h = issuingHarness({ businessPapers: true, accountantWrite: true, clientAnswers: 'all', attachments: storage, attachmentUrlTtlSeconds: 600, makhzan: { client: makhzan.client, webhookSecret: HOOK_SECRET }, serverEvents: events, logger: pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) }), ...over });
  const a = await officeOf(h, keys);
  const owner = await person(h, { displayName: 'Owner Person' });
  const profileId = await businessOf(h, owner, 'Client Ltd');
  await shared(h, owner, profileId, a.who);
  const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
  expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${(grants.items ?? grants)[0].id}/write`, json({ canWrite }, owner.auth, 'PUT'))).status).toBe(200);
  return { h, makhzan, storage, lines, events: events.events, a, owner, profileId, base: `/v1/clients/${profileId}/document-requests` };
}
type World = Awaited<ReturnType<typeof world>>;

/** `null`: without the part. */
const form = (details: unknown = DETAILS, pdf: Uint8Array | null = PDF): FormData => {
  const f = new FormData();
  if (pdf) f.append('file', new Blob([pdf.slice().buffer as ArrayBuffer], { type: 'application/pdf' }), 'letter.pdf');
  if (details !== null) f.append('details', typeof details === 'string' ? details : JSON.stringify(details));
  return f;
};
const ask = (w: World, body: FormData = form(), who: Person = w.a.who, headers: Record<string, string> = idem()) => w.h.app.request(`/v1/clients/${w.profileId}/signature-requests`, { method: 'POST', body, headers: { ...who.auth, ...headers } });
const get = (w: World, path: string, who: Person = w.a.who) => w.h.app.request(`${w.base}${path}`, { headers: who.auth });
const post = (w: World, path: string, body: unknown = {}, who: Person = w.a.who) => w.h.app.request(`${w.base}${path}`, json(body, { ...who.auth, ...idem() }));
const own = (w: World, path: string, init: RequestInit = {}) => w.h.app.request(`/v1/document-requests${path}`, { ...init, headers: { ...w.owner.auth, 'x-mutaba3a-profile': w.profileId } });
const hook = (w: World, id: string, type = 'request.completed') => w.h.app.request('/webhooks/makhzan', delivery(w.makhzan.event(id, type), w.h.now()));
const sweep = async (w: World) => read(await w.h.app.request('/jobs/v1/makhzan/sweep', { method: 'POST', headers: JOB }));
const counted = (w: World) => w.events.filter((e) => e.name.startsWith('signature_') || e.name.startsWith('doc_'));
const theirs = (w: World) => [...w.makhzan.requests.keys()].at(-1)!;
const creates = (w: World) => w.makhzan.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/requests'));
const details = async (res: Response) => [res.status, (await read(res)).error.details];
const reason = async (res: Response) => [res.status, (await read(res)).error.details?.reason];
/** Makhzan refuses the next requests like this. */
const refuse = (w: World, status: number, error: Loose) => {
  const real = w.makhzan.fetch.bind(w.makhzan);
  return vi.spyOn(w.makhzan, 'fetch').mockImplementation(async (url, init) => (init?.method === 'POST' && url.endsWith('/requests') ? new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json' } }) : real(url, init)));
};

describe('one key for both kinds of request (MUT-2700)', () => {
  const forDocuments = { documents: [{ documentType: 'id_card' }], recipient: { name: 'Quentin Recipient', email: EMAIL }, language: 'ar' };
  const askDocuments = (w: World, key: Record<string, string>) => w.h.app.request(w.base, json(forDocuments, { ...w.a.who.auth, ...key }));

  it.each(['documents first', 'signature first'])('never answers one with the other: %s', async (order) => {
    const w = await world({ keys: ['docs.requests', 'docs.signatures'] });
    const key = idem();
    const calls = [() => askDocuments(w, key), () => ask(w, form(), w.a.who, key)] as const;
    const [first, second] = order === 'signature first' ? [calls[1], calls[0]] : calls;
    // The first is made at Makhzan and dies before it is answered, which frees the key.
    vi.spyOn(w.h.store.audit, 'append').mockRejectedValueOnce(new Error('the call died'));
    expect((await first()).status).toBe(500);
    const res = await second();
    expect(res.status).toBe(201);
    expect((await read(res)).documents[0].kind).toBe(order === 'signature first' ? 'UPLOAD' : 'SIGN');
    expect(creates(w).map((c) => c.body.items[0].kind).sort()).toEqual(['SIGN', 'UPLOAD']);
    expect(w.makhzan.requests.size).toBe(2);
    // The key is the second's now.
    const again = await first();
    expect([again.status, (await read(again)).error.code]).toEqual([422, 'IDEMPOTENCY_KEY_REUSED']);
  });
});

describe('asking for a signature (MUT-2688)', () => {
  it('sends the exact PDF with its hash and place, and keeps neither it nor the address', async () => {
    const w = await world();
    const res = await ask(w);
    expect(res.status).toBe(201);
    const made = await read(res);
    expect(made).toMatchObject({ status: 'PENDING', delivery: 'EMAIL', dueOn: '2026-11-20', documents: [{ kind: 'SIGN', tooLate: false, documentType: 'custom', name: NAME, status: 'PENDING', file: null, paper: null }] });
    const [sent] = creates(w);
    expect(sent!.path).toBe(`/v1/orgs/${w.a.officeId}/requests`);
    expect(sent!.key).toBe(made.id);
    expect(sent!.body).toMatchObject({ ref: { entityType: 'document_request', entityId: made.id }, recipient: { name: 'Quentin Recipient', email: EMAIL }, language: 'ar', items: [{ kind: 'SIGN', documentType: 'custom', name: NAME, place: PLACE, document: { sha256: sha256(PDF) } }] });
    expect(Buffer.from(sent!.body.items[0].document.pdf, 'base64').equals(Buffer.from(PDF))).toBe(true);
    const kept = JSON.stringify([await w.h.store.documentRequests.get(w.profileId, w.a.officeId, made.id), await w.h.store.audit.listByOrganization(w.profileId, 50), await w.h.store.audit.listByOrganization(w.a.officeId, 50)]) + w.lines.join('');
    expect(kept).not.toContain(EMAIL);
    expect(kept).not.toContain(sent!.body.items[0].document.pdf);
    const audit = (await w.h.store.audit.listByOrganization(w.a.officeId, 50)).find((e) => e.action === 'document_request.sent');
    expect(audit).toMatchObject({ actorId: w.a.who.userId, metadata: { signature: true, delivery: 'EMAIL', documents: 1, clientId: w.profileId } });
  });

  it('asks once for one key and one PDF, also after a lost answer and with another boundary', async () => {
    const w = await world();
    const key = idem();
    w.makhzan.loseNextAnswer = true;
    expect(await reason(await ask(w, form(), w.a.who, key))).toEqual([503, 'MAKHZAN_UNAVAILABLE']);
    const second = await ask(w, form(), w.a.who, key);
    expect(second.status).toBe(201);
    const third = await ask(w, form(), w.a.who, key);
    expect([third.status, third.headers.get('idempotent-replayed'), (await read(third)).id]).toEqual([201, 'true', (await read(second)).id]);
    expect(w.makhzan.requests.size).toBe(1);
    expect(w.events.filter((e) => e.name === 'signature_request_sent')).toHaveLength(1);
    for (const other of [form(DETAILS, SEALED), form({ ...DETAILS, name: 'Another' })]) {
      const res = await ask(w, other, w.a.who, key);
      expect([res.status, (await read(res)).error.code]).toEqual([422, 'IDEMPOTENCY_KEY_REUSED']);
    }
    const bare = await ask(w, form(), w.a.who, {});
    expect([bare.status, (await read(bare)).error.code]).toEqual([422, 'IDEMPOTENCY_KEY_REQUIRED']);
  });

  it.each<[string, Loose, Loose]>([
    ['no email', { ...DETAILS, recipient: { name: 'Q' } }, { reason: 'EMAIL_REQUIRED', field: 'recipient.email' }],
    ['an odd email', { ...DETAILS, recipient: { name: 'Q', email: 'nobody' } }, { reason: 'EMAIL_REQUIRED', field: 'recipient.email' }],
    ['a low place', { ...DETAILS, place: { ...PLACE, height: 23 } }, { reason: 'PLACE_INVALID', field: 'place.height' }],
    ['a narrow place', { ...DETAILS, place: { ...PLACE, width: 79 } }, { reason: 'PLACE_INVALID', field: 'place.width' }],
    ['no page 0', { ...DETAILS, place: { ...PLACE, page: 0 } }, { reason: 'PLACE_INVALID', field: 'place.page' }],
    ['no name', { ...DETAILS, name: '  ' }, { reason: 'NAME_INVALID', field: 'name' }],
    ['a long name', { ...DETAILS, name: 'x'.repeat(61) }, { reason: 'NAME_INVALID', field: 'name' }],
    ['another field', { ...DETAILS, code: 'x' }, { reason: 'DETAILS_INVALID' }],
    ['no JSON', 'not json', { reason: 'DETAILS_INVALID', field: 'details' }],
    ['a past day', { ...DETAILS, dueOn: '2020-01-01' }, { reason: 'DUE_DATE_PAST', field: 'dueOn' }],
  ])('refuses %s before Makhzan is asked', async (_name, body, expected) => {
    const w = await world();
    const [status, got] = await details(await ask(w, form(body)));
    expect(status).toBe(422);
    expect(got).toMatchObject(expected);
    expect(w.makhzan.calls).toHaveLength(0);
  });

  it('looks at the file itself: none, not a PDF, over 10 MB', async () => {
    const w = await world();
    expect(await reason(await ask(w, form(DETAILS, null)))).toEqual([422, 'FILE_REQUIRED']);
    expect(await reason(await ask(w, form(null)))).toEqual([422, 'DETAILS_INVALID']);
    expect(await details(await ask(w, form(DETAILS, new TextEncoder().encode('MZ not a pdf'))))).toEqual([422, { reason: 'DOCUMENT_REFUSED', document: 'UNREADABLE' }]);
    const large = new Uint8Array(10 * 1024 * 1024 + 1);
    large.set(PDF);
    expect((await ask(w, form(DETAILS, large))).status).toBe(413);
    expect((await ask(w, form(DETAILS, large.slice(0, -1)))).status).toBe(201);
    expect(creates(w)).toHaveLength(1);
  });

  it('passes on Makhzan’s six reasons and no other', async () => {
    const w = await world();
    for (const word of [...DOCUMENT_REFUSALS, 'SOMETHING_NEW', undefined]) {
      const spy = refuse(w, 422, { code: 'DOCUMENT_REFUSED', reason: word });
      const known = (DOCUMENT_REFUSALS as readonly unknown[]).includes(word);
      expect(await details(await ask(w))).toEqual([422, { reason: 'DOCUMENT_REFUSED', document: known ? word : null }]);
      spy.mockRestore();
    }
    refuse(w, 413, { code: 'PAYLOAD_TOO_LARGE' });
    expect((await ask(w)).status).toBe(413);
    expect((await read(await get(w, ''))).requests).toEqual([]);
    expect(counted(w)).toEqual([]);
  });

  it.each<[string[], boolean, boolean]>([[[], false, false], [['docs.requests'], true, false], [['docs.signatures'], false, true], [['docs.requests', 'docs.signatures'], true, true]])('with %j on', async (keys, uploads, signatures) => {
    const w = await world({ keys });
    expect(await read(await get(w, '/options'))).toMatchObject({ canSend: uploads, canAskSignature: signatures });
    const signed = await ask(w);
    if (signatures) expect(signed.status).toBe(201);
    else expect(await reason(signed)).toEqual([409, 'SIGNATURES_OFF']);
    const asked = await post(w, '', { documents: [{ documentType: 'id_card' }], recipient: { name: 'Q', email: EMAIL }, language: 'ar' });
    if (uploads) expect(asked.status).toBe(201);
    else expect(await reason(asked)).toEqual([409, 'REQUESTS_OFF']);
  });

  it('says the same when Makhzan itself has signatures off', async () => {
    const w = await world();
    refuse(w, 403, { code: 'NOT_ENTITLED', key: 'docs.signatures' });
    expect(await reason(await ask(w))).toEqual([409, 'SIGNATURES_OFF']);
  });

  it('is for who may write to the client: a reader, its owner and another office are refused as on documents', async () => {
    const w = await world();
    const other = await officeOf(w.h, ['docs.signatures']);
    for (const who of [w.owner, other.who, await person(w.h)]) expect((await ask(w, form(), who)).status).toBe(404);
    const reading = await world({ canWrite: false });
    expect(await reason(await ask(reading))).toEqual([403, 'ACCOUNTANT_READ_ONLY']);
    expect(await read(await get(reading, '/options'))).toMatchObject({ canAskSignature: false });
    expect([w.makhzan.calls.length, reading.makhzan.calls.length]).toEqual([0, 0]);
  });

  it('counts in the month, and the same key works once there is room', async () => {
    const w = await world();
    const key = idem();
    w.makhzan.month = { used: 5, limit: 5 };
    expect(await details(await ask(w, form(), w.a.who, key))).toEqual([409, { reason: 'MONTHLY_LIMIT', used: 5, limit: 5, nextMonthStartsOn: NEXT_MONTH }]);
    expect(await read(await get(w, '/usage'))).toMatchObject({ used: 5, limit: 5 });
    w.makhzan.month = { used: 5, limit: 6 };
    expect((await ask(w, form(), w.a.who, key)).status).toBe(201);
    expect(w.makhzan.month.used).toBe(6);
  });
});

describe('following a signature (MUT-2688)', () => {
  async function signed() {
    const w = await world();
    const made = await read(await ask(w));
    const id = theirs(w);
    w.makhzan.sign(id, 0, SEALED);
    return { w, made, id, document: made.documents[0].id as string };
  }

  it('fetches the sealed PDF once over two sweeps and opens it for both sides', async () => {
    const { w, made, id, document } = await signed();
    await hook(w, id);
    await hook(w, id, 'document.signed');
    await sweep(w);
    await sweep(w);
    expect(w.makhzan.calls.filter((c) => c.path.endsWith('/file'))).toHaveLength(1);
    await scanAll(w.h.store, w.storage);
    const view = await read(await get(w, `/${made.id}`));
    expect(view).toMatchObject({ status: 'COMPLETED', documents: [{ kind: 'SIGN', status: 'SIGNED', tooLate: false, paper: null, file: { state: 'READY', mimeType: 'application/pdf', sizeBytes: SEALED.byteLength } }] });
    expect((await get(w, `/${made.id}/documents/${document}/file`)).status).toBe(200);
    expect((await own(w, `/${made.id}/documents/${document}/signed-copy`)).status).toBe(200);
    expect(counted(w)).toEqual([{ name: 'signature_request_sent', properties: { source_app: 'mtb3a' } }, { name: 'signature_request_signed', properties: { source_app: 'mtb3a' } }]);
  });

  it('is never sent back or added to business papers', async () => {
    const { w, made, id, document } = await signed();
    await hook(w, id);
    await sweep(w);
    await scanAll(w.h.store, w.storage);
    const at = `/${made.id}/documents/${document}`;
    expect(await reason(await post(w, `${at}/send-back`, { submission: 1, reason: 'Again' }))).toEqual([409, 'SIGNED_DOCUMENT']);
    expect(await reason(await post(w, `${at}/add-to-papers`, { submission: 1, replaces: null }))).toEqual([409, 'SIGNED_DOCUMENT']);
    expect(await read(await post(w, `/${made.id}/add-to-papers`))).toEqual({ added: [], skipped: [{ documentId: document, reason: 'NO_PLACE' }] });
    expect(w.makhzan.calls.some((c) => c.path.endsWith('/send-back'))).toBe(false);
  });

  it('counts a refusal to sign once, with nothing of who or why', async () => {
    const w = await world();
    const made = await read(await ask(w));
    const id = theirs(w);
    w.makhzan.change(id, { status: 'DECLINED', declineReason: 'NOT_AGREED', declineNote: 'No' });
    await hook(w, id, 'request.declined');
    await sweep(w);
    await sweep(w);
    expect(await read(await get(w, `/${made.id}`))).toMatchObject({ status: 'DECLINED', declineReason: 'NOT_AGREED', declineNote: 'No' });
    expect(counted(w).slice(1)).toEqual([{ name: 'signature_request_declined', properties: { source_app: 'mtb3a' } }]);
  });

  it('one nobody signed in time says so on both sides, is not reminded of, and can be cancelled', async () => {
    const w = await world();
    const made = await read(await ask(w));
    const id = theirs(w);
    expect(await read(await own(w, `/${made.id}`))).toMatchObject({ toSign: true, documents: [{ tooLate: false }] });
    w.makhzan.requests.get(id)!.view.items[0].problem = 'DELETED';
    w.makhzan.change(id, {});
    await hook(w, id, 'document.deleted');
    await sweep(w);
    expect(await read(await get(w, `/${made.id}`))).toMatchObject({ status: 'PENDING', documents: [{ tooLate: true }] });
    expect((await read(await get(w, ''))).requests[0].documents).toEqual([{ id: made.documents[0].id, kind: 'SIGN', tooLate: true, documentType: 'custom', name: NAME, status: 'PENDING' }]);
    expect(await read(await own(w, `/${made.id}`))).toMatchObject({ toSign: false, documents: [{ tooLate: true }] });
    expect(await reason(await own(w, `/${made.id}/sign-link`, { method: 'POST' }))).toEqual([409, 'TOO_LATE']);
    expect(await reason(await post(w, `/${made.id}/remind`))).toEqual([409, 'TOO_LATE']);
    expect(w.makhzan.calls.some((c) => c.path.endsWith('/remind') || c.path.endsWith('/link'))).toBe(false);
    expect(await read(await post(w, `/${made.id}/cancel`))).toMatchObject({ status: 'CANCELLED' });
  });
});
