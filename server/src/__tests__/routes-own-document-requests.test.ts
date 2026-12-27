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
import { delivery, FakeMakhzan, HOOK_SECRET, LINK } from './helpers/makhzan.js';

/** MUT-2687 (ADR-801): the owners of a profile read what accountants' offices ask of it, are told of it, and sign. */

const MINUTE = 60_000;
/** 11:00 in Jerusalem: not quiet. */
const NOW = new Date('2026-11-06T09:00:00Z');
const PHONE = { 'x-app-platform': 'ios' };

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
  const h = issuingHarness({ store, businessPapers: true, businessHome: true, accountantWrite: true, clientAnswers: true, attachments: storage, attachmentUrlTtlSeconds: 600, makhzan: { client: makhzan.client, webhookSecret: HOOK_SECRET }, push: createPushService({ store, sender, logger }), logger, ...over });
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
const sweep = (w: World) => w.h.app.request('/jobs/v1/makhzan/sweep', { method: 'POST', headers: JOB });
/** The webhook keeps the event; the minute's sweep reads the request. */
const hear = async (w: World, id = theirs(w)) => {
  expect((await w.h.app.request('/webhooks/makhzan', delivery(w.makhzan.event(id), w.h.now()))).status).toBe(200);
  await sweep(w);
};
const later = (w: World, ms: number) => w.h.setNow(new Date(w.h.now().getTime() + ms));
const phone = async (w: World, who: Person, token: string) => expect((await w.h.app.request('/v1/push-devices', json({ platform: 'ios', token }, who.auth))).status).toBeLessThan(300);
const pushed = (w: World) => w.sender.deliveries.map((d) => [d.token, d.title, d.body]);
const bell = async (w: World, who = w.owner, headers: Record<string, string> = {}) => ((await read(await w.h.app.request('/v1/me/notifications', { headers: { ...who.auth, ...headers } }))).items as Loose[]).filter((i) => i.target.type === 'document_request');
const dot = async (w: World, who = w.owner, headers: Record<string, string> = {}) => (await read(await w.h.app.request('/v1/me', { headers: { ...who.auth, ...headers } }))).notificationsUnread;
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
        id, officeName: 'Hadi Office', status: 'PENDING', dueOn: '2026-11-20', overdue: false, createdAt: NOW.toISOString(), toSign: false, signer: null,
        documents: [
          { id: expect.any(String), kind: 'UPLOAD', documentType: 'id_card', name: null, status: 'PENDING', rejectReason: null, problem: null, tooLate: false },
          { id: expect.any(String), kind: 'UPLOAD', documentType: 'custom', name: 'Lease', status: 'PENDING', rejectReason: null, problem: null, tooLate: false },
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
    expect([res.status, res.headers.get('cache-control'), await read(res)]).toEqual([200, 'no-store', { url: LINK }]);
    const call = w.makhzan.calls.at(-1)!;
    expect(call.path).toMatch(/\/link$/);
    expect(JSON.stringify(call.body)).not.toContain('"renew":true');
    const audit = await w.store.audit.listByOrganization(w.profileId, 100);
    expect(audit.filter((e) => e.action === 'document_request.sign_opened')).toMatchObject([{ actorId: w.owner.userId, entityId: id }]);
    expect((await w.store.audit.listByOrganization(w.office.officeId, 100)).some((e) => e.action === 'document_request.sign_opened')).toBe(false);
    expect(w.lines.join('') + JSON.stringify(audit)).not.toContain('SECRET-LINK');
  });

  it('drops a code that should not be there, and says so without it', async () => {
    const { w, id } = await toSign();
    delete w.makhzan.requests.get(theirs(w))!.view.recipient.email;
    expect(await read(await signLink(w, id))).toEqual({ url: LINK });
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
    const w = await world({ clientAnswers: false });
    await phone(w, w.owner, 'owner');
    await ask(w);
    expect(pushed(w)).toEqual([]);
    expect(await bell(w)).toEqual([]);
    expect((await read(await w.h.app.request(`/v1/profiles/${w.profileId}/home`, { headers: w.owner.auth }))).accountant.openDocumentRequests).toEqual([]);
    expect((await read(await w.h.app.request('/v1/waiting', { headers: w.owner.on(w.profileId) }))).groups.map((g: Loose) => g.source)).not.toContain('document_request');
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
    const teller = (billingGate: boolean) => createClientTeller({ store: w.store, eventPush: { send: async (userId) => (sent.push(userId), { status: 'sent' }) }, logger: pino({ level: 'silent' }), now: w.h.now, billingGate });
    // A trial long over, never paid.
    await w.store.billing.setTrialStart(w.owner.userId, new Date(NOW.getTime() - 60 * DAY));
    await teller(true).tell(row, 'REMINDED');
    expect([sent, await teller(true).reaches(w.profileId)]).toEqual([[], false]);
    await teller(false).tell(row, 'REMINDED');
    expect([sent, await teller(false).reaches(w.profileId)]).toEqual([[w.owner.userId], true]);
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
    await w.h.app.request('/v1/me/notifications/read-all', { method: 'POST', headers: w.owner.auth });
    const id = await ask(w);
    expect(await dot(w)).toBe(true);
    expect(await bell(w)).toEqual([{ id: `document_request:${id}`, kind: 'reminder', reminderKind: 'document_request', profileId: w.profileId, profileName: 'Client Ltd', subject: 'Hadi Office', at: NOW.toISOString(), read: false, target: { type: 'document_request', profileId: w.profileId, requestId: id } }]);
    // A phone from before it can word the row gets none, and no dot.
    expect(await bell(w, w.owner, PHONE)).toEqual([]);
    expect(await dot(w, w.owner, PHONE)).toBe(false);
    expect(await bell(w, w.owner, { ...PHONE, 'x-mutaba3a-notices': 'requests' })).toHaveLength(1);
    const staff = await memberOf(w, 'BOOKKEEPER');
    expect(await bell(w, staff)).toEqual([]);
    const readOne = (who: Person) => w.h.app.request(`/v1/me/notifications/${encodeURIComponent(`document_request:${id}`)}/read`, { method: 'POST', headers: who.auth });
    expect((await readOne(staff)).status).toBe(404);
    expect((await readOne(w.owner)).status).toBe(204);
    expect([(await bell(w))[0]!.read, await dot(w)]).toEqual([true, false]);

    later(w, MINUTE);
    w.makhzan.upload(theirs(w), 0);
    Object.assign(w.makhzan.requests.get(theirs(w))!.view.items[0], { status: 'REJECTED', rejectReason: 'Blurred' });
    await hear(w);
    expect(await bell(w)).toMatchObject([{ reminderKind: 'document_sent_back', read: false }]);
    expect((await w.h.app.request('/v1/me/notifications/read-all', { method: 'POST', headers: w.owner.auth })).status).toBe(204);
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
    const waiting = async (who = w.owner, profileId = w.profileId) => (await read(await w.h.app.request('/v1/waiting', { headers: who.on(profileId) }))).groups.find((g: Loose) => g.source === 'document_request');
    expect(await home()).toMatchObject({ latest: null, openDocumentRequests: [{ requestId: id, officeName: 'Hadi Office', dueOn: '2026-11-20', overdue: false, waiting: 1, toSign: false }] });
    expect(await waiting()).toMatchObject({ filter: 'DOCUMENTS', count: 1, items: [{ id: `document_request:${id}`, action: 'OPEN', opens: { kind: 'DOCUMENT_REQUEST', id, params: { kind: 'UPLOAD' } }, party: 'Hadi Office', dueOn: '2026-11-20', count: 1 }] });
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
