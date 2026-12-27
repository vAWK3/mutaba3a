import type { Page, Request, Route } from '@playwright/test';
import { OFFICE_A, meBody, openSignedInPortal, type StubProfile } from './portal';
import { category } from './portalApi';

/**
 * MUT-995 (epic MUT-989, ADR-395/396): an in-memory payroll API for the owner's Employees (and, later, the accountant's
 * Payroll and the employee's upload page): the answers MUT-992 to MUT-994's routes give, and every /v1 call logged.
 * Signed-URL uploads and downloads go to a stub storage host the page's `fetch` and `window.open` reach. Nothing reaches
 * a real server. Names and ID numbers here are fixtures, never real people.
 */

export const BUSINESS = OFFICE_A;
export const STORAGE = 'https://files.qa.test';
const DAY = 86_400_000;

type Status = 'PENDING' | 'UPLOADED' | 'CONFIRMED' | 'NOT_APPLICABLE';
export interface StubItem {
  key: string;
  group: 'START' | 'LEAVING';
  required: boolean;
  name: string;
  status: Status;
  file: { id: string; filename: string; scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED' } | null;
  byUserId: string | null;
}
export interface StubEmployee {
  id: string;
  firstName: string;
  lastName: string;
  idNumber: string | null;
  position: string | null;
  startOn: string;
  endOn: string | null;
  items: StubItem[];
  linkExpiresAt: string | null;
  payslips: Array<{ id: string; month: string; scanStatus: 'PENDING' | 'CLEAN'; expenseId?: string }>;
}

const START_ITEMS: Array<[string, string, boolean]> = [
  ['il.id_card', 'ID card with appendix', true],
  ['il.form101', 'Form 101', true],
  ['il.bank_letter', 'Bank account letter', true],
  ['il.contract', 'Employment contract or terms notice', true],
];
const LEAVING_ITEMS: Array<[string, string, boolean]> = [
  ['il.notice', 'Notice of leaving or dismissal', true],
  ['il.form161', 'Form 161', true],
];

export function item(key: string, name: string, required: boolean, group: 'START' | 'LEAVING' = 'START', status: Status = 'PENDING'): StubItem {
  return { key, group, required, name, status, file: status === 'UPLOADED' || status === 'CONFIRMED' ? { id: `file-${key}`, filename: 'scan.pdf', scanStatus: 'CLEAN' } : null, byUserId: null };
}

let nextId = 1;
export function employee(over: Partial<StubEmployee> = {}): StubEmployee {
  const id = over.id ?? `e0000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`;
  return {
    id,
    firstName: 'Samer',
    lastName: 'Haddad',
    idNumber: '000000018',
    position: 'Cook',
    startOn: '2026-11-01',
    endOn: null,
    items: START_ITEMS.map(([key, name, required]) => item(key, name, required)),
    linkExpiresAt: null,
    payslips: [],
    ...over,
  };
}

export const SAMER = employee({ id: 'e0000000-0000-4000-8000-00000000000a', items: [item('il.id_card', 'ID card with appendix', true, 'START', 'UPLOADED'), ...START_ITEMS.slice(1).map(([k, n, r]) => item(k, n, r))] });
export const LEILA = employee({ id: 'e0000000-0000-4000-8000-00000000000b', firstName: 'Leila', lastName: 'Nasser', idNumber: null, position: 'Cashier', payslips: [{ id: 'p-leila-10', month: '2026-10', scanStatus: 'CLEAN' }] });

/** MUT-2576: one employee's month as an HR app filed it to the accountant; `outdated`: the payslip is older than it. */
export interface StubHours {
  employeeId: string;
  month: string;
  figures: Record<string, unknown>;
  changed?: Record<string, unknown> | null;
  outdated?: boolean;
}

/** A plain month (20 days, 168:30) with whatever a spec changes. Fixtures, never a real person's hours. */
export function stubHours(employeeId: string, month: string, figures: Record<string, unknown> = {}, over: Partial<StubHours> = {}): StubHours {
  return {
    employeeId,
    month,
    figures: { amended: false, days: 20, minutes: 10110, perDay: [], overtimeMinutes: { band1: 0, band2: 0, rest: 0 }, vacationDays: 0, vacationLeft: 7.5, sickDays: 0, sickLeft: 40, sickPeriods: [], unpaidLeaveDays: 0, otherLeaveDays: 0, paidHolidayDays: 0, ...figures },
    ...over,
  };
}

export interface Logged {
  method: string;
  path: string;
  body: Record<string, unknown> | null;
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const error = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);

export interface PayrollOptions {
  employees?: StubEmployee[];
  /** The profile the owner opens: a business they own, by default. */
  profile?: Partial<StubProfile>;
  features?: string[];
  /** MUT-1575: what the payslip read answers (default: net pay 7,250.00 for November 2026, no matching expense). */
  reading?: Record<string, unknown>;
  /** MUT-2576: the months filed to the accountant (GET /v1/clients/{id}/payroll/hours); none by default. */
  hours?: StubHours[];
  /** MUT-2576: the accountant also has a role in the business: the hours read answers `hidden`. */
  hoursHidden?: boolean;
}

/** MUT-1575: an expense the stub holds: made by POST /v1/expenses, or seeded as the Salaries expense a payslip matches. */
export interface StubExpense {
  id: string;
  amount: string;
  occurredOn: string;
  paidWith: string | null;
}
export const SALARIES_CATEGORY = 'c0000000-0000-4000-8000-0000000000a1';

export class PayrollApi {
  readonly log: Logged[] = [];
  readonly uploads: Array<{ url: string; type: string | undefined }> = [];
  employees: StubEmployee[];
  /** MUT-1575: the expenses created through the stub (and any seeded one). */
  expenses: StubExpense[] = [];
  private token = 'k'.repeat(43);
  /** The payroll month the desk's status answers when none is asked: the accountant's own rule (previous month until the 15th). */
  deskMonth = '2026-11';
  /** The client the desk's month status names (the accountant's client book). */
  clientId = BUSINESS;
  /** MUT-2576: the filed hours; a payslip filed for the month brings its employee's up to date. */
  hours: StubHours[];

  constructor(private readonly options: PayrollOptions = {}) {
    this.employees = (options.employees ?? [SAMER, LEILA]).map((e) => structuredClone(e));
    this.hours = structuredClone(options.hours ?? []);
  }

  /** MUT-2576: Waiting's rows, as the server derives them: a month with an employee whose payslip is missing or older. */
  hoursWaiting(): Array<{ month: string; employees: number }> {
    const open = this.hours.filter((h) => h.outdated || !this.employees.find((e) => e.id === h.employeeId)?.payslips.some((p) => p.month === h.month));
    return [...new Set(open.map((h) => h.month))].map((month) => ({ month, employees: open.filter((h) => h.month === month).length }));
  }

  calls(method: string, path: string): Logged[] {
    return this.log.filter((call) => call.method === method && call.path === path);
  }

  private profiles(): StubProfile[] {
    return [{ id: BUSINESS, name: 'Café Nour', type: 'BUSINESS', owned: true, writerOfRecord: null, ...this.options.profile }];
  }

  async open(page: Page, path: string, language: 'en' | 'ar' | 'he' = 'en') {
    await this.routeStorage(page);
    return openSignedInPortal(page, { profiles: this.profiles(), language, path, handle: (route, request, url) => this.handle(route, request, url, language) });
  }

  private async handle(route: Route, request: Request, url: URL, language: 'en' | 'ar' | 'he'): Promise<boolean> {
    let body: Record<string, unknown> | null = null;
    try {
      body = request.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    const method = request.method();
    const path = url.pathname;
    this.log.push({ method, path, body });
    // The profile page asks issuing's setup (MUT-1853's Business details mark): nothing missing, so no mark.
    const setup = method === 'GET' && path === '/v1/issuing/setup' ? json({ missing: [], taxIdentityFields: [], introSeen: true }) : null;
    const answer = path === '/v1/me' ? this.me(language) : (setup ?? this.respond(method, path, url, body));
    if (!answer) return false;
    await route.fulfill(answer);
    return true;
  }

  private me(language: 'en' | 'ar' | 'he') {
    const me = meBody(this.profiles(), language);
    return json({ ...me, user: { ...me.user, features: this.options.features ?? ['payroll'] } });
  }

  private salaryOf(p: { expenseId?: string }) {
    const expense = this.expenses.find((x) => x.id === p.expenseId);
    return p.expenseId ? { expenseId: p.expenseId, paid: expense ? expense.paidWith !== null : false } : null;
  }

  private view(e: StubEmployee) {
    const hasLeaving = e.endOn !== null;
    const items = [...e.items.filter((i) => i.group === 'START'), ...(hasLeaving ? e.items.filter((i) => i.group === 'LEAVING') : [])];
    return { ...e, items, hasLeaving };
  }

  private itemBody(i: StubItem) {
    return {
      key: i.key,
      group: i.group,
      required: i.required,
      names: { ar: i.name, en: i.name, he: i.name },
      status: i.status,
      file: i.file ? { id: i.file.id, filename: i.file.filename, mimeType: 'application/pdf', sizeBytes: 1000, scanStatus: i.file.scanStatus, uploadedAt: new Date().toISOString() } : null,
      statusByUserId: i.byUserId,
      statusAt: null,
    };
  }

  private summary(e: StubEmployee) {
    const v = this.view(e);
    const required = v.items.filter((i) => i.required);
    return {
      id: e.id,
      firstName: e.firstName,
      lastName: e.lastName,
      idNumberLast4: e.idNumber ? e.idNumber.slice(-4) : null,
      position: e.position,
      startOn: e.startOn,
      endOn: e.endOn,
      status: e.endOn && e.endOn < new Date().toISOString().slice(0, 10) ? 'LEFT' : 'ACTIVE',
      jurisdiction: 'IL',
      createdByUserId: null,
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: new Date().toISOString(),
      checklist: { required: required.length, done: required.filter((i) => i.status !== 'PENDING').length },
    };
  }

  private full(e: StubEmployee) {
    return {
      ...this.summary(e),
      idNumber: e.idNumber ? { type: 'IL_ID', value: e.idNumber } : null,
      items: this.view(e).items.map((i) => this.itemBody(i)),
      uploadLink: e.linkExpiresAt ? { createdAt: new Date().toISOString(), expiresAt: e.linkExpiresAt, expired: false, uploadsCount: 0, lastUsedAt: null, createdByUserId: null } : null,
    };
  }

  /**
   * The payroll routes of both doors (`/v1/profiles/{id}/payroll` and `/v1/clients/{id}/payroll`), the desk's month status
   * and the accountant's payslip filing; null = not a payroll route. Also handed to ClientBooksApi's `extend`.
   */
  respond(method: string, path: string, url: URL, body: Record<string, unknown> | null) {
    if (method === 'GET' && path === '/v1/clients/payroll/month-status') {
      const month = url.searchParams.get('month') ?? this.deskMonth;
      const active = this.employees.filter((e) => e.startOn <= `${month}-31` && (e.endOn === null || e.endOn >= `${month}-01`));
      return json({ month, items: [{ profileId: this.clientId, active: active.length, withPayslip: active.filter((e) => e.payslips.some((p) => p.month === month)).length, paid: active.filter((e) => e.payslips.some((p) => p.month === month && this.salaryOf(p)?.paid)).length }] });
    }
    // MUT-1575: the Salaries category and the expense the salary step makes (the ordinary expense route, Idempotency-Key per payslip).
    if (method === 'GET' && path === '/v1/expense-categories') return json({ items: [{ ...category(1, 'Salaries'), id: SALARIES_CATEGORY, presetKey: 'salaries' }] });
    if (method === 'POST' && path === '/v1/expenses') {
      const created: StubExpense = { id: `x0000000-0000-4000-8000-${String(this.expenses.length + 1).padStart(12, '0')}`, amount: String(body?.amount), occurredOn: String(body?.occurredOn), paidWith: (body?.paidWith as string | undefined) ?? null };
      this.expenses.push(created);
      return json({ id: created.id, amountMinor: created.amount.replace('.', ''), currency: 'ILS', occurredOn: created.occurredOn, paidWith: created.paidWith }, 201);
    }
    const m = /^\/v1\/(?:profiles|clients)\/[^/]+\/payroll(.*)$/.exec(path);
    if (!m) return null;
    const rest = m[1];
    if (rest === '/hours' && method === 'GET' && path.startsWith('/v1/clients/')) {
      const month = url.searchParams.get('month') ?? '';
      if (this.options.hoursHidden) return json({ access: 'hidden', month });
      const items = this.hours.filter((h) => h.month === month).map((h) => ({ employeeId: h.employeeId, filingId: `f-${h.employeeId}`, version: h.changed ? 2 : 1, figuresAt: `${month}-28T09:00:00.000Z`, payslipOutdated: h.outdated ?? false, figures: h.figures, changed: h.changed ?? null }));
      return json({ access: 'full', month, items });
    }
    if (rest === '/employees' && method === 'GET') return json({ items: this.employees.map((e) => this.summary(e)) });
    if (rest === '/employees' && method === 'POST') {
      const id = String(body?.idNumber ?? '');
      if (id === '123') return error(422, 'VALIDATION_FAILED', { reason: 'ID_NUMBER_INVALID' });
      const created = employee({ firstName: String(body?.firstName), lastName: String(body?.lastName), idNumber: id || null, position: (body?.position as string) ?? null, startOn: String(body?.startOn), endOn: (body?.endOn as string) ?? null });
      if (created.endOn) created.items.push(...LEAVING_ITEMS.map(([k, n, r]) => item(k, n, r, 'LEAVING')));
      this.employees.push(created);
      return json({ ...this.full(created), idNumber: null }, 201);
    }
    const one = /^\/employees\/([^/]+)(\/.*)?$/.exec(rest);
    if (!one) return null;
    const e = this.employees.find((x) => x.id === one[1]);
    if (!e) return error(404, 'NOT_FOUND');
    const tail = one[2] ?? '';
    if (tail === '' && method === 'GET') return json(this.full(e));
    if (tail === '' && method === 'PATCH') {
      for (const key of ['firstName', 'lastName', 'idNumber', 'position', 'startOn'] as const) if (body && key in body) (e as unknown as Record<string, unknown>)[key] = body[key];
      if (body && 'endOn' in body) {
        const before = e.endOn;
        e.endOn = (body.endOn as string | null) ?? null;
        if (e.endOn && !before && !e.items.some((i) => i.group === 'LEAVING')) e.items.push(...LEAVING_ITEMS.map(([k, n, r]) => item(k, n, r, 'LEAVING')));
      }
      return json({ ...this.full(e), idNumber: null });
    }
    const itemRoute = /^\/items\/([^/]+)(\/.*)?$/.exec(tail);
    if (itemRoute) {
      const it = e.items.find((i) => i.key === itemRoute[1]);
      if (!it) return error(404, 'NOT_FOUND');
      const sub = itemRoute[2] ?? '';
      if (sub === '' && method === 'PATCH') {
        const status = body?.status as Status;
        if (status === 'CONFIRMED' && !it.file) return error(409, 'CONFLICT', { reason: 'NO_FILE' });
        it.status = status === 'PENDING' ? (it.file ? 'UPLOADED' : 'PENDING') : status;
        return json(this.itemBody(it));
      }
      if (sub === '/uploads' && method === 'POST') return json({ fileId: `file-${it.key}-${this.log.length}`, upload: { url: `${STORAGE}/put/${it.key}`, method: 'PUT', headers: { 'Content-Type': String(body?.mimeType) }, expiresAt: new Date(Date.now() + 600_000).toISOString() } }, 201);
      const done = /^\/uploads\/([^/]+)\/complete$/.exec(sub);
      if (done && method === 'POST') {
        it.file = { id: done[1], filename: 'scan.pdf', scanStatus: 'CLEAN' };
        it.status = 'UPLOADED';
        return json(this.itemBody(it));
      }
      if (sub === '/download' && method === 'GET') return json({ url: `${STORAGE}/get/${it.key}.pdf`, expiresAt: new Date(Date.now() + 60_000).toISOString(), filename: 'scan.pdf', mimeType: 'application/pdf' });
    }
    if (tail === '/upload-link' && method === 'POST') {
      e.linkExpiresAt = new Date(Date.now() + 14 * DAY).toISOString();
      return json({ token: this.token, expiresAt: e.linkExpiresAt }, 201);
    }
    if (tail === '/upload-link' && method === 'DELETE') {
      e.linkExpiresAt = null;
      return { status: 204, body: '' };
    }
    if (tail === '/payslips' && method === 'GET') return json({ items: e.payslips.map((p) => ({ id: p.id, employeeId: e.id, month: p.month, filename: 'payslip.pdf', sizeBytes: 5000, scanStatus: p.scanStatus, uploadedAt: '2026-11-05T10:00:00.000Z', salary: this.salaryOf(p), uploadedByUserId: null })) });
    const payslip = /^\/payslips\/([^/]+)\/download$/.exec(tail);
    if (tail === '/payslips' && method === 'POST') {
      const fileId = `f0000000-0000-4000-8000-${String(this.log.length).padStart(12, '0')}`;
      return json({ fileId, upload: { url: `${STORAGE}/put/payslip-${fileId}`, method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: new Date(Date.now() + 600_000).toISOString() } }, 201);
    }
    const slipDone = /^\/payslips\/([^/]+)\/complete$/.exec(tail);
    if (slipDone && method === 'POST') {
      const month = String(body?.month);
      e.payslips = [...e.payslips.filter((p) => p.month !== month), { id: slipDone[1], month, scanStatus: 'CLEAN' }];
      for (const h of this.hours) if (h.employeeId === e.id && h.month === month) h.outdated = false;
      return json({ id: slipDone[1], employeeId: e.id, month, filename: 'payslip.pdf', sizeBytes: 5000, scanStatus: 'CLEAN', uploadedAt: new Date().toISOString(), uploadedByUserId: null, salary: null });
    }
    const slipRead = /^\/payslips\/([^/]+)\/read$/.exec(tail);
    if (slipRead && method === 'POST') return json(this.options.reading ?? { status: 'READ', netMinor: '725000', currency: 'ILS', readMonth: '2026-11', monthAgrees: true, employeeAgrees: true, candidates: [] });
    const slipLink = /^\/payslips\/([^/]+)\/expense$/.exec(tail);
    if (slipLink && method === 'PUT') {
      const slip = e.payslips.find((p) => p.id === slipLink[1]);
      if (!slip) return error(404, 'NOT_FOUND');
      slip.expenseId = String(body?.expenseId);
      return json({ id: slip.id, employeeId: e.id, month: slip.month, filename: 'payslip.pdf', sizeBytes: 5000, scanStatus: slip.scanStatus, uploadedAt: '2026-11-05T10:00:00.000Z', uploadedByUserId: null, salary: this.salaryOf(slip) });
    }
    const slipGone = /^\/payslips\/([^/]+)$/.exec(tail);
    if (slipGone && method === 'DELETE') {
      e.payslips = e.payslips.filter((p) => p.id !== slipGone[1]);
      return { status: 204, body: '' };
    }
    if (payslip && method === 'GET') return json({ url: `${STORAGE}/get/${payslip[1]}.pdf`, expiresAt: new Date(Date.now() + 60_000).toISOString(), filename: 'payslip.pdf', mimeType: 'application/pdf' });
    return null;
  }

  /** The stub storage host the signed URLs point at: accepts the PUT and serves a PDF. Register once per page. */
  async routeStorage(page: Page) {
    await page.route(`${STORAGE}/**`, (route) => {
      const request = route.request();
      this.uploads.push({ url: request.url(), type: request.headers()['content-type'] });
      return route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'Access-Control-Allow-Origin': '*' }, body: '%PDF-1.4' });
    });
  }
}
