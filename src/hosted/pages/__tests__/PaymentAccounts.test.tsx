import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { resetSaveMomentForTests } from '../../components/SaveMoment/saveMomentStore';
import { useSavedFlashStore } from '../../../lib/savedFlashStore';
import type { PaymentAccount } from '../../api/client';
import { page } from './fixtures';
import { firmProfile } from './billFixtures';

/** MUT-1473 (ADR-482, pick B): the account line after Card or Bank transfer in the Log expense drawer. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

beforeEach(() => {
  trackPortal.mockClear();
  act(() => useSavedFlashStore.getState().clear());
  act(() => resetSaveMomentForTests());
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const CATEGORIES = { items: [{ id: 'cat-1', name: 'Software', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] };
const account = (over: Partial<PaymentAccount>): PaymentAccount => ({ id: 'acc-1', kind: 'CARD', label: 'Isracard', tail: '4417', bankCode: null, currency: 'ILS', isDefault: true, archived: false, version: 1, createdAt: '', updatedAt: '', ...over });
const saved = () => ({ id: 'e1', occurredOn: '2026-12-08', amount: '12.50', currency: 'ILS', title: null, vendor: null, categoryId: 'cat-1', customerId: null, projectId: null, notes: null, createdByUserId: 'u1', version: 1, createdAt: '', updatedAt: '', paidWith: 'CARD' });

function portal(accounts: PaymentAccount[], profile = firmProfile(), routes: Record<string, Handler> = {}, path = `/p/${ORG_A}/expenses?newExpense=true`) {
  let list = accounts;
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile])),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok(CATEGORIES),
    'GET /v1/expenses': () => ok(page([])),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/payment-accounts': () => ok({ items: list }),
    'POST /v1/payment-accounts': ({ body }) => {
      const made = account({ id: 'acc-new', label: (body as { label?: string }).label ?? null, tail: (body as { tail: string }).tail, isDefault: true });
      list = [...list, made];
      return ok(made, 201);
    },
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const lastCall = (api: ReturnType<typeof stubApi>, key: string) => [...api.calls].reverse().find((c) => `${c.method} ${c.url.pathname}` === key);

async function chooseCard(user: ReturnType<typeof portal>['user']) {
  await user.type(await screen.findByPlaceholderText('0.00'), '12.50');
  await user.selectOptions(await screen.findByDisplayValue('Choose a category'), 'cat-1');
  await user.click(within(await screen.findByRole('group', { name: 'How was it paid?' })).getByRole('button', { name: 'Card' }));
}

describe('the account line (MUT-1473)', () => {
  it('names the default card after Card, and the save carries it', async () => {
    const { user, api } = portal([account({})], undefined, { 'POST /v1/expenses': () => ok(saved(), 201) });
    await chooseCard(user);
    expect(await screen.findByText(/Isracard/)).toBeInTheDocument();
    expect(screen.getByText('•••• 4417')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByTestId('save-moment-confirm'));
    await waitFor(() => expect(api.count('POST /v1/expenses')).toBe(1));
    expect(lastCall(api, 'POST /v1/expenses')!.body).toMatchObject({ paidWith: 'CARD', paymentAccountId: 'acc-1' });
  });

  it('shows no line after Cash', async () => {
    const { user } = portal([account({})]);
    await user.type(await screen.findByPlaceholderText('0.00'), '12.50');
    await user.click(within(await screen.findByRole('group', { name: 'How was it paid?' })).getByRole('button', { name: 'Cash' }));
    expect(screen.queryByText('•••• 4417')).not.toBeInTheDocument();
  });

  it('adds a card inline from the last 4 digits and chooses it, counting the add without the digits', async () => {
    const { user, api } = portal([]);
    await chooseCard(user);
    await user.click(await screen.findByRole('button', { name: '+ Add card' }));
    await user.type(screen.getByLabelText('Last 4 digits'), '4417');
    await user.type(screen.getByLabelText('Name'), 'Visa work');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.count('POST /v1/payment-accounts')).toBe(1));
    expect(lastCall(api, 'POST /v1/payment-accounts')!.body).toMatchObject({ kind: 'CARD', tail: '4417', label: 'Visa work' });
    expect(await screen.findByText(/Visa work/)).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('payment_account_added', { kind: 'card', source: 'inline' });
    expect(JSON.stringify(trackPortal.mock.calls)).not.toContain('4417');
  });

  it('refuses a name that looks like an account number, and anything but 4 digits, before asking the server', async () => {
    const { user, api } = portal([]);
    await chooseCard(user);
    await user.click(await screen.findByRole('button', { name: '+ Add card' }));
    await user.type(screen.getByLabelText('Last 4 digits'), '44');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Only the last 4 digits')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Last 4 digits'), '17');
    await user.type(screen.getByLabelText('Name'), '1234567');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Only the last 4 digits')).toBeInTheDocument();
    expect(api.count('POST /v1/payment-accounts')).toBe(0);
  });

  it('shows the server’s duplicate refusal in the pane', async () => {
    const { user } = portal([], undefined, { 'POST /v1/payment-accounts': () => fail(409, 'CONFLICT', { reason: 'DUPLICATE_ACCOUNT' }) });
    await chooseCard(user);
    await user.click(await screen.findByRole('button', { name: '+ Add card' }));
    await user.type(screen.getByLabelText('Last 4 digits'), '4417');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Already added')).toBeInTheDocument();
  });

  it('changes to another card from the list, counted with what was pre-chosen', async () => {
    const { user, api } = portal([account({}), account({ id: 'acc-2', label: 'Leumi Visa', tail: '9020', isDefault: false })], undefined, { 'POST /v1/expenses': () => ok(saved(), 201) });
    await chooseCard(user);
    await user.click(await screen.findByRole('button', { name: 'Change' }));
    await user.click(screen.getByRole('button', { name: /Leumi Visa/ }));
    expect(trackPortal).toHaveBeenCalledWith('payment_account_picked', { kind: 'card', place: 'expense', preselected: 'default' });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByTestId('save-moment-confirm'));
    await waitFor(() => expect(api.count('POST /v1/expenses')).toBe(1));
    expect(lastCall(api, 'POST /v1/expenses')!.body).toMatchObject({ paymentAccountId: 'acc-2' });
  });

  it('a firm submitter picks from the list and never sees Add or Edit', async () => {
    const submitter = { ...firmProfile(), role: 'SUBMITTER' as const };
    const { user } = portal([account({}), account({ id: 'acc-2', label: 'Leumi Visa', tail: '9020', isDefault: false })], submitter);
    await chooseCard(user);
    await user.click(await screen.findByRole('button', { name: 'Change' }));
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Add card' })).not.toBeInTheDocument();
  });

  it('offers no Add to a submitter with no card yet', async () => {
    const submitter = { ...firmProfile(), role: 'SUBMITTER' as const };
    const { user } = portal([], submitter);
    await chooseCard(user);
    expect(screen.queryByRole('button', { name: '+ Add card' })).not.toBeInTheDocument();
  });
});

describe('income goes into a bank account (MUT-1473, rule 4)', () => {
  it('reads Into <account> after Bank transfer on Received, and the save carries the account', async () => {
    const bank = account({ id: 'bank-1', kind: 'BANK', label: 'Leumi', tail: '5521', bankCode: '10' });
    const { user, api } = portal([account({}), bank], { ...firmProfile(), owned: true, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write', bills: 'read-write' }, income: { received: true, owed: true, customer: 'optional', owedNeedsMatter: false } }, { 'POST /v1/income': () => ok({ id: 'i1', kind: 'received' }, 201), 'GET /v1/payments': () => ok(page([])) }, `/p/${ORG_A}/owed?view=received&newIncome=received`);
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Amount'), '300');
    await user.click(within(dialog).getByRole('button', { name: /More details/ }));
    await user.click(within(dialog).getByText('Bank transfer'));
    expect(await within(dialog).findByText(/Into/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Leumi/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/4417/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save income' }));
    await user.click(await screen.findByTestId('save-moment-confirm'));
    await waitFor(() => expect(api.count('POST /v1/income')).toBe(1));
    expect(lastCall(api, 'POST /v1/income')!.body).toMatchObject({ kind: 'received', method: 'BANK', paymentAccountId: 'bank-1' });
  });
});
