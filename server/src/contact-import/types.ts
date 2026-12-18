/**
 * MUT-2009 (epic MUT-2005, ADR-671): the shapes of a contact import. Rows are never kept apart from the file: the file is
 * parsed again at preview and at commit. What a finished import keeps (`ImportRowResult`) is the row's number, its
 * outcome, a fixed reason code and the record it made or matched: never a name, a number or an address.
 */
export const IMPORT_KINDS = ['customers', 'suppliers'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export const CUSTOMER_FIELDS = ['name', 'taxId', 'email', 'phone', 'address', 'contactName', 'kind', 'country'] as const;
export const SUPPLIER_FIELDS = ['name', 'registrationNo', 'email', 'phone'] as const;
export type ImportField = (typeof CUSTOMER_FIELDS)[number] | (typeof SUPPLIER_FIELDS)[number];

export function fieldsOf(kind: ImportKind): readonly ImportField[] {
  return kind === 'customers' ? CUSTOMER_FIELDS : SUPPLIER_FIELDS;
}

/** `{ field: columnIndex }`. */
export type ImportMapping = Partial<Record<ImportField, number>>;

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
/** How long a file and its row live: 24 hours after a commit, 7 days after the upload (AC 6). */
export const COMMITTED_TTL_MS = 24 * 60 * 60 * 1000;
export const UPLOADED_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Rows written in one transaction-sized batch (AC 4). */
export const COMMIT_BATCH = 200;

export type PreviewOutcome = 'create' | 'duplicate' | 'duplicate_in_file' | 'invalid';
export type DuplicateWhy = 'tax_id' | 'name';
export type Decision = 'create' | 'skip' | 'merge_empty_fields';

export interface PreviewRow {
  rowIndex: number;
  outcome: PreviewOutcome;
  /** The name as read (the person's own file, in their own preview; never stored). */
  name?: string;
  /** `duplicate`: the existing record and why. `duplicate_in_file`: the earlier row's index in `ofRow`. */
  existingId?: string;
  why?: DuplicateWhy;
  ofRow?: number;
  /** `invalid`: the field and a fixed reason. */
  field?: ImportField;
  reason?: string;
}

export type RowResultKind = 'created' | 'skipped' | 'merged' | 'refused';

export interface ImportRowResult {
  rowIndex: number;
  result: RowResultKind;
  /** A fixed code: DUPLICATE, DUPLICATE_IN_FILE, INVALID_*, PLAN_LIMIT, DECISION_SKIP, … */
  reason?: string;
  recordId?: string;
}

export interface ImportResult {
  rows: ImportRowResult[];
  counts: { created: number; skipped: number; merged: number; refused: number };
}

export type ImportStatus = 'UPLOADED' | 'PREVIEWED' | 'COMMITTING' | 'COMMITTED';

export interface ContactImportRecord {
  id: string;
  organizationId: string;
  createdByUserId: string | null;
  kind: ImportKind;
  format: 'CSV' | 'XLSX';
  storageKey: string | null;
  sizeBytes: number;
  rowCount: number;
  status: ImportStatus;
  mapping: ImportMapping | null;
  result: ImportResult | null;
  committedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
