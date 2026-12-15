import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { firmRecordsWriteAllowed } from '../auth/writability.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-870 (TD-177): on a profile with no writer of record, clients and matters (POST/PATCH /v1/customers*;
 * POST/PATCH/archive/unarchive/DELETE /v1/projects*) are written only by the profile's owners and the firm roles that
 * write them (OWNER partner, BOOKKEEPER). A SUBMITTER keeps MUT-305's ROLE_NOT_PERMITTED { domain }; any other member
 * gets ROLE_NOT_PERMITTED { reason: FIRM_ROLE }. API keys are unchanged. The Prisma store runs the same route code.
 * Archiving a customer is an API key's alone (no session reaches it), so it is not in the table.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const NOW = new Date('2026-12-15T09:00:00Z');

function harness() {
  const store = new MemoryLedgerStore();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store };
}
type Harness = ReturnType<typeof harness>;
type Headers = Record<string, string>;

const json = (body: unknown, headers: Headers = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

async function person(h: Harness, organizationId: string | null, displayName: string) {
  const email = `p${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName, ...(organizationId ? { organizationId } : { defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }), locale: 'en' });
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const base = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  return { userId: created.user.id as string, base, on: (profileId: string, extra: Headers = {}): Headers => ({ ...base, 'x-mutaba3a-profile': profileId, ...extra }) };
}
type Person = Awaited<ReturnType<typeof person>>;

/** A client and a matter the profile's owner made, for the edit and archive verbs. */
async function records(h: Harness, headers: (extra?: Headers) => Headers) {
  const customer = await read(await h.app.request('/v1/customers', json({ name: `Haddad ${++seq}` }, headers(idem()))));
  const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: `Lawsuit ${seq}`, currency: 'ILS' }, headers(idem()))));
  expect(customer.id).toBeTruthy();
  expect(project.id).toBeTruthy();
  return { customer, project };
}

type Verb = { name: string; domain: 'customers' | 'projects'; call: (h: Harness, headers: (extra?: Headers) => Headers, r: Awaited<ReturnType<typeof records>>) => Promise<Response> };
const VERBS: Verb[] = [
  { name: 'POST /v1/customers', domain: 'customers', call: async (h, on) => h.app.request('/v1/customers', json({ name: `New ${++seq}` }, on(idem()))) },
  { name: 'PATCH /v1/customers/{id}', domain: 'customers', call: async (h, on, r) => h.app.request(`/v1/customers/${r.customer.id}`, json({ notes: 'x' }, on({ 'if-match': String(r.customer.version) }), 'PATCH')) },
  { name: 'POST /v1/projects', domain: 'projects', call: async (h, on, r) => h.app.request('/v1/projects', json({ customerId: r.customer.id, name: `M ${++seq}`, currency: 'ILS' }, on(idem()))) },
  { name: 'PATCH /v1/projects/{id}', domain: 'projects', call: async (h, on, r) => h.app.request(`/v1/projects/${r.project.id}`, json({ notes: 'x' }, on({ 'if-match': String(r.project.version) }), 'PATCH')) },
  { name: 'POST /v1/projects/{id}/archive', domain: 'projects', call: async (h, on, r) => h.app.request(`/v1/projects/${r.project.id}/archive`, json({}, on(idem()))) },
  { name: 'POST /v1/projects/{id}/unarchive', domain: 'projects', call: async (h, on, r) => h.app.request(`/v1/projects/${r.project.id}/unarchive`, json({}, on(idem()))) },
  { name: 'DELETE /v1/projects/{id}', domain: 'projects', call: async (h, on, r) => h.app.request(`/v1/projects/${r.project.id}`, { method: 'DELETE', headers: on() }) },
];

async function expectAllowed(res: Response, verb: string) {
  // Allowed means the firm rule let it through; a verb's own later answer (409, 404 with a flag off) is not this rule's.
  if (res.status === 403) throw new Error(`${verb} refused: ${await res.text()}`);
  expect(res.status).toBeLessThan(500);
}

async function expectRefused(res: Response, details: Record<string, unknown>) {
  expect(res.status).toBe(403);
  const body = await read(res);
  expect(body.error.code).toBe('ROLE_NOT_PERMITTED');
  expect(body.error.details).toMatchObject(details);
}

/** An operator firm with team features on: Rana OWNER (a partner), Lina BOOKKEEPER, Omar SUBMITTER. */
async function operatorFirm() {
  const h = harness();
  const firm = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const rana = await person(h, firm.id, 'Rana Saleh');
  const lina = await person(h, firm.id, 'Lina Odeh');
  const omar = await person(h, firm.id, 'Omar Haddad');
  expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [rana.userId] }, admin, 'PATCH'))).status).toBe(200);
  expect((await h.app.request(`/admin/v1/organizations/${firm.id}/members/${omar.userId}/role`, json({ role: 'SUBMITTER' }, admin, 'PUT'))).status).toBe(200);
  return { h, firm, rana, lina, omar };
}

/** A profile a person created (`type`), plus a second person given a plain membership on it by the store. */
async function ownedProfile(type: 'BUSINESS' | 'PERSONAL') {
  const h = harness();
  const sara = await person(h, null, 'Sara Khoury');
  const created = await h.app.request('/v1/profiles', json({ name: `Sara ${type}`, type, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...sara.base, ...idem() }));
  expect(created.status).toBe(201);
  const profile = (await read(created)) as { id: string };
  const yusuf = await person(h, null, 'Yusuf Nassar');
  await h.store.memberships.grant(yusuf.userId, profile.id, NOW);
  return { h, profile, sara, yusuf };
}

const as = (p: Person, profileId: string) => (extra: Headers = {}) => p.on(profileId, extra);

describe('MUT-870: client and matter writes on a writer-null profile', () => {
  describe.each(VERBS)('$name', (verb) => {
    it('an operator firm’s partner (OWNER) and bookkeeper write; its submitter is refused by role', async () => {
      const { h, firm, rana, lina, omar } = await operatorFirm();
      for (const who of [rana, lina]) await expectAllowed(await verb.call(h, as(who, firm.id), await records(h, as(rana, firm.id))), verb.name);
      await expectRefused(await verb.call(h, as(omar, firm.id), await records(h, as(rana, firm.id))), { domain: verb.domain, role: 'SUBMITTER' });
    });

    it('an owned Business profile’s creator and co-owner write', async () => {
      const { h, profile, sara, yusuf } = await ownedProfile('BUSINESS');
      for (const who of [sara, yusuf]) await expectAllowed(await verb.call(h, as(who, profile.id), await records(h, as(sara, profile.id))), verb.name);
    });

    it('a member who neither owns the profile nor holds a writing firm role is refused with FIRM_ROLE, and nothing changes', async () => {
      const { h, profile, sara, yusuf } = await ownedProfile('PERSONAL');
      const r = await records(h, as(sara, profile.id));
      const before = { customers: await h.store.customers.list(profile.id, {}, { limit: 50, cursor: null }), projects: await h.store.projects.list(profile.id, {}, { limit: 50, cursor: null }) };
      await expectRefused(await verb.call(h, as(yusuf, profile.id), r), { reason: 'FIRM_ROLE', domain: verb.domain });
      expect(await h.store.customers.list(profile.id, {}, { limit: 50, cursor: null })).toEqual(before.customers);
      expect(await h.store.projects.list(profile.id, {}, { limit: 50, cursor: null })).toEqual(before.projects);
      await expectAllowed(await verb.call(h, as(sara, profile.id), await records(h, as(sara, profile.id))), verb.name);
    });
  });

  it('an API key on a firm keeps writing clients and matters (Malafat’s path is unchanged)', async () => {
    const { h, firm } = await operatorFirm();
    const key = await read(await h.app.request(`/admin/v1/organizations/${firm.id}/api-keys`, json({ name: 'Malafat', scopes: ['customers:read', 'customers:write', 'projects:read', 'projects:write'] }, admin)));
    const auth = { authorization: `Bearer ${key.secret as string}` };
    const customer = await h.app.request('/v1/customers', json({ name: 'Haddad' }, { ...auth, ...idem() }));
    expect(customer.status).toBe(201);
    const project = await h.app.request('/v1/projects', json({ customerId: (await read(customer)).id, name: 'Lawsuit', currency: 'ILS' }, { ...auth, ...idem() }));
    expect(project.status).toBe(201);
  });
});

describe('firmRecordsWriteAllowed', () => {
  const operatorFirmRecord = { ownerUserId: null, personalOwnerUserId: null, profileType: null, memberSyncAt: null };
  const personalTyped = { ownerUserId: 'sara', personalOwnerUserId: null, profileType: 'PERSONAL' as const, memberSyncAt: null };

  it.each([
    ['an operator firm’s partner', operatorFirmRecord, 'u1', 'OWNER', 'OWNER', true],
    ['an operator firm’s bookkeeper', operatorFirmRecord, 'u1', 'BOOKKEEPER', 'BOOKKEEPER', true],
    ['an operator firm’s submitter', operatorFirmRecord, 'u1', 'SUBMITTER', 'SUBMITTER', false],
    ['a Personal-typed profile’s creator', personalTyped, 'sara', null, null, true],
    ['a plain member of someone’s Personal-typed profile', personalTyped, 'yusuf', 'OWNER', null, false],
  ] as const)('%s → %s', (_label, organization, userId, membershipRole, firmRole, allowed) => {
    expect(firmRecordsWriteAllowed(organization, userId, membershipRole, firmRole)).toBe(allowed);
  });
});
