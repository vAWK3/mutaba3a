-- MUT-2634: a pack bought again in a month it was charged in is a second charge row (part 2). Every other line still has one
-- row a month: the engine refuses a second (ALREADY_CHARGED). Rollback: delete rows with part > 1, then restore the key.
ALTER TABLE "suite_charges" ADD COLUMN "part" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "suite_charges" DROP CONSTRAINT "suite_charges_pkey";
ALTER TABLE "suite_charges" ADD CONSTRAINT "suite_charges_pkey" PRIMARY KEY ("orgId", "line", "month", "part");
