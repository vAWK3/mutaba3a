import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { locationOf, me, ok, fail, profile, renderPortal, stubApi, emptyProfileRoutes, ORG_A, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-2549: the Cheques page behind portal_nav: two lists, states, filters, the record and the old To clear addresses. */

const business = (over = {}) => profile({ type: 'BUSINESS', owned: true, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: false }, writerOfRecord: 'USER', ...over });

const cheque = (over: Record<string, unknown>) => ({
  id: '00000000-0000-4000-8000-000000000001', direction: 'RECEIVED', paymentId: '00000000-0000-4000-8000-0000000000a1', billPaymentId: null, expenseId: null, number: '1182', bankCode: '10', branch: '912', account: '1655521', amount: '4000.00', currency: 'ILS',
  maturityOn: '2027-03-01', postDated: true, drawerName: 'Hadad Farm', payeeName: null, state: 'IN_HAND', stateOn: '2026-12-01', toClear: true, bundleId: null, imageFileId: null, readId: null,
  version: 1, createdAt: '2026-12-01T10:00:00.000Z', counterparty: { kind: 'CUSTOMER', id: 'k1', name: 'Hadad Farm' }, opens: { kind: 'PAYMENT', id: '00000000-0000-4000-8000-0000000000a1' }, ...over,
});

const RECEIVED = [
  cheque({}),
  cheque({ id: '00000000-0000-4000-8000-000000000002', number: '7710', state: 'BOUNCED', toClear: false, amount: '900.00', counterparty: { kind: 'CUSTOMER', id: 'k2', name: 'Sami Print' } }),
];
const ISSUED = [cheque({ id: '00000000-0000-4000-8000-000000000003', direction: 'ISSUED', number: '0042', state: 'ISSUED', paymentId: null, billPaymentId: 'bp1', counterparty: { kind: 'VENDOR', id: 'v1', name: 'Gulf Feed' }, opens: { kind: 'BILL', id: '00000000-0000-4000-8000-0000000000b1' } })];

function api(features: string[], p = business(), extra: Record<string, Handler> = {}) {
  const signedIn = me([p]);
  signedIn.user.features = features;
  return stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(signedIn),
    'GET /v1/cheques': ({ url }) => ok({ items: url.searchParams.get('direction') === 'ISSUED' ? ISSUED : RECEIVED, nextCursor: null }),
    'GET /v1/cheque-intakes': () => ok({ items: [] }),
    ...extra,
  });
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

const ON = ['cheques', 'portal_nav'];

describe('Cheques page', () => {
  it('lists cheques from customers, then to suppliers, with filters kept in the address', async () => {
    api(ON);
    const { user, router } = renderPortal(`/p/${ORG_A}/cheques`);
    const table = await screen.findByRole('table', { name: 'Cheques' });
    expect(within(table).getByText('Hadad Farm')).toBeInTheDocument();
    expect(within(table).getByText('Returned')).toBeInTheDocument();
    expect(screen.getByTestId('cheque-totals')).toHaveTextContent('in hand');

    await user.click(screen.getByRole('tab', { name: 'Returned' }));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Cheques' })).queryByText('Hadad Farm')).toBeNull());
    expect(locationOf(router)).toContain('state=returned');

    await user.click(screen.getByRole('tab', { name: 'To suppliers' }));
    expect(await screen.findByText('Gulf Feed')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Deposited' })).toBeNull();
    expect(locationOf(router)).toContain('list=to');
  });

  it('opens a record with its steps and leads to what it pays', async () => {
    api(ON);
    const { user, router } = renderPortal(`/p/${ORG_A}/cheques?list=to&cheque=00000000-0000-4000-8000-000000000003`);
    const record = await screen.findByTestId('cheque-record');
    expect(record).toHaveTextContent('Gulf Feed');
    expect(screen.getByTestId('cheque-record-clear')).toHaveTextContent('Mark cleared');
    expect(screen.getByTestId('cheque-record-return')).toHaveTextContent('Returned');
    await user.click(screen.getByTestId('cheque-pays-open'));
    await waitFor(() => expect(locationOf(router)).toContain('bill=00000000-0000-4000-8000-0000000000b1'));
  });

  it('shows an accountant the record without steps or Add', async () => {
    api(ON, business({ access: { payments: 'read', expenses: 'read', capture: 'read' }, writerOfRecord: 'MALAFAT' }));
    renderPortal(`/p/${ORG_A}/cheques?cheque=00000000-0000-4000-8000-000000000001`);
    await screen.findByTestId('cheque-record');
    expect(screen.queryByTestId('cheque-record-deposit')).toBeNull();
    expect(screen.queryByTestId('cheque-add')).toBeNull();
  });

  it('says there are none, and shows a failed read', async () => {
    api(ON, business(), { 'GET /v1/cheques': () => ok({ items: [], nextCursor: null }) });
    renderPortal(`/p/${ORG_A}/cheques`);
    expect(await screen.findByText('No cheques yet.')).toBeInTheDocument();
  });

  it('shows the error card when the list fails', async () => {
    api(ON, business(), { 'GET /v1/cheques': () => fail(500, 'INTERNAL') });
    renderPortal(`/p/${ORG_A}/cheques`);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });

  it.each([
    ['the switch is off', ['cheques'], business()],
    ['cheques are off', ['portal_nav'], business()],
    ['the role is a submitter', ON, business({ role: 'SUBMITTER' })],
    ['the profile is personal', ON, business({ type: 'PERSONAL', business: false })],
  ])('is not there when %s', async (_why, features, p) => {
    api(features, p);
    const { router } = renderPortal(`/p/${ORG_A}/cheques`);
    await waitFor(() => expect(router.state.location.pathname).not.toContain('/cheques'));
  });

  it('takes the old To clear addresses to the right list with the switch on', async () => {
    api(ON);
    const out = renderPortal(`/p/${ORG_A}/expenses?view=clear`);
    await waitFor(() => expect(locationOf(out.router)).toBe(`/p/${ORG_A}/cheques?list=to`));
    out.unmount();
    const received = renderPortal(`/p/${ORG_A}/payments?toClear=1`);
    await waitFor(() => expect(received.router.state.location.pathname).toBe(`/p/${ORG_A}/cheques`));
  });

  it('keeps the old To clear list with the switch off', async () => {
    api(['cheques']);
    const { router } = renderPortal(`/p/${ORG_A}/expenses?view=clear`);
    expect(await screen.findByTestId('to-clear')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/p/${ORG_A}/expenses`);
  });
});
