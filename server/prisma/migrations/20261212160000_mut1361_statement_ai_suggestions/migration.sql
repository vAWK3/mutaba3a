-- MUT-1361 (ADR-535): the statement AI step's answer, kept with the read (additive, nullable).
ALTER TABLE "bank_statement_reads" ADD COLUMN "aiSuggestions" JSONB;
