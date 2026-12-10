-- MUT-1635: the documents list's date sort (document date, issue time, id), newest first, within a profile. The
-- ascending sort reads the same index backwards. Search runs on the customer snapshot's name and the number; at today's
-- volumes (largest profile < 1,000 documents) a scan inside the profile is enough, and EXPLAIN decides whether a
-- generated lower-cased name column with a trigram index is worth adding (MUT-1638 holds the follow-up).
CREATE INDEX "issued_documents_organizationId_documentDate_issuedAt_id_idx"
  ON "issued_documents" ("organizationId", "documentDate" DESC, "issuedAt" DESC, "id" DESC);
