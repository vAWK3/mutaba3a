import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { page } from './fixtures';
import { B1, bill, billDetail, firmProfile, payables } from './billFixtures';

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-1809 (pick A): the bill drawer's credit lines, "Credit left · Apply", and the Apply credit pane. */

const BILLS = `/p/${ORG_A}/expenses/bills`;
const CREDIT = 'c1111111-1111-4111-8111-111111111111';
const APPLICATION = 'a1111111-1111-4111-8111-111111111111';
const line = { id: APPLICATION, creditId: CREDIT, reference: 'CN-1043', issueDate: '2026-12-01', amount: '234.00', receiptId: 'd1111111-1111-4111-8111-111111111111' };
const credit = (over: Record<string, unknown> = {}) => ({
  id: CREDIT,
  vendorId: 'v1111111-1111-4111-8111-111111111111',
  vendor: 'Al-Quds Office Supplies',
  currency: 'ILS',
  amount: '300.00',
  applied: '0.00',
  left: '300.00',
  issueDate: '2026-12-01',
  reference: 'CN-1043',
  referencedNumber: 'INV-88231',
  status: 'OPEN',
  receiptId: null,
  applications: [],
  version: 4,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
  ...over,
});

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, routes: Record<string, Handler> = {}, features = ['supplier_credits'], account = me([firmProfile()])) {
  account.user.features = features;
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': () => ok({ toReview: 0, filed: 0 }),
    'GET /v1/bills': () => ok(page([])),
    'GET /v1/summaries/payables': () => ok(payables([])),
    ...routes,
  });
  return { ...renderPortal(path), api };
}
const lastCall = (api: ReturnType<typeof stubApi>, key: string) => [...api.calls].reverse().find((c) => `${c.method} ${c.url.pathname}` === key);
const withCredits = (extra: Record<string, unknown> = {}) => ({ ...billDetail(bill()), creditLeft: [{ currency: 'ILS', amount: '300.00' }], credits: [], ...extra });

describe('Credit left on the bill', () => {
  it('offers Apply only when the supplier has credit left in the bill’s currency and the bill is open', async () => {
    const { user, router } = portal(`${BILLS}?bill=${B1}`, { [`GET /v1/bills/${B1}`]: () => ok(withCredits()) });
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(within(drawer).getByText('Credit left ₪300.00')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Apply' }));
    expect(locationOf(router)).toContain('billPane=credit');
  });

  it('says nothing when there is none, in another currency, or the server has credits off', async () => {
    portal(`${BILLS}?bill=${B1}`, { [`GET /v1/bills/${B1}`]: () => ok(withCredits({ creditLeft: [{ currency: 'USD', amount: '300.00' }] })) });
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(within(drawer).queryByText(/Credit left/)).not.toBeInTheDocument();
  });

  it('is hidden without the feature, and without bill write', async () => {
    portal(`${BILLS}?bill=${B1}`, { [`GET /v1/bills/${B1}`]: () => ok(withCredits()) }, []);
    const off = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(within(off).queryByText(/Credit left/)).not.toBeInTheDocument();
  });

  it('is hidden for a role that reads bills', async () => {
    portal(`${BILLS}?bill=${B1}`, { [`GET /v1/bills/${B1}`]: () => ok(withCredits()) }, ['supplier_credits'], me([firmProfile('read')]));
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(within(drawer).queryByText(/Credit left/)).not.toBeInTheDocument();
  });
});

describe('Apply credit (pane)', () => {
  it('lists the supplier’s credits, chooses the one naming this bill, caps the amount, and applies with If-Match', async () => {
    const { user, api, router } = portal(`${BILLS}?bill=${B1}&billPane=credit`, {
      [`GET /v1/bills/${B1}`]: () => ok(withCredits()),
      'GET /v1/supplier-credits': () => ok({ items: [credit({ id: 'c2222222-2222-4222-8222-222222222222', reference: 'CN-2000', referencedNumber: null, left: '80.00' }), credit()], nextCursor: null }),
      [`POST /v1/supplier-credits/${CREDIT}/applications`]: () => ok(credit({ applied: '300.00', left: '0.00', applications: [{ id: APPLICATION, target: { kind: 'bill', id: B1 }, amount: '300.00', appliedOn: '2026-12-01', createdAt: '2026-12-12T10:00:00Z', reversedAt: null }] }), 201),
    });
    const pane = await screen.findByRole('dialog', { name: 'Apply credit · Al-Quds Office Supplies' });
    const group = await within(pane).findByRole('radiogroup');
    expect(within(group).getByRole('radio', { name: /Credit note CN-1043/ })).toBeChecked();
    expect(within(pane).getByLabelText('Amount')).toHaveValue('300.00');
    expect(lastCall(api, 'GET /v1/supplier-credits')!.url.searchParams.get('status')).toBe('OPEN');
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_suggested', { match: 'reference', candidates: 2, place: 'bill' });

    await user.click(within(pane).getByRole('button', { name: 'Apply ₪300.00' }));
    await waitFor(() => expect(api.count(`POST /v1/supplier-credits/${CREDIT}/applications`)).toBe(1));
    const call = lastCall(api, `POST /v1/supplier-credits/${CREDIT}/applications`)!;
    expect(call.headers.get('If-Match')).toBe('4');
    expect(call.headers.get('Idempotency-Key')).toBeTruthy();
    expect(call.body).toEqual({ billId: B1, amount: '300.00' });
    await waitFor(() => expect(locationOf(router)).not.toContain('billPane'));
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_applied', { match: 'reference', target: 'bill', place: 'bill', currency: 'ILS', partial: false, settled: false });
    expect(await screen.findByText('Applied to bill INV-88231')).toBeInTheDocument();
  });

  it('caps at the smaller of the credit left and the bill’s left', async () => {
    const { user } = portal(`${BILLS}?bill=${B1}&billPane=credit`, {
      [`GET /v1/bills/${B1}`]: () => ok(withCredits({ outstanding: '120.00' })),
      'GET /v1/supplier-credits': () => ok({ items: [credit()], nextCursor: null }),
    });
    const pane = await screen.findByRole('dialog', { name: 'Apply credit · Al-Quds Office Supplies' });
    const amount = await within(pane).findByLabelText('Amount');
    expect(amount).toHaveValue('120.00');
    await user.clear(amount);
    await user.type(amount, '121');
    expect(await within(pane).findByText('No more than ₪120.00')).toBeInTheDocument();
    expect(within(pane).getByRole('button', { name: 'Apply ₪121.00' })).toBeDisabled();
  });
});

describe('credit lines', () => {
  it('lists an applied credit with its number, date and amount, and Remove takes it back', async () => {
    let lines = [line];
    const reverse = vi.fn(() => {
      lines = [];
      return ok(credit());
    });
    const { user } = portal(`${BILLS}?bill=${B1}`, {
      [`GET /v1/bills/${B1}`]: () => ok(withCredits({ credits: lines, credited: '234.00', outstanding: '936.00' })),
      [`POST /v1/supplier-credits/${CREDIT}/applications/${APPLICATION}/reverse`]: reverse,
    });
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    const section = within(drawer).getByRole('list', { name: 'Credit' });
    expect(within(section).getByRole('link', { name: 'Credit note CN-1043' })).toBeInTheDocument();
    expect(section).toHaveTextContent('₪234.00');
    expect(within(drawer).getByRole('group', { name: 'Amounts' })).toHaveTextContent('Credit');
    await user.click(within(section).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(reverse).toHaveBeenCalledTimes(1));
    expect(trackPortal).toHaveBeenCalledWith('supplier_credit_unapplied', expect.objectContaining({ via: 'line', target: 'bill' }));
  });

  it('shows the lines to a reader but no Remove', async () => {
    portal(`${BILLS}?bill=${B1}`, { [`GET /v1/bills/${B1}`]: () => ok(withCredits({ credits: [line], credited: '234.00', outstanding: '936.00' })) }, ['supplier_credits'], me([firmProfile('read')]));
    const drawer = await screen.findByRole('dialog', { name: 'Al-Quds Office Supplies' });
    expect(within(drawer).getByText('Credit note CN-1043')).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });
});
