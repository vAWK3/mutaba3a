-- MUT-2056: the customer's own order (PO) number on a quote and on issued documents.
--
-- issued_documents."customerOrderRef": 1-40 characters, trimmed, NULL when none. Set on a QUOTE, TAX_INVOICE,
-- PAYMENT_REQUEST, TAX_INVOICE_RECEIPT, DELIVERY_NOTE and on a CREDIT_NOTE (copied from its tax invoice by the route);
-- never on a RECEIPT. A nullable column with no default rewrites nothing and fires no row trigger
-- (issuing_refuse_change fires on UPDATE and DELETE).
--
-- Rollback (only before any document carries one):
--   ALTER TABLE "issued_documents" DROP CONSTRAINT "issued_documents_customer_order_ref_types";
--   ALTER TABLE "issued_documents" DROP COLUMN "customerOrderRef";

ALTER TABLE "issued_documents" ADD COLUMN "customerOrderRef" VARCHAR(40);
ALTER TABLE "issued_documents" ADD CONSTRAINT "issued_documents_customer_order_ref_types"
  CHECK ("customerOrderRef" IS NULL OR ("docType" <> 'RECEIPT' AND char_length("customerOrderRef") BETWEEN 1 AND 40 AND "customerOrderRef" = btrim("customerOrderRef")));
