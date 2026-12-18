-- MUT-2257 (epic MUT-2250, ADR-661): the review desk's thread kind and the reviewer role.
-- The enum value is added in a file of its own: Postgres refuses using a value added in the same transaction, and the
-- next file's CHECK names it. Down (manual, see ../20261219000100_mut2257_review_desk/down.sql): the column goes; the
-- enum value stays (Postgres cannot drop one), unused.

-- AlterEnum
ALTER TYPE "SupportThreadKind" ADD VALUE 'review';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "reviewerAt" TIMESTAMP(3);
