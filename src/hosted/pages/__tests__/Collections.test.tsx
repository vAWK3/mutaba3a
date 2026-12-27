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

function portal(options: { features?: string[]; level?: () => Response; card?: unknown; run?: Record<string, unknown> | null; closed?: boolean; routes?: Record<string, () => Response> } = {}) {
  const person = me([profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'required', owedNeedsMatter: false } })]);
  person.user.features = options.features ?? ['customer_reminders', 'collections'];
  const api = stubApi({
    'GET /v1/me': () => ok(person),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/receivables': () => ok(page(RECEIVABLES)),
    [`GET /v1/customers/${C1}`]: () => ok(customer(C1, 'Al-Quds Bakery')),
    [`GET /v1/summaries/customers/${C1}`]: () => ok({ asOf: '2026-12-18', lastPaymentOn: null, currencies: [{ currency: 'ILS', outstanding: '1170.00', overdue: '1170.00', dueToday: '0.00', notYetDue: '0.00', unallocated: '0.00', status: 'OVERDUE', projects: [] }] }),
    'GET /v1/collections': (request) => {
      const state = request.url.searchParams.get('state');
      const run = options.run === null ? null : { ...listItem, ...options.run };
      return ok({ items: run && state === run.state.toLowerCase() ? [run] : [], nextCursor: null, closedFiles: options.closed ? [{ customerId: C1, currency: 'ILS', closedAt: '2026-12-20T09:00:00.000Z' }] : [] });
    },
    [`GET /v1/customers/${C1}/collections`]: () => ok(options.card ?? collections()),
    [`PUT /v1/customers/${C1}/collections/level`]: options.level ?? (() => ok({ customerId: C1, level: 'ESCALATE', levelSource: 'customer' })),
    [`POST /v1/customers/${C1}/reminders/draft`]: () => ok(draft),
    [`POST /v1/customers/${C1}/reminders`]: () => ok({ id: '11111111-1111-4111-8111-111111111111', remindedAt: '2026-12-22T09:00:00.000Z' }),
    ...options.routes,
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

  it('opens the step on the page itself: a fixed drawer inside the list would be sized by the list in older browsers', async () => {
    const { user } = portal();
    await user.click((await screen.findAllByTestId('collect-send'))[0]!);
    const drawer = await screen.findByRole('dialog');
    expect(screen.getAllByTestId('collect-send')[0]!.closest('.hp-coll-actions')).not.toBeNull();
    expect(drawer.closest('.hp-coll-actions')).toBeNull();
  });

  it('Escape closes the step, with the focus inside it', async () => {
    const { user } = portal();
    await user.click((await screen.findAllByTestId('collect-send'))[0]!);
    const drawer = await screen.findByRole('dialog');
    await user.click(await within(drawer).findByRole('textbox'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens the card, and puts the level back with a toast when the server refuses it', async () => {
    const { user, router } = portal({ level: () => fail(409, 'CONFLICT') });
    await router.navigate({ to: '.', search: { chase: `${C1}:ILS` } as never });
    const card = await screen.findByTestId('chase-card');
    await user.click(within(card).getByRole('radio', { name: 'Escalate' }));
    await waitFor(() => expect(within(card).getByRole('radio', { name: 'Reminders only' })).toBeChecked());
  });

  const row = async () => (await screen.findAllByTestId('collect-line'))[0]!;

  it('Open on an upcoming step, with no Send and no Remind in steps', async () => {
    const { user } = portal({ run: { stage: 'firm', dueOn: '2099-01-01', sent: ['friendly'] } });
    expect(await row()).toHaveTextContent('Firm reminder');
    expect(screen.queryByTestId('collect-send')).not.toBeInTheDocument();
    expect(screen.queryByTestId('collect-start')).not.toBeInTheDocument();
    await user.click(screen.getAllByTestId('collect-open')[0]!);
    expect(await screen.findByTestId('chase-card')).toBeInTheDocument();
  });

  it('shows the pause and the promised day on a paused row', async () => {
    portal({ run: { state: 'PAUSED', stage: null, dueOn: null, pauseReason: 'PROMISED', promisedOn: '2099-03-05' } });
    expect(await row()).toHaveTextContent('Paused until');
    expect(screen.queryByTestId('collect-send')).not.toBeInTheDocument();
  });

  it('offers Remind in steps and starts the run on a late row with none', async () => {
    const started = { ...collections().currencies[0]!.sequence, nextStep: { stage: 'friendly', dueOn: '2099-01-01', deadlineOn: null, due: false } };
    const { user, api } = portal({ run: null, routes: { [`POST /v1/customers/${C1}/collections/ILS/start`]: () => ok(started) } });
    await user.click((await screen.findAllByTestId('collect-start'))[0]!);
    expect(await screen.findByText('Steps started for Al-Quds Bakery')).toBeInTheDocument();
    expect(api.count(`POST /v1/customers/${C1}/collections/ILS/start`)).toBe(1);
  });

  it.each([
    [{ ready: true, missing: 0 }, 'Collection file · Ready'],
    [{ ready: false, missing: 2 }, 'Collection file · 2 missing'],
  ])('shows the file chip once every step is sent: %o', async (file, words) => {
    portal({ run: { stage: null, dueOn: null, stages: ['friendly', 'firm', 'final', 'prelegal'], sent: ['friendly', 'firm', 'final', 'prelegal'], file } });
    expect(await row()).toHaveTextContent(words);
    expect(screen.getAllByTestId('collect-open')[0]).toBeInTheDocument();
  });

  it('says All steps sent where there is no file', async () => {
    portal({ run: { stage: null, dueOn: null, sent: ['friendly', 'firm'], file: null } });
    expect(await row()).toHaveTextContent('All steps sent');
    expect(screen.queryByTestId('collect-file')).not.toBeInTheDocument();
  });

  it('reads File closed, with Open and no new start', async () => {
    portal({ run: null, closed: true });
    expect(await row()).toHaveTextContent('File closed');
    expect(screen.getAllByTestId('collect-open')[0]).toBeInTheDocument();
    expect(screen.queryByTestId('collect-start')).not.toBeInTheDocument();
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

describe('the chase drawer panes', () => {
  const ready = () => {
    const base = collections('ESCALATE');
    const entry = base.currencies[0]!;
    return {
      ...base,
      currencies: [
        {
          ...entry,
          documents: [{ id: R1, docType: 'TAX_INVOICE', number: '1042' }],
          sequence: { ...entry.sequence, nextStep: null, stepsSent: [{ stage: 'prelegal', on: '2099-01-01' }] },
          case: {
            available: true,
            ready: true,
            checklist: [
              { item: 'agreement', state: 'missing', source: null },
              { item: 'service_proof', state: 'met', source: 'document' },
              { item: 'attempts', state: 'met', source: 'log' },
              { item: 'prelegal', state: 'missing', source: null },
            ],
            evidence: [],
          },
        },
      ],
    };
  };
  const policy = { version: 1, custom: false, autoStart: false, minDaysBetweenSteps: 3, stages: ['friendly', 'firm', 'final', 'prelegal'].map((key, i) => ({ key, offsetDays: [3, 10, 21, 35][i], deadlineDays: key === 'prelegal' ? 30 : null })), defaults: { stages: [], minDaysBetweenSteps: 3 }, case: { minDaysOverdue: 60, minAmount: {}, minAttempts: 3 } };
  const open = async (options: Parameters<typeof portal>[0] = {}) => {
    const rendered = portal({ ...options, routes: { 'GET /v1/collections/policy': () => ok(policy), ...options.routes } });
    await rendered.router.navigate({ to: '.', search: { chase: `${C1}:ILS` } as never });
    return { ...rendered, card: await screen.findByTestId('chase-card') };
  };
  const posted = (api: ReturnType<typeof portal>['api'], path: string) => api.calls.find((c) => c.method !== 'GET' && c.url.pathname === path)?.body;
  const sequence = collections().currencies[0]!.sequence;

  it('Pause: a reason is needed, and the pause is sent with it', async () => {
    const path = `/v1/customers/${C1}/collections/ILS/pause`;
    const { user, api, card } = await open({ routes: { [`POST ${path}`]: () => ok({ ...sequence, state: 'PAUSED' }) } });
    await user.click(within(card).getByTestId('chase-pause'));
    const pane = await screen.findByTestId('chase-pause-pane');
    expect(screen.getByTestId('chase-pause-save')).toBeDisabled();
    await user.click(within(pane).getByRole('button', { name: 'Disputes the amount' }));
    await user.click(screen.getByTestId('chase-pause-save'));
    await waitFor(() => expect(posted(api, path)).toEqual({ reason: 'DISPUTED' }));
  });

  it('Log contact: saves the kind, today, and no free text', async () => {
    const path = `/v1/customers/${C1}/contact-attempts`;
    const { user, api, card } = await open({ routes: { [`POST ${path}`]: () => ok({ id: R1, at: '2026-12-22T09:00:00.000Z', stage: null, sequence: null }) } });
    await user.click(within(card).getByTestId('chase-log'));
    const pane = await screen.findByTestId('chase-log-pane');
    await user.click(within(pane).getByRole('button', { name: 'Meeting' }));
    await user.click(screen.getByTestId('chase-log-save'));
    await waitFor(() => expect(posted(api, path)).toMatchObject({ currency: 'ILS', channel: 'in_person' }));
  });

  it('Attach: needs a file, and shows its name', async () => {
    const { user, card } = await open({ card: ready() });
    await user.click(within(card).getAllByRole('button', { name: 'Attach' })[0]!);
    const pane = await screen.findByTestId('chase-attach-pane');
    expect(screen.getAllByRole('button', { name: 'Attach' }).at(-1)).toBeDisabled();
    await user.upload(within(pane).getByTestId('chase-attach-input'), new File(['%PDF'], 'agreement.pdf', { type: 'application/pdf' }));
    expect(pane).toHaveTextContent('agreement.pdf');
    expect(screen.getAllByRole('button', { name: 'Attach' }).at(-1)).toBeEnabled();
  });

  it('Download: lists the summary, the statement and the overdue documents of the ZIP', async () => {
    const { user, card } = await open({ card: ready() });
    await user.click(within(card).getByTestId('chase-download'));
    const pane = await screen.findByTestId('chase-download-pane');
    expect(pane).toHaveTextContent('Summary (PDF)');
    expect(pane).toHaveTextContent('Statement');
    expect(pane).toHaveTextContent('Tax invoice 1042');
  });

  it('names the day the sent pre-legal notice counts from, and shows no placeholder text', async () => {
    const { card } = await open({ card: ready() });
    await waitFor(() => expect(card).toHaveTextContent(/Ready from/));
    expect(card.textContent).not.toMatch(/\[|lawyer/i);
  });

  it('Settings: saves the steppers and the auto start, with no placeholder', async () => {
    const path = '/v1/collections/policy';
    const { user, api, card } = await open({ routes: { [`PUT ${path}`]: () => ok({ ...policy, version: 2, autoStart: true }) } });
    await user.click(within(card).getByTestId('chase-settings'));
    const pane = await screen.findByTestId('chase-settings-pane');
    expect(pane.textContent).not.toMatch(/\[|lawyer/i);
    await user.click(within(pane).getByRole('button', { name: 'Friendly reminder +1' }));
    await user.click(within(pane).getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted(api, path)).toMatchObject({ autoStart: true, stages: [{ key: 'friendly', offsetDays: 4 }, {}, {}, {}] }));
  });
});

describe('offline', () => {
  afterEach(() => vi.restoreAllMocks());

  it('disables the ✕ and Send on the Home item and says why', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const item = (customerId: string, name: string) => ({ customerId, name, currency: 'ILS', stage: 'friendly', dueOn: '2020-01-01', level: 'REMINDERS', stages: ['friendly', 'firm'], sent: [] });
    const card = { id: 'collections', type: 'collection_steps_due', rank: 1, urgency: 'due', count: 2, items: [item(C1, 'Al-Quds Bakery'), item(R1, 'Maya')], target: { route: 'remind', params: {} } };
    homePortal({ features: ['business_home', 'customer_reminders', 'collections'], read: () => ok(homeRead({ needsYou: { status: 'ok', cards: [card as never], overflow: {} } })), routes: { 'GET /v1/collections': () => ok({ items: [], nextCursor: null }) } });
    // The server caps and orders the card; the portal draws what it sends, in its order.
    const rows = await screen.findAllByTestId('collections-todo-row');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('Al-Quds Bakery'), expect.stringContaining('Maya')]);
    expect(screen.getByTestId('collections-todo-hide')).toBeDisabled();
    expect(screen.getByTestId('collections-todo-hide')).toHaveAttribute('title', 'Needs a connection');
    for (const send of screen.getAllByTestId('collections-todo-send')) expect(send).toBeDisabled();
  });
});
