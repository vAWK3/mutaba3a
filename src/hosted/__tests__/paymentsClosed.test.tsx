import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BillingEntitlement, BillingOverview, BusinessBill, Me } from '../api/client';
import { billingViewOf, isSellable, paymentsClosedOf } from '../data/billingView';
import { billingQuery } from '../data/billingQueries';
import { useRefusalText } from '../components/pausedRefusal';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../i18n/HostedLanguageProvider';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from './harness';

/**
 * ADR-811 (PAYMENTS_OPEN): GET /v1/billing says `paymentsOpen: false`. No button leads to a plan or a card, whatever
 * address asks for one; what someone has can still be ended. A server older than the field reads as open.
 */
const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const PRICES = { ILS: { month: 3900, year: 39000 }, USD: { month: 1000, year: 10000 } };
const NO_PRICES = { ILS: null, USD: null };

const overview = (over: Record<string, unknown> = {}): BillingOverview =>
  ({
    configured: true, paymentsOpen: false, subscription: null, canManage: false, trial: null, catalog: NO_PRICES,
    countries: { consumer: [], consumerEverywhere: true, customTaxId: [] }, coveredProfileIds: [ORG_B], offer: null, yearlySwitch: null, plans: [], ...over,
  }) as unknown as BillingOverview;

const ent = (state: BillingEntitlement['state'], source: BillingEntitlement['source']): BillingEntitlement => ({ state, source, tier: null, until: null }) as BillingEntitlement;
const personal = (billing: BillingEntitlement) => profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null, billing });

function portal(path: string, mine: Me, billing: BillingOverview, routes: Record<string, Handler> = {}) {
  const api = stubApi({ 'GET /v1/me': () => ok(mine), 'GET /v1/billing': () => ok(billing), ...emptyProfileRoutes(), ...routes });
  return { ...renderPortal(path), api };
}

const SELLING = /subscribe|see plans|choose a plan|upgrade|resume now|change plan/i;
const noSelling = (root: HTMLElement) => {
  for (const role of ['button', 'link'] as const) expect(within(root).queryAllByRole(role, { name: SELLING })).toEqual([]);
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the rule', () => {
  it('only false closes; a missing field is a server from before the setting', () => {
    expect(paymentsClosedOf(overview())).toBe(true);
    expect(paymentsClosedOf(overview({ paymentsOpen: true }))).toBe(false);
    expect(paymentsClosedOf(overview({ paymentsOpen: undefined }))).toBe(false);
    expect(paymentsClosedOf(undefined)).toBe(false);
  });

  it('closed, nothing sells even if a price arrives', () => {
    expect(isSellable(overview({ catalog: PRICES }))).toBe(false);
    expect(isSellable(overview({ catalog: PRICES, paymentsOpen: true }))).toBe(true);
  });

  it('a failed card opens Stripe’s page as a whole, not its card form', () => {
    const subscription = { tier: 'FREELANCER', status: 'past_due', interval: 'month', currency: 'ILS', currentPeriodEnd: iso(20), cancelAtPeriodEnd: false };
    const view = (paymentsOpen: boolean) => billingViewOf(overview({ subscription, canManage: true, paymentsOpen }), [], new Date());
    expect(['updateCard', 'payInPortal']).toContain(view(true).action);
    expect(view(false).action).toBe('manage');
  });
});

describe('Billing', () => {
  it.each(['subscribe', 'change', 'switch'])('asked for step=%s, shows where the person stands and no way to buy', async (step) => {
    portal(`/p/${ORG_B}?billing=true&step=${step}`, me([personal(ent('ACTIVE', 'STARTER'))], 'en'), overview({ currentPlan: 'starter' }));
    const drawer = await screen.findByRole('dialog');
    await waitFor(() => expect(within(drawer).queryByRole('status', { name: /loading/i })).toBeNull());
    noSelling(drawer);
  });

  it('a pack that is on can be taken off, not added to; one that is off can’t be switched on', async () => {
    const bill: BusinessBill = {
      profileId: ORG_A, name: 'Rana Studio', plan: 'solo', readOnly: false, billPage: true,
      line: { interval: 'month', amountMinor: 3900, totalMinor: 3900, currency: 'ILS', renewsOn: '2027-02-01' }, meters: [], staffLimit: null,
      packs: [
        { pack: 'documents', quantity: 1, priceMinor: 1900, currency: 'ILS', interval: 'month', many: true },
        { pack: 'scans', quantity: 0, priceMinor: 1900, currency: 'ILS', interval: 'month', many: false },
      ],
    } as unknown as BusinessBill;
    const studio = profile({ id: ORG_A, name: 'Rana Studio', owned: true, type: 'BUSINESS', writerOfRecord: null });
    const mine = me([personal(ent('ACTIVE', 'STARTER')), studio], 'en');
    portal(`/p/${ORG_A}?billing=true`, mine, overview({ currentPlan: 'starter' }), { 'GET /v1/billing/businesses': () => ok({ items: [bill] }) });
    const switches = await screen.findAllByRole('switch');
    const on = switches.find((s) => s.getAttribute('aria-checked') === 'true')!;
    const off = switches.find((s) => s.getAttribute('aria-checked') === 'false')!;
    expect(on).not.toHaveAttribute('aria-disabled');
    expect(off).toHaveAttribute('aria-disabled', 'true');
    noSelling(screen.getByRole('dialog'));
  });
});

describe('a profile whose plan ended', () => {
  it('says it is read-only and gives the records, without asking for a subscription', async () => {
    const mine = { ...me([personal(ent('READ_ONLY', 'STRIPE'))], 'en'), billingStanding: 'read-only' } as Me;
    portal(`/p/${ORG_B}`, mine, overview());
    const banner = await screen.findByRole('region', { name: 'Your plan' });
    expect(within(banner).getByText('This profile is read-only')).toBeInTheDocument();
    await waitFor(() => expect(within(banner).queryByText(/subscribe/i)).toBeNull());
    expect(within(banner).getByRole('button', { name: 'Download my records' })).toBeInTheDocument();
    await waitFor(() => noSelling(banner));
  });
});

/** The sentences: no line asks for a subscription while there is none to take; with payments open each reads as it did. */
const STANDINGS: { name: string; billing: BillingEntitlement; over?: Record<string, unknown>; chip: string; headline: RegExp; open: RegExp }[] = [
  { name: 'trial', billing: { ...ent('ACTIVE', 'TRIAL'), until: iso(9) }, over: { trial: { endsAt: iso(9) } }, chip: 'Free trial', headline: /days left in your free trial/, open: /until you subscribe/ },
  { name: 'trialEnded', billing: { ...ent('READ_ONLY', 'TRIAL'), until: iso(9) }, chip: 'Read-only', headline: /Your free trial has ended/, open: /Subscribe to add records again/ },
  { name: 'locked', billing: ent('LOCKED', 'TRIAL'), chip: 'Locked', headline: /Your free trial has ended/, open: /Only Subscribe and Download/ },
  { name: 'lapsed', billing: ent('READ_ONLY', 'STRIPE'), chip: 'Read-only', headline: /Your plan has ended/, open: /Subscribe to add new records/ },
  { name: 'grant-until', billing: { ...ent('ACTIVE', 'OPERATOR'), until: iso(40) }, chip: 'Covered', headline: /covered by MTB3A until/, open: /After that, subscribe/ },
];

describe('Billing’s sentences', () => {
  const drawerOf = async (billing: BillingEntitlement, over: Record<string, unknown>) => {
    portal(`/p/${ORG_B}?billing=true`, me([personal(billing)], 'en'), overview(over));
    const drawer = await screen.findByRole('dialog');
    await waitFor(() => expect(drawer.querySelector('.hp-billing-status')).not.toBeNull());
    return { drawer, status: drawer.querySelector('.hp-billing-status') as HTMLElement };
  };

  it.each(STANDINGS)('$name: the chip and the headline stay, the line that says Subscribe goes', async ({ billing, over, chip, headline }) => {
    const { drawer, status } = await drawerOf(billing, over ?? {});
    expect(within(status).getByText(chip)).toBeInTheDocument();
    expect(within(status).getByRole('heading')).toHaveTextContent(headline);
    expect(status.querySelector('p')).toBeNull();
    expect(within(drawer).getAllByText("Subscriptions aren't open yet.")).toHaveLength(1);
  });

  it.each(STANDINGS)('$name, payments open: as it was', async ({ billing, over, headline, open }) => {
    const { status } = await drawerOf(billing, { ...over, paymentsOpen: true, catalog: PRICES });
    expect(within(status).getByRole('heading')).toHaveTextContent(headline);
    expect(status.querySelector('p')).toHaveTextContent(open);
  });

  it.each([
    ['en', "Subscriptions aren't open yet."],
    ['ar', 'الاشتراك غير متاح بعد.'],
    ['he', 'המנויים עדיין לא פתוחים.'],
  ])('no plan (%s): the headline says it, once', async (language, text) => {
    vi.stubEnv('VITE_HEBREW_UI', 'true');
    localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
    const { drawer, status } = await drawerOf(ent('READ_ONLY', 'NONE'), {});
    expect(within(status).getByRole('heading')).toHaveTextContent(text);
    expect(within(drawer).getAllByText(text)).toHaveLength(1);
  });

  it('no plan, payments open: as it was', async () => {
    const { status } = await drawerOf(ent('READ_ONLY', 'NONE'), { paymentsOpen: true, catalog: PRICES });
    expect(within(status).getByRole('heading')).toHaveTextContent('Subscribe to keep adding records');
  });

  it.each([
    ['past_due', /Check your card/],
    ['unpaid', /Pay the open invoice/],
  ])('%s: the line about the card or the invoice only with payments open', async (status, line) => {
    const subscription = { tier: 'FREELANCER', status, interval: 'month', currency: 'ILS', currentPeriodEnd: iso(20), cancelAtPeriodEnd: false };
    const closed = await drawerOf(ent('GRACE', 'STRIPE'), { subscription, canManage: true });
    expect(closed.status.querySelector('p')).toBeNull();
    cleanup();
    const open = await drawerOf(ent('GRACE', 'STRIPE'), { subscription, canManage: true, paymentsOpen: true, catalog: PRICES });
    expect(open.status.querySelector('p')).toHaveTextContent(line);
  });
});

describe('a late payment', () => {
  it.each([false, true])('payments open %s: the card is asked for only when Stripe can take one', async (paymentsOpen) => {
    portal(`/p/${ORG_B}`, me([personal(ent('GRACE', 'STRIPE'))], 'en'), overview({ paymentsOpen, catalog: paymentsOpen ? PRICES : NO_PRICES }));
    const banner = await screen.findByRole('region', { name: 'Your plan' });
    expect(within(banner).getByText("We couldn't take your last payment")).toBeInTheDocument();
    await waitFor(() => expect(within(banner).queryAllByText(/update your card/i)).toHaveLength(paymentsOpen ? 2 : 0));
    expect(within(banner).getByRole('button', { name: paymentsOpen ? 'Update your card' : 'Billing' })).toBeInTheDocument();
  });
});

describe('a refused write', () => {
  const refusal = (billing: BillingOverview | undefined) => {
    const client = new QueryClient();
    if (billing) client.setQueryData(billingQuery.queryKey, billing);
    const { result } = renderHook(() => useRefusalText(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>
          <HostedLanguageProvider>{children}</HostedLanguageProvider>
        </QueryClientProvider>
      ),
    });
    return result.current('hosted.billing.gate.refused');
  };

  it('asks for a subscription only once payments are known to be open', () => {
    expect(refusal(overview())).toBe('This profile is read-only.');
    expect(refusal(undefined)).toBe('This profile is read-only.');
    expect(refusal(overview({ paymentsOpen: true }))).toBe('This profile is read-only now. Subscribe to add or change records.');
    expect(refusal(overview({ paymentsOpen: undefined }))).toBe('This profile is read-only now. Subscribe to add or change records.');
  });
});

describe('moving a document to a read-only profile', () => {
  const R1 = 'b0000000-0000-4000-8000-000000000001';
  const own = { writerOfRecord: null, owned: true, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } } as const;
  const receipt = {
    id: R1, filename: '1.pdf', mimeType: 'application/pdf', sizeBytes: 10, status: 'READY', filingStatus: 'TO_REVIEW', expenseId: null, receivedOn: '2026-10-27', reading: null, expense: null,
    organizationId: ORG_B, suggested: null, approved: null, version: 1, createdAt: '2026-10-27T08:00:00Z', completedAt: '2026-10-27T08:00:00Z',
  };
  const drawerOf = async (paymentsOpen: boolean, studio: BillingEntitlement) => {
    const mine = {
      ...me([profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, type: 'PERSONAL', ...own, billing: ent('ACTIVE', 'STARTER') }), profile({ id: ORG_A, name: 'Rana Studio', type: 'BUSINESS', ...own, billing: studio })], 'en'),
      billingStanding: 'open',
    } as Me;
    const { user } = portal(`/p/${ORG_B}/expenses/receipts?move=${R1}`, mine, overview({ paymentsOpen }), {
      'GET /v1/expense-categories': () => ok([]), 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }), 'GET /v1/receipts/counts': () => ok({ toReview: 1, filed: 0 }),
      'GET /v1/receipts': () => ok({ items: [receipt], nextCursor: null }), [`GET /v1/receipts/${R1}`]: () => ok(receipt), [`POST /v1/receipts/${R1}/move`]: () => fail(402, 'SUBSCRIPTION_LAPSED', { state: 'READ_ONLY' }),
    });
    return { user, drawer: await screen.findByRole('dialog', { name: 'Move document' }) };
  };

  it.each([false, true])('payments open %s: the rows and the note', async (paymentsOpen) => {
    const { drawer } = await drawerOf(paymentsOpen, ent('READ_ONLY', 'STRIPE'));
    const row = within(drawer).getByRole('radio', { name: /Rana Studio/ });
    if (paymentsOpen) {
      expect(row).toHaveTextContent("Read-only until it's paid");
      expect(within(drawer).getByRole('note')).toHaveTextContent("Your other profiles can only be read until they're paid.");
    } else {
      await waitFor(() => expect(drawer).not.toHaveTextContent(/paid/));
      expect(row).toHaveTextContent('Read-only');
      expect(within(drawer).getByRole('note')).toHaveTextContent('No other profile can take it.');
    }
  });

  it.each([false, true])('payments open %s: refused meanwhile', async (paymentsOpen) => {
    const { user, drawer } = await drawerOf(paymentsOpen, ent('ACTIVE', 'STRIPE'));
    await user.click(within(drawer).getByRole('radio', { name: /Rana Studio/ }));
    await user.click(within(drawer).getByRole('button', { name: 'Move to Rana Studio' }));
    const alert = await within(drawer).findByRole('alert');
    if (paymentsOpen) expect(alert).toHaveTextContent("it's read-only until it's paid");
    else expect(alert.textContent).toBe('Rana Studio · Read-only');
  });
});
