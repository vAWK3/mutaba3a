import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { page } from '../../pages/__tests__/fixtures';

/** MUT-574 phase 2: Fill beside the allocation number in the expense drawer. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<object>()), trackPortal }));

vi.mock('../SaveMoment/useHeldCreate', () => ({
  useHeldCreate: () => async (request: { send: (options: { keepalive: boolean }) => Promise<unknown> }) => ({ outcome: 'saved', value: await request.send({ keepalive: false }) }),
}));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

const INVOICE = { allocationNumber: '245024664', supplierTaxId: '516123452', supplierName: 'Acme Digital Ltd.', vendorId: null, invoiceType: 305, referenceNumber: null, invoiceDate: '2026-09-02', currency: 'ILS', amountMinor: '708000', netMinor: '600000', vatMinor: '108000' };
const SAVED = { id: 'e1', occurredOn: '2026-09-02', amount: '7080.00', currency: 'ILS', title: null, vendor: 'Acme Digital Ltd.', vendorId: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: 'u', captureSource: null, version: 1, createdAt: '', updatedAt: '', receipts: [], vat: null, allocationNumber: '245024664', allocationNumberMissing: false, allocationCheck: null };

function portal(state: 'connected' | 'none', check: Handler) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile()])),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/tax-authority': () => ok({ state, connectedAt: null, until: null, environment: null, plan: { allowed: true, nextPlan: null } }),
    'GET /v1/expense-categories': () => ok({ items: [{ id: 'cat-1', name: 'Office', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] }),
    'GET /v1/expenses': () => ok(page([])),
    'GET /v1/vendors': () => ok({ items: [], ranking: 'recent' }),
    'POST /v1/allocation-numbers/check': check,
    'POST /v1/expenses': () => ok(SAVED, 201),
    'POST /v1/expenses/e1/allocation-check': () => ok({ status: 'checked', reason: null, mismatches: [], invoice: INVOICE }),
  });
  return { ...renderPortal(`/p/${ORG_A}/expenses?newExpense=1`), api };
}

/** The new-expense drawer may open on the ways to log first: Type it goes on to the form. */
async function openForm(user: ReturnType<typeof portal>['user']) {
  const dialog = await screen.findByRole('dialog', { name: 'Record expense' });
  const way = within(dialog).queryByTestId('way-type');
  if (way) await user.click(way);
  return dialog;
}

async function openWithNumber(user: ReturnType<typeof portal>['user'], number: string) {
  const dialog = await openForm(user);
  await user.selectOptions(await within(dialog).findByLabelText(/^Currency/), 'ILS');
  await user.type(await within(dialog).findByLabelText('Allocation number'), number);
  return dialog;
}

describe('Fill in the expense drawer', () => {
  it('is not offered until the profile is connected, and not before nine digits', async () => {
    const off = portal('none', () => ok({}));
    const dialog = await openWithNumber(off.user, '245024664');
    expect(within(dialog).queryByTestId('allocation-fill')).not.toBeInTheDocument();
  });

  it('fills the empty fields from the reported invoice and counts it', async () => {
    const { user, api } = portal('connected', () => ok({ status: 'checked', reason: null, mismatches: [], invoice: INVOICE }));
    const dialog = await openWithNumber(user, '24502466');
    expect(within(dialog).queryByTestId('allocation-fill')).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Allocation number'), '4');
    await user.click(await within(dialog).findByTestId('allocation-fill'));
    await waitFor(() => expect(within(dialog).getByLabelText(/^Amount/)).toHaveValue('7080.00'));
    expect(dialog).toHaveTextContent('02/09/2026');
    expect(within(dialog).getByLabelText('Supplier')).toHaveValue('Acme Digital Ltd.');
    expect(api.calls.find((c) => c.url.pathname === '/v1/allocation-numbers/check')?.body).toMatchObject({ allocationNumber: '245024664', entry: 'expense' });
    expect(trackPortal).toHaveBeenCalledWith('allocation_number_checked', expect.objectContaining({ result: 'checked', entry: 'expense', trigger: 'typed' }));
    expect(trackPortal).toHaveBeenCalledWith('allocation_number_filled', { entry: 'expense', read_differed: false });
  });

  it('keeps a typed amount, says what differs with the reported value, and Use it sets it', async () => {
    const mismatch = { status: 'mismatch', reason: null, mismatches: [{ field: 'amount', expected: '10000', reported: '708000' }], invoice: INVOICE };
    const { user } = portal('connected', () => ok(mismatch));
    const dialog = await openForm(user);
    await user.selectOptions(await within(dialog).findByLabelText(/^Currency/), 'ILS');
    await user.type(within(dialog).getByLabelText(/^Amount/), '100');
    await user.type(within(dialog).getByLabelText('Allocation number'), '245024664');
    await user.click(await within(dialog).findByTestId('allocation-fill'));
    const line = await within(dialog).findByTestId('allocation-mismatch-amount');
    expect(line).toHaveTextContent("Doesn't match: Amount");
    expect(line).toHaveTextContent('Tax Authority: ₪7,080.00');
    expect(within(dialog).getByLabelText(/^Amount/)).toHaveValue('100');
    await user.click(within(line).getByRole('button', { name: 'Use it' }));
    expect(within(dialog).getByLabelText(/^Amount/)).toHaveValue('7080.00');
    expect(within(dialog).queryByTestId('allocation-mismatch-amount')).not.toBeInTheDocument();
  });

  it('says Couldn\'t check once under the number', async () => {
    const { user } = portal('connected', () => ok({ status: 'couldnt_check', reason: 'unknown', mismatches: [], invoice: null }));
    const dialog = await openWithNumber(user, '111111111');
    await user.click(await within(dialog).findByTestId('allocation-fill'));
    expect(await within(dialog).findByTestId('allocation-problem')).toHaveTextContent("Couldn't check");
  });

  it('checks the saved expense after the save, without holding the close', async () => {
    const { user, api } = portal('connected', () => ok({ status: 'checked', reason: null, mismatches: [], invoice: INVOICE }));
    const dialog = await openWithNumber(user, '245024664');
    await user.type(within(dialog).getByLabelText(/^Amount/), '7080');
    await user.selectOptions(within(dialog).getByLabelText(/^Category/), 'cat-1');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/expenses/e1/allocation-check')).toBe(true));
    expect(api.calls.find((c) => c.url.pathname === '/v1/expenses/e1/allocation-check')?.body).toEqual({ entry: 'expense' });
  });
});
