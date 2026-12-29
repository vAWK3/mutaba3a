import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Stripe from 'stripe';
import { BILLING_TAX_LAYERS, isRateOf, type BillingTaxLayer, type ProviderTaxRate } from '../billing/jurisdictions/index.js';
import { planOfLookupKey } from '../billing/plans.js';
import { ENGINE_ACCOUNT_KEY } from '../billing/stripe/engine-keys.js';
import { STRIPE_API_VERSION } from '../billing/stripe/gateway.js';
import { CURRENT_TERMS, TERMS_LOCALES } from '../legal.js';

/**
 * MUT-2740 (ADR-809): READ-ONLY. What is still missing before a country's tax on our own prices can be switched on
 * (BILLING_TAX_JURISDICTIONS; docs/operations/billing-tax.md): its layer, its rate in Stripe, terms that say VAT is added, and
 * the subscriptions sold there without it, which the switch does not change.
 *
 *   STRIPE_SECRET_KEY=<rk_test_…> npm run billing:tax-check -- IL
 *   STRIPE_SECRET_KEY=<rk_live_…> npm run billing:tax-check -- IL --live
 *
 * Only `GET /v1/tax_rates`, `/v1/subscriptions` and `/v1/customers` are called; nothing is created, changed or deleted.
 * It prints counts and Stripe ids, never a name or an address. The terms are the ones in this checkout
 * (`npm run terms:check-live` says whether they are published).
 * Exit 0: nothing it can check is missing. Exit 1: something is. Exit 2: bad arguments, no key, or Stripe refused.
 */
export interface TaxCheckFacts {
  rates: ReadonlyArray<ProviderTaxRate & { id: string }>;
  /** Plan subscriptions that still invoice, with the customer's address country and the item's own rates. */
  subscriptions: ReadonlyArray<{ id: string; country: string | null; taxRateIds: readonly string[] }>;
  /** The address country of each customer the billing engine charges. */
  engineAccounts: ReadonlyArray<string | null>;
  terms: ReadonlyArray<{ locale: string; text: string }>;
}

/** Terms 2026-12-30 name no country and no rate, so they hold for every layer. */
const ADDED_ON_TOP: Readonly<Record<string, string>> = { en: 'Where VAT applies, we add it on top', ar: 'وحيث تنطبق، نضيفها إلى السعر' };

export interface TaxCheckRow {
  /** `ask`: nothing here can tell, a person has to. */
  state: 'ok' | 'missing' | 'ask';
  what: string;
}

/** Pure: what is ready, what is missing and what a person must answer. */
export function taxCheck(layer: BillingTaxLayer, facts: TaxCheckFacts): TaxCheckRow[] {
  const { country, percent, name } = layer;
  const rate = facts.rates.find((r) => isRateOf(layer, r));
  const silent = facts.terms.filter((t) => !t.text.includes(ADDED_ON_TOP[t.locale] ?? `${percent}%`)).map((t) => t.locale);
  const without = facts.subscriptions.filter((s) => s.country === country && !(rate && s.taxRateIds.includes(rate.id)));
  const accounts = facts.engineAccounts.filter((c) => c === country).length;
  return [
    rate ? { state: 'ok', what: `Stripe has the ${percent}% ${country} rate (${rate.id})` } : { state: 'missing', what: `Stripe has no ${percent}% ${country} rate: npm run billing:plans makes it` },
    silent.length === 0 ? { state: 'ok', what: 'the terms say VAT is added on top' } : { state: 'missing', what: `the terms do not say VAT is added on top (${silent.join(', ')})` },
    without.length === 0
      ? { state: 'ok', what: `no subscription in ${country} was sold without it` }
      : { state: 'missing', what: `${without.length} subscription(s) in ${country} without it, which the switch does not change: ${without.map((s) => s.id).join(', ')}` },
    { state: 'ask', what: `${accounts} billing account(s) in ${country} are charged by the billing engine: it adds the tax from their next charge on, with no separate update. Were they told?` },
    { state: 'ask', what: `Barmajiyat Ltd's ${name} registration number in ${country}: no setting holds it. Is it registered, and does the invoice show it?` },
  ];
}

const INVOICING: ReadonlySet<string> = new Set(['active', 'trialing', 'past_due', 'unpaid', 'paused']);
const countryOf = (customer: string | Stripe.Customer | Stripe.DeletedCustomer): string | null => (typeof customer === 'string' || customer.deleted ? null : (customer.address?.country ?? null));

export async function readStripe(stripe: Stripe): Promise<Omit<TaxCheckFacts, 'terms'>> {
  const rates: Array<TaxCheckFacts['rates'][number]> = [];
  const subscriptions: Array<TaxCheckFacts['subscriptions'][number]> = [];
  const engineAccounts: Array<string | null> = [];
  for await (const r of stripe.taxRates.list({ active: true, limit: 100 })) rates.push({ id: r.id, active: r.active, inclusive: r.inclusive, country: r.country, percentage: r.percentage, metadata: r.metadata });
  for await (const s of stripe.subscriptions.list({ status: 'all', limit: 100, expand: ['data.customer'] })) {
    const item = s.items.data[0];
    if (!item || !INVOICING.has(s.status) || !planOfLookupKey(item.price.lookup_key ?? '')) continue;
    subscriptions.push({ id: s.id, country: countryOf(s.customer), taxRateIds: (item.tax_rates ?? []).map((r) => r.id) });
  }
  for await (const c of stripe.customers.list({ limit: 100 })) if (c.metadata[ENGINE_ACCOUNT_KEY]) engineAccounts.push(countryOf(c));
  return { rates, subscriptions, engineAccounts };
}

const TERMS_DIR = fileURLToPath(new URL('../../../src/content/legal/terms/', import.meta.url));
export const currentTerms = (): TaxCheckFacts['terms'] => TERMS_LOCALES.map((locale) => ({ locale, text: readFileSync(`${TERMS_DIR}${CURRENT_TERMS.version}.${locale}.json`, 'utf8') }));

const LABEL = { ok: 'ok     ', missing: 'MISSING', ask: 'ASK    ' } as const;

export interface TaxCheckIo {
  key: string | undefined;
  layers?: readonly BillingTaxLayer[];
  httpClient?: Stripe.HttpClient;
  terms?: () => TaxCheckFacts['terms'];
  print: (line: string) => void;
}

export async function main(argv: readonly string[], io: TaxCheckIo): Promise<number> {
  const layers = io.layers ?? BILLING_TAX_LAYERS;
  const country = argv.find((a) => !a.startsWith('--'))?.toUpperCase();
  const layer = layers.find((l) => l.country === country);
  if (!layer) {
    io.print(country ? `MISSING  ${country} has no billing tax layer (server/src/billing/jurisdictions). With one: ${layers.map((l) => l.country).join(', ')}.` : 'Name a country: npm run billing:tax-check -- IL');
    return country ? 1 : 2;
  }
  if (!io.key || !/^(rk|sk)_(test|live)_/.test(io.key)) {
    io.print('Set STRIPE_SECRET_KEY (a restricted key is enough: Tax Rates, Subscriptions and Customers read).');
    return 2;
  }
  if (io.key.includes('_live_') && !argv.includes('--live')) {
    io.print('This is a LIVE key: add --live to read the live account.');
    return 2;
  }
  const stripe = new Stripe(io.key, { apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion, maxNetworkRetries: 2, ...(io.httpClient ? { httpClient: io.httpClient } : {}) });
  let facts: Omit<TaxCheckFacts, 'terms'>;
  try {
    facts = await readStripe(stripe);
  } catch (err) {
    io.print(`Stripe refused the read: ${(err as Error).message}`);
    return 2;
  }
  const rows = taxCheck(layer, { ...facts, terms: (io.terms ?? currentTerms)() });
  for (const row of rows) io.print(`${LABEL[row.state]}  ${row.what}`);
  return rows.some((r) => r.state === 'missing') ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2), { key: process.env['STRIPE_SECRET_KEY'], print: (line) => console.log(line) }).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err);
      process.exit(2);
    },
  );
}
