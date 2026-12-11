-- MUT-1358 (epic MUT-1369, ADR-504): a statement row may go to another of the person's profiles.
-- Additive: a nullable column, and `choice` may be empty (only the profile was chosen). No backfill.
ALTER TABLE "bank_statement_choices" ADD COLUMN "targetProfileId" UUID;
ALTER TABLE "bank_statement_choices" ALTER COLUMN "choice" DROP NOT NULL;
