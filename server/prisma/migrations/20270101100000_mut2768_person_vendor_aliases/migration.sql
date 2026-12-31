-- MUT-2768 (ADR-825): the names one person gave the vendor behind a bank's text. Additive.
-- Rollback: DROP TABLE "person_vendor_aliases";
CREATE TABLE "person_vendor_aliases" (
    "userId" UUID NOT NULL,
    "aliasKey" VARCHAR(200) NOT NULL,
    "vendorKey" VARCHAR(200) NOT NULL,
    "vendorName" VARCHAR(200) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "person_vendor_aliases_pkey" PRIMARY KEY ("userId", "aliasKey"),
    CONSTRAINT "person_vendor_aliases_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
