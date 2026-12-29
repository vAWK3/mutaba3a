import type { BrowserContext } from '@playwright/test';

/**
 * The landing's signup door in release-QA (MUT-369). The landing asks the portal origin's `GET /v1/self-service`
 * whether signup is open; in the `web` app that origin is production's, so every such request is answered here and no
 * QA run ever reaches it. Closed by default (today's page). The answer carries `Access-Control-Allow-Origin: *` as the
 * server's does: Chromium applies CORS to fulfilled routes too, so without it the landing would read "closed".
 * The portal's own /signup page, opened in a new tab by "Create an account", is answered with a stand-in page, so
 * the spec can check where the button led without loading production.
 *
 * MUT-365: the landing also reads the plans and prices (`GET /v1/plans`), answered here too: no prices by default, so
 * every other spec sees today's page; `setPlans('priced' | 'offer')` serves the catalog's amounts, with or without
 * the launch offer. The portal's /choose-plan, where Choose leads, is a stand-in page like /signup.
 */

/** `starter`: signup open and the free Starter plan on (MUT-731). `receipts`: signup open and receipts by email open to every paid account (MUT-1080, launch stage 3). `books`: signup open and the Books check published (MUT-1064). */
export type DoorState = 'open' | 'starter' | 'receipts' | 'books' | 'closed' | 'unreachable';

/** `none`: GET /v1/plans has no prices (no section). `priced`: list prices. `offer`: and the launch offer. */
export type PlansState = 'none' | 'priced' | 'offer';

export interface SignupDoor {
  set(state: DoorState): void;
  setPlans(state: PlansState): void;
  /** How many times the page asked. */
  requests(): number;
}

const DOORS_PATH = '/v1/self-service';
const SIGNUP_PATH = '/signup';
const PLANS_PATH = '/v1/plans';
const CHOOSE_PATH = '/choose-plan';
const LAUNCH_ENDS_AT = '2027-02-21T21:59:00.000Z';

const LIMITS = { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100, aiReadsPerMonth: 100, aiReadsPerWeek: 100, emailReceiptsPerMonth: 50, accountantMessagesPerMonth: 300, members: 0, employees: 1_000_000 };
/** The catalog's amounts: `solo`, sold per business, costs eleven months a year (MUT-2630); the closed plans ten. */
const MONTHLY = { solo: { ILS: 3900, USD: 1200 }, business: { ILS: 8900, USD: 2700 }, firm: { ILS: 24900, USD: 7500 } } as const;
const PLAN_LIMITS = {
  starter: { ...LIMITS, businesses: 1, documentsPerMonth: 3, scansPerMonth: 12, aiReadsPerMonth: 18, aiReadsPerWeek: 3, emailReceiptsPerMonth: 0, accountantMessagesPerMonth: 100 },
  solo: LIMITS,
  business: { ...LIMITS, businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500 },
  firm: { ...LIMITS, businesses: 6, partners: 2, documentsPerMonth: 1000, scansPerMonth: 2000, members: 5 },
};

/** The GET /v1/plans body for a state (the server's shape, MUT-950 + MUT-365). */
export function plansBody(state: PlansState) {
  return {
    plans: (['starter', 'solo', 'business', 'firm'] as const).map((plan) => {
      const monthly = plan === 'starter' ? null : MONTHLY[plan];
      const months = plan === 'solo' ? 11 : 10;
      const prices = monthly && state !== 'none' ? { ILS: { month: monthly.ILS, year: monthly.ILS * months }, USD: { month: monthly.USD, year: monthly.USD * months } } : null;
      const launch = monthly && state === 'offer' ? { id: 'launch-plans-2026', percentOff: 50, endsAt: LAUNCH_ENDS_AT, firstYear: { ILS: (monthly.ILS * months) / 2, USD: (monthly.USD * months) / 2 } } : null;
      return { plan, onSale: plan === 'starter' || plan === 'solo', limits: PLAN_LIMITS[plan], scheduled: [], prices, launch };
    }),
  };
}

export async function answerSignupDoor(context: BrowserContext, ownOrigin: string): Promise<SignupDoor> {
  let state: DoorState = 'closed';
  let plans: PlansState = 'none';
  let asked = 0;
  const crossSite = (url: URL) => url.origin !== new URL(ownOrigin).origin;

  await context.route(
    (url) => crossSite(url) && url.pathname === DOORS_PATH,
    async (route) => {
      asked += 1;
      if (state === 'unreachable') return route.abort('connectionrefused');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
        body: JSON.stringify({ signup: state === 'open' || state === 'starter' || state === 'receipts' || state === 'books', recovery: true, starterPlan: state === 'starter', emailReceipts: state === 'receipts', booksCheck: state === 'books' }),
      });
    },
  );
  await context.route(
    (url) => crossSite(url) && url.pathname === PLANS_PATH,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
        body: JSON.stringify(plansBody(plans)),
      }),
  );
  await context.route(
    (url) => crossSite(url) && url.pathname === CHOOSE_PATH,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><head><title>Portal choose plan (QA stand-in)</title></head><body><h1>Portal choose plan (QA stand-in)</h1></body></html>',
      }),
  );
  await context.route(
    (url) => crossSite(url) && url.pathname === SIGNUP_PATH,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><head><title>Portal signup (QA stand-in)</title></head><body><h1>Portal signup (QA stand-in)</h1></body></html>',
      }),
  );
  return { set: (next) => void (state = next), setPlans: (next) => void (plans = next), requests: () => asked };
}
