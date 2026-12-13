import { describe, expect, it } from 'vitest';
import { ADMIN, json, read } from './helpers/accountants.js';
import { IL_ID_1, IL_ID_2, ownerBase, payrollHarness, payrollSetup, call, type PayrollHarness } from './helpers/payroll.js';

/** MUT-1882 (ADR-543, Mthool ADR 0001): the people directory through a partner key and through the app's own door. */

const SERVICE = 'mthool-service-token-with-at-least-32-chars';
let seq = 0;

async function firmWithKey(h: PayrollHarness, scopes: string[]) {
  const org = await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
  const key = await read(await h.app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'Mthool', scopes }, ADMIN)));
  return { organizationId: org.id as string, auth: { authorization: `Bearer ${key.secret as string}` } };
}
const keyed = (h: PayrollHarness, method: string, path: string, auth: Record<string, string>, body?: unknown, extra: Record<string, string> = {}) =>
  call(h, method, path, { ...auth, ...(method === 'POST' ? { 'idempotency-key': `idem-${Math.random().toString(36).slice(2)}-${seq}` } : {}), ...extra }, body);
const ALL = ['integration:read', 'integration:write', 'people:read', 'people:write'];
const lina = { firstName: 'Lina', lastName: 'Khoury', startOn: '2026-11-01' };

describe('the directory through a key', () => {
  it('adds, lists and reads an employee; the ID number is sealed and never returned', async () => {
    const h = payrollHarness();
    const { organizationId, auth } = await firmWithKey(h, ALL);
    const created = await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, idNumber: IL_ID_1 });
    expect(created.status).toBe(201);
    const employee = await read(created);
    expect(employee).toMatchObject({ businessId: organizationId, firstName: 'Lina', lastName: 'Khoury', idNumberLast4: '6782', status: 'ACTIVE', jurisdiction: 'IL', linkedUserId: null, endOn: null });
    expect(JSON.stringify(employee)).not.toContain(IL_ID_1);
    expect(Object.keys(employee).sort()).toEqual(['businessId', 'createdAt', 'endOn', 'firstName', 'id', 'idNumberLast4', 'jurisdiction', 'lastName', 'linkedUserId', 'startOn', 'status', 'updatedAt']);
    const stored = await h.store.directory.get(organizationId, employee.id);
    expect(stored?.idNumberSealed).toBeTruthy();
    expect(stored?.idNumberSealed).not.toContain(IL_ID_1);
    const list = await read(await keyed(h, 'GET', '/v1/people/employees', auth));
    expect(list.items).toHaveLength(1);
    expect(list.nextCursor).toBeNull();
    expect((await read(await keyed(h, 'GET', `/v1/people/employees/${employee.id}`, auth))).id).toBe(employee.id);
  });

  it('pages with a cursor', async () => {
    const h = payrollHarness();
    const { auth } = await firmWithKey(h, ALL);
    for (const n of ['A', 'B', 'C']) await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, firstName: n });
    const first = await read(await keyed(h, 'GET', '/v1/people/employees?limit=2', auth));
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBe(first.items[1].id);
    const rest = await read(await keyed(h, 'GET', `/v1/people/employees?limit=2&cursor=${first.nextCursor}`, auth));
    expect(rest.items).toHaveLength(1);
    expect(rest.nextCursor).toBeNull();
  });

  it('refuses a second employee with the same ID number, and a bad one', async () => {
    const h = payrollHarness();
    const { auth } = await firmWithKey(h, ALL);
    await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, idNumber: IL_ID_1 });
    const dup = await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, firstName: 'Omar', idNumber: IL_ID_1 });
    expect(dup.status).toBe(409);
    expect((await read(dup)).error.details).toMatchObject({ reason: 'ID_NUMBER_TAKEN' });
    expect((await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, idNumber: '123' })).status).toBe(422);
    expect((await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, endOn: '2026-10-01' })).status).toBe(422);
    expect((await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, idNumber: IL_ID_2 })).status).toBe(201);
  });

  it('needs the scope: a read-only key lists but cannot add or edit', async () => {
    const h = payrollHarness();
    const writer = await firmWithKey(h, ALL);
    const created = await read(await keyed(h, 'POST', '/v1/people/employees', writer.auth, lina));
    const org = await read(await h.app.request('/admin/v1/organizations', json({ name: 'RO', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    const key = await read(await h.app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'RO', scopes: ['people:read'] }, ADMIN)));
    const ro = { authorization: `Bearer ${key.secret as string}` };
    expect((await keyed(h, 'GET', '/v1/people/employees', ro)).status).toBe(200);
    expect((await keyed(h, 'POST', '/v1/people/employees', ro, lina)).status).toBe(403);
    expect((await keyed(h, 'PATCH', `/v1/people/employees/${created.id}`, ro, { lastName: 'X' })).status).toBe(403);
    const none = await firmWithKey(h, ['integration:read']);
    expect((await keyed(h, 'GET', '/v1/people/employees', none.auth)).status).toBe(403);
    expect((await h.app.request('/v1/people/employees')).status).toBe(401);
  });

  it('never shows another business’s employees', async () => {
    const h = payrollHarness();
    const a = await firmWithKey(h, ALL);
    const b = await firmWithKey(h, ALL);
    const mine = await read(await keyed(h, 'POST', '/v1/people/employees', a.auth, lina));
    expect((await keyed(h, 'GET', `/v1/people/employees/${mine.id}`, b.auth)).status).toBe(404);
    expect((await keyed(h, 'PATCH', `/v1/people/employees/${mine.id}`, b.auth, { lastName: 'X' })).status).toBe(404);
    expect((await read(await keyed(h, 'GET', '/v1/people/employees', b.auth))).items).toEqual([]);
  });

  it('ends an employee and reopens them; the feed says created, ended, updated, with ids only', async () => {
    const h = payrollHarness();
    const { organizationId, auth } = await firmWithKey(h, ALL);
    const created = await read(await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, idNumber: IL_ID_1 }));
    const ended = await read(await keyed(h, 'PATCH', `/v1/people/employees/${created.id}`, auth, { endOn: '2026-11-05' }));
    expect(ended).toMatchObject({ endOn: '2026-11-05', status: 'ENDED' });
    await keyed(h, 'PATCH', `/v1/people/employees/${created.id}`, auth, { endOn: null, lastName: 'Haddad' });
    const feed = await read(await keyed(h, 'GET', '/v1/people/events', auth));
    expect(feed.items.map((e: { type: string }) => e.type)).toEqual(['employee.created', 'employee.ended', 'employee.updated']);
    expect(feed.items[0]).toMatchObject({ employeeId: created.id, businessId: organizationId });
    expect(feed.next).toBe(feed.items[2].seq);
    const text = JSON.stringify(feed);
    for (const secret of ['Lina', 'Khoury', 'Haddad', IL_ID_1, '6782']) expect(text).not.toContain(secret);
    const none = await read(await keyed(h, 'GET', `/v1/people/events?after=${feed.next}`, auth));
    expect(none).toEqual({ items: [], next: feed.next });
  });

  it('writes audit rows with ids and field names only, never a name or an ID number', async () => {
    const h = payrollHarness();
    const { organizationId, auth } = await firmWithKey(h, ALL);
    const created = await read(await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, idNumber: IL_ID_1 }));
    await keyed(h, 'PATCH', `/v1/people/employees/${created.id}`, auth, { lastName: 'Haddad', idNumber: IL_ID_2 });
    const rows = (await h.store.audit.listByOrganization(organizationId, 50)).filter((e) => e.action.startsWith('people.employee.'));
    expect(rows.map((r) => r.action).sort()).toEqual(['people.employee.created', 'people.employee.updated']);
    const text = JSON.stringify(rows);
    for (const secret of ['Lina', 'Khoury', 'Haddad', IL_ID_1, IL_ID_2]) expect(text).not.toContain(secret);
    expect(rows.find((r) => r.action === 'people.employee.updated')?.metadata).toMatchObject({ fields: 'idNumber,lastName', via: 'key' });
  });

  it('links an account only when it is a member of the business', async () => {
    const h = payrollHarness();
    const { organizationId, auth } = await firmWithKey(h, ALL);
    const { person } = await import('./helpers/accountants.js');
    const member = await person(h);
    const stranger = await person(h);
    await h.store.memberships.grant(member.userId, organizationId, h.now());
    expect((await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, linkedUserId: stranger.userId })).status).toBe(422);
    const ok = await keyed(h, 'POST', '/v1/people/employees', auth, { ...lina, linkedUserId: member.userId });
    expect(ok.status).toBe(201);
    expect((await read(ok)).linkedUserId).toBe(member.userId);
  });
});

describe('the directory through the app’s own door', () => {
  const door = (h: PayrollHarness, method: string, path: string, tenant: string | null, body?: unknown, token: string | null = SERVICE) =>
    call(h, method, path, { ...(token ? { 'x-service-token': token } : {}), ...(tenant ? { 'x-tenant-id': tenant } : {}) }, body);
  const connected = async (h: PayrollHarness, tenant: string) => {
    const org = await read(await h.app.request('/admin/v1/organizations', json({ name: `Sader ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    await h.store.integrations.connect({ organizationId: org.id, provider: 'MTHOOL', externalTenantId: tenant, displayName: 'Sader', connectedByApiKeyId: null, at: h.now() });
    return org.id as string;
  };
  const make = () => payrollHarness({ partnerServiceTokens: { MTHOOL: SERVICE } });

  it('serves the profile the tenant’s connection holds: add, list, edit, feed', async () => {
    const h = make();
    const orgId = await connected(h, 'sader-1');
    const created = await door(h, 'POST', '/partner/v1/MTHOOL/people/employees', 'sader-1', lina);
    expect(created.status).toBe(201);
    const employee = await read(created);
    expect(employee.businessId).toBe(orgId);
    expect((await read(await door(h, 'GET', '/partner/v1/MTHOOL/people/employees', 'sader-1'))).items).toHaveLength(1);
    const patched = await door(h, 'PATCH', `/partner/v1/MTHOOL/people/employees/${employee.id}`, 'sader-1', { endOn: '2026-11-05' });
    expect(patched.status).toBe(200);
    expect((await read(await door(h, 'GET', '/partner/v1/MTHOOL/people/events', 'sader-1'))).items.map((e: { type: string }) => e.type)).toEqual(['employee.created', 'employee.ended']);
    const audit = (await h.store.audit.listByOrganization(orgId, 20)).find((e) => e.action === 'people.employee.created');
    expect(audit).toMatchObject({ actorType: 'SYSTEM', metadata: { via: 'MTHOOL' } });
  });

  it('closes on a missing or wrong token, a missing, unknown or disconnected tenant, and an app without the directory', async () => {
    const h = make();
    await connected(h, 'sader-2');
    const path = '/partner/v1/MTHOOL/people/employees';
    expect((await door(h, 'GET', path, 'sader-2', undefined, null)).status).toBe(401);
    expect((await door(h, 'GET', path, 'sader-2', undefined, 'wrong-token-with-at-least-32-characters!!')).status).toBe(401);
    expect((await door(h, 'GET', path, null)).status).toBe(404);
    expect((await door(h, 'GET', path, 'nobody')).status).toBe(404);
    const integration = await h.store.integrations.findByProviderAndTenant('MTHOOL', 'sader-2');
    await h.store.integrations.disconnect(integration!.id, h.now());
    expect((await door(h, 'GET', path, 'sader-2')).status).toBe(404);
    const malafat = payrollHarness({ partnerServiceTokens: { MALAFAT: SERVICE } });
    expect((await door(malafat, 'GET', '/partner/v1/MALAFAT/people/employees', 'x')).status).toBe(404);
  });

  it('keeps one tenant out of another’s directory', async () => {
    const h = make();
    await connected(h, 't-a');
    await connected(h, 't-b');
    const mine = await read(await door(h, 'POST', '/partner/v1/MTHOOL/people/employees', 't-a', lina));
    expect((await door(h, 'GET', `/partner/v1/MTHOOL/people/employees/${mine.id}`, 't-b')).status).toBe(404);
  });
});

describe('payroll and the directory are one set of people', () => {
  it('an employee added through the directory opens in payroll with its checklist, and payroll’s adds show in the directory and the feed', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    // An owned profile cannot hold a key, so the directory write goes through the store, as the app's own door does.
    const created = await h.store.directory.create({ organizationId: profileId, firstName: 'Omar', lastName: 'Nasser', idNumberSealed: null, idNumberDigest: null, idNumberLast4: null, startOn: '2026-11-01', endOn: null, jurisdiction: 'IL', linkedUserId: null, createdByUserId: null, at: h.now(), audit: [] });
    if (created.kind !== 'ok') throw new Error('create');
    const list = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees`, owner.on(profileId)));
    const row = list.items.find((e: { id: string }) => e.id === created.employee.id);
    expect(row).toMatchObject({ firstName: 'Omar', position: null });
    expect(row.checklist.required).toBeGreaterThan(0);
    const detail = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees/${created.employee.id}`, owner.on(profileId)));
    expect(detail.items.length).toBeGreaterThan(0);
    const viaPayroll = await read(await call(h, 'POST', `${ownerBase(profileId)}/employees`, owner.on(profileId), { firstName: 'Dana', lastName: 'Aziz', startOn: '2026-11-02', position: 'Clerk' }));
    expect((await h.store.directory.get(profileId, viaPayroll.id))?.firstName).toBe('Dana');
    expect((await h.store.directory.listEvents(profileId, { afterSeq: 0, limit: 10 })).map((e) => e.type)).toEqual(['EMPLOYEE_CREATED', 'EMPLOYEE_CREATED']);
  });
});

describe('the contract', () => {
  it('documents X-Tenant-Id (required) on every partner people route and not on the key routes', async () => {
    const h = payrollHarness({ partnerServiceTokens: { MTHOOL: SERVICE } });
    const spec = (await read(await h.app.request('/openapi.json'))) as { paths: Record<string, Record<string, { parameters?: Array<{ name: string; in: string; required?: boolean }> }>> };
    const tenantOf = (path: string, method: string) => (spec.paths[path]?.[method]?.parameters ?? []).find((p) => p.name.toLowerCase() === 'x-tenant-id');
    for (const [path, methods] of [
      ['/partner/v1/{provider}/people/employees', ['get', 'post']],
      ['/partner/v1/{provider}/people/employees/{employeeId}', ['get', 'patch']],
      ['/partner/v1/{provider}/people/events', ['get']],
    ] as const) {
      for (const method of methods) expect(tenantOf(path, method), `${method} ${path}`).toMatchObject({ in: 'header', required: true });
    }
    expect(tenantOf('/v1/people/employees', 'get')).toBeUndefined();
  });
});
