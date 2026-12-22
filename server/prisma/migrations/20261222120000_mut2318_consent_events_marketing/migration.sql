-- MUT-2318 (epic MUT-2316, ADR-724): marketing email is one versioned consent (marketing_email) with a history.
-- Additive: one table, one nullable column, and a backfill. Old code ignores all three.
-- consent_events: append-only history of marketing_email (one row per change; deleted with the person).
-- account_setup_tokens.consent: a SIGNUP link's sign-up screen answers { termsVersion, marketingEmail }.
-- Backfill: every existing account gets a marketing_email answer under source existing_account: NO when it had already
-- turned off Product news (mailPrefs.productNews = OFF) or offers (offerMail = OFF), YES otherwise. An existing
-- marketing_email answer is never touched (ON CONFLICT DO NOTHING), so running it twice changes nothing, and a history
-- row is written only for an answer this insert created.
-- Rollback: DELETE FROM "consent_answers" WHERE "consentId" = 'marketing_email'; DROP TABLE "consent_events"; ALTER TABLE "account_setup_tokens" DROP COLUMN "consent";

-- AlterTable
ALTER TABLE "account_setup_tokens" ADD COLUMN     "consent" JSONB;

-- CreateTable
CREATE TABLE "consent_events" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "consentId" VARCHAR(48) NOT NULL,
    "version" INTEGER NOT NULL,
    "choice" "ConsentChoice" NOT NULL,
    "source" VARCHAR(16) NOT NULL,
    "surface" VARCHAR(16) NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consent_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "consent_events_userId_consentId_at_idx" ON "consent_events"("userId", "consentId", "at");

-- AddForeignKey
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill (idempotent)
WITH "created" AS (
    INSERT INTO "consent_answers" ("userId", "consentId", "version", "choice", "source", "surface", "answeredAt")
    SELECT u."id", 'marketing_email', 1,
           (CASE WHEN u."offerMail" = 'OFF' OR u."mailPrefs"->>'productNews' = 'OFF' THEN 'NO' ELSE 'YES' END)::"ConsentChoice",
           'existing_account', 'portal', CURRENT_TIMESTAMP
    FROM "users" u
    ON CONFLICT ("userId", "consentId") DO NOTHING
    RETURNING "userId", "consentId", "version", "choice", "source", "surface", "answeredAt"
)
INSERT INTO "consent_events" ("id", "userId", "consentId", "version", "choice", "source", "surface", "at")
SELECT gen_random_uuid(), "userId", "consentId", "version", "choice", "source", "surface", "answeredAt" FROM "created";
