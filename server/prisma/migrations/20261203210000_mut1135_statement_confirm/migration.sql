-- MUT-1135 (epic MUT-790): Confirm writes a reviewed statement to the books in one transaction, Undo takes back exactly
-- what it wrote, and Needs receipt lists the expenses it made. Additive: one new table, nullable columns and a boolean
-- with a default, so old and new code run together; nothing writes them until BANK_STATEMENTS is on.
-- No enum changes: an entry made from a statement is captureSource 'statement' (a VARCHAR) on an expense, and on a
-- Received of origin CAPTURE, so To issue (MUT-660), Owed and the edit rules treat it like any other entry.
-- Rollback: DROP TABLE "bank_statement_confirms" CASCADE; then drop the columns and indexes below.

-- CreateTable
CREATE TABLE "bank_statement_confirms" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "readId" UUID,
    "statementMonth" VARCHAR(7) NOT NULL,
    "requestKey" VARCHAR(64),
    "counts" JSONB NOT NULL,
    "confirmedByUserId" UUID,
    "confirmedAt" TIMESTAMP(3) NOT NULL,
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "bank_statement_confirms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bank_statement_confirms_organizationId_readId_idx" ON "bank_statement_confirms"("organizationId", "readId");

-- AddForeignKey
ALTER TABLE "bank_statement_confirms" ADD CONSTRAINT "bank_statement_confirms_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN "statementConfirmId" UUID,
ADD COLUMN "statementLinkConfirmId" UUID,
ADD COLUMN "receiptWaived" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "expenses_organizationId_statementConfirmId_idx" ON "expenses"("organizationId", "statementConfirmId");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_statementConfirmId_fkey" FOREIGN KEY ("statementConfirmId") REFERENCES "bank_statement_confirms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN "statementConfirmId" UUID;

-- CreateIndex
CREATE INDEX "payments_organizationId_statementConfirmId_idx" ON "payments"("organizationId", "statementConfirmId");

-- AlterTable
ALTER TABLE "bank_statement_reads" ADD COLUMN "confirmId" UUID,
ADD COLUMN "confirmedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "bank_statement_row_keys" ADD COLUMN "confirmId" UUID;

-- CreateIndex
CREATE INDEX "bank_statement_row_keys_organizationId_confirmId_idx" ON "bank_statement_row_keys"("organizationId", "confirmId");
