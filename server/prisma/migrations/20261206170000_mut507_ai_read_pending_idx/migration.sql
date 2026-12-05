-- MUT-507 slice 7 (epic MUT-1294, ADR-446): the AI read sweep's work. Items whose AI read is PENDING with a free lease,
-- found by (aiReadStatus, aiReadLeaseUntil), as the OCR read has for its own. Additive: one partial index; old code
-- ignores it (Prisma can't express a partial index).
-- Rollback: DROP INDEX "income_invoices_ai_read_pending_idx".

CREATE INDEX "income_invoices_ai_read_pending_idx" ON "income_invoices"("aiReadStatus", "aiReadLeaseUntil") WHERE "aiReadStatus" = 'PENDING';
