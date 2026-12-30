import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import type { AccountantClientWithStats, Schemas } from '../../../api/client';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { stripeNavigation } from '../../../data/billingQueries';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-768 (accountant channel): the desk with the accountant's customers. States and chips, one next action per row,
 * the Add customer drawer and its code pane, the Customer drawer (new code, change email, Take card), a customer who
 * claims meanwhile, and Activating after Stripe.
 */
const CAFE = '11111111-1111-4111-8111-111111111111';
const BAKERY = '22222222-2222-4222-8222-222222222222';
const STUDIO = '33333333-3333-4333-8333-333333333333';
const LAYLA = '44444444-4444-4444-8444-444444444444';
const U_CAFE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const U_BAKERY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const U_STUDIO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const book = (profileId: string, name: string, ownerName: string, over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats => ({
  profileId, name, ownerName, sharedSince: '2026-11-01T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null, entriesThisMonth: 2, lastActivityAt: null, ...over,
});
const customer = (userId: string, profileId: string, name: string, over: Partial<Schemas['ProvisionedCustomerRow']> = {}): Schemas['ProvisionedCustomerRow'] => ({
  userId, email: `${name.toLowerCase().replace(/\W/g, '')}@example.ps`, displayName: `${name} Owner`, profile: { id: profileId, name }, provisionedAt: '2026-11-01T09:00:00.000Z',
  state: 'awaiting_claim', link: { expiresAt: '2026-11-15T09:00:00.000Z', mailStatus: 'SENT' }, paid: false, ...over,
});

const CLIENTS = [book(CAFE, 'Café Nour', 'Samer Haddad'), book(BAKERY, 'Bakery', 'Layla Saeed'), book(STUDIO, 'Studio', 'Rana Haddad'), book(LAYLA, 'Old client', 'Nabil Odeh', { status: 'ended', endedReason: 'revoked', endedAt: '2026-11-01T00:00:00.000Z' })];
const CUSTOMERS = [customer(U_CAFE, CAFE, 'Café Nour'), customer(U_BAKERY, BAKERY, 'Bakery', { state: 'link_expired' }), customer(U_STUDIO, STUDIO, 'Studio', { state: 'claimed' })];

function desk(path = '/client-books', routes: Record<string, Handler> = {}, customers: Schemas['ProvisionedCustomerRow'][] | null = CUSTOMERS, clients = CLIENTS) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: clients }),
    'GET /v1/accountant/customers': () => (customers === null ? fail(403, 'ACCOUNTANT_NOT_APPROVED') : ok({ items: customers, nextBefore: null })),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

/** The row's one next action, whichever it is. */
const NEXT = /Take card|New code|Resend link/;

const PLANS = [
  { plan: 'solo', catalog: { ILS: { month: 3900, year: 39000 }, USD: { month: 1200, year: 12000 } }, limits: { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100 } },
  { plan: 'business', catalog: { ILS: { month: 8900, year: 89000 }, USD: { month: 2700, year: 27000 } }, limits: { businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500 } },
  { plan: 'firm', catalog: { ILS: { month: 24900, year: 249000 }, USD: { month: 7500, year: 75000 } }, limits: { businesses: 6, partners: 2, documentsPerMonth: 1000, scansPerMonth: 2000 } },
];
const PRICED = { 'GET /v1/billing': () => ok({ configured: true, plans: PLANS, vatRate: { country: 'IL', percent: 18 } }) };

const created = (over: Record<string, unknown> = {}) => ({
  status: 'created', customer: { userId: U_CAFE, email: 'samer@cafenour.ps', displayName: 'Samer Haddad' }, profile: { id: CAFE, name: 'Café Nour' }, claimCode: '481702', linkExpiresAt: '2026-11-15T09:00:00.000Z', mailSent: true, ...over,
});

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

describe('the desk with customers', () => {
  it('shows a state word on every row, and one next action where the customer needs one', async () => {
    desk();
    const table = await screen.findByRole('table', { name: 'Client books' });
    const rowOf = (text: string) => within(table).getAllByRole('row').find((r) => r.textContent?.includes(text))!;
    expect(rowOf('Café Nour')).toHaveTextContent('Awaiting claim');
    // ADR-295: the card is the accountant's to take only before the claim.
    expect(await within(rowOf('Café Nour')).findByRole('button', { name: /Take card/ })).toBeInTheDocument();
    expect(rowOf('Bakery')).toHaveTextContent('Link expired');
    expect(within(rowOf('Bakery')).getByRole('button', { name: /Resend link/ })).toBeInTheDocument();
    expect(rowOf('Studio')).toHaveTextContent('Needs card');
    // Claimed: the customer pays at the end of their own setup, so the accountant has nothing to press.
    expect(within(rowOf('Studio')).queryByRole('button', { name: NEXT })).toBeNull();
    expect(rowOf('Old client')).toHaveTextContent('No longer shared');
    expect(rowOf('Old client')).toHaveClass('hp-row-ended');
  });

  it('offers New code on the row when the code is locked', async () => {
    desk('/client-books', {}, [customer(U_CAFE, CAFE, 'Café Nour', { state: 'code_locked' })]);
    const table = await screen.findByRole('table', { name: 'Client books' });
    const row = within(table).getAllByRole('row').find((r) => r.textContent?.includes('Café Nour'))!;
    expect(within(row).getByRole('button', { name: /New code/ })).toBeInTheDocument();
  });

  it('filters by chip, with counts', async () => {
    const { user } = desk();
    await screen.findByRole('table', { name: 'Client books' });
    const chips = screen.getByRole('group', { name: 'Show' });
    expect(within(chips).getByRole('button', { name: /All/ })).toHaveTextContent('4');
    expect(within(chips).getByRole('button', { name: /Awaiting claim/ })).toHaveTextContent('2');
    expect(within(chips).getByRole('button', { name: /Needs card/ })).toHaveTextContent('1');
    await user.click(within(chips).getByRole('button', { name: /Needs card/ }));
    expect(within(chips).getByRole('button', { name: /Needs card/ })).toHaveAttribute('aria-pressed', 'true');
    const table = screen.getByRole('table', { name: 'Client books' });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(table).toHaveTextContent('Studio');
    expect(table).not.toHaveTextContent('Café Nour');
  });

  it('is the plain client books for a person the operator has not approved: no chips, no Add customer', async () => {
    desk('/client-books', {}, null);
    expect(await screen.findByRole('table', { name: 'Client books' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add client' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
  });

  it('answers an empty desk with Add customer and the other way in', async () => {
    desk('/client-books', {}, [], []);
    expect(await screen.findByRole('heading', { name: 'No clients yet' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add client' }).length).toBeGreaterThan(0);
    expect(screen.getByText('or ask a client to share')).toBeInTheDocument();
  });
});

describe('Add customer', () => {
  async function fill(user: ReturnType<typeof desk>['user'], email = 'Samer@CafeNour.ps') {
    await user.click((await screen.findAllByRole('button', { name: 'Add client' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Add client' });
    await user.type(within(dialog).getByLabelText('Client name'), 'Samer Haddad');
    await user.type(within(dialog).getByLabelText('Business name'), 'Café Nour');
    await user.type(within(dialog).getByLabelText('Email'), email);
    return dialog;
  }

  it('opens on ?newCustomer, asks five things, creates, and shows the code and where the link went', async () => {
    const posts: { body: unknown; key: string | null }[] = [];
    const { user, router } = desk('/client-books', { 'POST /v1/accountant/customers': (req) => (posts.push({ body: req.body, key: req.headers.get('Idempotency-Key') }), ok(created(), 201)) });
    const dialog = await fill(user);
    expect(locationOf(router)).toContain('newCustomer=true');
    expect(within(dialog).getAllByRole('textbox')).toHaveLength(3);
    expect(within(dialog).getAllByRole('combobox')).toHaveLength(2);
    await user.selectOptions(within(dialog).getByLabelText('Language of the mail'), 'en');
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));

    expect(await within(dialog).findByText('Link sent to samer@cafenour.ps')).toBeInTheDocument();
    expect(within(dialog).getByTestId('claim-code')).toHaveAccessibleName('4 8 1 7 0 2');
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body).toEqual({ email: 'samer@cafenour.ps', displayName: 'Samer Haddad', profileName: 'Café Nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'en' });
    expect(posts[0]!.key).toMatch(/^[0-9a-f-]{36}$/);

    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(locationOf(router)).not.toContain('newCustomer');
  });

  it('goes straight on to Take card, keeping the code on screen and the country it was given', async () => {
    const assign = vi.spyOn(stripeNavigation, 'assign').mockImplementation(() => {});
    const bodies: unknown[] = [];
    const { user } = desk('/client-books', {
      ...PRICED,
      'POST /v1/accountant/customers': () => ok(created(), 201),
      [`POST /v1/accountant/customers/${U_CAFE}/checkout-session`]: (req) => (bodies.push(req.body), ok({ url: 'https://checkout.stripe.com/c/pay/new' })),
    });
    const dialog = await fill(user);
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Take card' }));

    expect(within(dialog).getByTestId('claim-code')).toHaveAccessibleName('4 8 1 7 0 2');
    expect(within(dialog).getByLabelText('Country')).toHaveValue('PS');
    expect(await within(dialog).findByTestId('plan-prices')).toHaveTextContent(/Monthly.*12\.00/);
    await user.type(within(dialog).getByLabelText('Address'), '12 Main St');
    await user.type(within(dialog).getByLabelText('City'), 'Ramallah');
    await user.type(within(dialog).getByLabelText('Postal code'), '00970');
    await user.click(within(dialog).getByRole('button', { name: 'Continue to Stripe' }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/new'));
    expect(bodies).toEqual([{ plan: 'solo', interval: 'month', country: 'PS', buyer: 'business', address: { country: 'PS', line1: '12 Main St', city: 'Ramallah', postalCode: '00970' }, returnPath: '/client-books' }]);
  });

  it('keeps Done for an accountant who does not take the card now, and Back returns from the card step', async () => {
    const { user } = desk('/client-books', { 'POST /v1/accountant/customers': () => ok(created(), 201) });
    const dialog = await fill(user);
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Take card' }));
    await user.click(within(dialog).getByRole('button', { name: 'Back' }));
    expect(within(dialog).queryByLabelText('Plan')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  it('tells the accountant an existing address has an account', async () => {
    const { user } = desk('/client-books', { 'POST /v1/accountant/customers': () => ok({ status: 'exists' }) });
    const dialog = await fill(user);
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('An account exists. Ask the client to share with you.');
    expect(within(dialog).queryByTestId('claim-code')).toBeNull();
  });

  it.each([
    [fail(429, 'RATE_LIMITED', { limit: 'CREATE_PER_DAY', max: 50 }), 'Daily limit of 50 clients reached'],
    [fail(403, 'ACCOUNTANT_NOT_APPROVED'), "You can't add clients yet"],
    [fail(422, 'VALIDATION_FAILED', { reason: 'ADDRESS_REFUSED' }), "Use the client's own address"],
  ])('shows the refusal in a banner at the top of the drawer', async (response, text) => {
    const { user } = desk('/client-books', { 'POST /v1/accountant/customers': () => response });
    const dialog = await fill(user);
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
  });

  it('says the account was added when the link could not be sent, and resends it', async () => {
    const { user, api } = desk('/client-books', {
      'POST /v1/accountant/customers': () => ok(created({ mailSent: false }), 201),
      [`POST /v1/accountant/customers/${U_CAFE}/link`]: () => ok({ claimCode: '135790', email: 'samer@cafenour.ps', linkExpiresAt: '2026-11-15T09:00:00.000Z', mailSent: true }),
    });
    const dialog = await fill(user);
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    const note = await within(dialog).findByText('Added, link not sent');
    await user.click(within(note.closest('[role]') as HTMLElement).getByRole('button', { name: 'Resend link' }));
    await waitFor(() => expect(within(dialog).getByTestId('claim-code')).toHaveAccessibleName('1 3 5 7 9 0'));
    expect(api.count(`POST /v1/accountant/customers/${U_CAFE}/link`)).toBe(1);
  });
});

describe('the Customer drawer', () => {
  const link = (code?: string) => ({ ...(code ? { claimCode: code } : {}), email: 'cafnour@example.ps', linkExpiresAt: '2026-11-15T09:00:00.000Z', mailSent: true });

  it('opens from the row on ?customer, with the setup actions of an unclaimed customer', async () => {
    const { user, router } = desk();
    const table = await screen.findByRole('table', { name: 'Client books' });
    await user.click(within(within(table).getAllByRole('row').find((r) => r.textContent?.includes('Bakery'))!).getByRole('button', { name: /Resend link/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    expect(locationOf(router)).toContain(`customer=${U_BAKERY}`);
    for (const name of ['Resend link', 'New code', 'Change email', 'Take card']) expect(await within(dialog).findByRole('button', { name })).toBeInTheDocument();
  });

  it('offers no Take card while plans are bought per business (MUT-2630)', async () => {
    desk(`/client-books?customer=${U_CAFE}`, { 'GET /v1/billing': () => ok({ configured: true, planRefusal: 'BILLED_PER_BUSINESS' }) });
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    expect(await within(dialog).findByRole('button', { name: 'New code' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: /Take card/ })).toBeNull());
  });

  it('offers no Take card once the customer has claimed', async () => {
    desk(`/client-books?customer=${U_STUDIO}`);
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    expect(within(dialog).queryByRole('button', { name: 'Take card' })).toBeNull();
  });

  it('makes a new code, and shows it once', async () => {
    const { user } = desk(`/client-books?customer=${U_CAFE}`, { [`POST /v1/accountant/customers/${U_CAFE}/link`]: () => ok(link('246810')) });
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    await user.click(within(dialog).getByRole('button', { name: 'New code' }));
    expect(await within(dialog).findByTestId('claim-code')).toHaveAccessibleName('2 4 6 8 1 0');
  });

  it('changes the email after naming what stops working', async () => {
    const puts: unknown[] = [];
    const { user } = desk(`/client-books?customer=${U_CAFE}`, { [`PUT /v1/accountant/customers/${U_CAFE}/email`]: (req) => (puts.push(req.body), ok(link('987654'))) });
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    await user.click(within(dialog).getByRole('button', { name: 'Change email' }));
    expect(within(dialog).getByText('Old link and code stop working.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('New email'), 'New@Cafe.ps');
    await user.click(within(dialog).getByRole('button', { name: 'Change' }));
    expect(await within(dialog).findByTestId('claim-code')).toHaveAccessibleName('9 8 7 6 5 4');
    expect(puts).toEqual([{ email: 'new@cafe.ps' }]);
  });

  it('shows the Claimed spot once per client: the first time the drawer opens, not again', async () => {
    desk(`/client-books?customer=${U_STUDIO}`);
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    expect(dialog.querySelector('[data-scene-art="claimed-spot"]')).not.toBeNull();
    cleanup();

    desk(`/client-books?customer=${U_STUDIO}`);
    const again = await screen.findByRole('dialog', { name: 'Client' });
    expect(again.querySelector('[data-scene-art]')).toBeNull();
  });

  it('hides the setup actions once the customer has claimed, also when they claim while the drawer is open', async () => {
    let claimed = false;
    const { user } = desk(`/client-books?customer=${U_CAFE}`, {
      'GET /v1/accountant/customers': () => ok({ items: [customer(U_CAFE, CAFE, 'Café Nour', { state: claimed ? 'claimed' : 'awaiting_claim' })], nextBefore: null }),
      [`POST /v1/accountant/customers/${U_CAFE}/link`]: () => ((claimed = true), fail(403, 'CUSTOMER_CLAIMED')),
    });
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    await user.click(within(dialog).getByRole('button', { name: 'New code' }));
    expect(await within(dialog).findByText('Claimed')).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'New code' })).toBeNull());
    expect(within(dialog).queryByRole('button', { name: 'Change email' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Take card' })).toBeNull();
  });
});

describe('Take card', () => {
  const openCard = async (routes: Record<string, Handler> = {}) => {
    const harness = desk('/client-books', routes);
    const table = await screen.findByRole('table', { name: 'Client books' });
    await harness.user.click(await within(within(table).getAllByRole('row').find((r) => r.textContent?.includes('Café Nour'))!).findByRole('button', { name: /Take card/ }));
    return { ...harness, dialog: await screen.findByRole('dialog', { name: 'Client' }) };
  };

  it('opens its pane straight from the row, asks plan, payment, customer type, country and address, and leaves for Stripe', async () => {
    const assign = vi.spyOn(stripeNavigation, 'assign').mockImplementation(() => {});
    const bodies: unknown[] = [];
    const { user, dialog, router } = await openCard({
      [`POST /v1/accountant/customers/${U_CAFE}/checkout-session`]: (req) => (bodies.push(req.body), ok({ url: 'https://checkout.stripe.com/c/pay/abc' })),
    });
    expect(locationOf(router)).toContain('pane=card');
    for (const label of ['Plan', 'Payment', 'Client type', 'Country', 'Address', 'City', 'Postal code']) expect(within(dialog).getByLabelText(label)).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('Plan'), 'solo');
    await user.selectOptions(within(dialog).getByLabelText('Payment'), 'year');
    await user.selectOptions(within(dialog).getByLabelText('Country'), 'PS');
    await user.type(within(dialog).getByLabelText('Address'), '12 Main St');
    await user.type(within(dialog).getByLabelText('City'), 'Ramallah');
    await user.type(within(dialog).getByLabelText('Postal code'), '00970');
    await user.click(within(dialog).getByRole('button', { name: 'Continue to Stripe' }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/abc'));
    expect(bodies).toEqual([{ plan: 'solo', interval: 'year', country: 'PS', buyer: 'business', address: { country: 'PS', line1: '12 Main St', city: 'Ramallah', postalCode: '00970' }, returnPath: '/client-books' }]);
    // Marked, so the desk reads Activating when the accountant comes back.
    expect(Object.keys(JSON.parse(sessionStorage.getItem('mtb3a.desk.activating') ?? '{}'))).toEqual([U_CAFE]);
  });

  it('shows the refusal in the pane when Stripe cannot use the address', async () => {
    const { user, dialog } = await openCard({ [`POST /v1/accountant/customers/${U_CAFE}/checkout-session`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'ADDRESS_INVALID' }) });
    await user.selectOptions(within(dialog).getByLabelText('Country'), 'PS');
    await user.type(within(dialog).getByLabelText('Address'), 'x');
    await user.type(within(dialog).getByLabelText('City'), 'y');
    await user.type(within(dialog).getByLabelText('Postal code'), 'z');
    await user.click(within(dialog).getByRole('button', { name: 'Continue to Stripe' }));
    expect(await within(dialog).findByText('Check the address')).toBeInTheDocument();
  });

  it('shows Activating after Stripe, then Awaiting claim once the list says paid, polling meanwhile', async () => {
    sessionStorage.setItem('mtb3a.desk.activating', JSON.stringify({ [U_CAFE]: Date.now() }));
    let paid = false;
    const { api } = desk('/client-books', { 'GET /v1/accountant/customers': () => ok({ items: [customer(U_CAFE, CAFE, 'Café Nour', { paid })], nextBefore: null }) });
    const table = await screen.findByRole('table', { name: 'Client books' });
    const row = () => within(table).getAllByRole('row').find((r) => r.textContent?.includes('Café Nour'))!;
    await waitFor(() => expect(row()).toHaveTextContent('Activating'));
    expect(within(row()).queryByRole('button', { name: /Take card/ })).toBeNull();
    paid = true;
    await waitFor(() => expect(row()).toHaveTextContent('Awaiting claim'), { timeout: 8000 });
    expect(within(row()).queryByRole('button', { name: NEXT })).toBeNull();
    expect(api.count('GET /v1/accountant/customers')).toBeGreaterThan(1);
  }, 20_000);

  it('shows the monthly and yearly price of the chosen plan, with VAT for Israel', async () => {
    const { user, dialog } = await openCard(PRICED);
    const prices = await within(dialog).findByTestId('plan-prices');
    expect(prices).toHaveTextContent(/Monthly.*39\.00/);
    expect(prices).toHaveTextContent(/Yearly.*390\.00/);
    await user.selectOptions(within(dialog).getByLabelText('Plan'), 'solo');
    await user.selectOptions(within(dialog).getByLabelText('Country'), 'IL');
    expect(prices).toHaveTextContent(/Monthly.*46\.02/);
    expect(prices).toHaveTextContent(/Yearly.*460\.20/);
    expect(prices).toHaveTextContent('Includes VAT 18%');
    await user.selectOptions(within(dialog).getByLabelText('Country'), 'PS');
    expect(prices).toHaveTextContent(/Monthly.*12\.00/);
    expect(prices).toHaveTextContent(/Yearly.*120\.00/);
    expect(prices).not.toHaveTextContent('VAT');
  });
});

describe('marketing consent for a client (MUT-2337)', () => {
  const SWITCH = { name: 'Client agreed to marketing emails' };
  const PUT = `PUT /v1/accountant/customers/${U_CAFE}/marketing-email`;
  const unclaimed = (marketingEmail: boolean | null) => [customer(U_CAFE, CAFE, 'Café Nour', { marketingEmail })];

  it.each([
    ['off: nothing is sent', false],
    ['on: marketingEmail true is sent', true],
  ])('Add client, %s', async (_name, on) => {
    const posts: unknown[] = [];
    const { user } = desk('/client-books?newCustomer=true', { 'POST /v1/accountant/customers': (req) => (posts.push(req.body), ok(created(), 201)) });
    const dialog = await screen.findByRole('dialog', { name: 'Add client' });
    expect(within(dialog).getByRole('switch', SWITCH)).not.toBeChecked();
    await user.type(within(dialog).getByLabelText('Client name'), 'Samer Haddad');
    await user.type(within(dialog).getByLabelText('Business name'), 'Café Nour');
    await user.type(within(dialog).getByLabelText('Email'), 'samer@cafenour.ps');
    if (on) await user.click(within(dialog).getByRole('switch', SWITCH));
    await user.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    if (on) expect(posts[0]).toMatchObject({ marketingEmail: true });
    else expect(posts[0]).not.toHaveProperty('marketingEmail');
  });

  it('the unclaimed client’s drawer shows the recorded choice and changes it, by keyboard too', async () => {
    const puts: unknown[] = [];
    const { user } = desk(`/client-books?customer=${U_CAFE}`, { [PUT]: (req) => (puts.push(req.body), ok({ marketingEmail: (req.body as { on: boolean }).on })) }, unclaimed(true));
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    const toggle = within(dialog).getByRole('switch', SWITCH);
    expect(toggle).toBeChecked();
    toggle.focus();
    await user.keyboard(' ');
    await waitFor(() => expect(toggle).not.toBeChecked());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(toggle).toBeChecked());
    expect(puts).toEqual([{ on: false }, { on: true }]);
  });

  it('a failed save puts the switch back and says so', async () => {
    const { user } = desk(`/client-books?customer=${U_CAFE}`, { [PUT]: () => fail(500, 'INTERNAL') }, unclaimed(false));
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    await user.click(within(dialog).getByRole('switch', SWITCH));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(within(dialog).getByRole('switch', SWITCH)).not.toBeChecked();
  });

  it.each([
    ['claimed', [customer(U_CAFE, CAFE, 'Café Nour', { state: 'claimed', marketingEmail: null })]],
    ['answered by the client themselves', unclaimed(null)],
  ])('has no switch once %s', async (_name, rows) => {
    desk(`/client-books?customer=${U_CAFE}`, {}, rows);
    const dialog = await screen.findByRole('dialog', { name: 'Client' });
    expect(within(dialog).queryByRole('switch', SWITCH)).toBeNull();
  });
});
