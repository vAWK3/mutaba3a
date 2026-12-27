import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../../app.js';
import { PARTNER_APPS } from '../../platform/partner-apps.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { ADMIN, businessOf, json, person, read } from './accountants.js';
import { addEmployee, call, coOwnerOf, ownerBase } from './payroll.js';
import { base, connect, giveAccess, hoursFor, hoursHarness, hoursWorld, HOURS_TOKENS, MONTH, MTHOOL } from './payroll-hours.js';

/**
 * MUT-2431 (docs/contracts/payroll-hours.md, ADR-780): the contract through the real app, on the memory store and on
 * Postgres. Who may file and to whom, versions and outcomes, refusals, where a month stands, and what the app hears.
 */
export function describePayrollHours(name: string, makeStore: () => LedgerStore | null): void {
  const world = (over: Partial<AppDependencies> = {}) => hoursWorld(hoursHarness(makeStore(), over));

  describe(`${name}: filing a month (MUT-2431)`, () => {
    it('gives every employee a filing that stays the same through every version', async () => {
      const w = await world();
      const [a, b] = w.employees;
      const first = await w.file([hoursFor(a), hoursFor(b)]);
      expect(first).toEqual([a, b].map((employeeId) => ({ employeeId, filingId: expect.any(String), version: 1, outcome: 'filed', state: 'hours_filed' })));
      const second = await w.file([hoursFor(a, { version: 2, amended: true, sickDays: 3 }), hoursFor(b)]);
      expect(second.map((f) => [f.filingId, f.version, f.outcome])).toEqual([[first[0]!.filingId, 2, 'replaced'], [first[1]!.filingId, 1, 'unchanged']]);
      expect(await w.filing(first[0]!.filingId)).toEqual({
        filingId: first[0]!.filingId, employeeId: a, month: MONTH, version: 2, state: 'hours_filed', stateVersion: 1, accountantCurrent: true, payslipFiledAt: null, payslipOutdated: false, paidOn: null,
        url: `http://localhost/p/${w.profileId}/you/employees?employee=${a}`,
      });
      const month = await read(await w.get(`/hours/${MONTH}`));
      expect([month.month, month.items.map((i: { employeeId: string }) => i.employeeId)]).toEqual([MONTH, [a, b].sort()]);
      expect((await read(await w.get('/hours/2026-10'))).items).toEqual([]);
      expect(w.h.serverEvents.events.filter((e) => e.name === 'payroll_hours_received').map((e) => e.properties)).toEqual([
        { provider: 'mthool', employees: 'up_to_10', outcome: 'filed' },
        { provider: 'mthool', employees: 'one', outcome: 'replaced' },
      ]);
    });

    it('the same request twice writes nothing the second time, whatever the order of its days', async () => {
      const w = await world();
      const [a] = w.employees;
      const sent = hoursFor(a);
      await w.file([sent]);
      const before = await w.audits();
      expect(before.map((e) => [e.action, e.actorType, e.metadata])).toEqual([['payroll.hours.filed', 'SYSTEM', { employeeId: a, month: MONTH, version: 1, provider: 'MTHOOL' }]]);
      w.later(5);
      const again = await w.file([{ ...sent, employeeId: a.toUpperCase(), perDay: [...sent.perDay].reverse() }]);
      expect(again[0]).toMatchObject({ employeeId: a, outcome: 'unchanged' });
      expect(await w.audits()).toEqual(before);
      expect(await w.events()).toEqual([]);
    });

    it('two at once leave one filing per employee, at the higher version', async () => {
      const w = await world();
      const [a, b] = w.employees;
      for (const pair of [[1, 2], [4, 3]] as const) {
        const answers = await Promise.all(pair.map((version) => w.put([hoursFor(a, { version, sickDays: version }), hoursFor(b, { version, sickDays: version })])));
        const statuses = answers.map((r) => r.status);
        // Whichever came second: the lower version is refused whole, or it was there first and is replaced whole.
        expect(statuses[pair.indexOf(Math.max(...pair) as never)]).toBe(200);
        const { items } = await read(await w.get(`/hours/${MONTH}`));
        expect(items.map((i: { version: number }) => i.version)).toEqual([Math.max(...pair), Math.max(...pair)]);
        expect((await w.opens(w.accountant)).map((r) => r.sickDays)).toEqual([Math.max(...pair), Math.max(...pair)]);
      }
      const same = await Promise.all([w.put([hoursFor(a, { version: 5 })]), w.put([hoursFor(a, { version: 5 })])]);
      expect((await Promise.all(same.map(async (r) => (await read(r)).items[0].outcome))).sort()).toEqual(['replaced', 'unchanged']);
    });

    it('a lower version, or the same one with other figures, is a 409 that names the employees; nothing in the call is stored', async () => {
      const w = await world();
      const [a, b] = w.employees;
      await w.file([hoursFor(a, { version: 3 })]);
      const audits = (await w.audits()).length;
      expect(await w.refusal(await w.put([hoursFor(b), hoursFor(a, { version: 2 })]))).toEqual({ status: 409, code: 'CONFLICT', reason: 'VERSION_OLD', employeeIds: [a] });
      expect(await w.refusal(await w.put([hoursFor(b), hoursFor(a, { version: 3, sickLeft: 39 })]))).toEqual({ status: 409, code: 'CONFLICT', reason: 'VERSION_REUSED', employeeIds: [a] });
      expect((await read(await w.get(`/hours/${MONTH}`))).items.map((i: { employeeId: string }) => i.employeeId)).toEqual([a]);
      expect((await w.audits()).length).toBe(audits);
    });

    it('tells the refusals apart by reason, and lists everybody concerned', async () => {
      const w = await world();
      const [a, b] = w.employees;
      const [x, y] = [randomUUID(), randomUUID()];
      expect(await w.refusal(await w.put([hoursFor(a), hoursFor(x), hoursFor(y)]))).toEqual({ status: 422, code: 'VALIDATION_FAILED', reason: 'EMPLOYEE_UNKNOWN', employeeIds: [x, y] });
      const old = { month: '2026-10', employees: [hoursFor(a, { minutes: 0, perDay: [], sickPeriods: [] })] };
      expect(await w.refusal(await w.put([], old, MTHOOL, '2026-10'))).toEqual({ status: 422, code: 'VALIDATION_FAILED', reason: 'EMPLOYEE_NOT_ACTIVE_IN_MONTH', employeeIds: [a] });
      expect(await w.refusal(await w.put([], { ...old, month: '2026-12' }, MTHOOL, '2026-12'))).toEqual({ status: 422, code: 'VALIDATION_FAILED', reason: 'MONTH_IN_FUTURE' });
      const deleted = await call(w.h, 'DELETE', `${ownerBase(w.profileId)}/employees/${b}`, w.owner.auth);
      expect(deleted.status).toBe(204);
      expect(await w.refusal(await w.put([hoursFor(b)]))).toMatchObject({ reason: 'EMPLOYEE_UNKNOWN', employeeIds: [b] });
      expect(await w.refusal(await w.put([hoursFor(a)], { accountantId: randomUUID() }))).toEqual({ status: 409, code: 'CONFLICT', reason: 'ACCOUNTANT_CHANGED' });
      await w.revoke(w.accountantId);
      expect(await w.refusal(await w.put([hoursFor(a)]))).toEqual({ status: 409, code: 'CONFLICT', reason: 'NO_ACCOUNTANT' });
    });

    it('a day holds up to 2880 minutes; a longer one names the employee, never the day or the figure', async () => {
      const w = await world();
      const [a, b] = w.employees;
      const long = (id: string, minutes: number) => hoursFor(id, { minutes, perDay: [{ date: '2026-11-03', minutes, sessions: null }] });
      const res = await w.put([long(a, 2880), long(b, 2881)]);
      const text = await res.clone().text();
      expect(await w.refusal(res)).toEqual({ status: 422, code: 'VALIDATION_FAILED', reason: 'DAY_TOO_LONG', employeeIds: [b] });
      expect(text).not.toMatch(/2881|2026-11-03/);
      expect((await w.file([long(a, 2880)]))[0]!.outcome).toBe('filed');
    });

    it('sessions are 1 to 50 or null, in order, and never checked against the minutes', async () => {
      const w = await world();
      const [a] = w.employees;
      const s = (n: number, over = {}) => ({ start: `2026-11-01T08:${String(n).padStart(2, '0')}:00+02:00`, end: '2026-11-02T01:00:00+02:00', autoClosed: n % 2 === 0, ...over });
      const with_ = (sessions: unknown) => ({ ...hoursFor(a), perDay: [{ date: '2026-11-01', minutes: 960, sessions }] });
      const field = async (sessions: unknown) => {
        const res = await w.put([with_(sessions)]);
        return [res.status, (await read(res)).error.details.field];
      };
      const at = 'employees.0.perDay.sessions';
      expect(await field([])).toEqual([422, at]);
      expect(await field(Array.from({ length: 51 }, (_, n) => s(n)))).toEqual([422, at]);
      expect(await field([s(1, { end: '2026-11-01T08:01:00+02:00' })])).toEqual([422, `${at}.end`]);
      expect(await field([s(2), s(1)])).toEqual([422, `${at}.start`]);
      expect(await field([s(1, { start: '2026-11-01T08:00:00' })])).toEqual([422, `${at}.start`]);
      expect(await field([s(1, { place: 'gate' })])).toEqual([422, `${at}.place`]);
      expect((await w.put([with_(Array.from({ length: 50 }, (_, n) => s(n)))])).status).toBe(200);
      expect((await w.put([{ ...with_(null), version: 2 }])).status).toBe(200);
      const opened = await w.service().readable(w.accountant.userId, (await w.h.store.organizations.getById(w.profileId))!, MONTH);
      expect(opened[0]!.figures.perDay[0]!.sessions).toBeNull();
    });

    it('a body that doesn’t fit names the field and the rule, never the value or the day', async () => {
      const w = await world();
      const [a] = w.employees;
      const ok = hoursFor(a);
      const refused = async (employee: unknown, over: Record<string, unknown> = {}) => {
        const res = await w.put([employee], over);
        expect(res.status).toBe(422);
        const { details } = (await read(res)).error;
        return [details.field, details.issues[0].rule ?? details.issues[0].code];
      };
      expect(await refused({ ...ok, minutes: 961 })).toEqual(['employees.0.perDay', 'NOT_THE_TOTAL']);
      expect(await refused({ ...ok, perDay: [ok.perDay[0], { ...ok.perDay[0], sessions: null }] })).toEqual(['employees.0.perDay.date', 'REPEATED']);
      expect(await refused({ ...ok, perDay: [ok.perDay[0], { ...ok.perDay[1], date: '2026-12-01' }] })).toEqual(['employees.0.perDay.date', 'OUTSIDE_MONTH']);
      expect(await refused({ ...ok, days: 2.125 })).toEqual(['employees.0.days', 'custom']);
      expect(await refused({ ...ok, vacationLeft: 1000 })).toEqual(['employees.0.vacationLeft', 'too_big']);
      expect(await refused({ ...ok, sickPeriods: [{ from: '2026-11-05', to: '2026-11-04', days: 1 }] })).toEqual(['employees.0.sickPeriods.to', 'BEFORE_FROM']);
      expect(await refused({ ...ok, sickReason: 'x' })).toEqual(['employees.0.sickReason', 'unrecognized_keys']);
      expect(await refused({ ...ok, version: 0 })).toEqual(['employees.0.version', 'too_small']);
      expect(await refused(ok, { schemaVersion: 2 })).toEqual(['schemaVersion', 'invalid_value']);
      expect((await w.put([ok, ok])).status).toBe(422);
      expect((await w.put([])).status).toBe(422);
      expect((await w.put([ok], { month: '2026-10' })).status).toBe(422);
      // From an earlier month, or going on after this one, a sick period fits.
      expect((await w.put([{ ...ok, sickPeriods: [{ from: '2026-10-28', to: '2026-11-02', days: 2 }, { from: '2026-11-29', to: null, days: 1.5 }], paidHolidayDays: null, overtimeMinutes: null, sickLeft: null, vacationLeft: -3.25 }])).status).toBe(200);
    });
  });

  describe(`${name}: who a month goes to`, () => {
    it('another accountant reads it only once it is filed to them, and the earlier one no longer', async () => {
      const w = await world();
      const [a] = w.employees;
      const { filingId } = (await w.file([hoursFor(a)]))[0]!;
      expect(await w.opens(w.accountant)).toEqual([{ employeeId: a, version: 1, sickDays: 2, earlier: null }]);
      await w.file([hoursFor(a, { version: 2, sickDays: 3 })]);
      expect(await w.opens(w.accountant)).toEqual([{ employeeId: a, version: 2, sickDays: 3, earlier: { sickDays: 2 } }]);

      const second = await giveAccess(w.h, w.owner, w.profileId, await person(w.h, { displayName: 'Second Office' }));
      const next = (await w.accountants()).find((i) => i.id !== w.accountantId)!;
      expect(next).toMatchObject({ name: 'Second Office', since: '2026-11-06' });
      expect(await w.opens(second)).toEqual([]);
      const moved = await w.file([hoursFor(a, { version: 2, sickDays: 3 })], { accountantId: next.id });
      expect(moved[0]).toMatchObject({ filingId, version: 2, outcome: 'moved' });
      // Nothing of the version only the first accountant was shown.
      expect(await w.opens(second)).toEqual([{ employeeId: a, version: 2, sickDays: 3, earlier: null }]);
      expect(await w.opens(w.accountant)).toEqual([]);
      expect((await w.audits()).map((e) => e.action).sort()).toEqual(['payroll.hours.filed', 'payroll.hours.moved', 'payroll.hours.replaced']);
    });

    it('an access that ends loses the hours on the next request; given again it is a new id and starts with nothing', async () => {
      const w = await world();
      const [a] = w.employees;
      const { filingId } = (await w.file([hoursFor(a)]))[0]!;
      await w.revoke(w.accountantId);
      expect(await w.opens(w.accountant)).toEqual([]);
      expect(await w.filing(filingId)).toMatchObject({ state: 'hours_filed', accountantCurrent: false });
      await giveAccess(w.h, w.owner, w.profileId, w.accountant);
      const [again] = await w.accountants();
      expect(again!.id).not.toBe(w.accountantId);
      expect(await w.opens(w.accountant)).toEqual([]);
      expect(await w.refusal(await w.put([hoursFor(a)]))).toMatchObject({ reason: 'ACCOUNTANT_CHANGED' });
      expect((await w.file([hoursFor(a)], { accountantId: again!.id }))[0]!.outcome).toBe('moved');
      expect(await w.opens(w.accountant)).toHaveLength(1);
      expect((await w.filing(filingId)).accountantCurrent).toBe(true);
    });

    it('nobody with a role in the business reads it or counts as its accountant', async () => {
      const w = await world();
      const [a] = w.employees;
      const { filingId } = (await w.file([hoursFor(a)]))[0]!;
      const member = await person(w.h);
      await w.h.store.memberships.grant(member.userId, w.profileId, w.h.now());
      const people = [w.owner, await coOwnerOf(w.h, w.profileId), member, await person(w.h)];
      for (const p of people) expect(await w.opens(p)).toEqual([]);
      // The accountant becomes a co-owner: the access is still there, and reads nothing.
      const joined = await w.h.store.memberships.grantOwner(w.accountant.userId, w.profileId, w.h.now(), 5, { organizationId: w.profileId, actorType: 'ADMIN', actorId: 'test', action: 'membership.granted', entityType: 'membership', entityId: null, metadata: {}, requestId: null });
      expect(joined.kind).toBe('granted');
      expect(await w.opens(w.accountant)).toEqual([]);
      expect(await w.accountants()).toEqual([]);
      expect((await w.filing(filingId)).accountantCurrent).toBe(false);
      expect(await w.refusal(await w.put([hoursFor(a)]))).toMatchObject({ reason: 'NO_ACCOUNTANT' });
    });

    it('with an office, the name is the office’s and its people read through its access', async () => {
      const w = await world({ accountantOffice: true });
      const [a] = w.employees;
      const office = await businessOf(w.h, w.accountant, 'Khoury Accounting');
      expect(await w.h.store.accountantGrants.adoptOffice({ accountantUserId: w.accountant.userId, organizationId: office, at: w.h.now() })).toBe(true);
      expect(await w.accountants()).toEqual([{ id: w.accountantId, name: 'Khoury Accounting', since: '2026-11-06' }]);
      await w.file([hoursFor(a)]);
      const partner = await coOwnerOf(w.h, office);
      expect(await w.opens(w.accountant, true)).toHaveLength(1);
      // Only while the office's owner holds team access does anybody else work through it (ADR-512 d4).
      expect(await w.mayRead(partner, w.accountantId, true)).toBe(false);
      await w.h.store.features.grant({ userId: w.accountant.userId, feature: 'team_access', grantedBy: 'test', at: w.h.now(), audit: [] });
      expect(await w.mayRead(partner, w.accountantId, true)).toBe(true);
      await w.h.store.memberships.grantOwner(partner.userId, w.profileId, w.h.now(), 5, { organizationId: w.profileId, actorType: 'ADMIN', actorId: 'test', action: 'membership.granted', entityType: 'membership', entityId: null, metadata: {}, requestId: null });
      expect(await w.mayRead(partner, w.accountantId, true)).toBe(false);
    });
  });

  describe(`${name}: where a month stands, and what the app hears`, () => {
    it('filed, paid and back: one event per change, each with a higher version', async () => {
      const w = await world();
      const [a] = w.employees;
      const { filingId } = (await w.file([hoursFor(a)]))[0]!;
      const slip = await w.payslip(a, null);
      expect(await w.events()).toEqual([]);
      expect(await w.filing(filingId)).toMatchObject({ state: 'hours_filed', payslipFiledAt: null });
      await w.verdict(slip, 'CLEAN');
      await w.job();
      expect(await w.events()).toEqual(['payslip_filed@2']);
      expect(await w.filing(filingId)).toMatchObject({ state: 'payslip_filed', stateVersion: 2, payslipFiledAt: w.h.now().toISOString(), paidOn: null });

      const salary = await w.expense.add();
      await w.expense.link(a, slip, salary);
      expect(await w.events()).toEqual(['payslip_filed@2']);
      await w.expense.edit(salary, { paidWith: 'CASH' });
      expect(await w.filing(filingId)).toMatchObject({ state: 'paid', stateVersion: 3, paidOn: '2026-11-05' });
      await w.expense.edit(salary, { occurredOn: '2026-11-04' });
      expect(await w.filing(filingId)).toMatchObject({ state: 'paid', stateVersion: 4, paidOn: '2026-11-04' });
      await w.expense.edit(salary, { paidWith: null });
      expect(await w.filing(filingId)).toMatchObject({ state: 'payslip_filed', stateVersion: 5, paidOn: null });
      await w.expense.edit(salary, { paidWith: 'CASH' });
      await w.job();
      await w.withdraw(a, slip);
      expect(await w.filing(filingId)).toMatchObject({ state: 'hours_filed', stateVersion: 7, payslipFiledAt: null, paidOn: null });
      for (let i = 0; i < 3; i += 1) await w.job();
      expect(await w.events()).toEqual(['payslip_filed@2', 'paid@3', 'paid@4', 'reverted@5', 'paid@6', 'reverted@7']);
      const mine = w.h.sent.filter((n) => n.body.type.startsWith('payroll.'));
      expect(mine.map((n) => [n.body.type, n.body.version, n.body.entityId, n.body.profileId])).toEqual([[2, 'payslip_filed'], [3, 'paid'], [4, 'paid'], [5, 'reverted'], [6, 'paid'], [7, 'reverted']].map(([v, t]) => [`payroll.${t}`, v, filingId, w.profileId]));
      expect(new Set(mine.flatMap((n) => Object.keys(n.body)))).toEqual(new Set(['id', 'type', 'profileId', 'version', 'entityId', 'at']));
    });

    it('goes back when the expense is deleted, or moved to another business', async () => {
      const w = await world();
      const [a, b] = w.employees;
      await w.file([hoursFor(a), hoursFor(b)]);
      const other = await businessOf(w.h, w.owner, 'Second Studio');
      for (const [employee, undo] of [[a, (id: string) => w.expense.remove(id)], [b, (id: string) => w.expense.move(id, other)]] as const) {
        const slip = await w.payslip(employee);
        const salary = await w.expense.add({ paidWith: 'BANK' });
        await w.expense.link(employee, slip, salary);
        const state = async () => (await read(await w.get(`/hours/${MONTH}`))).items.find((i: { employeeId: string }) => i.employeeId === employee).state;
        expect(await state()).toBe('paid');
        await undo(salary);
        await w.job();
        expect((await w.events()).at(-1)).toBe('reverted@3');
        expect(await state()).toBe('payslip_filed');
      }
      // Each was filed and paid in one step.
      expect((await w.events()).sort()).toEqual(['paid@2', 'paid@2', 'reverted@3', 'reverted@3']);
    });

    it('replacing a payslip is told once its file is clean and never reads as going back; an infected one does', async () => {
      const w = await world();
      const [a] = w.employees;
      const { filingId } = (await w.file([hoursFor(a)]))[0]!;
      const first = await w.payslip(a);
      const salary = await w.expense.add({ paidWith: 'CASH' });
      await w.expense.link(a, first, salary);
      expect(await w.events()).toEqual(['paid@2']);
      w.later(10);
      const second = await w.payslip(a, null);
      await w.job();
      expect(await w.filing(filingId)).toMatchObject({ state: 'paid', stateVersion: 2 });
      await w.verdict(second, 'CLEAN');
      expect(await w.filing(filingId)).toMatchObject({ state: 'paid', stateVersion: 3, payslipFiledAt: w.h.now().toISOString() });
      await w.payslip(a, 'INFECTED');
      expect(await w.filing(filingId)).toMatchObject({ state: 'hours_filed', stateVersion: 4 });
      expect(await w.events()).toEqual(['paid@2', 'payslip_filed@3', 'reverted@4']);
    });

    it('a payslip filed before the hours counts; a higher version makes it outdated, and no event', async () => {
      const w = await world();
      const [a, b] = w.employees;
      await w.payslip(b);
      w.later(1);
      expect((await w.file([hoursFor(a), hoursFor(b)])).map((f) => f.state)).toEqual(['hours_filed', 'payslip_filed']);
      expect(await w.events()).toEqual(['payslip_filed@2']);
      const { filingId } = (await w.file([hoursFor(a)]))[0]!;
      await w.payslip(a);
      expect(await w.filing(filingId)).toMatchObject({ state: 'payslip_filed', payslipOutdated: false });
      w.later(1);
      expect((await w.file([hoursFor(a, { version: 2, sickDays: 3 })]))[0]).toMatchObject({ outcome: 'replaced', state: 'payslip_filed' });
      expect(await w.filing(filingId)).toMatchObject({ version: 2, state: 'payslip_filed', stateVersion: 2, payslipOutdated: true });
      w.later(1);
      await w.payslip(a);
      expect(await w.filing(filingId)).toMatchObject({ stateVersion: 3, payslipOutdated: false });
    });

    it('many checks at once tell each change once', async () => {
      const w = await world();
      const [a, b] = w.employees;
      await w.file([hoursFor(a), hoursFor(b)]);
      await Promise.all([w.payslip(a), w.put([hoursFor(a, { version: 2 })]), w.payslip(b)]);
      await Promise.all([w.job(), w.get(`/hours/${MONTH}`), w.job(), w.get(`/hours/${MONTH}`), w.h.app.request('/partner/v1/MTHOOL/events?after=0', { headers: MTHOOL })]);
      expect(await w.events()).toEqual(['payslip_filed@2', 'payslip_filed@2']);
    });

    it('a change whose check never ran is told by the next one, once, and the person’s own action stands', async () => {
      const w = await world();
      const [a] = w.employees;
      await w.file([hoursFor(a)]);
      const slip = await w.payslip(a);
      const { tell } = w.h.store.payrollHours;
      w.h.store.payrollHours.tell = async () => { throw new Error('the server stopped here'); };
      // The link's own check fails here, and the link still answers 200.
      await w.expense.link(a, slip, await w.expense.add({ paidWith: 'CASH' }));
      await w.job();
      expect(await w.events()).toEqual([]);
      w.h.store.payrollHours.tell = tell;
      await w.job();
      await w.job();
      expect(await w.events()).toEqual(['paid@2']);
    });

    it('the feed has the events while PARTNER_WEBHOOKS is off', async () => {
      const w = await world();
      const [a] = w.employees;
      const quiet = hoursHarness(w.h.store, { partnerWebhooks: { on: false }, attachments: w.h.storage });
      await w.file([hoursFor(a)]);
      const slip = await w.payslip(a, null);
      await w.verdict(slip, 'CLEAN');
      const { items } = await read(await quiet.app.request('/partner/v1/MTHOOL/events?after=0&limit=500', { headers: MTHOOL }));
      expect(await w.events()).toEqual(['payslip_filed@2']);
      if (items.length < 500) expect(items.filter((e: { profileId: string; type: string }) => e.profileId === w.profileId && e.type.startsWith('payroll.'))).toHaveLength(1);
    });

    it('a disconnected app hears nothing and reads nothing; after it reconnects, what changed meanwhile is told once', async () => {
      const w = await world();
      const [a] = w.employees;
      const { filingId } = (await w.file([hoursFor(a)]))[0]!;
      await w.h.store.integrations.disconnect(w.integration.id, w.h.now());
      const slip = await w.payslip(a);
      await w.expense.link(a, slip, await w.expense.add({ paidWith: 'CASH' }));
      await w.job();
      for (const path of ['/accountants', `/hours/${MONTH}`, `/filings/${filingId}`]) expect((await w.get(path)).status).toBe(404);
      expect((await w.put([hoursFor(a)])).status).toBe(404);
      // The accountant keeps the month.
      expect(await w.opens(w.accountant)).toHaveLength(1);
      await connect(w.h, w.profileId);
      expect(await w.events()).toEqual([]);
      await w.job();
      await w.job();
      expect(await w.events()).toEqual(['paid@2']);
      expect(await w.filing(filingId)).toMatchObject({ state: 'paid', stateVersion: 2 });
    });

    it('only an app that may file months hears of them', async () => {
      const w = await world();
      for (const app of ['MALAFAT', 'SONDOK'] as const) await connect(w.h, w.profileId, app);
      await w.file([hoursFor(w.employees[0])]);
      await w.payslip(w.employees[0]);
      await w.job();
      expect(await w.events()).toHaveLength(1);
      for (const app of ['MALAFAT', 'SONDOK'] as const) expect((await w.h.store.partnerEvents.feed(app, { afterSeq: 0, limit: 100_000, at: w.h.now() })).filter((e) => e.organizationId === w.profileId && e.type.startsWith('payroll.'))).toEqual([]);
    });
  });

  describe(`${name}: the door`, () => {
    it('takes the app’s service token only', async () => {
      const w = await world();
      const body = [hoursFor(w.employees[0])];
      const status = async (headers: Record<string, string>) => {
        const res = await w.put(body, {}, headers);
        return [res.status, (await read(res)).error.code];
      };
      expect(await status({})).toEqual([401, 'UNAUTHENTICATED']);
      expect(await status({ 'x-service-token': 'wrong' })).toEqual([401, 'SERVICE_UNAUTHORIZED']);
      expect(await status({ 'x-service-token': HOURS_TOKENS.SONDOK })).toEqual([401, 'SERVICE_UNAUTHORIZED']);
      for (const auth of [w.owner.auth, w.accountant.auth]) expect((await status(auth))[0]).toBeGreaterThanOrEqual(401);
      // Mthool's own key on a connected business, holding everything a key may: refused by scope, on every route.
      const firm = (await read(await w.h.app.request('/admin/v1/organizations', json({ name: `Firm ${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
      await connect(w.h, firm);
      const issue = (scopes: readonly string[]) => w.h.app.request(`/admin/v1/organizations/${firm}/api-keys`, json({ name: 'k', provider: 'MTHOOL', scopes }, ADMIN));
      const key = { authorization: `Bearer ${(await read(await issue(PARTNER_APPS.MTHOOL.grants.apiKey))).secret as string}` };
      for (const res of [
        await w.h.app.request(`${base(firm)}/hours/${MONTH}`, json({ schemaVersion: 3, month: MONTH, accountantId: w.accountantId, employees: body }, key, 'PUT')),
        ...(await Promise.all(['/accountants', `/hours/${MONTH}`, `/filings/${randomUUID()}`].map((path) => w.h.app.request(`${base(firm)}${path}`, { headers: key })))),
      ]) expect([res.status, (await read(res)).error.code]).toEqual([403, 'INSUFFICIENT_SCOPE']);
      // The same key on this business is a 404, and no key can be given the scope.
      expect(await status(key)).toEqual([404, 'NOT_FOUND']);
      expect((await issue(['people:read', 'payroll:file'])).status).toBe(422);
      expect(await w.events()).toEqual([]);
      expect((await read(await w.get(`/hours/${MONTH}`))).items).toEqual([]);
    });

    it('answers the same 404 for a business that is not connected, a personal profile, and a server where it is off', async () => {
      const w = await world();
      const stranger = await person(w.h);
      const theirs = await businessOf(w.h, stranger);
      await connect(w.h, stranger.personalId);
      const off = hoursHarness(w.h.store, { payrollHours: null });
      const noPayroll = hoursHarness(w.h.store, { payroll: null });
      const bodies = new Set<string>();
      const see = async (res: Response) => {
        expect(res.status).toBe(404);
        const { error } = await read(res);
        bodies.add(JSON.stringify([error.code, error.message, error.details ?? null]));
      };
      for (const id of [theirs, stranger.personalId, randomUUID()]) await see(await w.h.app.request(`${base(id)}/accountants`, { headers: MTHOOL }));
      for (const app of [off.app, noPayroll.app]) {
        // Off: before any credential is read.
        for (const headers of [MTHOOL, {}, { 'x-service-token': 'wrong' }] as Array<Record<string, string>>) {
          await see(await app.request(`${base(w.profileId)}/accountants`, { headers }));
          await see(await app.request(`${base(w.profileId)}/hours/${MONTH}`, json({}, headers, 'PUT')));
          await see(await app.request(`${base(w.profileId)}/hours/${MONTH}`, { headers }));
          await see(await app.request(`${base(w.profileId)}/filings/${randomUUID()}`, { headers }));
        }
      }
      expect(bodies.size).toBe(1);
    });

    it('off, a payslip and the job tell nobody', async () => {
      const w = await world();
      await w.file([hoursFor(w.employees[0])]);
      const slip = await w.payslip(w.employees[0], null);
      const off = hoursHarness(w.h.store, { payrollHours: null, attachments: w.h.storage });
      await w.verdict(slip, 'CLEAN');
      expect((await off.app.request('/jobs/v1/partner-events/deliver', { method: 'POST', headers: { 'x-job-token': 'test-job-token-with-at-least-32-characters-long' } })).status).toBe(200);
      expect((await call(off as never, 'DELETE', `${ownerBase(w.profileId)}/employees/${w.employees[0]}/payslips/${slip}`, w.owner.auth)).status).toBe(204);
      expect(await w.events()).toEqual([]);
    });

    it('another business’s filing is a 404, and its employees are unknown', async () => {
      const w = await world();
      const o = await hoursWorld(w.h);
      const { filingId } = (await w.file([hoursFor(w.employees[0])]))[0]!;
      expect((await o.get(`/filings/${filingId}`)).status).toBe(404);
      expect((await o.get(`/filings/${randomUUID()}`)).status).toBe(404);
      expect(await o.refusal(await o.put([hoursFor(w.employees[0])]))).toMatchObject({ reason: 'EMPLOYEE_UNKNOWN', employeeIds: [w.employees[0]] });
      expect(await o.refusal(await o.put([hoursFor(o.employees[0])], { accountantId: w.accountantId }))).toMatchObject({ reason: 'ACCOUNTANT_CHANGED' });
      expect(await o.opens(w.accountant)).toEqual([]);
      expect((await read(await o.get(`/hours/${MONTH}`))).items).toEqual([]);
    });

    it('a deleted employee’s filing is gone from every answer, and tells nobody', async () => {
      const w = await world();
      const [a, b] = w.employees;
      const filed = await w.file([hoursFor(a), hoursFor(b)]);
      await w.payslip(a, null);
      expect((await call(w.h, 'DELETE', `${ownerBase(w.profileId)}/employees/${a}`, w.owner.auth)).status).toBe(204);
      await w.job();
      expect((await w.get(`/filings/${filed[0]!.filingId}`)).status).toBe(404);
      expect((await read(await w.get(`/hours/${MONTH}`))).items.map((i: { employeeId: string }) => i.employeeId)).toEqual([b]);
      expect((await w.opens(w.accountant)).map((r) => r.employeeId)).toEqual([b]);
      expect(await w.events()).toEqual([]);
    });

    it('is deleted with the employee’s records seven years after they left', async () => {
      const w = await world();
      const gone = (await addEmployee(w.h, w.owner.auth, ownerBase(w.profileId), { endOn: '2026-11-30' })).id as string;
      await w.file([hoursFor(gone), hoursFor(w.employees[0])]);
      const grant = w.accountantId;
      expect((await w.h.store.payrollHours.sealedFor(w.profileId, MONTH, grant, true)).map((r) => r.employeeId).sort()).toEqual([gone, w.employees[0]].sort());
      const args = { organizationId: w.profileId, employeeId: gone, endedOnOrBefore: '2026-11-30', at: new Date('2033-12-01T09:00:00Z') };
      expect(await w.h.store.payroll.claimForPurge(args)).toBe(true);
      expect(await w.h.store.payroll.purgeEmployee({ ...args, audit: { organizationId: w.profileId, actorType: 'SYSTEM', actorId: null, action: 'payroll.employee.purged', entityType: 'employee', entityId: gone, metadata: {}, requestId: null } })).not.toBeNull();
      expect((await w.h.store.payrollHours.sealedFor(w.profileId, MONTH, grant, true)).map((r) => r.employeeId)).toEqual([w.employees[0]]);
    });
  });
}
