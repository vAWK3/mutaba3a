-- MUT-1407 (epic MUT-1400, ADR-474): accountants' client numbers, private notes and numbering ranges. Additive: old code never reads the tables.
-- To revert: DROP TABLE "accountant_numbering_ranges"; DROP TABLE "accountant_client_records";

-- CreateTable
CREATE TABLE "accountant_client_records" (
    "accountantUserId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "clientNumber" INTEGER,
    "notes" VARCHAR(2000),
    "identitySeenAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accountant_client_records_pkey" PRIMARY KEY ("accountantUserId","organizationId")
);

-- CreateTable
CREATE TABLE "accountant_numbering_ranges" (
    "accountantUserId" UUID NOT NULL,
    "category" VARCHAR(16) NOT NULL,
    "rangeStart" INTEGER NOT NULL,
    "rangeEnd" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accountant_numbering_ranges_pkey" PRIMARY KEY ("accountantUserId","category")
);

-- CreateIndex
CREATE INDEX "accountant_client_records_organizationId_idx" ON "accountant_client_records"("organizationId");

-- A number is unique per accountant; a record with no number repeats freely (Prisma cannot express a partial index).
CREATE UNIQUE INDEX "accountant_client_records_accountant_number_key" ON "accountant_client_records"("accountantUserId", "clientNumber") WHERE "clientNumber" IS NOT NULL;

-- AddForeignKey
ALTER TABLE "accountant_client_records" ADD CONSTRAINT "accountant_client_records_accountantUserId_fkey" FOREIGN KEY ("accountantUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountant_client_records" ADD CONSTRAINT "accountant_client_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountant_numbering_ranges" ADD CONSTRAINT "accountant_numbering_ranges_accountantUserId_fkey" FOREIGN KEY ("accountantUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
