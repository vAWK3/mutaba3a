-- MUT-2568 (epic MUT-2445, ADR-770): a delivery note marked "not for invoice", kept beside the note (an issued document
-- never changes). Additive: one table, its index and its foreign key to the profile. The note is a retained legal record
-- without foreign keys (MUT-644), so documentId is a plain id.
--
-- To revert, ship a new migration: DROP TABLE "delivery_note_marks";

-- CreateTable
CREATE TABLE "delivery_note_marks" (
    "documentId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "markedByUserId" UUID,
    "markedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "delivery_note_marks_pkey" PRIMARY KEY ("documentId")
);

-- CreateIndex
CREATE INDEX "delivery_note_marks_organizationId_idx" ON "delivery_note_marks"("organizationId");

-- AddForeignKey
ALTER TABLE "delivery_note_marks" ADD CONSTRAINT "delivery_note_marks_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
