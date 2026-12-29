import { pathToFileURL } from 'node:url';
import Stripe from 'stripe';
import { BILLING_TAX_LAYERS, parseBillingTaxJurisdictions, type BillingTaxLayer } from '../billing/jurisdictions/index.js';
import { STRIPE_API_VERSION } from '../billing/stripe/gateway.js';

/**
 * MUT-2740 (ADR-809): takes our tax rate off the subscriptions sold with it, in every country whose tax is off. Their next
 * charges are the price alone. Nothing already charged changes: no proration, no refund, no invoice. Run after the server
 * with the same setting is deployed (docs/operations/billing-tax.md).
 *
 *   BILLING_TAX_JURISDICTIONS="" STRIPE_SECRET_KEY=<rk_live_…> npm run billing:tax-remove -- --live          counts and lists
 *   BILLING_TAX_JURISDICTIONS="" STRIPE_SECRET_KEY=<rk_live_…> npm run billing:tax-remove -- --live --yes    removes
 *
 * BILLING_TAX_JURISDICTIONS must be production's own value, empty included: a country in it is left alone.
 * It prints subscription ids, rates, countries and dates, never a name, an email or Stripe's own words. Safe to run again.
 * Exit 0: listed, or nothing left. Exit 1: some were left, each named. Exit 2: bad arguments or setting, no key, or Stripe refused the list.
 */
export interface TaxRemoveIo {
  key: string | undefined;
  /** BILLING_TAX_JURISDICTIONS as given; undefined when it wasn't. */
  jurisdictions: string | undefined;
  layers?: readonly BillingTaxLayer[];
  httpClient?: Stripe.HttpClient;
  print: (line: string) => void;
}

/** Statuses that can still charge. */
const CHARGING: ReadonlySet<string> = new Set(['active', 'trialing', 'past_due', 'unpaid', 'paused']);

/** Why a subscription was left: ours, so safe to print. */
class Left extends Error {}

/** The country whose rate this is, at any percent it ever had; null for a rate our script didn't make. */
function countryOfRate(rate: Stripe.TaxRate, layers: readonly BillingTaxLayer[]): string | null {
  return layers.find((l) => !rate.inclusive && rate.metadata?.[l.providerRate.metadataKey] === l.country)?.country ?? null;
}

type RateRef = string | Stripe.TaxRate;
const rateId = (rate: RateRef): string => (typeof rate === 'string' ? rate : rate.id);
const idOf = (ref: string | { id: string }): string => (typeof ref === 'string' ? ref : ref.id);
/** What is left of an item's rates; Stripe clears them with an empty string. */
const without = (rates: readonly RateRef[], gone: ReadonlySet<string>): string[] | '' => {
  const kept = rates.map(rateId).filter((id) => !gone.has(id));
  return kept.length > 0 ? kept : '';
};

const isEmpty = (v: unknown): boolean => v === null || v === undefined || v === '' || v === false || (typeof v === 'object' && Object.values(v).every(isEmpty));
const PHASE_KEPT: ReadonlySet<string> = new Set(['items', 'start_date', 'end_date', 'currency', 'proration_behavior', 'automatic_tax', 'discounts', 'metadata', 'collection_method', 'default_payment_method', 'description', 'billing_cycle_anchor', 'trial_end']);
const ITEM_KEPT: ReadonlySet<string> = new Set(['price', 'plan', 'quantity', 'metadata', 'tax_rates']);
function onlyKnown(part: object, known: ReadonlySet<string>): void {
  for (const [key, value] of Object.entries(part)) {
    const ownIssuer = key === 'invoice_settings' && isEmpty({ ...(value as object | null), issuer: null }) && ((value as Stripe.SubscriptionSchedule.Phase.InvoiceSettings | null)?.issuer?.type ?? 'self') === 'self';
    if (!known.has(key) && !isEmpty(value) && !ownIssuer) throw new Left(`its schedule has ${key}, which this script would lose`);
  }
}

/** A phase as Stripe gave it, sent back whole without the rates. Stripe replaces a phase, so what can't be sent back stops it. */
function phaseWithout(phase: Stripe.SubscriptionSchedule.Phase, gone: ReadonlySet<string>): Stripe.SubscriptionScheduleUpdateParams.Phase {
  onlyKnown(phase, PHASE_KEPT);
  return {
    items: phase.items.map((item) => {
      onlyKnown(item, ITEM_KEPT);
      return { price: idOf(item.price), ...(item.quantity !== undefined ? { quantity: item.quantity } : {}), ...(isEmpty(item.metadata) ? {} : { metadata: item.metadata! }), tax_rates: without(item.tax_rates ?? [], gone) };
    }),
    start_date: phase.start_date,
    end_date: phase.end_date,
    proration_behavior: phase.proration_behavior,
    ...(phase.automatic_tax ? { automatic_tax: { enabled: phase.automatic_tax.enabled } } : {}),
    ...(phase.discounts.length > 0 ? { discounts: phase.discounts.map((d) => (d.discount ? { discount: idOf(d.discount) } : d.coupon ? { coupon: idOf(d.coupon) } : { promotion_code: idOf(d.promotion_code!) })) } : {}),
    ...(isEmpty(phase.metadata) ? {} : { metadata: phase.metadata! }),
    ...(phase.collection_method ? { collection_method: phase.collection_method } : {}),
    ...(phase.default_payment_method ? { default_payment_method: idOf(phase.default_payment_method) } : {}),
    ...(phase.description ? { description: phase.description } : {}),
    ...(phase.billing_cycle_anchor ? { billing_cycle_anchor: phase.billing_cycle_anchor } : {}),
    ...(phase.trial_end ? { trial_end: phase.trial_end } : {}),
  };
}

const ratesOf = (sub: Stripe.Subscription): Stripe.TaxRate[] => sub.items.data.flatMap((item) => item.tax_rates ?? []);

/** Takes the rates off one subscription, reading it again first and after. Throws `Left` when it must not or didn't. */
async function remove(stripe: Stripe, id: string, isOff: (rate: Stripe.TaxRate) => boolean): Promise<void> {
  const sub = await stripe.subscriptions.retrieve(id);
  const gone = new Set(ratesOf(sub).filter(isOff).map((r) => r.id));
  if (gone.size === 0) return;
  // Stripe drops a waiting change of plan when its items are updated. It is paid or gone within a day.
  if (sub.pending_update) throw new Left('a change of plan is waiting for its payment: run this again tomorrow');
  if (sub.schedule) {
    const schedule = await stripe.subscriptionSchedules.retrieve(idOf(sub.schedule));
    const from = schedule.current_phase?.start_date;
    if (schedule.status !== 'active' || from === undefined) throw new Left('its schedule is not running');
    const phases = schedule.phases.filter((p) => p.start_date >= from).map((p) => phaseWithout(p, gone));
    await stripe.subscriptionSchedules.update(schedule.id, { phases, proration_behavior: 'none' });
  } else {
    const items = sub.items.data.filter((item) => (item.tax_rates ?? []).some((r) => gone.has(r.id))).map((item) => ({ id: item.id, tax_rates: without(item.tax_rates ?? [], gone) }));
    await stripe.subscriptions.update(id, { items, proration_behavior: 'none' });
  }
  if (ratesOf(await stripe.subscriptions.retrieve(id)).some((r) => gone.has(r.id))) throw new Left('Stripe still shows the rate');
}

const day = (seconds: number | undefined): string => (seconds === undefined ? 'unknown' : new Date(seconds * 1000).toISOString().slice(0, 10));
const FLAGS: ReadonlySet<string> = new Set(['--live', '--yes']);

export async function main(argv: readonly string[], io: TaxRemoveIo): Promise<number> {
  const { print } = io;
  const layers = io.layers ?? BILLING_TAX_LAYERS;
  const unknown = argv.filter((a) => !FLAGS.has(a));
  if (unknown.length > 0) {
    print(`Not known: ${unknown.join(' ')}. Only --live and --yes.`);
    return 2;
  }
  if (io.jurisdictions === undefined) {
    print('Set BILLING_TAX_JURISDICTIONS to production’s own value (BILLING_TAX_JURISDICTIONS="" when no country is on).');
    return 2;
  }
  if (!io.key || !/^(rk|sk)_(test|live)_/.test(io.key)) {
    print('Set STRIPE_SECRET_KEY (a restricted key is enough: Subscriptions and Tax Rates read; with --yes, Subscriptions and Subscription Schedules write).');
    return 2;
  }
  if (io.key.includes('_live_') && !argv.includes('--live')) {
    print('This is a LIVE key: add --live to use the live account.');
    return 2;
  }
  let on: string[];
  try {
    on = parseBillingTaxJurisdictions(io.jurisdictions, layers);
  } catch (err) {
    print(`BILLING_TAX_JURISDICTIONS ${(err as Error).message}`);
    return 2;
  }
  const isOff = (rate: Stripe.TaxRate): boolean => {
    const country = countryOfRate(rate, layers);
    return country !== null && !on.includes(country);
  };
  const stripe = new Stripe(io.key, { apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion, maxNetworkRetries: 2, ...(io.httpClient ? { httpClient: io.httpClient } : {}) });

  const found: string[] = [];
  const automatic: string[] = [];
  const rows: string[] = [];
  try {
    for await (const sub of stripe.subscriptions.list({ status: 'all', limit: 100 })) {
      if (!CHARGING.has(sub.status)) continue;
      if (sub.automatic_tax?.enabled) automatic.push(sub.id);
      const rates = ratesOf(sub).filter(isOff);
      if (rates.length === 0) continue;
      found.push(sub.id);
      const next = day(sub.items.data[0]?.current_period_end);
      rows.push(`  ${sub.id}  ${rates.map((r) => `${r.id} ${r.percentage}% ${countryOfRate(r, layers)}`).join(', ')}  ${sub.cancel_at_period_end ? 'ends' : 'renews'} ${next}`);
    }
  } catch (err) {
    print(`Stripe refused the list (${codeOf(err)})`);
    return 2;
  }

  print(`Switched on, left alone: ${on.length > 0 ? on.join(', ') : 'none'}`);
  if (automatic.length > 0) print(`${automatic.length} subscription(s) with Stripe’s automatic tax on, not changed here: ${automatic.join(', ')}`);
  if (found.length === 0) {
    print('Nothing to remove.');
    return 0;
  }
  print(`${found.length} subscription(s) with a rate of ours in a country that is off:`);
  rows.forEach(print);
  if (!argv.includes('--yes')) {
    print('Nothing was changed. --yes removes the rate from their next charges.');
    return 0;
  }
  let left = 0;
  for (const id of found) {
    try {
      await remove(stripe, id, isOff);
      print(`REMOVED  ${id}`);
    } catch (err) {
      left += 1;
      print(`LEFT     ${id}  ${err instanceof Left ? err.message : `Stripe refused (${codeOf(err)})`}`);
    }
  }
  print(`${found.length - left} removed, ${left} left`);
  return left > 0 ? 1 : 0;
}

/** Stripe's code, never its message: that can quote a customer. */
function codeOf(err: unknown): string {
  const { code, type } = err as { code?: string; type?: string };
  return code ?? type ?? 'no answer';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2), { key: process.env['STRIPE_SECRET_KEY'], jurisdictions: process.env['BILLING_TAX_JURISDICTIONS'], print: (line) => console.log(line) }).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(codeOf(err));
      process.exit(2);
    },
  );
}
