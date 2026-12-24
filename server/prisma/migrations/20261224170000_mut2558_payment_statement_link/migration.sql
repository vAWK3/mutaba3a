-- MUT-2558 (ADR-760): the statement Confirm that linked a money-in row to a payment recorded before it. Additive: one
-- nullable column with no default (no table rewrite) and a partial index over linked payments only, empty when it is made.
-- No foreign key, as on expenses: a payment outlives everything about the statement.
ALTER TABLE "payments" ADD COLUMN "statementLinkConfirmId" UUID;
CREATE INDEX "payments_statementLinkConfirmId_idx" ON "payments"("statementLinkConfirmId") WHERE "statementLinkConfirmId" IS NOT NULL;
