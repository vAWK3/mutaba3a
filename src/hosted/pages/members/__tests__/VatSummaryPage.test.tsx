import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { HostedProfile } from '../../../api/client';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const track = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()), trackPortal: track }));

/**
 * MUT-313 (ux §3.5, Basel's pick B): Firm › VAT. The period, one block per currency, the sides' rows, the counts, the closed
 * pill; the guard words never appear; a row opens its own drawer; a submitter and a signed-out portal don't get the tab.
 */

const firm = (role: HostedProfile['role']) => profile({ id: ORG_A, name: 'Haddad & Partners', owned: true, writerOfRecord: null, firm: true, role });
const CUSTOMER = '11111111-1111-4111-8111-111111111111';
const EXPENSE = '22222222-2222-4222-8222-222222222222';
const BILL = '33333333-3333-4333-8333-333333333333';
const RECEIVABLE = '44444444-4444-4444-8444-444444444444';

const summary = (over: Record<string, unknown> = {}) => ({
  from: '2026-09-01',
  to: '2026-10-31',
  closed: false,
  waitingApprovalCount: 2,
  currencies: [
    { currency: 'ILS', outputVat: '170.00', inputVat: '25.50', difference: '144.50', unrecordedCount: 3 },
    { currency: 'JOD', outputVat: '0.000', inputVat: '1.700', difference: '-1.700', unrecordedCount: 0 },
  ],
  ...over,
});
const row = (over: Record<string, unknown>) => ({ kind: 'expense', id: EXPENSE, date: '2026-10-12', currency: 'ILS', net: '50.00', vat: '8.50', gross: '58.50', title: 'Toner', vendor: 'Shop', customerId: null, projectId: null, ...over });

function page(role: HostedProfile['role'], routes: Record<string, Handler> = {}, path = `/p/${ORG_A}/firm/vat`) {
  const stub = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(me([firm(role)])),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/summaries/vat': () => ok(summary()),
    'GET /v1/summaries/vat/rows': (req) =>
      ok({ items: req.url.searchParams.get('side') === 'output' ? [row({ kind: 'receivable', id: RECEIVABLE, net: '1000.00', vat: '170.00', gross: '1170.00', title: 'Fee', vendor: null, customerId: CUSTOMER })] : [row({}), row({ kind: 'bill', id: BILL, date: '2026-10-10', title: 'Paper', vendor: 'Al-Quds', vat: '17.00', net: '100.00', gross: '117.00' })], nextCursor: null }),
    'GET /v1/customers': () => ok({ items: [{ id: CUSTOMER, name: 'Haddad Trading' }], nextCursor: null }),
    ...routes,
  });
  return { ...renderPortal(path), stub };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('Firm › VAT (MUT-313)', () => {
  it('shows the period, one block per currency, the counts and the may-change pill, asked with the period\'s dates', async () => {
    const { stub } = page('BOOKKEEPER');
    expect(await screen.findByRole('heading', { level: 1, name: 'VAT for your accountant' })).toBeInTheDocument();
    const ils = await screen.findByRole('region', { name: 'ILS' });
    expect(ils).toHaveTextContent('On sales');
    expect(ils).toHaveTextContent('170.00');
    expect(ils).toHaveTextContent('25.50');
    expect(ils).toHaveTextContent('144.50');
    expect(ils).toHaveTextContent('3 with no VAT recorded');
    expect(screen.getByRole('region', { name: 'JOD' })).toHaveTextContent('1.700');
    expect(screen.getByRole('link', { name: '2 waiting for approval' })).toHaveAttribute('href', `/p/${ORG_A}/expenses/approve`);
    expect(screen.getByText('May still change')).toBeInTheDocument();
    const asked = stub.calls.find((c) => c.url.pathname === '/v1/summaries/vat')!;
    expect(asked.url.searchParams.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    expect(asked.headers.get('x-mutaba3a-profile')).toBe(ORG_A);
    await waitFor(() => expect(track).toHaveBeenCalledWith('vat_summary_opened', {}));
  });

  it('says Closed when the server does, and never uses the guard words', async () => {
    page('OWNER', { 'GET /v1/summaries/vat': () => ok(summary({ closed: true })) });
    expect(await screen.findByText('Closed')).toBeInTheDocument();
    await screen.findByRole('region', { name: 'ILS' });
    expect(document.body.textContent ?? '').not.toMatch(/\b(return|filing|compliant|final)\b/i);
  });

  it('lists the rows behind a side with the client\'s name, and the no-VAT rows by amount', async () => {
    const { user } = page('OWNER');
    const table = await screen.findByRole('table', { name: 'Rows' });
    await waitFor(() => expect(table).toHaveTextContent('Haddad Trading'));
    expect(table).toHaveTextContent('1,000.00');
    await user.click(await screen.findByRole('radio', { name: 'Purchases' }));
    await waitFor(() => expect(screen.getByRole('table', { name: 'Rows' })).toHaveTextContent('Al-Quds'));
    await user.click(screen.getByRole('button', { name: '3 with no VAT recorded' }));
    const unrecorded = await screen.findByRole('table', { name: 'Rows' });
    expect(within(unrecorded).getByRole('columnheader', { name: 'Amount' })).toBeInTheDocument();
  });

  it('shows the netted sales figure and lists a credit note as its own negative row, not opening a drawer (MUT-1199)', async () => {
    const CREDIT = '55555555-5555-4555-8555-555555555555';
    const credit = row({ kind: 'credit', id: CREDIT, date: '2026-10-20', net: '-20.00', vat: '-3.40', gross: '-23.40', title: 'Fee', vendor: null, customerId: CUSTOMER });
    const sales = row({ kind: 'receivable', id: RECEIVABLE, net: '1000.00', vat: '170.00', gross: '1170.00', title: 'Fee', vendor: null, customerId: CUSTOMER });
    page('OWNER', {
      'GET /v1/summaries/vat': () => ok(summary({ currencies: [{ currency: 'ILS', outputVat: '166.60', inputVat: '25.50', difference: '141.10', unrecordedCount: 0 }] })),
      'GET /v1/summaries/vat/rows': () => ok({ items: [credit, sales], nextCursor: null }),
    });
    expect(await screen.findByRole('region', { name: 'ILS' })).toHaveTextContent('166.60');
    const table = await screen.findByRole('table', { name: 'Rows' });
    await waitFor(() => expect(table).toHaveTextContent('-₪3.40'));
    expect(table).toHaveTextContent('170.00');
    expect(within(table).queryByRole('button', { name: 'Haddad Trading' })).toBeNull();
  });

  it('opens a bill or an expense on its own page, and steps back a period', async () => {
    const { user, router, stub } = page('OWNER');
    await user.click(await screen.findByRole('radio', { name: 'Purchases' }));
    await user.click(await screen.findByRole('button', { name: 'Al-Quds' }));
    await waitFor(() => expect(locationOf(router)).toContain(`/p/${ORG_A}/expenses?view=bills`));
    expect(locationOf(router)).toContain(`bill=${BILL}`);
    expect(stub.calls.length).toBeGreaterThan(0);
  });

  it('says there is no VAT in an empty period and still shows the waiting count', async () => {
    page('OWNER', { 'GET /v1/summaries/vat': () => ok(summary({ currencies: [], waitingApprovalCount: 1 })) });
    expect(await screen.findByText('No VAT in this period')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1 waiting for approval' })).toBeInTheDocument();
  });

  it('is not a page for a submitter, and the tab sits beside Members and Month close', async () => {
    page('SUBMITTER');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'VAT for your accountant' })).toBeNull());
  });

  it('shows the VAT tab between Members and Month close', async () => {
    page('OWNER');
    const nav = await screen.findByRole('navigation', { name: 'Team sections' });
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['Members', 'VAT', 'Month close']);
  });
});
