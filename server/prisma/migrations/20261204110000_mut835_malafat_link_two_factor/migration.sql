-- MUT-835 (TD-324, ADR-421): link Malafat to an account with two-step sign-in on, after its second step. Additive.

-- AlterEnum
ALTER TYPE "TwoFactorPurpose" ADD VALUE 'link';

-- AlterTable
ALTER TABLE "malafat_sign_ins" ADD COLUMN     "linkSecondStep" VARCHAR(16);
