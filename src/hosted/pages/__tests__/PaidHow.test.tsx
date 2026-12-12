import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { typedDay } from '../../../lib/dateGrid';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { resetSaveMomentForTests } from '../../components/SaveMoment/saveMomentStore';
import { useSavedFlashStore } from '../../../lib/savedFlashStore';
import { page } from './fixtures';
import { bill, day, firmProfile } from './billFixtures';

/** MUT-1420 (ADR-481, pick A): "How was it paid?" in the Log expense drawer. */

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
const NEW = `/p/${ORG_A}/expenses?newExpense=true`;
const saved = (extra: Record<string, unknown> = {}) => ({
  id: 'e1', occurredOn: day(0), amount: '12.50', currency: 'ILS', title: null, vendor: 'Shop', categoryId: 'cat-1', customerId: null, projectId: null, notes: null,
  createdByUserId: 'u1', version: 1, createdAt: '', updatedAt: '', paidWith: null, ...extra,
});

function portal(account: ReturnType<typeof me>, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(account),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok(CATEGORIES),
    'GET /v1/expenses': () => ok(page([])),
    'GET /v1/vendors': () => ok({ items: [] }),
    ...routes,
  });
  return { ...renderPortal(NEW), api };
}

const lastCall = (api: ReturnType<typeof stubApi>, key: string) => [...api.calls].reverse().find((c) => `${c.method} ${c.url.pathname}` === key);

async function fill(user: ReturnType<typeof portal>['user']) {
  await user.type(await screen.findByPlaceholderText('0.00'), '12.50');
  await user.selectOptions(await screen.findByDisplayValue('Choose a category'), 'cat-1');
}

describe('How was it paid? (MUT-1420)', () => {
  it('asks on a business profile with the four paid answers and Not paid yet, and a paid answer is saved with the expense', async () => {
    const { user, api } = portal(me([firmProfile()]), { 'POST /v1/expenses': () => ok(saved({ paidWith: 'CARD' }), 201) });
    await fill(user);
    const question = await screen.findByRole('group', { name: 'How was it paid?' });
    expect(within(question).getAllByRole('button').map((b) => b.textContent)).toEqual(['Cash', 'Card', 'Cheque', 'Bank transfer', 'Not paid yet']);
    await user.click(within(question).getByRole('button', { name: 'Card' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByTestId('save-moment-confirm'));
    await waitFor(() => expect(api.count('POST /v1/expenses')).toBe(1));
    expect(lastCall(api, 'POST /v1/expenses')!.body).toMatchObject({ paidWith: 'CARD' });
    expect(trackPortal).toHaveBeenCalledWith('expense_paid_answered', { answer: 'card', source: 'manual' });
  });

  it('a tap on the chosen answer clears it, and Later (no answer) saves none', async () => {
    const { user, api } = portal(me([firmProfile()]), { 'POST /v1/expenses': () => ok(saved(), 201) });
    await fill(user);
    const question = await screen.findByRole('group', { name: 'How was it paid?' });
    await user.click(within(question).getByRole('button', { name: 'Cash' }));
    expect(within(question).getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(question).getByRole('button', { name: 'Cash' }));
    expect(within(question).getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByTestId('save-moment-confirm'));
    await waitFor(() => expect(api.count('POST /v1/expenses')).toBe(1));
    expect(lastCall(api, 'POST /v1/expenses')!.body).not.toHaveProperty('paidWith');
    expect(trackPortal).toHaveBeenCalledWith('expense_paid_answered', { answer: 'none', source: 'manual' });
  });

  it('does not ask on a personal profile', async () => {
    const { user } = portal(me([profile({ type: 'PERSONAL', owned: true, firm: false, role: null })]));
    await fill(user);
    expect(screen.queryByRole('group', { name: 'How was it paid?' })).not.toBeInTheDocument();
  });

  it('offers the paid answers only where bills may not be written', async () => {
    const { user } = portal(me([firmProfile('read')]));
    await fill(user);
    const question = await screen.findByRole('group', { name: 'How was it paid?' });
    expect(within(question).queryByRole('button', { name: 'Not paid yet' })).not.toBeInTheDocument();
    expect(within(question).getAllByRole('button')).toHaveLength(4);
  });

  it('Not paid yet shows the due date 30 days on, saves the expense, then makes it a bill on that date', async () => {
    const { user, api } = portal(me([firmProfile()]), {
      'POST /v1/expenses': () => ok(saved(), 201),
      'POST /v1/expenses/e1/make-bill': () => ok(bill(), 201),
    });
    await fill(user);
    const question = await screen.findByRole('group', { name: 'How was it paid?' });
    await user.click(within(question).getByRole('button', { name: 'Not paid yet' }));
    expect(within(question).getByLabelText('Due date')).toHaveValue(typedDay(day(30)));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.count('POST /v1/expenses/e1/make-bill')).toBe(1));
    expect(lastCall(api, 'POST /v1/expenses/e1/make-bill')!.body).toEqual({ dueDate: day(30) });
    expect(lastCall(api, 'POST /v1/expenses/e1/make-bill')!.headers.get('If-Match')).toBe('1');
    expect(trackPortal).toHaveBeenCalledWith('expense_paid_answered', { answer: 'unpaid', source: 'manual' });
  });

  it('puts the answer in plain words when make-bill refuses', async () => {
    const { user } = portal(me([firmProfile()]), {
      'POST /v1/expenses': () => ok(saved(), 201),
      'POST /v1/expenses/e1/make-bill': () => fail(409, 'CONFLICT', { reason: 'MONTH_CLOSED' }),
    });
    await fill(user);
    await user.click(within(await screen.findByRole('group', { name: 'How was it paid?' })).getByRole('button', { name: 'Not paid yet' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('That month is closed')).toBeInTheDocument();
  });
});
