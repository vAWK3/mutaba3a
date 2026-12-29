import { getLocale } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import { currencyExponent, type Currency } from '../../../lib/utils';
import { offers } from '../../data/jurisdiction';
import { ApiError, apiErrorReason, type Employee, type EmployeeSummary, type HostedProfile, type Me, type PayrollChecklistItem, type PayslipReading } from '../../api/client';

/**
 * MUT-995 (epic MUT-989, ux.md §1-§5): the owner's Employees place, as pure rules so each is a unit test. Who gets the
 * place, the upload link's URL and state, how an item reads, and every refusal mapped to one message slot. The server
 * enforces all of it (ADR-395); this only hides what would be refused.
 */

/** The server's flag (`PAYROLL`) names itself on /v1/me for an owner of a business profile or an accountant with a grant. */
export const PAYROLL_FEATURE = 'payroll';

/**
 * Employees is the owner's (Basel, 2026-12-03): the profile's owner or co-owner, on a business profile, signed in, on a
 * server where PAYROLL is on. A firm's bookkeeper or submitter never gets it (the server answers 403).
 */
export function employeesOpen(me: { user?: { features?: readonly string[] } } & Partial<Pick<Me, 'profiles'>>, profile: Pick<HostedProfile, 'owned' | 'type' | 'isPersonalDefault' | 'role' | 'jurisdiction'>): boolean {
  const on = Array.isArray(me.user?.features) && me.user.features.includes(PAYROLL_FEATURE);
  const business = profile.type !== 'PERSONAL' && !profile.isPersonalDefault;
  const ownerRole = profile.role === null || profile.role === undefined || profile.role === 'OWNER';
  return on && business && profile.owned === true && ownerRole && offers(profile, 'PAYROLL');
}

/** The page's own search: `?employee=<id>` opens one employee's drawer, `?employee=new` the add form. */
export interface EmployeesSearch {
  employee?: string;
  /** MUT-1905: the review drawer, `<employeeId>:<versionId>` (form101Rules.parseReviewKey). */
  form101?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseEmployeesSearch(raw: Record<string, unknown>): EmployeesSearch {
  const value = raw.employee;
  const review = raw.form101;
  return {
    ...(typeof value === 'string' && (value === 'new' || UUID.test(value)) ? { employee: value } : {}),
    ...(typeof review === 'string' && /^[0-9a-f-]{36}:[0-9a-f-]{36}$/i.test(review) ? { form101: review } : {}),
  };
}

/** The page's drawer key, so opening a drawer touches nothing else in the URL. */
export const EMPLOYEE_DRAWER_KEYS = ['employee', 'form101'] as const;

/** The link an employee opens: the token travels in the fragment only, never a path or a query (ADR-396). */
export function uploadLinkUrl(origin: string, token: string): string {
  return `${origin}/u#${token}`;
}

export type LinkState = { state: 'none' } | { state: 'live'; expiresAt: string } | { state: 'expired'; expiresAt: string };

export function linkStateOf(link: Employee['uploadLink']): LinkState {
  if (!link) return { state: 'none' };
  return link.expired ? { state: 'expired', expiresAt: link.expiresAt } : { state: 'live', expiresAt: link.expiresAt };
}

/** An item is done once it holds a file or is set aside; the item rows say which one. */
export function itemDone(status: PayrollChecklistItem['status']): boolean {
  return status !== 'PENDING';
}

/** The row's actions by status: what the owner can press on it. */
export function itemActions(item: Pick<PayrollChecklistItem, 'status' | 'file'>): { upload: boolean; view: boolean; confirm: boolean; notNeeded: boolean; reopen: boolean } {
  const hasFile = item.file !== null;
  const ready = item.file?.scanStatus === 'CLEAN';
  return {
    upload: item.status !== 'NOT_APPLICABLE',
    view: hasFile && ready,
    confirm: item.status === 'UPLOADED',
    notNeeded: item.status === 'PENDING',
    reopen: item.status === 'CONFIRMED' || item.status === 'NOT_APPLICABLE',
  };
}

/** The list's progress cell: required items done out of required. */
export function progressOf(employee: Pick<EmployeeSummary, 'checklist'>): { done: number; total: number } {
  return { done: employee.checklist.done, total: employee.checklist.required };
}

/** Full name for a row or a title: first then last, as typed. */
export function fullName(employee: Pick<Employee, 'firstName' | 'lastName'>): string {
  return `${employee.firstName} ${employee.lastName}`.trim();
}

/** Left once the end day has passed: the server derives it (`status`); this is the same words for the list's order. */
export function sortEmployees<T extends Pick<EmployeeSummary, 'status' | 'firstName' | 'lastName'>>(rows: readonly T[], locale: string): T[] {
  return [...rows].sort((a, b) => (a.status === b.status ? 0 : a.status === 'ACTIVE' ? -1 : 1) || fullName(a).localeCompare(fullName(b), locale));
}

/** Where a refusal shows: a field of the form, or the drawer's banner (one table, so no screen decides an error twice). */
export type EmployeeFormError = { slot: 'idNumber'; key: 'invalid' | 'taken' } | { slot: 'banner'; key: 'unreachable' | 'refused' | 'limit' };

export function employeeErrorOf(error: unknown): EmployeeFormError {
  if (!(error instanceof ApiError)) return { slot: 'banner', key: 'unreachable' };
  const reason = apiErrorReason(error);
  if (reason === 'ID_NUMBER_INVALID') return { slot: 'idNumber', key: 'invalid' };
  if (reason === 'ID_NUMBER_TAKEN') return { slot: 'idNumber', key: 'taken' };
  if (error.status === 402) return { slot: 'banner', key: 'limit' };
  if (error.status === 0 || error.status >= 500) return { slot: 'banner', key: 'unreachable' };
  return { slot: 'banner', key: 'refused' };
}

/** The upload refusals a file can meet before or after the bytes go up. */
export function uploadErrorKey(error: unknown): 'type' | 'size' | 'unreachable' {
  if (error instanceof ApiError) {
    const reason = apiErrorReason(error);
    if (reason === 'MIME_TYPE_UNSUPPORTED') return 'type';
    if (reason === 'FILE_TOO_LARGE') return 'size';
  }
  return 'unreachable';
}

export const PAYROLL_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic'] as const;
export const PAYROLL_FILE_MAX_BYTES = 15 * 1024 * 1024;
export const PAYSLIP_FILE_MAX_BYTES = 5 * 1024 * 1024;

/** A picked file, checked before any request; null when it can go. */
export function fileProblem(file: Pick<File, 'type' | 'size'>, options: { types?: readonly string[]; maxBytes?: number } = {}): 'type' | 'size' | null {
  const types = options.types ?? PAYROLL_FILE_TYPES;
  if (!types.includes(file.type)) return 'type';
  if (file.size > (options.maxBytes ?? PAYROLL_FILE_MAX_BYTES)) return 'size';
  return null;
}

/** `YYYY-MM-DD` for a field, or null while it is not a whole date. */
export function isDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export interface EmployeeDraft {
  firstName: string;
  lastName: string;
  idNumber: string;
  position: string;
  startOn: string;
  endOn: string;
}

export const EMPTY_DRAFT: EmployeeDraft = { firstName: '', lastName: '', idNumber: '', position: '', startOn: '', endOn: '' };

export function draftOf(employee: Employee): EmployeeDraft {
  return {
    firstName: employee.firstName,
    lastName: employee.lastName,
    idNumber: employee.idNumber?.value ?? '',
    position: employee.position ?? '',
    startOn: employee.startOn,
    endOn: employee.endOn ?? '',
  };
}

/** Which fields are not fit to send yet (names and a start day are required; the ID is optional). */
export function draftProblems(draft: EmployeeDraft): Array<'firstName' | 'lastName' | 'startOn' | 'endOn'> {
  const problems: Array<'firstName' | 'lastName' | 'startOn' | 'endOn'> = [];
  if (!draft.firstName.trim()) problems.push('firstName');
  if (!draft.lastName.trim()) problems.push('lastName');
  if (!isDay(draft.startOn)) problems.push('startOn');
  if (draft.endOn && (!isDay(draft.endOn) || (isDay(draft.startOn) && draft.endOn < draft.startOn))) problems.push('endOn');
  return problems;
}

/** The create body: an empty optional field is left out, never sent as an empty string. */
export function createBodyOf(draft: EmployeeDraft) {
  return {
    firstName: draft.firstName.trim(),
    lastName: draft.lastName.trim(),
    startOn: draft.startOn,
    ...(draft.idNumber.trim() ? { idNumber: draft.idNumber.trim() } : {}),
    ...(draft.position.trim() ? { position: draft.position.trim() } : {}),
    ...(draft.endOn ? { endOn: draft.endOn } : {}),
  };
}

/** The update body: only what changed; a cleared optional field is null (the server's way to clear it). */
export function updateBodyOf(before: EmployeeDraft, after: EmployeeDraft) {
  const body: Record<string, string | null> = {};
  if (after.firstName.trim() !== before.firstName) body.firstName = after.firstName.trim();
  if (after.lastName.trim() !== before.lastName) body.lastName = after.lastName.trim();
  if (after.idNumber.trim() !== before.idNumber) body.idNumber = after.idNumber.trim() || null;
  if (after.position.trim() !== before.position) body.position = after.position.trim() || null;
  if (after.startOn !== before.startOn) body.startOn = after.startOn;
  if (after.endOn !== before.endOn) body.endOn = after.endOn || null;
  return body;
}

/** "November 2026" for a payroll month (`YYYY-MM`), in the viewer's language. */
export function monthLabel(month: string, language: Language): string {
  const [year, number] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, number - 1, 1)));
}

// ---- MUT-996: the accountant's Payroll ---------------------------------------------------------------------------

/**
 * The payroll month the accountant works on (ux.md §2, the server's own rule for the desk): the previous calendar month
 * until the 15th, then the current one, on Israel's calendar. `today` is `YYYY-MM-DD` in Asia/Jerusalem.
 */
export function payrollMonthOf(today: string): string {
  return today.slice(8, 10) >= '15' ? today.slice(0, 7) : shiftMonth(today.slice(0, 7), -1);
}

export const isPayrollMonth = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** Whether the employee was on the books on any day of `month` (the server's rule: started by its end, not ended before its start). */
export function activeInMonth(employee: Pick<EmployeeSummary, 'startOn' | 'endOn'>, month: string): boolean {
  const end = `${month}-31`;
  return employee.startOn <= end && (employee.endOn === null || employee.endOn >= `${month}-01`);
}

/** The month a month-status row sums up as "3/5", or null where the client has no employee that month. */
export function monthCount(row: { active: number; withPayslip: number } | undefined): { done: number; of: number } | null {
  return row && row.active > 0 ? { done: row.withPayslip, of: row.active } : null;
}

/** MUT-1575: of the filed payslips, how many have a salary expense that says how it was paid (the desk's month line). */
export function paidCount(row: { paid?: number | undefined } | undefined): number {
  return row?.paid ?? 0;
}

/** MUT-1575 (ADR-628): minor units as the plain decimal an amount field holds ("725000" ILS becomes "7250.00"). */
export function minorToAmountText(minor: string, currency: Currency): string {
  const exponent = currencyExponent(currency);
  const digits = minor.replace(/^0+(?=\d)/, '').padStart(exponent + 1, '0');
  return `${digits.slice(0, digits.length - exponent)}.${digits.slice(digits.length - exponent)}`;
}

/** MUT-1575: the day a payslip's expense is dated: the month's last day, or today when the month has not ended. */
export function salaryExpenseDate(month: string, today: string): string {
  const day = new Date(`${month}-01T00:00:00Z`);
  day.setUTCMonth(day.getUTCMonth() + 1, 0);
  const last = day.toISOString().slice(0, 10);
  return last < today ? last : today;
}

/**
 * MUT-1575: what the confirm step starts from: the read amount (only when one figure was read), the first matching
 * expense (only while the amount still is the read one), and whether to warn that the month or the name differ.
 */
export function salaryStart(reading: Pick<PayslipReading, 'status' | 'netMinor' | 'currency' | 'candidates' | 'monthAgrees' | 'employeeAgrees'> | null) {
  const amount = reading?.status === 'READ' && reading.netMinor ? minorToAmountText(reading.netMinor, reading.currency as Currency) : '';
  return { amount, attachTo: reading?.candidates[0]?.expenseId ?? null, check: reading?.monthAgrees === false || reading?.employeeAgrees === false };
}

/** The candidates the person may still attach to: only while the typed amount is the read one. */
export function candidatesFor(reading: Pick<PayslipReading, 'netMinor' | 'currency' | 'candidates'> | null, amountText: string): PayslipReading['candidates'] {
  if (!reading?.netMinor) return [];
  return minorToAmountText(reading.netMinor, reading.currency as Currency) === normalizeAmountText(amountText, reading.currency as Currency) ? reading.candidates : [];
}

/** "7,250", "7250.5" and "7250.50" are one amount: the typed text as the plain decimal, or '' when it isn't one. */
export function normalizeAmountText(text: string, currency: Currency): string {
  const clean = text.trim().replace(/[,\s]/g, '');
  const m = /^(\d+)(?:\.(\d+))?$/.exec(clean);
  if (!m) return '';
  const exponent = currencyExponent(currency);
  const fraction = (m[2] ?? '').padEnd(exponent, '0');
  if (fraction.length > exponent) return '';
  return `${m[1]!.replace(/^0+(?=\d)/, '')}.${fraction}`;
}

/** The payslip of `month` among an employee's payslips, or undefined (a live one: the list holds live files only). */
export function payslipOfMonth<T extends { month: string }>(payslips: readonly T[] | undefined, month: string): T | undefined {
  return payslips?.find((p) => p.month === month);
}

/** A month field's next or previous month, for the month stepper. */
export function shiftMonth(month: string, by: number): string {
  const day = new Date(`${month}-01T00:00:00Z`);
  day.setUTCMonth(day.getUTCMonth() + by);
  return day.toISOString().slice(0, 7);
}

/** "November" for a payroll month, the desk column's short header. */
export function monthName(month: string, language: Language): string {
  const [year, number] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(getLocale(language), { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, number - 1, 1)));
}
