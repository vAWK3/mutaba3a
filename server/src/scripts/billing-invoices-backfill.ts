import { pathToFileURL } from 'node:url';
import type Stripe from 'stripe';
import pino from 'pino';
import { createStripeGateway, RECONCILE_BUDGET } from '../billing/stripe/gateway.js';
import { mirrorPaidInvoice, paidInvoiceFields, type InvoiceMirrorDependencies } from '../billing/stripe/invoice-mirror.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';

/**
 * MUT-581 (ADR-375): fills billing_invoices for invoices paid before the mirror shipped. Operator-run, once after the
 * deploy (docs/operations/before-release.md). Dry run by default: it lists what it would write and writes nothing.
 *
 *   DATABASE_URL=… STRIPE_SECRET_KEY=<rk_…> npm run billing:invoices-backfill            # dry run: counts
 *   DATABASE_URL=… STRIPE_SECRET_KEY=<rk_…> npm run billing:invoices-backfill -- --apply # write
 *
 * Idempotent: the same upsert the webhook uses (one row per invoice id), so a second run, or one racing a webhook,
 * writes nothing new. Reads Invoices, Payment Intents and Charges (a restricted key with those reads is enough).
 */
export interface BackfillSummary {
  read: number;
  /** Paid invoices with money in them (a $0 invoice is not a payment). */
  paid: number;
  /** Not yet mirrored (the dry run's "would write"). */
  missing: number;
  written: number;
}

export async function backfillPaidInvoices(deps: InvoiceMirrorDependencies, invoices: AsyncIterable<Stripe.Invoice>, apply: boolean): Promise<BackfillSummary> {
  const summary: BackfillSummary = { read: 0, paid: 0, missing: 0, written: 0 };
  for await (const invoice of invoices) {
    summary.read += 1;
    const fields = paidInvoiceFields(invoice);
    if (!fields) continue;
    summary.paid += 1;
    const existing = await deps.store.billingInvoices.getByProviderId(fields.providerInvoiceId);
    if (!existing) summary.missing += 1;
    if (!apply || (existing && existing.providerChargeId !== null && existing.cardFingerprint !== null)) continue;
    if (await mirrorPaidInvoice(deps, invoice)) summary.written += 1;
  }
  return summary;
}

async function main(): Promise<number> {
  const apply = process.argv.includes('--apply');
  const key = process.env['STRIPE_SECRET_KEY'];
  const url = process.env['DATABASE_URL'];
  if (!key || !/^(rk|sk)_(test|live)_/.test(key) || !url) {
    console.error('Set STRIPE_SECRET_KEY (Invoices, Payment Intents and Charges read) and DATABASE_URL.');
    return 2;
  }
  const gateway = createStripeGateway({ secretKey: key, webhookSecret: 'unused', ...RECONCILE_BUDGET, now: () => new Date() });
  const store = PrismaLedgerStore.connect(url);
  try {
    const logger = pino({ level: 'warn' });
    const summary = await backfillPaidInvoices({ store, gateway, logger, now: () => new Date() }, gateway.listPaidInvoices!(), apply);
    console.log(`Stripe ${key.includes('_live_') ? 'LIVE' : 'test'} mode, ${apply ? 'APPLIED' : 'dry run (add --apply to write)'}:`, JSON.stringify(summary));
    return 0;
  } finally {
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err);
      process.exit(2);
    },
  );
}
