-- MUT-792: a person's per-row choices on a statement read, and the hashed keys of rows a profile already took from a
-- statement (written by MUT-1135's Confirm). Additive: two new tables nothing reads until BANK_STATEMENTS is on, so old
-- and new code run together. `bank_statement_reads.status` is a VARCHAR(16): REVIEW and CONFIRMED need no change.
-- Rollback: DROP TABLE "bank_statement_choices"; DROP TABLE "bank_statement_row_keys";

-- CreateTable
CREATE TABLE "bank_statement_choices" (
    "readId" UUID NOT NULL,
    "rowKey" VARCHAR(64) NOT NULL,
    "choice" VARCHAR(8) NOT NULL,
    "categoryId" UUID,
    "customerId" UUID,
    "linkKind" VARCHAR(16),
    "linkId" UUID,
    "description" VARCHAR(200),
    "occurredOn" VARCHAR(10),
    "sign" VARCHAR(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" UUID,

    CONSTRAINT "bank_statement_choices_pkey" PRIMARY KEY ("readId","rowKey")
);

-- CreateTable
CREATE TABLE "bank_statement_row_keys" (
    "organizationId" UUID NOT NULL,
    "rowKeySha256" CHAR(64) NOT NULL,
    "statementMonth" VARCHAR(7) NOT NULL,
    "entryKind" VARCHAR(16) NOT NULL,
    "entryId" UUID,
    "confirmedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_statement_row_keys_pkey" PRIMARY KEY ("organizationId","rowKeySha256")
);

-- AddForeignKey
ALTER TABLE "bank_statement_choices" ADD CONSTRAINT "bank_statement_choices_readId_fkey" FOREIGN KEY ("readId") REFERENCES "bank_statement_reads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_statement_row_keys" ADD CONSTRAINT "bank_statement_row_keys_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

