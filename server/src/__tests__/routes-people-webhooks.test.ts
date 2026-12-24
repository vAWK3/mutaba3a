import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { partnerClaimKey } from '../idempotency.js';
import type { PostWebhook } from '../platform/webhooks/deliver.js';
import { verifySignature } from '../platform/webhooks/sign.js';
import { ADMIN, JOB, json, read } from './helpers/accountants.js';
import { call, clientBase, IL_ID_1, IL_ID_2, ownerBase, payrollHarness, payrollSetup, type PayrollHarness } from './helpers/payroll.js';

/**
 * MUT-1822 (ADR-547 amendment): the directory's changes reach connected apps as MUT-1783's signed notices, to the apps
 * that may read the directory and to nobody else, with ids and a version only. No ID number or name in a notice, a log
 * line, a Sentry report or an analytics event (ADR-393). Also: a taken ID number names the employee who has it.
 */
const TOKENS = { MTHOOL: 'mthool-service-token-with-at-least-32-chars', MALAFAT: 'malafat-service-token-with-at-least-32-chars', SONDOK: 'sondok-service-token-with-at-least-32-chars' };
const APPS = ['MTHOOL', 'MALAFAT', 'SONDOK'] as const;
type App = (typeof APPS)[number];
const hook = (app: App) => `https://api.${app.toLowerCase()}.example/hooks/mtb3a`;
const lina = { firstName: 'Lina', lastName: 'Khoury', startOn: '2026-11-01' };
const SECRETS = ['Lina', 'Khoury', 'Haddad-New', IL_ID_1, IL_ID_2, '6782'];

interface Sent { url: string; body: string; headers: Record<string, string> }

function make(answer: Awaited<ReturnType<PostWebhook>> = { ok: true, status: 200 }) {
  const sent: Sent[] = [];
  const telemetry: unknown[] = [];
  const lines: string[] = [];
  const h = payrollHarness({
    partnerApps: true,
    partnerServiceTokens: TOKENS,
    oneBusinessIdentity: true,
    clientIdentity: { vault: profileIdVault('profile-pii-test-key-with-at-least-32-characters', 'session-pepper-with-at-least-32-chars!!') },
    partnerWebhooks: { on: true, post: async (url, body, headers) => { sent.push({ url, body, headers }); return answer; } },
    logger: pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) }),
    reporter: { enabled: true, captureException: (e, c) => void telemetry.push({ e: String(e), c }), captureMessage: (...a) => void telemetry.push(a), flush: async () => true },
    serverEvents: { emit: (name, properties) => void telemetry.push({ name, properties }) },
  });
  return { h, sent, telemetry, lines };
}
type World = ReturnType<typeof make>;

async function connect(h: PayrollHarness, profileId: string, app: App, tenant = `${app}-${profileId}`) {
  return (await h.store.integrations.connect({ organizationId: profileId, provider: app, externalTenantId: tenant, displayName: app, connectedByApiKeyId: null, at: h.now() })).id;
}
/** An owned business with every app connected and listening. */
async function business(w: World) {
  const setup = await payrollSetup(w.h);
  const secrets = {} as Record<App, string>;
  const ids = {} as Record<App, string>;
  for (const app of APPS) {
    ids[app] = await connect(w.h, setup.profileId, app);
    secrets[app] = (await read(await w.h.app.request(`/admin/v1/integrations/${ids[app]}/webhook`, json({ url: hook(app) }, ADMIN)))).secret as string;
  }
  await job(w.h);
  w.sent.length = 0;
  return { ...setup, secrets, ids, tenant: `MTHOOL-${setup.profileId}` };
}
const job = async (h: PayrollHarness) => read(await h.app.request('/jobs/v1/partner-events/deliver', { method: 'POST', headers: JOB }));
const door = (h: PayrollHarness, method: string, path: string, tenant: string, body?: unknown) =>
  call(h, method, `/partner/v1/MTHOOL/people${path}`, { 'x-service-token': TOKENS.MTHOOL, 'x-tenant-id': tenant }, body);
const employeeNotices = (w: World) => w.sent.filter((s) => (JSON.parse(s.body).type as string).startsWith('employee.'));

describe('a directory change reaches the apps that read the directory', () => {
  it('a name change is told to Mthool by the next run, signed, with ids and the feed’s seq as the version', async () => {
    const w = make();
    const c = await business(w);
    const employee = await read(await door(w.h, 'POST', '/employees', c.tenant, { ...lina, idNumber: IL_ID_1 }));
    await door(w.h, 'PATCH', `/employees/${employee.id}`, c.tenant, { lastName: 'Haddad-New' });
    await job(w.h);
    const notices = employeeNotices(w);
    expect(notices.map((s) => s.url)).toEqual([hook('MTHOOL'), hook('MTHOOL')]);
    const feed = await read(await door(w.h, 'GET', '/events', c.tenant));
    expect(notices.map((s) => JSON.parse(s.body))).toEqual(
      feed.items.map((e: { seq: number; type: string }) => ({ id: expect.stringMatching(/^\d+$/), type: e.type, profileId: c.profileId, version: e.seq, entityId: employee.id, at: w.h.now().toISOString() })),
    );
    expect(feed.items.map((e: { type: string }) => e.type)).toEqual(['employee.created', 'employee.updated']);
    for (const n of notices) {
      expect(verifySignature(n.headers['MTB3A-Signature']!, c.secrets.MTHOOL, n.body, w.h.now())).toBe(true);
      for (const secret of SECRETS) expect(n.body).not.toContain(secret);
    }
  });

  it('payroll’s own add, edit and end are told the same way; a job-title edit is not', async () => {
    const w = make();
    const c = await business(w);
    const base = ownerBase(c.profileId);
    const employee = await read(await call(w.h, 'POST', `${base}/employees`, c.owner.auth, { ...lina, idNumber: IL_ID_1 }));
    expect((await call(w.h, 'PATCH', `${base}/employees/${employee.id}`, c.owner.auth, { position: 'Cashier' })).status).toBe(200);
    expect((await call(w.h, 'PATCH', `${base}/employees/${employee.id}`, c.owner.auth, { lastName: 'Haddad-New' })).status).toBe(200);
    expect((await call(w.h, 'PATCH', `${base}/employees/${employee.id}`, c.owner.auth, { endOn: '2026-11-30' })).status).toBe(200);
    await job(w.h);
    const bodies = employeeNotices(w).map((s) => JSON.parse(s.body));
    expect(bodies.map((b) => b.type)).toEqual(['employee.created', 'employee.updated', 'employee.ended']);
    expect(bodies.every((b) => b.entityId === employee.id)).toBe(true);
    const versions = bodies.map((b) => b.version as number);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(new Set(versions).size).toBe(3);
  });

  it('never reaches an app without the directory, or another business’s app', async () => {
    const w = make();
    const c = await business(w);
    const other = await business(w);
    await door(w.h, 'POST', '/employees', c.tenant, lina);
    await job(w.h);
    expect(employeeNotices(w).map((s) => [s.url, JSON.parse(s.body).profileId])).toEqual([[hook('MTHOOL'), c.profileId]]);
    for (const app of ['MALAFAT', 'SONDOK'] as const) {
      expect((await w.h.store.partnerEvents.feed(app, { afterSeq: 0, limit: 100, at: w.h.now() })).filter((e) => e.type.startsWith('employee.'))).toEqual([]);
    }
    expect((await w.h.store.partnerEvents.feed('MTHOOL', { afterSeq: 0, limit: 100, at: w.h.now() })).filter((e) => e.type.startsWith('employee.')).map((e) => e.organizationId)).toEqual([c.profileId]);
    expect(other.profileId).not.toBe(c.profileId);
  });

  it('is in the app’s change feed too, and does not count as lagging on the business identity', async () => {
    const w = make();
    const c = await business(w);
    const employee = await read(await door(w.h, 'POST', '/employees', c.tenant, lina));
    const res = await w.h.app.request('/partner/v1/MTHOOL/events', { headers: { 'x-service-token': TOKENS.MTHOOL } });
    expect(res.status).toBe(200);
    expect((await read(res)).items).toContainEqual(expect.objectContaining({ type: 'employee.created', entityId: employee.id, profileId: c.profileId }));
    const quiet = make();
    const q = await payrollSetup(quiet.h);
    await connect(quiet.h, q.profileId, 'MTHOOL', 'quiet');
    await door(quiet.h, 'POST', '/employees', 'quiet', lina);
    expect((await quiet.h.store.partnerEvents.laggingConnections(new Date(quiet.h.now().getTime() + 1))).MTHOOL).toBe(0);
  });

  it('keeps names and ID numbers out of every notice, log line, Sentry report and analytics event, a failed send included', async () => {
    const w = make({ ok: false, status: 500, reason: 'refused' });
    const c = await business(w);
    const employee = await read(await door(w.h, 'POST', '/employees', c.tenant, { ...lina, idNumber: IL_ID_1 }));
    await door(w.h, 'PATCH', `/employees/${employee.id}`, c.tenant, { lastName: 'Haddad-New', idNumber: IL_ID_2 });
    await door(w.h, 'POST', '/employees', c.tenant, { ...lina, idNumber: IL_ID_2 });
    await door(w.h, 'PATCH', `/employees/${employee.id}`, c.tenant, { endOn: '2026-11-30' });
    await job(w.h);
    expect(employeeNotices(w).length).toBeGreaterThan(0);
    expect(w.lines.length).toBeGreaterThan(0);
    const everything = [...w.sent.map((s) => s.body), ...w.lines, JSON.stringify(w.telemetry)].join('\n');
    for (const secret of [...SECRETS.filter((s) => s !== '6782'), 'idNumber":"']) expect(everything).not.toContain(secret);
  });
});

describe('a taken ID number names the employee who has it', () => {
  const taken = async (res: Response) => {
    expect(res.status).toBe(409);
    return (await read(res)).error.details;
  };

  it('on the app’s door and in payroll, so Mthool and the accountant meet on one row', async () => {
    const w = make();
    const c = await business(w);
    const first = await read(await door(w.h, 'POST', '/employees', c.tenant, { ...lina, idNumber: IL_ID_1 }));
    const expected = { reason: 'ID_NUMBER_TAKEN', employeeId: first.id, status: 'ACTIVE' };
    expect(await taken(await door(w.h, 'POST', '/employees', c.tenant, { ...lina, firstName: 'Omar', idNumber: IL_ID_1 }))).toEqual(expected);
    expect(await taken(await call(w.h, 'POST', `${clientBase(c.profileId)}/employees`, c.accountant.auth, { ...lina, idNumber: IL_ID_1 }))).toEqual(expected);
    expect((await read(await door(w.h, 'GET', '/employees', c.tenant))).items).toHaveLength(1);
    const second = await read(await door(w.h, 'POST', '/employees', c.tenant, { ...lina, idNumber: IL_ID_2 }));
    expect(await taken(await door(w.h, 'PATCH', `/employees/${second.id}`, c.tenant, { idNumber: IL_ID_1 }))).toEqual(expected);
    expect(await taken(await call(w.h, 'PATCH', `${ownerBase(c.profileId)}/employees/${second.id}`, c.owner.auth, { idNumber: IL_ID_1 }))).toEqual(expected);
  });

  it('says ENDED for one who left, who can be reopened by that id', async () => {
    const w = make();
    const c = await business(w);
    const first = await read(await door(w.h, 'POST', '/employees', c.tenant, { ...lina, startOn: '2026-01-01', endOn: '2026-02-01', idNumber: IL_ID_1 }));
    expect(await taken(await door(w.h, 'POST', '/employees', c.tenant, { ...lina, idNumber: IL_ID_1 }))).toEqual({ reason: 'ID_NUMBER_TAKEN', employeeId: first.id, status: 'ENDED' });
    expect((await read(await door(w.h, 'PATCH', `/employees/${first.id}`, c.tenant, { endOn: null }))).status).toBe('ACTIVE');
  });

  it('never names another business’s employee', async () => {
    const w = make();
    const a = await business(w);
    const b = await business(w);
    const mine = await read(await door(w.h, 'POST', '/employees', a.tenant, { ...lina, idNumber: IL_ID_1 }));
    const theirs = await door(w.h, 'POST', '/employees', b.tenant, { ...lina, idNumber: IL_ID_1 });
    expect(theirs.status).toBe(201);
    const theirId = (await read(theirs)).id;
    const details = await taken(await door(w.h, 'POST', '/employees', b.tenant, { ...lina, idNumber: IL_ID_1 }));
    expect(details.employeeId).toBe(theirId);
    expect(details.employeeId).not.toBe(mine.id);
  });
});

describe('an app’s employee is payroll’s employee', () => {
  it('one added through the app’s door is in the accountant’s payroll view, and takes documents, an upload link and a payslip', async () => {
    const w = make();
    const c = await business(w);
    const employee = await read(await door(w.h, 'POST', '/employees', c.tenant, { ...lina, idNumber: IL_ID_1 }));
    const base = clientBase(c.profileId);
    const list = await read(await call(w.h, 'GET', `${base}/employees`, c.accountant.auth));
    expect(list.items).toEqual([expect.objectContaining({ id: employee.id, firstName: 'Lina' })]);
    const detail = await read(await call(w.h, 'GET', `${base}/employees/${employee.id}`, c.accountant.auth));
    expect(detail.items.length).toBeGreaterThan(0);
    const link = await call(w.h, 'POST', `${base}/employees/${employee.id}/upload-link`, c.accountant.auth, {});
    expect([link.status, await link.text()]).toEqual([201, expect.any(String)]);
    const file = { filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 3000 };
    const up = await call(w.h, 'POST', `${base}/employees/${employee.id}/items/il.id_card/uploads`, c.accountant.auth, file);
    expect([up.status, await up.text()]).toEqual([201, expect.any(String)]);
    const slip = await call(w.h, 'POST', `${base}/employees/${employee.id}/payslips`, c.accountant.auth, { month: '2026-11', ...file });
    expect([slip.status, await slip.text()]).toEqual([201, expect.any(String)]);
  });
});

describe('a retried add on the app’s door (optional Idempotency-Key)', () => {
  const add = (w: World, tenant: string, body: unknown, key?: string, provider = 'MTHOOL') =>
    call(w.h, 'POST', `/partner/v1/${provider}/people/employees`, { 'x-service-token': TOKENS.MTHOOL, 'x-tenant-id': tenant, ...(key === undefined ? {} : { 'idempotency-key': key }) }, body);
  const listed = async (w: World, tenant: string) => (await read(await door(w.h, 'GET', '/employees', tenant))).items as Array<{ id: string }>;

  it('answers with the same employee, adds one, and records one event', async () => {
    const w = make();
    const c = await business(w);
    const first = await add(w, c.tenant, lina, 'add-lina-0001');
    const again = await add(w, c.tenant, lina, 'add-lina-0001');
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect(await read(again)).toEqual(await read(first));
    expect(await listed(w, c.tenant)).toHaveLength(1);
    expect((await read(await door(w.h, 'GET', '/events', c.tenant))).items).toHaveLength(1);
    await job(w.h);
    expect(employeeNotices(w)).toHaveLength(1);
  });

  it('refuses the same key with another body, and a key that is too short or too long', async () => {
    const w = make();
    const c = await business(w);
    await add(w, c.tenant, lina, 'add-lina-0001');
    const other = await add(w, c.tenant, { ...lina, firstName: 'Omar' }, 'add-lina-0001');
    expect(other.status).toBe(422);
    expect((await read(other)).error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    for (const bad of ['short', 'k'.repeat(129)]) expect((await add(w, c.tenant, lina, bad)).status).toBe(422);
    expect(await listed(w, c.tenant)).toHaveLength(1);
  });

  it('keeps one tenant’s key, and its answer, apart from another’s', async () => {
    const w = make();
    const a = await business(w);
    const b = await business(w);
    const mine = await read(await add(w, a.tenant, lina, 'shared-key-0001'));
    const theirs = await add(w, b.tenant, lina, 'shared-key-0001');
    expect(theirs.status).toBe(201);
    expect(theirs.headers.get('idempotent-replayed')).toBeNull();
    const employee = await read(theirs);
    expect(employee.id).not.toBe(mine.id);
    expect(employee.businessId).toBe(b.profileId);
  });

  it('claims the key for the app and the profile: not the bare key an API key would use', async () => {
    const w = make();
    const c = await business(w);
    await add(w, c.tenant, lina, 'add-lina-0001');
    expect(await w.h.store.idempotency.get(c.profileId, 'add-lina-0001')).toBeNull();
    expect(await w.h.store.idempotency.get(c.profileId, partnerClaimKey('MTHOOL', 'add-lina-0001'))).toMatchObject({ operation: 'people.employee.create', status: 'COMPLETED' });
    expect(partnerClaimKey('MALAFAT', 'add-lina-0001')).not.toBe(partnerClaimKey('MTHOOL', 'add-lina-0001'));
  });

  it('without a key adds again, as before', async () => {
    const w = make();
    const c = await business(w);
    expect((await add(w, c.tenant, lina)).status).toBe(201);
    expect((await add(w, c.tenant, lina)).status).toBe(201);
    expect(await listed(w, c.tenant)).toHaveLength(2);
  });
});
