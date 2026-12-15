import { describe, expect, it } from 'vitest';
import { ApiError, type Employee } from '../../../api/client';
import {
  EMPTY_DRAFT,
  candidatesFor,
  minorToAmountText,
  normalizeAmountText,
  paidCount,
  salaryExpenseDate,
  salaryStart,
  createBodyOf,
  draftOf,
  draftProblems,
  employeeErrorOf,
  employeesOpen,
  fileProblem,
  itemActions,
  linkStateOf,
  monthLabel,
  parseEmployeesSearch,
  sortEmployees,
  updateBodyOf,
  uploadLinkUrl,
  activeInMonth,
  monthCount,
  payrollMonthOf,
  shiftMonth,
} from '../employeeRules';

const ON = { user: { features: ['payroll'] } };
const owner = { owned: true, type: 'BUSINESS' as const, isPersonalDefault: false, role: null };

describe('who gets Employees (MUT-995, ADR-395)', () => {
  it('the owner of a business profile, signed in, with PAYROLL on', () => {
    expect(employeesOpen(ON, owner, false)).toBe(true);
    expect(employeesOpen(ON, { ...owner, role: 'OWNER' }, false)).toBe(true);
  });
  it.each([
    ['PAYROLL off', { user: { features: [] } }, owner, false],
    ['signed out', ON, owner, true],
    ['a personal profile', ON, { ...owner, type: 'PERSONAL' as const }, false],
    ['the personal default', ON, { ...owner, isPersonalDefault: true }, false],
    ['not the owner (an accountant reading)', ON, { ...owner, owned: false }, false],
    ['a firm bookkeeper', ON, { ...owner, role: 'BOOKKEEPER' as const }, false],
    ['a firm submitter', ON, { ...owner, role: 'SUBMITTER' as const }, false],
  ])('not for %s', (_name, me, profile, local) => {
    expect(employeesOpen(me, profile, local)).toBe(false);
  });
});

describe('the page search and the upload link', () => {
  it('keeps only a uuid or "new"', () => {
    expect(parseEmployeesSearch({ employee: 'new' })).toEqual({ employee: 'new' });
    expect(parseEmployeesSearch({ employee: '11111111-1111-4111-8111-111111111111' })).toEqual({ employee: '11111111-1111-4111-8111-111111111111' });
    expect(parseEmployeesSearch({ employee: '../etc' })).toEqual({});
    expect(parseEmployeesSearch({})).toEqual({});
  });
  it('puts the token in the fragment, never a path or a query', () => {
    const url = uploadLinkUrl('https://portal.example.test', 'tok_abc');
    expect(url).toBe('https://portal.example.test/u#tok_abc');
    expect(new URL(url).search).toBe('');
    expect(new URL(url).pathname).toBe('/u');
  });
  it('reads the link state from the employee', () => {
    expect(linkStateOf(null)).toEqual({ state: 'none' });
    const link = { createdAt: 'x', expiresAt: '2026-12-17T10:00:00.000Z', expired: false, uploadsCount: 0, lastUsedAt: null, createdByUserId: null };
    expect(linkStateOf(link)).toEqual({ state: 'live', expiresAt: link.expiresAt });
    expect(linkStateOf({ ...link, expired: true })).toEqual({ state: 'expired', expiresAt: link.expiresAt });
  });
});

describe('an item and its actions', () => {
  const file = (scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED') => ({ id: 'f', filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1, scanStatus, uploadedAt: null });
  it('a missing item can be uploaded or set aside', () => {
    expect(itemActions({ status: 'PENDING', file: null })).toEqual({ upload: true, view: false, confirm: false, notNeeded: true, reopen: false });
  });
  it('a received file is viewed only once clean, and confirmed', () => {
    expect(itemActions({ status: 'UPLOADED', file: file('CLEAN') })).toMatchObject({ view: true, confirm: true, notNeeded: false });
    expect(itemActions({ status: 'UPLOADED', file: file('PENDING') }).view).toBe(false);
    expect(itemActions({ status: 'UPLOADED', file: file('INFECTED') }).view).toBe(false);
  });
  it('a confirmed or not-needed item reopens; a not-needed one takes no upload', () => {
    expect(itemActions({ status: 'CONFIRMED', file: file('CLEAN') }).reopen).toBe(true);
    expect(itemActions({ status: 'NOT_APPLICABLE', file: null })).toMatchObject({ upload: false, reopen: true });
  });
  it('checks a file before any request', () => {
    expect(fileProblem({ type: 'application/pdf', size: 1000 })).toBeNull();
    expect(fileProblem({ type: 'image/heic', size: 1000 })).toBeNull();
    expect(fileProblem({ type: 'text/plain', size: 10 })).toBe('type');
    expect(fileProblem({ type: 'application/pdf', size: 16 * 1024 * 1024 })).toBe('size');
    expect(fileProblem({ type: 'application/pdf', size: 6 * 1024 * 1024 }, { types: ['application/pdf'], maxBytes: 5 * 1024 * 1024 })).toBe('size');
  });
});

describe('the form', () => {
  const draft = { ...EMPTY_DRAFT, firstName: ' Rana ', lastName: 'Haddad', startOn: '2026-11-01' };
  it('needs names and a start day; the ID and position are optional', () => {
    expect(draftProblems(EMPTY_DRAFT)).toEqual(['firstName', 'lastName', 'startOn']);
    expect(draftProblems(draft)).toEqual([]);
  });
  it('refuses an end before the start', () => {
    expect(draftProblems({ ...draft, endOn: '2026-10-31' })).toEqual(['endOn']);
    expect(draftProblems({ ...draft, endOn: '2026-11-01' })).toEqual([]);
  });
  it('leaves an empty optional field out of the create body', () => {
    expect(createBodyOf(draft)).toEqual({ firstName: 'Rana', lastName: 'Haddad', startOn: '2026-11-01' });
    expect(createBodyOf({ ...draft, idNumber: ' 123 ', position: 'Cook', endOn: '2026-12-01' })).toEqual({ firstName: 'Rana', lastName: 'Haddad', startOn: '2026-11-01', idNumber: '123', position: 'Cook', endOn: '2026-12-01' });
  });
  it('sends only what changed, and a cleared field as null', () => {
    const employee = { firstName: 'Rana', lastName: 'Haddad', idNumber: { type: 'IL_ID', value: '000000018' }, position: 'Cook', startOn: '2026-11-01', endOn: null } as unknown as Employee;
    const before = draftOf(employee);
    expect(updateBodyOf(before, before)).toEqual({});
    expect(updateBodyOf(before, { ...before, position: '', endOn: '2026-12-01' })).toEqual({ position: null, endOn: '2026-12-01' });
    expect(updateBodyOf({ ...before, endOn: '2026-12-01' }, { ...before, endOn: '' })).toEqual({ endOn: null });
  });
});

describe('refusals', () => {
  const refused = (status: number, reason?: string) => new ApiError(status, status === 409 ? 'CONFLICT' : 'VALIDATION_FAILED', 'x', reason ? { reason } : null);
  it('maps an ID refusal to the ID field and everything else to the banner', () => {
    expect(employeeErrorOf(refused(422, 'ID_NUMBER_INVALID'))).toEqual({ slot: 'idNumber', key: 'invalid' });
    expect(employeeErrorOf(refused(409, 'ID_NUMBER_TAKEN'))).toEqual({ slot: 'idNumber', key: 'taken' });
    expect(employeeErrorOf(refused(402))).toEqual({ slot: 'banner', key: 'limit' });
    expect(employeeErrorOf(refused(422))).toEqual({ slot: 'banner', key: 'refused' });
    expect(employeeErrorOf(new ApiError(0, 'NETWORK', 'x'))).toEqual({ slot: 'banner', key: 'unreachable' });
    expect(employeeErrorOf(new Error('boom'))).toEqual({ slot: 'banner', key: 'unreachable' });
  });
});

describe('the list', () => {
  it('puts active people first, then by name', () => {
    const row = (firstName: string, status: 'ACTIVE' | 'LEFT') => ({ firstName, lastName: 'X', status });
    expect(sortEmployees([row('Zed', 'ACTIVE'), row('Amal', 'LEFT'), row('Bashir', 'ACTIVE')], 'en').map((r) => r.firstName)).toEqual(['Bashir', 'Zed', 'Amal']);
  });
  it('names a payroll month in the viewer\'s language', () => {
    expect(monthLabel('2026-11', 'en')).toBe('November 2026');
    expect(monthLabel('2026-11', 'ar')).toMatch(/2026|٢٠٢٦/);
  });
});

describe('the accountant\'s payroll month (MUT-996)', () => {
  it('is the previous month until the 15th, then the current one', () => {
    expect(payrollMonthOf('2026-12-03')).toBe('2026-11');
    expect(payrollMonthOf('2026-12-14')).toBe('2026-11');
    expect(payrollMonthOf('2026-12-15')).toBe('2026-12');
    expect(payrollMonthOf('2026-01-02')).toBe('2025-12');
  });
  it('knows who was on the books in a month', () => {
    expect(activeInMonth({ startOn: '2026-11-30', endOn: null }, '2026-11')).toBe(true);
    expect(activeInMonth({ startOn: '2026-12-01', endOn: null }, '2026-11')).toBe(false);
    expect(activeInMonth({ startOn: '2026-01-01', endOn: '2026-10-31' }, '2026-11')).toBe(false);
    expect(activeInMonth({ startOn: '2026-01-01', endOn: '2026-11-01' }, '2026-11')).toBe(true);
  });
  it('sums a desk row as filed of active, or nothing where there is no employee', () => {
    expect(monthCount({ active: 5, withPayslip: 3 })).toEqual({ done: 3, of: 5 });
    expect(monthCount({ active: 0, withPayslip: 0 })).toBeNull();
    expect(monthCount(undefined)).toBeNull();
  });
  it('steps a month across a year', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2025-12', 1)).toBe('2026-01');
    expect(shiftMonth('2026-11', 0)).toBe('2026-11');
  });
});

describe('MUT-1575: the salary step\'s rules', () => {
  it('minor units become the plain decimal an amount field holds', () => {
    expect(minorToAmountText('725000', 'ILS')).toBe('7250.00');
    expect(minorToAmountText('5', 'ILS')).toBe('0.05');
    expect(minorToAmountText('7250500', 'JOD')).toBe('7250.500');
  });

  it('typed amounts compare as one amount: separators, decimals, and what is not an amount', () => {
    expect(normalizeAmountText('7,250', 'ILS')).toBe('7250.00');
    expect(normalizeAmountText('7250.5', 'ILS')).toBe('7250.50');
    expect(normalizeAmountText(' 7250.50 ', 'ILS')).toBe('7250.50');
    expect(normalizeAmountText('7250.505', 'ILS')).toBe('');
    expect(normalizeAmountText('abc', 'ILS')).toBe('');
    expect(normalizeAmountText('', 'ILS')).toBe('');
  });

  it('the expense is dated the last day of the month, or today when the month has not ended', () => {
    expect(salaryExpenseDate('2026-11', '2026-12-03')).toBe('2026-11-30');
    expect(salaryExpenseDate('2026-02', '2026-12-03')).toBe('2026-02-28');
    expect(salaryExpenseDate('2026-12', '2026-12-03')).toBe('2026-12-03');
  });

  it('starts from the read amount only when one figure was read, and from the first match', () => {
    const base = { currency: 'ILS', candidates: [{ expenseId: 'e1', occurredOn: '2026-11-28' }], monthAgrees: true, employeeAgrees: true };
    expect(salaryStart({ ...base, status: 'READ', netMinor: '725000' })).toEqual({ amount: '7250.00', attachTo: 'e1', check: false });
    expect(salaryStart({ ...base, status: 'UNSURE', netMinor: null, candidates: [] })).toEqual({ amount: '', attachTo: null, check: false });
    expect(salaryStart({ ...base, status: 'READ', netMinor: '1', monthAgrees: false, candidates: [] }).check).toBe(true);
    expect(salaryStart(null)).toEqual({ amount: '', attachTo: null, check: false });
  });

  it('matches are offered only while the amount is the read one', () => {
    const reading = { netMinor: '725000', currency: 'ILS', candidates: [{ expenseId: 'e1', occurredOn: '2026-11-28' }] };
    expect(candidatesFor(reading, '7,250.00')).toHaveLength(1);
    expect(candidatesFor(reading, '7250')).toHaveLength(1);
    expect(candidatesFor(reading, '7300')).toEqual([]);
    expect(candidatesFor({ ...reading, netMinor: null }, '7250')).toEqual([]);
    expect(candidatesFor(null, '7250')).toEqual([]);
  });

  it('the desk\'s paid count is zero where the server sent none', () => {
    expect(paidCount({ paid: 2 })).toBe(2);
    expect(paidCount(undefined)).toBe(0);
  });
});
