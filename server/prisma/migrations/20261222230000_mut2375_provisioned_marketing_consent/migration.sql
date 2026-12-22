-- MUT-2375 (epic MUT-2316, ADR-728): whoever opens an account for someone else may record that person's marketing_email.
-- Additive: nullable columns only. Old code ignores them.
-- consent_events: who recorded the answer for the person (an MTB3A person, or a Malafat subject); null = the person themselves.
-- external_identities: the choice Malafat's screen recorded, held while the seat is pending.
-- Rollback: ALTER TABLE "consent_events" DROP COLUMN "recordedByUserId", DROP COLUMN "recordedByRef"; ALTER TABLE "external_identities" DROP COLUMN "marketingEmailOn", DROP COLUMN "marketingEmailAskedAt", DROP COLUMN "marketingEmailBySubject";

-- AlterTable
ALTER TABLE "consent_events" ADD COLUMN     "recordedByRef" VARCHAR(255),
ADD COLUMN     "recordedByUserId" UUID;

-- AlterTable
ALTER TABLE "external_identities" ADD COLUMN     "marketingEmailAskedAt" TIMESTAMP(3),
ADD COLUMN     "marketingEmailBySubject" VARCHAR(255),
ADD COLUMN     "marketingEmailOn" BOOLEAN;

-- AddForeignKey
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
