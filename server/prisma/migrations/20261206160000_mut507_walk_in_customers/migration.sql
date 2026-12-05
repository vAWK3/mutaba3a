-- MUT-507 slice 5 (epic MUT-1294, ADR-446 decision 7): the profile's walk-in client. A day's walk-in sales from the
-- invoice inbox become one paid Owed under one client per profile, created with the first daily total. This row marks
-- which client that is, so the person may rename it. Additive: a new table nothing else reads; old code ignores it.
-- Rollback: DROP TABLE "walk_in_customers".

-- CreateTable
CREATE TABLE "walk_in_customers" (
    "organizationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "walk_in_customers_pkey" PRIMARY KEY ("organizationId")
);

-- CreateIndex
CREATE UNIQUE INDEX "walk_in_customers_customerId_key" ON "walk_in_customers"("customerId");

-- AddForeignKey
ALTER TABLE "walk_in_customers" ADD CONSTRAINT "walk_in_customers_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "walk_in_customers" ADD CONSTRAINT "walk_in_customers_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
