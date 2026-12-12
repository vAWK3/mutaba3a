import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Employee, HostedProfile } from '../../../api/client';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const track = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()), trackPortal: track }));

/** MUT-995 (epic MUT-989, pick A): the owner's Employees: who gets it, the list, the drawer, the link, a document, a payslip. */

const EMPLOYEE_ID = '33333333-3333-4333-8333-333333333333';
const biz = (over: Partial<HostedProfile> = {}) => profile({ id: ORG_A, name: 'Café Nour', owned: true, type: 'BUSINESS', writerOfRecord: null, ...over });

const item = (key: string, group: 'START' | 'LEAVING', name: string, status: 'PENDING' | 'UPLOADED' | 'CONFIRMED' | 'NOT_APPLICABLE', over: Record<string, unknown> = {}) => ({
  key,
  group,
  required: true,
  names: { ar: name, en: name, he: name },
  status,
  file: status === 'UPLOADED' ? { id: 'f1', filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10, scanStatus: 'CLEAN', uploadedAt: '2026-12-01T10:00:00.000Z' } : null,
  statusByUserId: null,
  statusAt: null,
  ...over,
});

function employee(over: Partial<Employee> = {}): Employee {
  return {
    id: EMPLOYEE_ID,
    firstName: 'Samer',
    lastName: 'Haddad',
    idNumberLast4: '0018',
    position: 'Cook',
    startOn: '2026-11-01',
    endOn: null,
    status: 'ACTIVE',
    jurisdiction: 'IL',
    createdByUserId: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    idNumber: { type: 'IL_ID', value: '000000018' },
    items: [item('il.id_card', 'START', 'ID card', 'PENDING'), item('il.form101', 'START', 'Form 101', 'UPLOADED')],
    uploadLink: null,
    ...over,
  } as Employee;
}

const summary = (e: Employee) => ({ ...e, checklist: { required: 2, done: 1 } });
const BASE = `/v1/profiles/${ORG_A}/payroll`;

function portal(opts: { features?: string[]; profileOver?: Partial<HostedProfile>; list?: Employee[]; routes?: Record<string, Handler>; path?: string } = {}) {
  const base = me([biz(opts.profileOver)]);
  const state = { list: opts.list ?? [employee()], one: employee() };
  const stub = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok({ ...base, user: { ...base.user, features: opts.features ?? ['payroll'] } }),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/accountants': () => ok({ items: [], limit: 3 }),
    [`GET ${BASE}/employees`]: () => ok({ items: state.list.map(summary) }),
    [`GET ${BASE}/employees/${EMPLOYEE_ID}`]: () => ok(state.one),
    ...opts.routes,
  });
  return { ...renderPortal(opts.path ?? `/p/${ORG_A}/you/employees`), stub, state };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('who gets Employees', () => {
  it('the owner reaches it from the profile page (MUT-1657)', async () => {
    const { user } = portal({ path: `/p/${ORG_A}/profiles/${ORG_A}` });
    await user.click(await screen.findByRole('link', { name: /^Employees/ }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Employees' })).toBeInTheDocument();
  });

  it('is gone where PAYROLL is off: no row, and the page goes back to the profile', async () => {
    const { router } = portal({ features: [] });
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/profiles/${ORG_A}`));
    expect(screen.queryByRole('link', { name: 'Employees' })).not.toBeInTheDocument();
  });

  it('is gone for a firm bookkeeper', async () => {
    const { router } = portal({ profileOver: { role: 'BOOKKEEPER', firm: true } });
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/profiles/${ORG_A}`));
  });
});

describe('the list', () => {
  it('shows each person with the documents progress, and opens them in a drawer', async () => {
    const { user, router } = portal();
    const table = await screen.findByRole('table', { name: 'Employees' });
    const row = within(table).getByRole('row', { name: /Samer Haddad/ });
    expect(row).toHaveTextContent('Cook');
    expect(row).toHaveTextContent('1 of 2');
    await user.click(within(row).getByRole('button', { name: 'Samer Haddad' }));
    expect(await screen.findByRole('dialog', { name: 'Samer Haddad' })).toBeInTheDocument();
    expect(locationOf(router)).toContain(`employee=${EMPLOYEE_ID}`);
  });

  it('says one line and offers Add when there is nobody', async () => {
    portal({ list: [] });
    expect(await screen.findByText('No employees yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add employee' }).length).toBeGreaterThan(0);
  });

  it('shows a retry, no rows, when the list fails', async () => {
    portal({ routes: { [`GET ${BASE}/employees`]: () => fail(500, 'INTERNAL') } });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('adding and editing', () => {
  it('adds an employee with only the filled fields, then lands on their documents', async () => {
    const { user, stub, state } = portal({
      list: [],
      routes: {
        [`POST ${BASE}/employees`]: () => {
          state.one = employee();
          state.list = [state.one];
          return ok(state.one, 201);
        },
      },
    });
    await user.click((await screen.findAllByRole('button', { name: 'Add employee' }))[0]);
    const drawer = await screen.findByRole('dialog', { name: 'New employee' });
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    expect(within(drawer).getAllByText('Required').length).toBe(3);
    await user.type(within(drawer).getByLabelText('First name'), 'Samer');
    await user.type(within(drawer).getByLabelText('Last name'), 'Haddad');
    await user.type(within(drawer).getByLabelText('Start date'), '2026-11-01');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    const post = stub.calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({ firstName: 'Samer', lastName: 'Haddad', startOn: '2026-11-01' });
    expect(await screen.findByRole('dialog', { name: 'Samer Haddad' })).toBeInTheDocument();
    expect(await screen.findByText('Form 101')).toBeInTheDocument();
    expect(track).toHaveBeenCalledWith('payroll_employee_added', {});
    expect(JSON.stringify(track.mock.calls)).not.toContain('Samer');
  });

  it('puts an ID refusal on the ID field', async () => {
    const { user } = portal({ list: [], routes: { [`POST ${BASE}/employees`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'ID_NUMBER_INVALID' }) } });
    await user.click((await screen.findAllByRole('button', { name: 'Add employee' }))[0]);
    const drawer = await screen.findByRole('dialog', { name: 'New employee' });
    await user.type(within(drawer).getByLabelText('First name'), 'Samer');
    await user.type(within(drawer).getByLabelText('Last name'), 'Haddad');
    await user.type(within(drawer).getByLabelText('ID or passport number'), '123');
    await user.type(within(drawer).getByLabelText('Start date'), '2026-11-01');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    expect(await within(drawer).findByText('Not a valid number')).toBeInTheDocument();
  });

  it('ends an employee from Details: only the end date goes, and the leaving group follows', async () => {
    const { user, stub, state } = portal({
      path: `/p/${ORG_A}/you/employees?employee=${EMPLOYEE_ID}`,
      routes: {
        [`PATCH ${BASE}/employees/${EMPLOYEE_ID}`]: () => {
          state.one = employee({ endOn: '2026-12-01', items: [...employee().items, item('il.form161', 'LEAVING', 'Form 161', 'PENDING')] });
          return ok(state.one);
        },
      },
    });
    const drawer = await screen.findByRole('dialog', { name: 'Samer Haddad' });
    await user.click(await within(drawer).findByRole('radio', { name: 'Details' }));
    await user.type(within(drawer).getByLabelText('End date'), '2026-12-01');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(stub.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ endOn: '2026-12-01' }));
    await user.click(await within(drawer).findByRole('radio', { name: 'Documents' }));
    expect(await within(drawer).findByText('Leaving')).toBeInTheDocument();
    expect(track).toHaveBeenCalledWith('payroll_employee_ended', {});
  });
});

describe('the upload link', () => {
  it('creates a link, shows it once in the fragment, and revokes it', async () => {
    const { user, state } = portal({
      path: `/p/${ORG_A}/you/employees?employee=${EMPLOYEE_ID}`,
      routes: {
        [`POST ${BASE}/employees/${EMPLOYEE_ID}/upload-link`]: () => {
          state.one = employee({ uploadLink: { createdAt: '2026-12-03T10:00:00.000Z', expiresAt: '2026-12-17T10:00:00.000Z', expired: false, uploadsCount: 0, lastUsedAt: null, createdByUserId: null } });
          return ok({ token: 'T'.repeat(43), expiresAt: '2026-12-17T10:00:00.000Z' }, 201);
        },
        [`DELETE ${BASE}/employees/${EMPLOYEE_ID}/upload-link`]: () => {
          state.one = employee();
          return new Response(null, { status: 204 });
        },
      },
    });
    const drawer = await screen.findByRole('dialog', { name: 'Samer Haddad' });
    await user.click(await within(drawer).findByRole('button', { name: 'Send upload link' }));
    const field = await within(drawer).findByLabelText('Upload link');
    expect(field).toHaveValue(`${window.location.origin}/u#${'T'.repeat(43)}`);
    expect(within(drawer).getByText(/Link active until/)).toBeInTheDocument();
    expect(track).toHaveBeenCalledWith('payroll_link_created', {});
    await user.click(within(drawer).getByRole('button', { name: 'Revoke link' }));
    await waitFor(() => expect(within(drawer).queryByLabelText('Upload link')).not.toBeInTheDocument());
    expect(track).toHaveBeenCalledWith('payroll_link_revoked', {});
  });
});

describe('documents and payslips', () => {
  it('marks a received document confirmed', async () => {
    const { user, stub, state } = portal({
      path: `/p/${ORG_A}/you/employees?employee=${EMPLOYEE_ID}`,
      routes: {
        [`PATCH ${BASE}/employees/${EMPLOYEE_ID}/items/il.form101`]: () => {
          state.one = employee({ items: [item('il.id_card', 'START', 'ID card', 'PENDING'), item('il.form101', 'START', 'Form 101', 'CONFIRMED')] });
          return ok(state.one.items[1]);
        },
      },
    });
    const drawer = await screen.findByRole('dialog', { name: 'Samer Haddad' });
    const row = await within(drawer).findByTestId('item-il.form101');
    expect(row).toHaveTextContent('Received');
    await user.click(within(row).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(stub.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'CONFIRMED' }));
    expect(await within(drawer).findByText('Confirmed')).toBeInTheDocument();
  });

  it('refuses a file of the wrong type before any request', async () => {
    const { stub } = portal({ path: `/p/${ORG_A}/you/employees?employee=${EMPLOYEE_ID}` });
    const drawer = await screen.findByRole('dialog', { name: 'Samer Haddad' });
    const row = await within(drawer).findByTestId('item-il.id_card');
    const input = within(row).getByLabelText('Upload ID card', { selector: 'input' });
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } });
    expect(await within(row).findByRole('alert')).toHaveTextContent('PDF, JPG, PNG or HEIC only');
    expect(stub.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('lists payslips newest first and downloads one; a file still being checked has no Download', async () => {
    const open = vi.fn(() => ({}) as Window);
    vi.stubGlobal('open', open);
    const { user } = portal({
      path: `/p/${ORG_A}/you/employees?employee=${EMPLOYEE_ID}`,
      routes: {
        [`GET ${BASE}/employees/${EMPLOYEE_ID}/payslips`]: () =>
          ok({
            items: [
              { id: 'p1', employeeId: EMPLOYEE_ID, month: '2026-10', filename: 'o.pdf', sizeBytes: 5, scanStatus: 'CLEAN', uploadedAt: '2026-11-05T10:00:00.000Z', uploadedByUserId: null },
              { id: 'p2', employeeId: EMPLOYEE_ID, month: '2026-11', filename: 'n.pdf', sizeBytes: 5, scanStatus: 'PENDING', uploadedAt: '2026-12-05T10:00:00.000Z', uploadedByUserId: null },
            ],
          }),
        [`GET ${BASE}/employees/${EMPLOYEE_ID}/payslips/p1/download`]: () => ok({ url: 'https://files.example/p1?sig=1', expiresAt: '2026-12-03T10:01:00.000Z', filename: 'o.pdf', mimeType: 'application/pdf' }),
      },
    });
    const drawer = await screen.findByRole('dialog', { name: 'Samer Haddad' });
    await user.click(await within(drawer).findByRole('radio', { name: 'Payslips' }));
    const rows = await within(drawer).findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('November 2026');
    expect(rows[0]).toHaveTextContent('Checking file');
    expect(within(rows[0]).queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
    await user.click(within(rows[1]).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://files.example/p1?sig=1', '_blank', 'noopener,noreferrer'));
  });
});
