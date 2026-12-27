import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClient, AccountantClientWithStats } from '../../../api/client';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { HoursItem } from '../hoursRules';
import { figures, hoursItem } from './hoursFixture';

const track = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()), trackPortal: track }));

/**
 * MUT-996 (epic MUT-989, pick A): the accountant's Payroll: the desk's payslip column ("3 of 5" for the month), the
 * Payroll part of a client's book, one payslip filed for an employee and month, and no Payroll where the grant ended.
 */

const STUDIO = '55555555-5555-4555-8555-555555555555';
const BAKERY = '66666666-6666-4666-8666-666666666666';
const SAMER = '33333333-3333-4333-8333-333333333333';
const LEILA = '44444444-4444-4444-8444-444444444444';
const MONTH = '2026-11';
const BASE = `/v1/clients/${STUDIO}/payroll`;

const client = (over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats => ({
  profileId: STUDIO, name: 'Studio', ownerName: 'Rana Haddad', sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null,
  entriesThisMonth: 23, lastActivityAt: null, ownerEmail: 'rana@studio.example', ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 4, receiptsSince: 23, receiptsCantClaim: 0, ...over,
});
const ended = client({ profileId: BAKERY, name: 'Bakery', ownerName: 'Lina Sabbagh', status: 'ended', endedReason: 'revoked', endedAt: '2026-11-01T00:00:00.000Z', entriesThisMonth: null, ownerEmail: null, invoicesSince: null, receiptsSince: null, receiptsCantClaim: null });
const meRow = (row: AccountantClientWithStats): AccountantClient => {
  const copy: Partial<AccountantClientWithStats> = { ...row };
  delete copy.entriesThisMonth;
  delete copy.lastActivityAt;
  return copy as AccountantClient;
};

const summary = (id: string, firstName: string, over: Record<string, unknown> = {}) => ({
  id, firstName, lastName: 'X', idNumberLast4: null, position: null, startOn: '2026-01-01', endOn: null, status: 'ACTIVE', jurisdiction: 'IL', createdByUserId: null,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', checklist: { required: 4, done: 2 }, ...over,
});
const slip = (id: string, employeeId: string, month: string) => ({ id, employeeId, month, filename: 'p.pdf', sizeBytes: 5, scanStatus: 'CLEAN', uploadedAt: '2026-12-05T10:00:00.000Z', uploadedByUserId: null });

function portal(path: string, opts: { features?: string[]; clients?: AccountantClientWithStats[]; routes?: Record<string, Handler>; slips?: Record<string, ReturnType<typeof slip>[]> } = {}) {
  const clients = opts.clients ?? [client(), ended];
  const base = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  const state = { slips: opts.slips ?? { [SAMER]: [slip('p1', SAMER, MONTH)], [LEILA]: [] } };
  const stub = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok({ ...base, user: { ...base.user, roles: { business: false, accountant: true }, features: opts.features ?? ['payroll'] }, clients: clients.map(meRow) }),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: clients }),
    'GET /v1/profile-entries': () => ok({ items: [], nextCursor: null }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-11-01', to: '2026-11-30', bucket: 'month', asOf: '2026-11-06', dataSince: null, earlierData: false, buckets: [], currencies: [], history: [], daysToPaid: { overall: null, byCustomer: [], samples: [] } }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/clients/vat-periods': () => fail(404, 'NOT_FOUND'),
    'GET /v1/accountant/customers': () => fail(403, 'ACCOUNTANT_NOT_APPROVED'),
    'GET /v1/clients/payroll/month-status': () => ok({ month: MONTH, items: [{ profileId: STUDIO, active: 2, withPayslip: state.slips[SAMER].length + state.slips[LEILA].length }] }),
    [`GET ${BASE}/employees`]: () => ok({ items: [summary(SAMER, 'Samer'), summary(LEILA, 'Leila'), summary('77777777-7777-4777-8777-777777777777', 'Old', { startOn: '2025-01-01', endOn: '2026-06-30', status: 'LEFT' })] }),
    [`GET ${BASE}/employees/${SAMER}/payslips`]: () => ok({ items: state.slips[SAMER] }),
    [`GET ${BASE}/employees/${LEILA}/payslips`]: () => ok({ items: state.slips[LEILA] }),
    [`GET ${BASE}/employees/77777777-7777-4777-8777-777777777777/payslips`]: () => ok({ items: [] }),
    ...opts.routes,
  });
  return { ...renderPortal(path), stub, state };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-03T12:00:00.000Z'));
  track.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the desk column', () => {
  it('shows "Payslips {month}" with filed of active, linking to the client\'s Payroll', async () => {
    portal('/client-books');
    const table = await screen.findByRole('table', { name: 'Client books' });
    expect(await within(table).findByRole('columnheader', { name: 'Payslips November' })).toBeInTheDocument();
    const link = await within(table).findByRole('link', { name: '1 of 2' });
    expect(link).toHaveAttribute('href', expect.stringContaining(`/client-books/${STUDIO}`));
    expect(link.getAttribute('href')).toContain('view=payroll');
  });

  it('has no column where payroll is off for the accountant, nor where nobody has an employee', async () => {
    portal('/client-books', { features: [] });
    await screen.findByRole('table', { name: 'Client books' });
    expect(screen.queryByRole('columnheader', { name: /Payslips/ })).not.toBeInTheDocument();
  });

  it('has no column when no client has an employee that month', async () => {
    portal('/client-books', { routes: { 'GET /v1/clients/payroll/month-status': () => ok({ month: MONTH, items: [{ profileId: STUDIO, active: 0, withPayslip: 0 }] }) } });
    await screen.findByRole('table', { name: 'Client books' });
    await waitFor(() => expect(screen.queryByRole('columnheader', { name: /Payslips/ })).not.toBeInTheDocument());
  });
});

describe('the Payroll part', () => {
  it('lists the employees with the month, the count and who is not employed that month', async () => {
    portal(`/client-books/${STUDIO}?view=payroll&month=${MONTH}`);
    expect(await screen.findByText('November 2026', { selector: 'strong' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Employees' });
    expect(within(table).getByRole('row', { name: /Samer X/ })).toHaveTextContent('Filed');
    expect(within(table).getByRole('row', { name: /Leila X/ })).toHaveTextContent('Missing');
    expect(within(table).getByRole('row', { name: /Old X/ })).toHaveTextContent('Not employed');
    expect(await screen.findByTestId('payroll-count')).toHaveTextContent('1 of 2');
  });

  it('files one payslip for an employee and month, and the count goes up', async () => {
    const { user, stub, state } = portal(`/client-books/${STUDIO}?view=payroll&month=${MONTH}`, {
      routes: {
        [`POST ${BASE}/employees/${LEILA}/payslips`]: () => ok({ fileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', upload: { url: 'https://files.test/put/leila', method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2026-12-03T12:10:00.000Z' } }, 201),
        'PUT /put/leila': () => new Response(null, { status: 200 }),
        [`POST ${BASE}/employees/${LEILA}/payslips/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/complete`]: () => {
          state.slips[LEILA] = [slip('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', LEILA, MONTH)];
          return ok(state.slips[LEILA][0]);
        },
      },
    });
    const table = await screen.findByRole('table', { name: 'Employees' });
    const row = within(table).getByRole('row', { name: /Leila X/ });
    await user.upload(within(row).getByLabelText('Upload payslip Leila X', { selector: 'input' }), new File(['%PDF'], 'leila-nov.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(screen.getByTestId('payroll-count')).toHaveTextContent('2 of 2'));
    expect(stub.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/payslips'))?.body).toEqual({ month: MONTH, filename: 'leila-nov.pdf', sizeBytes: 4, mimeType: 'application/pdf' });
    expect(stub.calls.find((c) => c.url.pathname.endsWith('/complete'))?.body).toEqual({ month: MONTH, batch: 'SINGLE' });
    expect(track).toHaveBeenCalledWith('payroll_payslip_uploaded', { mode: 'single' });
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/Leila|leila-nov|2026-11/);
  });

  it('refuses a file that is not a PDF before any request', async () => {
    const { user, stub } = portal(`/client-books/${STUDIO}?view=payroll&month=${MONTH}`);
    const table = await screen.findByRole('table', { name: 'Employees' });
    const row = within(table).getByRole('row', { name: /Leila X/ });
    await user.upload(within(row).getByLabelText('Upload payslip Leila X', { selector: 'input' }), new File(['x'], 'a.png', { type: 'image/png' }), { applyAccept: false } as never).catch(() => undefined);
    expect(stub.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('steps to the previous month', async () => {
    const { user } = portal(`/client-books/${STUDIO}?view=payroll&month=${MONTH}`);
    await screen.findByText('November 2026', { selector: 'strong' });
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByText('October 2026', { selector: 'strong' })).toBeInTheDocument();
  });

  it('opens an employee in the drawer with payslip filing on', async () => {
    const { user } = portal(`/client-books/${STUDIO}?view=payroll&month=${MONTH}`, {
      routes: {
        [`GET ${BASE}/employees/${LEILA}`]: () =>
          ok({ ...summary(LEILA, 'Leila'), idNumber: null, items: [], uploadLink: null }),
      },
    });
    const table = await screen.findByRole('table', { name: 'Employees' });
    await user.click(within(within(table).getByRole('row', { name: /Leila X/ })).getByRole('button', { name: 'Leila X' }));
    const drawer = await screen.findByRole('dialog', { name: 'Leila X' });
    await user.click(await within(drawer).findByRole('radio', { name: 'Payslips' }));
    expect(await within(drawer).findByRole('button', { name: 'Upload payslip' })).toBeInTheDocument();
  });
});

describe('who gets Payroll', () => {
  it('has no Payroll tab where payroll is off', async () => {
    portal(`/client-books/${STUDIO}`, { features: [] });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('radio', { name: 'Payroll' })).not.toBeInTheDocument();
  });

  it('shows the Payroll tab beside Entries where the client answers', async () => {
    portal(`/client-books/${STUDIO}`);
    expect(await screen.findByRole('radio', { name: 'Payroll' })).toBeInTheDocument();
  });

  it('shows no Payroll where the client\'s payroll answers 404 (a personal profile, or payroll off there)', async () => {
    portal(`/client-books/${STUDIO}`, { routes: { [`GET ${BASE}/employees`]: () => fail(404, 'NOT_FOUND') } });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('radio', { name: 'Payroll' })).not.toBeInTheDocument();
  });

  it('shows no Payroll for an ended grant: the book says it is no longer shared', async () => {
    portal(`/client-books/${BAKERY}`);
    expect((await screen.findAllByText(/no longer shared|stopped sharing/i)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('radio', { name: 'Payroll' })).not.toBeInTheDocument();
  });
});

/** MUT-2576 (ADR-780): the month of hours an HR app filed, on the accountant's Payroll. */
describe('the month of hours', () => {
  const HOURS = `GET ${BASE}/hours`;
  const FEATURES = ['payroll', 'payroll_hours'];
  const path = `/client-books/${STUDIO}?view=payroll&month=${MONTH}`;
  const day = (date: string, minutes: number, sessions: HoursItem['figures']['perDay'][number]['sessions']) => ({ date, minutes, sessions });
  const samer = hoursItem(SAMER, {
    figures: figures({
      sickDays: 2,
      sickPeriods: [{ from: '2026-11-29', to: null, days: 2 }],
      paidHolidayDays: null,
      perDay: [
        day('2026-11-02', 510, [
          { start: '2026-11-02T08:02:00+02:00', end: '2026-11-02T12:00:00+02:00', autoClosed: false },
          { start: '2026-11-02T13:00:00+02:00', end: '2026-11-03T00:00:00+02:00', autoClosed: true },
        ]),
        day('2026-11-03', 480, null),
      ],
    }),
  });
  const full = (items: HoursItem[]) => () => ok({ access: 'full', month: MONTH, items });
  const withHours = (items: HoursItem[], routes: Record<string, Handler> = {}) => portal(path, { features: FEATURES, routes: { [HOURS]: full(items), [`GET ${BASE}/employees/${SAMER}`]: () => ok({ ...summary(SAMER, 'Samer'), idNumber: null, items: [], uploadLink: null }), ...routes } });
  const employeesTable = () => screen.findByRole('table', { name: 'Employees' });
  const headers = (table: HTMLElement) => within(table).getAllByRole('columnheader').map((th) => th.textContent);
  const rowOf = (table: HTMLElement, name: string) => within(table).getByRole('row', { name: new RegExp(name) });

  it('puts each figure in a column, leaves out unused ones, and says who has no hours', async () => {
    withHours([samer]);
    const table = await employeesTable();
    expect(headers(table)).toEqual(['Name', 'Days', 'Hours', 'Sick', 'Documents', 'November 2026']);
    expect(rowOf(table, 'Samer X')).toHaveTextContent('168:30');
    expect(rowOf(table, 'Leila X')).toHaveTextContent('No hours yet');
    await waitFor(() => expect(track).toHaveBeenCalledWith('payroll_hours_viewed', { employees: 'one' }));
    expect(track.mock.calls.filter(([event]) => event === 'payroll_hours_viewed')).toHaveLength(1);
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/Samer|168|2026-11/);
  });

  it('is Payroll as it was with nothing filed, and asks for no hours without the feature', async () => {
    const empty = withHours([]);
    expect(headers(await employeesTable())).toEqual(['Name', 'Documents', 'November 2026']);
    expect(track.mock.calls.some(([event]) => event === 'payroll_hours_viewed')).toBe(false);
    empty.unmount();

    const off = portal(path, { routes: { [HOURS]: full([samer]) } });
    expect(headers(await employeesTable())).toEqual(['Name', 'Documents', 'November 2026']);
    expect(off.stub.calls.some((c) => c.url.pathname.endsWith('/hours'))).toBe(false);
  });

  it('asks to replace a payslip older than the hours, shows the earlier figure, and does not count it', async () => {
    const changed = hoursItem(SAMER, { payslipOutdated: true, version: 2, changed: { minutes: 10080 } });
    let replaced = false;
    const { user } = withHours([], {
      [HOURS]: () => ok({ access: 'full', month: MONTH, items: [{ ...changed, payslipOutdated: !replaced }] }),
      [`POST ${BASE}/employees/${SAMER}/payslips`]: () => ok({ fileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', upload: { url: 'https://files.test/put/samer', method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2026-12-03T12:10:00.000Z' } }, 201),
      'PUT /put/samer': () => new Response(null, { status: 200 }),
      [`POST ${BASE}/employees/${SAMER}/payslips/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/complete`]: () => {
        replaced = true;
        return ok(slip('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', SAMER, MONTH));
      },
    });
    const table = await employeesTable();
    const row = rowOf(table, 'Samer X');
    expect(row).toHaveTextContent('Hours changed');
    expect(row).toHaveTextContent('was \u2066168:00\u2069');
    await waitFor(() => expect(screen.getByTestId('payroll-count')).toHaveTextContent('0 of 2'));
    await user.upload(within(row).getByLabelText('Replace payslip Samer X', { selector: 'input' }), new File(['%PDF'], 'a.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(screen.getByTestId('payroll-count')).toHaveTextContent('1 of 2'));
    expect(rowOf(table, 'Samer X')).not.toHaveTextContent('Hours changed');
    expect(track).toHaveBeenCalledWith('payroll_payslip_uploaded', { mode: 'single', after_hours: 'changed' });
  });

  it('opens a row on Hours with the month in the header, balances, sick dates and the days', async () => {
    const { user } = withHours([samer]);
    await user.click(within(rowOf(await employeesTable(), 'Samer X')).getByRole('button', { name: 'Samer X' }));
    const drawer = await screen.findByRole('dialog', { name: /Samer X.*November 2026/ });
    expect(await within(drawer).findByRole('radio', { name: 'Hours' })).toBeChecked();
    expect(drawer).toHaveTextContent('\u20667.5\u2069 left');
    expect(drawer).toHaveTextContent('Not known');
    expect(drawer).toHaveTextContent('November 29 – continues');
    const calendar = within(drawer).getByRole('table', { name: 'By day' });
    expect(calendar.querySelector('[data-date="2026-11-30"]')).toHaveTextContent('Sick');
    expect(track).toHaveBeenCalledWith('payroll_hours_employee_opened', {});
  });

  it('shows a day’s shifts on focus and on a tap, one per line, the automatic close marked, and none where not known', async () => {
    const { user } = withHours([samer]);
    await user.click(within(rowOf(await employeesTable(), 'Samer X')).getByRole('button', { name: 'Samer X' }));
    const calendar = await screen.findByRole('table', { name: 'By day' });
    const button = within(calendar).getByRole('button', { name: /November 2, 8:30, 08:02 – 12:00, 13:00 – 00:00 \(\+1\) Closed automatically/ });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.click(button);
    expect(screen.getByRole('tooltip')).toHaveTextContent('08:02 – 12:00');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Closed automatically');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    // Escape put the times away, not the drawer
    expect(screen.getByRole('dialog', { name: /Samer X/ })).toBeInTheDocument();
    await user.unhover(button);
    await user.hover(button);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await user.unhover(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    // 3 November has hours and no shifts: nothing to open
    expect(calendar.querySelector('[data-date="2026-11-03"] button')).toBeNull();
    expect(calendar.querySelector('[data-date="2026-11-03"]')).toHaveTextContent('8:00');
  });

  it('shows the plan’s short line and no figure to an accountant who also belongs to the business; payslips work', async () => {
    portal(path, { features: FEATURES, routes: { [HOURS]: () => ok({ access: 'hidden', month: MONTH }) } });
    const table = await employeesTable();
    expect(headers(table)).toEqual(['Name', 'Hours', 'Documents', 'November 2026']);
    expect(rowOf(table, 'Samer X')).toHaveTextContent('Not shown to you');
    expect(rowOf(table, 'Leila X')).toHaveTextContent('Missing');
    expect(within(rowOf(table, 'Leila X')).getByRole('button', { name: 'Upload payslip' })).toBeEnabled();
  });

  it('offers Retry where the hours can’t be loaded, and Payroll goes on', async () => {
    let down = true;
    const { user } = withHours([], { [HOURS]: () => (down ? fail(503, 'UNAVAILABLE') : ok({ access: 'full', month: MONTH, items: [samer] })) });
    const retry = await screen.findByRole('button', { name: /again|retry/i }, { timeout: 5000 });
    expect(headers(await employeesTable())).toEqual(['Name', 'Documents', 'November 2026']);
    down = false;
    await user.click(retry);
    await waitFor(() => expect(screen.getByRole('table', { name: 'Employees' })).toHaveTextContent('168:30'));
  });

  it('drops the figures from the page and the cache once the access has ended', async () => {
    let ended = false;
    const view = withHours([], {
      [HOURS]: () => (ended ? fail(404, 'NOT_FOUND') : ok({ access: 'full', month: MONTH, items: [samer] })),
      'GET /v1/clients': () => ok({ items: ended ? [client({ status: 'ended', endedReason: 'revoked', endedAt: '2026-12-03T00:00:00.000Z' })] : [client()] }),
    });
    await waitFor(() => expect(screen.getByRole('table', { name: 'Employees' })).toHaveTextContent('168:30'));
    ended = true;
    await view.queryClient.invalidateQueries({ predicate: (q) => q.queryKey.includes('hours') });
    expect((await screen.findAllByText(/no longer shared|stopped sharing/i)).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain('168:30');
    expect(JSON.stringify(view.queryClient.getQueryCache().getAll().map((q) => q.state.data ?? null))).not.toContain('10110');
  });

  it('keeps the figures out of the address and browser storage', async () => {
    const { user } = withHours([samer]);
    await user.click(within(rowOf(await employeesTable(), 'Samer X')).getByRole('button', { name: 'Samer X' }));
    await screen.findByRole('table', { name: 'By day' });
    const kept = window.location.href + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(kept).not.toMatch(/168:30|10110|sick/i);
  });
});
