import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { peekExpensePrefill, clearExpensePrefill } from '../expenseForm/expensePrefill';
import { page } from '../../pages/__tests__/fixtures';

/** MUT-574: the Check an allocation number drawer (option C), opened by `?allocationCheck=1` on Expenses. */

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  clearExpensePrefill();
});
afterEach(() => vi.unstubAllGlobals());

const INVOICE = {
  allocationNumber: '245024664',
  supplierTaxId: '516123452',
  supplierName: 'Acme Digital Ltd.',
  vendorId: null,
  invoiceType: 305,
  referenceNumber: null,
  invoiceDate: '2026-09-02',
  currency: 'ILS',
  amountMinor: '708000',
  netMinor: '600000',
  vatMinor: '108000',
};
const checked = { status: 'checked', reason: null, mismatches: [], invoice: INVOICE };

function portal(check: Handler) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile()])),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/expenses': () => ok(page([])),
    'POST /v1/allocation-numbers/check': check,
  });
  return { ...renderPortal(`/p/${ORG_A}/expenses?allocationCheck=1`), api };
}

const drawer = () => screen.findByRole('dialog', { name: 'Check an allocation number' });

describe('AllocationCheckDrawer', () => {
  it('opens on the number field with Check and Upload the invoice beside it', async () => {
    portal(() => ok(checked));
    const dialog = await drawer();
    expect(within(dialog).getByLabelText('Allocation number')).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Check' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Upload the invoice' })).toBeInTheDocument();
  });

  it('answers a typed number with a compact card and no checked chip', async () => {
    const { user, api } = portal(() => ok(checked));
    const dialog = await drawer();
    await user.type(within(dialog).getByLabelText('Allocation number'), '245024664');
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    const card = await within(dialog).findByTestId('allocation-check-card');
    expect(card).toHaveTextContent('Acme Digital Ltd.');
    expect(card).toHaveTextContent('516123452');
    expect(card).toHaveTextContent('₪7,080.00');
    expect(card).toHaveTextContent('₪1,080.00');
    expect(within(dialog).queryByTestId('allocation-check-problem')).not.toBeInTheDocument();
    expect(within(dialog).queryByTestId('allocation-check-mismatch')).not.toBeInTheDocument();
    expect(api.calls.find((c) => c.url.pathname === '/v1/allocation-numbers/check')?.body).toEqual({ allocationNumber: '245024664', entry: 'more' });
  });

  it('says what does not match when the Tax Authority differs', async () => {
    const mismatch = { ...checked, status: 'mismatch', mismatches: [{ field: 'amount', expected: '700000', reported: '708000' }] };
    const { user } = portal(() => ok(mismatch));
    const dialog = await drawer();
    await user.type(within(dialog).getByLabelText('Allocation number'), '245024664');
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    expect(await within(dialog).findByTestId('allocation-check-mismatch')).toHaveTextContent("Doesn't match: Amount");
  });

  it('says Couldn\'t check, with the unknown line for an unknown number', async () => {
    const { user } = portal(() => ok({ status: 'couldnt_check', reason: 'unknown', mismatches: [], invoice: null }));
    const dialog = await drawer();
    await user.type(within(dialog).getByLabelText('Allocation number'), '111111111');
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    const problem = await within(dialog).findByTestId('allocation-check-problem');
    expect(problem).toHaveTextContent("Couldn't check");
    expect(problem).toHaveTextContent("The Tax Authority doesn't know this number");
    expect(within(dialog).queryByRole('button', { name: 'Add as expense' })).not.toBeInTheDocument();
  });

  it('offers Reconnect when the connection must be renewed', async () => {
    const { user } = portal(() => ok({ status: 'couldnt_check', reason: 'reconnect', mismatches: [], invoice: null }));
    const dialog = await drawer();
    await user.type(within(dialog).getByLabelText('Allocation number'), '245024664');
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    expect(await within(dialog).findByRole('button', { name: 'Reconnect to the Tax Authority' })).toBeInTheDocument();
  });

  it('goes to the Tax Authority step when the profile is not connected (409)', async () => {
    const { user, router } = portal(() => fail(409, 'CONFLICT', { reason: 'TAX_AUTHORITY_NOT_CONNECTED' }));
    const navigate = vi.spyOn(router, 'navigate');
    const dialog = await drawer();
    await user.type(within(dialog).getByLabelText('Allocation number'), '245024664');
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: `/p/${ORG_A}/you/invoicing`, search: { step: 'taxAuthority' } })));
  });

  it('goes to the issuer details step on ISSUER_DETAILS_REQUIRED (422)', async () => {
    const { user, router } = portal(() => fail(422, 'VALIDATION_FAILED', { reason: 'ISSUER_DETAILS_REQUIRED' }));
    const navigate = vi.spyOn(router, 'navigate');
    const dialog = await drawer();
    await user.type(within(dialog).getByLabelText('Allocation number'), '245024664');
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: `/p/${ORG_A}/you/invoicing`, search: { step: 'details' } })));
  });

  it('Add as expense hands the reported invoice over and opens the new expense drawer', async () => {
    const { user, router } = portal(() => ok(checked));
    const dialog = await drawer();
    await user.type(within(dialog).getByLabelText('Allocation number'), '245024664');
    await user.click(within(dialog).getByRole('button', { name: 'Check' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Add as expense' }));
    await waitFor(() => expect(locationOf(router)).toContain('newExpense=true'));
    expect(locationOf(router)).not.toContain('allocationCheck');
    expect(await screen.findByRole('dialog', { name: 'Record expense' })).toBeInTheDocument();
    expect(await screen.findByLabelText(/^Amount/)).toHaveValue('7080.00');
    expect(screen.getByLabelText('Allocation number')).toHaveValue('245024664');
    // The hand-over was taken by the drawer
    expect(peekExpensePrefill()).toBeNull();
  });
});
