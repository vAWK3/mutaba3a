import type Stripe from 'stripe';
import type { Logger } from '../../logger.js';
import type { LedgerStore, PaidInvoiceInput } from '../../repositories/ports.js';
import { StripeGatewayError } from './errors.js';
import { ENGINE_PAYMENT_KEY } from './engine-keys.js';
import type { StripeGateway } from './gateway.js';
import { customerIdOf, subscriptionIdOfInvoice } from './mirror.js';

/**
 * MUT-581 (epic MUT-579, ADR-375): Stripe's paid invoice → one `billing_invoices` row. Shared by the webhook
 * (`invoice.paid`, sync.ts) and the operator-run backfill (scripts/billing-invoices-backfill.ts), so both write the
 * same row the same way. Provider-neutral fields only (MUT-700): Stripe stays in this file and the gateway.
 */
const DAY_MS = 86_400_000;

/**
 * What a paid invoice says: the amount paid less its tax (minor units), the tax, the currency, the period's length as
 * month or year, when it was paid, its subscription and its payer. Null for an invoice with nothing paid ($0).
 */
export function paidInvoiceFields(invoice: Stripe.Invoice): Omit<PaidInvoiceInput, 'userId' | 'cardFingerprint' | 'providerChargeId' | 'providerPaymentIntentId'> | null {
  // MUT-2571: the billing engine keeps its own invoices (billing/engine); they are no person's plan.
  if (invoice.metadata?.[ENGINE_PAYMENT_KEY]) return null;
  const paid = invoice.amount_paid ?? 0;
  if (!invoice.id || paid <= 0) return null;
  const taxes = (invoice as unknown as { total_taxes?: Array<{ amount?: number }> | null }).total_taxes;
  const legacyTax = (invoice as unknown as { tax?: number | null }).tax;
  const tax = Math.min(paid, taxes ? taxes.reduce((sum, t) => sum + (t.amount ?? 0), 0) : (legacyTax ?? 0));
  const period = invoice.lines?.data?.[0]?.period;
  const days = period ? ((period.end - period.start) * 1000) / DAY_MS : null;
  const paidAt = invoice.status_transitions?.paid_at;
  return {
    provider: 'stripe',
    providerInvoiceId: invoice.id,
    subscriptionId: subscriptionIdOfInvoice(invoice),
    amountNet: paid - tax,
    tax,
    currency: invoice.currency.toUpperCase(),
    interval: days === null || days <= 0 ? null : days > 40 ? 'year' : 'month',
    paidAt: new Date((paidAt ?? invoice.created) * 1000),
    payerCustomerId: invoice.customer ? customerIdOf(invoice.customer) : null,
  };
}

export interface InvoiceMirrorDependencies {
  store: Pick<LedgerStore, 'billing' | 'billingInvoices' | 'partners'>;
  gateway: Pick<StripeGateway, 'paidInvoiceDetails'>;
  logger: Logger;
  now: () => Date;
}

/**
 * One upsert by the invoice id (a replay or a late event never counts twice), then the payment's details: the charge,
 * the card's fingerprint, and any refund or dispute that came first (so a refund event that arrived before this one is
 * still counted). A details read Stripe refuses leaves them empty (the next event or the backfill fills them); a
 * transient one throws on, so Stripe redelivers. The first paid invoice of a referred person moves the referral to
 * PAYING while it is inside its 90 days (ADR-374, replacing MUT-580's interim subscription rule). False for $0.
 */
export async function mirrorPaidInvoice(deps: InvoiceMirrorDependencies, invoice: Stripe.Invoice): Promise<boolean> {
  const { store, gateway, logger, now } = deps;
  const fields = paidInvoiceFields(invoice);
  if (!fields) return false;
  const account = fields.payerCustomerId ? await store.billing.getAccount(fields.payerCustomerId) : null;
  const base: PaidInvoiceInput = { ...fields, userId: account?.userId ?? null, cardFingerprint: null, providerChargeId: null, providerPaymentIntentId: null };
  const { invoice: row } = await store.billingInvoices.recordPaid(base);
  if (gateway.paidInvoiceDetails && (row.providerChargeId === null || row.cardFingerprint === null)) {
    try {
      const details = await gateway.paidInvoiceDetails(fields.providerInvoiceId);
      await store.billingInvoices.recordPaid({
        ...base,
        cardFingerprint: details.cardFingerprint,
        providerChargeId: details.chargeId,
        providerPaymentIntentId: details.paymentIntentId,
        refundedAmount: details.refundedAmount,
        disputedAt: details.disputed ? now() : null,
      });
    } catch (err) {
      if (!(err instanceof StripeGatewayError) || err.transient) throw err;
      logger.warn({ providerInvoiceId: fields.providerInvoiceId, code: err.code, stripeRequestId: err.requestId }, 'paid invoice mirrored without its payment details');
    }
  }
  const userId = row.userId ?? base.userId;
  if (userId !== null) await store.partners.markPaying(userId, row.paidAt);
  return true;
}
