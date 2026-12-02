-- MUT-580 (epic MUT-579, ADR-374): the accountant partner program's attribution. A partner's share link (one active per
-- partner), one referral row per referred person (unique: the first referrer wins), and the partner link a SIGNUP link
-- was asked through. Additive: new tables, one nullable column; old code ignores them.
-- Rollback: ALTER TABLE "account_setup_tokens" DROP COLUMN "partnerLinkId"; DROP TABLE "referrals"; DROP TABLE "partner_links"; DROP TYPE "ReferralStatus"; DROP TYPE "ReferralSource";

-- CreateEnum
CREATE TYPE "ReferralSource" AS ENUM ('PARTNER_LINK', 'PROVISIONED', 'PILOT', 'OPERATOR');

-- CreateEnum
CREATE TYPE "ReferralStatus" AS ENUM ('SIGNED_UP', 'PAYING', 'EXPIRED', 'VOID');

-- AlterTable
ALTER TABLE "account_setup_tokens" ADD COLUMN     "partnerLinkId" UUID;

-- CreateTable
CREATE TABLE "partner_links" (
    "id" UUID NOT NULL,
    "partnerUserId" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "rotatedAt" TIMESTAMP(3),

    CONSTRAINT "partner_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referrals" (
    "id" UUID NOT NULL,
    "referredUserId" UUID NOT NULL,
    "partnerUserId" UUID,
    "partnerKey" VARCHAR(64) NOT NULL,
    "partnerLinkId" UUID,
    "source" "ReferralSource" NOT NULL,
    "status" "ReferralStatus" NOT NULL,
    "voidReason" VARCHAR(32),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partner_links_code_key" ON "partner_links"("code");

-- CreateIndex
CREATE INDEX "partner_links_partnerUserId_idx" ON "partner_links"("partnerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_referredUserId_key" ON "referrals"("referredUserId");

-- CreateIndex
CREATE INDEX "referrals_partnerUserId_createdAt_idx" ON "referrals"("partnerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "referrals_partnerKey_idx" ON "referrals"("partnerKey");

-- AddForeignKey
ALTER TABLE "account_setup_tokens" ADD CONSTRAINT "account_setup_tokens_partnerLinkId_fkey" FOREIGN KEY ("partnerLinkId") REFERENCES "partner_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_links" ADD CONSTRAINT "partner_links_partnerUserId_fkey" FOREIGN KEY ("partnerUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_referredUserId_fkey" FOREIGN KEY ("referredUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_partnerUserId_fkey" FOREIGN KEY ("partnerUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_partnerLinkId_fkey" FOREIGN KEY ("partnerLinkId") REFERENCES "partner_links"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- One active link per partner (a rotation retires the old row in the same transaction).
CREATE UNIQUE INDEX "partner_links_one_active" ON "partner_links"("partnerUserId") WHERE "rotatedAt" IS NULL;

-- The daily expiry sweep reads only the rows still waiting for a first payment.
CREATE INDEX "referrals_signed_up_expiresAt_idx" ON "referrals"("expiresAt") WHERE "status" = 'SIGNED_UP';

-- A VOID row names why; no other row does.
ALTER TABLE "referrals" ADD CONSTRAINT "referrals_void_reason_check" CHECK (("status" = 'VOID') = ("voidReason" IS NOT NULL));
