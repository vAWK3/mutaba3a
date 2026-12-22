import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { C1, CUSTOMERS, R1, RECEIVABLES, customer, page } from './fixtures';
import { HOME, homeRead, portal as homePortal } from './businessHomeHarness';

/** MUT-2324 (epic MUT-2321): the To collect row, the chase card and drawer, the level, and Home's grouped item. */

const OWED = `/p/${ORG_A}/receivables`;
const SEQUENCE = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const listItem = { sequenceId: SEQUENCE, customerId: C1, customerName: 'Al-Quds Bakery', currency: 'ILS', state: 'ACTIVE', stage: 'friendly', dueOn: '2020-01-01', pauseReason: null, promisedOn: null, level: 'REMINDERS', stages: ['friendly', 'firm'], sent: [] };
const collections = (level: 'REMINDERS' | 'ESCALATE' = 'REMINDERS') => ({
  customerId: C1,
  level,
  levelSource: 'default',
  levelEditable: true,
  currencies: [
    {
      currency: 'ILS',
      outstanding: '1170.00',
      overdueCount: 1,
      oldestDueOn: '2026-10-01',
      sequence: { id: SEQUENCE, customerId: C1, currency: 'ILS', state: 'ACTIVE', anchorOn: '2026-10-01', startedAt: '2026-12-01T09:00:00.000Z', startedBy: 'person', pausedAt: null, pauseReason: null, promisedOn: null, endedAt: null, endReason: null, version: 1, nextStep: { stage: 'friendly', dueOn: '2020-01-01', deadlineOn: null, due: true }, stages: level === 'REMINDERS' ? ['friendly', 'firm'] : ['friendly', 'firm', 'final', 'prelegal'], stepsSent: [] },
      attempts: 0,
      contacts: [],
      case: { available: false },
    },
  ],
});
const draft = {
  customerName: 'Al-Quds Bakery',
  contact: { email: 'a@b.test', whatsapp: '972501234567' },
  language: 'en',
  currency: 'ILS',
  items: [{ receivableId: R1, documentType: 'TAX_INVOICE', documentNumber: '1042', dueDate: '2026-10-01', daysLate: 78, outstanding: '1170.00' }],
  statementUrl: 'https://app.test/s#abc',
  lastRemindedAt: null,
  lastChannel: null,
  askFirst: false,
  stage: 'friendly',
  sequenceId: SEQUENCE,
};

function portal(options: { features?: string[]; level?: () => Response; card?: unknown } = {}) {
  const person = me([profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'required', owedNeedsMatter: false } })]);
  person.user.features = options.features ?? ['customer_reminders', 'collections'];
  const api = stubApi({
    'GET /v1/me': () => ok(person),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/receivables': () => ok(page(RECEIVABLES)),
    [`GET /v1/customers/${C1}`]: () => ok(customer(C1, 'Al-Quds Bakery')),
    [`GET /v1/summaries/customers/${C1}`]: () => ok({ asOf: '2026-12-18', lastPaymentOn: null, currencies: [{ currency: 'ILS', outstanding: '1170.00', overdue: '1170.00', dueToday: '0.00', notYetDue: '0.00', unallocated: '0.00', status: 'OVERDUE', projects: [] }] }),
    'GET /v1/collections': (request) => ok({ items: request.url.searchParams.get('state') === 'active' ? [listItem] : [], nextCursor: null }),
    [`GET /v1/customers/${C1}/collections`]: () => ok(options.card ?? collections()),
    [`PUT /v1/customers/${C1}/collections/level`]: options.level ?? (() => ok({ customerId: C1, level: 'ESCALATE', levelSource: 'customer' })),
    [`POST /v1/customers/${C1}/reminders/draft`]: () => ok(draft),
    [`POST /v1/customers/${C1}/reminders`]: () => ok({ id: '11111111-1111-4111-8111-111111111111', remindedAt: '2026-12-22T09:00:00.000Z' }),
  });
  return { ...renderPortal(OWED), api };
}

describe('To collect with collections', () => {
  it('shows Send on a due step and records it with the step and the sequence', async () => {
    const { user, api } = portal();
    await user.click((await screen.findAllByTestId('collect-send'))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Friendly reminder · Al-Quds Bakery' });
    expect(within(dialog).getByText(/Step 1 of 2/)).toBeInTheDocument();
    const text = (await within(dialog).findByRole('textbox')) as HTMLTextAreaElement;
    expect(text.value).toContain('A friendly reminder from');
    await user.click(within(dialog).getByTestId('remind-copy'));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === `/v1/customers/${C1}/reminders`)).toBe(true));
    expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === `/v1/customers/${C1}/reminders`)!.body).toMatchObject({ stage: 'friendly', sequenceId: SEQUENCE });
  });

  it('opens the card, and puts the level back with a toast when the server refuses it', async () => {
    const { user, router } = portal({ level: () => fail(409, 'CONFLICT') });
    await router.navigate({ to: '.', search: { chase: `${C1}:ILS` } as never });
    const card = await screen.findByTestId('chase-card');
    await user.click(within(card).getByRole('radio', { name: 'Escalate' }));
    await waitFor(() => expect(within(card).getByRole('radio', { name: 'Reminders only' })).toBeChecked());
  });

  it('looks as before while the flag is off', async () => {
    const { api } = portal({ features: ['customer_reminders'] });
    expect(await screen.findByRole('button', { name: 'Remind Al-Quds Bakery' })).toBeInTheDocument();
    expect(screen.queryByTestId('collect-send')).not.toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname.includes('collections'))).toBe(false);
  });
});

describe('the chase card', () => {
  const stage = (s: string) => ({ stage: s, on: '2026-12-10' });
  const card = (sequence: Record<string, unknown> | null, over: Record<string, unknown> = {}, entryOver: Record<string, unknown> = {}) => {
    const base = collections();
    const entry = base.currencies[0]!;
    return { ...base, ...over, currencies: [{ ...entry, sequence: sequence && { ...entry.sequence, ...sequence }, ...entryOver }] };
  };
  const open = async (response: unknown) => {
    const { router } = portal({ card: response });
    await router.navigate({ to: '.', search: { chase: `${C1}:ILS` } as never });
    return screen.findByTestId('chase-card');
  };

  it.each([
    ['not started', card(null), 'chase-start', 'Remind in steps'],
    ['due', card({}), 'chase-send', 'Friendly reminder'],
    ['upcoming', card({ nextStep: { stage: 'firm', dueOn: '2099-01-01', deadlineOn: null, due: false } }), null, 'From'],
    ['paused', card({ state: 'PAUSED', pauseReason: 'DISPUTED', nextStep: null }), 'chase-resume', 'Paused · Disputes the amount'],
    ['all sent', card({ nextStep: null, stepsSent: [stage('friendly'), stage('firm')] }), null, 'All steps sent'],
    ['closed', card(null, {}, { case: { available: true, actedAt: '2026-12-20T09:00:00.000Z', checklist: [], evidence: [] } }), 'chase-reopen', 'File closed'],
  ])('%s', async (_name, response, button, words) => {
    const element = await open(response);
    expect(element).toHaveTextContent(words);
    if (button) expect(within(element).getByTestId(button)).toBeInTheDocument();
    else expect(within(element).queryByTestId('chase-send')).not.toBeInTheDocument();
  });

  it('draws four nodes on Escalate and the level as plain words for someone who may not change it', async () => {
    const element = await open({ ...collections('ESCALATE'), levelEditable: false });
    expect(within(element).getByRole('img', { name: /Step 1 of 4/ })).toBeInTheDocument();
    expect(within(element).queryByRole('radio')).not.toBeInTheDocument();
    expect(element).toHaveTextContent('Escalate');
  });
});

describe('Home: Reminders to send', () => {
  const card = { id: 'collections', type: 'collection_steps_due', rank: 1, urgency: 'due', count: 1, items: [{ customerId: C1, name: 'Al-Quds Bakery', currency: 'ILS', stage: 'friendly', dueOn: '2020-01-01', level: 'REMINDERS', stages: ['friendly', 'firm'], sent: [] }], target: { route: 'remind', params: {} } };
  const home = (features: string[]) =>
    homePortal({
      features,
      read: () => ok(homeRead({ needsYou: { status: 'ok', cards: [card as never], overflow: {} } })),
      routes: {
        [`POST ${HOME}/home/dismissals`.replace('/p/', '/v1/profiles/')]: () => ok({ item: 'collection_steps_due', until: '2026-12-23T00:00:00.000Z' }),
        [`DELETE ${HOME}/home/dismissals/collection_steps_due`.replace('/p/', '/v1/profiles/')]: () => new Response(null, { status: 204 }),
        'GET /v1/collections': () => ok({ items: [], nextCursor: null }),
      },
    });

  it('shows the grouped item, hides it until tomorrow and brings it back with Undo', async () => {
    const { user, api } = home(['business_home', 'customer_reminders', 'collections']);
    expect(await screen.findByTestId('collections-todo-row')).toHaveTextContent('Al-Quds Bakery');
    await user.click(screen.getByTestId('collections-todo-hide'));
    expect(await screen.findByText('Hidden until tomorrow')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'DELETE' && c.url.pathname.endsWith('/home/dismissals/collection_steps_due'))).toBe(true));
  });

  it('draws nothing of it while the flag is off', async () => {
    home(['business_home', 'customer_reminders']);
    await screen.findByRole('region', { name: 'Add' });
    expect(screen.queryByTestId('collections-todo')).not.toBeInTheDocument();
  });
});
