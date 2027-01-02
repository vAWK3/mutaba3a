import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { memoryServerEvents } from '../analytics/server-events.js';
import { scanAll } from '../attachments/__tests__/scan-support.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { createOfficeTeller } from '../document-requests/office-news.js';
import { ACCOUNTANT_PLAN_OFF } from '../billing/accountant-plan.js';
import { FakePushSender } from '../push/fake-sender.js';
import { renderPush } from '../push/messages.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { businessOf, DAY, idem, issuingHarness, JOB, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { CODE, delivery, FakeMakhzan, HOOK_SECRET, LINK, NEXT_MONTH, PDF } from './helpers/makhzan.js';

/**
 * MUT-2398 (ADR-774): an office asks a client for documents through Makhzan, MTB3A hears back, fetches the files and can
 * add them to the client's business papers. The real client runs against a stand-in for Makhzan's API.
 */
const NAME = 'Zanzibar tenancy contract';
const CLIENT_NAME = 'Quentin Recipient';
const EMAIL = 'quentin.recipient@example.test';
const EICAR = new TextEncoder().encode('%PDF-1.4 X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');

interface Harness {
  h: AccountantHarness;
  makhzan: FakeMakhzan;
  storage: MemoryAttachmentStorage;
  lines: string[];
}
function harness(over: Partial<AppDependencies> = {}): Harness {
  const makhzan = new FakeMakhzan();
  const storage = new MemoryAttachmentStorage();
  const lines: string[] = [];
  const h = issuingHarness({ businessPapers: true, accountantWrite: true, attachments: storage, attachmentUrlTtlSeconds: 600, makhzan: { client: makhzan.client, webhookSecret: HOOK_SECRET }, logger: pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) }), ...over });
  return { h, makhzan, storage, lines };
}

async function officeOf(h: AccountantHarness, on = true) {
  const who = await person(h, { displayName: 'Hadi Accountant' });
  const officeId = await businessOf(h, who, `Office ${randomUUID().slice(0, 6)}`);
  expect(await h.store.accountantGrants.adoptOffice({ accountantUserId: who.userId, organizationId: officeId, at: h.now() })).toBe(true);
  if (on) {
    await h.store.integrations.connect({ organizationId: officeId, provider: 'DOCS', externalTenantId: officeId, displayName: 'Makhzan', connectedByApiKeyId: null, at: h.now() });
    await h.store.entitlements.grant({ row: { id: randomUUID(), organizationId: officeId, key: 'docs.requests', limits: null, source: 'OPERATOR', sourceProvider: null, sourceRef: null, startsAt: h.now(), endsAt: null, revokedAt: null, grantedBy: 'operator', createdAt: h.now() }, audit: [] });
  }
  return { who, officeId };
}
type Office = Awaited<ReturnType<typeof officeOf>>;

async function clientOf(h: AccountantHarness, name = 'Client Ltd') {
  const owner = await person(h, { displayName: 'Owner Person' });
  return { owner, profileId: await businessOf(h, owner, name) };
}
type Client = Awaited<ReturnType<typeof clientOf>>;

async function link(h: AccountantHarness, c: Client, a: Office, write = true): Promise<string> {
  await shared(h, c.owner, c.profileId, a.who);
  const grants = await read(await h.app.request(`/v1/profiles/${c.profileId}/accountants`, { headers: c.owner.auth }));
  const grant = (grants.items ?? grants).find((g: Loose) => g.email === a.who.email);
  expect((await h.app.request(`/v1/profiles/${c.profileId}/accountants/${grant.id}/write`, json({ canWrite: write }, c.owner.auth, 'PUT'))).status).toBe(200);
  return grant.id as string;
}

async function world(over: Partial<AppDependencies> = {}) {
  const x = harness(over);
  const a = await officeOf(x.h);
  const c = await clientOf(x.h);
  const grantId = await link(x.h, c, a);
  return { ...x, a, c, grantId, base: `/v1/clients/${c.profileId}/document-requests` };
}
type World = Awaited<ReturnType<typeof world>>;

const ASK = { documents: [{ documentType: 'id_card' }], recipient: { name: CLIENT_NAME, email: EMAIL }, language: 'ar', dueOn: '2026-11-20' };
const ask = (w: World, body: Loose = {}, who: Person = w.a.who, headers = idem()) => w.h.app.request(w.base, json({ ...ASK, ...body }, { ...who.auth, ...headers }));
const post = (w: World, path: string, body: unknown = {}, who: Person = w.a.who, headers: Record<string, string> = idem()) => w.h.app.request(`${w.base}${path}`, json(body, { ...who.auth, ...headers }));
const get = (w: World, path = '', who: Person = w.a.who) => w.h.app.request(`${w.base}${path}`, { headers: who.auth });
const hook = (w: Pick<World, 'h'>, event: Loose, options: Parameters<typeof delivery>[2] = {}) => w.h.app.request('/webhooks/makhzan', delivery(event, w.h.now(), options));
const sweep = async (w: Pick<World, 'h'>) => read(await w.h.app.request('/jobs/v1/makhzan/sweep', { method: 'POST', headers: JOB }));
const later = (w: Pick<World, 'h'>, ms: number) => w.h.setNow(new Date(w.h.now().getTime() + ms));
const theirs = (w: World) => [...w.makhzan.requests.keys()].at(-1)!;
const reason = async (res: Response) => [res.status, (await read(res)).error.details?.reason];

/** Asked, sent, heard, fetched and scanned. */
async function received(w: World, body: Loose = {}) {
  const res = await ask(w, body);
  expect(res.status).toBe(201);
  const made = await read(res);
  const id = theirs(w);
  for (let i = 0; i < made.documents.length; i++) w.makhzan.upload(id, i);
  expect((await hook(w, w.makhzan.event(id))).status).toBe(200);
  await sweep(w);
  await scanAll(w.h.store, w.storage);
  return { made, id, view: await read(await get(w, `/${made.id}`)) };
}

describe('asking a client for documents (MUT-2398)', () => {
  it('asks under the office, says who asks and how it looks, and keeps no name, email, link or code', async () => {
    const w = await world();
    await w.h.store.businessBrand.save({ brand: { organizationId: w.a.officeId, brandColor: '#274b7a', documentLanguages: ['ar'], socialLinks: { linkedin: null, instagram: null, facebook: null, x: null }, replyToEmail: null, disclaimer: null, pageLayout: (await import('../business-brand/defaults.js')).DEFAULT_PAGE_LAYOUT, locales: [{ locale: 'ar', firmName: 'مكتب هادي', address: null, tagline: 'محاسبة وضرائب' }] } as Loose, expectedVersion: 0, at: w.h.now(), audit: [] });
    const res = await ask(w, { documents: [{ documentType: 'id_card' }, { name: NAME }] });
    expect(res.status).toBe(201);
    const made = await read(res);
    expect(made).toMatchObject({ status: 'PENDING', delivery: 'EMAIL', dueOn: '2026-11-20', overdue: false, fresh: true, canWrite: true });
    expect(made.documents.map((d: Loose) => [d.documentType, d.name, d.status, d.file])).toEqual([['id_card', null, 'PENDING', null], ['custom', NAME, 'PENDING', null]]);

    const sent = w.makhzan.calls.find((x) => x.method === 'POST' && x.path.endsWith('/requests'))!;
    expect(sent.path).toBe(`/v1/orgs/${w.a.officeId}/requests`);
    expect(sent.path).not.toContain(w.c.profileId);
    expect(sent.key).toBe(made.id);
    expect(sent.body).toMatchObject({ ref: { entityType: 'document_request', entityId: made.id }, sentBy: { id: w.a.who.userId, name: 'Hadi Accountant' }, business: { name: 'مكتب هادي', line: 'محاسبة وضرائب', colour: '#274b7a' }, language: 'ar', recipient: { name: CLIENT_NAME, email: EMAIL }, dueOn: '2026-11-20' });

    const row = await w.h.store.documentRequests.get(w.c.profileId, w.a.officeId, made.id);
    expect(JSON.stringify(row)).not.toMatch(/Quentin|quentin|SECRET-LINK/);
    const audit = [...(await w.h.store.audit.listByOrganization(w.c.profileId, 100)), ...(await w.h.store.audit.listByOrganization(w.a.officeId, 100))].filter((e) => e.entityType === 'document_request');
    expect(audit.map((e) => [e.organizationId, e.action, e.actorId])).toEqual(expect.arrayContaining([[w.c.profileId, 'document_request.sent', w.a.who.userId], [w.a.officeId, 'document_request.sent', w.a.who.userId]]));
    expect(JSON.stringify(audit) + w.lines.join('')).not.toMatch(/Quentin|quentin|Zanzibar/);
  });

  it('the same key again never makes a second request, also when the first answer was lost', async () => {
    const w = await world();
    const key = idem();
    w.makhzan.loseNextAnswer = true;
    expect(await reason(await ask(w, {}, w.a.who, key))).toEqual([503, 'MAKHZAN_UNAVAILABLE']);
    expect((await read(await get(w))).requests).toEqual([]);
    const again = await ask(w, {}, w.a.who, key);
    expect(again.status).toBe(201);
    expect(w.makhzan.requests.size).toBe(1);
    const third = await ask(w, {}, w.a.who, key);
    expect([third.status, third.headers.get('idempotent-replayed'), (await read(third)).id]).toEqual([201, 'true', (await read(again)).id]);
    expect((await ask(w, { dueOn: null }, w.a.who, key)).status).toBe(422);
    expect(w.makhzan.requests.size).toBe(1);
    expect((await ask(w)).status).toBe(201);
    expect(w.makhzan.requests.size).toBe(2);
  });

  it('a webhook finds the request whose answer never came', async () => {
    const w = await world();
    w.makhzan.loseNextAnswer = true;
    expect((await ask(w)).status).toBe(503);
    await hook(w, w.makhzan.event(theirs(w), 'request.sent'));
    await sweep(w);
    expect((await read(await get(w))).requests).toHaveLength(1);
  });

  it('checks what it is asked for before anything is saved or sent', async () => {
    const w = await world();
    const refused = async (body: Loose) => reason(await ask(w, body));
    expect(await refused({ documents: [{ documentType: 'id_card', name: 'x' }] })).toEqual([422, 'DOCUMENT_INVALID']);
    expect(await refused({ documents: [{ name: NAME }, {}] })).toEqual([422, 'DOCUMENT_INVALID']);
    expect(await refused({ documents: [{ name: NAME }, { name: 'a\nb' }] })).toEqual([422, 'TYPE_NAME_INVALID']);
    expect(await refused({ documents: [{ documentType: 'id_card' }, { documentType: 'id_card' }] })).toEqual([422, 'DOCUMENT_TWICE']);
    expect(await refused({ dueOn: '2026-11-01' })).toEqual([422, 'DUE_DATE_PAST']);
    expect((await ask(w, { documents: [] })).status).toBe(422);
    expect((await ask(w, { recipient: { name: 'x', email: 'nobody' } })).status).toBe(422);
    expect((await w.h.app.request(w.base, json(ASK, w.a.who.auth))).status).toBe(422);
    expect(w.makhzan.types.get(w.a.officeId) ?? []).toEqual([]);
    expect(w.makhzan.requests.size).toBe(0);
  });

  it('gives the link and the code once, uncached, and keeps, records and logs neither', async () => {
    const w = await world();
    const made = await read(await ask(w, { recipient: { name: CLIENT_NAME } }));
    expect(made.delivery).toBe('LINK');
    expect(JSON.stringify(made)).not.toMatch(/SECRET-LINK|482913/);
    const res = await post(w, `/${made.id}/link`, {}, w.a.who, {});
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'no-store']);
    expect(await read(res)).toEqual({ url: LINK, code: CODE, expiresAt: '2027-01-24T10:00:00.000Z' });
    const kept = JSON.stringify([await w.h.store.documentRequests.get(w.c.profileId, w.a.officeId, made.id), await w.h.store.audit.listByOrganization(w.c.profileId, 100), await w.h.store.audit.listByOrganization(w.a.officeId, 100)]) + w.lines.join('');
    expect(kept).toContain('link_taken');
    expect(kept).not.toMatch(/SECRET-LINK|482913/);

    const mailed = await read(await ask(w));
    expect((await read(await post(w, `/${mailed.id}/link`, {}, w.a.who, {}))).code).toBeNull();
  });

  it('a type removed meanwhile is refused, and the next look no longer offers it', async () => {
    const w = await world();
    await ask(w, { documents: [{ name: NAME }] });
    const [type] = w.makhzan.types.get(w.a.officeId)!;
    type!.removed = true;
    expect(await reason(await ask(w, { documents: [{ typeId: type!.id }] }))).toEqual([409, 'TYPE_NOT_OFFERED']);
    expect((await read(await get(w, '/options'))).types).toEqual([]);
    expect((await read(await get(w))).requests).toHaveLength(1);
  });

  it('offers the built-in documents even when Makhzan is silent, and the page only to an admin with a linked account', async () => {
    const w = await world();
    await ask(w, { documents: [{ name: NAME }] });
    w.makhzan.manageUrl = 'https://makhzan.example.test/app/o/1/document-types';
    const offered = await read(await get(w, '/options'));
    expect(offered).toMatchObject({ canSend: true, manageUrl: null, recipient: { name: 'Owner Person', email: w.c.owner.email }, types: [{ name: NAME }] });
    expect(offered.documents.map((d: Loose) => d.documentType)).toEqual(['id_card', 'company_registration', 'bank_confirmation']);
    await w.h.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: w.a.who.userId, proof: 'PASSWORD', at: w.h.now(), audit: [] });
    expect((await read(await get(w, '/options'))).manageUrl).toBe('https://makhzan.example.test/app/o/1/document-types');
    w.makhzan.down = 'unreachable';
    expect(await read(await get(w, '/options'))).toMatchObject({ canSend: true, types: null, manageUrl: null, documents: expect.arrayContaining([expect.objectContaining({ documentType: 'id_card' })]) });
  });
});

describe('who may (MUT-2398)', () => {
  it('another office, the client’s owner and a stranger get one 404 on everything, and Makhzan is never asked', async () => {
    const w = await world();
    const { made } = await received(w);
    const other = await officeOf(w.h);
    await link(w.h, w.c, other);
    const doc = made.documents[0].id;
    const asked = w.makhzan.calls.length;
    for (const who of [other.who, w.c.owner, await person(w.h)]) {
      const statuses = await Promise.all([get(w, `/${made.id}`, who), get(w, `/${made.id}/documents/${doc}/file`, who), post(w, `/${made.id}/link`, {}, who), post(w, `/${made.id}/remind`, {}, who), post(w, `/${made.id}/cancel`, {}, who), post(w, `/${made.id}/documents/${doc}/send-back`, { submission: 1, reason: 'x' }, who), post(w, `/${made.id}/documents/${doc}/add-to-papers`, { submission: 1, replaces: null }, who), post(w, `/${made.id}/add-to-papers`, {}, who)]);
      expect(statuses.map((r) => r.status)).toEqual(statuses.map(() => 404));
    }
    // The other office works for the same client: its own list is empty, and it is its own.
    expect(await read(await get(w, '', other.who))).toEqual({ requests: [] });
    expect((await get(w, '', w.c.owner)).status).toBe(404);
    expect((await get(w, '/options', w.c.owner)).status).toBe(404);
    expect(w.makhzan.calls).toHaveLength(asked);
    // Nor through another client of the same office.
    const second = await clientOf(w.h, 'Second');
    await link(w.h, second, w.a);
    expect((await w.h.app.request(`/v1/clients/${second.profileId}/document-requests/${made.id}`, { headers: w.a.who.auth })).status).toBe(404);
    expect((await w.h.app.request('/v1/clients/document-requests', {})).status).toBe(401);
  });

  it('an accountant whose access ended loses the requests; the desk forgets the client', async () => {
    const w = await world();
    const { made } = await received(w);
    expect((await read(await w.h.app.request('/v1/clients/document-requests', { headers: w.a.who.auth }))).clients).toEqual([{ profileId: w.c.profileId, open: 0, overdue: 0, completed: 1, declined: 0, notDelivered: 0 }]);
    expect((await w.h.app.request(`/v1/profiles/${w.c.profileId}/accountants/${w.grantId}`, { method: 'DELETE', headers: w.c.owner.auth })).status).toBeLessThan(300);
    for (const res of [await get(w), await get(w, `/${made.id}`), await get(w, `/${made.id}/documents/${made.documents[0].id}/file`), await post(w, `/${made.id}/cancel`)]) expect(res.status).toBe(404);
    expect((await read(await w.h.app.request('/v1/clients/document-requests', { headers: w.a.who.auth }))).clients).toEqual([]);
  });

  it('a grant that only reads sees and opens, and changes nothing', async () => {
    const w = await world();
    const { made } = await received(w);
    const doc = made.documents[0].id;
    expect((await w.h.app.request(`/v1/profiles/${w.c.profileId}/accountants/${w.grantId}/write`, json({ canWrite: false }, w.c.owner.auth, 'PUT'))).status).toBe(200);
    expect((await read(await get(w, `/${made.id}`))).canWrite).toBe(false);
    expect((await get(w, `/${made.id}/documents/${doc}/file`)).status).toBe(200);
    expect((await read(await get(w, '/options'))).canSend).toBe(false);
    for (const res of [await ask(w), await post(w, `/${made.id}/link`), await post(w, `/${made.id}/remind`), await post(w, `/${made.id}/cancel`), await post(w, `/${made.id}/documents/${doc}/send-back`, { submission: 1, reason: 'x' }), await post(w, `/${made.id}/documents/${doc}/add-to-papers`, { submission: 1, replaces: null }), await post(w, `/${made.id}/add-to-papers`)]) expect(await reason(res)).toEqual([403, 'ACCOUNTANT_READ_ONLY']);
  });

  it('with offices on, a member with no clients of theirs gets 404, and the client’s record names the office, not the person', async () => {
    const w = await world({ accountantOffice: true });
    const made = await read(await ask(w));
    const staff = await person(w.h);
    await w.h.store.memberships.grant(staff.userId, w.a.officeId, w.h.now());
    expect((await get(w, `/${made.id}`, staff)).status).toBe(404);
    const sent = (await w.h.store.audit.listByOrganization(w.c.profileId, 100)).find((e) => e.action === 'document_request.sent')!;
    expect([sent.actorId, (sent.metadata as Loose).officeOrganizationId]).toEqual([null, w.a.officeId]);
    expect((await w.h.store.audit.listByOrganization(w.a.officeId, 100)).find((e) => e.action === 'document_request.sent')!.actorId).toBe(w.a.who.userId);
  });

  it('nothing new goes out for an office without Makhzan; what was sent still works', async () => {
    const w = await world();
    const made = await read(await ask(w));
    await w.h.store.entitlements.end({ organizationId: w.a.officeId, key: 'docs.requests', source: 'OPERATOR', sourceProvider: null, at: w.h.now(), audit: () => [] });
    expect(await reason(await ask(w))).toEqual([409, 'REQUESTS_OFF']);
    expect((await get(w, `/${made.id}`)).status).toBe(200);
    expect((await post(w, `/${made.id}/cancel`)).status).toBe(200);
  });

  it('without Makhzan configured every route is 404, the webhook 503, and custom types stay off', async () => {
    const w = await world({ makhzan: null });
    expect((await get(w)).status).toBe(404);
    expect((await w.h.app.request(w.base, {})).status).toBe(404);
    expect((await ask(w)).status).toBe(404);
    expect((await w.h.app.request('/v1/clients/document-requests', { headers: w.a.who.auth })).status).toBe(404);
    expect((await hook(w, { id: randomUUID(), type: 'request.sent', orgId: w.a.officeId, requestId: randomUUID(), version: 1 })).status).toBe(503);
    expect((await w.h.app.request('/jobs/v1/makhzan/sweep', { method: 'POST', headers: JOB })).status).toBe(404);
    expect((await w.h.app.request('/v1/business-papers/types', { headers: w.a.who.on(w.c.profileId) })).status).toBe(404);
  });
});

describe('the monthly limit (MUT-2591)', () => {
  const PLAN = 'https://makhzan.example.test/app/o/1/plan';
  const usage = async (w: World, who: Person = w.a.who) => {
    const res = await get(w, '/usage', who);
    return res.status === 200 ? read(res) : res.status;
  };

  it('tells the office’s owner what is left and where a bigger plan is, and asks about the office, not the client', async () => {
    const w = await world();
    w.makhzan.month = { used: 11, limit: 20, planUrl: PLAN };
    expect(await usage(w)).toEqual({ used: 11, limit: 20, nextMonthStartsOn: NEXT_MONTH, planUrl: PLAN, mayChange: true });
    expect(w.makhzan.calls.at(-1)!.path).toBe(`/v1/orgs/${w.a.officeId}/usage`);
    expect((await ask(w)).status).toBe(201);
    expect(await usage(w)).toMatchObject({ used: 12, limit: 20 });
    w.makhzan.month = { used: 20, limit: 20 };
    expect(await usage(w)).toEqual({ used: 20, limit: 20, nextMonthStartsOn: NEXT_MONTH, planUrl: null, mayChange: true });
  });

  it('has nothing to show where nobody is limited, Makhzan is silent or old, or the office may not send', async () => {
    const w = await world();
    expect(await usage(w)).toBe(204);
    w.makhzan.month = { used: 7, limit: null, planUrl: PLAN };
    expect(await usage(w)).toBe(204);
    w.makhzan.month.limit = 20;
    for (const down of ['unreachable', 'slow', 500, 401] as const) {
      w.makhzan.down = down;
      expect(await usage(w)).toBe(204);
    }
    w.makhzan.down = null;
    expect(await usage(w)).toMatchObject({ used: 7 });
    expect((await w.h.app.request(`/v1/profiles/${w.c.profileId}/accountants/${w.grantId}/write`, json({ canWrite: false }, w.c.owner.auth, 'PUT'))).status).toBe(200);
    const asked = w.makhzan.calls.length;
    expect(await usage(w)).toBe(204);
    const other = await officeOf(w.h, false);
    await link(w.h, w.c, other);
    expect(await usage(w, other.who)).toBe(204);
    expect(await usage(w, w.c.owner)).toBe(404);
    expect(await usage(w, await person(w.h))).toBe(404);
    expect(w.makhzan.calls).toHaveLength(asked);
    expect(await usage(await world({ makhzan: null }))).toBe(404);
  });

  it('gives a colleague the number and the day, never the way to buy', async () => {
    const w = await world({ accountantOffice: true });
    w.makhzan.month = { used: 20, limit: 20, planUrl: PLAN };
    const role = await w.h.store.memberships.find(w.a.who.userId, w.a.officeId);
    const find = w.h.store.memberships.find.bind(w.h.store.memberships);
    // A colleague who works the client: the same grant, another role in the office.
    w.h.store.memberships.find = async (userId, organizationId) => (organizationId === w.a.officeId && userId === w.a.who.userId ? { ...role!, role: 'BOOKKEEPER' } : find(userId, organizationId));
    expect(await usage(w)).toEqual({ used: 20, limit: 20, nextMonthStartsOn: NEXT_MONTH, planUrl: null, mayChange: false });
  });

  it('drops a plan page that is not Makhzan’s own, and keeps the number', async () => {
    const w = await world();
    for (const planUrl of ['https://evil.example.test/plan', 'http://makhzan.example.test/plan', 'https://makhzan.example.test.evil.test/plan', 'javascript:alert(1)', 'nowhere', 42]) {
      w.makhzan.month = { used: 1, limit: 5, planUrl };
      expect(await usage(w)).toEqual({ used: 1, limit: 5, nextMonthStartsOn: NEXT_MONTH, planUrl: null, mayChange: true });
    }
  });

  it('a request over the limit is refused with the day, makes nothing, and the same key works once there is room', async () => {
    const w = await world();
    const before = await received(w);
    w.makhzan.month = { used: 5, limit: 5, planUrl: PLAN };
    const key = idem();
    for (let i = 0; i < 2; i++) {
      const res = await ask(w, {}, w.a.who, key);
      expect(res.status).toBe(409);
      expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'MONTHLY_LIMIT', used: 5, limit: 5, nextMonthStartsOn: NEXT_MONTH } });
    }
    expect((await read(await get(w))).requests).toHaveLength(1);
    // What was sent keeps working.
    expect((await get(w, `/${before.made.id}`)).status).toBe(200);
    expect((await post(w, `/${before.made.id}/documents/${before.made.documents[0].id}/send-back`, { submission: 1, reason: 'Not readable' })).status).toBe(200);
    w.makhzan.upload(before.id);
    await hook(w, w.makhzan.event(before.id));
    expect(await sweep(w)).toMatchObject({ events: 1, files: 1 });

    w.makhzan.month.limit = 20;
    const made = await ask(w, {}, w.a.who, key);
    expect([made.status, made.headers.get('idempotent-replayed')]).toEqual([201, null]);
    expect((await ask(w, {}, w.a.who, key)).headers.get('idempotent-replayed')).toBe('true');
    expect((await read(await get(w))).requests).toHaveLength(2);
  });
});

describe('hearing back (MUT-2398)', () => {
  it('refuses a bad signature, one six minutes old and a changed body, and stores nothing', async () => {
    const w = await world();
    await ask(w);
    const event = w.makhzan.event(theirs(w));
    expect((await hook(w, event, { secrets: ['another-secret'] })).status).toBe(401);
    expect((await hook(w, event, { body: JSON.stringify({ ...event, version: 99 }) })).status).toBe(401);
    expect((await w.h.app.request('/webhooks/makhzan', delivery(event, new Date(w.h.now().getTime() - 6 * 60_000)))).status).toBe(401);
    expect((await w.h.app.request('/webhooks/makhzan', json(event))).status).toBe(401);
    expect((await w.h.app.request('/webhooks/makhzan', delivery({ ...event, pad: 'x'.repeat(20_000) }, w.h.now()))).status).toBe(413);
    expect(await sweep(w)).toMatchObject({ events: 0 });
    expect((await hook(w, event, { secrets: ['another-secret', HOOK_SECRET] })).status).toBe(200);
    expect(await sweep(w)).toMatchObject({ events: 1 });
    expect((await w.h.app.request('/jobs/v1/makhzan/sweep', { method: 'POST' })).status).toBe(401);
  });

  it('only failed signatures are limited', async () => {
    const w = await world({ makhzanWebhookIpLimiter: new SlidingWindowRateLimiter(1) });
    await ask(w);
    const bad = () => hook(w, w.makhzan.event(theirs(w)), { secrets: ['another'] });
    expect([(await bad()).status, (await bad()).status, (await hook(w, w.makhzan.event(theirs(w)))).status]).toEqual([401, 429, 200]);
  });

  it('works each event id once, whatever its header says, and stores one file', async () => {
    const w = await world();
    const made = await read(await ask(w));
    w.makhzan.upload(theirs(w));
    const event = w.makhzan.event(theirs(w));
    const first = delivery(event, w.h.now());
    const again = { ...first, headers: { ...(first.headers as Loose), 'makhzan-event-id': randomUUID() } };
    for (const d of [first, first, again]) expect((await w.h.app.request('/webhooks/makhzan', d)).status).toBe(200);
    expect(await sweep(w)).toEqual({ events: 1, files: 1, retried: 0, failed: 0 });
    // Another event about the same sending.
    await hook(w, w.makhzan.event(theirs(w), 'request.completed'));
    expect(await sweep(w)).toEqual({ events: 1, files: 0, retried: 0, failed: 0 });
    expect(await w.h.store.documentRequests.filesOf(w.c.profileId, made.id)).toHaveLength(1);
    expect([...w.storage.objects.keys()].filter((k) => k.includes('document-requests'))).toHaveLength(1);
    expect(w.makhzan.calls.filter((x) => x.path.endsWith('/file'))).toHaveLength(1);
  });

  it('an older event after a newer one changes nothing and asks nothing', async () => {
    const w = await world();
    const made = await read(await ask(w));
    const id = theirs(w);
    const old = w.makhzan.event(id, 'request.sent');
    w.makhzan.change(id, { status: 'CANCELLED' });
    await hook(w, w.makhzan.event(id, 'request.cancelled'));
    await sweep(w);
    const asked = w.makhzan.calls.length;
    await hook(w, old);
    expect(await sweep(w)).toMatchObject({ events: 1 });
    expect(w.makhzan.calls).toHaveLength(asked);
    expect((await read(await get(w, `/${made.id}`))).status).toBe('CANCELLED');
  });

  it('an older reading that lands last does not win', async () => {
    const w = await world();
    const made = await read(await ask(w));
    const row = (await w.h.store.documentRequests.get(w.c.profileId, w.a.officeId, made.id))!;
    const reading = (version: number, status: 'IN_PROGRESS' | 'CANCELLED') => ({ makhzanId: row.makhzanId!, status, version, dueOn: null, mailFailed: false, snapshot: row.snapshot });
    const apply = (r: ReturnType<typeof reading>) => w.h.store.documentRequests.applyReading({ id: row.id, askingOrganizationId: w.a.officeId, reading: r, at: w.h.now() });
    expect(await apply(reading(9, 'CANCELLED'))).not.toBeNull();
    expect(await apply(reading(8, 'IN_PROGRESS'))).toBeNull();
    expect((await w.h.store.documentRequests.get(w.c.profileId, w.a.officeId, made.id))!.status).toBe('CANCELLED');
  });

  it('takes types it does not know and events about nobody, and does nothing', async () => {
    const w = await world();
    await ask(w);
    const about = w.makhzan.event(theirs(w));
    expect((await hook(w, { ...about, type: 'moon.landed' })).status).toBe(200);
    expect((await hook(w, { hello: 'there' })).status).toBe(200);
    expect((await hook(w, { ...about, id: randomUUID(), requestId: randomUUID(), version: 1 })).status).toBe(200);
    // Signed, but naming an office the request is not of.
    expect((await hook(w, { ...about, id: randomUUID(), orgId: randomUUID(), version: 9 })).status).toBe(200);
    expect(await sweep(w)).toMatchObject({ events: 2, retried: 0 });
    expect((await read(await get(w))).requests).toMatchObject([{ status: 'PENDING' }]);
  });

  it('an event waits while Makhzan is down, and is done only once the work is', async () => {
    const w = await world();
    const made = await read(await ask(w));
    w.makhzan.upload(theirs(w));
    await hook(w, w.makhzan.event(theirs(w)));
    w.makhzan.down = 'slow';
    expect(await sweep(w)).toMatchObject({ events: 0, retried: 1 });
    expect(await sweep(w)).toMatchObject({ events: 0, retried: 0 });
    w.makhzan.down = null;
    later(w, 61_000);
    expect(await sweep(w)).toEqual({ events: 1, files: 1, retried: 0, failed: 0 });
    expect((await read(await get(w, `/${made.id}`))).documents[0].file.state).toBe('CHECKING');
  });

  it('gives an event up after three days, loudly', async () => {
    const w = await world();
    await ask(w);
    w.makhzan.upload(theirs(w));
    await hook(w, w.makhzan.event(theirs(w)));
    w.makhzan.down = 500;
    later(w, 3 * DAY + 60_000);
    expect(await sweep(w)).toMatchObject({ failed: 1 });
    expect(w.lines.join('')).toContain('makhzan_event_given_up');
    w.makhzan.down = null;
    later(w, DAY);
    expect(await sweep(w)).toMatchObject({ events: 0 });
  });

  it('a request opened over a minute after it was read catches up on webhooks that never came', async () => {
    const w = await world();
    const made = await read(await ask(w));
    w.makhzan.upload(theirs(w));
    expect((await read(await get(w, `/${made.id}`))).status).toBe('PENDING');
    later(w, 61_000);
    expect(await read(await get(w, `/${made.id}`))).toMatchObject({ status: 'COMPLETED', fresh: true, documents: [{ status: 'SUBMITTED', submission: 1, file: { state: 'WAITING' } }] });
    expect(await sweep(w)).toMatchObject({ files: 1 });
  });
});

describe('the files (MUT-2398)', () => {
  it('come server to server, are scanned, and open from our own storage only', async () => {
    const w = await world();
    const made = await read(await ask(w));
    w.makhzan.upload(theirs(w));
    await hook(w, w.makhzan.event(theirs(w)));
    const file = `/${made.id}/documents/${made.documents[0].id}/file`;
    expect((await get(w, file)).status).toBe(404);
    await sweep(w);
    expect(await reason(await get(w, file))).toEqual([409, 'FILE_NOT_READY']);
    await scanAll(w.h.store, w.storage);
    const res = await get(w, file);
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'no-store']);
    const { url } = await read(res);
    expect(url).toMatch(new RegExp(`^memory://download/org/${w.c.profileId}/document-requests/`));
    expect(JSON.stringify(await read(await get(w, `/${made.id}`)))).not.toContain('makhzan.example.test');
    // Nor through the client's own file routes.
    const { file: stored } = (await w.h.store.documentRequests.filesOf(w.c.profileId, made.id))[0]!;
    expect((await w.h.app.request(`/v1/attachments/${stored.id}/download`, { headers: w.c.owner.on(w.c.profileId) })).status).toBe(404);
    expect(w.lines.join('') + JSON.stringify(await w.h.store.audit.listByOrganization(w.c.profileId, 100))).not.toMatch(/Quentin|Zanzibar|"name"/);
  });

  it('an infected one never opens and can’t be added', async () => {
    const w = await world();
    const made = await read(await ask(w));
    w.makhzan.upload(theirs(w), 0, EICAR);
    await hook(w, w.makhzan.event(theirs(w)));
    await sweep(w);
    await scanAll(w.h.store, w.storage);
    const doc = made.documents[0].id;
    expect((await read(await get(w, `/${made.id}`))).documents[0].file.state).toBe('REFUSED');
    expect(await reason(await get(w, `/${made.id}/documents/${doc}/file`))).toEqual([409, 'FILE_NOT_READY']);
    expect(await reason(await post(w, `/${made.id}/documents/${doc}/add-to-papers`, { submission: 1, replaces: null }))).toEqual([409, 'FILE_NOT_READY']);
  });

  it('a file that is not what it says is refused for good', async () => {
    const w = await world();
    const made = await read(await ask(w, { documents: [{ documentType: 'id_card' }, { documentType: 'bank_confirmation' }] }));
    w.makhzan.upload(theirs(w), 0, new TextEncoder().encode('MZ a program'));
    w.makhzan.upload(theirs(w), 1, PDF, 'text/html');
    await hook(w, w.makhzan.event(theirs(w)));
    expect(await sweep(w)).toMatchObject({ files: 0, failed: 2 });
    expect((await read(await get(w, `/${made.id}`))).documents.map((d: Loose) => d.file.state)).toEqual(['REFUSED', 'REFUSED']);
    expect([...w.storage.objects.keys()].filter((k) => k.includes('document-requests'))).toEqual([]);
  });

  it('a take cut off after the bytes were written is done again and still one file', async () => {
    const w = await world();
    const made = await read(await ask(w));
    w.makhzan.upload(theirs(w));
    await hook(w, w.makhzan.event(theirs(w)));
    const store = w.h.store.documentRequests;
    const real = store.storeFile;
    // The process dies between the bucket and the database: neither the write nor any settling reaches the row.
    const realSettle = store.settleFile;
    store.storeFile = async () => Promise.reject(new Error('cut off'));
    store.settleFile = async () => {};
    await sweep(w);
    store.storeFile = real;
    store.settleFile = realSettle;
    expect(await sweep(w)).toMatchObject({ files: 0 });
    later(w, 5 * 60_000 + 1);
    expect(await sweep(w)).toMatchObject({ files: 1 });
    const files = await store.filesOf(w.c.profileId, made.id);
    expect(files).toHaveLength(1);
    const key = files[0]!.attachment!.storageKey;
    expect([...w.storage.objects.keys()].filter((k) => k.includes('document-requests'))).toEqual([key]);
    // The scan pins the version that was written last.
    await scanAll(w.h.store, w.storage);
    expect((await read(await get(w, `/${made.id}`))).documents[0].file.state).toBe('READY');
  });

  it('one sent back while it is on its way is let go; the next sending is the one kept', async () => {
    const w = await world();
    const made = await read(await ask(w));
    const id = theirs(w);
    w.makhzan.upload(id);
    await hook(w, w.makhzan.event(id));
    const item = w.makhzan.requests.get(id)!.view.items[0];
    w.makhzan.before = (path) => {
      if (!path.endsWith('/file')) return;
      w.makhzan.before = null;
      Object.assign(item, { status: 'REJECTED', rejectReason: 'blurred' });
      w.makhzan.change(id, { status: 'IN_PROGRESS' });
    };
    expect(await sweep(w)).toMatchObject({ events: 1, files: 0 });
    expect((await store(w, made.id)).map((f) => f.file.state)).toEqual(['GONE']);
    expect((await read(await get(w, `/${made.id}`))).documents[0]).toMatchObject({ status: 'REJECTED', rejectReason: 'blurred', file: null });
    w.makhzan.upload(id);
    await hook(w, w.makhzan.event(id));
    expect(await sweep(w)).toMatchObject({ files: 1 });
    expect((await store(w, made.id)).map((f) => [f.file.submission, f.file.state])).toEqual([[1, 'GONE'], [2, 'STORED']]);
  });

  it('a newer sending answered to an older take is not kept under the older one', async () => {
    const w = await world();
    const made = await read(await ask(w));
    const id = theirs(w);
    w.makhzan.upload(id);
    await hook(w, w.makhzan.event(id));
    w.makhzan.before = (path) => {
      if (!path.endsWith('/file')) return;
      w.makhzan.before = null;
      w.makhzan.upload(id);
    };
    await sweep(w);
    later(w, 61_000);
    await sweep(w);
    expect((await store(w, made.id)).map((f) => [f.file.submission, f.file.state])).toEqual([[1, 'GONE'], [2, 'STORED']]);
  });

  it('go with the client, and with an office that is gone', async () => {
    const w = await world();
    const { made } = await received(w);
    const orgs = (w.h.store as unknown as { orgs: Map<string, unknown> }).orgs;
    orgs.delete(w.a.officeId);
    await sweep(w);
    expect(await store(w, made.id)).toEqual([]);
    expect([...w.storage.objects.keys()].filter((k) => k.includes('document-requests'))).toEqual([]);
  });
});
const store = (w: World, id: string) => w.h.store.documentRequests.filesOf(w.c.profileId, id);

describe('following a request (MUT-2398)', () => {
  it('sends one document back by the sending that was seen, and never twice for one key', async () => {
    const w = await world();
    const { made, view } = await received(w);
    const path = `/${made.id}/documents/${view.documents[0].id}/send-back`;
    expect(await reason(await post(w, path, { submission: 2, reason: 'x' }))).toEqual([409, 'DOCUMENT_CHANGED']);
    expect((await post(w, path, { submission: 1, reason: ' ' })).status).toBe(422);
    const key = idem();
    const res = await post(w, path, { submission: 1, reason: 'The photo is blurred' }, w.a.who, key);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ status: 'IN_PROGRESS', documents: [{ status: 'REJECTED', rejectReason: 'The photo is blurred', file: null }] });
    expect((await post(w, path, { submission: 1, reason: 'The photo is blurred' }, w.a.who, key)).headers.get('idempotent-replayed')).toBe('true');
    expect(w.makhzan.calls.filter((x) => x.path.endsWith('/send-back'))).toHaveLength(2);
    expect(JSON.stringify(await w.h.store.audit.listByOrganization(w.c.profileId, 100)) + w.lines.join('')).not.toContain('blurred');
  });

  it('reminds once, says when again, and cancels once', async () => {
    const w = await world();
    const made = await read(await ask(w));
    expect((await post(w, `/${made.id}/remind`)).status).toBe(200);
    const again = await read(await post(w, `/${made.id}/remind`));
    expect(again.error.details).toMatchObject({ reason: 'REMINDED', retryAfterSeconds: 3600 });
    const byLink = await read(await ask(w, { recipient: { name: CLIENT_NAME, email: null } }));
    expect(await reason(await post(w, `/${byLink.id}/remind`))).toEqual([409, 'NO_EMAIL']);
    expect((await read(await post(w, `/${made.id}/cancel`))).status).toBe('CANCELLED');
    expect(await reason(await post(w, `/${made.id}/cancel`))).toEqual([409, 'REQUEST_CLOSED']);
    expect(await reason(await post(w, `/${made.id}/link`))).toEqual([409, 'REQUEST_CLOSED']);
    const keys = w.makhzan.calls.filter((x) => /remind|cancel/.test(x.path)).map((x) => x.key);
    expect(keys.every(Boolean) && new Set(keys).size === keys.length).toBe(true);
  });

  it('the desk counts what is open, late and not delivered, without asking Makhzan', async () => {
    const w = await world();
    await ask(w);
    await ask(w, { dueOn: null });
    const made = await read(await ask(w, { dueOn: '2026-11-08' }));
    w.makhzan.change(theirs(w), { mailFailedAt: '2026-11-06T09:05:00.000Z' });
    await hook(w, w.makhzan.event(theirs(w), 'request.not_delivered'));
    await sweep(w);
    later(w, 5 * DAY);
    const asked = w.makhzan.calls.length;
    expect((await read(await w.h.app.request('/v1/clients/document-requests', { headers: w.a.who.auth }))).clients).toEqual([{ profileId: w.c.profileId, open: 3, overdue: 1, completed: 0, declined: 0, notDelivered: 1 }]);
    expect((await read(await get(w))).requests.find((r: Loose) => r.id === made.id)).toMatchObject({ overdue: true, notDelivered: true });
    expect(w.makhzan.calls).toHaveLength(asked);
  });
});

describe('Waiting for you across the clients (MUT-2694)', () => {
  const APP = { 'x-app-platform': 'ios' };
  const page = async (w: World, who: Person = w.a.who, headers: Record<string, string> = APP): Promise<Loose> => {
    const res = await w.h.app.request('/v1/clients/waiting', { headers: { ...who.auth, ...headers } });
    expect(res.status).toBe(200);
    return read(res);
  };
  const rows = async (w: World, who: Person = w.a.who): Promise<Loose[]> => (await page(w, who)).groups.find((g: Loose) => g.source === 'document_request')?.items ?? [];
  const heard = async (w: World, type?: string) => {
    expect((await hook(w, w.makhzan.event(theirs(w), type))).status).toBe(200);
    await sweep(w);
    await scanAll(w.h.store, w.storage);
  };
  const file = (w: World, requestId: string, documentId: string, who?: Person) => get(w, `/${requestId}/documents/${documentId}/file`, who);

  it('names the client, why and how many came; each leaves when its file is opened, also one with no place in business papers', async () => {
    const w = await world();
    const { made } = await received(w, { documents: [{ documentType: 'id_card' }, { name: NAME }] });
    const asked = w.makhzan.calls.length;
    const body = await page(w);
    expect(body.groups).toHaveLength(1);
    expect(body.groups[0]).toMatchObject({ source: 'document_request', filter: 'DOCUMENTS', count: 1, items: [{ id: `document_request:${made.id}`, action: 'CHECK', opens: { kind: 'DOCUMENT_REQUEST', id: made.id, params: { reason: 'TO_REVIEW' } }, count: 2, party: null, note: null, client: { profileId: w.c.profileId, name: 'Client Ltd' } }] });
    expect(JSON.stringify(body)).not.toMatch(/Zanzibar|Quentin|quentin|id_card/);
    // Looking at the request opens no document.
    await get(w, `/${made.id}`);
    expect((await rows(w))[0]).toMatchObject({ count: 2 });
    expect((await file(w, made.id, made.documents[1].id)).status).toBe(200);
    const at = w.h.now();
    expect((await rows(w))[0]).toMatchObject({ count: 1 });
    later(w, DAY);
    expect((await file(w, made.id, made.documents[1].id)).status).toBe(200);
    expect((await w.h.store.documentRequests.filesOf(w.c.profileId, made.id)).find((f) => f.file.itemId === made.documents[1].id)!.file.firstOpenedAt).toEqual(at);
    expect((await file(w, made.id, made.documents[0].id)).status).toBe(200);
    expect(await page(w)).toMatchObject({ total: 0, groups: [] });
    expect(w.makhzan.calls).toHaveLength(asked);
  });

  it('one added to business papers is reviewed, and so is one sent back until the client sends it again', async () => {
    const w = await world();
    const { made, id } = await received(w, { documents: [{ documentType: 'id_card' }, { documentType: 'company_registration' }] });
    const [card, company] = made.documents.map((d: Loose) => d.id);
    expect((await post(w, `/${made.id}/documents/${card}/add-to-papers`, { submission: 1, replaces: null })).status).toBe(201);
    expect((await rows(w))[0]).toMatchObject({ count: 1 });
    expect((await post(w, `/${made.id}/documents/${company}/send-back`, { submission: 1, reason: 'Blurred' })).status).toBe(200);
    expect(await rows(w)).toEqual([]);
    w.makhzan.upload(id, 1);
    await heard(w);
    expect(await rows(w)).toMatchObject([{ opens: { params: { reason: 'TO_REVIEW' } }, count: 1 }]);
  });

  it('one that will not open is not there to review', async () => {
    const w = await world();
    await ask(w);
    w.makhzan.upload(theirs(w), 0, EICAR);
    await heard(w);
    expect(await rows(w)).toEqual([]);
  });

  it('a declined request leaves when anyone of the office opens it, or asks again', async () => {
    const w = await world();
    const decline = async () => {
      w.makhzan.change(theirs(w), { status: 'DECLINED', declineReason: 'OTHER', declineNote: 'Not mine' });
      await heard(w, 'request.declined');
    };
    const first = await read(await ask(w));
    await decline();
    const [row] = await rows(w);
    expect(row).toMatchObject({ action: 'OPEN', opens: { id: first.id, params: { reason: 'DECLINED' } }, count: null });
    expect(JSON.stringify(row)).not.toMatch(/Not mine|OTHER/);
    // The list alone is not a look at it.
    await get(w);
    expect(await rows(w)).toHaveLength(1);
    expect((await get(w, `/${first.id}`)).status).toBe(200);
    expect(await rows(w)).toEqual([]);

    await ask(w);
    await decline();
    expect(await rows(w)).toHaveLength(1);
    expect((await ask(w)).status).toBe(201);
    expect(await rows(w)).toEqual([]);
  });

  it('an email that did not arrive leaves with a reminder that did, or a cancel', async () => {
    const w = await world();
    const made = await read(await ask(w));
    const bounce = async () => {
      w.makhzan.change(theirs(w), { mailFailedAt: '2026-11-06T09:05:00.000Z' });
      await heard(w, 'request.not_delivered');
    };
    await bounce();
    expect(await rows(w)).toMatchObject([{ action: 'OPEN', opens: { id: made.id, params: { reason: 'NOT_DELIVERED' } }, count: null }]);
    await get(w, `/${made.id}`);
    expect(await rows(w)).toHaveLength(1);
    w.makhzan.change(theirs(w), { mailFailedAt: null });
    expect((await post(w, `/${made.id}/remind`)).status).toBe(200);
    expect(await rows(w)).toEqual([]);
    await bounce();
    expect(await rows(w)).toHaveLength(1);
    expect((await post(w, `/${made.id}/cancel`)).status).toBe(200);
    expect(await rows(w)).toEqual([]);
  });

  it('is only the office’s own, also for a grant that only reads, and gone with the access', async () => {
    const w = await world();
    const { made } = await received(w);
    const other = await officeOf(w.h);
    await link(w.h, w.c, other);
    expect(await rows(w, other.who)).toEqual([]);
    expect((await w.h.app.request(`/v1/profiles/${w.c.profileId}/accountants/${w.grantId}/write`, json({ canWrite: false }, w.c.owner.auth, 'PUT'))).status).toBe(200);
    expect(await rows(w)).toMatchObject([{ opens: { id: made.id } }]);
    expect((await w.h.app.request(`/v1/profiles/${w.c.profileId}/accountants/${w.grantId}`, { method: 'DELETE', headers: w.c.owner.auth })).status).toBeLessThan(300);
    expect(await page(w)).toMatchObject({ total: 0, groups: [] });
  });

  it('with offices on, staff who manage no client see none of it, and one person’s look counts for the office', async () => {
    const w = await world({ accountantOffice: true });
    const { made } = await received(w);
    const staff = await person(w.h);
    await w.h.store.memberships.grant(staff.userId, w.a.officeId, w.h.now());
    expect(await rows(w, staff)).toEqual([]);
    expect(await rows(w)).toHaveLength(1);
    expect((await file(w, made.id, made.documents[0].id)).status).toBe(200);
    expect(await rows(w)).toEqual([]);
  });

  it('says the same to the portal, which opens the request on the client’s page', async () => {
    const w = await world();
    const { made } = await received(w);
    expect(await page(w, w.a.who, {})).toMatchObject({ status: 'ok', total: 1, groups: [{ source: 'document_request', items: [{ opens: { id: made.id } }] }] });
  });

  it('a look that can’t be kept does not stop the file or the request', async () => {
    const w = await world();
    const { made } = await received(w);
    w.h.store.documentRequests.markFileOpened = async () => Promise.reject(new Error('down'));
    expect((await file(w, made.id, made.documents[0].id)).status).toBe(200);
    expect(await rows(w)).toHaveLength(1);
    expect(w.lines.join('')).toContain('document_request_look_not_kept');
  });

  it('says that an open request’s link has ended, in the list and on its own, until a renewed one is read', async () => {
    const w = await world();
    const made = await read(await ask(w));
    expect(made).toMatchObject({ linkExpired: false });
    const both = async () => [(await read(await get(w))).requests[0].linkExpired, (await read(await get(w, `/${made.id}`))).linkExpired];
    w.h.setNow(new Date('2027-01-24T09:59:59.000Z'));
    expect(await both()).toEqual([false, false]);
    w.h.setNow(new Date('2027-01-24T10:00:00.000Z'));
    expect(await both()).toEqual([true, true]);
    w.makhzan.change(theirs(w), { linkExpiresAt: '2027-04-24T10:00:00.000Z' });
    later(w, 2 * 60_000);
    expect((await read(await get(w, `/${made.id}`))).linkExpired).toBe(false);
    expect(await both()).toEqual([false, false]);
    w.makhzan.change(theirs(w), { status: 'CANCELLED', linkExpiresAt: '2027-01-24T10:00:00.000Z' });
    later(w, 2 * 60_000);
    expect(await read(await get(w, `/${made.id}`))).toMatchObject({ status: 'CANCELLED', linkExpired: false });
  });
});

describe('adding to business papers (MUT-2398)', () => {
  const papers = async (w: World) => read(await w.h.app.request('/v1/business-papers', { headers: w.c.owner.on(w.c.profileId) }));
  const placeOf = async (w: World, kind: string) => (await papers(w)).items.find((r: Loose) => r.kind === kind).paper;

  it('files a copy as the right paper, records who did it under its own permission, and leaves the document on the request', async () => {
    const w = await world();
    const { made, view } = await received(w, { documents: [{ documentType: 'id_card' }, { name: NAME }] });
    const [idCard, custom] = view.documents;
    expect(idCard.paper).toEqual({ kind: 'owner_id', current: null, added: false });
    const res = await post(w, `/${made.id}/documents/${idCard.id}/add-to-papers`, { submission: 1, replaces: null });
    expect(res.status).toBe(201);
    const added = await read(res);
    expect(added).toMatchObject({ kind: 'owner_id', replaced: false });
    expect(await placeOf(w, 'owner_id')).toMatchObject({ id: added.paperId, file: { name: 'owner_id.pdf', ready: false } });
    await scanAll(w.h.store, w.storage);
    expect((await placeOf(w, 'owner_id')).file.ready).toBe(true);
    expect((await read(await get(w, `/${made.id}`))).documents[0]).toMatchObject({ file: { state: 'READY' }, paper: { added: true, current: { id: added.paperId } } });

    expect((await post(w, `/${made.id}/documents/${custom.id}/add-to-papers`, { submission: 1, replaces: null })).status).toBe(201);
    expect((await papers(w)).custom).toMatchObject([{ name: NAME, paper: { file: { mimeType: 'application/pdf' } } }]);

    const audit = await w.h.store.audit.listByOrganization(w.c.profileId, 100);
    expect(audit.find((e) => e.action === 'document_request.document_added_to_papers' && (e.metadata as Loose).kind === 'owner_id')).toMatchObject({ actorId: w.a.who.userId, metadata: { permission: 'business_papers.file_requested_document', officeOrganizationId: w.a.officeId, replaced: false } });
    expect(JSON.stringify(audit)).not.toContain('Zanzibar');
    // The accountant still can't write business papers any other way.
    expect((await w.h.app.request('/v1/business-papers/owner_id', { method: 'DELETE', headers: w.a.who.on(w.c.profileId) })).status).toBe(403);
  });

  it('names the paper it replaces, or nothing is saved', async () => {
    const w = await world();
    const { made, view } = await received(w);
    const add = (replaces: string | null, submission = 1) => post(w, `/${made.id}/documents/${view.documents[0].id}/add-to-papers`, { submission, replaces });
    expect(await reason(await add(randomUUID()))).toEqual([409, 'PAPER_CHANGED']);
    expect(await placeOf(w, 'owner_id')).toBeNull();
    expect(await reason(await add(null, 2))).toEqual([409, 'DOCUMENT_CHANGED']);
    // The owner fills the place first.
    const first = await received(w);
    const theirsAdded = await read(await post(w, `/${first.made.id}/documents/${first.view.documents[0].id}/add-to-papers`, { submission: 1, replaces: null }));
    const objects = w.storage.objects.size;
    const refused = await read(await add(null));
    expect(refused.error.details).toEqual({ reason: 'PAPER_CHANGED', current: { id: theirsAdded.paperId, savedAt: expect.any(String) } });
    expect([(await placeOf(w, 'owner_id')).id, w.storage.objects.size]).toEqual([theirsAdded.paperId, objects]);
    const replaced = await add(theirsAdded.paperId);
    expect([replaced.status, (await read(replaced)).replaced]).toEqual([201, true]);
    expect((await read(await w.h.app.request('/v1/business-papers/owner_id/history', { headers: w.c.owner.on(w.c.profileId) }))).items.map((v: Loose) => v.id)).toEqual([theirsAdded.paperId]);
  });

  it('two people at once: one paper, and the other is told', async () => {
    const w = await world();
    const [one, two] = [await received(w), await received(w)];
    const results = await Promise.all([one, two].map(({ made, view }) => post(w, `/${made.id}/documents/${view.documents[0].id}/add-to-papers`, { submission: 1, replaces: null })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect([...w.storage.objects.keys()].filter((k) => k.includes('business-papers'))).toHaveLength(1);
  });

  it('add all fills only the empty places', async () => {
    const w = await world();
    const before = await received(w);
    await post(w, `/${before.made.id}/documents/${before.view.documents[0].id}/add-to-papers`, { submission: 1, replaces: null });
    const paper = await placeOf(w, 'owner_id');
    const { made, view } = await received(w, { documents: [{ documentType: 'id_card' }, { documentType: 'company_registration' }, { documentType: 'bank_confirmation' }] });
    const res = await read(await post(w, `/${made.id}/add-to-papers`));
    expect(res.added.map((a: Loose) => a.kind)).toEqual(['incorporation_certificate', 'bank_account_approval']);
    expect(res.skipped).toEqual([{ documentId: view.documents[0].id, reason: 'PLACE_TAKEN' }]);
    expect((await placeOf(w, 'owner_id')).id).toBe(paper.id);
    // Again: nothing is doubled.
    expect((await read(await post(w, `/${made.id}/add-to-papers`))).added).toHaveLength(2);
    expect([...w.storage.objects.keys()].filter((k) => k.includes('business-papers'))).toHaveLength(3);
  });

  it('is not there for a personal client, nor where business papers are off', async () => {
    const w = await world();
    const personal = { owner: w.c.owner, profileId: w.c.owner.personalId };
    await link(w.h, personal, w.a);
    const p: World = { ...w, c: personal, base: `/v1/clients/${personal.profileId}/document-requests` };
    const off = await world({ businessPapers: false });
    for (const x of [p, off]) {
      const { made, view } = await received(x);
      expect(view.documents[0]).toMatchObject({ file: { state: 'READY' }, paper: null });
      expect((await post(x, `/${made.id}/documents/${view.documents[0].id}/add-to-papers`, { submission: 1, replaces: null })).status).toBe(404);
      expect((await post(x, `/${made.id}/add-to-papers`)).status).toBe(404);
    }
  });
});

describe('the office’s document types (MUT-2398)', () => {
  const names = async (w: World, c = w.c) => ((await read(await w.h.app.request('/v1/business-papers', { headers: c.owner.on(c.profileId) }))).custom ?? []).map((r: Loose) => r.name);
  const changed = (w: World) => ({ id: randomUUID(), type: 'document_types.changed', orgId: w.a.officeId, at: w.h.now().toISOString() });
  const addTo = (w: World, c: Client, body: Loose) => w.h.app.request('/v1/business-papers/types', json(body, w.a.who.on(c.profileId)));

  it('a rename or a removal reaches every client; a paper already filed keeps our copy of the name', async () => {
    const w = await world();
    const second = await clientOf(w.h, 'Second');
    await link(w.h, second, w.a);
    const { made, view } = await received(w, { documents: [{ name: NAME }] });
    await post(w, `/${made.id}/documents/${view.documents[0].id}/add-to-papers`, { submission: 1, replaces: null });
    const list = w.makhzan.types.get(w.a.officeId)!;
    expect((await addTo(w, second, { typeId: list[0]!.id })).status).toBe(201);

    list[0]!.name = 'Lease';
    await hook(w, changed(w));
    expect(await sweep(w)).toMatchObject({ events: 1 });
    expect([await names(w), await names(w, second)]).toEqual([['Lease'], ['Lease']]);

    // Removed there and its name erased: the id is simply not in the list any more.
    list.length = 0;
    await hook(w, changed(w));
    await sweep(w);
    expect([await names(w), await names(w, second)]).toEqual([['Lease'], []]);
  });

  it('a removal nobody told us of is seen when the list is offered', async () => {
    const w = await world();
    expect((await addTo(w, w.c, { name: 'Lease' })).status).toBe(201);
    w.makhzan.types.get(w.a.officeId)![0]!.removed = true;
    expect(await names(w)).toEqual(['Lease']);
    await get(w, '/options');
    expect(await names(w)).toEqual([]);
    // The same name again is the same type, and comes back.
    expect((await addTo(w, w.c, { name: 'lease' })).status).toBe(200);
    expect(await names(w)).toEqual(['Lease']);
  });

  it('an older reading of the list never lands after a newer one, and an add is not undone by one', async () => {
    const w = await world();
    const { businessPapers } = w.h.store;
    await addTo(w, w.c, { name: 'Lease' });
    const id = w.makhzan.types.get(w.a.officeId)![0]!.id;
    const [older, newer] = [await businessPapers.openTypesReading(w.a.officeId), await businessPapers.openTypesReading(w.a.officeId)];
    const apply = (ticket: number, types: Loose[]) => businessPapers.applyTypesReading({ askingOrganizationId: w.a.officeId, ticket, types, at: w.h.now() });
    expect(await apply(newer, [{ id, name: 'Lease 2', removed: false }])).toBe(true);
    expect(await apply(older, [])).toBe(false);
    expect(await names(w)).toEqual(['Lease 2']);
  });

  it('a full list, a name Makhzan refuses and a silent Makhzan each say so', async () => {
    const w = await world();
    w.makhzan.types.set(w.a.officeId, Array.from({ length: 100 }, (_, i) => ({ id: randomUUID(), name: `T${i}`, removed: false })));
    expect(await reason(await addTo(w, w.c, { name: 'One more' }))).toEqual([409, 'TYPE_LIST_FULL']);
    expect(await reason(await ask(w, { documents: [{ name: 'One more' }] }))).toEqual([409, 'TYPE_LIST_FULL']);
    w.makhzan.down = 'slow';
    expect(await reason(await addTo(w, w.c, { name: 'One more' }))).toEqual([503, 'DOCUMENT_TYPES_UNAVAILABLE']);
  });
});

describe('Makhzan down or slow (MUT-2398)', () => {
  it('breaks nothing but what needs it: lists, papers and what we hold still answer', async () => {
    const w = await world();
    const { made, view } = await received(w, { documents: [{ documentType: 'id_card' }] });
    const open = await read(await ask(w));
    later(w, 61_000);
    for (const down of ['unreachable', 'slow', 500, 401] as const) {
      w.makhzan.down = down;
      expect((await get(w)).status).toBe(200);
      expect((await w.h.app.request('/v1/clients/document-requests', { headers: w.a.who.auth })).status).toBe(200);
      expect((await w.h.app.request('/v1/business-papers', { headers: w.c.owner.on(w.c.profileId) })).status).toBe(200);
      expect(await read(await get(w, `/${open.id}`))).toMatchObject({ status: 'PENDING', fresh: false });
      expect((await get(w, `/${made.id}/documents/${view.documents[0].id}/file`)).status).toBe(200);
      expect(await reason(await ask(w))).toEqual([503, 'MAKHZAN_UNAVAILABLE']);
      expect(await reason(await post(w, `/${open.id}/cancel`))).toEqual([503, 'MAKHZAN_UNAVAILABLE']);
    }
    // Filing needs only our own copy.
    expect((await post(w, `/${made.id}/documents/${view.documents[0].id}/add-to-papers`, { submission: 1, replaces: null })).status).toBe(201);
    expect(w.lines.join('')).not.toMatch(/Quentin|quentin|not-a-real/);
  });
});

describe('the client’s To review (MUT-1850)', () => {
  it('MUT-1850: after a client’s upload is taken, the profile’s To review stays empty', async () => {
    const w = await world({ receiptsLibrary: true, reviewInbox: true });
    const { view } = await received(w);
    expect(view.documents[0].file.state).toBe('READY');
    const res = await w.h.app.request('/v1/receipts?filingStatus=TO_REVIEW', { headers: w.c.owner.on(w.c.profileId) });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).items).toEqual([]);
  });
});

describe('what is counted (MUT-1850)', () => {
  const counted = (events: ReturnType<typeof memoryServerEvents>) => events.events.filter((e) => e.name.startsWith('doc_request_'));

  it('counts a request once when it is made and once when everything came, with the app and nothing else', async () => {
    const serverEvents = memoryServerEvents();
    const w = await world({ serverEvents });
    const key = idem();
    await ask(w, {}, w.a.who, key);
    await ask(w, {}, w.a.who, key);
    expect(counted(serverEvents)).toEqual([{ name: 'doc_request_sent', properties: { source_app: 'mtb3a' } }]);

    const id = theirs(w);
    w.makhzan.upload(id);
    await hook(w, w.makhzan.event(id));
    await sweep(w);
    await hook(w, w.makhzan.event(id));
    await sweep(w);
    expect(counted(serverEvents).map((e) => e.name)).toEqual(['doc_request_sent', 'doc_request_completed']);
    expect(counted(serverEvents)[1]!.properties).toEqual({ source_app: 'mtb3a' });
  });

  it('counts a completion first seen when the request is opened', async () => {
    const serverEvents = memoryServerEvents();
    const w = await world({ serverEvents });
    const made = await read(await ask(w));
    w.makhzan.upload(theirs(w));
    later(w, 2 * 60_000);
    expect((await read(await get(w, `/${made.id}`))).status).toBe('COMPLETED');
    expect(counted(serverEvents).map((e) => e.name)).toEqual(['doc_request_sent', 'doc_request_completed']);
  });

  it('counts a request whose first answer was lost when it is first heard of', async () => {
    const serverEvents = memoryServerEvents();
    const w = await world({ serverEvents });
    w.makhzan.loseNextAnswer = true;
    await ask(w);
    expect(counted(serverEvents)).toEqual([]);
    const id = theirs(w);
    await hook(w, w.makhzan.event(id, 'request.created'));
    await sweep(w);
    expect(counted(serverEvents).map((e) => e.name)).toEqual(['doc_request_sent']);
  });
});

describe('telling the person who asked (MUT-2696)', () => {
  const NAMES_IT = { 'x-app-platform': 'ios', 'x-mutaba3a-notices': 'answered' };
  async function told(over: Partial<AppDependencies> = {}) {
    const store = new MemoryLedgerStore();
    const sender = new FakePushSender();
    const w = await world({ store, businessHome: true, push: createPushService({ store, sender, logger: pino({ level: 'silent' }) }), ...over });
    await phone(w, w.a.who, 'asker');
    return { ...w, sender };
  }
  type Told = Awaited<ReturnType<typeof told>>;
  const phone = async (w: Pick<World, 'h'>, who: Person, token: string) => expect((await w.h.app.request('/v1/push-devices', json({ platform: 'ios', token }, who.auth))).status).toBeLessThan(300);
  const heard = async (w: World) => {
    expect((await hook(w, w.makhzan.event(theirs(w)))).status).toBe(200);
    await sweep(w);
  };
  const decline = async (w: World) => {
    w.makhzan.change(theirs(w), { status: 'DECLINED', declineReason: 'OTHER', declineNote: 'Not mine' });
    await heard(w);
  };
  const bell = async (w: World, headers: Record<string, string> = NAMES_IT, who = w.a.who): Promise<Loose[]> =>
    (await read(await w.h.app.request('/v1/me/notifications', { headers: { ...who.auth, ...headers } }))).items.filter((i: Loose) => i.reminderKind === 'document_request_answered');
  const dot = async (w: World, headers: Record<string, string> = NAMES_IT) => (await read(await w.h.app.request('/v1/me', { headers: { ...w.a.who.auth, ...headers } }))).notificationsUnread;
  const pushed = (w: Told) => w.sender.deliveries.map((d) => [d.token, d.title, d.body]);

  it('says once that everything arrived, not for one document of two, with the client’s name and nothing of what was sent', async () => {
    const w = await told();
    const made = await read(await ask(w, { documents: [{ documentType: 'id_card' }, { name: NAME }] }));
    w.makhzan.upload(theirs(w), 0);
    await heard(w);
    expect([pushed(w), await bell(w), await dot(w)]).toEqual([[], [], false]);
    w.makhzan.upload(theirs(w), 1);
    await heard(w);
    await heard(w);
    await Promise.all([sweep(w), sweep(w)]);
    expect(pushed(w)).toEqual([['asker', 'Client Ltd', 'The requested documents arrived']]);
    expect(w.sender.deliveries[0]!.data).toEqual({ kind: 'document_request_answered', requestId: made.id, profileId: w.c.profileId });
    const rows = await bell(w);
    expect(rows).toMatchObject([{ kind: 'reminder', answer: 'ARRIVED', subject: null, profileId: w.c.profileId, profileName: 'Client Ltd', read: false, target: { type: 'client_document_request', profileId: w.c.profileId, requestId: made.id } }]);
    expect(await dot(w)).toBe(true);
    expect(JSON.stringify([w.sender.deliveries, rows])).not.toMatch(/Zanzibar|uentin|id_card|SECRET-LINK/);
    expect((await w.h.app.request(`/v1/me/notifications/${rows[0]!.id}/read`, { method: 'POST', headers: { ...w.a.who.auth, ...NAMES_IT } })).status).toBe(204);
    expect([(await bell(w))[0]!.read, await dot(w)]).toEqual([true, false]);
  });

  it('sent back and completed again, or declined after it, is no second push', async () => {
    const w = await told();
    const made = await read(await ask(w));
    w.makhzan.upload(theirs(w), 0);
    await heard(w);
    expect((await post(w, `/${made.id}/documents/${made.documents[0].id}/send-back`, { submission: 1, reason: 'Blurred' })).status).toBe(200);
    later(w, 2 * DAY);
    w.makhzan.upload(theirs(w), 0);
    await heard(w);
    await decline(w);
    expect(pushed(w)).toHaveLength(1);
    expect(await bell(w)).toMatchObject([{ answer: 'ARRIVED' }]);
  });

  it('says that it was declined, never why', async () => {
    const w = await told();
    await ask(w);
    await decline(w);
    await decline(w);
    expect(pushed(w)).toEqual([['asker', 'Client Ltd', 'The document request was declined']]);
    const rows = await bell(w);
    expect(rows).toMatchObject([{ answer: 'DECLINED' }]);
    expect(JSON.stringify([w.sender.deliveries, rows])).not.toMatch(/Not mine|OTHER/);
  });

  it('a cancelled request, and the office’s own reading of an open one, say nothing', async () => {
    const w = await told();
    const made = await read(await ask(w));
    await heard(w);
    expect((await post(w, `/${made.id}/cancel`)).status).toBe(200);
    await heard(w);
    expect([pushed(w), await bell(w)]).toEqual([[], []]);
  });

  it('nobody hears once the access ended, and a row already there goes with it', async () => {
    const w = await told();
    const revoke = async () => expect((await w.h.app.request(`/v1/profiles/${w.c.profileId}/accountants/${w.grantId}`, { method: 'DELETE', headers: w.c.owner.auth })).status).toBeLessThan(300);
    await ask(w);
    w.makhzan.upload(theirs(w), 0);
    await heard(w);
    await ask(w);
    expect(await bell(w)).toHaveLength(1);
    await revoke();
    expect([await bell(w), await dot(w)]).toEqual([[], false]);
    await decline(w);
    expect(pushed(w)).toHaveLength(1);
    expect(await w.h.store.notifications.recentOf(w.a.who.userId, new Date(0), 10)).toHaveLength(1);
  });

  it('goes to nobody else of the office, and to nobody when who asked is gone or the office is another one', async () => {
    const w = await told({ accountantOffice: true });
    const partner = await person(w.h);
    await w.h.store.memberships.grant(partner.userId, w.a.officeId, w.h.now());
    await phone(w, partner, 'partner');
    const made = await read(await ask(w));
    w.makhzan.upload(theirs(w), 0);
    await heard(w);
    expect(pushed(w).map(([token]) => token)).toEqual(['asker']);

    const row = (await w.h.store.documentRequests.getForClient(w.c.profileId, made.id))!;
    const sent: string[] = [];
    const teller = createOfficeTeller({ store: w.h.store, plan: ACCOUNTANT_PLAN_OFF, officeOn: true, eventPush: { send: async (userId) => (sent.push(userId), { status: 'sent' }) }, logger: pino({ level: 'silent' }), now: w.h.now });
    await teller.tell({ ...row, createdByUserId: null }, 'ARRIVED');
    await teller.tell({ ...row, createdByUserId: partner.userId }, 'ARRIVED');
    await teller.tell({ ...row, askingOrganizationId: randomUUID() }, 'ARRIVED');
    expect(sent).toEqual([]);
    await teller.tell(row, 'ARRIVED');
    expect(sent).toEqual([w.a.who.userId]);
  });

  it('follows the person’s switch and quiet hours: the row is there, no push, then or later', async () => {
    for (const quiet of [false, true]) {
      const w = await told();
      await ask(w);
      if (quiet) w.h.setNow(new Date('2026-11-06T22:30:00Z'));
      else await w.h.store.users.setMailCategory(w.a.who.userId, 'accountantNotices', true, w.h.now());
      w.makhzan.upload(theirs(w), 0);
      await heard(w);
      expect([pushed(w), (await bell(w)).length]).toEqual([[], 1]);
      later(w, DAY / 2);
      await heard(w);
      expect(pushed(w)).toEqual([]);
    }
  });

  it('an app that has not named the row gets neither it nor its dot; the portal gets both', async () => {
    const w = await told();
    await ask(w);
    await decline(w);
    expect([(await bell(w, {})).length, await dot(w, {})]).toEqual([1, true]);
    for (const headers of [{ 'x-app-platform': 'ios' }, { 'x-app-platform': 'ios', 'x-mutaba3a-notices': 'approvals,requests,hours' }] as Record<string, string>[]) {
      expect([await bell(w, headers), await dot(w, headers)]).toEqual([[], false]);
    }
  });

  it('a push that fails to go out does not stop the reading', async () => {
    const w = await told();
    const made = await read(await ask(w));
    w.h.store.accountantGrants.findActive = async () => Promise.reject(new Error('down'));
    w.makhzan.upload(theirs(w), 0);
    await heard(w);
    expect((await w.h.store.documentRequests.getForClient(w.c.profileId, made.id))!.status).toBe('COMPLETED');
    expect(w.lines.join('')).toContain('document_request_office_not_told');
  });

  it('words it in the three languages, and without a name', () => {
    const line = (locale: 'ar' | 'en' | 'he', declined: number) => renderPush('document_request_answered', { declined }, locale, { client: 'Client Ltd' });
    expect([line('ar', 0), line('he', 0), line('ar', 1), line('he', 1)]).toEqual([
      { title: 'Client Ltd', body: 'وصلت المستندات المطلوبة' },
      { title: 'Client Ltd', body: 'המסמכים שביקשתם התקבלו' },
      { title: 'Client Ltd', body: 'رُفض طلب المستندات' },
      { title: 'Client Ltd', body: 'בקשת המסמכים נדחתה' },
    ]);
    expect(renderPush('document_request_answered', {}, 'en').title).toBe('MTB3A');
  });
});
