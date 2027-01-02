import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SESSION_ORGANIZATION_INDEPENDENT_ROUTES, type AppDependencies } from '../app.js';
import { receiptStorageKey } from '../attachments/rules.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { agentPersonWriteGate, gatePersonLevel } from '../auth/billing-gate.js';
import { buildRouteAccessIndex } from '../auth/middleware.js';
import { ANSWERS_WHILE_READ_ONLY, LOCKED_OPEN_ENDPOINTS, PERSON_LEVEL_GATE, profileGateRefuses, READ_POSTS, type GateClass } from '../billing/gate.js';
import { createTeamConfirm } from '../identity/team-confirm.js';
import type { TeamChange } from '../identity/team-client.js';
import { IdNumberVault } from '../payroll/id-number.js';
import { HoursSealer } from '../payroll/hours/figures.js';
import { profileIdVault } from '../pii/sealed-id.js';
import { setReceiptAi } from '../receipts/ai/opt-in.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { businessOf, idem, issuingHarness, JOB, json, person, read, shared, type Loose, type Person } from './helpers/accountants.js';
import { FakeMakhzan, HOOK_SECRET } from './helpers/makhzan.js';

/**
 * MUT-2869: every route that names no profile in the header, against the business it changes. The list is the server's
 * own (its organization-independent set and its route table), so a new route is asked about the moment it exists.
 */

/** The in-memory store makes its own ids: a test names one of them the reviewers' business (MUT-2868). */
const stand = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('../reviewers.js', async (original) => {
  const real = await original<typeof import('../reviewers.js')>();
  return { ...real, isReviewers: (id: string | null | undefined) => real.isReviewers(id) || (stand.id !== null && id === stand.id) };
});

/** Locked: a trial that ended long ago with nobody paying. The plans these tests run on never get there by themselves. */
const locked = vi.hoisted(() => new Set<string>());
vi.mock('../billing/coverage.js', async (original) => {
  const real = await original<typeof import('../billing/coverage.js')>();
  const entitlementsFor: typeof real.entitlementsFor = async (...args) =>
    new Map([...(await real.entitlementsFor(...args))].map(([id, e]) => [id, locked.has(id) ? { ...e, state: 'LOCKED' as const, source: 'TRIAL' as const, until: null } : e]));
  return { ...real, entitlementsFor };
});

const SAFE = new Set(['GET', 'HEAD']);
const PDF = new TextEncoder().encode('%PDF-1.4 hello');
const MONTH = '2026-11';

async function world(over: Partial<AppDependencies> = {}) {
  const store = new MemoryLedgerStore({ starterPlan: true, paidBusinessCaps: true });
  /** Each business has a plan of its own, on a bill paid in time unless it is in here. */
  const unpaid = new Set<string>();
  const paying = new Set<string>();
  store.organizationLines = async (ids) => ids.filter((id) => paying.has(id)).map((organizationId) => ({ organizationId, tier: 'BUSINESS' as const, until: null, ...(unpaid.has(organizationId) ? { unpaid: true as const } : {}) }));
  const storage = new MemoryAttachmentStorage();
  const uids = new Map<string, string>();
  const teamConfirm = createTeamConfirm({
    verifier: { verify: async (token) => ({ uid: token.split(':')[0]!, email: null, emailVerified: true, authTime: h.now() }) as never },
    team: {
      memberOf: async () => ({ id: 'row', role: 'ADMIN', status: 'ACTIVE', isOwner: true, source: 'TEAM', cacheTtlSeconds: 60, outageGraceSeconds: 600 }),
      personChange: async () => ({ status: 200, body: { ok: true } }),
      acceptInvite: async () => { throw new Error('not here'); },
    } as never,
    uidOf: async (userId) => uids.get(userId) ?? null,
    verifiedEmailOf: async () => null,
    forgetMembership: async () => {},
    pageOrigin: 'https://id.example.com',
    returnUrl: 'https://app.example.com/identity/return',
    requireStrong: false,
    now: () => h.now(),
  } as Parameters<typeof createTeamConfirm>[0]);
  const queue = { enqueue: async () => undefined };
  const h = issuingHarness({
    store,
    billingGate: true,
    attachments: storage,
    // Everything on, as in route-security: what a switched-off feature answers (404) says nothing about the gate.
    savingsGoals: true, yourYear: true, moneyIn: true, ownWithdrawals: true, cheques: true, supplierCredits: true, documentInquiries: true,
    accountingExport: true, receiptsLibrary: true, accountantProvisioning: true, vatPeriodReminders: true, accountantMessages: true, accountantRequests: true,
    payroll: { vault: new IdNumberVault('gate-person-routes-payroll-key-32-characters!', 'gate-person-routes-pepper-32-characters-long'), form101: true },
    payrollHours: { sealer: new HoursSealer('gate-person-routes-payroll-key-32-characters!') },
    clientIdentity: { vault: profileIdVault('gate-person-routes-profile-key-32-characters!', 'gate-person-routes-pepper-32-characters-long') },
    accountantOffice: true, clientFees: true, clientAnswers: 'all', makhzan: { client: new FakeMakhzan().client, webhookSecret: HOOK_SECRET },
    booksCheck: { fx: null }, reviewInbox: true, partnerProgram: { on: true, attributeProvisioned: true, attributePilot: true },
    emailReceipts: { on: true, allPaid: true }, malafatDelegation: true, partnerApps: true, issuingDevices: { on: true }, entitlementsApi: true,
    generalLedger: { accountantOpens: true }, shareLinks: true, ownerInvites: true, periodDownloads: true, documentsZipJob: true, businessHome: true, accountantWrite: true,
    bankStatements: { dispatcher: queue }, invoiceInbox: { dispatcher: queue, forAll: true }, invoiceCopies: true,
    receiptReading: { ocr: { read: async () => Promise.reject(new Error('not read here')) }, dispatcher: queue },
    teamConfirm,
    logger: pino({ level: 'silent' }),
    ...over,
  });
  const owner = await person(h, { displayName: 'Nour' });
  uids.set(owner.userId, 'uid-owner');
  const studio = await businessOf(h, owner, 'Studio');
  paying.add(studio);
  const accountant = await shared(h, owner, studio);
  const grants = await read(await h.app.request(`/v1/profiles/${studio}/accountants`, { headers: owner.auth }));
  const grantId = (grants.items ?? grants)[0].id as string;
  expect((await h.app.request(`/v1/profiles/${studio}/accountants/${grantId}/write`, json({ canWrite: true }, owner.auth, 'PUT'))).status).toBe(200);
  const made = await h.app.request('/v1/accountant-office', json({ name: 'Dar Accounting', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, accountant.auth, 'PUT'));
  // With offices switched off there is no page to make one on; the person still marks a business as theirs.
  const officesOn = over.accountantOffice !== false;
  expect(made.status).toBe(officesOn ? 200 : 404);
  const office = officesOn ? ((await read(made)).office.profileId as string) : await businessOf(h, accountant, 'Dar Accounting');
  if (!officesOn) expect(await store.accountantGrants.adoptOffice({ accountantUserId: accountant.userId, organizationId: office, at: h.now() })).toBe(true);
  paying.add(office);
  const send = async (who: Person, method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Response> =>
    h.app.request(path, body === undefined ? { method, headers: { ...who.auth, ...idem(), ...extra } } : json(body, { ...who.auth, ...idem(), ...extra }, method));
  const ok = async (who: Person, method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Loose> => {
    const res = await send(who, method, path, body, extra);
    if (res.status >= 300) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.status === 204 ? null : read(res);
  };
  return { h, store, storage, unpaid, paying, owner, studio, accountant, grantId, office, send, ok };
}
type World = Awaited<ReturnType<typeof world>>;

/** The endpoint with the studio as its profile and nobody's ids elsewhere, and an empty body: the gate answers first. */
async function knock(w: World, who: Person, endpoint: string, profileId = w.studio): Promise<number> {
  const [method, path] = endpoint.split(' ') as [string, string];
  const url = path.replace(':profileId', profileId).replace(/:(\w+)/g, () => randomUUID());
  return (await w.send(who, method, url, SAFE.has(method) || method === 'DELETE' ? undefined : {})).status;
}
/** Asked of many clients at once: the office has paid, and some of the clients haven't. */
const batchOf = (clients: readonly string[]) => ({ documents: [{ documentType: 'id_card' }], dueOn: '2026-11-20', clients: clients.map((profileId) => ({ profileId, language: 'ar' })) });
async function answering402(w: World, who: Person, endpoints: readonly string[], profileId?: string): Promise<string[]> {
  const refused: string[] = [];
  for (const endpoint of endpoints) if ((await knock(w, who, endpoint, profileId)) === 402) refused.push(endpoint);
  return refused;
}

const classesOf = (endpoint: string): readonly GateClass[] => { const rule = PERSON_LEVEL_GATE[endpoint]!; return typeof rule === 'string' ? [rule] : rule; };
const all = [...SESSION_ORGANIZATION_INDEPENDENT_ROUTES].sort();
const reads = all.filter((e) => e.startsWith('GET ') || READ_POSTS.has(e));
const writes = all.filter((e) => !reads.includes(e));
const writesOf = (gateClass: GateClass) => writes.filter((e) => classesOf(e).includes(gateClass));
/** They end the account or its sessions, so the walk does not press them; 'open' here and in LOCKED_OPEN_ENDPOINTS. */
const ENDS_THE_SESSION = (endpoint: string) => LOCKED_OPEN_ENDPOINTS.has(endpoint) || /sign-out|\/closure|DELETE \/v1\/(device-)?sessions|DELETE \/v1\/me$/.test(endpoint);

describe('the classification is the server’s own route table', () => {
  it('classifies every organization-independent route, and names none that is not there', () => {
    expect(all.filter((endpoint) => !(endpoint in PERSON_LEVEL_GATE))).toEqual([]);
    expect(Object.keys(PERSON_LEVEL_GATE).filter((endpoint) => !SESSION_ORGANIZATION_INDEPENDENT_ROUTES.has(endpoint))).toEqual([]);
  });

  it('finds each of them in the table the server routes by', async () => {
    const { h } = await world();
    const table = buildRouteAccessIndex(h.app.openAPIRegistry.definitions, h.app.routes);
    expect(all.filter((endpoint) => !table.has(endpoint))).toEqual([]);
  });

  it('puts no write of a business with the person: only what has no business yet, and what never was one’s', () => {
    expect(writesOf('person')).toMatchInlineSnapshot(`
      [
        "DELETE /v1/inbox/:entryId",
        "PATCH /v1/inbox/:entryId",
        "POST /v1/inbox",
        "POST /v1/profiles",
        "PUT /v1/accountant-office",
      ]
    `);
  });
});

describe('an unpaid business', () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
    w.unpaid.add(w.studio);
  });

  it('takes no write from its owner, though their Personal profile is open', async () => {
    const endpoints = writesOf('pathProfile');
    expect(endpoints.length).toBeGreaterThan(20);
    expect(await answering402(w, w.owner, endpoints)).toEqual(endpoints);
  });

  it('takes none from its accountant, whose office has paid', async () => {
    const endpoints = writesOf('client');
    expect(endpoints.length).toBeGreaterThan(30);
    expect(await answering402(w, w.accountant, endpoints)).toEqual(endpoints);
  });

  it('is not held against the office: its own books, desk and messages stay open', async () => {
    expect(await answering402(w, w.accountant, [...writesOf('office').filter((e) => !classesOf(e).includes('client')), ...writesOf('desk')])).toEqual([]);
  });

  it('reads everything, and keeps every open door', async () => {
    const doors = [...reads, ...writesOf('open')].filter((e) => !ENDS_THE_SESSION(e));
    expect(await answering402(w, w.owner, doors)).toEqual([]);
    expect(await answering402(w, w.accountant, doors)).toEqual([]);
  });

  it('says nothing to somebody who isn’t in it', async () => {
    const stranger = await person(w.h);
    const endpoints = [...writesOf('pathProfile'), ...writesOf('client')];
    expect(await answering402(w, stranger, endpoints)).toEqual([]);
  });

  it('names the business in the refusal, with the answer the other routes give', async () => {
    const res = await w.send(w.owner, 'PUT', `/v1/profiles/${w.studio}/reporting-rhythm`, {});
    expect(res.status).toBe(402);
    expect((await read(res)).error).toMatchObject({ code: 'SUBSCRIPTION_LAPSED', details: { profileId: w.studio, state: 'READ_ONLY' } });
  });
});

describe('an office with an unpaid bill', () => {
  it('writes nothing in its own name, and still works its clients’ books', async () => {
    const w = await world();
    w.unpaid.add(w.office);
    const endpoints = [...writesOf('office'), ...writesOf('desk')];
    expect(await answering402(w, w.accountant, endpoints)).toEqual(endpoints);
    expect(await answering402(w, w.accountant, writesOf('client').filter((e) => !classesOf(e).includes('office')))).toEqual([]);
    expect(await answering402(w, w.accountant, reads.filter((e) => !ENDS_THE_SESSION(e)))).toEqual([]);
  });
});

describe('nobody is refused who shouldn’t be', () => {
  const pressed = all.filter((e) => !ENDS_THE_SESSION(e));

  it('with every business paid, no route answers 402', async () => {
    const w = await world();
    expect(await answering402(w, w.owner, pressed)).toEqual([]);
    expect(await answering402(w, w.accountant, pressed)).toEqual([]);
  });

  it('the store reviewers’ business never answers 402, whatever it owes', async () => {
    const w = await world();
    w.unpaid.add(w.studio);
    stand.id = w.studio;
    try {
      expect(await answering402(w, w.owner, pressed)).toEqual([]);
      expect(await answering402(w, w.accountant, pressed)).toEqual([]);
      expect((await w.send(w.owner, 'POST', '/v1/expenses', { amount: '12.00', currency: 'ILS', occurredOn: '2026-11-01', title: 'Paper' }, { 'x-mutaba3a-profile': w.studio })).status).toBe(201);
    } finally {
      stand.id = null;
    }
  });

  it('nor do their owner’s own routes, when nothing else of theirs is open', async () => {
    const w = await world();
    for (const id of [w.studio, w.owner.personalId]) { w.paying.add(id); w.unpaid.add(id); }
    const capture = () => w.send(w.owner, 'POST', '/v1/inbox', {});
    expect((await capture()).status).toBe(402);
    stand.id = w.studio;
    try {
      expect((await capture()).status).not.toBe(402);
      await expect(agentPersonWriteGate(w.store, w.owner.userId, w.h.now(), true)).resolves.toBeUndefined();
    } finally {
      stand.id = null;
    }
  });

  it('with the gate off, an unpaid business writes as before', async () => {
    const w = await world({ billingGate: false });
    w.unpaid.add(w.studio);
    w.unpaid.add(w.office);
    expect(await answering402(w, w.owner, pressed)).toEqual([]);
    expect(await answering402(w, w.accountant, pressed)).toEqual([]);
  });
});

describe('a route nobody classified', () => {
  const ask = async (w: World, who: Person, method: string, endpoint: string, path: string) => {
    const c = { req: { method, path }, get: (key: string) => (key === 'now' ? w.h.now : undefined), set: () => {} };
    return gatePersonLevel(c as never, { user: { id: who.userId } } as never, endpoint, w.store).then(() => 'allowed', (err: { code: string }) => err.code);
  };

  it('refuses a write while any business it could change is unpaid, and lets reads through', async () => {
    const w = await world();
    expect(await ask(w, w.owner, 'POST', 'POST /v1/brand-new', '/v1/brand-new')).toBe('allowed');
    w.unpaid.add(w.studio);
    expect(await ask(w, w.owner, 'POST', 'POST /v1/brand-new', '/v1/brand-new')).toBe('SUBSCRIPTION_LAPSED');
    expect(await ask(w, w.owner, 'GET', 'GET /v1/brand-new', '/v1/brand-new')).toBe('allowed');
    // The accountant isn't a member: the path says whose it is.
    expect(await ask(w, w.accountant, 'POST', 'POST /v1/brand-new', '/v1/brand-new')).toBe('allowed');
    expect(await ask(w, w.accountant, 'POST', 'POST /v1/clients/:profileId/brand-new', `/v1/clients/${w.studio}/brand-new`)).toBe('SUBSCRIPTION_LAPSED');
  });
});

/** Each route that asks for itself: everything is set up while the business is paid, then the write is made. */
type Probe = (w: World) => Promise<() => Promise<Response>>;
const thread = async (w: World) => (await w.ok(w.owner, 'POST', '/v1/threads', { profileId: w.studio, grantId: w.grantId })).id as string;
const sender = async (w: World) => (await w.ok(w.owner, 'POST', '/v1/receipt-email/senders', { email: 'receipts@studio-nour.ps', profileId: w.studio })).id as string;
async function payYourself(w: World) {
  await w.store.taxIdentities.put(w.studio, { legalName: null, tradeName: null, businessType: 'EXEMPT', incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, null, w.h.now());
  const { item } = await w.ok(w.owner, 'POST', '/v1/regular-items', { kind: 'PAY_YOURSELF', name: null, currency: 'ILS', amount: '900.00', intervalMonths: 1, startMonth: MONTH, payDay: 5, moneyKind: 'FROM_BUSINESS', businessId: w.studio }, { 'x-mutaba3a-profile': w.owner.personalId });
  return `/v1/regular-items/${item.id}/months/${MONTH}`;
}
const INVITE: TeamChange = { kind: 'invite', email: 'sami@studio.ps', role: 'MEMBER' } as TeamChange;
const REMOVE: TeamChange = { kind: 'remove', id: 'uid-9' };
const you = (w: World) => ({ 'x-mutaba3a-profile': w.owner.personalId });
const startConfirm = async (w: World, change: TeamChange) => new URL((await w.ok(w.owner, 'POST', '/v1/team/confirm/start', { orgId: w.studio, change })).url).searchParams.get('state')!;
const TOKEN = 'uid-owner:a-long-enough-identity-token';

const expenseIn = async (w: World) => (await w.ok(w.owner, 'POST', '/v1/expenses', { amount: '12.00', currency: 'ILS', occurredOn: '2026-11-01', title: 'Paper' }, { 'x-mutaba3a-profile': w.studio })).id as string;
const question = (subjectId: string) => ({ subjectType: 'expense', subjectId, reasons: ['missing_receipt'] });

const PROBES: Record<string, Probe> = {
  'POST /v1/clients/:profileId/inquiries': async (w) => { const id = await expenseIn(w); return () => w.send(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries`, question(id)); },
  'POST /v1/clients/:profileId/inquiries/:id/close': async (w) => {
    const { thread: asked } = await w.ok(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries`, question(await expenseIn(w)));
    return () => w.send(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries/${asked.id}/close`);
  },
  'POST /v1/threads': async (w) => () => w.send(w.owner, 'POST', '/v1/threads', { profileId: w.studio, grantId: w.grantId }),
  'POST /v1/threads/:id/messages': async (w) => { const id = await thread(w); return () => w.send(w.owner, 'POST', `/v1/threads/${id}/messages`, { body: 'Can you check March?' }); },
  'POST /v1/threads/:id/files': async (w) => { const id = await thread(w); return () => w.send(w.owner, 'POST', `/v1/threads/${id}/files`, { filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length }); },
  'POST /v1/threads/:id/files/:fileId/complete': async (w) => {
    const id = await thread(w);
    const started = await w.ok(w.owner, 'POST', `/v1/threads/${id}/files`, { filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length });
    w.storage.put(new URL(started.upload.url).pathname.replace(/^\/+/, '').replace(/^upload\//, ''), { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
    return () => w.send(w.owner, 'POST', `/v1/threads/${id}/files/${(started.file ?? started).id}/complete`);
  },
  'POST /v1/threads/:id/files/from-source': async (w) => { const id = await thread(w); return () => w.send(w.owner, 'POST', `/v1/threads/${id}/files/from-source`, { sourceId: `mtb3a:${randomUUID()}` }); },
  'POST /v1/receipt-email/senders': async (w) => () => w.send(w.owner, 'POST', '/v1/receipt-email/senders', { email: 'receipts@studio-nour.ps', profileId: w.studio }),
  'PATCH /v1/receipt-email/senders/:senderId': async (w) => { const id = await sender(w); return () => w.send(w.owner, 'PATCH', `/v1/receipt-email/senders/${id}`, { profileId: w.studio }); },
  'POST /v1/receipt-email/senders/:senderId/resend': async (w) => { const id = await sender(w); return () => w.send(w.owner, 'POST', `/v1/receipt-email/senders/${id}/resend`, {}); },
  'PUT /v1/regular-items/:itemId/months/:month': async (w) => { const path = await payYourself(w); return () => w.send(w.owner, 'PUT', path, { answer: 'RECEIVED' }, you(w)); },
  'DELETE /v1/regular-items/:itemId/months/:month': async (w) => { const path = await payYourself(w); await w.ok(w.owner, 'PUT', path, { answer: 'RECEIVED' }, you(w)); return () => w.send(w.owner, 'DELETE', path, undefined, you(w)); },
  'POST /v1/me/accountant-requests/:id/accept': async (w) => {
    const other = await person(w.h, { displayName: 'Hadi Khatib' });
    const people = (w.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people;
    for (const p of [other, w.owner]) people.get(p.userId)!.emailVerifiedAt = w.h.now();
    await w.store.provision.setApproval({ userId: other.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: w.h.now() });
    await w.ok(other, 'POST', '/v1/clients/requests', { email: w.owner.email });
    const mine = await w.ok(w.owner, 'GET', '/v1/me/accountant-requests');
    const id = (mine.items ?? mine.requests)[0].id as string;
    return () => w.send(w.owner, 'POST', `/v1/me/accountant-requests/${id}/accept`, { profileIds: [w.studio] });
  },
  'POST /v1/team/confirm/start': async (w) => () => w.send(w.owner, 'POST', '/v1/team/confirm/start', { orgId: w.studio, change: INVITE }),
  'POST /v1/team/confirm/complete': async (w) => { const state = await startConfirm(w, INVITE); return () => w.send(w.owner, 'POST', '/v1/team/confirm/complete', { state, idToken: TOKEN }); },
  'POST /v1/team/changes': async (w) => {
    await w.ok(w.owner, 'POST', '/v1/team/confirm/complete', { state: await startConfirm(w, REMOVE), idToken: TOKEN });
    return () => w.send(w.owner, 'POST', '/v1/team/changes', { orgId: w.studio, change: INVITE });
  },
  'PUT /v1/accountant-office': async (w) => () => w.send(w.accountant, 'PUT', '/v1/accountant-office', { profileId: w.office }),
};

describe('the routes that ask for themselves', () => {
  it('each has a probe here', () => {
    expect(Object.keys(PROBES).sort()).toEqual(writesOf('route').sort());
  });

  /** The business writes to its accountant: open while it is unpaid (Basel, 2027-01-02). */
  const talks = Object.keys(PROBES).filter((e) => / \/v1\/threads|\/inquiries/.test(e));
  const own = Object.keys(PROBES).filter((e) => !talks.includes(e));
  it.each(talks)('%s is open to an unpaid business', async (endpoint) => {
    const w = await world();
    const write = await PROBES[endpoint]!(w);
    w.unpaid.add(w.studio);
    const res = await write();
    // No file of that id to copy: the route's own answer.
    expect(res.status < 300 ? 200 : res.status).toBe(endpoint.endsWith('from-source') ? 404 : 200);
  });
  it('the five conversation routes, asking about a record and closing the question, and no other', () => {
    expect(talks.sort()).toEqual(['POST /v1/clients/:profileId/inquiries', 'POST /v1/clients/:profileId/inquiries/:id/close', 'POST /v1/threads', 'POST /v1/threads/:id/files', 'POST /v1/threads/:id/files/:fileId/complete', 'POST /v1/threads/:id/files/from-source', 'POST /v1/threads/:id/messages']);
  });

  it.each(own)('%s', async (endpoint) => {
    const paid = await world();
    const allowed = await (await PROBES[endpoint]!(paid))();
    // A source or a saved state the probe didn't make may be missing; what matters is that billing didn't answer.
    expect([endpoint, allowed.status === 402, allowed.status < 500]).toEqual([endpoint, false, true]);
    expect([allowed.status < 300, allowed.status < 300 ? '' : await allowed.text()]).toEqual([true, '']);
    const w = await world();
    const write = await PROBES[endpoint]!(w);
    for (const id of [w.studio, w.office]) w.unpaid.add(id);
    const refused = await write();
    expect(refused.status).toBe(402);
    expect((await read(refused)).error.code).toBe('SUBSCRIPTION_LAPSED');
  });

  it('an unpaid business still takes somebody off its team', async () => {
    const w = await world();
    w.unpaid.add(w.studio);
    const res = await w.send(w.owner, 'POST', '/v1/team/confirm/complete', { state: await startConfirm(w, REMOVE), idToken: TOKEN });
    expect([res.status, (await read(res)).state]).toEqual([200, 'applied']);
  });

  it('an unpaid business still confirms that an admin goes', async () => {
    const w = await world();
    w.unpaid.add(w.studio);
    expect((await w.send(w.owner, 'POST', '/v1/team/confirm/start', { orgId: w.studio, change: { kind: 'approve', requestId: 'req-1' } })).status).toBe(200);
  });

  it('once the bill is paid the same request goes through with the same key', async () => {
    const w = await world();
    const key = { 'idempotency-key': randomUUID() };
    const write = () => w.send(w.owner, 'POST', '/v1/receipt-email/senders', { email: 'receipts@studio-nour.ps', profileId: w.studio }, key);
    w.unpaid.add(w.studio);
    expect((await write()).status).toBe(402);
    w.unpaid.delete(w.studio);
    const sent = await write();
    expect([sent.status, sent.headers.get('idempotent-replayed')]).toEqual([201, null]);
    expect((await write()).headers.get('idempotent-replayed')).toBe('true');
  });

  it('a month of a business that owes can’t be taken back, and nothing about it changes', async () => {
    const w = await world();
    const path = await payYourself(w);
    await w.ok(w.owner, 'PUT', path, { answer: 'RECEIVED' }, you(w));
    w.unpaid.add(w.studio);
    expect((await w.send(w.owner, 'DELETE', path, undefined, you(w))).status).toBe(402);
    expect(await w.store.ownWithdrawals.listByPerson(w.owner.userId, {})).toHaveLength(1);
  });
});

async function two(makhzan = new FakeMakhzan(), over: Partial<AppDependencies> = {}) {
  const w = await world({ ...over, makhzan: { client: makhzan.client, webhookSecret: HOOK_SECRET } });
  await w.store.integrations.connect({ organizationId: w.office, provider: 'DOCS', externalTenantId: w.office, displayName: 'Makhzan', connectedByApiKeyId: null, at: w.h.now() });
  for (const key of ['docs.requests', 'docs.signatures']) await w.store.entitlements.grant({ row: { id: randomUUID(), organizationId: w.office, key, limits: null, source: 'OPERATOR', sourceProvider: null, sourceRef: null, startsAt: w.h.now(), endsAt: null, revokedAt: null, grantedBy: 'operator', createdAt: w.h.now() }, audit: [] });
  const other = await person(w.h, { displayName: 'Omar' });
  const paid = await businessOf(w.h, other, 'Paid client');
  w.paying.add(paid);
  await shared(w.h, other, paid, w.accountant);
  const grants = await read(await w.h.app.request(`/v1/profiles/${paid}/accountants`, { headers: other.auth }));
  await w.ok(other, 'PUT', `/v1/profiles/${paid}/accountants/${(grants.items ?? grants)[0].id}/write`, { canWrite: true });
  return { w, paid };
}
const NEW_REQUEST = { documents: [{ documentType: 'id_card' }], recipient: { name: 'Nour', email: 'nour@studio.ps' }, language: 'ar', dueOn: '2026-11-20' };
const run = (w: World) => w.h.app.request('/jobs/v1/background/run', { method: 'POST', headers: JOB });
const sentIn = async (w: World, id: string) => (await w.store.audit.listByOrganization(id, 200)).filter((e) => e.action === 'document_request.sent').length;

describe('one ask sent to many clients', () => {
  it('asks an unpaid client like any other: the office’s plan decides', async () => {
    const makhzan = new FakeMakhzan();
    const { w, paid } = await two(makhzan);
    w.unpaid.add(w.studio);
    const { clients } = await w.ok(w.accountant, 'POST', '/v1/clients/document-request-batches/check', { documents: [{ documentType: 'id_card' }], clients: [w.studio, paid] });
    expect((clients as Loose[]).map((c) => c.canWrite)).toEqual([true, true]);
    await w.ok(w.accountant, 'POST', '/v1/clients/document-request-batches', batchOf([w.studio, paid]));
    await run(w);
    expect([await sentIn(w, w.studio), await sentIn(w, paid)]).toEqual([1, 1]);
  });

  it('an office that stopped paying after the batch was made asks nobody, until it pays and tries again', async () => {
    const { w, paid } = await two();
    const { id } = await w.ok(w.accountant, 'POST', '/v1/clients/document-request-batches', batchOf([w.studio, paid]));
    w.unpaid.add(w.office);
    await run(w);
    expect([await sentIn(w, w.studio), await sentIn(w, paid)]).toEqual([0, 0]);
    expect(await w.ok(w.accountant, 'GET', `/v1/clients/document-request-batches/${id}`)).toMatchObject({ state: 'HELD', heldReason: null, clients: [{ state: 'WAITING' }, { state: 'WAITING' }] });
    const retry = () => w.send(w.accountant, 'POST', `/v1/clients/document-request-batches/${id}/retry`, {});
    expect((await retry()).status).toBe(402);
    w.unpaid.delete(w.office);
    w.h.setNow(new Date(w.h.now().getTime() + 60_000));
    expect((await retry()).status).toBe(200);
    await run(w);
    expect([await sentIn(w, w.studio), await sentIn(w, paid)]).toEqual([1, 1]);
  });
});

describe('an office asks an unpaid client, and it answers', () => {
  it('asks, reminds, hands the link over and sends back; files nothing in the client’s papers', async () => {
    const makhzan = new FakeMakhzan();
    const { w } = await two(makhzan);
    const a = await answers(w, () => w.unpaid.add(w.studio));
    const one = `/v1/clients/${w.studio}/document-requests/${a.asked.id}`;
    const asked = a.asked;
    await w.ok(w.accountant, 'POST', `${one}/link`, {});
    await w.ok(w.accountant, 'POST', `${one}/remind`, {});
    expect((await a.files()).status).toBe(200);
    // Makhzan's scan says yes.
    makhzan.upload([...makhzan.requests.keys()].at(-1)!);
    await w.ok(w.accountant, 'POST', `${one}/documents/${asked.documents[0].id}/send-back`, { submission: 1, reason: 'Blurred' });
    await w.ok(w.accountant, 'POST', `${one}/cancel`, {});
    const signing = new FormData();
    signing.append('file', new Blob([PDF.slice().buffer as ArrayBuffer], { type: 'application/pdf' }), 'letter.pdf');
    signing.append('details', JSON.stringify({ name: 'Engagement letter', place: { page: 1, x: 72, y: 90.5, width: 180, height: 48 }, recipient: NEW_REQUEST.recipient, language: 'ar', dueOn: '2026-11-20' }));
    const signed = await w.h.app.request(`/v1/clients/${w.studio}/signature-requests`, { method: 'POST', body: signing, headers: { ...w.accountant.auth, ...idem() } });
    expect([signed.status, signed.status === 201 ? '' : await signed.text()]).toEqual([201, '']);
    for (const path of [`${one}/add-to-papers`, `${one}/documents/${asked.documents[0].id}/add-to-papers`]) expect([path, (await w.send(w.accountant, 'POST', path, {})).status]).toEqual([path, 402]);
  });

  it('an unpaid office asks nobody, whoever pays', async () => {
    const { w } = await two();
    w.unpaid.add(w.office);
    const res = await w.send(w.accountant, 'POST', `/v1/clients/${w.studio}/document-requests`, NEW_REQUEST);
    expect([res.status, (await read(res)).error.code]).toEqual([402, 'SUBSCRIPTION_LAPSED']);
  });

  const answers = async (w: World, before: () => unknown = () => undefined) => {
    before();
    const asked = await w.ok(w.accountant, 'POST', `/v1/clients/${w.studio}/document-requests`, NEW_REQUEST);
    const at = `/v1/document-requests/${asked.id}`;
    const headers = { 'x-mutaba3a-profile': w.studio };
    const files = async () => {
      const form = new FormData();
      form.append('files', new Blob([PDF.slice().buffer as ArrayBuffer]), 'id.pdf');
      return w.h.app.request(`${at}/documents/${asked.documents[0].id}/files`, { method: 'POST', body: form, headers: { ...w.owner.on(w.studio), ...idem() } });
    };
    return { asked, files, post: (path: string, body: unknown) => w.send(w.owner, 'POST', `${at}/${path}`, body, headers) };
  };

  it('a locked client is asked too, one at a time and in a batch, and opens nothing in MTB3A itself', async () => {
    const { w, paid } = await two();
    const talk = await thread(w);
    try {
      const a = await answers(w, () => locked.add(w.studio));
      const { id } = await w.ok(w.accountant, 'POST', '/v1/clients/document-request-batches', { ...batchOf([w.studio, paid]), documents: [{ documentType: 'bank_confirmation' }] });
      await run(w);
      expect(await w.ok(w.accountant, 'GET', `/v1/clients/document-request-batches/${id}`)).toMatchObject({ clients: [{ state: 'ASKED' }, { state: 'ASKED' }] });
      await w.ok(w.accountant, 'POST', `/v1/clients/${w.studio}/document-requests/${a.asked.id}/link`, {});
      expect((await a.files()).status).toBe(402);
      expect((await a.post('decline', { reason: 'OTHER' })).status).toBe(402);
      expect((await w.send(w.owner, 'POST', '/v1/threads', { profileId: w.studio, grantId: w.grantId })).status).toBe(402);
      expect((await w.send(w.owner, 'POST', `/v1/threads/${talk}/messages`, { body: 'Hello' })).status).toBe(402);
    } finally {
      locked.clear();
    }
  });

  it('with offices switched off, the office that holds the client is the one judged, also after it was handed over', async () => {
    const { w } = await two(new FakeMakhzan(), { accountantOffice: false });
    const ask = () => w.send(w.accountant, 'POST', `/v1/clients/${w.studio}/document-requests`, NEW_REQUEST);
    expect((await ask()).status).toBe(201);
    const next = await person(w.h, { displayName: 'Next owner' });
    await w.store.memberships.grantOwner(next.userId, w.office, w.h.now(), 5, { organizationId: w.office, actorType: 'SYSTEM', actorId: null, action: 'membership.granted', entityType: 'membership', entityId: next.userId, requestId: null });
    const handed = await w.store.memberships.handOver({ organizationId: w.office, fromUserId: null, toUserId: next.userId, maxOwnedProfiles: 10, businessCap: null, reason: 'operator', at: w.h.now(), actor: { actorType: 'SYSTEM', actorId: null, requestId: null } });
    expect(handed.kind).toBe('handed_over');
    expect(await w.store.accountantGrants.officeOf(w.accountant.userId)).toBeNull();
    w.unpaid.add(w.office);
    expect((await ask()).status).toBe(402);
  });

  it('the unpaid client sends what was asked, confirms and declines, and writes nothing else', async () => {
    const { w } = await two();
    const a = await answers(w);
    w.unpaid.add(w.studio);
    const sent = await a.files();
    expect([sent.status, sent.status === 200 ? '' : await sent.text()]).toEqual([200, '']);
    for (const [path, body] of [['confirmation/code', {}], ['confirmation', { code: '123456' }], ['sign-link', {}]] as const) expect([path, (await a.post(path, body)).status === 402]).toEqual([path, false]);
    expect((await a.post('decline', { reason: 'OTHER' })).status).toBe(200);
    expect((await w.send(w.owner, 'POST', '/v1/expenses', { amount: '12.00', currency: 'ILS', occurredOn: '2026-11-01', title: 'Paper' }, { 'x-mutaba3a-profile': w.studio })).status).toBe(402);
  });

  it('only what was asked of this business: another business’s request is not found', async () => {
    const { w } = await two();
    const a = await answers(w);
    const mine = await businessOf(w.h, w.owner, 'My other one');
    w.paying.add(mine);
    w.unpaid.add(mine);
    for (const path of ['decline', 'confirmation/code']) expect((await w.send(w.owner, 'POST', `/v1/document-requests/${a.asked.id}/${path}`, { reason: 'OTHER' }, { 'x-mutaba3a-profile': mine })).status).toBe(404);
  });

  it('every answering route is one the server has', async () => {
    const { h } = await world();
    const table = buildRouteAccessIndex(h.app.openAPIRegistry.definitions, h.app.routes);
    expect([...ANSWERS_WHILE_READ_ONLY].filter((endpoint) => !table.has(endpoint))).toEqual([]);
  });

  it.each([['locked', true], ['read-only', false], ['open', false]] as const)('a %s business', (standing, refused) => {
    for (const endpoint of ANSWERS_WHILE_READ_ONLY) expect(profileGateRefuses(standing, 'POST', endpoint)).toBe(refused);
  });
});

describe('what an open or office route could write on the side', () => {
  it('an unpaid business answers a missing-receipt question with the photo, and no receipt is filed', async () => {
    const answer = async (owes: boolean) => {
      const w = await world();
      const expenseId = await expenseIn(w);
      const { thread: asked } = await w.ok(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries`, { ...question(expenseId), reasons: ['missing_receipt'] });
      if (owes) w.unpaid.add(w.studio);
      const started = await w.ok(w.owner, 'POST', `/v1/threads/${asked.id}/files`, { filename: 'receipt.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length });
      w.storage.put((await w.store.support.getThreadFile(started.file.id))!.storageKey, { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
      await w.ok(w.owner, 'POST', `/v1/threads/${asked.id}/files/${started.file.id}/complete`);
      const { message } = await w.ok(w.owner, 'POST', `/v1/threads/${asked.id}/messages`, { body: '', fileId: started.file.id, fileAsReceipt: true });
      return [message.file.id === started.file.id, message.filedAsReceipt === true, (await w.store.expenseReceipts.listByExpense(w.studio, expenseId)).length];
    };
    expect(await answer(false)).toEqual([true, true, 1]);
    expect(await answer(true)).toEqual([true, false, 0]);
  });

  it('a stranger reaches no conversation of an unpaid business', async () => {
    const w = await world();
    const id = await thread(w);
    w.unpaid.add(w.studio);
    const stranger = await person(w.h);
    expect((await w.send(stranger, 'POST', `/v1/threads/${id}/messages`, { body: 'Hello' })).status).toBe(404);
    expect((await w.send(stranger, 'POST', '/v1/threads', { profileId: w.studio, grantId: w.grantId })).status).toBe(404);
  });

  describe('the accountant asks about a record of an unpaid client', () => {
    /** Everything the accountant writes in a question: the file really goes up, and the stored receipt really is copied. */
    async function asking() {
      const w = await world();
      const [id, other] = [await expenseIn(w), await expenseIn(w)];
      const stored = await w.store.expenseReceipts.create({ organizationId: w.studio, expenseId: other, filename: 'march.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length, receivedOn: '2026-11-02', uploadedByUserId: w.owner.userId, requestId: null }, w.h.now());
      const key = receiptStorageKey(w.studio, stored.id);
      await w.store.expenseReceipts.setKey(w.studio, stored.id, key);
      w.storage.put(key, { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
      await w.store.expenseReceipts.complete(w.studio, stored.id, w.h.now(), undefined, null, w.storage.objects.get(key)!.generation ?? null);
      const { thread: open } = await w.ok(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries`, question(id));
      const base = `/v1/clients/${w.studio}/threads/${open.id}`;
      const upload = async () => {
        const res = await w.send(w.accountant, 'POST', `${base}/files`, { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: PDF.length });
        if (res.status !== 201) return [res.status];
        const { file } = await read(res);
        w.storage.put((await w.store.support.getThreadFile(file.id))!.storageKey, { sizeBytes: PDF.length, contentType: 'application/pdf' }, PDF);
        return [201, (await w.send(w.accountant, 'POST', `${base}/files/${file.id}/complete`)).status, (await w.send(w.accountant, 'POST', `${base}/messages`, { body: 'This one', fileId: file.id })).status];
      };
      const close = () => w.send(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries/${open.id}/close`);
      return { w, id, other, base, upload, close, sourceId: `mtb3a:${stored.id}` };
    }

    it('asks, adds a reason, replies, sends a file and closes; the record stays as it was', async () => {
      const { w, id, other, base, upload, close, sourceId } = await asking();
      w.unpaid.add(w.studio);
      const books = async () => structuredClone([await w.store.expenses.getById(w.studio, id), await w.store.expenses.getById(w.studio, other), await w.store.expenseReceipts.listByExpense(w.studio, id), await w.store.expenseReceipts.listByExpense(w.studio, other)]);
      const before = await books();
      const seen = new Set((await w.store.audit.listByOrganization(w.studio, 200)).map((e) => e.id));
      expect((await w.send(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries`, question(other))).status).toBe(201);
      expect((await w.send(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries`, { ...question(id), reasons: ['unclear_amount', 'wrong_category'] })).status).toBe(200);
      expect((await w.send(w.accountant, 'POST', `${base}/messages`, { body: 'And the March one?' })).status).toBe(201);
      expect(await upload()).toEqual([201, 200, 201]);
      const copied = await w.send(w.accountant, 'POST', `${base}/files/from-source`, { sourceId });
      expect([copied.status, copied.status === 201 ? '' : await copied.text()]).toEqual([201, '']);
      expect((await close()).status).toBe(200);
      expect(await books()).toEqual(before);
      const audited = (await w.store.audit.listByOrganization(w.studio, 200)).filter((e) => !seen.has(e.id));
      expect(audited.length).toBeGreaterThan(0);
      expect(audited.filter((e) => !e.action.startsWith('thread.')).map((e) => e.action)).toEqual([]);
      // The record itself is still not theirs to change.
      expect((await w.send(w.accountant, 'PATCH', `/v1/expenses/${id}`, { title: 'Changed', version: 1 }, { 'x-mutaba3a-profile': w.studio })).status).toBe(402);
    });

    it.each(['an office that owes', 'a locked client'])('%s: nothing is asked, carried on or closed', async (who) => {
      const { w, other, base, upload, close } = await asking();
      try {
        if (who === 'a locked client') locked.add(w.studio);
        else w.unpaid.add(w.office);
        const writes = [() => w.send(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries`, question(other)), () => w.send(w.accountant, 'POST', `${base}/messages`, { body: 'And?' }), () => w.send(w.accountant, 'POST', `${base}/files/from-source`, { sourceId: `mtb3a:${randomUUID()}` }), () => w.send(w.accountant, 'POST', `${base}/files/${randomUUID()}/complete`), close];
        for (const write of writes) expect((await write()).status).toBe(402);
        expect(await upload()).toEqual([402]);
      } finally {
        locked.clear();
      }
    });

    it('a stranger and another client’s accountant find nothing there', async () => {
      const { w, other, base } = await asking();
      w.unpaid.add(w.studio);
      const elsewhere = await person(w.h, { displayName: 'Elsewhere' });
      const client = await person(w.h);
      await shared(w.h, client, await businessOf(w.h, client, 'Not this one'), elsewhere);
      for (const who of [await person(w.h), elsewhere]) {
        expect((await w.send(who, 'POST', `/v1/clients/${w.studio}/inquiries`, question(other))).status).toBe(404);
        expect((await w.send(who, 'POST', `${base}/messages`, { body: 'Hello' })).status).toBe(404);
      }
    });
  });

  /** A person with an office of their own beside what the test gives them in others. */
  async function withOwnOffice(w: World) {
    const staff = await person(w.h, { displayName: 'Sami' });
    // An accountant first: a client of their own.
    const client = await person(w.h);
    const book = await businessOf(w.h, client, 'Another client');
    w.paying.add(book);
    await shared(w.h, client, book, staff);
    const own = (await w.ok(staff, 'PUT', '/v1/accountant-office', { name: 'Own office', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).office.profileId as string;
    w.paying.add(own);
    return { staff, own };
  }

  /** Members are bookkeepers only while the office's owner has team access; before that, every one is an owner. */
  async function bookkeeperOf(w: World, staff: Person, office: string, owner: Person) {
    await w.store.features.grant({ userId: owner.userId, feature: 'team_access', grantedBy: 'test', at: w.h.now(), audit: [] });
    await w.store.memberships.grant(staff.userId, office, w.h.now());
    expect((await w.store.memberships.find(staff.userId, office))?.role).toBe('BOOKKEEPER');
  }

  it.each([false, true])('somebody whose own office holds the client too, and who is only staff in the other (all its clients: %s), asks by their own office’s bill', async (allClients) => {
    const w = await world();
    const { staff, own } = await withOwnOffice(w);
    await bookkeeperOf(w, staff, w.office, w.accountant);
    if (allClients) await w.ok(w.accountant, 'PUT', `/v1/accountant-office/members/${staff.userId}/scope`, { allClients: true });
    // The other office's grant is the older one.
    w.h.setNow(new Date(w.h.now().getTime() + 60_000));
    await shared(w.h, w.owner, w.studio, staff);
    const ask = async () => (await w.send(staff, 'POST', `/v1/clients/${w.studio}/inquiries`, question(await expenseIn(w)))).status;
    const talk = async () => (await w.send(staff, 'POST', `/v1/clients/${w.studio}/threads`)).status;
    w.unpaid.add(w.office);
    expect([await ask(), (await talk()) < 300]).toEqual([201, true]);
    w.unpaid.clear();
    w.unpaid.add(own);
    expect([await ask(), await talk()]).toEqual([402, 402]);
  });

  it('a manager of the client in one office, and only staff in the older one that holds it too, asks by the bill of the office they manage it in', async () => {
    const w = await world();
    const { staff } = await withOwnOffice(w);
    await bookkeeperOf(w, staff, w.office, w.accountant);
    const { staff: later, own: theirs } = await withOwnOffice(w);
    w.h.setNow(new Date(w.h.now().getTime() + 60_000));
    await shared(w.h, w.owner, w.studio, later);
    await bookkeeperOf(w, staff, theirs, later);
    await w.ok(later, 'PUT', `/v1/clients/${w.studio}/manager`, { managerUserId: staff.userId });
    const ask = async () => (await w.send(staff, 'POST', `/v1/clients/${w.studio}/inquiries`, question(await expenseIn(w)))).status;
    w.unpaid.add(w.office);
    expect(await ask()).toBe(201);
    w.unpaid.clear();
    w.unpaid.add(theirs);
    expect(await ask()).toBe(402);
  });

  it('with offices switched off, a question on an unpaid client follows the office’s bill too', async () => {
    const { w } = await two(new FakeMakhzan(), { accountantOffice: false });
    const [first, second] = [await expenseIn(w), await expenseIn(w)];
    w.unpaid.add(w.studio);
    const ask = (id: string) => w.send(w.accountant, 'POST', `/v1/clients/${w.studio}/inquiries`, question(id));
    expect((await ask(first)).status).toBe(201);
    w.unpaid.add(w.office);
    expect((await ask(second)).status).toBe(402);
  });

  it.each(['co-owner', 'manager'])('the office’s %s, whom only the alerts reach, asks by that office’s bill, not by their own office’s', async (role) => {
    const w = await world();
    const [first, second, third] = [await expenseIn(w), await expenseIn(w), await expenseIn(w)];
    const { staff, own } = await withOwnOffice(w);
    if (role === 'co-owner') await w.store.memberships.grantOwner(staff.userId, w.office, w.h.now(), 5, { organizationId: w.office, actorType: 'SYSTEM', actorId: null, action: 'membership.granted', entityType: 'membership', entityId: staff.userId, requestId: null });
    else {
      await w.store.memberships.grant(staff.userId, w.office, w.h.now());
      await w.ok(w.accountant, 'PUT', `/v1/clients/${w.studio}/manager`, { managerUserId: staff.userId });
    }
    const ask = (id: string) => w.send(staff, 'POST', `/v1/clients/${w.studio}/inquiries`, question(id));
    w.unpaid.add(w.studio);
    const asked = await ask(first);
    expect(asked.status).toBe(201);
    const { thread: open } = await read(asked);
    const close = () => w.send(staff, 'POST', `/v1/clients/${w.studio}/inquiries/${open.id}/close`);
    w.unpaid.add(w.office);
    expect([(await ask(second)).status, (await close()).status]).toEqual([402, 402]);
    w.unpaid.delete(w.office);
    w.unpaid.add(own);
    expect([(await ask(third)).status, (await close()).status]).toEqual([201, 200]);
  });

  it('a client who joins an office that owes is taken on, and nothing is written in the office’s books', async () => {
    const w = await world();
    const customers = async () => (await w.store.audit.listByOrganization(w.office, 200)).filter((e) => e.action === 'customer.created').length;
    const before = await customers();
    const join = async (name: string) => {
      const client = await person(w.h, { displayName: name });
      const book = await businessOf(w.h, client, name);
      w.paying.add(book);
      await shared(w.h, client, book, w.accountant);
      return book;
    };
    w.unpaid.add(w.office);
    const book = await join('While unpaid');
    expect((await w.store.accountantGrants.findActive(w.accountant.userId, book))?.officeOrganizationId).toBe(w.office);
    expect(await customers()).toBe(before);
    w.unpaid.delete(w.office);
    await join('Once paid');
    expect(await customers()).toBe(before + 1);
  });

  it('turning AI reading on reads nothing in a business that owes', async () => {
    const w = await world();
    const paid = await businessOf(w.h, w.owner, 'Paid one');
    w.paying.add(paid);
    await w.ok(w.owner, 'PUT', '/v1/me/consents/receipt_ai', { version: 2, choice: 'yes', surface: 'portal', source: 'settings' });
    vi.spyOn(w.store.expenseReceipts, 'listAiBackfillCandidates').mockResolvedValue([{ id: 'r-unpaid', organizationId: w.studio, suggested: null }, { id: 'r-paid', organizationId: paid, suggested: null }] as never);
    w.unpaid.add(w.studio);
    const requester = { requestAiReads: async (ids: readonly string[]) => [...ids] };
    const turnOn = () => setReceiptAi({ sessionStore: w.store, store: w.store, requester } as never, { userId: w.owner.userId, on: true, now: w.h.now(), requestId: null, billingGate: true });
    expect((await turnOn()).requested).toEqual(['r-paid']);
  });
});

describe('a person in two offices', () => {
  it('is judged by the office each route writes in', async () => {
    const w = await world();
    const other = await person(w.h, { displayName: 'Hadi' });
    const book = await businessOf(w.h, w.owner, 'Second book');
    w.paying.add(book);
    await shared(w.h, w.owner, book, other);
    const own = (await w.ok(other, 'PUT', '/v1/accountant-office', { name: 'Own office', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).office.profileId as string;
    w.paying.add(own);
    // A partner in the older office too, which comes first as the office they work in.
    await w.store.memberships.grantOwner(other.userId, w.office, w.h.now(), 5, { organizationId: w.office, actorType: 'SYSTEM', actorId: null, action: 'membership.granted', entityType: 'membership', entityId: other.userId, requestId: null });
    const seat = (await w.store.accountantGrants.officeMembershipOf(other.userId))!.officeId;
    const [first, second] = seat === own ? [own, w.office] : [w.office, own];
    w.unpaid.add(w.office);
    expect(await knock(w, other, 'PUT /v1/clients/numbering')).not.toBe(402);
    expect(await knock(w, other, 'PUT /v1/clients/:profileId/record', book)).not.toBe(402);
    expect((await knock(w, other, 'POST /v1/clients/document-request-lists')) === 402).toBe(first === w.office);
    w.unpaid.clear();
    w.unpaid.add(own);
    expect(await knock(w, other, 'PUT /v1/clients/numbering')).toBe(402);
    expect(await knock(w, other, 'PUT /v1/clients/:profileId/record', book)).toBe(402);
    expect(second).toBeDefined();
  });

  it('says nothing of a client to a bookkeeper who doesn’t work it', async () => {
    const w = await world();
    await w.store.features.grant({ userId: w.accountant.userId, feature: 'team_access', grantedBy: 'test', at: w.h.now(), audit: [] });
    const staff = await person(w.h, { displayName: 'Omar Staff' });
    await w.store.memberships.grant(staff.userId, w.office, w.h.now());
    const write = () => w.send(staff, 'PUT', `/v1/clients/${w.studio}/tax-identity`, {});
    const before = (await write()).status;
    w.unpaid.add(w.studio);
    expect((await write()).status).toBe(before);
    await w.ok(w.accountant, 'PUT', `/v1/accountant-office/members/${staff.userId}/scope`, { allClients: true });
    expect((await write()).status).toBe(402);
  });
});
