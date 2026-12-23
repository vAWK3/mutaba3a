import { describe, expect, it } from 'vitest';
import { memoryServerEvents } from '../analytics/server-events.js';
import { openBooks, putMapping } from '../general-ledger/service.js';
import { MemoryJournal } from '../repositories/memory-gl-journal.js';
import type { AppDependencies } from '../app.js';
import type { IntegrationProvider } from '../repositories/ports.js';
import { accountantHarness, ADMIN, businessOf, idem, json, person, read, shared } from './helpers/accountants.js';

/** MUT-1290 (ADR-565): who may post a business event into which books, and what the door answers. Today is 2026-11-06. */
const TOKENS = { SONDOK: 'sondok-service-token-with-at-least-32-chars', MTHOOL: 'mthool-service-token-with-at-least-32-chars', MALAFAT: 'malafat-service-token-with-at-least-32-chars' };
const service = (provider: IntegrationProvider) => ({ 'x-service-token': TOKENS[provider] });
const Z = { type: 'pos.daily_close', schemaVersion: 1, occurredOn: '2026-11-05', currency: 'ILS', reference: { externalId: 'Z-41' }, payload: { issuedThroughMtb3a: false, sales: [{ rate: '1800', netMinor: 10000, vatMinor: 1800 }], tenders: [{ method: 'CASH', amountMinor: 11800 }] } };
const RUN = { type: 'payroll.run_summary', schemaVersion: 1, occurredOn: '2026-11-05', currency: 'ILS', reference: { externalId: 'run-10' }, payload: { period: '2026-10', grossPayMinor: 10000, deductions: [], employerCosts: [], netPayMinor: 10000 } };

async function setup(over: Partial<AppDependencies> = {}) {
  const serverEvents = memoryServerEvents();
  const h = accountantHarness({ partnerApps: true, partnerServiceTokens: TOKENS, issuingDevices: { on: true }, generalLedger: { activateWithoutReplay: true }, accountantWrite: true, serverEvents, ...over });
  h.store.generalLedger.journal = new MemoryJournal(h.store.generalLedger, { rules: {}, reader: { load: async () => null, dependents: async () => [] } });
  const connect = (organizationId: string, provider: IntegrationProvider = 'SONDOK') => h.store.integrations.connect({ organizationId, provider, externalTenantId: `${provider}-${organizationId}`, displayName: 'Shop', connectedByApiKeyId: null, at: h.now() });
  const withBooks = async (organizationId: string) => openBooks(h.store, (await h.store.organizations.getById(organizationId))!, { at: h.now(), status: 'ACTIVE' });
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  await connect(profileId);
  await withBooks(profileId);
  const url = (id = profileId, provider: IntegrationProvider = 'SONDOK') => `/partner/v1/${provider}/profiles/${id}/ledger/events`;
  const send = (headers: Record<string, string>, body: unknown = Z, to = url()) => h.app.request(to, json(body, { ...idem(), ...headers }));
  const entries = async (id = profileId) => (await h.store.generalLedger.listEntries(id, {}, { limit: 50, cursor: null })).items;
  return { h, owner, profileId, connect, withBooks, url, send, entries, serverEvents };
}
const refusal = async (res: Response) => {
  const { error } = await read(res);
  return [res.status, error.code, error.details?.reason ?? null];
};

describe('the service token', () => {
  it('posts, replays by the event id, and reads the status back', async () => {
    const s = await setup();
    const key = { 'idempotency-key': 'z-2026-11-05-main' };
    const res = await s.send({ ...service('SONDOK'), ...key });
    expect(res.status, await res.clone().text()).toBe(201);
    const made = await read(res);
    expect(made).toEqual({ id: expect.any(String), eventId: 'z-2026-11-05-main', status: 'posted', entryNumber: 1, entryDate: '2026-11-05', reason: null, roles: [] });
    const again = await s.send({ ...service('SONDOK'), ...key });
    expect([again.status, again.headers.get('idempotent-replayed'), await read(again)]).toEqual([201, 'true', made]);
    expect(await refusal(await s.send({ ...service('SONDOK'), ...key }, { ...Z, occurredOn: '2026-11-04' }))).toEqual([422, 'IDEMPOTENCY_KEY_REUSED', null]);
    expect(await s.entries()).toHaveLength(1);
    expect(await read(await s.h.app.request(`${s.url()}/z-2026-11-05-main`, { headers: service('SONDOK') }))).toMatchObject({ id: made.id, status: 'posted', type: 'pos.daily_close', version: 1, entryNumber: 1 });
    expect(s.serverEvents.events.filter((e) => e.name === 'gl_partner_event_received')).toEqual([{ name: 'gl_partner_event_received', properties: { provider: 'sondok', type: 'pos_daily_close', status: 'posted' } }]);
  });

  it('reaches only profiles connected to that app, with open books, that are businesses', async () => {
    const s = await setup();
    const other = await person(s.h);
    const stranger = await businessOf(s.h, other);
    await s.withBooks(stranger);
    expect((await s.send(service('SONDOK'), Z, s.url(stranger))).status).toBe(404);
    expect((await s.send(service('MTHOOL'), Z, s.url(s.profileId, 'MTHOOL'))).status).toBe(404);
    const closed = await businessOf(s.h, other, 'No books');
    await s.connect(closed);
    expect((await s.send(service('SONDOK'), Z, s.url(closed))).status).toBe(404);
    expect(await s.entries(stranger)).toEqual([]);
  });

  it('is refused when wrong, missing, or another app’s; one app never reads another’s event', async () => {
    const s = await setup();
    expect((await s.send({ 'x-service-token': 'wrong' })).status).toBe(401);
    expect((await s.send({})).status).toBe(401);
    expect((await s.send(service('MTHOOL'))).status).toBe(401);
    await s.connect(s.profileId, 'MTHOOL');
    await s.send({ ...service('SONDOK'), 'idempotency-key': 'z-close-0001' });
    expect((await s.h.app.request(`${s.url(s.profileId, 'MTHOOL')}/z-close-0001`, { headers: service('MTHOOL') })).status).toBe(404);
    // The same id from another app is another event.
    expect((await s.send({ ...service('MTHOOL'), 'idempotency-key': 'z-close-0001' }, Z, s.url(s.profileId, 'MTHOOL'))).status).toBe(201);
  });
});

describe('an API key', () => {
  async function withKey(scopes: string[], provider: IntegrationProvider = 'SONDOK') {
    const s = await setup();
    const id = (await read(await s.h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
    const organization = (await s.h.store.organizations.getById(id))!;
    await s.connect(id, provider);
    await s.withBooks(id);
    const res = await s.h.app.request(`/admin/v1/organizations/${id}/api-keys`, json({ name: 'k', provider, scopes }, ADMIN));
    expect(res.status, await res.clone().text()).toBe(201);
    const made = await read(res);
    return { ...s, firm: organization.id, auth: { authorization: `Bearer ${made.secret ?? made.key ?? made.apiKey?.secret}` } };
  }

  it('posts to its own profile in its own app’s path, with ledger:post', async () => {
    const s = await withKey(['ledger:post']);
    const res = await s.send(s.auth, Z, s.url(s.firm));
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await s.send(s.auth, Z, s.url())).status).toBe(404);
    await s.connect(s.firm, 'MTHOOL');
    expect((await s.send(s.auth, Z, s.url(s.firm, 'MTHOOL'))).status).toBe(404);
  });

  it('without the scope is refused, and still reaches no accountant’s route', async () => {
    const s = await withKey(['ledger:read']);
    expect(await refusal(await s.send(s.auth, Z, s.url(s.firm)))).toEqual([403, 'INSUFFICIENT_SCOPE', null]);
    expect(await s.entries(s.firm)).toEqual([]);
    expect(await refusal(await s.h.app.request('/v1/ledger/accounts', { headers: s.auth }))).toEqual([403, 'LEDGER_ACCOUNTANT_ONLY', null]);
  });
});

describe('a paired device', () => {
  async function paired(scopes?: string[]) {
    const s = await setup();
    const started = await read(await s.h.app.request(`/v1/profiles/${s.profileId}/devices`, json({ app: 'SONDOK', name: 'Counter', ...(scopes ? { scopes } : {}) }, s.owner.auth)));
    const { token, device } = await read(await s.h.app.request('/v1/issuing-device/pair', json({ code: started.code, platform: 'android', appVersion: '1.0.0' })));
    return { ...s, device, auth: { authorization: `Bearer ${token}` } };
  }

  it('posts only when it was paired for it, only to its profile, and never after it is ended', async () => {
    const plain = await paired();
    expect(await refusal(await plain.send(plain.auth))).toEqual([403, 'INSUFFICIENT_SCOPE', null]);

    const s = await paired(['issuing:device', 'ledger:post']);
    expect((await s.send(s.auth)).status).toBe(201);
    const second = await businessOf(s.h, s.owner, 'Second shop');
    await s.connect(second);
    await s.withBooks(second);
    expect((await s.send(s.auth, Z, s.url(second))).status).toBe(404);
    expect((await s.h.app.request(`/partner/v1/SONDOK/profiles/${s.profileId}/business-identity`, { headers: s.auth })).status).not.toBe(200);
    await s.h.app.request(`/v1/profiles/${s.profileId}/devices/${s.device.id}`, { method: 'DELETE', headers: s.owner.auth });
    expect(await refusal(await s.send(s.auth))).toEqual([401, 'DEVICE_REVOKED', 'REVOKED_BY_OWNER']);
    expect(await s.entries()).toHaveLength(1);
  });
});

describe('a person', () => {
  it('posts nothing with a session: the books take the app’s own credential', async () => {
    const s = await setup();
    const res = await s.send(s.owner.auth);
    expect(res.status).toBe(403);
    expect(await s.entries()).toEqual([]);
  });
});

describe('what is sent', () => {
  it('names the reserved types, a payload that does not fit, a payroll label and a closed month', async () => {
    const s = await setup();
    const token = service('SONDOK');
    expect(await refusal(await s.send(token, { ...Z, type: 'stock.movement', payload: {} }))).toEqual([422, 'EVENT_TYPE_NOT_ENABLED', null]);
    expect((await s.send(token, { ...Z, payload: { ...Z.payload, accountId: 'x' } })).status).toBe(422);
    expect((await s.send(token, { ...RUN, payload: { ...RUN.payload, employees: [{ name: 'Rana' }] } })).status).toBe(422);
    expect(await refusal(await s.send(token, { ...RUN, reference: { externalId: 'run-10', label: 'Rana Haddad' } }))).toEqual([422, 'VALIDATION_FAILED', 'LABEL_NOT_TAKEN']);
    expect(await refusal(await s.send(token, { ...Z, payload: { ...Z.payload, overShortMinor: 5 } }))).toEqual([422, 'VALIDATION_FAILED', 'TENDERS_DIFFER']);
    expect((await s.h.app.request(s.url(), json(Z, token))).status).toBe(422);
    await s.h.store.organizations.closeMonth(s.profileId, '2026-10', null, s.h.now(), { actorId: s.owner.userId, requestId: null });
    expect(await refusal(await s.send(token, { ...Z, occurredOn: '2026-10-31' }))).toEqual([409, 'PERIOD_CLOSED', null]);
    expect(await s.entries()).toEqual([]);
  });

  it('a held run is listed for the accountant with the keys to map, posts once mapped, and the app hears of both', async () => {
    const s = await setup();
    const held = await s.send(service('SONDOK'), RUN);
    expect(held.status).toBe(202);
    const event = await read(held);
    expect(event).toMatchObject({ status: 'held', reason: 'UNMAPPED_ROLE', roles: ['SONDOK:payroll.run_summary:net_pay_due'] });

    const accountant = await shared(s.h, s.owner, s.profileId);
    const base = `/v1/clients/${s.profileId}/ledger`;
    const { items } = await read(await s.h.app.request(`${base}/held-events`, { headers: accountant.auth }));
    expect(items).toMatchObject([{ id: event.id, provider: 'SONDOK', type: 'payroll.run_summary', roles: event.roles }]);
    expect((await s.h.app.request(`${base}/held-events`, { headers: s.owner.auth })).status).toBe(403);

    const grants = await read(await s.h.app.request(`/v1/profiles/${s.profileId}/accountants`, { headers: s.owner.auth }));
    await s.h.app.request(`/v1/profiles/${s.profileId}/accountants/${(grants.items ?? grants)[0].id}/write`, json({ canWrite: true }, s.owner.auth, 'PUT'));
    const suspense = (await s.h.store.generalLedger.read(s.profileId)).accounts.find((a) => a.systemRole === 'SUSPENSE')!;
    const mapped = await s.h.app.request(`${base}/mappings/PARTNER_EVENT/${encodeURIComponent(event.roles[0])}`, json({ accountId: suspense.id }, accountant.auth, 'PUT'));
    expect(mapped.status, await mapped.clone().text()).toBe(200);
    expect((await read(await s.h.app.request(`${base}/held-events`, { headers: accountant.auth }))).items).toEqual([]);
    expect(await s.entries()).toHaveLength(1);
    expect((await s.h.store.partnerEvents.feed('SONDOK', { afterSeq: 0, limit: 50, at: s.h.now() })).map((e) => [e.type, e.entityId, e.version])).toEqual([['ledger_event.held', event.id, 1], ['ledger_event.posted', event.id, 2]]);
  });
});

describe('reading the books (MUT-2406)', () => {
  async function traded() {
    const s = await setup();
    const base = `/partner/v1/SONDOK/profiles/${s.profileId}/ledger`;
    const get = (path: string, headers: Record<string, string> = service('SONDOK')) => s.h.app.request(`${base}${path}`, { headers });
    for (const [day, minor] of [['2026-09-30', 118], ['2026-10-01', 236], ['2026-10-02', 354], ['2026-11-05', 472]] as const) {
      const net = Math.round(minor / 1.18);
      const sent = await s.send(service('SONDOK'), { ...Z, occurredOn: day, payload: { issuedThroughMtb3a: false, sales: [{ rate: '1800', netMinor: net, vatMinor: minor - net }], tenders: [{ method: 'CASH', amountMinor: minor }] } });
      expect(sent.status).toBe(201);
    }
    const chart = await read(await get('/accounts'));
    const cash = chart.accounts.find((a: { systemRole: string }) => a.systemRole === 'CASH').id as string;
    return { ...s, base, get, chart, cash };
  }

  it('gives the chart, this app’s own mappings, and balances equal to the accountant’s trial balance', async () => {
    const s = await traded();
    const suspense = s.chart.accounts.find((a: { systemRole: string }) => a.systemRole === 'SUSPENSE').id as string;
    for (const key of ['SONDOK:pos.daily_close:tips', 'MTHOOL:payroll.run_summary:net_pay_due']) await putMapping(s.h.store, s.profileId, { kind: 'PARTNER_EVENT', key, accountId: suspense, expectedVersion: null });
    expect((await read(await s.get('/accounts'))).mappings).toEqual([{ key: 'SONDOK:pos.daily_close:tips', accountId: suspense }]);

    const accountant = await shared(s.h, s.owner, s.profileId);
    for (const query of ['period=2026-10', 'period=2026-10&basis=cash', 'from=2026-10-02&to=2026-11-30']) {
      const own = await s.get(`/balances?${query}`);
      expect(own.status, await own.clone().text()).toBe(200);
      expect(await read(own)).toEqual(await read(await s.h.app.request(`/v1/clients/${s.profileId}/ledger/reports/trial-balance?${query}`, { headers: accountant.auth })));
    }
    expect((await read(await s.get('/balances?period=2026-10'))).rows.find((r: { accountId: string }) => r.accountId === s.cash)).toMatchObject({ opening: '1.18', debit: '5.90', credit: '0.00', closing: '7.08' });
    expect((await s.get('/balances?period=2026-13')).status).toBe(422);
  });

  it('pages an account card without repeating or dropping a line, and gives no memo', async () => {
    const s = await traded();
    const whole = await read(await s.get(`/account-card?accountId=${s.cash}&period=2026`));
    expect(whole.items.map((i: { balance: string }) => i.balance)).toEqual(['1.18', '3.54', '7.08', '11.80']);
    expect(whole.items[0]).not.toHaveProperty('memo');
    const paged = [];
    for (let cursor = ''; ; ) {
      const page = await read(await s.get(`/account-card?accountId=${s.cash}&period=2026&limit=3${cursor ? `&cursor=${cursor}` : ''}`));
      paged.push(...page.items);
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(paged).toEqual(whole.items);
    expect((await s.get('/account-card?accountId=00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('shows an event with its entry, and the reversal once it is corrected', async () => {
    const s = await setup();
    await s.send({ ...service('SONDOK'), 'idempotency-key': 'z-close-0001' });
    await s.send({ ...service('SONDOK'), 'idempotency-key': 'z-close-0002' }, { ...Z, supersedes: 'z-close-0001' });
    const first = await read(await s.h.app.request(`${s.url()}/z-close-0001`, { headers: service('SONDOK') }));
    expect(first).toMatchObject({ status: 'reversed', version: 2, entries: [{ number: 1, kind: 'PARTNER' }, { number: 2, kind: 'REVERSAL' }] });
    expect(first.entries[0].lines.map((l: { debit: string; credit: string }) => [l.debit, l.credit])).toEqual([['118.00', null], [null, '100.00'], [null, '18.00']]);
  });

  it('is refused without ledger:read, on another profile, and to a device or a person; and writes nothing', async () => {
    const s = await traded();
    const before = await s.entries();
    const other = await businessOf(s.h, await person(s.h));
    await s.withBooks(other);
    const paths = ['/accounts', '/balances', `/account-card?accountId=${s.cash}`];
    const started = await read(await s.h.app.request(`/v1/profiles/${s.profileId}/devices`, json({ app: 'SONDOK', name: 'Counter', scopes: ['issuing:device', 'ledger:post'] }, s.owner.auth)));
    const { token } = await read(await s.h.app.request('/v1/issuing-device/pair', json({ code: started.code, platform: 'android', appVersion: '1.0.0' })));
    const device = { authorization: `Bearer ${token}` };
    for (const path of paths) {
      expect((await s.get(path, {})).status).toBe(401);
      expect(await refusal(await s.get(path, device))).toEqual([403, 'INSUFFICIENT_SCOPE', null]);
      expect((await s.get(path, s.owner.auth)).status).toBe(403);
      expect((await s.h.app.request(`/partner/v1/SONDOK/profiles/${other}/ledger${path}`, { headers: service('SONDOK') })).status).toBe(404);
      expect((await s.h.app.request(`/partner/v1/MTHOOL/profiles/${s.profileId}/ledger${path}`, { headers: service('MTHOOL') })).status).toBe(404);
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect((await s.h.app.request(`${s.base}${path}`, json({}, service('SONDOK'), method))).status).toBe(404);
    }
    // A device reads what became of its event, never its lines.
    await s.send({ ...device, 'idempotency-key': 'z-close-0009' });
    expect(await read(await s.h.app.request(`${s.url()}/z-close-0009`, { headers: device }))).not.toHaveProperty('entries');
    expect(await s.entries()).toHaveLength(before.length + 1);
  });

  it('is 404 until the books are open with their history in', async () => {
    const s = await setup();
    const replaying = await businessOf(s.h, s.owner, 'Replaying');
    await s.connect(replaying);
    await openBooks(s.h.store, (await s.h.store.organizations.getById(replaying))!, { at: s.h.now(), status: 'REPLAYING' });
    expect((await s.h.app.request(`/partner/v1/SONDOK/profiles/${replaying}/ledger/balances`, { headers: service('SONDOK') })).status).toBe(404);
    expect((await s.send(service('SONDOK'), Z, s.url(replaying))).status).toBe(404);
  });
});

describe('an API key that reads (MUT-2406)', () => {
  it('needs ledger:read; ledger:post alone opens no figures', async () => {
    const s = await setup();
    const id = (await read(await s.h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
    await s.connect(id, 'MALAFAT');
    await s.withBooks(id);
    const statusWith = async (scopes: string[]) => {
      const made = await read(await s.h.app.request(`/admin/v1/organizations/${id}/api-keys`, json({ name: 'k', provider: 'MALAFAT', scopes }, ADMIN)));
      return (await s.h.app.request(`/partner/v1/MALAFAT/profiles/${id}/ledger/balances`, { headers: { authorization: `Bearer ${made.secret ?? made.key ?? made.apiKey?.secret}` } })).status;
    };
    expect([await statusWith(['ledger:read']), await statusWith(['ledger:post'])]).toEqual([200, 403]);
  });
});

describe('GENERAL_LEDGER off', () => {
  it('is 404 before any credential is read', async () => {
    const s = await setup({ generalLedger: undefined });
    expect((await s.send({})).status).toBe(404);
    expect((await s.send(service('SONDOK'))).status).toBe(404);
    expect((await s.h.app.request(`${s.url()}/z-close-0001`)).status).toBe(404);
  });
});
