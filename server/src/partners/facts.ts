import type { BillingInvoiceRecord, BillingSubscriptionRecord, CurrencyAmount, PaymentFacts } from '../repositories/ports.js';

/**
 * MUT-581 (ADR-375): an invoice's revenue: its net amount less the net share of what was refunded (a refund carries
 * tax in the same proportion as the payment). Minor units, rounded half away from zero, never below zero.
 */
export function netRevenueOf(invoice: Pick<BillingInvoiceRecord, 'amountNet' | 'tax' | 'refundedAmount'>): number {
  const gross = invoice.amountNet + invoice.tax;
  if (gross <= 0) return 0;
  const refundedNet = Math.round((invoice.refundedAmount * invoice.amountNet) / gross);
  return Math.max(0, invoice.amountNet - refundedNet);
}

/** Revenue per currency, never summed across currencies (ADR-004), sorted by currency. */
export function revenueByCurrency(invoices: readonly Pick<BillingInvoiceRecord, 'amountNet' | 'tax' | 'refundedAmount' | 'currency'>[]): CurrencyAmount[] {
  const totals = new Map<string, number>();
  for (const invoice of invoices) totals.set(invoice.currency, (totals.get(invoice.currency) ?? 0) + netRevenueOf(invoice));
  return [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount }));
}

/**
 * The payment facts of one person from their invoices and their own subscriptions (the memory store's path; Postgres
 * computes the same in SQL, the contract tests hold them together).
 */
export function paymentFactsOf(
  userId: string,
  startedAt: Date,
  invoices: readonly BillingInvoiceRecord[],
  subscriptions: readonly Pick<BillingSubscriptionRecord, 'status' | 'endedAt'>[],
): PaymentFacts {
  const paid = invoices.filter((i) => i.amountNet > 0).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
  const ended = subscriptions.map((s) => s.endedAt).filter((d): d is Date => d !== null);
  return {
    userId,
    startedAt,
    firstPaidAt: paid[0]?.paidAt ?? null,
    secondPaidAt: paid[1]?.paidAt ?? null,
    payments: paid.length,
    revenue: revenueByCurrency(paid),
    refunded: paid.some((i) => i.refundedAmount > 0),
    activeSubscription: subscriptions.some((s) => s.status === 'active'),
    trialing: subscriptions.some((s) => s.status === 'trialing'),
    lastEndedAt: ended.length > 0 ? new Date(Math.max(...ended.map((d) => d.getTime()))) : null,
  };
}
