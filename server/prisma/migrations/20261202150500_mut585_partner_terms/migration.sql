-- MUT-585 (epic MUT-579): a partner's acceptance of the partner terms. Additive: one new table, unique (userId, termsVersion). Old code ignores it.
-- Rollback: DROP TABLE "partner_terms_acceptances";

-- CreateTable
CREATE TABLE "partner_terms_acceptances" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "termsVersion" VARCHAR(10) NOT NULL,
    "locale" VARCHAR(5) NOT NULL,
    "textSha256" CHAR(64) NOT NULL,
    "clientRelease" VARCHAR(64),
    "acceptedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_terms_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_terms_acceptances_userId_termsVersion_key" ON "partner_terms_acceptances"("userId", "termsVersion");

-- AddForeignKey
ALTER TABLE "partner_terms_acceptances" ADD CONSTRAINT "partner_terms_acceptances_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

