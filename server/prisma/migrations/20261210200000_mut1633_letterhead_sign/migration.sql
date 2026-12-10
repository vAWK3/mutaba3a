-- MUT-1633 (ADR-495): the letterhead's accent, signature, stamp and sign-by-hand line. Additive only: existing rows
-- keep their values (accent null = the style's default, no signature, no stamp, no line).

-- AlterTable
ALTER TABLE "issuer_details" ADD COLUMN "accent" VARCHAR(16),
ADD COLUMN "signLine" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "signerName" TEXT;

-- AlterTable
ALTER TABLE "issuing_setup" ADD COLUMN "signatureId" UUID,
ADD COLUMN "stampId" UUID;

-- CreateTable
CREATE TABLE "issuer_sign_images" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "contentType" VARCHAR(10) NOT NULL,
    "bytes" BYTEA NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issuer_sign_images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "issuer_sign_images_organizationId_idx" ON "issuer_sign_images"("organizationId");
