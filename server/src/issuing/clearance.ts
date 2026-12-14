import { hasPack, packFor } from '../jurisdictions/index.js';
import type { ClearanceSource, IssuedDocumentClearanceRecord } from '../repositories/ports.js';

/**
 * MUT-924 (TD-351, ADR-552): a granted clearance of an issued document, as a row. The kind is the jurisdiction pack's own
 * (`clearance.kind`, Israel: IL_ALLOCATION), so a second country's clearance is a new kind, not a new column. Only a
 * granted clearance is recorded: a held or refused one rolls the whole issue back, leaving no document to name.
 */
export interface ClearanceToWrite {
  jurisdiction: string;
  kind: string;
  reference: string;
  source: ClearanceSource;
}

/** The clearance an issue writes with its document: none when it carries no number or its country's pack has no clearance. */
export function clearanceOf(doc: { jurisdiction: string; allocationNumber: string | null; allocationSource: ClearanceSource | null }): ClearanceToWrite | null {
  if (!doc.allocationNumber || !hasPack(doc.jurisdiction)) return null;
  const kind = packFor(doc.jurisdiction).clearance?.kind;
  return kind ? { jurisdiction: doc.jurisdiction, kind, reference: doc.allocationNumber, source: doc.allocationSource ?? 'API' } : null;
}

export const byClearanceOrder = (a: IssuedDocumentClearanceRecord, b: IssuedDocumentClearanceRecord): number => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1);

/**
 * The same statement the migration ran, for post-roll: an Israeli document with an allocation number and no IL_ALLOCATION
 * row gets one. Idempotent (a second run inserts nothing); a test holds it equal to the migration's.
 */
export const DERIVE_IL_CLEARANCES_SQL = `INSERT INTO "issued_document_clearances" ("id", "organizationId", "documentId", "jurisdiction", "kind", "reference", "source", "createdAt")
SELECT gen_random_uuid(), d."organizationId", d."id", d."jurisdiction", 'IL_ALLOCATION', d."allocationNumber", COALESCE(d."allocationSource", 'DERIVED'), d."issuedAt"
FROM "issued_documents" d
WHERE d."allocationNumber" IS NOT NULL AND d."jurisdiction" = 'IL'
ON CONFLICT ("documentId", "kind") DO NOTHING`;
