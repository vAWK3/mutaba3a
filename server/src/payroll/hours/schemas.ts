import { z } from '@hono/zod-openapi';
import { isIsoDate } from '../../dates.js';
import { IntegrationProviderSchema } from '../../schemas.js';
import { isMonth, monthRange } from '../month.js';
import type { HoursFigures } from './figures.js';
import { HOURS_STATES } from './state.js';

/** MUT-2431 (docs/contracts/payroll-hours.md): what an HR app sends of a month, and the states it reads back. Never a figure in an answer. */
export const HOURS_LIMITS = {
  employees: 300,
  daysInMonth: 31,
  sessionsPerDay: 50,
  /** A session counts whole on the day it started, so a day can pass 24 hours. Longer is DAY_TOO_LONG, from the service. */
  minutesPerDay: 2880,
  balanceDays: 999,
  filingsPerHour: 120,
  readsPerHour: 1200,
} as const;
/** The largest whole number the store keeps. */
const MAX_VERSION = 2_147_483_647;

/** A rule of the contract the shape alone can't say; the refusal carries `rule` beside the field, never the value. */
const broken = (ctx: z.RefinementCtx, path: Array<string | number>, rule: string) => ctx.addIssue({ code: 'custom', path, message: rule, params: { rule } });

const day = z.string().refine(isIsoDate).openapi({ example: '2026-11-01', description: 'YYYY-MM-DD' });
const twoDecimals = (value: number) => Math.round(value * 100) / 100 === value;
const days = z.number().min(0).max(31).refine(twoDecimals).openapi({ description: '0 to 31, at most two decimals' });
const balance = z.number().min(-HOURS_LIMITS.balanceDays).max(HOURS_LIMITS.balanceDays).refine(twoDecimals).nullable().openapi({ description: '−999 to 999, at most two decimals; null = not known' });
const minutes = z.number().int().min(0);
const month = z.string().refine(isMonth).openapi({ example: '2026-11', description: 'YYYY-MM' });
const instant = z.string().datetime({ offset: true });

const SessionSchema = z
  .object({ start: instant.openapi({ example: '2026-11-01T08:02:00+02:00' }), end: instant.openapi({ example: '2026-11-01T16:02:00+02:00', description: 'After `start`; may be on the next day' }), autoClosed: z.boolean().openapi({ description: 'Nobody checked out: the end is not a real check-out' }) })
  .strict();

const EmployeeHoursSchema = z
  .object({
    employeeId: z.string().uuid().openapi({ description: 'The people directory’s id' }),
    version: z.number().int().min(1).max(MAX_VERSION).openapi({ description: 'Per employee and month' }),
    amended: z.boolean(),
    days,
    minutes: minutes.openapi({ description: 'The figure that counts; `perDay` adds up to it' }),
    perDay: z
      .array(z.object({ date: day, minutes: minutes.openapi({ description: `Up to ${HOURS_LIMITS.minutesPerDay}; more is 422 DAY_TOO_LONG` }), sessions: z.array(SessionSchema).min(1).max(HOURS_LIMITS.sessionsPerDay).nullable().openapi({ description: 'The shifts behind the day, in order; null = not known. Never checked against `minutes`.' }) }).strict())
      .max(HOURS_LIMITS.daysInMonth),
    overtimeMinutes: z.object({ band1: minutes, band2: minutes, rest: minutes }).strict().nullable().openapi({ description: 'Null = not known' }),
    vacationDays: days,
    vacationLeft: balance,
    sickDays: days,
    sickLeft: balance,
    sickPeriods: z.array(z.object({ from: day, to: day.nullable().openapi({ description: 'Null = goes on after the month' }), days: days.openapi({ description: 'This month’s' }) }).strict()).max(HOURS_LIMITS.daysInMonth),
    unpaidLeaveDays: days,
    otherLeaveDays: days,
    paidHolidayDays: days.nullable().openapi({ description: 'Null = not known' }),
  })
  .strict()
  .openapi('PayrollHoursEmployee');

export const FilePayrollHoursRequestSchema = z
  .object({
    schemaVersion: z.literal(3),
    month,
    accountantId: z.string().uuid().openapi({ description: 'An `id` from GET …/payroll/accountants' }),
    employees: z.array(EmployeeHoursSchema).min(1).max(HOURS_LIMITS.employees),
  })
  .strict()
  .superRefine((body, ctx) => {
    const { start, end } = monthRange(body.month);
    const seen = new Set<string>();
    body.employees.forEach((e, i) => {
      const at = (...rest: string[]) => ['employees', i, ...rest];
      if (seen.has(e.employeeId.toLowerCase())) broken(ctx, at('employeeId'), 'REPEATED');
      seen.add(e.employeeId.toLowerCase());
      if (new Set(e.perDay.map((d) => d.date)).size !== e.perDay.length) broken(ctx, at('perDay', 'date'), 'REPEATED');
      if (e.perDay.some((d) => d.date < start || d.date > end)) broken(ctx, at('perDay', 'date'), 'OUTSIDE_MONTH');
      if (e.perDay.reduce((sum, d) => sum + d.minutes, 0) !== e.minutes) broken(ctx, at('perDay'), 'NOT_THE_TOTAL');
      const shifts = e.perDay.map((d) => (d.sessions ?? []).map((s) => ({ from: Date.parse(s.start), to: Date.parse(s.end) })));
      if (shifts.some((day) => day.some((s) => s.to <= s.from))) broken(ctx, at('perDay', 'sessions', 'end'), 'NOT_AFTER_START');
      if (shifts.some((day) => day.some((s, n) => n > 0 && s.from < day[n - 1]!.from))) broken(ctx, at('perDay', 'sessions', 'start'), 'NOT_IN_ORDER');
      if (e.sickPeriods.some((p) => p.from > end)) broken(ctx, at('sickPeriods', 'from'), 'OUTSIDE_MONTH');
      if (e.sickPeriods.some((p) => p.to !== null && p.to < p.from)) broken(ctx, at('sickPeriods', 'to'), 'BEFORE_FROM');
    });
  })
  .openapi('FilePayrollHoursRequest', { description: 'MUT-2431: approved months of hours for the accountant’s office. Unknown fields are refused, so a name, a reason or a salary can’t be sent by mistake.' });
export type FilePayrollHoursRequest = z.infer<typeof FilePayrollHoursRequestSchema>;

/** One employee's figures as sent, without who and which version. */
export function figuresOf({ employeeId: _id, version: _version, ...figures }: FilePayrollHoursRequest['employees'][number]): HoursFigures {
  void _id;
  void _version;
  return figures;
}

/** The place an issue names: the employee's index stays, a day's, shift's or period's goes, so no refusal says which day. */
function fieldOf(path: readonly PropertyKey[]): string {
  return path.filter((part, i) => typeof part !== 'number' || i === 1).map(String).join('.');
}
/** A field somebody could have named, as it may be repeated in an answer; anything else is left out. */
const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const MAX_ISSUES = 20;

/** The details of a body that doesn't fit: fields, codes and rules only. A validator's own message may repeat the value. */
export function hoursIssues(issues: ReadonlyArray<{ code?: string | undefined; path: readonly PropertyKey[]; params?: unknown; keys?: readonly string[] }>): { field: string; issues: Array<{ path: string; code: string; rule?: string }> } {
  const out: Array<{ path: string; code: string; rule?: string }> = [];
  for (const issue of issues) {
    const rule = (issue.params as { rule?: string } | undefined)?.rule;
    const base = fieldOf(issue.path);
    const paths = issue.code === 'unrecognized_keys' ? (issue.keys ?? []).filter((k) => FIELD_NAME.test(k)).map((k) => (base ? `${base}.${k}` : k)) : [base];
    for (const path of paths.length > 0 ? paths : [base]) {
      const made = { path, code: issue.code ?? 'custom', ...(rule ? { rule } : {}) };
      if (!out.some((o) => o.path === made.path && o.code === made.code && o.rule === made.rule)) out.push(made);
    }
    if (out.length >= MAX_ISSUES) break;
  }
  return { field: out[0]?.path ?? '', issues: out.slice(0, MAX_ISSUES) };
}

/** MUT-2575: one client's month as the accountant it was filed to reads it. */
export const HoursReadQuerySchema = z.object({ month });
const { employeeId: _employeeId, version: _version, ...figureFields } = EmployeeHoursSchema.shape;
const total = z.number().nullable().optional();
const PayrollHoursReadSchema = z
  .object({
    access: z.literal('full'),
    month: z.string(),
    items: z.array(
      z
        .object({
          employeeId: z.string().uuid().openapi({ description: 'As in GET …/payroll/employees, which has the name' }),
          filingId: z.string().uuid(),
          version: z.number().int(),
          figuresAt: z.string().datetime().openapi({ description: 'When this version arrived' }),
          payslipOutdated: z.boolean().openapi({ description: 'The month’s payslip is older than these hours: replace it' }),
          figures: z.object(figureFields).openapi('PayrollHoursFigures'),
          changed: z
            .object({
              days: total, minutes: total, vacationDays: total, vacationLeft: total, sickDays: total, sickLeft: total, unpaidLeaveDays: total, otherLeaveDays: total, paidHolidayDays: total,
              overtimeMinutes: figureFields.overtimeMinutes.optional(),
            })
            .nullable()
            .openapi({ description: 'The totals this version changed, each with the value it had; a null value was not known. Null: nothing changed since the first version this accountant had.' }),
        })
        .openapi('PayrollHoursReadItem'),
    ),
  })
  .openapi('PayrollHoursRead');
const PayrollHoursHiddenSchema = z.object({ access: z.literal('hidden'), month: z.string() }).openapi('PayrollHoursHidden');
export const PayrollHoursAnswerSchema = z.discriminatedUnion('access', [PayrollHoursReadSchema, PayrollHoursHiddenSchema]).openapi('PayrollHoursAnswer');

const profileParams = {
  provider: IntegrationProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }),
  profileId: z.string().uuid().openapi({ param: { name: 'profileId', in: 'path' }, description: 'The MTB3A profile the app maps its tenant to.' }),
};
export const HoursProfileParamSchema = z.object(profileParams);
export const HoursMonthParamSchema = z.object({ ...profileParams, month: month.openapi({ param: { name: 'month', in: 'path' } }) });
export const HoursFilingParamSchema = z.object({ ...profileParams, filingId: z.string().uuid().openapi({ param: { name: 'filingId', in: 'path' } }) });

export const PayrollAccountantListSchema = z
  .object({
    items: z.array(
      z.object({
        id: z.string().uuid().openapi({ description: 'The access the business gave; ended and given again, it is a new id' }),
        name: z.string().openapi({ description: 'The office’s, or the accountant’s own where there is no office' }),
        since: z.string().openapi({ example: '2026-10-04' }),
      }),
    ),
  })
  .openapi('PayrollAccountantList');

const HoursStateSchema = z.enum(HOURS_STATES).openapi('PayrollHoursState', { description: '`hours_filed`: no payslip yet. `payslip_filed`: a payslip whose file passed the scan. `paid`: that payslip’s expense says how it was paid.' });
export const PayrollHoursFiledSchema = z
  .object({
    month: z.string(),
    items: z.array(
      z.object({
        employeeId: z.string().uuid(),
        filingId: z.string().uuid().openapi({ description: 'Stays the same for the employee and month through every version' }),
        version: z.number().int(),
        outcome: z.enum(['filed', 'unchanged', 'replaced', 'moved']),
        state: HoursStateSchema,
      }),
    ),
  })
  .openapi('PayrollHoursFiled');

export const PayrollHoursFilingSchema = z
  .object({
    filingId: z.string().uuid(),
    employeeId: z.string().uuid(),
    month: z.string(),
    version: z.number().int().openapi({ description: 'The hours’ version' }),
    state: HoursStateSchema,
    stateVersion: z.number().int().openapi({ description: 'Only rises: keep the highest seen and ignore a lower one' }),
    accountantCurrent: z.boolean().openapi({ description: 'False: the accountant it was filed to no longer has access; file it again' }),
    payslipFiledAt: z.string().datetime().nullable(),
    payslipOutdated: z.boolean().openapi({ description: 'The payslip is older than the hours' }),
    paidOn: z.string().nullable().openapi({ example: '2026-12-09', description: 'The day on the expense' }),
    url: z.string().openapi({ description: 'The employee in MTB3A, for somebody who may see payroll there' }),
  })
  .openapi('PayrollHoursFiling');
export const PayrollHoursMonthSchema = z.object({ month: z.string(), items: z.array(PayrollHoursFilingSchema) }).openapi('PayrollHoursMonth');
