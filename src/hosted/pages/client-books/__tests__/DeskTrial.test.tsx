import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats, Schemas } from '../../../api/client';
import { emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { formatDay, trialLastDayOf, trialTodayOf } from '../../../format/dates';

/**
 * MUT-1353 (epic MUT-1351, ADR-469, wireframe A): the accountant gives a trial in Add client (on by default at the cap,
 * a plan after the pilot), sees it on the desk, and changes its length in the customer drawer. With a trial there is
 * no Take card.
 */
const CAFE = '11111111-1111-4111-8111-111111111111';
const U_CAFE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PILOT = { phase: 'pilot' as const, maxDays: 60 };
const AFTER = { phase: 'after' as const, maxDays: 30 };
const today = trialTodayOf();
const shift = (days: number) => trialLastDayOf(today, days + 1);

const book = (over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats => ({
  profileId: CAFE, name: 'Café Nour', ownerName: 'Samer Haddad', sharedSince: '2026-11-01T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, entriesThisMonth: 2, lastActivityAt: null, ...over,
});
type Trial = NonNullable<Schemas['ProvisionedCustomerRow']['trial']>;
const trialOf = (over: Partial<Trial> = {}): Trial => ({
  phase: 'pilot', tier: 'BUSINESS', startDay: shift(-10), lastDay: shift(49), endsAt: `${shift(49)}T21:59:59.000Z`, days: 60, maxDays: 60, changeable: true, ...over,
});
const customer = (over: Partial<Schemas['ProvisionedCustomerRow']> = {}): Schemas['ProvisionedCustomerRow'] => ({
  userId: U_CAFE, email: 'samer@cafenour.ps', displayName: 'Samer Haddad', profile: { id: CAFE, name: 'Café Nour' }, provisionedAt: '2026-11-01T09:00:00.000Z',
  state: 'awaiting_claim', link: { expiresAt: '2026-11-15T09:00:00.000Z', mailStatus: 'SENT' }, paid: false, trial: null, ...over,
});
const PLANS = [
  { plan: 'solo', catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } }, limits: { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100 } },
  { plan: 'business', catalog: { ILS: { month: 8900, year: 89000 }, USD: { month: 2700, year: 27000 } }, limits: { businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500 } },
  { plan: 'firm', catalog: { ILS: { month: 24900, year: 249000 }, USD: { month: 7500, year: 75000 } }, limits: { businesses: 6, partners: 2, documentsPerMonth: 1000, scansPerMonth: 2000 } },
];

function desk(path: string, { policy = PILOT, customers = [] as Schemas['ProvisionedCustomerRow'][], routes = {} as Record<string, Handler> } = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: true, plans: PLANS, vatRate: { country: 'IL', percent: 18 } }),
    'GET /v1/clients': () => ok({ items: customers.length ? [book()] : [] }),
    'GET /v1/accountant/customers': () => ok({ items: customers, nextBefore: null, trialPolicy: policy }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const created = (trial: Record<string, unknown> | null) => ({
  status: 'created', customer: { userId: U_CAFE, email: 'samer@cafenour.ps', displayName: 'Samer Haddad' }, profile: { id: CAFE, name: 'Café Nour' }, claimCode: '481702', linkExpiresAt: '2026-11-15T09:00:00.000Z', mailSent: true, trial,
});
const givenTrial = (days: number, tier = 'BUSINESS', phase = 'pilot') => ({ phase, tier, startDay: today, lastDay: trialLastDayOf(today, days), endsAt: `${trialLastDayOf(today, days)}T21:59:59.000Z`, days });

async function fill(user: ReturnType<typeof desk>['user']) {
  await user.click((await screen.findAllByRole('button', { name: 'Add client' }))[0]!);
  const dialog = await screen.findByRole('dialog', { name: 'Add client' });
  await user.type(within(dialog).getByLabelText('Client name'), 'Samer Haddad');
  await user.type(within(dialog).getByLabelText('Business name'), 'Café Nour');
  await user.type(within(dialog).getByLabelText('Email'), 'samer@cafenour.ps');
  return dialog;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Add client with a trial (pilot)', () => {
  it('starts on at 60 days with the last day shown, sends it, and ends at the code with Done only', async () => {
    const posts: unknown[] = [];
    const { user } = desk('/client-books', { routes: { 'POST /v1/accountant/customers': (req) => (posts.push(req.body), ok(created(givenTrial(60)), 201)) } });
    const dialog = await fill(user);
    expect(within(dialog).getByRole('switch', { name: 'Free trial · Business' })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).getByLabelText('Days')).toHaveValue('60');
    expect(within(dialog).getByText('Up to 60')).toBeInTheDocument();
    expect(within(dialog).getByText(`Ends ${formatDay(trialLastDayOf(today, 60), 'en')}`)).toBeInTheDocument();
    // No plan to choose in the pilot.
    expect(within(dialog).queryByRole('radiogroup')).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByTestId('desk-trial-given')).toHaveTextContent(`Free Business trial until ${formatDay(trialLastDayOf(today, 60), 'en')}`);
    expect(posts[0]).toMatchObject({ trial: { days: 60 } });
    expect((posts[0] as { trial: object }).trial).not.toHaveProperty('plan');
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Take card' })).toBeNull();
  });

  it('follows the typed days, and refuses more than the cap before sending', async () => {
    const posts: unknown[] = [];
    const { user } = desk('/client-books', { routes: { 'POST /v1/accountant/customers': (req) => (posts.push(req.body), ok(created(givenTrial(14)), 201)) } });
    const dialog = await fill(user);
    const days = within(dialog).getByLabelText('Days');
    await user.clear(days);
    await user.type(days, '61');
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(within(dialog).getByText('1 to 60 days')).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await user.clear(days);
    await user.type(days, '14');
    expect(within(dialog).getByText(`Ends ${formatDay(trialLastDayOf(today, 14), 'en')}`)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    await within(dialog).findByTestId('desk-trial-given');
    expect(posts[0]).toMatchObject({ trial: { days: 14 } });
  });

  it('without a trial is today’s set-up: no trial sent, and Take card follows the code', async () => {
    const posts: unknown[] = [];
    const { user } = desk('/client-books', { routes: { 'POST /v1/accountant/customers': (req) => (posts.push(req.body), ok(created(null), 201)) } });
    const dialog = await fill(user);
    await user.click(within(dialog).getByRole('switch', { name: 'Free trial · Business' }));
    expect(within(dialog).queryByLabelText('Days')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByRole('button', { name: 'Take card' })).toBeInTheDocument();
    expect(posts[0]).not.toHaveProperty('trial');
  });

  it('when trials were switched off meanwhile, offers Add without trial, which sends again without it', async () => {
    const posts: unknown[] = [];
    let first = true;
    const { user } = desk('/client-books', {
      routes: {
        'POST /v1/accountant/customers': (req) => {
          posts.push(req.body);
          if (first) {
            first = false;
            return fail(422, 'VALIDATION_FAILED', { reason: 'TRIALS_OFF' });
          }
          return ok(created(null), 201);
        },
      },
    });
    const dialog = await fill(user);
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Free trials are off right now.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add without trial' }));
    expect(await within(dialog).findByRole('button', { name: 'Take card' })).toBeInTheDocument();
    expect(posts).toHaveLength(2);
    expect(posts[1]).not.toHaveProperty('trial');
  });

  it('shows no trial section while trials are off', async () => {
    const { user } = desk('/client-books', { policy: null as never });
    const dialog = await fill(user);
    expect(within(dialog).queryByRole('switch', { name: /Free trial/ })).toBeNull();
  });
});

describe('Add client with a trial (after the pilot)', () => {
  it('asks for a plan (none chosen), with VAT-exclusive monthly prices in the client’s currency', async () => {
    const posts: unknown[] = [];
    const { user } = desk('/client-books', { policy: AFTER, routes: { 'POST /v1/accountant/customers': (req) => (posts.push(req.body), ok(created(givenTrial(30, 'SOLO', 'after')), 201)) } });
    const dialog = await fill(user);
    expect(within(dialog).getByRole('switch', { name: 'Free trial' })).toHaveAttribute('aria-checked', 'true');
    expect(within(dialog).getByLabelText('Days')).toHaveValue('30');
    const plans = within(dialog).getByRole('radiogroup', { name: 'Plan' });
    expect(within(plans).getAllByRole('radio').every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    // Palestine (the form's default country) is in dollars; never VAT.
    expect(plans).toHaveTextContent(/\$12/);
    expect(within(dialog).getByText('These prices do not include VAT')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(within(dialog).getByText('Choose a plan')).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await user.click(within(plans).getByRole('radio', { name: /Solo/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    await within(dialog).findByTestId('desk-trial-given');
    expect(posts[0]).toMatchObject({ trial: { days: 30, plan: 'SOLO' } });
  });
});

describe('the trial on the desk', () => {
  it('reads "Trial until <date>" on the row, with no Take card', async () => {
    const trial = trialOf();
    desk('/client-books', { customers: [customer({ trial })] });
    const table = await screen.findByRole('table', { name: 'Client books' });
    const row = within(table).getAllByRole('row').find((r) => r.textContent?.includes('Café Nour'))!;
    expect(row).toHaveTextContent(`Trial until ${formatDay(trial.lastDay, 'en')}`);
    expect(within(row).queryByRole('button', { name: /Take card/ })).toBeNull();
  });

  it('turns to "Trial ends in N days" in the last week', async () => {
    desk('/client-books', { customers: [customer({ state: 'claimed', trial: trialOf({ lastDay: shift(5) }) })] });
    const table = await screen.findByRole('table', { name: 'Client books' });
    expect(table).toHaveTextContent('Trial ends in 5 days');
    // Claimed and on a trial: Active, not Needs card.
    expect(table).not.toHaveTextContent('Needs card');
  });
});

describe('Change length', () => {
  it('opens in place with the cap and the first day, follows the typed days, and saves', async () => {
    const puts: unknown[] = [];
    const trial = trialOf();
    const { user } = desk(`/client-books?customer=${U_CAFE}`, {
      customers: [customer({ trial })],
      routes: { [`PUT /v1/accountant/customers/${U_CAFE}/trial`]: (req) => (puts.push(req.body), ok({ ...trial, days: 45, lastDay: trialLastDayOf(trial.startDay, 45) })) },
    });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(`Trial until ${formatDay(trial.lastDay, 'en')}`)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Change length' }));
    const days = within(dialog).getByLabelText('Days');
    expect(days).toHaveValue('60');
    expect(within(dialog).getByText(`Up to 60 · Started ${formatDay(trial.startDay, 'en')}`)).toBeInTheDocument();
    await user.clear(days);
    await user.type(days, '45');
    expect(within(dialog).getByText(`Ends ${formatDay(trialLastDayOf(trial.startDay, 45), 'en')}`)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts).toEqual([{ days: 45 }]));
  });

  it('refuses a last day before today without sending', async () => {
    const puts: unknown[] = [];
    const trial = trialOf();
    const { user } = desk(`/client-books?customer=${U_CAFE}`, { customers: [customer({ trial })], routes: { [`PUT /v1/accountant/customers/${U_CAFE}/trial`]: (req) => (puts.push(req.body), ok(trial)) } });
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Change length' }));
    const days = within(dialog).getByLabelText('Days');
    await user.clear(days);
    await user.type(days, '5');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('At least 11 days')).toBeInTheDocument();
    expect(puts).toHaveLength(0);
  });

  it('has no Change length once the trial can’t change', async () => {
    desk(`/client-books?customer=${U_CAFE}`, { customers: [customer({ trial: trialOf({ changeable: false }) })] });
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/Trial until/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Change length' })).toBeNull();
  });

  it('shows the server’s refusal as a banner', async () => {
    const trial = trialOf();
    const { user } = desk(`/client-books?customer=${U_CAFE}`, { customers: [customer({ trial })], routes: { [`PUT /v1/accountant/customers/${U_CAFE}/trial`]: () => fail(409, 'TRIAL_OTHER_GRANT') } });
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Change length' }));
    await user.clear(within(dialog).getByLabelText('Days'));
    await user.type(within(dialog).getByLabelText('Days'), '50');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Another free period covers this client.')).toBeInTheDocument();
  });
});
