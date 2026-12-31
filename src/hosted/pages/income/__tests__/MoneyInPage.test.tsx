import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { payDateIn } from '../../../data/moneyIn';
import { moneyRows, rowsOfKind } from '../moneyInRows';

/** MUT-2622 (ADR-795): Money in on You: the kind is optional and changeable, a month is asked and answered, and nothing shows with `money_in` off. */
const YOU = profile({ id: ORG_A, name: 'Nour', type: 'PERSONAL', isPersonalDefault: true, owned: true, writerOfRecord: null, income: { received: true, owed: true, customer: 'optional' } as never, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } as never });
const ITEM = '7b000000-0000-4000-8000-000000000001';
const PAY = '7c000000-0000-4000-8000-000000000001';
const item = (o: Record<string, unknown> = {}) => ({ id: ITEM, kind: 'INCOME', currency: 'ILS', amount: '11400.00', upTo: null, intervalMonths: 1, startMonth: '2026-10', categoryId: null, vendorId: null, customerId: null, name: 'Al-Madar', endMonth: null, nextMonth: '2026-12', thisMonth: null, moneyKind: 'SALARY', payDay: 10, businessId: null, answer: null, version: 1, ...o });
const question = (o: Record<string, unknown> = {}) => ({ itemId: ITEM, month: '2026-12', dueOn: '2026-12-10', amount: '11400.00', currency: 'ILS', statement: null, ...o });
const payment = (o: Record<string, unknown> = {}) => ({ id: PAY, number: 'P-1', customerId: null, projectId: null, origin: 'capture', capturedBy: { userId: me([YOU]).user.id, displayName: 'Nour' }, currency: 'ILS', amount: '750.00', receivedOn: '2026-12-03', status: 'POSTED', allocations: [], allocated: '0.00', unallocated: '750.00', method: 'BANK', version: 3, captureSource: null, reversalReason: null, ...o });

/** MUT-2782: a payment as `/v1/profile-entries` lists it. */
const entry = (p: ReturnType<typeof payment> & Record<string, unknown>) => ({
  kind: 'received',
  profileId: ORG_A,
  createdAt: '2026-12-03T08:00:00.000Z',
  createdByUserId: me([YOU]).user.id,
  origin: p.origin,
  settlesOwedId: null,
  settlesOwedIds: [],
  replacesPaymentId: null,
  income: { id: p.id, kind: 'received', amount: p.amount, currency: p.currency, occurredOn: p.receivedOn, customerId: p.customerId, projectId: null, status: p.status === 'REVERSED' ? 'reversed' : 'unallocated', reversalReason: p.reversalReason, version: p.version, payer: p.payer, moneyKind: p.moneyKind, onStatement: p.onStatement },
});

function page(o: { features?: string[]; items?: unknown[]; questions?: unknown[]; payments?: unknown[]; routes?: Record<string, Handler>; path?: string } = {}) {
  const person = me([YOU]);
  person.user.features = o.features ?? ['money_in'];
  let questions = o.questions ?? [];
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(person),
    'GET /v1/payments': () => ok({ items: o.payments ?? [], nextCursor: null }),
    'GET /v1/profile-entries': () => ok({ items: ((o.payments ?? []) as Parameters<typeof entry>[0][]).map(entry), nextCursor: null }),
    'GET /v1/regular-items': () => ok({ month: '2026-12', items: o.items ?? [], suggestions: [], yearly: [], questions }),
    [`PUT /v1/regular-items/${ITEM}/months/2026-12`]: (r) => {
      questions = [];
      const body = r.body as { answer: string; amount?: string };
      return ok({ answer: { state: body.answer, amount: body.amount ?? '11400.00', paymentId: PAY, withdrawalId: null } });
    },
    [`DELETE /v1/regular-items/${ITEM}/months/2026-12`]: () => ok({ answer: null }),
    ...o.routes,
  });
  const sent = (method: string, path: string) => api.calls.filter((c) => c.method === method && c.url.pathname === path);
  return { ...api, sent, ...renderPortal(o.path ?? `/p/${ORG_A}/owed`) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T10:00:00Z') });
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('with money_in off', () => {
  it('is today’s Income page and asks nothing new', async () => {
    const { sent } = page({ features: [] });
    expect(await screen.findByRole('heading', { level: 1, name: 'Income' })).toBeInTheDocument();
    expect(screen.queryByText('Money in')).not.toBeInTheDocument();
    expect(sent('GET', '/v1/regular-items')).toHaveLength(0);
  });
});

describe('Money in', () => {
  it('opens empty with Add salary', async () => {
    page();
    expect(await screen.findByRole('heading', { level: 1, name: 'Money in' })).toBeInTheDocument();
    expect(await screen.findByText('No money in yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add salary' })).toBeInTheDocument();
  });

  it('asks about the month, records it on Received and takes it back on Undo', async () => {
    const { user, sent } = page({ items: [item()], questions: [question()] });
    const asked = await screen.findByTestId('money-questions');
    expect(within(asked).getByRole('group', { name: 'Salary · December' })).toBeInTheDocument();
    await user.click(within(asked).getByRole('button', { name: 'Received' }));
    await waitFor(() => expect(screen.queryByTestId('money-questions')).not.toBeInTheDocument());
    expect(sent('PUT', `/v1/regular-items/${ITEM}/months/2026-12`)[0]!.body).toEqual({ answer: 'RECEIVED' });
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent('DELETE', `/v1/regular-items/${ITEM}/months/2026-12`)).toHaveLength(1));
  });

  it('changes the amount for this month and the coming ones', async () => {
    const { user, sent } = page({ items: [item()], questions: [question()] });
    await user.click(within(await screen.findByTestId('money-questions')).getByRole('button', { name: 'Change' }));
    const drawer = await screen.findByRole('dialog');
    await user.clear(within(drawer).getByRole('textbox'));
    await user.type(within(drawer).getByRole('textbox'), '12000');
    await user.click(within(drawer).getByRole('switch', { name: 'For the coming months too' }));
    await user.click(within(drawer).getByRole('button', { name: 'Received' }));
    await waitFor(() => expect(sent('PUT', `/v1/regular-items/${ITEM}/months/2026-12`)[0]?.body).toEqual({ answer: 'RECEIVED', amount: '12000.00', ahead: true }));
  });

  it('links the statement’s money and offers no Not received', async () => {
    const { user, sent } = page({ items: [item()], questions: [question({ statement: { paymentId: PAY, amount: '11320.00' } })] });
    const asked = await screen.findByTestId('money-questions');
    expect(within(asked).getByText(/In the statement/)).toBeInTheDocument();
    expect(within(asked).queryByRole('button', { name: 'Not received' })).not.toBeInTheDocument();
    await user.click(within(asked).getByRole('button', { name: 'Received' }));
    await waitFor(() => expect(sent('PUT', `/v1/regular-items/${ITEM}/months/2026-12`)[0]?.body).toEqual({ answer: 'RECEIVED', paymentId: PAY }));
  });

  it('saves money with no kind', async () => {
    const { user, sent } = page({ routes: { 'POST /v1/income': () => ok({ id: PAY }, 201) } });
    await user.click(await screen.findByRole('button', { name: 'Add' }));
    const drawer = await screen.findByRole('dialog');
    await user.type(within(drawer).getByRole('textbox', { name: 'Amount' }), '500');
    await user.type(within(drawer).getByRole('textbox', { name: 'From' }), 'Aunt Suad');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent('POST', '/v1/income')[0]?.body).toEqual({ kind: 'received', amount: '500.00', currency: 'ILS', occurredOn: '2026-12-25', payer: 'Aunt Suad' }));
  });

  it('a salary repeats by default: the item, then this month once its payday has passed', async () => {
    let added = false;
    const { user, sent } = page({
      routes: {
        'POST /v1/regular-items': () => {
          added = true;
          return ok({ item: item() }, 201);
        },
        'GET /v1/regular-items': () => ok({ month: '2026-12', items: added ? [item()] : [], suggestions: [], yearly: [], questions: added ? [question()] : [] }),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Add salary' }));
    const drawer = await screen.findByRole('dialog');
    await user.type(within(drawer).getByRole('textbox', { name: 'Amount' }), '11400');
    await user.type(within(drawer).getByRole('textbox', { name: 'Employer' }), 'Al-Madar');
    expect(within(drawer).getByRole('switch', { name: 'Repeats every month' })).toHaveAttribute('aria-checked', 'true');
    await user.selectOptions(within(drawer).getByRole('combobox', { name: 'Payday' }), '10');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent('PUT', `/v1/regular-items/${ITEM}/months/2026-12`)[0]?.body).toEqual({ answer: 'RECEIVED' }));
    expect(sent('POST', '/v1/regular-items')[0]!.body).toMatchObject({ kind: 'INCOME', name: 'Al-Madar', moneyKind: 'SALARY', payDay: 10, amount: '11400.00', startMonth: '2026-12' });
  });

  it('offers Add a kind on a row without one, and changes it from the entry', async () => {
    const { user, sent } = page({
      payments: [payment()],
      routes: {
        [`GET /v1/payments/${PAY}`]: () => ok(payment()),
        [`PATCH /v1/income/${PAY}`]: () => ok({ id: PAY }),
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Add a kind' }));
    const drawer = await screen.findByRole('dialog');
    await user.click(within(drawer).getByRole('button', { name: 'Gift' }));
    await waitFor(() => expect(sent('PATCH', `/v1/income/${PAY}`)[0]?.body).toEqual({ moneyKind: 'GIFT' }));
    expect(sent('PATCH', `/v1/income/${PAY}`)[0]!.headers.get('If-Match')).toBe('3');
  });
});

describe('Money in with more than one page (MUT-2782)', () => {
  const rowsText = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => r.textContent ?? '');
  const feed: Handler = (r) =>
    r.url.searchParams.get('cursor') === 'two'
      ? ok({ items: [entry(payment({ id: 'p3', receivedOn: '2026-10-02', payer: 'October', moneyKind: 'GIFT' }))], nextCursor: null })
      : ok({
          items: [
            entry(payment({ id: 'p1', receivedOn: '2026-12-09', payer: 'December', moneyKind: 'GIFT' })),
            entry(payment({ id: 'gone', receivedOn: '2026-12-01', payer: 'Reversed', status: 'REVERSED' })),
            entry(payment({ id: 'p2', receivedOn: '2026-11-05', payer: 'November' })),
          ],
          nextCursor: 'two',
        });

  it('shows the newest first, down to the oldest, and keeps that under a filter', async () => {
    const { user, sent } = page({ routes: { 'GET /v1/profile-entries': feed } });
    await screen.findByRole('table');
    expect(rowsText()).toEqual([expect.stringContaining('December'), expect.stringContaining('November')]);
    expect(screen.queryByText('Reversed')).not.toBeInTheDocument();
    expect(sent('GET', '/v1/profile-entries')[0]!.url.searchParams.getAll('kinds')).toEqual(['received']);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(rowsText()).toHaveLength(3));
    expect(rowsText()).toEqual([expect.stringContaining('December'), expect.stringContaining('November'), expect.stringContaining('October')]);
    await user.click(within(screen.getByRole('group', { name: 'Kind' })).getByRole('button', { name: 'Gift' }));
    expect(rowsText()).toEqual([expect.stringContaining('December'), expect.stringContaining('October')]);
    expect(sent('GET', '/v1/payments')).toHaveLength(0);
  });
});

describe('rows', () => {
  const own = { id: 'w1', business: { id: 'b', name: 'Lilac' }, amount: '8000.00', currency: 'ILS', occurredOn: '2026-12-10' };
  it('mixes what was received with what the person paid themselves, newest first, and filters by kind', () => {
    const rows = moneyRows([entry(payment({ moneyKind: 'GIFT', payer: 'Aunt' })), entry(payment({ id: 'p2', receivedOn: '2026-11-01' }))] as never, [own] as never, () => undefined, false);
    expect(rows.map((r) => r.id)).toEqual(['w1', PAY, 'p2']);
    expect(rowsOfKind(rows, 'none').map((r) => r.id)).toEqual(['p2']);
    expect(rowsOfKind(rows, 'FROM_BUSINESS').map((r) => r.id)).toEqual(['w1']);
  });
  it('a payday past a short month’s end falls on its last day', () => {
    expect(payDateIn(31, '2026-11')).toBe('2026-11-30');
    expect(payDateIn(29, '2027-02')).toBe('2027-02-28');
  });
});
