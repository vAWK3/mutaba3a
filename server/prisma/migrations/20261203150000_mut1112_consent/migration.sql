-- MUT-1112 (epic MUT-1110, ADR-386): the consent engine's server half. Additive: one enum and two new tables. Old code ignores them.
-- consent_answers: a person's latest answer per person-scope consent (deleted with the person).
-- consent_counts: anonymous prompt-answer counts per consent, version, surface and choice (no person, no time).
-- Rollback: DROP TABLE "consent_counts"; DROP TABLE "consent_answers"; DROP TYPE "ConsentChoice";

-- CreateEnum
CREATE TYPE "ConsentChoice" AS ENUM ('YES', 'NO');

-- CreateTable
CREATE TABLE "consent_answers" (
    "userId" UUID NOT NULL,
    "consentId" VARCHAR(48) NOT NULL,
    "version" INTEGER NOT NULL,
    "choice" "ConsentChoice" NOT NULL,
    "source" VARCHAR(16) NOT NULL,
    "surface" VARCHAR(16) NOT NULL,
    "answeredAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consent_answers_pkey" PRIMARY KEY ("userId","consentId")
);

-- CreateTable
CREATE TABLE "consent_counts" (
    "consentId" VARCHAR(48) NOT NULL,
    "version" INTEGER NOT NULL,
    "surface" VARCHAR(16) NOT NULL,
    "choice" "ConsentChoice" NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "consent_counts_pkey" PRIMARY KEY ("consentId","version","surface","choice")
);

-- AddForeignKey
ALTER TABLE "consent_answers" ADD CONSTRAINT "consent_answers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
