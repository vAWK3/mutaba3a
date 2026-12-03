-- MUT-306 (ADR-099 amendment "invites"): firm invitations. An owner invites a person by email with a role; the row is
-- the pending state (no membership until accepted). Additive only: one enum and one table. Old code never reads them
-- (rolling deploy safe).
-- Rollback: DROP TABLE "firm_invitations"; DROP TYPE "FirmInvitationStatus";

-- CreateEnum
CREATE TYPE "FirmInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED');

-- CreateTable
CREATE TABLE "firm_invitations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "MembershipRole" NOT NULL,
    "locale" VARCHAR(5) NOT NULL,
    "invitedByUserId" UUID,
    "tokenDigest" VARCHAR(64) NOT NULL,
    "status" "FirmInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" UUID,

    CONSTRAINT "firm_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "firm_invitations_tokenDigest_key" ON "firm_invitations"("tokenDigest");
CREATE INDEX "firm_invitations_organizationId_status_idx" ON "firm_invitations"("organizationId", "status");
CREATE INDEX "firm_invitations_email_status_idx" ON "firm_invitations"("email", "status");
-- One PENDING invitation per firm and address (the store also checks under the firm's row lock).
CREATE UNIQUE INDEX "firm_invitations_one_pending" ON "firm_invitations"("organizationId", lower("email")) WHERE "status" = 'PENDING';

-- AddForeignKey
ALTER TABLE "firm_invitations" ADD CONSTRAINT "firm_invitations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "firm_invitations" ADD CONSTRAINT "firm_invitations_invitedByUserId_fkey" FOREIGN KEY ("invitedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "firm_invitations" ADD CONSTRAINT "firm_invitations_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
