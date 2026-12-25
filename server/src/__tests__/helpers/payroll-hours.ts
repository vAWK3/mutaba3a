import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import type { AppDependencies } from '../../app.js';
import { memoryServerEvents } from '../../analytics/server-events.js';
import type { PostWebhook } from '../../platform/webhooks/deliver.js';
import { HoursSealer, type HoursFigures } from '../../payroll/hours/figures.js';
import { mayReadHours } from '../../payroll/hours/readers.js';
import { PayrollHoursService } from '../../payroll/hours/service.js';
import { profileIdVault } from '../../pii/sealed-id.js';
import type { IntegrationProvider, LedgerStore } from '../../repositories/ports.js';
import { ADMIN, businessOf, JOB, json, person, read, type Person } from './accountants.js';
import { addEmployee, call, ownerBase, payrollHarness, PEPPER } from './payroll.js';

/** MUT-2431: an app with PAYROLL_HOURS on, a business connected to Mthool, its accountant, and Mthool's own calls. The clock starts on 2026-11-06. */
export const HOURS_TOKENS = { MTHOOL: 'mthool-service-token-with-at-least-32-chars', MALAFAT: 'malafat-service-token-with-at-least-32-chars', SONDOK: 'sondok-service-token-with-at-least-32-chars' };
export const MTHOOL = { 'x-service-token': HOURS_TOKENS.MTHOOL };
export const SEALER = new HoursSealer('payroll-hours-test-key-with-at-least-32-characters');
export const MONTH = '2026-11';

export type SentEmployee = HoursFigures & { employeeId: string; version: number };
export const hoursFor = (employeeId: string, over: Partial<SentEmployee> = {}): SentEmployee => ({
  employeeId, version: 1, amended: false, days: 2, minutes: 960,
  perDay: [
    { date: '2026-11-01', minutes: 480, sessions: [{ start: '2026-11-01T08:02:00+02:00', end: '2026-11-01T16:02:00+02:00', autoClosed: false }] },
    { date: '2026-11-02', minutes: 480, sessions: null },
  ],
  overtimeMinutes: { band1: 0, band2: 0, rest: 0 }, vacationDays: 0.5, vacationLeft: 7.5, sickDays: 2, sickLeft: 40,
  sickPeriods: [{ from: '2026-11-29', to: null, days: 2 }], unpaidLeaveDays: 1, otherLeaveDays: 0, paidHolidayDays: 0, ...over,
});

export interface Notice { url: string; body: { id: string; type: string; profileId: string; version: number; entityId?: string } }

export function hoursHarness(store: LedgerStore | null, over: Partial<AppDependencies> = {}) {
  const sent: Notice[] = [];
  const telemetry: unknown[] = [];
  const serverEvents = memoryServerEvents();
  const post: PostWebhook = async (url, body) => {
    sent.push({ url, body: JSON.parse(body) as Notice['body'] });
    return { ok: true, status: 200 };
  };
  const h = payrollHarness({
    ...(store ? { store } : {}),
    payrollHours: { sealer: SEALER },
    partnerApps: true,
    partnerServiceTokens: HOURS_TOKENS,
    oneBusinessIdentity: true,
    clientIdentity: { vault: profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER) },
    partnerWebhooks: { on: true, post },
    reporter: { enabled: true, captureException: (e, c) => void telemetry.push({ e: String(e), stack: (e as Error).stack, c }), captureMessage: (...a) => void telemetry.push(a), flush: async () => true },
    serverEvents,
    ...over,
  });
  return { ...h, sent, telemetry, serverEvents };
}
export type HoursHarness = ReturnType<typeof hoursHarness>;

export const connect = (h: HoursHarness, profileId: string, provider: IntegrationProvider = 'MTHOOL') =>
  h.store.integrations.connect({ organizationId: profileId, provider, externalTenantId: `${provider}-${profileId}`, displayName: provider, connectedByApiKeyId: null, at: h.now() });

export const base = (profileId: string, provider = 'MTHOOL') => `/partner/v1/${provider}/profiles/${profileId}/payroll`;

/** The owner gives a person access as their accountant, on the store: an invite's mail counts against a limit the test database keeps across runs. */
export async function giveAccess(h: HoursHarness, owner: Person, profileId: string, accountant?: Person): Promise<Person> {
  const to = accountant ?? (await person(h, { displayName: 'Hadi Accountant' }));
  const tokenDigest = randomUUID().replaceAll('-', '').padEnd(64, '0');
  const invited = await h.store.accountantGrants.invite({ organizationId: profileId, inviteEmail: to.email, locale: 'en', invitedByUserId: owner.userId, tokenDigest, at: h.now(), expiresAt: new Date(h.now().getTime() + 86_400_000), max: 10, auditFor: () => [] });
  expect(invited.kind).toBe('created');
  expect(await h.store.accountantGrants.accept({ tokenDigest, accountantUserId: to.userId, at: h.now(), auditFor: () => [] })).not.toBeNull();
  return to;
}

/** A business connected to Mthool with one accountant and two employees, and everything the tests do to it. */
export async function hoursWorld(h: HoursHarness) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  const accountant = await giveAccess(h, owner, profileId);
  const integration = await connect(h, profileId);
  const registered = await h.app.request(`/admin/v1/integrations/${integration.id}/webhook`, json({ url: `https://api.mthool.example/${profileId}` }, ADMIN));
  expect(registered.status).toBe(200);
  const employees = [await addEmployee(h, owner.auth, ownerBase(profileId)), await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Omar' })].map((e) => e.id as string) as [string, string];

  const get = (path: string, headers: Record<string, string> = MTHOOL) => h.app.request(`${base(profileId)}${path}`, { headers });
  const accountants = async () => (await read(await get('/accountants'))).items as Array<{ id: string; name: string; since: string }>;
  /** Where `put` files to unless told otherwise; a test may change it. */
  const to = { accountantId: (await accountants())[0]!.id };
  const put = (sentEmployees: unknown[], over: Record<string, unknown> = {}, headers: Record<string, string> = MTHOOL, month = MONTH) =>
    h.app.request(`${base(profileId)}/hours/${month}`, json({ schemaVersion: 3, month, accountantId: to.accountantId, employees: sentEmployees, ...over }, headers, 'PUT'));
  const file = async (sentEmployees: SentEmployee[], over: Record<string, unknown> = {}) => {
    const res = await put(sentEmployees, over);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await read(res)).items as Array<{ employeeId: string; filingId: string; version: number; outcome: string; state: string }>;
  };
  const refusal = async (res: Response) => {
    const { error } = await read(res);
    return { status: res.status, code: error.code, ...(error.details?.reason ? { reason: error.details.reason } : {}), ...(error.details?.employeeIds ? { employeeIds: error.details.employeeIds } : {}) };
  };
  const filing = async (id: string) => read(await get(`/filings/${id}`));

  /** The payslip through the owner's door; `scan` is the verdict on its file. */
  const payslip = async (employeeId: string, scan: 'CLEAN' | 'INFECTED' | null = 'CLEAN') => {
    const path = `${ownerBase(profileId)}/employees/${employeeId}/payslips`;
    const started = await call(h, 'POST', path, owner.auth, { month: MONTH, filename: 'payslip.pdf', mimeType: 'application/pdf', sizeBytes: 2048 });
    const { fileId } = (await read(started)) as { fileId: string };
    h.storage.put((await h.store.payroll.getFile(profileId, fileId))!.storageKey, { sizeBytes: 2048, contentType: 'application/pdf' });
    expect((await call(h, 'POST', `${path}/${fileId}/complete`, owner.auth, { month: MONTH })).status).toBe(200);
    if (scan) await verdict(fileId, scan);
    return fileId;
  };
  const verdict = async (fileId: string, scan: 'CLEAN' | 'INFECTED') => {
    const f = (await h.store.payroll.getFile(profileId, fileId))!;
    // The harness clock is fixed, so the scanner's own claim is not taken: another test's file could be claimed by it.
    const target = { kind: 'attachment' as const, id: f.id, organizationId: profileId, storageKey: f.storageKey, objectGeneration: f.objectGeneration ?? null, scanAttempts: 0, scanQueuedAt: h.now(), filename: f.filename };
    expect(await h.store.scans.applyVerdict(target, f.objectGeneration ?? 'g', { verdict: scan, engine: 'test', signatures: [] }, h.now())).toBe(true);
  };
  const withdraw = async (employeeId: string, payslipId: string) => expect((await call(h, 'DELETE', `${ownerBase(profileId)}/employees/${employeeId}/payslips/${payslipId}`, owner.auth)).status).toBe(204);

  const on = owner.on(profileId);
  const expense = {
    add: async (over: Record<string, unknown> = {}) => {
      const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-05', amount: '7250.00', currency: 'ILS', title: 'Salary', ...over }, { ...on, 'idempotency-key': randomUUID() }));
      expect(res.status, await res.clone().text()).toBe(201);
      return (await read(res)).id as string;
    },
    edit: async (id: string, patch: Record<string, unknown>) => {
      const { version } = await read(await h.app.request(`/v1/expenses/${id}`, { headers: on }));
      const res = await h.app.request(`/v1/expenses/${id}`, json(patch, { ...on, 'if-match': `"${version}"` }, 'PATCH'));
      expect(res.status, await res.clone().text()).toBe(200);
    },
    remove: async (id: string) => expect((await h.app.request(`/v1/expenses/${id}`, { method: 'DELETE', headers: on })).status).toBe(204),
    move: async (id: string, to: string) => {
      const { version } = await read(await h.app.request(`/v1/expenses/${id}`, { headers: on }));
      const res = await h.app.request(`/v1/expenses/${id}/move`, json({ profileId: to, expectedVersion: version }, { ...on, 'idempotency-key': randomUUID() }));
      expect(res.status, await res.clone().text()).toBe(200);
    },
    link: async (employeeId: string, payslipId: string, expenseId: string) =>
      expect((await call(h, 'PUT', `${ownerBase(profileId)}/employees/${employeeId}/payslips/${payslipId}/expense`, owner.auth, { expenseId })).status).toBe(200),
  };

  const job = async () => expect((await h.app.request('/jobs/v1/partner-events/deliver', { method: 'POST', headers: JOB })).status).toBe(200);
  /** This business's payroll events in Mthool's feed, as `type@version`, read as the store holds them (nothing is compared first). */
  const events = async () => (await h.store.partnerEvents.feed('MTHOOL', { afterSeq: 0, limit: 100_000, at: h.now() })).filter((e) => e.organizationId === profileId && e.type.startsWith('payroll.')).map((e) => `${e.type.slice('payroll.'.length)}@${e.version}`);
  const audits = async () => (await h.store.audit.listByOrganization(profileId, 500)).filter((e) => e.entityType === 'payroll_hours').reverse();

  /** What a person opens through the readers' rule (MUT-2575's door will be this). */
  const service = (officeOn = false) => new PayrollHoursService({ store: h.store, sealer: SEALER, officeOn, scanning: true, announce: null, logger: { warn: () => undefined } });
  const opens = async (p: Person, officeOn = false) => (await service(officeOn).readable(p.userId, (await h.store.organizations.getById(profileId))!, MONTH)).map((r) => ({ employeeId: r.employeeId, version: r.version, sickDays: r.figures.sickDays, earlier: r.earlier }));
  const mayRead = async (p: Person, grantId: string, officeOn = false) => mayReadHours(h.store, p.userId, (await h.store.organizations.getById(profileId))!, grantId, officeOn);
  const revoke = async (grantId: string) => expect(await h.store.accountantGrants.revoke({ organizationId: profileId, grantId, at: h.now(), auditFor: () => [] })).not.toBeNull();
  const later = (minutes: number) => h.setNow(new Date(h.now().getTime() + minutes * 60_000));

  return Object.assign(to, { h, owner, profileId, accountant, integration, employees, get, put, file, refusal, filing, accountants, payslip, verdict, withdraw, expense, job, events, audits, service, opens, mayRead, revoke, later });
}
export type HoursWorld = Awaited<ReturnType<typeof hoursWorld>>;
