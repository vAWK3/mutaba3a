import { createHash, randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import type { IdentityClaims } from '../identity/token.js';
import { IdNumberVault } from '../payroll/id-number.js';
import type { MembershipCheck } from '../identity/team-membership.js';
import type { IntegrationProvider } from '../repositories/ports.js';
import { accountantHarness, businessOf, json, person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';
import { identityApp, read, SAME_ORIGIN, type Loose } from './helpers/identity-app.js';

/** MUT-2505 (ADR-806): the business setup routes, per person and per app. */
const PAGE = 'setup-page-service-token-with-32-characters';
const MTHOOL = 'mthool-service-token-with-at-least-32-chars';
const MALAFAT = 'malafat-service-token-with-at-least-32-chars';
const SERVICE = { SETUP: PAGE, MTHOOL, MALAFAT, SONDOK: '', DOCS: '' } as const;

function setup(options: { on?: boolean; app?: Record<string, unknown> } = {}) {
  /** `uid|method|minutesAgo|email` is that person's checked token. */
  const verifier = {
    verify: async (token: string): Promise<IdentityClaims | null> => {
      const [uid, method, age, email] = token.split('|');
      if (!uid || !method) return null;
      return { uid, email: email ?? null, emailVerified: Boolean(email), authTime: new Date(h.now().getTime() - Number(age) * 60_000), ...(method === 'email' ? { secondFactor: 'email' as const } : { authMethod: method as 'passkey' | 'other' }) };
    },
  };
  const teamRows = new Map<string, MembershipCheck>();
  /** What the Team service says when asked now, where the cached answer above is older. */
  const teamNow = new Map<string, MembershipCheck>();
  const check = async (orgId: string, uid: string): Promise<MembershipCheck> => teamRows.get(`${orgId}:${uid}`) ?? { verdict: 'UNKNOWN', stale: false, source: null, role: null };
  const team = { check, fresh: async (orgId: string, uid: string): Promise<MembershipCheck> => teamNow.get(`${orgId}:${uid}`) ?? check(orgId, uid) };
  const h = identityApp({
    app: {
      partnerServiceTokens: { MTHOOL, MALAFAT },
      businessDetails: true,
      ...options.app,
      ...(options.on === false ? {} : { businessSetup: { pageToken: PAGE, verifier, team } }),
    },
  });
  let seq = 0;

  async function account() {
    const uid = `uid-${randomUUID()}`;
    const email = `p${++seq}@studio.example`;
    const { user } = await h.store.users.create({ email, displayName: 'Samer', passwordHash: 'x', locale: 'en', personal: { name: 'Personal', slug: `personal-${uid}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: h.now() });
    return { uid, email, userId: user.id };
  }
  async function person() {
    const p = await account();
    await h.store.barmajiyatIdentities.link({ uid: p.uid, userId: p.userId, proof: 'PASSWORD', at: h.now(), audit: [] });
    return p;
  }
  async function business(ownerUserId: string) {
    const made = await h.store.organizations.createOwned(ownerUserId, { name: 'Atelier', slug: `atelier-${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: h.now() }, 10, { actorId: ownerUserId, requestId: null });
    if (made.kind !== 'created') throw new Error('not created');
    return made.organization.id;
  }
  const connect = (organizationId: string, provider: IntegrationProvider) =>
    h.store.integrations.connect({ organizationId, provider, externalTenantId: `${provider}-${organizationId}`, displayName: provider, connectedByApiKeyId: null, at: h.now() });

  function call(provider: keyof typeof SERVICE, profileId: string, path: string, options: { uid?: string; method?: string; age?: number; email?: string; verb?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const { uid, method = 'other', age = 1, email, verb = 'GET', body, headers = {} } = options;
    return h.app.request(`/partner/v1/${provider}/profiles/${profileId}/setup${path}`, {
      method: verb,
      headers: {
        'x-service-token': SERVICE[provider],
        ...(uid ? { authorization: `Bearer ${uid}|${method}|${age}${email ? `|${email}` : ''}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  return { ...h, teamRows, teamNow, account, person, business, connect, call };
}

const code = async (res: Response) => {
  const { error } = await read(res);
  return [res.status, error.code, error.details?.reason ?? null];
};
const key = () => ({ 'idempotency-key': randomUUID() });
const noor = { firstName: 'Noor', lastName: 'Haddad', startOn: '2026-12-01' };

describe('the door', () => {
  it('is 404 for everyone while BUSINESS_SETUP is off', async () => {
    const h = setup({ on: false });
    const owner = await h.person();
    const id = await h.business(owner.userId);
    expect((await h.call('SETUP', id, '', { uid: owner.uid })).status).toBe(404);
    expect((await h.call('SETUP', id, '/employees', { uid: owner.uid })).status).toBe(404);
  });

  it('wants the caller’s own service token and the person’s token', async () => {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    expect(await code(await h.call('SETUP', id, '', { uid: owner.uid, headers: { 'x-service-token': MTHOOL } }))).toEqual([401, 'SERVICE_UNAUTHORIZED', null]);
    expect(await code(await h.call('SETUP', id, ''))).toEqual([401, 'UNAUTHENTICATED', 'TOKEN_INVALID']);
    expect((await h.call('SETUP', id, '', { uid: owner.uid, age: 600 })).status).toBe(200);
  });

  it('keeps no record, not yours and not connected apart', async () => {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const stranger = await h.person();
    expect(await code(await h.call('SETUP', randomUUID(), '', { uid: owner.uid }))).toEqual([404, 'NOT_FOUND', 'NO_RECORD']);
    expect(await code(await h.call('SETUP', id, '', { uid: stranger.uid }))).toEqual([404, 'NOT_FOUND', 'NOT_A_MEMBER']);
    // The owner's address, on a Barmajiyat account that isn't connected to their MTB3A account.
    const unconnected = await h.account();
    const theirs = await h.business(unconnected.userId);
    expect(await code(await h.call('SETUP', theirs, '', { uid: unconnected.uid, email: unconnected.email }))).toEqual([409, 'CONFLICT', 'ACCOUNT_NOT_CONNECTED']);
    expect(await code(await h.call('SETUP', id, '', { uid: unconnected.uid, email: unconnected.email }))).toEqual([404, 'NOT_FOUND', 'NOT_A_MEMBER']);
  });

  it('answers an app only on a business connected to it', async () => {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    expect(await code(await h.call('MTHOOL', id, '', { uid: owner.uid }))).toEqual([404, 'NOT_FOUND', null]);
    await h.connect(id, 'MTHOOL');
    const through = await read(await h.call('MTHOOL', id, '', { uid: owner.uid }));
    expect(through.business).toMatchObject({ read: true, edit: true, papers: false, ownerId: false });
    expect(through.people).toEqual({ read: true, edit: true, revealIdNumber: false });
    expect(through.money).toMatchObject({ read: true, edit: false, bankDetails: 'last4' });
  });
});

describe('rights per person', () => {
  it('the owner has everything, a team Admin the employees, a team Member nothing', async () => {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const full = await read(await h.call('SETUP', id, '', { uid: owner.uid }));
    expect(full.money).toEqual({ read: true, edit: true, bankDetails: 'full', signatureAndStamp: true });
    expect(full.business.ownerId).toBe(true);
    expect(full.confirm).toMatchObject({ windowSeconds: 600, methods: ['passkey', 'email'] });

    h.teamRows.set(`${id}:admin`, { verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'ADMIN' });
    h.teamRows.set(`${id}:member`, { verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'MEMBER' });
    const admin = await read(await h.call('SETUP', id, '', { uid: 'admin' }));
    expect([admin.business.edit, admin.people.edit, admin.money.read]).toEqual([false, true, false]);
    expect(await code(await h.call('SETUP', id, '', { uid: 'member' }))).toEqual([404, 'NOT_FOUND', 'NOT_A_MEMBER']);
    expect((await h.call('SETUP', id, '/employees', { uid: 'admin', verb: 'POST', body: noor, headers: key() })).status).toBe(201);
  });

  it('a team that doesn’t answer is not a "no"', async () => {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    h.teamRows.set(`${id}:someone`, { verdict: 'UNAVAILABLE', stale: false, source: null });
    expect((await h.call('SETUP', id, '', { uid: 'someone' })).status).toBe(503);
  });
});

describe('employees', () => {
  async function shop() {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const add = (headers = key(), body: Loose = noor) => h.call('SETUP', id, '/employees', { uid: owner.uid, verb: 'POST', body, headers });
    const list = async () => read(await h.call('SETUP', id, '/employees', { uid: owner.uid }));
    const change = (employeeId: string, version: string, body: Loose, headers: Record<string, string> = key()) =>
      h.call('SETUP', id, `/employees/${employeeId}`, { uid: owner.uid, verb: 'PATCH', body, headers: { ...headers, 'if-match': version } });
    return { ...h, owner, id, add, list, change };
  }

  it('adds once per key, and lists without any full number', async () => {
    const s = await shop();
    const headers = key();
    const first = await read(await s.add(headers));
    const again = await s.add(headers);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect((await read(again)).id).toBe(first.id);
    const page = await s.list();
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ ...noor, idNumberLast4: null, status: 'ACTIVE', version: first.version });
    expect(page.mayRevealIdNumber).toBe(true);
    expect((await read(await s.add(headers, { ...noor, firstName: 'Other' }))).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('changes and ends with the version it read, and refuses a stale one with what is there now', async () => {
    const s = await shop();
    const made = await read(await s.add());
    const saved = await read(await s.change(made.id, made.version, { endOn: '2026-12-20' }));
    expect(saved.changed).toEqual(['endOn']);
    const stale = await s.change(made.id, made.version, { firstName: 'Nur' });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details).toEqual({ reason: 'VERSION_MISMATCH', current: { version: saved.version, values: { ...noor, endOn: '2026-12-20', idNumberLast4: null } } });
  });

  it('two writers with one version: one wins', async () => {
    const s = await shop();
    const made = await read(await s.add());
    const both = await Promise.all([s.change(made.id, made.version, { firstName: 'A' }), s.change(made.id, made.version, { firstName: 'B' })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('records who, which app, the section and field names, and no value', async () => {
    const s = await shop();
    const made = await read(await s.add());
    await s.change(made.id, made.version, { lastName: 'Saleh' });
    const rows = (await s.store.audit.listByOrganization(s.id, 50)).filter((e) => e.entityType === 'employee');
    expect(rows.map((r) => r.action).sort()).toEqual(['people.employee.created', 'people.employee.updated']);
    for (const row of rows) expect(row).toMatchObject({ actorType: 'USER', actorId: s.owner.userId, metadata: { via: 'SETUP', section: 'people', uid: s.owner.uid } });
    expect(JSON.stringify(rows)).not.toMatch(/Noor|Haddad|Saleh/);
  });
});

describe('an app’s HR managers (Basel 2026-12-28)', () => {
  it('read and edit employees once the app names them, nothing else, and only while it is connected', async () => {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const connection = await h.connect(id, 'MTHOOL');
    const asHr = () => h.call('SETUP', id, '', { uid: 'hr-uid' });
    expect((await asHr()).status).toBe(404);

    expect((await h.call('MTHOOL', id, '/people-editors/hr-uid', { verb: 'PUT' })).status).toBe(204);
    expect((await h.call('MTHOOL', id, '/people-editors/hr-uid', { verb: 'PUT' })).status).toBe(204);
    expect(await read(await h.call('MTHOOL', id, '/people-editors'))).toEqual({ uids: ['hr-uid'] });
    const rights = await read(await asHr());
    expect(rights.people).toEqual({ read: true, edit: true, revealIdNumber: false });
    expect(rights.business.read).toBe(false);
    expect(rights.money).toMatchObject({ read: false, edit: false, bankDetails: 'none' });
    expect((await h.call('SETUP', id, '/employees', { uid: 'hr-uid', verb: 'POST', body: noor, headers: key() })).status).toBe(201);

    await h.store.integrations.disconnect(connection.id, h.now());
    expect((await asHr()).status).toBe(404);
  });

  it('only an app that writes people names them', async () => {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    await h.connect(id, 'MALAFAT');
    expect(await code(await h.call('MALAFAT', id, '/people-editors/x', { verb: 'PUT' }))).toEqual([403, 'INSUFFICIENT_SCOPE', null]);
    expect((await h.call('SETUP', id, '/people-editors/x', { verb: 'PUT' })).status).toBe(403);
  });
});

describe('business details (MUT-2506)', () => {
  async function owned() {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const get = async (uid = owner.uid) => read(await h.call('SETUP', id, '/business', { uid }));
    const patch = (path: string, body: unknown, version: string, options: { uid?: string; method?: string; age?: number; verb?: string } = {}) =>
      h.call('SETUP', id, `/business${path}`, { uid: owner.uid, verb: 'PATCH', body, headers: { ...key(), 'if-match': version }, ...options });
    return { h, owner, id, get, patch };
  }

  it('changes the name, colour and links, once per version', async () => {
    const { h, id, get, patch } = await owned();
    const before = await get();
    const res = await patch('/name', { name: 'Atelier Noor', names: { ar: 'مشغل نور' }, colour: '#112233', social: { instagram: 'https://instagram.com/noor' } }, before.versions.name);
    expect(res.status).toBe(200);
    expect((await read(res)).changed).toEqual(['colour', 'name', 'names', 'social']);
    const after = await get();
    expect([after.name, after.names.ar, after.colour, after.social.instagram]).toEqual(['Atelier Noor', 'مشغل نور', '#112233', 'https://instagram.com/noor']);
    expect(await code(await patch('/name', { colour: '#000000' }, before.versions.name))).toEqual([409, 'CONFLICT', 'VERSION_MISMATCH']);
    const audit = JSON.stringify(await h.store.audit.listByOrganization(id, 50));
    expect(audit).toContain('setup.business.changed');
    expect(audit).not.toContain('"fields":["colour","name","names","social"],"values"');
  });

  it('asks a passkey or emailed code for the legal name and the tax numbers', async () => {
    const { get, patch } = await owned();
    const { versions } = await get();
    const body = { legalName: 'Atelier Noor Ltd', businessType: 'COMPANY', companyNumber: '516147444' };
    expect(await code(await patch('/legal', body, versions.legal))).toEqual([401, 'UNAUTHENTICATED', 'CONFIRM_REQUIRED']);
    expect(await code(await patch('/legal', body, versions.legal, { method: 'passkey', age: 11 }))).toEqual([401, 'UNAUTHENTICATED', 'CONFIRM_REQUIRED']);
    expect((await patch('/legal', body, versions.legal, { method: 'passkey' })).status).toBe(200);
    expect(await get()).toMatchObject({ legalName: 'Atelier Noor Ltd', companyNumber: '516147444' });
  });

  it('keeps the owner’s ID number to its last 4', async () => {
    const { h, id, get, patch } = await owned();
    const { versions } = await get();
    const res = await patch('/owner-id', { idNumber: '123456782' }, versions.ownerId, { verb: 'PUT', method: 'email' });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ last4: '6782', changed: ['idNumber'] });
    expect(JSON.stringify([await get(), await h.store.audit.listByOrganization(id, 50)])).not.toContain('123456782');
  });

  it('writes the address, and holds a contact until there are invoicing details (MUT-2791)', async () => {
    const { get, patch } = await owned();
    const before = await get();
    expect((await patch('/address', { line1: 'Main 1', city: 'Haifa' }, before.versions.address)).status).toBe(200);
    expect((await get()).address).toMatchObject({ line1: 'Main 1', city: 'Haifa' });
    expect((await patch('/contact', { phone: '04-1234567' }, before.versions.contact)).status).toBe(200);
    expect(await get()).toMatchObject({ phone: '04-1234567' });
  });

  it('refuses an app without the right, and anyone who is not an owner', async () => {
    const { h, id, owner, get } = await owned();
    await h.connect(id, 'MALAFAT');
    const { versions } = await get();
    const through = (path: string, body: unknown, verb: string, version: string) => h.call('MALAFAT', id, `/business${path}`, { uid: owner.uid, method: 'passkey', verb, body, headers: { ...key(), 'if-match': version } });
    // Malafat writes the business's details for its owner, never the owner's own ID number.
    expect((await through('/name', { name: 'Noor Studio' }, 'PATCH', versions.name)).status).toBe(200);
    expect(await code(await through('/owner-id', { idNumber: '123456782' }, 'PUT', 'any'))).toEqual([403, 'INSUFFICIENT_SCOPE', null]);
    h.teamRows.set(`${id}:admin`, { verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'ADMIN' });
    // A team Admin reads the details without the tax numbers and changes none of them.
    const seen = await read(await h.call('SETUP', id, '/business', { uid: 'admin' }));
    expect([seen.rights.edit, seen.companyNumber, seen.ownerId, seen.papers]).toEqual([false, undefined, undefined, undefined]);
    expect((await h.call('SETUP', id, '/business/name', { uid: 'admin', verb: 'PATCH', body: { name: 'Y' }, headers: { ...key(), 'if-match': seen.versions.name } })).status).toBe(403);
  });
});

describe('money (MUT-2506)', () => {
  const account = { bankCode: '12', branch: '600', accountNumber: '123456789', holder: 'Samer' };
  async function owned() {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const get = async () => read(await h.call('SETUP', id, '/money', { uid: owner.uid }));
    const send = (path: string, verb: string, body: unknown, version: string | null, method = 'passkey') =>
      h.call('SETUP', id, `/money${path}`, { uid: owner.uid, method, verb, body, headers: { ...key(), ...(version ? { 'if-match': version } : {}) } });
    return { h, owner, id, get, send };
  }

  it('MUT-2506: saving the bank account, refused or not, writes the account number to no log line and no analytics event', async () => {
    const lines: string[] = [];
    const sink = memoryServerEvents();
    const h = setup({ app: { logger: pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) }), serverEvents: sink } });
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const { versions } = await read(await h.call('SETUP', id, '/money', { uid: owner.uid }));
    const save = (body: unknown, method: string) => h.call('SETUP', id, '/money/bank-account', { uid: owner.uid, method, verb: 'PUT', body, headers: { ...key(), 'if-match': versions.bank } });
    const number = '918273645';
    lines.length = 0;
    expect((await save({ ...account, accountNumber: number }, 'other')).status).toBe(401);
    expect((await save({ ...account, accountNumber: number, branch: 'not-a-branch' }, 'passkey')).status).toBe(422);
    expect((await save({ ...account, accountNumber: number }, 'passkey')).status).toBe(200);
    // Stale version: refused once more, after one was saved.
    expect((await save({ ...account, accountNumber: number }, 'passkey')).status).toBe(409);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain(number);
    expect(JSON.stringify(sink.events)).not.toContain(number);
  });

  it('sets the printed bank account after a confirmation, and changes back to an earlier one', async () => {
    const { h, id, get, send } = await owned();
    const empty = await get();
    expect(empty.bankAccount).toBeNull();
    expect(await code(await send('/bank-account', 'PUT', account, empty.versions.bank, 'other'))).toEqual([401, 'UNAUTHENTICATED', 'CONFIRM_REQUIRED']);
    expect((await send('/bank-account', 'PUT', account, empty.versions.bank)).status).toBe(200);
    const first = await get();
    expect(first.bankAccount).toMatchObject({ accountLast4: '6789', accountNumber: '123456789', branch: '600', holder: 'Samer' });
    expect((await send('/bank-account', 'PUT', { ...account, accountNumber: '987654321' }, first.versions.bank)).status).toBe(200);
    const second = await get();
    expect(second.bankAccount.accountLast4).toBe('4321');
    expect(second.otherBankAccounts).toHaveLength(1);
    expect(second.otherBankAccounts[0]).not.toHaveProperty('accountNumber');
    expect((await send('/bank-account', 'PUT', account, second.versions.bank)).status).toBe(200);
    expect((await get()).bankAccount.accountLast4).toBe('6789');
    const audit = JSON.stringify(await h.store.audit.listByOrganization(id, 100));
    for (const value of ['123456789', '987654321', 'Samer"']) expect(audit).not.toContain(value === 'Samer"' ? '"holder":"Samer"' : value);
  });

  it('says an account that documents don’t print is not printed, and saving here prints it (MAL-1840)', async () => {
    const { h, owner, id, get, send } = await owned();
    await send('/bank-account', 'PUT', account, (await get()).versions.bank);
    expect((await h.store.organizations.getById(id))?.customersPayByTransfer).toBe(true);
    const org = (await h.store.organizations.getById(id))!;
    await h.store.organizations.updateOwned(id, owner.userId, org.version, { customersPayByTransfer: false }, null, h.now(), { actorId: owner.userId, requestId: null, fields: ['customersPayByTransfer'], preset: null });
    const off = await get();
    expect(off.bankAccount).toBeNull();
    expect(off.otherBankAccounts.map((a: { accountLast4: string }) => a.accountLast4)).toEqual(['6789']);
    expect((await send('/bank-account', 'PUT', account, off.versions.bank)).status).toBe(200);
    expect((await get()).bankAccount.accountLast4).toBe('6789');
  });

  it('shows a connected app the last 4 and nothing to change', async () => {
    const { h, id, get, send } = await owned();
    await send('/bank-account', 'PUT', account, (await get()).versions.bank);
    for (const provider of ['MALAFAT', 'MTHOOL'] as const) {
      expect((await h.call(provider, id, '/money')).status).toBe(404);
      await h.connect(id, provider);
      const res = await h.call(provider, id, '/money');
      expect(res.status).toBe(200);
      const body = await read(res);
      expect(body.bankAccount.accountLast4).toBe('6789');
      expect(JSON.stringify(body)).not.toContain('123456789');
      expect(body.signature).toBeUndefined();
      expect(body.rights.edit).toBe(false);
    }
    expect((await h.call('SETUP', id, '/money')).status).toBe(401);
  });

  it('tells each connected app the setup changed, with no values', async () => {
    const { h, id, get, send } = await owned();
    await h.connect(id, 'MALAFAT');
    await send('/bank-account', 'PUT', account, (await get()).versions.bank);
    const feed = await h.store.partnerEvents.feed('MALAFAT', { afterSeq: 0, limit: 50, at: h.now() });
    expect(feed.map((e) => e.type)).toContain('money_setup.changed');
    expect(JSON.stringify(feed)).not.toContain('123456789');
    expect((await h.store.partnerEvents.feed('SONDOK', { afterSeq: 0, limit: 50, at: h.now() }))).toEqual([]);
  });

  it('wants invoicing details before terms', async () => {
    const { get, send } = await owned();
    expect(await code(await send('/terms', 'PATCH', { paymentTermsDays: 30 }, (await get()).versions.terms))).toEqual([409, 'CONFLICT', 'ISSUER_DETAILS_REQUIRED']);
  });

  it('refuses a team Admin', async () => {
    const { h, id } = await owned();
    h.teamRows.set(`${id}:admin`, { verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'ADMIN' });
    expect((await h.call('SETUP', id, '/money', { uid: 'admin' })).status).toBe(403);
  });
});

describe('an employee’s full ID number (MUT-2506)', () => {
  it('is the owners’ alone, confirmed, recorded without the number, 10 in 10 minutes', async () => {
    const h = setup();
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const added = await read(await h.call('SETUP', id, '/employees', { uid: owner.uid, verb: 'POST', body: noor, headers: key() }));
    // The number is kept by MTB3A's own People screens; the setup page only reads it.
    const pepper = 'session-pepper-with-at-least-32-chars!!';
    const sealed = new IdNumberVault(`pepper:${pepper}`, pepper).columns({ type: 'IL_ID', value: '123456782' });
    const stored = (await h.store.directory.get(id, added.id))!;
    await h.store.directory.update({ organizationId: id, employeeId: stored.id, patch: sealed, at: h.now(), audit: [] });
    const reveal = (uid: string, method = 'passkey') => h.call('SETUP', id, `/employees/${added.id}/id-number`, { uid, method });
    expect(await code(await reveal(owner.uid, 'other'))).toEqual([401, 'UNAUTHENTICATED', 'CONFIRM_REQUIRED']);
    h.teamRows.set(`${id}:admin`, { verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'ADMIN' });
    expect((await reveal('admin')).status).toBe(403);
    const res = await reveal(owner.uid);
    expect([res.status, res.headers.get('cache-control'), (await read(res)).idNumber]).toEqual([200, 'no-store', '123456782']);
    for (let i = 0; i < 9; i += 1) expect((await reveal(owner.uid)).status).toBe(200);
    expect((await reveal(owner.uid)).status).toBe(429);
    const audit = await h.store.audit.listByOrganization(id, 100);
    expect(audit.filter((e) => e.action === 'setup.employee.id_revealed')).toHaveLength(10);
    expect(JSON.stringify(audit)).not.toContain('123456782');
  });
});

describe('the logo (MUT-2731)', () => {
  const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const JPEG = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAaADAAQAAAABAAAAAQAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAAQABAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A+mKKKK/Kz/QA/9k=', 'base64'));
  const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

  async function owned(app: Record<string, unknown> = {}, on = true) {
    const h = setup({ app, on });
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const get = async (uid = owner.uid) => read(await h.call('SETUP', id, '/business', { uid }));
    const put = (version: string | null, options: { profileId?: string; uid?: string | null; service?: string | null; bytes?: Uint8Array; provider?: string; idempotency?: string } = {}) => {
      const { profileId = id, uid = owner.uid, service = PAGE, bytes = PNG, provider = 'SETUP', idempotency = randomUUID() } = options;
      return h.app.request(`/partner/v1/${provider}/profiles/${profileId}/setup/images/logo`, {
        method: 'PUT',
        headers: { 'content-type': 'image/png', 'idempotency-key': idempotency, ...(service ? { 'x-service-token': service } : {}), ...(uid ? { authorization: `Bearer ${uid}|other|1` } : {}), ...(version ? { 'if-match': version } : {}) },
        body: bytes as Uint8Array<ArrayBuffer>,
      });
    };
    const logoId = async (profileId = id) => (await h.store.issuing.getSetup(profileId))?.logoId ?? null;
    return { h, owner, id, get, put, logoId };
  }

  it('saves the file, serves it back and prints it, once per key and version', async () => {
    const { h, owner, id, get, put, logoId } = await owned();
    await h.connect(id, 'MALAFAT');
    const before = await get();
    expect(before.logo).toBeNull();
    const idempotency = randomUUID();
    const res = await put(before.versions.logo, { idempotency });
    expect(res.status, await res.clone().text()).toBe(200);
    const saved = await read(res);
    const after = await get();
    expect(saved).toEqual({ version: after.versions.logo, changed: ['logo'] });
    expect(after.versions).toEqual({ ...before.versions, logo: saved.version });
    expect(after.logo).toEqual({ sha256: sha(PNG), contentType: 'image/png' });
    const image = await h.call('SETUP', id, '/images/logo', { uid: owner.uid });
    expect(image.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(PNG);

    // The same press again answers the same and stores nothing more; the key with another file is refused.
    const kept = await logoId();
    const again = await put(before.versions.logo, { idempotency });
    expect([again.status, again.headers.get('idempotent-replayed'), await read(again)]).toEqual([200, 'true', saved]);
    expect(await logoId()).toBe(kept);
    expect((await code(await put(before.versions.logo, { idempotency, bytes: JPEG }))).slice(0, 2)).toEqual([422, 'IDEMPOTENCY_KEY_REUSED']);

    const stale = await put(before.versions.logo, { bytes: JPEG });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details).toEqual({ reason: 'VERSION_MISMATCH', current: { version: saved.version, values: { logo: after.logo } } });
    expect((await put(saved.version, { bytes: JPEG })).status).toBe(200);
    expect((await get()).logo).toEqual({ sha256: sha(JPEG), contentType: 'image/jpeg' });

    const audit = await h.store.audit.listByOrganization(id, 50);
    expect(audit.filter((e) => e.action === 'issuer_logo.saved').map((e) => [e.actorId, (e.metadata as Loose).via])).toEqual([[owner.userId, 'SETUP'], [owner.userId, 'SETUP']]);
    expect(audit.filter((e) => e.action === 'setup.business.changed').map((e) => (e.metadata as Loose).fields)).toEqual([['logo'], ['logo']]);
  });

  it('refuses a missing or wrong token', async () => {
    const { get, put, logoId } = await owned();
    const { versions } = await get();
    expect(await code(await put(versions.logo, { service: null }))).toEqual([401, 'SERVICE_UNAUTHORIZED', null]);
    expect(await code(await put(versions.logo, { service: MTHOOL }))).toEqual([401, 'SERVICE_UNAUTHORIZED', null]);
    expect(await code(await put(versions.logo, { uid: null }))).toEqual([401, 'UNAUTHENTICATED', 'TOKEN_INVALID']);
    expect(await logoId()).toBeNull();
  });

  it('refuses anyone who is not an owner, and an owner of another business', async () => {
    const { h, id, owner, get, put, logoId } = await owned();
    const { versions } = await get();
    // A mirrored team's Admin: the Team Admin of a business the Team service keeps may (MUT-2891, below).
    h.teamRows.set(`${id}:admin`, { verdict: 'ACTIVE', stale: false, source: 'MIRROR', role: 'ADMIN' });
    expect(await code(await put(versions.logo, { uid: 'admin' }))).toEqual([403, 'ROLE_NOT_PERMITTED', null]);
    const stranger = await h.person();
    const theirs = await h.business(stranger.userId);
    expect(await code(await put(versions.logo, { uid: stranger.uid }))).toEqual([404, 'NOT_FOUND', 'NOT_A_MEMBER']);
    expect(await code(await put(versions.logo, { profileId: theirs, uid: owner.uid }))).toEqual([404, 'NOT_FOUND', 'NOT_A_MEMBER']);
    // An app that isn't connected to the business can't reach it either.
    expect((await put(versions.logo, { provider: 'MTHOOL', service: MTHOOL })).status).toBe(404);
    expect([await logoId(), await logoId(theirs)]).toEqual([null, null]);
  });

  it('refuses what is not a PNG or a JPEG, a file over 256 KB and a call without its version', async () => {
    const { get, put, logoId } = await owned();
    const { versions } = await get();
    for (const bytes of [new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), new Uint8Array()]) {
      expect(await code(await put(versions.logo, { bytes }))).toEqual([422, 'VALIDATION_FAILED', 'LOGO_NOT_AN_IMAGE']);
    }
    const large = new Uint8Array(256 * 1024 + 1);
    large.set(PNG);
    expect((await code(await put(versions.logo, { bytes: large }))).slice(0, 2)).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    expect((await code(await put(null))).slice(0, 2)).toEqual([422, 'VALIDATION_FAILED']);
    expect(await logoId()).toBeNull();
  });

  it('is 404 while BUSINESS_SETUP is off, whatever the file', async () => {
    const { put } = await owned({}, false);
    expect((await put('any')).status).toBe(404);
    expect((await put('any', { bytes: new Uint8Array(256 * 1024 + 1) })).status).toBe(404);
  });

  it('keeps the plan’s and the brand import’s rules', async () => {
    const lapsed = await owned({ billingGate: true });
    await lapsed.h.store.billing.setTrialStart(lapsed.owner.userId, new Date(lapsed.h.now().getTime() - 50 * 86_400_000));
    expect((await lapsed.put((await lapsed.get()).versions.logo)).status).toBe(402);

    const { h, id, get, put, logoId } = await owned({ malafatFirmIssuing: true });
    (h.store as unknown as { orgs: Map<string, { memberSyncAt: Date | null }> }).orgs.get(id)!.memberSyncAt = h.now();
    h.store.seedBrandPack({ organizationId: id, version: h.now(), firmName: 'Atelier', address: null, phone: null, email: null, website: null, footerNote: null, footerTooLong: false, documentStyle: null, signatoryName: null, links: {} as never, locales: [], updatedAt: h.now() });
    expect(await code(await put((await get()).versions.logo))).toEqual([409, 'CONFLICT', 'BRAND_IMPORT_PENDING']);
    expect(await logoId()).toBeNull();
  });
});

describe('MTB3A’s own rules on the setup routes (MUT-2506)', () => {
  const account = { bankCode: '12', branch: '600', accountNumber: '123456789', holder: 'Samer' };
  const issuer = { legalName: 'Atelier', vatId: '123456782', vatIdScheme: 'IL_VAT', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, pricesIncludeVat: false, documentStyle: 'classic', ink: 'black', defaultLanguage: 'ar', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: true, defaultDocumentsPreference: null, accent: null, signLine: false, signerName: null };

  async function owned(app: Record<string, unknown> = {}) {
    const h = setup({ app });
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const get = async (path: string) => read(await h.call('SETUP', id, path, { uid: owner.uid }));
    const send = (path: string, verb: string, body: unknown, version: string | null) =>
      h.call('SETUP', id, path, { uid: owner.uid, method: 'passkey', verb, body, headers: { ...key(), ...(version ? { 'if-match': version } : {}) } });
    return { h, owner, id, get, send };
  }

  it('saves the contacts and the terms once the invoicing details exist', async () => {
    const { h, id, get, send } = await owned();
    await h.store.issuing.putIssuer(id, issuer as never, null, h.now());
    expect((await send('/business/contact', 'PATCH', { phone: '04-1234567', email: 'office@atelier.example' }, (await get('/business')).versions.contact)).status).toBe(200);
    expect(await get('/business')).toMatchObject({ phone: '04-1234567', email: 'office@atelier.example' });
    expect((await send('/money/terms', 'PATCH', { paymentTermsDays: 30, footer: 'Thank you' }, (await get('/money')).versions.terms)).status).toBe(200);
    expect(await get('/money')).toMatchObject({ paymentTermsDays: 30, footer: 'Thank you' });
  });

  /** A firm Malafat syncs, with invoicing set up. */
  async function synced(before: (made: Awaited<ReturnType<typeof owned>>) => Promise<void> = async () => {}) {
    const made = await owned({ malafatFirmIssuing: true, invoicingForAll: true });
    await before(made);
    await made.h.store.issuing.putIssuer(made.id, issuer as never, null, made.h.now());
    (made.h.store as unknown as { orgs: Map<string, { memberSyncAt: Date | null }> }).orgs.get(made.id)!.memberSyncAt = made.h.now();
    return made;
  }

  // Basel 2026-12-29 (MUT-2735, ADR-513 d5): Malafat shows these read-only and its Edit opens this page.
  it('lets a firm Malafat syncs change its bank account, payment terms and prices with VAT here', async () => {
    const { h, owner, id, get, send } = await synced();
    const { versions } = await get('/money');
    const unconfirmed = await h.call('SETUP', id, '/money/bank-account', { uid: owner.uid, verb: 'PUT', body: account, headers: { ...key(), 'if-match': versions.bank } });
    expect(await code(unconfirmed)).toEqual([401, 'UNAUTHENTICATED', 'CONFIRM_REQUIRED']);
    expect((await send('/money/bank-account', 'PUT', account, versions.bank)).status).toBe(200);
    const terms = await send('/money/terms', 'PATCH', { paymentTermsDays: 30, pricesIncludeVat: true }, versions.terms);
    expect((await read(terms)).changed).toEqual(['paymentTermsDays', 'pricesIncludeVat']);
    expect(await get('/money')).toMatchObject({ bankAccount: { accountLast4: '6789' }, paymentTermsDays: 30, pricesIncludeVat: true });
  });

  it('MUT-2891: keeps a Malafat firm’s main name, and still changes its names per language', async () => {
    const { get, send } = await synced();
    const { versions, nameManagedInMalafat } = await get('/business');
    // BAR-364: the page is told, so it shows the name read-only.
    expect(nameManagedInMalafat).toBe(true);
    const renamed = await send('/business/name', 'PATCH', { name: 'Atelier Two', names: { ar: 'مشغل نور' } }, versions.name);
    expect(await code(renamed)).toEqual([409, 'CONFLICT', 'MANAGED_IN_MALAFAT']);
    const kept = await get('/business');
    expect([kept.name, kept.names.ar]).toEqual(['Atelier', null]);
    expect((await send('/business/name', 'PATCH', { name: 'Atelier', names: { ar: 'مشغل نور' } }, kept.versions.name)).status).toBe(200);
    expect((await get('/business')).names.ar).toBe('مشغل نور');
  });

  it('MUT-2857: lets every owner of a firm Malafat syncs change its registered details here, and nobody below owner', async () => {
    let second = { uid: '', userId: '' };
    const { h, id, get } = await synced(async (made) => {
      second = await made.h.person();
      const audit = { organizationId: made.id, actorType: 'ADMIN' as const, actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: second.userId, requestId: 'test' };
      expect((await made.h.store.memberships.grantOwner(second.userId, made.id, made.h.now(), 3, audit)).kind).toBe('granted');
    });
    h.teamRows.set(`${id}:admin`, { verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'ADMIN' });
    const version = async () => (await get('/business')).versions.legal;
    const save = async (uid: string, legalName: string, method?: string) =>
      h.call('SETUP', id, '/business/legal', { uid, ...(method ? { method } : {}), verb: 'PATCH', body: { legalName }, headers: { ...key(), 'if-match': await version() } });

    expect(await code(await save(second.uid, 'Atelier Two'))).toEqual([401, 'UNAUTHENTICATED', 'CONFIRM_REQUIRED']);
    expect((await save(second.uid, 'Atelier Two', 'passkey')).status).toBe(200);
    expect((await get('/business')).legalName).toBe('Atelier Two');
    expect((await save('admin', 'Atelier Three', 'passkey')).status).toBe(403);

    // The owner's own ID number stays the main owner's, and through an app the firm's lock stays (MUT-2647).
    const asSecond = (provider: 'SETUP' | 'MALAFAT', path: string, verb: string, body: unknown, ifMatch: string) =>
      h.call(provider, id, path, { uid: second.uid, method: 'passkey', verb, body, headers: { ...key(), 'if-match': ifMatch } });
    expect((await asSecond('SETUP', '/business/owner-id', 'PUT', { idNumber: '123456782' }, 'any')).status).toBe(403);
    await h.connect(id, 'MALAFAT');
    expect(await code(await asSecond('MALAFAT', '/business/legal', 'PATCH', { legalName: 'Atelier Three' }, await version()))).toEqual([409, 'CONFLICT', 'MANAGED_IN_MALAFAT']);

    // Removed from the firm's team on Barmajiyat: no owner here, though MTB3A's own row is still there.
    h.teamRows.set(`${id}:${second.uid}`, { verdict: 'REMOVED', stale: false, source: 'TEAM', role: 'MEMBER' });
    expect(await code(await asSecond('SETUP', '/business/legal', 'PATCH', { legalName: 'Atelier Three' }, 'any'))).toEqual([404, 'NOT_FOUND', 'NOT_A_MEMBER']);
    // Added again as a plain member: the role from before doesn't come back (MUT-2781).
    h.teamRows.set(`${id}:${second.uid}`, { verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'MEMBER', rejoinedAt: new Date(h.now().getTime() + 60_000).toISOString() });
    expect((await asSecond('SETUP', '/business/legal', 'PATCH', { legalName: 'Atelier Three' }, 'any')).status).toBe(404);
    // The team doesn't answer: not a yes.
    h.teamRows.set(`${id}:${second.uid}`, { verdict: 'UNAVAILABLE', stale: false, source: 'TEAM' });
    expect((await asSecond('SETUP', '/business/legal', 'PATCH', { legalName: 'Atelier Three' }, 'any')).status).toBe(503);
    expect((await get('/business')).legalName).toBe('Atelier Two');
  });

  it('keeps that firm’s lock on MTB3A’s own screens', async () => {
    const { h, owner, id } = await synced();
    const signedIn = await h.signIn(h.token(owner.uid));
    expect(signedIn.status, await signedIn.clone().text()).toBe(200);
    const session = { ...SAME_ORIGIN, cookie: signedIn.headers.get('set-cookie')!.split(';')[0]!, 'x-mutaba3a-profile': id };
    const current = await read(await h.app.request('/v1/issuer', { headers: session }));
    const defaults = { documentStyle: 'MODERN', ink: 'BLACK', defaultLanguage: current.defaultLanguage, pricesIncludeVat: current.pricesIncludeVat, paymentTermsDays: current.paymentTermsDays };
    for (const [field, value] of [['paymentTermsDays', 30], ['pricesIncludeVat', true], ['bankDetails', 'Bank Hapoalim 12-600-123456789']] as const) {
      const res = await h.app.request('/v1/issuer/defaults', { ...json({ ...defaults, [field]: value }, { ...session, 'if-match': String(current.version) }), method: 'PUT' });
      expect([res.status, (await read(res)).error.details], field).toEqual([409, { reason: 'MANAGED_IN_MALAFAT', field }]);
    }
  });

  it('still waits for the brand import before a synced firm’s branding', async () => {
    const { h, id, get, send } = await synced();
    h.store.seedBrandPack({ organizationId: id, version: h.now(), firmName: 'Atelier', address: null, phone: null, email: null, website: null, footerNote: null, footerTooLong: false, documentStyle: null, signatoryName: null, links: {} as never, locales: [], updatedAt: h.now() });
    expect(await code(await send('/money/terms', 'PATCH', { footer: 'Thank you' }, (await get('/money')).versions.terms))).toEqual([409, 'CONFLICT', 'BRAND_IMPORT_PENDING']);
    expect(await code(await send('/business/name', 'PATCH', { colour: '#112233' }, (await get('/business')).versions.name))).toEqual([409, 'CONFLICT', 'BRAND_IMPORT_PENDING']);
  });

  it('refuses a change on a lapsed plan with 402, and still reads', async () => {
    const { h, owner, id, get, send } = await owned({ billingGate: true });
    await h.store.billing.setTrialStart(owner.userId, new Date(h.now().getTime() - 50 * 86_400_000));
    const business = await get('/business');
    expect((await send('/business/name', 'PATCH', { name: 'Later' }, business.versions.name)).status).toBe(402);
    expect((await send('/money/bank-account', 'PUT', account, (await get('/money')).versions.bank)).status).toBe(402);
    expect((await send('/employees', 'POST', noor, null)).status).toBe(402);
    expect((await h.call('SETUP', id, '/employees', { uid: owner.uid })).status).toBe(200);
  });

  it('MUT-2420: refuses a change past the day for confirming the billing address, until it is confirmed', async () => {
    const { h, owner, id, get, send } = await owned({ billingGate: true });
    await h.store.billing.setTrialStart(owner.userId, h.now());
    h.store.setBillingDetailsDue(new Date(h.now().getTime() - 5 * 86_400_000));
    const rename = async () => send('/business/name', 'PATCH', { name: 'Later' }, (await get('/business')).versions.name);
    expect(await code(await rename())).toEqual([402, 'SUBSCRIPTION_LAPSED', 'BILLING_DETAILS']);
    const details = { legalName: 'Atelier', addressLine1: 'Main St 1', city: 'Haifa', postalCode: null, country: 'IL', taxNumber: null };
    expect((await h.store.billingDetails.save({ organizationId: id, details, expectedVersion: 0, userId: owner.userId, at: h.now() })).kind).toBe('saved');
    expect((await rename()).status).toBe(200);
  });

  it('invites, limits and removes accountants by MTB3A’s rules', async () => {
    const { h, owner, id, get, send } = await owned({ accountantAccess: true, accountantWrite: true, accountantsPerProfileMax: 1 });
    await h.store.features.grant({ userId: owner.userId, feature: 'accountant_access', at: h.now(), audit: [] } as never);
    const invite = (email: string) => send('/money/accountants', 'POST', { email }, null);
    expect((await invite('books@cpa.example')).status).toBe(201);
    expect(await code(await invite('books@cpa.example'))).toEqual([409, 'CONFLICT', 'ALREADY_INVITED']);
    expect(await code(await invite('other@cpa.example'))).toEqual([409, 'CONFLICT', 'ACCOUNTANT_LIMIT']);
    let money = await get('/money');
    const [grant] = money.accountants;
    expect(grant).toMatchObject({ email: 'books@cpa.example', status: 'pending', canWrite: true });
    expect((await send(`/money/accountants/${grant.id}/access`, 'PUT', { canWrite: false }, money.versions.accountants)).status).toBe(200);
    expect(await code(await send(`/money/accountants/${grant.id}`, 'DELETE', undefined, money.versions.accountants))).toEqual([409, 'CONFLICT', 'VERSION_MISMATCH']);
    money = await get('/money');
    expect((await send(`/money/accountants/${grant.id}`, 'DELETE', undefined, money.versions.accountants)).status).toBe(200);
    expect((await get('/money')).accountants).toEqual([]);
    expect((await h.store.accountantGrants.listByOrganization(id)).length).toBe(0);
  });
});

describe('a change made on MTB3A’s own screens (MUT-2506)', () => {
  it('reaches a connected app’s feed, and nothing is sent while BUSINESS_SETUP is off', async () => {
    const none = { verify: async () => null };
    const team = { check: async () => ({ verdict: 'UNKNOWN' as const, stale: false, source: null, role: null }) };
    for (const on of [true, false]) {
      const h = accountantHarness(on ? { businessSetup: { pageToken: PAGE, verifier: none, team } } : {});
      const owner = await person(h, { displayName: 'Samer Haddad' });
      const profileId = await businessOf(h, owner, 'Haddad Studio');
      await h.store.integrations.connect({ organizationId: profileId, provider: 'MALAFAT', externalTenantId: `mal-${profileId}`, displayName: 'Haddad', connectedByApiKeyId: null, at: h.now() });
      const invited = await h.app.request(`/v1/profiles/${profileId}/accountants`, json({ email: 'books@cpa.example' }, owner.auth));
      expect(invited.status, await invited.clone().text()).toBe(201);
      const types = (await h.store.partnerEvents.feed('MALAFAT', { afterSeq: 0, limit: 50, at: h.now() })).map((e) => e.type);
      expect(types.includes('money_setup.changed')).toBe(on);
    }
  });
});

describe('a Team Admin who is no owner in MTB3A (MUT-2891)', () => {
  const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const row = (role: 'ADMIN' | 'MEMBER', over: Partial<MembershipCheck> = {}): MembershipCheck => ({ verdict: 'ACTIVE', stale: false, source: 'TEAM', role, ...over });

  async function world(app: Record<string, unknown> = {}) {
    const h = setup({ app });
    const owner = await h.person();
    const id = await h.business(owner.userId);
    const admin = await h.account();
    h.teamRows.set(`${id}:${admin.uid}`, row('ADMIN'));
    const get = async (uid = admin.uid) => read(await h.call('SETUP', id, '/business', { uid }));
    const name = async (body: unknown, uid = admin.uid, provider: 'SETUP' | 'MTHOOL' = 'SETUP') =>
      h.call(provider, id, '/business/name', { uid, verb: 'PATCH', body, headers: { ...key(), 'if-match': (await get(owner.uid)).versions.name } });
    const logo = async (uid = admin.uid) => h.app.request(`/partner/v1/SETUP/profiles/${id}/setup/images/logo`, {
      method: 'PUT', body: PNG,
      headers: { 'x-service-token': PAGE, authorization: `Bearer ${uid}|other|1`, 'content-type': 'image/png', ...key(), 'if-match': (await get(owner.uid)).versions.logo },
    });
    return { h, owner, id, admin, get, name, logo };
  }

  it('changes the names per language and the logo', async () => {
    const { get, name, logo } = await world();
    expect((await get()).rights).toMatchObject({ edit: false, editNames: true });
    expect((await name({ names: { he: 'סטודיו', en: 'Studio' } })).status).toBe(200);
    expect((await logo()).status).toBe(200);
    expect(await get()).toMatchObject({ name: 'Atelier', names: { he: 'סטודיו', en: 'Studio' }, logo: { contentType: 'image/png' } });
  });

  it('and nothing else: not the main name, colour, links, legal, address or contact', async () => {
    const { h, id, admin, get, name } = await world();
    for (const body of [{ name: 'Other' }, { colour: '#000000' }, { social: { x: 'https://x.com/a' } }, { names: { he: 'א' }, name: 'Other' }]) {
      expect(await code(await name(body))).toEqual([403, 'ROLE_NOT_PERMITTED', null]);
    }
    for (const path of ['/business/legal', '/business/address', '/business/contact']) {
      const res = await h.call('SETUP', id, path, { uid: admin.uid, method: 'passkey', verb: 'PATCH', body: path === '/business/address' ? { line1: 'A', city: 'B' } : path === '/business/legal' ? { legalName: 'X' } : { phone: '04-1234567' }, headers: { ...key(), 'if-match': 'any' } });
      expect(res.status, path).toBe(403);
    }
    expect(await get()).toMatchObject({ name: 'Atelier', names: { he: null }, colour: null });
  });

  it('is refused at once when removed or demoted, and when the Team service says nothing', async () => {
    const { h, id, admin, name, logo } = await world();
    const now = (answer: MembershipCheck) => h.teamNow.set(`${id}:${admin.uid}`, answer);
    for (const answer of [row('MEMBER'), row('ADMIN', { verdict: 'REMOVED' }), row('ADMIN', { verdict: 'UNKNOWN', role: null })]) {
      now(answer);
      expect((await name({ names: { he: 'א' } })).status).toBe(403);
      expect((await logo()).status).toBe(403);
    }
    now({ verdict: 'UNAVAILABLE', stale: false, source: null });
    expect((await name({ names: { he: 'א' } })).status).toBe(503);
    expect((await logo()).status).toBe(503);
  });

  it('is nobody on another business, through an app, on a mirrored team, or on an answer from the outage grace', async () => {
    const { h, id, admin, name } = await world();
    const other = await h.person();
    const theirs = await h.business(other.userId);
    expect((await h.call('SETUP', theirs, '/business/name', { uid: admin.uid, verb: 'PATCH', body: { names: { he: 'א' } }, headers: { ...key(), 'if-match': 'any' } })).status).toBe(404);
    await h.connect(id, 'MTHOOL');
    expect((await name({ names: { he: 'א' } }, admin.uid, 'MTHOOL')).status).toBeGreaterThanOrEqual(403);
    for (const over of [{ source: 'MIRROR' as const }, { stale: true }]) {
      h.teamRows.set(`${id}:${admin.uid}`, row('ADMIN', over));
      expect((await name({ names: { he: 'א' } })).status).toBe(403);
    }
  });

  it('a Member, a Submitter and a stranger change nothing', async () => {
    const { h, id, name, logo } = await world();
    const member = await h.account();
    h.teamRows.set(`${id}:${member.uid}`, row('MEMBER'));
    const stranger = await h.person();
    const submitter = await h.person();
    await h.store.memberships.grant(submitter.userId, id, h.now());
    await reroleMember(h.store, submitter.userId, id, 'SUBMITTER');
    for (const uid of [member.uid, stranger.uid, submitter.uid]) {
      expect((await name({ names: { he: 'א' } }, uid)).status).toBeGreaterThanOrEqual(403);
      expect((await logo(uid)).status).toBeGreaterThanOrEqual(403);
    }
  });

  it('keeps a Malafat firm’s main name locked, and still changes its names per language', async () => {
    const { h, id, name } = await world({ malafatFirmIssuing: true });
    (h.store as unknown as { orgs: Map<string, { memberSyncAt: Date | null }> }).orgs.get(id)!.memberSyncAt = h.now();
    expect((await name({ name: 'Other' })).status).toBe(403);
    expect((await name({ names: { he: 'א' } })).status).toBe(200);
  });
});
