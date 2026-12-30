import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import type { AppDependencies } from '../app.js';
import { createClientTeller } from '../document-requests/client-news.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { businessOf, DAY, idem, issuingHarness, JOB, json, person, read, shared, type Loose, type Person } from './helpers/accountants.js';
import { CODE, FakeMakhzan, HOOK_SECRET, LINK, NEXT_MONTH } from './helpers/makhzan.js';

/** MUT-2689 (ADR-802): saved document lists, and one ask sent to many clients in the background. */

const MINUTE = 60_000;
const NOW = new Date('2026-11-06T09:00:00Z');
const LISTS = '/v1/clients/document-request-lists';
const BATCHES = '/v1/clients/document-request-batches';
const ID_CARD = [{ documentType: 'id_card' }];

async function world(over: Partial<AppDependencies> = {}) {
  const store = new MemoryLedgerStore();
  const makhzan = new FakeMakhzan();
  const lines: string[] = [];
  const events: Array<[string, Loose]> = [];
  const logger = pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) });
  const h = issuingHarness({ store, businessHome: true, accountantWrite: true, clientAnswers: 'all', makhzan: { client: makhzan.client, webhookSecret: HOOK_SECRET }, push: createPushService({ store, sender: new FakePushSender(), logger }), serverEvents: { emit: (name, properties) => void events.push([name, properties]) }, logger, ...over });
  h.setNow(NOW);
  const w = { h, store, makhzan, lines, events, office: await officeOf(h, store, 'Hadi Office') };
  return w;
}
type World = Awaited<ReturnType<typeof world>>;
async function officeOf(h: ReturnType<typeof issuingHarness>, store: MemoryLedgerStore, name: string) {
  const who = await person(h, { displayName: `${name} accountant` });
  const officeId = await businessOf(h, who, name);
  expect(await store.accountantGrants.adoptOffice({ accountantUserId: who.userId, organizationId: officeId, at: h.now() })).toBe(true);
  await store.integrations.connect({ organizationId: officeId, provider: 'DOCS', externalTenantId: officeId, displayName: 'Makhzan', connectedByApiKeyId: null, at: h.now() });
  await store.entitlements.grant({ row: { id: randomUUID(), organizationId: officeId, key: 'docs.requests', limits: null, source: 'OPERATOR', sourceProvider: null, sourceRef: null, startsAt: h.now(), endsAt: null, revokedAt: null, grantedBy: 'operator', createdAt: h.now() }, audit: [] });
  return { who, officeId };
}
async function client(w: World, name: string, { canWrite = true, office = w.office }: { canWrite?: boolean; office?: World['office'] } = {}) {
  const owner = await person(w.h, { displayName: `${name} owner` });
  const profileId = await businessOf(w.h, owner, name);
  await shared(w.h, owner, profileId, office.who);
  const grants = await read(await w.h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
  const grantId = (grants.items ?? grants)[0].id as string;
  await w.h.app.request(`/v1/profiles/${profileId}/accountants/${grantId}/write`, json({ canWrite }, owner.auth, 'PUT'));
  return { owner, profileId, grantId };
}
type Client = Awaited<ReturnType<typeof client>>;
const clients = async (w: World, n: number) => {
  const made: Client[] = [];
  for (let i = 0; i < n; i++) made.push(await client(w, `Client ${i + 1}`));
  return made;
};
const post = (w: World, path: string, body: Loose, who: Person = w.office.who, key = idem()) => w.h.app.request(path, json(body, { ...who.auth, ...key }));
const get = async (w: World, path: string, who: Person = w.office.who) => w.h.app.request(path, { headers: who.auth });
const bodyFor = (list: readonly Client[], over: Loose = {}) => ({ documents: ID_CARD, dueOn: '2026-11-20', clients: list.map((c) => ({ profileId: c.profileId, language: 'ar' })), ...over });
const run = async (w: World) => read(await w.h.app.request('/jobs/v1/background/run', { method: 'POST', headers: JOB }));
const batch = async (w: World, id: string) => read(await get(w, `${BATCHES}/${id}`));
const error = async (res: Response) => [res.status, (await read(res)).error.details?.reason];
const later = (w: World, ms: number) => w.h.setNow(new Date(w.h.now().getTime() + ms));
const creates = (w: World) => w.makhzan.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/requests'));
const endAccess = (w: World, c: Client) => w.h.app.request(`/v1/profiles/${c.profileId}/accountants/${c.grantId}`, { method: 'DELETE', headers: c.owner.auth });

describe('saved document lists (MUT-2689)', () => {
  it('saves, changes and deletes a list, with one name in the office', async () => {
    const w = await world();
    const made = await post(w, LISTS, { name: '  New   client ', documents: [{ documentType: 'id_card' }, { name: 'Lease' }] });
    expect(made.status).toBe(201);
    const list = await read(made);
    expect(list).toMatchObject({ name: 'New client', removed: 0, documents: [{ documentType: 'id_card', typeId: null, name: null }, { documentType: 'custom', typeId: expect.any(String), name: 'Lease' }] });
    expect(await error(await post(w, LISTS, { name: 'NEW CLIENT', documents: ID_CARD }))).toEqual([409, 'LIST_NAME_TAKEN']);
    for (const name of ['   ', 'x'.repeat(61)]) expect(await error(await post(w, LISTS, { name, documents: ID_CARD }))).toEqual([422, 'LIST_NAME_INVALID']);
    expect(await error(await post(w, LISTS, { name: 'Twice', documents: [...ID_CARD, ...ID_CARD] }))).toEqual([422, 'DOCUMENT_TWICE']);
    const patched = await w.h.app.request(`${LISTS}/${list.id}`, json({ name: 'Yearly' }, { ...w.office.who.auth, ...idem() }, 'PATCH'));
    expect(await read(patched)).toMatchObject({ id: list.id, name: 'Yearly', documents: list.documents });
    expect((await read(await get(w, LISTS))).lists.map((l: Loose) => l.name)).toEqual(['Yearly']);
    expect((await w.h.app.request(`${LISTS}/${list.id}`, { method: 'DELETE', headers: w.office.who.auth })).status).toBe(204);
    expect((await read(await get(w, LISTS))).lists).toEqual([]);
  });

  it('leaves out a type removed in Makhzan and says how many', async () => {
    const w = await world();
    await post(w, LISTS, { name: 'Yearly', documents: [{ documentType: 'id_card' }, { name: 'Lease' }] });
    const type = w.makhzan.types.get(w.office.officeId)![0]!;
    type.name = 'Office lease';
    expect((await read(await get(w, LISTS))).lists[0].documents[1].name).toBe('Office lease');
    type.removed = true;
    expect((await read(await get(w, LISTS))).lists[0]).toMatchObject({ removed: 1, documents: [{ documentType: 'id_card' }] });
  });

  it('takes 30 lists, and shows none to another office', async () => {
    const w = await world();
    for (let i = 0; i < 30; i++) expect((await post(w, LISTS, { name: `List ${i}`, documents: ID_CARD })).status).toBe(201);
    expect(await error(await post(w, LISTS, { name: 'One more', documents: ID_CARD }))).toEqual([409, 'LISTS_FULL']);
    const { id } = (await read(await get(w, LISTS))).lists[0];
    const other = await officeOf(w.h, w.store, 'Second Office');
    expect((await read(await get(w, LISTS, other.who))).lists).toEqual([]);
    expect((await w.h.app.request(`${LISTS}/${id}`, json({ name: 'Mine' }, { ...other.who.auth, ...idem() }, 'PATCH'))).status).toBe(404);
    expect((await w.h.app.request(`${LISTS}/${id}`, { method: 'DELETE', headers: other.who.auth })).status).toBe(404);
    expect((await get(w, LISTS, await person(w.h))).status).toBe(404);
  });
});

describe('who may change the lists, and when (MUT-2700)', () => {
  /** A bookkeeper of the office who works all its clients. */
  async function staffOf(w: World) {
    await w.store.features.grant({ userId: w.office.who.userId, feature: 'team_access', grantedBy: 'test', at: w.h.now(), audit: [] });
    const staff = await person(w.h, { displayName: 'Omar Staff' });
    expect((await w.store.memberships.grant(staff.userId, w.office.officeId, w.h.now())).membership.role).toBe('BOOKKEEPER');
    expect((await w.h.app.request(`/v1/accountant-office/members/${staff.userId}/scope`, json({ allClients: true }, w.office.who.auth, 'PUT'))).status).toBe(200);
    return staff;
  }
  const change = (w: World, id: string, name: string, who: Person) => w.h.app.request(`${LISTS}/${id}`, json({ name }, { ...who.auth, ...idem() }, 'PATCH'));
  const remove = (w: World, id: string, who: Person) => w.h.app.request(`${LISTS}/${id}`, { method: 'DELETE', headers: who.auth });

  it('refuses a member who writes to no client, who still reads them', async () => {
    const w = await world({ accountantOffice: true });
    const c = await client(w, 'Read only', { canWrite: false });
    const staff = await staffOf(w);
    // An owner of the office keeps its lists, whatever its clients allow.
    const { id } = await read(await post(w, LISTS, { name: 'Yearly', documents: ID_CARD }));
    expect(await error(await post(w, LISTS, { name: 'Mine', documents: [{ name: 'Lease' }] }, staff))).toEqual([403, 'ACCOUNTANT_READ_ONLY']);
    expect(await error(await change(w, id, 'Mine', staff))).toEqual([403, 'ACCOUNTANT_READ_ONLY']);
    expect(await error(await remove(w, id, staff))).toEqual([403, 'ACCOUNTANT_READ_ONLY']);
    expect((await read(await get(w, LISTS, staff))).lists).toMatchObject([{ id, name: 'Yearly' }]);
    expect(w.makhzan.types.get(w.office.officeId) ?? []).toEqual([]);
    // One client that lets the office write is enough.
    await w.h.app.request(`/v1/profiles/${c.profileId}/accountants/${c.grantId}/write`, json({ canWrite: true }, c.owner.auth, 'PUT'));
    expect((await post(w, LISTS, { name: 'Mine', documents: ID_CARD }, staff)).status).toBe(201);
    expect((await change(w, id, 'Every year', staff)).status).toBe(200);
    expect((await remove(w, id, staff)).status).toBe(204);
  });

  it('refuses the lists and the check for an office without document requests', async () => {
    const w = await world();
    const c = await client(w, 'Client');
    const { id } = await read(await post(w, LISTS, { name: 'Yearly', documents: ID_CARD }));
    vi.spyOn(w.store.entitlements, 'liveRows').mockResolvedValue([]);
    const asked = w.makhzan.calls.length;
    const off = [409, 'REQUESTS_OFF'];
    expect(await error(await get(w, LISTS))).toEqual(off);
    expect(await error(await post(w, LISTS, { name: 'Mine', documents: [{ name: 'Lease' }] }))).toEqual(off);
    expect(await error(await change(w, id, 'Mine', w.office.who))).toEqual(off);
    expect(await error(await remove(w, id, w.office.who))).toEqual(off);
    expect(await error(await post(w, `${BATCHES}/check`, { documents: ID_CARD, clients: [c.profileId] }))).toEqual(off);
    expect(w.makhzan.calls).toHaveLength(asked);
  });
});

describe('looking before sending (MUT-2689)', () => {
  it('says who is reached how, without an address, and who was asked already', async () => {
    const w = await world();
    const [byEmail, byApp, byPhone, nobody, readOnly] = [...(await clients(w, 4)), await client(w, 'Read only', { canWrite: false })] as [Client, Client, Client, Client, Client];
    const real = w.store.users.getById.bind(w.store.users);
    const without = new Map([[byApp.owner.userId, null], [byPhone.owner.userId, '+972500000001'], [nobody.owner.userId, null]]);
    vi.spyOn(w.store.users, 'getById').mockImplementation(async (id) => {
      const user = await real(id);
      return user && without.has(id) ? { ...user, email: '', phone: without.get(id)! } : user;
    });
    await w.h.app.request('/v1/push-devices', json({ platform: 'ios', token: 'app' }, byApp.owner.auth));
    const open = await read(await post(w, `/v1/clients/${byEmail.profileId}/document-requests`, { documents: ID_CARD, recipient: { name: 'Q' }, language: 'ar' }));
    w.makhzan.month = { used: 1, limit: 100 };
    const stranger = randomUUID();
    const all = [byEmail, byApp, byPhone, nobody, readOnly];
    const res = await post(w, `${BATCHES}/check`, { documents: [...ID_CARD, { documentType: 'bank_confirmation' }], clients: [...all.map((c) => c.profileId), stranger] });
    const text = await res.text();
    const checked = JSON.parse(text) as Loose;
    expect(checked.clients.map((c: Loose) => [c.profileId, c.reach, c.canWrite, c.openRequestId])).toEqual([
      [byEmail.profileId, 'EMAIL', true, open.id],
      [byApp.profileId, 'APP', true, null],
      [byPhone.profileId, 'LINK', true, null],
      [nobody.profileId, 'NONE', true, null],
      [readOnly.profileId, 'EMAIL', false, null],
      [stranger, 'NONE', false, null],
    ]);
    expect(checked.clients[0].name).toBe('Client 1 owner');
    expect(checked.month).toEqual({ used: 1, limit: 100, nextMonthStartsOn: NEXT_MONTH });
    expect(text).not.toMatch(/@|972500/);
    expect(creates(w)).toHaveLength(1);
  });

  it('does not count a locked business as reached in MTB3A', async () => {
    const w = await world();
    const c = await client(w, 'Locked');
    await w.h.app.request('/v1/push-devices', json({ platform: 'ios', token: 'app' }, c.owner.auth));
    await w.store.billing.setTrialStart(c.owner.userId, new Date(NOW.getTime() - 60 * DAY));
    const teller = createClientTeller({ store: w.store, eventPush: { send: async () => ({ status: 'sent' }) }, logger: pino({ level: 'silent' }), now: w.h.now, billingGate: true, offices: 'all' });
    expect(await teller.reaches(c.profileId, w.office.officeId)).toBe(false);
  });
});

describe('sending to many clients (MUT-2689)', () => {
  it('answers at once, then asks each client on its own, once', async () => {
    const w = await world();
    const list = await clients(w, 3);
    const key = idem();
    const body = bodyFor(list);
    const res = await post(w, BATCHES, body, w.office.who, key);
    expect(res.status).toBe(201);
    const sent = await read(res);
    expect(sent).toMatchObject({ state: 'SENDING', heldReason: null, name: null, dueOn: '2026-11-20', leftOut: [], clients: list.map((c) => ({ profileId: c.profileId, state: 'WAITING', reason: null, request: null })) });
    expect(creates(w)).toHaveLength(0);
    expect((await read(await post(w, BATCHES, body, w.office.who, key))).id).toBe(sent.id);
    expect((await run(w)).finished).toBe(1);
    await run(w);
    const after = await batch(w, sent.id);
    expect(after.state).toBe('DONE');
    expect(after.clients.map((c: Loose) => [c.state, c.request.status, c.request.delivery, c.request.overdue])).toEqual(list.map(() => ['ASKED', 'PENDING', 'EMAIL', false]));
    const made = creates(w);
    expect(made).toHaveLength(3);
    expect(new Set(made.map((c) => c.key)).size).toBe(3);
    expect(made.map((c) => c.body.recipient.name)).toEqual(['Client 1 owner', 'Client 2 owner', 'Client 3 owner']);
    // Each is an ordinary request on the client's own page.
    const own = await read(await get(w, `/v1/clients/${list[0]!.profileId}/document-requests/${after.clients[0].request.id}`));
    expect(own).toMatchObject({ dueOn: '2026-11-20', documents: [{ documentType: 'id_card' }] });
    expect(w.events.filter(([name]) => name === 'doc_request_batch_sent')).toEqual([['doc_request_batch_sent', { clients: 3, documents: 1 }]]);
    const audit = await w.store.audit.listByOrganization(list[0]!.profileId, 50);
    expect(audit.filter((e) => e.action === 'document_request.sent')).toMatchObject([{ metadata: { batchId: sent.id, delivery: 'EMAIL' } }]);
  });

  it('keeps no address, name, link or code, and shows a code only through /link', async () => {
    const w = await world();
    const [c] = (await clients(w, 1)) as [Client];
    const real = w.store.users.getById.bind(w.store.users);
    vi.spyOn(w.store.users, 'getById').mockImplementation(async (id) => {
      const user = await real(id);
      return user && id === c.owner.userId ? { ...user, email: '' } : user;
    });
    const sent = await read(await post(w, BATCHES, bodyFor([c])));
    const job = await w.store.backgroundJobs.find(w.office.officeId, 'document_request_batch', sent.id);
    expect(job!.input).toEqual({ batchId: sent.id });
    await run(w);
    const after = await batch(w, sent.id);
    expect(after.clients[0].request.delivery).toBe('LINK');
    const rows = JSON.stringify([await w.store.documentRequestBatches.get(w.office.officeId, sent.id), await w.store.documentRequestBatches.clientsOf(w.office.officeId, sent.id), await w.store.backgroundJobs.find(w.office.officeId, 'document_request_batch', sent.id), after]);
    expect(rows).not.toMatch(/owner|@|SECRET-LINK/);
    expect(rows).not.toContain(CODE);
    expect(w.lines.join('')).not.toContain(CODE);
    const link = await read(await post(w, `/v1/clients/${c.profileId}/document-requests/${after.clients[0].request.id}/link`, {}));
    expect(link).toMatchObject({ url: LINK, code: CODE });
  });

  it('refuses the whole batch for a client that can’t be written to, or a month too short', async () => {
    const w = await world();
    const [a, b] = (await clients(w, 2)) as [Client, Client];
    const readOnly = await client(w, 'Read only', { canWrite: false });
    const stranger = randomUUID();
    const refused = await read(await post(w, BATCHES, { ...bodyFor([a, readOnly]), clients: [a.profileId, readOnly.profileId, stranger].map((profileId) => ({ profileId, language: 'ar' })) }));
    expect(refused.error.details).toMatchObject({ reason: 'CLIENTS_NOT_WRITABLE', profileIds: [readOnly.profileId, stranger] });
    w.makhzan.month = { used: 9, limit: 10 };
    const short = await read(await post(w, BATCHES, bodyFor([a, b])));
    expect(short.error).toMatchObject({ code: 'CONFLICT', details: { reason: 'MONTHLY_LIMIT', used: 9, limit: 10, nextMonthStartsOn: NEXT_MONTH } });
    expect(await error(await post(w, BATCHES, bodyFor([a, a])))).toEqual([422, 'CLIENT_TWICE']);
    expect(await error(await post(w, BATCHES, bodyFor([a], { dueOn: '2026-11-05' })))).toEqual([422, 'DUE_DATE_PAST']);
    expect((await post(w, BATCHES, bodyFor([a], { listId: randomUUID() }))).status).toBe(404);
    expect((await read(await get(w, BATCHES))).items).toEqual([]);
    await run(w);
    expect(creates(w)).toHaveLength(0);
  });

  it('leaves out who is asked already, unless named', async () => {
    const w = await world();
    const [a, b] = (await clients(w, 2)) as [Client, Client];
    await post(w, BATCHES, bodyFor([a]));
    await run(w);
    const second = await read(await post(w, BATCHES, bodyFor([a, b])));
    expect([second.leftOut, second.clients.map((c: Loose) => c.profileId)]).toEqual([[a.profileId], [b.profileId]]);
    await run(w);
    expect(await error(await post(w, BATCHES, bodyFor([a, b])))).toEqual([409, 'ALREADY_ASKED']);
    const again = await read(await post(w, BATCHES, bodyFor([a, b], { askAgain: [a.profileId] })));
    expect([again.leftOut, again.clients.map((c: Loose) => c.profileId)]).toEqual([[b.profileId], [a.profileId]]);
    const other = await read(await post(w, BATCHES, bodyFor([a, b], { documents: [{ documentType: 'bank_confirmation' }] })));
    expect(other.leftOut).toEqual([]);
  });

  it('asks nobody twice when a run dies between two clients, or its answer is lost', async () => {
    const w = await world();
    const list = await clients(w, 3);
    const { id } = await read(await post(w, BATCHES, bodyFor(list)));
    // The first client's request is made and the run dies before it is marked.
    const settle = vi.spyOn(w.store.documentRequestBatches, 'settle').mockRejectedValueOnce(new Error('the run died'));
    await run(w);
    expect(creates(w)).toHaveLength(1);
    settle.mockRestore();
    later(w, 2 * MINUTE);
    w.makhzan.loseNextAnswer = false;
    w.makhzan.before = (path) => {
      if (creates(w).length === 2 && path.endsWith('/requests')) w.makhzan.loseNextAnswer = true;
    };
    await run(w);
    w.makhzan.before = null;
    later(w, 2 * MINUTE);
    await run(w);
    expect((await batch(w, id)).clients.map((c: Loose) => c.state)).toEqual(['ASKED', 'ASKED', 'ASKED']);
    expect(w.makhzan.requests.size).toBe(3);
  });

  it('writes each audit row once when a run dies after sending (MUT-2700)', async () => {
    const w = await world();
    const [c] = (await clients(w, 1)) as [Client];
    const { id } = await read(await post(w, BATCHES, bodyFor([c])));
    // Dies between the client's row and the office's, then after both.
    const real = w.store.audit.append.bind(w.store.audit);
    let died = false;
    const append = vi.spyOn(w.store.audit, 'append').mockImplementation(async (event) => {
      if (!died && event.action === 'document_request.sent' && event.organizationId === w.office.officeId) {
        died = true;
        throw new Error('the run died');
      }
      return real(event);
    });
    await run(w);
    later(w, 2 * MINUTE);
    const settle = vi.spyOn(w.store.documentRequestBatches, 'settle').mockRejectedValueOnce(new Error('the run died'));
    await run(w);
    later(w, 5 * MINUTE);
    await run(w);
    append.mockRestore();
    settle.mockRestore();
    expect(died).toBe(true);
    expect((await batch(w, id)).clients).toMatchObject([{ state: 'ASKED' }]);
    for (const organizationId of [c.profileId, w.office.officeId]) {
      const rows = (await w.store.audit.listByOrganization(organizationId, 100)).filter((e) => e.action === 'document_request.sent');
      expect(rows).toHaveLength(1);
    }
    expect(w.makhzan.requests.size).toBe(1);
  });

  it('holds the rest when a colleague uses up the month, and a retry asks only them', async () => {
    const w = await world();
    const list = await clients(w, 3);
    w.makhzan.month = { used: 0, limit: 3 };
    const { id } = await read(await post(w, BATCHES, bodyFor(list)));
    w.makhzan.month = { used: 2, limit: 3 };
    await run(w);
    const held = await batch(w, id);
    expect([held.state, held.heldReason, held.clients.map((c: Loose) => c.state)]).toEqual(['HELD', 'MONTHLY_LIMIT', ['ASKED', 'WAITING', 'WAITING']]);
    expect((await w.store.backgroundJobs.find(w.office.officeId, 'document_request_batch', id))).toMatchObject({ status: 'DONE', attempts: 0 });
    const retry = () => post(w, `${BATCHES}/${id}/retry`, {});
    expect(await error(await retry())).toEqual([409, 'MONTHLY_LIMIT']);
    later(w, MINUTE);
    w.makhzan.month = { used: 3, limit: 10 };
    expect((await read(await retry())).state).toBe('SENDING');
    expect(await error(await retry())).toEqual([409, 'STILL_SENDING']);
    await run(w);
    expect((await batch(w, id)).state).toBe('DONE');
    expect(w.makhzan.requests.size).toBe(3);
    expect(await error(await retry())).toEqual([409, 'NOTHING_TO_SEND']);
  });

  it('tries again by itself while Makhzan is down, then holds the rest', async () => {
    const w = await world();
    const list = await clients(w, 2);
    const { id } = await read(await post(w, BATCHES, bodyFor(list)));
    w.makhzan.down = 'unreachable';
    for (let i = 0; i < 3; i++) {
      await run(w);
      expect((await batch(w, id)).state).toBe('SENDING');
      later(w, 31 * MINUTE);
    }
    await run(w);
    expect(await batch(w, id)).toMatchObject({ state: 'HELD', heldReason: 'MAKHZAN_UNAVAILABLE' });
    w.makhzan.down = null;
    await post(w, `${BATCHES}/${id}/retry`, {});
    await run(w);
    expect((await batch(w, id)).clients.map((c: Loose) => c.state)).toEqual(['ASKED', 'ASKED']);
    expect(w.makhzan.requests.size).toBe(2);
  });

  it('does not ask a client whose access ended meanwhile, and asks the others', async () => {
    const w = await world();
    const [a, b] = (await clients(w, 2)) as [Client, Client];
    const { id } = await read(await post(w, BATCHES, bodyFor([a, b])));
    expect((await endAccess(w, a)).status).toBeLessThan(300);
    await run(w);
    const after = await batch(w, id);
    expect(after.clients).toMatchObject([{ profileId: a.profileId, state: 'NOT_SENT', reason: 'ACCESS_ENDED', request: null }, { profileId: b.profileId, state: 'ASKED' }]);
    expect(creates(w)).toHaveLength(1);
    // Not on the desk any more: a retry has nobody to ask.
    expect(await error(await post(w, `${BATCHES}/${id}/retry`, {}))).toEqual([409, 'NOTHING_TO_SEND']);
  });

  it('lists the batches, newest first, and keeps them from another office', async () => {
    const w = await world();
    const [a, b] = (await clients(w, 2)) as [Client, Client];
    const { id: listId } = await read(await post(w, LISTS, { name: 'Yearly', documents: ID_CARD }));
    const first = await read(await post(w, BATCHES, bodyFor([a, b], { listId })));
    await run(w);
    w.makhzan.upload([...w.makhzan.requests.keys()][0]!);
    const { request } = (await batch(w, first.id)).clients[0];
    later(w, 2 * MINUTE);
    await get(w, `/v1/clients/${a.profileId}/document-requests/${request.id}`);
    const second = await read(await post(w, BATCHES, bodyFor([b], { documents: [{ documentType: 'bank_confirmation' }] })));
    const page = await read(await get(w, BATCHES));
    expect(page.nextCursor).toBeNull();
    expect(page.items).toMatchObject([
      { id: second.id, name: null, state: 'SENDING', clients: 1, answered: 0, notAnswered: 0, waiting: 1, notSent: 0 },
      { id: first.id, name: 'Yearly', state: 'DONE', clients: 2, answered: 1, notAnswered: 1, cancelled: 0, waiting: 0, notSent: 0 },
    ]);
    // A client that left the desk is not counted.
    await endAccess(w, b);
    expect((await read(await get(w, BATCHES))).items).toMatchObject([{ id: first.id, clients: 1, answered: 1 }]);
    const other = await officeOf(w.h, w.store, 'Second Office');
    expect((await read(await get(w, BATCHES, other.who))).items).toEqual([]);
    expect((await get(w, `${BATCHES}/${first.id}`, other.who)).status).toBe(404);
    expect((await post(w, `${BATCHES}/${first.id}/retry`, {}, other.who)).status).toBe(404);
    expect((await get(w, BATCHES, a.owner)).status).toBe(404);
  });

  it('is off with Makhzan off for the office, and not there without Makhzan', async () => {
    const w = await world();
    const [a] = (await clients(w, 1)) as [Client];
    const { id } = await read(await post(w, BATCHES, bodyFor([a])));
    vi.spyOn(w.store.entitlements, 'liveRows').mockResolvedValue([]);
    await run(w);
    expect(await batch(w, id)).toMatchObject({ state: 'HELD', heldReason: 'REQUESTS_OFF' });
    expect(await error(await post(w, BATCHES, bodyFor([a])))).toEqual([409, 'REQUESTS_OFF']);
    const off = issuingHarness();
    expect((await off.app.request(BATCHES, { headers: (await person(off)).auth })).status).toBe(404);
  });
});
