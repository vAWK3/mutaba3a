-- MUT-2017 (epic MUT-2005): an issued document can carry an iQR on its PDF. Additive; false on every row before it.
ALTER TABLE "issued_documents" ADD COLUMN "hasIqr" BOOLEAN NOT NULL DEFAULT false;
