import { randomUUID } from 'node:crypto';
import type { BillingInvoiceRecord, BillingInvoiceRepository } from './ports.js';

/** MUT-581 (ADR-375): the paid-invoice mirror in memory, one definition with the Postgres one (the contract tests). */
export class MemoryBillingInvoices implements BillingInvoiceRepository {
  readonly #rows = new Map<string, BillingInvoiceRecord>();

  #matching(chargeId: string | null, paymentIntentId: string | null): BillingInvoiceRecord[] {
    return [...this.#rows.values()].filter((r) => (chargeId !== null && r.providerChargeId === chargeId) || (paymentIntentId !== null && r.providerPaymentIntentId === paymentIntentId));
  }

  recordPaid: BillingInvoiceRepository['recordPaid'] = async (input) => {
    const existing = this.#rows.get(input.providerInvoiceId);
    const refunded = (row: BillingInvoiceRecord | undefined) => Math.min(Math.max(row?.refundedAmount ?? 0, input.refundedAmount ?? 0), input.amountNet + input.tax);
    if (existing) {
      Object.assign(existing, {
        userId: existing.userId ?? input.userId,
        payerCustomerId: existing.payerCustomerId ?? input.payerCustomerId,
        cardFingerprint: existing.cardFingerprint ?? input.cardFingerprint,
        providerChargeId: existing.providerChargeId ?? input.providerChargeId,
        providerPaymentIntentId: existing.providerPaymentIntentId ?? input.providerPaymentIntentId,
        refundedAmount: refunded(existing),
        disputedAt: existing.disputedAt ?? input.disputedAt ?? null,
      });
      return { created: false, invoice: { ...existing } };
    }
    const row: BillingInvoiceRecord = { ...input, id: randomUUID(), refundedAmount: refunded(undefined), disputedAt: input.disputedAt ?? null };
    this.#rows.set(row.providerInvoiceId, row);
    return { created: true, invoice: { ...row } };
  };

  attachRefund: BillingInvoiceRepository['attachRefund'] = async ({ chargeId, paymentIntentId, refundedAmount }) => {
    const rows = this.#matching(chargeId, paymentIntentId);
    for (const row of rows) row.refundedAmount = Math.min(Math.max(row.refundedAmount, refundedAmount), row.amountNet + row.tax);
    return rows.length > 0;
  };

  attachDispute: BillingInvoiceRepository['attachDispute'] = async ({ chargeId, paymentIntentId, at }) => {
    const rows = this.#matching(chargeId, paymentIntentId);
    for (const row of rows) row.disputedAt ??= at;
    return rows.length > 0;
  };

  listByUser: BillingInvoiceRepository['listByUser'] = async (userId) =>
    [...this.#rows.values()].filter((r) => r.userId === userId).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime()).map((r) => ({ ...r }));

  getByProviderId: BillingInvoiceRepository['getByProviderId'] = async (id) => {
    const row = this.#rows.get(id);
    return row ? { ...row } : null;
  };

  /** Every row (the memory report's read). */
  all(): BillingInvoiceRecord[] {
    return [...this.#rows.values()].map((r) => ({ ...r }));
  }

  /** MUT-333 purge: the person's invoices stay as payment truth, naming no one (no person, card or payer). */
  forgetPerson(userId: string): void {
    for (const row of this.#rows.values()) if (row.userId === userId) Object.assign(row, { userId: null, cardFingerprint: null, payerCustomerId: null });
  }
}
