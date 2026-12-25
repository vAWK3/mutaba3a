import { describe, expect, it } from 'vitest';
import { canonicalFigures, changedFrom, HoursSealer, type HoursFigures } from '../figures.js';
import { decideHours, type HoursEntry } from '../records.js';
import { eventOf, standingOf, stateOf, type HoursStanding } from '../state.js';

/** MUT-2431 (ADR-780): the pure rules of a filed month: what is the same, what changed, where it stands, what the app hears. */
const KEY = 'payroll-hours-test-key-with-32-characters';
const OF = { organizationId: 'o', employeeId: 'e', month: '2026-11' };
const figures = (over: Partial<HoursFigures> = {}): HoursFigures => ({
  amended: false, days: 2, minutes: 960,
  perDay: [
    { date: '2026-11-01', minutes: 480, sessions: [{ start: '2026-11-01T08:00:00+02:00', end: '2026-11-01T16:00:00+02:00', autoClosed: false }] },
    { date: '2026-11-02', minutes: 480, sessions: null },
  ],
  overtimeMinutes: { band1: 30, band2: 0, rest: 0 }, vacationDays: 0.5, vacationLeft: 7.5, sickDays: 2, sickLeft: null,
  sickPeriods: [{ from: '2026-11-10', to: '2026-11-10', days: 1 }, { from: '2026-11-29', to: null, days: 1 }],
  unpaidLeaveDays: 1, otherLeaveDays: 0, paidHolidayDays: 0, ...over,
});

describe('the same figures', () => {
  const sealer = new HoursSealer(KEY);
  it('whatever the order of days, periods and fields', () => {
    const f = figures();
    const shuffled = Object.fromEntries(Object.entries({ ...f, perDay: [...f.perDay].reverse(), sickPeriods: [...f.sickPeriods].reverse() }).reverse()) as unknown as HoursFigures;
    expect(sealer.digest(OF, shuffled)).toBe(sealer.digest(OF, f));
    expect(JSON.stringify(canonicalFigures(shuffled))).toBe(JSON.stringify(canonicalFigures(f)));
  });

  it('differ with any value, the employee, the month, the business and the key', () => {
    const base = sealer.digest(OF, figures());
    const others = [
      ...([{ amended: true }, { days: 3 }, { sickLeft: 0 }, { otherLeaveDays: 1 }, { overtimeMinutes: null }, { sickPeriods: [] }] as Array<Partial<HoursFigures>>).map((o) => sealer.digest(OF, figures(o))),
      sealer.digest(OF, figures({ perDay: [{ ...figures().perDay[0]!, sessions: [{ ...figures().perDay[0]!.sessions![0]!, autoClosed: true }] }, figures().perDay[1]!] })),
      sealer.digest({ ...OF, employeeId: 'f' }, figures()), sealer.digest({ ...OF, month: '2026-10' }, figures()), sealer.digest({ ...OF, organizationId: 'p' }, figures()),
      new HoursSealer(`${KEY}-2`).digest(OF, figures()),
    ];
    expect(new Set([base, ...others]).size).toBe(others.length + 1);
  });
});

describe('the seal', () => {
  const sealer = new HoursSealer(KEY);
  it('is one value that shows nothing and opens only with its key', () => {
    const sealed = sealer.seal(figures());
    expect(sealed).toMatch(/^v1\.[\w-]+\.[\w-]+$/);
    expect(sealer.open(sealed)).toEqual({ figures: canonicalFigures(figures()), earlier: null });
    expect(new HoursSealer(`${KEY}-2`).open(sealed)).toBeNull();
  });

  it('keeps the earlier value of the totals a new version changed, and nothing else of it', () => {
    const v1 = sealer.seal(figures());
    const v2 = sealer.seal(figures({ sickDays: 3, sickLeft: 12, overtimeMinutes: null, perDay: [] }), v1);
    expect(sealer.open(v2)!.earlier).toEqual({ sickDays: 2, sickLeft: null, overtimeMinutes: { band1: 30, band2: 0, rest: 0 } });
    // Only the version before: the one after that no longer knows the first.
    expect(sealer.open(sealer.seal(figures({ sickDays: 4, sickLeft: 12, overtimeMinutes: null, perDay: [] }), v2))!.earlier).toEqual({ sickDays: 3 });
    expect(changedFrom(figures(), figures({ perDay: [] }))).toBeNull();
    // A value sealed under a key that is gone is replaced, not an error.
    expect(sealer.open(sealer.seal(figures(), new HoursSealer(`${KEY}-2`).seal(figures({ days: 9 }))))!.earlier).toBeNull();
  });
});

describe('where a month stands', () => {
  const slip = (id: string, scan: 'passed' | 'pending' | 'failed', paidOn: string | null = null) => ({ id, scan, paidOn });
  it.each([
    ['no payslip', null, null, { payslipId: null, paidOn: null }, 'hours_filed'],
    ['a first payslip not scanned yet', slip('a', 'pending', '2026-12-09'), null, { payslipId: null, paidOn: null }, 'hours_filed'],
    ['an infected one', slip('a', 'failed', '2026-12-09'), null, { payslipId: null, paidOn: null }, 'hours_filed'],
    ['a clean one', slip('a', 'passed'), null, { payslipId: 'a', paidOn: null }, 'payslip_filed'],
    ['a clean one that was paid', slip('a', 'passed', '2026-12-09'), null, { payslipId: 'a', paidOn: '2026-12-09' }, 'paid'],
    ['a replacement not scanned yet: the one before counts', slip('b', 'pending', '2026-12-09'), 'a', { payslipId: 'a', paidOn: '2026-12-09' }, 'paid'],
    ['a replacement that is infected', slip('b', 'failed', '2026-12-09'), 'a', { payslipId: null, paidOn: null }, 'hours_filed'],
    ['withdrawn', null, 'a', { payslipId: null, paidOn: null }, 'hours_filed'],
  ] as const)('%s', (_name, live, told, standing, state) => {
    expect(standingOf(live, told)).toEqual(standing);
    expect(stateOf(standing)).toBe(state);
  });

  const at = (payslipId: string | null, paidOn: string | null = null): HoursStanding => ({ payslipId, paidOn });
  it.each([
    ['filed', at(null), at('a'), 'payroll.payslip_filed'],
    ['filed and paid in one step', at(null), at('a', '2026-12-09'), 'payroll.paid'],
    ['paid', at('a'), at('a', '2026-12-09'), 'payroll.paid'],
    ['replaced', at('a'), at('b'), 'payroll.payslip_filed'],
    ['replaced while paid', at('a', '2026-12-09'), at('b', '2026-12-09'), 'payroll.payslip_filed'],
    ['replaced and paid', at('a'), at('b', '2026-12-09'), 'payroll.paid'],
    ['paid on another day', at('a', '2026-12-09'), at('a', '2026-12-10'), 'payroll.paid'],
    ['no longer paid', at('a', '2026-12-09'), at('a'), 'payroll.reverted'],
    ['no longer paid, by a new payslip', at('a', '2026-12-09'), at('b'), 'payroll.reverted'],
    ['withdrawn', at('a'), at(null), 'payroll.reverted'],
    ['withdrawn while paid', at('a', '2026-12-09'), at(null), 'payroll.reverted'],
    ['nothing', at('a', '2026-12-09'), at('a', '2026-12-09'), null],
    ['still nothing', at(null), at(null), null],
  ] as const)('%s', (_name, told, now, event) => expect(eventOf(told, now)).toBe(event));
});

describe('deciding a call', () => {
  const entry = (employeeId: string, version = 1, digest = 'd'): HoursEntry => ({ employeeId, version, digest, seal: () => 's' });
  const staff = new Map(['a', 'b', 'c'].map((id) => [id, { startOn: '2026-11-15', endOn: id === 'c' ? '2026-11-20' : null }]));
  const row = (version: number, figuresDigest = 'd', grantId: string | null = 'g') => ({ version, figuresDigest, grantId });
  const decide = (entries: HoursEntry[], existing: Array<[string, ReturnType<typeof row>]> = [], call = { month: '2026-11', grantId: 'g' }) => decideHours(entries, staff, new Map(existing), call);

  it('gives each employee an outcome', () => {
    const made = decide([entry('a'), entry('b', 2, 'x'), entry('c')], [['b', row(1)], ['c', row(1)]]);
    expect(made.kind === 'ok' && [...made.outcomes]).toEqual([['a', 'filed'], ['b', 'replaced'], ['c', 'unchanged']]);
    const moved = decide([entry('a'), entry('b'), entry('c', 3)], [['a', row(1, 'd', 'other')], ['b', row(1, 'd', null)], ['c', row(2, 'd', 'other')]]);
    expect(moved.kind === 'ok' && [...moved.outcomes.values()]).toEqual(['moved', 'moved', 'replaced']);
  });

  it('refuses the whole call for one reason, naming everybody it concerns', () => {
    expect(decide([entry('a'), entry('x'), entry('y')])).toEqual({ kind: 'refused', reason: 'EMPLOYEE_UNKNOWN', employeeIds: ['x', 'y'] });
    expect(decide([entry('a'), entry('c')], [], { month: '2026-12', grantId: 'g' })).toEqual({ kind: 'refused', reason: 'EMPLOYEE_NOT_ACTIVE_IN_MONTH', employeeIds: ['c'] });
    expect(decide([entry('a')], [], { month: '2026-10', grantId: 'g' })).toMatchObject({ reason: 'EMPLOYEE_NOT_ACTIVE_IN_MONTH' });
    expect(decide([entry('a', 1), entry('b', 1, 'x')], [['a', row(2)], ['b', row(1)]])).toEqual({ kind: 'refused', reason: 'VERSION_OLD', employeeIds: ['a'] });
    // Other figures under the same version are refused whoever they go to.
    expect(decide([entry('b', 1, 'x')], [['b', row(1, 'd', 'other')]])).toEqual({ kind: 'refused', reason: 'VERSION_REUSED', employeeIds: ['b'] });
  });
});
