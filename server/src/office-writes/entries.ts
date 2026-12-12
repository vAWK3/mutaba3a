/**
 * MUT-1725 (ADR-512 d5): the writer of record for what an office wrote in a client's books. One row per client entry
 * the office recorded or amended, keyed by (entity type, entity id): which office, which of its people first and last.
 * Written by the accountant store guard after each office write (auth/store-guard.ts `OFFICE_ENTRY_WRITES`), so no
 * route has to remember it; read by the serializers that show the client "Added by ‹office›" (`officeWritersOf`).
 * The client never sees which staff member wrote it (ADR-512 B12): only the office's name leaves the server.
 */
export type OfficeEntryType = 'expense' | 'payment' | 'receivable' | 'customer' | 'receipt';
export const OFFICE_ENTRY_TYPES: readonly OfficeEntryType[] = ['expense', 'payment', 'receivable', 'customer', 'receipt'];

export interface OfficeEntryRecord {
  organizationId: string;
  entityType: OfficeEntryType;
  entityId: string;
  /** The office (its Business profile); null for a grant not yet keyed by an office (an office of one before MUT-1547's backfill). */
  officeOrganizationId: string | null;
  createdByUserId: string | null;
  updatedByUserId: string | null;
  /** Null when the office only amended an entry the owner recorded. */
  recordedAt: Date | null;
  amendedAt: Date | null;
}

export interface OfficeEntryWrite {
  organizationId: string;
  entityType: OfficeEntryType;
  entityId: string;
  officeOrganizationId: string | null;
  userId: string;
  action: 'recorded' | 'amended';
  at: Date;
}

export interface OfficeEntryRepository {
  /** Upserts the entry: `recorded` sets the creator, `amended` the last editor; the office is the latest to write. */
  note(input: OfficeEntryWrite): Promise<void>;
  /** The entries among `entityIds` an office wrote on the profile. One indexed read. */
  listFor(organizationId: string, entityType: OfficeEntryType, entityIds: readonly string[]): Promise<OfficeEntryRecord[]>;
}

/** What a client's read shows for an entry an office wrote: the office's name, never the person (B12). */
export interface OfficeWriter {
  kind: 'office';
  name: string | null;
}
