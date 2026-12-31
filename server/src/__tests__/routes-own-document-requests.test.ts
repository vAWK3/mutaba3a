import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { scanAll } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { createClientTeller } from '../document-requests/client-news.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { businessOf, DAY, idem, issuingHarness, JOB, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';
import { CODE, delivery, FakeMakhzan, HOOK_SECRET, LINK, MASKED, PDF } from './helpers/makhzan.js';

/** MUT-2687 (ADR-801): the owners of a profile read what accountants' offices ask of it, are told of it, and sign. */

const MINUTE = 60_000;
/** 11:00 in Jerusalem: not quiet. */
const NOW = new Date('2026-11-06T09:00:00Z');
/** A phone from before it can word the rows, and one that can. */
const PHONE = { 'x-app-platform': 'ios' };
const KNOWS = { ...PHONE, 'x-mutaba3a-notices': 'requests' };

async function officeOf(h: AccountantHarness, name: string) {
  const who = await person(h, { displayName: `${name} accountant` });
  const officeId = await businessOf(h, who, name);
  expect(await h.store.accountantGrants.adoptOffice({ accountantUserId: who.userId, organizationId: officeId, at: h.now() })).toBe(true);
  await h.store.integrations.connect({ organizationId: officeId, provider: 'DOCS', externalTenantId: officeId, displayName: 'Makhzan', connectedByApiKeyId: null, at: h.now() });
  await h.store.entitlements.grant({ row: { id: randomUUID(), organizationId: officeId, key: 'docs.requests', limits: null, source: 'OPERATOR', sourceProvider: null, sourceRef: null, startsAt: h.now(), endsAt: null, revokedAt: null, grantedBy: 'operator', createdAt: h.now() }, audit: [] });
  return { who, officeId, name };
}
type Office = Awaited<ReturnType<typeof officeOf>>;

async function world(over: Partial<AppDependencies> = {}) {
  const store = new MemoryLedgerStore();
  const makhzan = new FakeMakhzan();
  const storage = new MemoryAttachmentStorage();
  const sender = new FakePushSender();
  const lines: string[] = [];
  const logger = pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) });
  const h = issuingHarness({ store, businessPapers: true, businessHome: true, accountantWrite: true, clientAnswers: 'all', attachments: storage, attachmentUrlTtlSeconds: 600, makhzan: { client: makhzan.client, webhookSecret: HOOK_SECRET }, push: createPushService({ store, sender, logger }), logger, ...over });
  h.setNow(NOW);
  const office = await officeOf(h, 'Hadi Office');
  const owner = await person(h, { displayName: 'Owner Person' });
  const profileId = await businessOf(h, owner, 'Client Ltd');
  const w = { h, store, makhzan, storage, sender, lines, office, owner, profileId };
  await link(w, office);
  return w;
}
type World = Awaited<ReturnType<typeof world>>;

async function link(w: Pick<World, 'h' | 'owner' | 'profileId'>, office: Office, profileId = w.profileId): Promise<string> {
  await shared(w.h, w.owner, profileId, office.who);
  const grants = await read(await w.h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: w.owner.auth }));
  const grant = (grants.items ?? grants).find((g: Loose) => g.email === office.who.email);
  expect((await w.h.app.request(`/v1/profiles/${profileId}/accountants/${grant.id}/write`, json({ canWrite: true }, w.owner.auth, 'PUT'))).status).toBe(200);
  return grant.id as string;
}
async function ask(w: World, over: Loose = {}, office = w.office, profileId = w.profileId): Promise<string> {
  const res = await w.h.app.request(`/v1/clients/${profileId}/document-requests`, json({ documents: [{ documentType: 'id_card' }, { name: 'Lease' }], recipient: { name: 'Quentin Recipient', email: 'quentin@example.test' }, language: 'ar', dueOn: '2026-11-20', ...over }, { ...office.who.auth, ...idem() }));
  expect(res.status).toBe(201);
  return (await read(res)).id;
}
const theirs = (w: World) => [...w.makhzan.requests.keys()].at(-1)!;
const mine = (w: World, path = '', who: Person = w.owner, profileId = w.profileId) => w.h.app.request(`/v1/document-requests${path}`, { headers: who.on(profileId) });
const signLink = (w: World, id: string, who: Person = w.owner, profileId = w.profileId) => w.h.app.request(`/v1/document-requests/${id}/sign-link`, json({}, who.on(profileId)));
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
function pagesOf(...files: Uint8Array[]): FormData {
  const form = new FormData();
  for (const bytes of files) form.append('files', new Blob([bytes.slice().buffer as ArrayBuffer]), 'whatever.bin');
  return form;
}
const sweep = (w: World) => w.h.app.request('/jobs/v1/makhzan/sweep', { method: 'POST', headers: JOB });
/** The webhook keeps the event; the minute's sweep reads the request. */
const hear = async (w: World, id = theirs(w)) => {
  expect((await w.h.app.request('/webhooks/makhzan', delivery(w.makhzan.event(id), w.h.now()))).status).toBe(200);
  await sweep(w);
};
const later = (w: World, ms: number) => w.h.setNow(new Date(w.h.now().getTime() + ms));
const phone = async (w: World, who: Person, token: string) => expect((await w.h.app.request('/v1/push-devices', json({ platform: 'ios', token }, who.auth))).status).toBeLessThan(300);
const pushed = (w: World) => w.sender.deliveries.map((d) => [d.token, d.title, d.body]);
const bell = async (w: World, who = w.owner, headers: Record<string, string> = KNOWS) => ((await read(await w.h.app.request('/v1/me/notifications', { headers: { ...who.auth, ...headers } }))).items as Loose[]).filter((i) => i.target.type === 'document_request');
const dot = async (w: World, who = w.owner, headers: Record<string, string> = KNOWS) => (await read(await w.h.app.request('/v1/me', { headers: { ...who.auth, ...headers } }))).notificationsUnread;
const reason = async (res: Response) => [res.status, (await read(res)).error.details?.reason];

async function memberOf(w: World, role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER') {
  const who = await person(w.h, { displayName: `A ${role}` });
  await w.store.memberships.grant(who.userId, w.profileId, w.h.now());
  await reroleMember(w.store, who.userId, w.profileId, role);
  return who;
}

describe('what an office asks, on the client’s side (MUT-2687)', () => {
  it('shows an owner the open requests with their documents, never the recipient, a link or a code', async () => {
    const w = await world();
    const id = await ask(w);
    const { requests } = await read(await mine(w));
    expect(requests).toEqual([
      {
        id, officeName: 'Hadi Office', status: 'PENDING', dueOn: '2026-11-20', overdue: false, createdAt: NOW.toISOString(), toSign: false, signer: null, signerIsYou: false,
        documents: [
          { id: expect.any(String), kind: 'UPLOAD', documentType: 'id_card', name: null, status: 'PENDING', rejectReason: null, problem: null, checking: false, submission: 0, tooLate: false },
          { id: expect.any(String), kind: 'UPLOAD', documentType: 'custom', name: 'Lease', status: 'PENDING', rejectReason: null, problem: null, checking: false, submission: 0, tooLate: false },
        ],
      },
    ]);
    const one = await mine(w, `/${id}`);
    expect(one.headers.get('cache-control')).toContain('no-store');
    expect(await read(one)).toEqual({ ...requests[0], fresh: true });
    expect(JSON.stringify(requests)).not.toMatch(/uentin|SECRET-LINK/);
    later(w, 15 * DAY);
    expect((await read(await mine(w))).requests[0].overdue).toBe(true);
  });

  it('asks Makhzan now with `latest`, however lately it was read', async () => {
    const w = await world();
    const id = await ask(w);
    w.makhzan.upload(theirs(w), 0);
    expect((await read(await mine(w, `/${id}`))).documents[0].status).toBe('PENDING');
    expect(await read(await mine(w, `/${id}?latest=true`))).toMatchObject({ fresh: true, documents: [{ status: 'SUBMITTED' }, {}] });
    w.makhzan.down = 'unreachable';
    expect((await read(await mine(w, `/${id}?latest=true`))).fresh).toBe(false);
    expect((await mine(w, `/${id}?latest=1`)).status).toBe(422);
  });

  it('refuses the client’s accountant on every route, like the rest of the route matrix (MUT-559)', async () => {
    const w = await world();
    const id = randomUUID();
    const headers = w.office.who.on(w.profileId);
    const at = (path: string) => `/v1/document-requests${path}`;
    const answers = [
      await w.h.app.request(at(''), { headers }),
      await w.h.app.request(at(`/${id}`), { headers }),
      await w.h.app.request(at(`/${id}/documents/${randomUUID()}/signed-copy`), { headers }),
      await w.h.app.request(at(`/${id}/sign-link`), json({}, headers)),
      await w.h.app.request(at(`/${id}/decline`), json({ reason: 'OTHER' }, { ...headers, ...idem() })),
      await w.h.app.request(at(`/${id}/documents/${randomUUID()}/files`), { method: 'POST', body: pagesOf(PDF), headers: { ...headers, ...idem() } }),
    ];
    for (const res of answers) {
      expect(res.status).toBe(403);
      expect((await read(res)).error.details.reason).toBe('ACCOUNTANT_READ_ONLY');
    }
  });

  it('is for owners and co-owners; staff, the asking accountant and strangers find nothing', async () => {
    const w = await world();
    const id = await ask(w);
    const [coOwner, bookkeeper, submitter] = [await memberOf(w, 'OWNER'), await memberOf(w, 'BOOKKEEPER'), await memberOf(w, 'SUBMITTER')];
    expect((await mine(w, `/${id}`, coOwner)).status).toBe(200);
    for (const who of [bookkeeper, submitter]) {
      expect((await mine(w, '', who)).status).toBe(404);
      expect((await mine(w, `/${id}`, who)).status).toBe(404);
      expect((await signLink(w, id, who)).status).toBe(404);
    }
    for (const who of [w.office.who, await person(w.h)]) {
      for (const res of [await mine(w, '', who), await mine(w, `/${id}`, who), await signLink(w, id, who)]) {
        expect([403, 404]).toContain(res.status);
        expect(JSON.stringify(await read(res))).not.toContain('Lease');
      }
    }
  });

  it('keeps profiles apart, and hides an office whose access ended', async () => {
    const w = await world();
    const second = await officeOf(w.h, 'Second Office');
    const grantId = await link(w, second);
    const [first, other] = [await ask(w), await ask(w, {}, second)];
    expect((await read(await mine(w))).requests.map((r: Loose) => r.officeName).sort()).toEqual(['Hadi Office', 'Second Office']);
    // Neither office reads the other's through its own door.
    expect((await w.h.app.request(`/v1/clients/${w.profileId}/document-requests/${other}`, { headers: w.office.who.auth })).status).toBe(404);
    const elsewhere = await businessOf(w.h, w.owner, 'Another Ltd');
    expect((await read(await mine(w, '', w.owner, elsewhere))).requests).toEqual([]);
    expect((await mine(w, `/${first}`, w.owner, elsewhere)).status).toBe(404);
    expect((await w.h.app.request(`/v1/profiles/${w.profileId}/accountants/${grantId}`, { method: 'DELETE', headers: w.owner.auth })).status).toBeLessThan(300);
    expect((await read(await mine(w))).requests.map((r: Loose) => r.id)).toEqual([first]);
    expect((await mine(w, `/${other}`)).status).toBe(404);
    expect(await bell(w)).toHaveLength(1);
  });

  it('reads an open request again when it is old, and says when Makhzan did not answer', async () => {
    const w = await world();
    const id = await ask(w);
    w.makhzan.upload(theirs(w), 0);
    later(w, 2 * MINUTE);
    expect(await read(await mine(w, `/${id}`))).toMatchObject({ fresh: true, status: 'IN_PROGRESS', documents: [{ status: 'SUBMITTED' }, { status: 'PENDING' }] });
    w.makhzan.down = 'unreachable';
    later(w, 2 * MINUTE);
    expect(await read(await mine(w, `/${id}`))).toMatchObject({ fresh: false, status: 'IN_PROGRESS' });
  });

  it('keeps a closed request for 30 days', async () => {
    const w = await world();
    await ask(w);
    w.makhzan.change(theirs(w), { status: 'CANCELLED' });
    await hear(w);
    expect((await read(await mine(w))).requests).toMatchObject([{ status: 'CANCELLED' }]);
    later(w, 31 * DAY);
    expect((await read(await mine(w))).requests).toEqual([]);
  });

  it('works for a person’s own profile, and is not there without Makhzan', async () => {
    const w = await world();
    await link(w, w.office, w.owner.personalId);
    await ask(w, {}, w.office, w.owner.personalId);
    expect((await read(await mine(w, '', w.owner, w.owner.personalId))).requests).toHaveLength(1);
    const off = issuingHarness();
    const someone = await person(off);
    expect((await off.app.request('/v1/document-requests', { headers: someone.on(someone.personalId) })).status).toBe(404);
  });
});

describe('signing (MUT-2687)', () => {
  async function toSign() {
    const w = await world();
    const id = await ask(w, { documents: [{ name: 'Lease' }] });
    w.makhzan.toSign(theirs(w));
    await hear(w);
    return { w, id };
  }

  it('hands over Makhzan’s page and keeps it nowhere', async () => {
    const { w, id } = await toSign();
    expect(await read(await mine(w, `/${id}`))).toMatchObject({ toSign: true, signer: 'Quentin Recipient', documents: [{ kind: 'SIGN' }] });
    expect(JSON.stringify(await read(await mine(w)))).not.toContain('example.test');
    const res = await signLink(w, id);
    expect([res.status, res.headers.get('cache-control'), await read(res)]).toEqual([200, 'no-store', { url: `${LINK}.opening-1` }]);
    const call = w.makhzan.calls.at(-1)!;
    expect(call.path).toMatch(/\/link$/);
    // Makhzan's record says that the client's side saw the link, not the office (MAKH-87).
    expect(call.body).toEqual({ requestedBy: { id: w.owner.userId, name: 'Owner Person' }, renew: false, side: 'RECIPIENT' });
    const audit = await w.store.audit.listByOrganization(w.profileId, 100);
    expect(audit.filter((e) => e.action === 'document_request.sign_opened')).toMatchObject([{ actorId: w.owner.userId, entityId: id }]);
    expect((await w.store.audit.listByOrganization(w.office.officeId, 100)).some((e) => e.action === 'document_request.sign_opened')).toBe(false);
    expect(w.lines.join('') + JSON.stringify(audit)).not.toContain('SECRET-LINK');
    // Each tap has an address of its own.
    expect(await read(await signLink(w, id))).toEqual({ url: `${LINK}.opening-2` });
  });

  it('says whether the signed-in person is the one who signs, by the address the office gave, and never names it', async () => {
    const w = await world();
    const coOwner = await memberOf(w, 'OWNER');
    const id = await ask(w, { recipient: { name: 'Quentin Recipient', email: ` ${coOwner.email.toUpperCase()} `.trim() } });
    w.makhzan.toSign(theirs(w), 1);
    await hear(w);
    const seen = async (who: Person) => [(await read(await mine(w, '', who))).requests[0], await read(await mine(w, `/${id}`, who))];
    for (const view of await seen(coOwner)) expect(view).toMatchObject({ toSign: true, signer: 'Quentin Recipient', signerIsYou: true });
    for (const view of await seen(w.owner)) expect(view).toMatchObject({ toSign: true, signer: 'Quentin Recipient', signerIsYou: false });
    const kept = JSON.stringify((await w.store.documentRequests.getForClient(w.profileId, id))!).toLowerCase();
    expect(kept).not.toContain(coOwner.email.toLowerCase());
    const office = await read(await w.h.app.request(`/v1/clients/${w.profileId}/document-requests/${id}`, { headers: w.office.who.auth }));
    expect(JSON.stringify([office, ...(await seen(w.owner))])).not.toMatch(/signerMark/);
  });

  it('drops a code that should not be there, and says so without it', async () => {
    const { w, id } = await toSign();
    delete w.makhzan.requests.get(theirs(w))!.view.recipient.email;
    expect(await read(await signLink(w, id))).toEqual({ url: `${LINK}.opening-1` });
    expect(w.lines.join('')).toContain('makhzan_code_with_sign_link');
    expect(w.lines.join('')).not.toContain('482913');
  });

  it('has nothing to open for documents to send, or once closed', async () => {
    const w = await world();
    const id = await ask(w);
    expect(await reason(await signLink(w, id))).toEqual([409, 'NOTHING_TO_SIGN']);
    w.makhzan.toSign(theirs(w));
    await hear(w);
    w.makhzan.change(theirs(w), { status: 'CANCELLED' });
    expect(await reason(await signLink(w, id))).toEqual([409, 'REQUEST_CLOSED']);
    expect(await reason(await signLink(w, id))).toEqual([409, 'NOTHING_TO_SIGN']);
  });

  it('gives the owners the signed copy, and no other file', async () => {
    const { w, id } = await toSign();
    const documentId = (await read(await mine(w, `/${id}`))).documents[0].id;
    const copy = (who = w.owner) => w.h.app.request(`/v1/document-requests/${id}/documents/${documentId}/signed-copy`, { headers: who.on(w.profileId) });
    expect((await copy()).status).toBe(404);
    w.makhzan.sign(theirs(w));
    await hear(w);
    expect(await reason(await copy())).toEqual([409, 'FILE_NOT_READY']);
    await sweep(w);
    await scanAll(w.store, w.storage);
    const res = await copy();
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'no-store']);
    expect((await read(res)).url).toContain('document-requests');
    expect((await copy(await memberOf(w, 'BOOKKEEPER'))).status).toBe(404);

    const sent = await ask(w, { documents: [{ documentType: 'id_card' }] });
    w.makhzan.upload(theirs(w));
    await hear(w);
    await sweep(w);
    await scanAll(w.store, w.storage);
    const upload = (await read(await mine(w, `/${sent}`))).documents[0].id;
    expect((await w.h.app.request(`/v1/document-requests/${sent}/documents/${upload}/signed-copy`, { headers: w.owner.on(w.profileId) })).status).toBe(404);
  });
});

describe('sending and declining (MUT-1851)', () => {
  const send = (w: World, id: string, documentId: string, files: Uint8Array[] = [PDF], key: Record<string, string> = idem(), who: Person = w.owner) =>
    w.h.app.request(`/v1/document-requests/${id}/documents/${documentId}/files`, { method: 'POST', body: pagesOf(...files), headers: { ...who.on(w.profileId), ...key } });
  const decline = (w: World, id: string, body: Loose = { reason: 'NOT_FOR_ME' }, key: Record<string, string> = idem(), who: Person = w.owner) => w.h.app.request(`/v1/document-requests/${id}/decline`, json(body, { ...who.on(w.profileId), ...key }));
  const handed = (w: World) => w.makhzan.calls.filter((c) => c.path.endsWith('/submission'));
  const trail = async (w: World, action: string) => (await w.store.audit.listByOrganization(w.profileId, 100)).filter((e) => e.action === `document_request.${action}`);
  async function asked(over: Loose = {}) {
    const w = await world();
    const id = await ask(w, over);
    const documents = (await read(await mine(w, `/${id}`))).documents as Loose[];
    return { w, id, documents, first: documents[0].id as string };
  }

  it('hands the pages to Makhzan in order, and says they are being checked until the scan is over', async () => {
    const { w, id, first } = await asked();
    const res = await send(w, id, first, [JPEG, PDF]);
    expect(res.status).toBe(200);
    expect((await read(res)).documents).toMatchObject([{ status: 'PENDING', checking: true }, { status: 'PENDING', checking: false }]);
    const [call] = handed(w);
    expect(call!.body.by).toEqual({ id: w.owner.userId, name: 'Owner Person' });
    expect(call!.body.pages).toEqual([JPEG, PDF]);
    // Nothing of it is kept here: MTB3A's copy comes with the webhook, as for a document sent through the link.
    const row = (await w.store.documentRequests.getForClient(w.profileId, id))!;
    expect(await w.store.documentRequests.filesOf(w.profileId, row.id)).toEqual([]);
    expect(await trail(w, 'client_sent')).toMatchObject([{ actorId: w.owner.userId, entityId: id, metadata: { documentId: first } }]);
    w.makhzan.upload(theirs(w), 0);
    await hear(w);
    expect((await read(await mine(w, `/${id}`))).documents[0]).toMatchObject({ status: 'SUBMITTED', checking: false });
  });

  it('goes on under the same key after the API died while it was sending: once at Makhzan, and only when no call can still be running', async () => {
    const { w, id, first } = await asked();
    const key = idem();
    const { userIdempotency } = w.store;
    // The process ends after Makhzan has it: the claim is neither completed nor released.
    const [complete, fail] = [userIdempotency.complete, userIdempotency.fail];
    Object.assign(userIdempotency, { complete: async () => { throw new Error('killed'); }, fail: async () => undefined });
    expect((await send(w, id, first, [PDF], key)).status).toBe(500);
    Object.assign(userIdempotency, { complete, fail });
    const code = async (res: Response) => [res.status, (await read(res)).error?.code];
    expect(await code(await send(w, id, first, [PDF], key))).toEqual([409, 'OPERATION_IN_PROGRESS']);
    later(w, 5 * MINUTE);
    expect(await code(await send(w, id, first, [PDF], key))).toEqual([409, 'OPERATION_IN_PROGRESS']);
    later(w, 1);
    expect(await code(await send(w, id, first, [JPEG], key))).toEqual([422, 'IDEMPOTENCY_KEY_REUSED']);
    const again = await send(w, id, first, [PDF], key);
    expect([again.status, (await read(again)).documents[0].checking]).toEqual([200, true]);
    expect(new Set(handed(w).map((c) => c.key)).size).toBe(1);
    expect((await send(w, id, first, [PDF], key)).headers.get('idempotent-replayed')).toBe('true');
  });

  it('leaves Home, Waiting for you and the bell while everything is being checked, and comes back when the scan refuses it', async () => {
    const { w, id, first } = await asked({ documents: [{ documentType: 'id_card' }] });
    const home = async () => (await read(await w.h.app.request(`/v1/profiles/${w.profileId}/home`, { headers: w.owner.auth }))).accountant.openDocumentRequests;
    expect(await home()).toHaveLength(1);
    expect((await send(w, id, first)).status).toBe(200);
    expect([await home(), await bell(w)]).toEqual([[], []]);
    const item = w.makhzan.requests.get(theirs(w))!.view.items[0];
    delete item.checking;
    Object.assign(item, { problem: 'INFECTED' });
    w.makhzan.change(theirs(w), {});
    await hear(w);
    expect(await home()).toMatchObject([{ requestId: id, waiting: 1 }]);
    expect((await read(await mine(w, `/${id}`))).documents[0]).toMatchObject({ status: 'PENDING', checking: false, problem: 'INFECTED' });
  });

  it('sends once for one key, whatever is lost on the way', async () => {
    const { w, id, first, documents } = await asked();
    const key = idem();
    w.makhzan.loseNextAnswer = true;
    expect(await reason(await send(w, id, first, [PDF], key))).toEqual([503, 'MAKHZAN_UNAVAILABLE']);
    // Makhzan had it: the same key finds it, and is not told somebody else was first.
    expect((await send(w, id, first, [PDF], key)).status).toBe(200);
    const again = await send(w, id, first, [PDF], key);
    expect([again.status, again.headers.get('idempotent-replayed')]).toEqual([200, 'true']);
    expect(handed(w)).toHaveLength(2);
    expect(new Set(handed(w).map((c) => c.key)).size).toBe(1);
    expect(await trail(w, 'client_sent')).toHaveLength(1);
    // Another file, or another document, is another request.
    expect((await read(await send(w, id, first, [JPEG], key))).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await read(await send(w, id, documents[1].id, [PDF], key))).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('can be sent again with the same key once Makhzan is back', async () => {
    const { w, id, first } = await asked();
    const key = idem();
    w.makhzan.down = 'unreachable';
    expect(await reason(await send(w, id, first, [PDF], key))).toEqual([503, 'MAKHZAN_UNAVAILABLE']);
    expect(await trail(w, 'client_sent')).toEqual([]);
    w.makhzan.down = null;
    expect((await send(w, id, first, [PDF], key)).status).toBe(200);
  });

  it('says what Makhzan says of the pages, and keeps no refusal: the key is free', async () => {
    const { w, id, first } = await asked();
    for (const [refusal, answer] of [
      [[409, 'IDEMPOTENCY_IN_FLIGHT'], [409, 'OPERATION_IN_PROGRESS', undefined]],
      [[429, 'RATE_LIMITED', { retryAfterSeconds: 5 }], [429, 'RATE_LIMITED', undefined]],
      [[409, 'TOO_MANY_FILES'], [422, 'VALIDATION_FAILED', 'TOO_MANY_FILES']],
      [[415, 'WRONG_KIND'], [422, 'VALIDATION_FAILED', 'WRONG_KIND']],
      [[422, 'UNREADABLE'], [422, 'VALIDATION_FAILED', 'UNREADABLE']],
      [[413, 'PAYLOAD_TOO_LARGE'], [413, 'PAYLOAD_TOO_LARGE', undefined]],
      [[409, 'NOT_AN_UPLOAD'], [409, 'CONFLICT', 'NOT_AN_UPLOAD']],
      [[409, 'ALREADY_SENT'], [409, 'CONFLICT', 'ALREADY_SENT']],
      [[409, 'REQUEST_CLOSED'], [409, 'CONFLICT', 'REQUEST_CLOSED']],
    ] as Array<[[number, string, Loose?], unknown[]]>) {
      const key = idem();
      w.makhzan.refuseAnswer = refusal;
      const res = await send(w, id, first, [PDF], key);
      const { error } = await read(res);
      expect([res.status, error.code, error.details?.reason]).toEqual(answer);
      expect((await send(w, id, first, [PDF], key)).status, refusal[1]).toBe(200);
      // As before the sending, for the next one.
      delete w.makhzan.requests.get(theirs(w))!.view.items[0].checking;
    }
    w.makhzan.refuseAnswer = [409, 'IDEMPOTENCY_IN_FLIGHT'];
    const key = idem();
    expect((await read(await decline(w, id, undefined, key))).error.code).toBe('OPERATION_IN_PROGRESS');
    expect((await decline(w, id, undefined, key)).status).toBe(200);
  });

  it('counts the sendings, so a phone knows that one it was unsure of arrived and came back', async () => {
    const { w, id, first } = await asked();
    const count = async () => (await read(await mine(w, `/${id}?latest=true`))).documents[0].submission;
    expect(await count()).toBe(0);
    expect((await send(w, id, first)).status).toBe(200);
    w.makhzan.upload(theirs(w), 0);
    Object.assign(w.makhzan.requests.get(theirs(w))!.view.items[0], { status: 'REJECTED', rejectReason: 'Blurred' });
    w.makhzan.change(theirs(w), { status: 'IN_PROGRESS' });
    expect(await count()).toBe(1);
    // A new key is a new sending.
    expect((await send(w, id, first)).status).toBe(200);
    expect(new Set(handed(w).map((c) => c.key)).size).toBe(2);
  });

  it('says when somebody was first, or the request is closed, and reads it again', async () => {
    const { w, id, first, documents } = await asked();
    w.makhzan.upload(theirs(w), 0);
    expect(await reason(await send(w, id, first))).toEqual([409, 'ALREADY_SENT']);
    expect((await read(await mine(w, `/${id}`))).documents[0].status).toBe('SUBMITTED');
    w.makhzan.change(theirs(w), { status: 'CANCELLED' });
    expect(await reason(await send(w, id, documents[1].id))).toEqual([409, 'REQUEST_CLOSED']);
    expect((await read(await mine(w))).requests[0].status).toBe('CANCELLED');
  });

  it('takes 1 to 20 PDF or JPEG files, 10 MB in all, by content', async () => {
    const { w, id, first } = await asked();
    expect(await reason(await send(w, id, first, []))).toEqual([422, 'FILE_REQUIRED']);
    expect(await reason(await send(w, id, first, [PDF, new TextEncoder().encode('GIF89a')]))).toEqual([422, 'WRONG_KIND']);
    expect(await reason(await send(w, id, first, Array.from({ length: 21 }, () => JPEG)))).toEqual([422, 'TOO_MANY_FILES']);
    const half = new Uint8Array(5 * 1024 * 1024 + 1);
    half.set(JPEG);
    expect((await send(w, id, first, [half, half])).status).toBe(413);
    expect((await send(w, id, first, [half, half, half])).status).toBe(413);
    expect(handed(w)).toEqual([]);
    w.makhzan.unreadable = true;
    expect(await reason(await send(w, id, first))).toEqual([422, 'UNREADABLE']);
    const bare = await w.h.app.request(`/v1/document-requests/${id}/documents/${first}/files`, { method: 'POST', body: pagesOf(PDF), headers: w.owner.on(w.profileId) });
    expect((await read(bare)).error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('is for the owners, for their own request, while the office may ask', async () => {
    const { w, id, first } = await asked();
    for (const who of [await memberOf(w, 'BOOKKEEPER'), await memberOf(w, 'SUBMITTER')]) {
      expect((await send(w, id, first, [PDF], idem(), who)).status).toBe(404);
      expect((await decline(w, id, undefined, idem(), who)).status).toBe(404);
    }
    expect((await send(w, id, randomUUID())).status).toBe(404);
    expect((await send(w, randomUUID(), first)).status).toBe(404);
    const grants = await read(await w.h.app.request(`/v1/profiles/${w.profileId}/accountants`, { headers: w.owner.auth }));
    const grant = (grants.items ?? grants).find((g: Loose) => g.email === w.office.who.email);
    expect((await w.h.app.request(`/v1/profiles/${w.profileId}/accountants/${grant.id}`, { method: 'DELETE', headers: w.owner.auth })).status).toBeLessThan(300);
    expect((await send(w, id, first)).status).toBe(404);
    expect((await decline(w, id)).status).toBe(404);
    expect(handed(w)).toEqual([]);
  });

  it('declines the whole request with a reason, once', async () => {
    const { w, id } = await asked();
    expect((await decline(w, id, { reason: 'BORED' })).status).toBeGreaterThanOrEqual(400);
    expect((await decline(w, id, { reason: 'OTHER', note: 'x'.repeat(501) })).status).toBeGreaterThanOrEqual(400);
    const key = idem();
    const body = { reason: 'OTHER', note: 'Closed that account' };
    const res = await decline(w, id, body, key);
    expect([res.status, (await read(res)).status]).toEqual([200, 'DECLINED']);
    expect((await decline(w, id, body, key)).headers.get('idempotent-replayed')).toBe('true');
    const calls = w.makhzan.calls.filter((c) => c.path.endsWith('/decline'));
    expect(calls.map((c) => c.body)).toEqual([{ by: { id: w.owner.userId, name: 'Owner Person' }, ...body }]);
    const audit = await trail(w, 'client_declined');
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit) + w.lines.join('')).not.toContain('Closed that account');
    expect(await reason(await decline(w, id))).toEqual([409, 'REQUEST_CLOSED']);
  });

  it('leaves a document to sign to Makhzan’s page', async () => {
    const { w, id, first } = await asked({ documents: [{ name: 'Lease' }] });
    w.makhzan.toSign(theirs(w));
    await hear(w);
    expect(await reason(await send(w, id, first))).toEqual([409, 'NOT_AN_UPLOAD']);
    expect(await reason(await decline(w, id))).toEqual([409, 'NOT_AN_UPLOAD']);
    expect((await read(await mine(w, `/${id}`))).status).toBe('PENDING');
  });
});

describe('confirming the first answer to an office (MUT-1851, MAKH-99)', () => {
  const at = (id: string, path: string) => `/v1/document-requests/${id}${path}`;
  const post = (w: World, path: string, body?: Loose, who: Person = w.owner) => w.h.app.request(path, json(body ?? {}, who.on(w.profileId)));
  const askCode = (w: World, id: string, who?: Person) => post(w, at(id, '/confirmation/code'), undefined, who);
  const typeCode = (w: World, id: string, code = CODE, who?: Person) => post(w, at(id, '/confirmation'), { code }, who);
  const details = async (res: Response) => [res.status, (await read(res)).error.details];
  const calls = (w: World, end: string) => w.makhzan.calls.filter((c) => c.path.endsWith(end));
  async function asked(confirm: FakeMakhzan['confirm'] = 'first') {
    const w = await world();
    const id = await ask(w);
    w.makhzan.confirm = confirm;
    const [first] = (await read(await mine(w, `/${id}`))).documents as Loose[];
    const send = (key: Record<string, string> = idem(), who: Person = w.owner) => w.h.app.request(at(id, `/documents/${first.id}/files`), { method: 'POST', body: pagesOf(PDF), headers: { ...who.on(w.profileId), ...key } });
    const decline = (key: Record<string, string> = idem()) => w.h.app.request(at(id, '/decline'), json({ reason: 'NOT_FOR_ME' }, { ...w.owner.on(w.profileId), ...key }));
    return { w, id, first, send, decline };
  }

  it('refuses the first document, takes the code, and the same key then stores it once', async () => {
    const { w, id, send } = await asked();
    const key = idem();
    // As often as it is tried: the refusal is not kept under the key.
    for (let i = 0; i < 2; i += 1) {
      const res = await send(key);
      expect(res.headers.get('idempotent-replayed')).toBeNull();
      expect(await details(res)).toEqual([409, { reason: 'CONFIRM_FIRST', ways: ['code'], email: MASKED }]);
    }
    expect(w.makhzan.mailed).toBe(0);
    const code = await askCode(w, id);
    expect([code.status, code.headers.get('cache-control'), await read(code)]).toEqual([200, 'private, no-store', { confirmed: false, email: MASKED, minutes: 10 }]);
    expect([w.makhzan.mailed, (await read(await typeCode(w, id)))]).toEqual([1, { confirmed: true }]);
    const sent = await send(key);
    expect([sent.status, (await read(sent)).documents[0].checking]).toEqual([200, true]);
    expect((await send(key)).headers.get('idempotent-replayed')).toBe('true');
    expect(new Set(calls(w, '/submission').map((c) => c.key)).size).toBe(1);
    expect((await w.store.audit.listByOrganization(w.profileId, 100)).filter((e) => e.action === 'document_request.client_sent')).toHaveLength(1);
    // A code that is no longer needed: nothing is sent.
    expect([await read(await askCode(w, id)), w.makhzan.mailed]).toEqual([{ confirmed: true, email: null, minutes: null }, 1]);
  });

  it('declines first the same way', async () => {
    const { w, id, decline } = await asked();
    const key = idem();
    expect(await reason(await decline(key))).toEqual([409, 'CONFIRM_FIRST']);
    expect((await read(await mine(w, `/${id}`))).status).toBe('PENDING');
    await askCode(w, id);
    await typeCode(w, id);
    const res = await decline(key);
    expect([res.status, (await read(res)).status]).toEqual([200, 'DECLINED']);
  });

  it('says which way a code was refused, and passes no other', async () => {
    const { w, id } = await asked();
    expect(await details(await typeCode(w, id))).toEqual([422, { reason: 'CODE_EXPIRED' }]);
    await askCode(w, id);
    expect(await details(await typeCode(w, id, '000000'))).toEqual([422, { reason: 'CODE_WRONG', triesLeft: 4 }]);
    for (const [refusal, answer] of [
      [[403, 'CODE_WRONG', { triesLeft: 0 }], [422, { reason: 'CODE_WRONG', triesLeft: 0 }]],
      [[409, 'WAY_NOT_OFFERED', { ways: ['code'] }], [409, { reason: 'WAY_NOT_OFFERED', ways: ['code'] }]],
      [[403, 'CANNOT_CONFIRM', { ways: [] }], [409, { reason: 'CANNOT_CONFIRM', ways: [] }]],
      [[403, 'BUSINESS_STOPPED'], [503, { reason: 'BUSINESS_STOPPED' }]],
      [[403, 'FORBIDDEN'], [503, { reason: 'FORBIDDEN' }]],
      [[409, 'REQUEST_CLOSED'], [409, { reason: 'REQUEST_CLOSED' }]],
    ] as Array<[[number, string, Loose?], unknown[]]>) {
      w.makhzan.refuseConfirming = refusal;
      expect(await details(await typeCode(w, id))).toEqual(answer);
    }
    w.makhzan.refuseConfirming = [502, 'MAIL_FAILED'];
    expect(await details(await askCode(w, id))).toEqual([503, { reason: 'MAIL_FAILED' }]);
    w.makhzan.refuseConfirming = [429, 'RATE_LIMITED', { retryAfterSeconds: 42 }];
    const limited = await askCode(w, id);
    expect([limited.headers.get('retry-after'), ...(await details(limited))]).toEqual(['42', 429, { retryAfterSeconds: 42 }]);
  });

  it('keeps no refusal that the person or we can put right: no way to confirm, no right to answers, a stopped office', async () => {
    const { w, send, decline } = await asked('cannot');
    const [key, other] = [idem(), idem()];
    expect(await details(await send(key))).toEqual([409, { reason: 'CANNOT_CONFIRM', ways: [] }]);
    w.makhzan.confirm = 'forbidden';
    expect(await reason(await send(key))).toEqual([503, 'FORBIDDEN']);
    expect(await reason(await decline(other))).toEqual([503, 'FORBIDDEN']);
    w.makhzan.confirm = 'off';
    expect((await send(key)).status).toBe(200);
    expect((await decline(other)).status).toBe(200);
  });

  it('names the signed-in person only, and nobody can name an address', async () => {
    const { w, id, send } = await asked();
    const by = { id: w.owner.userId, name: 'Owner Person' };
    expect((await post(w, at(id, '/confirmation/code'), { by: { id: 'someone', name: 'Else' }, email: 'mine@example.test' })).status).toBe(200);
    for (const body of [{ code: CODE, by }, { code: CODE, email: 'mine@example.test' }, { code: '12345' }, { code: 482913 }, { passkey: 'x' }, {}]) expect((await post(w, at(id, '/confirmation'), body)).status, JSON.stringify(body)).toBe(422);
    expect(calls(w, '/confirmation')).toEqual([]);
    expect((await typeCode(w, id)).status).toBe(200);
    expect([...calls(w, '/confirmation/code'), ...calls(w, '/confirmation')].map((c) => c.body)).toEqual([{ by }, { by, code: CODE }]);
    // The co-owner is another person: theirs to confirm.
    const coOwner = await memberOf(w, 'OWNER');
    expect(await reason(await send(idem(), coOwner))).toEqual([409, 'CONFIRM_FIRST']);
    expect((await send()).status).toBe(200);
  });

  it('is for the owners of that request, and Makhzan hears of nobody else', async () => {
    const { w, id } = await asked();
    for (const who of [await memberOf(w, 'BOOKKEEPER'), await memberOf(w, 'SUBMITTER')]) {
      expect((await askCode(w, id, who)).status).toBe(404);
      expect((await typeCode(w, id, CODE, who)).status).toBe(404);
    }
    expect((await askCode(w, randomUUID())).status).toBe(404);
    expect((await typeCode(w, randomUUID())).status).toBe(404);
    expect(w.makhzan.calls.filter((c) => c.path.includes('/confirmation'))).toEqual([]);
  });

  it('keeps the code nowhere: not in a log, the trail or the request', async () => {
    const { w, id } = await asked();
    await askCode(w, id);
    for (const code of ['739164', CODE]) await typeCode(w, id, code);
    w.makhzan.down = 500;
    expect((await typeCode(w, id, '739164')).status).toBe(503);
    const row = await w.store.documentRequests.getForClient(w.profileId, id);
    const kept = w.lines.join('') + JSON.stringify([await w.store.audit.listByOrganization(w.profileId, 100), row]);
    expect(kept).toContain('/confirmation');
    for (const secret of ['739164', CODE, MASKED]) expect(kept).not.toContain(secret);
  });
});

describe('telling the owners (MUT-2687)', () => {
  it('pushes the office’s name to every owner once: asked, and a document needed again', async () => {
    const w = await world();
    const coOwner = await memberOf(w, 'OWNER');
    const staff = await memberOf(w, 'BOOKKEEPER');
    await phone(w, w.owner, 'owner');
    await phone(w, coOwner, 'co-owner');
    await phone(w, staff, 'staff');
    const id = await ask(w);
    expect(pushed(w).sort()).toEqual([['co-owner', 'Hadi Office', 'Document request'], ['owner', 'Hadi Office', 'Document request']]);
    expect(w.sender.deliveries[0]!.data).toEqual({ kind: 'document_request', requestId: id, profileId: w.profileId });
    expect(JSON.stringify(w.sender.deliveries)).not.toMatch(/Lease|uentin/);

    later(w, DAY);
    w.sender.deliveries.length = 0;
    w.makhzan.upload(theirs(w), 0);
    await hear(w);
    const item = w.makhzan.requests.get(theirs(w))!.view.items[0];
    Object.assign(item, { status: 'REJECTED', rejectReason: 'Blurred' });
    w.makhzan.change(theirs(w), {});
    await hear(w);
    await sweep(w);
    await hear(w);
    await sweep(w);
    expect(pushed(w).sort()).toEqual([['co-owner', 'Hadi Office', 'A document is needed again'], ['owner', 'Hadi Office', 'A document is needed again']]);
    expect(JSON.stringify(w.sender.deliveries)).not.toContain('Blurred');
  });

  it('is not there and says nothing while CLIENT_ANSWERS is off', async () => {
    const w = await world({ clientAnswers: [] });
    await phone(w, w.owner, 'owner');
    await ask(w);
    expect(pushed(w)).toEqual([]);
    expect(await bell(w)).toEqual([]);
    expect((await read(await w.h.app.request(`/v1/profiles/${w.profileId}/home`, { headers: w.owner.auth }))).accountant.openDocumentRequests).toEqual([]);
    expect((await read(await w.h.app.request('/v1/waiting', { headers: { ...w.owner.on(w.profileId), ...PHONE } }))).groups.map((g: Loose) => g.source)).not.toContain('document_request');
    expect((await mine(w)).status).toBe(404);
    expect((await signLink(w, randomUUID())).status).toBe(404);
  });

  it('reminds in MTB3A a client asked without an email, once in 24 hours', async () => {
    const w = await world();
    const id = await ask(w, { recipient: { name: 'Quentin Recipient' } });
    const remind = () => w.h.app.request(`/v1/clients/${w.profileId}/document-requests/${id}/remind`, json({}, { ...w.office.who.auth, ...idem() }));
    // Nobody has the app on a phone yet.
    expect(await reason(await remind())).toEqual([409, 'NO_EMAIL']);
    await phone(w, w.owner, 'owner');
    const reminded = await remind();
    expect([reminded.status, (await read(reminded)).remindedAt]).toEqual([200, NOW.toISOString()]);
    expect(pushed(w)).toEqual([['owner', 'Hadi Office', 'Document request reminder']]);
    later(w, DAY - MINUTE);
    const again = await read(await remind());
    expect(again.error.details).toEqual({ reason: 'REMINDED', retryAfterSeconds: 60 });
    later(w, MINUTE);
    expect((await remind()).status).toBe(200);
    expect(pushed(w)).toHaveLength(2);
    expect(w.makhzan.calls.filter((c) => c.path.endsWith('/remind'))).toHaveLength(1);
  });

  it('neither tells nor counts on a locked business', async () => {
    const w = await world();
    await phone(w, w.owner, 'owner');
    const id = await ask(w, { recipient: { name: 'Quentin Recipient' } });
    const row = (await w.store.documentRequests.getForClient(w.profileId, id))!;
    const sent: string[] = [];
    const teller = (billingGate: boolean) => createClientTeller({ store: w.store, eventPush: { send: async (userId) => (sent.push(userId), { status: 'sent' }) }, logger: pino({ level: 'silent' }), now: w.h.now, billingGate, offices: 'all' });
    // A trial long over, never paid.
    await w.store.billing.setTrialStart(w.owner.userId, new Date(NOW.getTime() - 60 * DAY));
    await teller(true).tell(row, 'REMINDED');
    expect([sent, await teller(true).reaches(w.profileId, w.office.officeId)]).toEqual([[], false]);
    await teller(false).tell(row, 'REMINDED');
    expect([sent, await teller(false).reaches(w.profileId, w.office.officeId)]).toEqual([[w.owner.userId], true]);
  });

  it('a reminder by email also reaches the phone', async () => {
    const w = await world();
    const id = await ask(w);
    await phone(w, w.owner, 'owner');
    expect((await w.h.app.request(`/v1/clients/${w.profileId}/document-requests/${id}/remind`, json({}, { ...w.office.who.auth, ...idem() }))).status).toBe(200);
    expect(pushed(w)).toEqual([['owner', 'Hadi Office', 'Document request reminder']]);
  });

  it('rings the bell until it is read, and again when a document is sent back', async () => {
    const w = await world();
    // The accountant's own connection is news of its own.
    await w.h.app.request('/v1/me/notifications/read-all', { method: 'POST', headers: { ...w.owner.auth, ...KNOWS } });
    const id = await ask(w);
    expect(await dot(w)).toBe(true);
    expect(await bell(w)).toEqual([{ id: `document_request:${id}`, kind: 'reminder', reminderKind: 'document_request', profileId: w.profileId, profileName: 'Client Ltd', subject: 'Hadi Office', at: NOW.toISOString(), read: false, target: { type: 'document_request', profileId: w.profileId, requestId: id } }]);
    // A phone from before it can word the row gets none, and no dot.
    expect(await bell(w, w.owner, PHONE)).toEqual([]);
    expect(await dot(w, w.owner, PHONE)).toBe(false);
    // MUT-2690: the portal has its page, so it gets the row without naming anything.
    expect([(await bell(w, w.owner, {})).map((i) => i.id), await dot(w, w.owner, {})]).toEqual([[`document_request:${id}`], true]);
    const staff = await memberOf(w, 'BOOKKEEPER');
    expect(await bell(w, staff)).toEqual([]);
    const readOne = (who: Person) => w.h.app.request(`/v1/me/notifications/${encodeURIComponent(`document_request:${id}`)}/read`, { method: 'POST', headers: { ...who.auth, ...KNOWS } });
    expect((await readOne(staff)).status).toBe(404);
    expect((await readOne(w.owner)).status).toBe(204);
    expect([(await bell(w))[0]!.read, await dot(w)]).toEqual([true, false]);

    later(w, MINUTE);
    w.makhzan.upload(theirs(w), 0);
    Object.assign(w.makhzan.requests.get(theirs(w))!.view.items[0], { status: 'REJECTED', rejectReason: 'Blurred' });
    await hear(w);
    expect(await bell(w)).toMatchObject([{ reminderKind: 'document_sent_back', read: false }]);
    expect((await w.h.app.request('/v1/me/notifications/read-all', { method: 'POST', headers: { ...w.owner.auth, ...KNOWS } })).status).toBe(204);
    expect(await dot(w)).toBe(false);
    w.makhzan.change(theirs(w), { status: 'CANCELLED' });
    await hear(w);
    expect(await bell(w)).toEqual([]);
  });

  it('is on Home and in Waiting for you while it is open, for owners', async () => {
    const w = await world();
    const id = await ask(w, { documents: [{ documentType: 'id_card' }, { name: 'Lease' }] });
    w.makhzan.upload(theirs(w), 0);
    await hear(w);
    const home = async (who = w.owner) => (await read(await w.h.app.request(`/v1/profiles/${w.profileId}/home`, { headers: who.auth }))).accountant;
    const waiting = async (who = w.owner, profileId = w.profileId) => (await read(await w.h.app.request('/v1/waiting', { headers: { ...who.on(profileId), ...PHONE } }))).groups.find((g: Loose) => g.source === 'document_request');
    expect(await home()).toMatchObject({ latest: null, openDocumentRequests: [{ requestId: id, officeName: 'Hadi Office', dueOn: '2026-11-20', overdue: false, waiting: 1, toSign: false }] });
    expect(await waiting()).toMatchObject({ filter: 'DOCUMENTS', count: 1, items: [{ id: `document_request:${id}`, action: 'OPEN', opens: { kind: 'DOCUMENT_REQUEST', id, params: { kind: 'UPLOAD' } }, party: 'Hadi Office', dueOn: '2026-11-20', count: 1 }] });
    // MUT-2690: the portal shows it too.
    expect(JSON.stringify(await read(await w.h.app.request('/v1/waiting', { headers: w.owner.on(w.profileId) })))).toContain(`document_request:${id}`);
    const staff = await memberOf(w, 'BOOKKEEPER');
    expect([await home(staff), await waiting(staff)]).toEqual([null, undefined]);
    w.makhzan.toSign(theirs(w), 1);
    await hear(w);
    expect((await waiting()).items[0].opens.params).toEqual({ kind: 'SIGN' });
    w.makhzan.change(theirs(w), { status: 'DECLINED' });
    await hear(w);
    expect([(await home()).openDocumentRequests, await waiting()]).toEqual([[], undefined]);

    await link(w, w.office, w.owner.personalId);
    await ask(w, {}, w.office, w.owner.personalId);
    expect(await waiting(w.owner, w.owner.personalId)).toMatchObject({ count: 1 });
  });
});

describe('CLIENT_ANSWERS_OFFICES: only the offices named (MUT-1851)', () => {
  /** One client of two offices, and only the first is named: its id is known once it exists, so the app is built again over the same store. */
  async function limited() {
    const all = await world();
    const other = await officeOf(all.h, 'Other Office');
    await link(all, other);
    const h = issuingHarness({ store: all.store, businessPapers: true, businessHome: true, accountantWrite: true, clientAnswers: [all.office.officeId], attachments: all.storage, attachmentUrlTtlSeconds: 600, makhzan: { client: all.makhzan.client, webhookSecret: HOOK_SECRET }, push: createPushService({ store: all.store, sender: all.sender, logger: pino({ level: 'silent' }) }) });
    h.setNow(NOW);
    const w: World = { ...all, h };
    await phone(w, w.owner, 'owner');
    return { w, other };
  }
  const homeOf = async (w: World) => (await read(await w.h.app.request(`/v1/profiles/${w.profileId}/home`, { headers: w.owner.auth }))).accountant.openDocumentRequests.map((r: Loose) => r.requestId);
  const waitingOf = async (w: World) => JSON.stringify(await read(await w.h.app.request('/v1/waiting', { headers: { ...w.owner.on(w.profileId), ...PHONE } })));

  it('shows a client of two offices the named one’s request, and nothing of the other’s', async () => {
    const { w, other } = await limited();
    // The accountants' connections are news of their own.
    await w.h.app.request('/v1/me/notifications/read-all', { method: 'POST', headers: { ...w.owner.auth, ...KNOWS } });
    const theirsId = await ask(w, {}, other);
    expect(pushed(w)).toEqual([]);
    expect([(await read(await mine(w))).requests, await homeOf(w), await bell(w), await dot(w)]).toEqual([[], [], [], false]);
    expect(await waitingOf(w)).not.toContain(theirsId);

    const id = await ask(w);
    expect(pushed(w)).toEqual([['owner', 'Hadi Office', 'Document request']]);
    expect((await read(await mine(w))).requests.map((r: Loose) => r.id)).toEqual([id]);
    expect(await homeOf(w)).toEqual([id]);
    expect((await bell(w)).map((i) => i.target.requestId)).toEqual([id]);
    const waiting = await waitingOf(w);
    expect(waiting).toContain(id);
    expect(waiting).not.toContain(theirsId);
    expect(waiting).not.toContain('Other Office');
  });

  it('answers 404 on every route for the other office’s request, and Makhzan hears nothing of it', async () => {
    const { w, other } = await limited();
    const id = await ask(w, {}, other);
    const documentId = (await w.store.documentRequests.getForClient(w.profileId, id))!.snapshot.items[0]!.id;
    const calls = w.makhzan.calls.length;
    const at = `/v1/document-requests/${id}`;
    const headers = w.owner.on(w.profileId);
    for (const res of [
      await mine(w, `/${id}`),
      await signLink(w, id),
      await mine(w, `/${id}/documents/${documentId}/signed-copy`),
      await w.h.app.request(`${at}/decline`, json({ reason: 'OTHER' }, { ...headers, ...idem() })),
      await w.h.app.request(`${at}/confirmation/code`, json({}, headers)),
      await w.h.app.request(`${at}/confirmation`, json({ code: CODE }, headers)),
      await w.h.app.request(`${at}/documents/${documentId}/files`, { method: 'POST', body: pagesOf(PDF), headers: { ...headers, ...idem() } }),
    ]) expect(res.status).toBe(404);
    expect(w.makhzan.calls).toHaveLength(calls);
  });

  it('leaves the other office as with the switch off: a document sent back is not pushed, and its reminder needs an email', async () => {
    const { w, other } = await limited();
    const id = await ask(w, { recipient: { name: 'Quentin Recipient' } }, other);
    const remind = await w.h.app.request(`/v1/clients/${w.profileId}/document-requests/${id}/remind`, json({}, { ...other.who.auth, ...idem() }));
    expect(await reason(remind)).toEqual([409, 'NO_EMAIL']);
    const makhzanId = theirs(w);
    w.makhzan.upload(makhzanId, 0);
    await hear(w, makhzanId);
    Object.assign(w.makhzan.requests.get(makhzanId)!.view.items[0], { status: 'REJECTED', rejectReason: 'Blurred' });
    w.makhzan.change(makhzanId, {});
    await hear(w, makhzanId);
    expect(pushed(w)).toEqual([]);
    // The office itself sees and follows its request as before.
    expect((await w.h.app.request(`/v1/clients/${w.profileId}/document-requests/${id}`, { headers: other.who.auth })).status).toBe(200);
  });

  it('names `document_requests` in /v1/me only for the owner of a profile such an office works on', async () => {
    const { w, other } = await limited();
    const has = async (who: Person) => (await read(await w.h.app.request('/v1/me', { headers: who.auth }))).user.features.includes('document_requests');
    const staff = await memberOf(w, 'BOOKKEEPER');
    const elsewhere = await person(w.h, { displayName: 'Of the other office' });
    await link({ ...w, owner: elsewhere }, other, await businessOf(w.h, elsewhere, 'Elsewhere Ltd'));
    expect([await has(w.owner), await has(staff), await has(elsewhere)]).toEqual([true, false, false]);
  });

  it('is off for everyone when nobody is named', async () => {
    const w = await world({ clientAnswers: [] });
    await phone(w, w.owner, 'owner');
    const id = await ask(w);
    expect([(await mine(w)).status, (await mine(w, `/${id}`)).status, pushed(w), await bell(w), await homeOf(w)]).toEqual([404, 404, [], [], []]);
    expect((await read(await w.h.app.request('/v1/me', { headers: w.owner.auth }))).user.features).not.toContain('document_requests');
  });
});
