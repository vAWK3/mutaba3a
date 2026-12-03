-- MUT-1098 (ADR-382, epic MUT-1097): invites to own a Business profile. A table of its own, never a pending Membership
-- or an accountant grant. Additive: two new enums, one table and its indexes only.
--
-- To revert, ship a new migration: DROP TABLE "owner_invites"; DROP TYPE "OwnerInviteStatus"; DROP TYPE "OwnerInviteKind";

-- CreateEnum
CREATE TYPE "OwnerInviteKind" AS ENUM ('CO_OWNER', 'HANDOVER');

-- CreateEnum
CREATE TYPE "OwnerInviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED');

-- CreateTable
CREATE TABLE "owner_invites" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" "OwnerInviteKind" NOT NULL DEFAULT 'CO_OWNER',
    "inviteEmail" TEXT NOT NULL,
    "locale" VARCHAR(5) NOT NULL,
    "invitedByUserId" UUID,
    "targetUserId" UUID,
    "status" "OwnerInviteStatus" NOT NULL DEFAULT 'PENDING',
    "tokenDigest" VARCHAR(64),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedUserId" UUID,
    "endedAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "owner_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "owner_invites_tokenDigest_key" ON "owner_invites"("tokenDigest");

-- CreateIndex
CREATE INDEX "owner_invites_organizationId_status_idx" ON "owner_invites"("organizationId", "status");

-- AddForeignKey
ALTER TABLE "owner_invites" ADD CONSTRAINT "owner_invites_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invites" ADD CONSTRAINT "owner_invites_invitedByUserId_fkey" FOREIGN KEY ("invitedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invites" ADD CONSTRAINT "owner_invites_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_invites" ADD CONSTRAINT "owner_invites_acceptedUserId_fkey" FOREIGN KEY ("acceptedUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One live CO_OWNER invite per profile and address (409 ALREADY_INVITED under a race). An expired PENDING one is
-- closed in the invite's transaction first, so it never blocks a re-invite.
CREATE UNIQUE INDEX "owner_invites_one_pending_per_address" ON "owner_invites"("organizationId", lower("inviteEmail")) WHERE "status" = 'PENDING' AND "kind" = 'CO_OWNER';

-- MUT-834: at most one pending handover per profile.
CREATE UNIQUE INDEX "owner_invites_one_pending_handover" ON "owner_invites"("organizationId") WHERE "status" = 'PENDING' AND "kind" = 'HANDOVER';
