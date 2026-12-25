import { describe, expect, it } from 'vitest';
import type { PartnerScope } from '../auth/scopes.js';
import { DEVICE_STORE_METHODS, STORE_ACCESS } from '../auth/store-guard.js';
import { DEVICE_POLICY, isPartnerDeviceToken } from '../platform/devices/token.js';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import type { AppDependencies } from '../app.js';

/** MUT-1176 (ADR-514 d3, ADR-518): a partner app's paired device: pairing, what it reaches, and when it stops. */

const DAY = 86_400_000;
const ORIGIN = 'https://pos.sondok.example';
const ON = { partnerApps: true, issuingDevices: { on: true, origins: [ORIGIN] }, invoicingForAll: true } satisfies Partial<AppDependencies>;
const make = (over: Partial<AppDependencies> = {}) => issuingHarness({ ...ON, ...over });
const later = (h: AccountantHarness, ms: number) => h.setNow(new Date(h.now().getTime() + ms));

async function connect(h: AccountantHarness, profileId: string, tenant = `sondok-${profileId}`, provider: 'SONDOK' | 'MTHOOL' = 'SONDOK') {
  return h.store.integrations.connect({ organizationId: profileId, provider, externalTenantId: tenant, displayName: 'Shop', connectedByApiKeyId: null, at: h.now() });
}
async function shop(h: AccountantHarness) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Dry cleaner');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Shop Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Rana' }, { ...on, ...idem() })));
  await connect(h, profileId);
  return { owner, profileId, on, customerId: customer.id as string };
}
type Shop = Awaited<ReturnType<typeof shop>>;

const start = (h: AccountantHarness, who: Person, profileId: string, body: Record<string, unknown> = {}) => h.app.request(`/v1/profiles/${profileId}/devices`, json({ app: 'SONDOK', name: 'Counter', ...body }, who.auth));
const pair = (h: AccountantHarness, code: string) => h.app.request('/v1/issuing-device/pair', json({ code, platform: 'android', appVersion: '1.0.0' }));
async function device(h: AccountantHarness, w: Shop, body: Record<string, unknown> = {}) {
  const started = await start(h, w.owner, w.profileId, body);
  expect(started.status, await started.clone().text()).toBe(201);
  const { code } = await read(started);
  const paired = await pair(h, code);
  expect(paired.status, await paired.clone().text()).toBe(201);
  const answer = await read(paired);
  return { id: answer.device.id as string, code: code as string, token: answer.token as string, auth: { authorization: `Bearer ${answer.token}` }, answer };
}
const sale = (h: AccountantHarness, over: Record<string, unknown> = {}) => ({ docType: 'RECEIPT', documentDate: h.now().toISOString().slice(0, 10), currency: 'ILS', language: 'he', payment: { method: 'CASH', receivedOn: h.now().toISOString().slice(0, 10) }, lines: [{ description: 'ניקוי יבש', kind: 'SERVICE', quantity: '1', unitPrice: '100.00', pricesIncludeVat: true }], ...over });
const issue = (h: AccountantHarness, auth: Record<string, string>, body: unknown, key = idem()) => h.app.request('/v1/issuing-device/issued-documents', json(body, { ...auth, ...key }));
const codeOf = async (res: Response) => (await read(res)).error as { code: string; details?: { reason?: string } };
const refused = async (h: AccountantHarness, d: { auth: Record<string, string> }, reason: string, code = 'DEVICE_REVOKED') => {
  const res = await h.app.request('/v1/issuing-device/me', { headers: d.auth });
  expect(res.status).toBe(401);
  expect(await codeOf(res)).toMatchObject({ code, details: { reason } });
};

describe('pair, issue, revoke (AC 1, AC 2)', () => {
  it('pairs with a code, issues a receipt that names the device, and is refused at once after the owner ends it', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    expect(isPartnerDeviceToken(d.token)).toBe(true);
    expect(await read(await h.app.request('/v1/issuing-device/me', { headers: d.auth }))).toEqual({
      device: { id: d.id, number: 1, name: 'Counter', app: 'SONDOK', scopes: ['issuing:device', 'entitlements:read'] },
      profile: { id: w.profileId, name: 'Dry cleaner' },
      dealerType: 'COMPANY',
      invoicingReady: true,
    });

    const res = await issue(h, d.auth, sale(h));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc).toMatchObject({ docType: 'RECEIPT', number: 1, gross: '100.00', device: { id: d.id, number: 1, name: 'Counter' } });
    expect(await h.store.issuing.getById(w.profileId, doc.id)).toMatchObject({ createdByUserId: w.owner.userId });
    const issued = (await h.store.audit.listByOrganization(w.profileId, 50)).filter((e) => e.action === 'issued_document.issued');
    expect(issued).toEqual([expect.objectContaining({ actorType: 'DEVICE', actorId: d.id, entityId: doc.id })]);
    // The owner reads the same document, device named.
    expect((await read(await h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }))).device).toEqual({ id: d.id, number: 1, name: 'Counter' });

    const gone = await h.app.request(`/v1/profiles/${w.profileId}/devices/${d.id}`, { method: 'DELETE', headers: w.owner.auth });
    expect(gone.status).toBe(200);
    expect((await read(gone)).status).toBe('REVOKED');
    await refused(h, d, 'REVOKED_BY_OWNER');
    expect((await issue(h, d.auth, sale(h))).status).toBe(401);
    // Ending it again changes nothing and audits nothing.
    expect((await h.app.request(`/v1/profiles/${w.profileId}/devices/${d.id}`, { method: 'DELETE', headers: w.owner.auth })).status).toBe(200);
    expect((await h.store.audit.listByOrganization(w.profileId, 50)).filter((e) => e.action === 'partner_device.revoked')).toHaveLength(1);
  });

  it('issues an invoice-receipt to a customer, numbered in the same run as the owner’s', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    const body = sale(h, { docType: 'TAX_INVOICE_RECEIPT', customerId: w.customerId });
    expect((await read(await issue(h, d.auth, body))).number).toBe(1);
    const own = await read(await h.app.request('/v1/issued-documents', json(body, { ...w.on, ...idem() })));
    expect(own).toMatchObject({ number: 2, device: null });
  });

  it('sells to a walk-in buyer: no client, and the Owed goes to the hidden one (MUT-1177)', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    const res = await issue(h, d.auth, sale(h, { docType: 'TAX_INVOICE_RECEIPT', walkIn: { name: 'Sami' } }));
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ customerId: null, customer: { walkIn: true, name: 'Sami' } });
    expect((await read(await h.app.request('/v1/receivables', { headers: w.on }))).items).toEqual([expect.objectContaining({ walkIn: true })]);
  });

  it('closes the day and reads the X; a second close is refused, and an ended device closes nothing (MUT-1274)', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    expect((await issue(h, d.auth, sale(h))).status).toBe(201);
    const x = await read(await h.app.request('/v1/issuing-device/day-closes/current', { headers: d.auth }));
    expect(x).toMatchObject({ number: null, ranges: { RECEIPT: { from: 1, to: 1, count: 1 } } });
    const close = () => h.app.request('/v1/issuing-device/day-closes', json({ countedCash: '100.00' }, { ...d.auth, ...idem() }));
    const res = await close();
    expect(res.status, await res.clone().text()).toBe(201);
    const z = await read(res);
    expect(z).toMatchObject({ number: 1, closedByDeviceId: d.id, cash: { expected: '100.00', difference: '0.00' } });
    expect((await read(await h.app.request(`/v1/issuing-device/day-closes/${z.id}`, { headers: d.auth }))).number).toBe(1);
    expect((await codeOf(await close())).code).toBe('DAY_ALREADY_CLOSED');
    expect((await h.store.audit.listByOrganization(w.profileId, 50)).find((e) => e.action === 'issued_day_close.closed')).toMatchObject({ actorType: 'DEVICE', actorId: d.id });
    await h.app.request(`/v1/profiles/${w.profileId}/devices/${d.id}`, { method: 'DELETE', headers: w.owner.auth });
    expect((await close()).status).toBe(401);
  });

  it('takes only a sale: another type, an entry, or a number typed by hand is refused, not ignored', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    for (const over of [{ docType: 'TAX_INVOICE', customerId: w.customerId }, { docType: 'CREDIT_NOTE' }, { fromEntry: { kind: 'received', id: w.customerId } }, { manualAllocation: { number: '123456789', forNumber: 1 } }, { appliesToDocumentId: w.customerId }]) {
      expect((await issue(h, d.auth, sale(h, over))).status, JSON.stringify(over)).toBe(422);
    }
    expect((await h.app.request('/v1/issuing-device/issued-documents', json(sale(h), d.auth))).status).toBe(422);
    expect((await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items).toEqual([]);
  });

  it('puts the device in the uniform file’s “user” field, and leaves a person’s document as it was', async () => {
    const { writeDocument } = await import('../jurisdictions/il/uniform-file/export.js');
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    const byDevice = (await h.store.issuing.getById(w.profileId, (await read(await issue(h, d.auth, sale(h)))).id))!;
    const field = (doc: typeof byDevice) => {
      let value: unknown;
      writeDocument({ add: (code: string, values: Record<number, unknown>) => void (code === 'C100' && (value = values[1233])) } as never, doc, { issuer: { vatId: '123456782' }, originals: new Map() }, new Map());
      return value;
    };
    expect(field(byDevice)).toBe('POS-1');
    expect(field({ ...byDevice, device: null })).toBe('');
  });
});

describe('the pairing code', () => {
  it('works once, for 10 minutes, as typed; every failure is the same answer', async () => {
    const h = make();
    const w = await shop(h);
    const { code } = await read(await start(h, w.owner, w.profileId));
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect((await pair(h, code.toLowerCase().replace('-', ' '))).status).toBe(201);
    const ended = await read(await start(h, w.owner, w.profileId, { name: 'Two' }));
    await h.app.request(`/v1/profiles/${w.profileId}/devices/${ended.device.id}`, { method: 'DELETE', headers: w.owner.auth });
    const late = await read(await start(h, w.owner, w.profileId, { name: 'Three' }));
    later(h, DEVICE_POLICY.codeMinutes * 60_000);
    const answers = await Promise.all([code, ended.code, late.code, 'ZZZZ-ZZZZ', 'nonsense!'].map(async (c) => { const res = await pair(h, c); return { status: res.status, code: (await codeOf(res)).code }; }));
    expect(new Set(answers.map((a) => JSON.stringify(a)))).toEqual(new Set([JSON.stringify({ status: 401, code: 'PAIRING_CODE_INVALID' })]));
    const list = (await read(await h.app.request(`/v1/profiles/${w.profileId}/devices`, { headers: w.owner.auth }))).items;
    expect(list.map((x: { number: number; status: string; lastUsedAt: string | null }) => [x.number, x.status, x.lastUsedAt])).toEqual([[3, 'EXPIRED', null], [2, 'REVOKED', null], [1, 'ACTIVE', null]]);
  });

  it('never stores the code or the token as they are, or answers them again', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    const row = JSON.stringify(await h.store.partnerDevices.getById(w.profileId, d.id));
    const listed = await (await h.app.request(`/v1/profiles/${w.profileId}/devices`, { headers: w.owner.auth })).text();
    for (const text of [row, listed, JSON.stringify(await h.store.audit.listByOrganization(w.profileId, 50))]) {
      expect(text).not.toContain(d.token);
      expect(text).not.toContain(d.token.split('_').slice(3).join('_')); // the secret itself may hold a '_'
      expect(text).not.toContain(d.code.replace('-', ''));
    }
    expect(listed).not.toMatch(/tokenHash|codeDigest|prefix/);
  });

  it('is limited per address', async () => {
    const h = make();
    let last = 0;
    for (let i = 0; i < 60 && last !== 429; i++) last = (await pair(h, 'ZZZZ-ZZZZ')).status;
    expect(last).toBe(429);
  });
});

describe('who pairs', () => {
  it('only the profile’s owner: a stranger, an accountant and no one at all are refused', async () => {
    const h = make({ accountantAccess: true });
    const w = await shop(h);
    const stranger = await person(h);
    expect((await start(h, stranger, w.profileId)).status).toBe(404);
    const accountant = await shared(h, w.owner, w.profileId);
    expect((await start(h, accountant, w.profileId)).status).toBe(404);
    expect((await h.app.request(`/v1/profiles/${w.profileId}/devices`, json({ app: 'SONDOK', name: 'x' }))).status).toBe(401);
    expect((await h.app.request(`/v1/profiles/${w.profileId}/devices`, { headers: stranger.auth })).status).toBe(404);
    expect(await h.store.partnerDevices.list(w.profileId)).toEqual([]);
  });

  it('only for a connected app that has devices, with scopes of its device set', async () => {
    const h = make();
    const w = await shop(h);
    await connect(h, w.profileId, 'mt', 'MTHOOL');
    expect(await codeOf(await start(h, w.owner, w.profileId, { app: 'MTHOOL' }))).toMatchObject({ code: 'CAPABILITY_NOT_ALLOWED' });
    expect(await codeOf(await start(h, w.owner, w.profileId, { app: 'MALAFAT' }))).toMatchObject({ code: 'CAPABILITY_NOT_ALLOWED' });
    for (const scope of ['payments:write', 'entitlements:grant', 'ledger:read', 'issuing:write']) expect(await codeOf(await start(h, w.owner, w.profileId, { scopes: ['issuing:device', scope] }))).toMatchObject({ code: 'SCOPE_NOT_ALLOWED_FOR_APP' });
    const other = await businessOf(h, w.owner, 'Unconnected');
    expect(await codeOf(await start(h, w.owner, other))).toMatchObject({ code: 'CONFLICT', details: { reason: 'NOT_CONNECTED' } });
    expect((await start(h, w.owner, w.profileId, { scopes: ['ledger:post'] })).status).toBe(201);
  });

  it('ends only its own profile’s devices', async () => {
    const h = make();
    const [a, b] = [await shop(h), await shop(h)];
    const d = await device(h, a);
    expect((await h.app.request(`/v1/profiles/${b.profileId}/devices/${d.id}`, { method: 'DELETE', headers: b.owner.auth })).status).toBe(404);
    expect((await h.app.request('/v1/issuing-device/me', { headers: d.auth })).status).toBe(200);
  });
});

describe('what a device reaches (AC 3)', () => {
  it('is refused on every route that does not name it', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    const doc = (await (await h.app.request('/openapi.json')).json()) as { paths: Record<string, Record<string, { security?: Array<Record<string, unknown>> }>> };
    const opened: string[] = [];
    let walked = 0;
    for (const [path, item] of Object.entries(doc.paths)) {
      if (!path.startsWith('/v1/')) continue;
      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        const security = item[method]?.security;
        if (!item[method] || security?.length === 0) continue;
        if (security?.some((s) => 'issuingDevice' in s)) {
          opened.push(`${method.toUpperCase()} ${path}`);
          if (path !== '/v1/entitlements') expect(security).toEqual([{ issuingDevice: [] }]);
          continue;
        }
        walked += 1;
        const res = await h.app.request(path.replace(/\{[^}]+\}/g, w.profileId), { method: method.toUpperCase(), headers: { ...d.auth, 'x-mutaba3a-profile': w.profileId } });
        // A switched-off feature is 404 before anyone is authenticated; everything else refuses the device.
        expect([403, 404], `${method} ${path}`).toContain(res.status);
        if (res.status === 403) expect(['PRINCIPAL_NOT_ACCEPTED', 'LEDGER_ACCOUNTANT_ONLY'], `${method} ${path}`).toContain((await codeOf(res)).code);
      }
    }
    expect(opened.sort()).toEqual([
      'GET /v1/entitlements', 'GET /v1/issuing-device/day-closes/current', 'GET /v1/issuing-device/day-closes/{id}', 'GET /v1/issuing-device/issued-documents/{documentId}',
      'GET /v1/issuing-device/me', 'POST /v1/issuing-device/day-closes', 'POST /v1/issuing-device/issued-documents',
    ]);
    expect(walked).toBeGreaterThan(300);
    for (const path of ['/admin/v1/organizations', '/partner/v1/SONDOK/events', '/mcp']) expect((await h.app.request(path, { headers: d.auth })).status, path).not.toBe(200);
  });

  it('keeps everyone else off the device’s routes: the owner, a key', async () => {
    const h = make();
    const w = await shop(h);
    const org = (await read(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id;
    const key = (await read(await h.app.request(`/admin/v1/organizations/${org}/api-keys`, json({ name: 'k', provider: 'SONDOK', scopes: ['integration:read'] }, ADMIN)))).secret;
    for (const headers of [w.on, { authorization: `Bearer ${key}` }]) {
      expect((await h.app.request('/v1/issuing-device/me', { headers })).status).toBe(403);
      expect((await issue(h, headers, sale(h))).status).toBe(403);
    }
    expect((await h.app.request('/v1/issuing-device/me')).status).toBe(401);
  });

  it('needs the issuing scope to issue: one paired only for the books can’t', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w, { scopes: ['ledger:post'] });
    expect((await h.app.request('/v1/issuing-device/me', { headers: d.auth })).status).toBe(200);
    const res = await issue(h, d.auth, sale(h));
    expect(res.status).toBe(403);
    expect((await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items).toEqual([]);
  });

  it('reads what the profile has with entitlements:read, and not without it', async () => {
    const h = make({ entitlementsApi: true });
    const w = await shop(h);
    const [d, books] = [await device(h, w), await device(h, w, { scopes: ['ledger:post'] })];
    const own = await read(await h.app.request('/v1/entitlements', { headers: w.on }));
    expect(await read(await h.app.request('/v1/entitlements', { headers: d.auth }))).toEqual(own);
    expect((await h.app.request('/v1/entitlements', { headers: books.auth })).status).toBe(403);
  });

  it('reads only its own documents', async () => {
    const h = make();
    const w = await shop(h);
    const [a, b] = [await device(h, w), await device(h, w, { name: 'Second' })];
    const doc = await read(await issue(h, a.auth, sale(h)));
    const own = await read(await h.app.request('/v1/issued-documents', json(sale(h), { ...w.on, ...idem() })));
    expect((await h.app.request(`/v1/issuing-device/issued-documents/${doc.id}`, { headers: a.auth })).status).toBe(200);
    expect((await h.app.request(`/v1/issuing-device/issued-documents/${doc.id}`, { headers: b.auth })).status).toBe(404);
    expect((await h.app.request(`/v1/issuing-device/issued-documents/${own.id}`, { headers: a.auth })).status).toBe(404);
  });

  it('lists its store methods, and none that sets issuing up or reaches another person’s things', () => {
    const all = [...(Object.values(DEVICE_STORE_METHODS) as ReadonlySet<string>[])].flatMap((s) => [...s]);
    for (const method of ['issuing.putIssuer', 'issuing.markSetup', 'issuing.setStartingNumber', 'issuing.putTaxConnection', 'issuing.deleteTaxConnection', 'issuing.cancelPaymentRequest', 'partnerDevices.create', 'partnerDevices.revoke', 'customers.list', 'users.getById', 'sessions.create']) expect(all).not.toContain(method);
    const known = STORE_ACCESS as unknown as Record<string, Record<string, unknown>>;
    for (const method of all) expect(known[method.split('.')[0]!]?.[method.split('.')[1]!], method).toBeDefined();
    expect(Object.keys(DEVICE_STORE_METHODS) as PartnerScope[]).toEqual(['issuing:device']);
  });
});

describe('Idempotency-Key is the device’s own', () => {
  it('replays for the same device, refuses another body, and never meets another caller’s key', async () => {
    const h = make();
    const w = await shop(h);
    const [a, b] = [await device(h, w), await device(h, w, { name: 'Second' })];
    const key = idem();
    const first = await read(await issue(h, a.auth, sale(h), key));
    const again = await issue(h, a.auth, sale(h), key);
    expect(again.headers.get('Idempotent-Replayed')).toBe('true');
    expect((await read(again)).id).toBe(first.id);
    expect((await issue(h, a.auth, sale(h, { notes: 'other' }), key)).status).toBe(422);
    const second = await read(await issue(h, b.auth, sale(h), key));
    expect(second).toMatchObject({ number: 2, device: { id: b.id } });
    const own = await read(await h.app.request('/v1/issued-documents', json(sale(h), { ...w.on, ...key })));
    expect(own).toMatchObject({ number: 3, device: null });
  });
});

describe('an allocation number (server-side only)', () => {
  const withTax = () => {
    const client = new FakeTaxAuthority();
    return { client, h: make({ taxAuthority: { client, box: new TokenBox('route-test-secret-with-at-least-32-characters'), stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 } }) };
  };
  async function big(h: AccountantHarness, w: Shop) {
    const customer = await read(await h.app.request('/v1/customers', json({ name: 'Levant Design Ltd.', taxId: '516123452' }, { ...w.on, ...idem() })));
    return sale(h, { docType: 'TAX_INVOICE_RECEIPT', customerId: customer.id, lines: [{ description: 'ציוד', kind: 'GOODS', quantity: '1', unitPrice: '30000.00' }] });
  }

  it('is asked for with the owner’s connection, a stale token refreshed on the way; the device never sees one', async () => {
    const { h, client } = withTax();
    const w = await shop(h);
    const started = await read(await h.app.request('/v1/issuing/tax-authority/connect', { method: 'POST', headers: { ...w.on, origin: 'https://app.example.test' } }));
    const state = new URL(started.authorizeUrl).searchParams.get('state')!;
    await h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${encodeURIComponent(state)}`);
    const d = await device(h, w);
    later(h, 3_600_000);
    const res = await issue(h, d.auth, await big(h, w));
    const text = await res.clone().text();
    expect(res.status, text).toBe(201);
    expect(await read(res)).toMatchObject({ allocationSource: 'API', device: { number: 1 } });
    expect(client.approvals).toHaveLength(1);
    expect(client.refreshesSent).toHaveLength(1);
    for (const token of client.issuedTokens) expect(text).not.toContain(token);
  });

  it('without a connection it refuses, and nothing is issued', async () => {
    const { h } = withTax();
    const w = await shop(h);
    const d = await device(h, w);
    const res = await issue(h, d.auth, await big(h, w));
    expect(res.status).toBe(409);
    expect(await codeOf(res)).toMatchObject({ details: { reason: 'TAX_AUTHORITY_NOT_CONNECTED' } });
    expect((await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items).toEqual([]);
  });
});

describe('when it stops', () => {
  it('after 90 days unused, and after a year however busy', async () => {
    const h = make();
    const w = await shop(h);
    const idle = await device(h, w);
    later(h, 91 * DAY);
    await refused(h, idle, 'IDLE', 'DEVICE_EXPIRED');
    const h2 = make();
    const w2 = await shop(h2);
    const busy = await device(h2, w2);
    for (let i = 0; i < 6; i++) {
      later(h2, 60 * DAY);
      expect((await h2.app.request('/v1/issuing-device/me', { headers: busy.auth })).status).toBe(200);
    }
    later(h2, 6 * DAY);
    await refused(h2, busy, 'EXPIRED', 'DEVICE_EXPIRED');
  });

  it('with its owner: disabled, or closing the account', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    await h.store.users.setStatus(w.owner.userId, 'DISABLED', h.now());
    await refused(h, d, 'OWNER_GONE');
    await h.store.users.setStatus(w.owner.userId, 'ACTIVE', h.now());
    expect((await h.app.request('/v1/issuing-device/me', { headers: d.auth })).status).toBe(200);
  });

  it('with the app’s connection, and connecting again revives nothing', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    const integration = (await h.store.integrations.findByOrganizationAndProvider(w.profileId, 'SONDOK'))!;
    await h.store.integrations.disconnect(integration.id, h.now());
    await refused(h, d, 'APP_DISCONNECTED');
    later(h, 1000);
    await connect(h, w.profileId);
    await refused(h, d, 'APP_DISCONNECTED');
    expect((await h.app.request('/v1/issuing-device/me', { headers: (await device(h, w)).auth })).status).toBe(200);
  });

  it('for a token of another deployment, a made-up one, and one with its secret changed', async () => {
    const h = make();
    const w = await shop(h);
    const { token } = await device(h, w);
    const as = (value: string) => ({ auth: { authorization: `Bearer ${value}` } });
    await refused(h, as(token.replace('mid_test_', 'mid_live_')), 'ENVIRONMENT');
    await refused(h, as('mid_nonsense'), 'UNKNOWN');
    await refused(h, as(token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')), 'UNKNOWN');
  });

  it('while the owner has two-step off, where issuing needs it', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    await h.store.twoFactor.disable(w.owner.userId, h.now(), []);
    const res = await h.app.request('/v1/issuing-device/me', { headers: d.auth });
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toMatchObject({ code: 'TWO_FACTOR_SETUP_REQUIRED', details: { reason: 'OWNER_TWO_STEP_REQUIRED' } });
    expect((await issue(h, d.auth, sale(h))).status).toBe(403);
    expect((await start(h, w.owner, w.profileId)).status).toBe(403);
    // Ending a device never asks for it.
    expect((await h.app.request(`/v1/profiles/${w.profileId}/devices/${d.id}`, { method: 'DELETE', headers: w.owner.auth })).status).toBe(200);
  });

  it('issues nothing where the profile does not (409 ISSUING_OFF)', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    const off = issuingHarness({ ...ON, invoicingForAll: false, store: h.store });
    off.setNow(h.now());
    expect(await codeOf(await issue(off, d.auth, sale(h)))).toMatchObject({ code: 'CONFLICT', details: { reason: 'ISSUING_OFF' } });
  });
});

describe('ISSUING_DEVICES off, and the browser', () => {
  it('is 404 on every route while off, for a device paired before too', async () => {
    const h = make();
    const w = await shop(h);
    const d = await device(h, w);
    const off = issuingHarness({ ...ON, issuingDevices: { on: false, origins: [ORIGIN] }, store: h.store });
    off.setNow(h.now());
    expect((await start(off, w.owner, w.profileId)).status).toBe(404);
    expect((await pair(off, 'ZZZZ-ZZZZ')).status).toBe(404);
    const me = await off.app.request('/v1/issuing-device/me', { headers: { ...d.auth, origin: ORIGIN } });
    expect(me.status).toBe(404);
    expect(me.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('answers Sondok’s own origin only, on the device routes only, with no credentials', async () => {
    const h = make();
    const preflight = (path: string, origin: string) => h.app.request(path, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST' } });
    const ok = await preflight('/v1/issuing-device/issued-documents', ORIGIN);
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(ok.headers.get('access-control-allow-headers')).toContain('idempotency-key');
    expect(ok.headers.get('access-control-allow-credentials')).toBeNull();
    expect((await preflight('/v1/issuing-device/pair', 'https://evil.example')).headers.get('access-control-allow-origin')).toBeNull();
    expect((await preflight('/v1/issued-documents', ORIGIN)).headers.get('access-control-allow-origin')).toBeNull();
    const refusal = await h.app.request('/v1/issuing-device/me', { headers: { origin: ORIGIN, authorization: 'Bearer mid_x' } });
    expect(refusal.status).toBe(401);
    expect(refusal.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });
});
