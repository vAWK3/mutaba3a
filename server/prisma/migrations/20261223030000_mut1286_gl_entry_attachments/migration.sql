-- MUT-1286 (epic MUT-1277, ADR-564): files linked to a hand-written journal entry. Additive: one table and its trigger.
CREATE TABLE "gl_entry_attachments" (
    "entryId" UUID NOT NULL,
    "attachmentId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,

    CONSTRAINT "gl_entry_attachments_pkey" PRIMARY KEY ("entryId","attachmentId")
);

CREATE INDEX "gl_entry_attachments_organizationId_idx" ON "gl_entry_attachments"("organizationId");

ALTER TABLE "gl_entry_attachments" ADD CONSTRAINT "gl_entry_attachments_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "gl_entries"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

ALTER TABLE "gl_entry_attachments" ADD CONSTRAINT "gl_entry_attachments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TRIGGER gl_entry_attachments_immutable BEFORE UPDATE OR DELETE ON "gl_entry_attachments" FOR EACH ROW EXECUTE FUNCTION gl_refuse_change();
