-- MUT-2855: when the business was made to be bought on its own bill page. Additive, nullable; every existing business stays null.
ALTER TABLE "organizations" ADD COLUMN "billedSeparatelyAt" TIMESTAMP(3);
