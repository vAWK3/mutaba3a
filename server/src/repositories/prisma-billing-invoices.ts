import { Prisma, type BillingInvoice, type PrismaClient } from '@prisma/client';
import type { BillingInvoiceRecord, BillingInvoiceRepository } from './ports.js';

/** MUT-581 (ADR-375): the paid-invoice mirror on Postgres. One upsert per event; refunds only grow; a dispute keeps its first date. */
export function toBillingInvoice(row: BillingInvoice): BillingInvoiceRecord {
  return {
    id: row.id,
    provider: row.provider,
    providerInvoiceId: row.providerInvoiceId,
    userId: row.userId,
    subscriptionId: row.subscriptionId,
    amountNet: row.amountNet,
    tax: row.tax,
    currency: row.currency,
    interval: row.interval === 'month' || row.interval === 'year' ? row.interval : null,
    paidAt: row.paidAt,
    refundedAmount: row.refundedAmount,
    disputedAt: row.disputedAt,
    payerCustomerId: row.payerCustomerId,
    cardFingerprint: row.cardFingerprint,
    providerChargeId: row.providerChargeId,
    providerPaymentIntentId: row.providerPaymentIntentId,
  };
}

const matching = (chargeId: string | null, paymentIntentId: string | null): Prisma.BillingInvoiceWhereInput => ({
  OR: [...(chargeId ? [{ providerChargeId: chargeId }] : []), ...(paymentIntentId ? [{ providerPaymentIntentId: paymentIntentId }] : [])],
});

export function prismaBillingInvoices(db: () => PrismaClient): BillingInvoiceRepository {
  return {
    recordPaid: async (input) => {
      const refunded = Math.min(input.refundedAmount ?? 0, input.amountNet + input.tax);
      const [row] = await db().$queryRaw<Array<BillingInvoice & { inserted: boolean }>>`
        INSERT INTO "billing_invoices" ("id", "provider", "providerInvoiceId", "userId", "subscriptionId", "amountNet", "tax", "currency", "interval", "paidAt",
          "refundedAmount", "disputedAt", "payerCustomerId", "cardFingerprint", "providerChargeId", "providerPaymentIntentId", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${input.provider}, ${input.providerInvoiceId}, ${input.userId}::uuid, ${input.subscriptionId}, ${input.amountNet}, ${input.tax},
          ${input.currency}, ${input.interval}, ${input.paidAt}, ${refunded}, ${input.disputedAt ?? null}, ${input.payerCustomerId}, ${input.cardFingerprint},
          ${input.providerChargeId}, ${input.providerPaymentIntentId}, now(), now())
        ON CONFLICT ("providerInvoiceId") DO UPDATE SET
          "userId" = COALESCE("billing_invoices"."userId", EXCLUDED."userId"),
          "payerCustomerId" = COALESCE("billing_invoices"."payerCustomerId", EXCLUDED."payerCustomerId"),
          "cardFingerprint" = COALESCE("billing_invoices"."cardFingerprint", EXCLUDED."cardFingerprint"),
          "providerChargeId" = COALESCE("billing_invoices"."providerChargeId", EXCLUDED."providerChargeId"),
          "providerPaymentIntentId" = COALESCE("billing_invoices"."providerPaymentIntentId", EXCLUDED."providerPaymentIntentId"),
          "refundedAmount" = LEAST(GREATEST("billing_invoices"."refundedAmount", EXCLUDED."refundedAmount"), "billing_invoices"."amountNet" + "billing_invoices"."tax"),
          "disputedAt" = COALESCE("billing_invoices"."disputedAt", EXCLUDED."disputedAt"),
          "updatedAt" = now()
        RETURNING *, (xmax = 0) AS "inserted"`;
      const { inserted, ...invoice } = row!;
      return { created: inserted, invoice: toBillingInvoice(invoice) };
    },
    attachRefund: async ({ chargeId, paymentIntentId, refundedAmount }) => {
      if (!chargeId && !paymentIntentId) return false;
      const count = await db().$executeRaw`
        UPDATE "billing_invoices" SET "refundedAmount" = LEAST(GREATEST("refundedAmount", ${refundedAmount}), "amountNet" + "tax"), "updatedAt" = now()
        WHERE ("providerChargeId" = ${chargeId} OR "providerPaymentIntentId" = ${paymentIntentId})`;
      return count > 0;
    },
    attachDispute: async ({ chargeId, paymentIntentId, at }) => {
      if (!chargeId && !paymentIntentId) return false;
      const found = await db().billingInvoice.findMany({ where: matching(chargeId, paymentIntentId), select: { id: true } });
      if (found.length === 0) return false;
      await db().billingInvoice.updateMany({ where: { id: { in: found.map((f) => f.id) }, disputedAt: null }, data: { disputedAt: at } });
      return true;
    },
    listByUser: async (userId) => (await db().billingInvoice.findMany({ where: { userId }, orderBy: { paidAt: 'asc' } })).map(toBillingInvoice),
    getByProviderId: async (providerInvoiceId) => {
      const row = await db().billingInvoice.findUnique({ where: { providerInvoiceId } });
      return row ? toBillingInvoice(row) : null;
    },
  };
}
