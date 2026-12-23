import type { Page } from '@playwright/test';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from '../../server/src/__tests__/helpers/accountants';
import { consentEntry } from '../../server/src/consent/catalog';
import { CachedFxRates } from '../../server/src/fx-rates';
import { MemoryLedgerStore } from '../../server/src/repositories/memory';
import { MODE_KEY, PORTAL_LANGUAGE_KEY } from './portal';

/**
 * MUT-1520 (ADR-743): the server's own app, in this process over its in-memory store, answering the page's /v1 calls. Nothing
 * about budgets is stubbed: the figures on screen are the server's. One world per test; the page's clock and the server's are
 * the same day.
 */
export const TODAY = '2027-03-14';
const NOW = new Date(`${TODAY}T09:00:00Z`);

export interface World {
  h: AccountantHarness;
  owner: Person;
  /** Rana Studio, a business; the person's own Personal is `owner.personalId`. */
  studio: string;
  categories: Record<string, string>;
  /** Every request the page made, "POST /v1/budgets". */
  calls: string[];
}

export async function budgetWorld(options: { starter?: boolean; accountantWrite?: boolean } = {}): Promise<World> {
  const rates = new CachedFxRates({ source: { latest: async () => ({ rateDate: '2027-03-12', perEur: { USD: 1, ILS: 3.65 } }) }, ttlMs: 86_400_000, now: () => NOW });
  const h = accountantHarness({ budget: true, businessHome: true, accountantWrite: options.accountantWrite ?? true, fxRates: rates, planCheckout: true, ...(options.starter ? { store: new MemoryLedgerStore({ starterPlan: true }) } : {}) });
  h.setNow(NOW);
  const owner = await person(h, { displayName: 'Rana Haddad' });
  const studio = await businessOf(h, owner, 'Rana Studio');
  const { items } = await read(await h.app.request('/v1/expense-categories', { headers: { ...owner.on(studio), 'accept-language': 'en' } }));
  return { h, owner, studio, categories: Object.fromEntries((items as Loose[]).map((c) => [c.name, c.id])), calls: [] };
}

export async function call(w: World, method: string, path: string, body?: unknown, options: { who?: Person; profile?: string; version?: number } = {}): Promise<Loose> {
  const headers = { ...(options.who ?? w.owner).on(options.profile ?? w.studio), ...idem(), ...(options.version ? { 'if-match': String(options.version) } : {}) };
  const res = await w.h.app.request(path, body === undefined ? { method, headers } : json(body, headers, method));
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : read(res);
}

export const spend = (w: World, occurredOn: string, amount: string, category: string, currency = 'ILS') => call(w, 'POST', '/v1/expenses', { occurredOn, amount, currency, categoryId: w.categories[category], title: category });
export const receive = (w: World, occurredOn: string, amount: string, currency = 'ILS') => call(w, 'POST', '/v1/income', { kind: 'received', amount, currency, occurredOn });

/** Six full months of a small studio: rent, ads and fuel every month, software in dollars, insurance every January. */
export async function sixMonths(w: World): Promise<void> {
  for (const month of ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']) {
    await spend(w, `${month}-01`, '4200.00', 'Office Rent');
    await spend(w, `${month}-05`, '1500.00', 'Marketing & Ads');
    await spend(w, `${month}-09`, '1100.00', 'Travel & Transport');
    await spend(w, `${month}-12`, '310.00', 'Software & Subscriptions', 'USD');
    await receive(w, `${month}-20`, '12000.00');
  }
  await spend(w, '2027-01-07', '3600.00', 'Insurance');
}

export const every = (amount: string) => Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`2027-${String(i + 1).padStart(2, '0')}`, amount]));
export const expenseLine = (w: World, category: string, amount: string, currency = 'ILS') => ({ direction: 'OUT', categoryId: w.categories[category], currency, amounts: every(amount) });

/** 2027's budget over the API: rent, ads, fuel, software in dollars and expected income; approved unless `draft`. */
export async function budget2027(w: World, options: { draft?: boolean; more?: Loose[] } = {}): Promise<Loose> {
  const made = await call(w, 'POST', '/v1/budgets', {
    fiscalYear: 2027,
    lines: [expenseLine(w, 'Office Rent', '4200.00'), expenseLine(w, 'Marketing & Ads', '1500.00'), expenseLine(w, 'Travel & Transport', '1100.00'), expenseLine(w, 'Software & Subscriptions', '310.00', 'USD'), { direction: 'IN', currency: 'ILS', amounts: every('20000.00') }, ...(options.more ?? [])],
  });
  if (!options.draft) await call(w, 'POST', `/v1/budgets/${made.budget.id}/approve`, undefined, { version: 1 });
  return made;
}

/** March so far: rent paid, ads over, fuel under, software in dollars, some income, and an expense nothing was planned for. */
export async function marchSoFar(w: World): Promise<void> {
  await spend(w, '2027-03-01', '4200.00', 'Office Rent');
  await spend(w, '2027-03-05', '1820.00', 'Marketing & Ads');
  await spend(w, '2027-03-09', '640.00', 'Travel & Transport');
  await spend(w, '2027-03-12', '296.00', 'Software & Subscriptions', 'USD');
  await spend(w, '2027-03-12', '260.00', 'Office Supplies');
  await receive(w, '2027-03-10', '12700.00');
}

export const accountantOf = (w: World, name = 'Samer Accounting') => person(w.h, { displayName: name }).then((p) => shared(w.h, w.owner, w.studio, p));

/** The portal signed in as `who`, every /v1 call answered by this world's server. */
export async function openAs(page: Page, w: World, path: string, options: { who?: Person; language?: 'en' | 'ar' | 'he' } = {}): Promise<void> {
  const who = options.who ?? w.owner;
  // The usage question is answered already: it opens over Home and covers the bell's list.
  const usage = consentEntry('usage_analytics')!;
  await w.h.store.consents.recordAnswer({ userId: who.userId, consentId: 'usage_analytics', version: usage.version, choice: 'no', source: 'prompt', surface: 'portal', answeredAt: NOW });
  // Set, not frozen: the drawer reads its drag speed from the clock, and a stopped one turns a press into a flick.
  await page.clock.install({ time: NOW });
  await page.addInitScript(([languageKey, language, modeKey]) => {
    localStorage.setItem(languageKey!, language!);
    localStorage.setItem(modeKey!, 'remote');
  }, [PORTAL_LANGUAGE_KEY, options.language ?? 'en', MODE_KEY]);
  await page.context().route(/\/v1\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    w.calls.push(`${request.method()} ${url.pathname}`);
    const sent = await request.allHeaders();
    const headers: Record<string, string> = { ...who.auth };
    for (const name of ['content-type', 'accept-language', 'idempotency-key', 'if-match', 'x-mutaba3a-profile']) if (sent[name]) headers[name] = sent[name]!;
    const body = request.postDataBuffer();
    const res = await w.h.app.request(`${url.pathname}${url.search}`, { method: request.method(), headers, ...(body && request.method() !== 'GET' ? { body: new Uint8Array(body) } : {}) });
    await route.fulfill({ status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' }, body: res.status === 204 ? '' : Buffer.from(await res.arrayBuffer()) });
  });
  await page.goto(path);
}
