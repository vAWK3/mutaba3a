-- MUT-2856: the money right an owner gives one person of a Malafat firm, who gave it and when. Additive, nullable; every existing member stays null.
CREATE TYPE "MoneyRight" AS ENUM ('SEE', 'RECORD', 'MANAGE');

ALTER TABLE "memberships" ADD COLUMN "moneyRight" "MoneyRight",
ADD COLUMN "moneyRightByUserId" UUID,
ADD COLUMN "moneyRightAt" TIMESTAMP(3);
