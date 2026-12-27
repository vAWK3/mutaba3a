import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../logger.js';
import { scrubEvent } from '../observability/sentry-scrub.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { watchedMemoryStore } from '../repositories/__tests__/tenant-isolation-rows.js';
import { ADMIN, JOB, person, read, type Loose, type Person } from './helpers/accountants.js';
import { coOwnerOf, memberAs } from './helpers/payroll.js';
import { base, giveAccess, hoursFor, hoursHarness, hoursWorld, MONTH, MTHOOL, SEALER, type HoursWorld, type SentEmployee } from './helpers/payroll-hours.js';
import * as agent from './helpers/oauth-agent.js';

/**
 * MUT-2431 (ADR-780 d2): no figure of a filed month ever reaches the business, and no answer to the app carries one. The
 * months filed here hold values found nowhere else; every place a person, an app or an operator reads is searched for them.
 */
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Every value but the month's own shape, each one unmistakable. */
const marked = (employeeId: string, over: Partial<SentEmployee> = {}): SentEmployee =>
  hoursFor(employeeId, {
    days: 17.31, minutes: 7919,
    perDay: [{ date: '2026-11-13', minutes: 1723, sessions: [{ start: '2026-11-13T03:17:19+02:00', end: '2026-11-13T23:41:43+02:00', autoClosed: true }] }, { date: '2026-11-17', minutes: 2797, sessions: null }, { date: '2026-11-19', minutes: 3399 - 1000, sessions: null }, { date: '2026-11-23', minutes: 1000, sessions: null }],
    overtimeMinutes: { band1: 6607, band2: 6619, rest: 6637 }, vacationDays: 11.23, vacationLeft: 123.57, sickDays: 13.37, sickLeft: 137.93,
    sickPeriods: [{ from: '2026-10-29', to: '2026-11-12', days: 13.37 }], unpaidLeaveDays: 19.73, otherLeaveDays: 23.71, paidHolidayDays: 29.17, ...over,
  });
const MARKS = ['17.31', '7919', '1723', '2797', '2399', '03:17:19', '23:41:43', '2026-11-13', '2026-11-17', '2026-11-19', '6607', '6619', '6637', '11.23', '123.57', '13.37', '137.93', '2026-10-29', '2026-11-12', '19.73', '23.71', '29.17', '13.38', '13.39'];
/** Ids, tokens and digests are random hex and may hold four digits of anything. */
const withoutIds = (text: string) => text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '').replace(/[\w-]{24,}(\.[\w-]{16,})*/g, '');
const found = (text: string) => MARKS.filter((m) => withoutIds(text).includes(m));

/** Files, replaces and is refused, once per refusal, all with marked figures; answers every response's text. */
async function everything(w: HoursWorld): Promise<string[]> {
  const [a, b] = w.employees;
  const answers: string[] = [];
  const say = async (res: Response) => void answers.push(`${res.status} ${await res.text()} ${JSON.stringify([...res.headers])}`);
  await say(await w.put([marked(a), marked(b)]));
  await say(await w.put([marked(a), marked(b)]));
  await say(await w.put([marked(a, { version: 2, sickDays: 13.38 })]));
  await say(await w.put([marked(a)]));
  await say(await w.put([marked(a, { version: 2, sickDays: 13.39 })]));
  await say(await w.put([marked('5b0e4e3c-7a1b-4c1d-9e2f-0a1b2c3d4e5f')]));
  await say(await w.put([marked(a)], { accountantId: '5b0e4e3c-7a1b-4c1d-9e2f-0a1b2c3d4e5f' }));
  await say(await w.put([marked(a)], { month: '2026-10' }, MTHOOL, '2026-10'));
  await say(await w.put([marked(a)], { month: '2026-12' }, MTHOOL, '2026-12'));
  await say(await w.put([marked(a, { minutes: 7919 + 9000, perDay: [...marked(a).perDay, { date: '2026-11-24', minutes: 9000, sessions: null }] })]));
  // A value of the wrong kind in every place, so a validator that repeats what it was given shows here.
  const sent = marked(a, { version: 3 }) as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(sent)) await say(await w.put([{ ...sent, [key]: typeof value === 'number' ? `${value}` : [value, value, '13.37'] }]));
  await say(await w.put([{ ...sent, days: 1731.31, vacationLeft: 12357.57, sickReason: 'flu 13.37' }]));
  await say(await w.put([{ ...sent, perDay: [{ date: '2026-11-13T13.37', minutes: 17.31, sessions: [{ start: '03:17:19', end: '23:41:43', autoClosed: '13.37' }] }] }]));
  await say(await w.h.app.request(`${base(w.profileId)}/hours/${MONTH}`, { method: 'PUT', headers: { ...MTHOOL, 'content-type': 'application/json' }, body: `{"employees":[{"sickDays":13.37,` }));
  await say(await w.put([marked(a)], {}, {}));
  await say(await w.put([marked(a)], {}, w.owner.auth));
  for (const path of ['/accountants', `/hours/${MONTH}`]) await say(await w.get(path));
  await w.payslip(a);
  for (const { filingId } of (await read(await w.get(`/hours/${MONTH}`))).items as Array<{ filingId: string }>) await say(await w.get(`/filings/${filingId}`));
  await say(await w.h.app.request('/partner/v1/MTHOOL/events?after=0', { headers: MTHOOL }));
  await w.job();
  return answers;
}

describe('no figure leaves (ADR-780 d2)', () => {
  it('the marks are really filed, and only the accountant it was filed to opens them', async () => {
    const w = await hoursWorld(hoursHarness(null));
    await everything(w);
    const org = (await w.h.store.organizations.getById(w.profileId))!;
    const opened = JSON.stringify(await w.service().readable(w.accountant.userId, org, MONTH));
    expect(MARKS.filter((m) => !opened.includes(m))).toEqual(['13.39']);
  });

  it('not in an answer to the app, a notice, an audit row, a log line, a Sentry report or an event', async () => {
    const lines: string[] = [];
    // No redaction on this logger: nothing may rely on it. No clock or pid either: their digits hold a mark by chance.
    const w = await hoursWorld(hoursHarness(null, { logger: pino({ level: 'trace', timestamp: false, base: null }, { write: (line: string) => void lines.push(line) }) }));
    const answers = await everything(w);
    expect(answers.filter((a) => found(a).length > 0)).toEqual([]);

    // The store fails with the month in its hands, and so does the seal.
    const { file } = w.h.store.payrollHours;
    w.h.store.payrollHours.file = async () => { throw new Error('connection lost'); };
    const failed = await w.put([marked(w.employees[0], { version: 9 })]);
    expect(failed.status).toBe(500);
    expect(found(await failed.text())).toEqual([]);
    w.h.store.payrollHours.file = file;

    expect(w.h.telemetry.length).toBeGreaterThan(0);
    const places = { lines, telemetry: w.h.telemetry, events: w.h.serverEvents.events, sent: w.h.sent, audits: await w.h.store.audit.listByOrganization(w.profileId, 1000) };
    for (const [place, rows] of Object.entries(places)) expect({ place, found: found(JSON.stringify(rows)) }).toEqual({ place, found: [] });
    expect(places.audits.some((e) => e.entityType === 'payroll_hours')).toBe(true);
  });

  it('the logger and Sentry drop a month somebody logs by mistake', () => {
    const lines: string[] = [];
    const logger = createLogger('trace', { write: (line: string) => void lines.push(line) });
    const month = marked('e');
    logger.warn({ body: { employees: [month] } }, 'x');
    logger.warn({ figures: month, earlier: { sickDays: 13.37 } }, 'x');
    logger.warn({ ...month, days: undefined, minutes: undefined }, 'x');
    expect(lines).toHaveLength(3);
    expect(found(lines.join(''))).toEqual([]);
    expect(found(JSON.stringify(scrubEvent({ request: { url: 'https://api.example.test/partner/v1/MTHOOL/x', method: 'PUT', data: { employees: [month] } } } as never, 'server' as never)))).toEqual([]);
  });

  it('nothing the store keeps holds one in the clear, but the sealed value itself', async () => {
    const { store, readRows } = watchedMemoryStore(() => new MemoryLedgerStore());
    const w = await hoursWorld(hoursHarness(store));
    await everything(w);
    const [rows] = await readRows([w.profileId]);
    const all = [...rows!.values()];
    const sealed = all.filter((r) => r.includes('figuresSealed'));
    expect(sealed).toHaveLength(2);
    expect(all.filter((r) => found(r).length > 0)).toEqual([]);
    for (const r of sealed) expect(SEALER.open((JSON.parse(r) as { figuresSealed: string }).figuresSealed)!.figures.sickDays).toBeGreaterThan(13);
  });

  /** What a sweep found that the same sweep didn't before anything was filed: a list of a month's days names its days. */
  const newIn = (after: string[], before: string[]) => [...new Set(after)].filter((l) => !before.includes(l));

  /** Every published GET under a prefix, called with the ids of the business that was filed for. */
  async function sweep(w: HoursWorld, prefixes: readonly string[], headers: Record<string, string>, filingIds: string[]) {
    const { paths } = await read(await w.h.app.request('/openapi.json')) as { paths: Record<string, Record<string, Loose>> };
    const leaks: string[] = [];
    let answered = 0;
    for (const [path, methods] of Object.entries(paths)) {
      if (!methods.get || !prefixes.some((p) => path.startsWith(p))) continue;
      const query = ((methods.get.parameters ?? []) as Array<{ name: string; in: string; required?: boolean; schema?: Loose }>).filter((p) => p.in === 'query' && (p.required || p.name === 'month')).map((p) => `${p.name}=${encodeURIComponent(p.name === 'month' ? MONTH : (p.schema?.enum?.[0] ?? (/from/i.test(p.name) ? '2026-11-01' : /to$/i.test(p.name) ? '2026-11-30' : 'x')))}`);
      for (const id of path.replace('{profileId}', '').replace('{employeeId}', '').includes('{') ? filingIds : ['']) {
        const url = path.replace('{profileId}', w.profileId).replace('{employeeId}', w.employees[0]).replace('{month}', MONTH).replace(/\{[^}]*\}/g, id);
        const res = await w.h.app.request(`${url}${query.length > 0 ? `?${query.join('&')}` : ''}`, { headers });
        if (res.status < 300) answered += 1;
        const text = Buffer.from(await res.arrayBuffer()).toString('latin1');
        leaks.push(...found(text).map((m) => `${path}: ${m}`), ...(text.includes('figuresSealed') ? [`${path}: figuresSealed`] : []));
      }
    }
    return { leaks, answered };
  }

  it('no route answers one to the owner, a co-owner, a team member, or an accountant who joined the business', async () => {
    const w = await hoursWorld(hoursHarness(null));
    const joined = await w.h.store.memberships.grantOwner(w.accountant.userId, w.profileId, w.h.now(), 5, { organizationId: w.profileId, actorType: 'ADMIN', actorId: 'test', action: 'membership.granted', entityType: 'membership', entityId: null, metadata: {}, requestId: null });
    expect(joined.kind).toBe('granted');
    // Filed to an accountant who is still one.
    const accountantId = (await giveAccess(w.h, w.owner, w.profileId), (await w.accountants())[0]!.id);
    const people: Array<[string, Person]> = [['owner', w.owner], ['co-owner', await coOwnerOf(w.h, w.profileId)], ['bookkeeper', await memberAs(w.h, w.profileId, 'BOOKKEEPER')], ['owner and accountant', w.accountant], ['stranger', await person(w.h)]];
    const before = new Map<string, string[]>();
    for (const [who, p] of people) before.set(who, (await sweep(w, ['/v1/'], p.on(w.profileId), [w.profileId])).leaks);
    w.accountantId = accountantId;
    await everything(w);
    const { items } = await read(await w.get(`/hours/${MONTH}`)) as { items: Array<{ filingId: string }> };
    expect(items).toHaveLength(2);
    for (const [who, p] of people) {
      const { leaks, answered } = await sweep(w, ['/v1/'], p.on(w.profileId), [items[0]!.filingId]);
      expect({ who, leaks: newIn(leaks, before.get(who)!) }).toEqual({ who, leaks: [] });
      if (who === 'owner') expect(answered).toBeGreaterThan(60);
    }
  }, 120_000);

  it('nor to the operator’s tools or the jobs; the accountant reads them in one place only (MUT-2575)', async () => {
    const w = await hoursWorld(hoursHarness(null));
    const before = (await sweep(w, ['/v1/'], w.accountant.on(w.profileId), [w.profileId])).leaks;
    await everything(w);
    const operator = await person(w.h);
    expect(await w.h.store.users.setOperator({ userId: operator.userId, operator: true, at: w.h.now(), audit: [] } as never)).not.toBeNull();
    const { items } = await read(await w.get(`/hours/${MONTH}`)) as { items: Array<{ filingId: string }> };
    const ids = [items[0]!.filingId, w.profileId];
    expect((await sweep(w, ['/v1/operator/'], operator.auth, ids)).leaks).toEqual([]);
    expect((await sweep(w, ['/admin/'], ADMIN, ids)).leaks).toEqual([]);
    expect((await sweep(w, ['/jobs/'], JOB, ids)).leaks).toEqual([]);
    // The bell, Me and every page of the desk included.
    const own = newIn((await sweep(w, ['/v1/'], w.accountant.on(w.profileId), ids)).leaks, before);
    expect([...new Set(own.map((l) => l.split(': ')[0]))]).toEqual(['/v1/clients/{profileId}/payroll/hours']);
    expect(own.length).toBeGreaterThan(20);
    expect((await sweep(w, ['/partner/'], MTHOOL, ids)).leaks).toEqual([]);
  }, 120_000);

  it('no tool of an agent (MCP) answers one', async () => {
    const h = agent.harness();
    const p = await agent.person(h);
    const { bearer } = await agent.connect(h, p);
    // The person's own business, with a month filed straight into the store the agent's app runs on.
    const own = await read(await h.app.request('/v1/profiles', agent.json({ name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...p.cookie, 'idempotency-key': 'hours-agent-business' })));
    const made = await h.store.payroll.createEmployee({ organizationId: own.id, firstName: 'Lina', lastName: 'Khoury', idNumberSealed: null, idNumberDigest: null, idNumberLast4: null, position: null, startOn: '2026-01-01', endOn: null, jurisdiction: 'IL', createdByUserId: p.userId, items: [], at: h.now(), audit: [] });
    if (made.kind !== 'ok') throw new Error('employee');
    const invited = await h.store.accountantGrants.invite({ organizationId: own.id, inviteEmail: 'a@office.ps', locale: 'ar', invitedByUserId: p.userId, tokenDigest: 'd'.repeat(64), at: h.now(), expiresAt: new Date('2030-01-01'), max: 5, auditFor: () => [] });
    if (invited.kind !== 'created') throw new Error('grant');
    const other = await agent.person(h);
    await h.store.accountantGrants.accept({ tokenDigest: 'd'.repeat(64), accountantUserId: other.userId, at: h.now(), auditFor: () => [] });
    const { employeeId, version, ...figures } = marked(made.employee.id);
    const filed = await h.store.payrollHours.file({ organizationId: own.id, provider: 'MTHOOL', month: MONTH, grantId: invited.grant.id, at: h.now(), entries: [{ employeeId, version, digest: 'x', seal: (before) => SEALER.seal(figures, before) }], auditFor: (f) => ({ organizationId: own.id, actorType: 'SYSTEM', actorId: null, action: 'payroll.hours.filed', entityType: 'payroll_hours', entityId: f.filingId, metadata: {}, requestId: null }) });
    expect(filed.kind).toBe('ok');
    const { result } = await agent.rpc(h, bearer, 'tools/list');
    const tools = result.tools as Array<{ name: string }>;
    expect(tools.length).toBeGreaterThan(5);
    for (const { name } of tools) {
      expect(name).not.toMatch(/payroll|hours|sick|employee/);
      for (const args of [{}, { profile_id: own.id }, { profileId: own.id }, { profile_id: own.id, query: 'sick' }]) {
        const answer = JSON.stringify(await agent.rpc(h, bearer, 'tools/call', { name, arguments: args }));
        expect({ name, found: found(answer) }).toEqual({ name, found: [] });
      }
    }
  });
});

describe('who may touch the table (ADR-780 d4)', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name.startsWith('__') ? [] : files(join(dir, e.name))) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));
  const naming = (pattern: RegExp) => files(SRC).filter((f) => pattern.test(readFileSync(f, 'utf8'))).map((f) => relative(SRC, f)).sort();

  it('only payroll/hours/ calls the repository; the rest is the store itself and its guard', () => {
    // `.payrollHours.` is a call on a store. An export, the support desk, an agent tool or an operator page never belongs here.
    expect(naming(/\.payrollHours\s*[.[]/)).toEqual(['payroll/hours/desk.ts', 'payroll/hours/service.ts']);
    // The desk counts and compares; it holds no key and never asks for the sealed value. The logger names it to drop it.
    expect(naming(/\.sealedFor\(|figuresSealed/).filter((f) => !f.startsWith('repositories/'))).toEqual(['logger.ts', 'payroll/hours/records.ts', 'payroll/hours/service.ts']);
    expect(naming(/payroll_hours_filings|payrollHoursFiling\b/)).toEqual(['repositories/prisma-payroll-hours.ts', 'repositories/prisma-purge-tables.ts']);
  });

  it('only the service opens what is sealed, and only the app, the partner’s routes and the accountant’s one route reach the service', () => {
    expect(naming(/HoursSealer/)).toEqual(['app.ts', 'index.ts', 'payroll/hours/figures.ts', 'payroll/hours/service.ts']);
    expect(naming(/payroll\/hours\/service\.js|\.\/service\.js.*PayrollHoursService/)).toEqual(['app.ts', 'routes/partner-payroll.ts', 'routes/payroll.ts']);
    // MUT-2575: figures reach a person through `open`, which refuses the business's own people and records the read, and one route calls it.
    expect(naming(/\.readable\(/)).toEqual(['payroll/hours/service.ts']);
    expect(naming(/\bhours\.open\(|payrollHours\.open\(/)).toEqual(['routes/payroll.ts']);
    const routes = readFileSync(join(SRC, 'routes/payroll.ts'), 'utf8');
    expect(routes.match(/hours\.open\(/g)).toHaveLength(1);
    expect(routes.match(/payroll\/hours'/g)).toHaveLength(2);
  });
});
