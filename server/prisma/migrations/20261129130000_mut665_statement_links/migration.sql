-- MUT-665: live statement links. Additive: one table, its indexes and foreign keys.
-- At most one live link per client and currency, enforced by a partial unique index (race-safe; Prisma can't declare it).
--
-- To revert, ship a new migration: DROP TABLE "statement_links";

-- CreateTable
CREATE TABLE "statement_links" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "language" VARCHAR(2) NOT NULL,
    "tokenDigest" VARCHAR(64) NOT NULL,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "lastOpenedAt" TIMESTAMP(3),

    CONSTRAINT "statement_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "statement_links_tokenDigest_key" ON "statement_links"("tokenDigest");

-- CreateIndex
CREATE INDEX "statement_links_organizationId_customerId_idx" ON "statement_links"("organizationId", "customerId");

-- One live link per client and currency.
CREATE UNIQUE INDEX "statement_links_one_live_key" ON "statement_links"("organizationId", "customerId", "currency") WHERE "revokedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "statement_links" ADD CONSTRAINT "statement_links_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_links" ADD CONSTRAINT "statement_links_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_links" ADD CONSTRAINT "statement_links_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
