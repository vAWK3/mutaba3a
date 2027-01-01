import type { Hono } from 'hono';
import type { IdentityVerifier } from '../../identity/token.js';
import type { Logger } from '../../logger.js';
import type { ErrorReporter } from '../../observability/reporter.js';
import { CHECKOUT_BUDGET } from '../stripe/checkout-gateway.js';
import type { BillingTaxes } from '../jurisdictions/index.js';
import { SUITE_CATALOG, SUITE_JURISDICTIONS } from './catalog.js';
import type { JurisdictionTable } from './contract/jurisdictions.js';
import type { Collector } from './collector.js';
import { eventSender } from './events.js';
import { personFacts, type FactsStore } from './facts.js';
import type { PrismaEngineStore } from './prisma-store.js';
import { engineRoutes } from './routes.js';
import { BillingEngine } from './service.js';
import { createStripeCollector } from './stripe-collector.js';

const APP_NAMES: Record<string, string> = { mtb3a: 'MTB3A', malafat: 'Malafat', mthool: 'Mthool', makhzan: 'Makhzan' };
/** Where the line's id is not what the plan is called. */
const LINE_NAMES: Record<string, string> = { 'mtb3a.solo': 'MTB3A Pro', 'mtb3a.pack_documents': 'MTB3A Documents add-on', 'mtb3a.pack_receipts': 'MTB3A Receipts add-on', 'mtb3a.pack_seat': 'MTB3A Seat add-on' };
/** What a line is called on the invoice: `makhzan.plus` is "Makhzan Plus". */
export function lineName(line: string): string {
  const own = LINE_NAMES[line];
  if (own) return own;
  const [app = '', ...rest] = line.split('.');
  const plan = rest.join(' ').replaceAll('_', ' ');
  return `${APP_NAMES[app] ?? app} ${plan.charAt(0).toUpperCase()}${plan.slice(1)}`.trim();
}

/** The percent the engine adds for each country that is on. Every app's lines are taxed by this one table. */
export function engineVat(taxes: BillingTaxes): Record<string, number> {
  return Object.fromEntries(taxes.list().map((l) => [l.country, l.percent]));
}

/** A tax that is on must be in the table, as ours and at the same percent: a bill would silently miss it, or ask for another. */
export function taxesInTable(taxes: BillingTaxes, table: JurisdictionTable = SUITE_JURISDICTIONS): void {
  for (const l of taxes.list()) {
    const rows = table.rows.filter((r) => r.country === l.country);
    if (!rows.length || rows.some((r) => r.tax.addedBy !== 'us' || r.tax.percent !== l.percent)) throw new Error(`the jurisdiction table doesn't add ${l.country}'s ${l.percent}%`);
  }
}

/** What the engine is told of taxes: the live ones for what it writes now, and every known one to finish what another server wrote. */
export function engineTaxes(taxes: BillingTaxes) {
  return { rules: { vat: engineVat(taxes) }, knownVat: (country: string) => taxes.known(country)?.percent };
}

/** What the app needs of a running engine: its routes, its job and the end of a card page. */
export interface RunningBillingEngine {
  routes: Pick<Hono, 'fetch'>;
  /** MTB3A's own Billing switches packs through it (routes/billing-businesses.ts). */
  engine?: BillingEngine;
  cardPageDone(sessionId: string): Promise<boolean>;
  job(): Promise<{ finished: number; tried: number; busy: number; sent: number; failed: number }>;
}

export function startBillingEngine(o: {
  /** The store beneath the guard: the engine answers for every organization. */
  store: FactsStore;
  /** MUT-2740 (ADR-809): the country taxes on our price. The live ones tax new charges. */
  taxes: BillingTaxes;
  engineStore: PrismaEngineStore;
  stripeKey: string;
  token: string;
  operatorToken?: string;
  serviceUrl: string;
  eventsSecret: string;
  verifier: IdentityVerifier;
  logger: Logger;
  /** PAYMENTS_OPEN (ADR-811): absent, nothing is sold and no card is asked. */
  paymentsOpen?: boolean;
  reporter: Pick<ErrorReporter, 'captureMessage'>;
  /** For tests. */
  collector?: Collector;
  fetch?: typeof globalThis.fetch;
}): RunningBillingEngine {
  taxesInTable(o.taxes);
  const send = eventSender({ store: o.engineStore, url: o.serviceUrl, secret: o.eventsSecret, logger: o.logger, ...(o.fetch ? { fetch: o.fetch } : {}) });
  // One round at a time here, and one more when something was written meanwhile. What this misses, the job sends.
  let sending: Promise<unknown> | null = null, more = false;
  const news = (): void => {
    if (sending) { more = true; return; }
    sending = send().catch((err: unknown) => { o.logger.warn({ err }, 'billing engine: events wait for the job'); }).finally(() => {
      sending = null;
      if (more) { more = false; news(); }
    });
  };
  const engine = new BillingEngine({
    store: o.engineStore, catalog: SUITE_CATALOG, logger: o.logger, written: news, paymentsOpen: o.paymentsOpen === true,
    collector: o.collector ?? createStripeCollector({ secretKey: o.stripeKey, ...CHECKOUT_BUDGET, nameOf: lineName, taxes: o.taxes }),
    ...engineTaxes(o.taxes),
    facts: personFacts({ store: o.store, catalog: SUITE_CATALOG, idsAfter: (cursor, limit) => o.engineStore.planOrgIdsAfter(cursor, limit) }),
    alert: (paymentId) => o.reporter.captureMessage('warning', 'billing_engine_payment_held', { paymentId }),
  });
  return {
    engine,
    routes: engineRoutes({ engine, token: o.token, ...(o.operatorToken !== undefined ? { operatorToken: o.operatorToken } : {}), verifier: o.verifier, logger: o.logger }),
    cardPageDone: (sessionId) => engine.cardPageDone(sessionId),
    job: async () => ({ ...(await engine.job()), ...(await send()) }),
  };
}
