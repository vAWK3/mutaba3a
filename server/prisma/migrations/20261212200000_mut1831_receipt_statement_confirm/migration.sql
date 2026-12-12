-- MUT-1831 (epic MUT-1369): the statement Confirm that approved a To-review receipt as a row's expense, so its Undo puts
-- the receipt back To review. Additive, nullable; no foreign key (as the read's own readId: a Confirm row is never deleted).
ALTER TABLE "expense_receipts" ADD COLUMN "statementConfirmId" UUID;
CREATE INDEX "expense_receipts_statementConfirmId_idx" ON "expense_receipts"("statementConfirmId");
