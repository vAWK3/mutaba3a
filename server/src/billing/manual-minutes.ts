/**
 * MUT-1103 (epic MUT-1101, ADR-388, plan T12): the pilot recap's "time saved" inputs, read once from
 * manual-minutes.json and checked at load, so a malformed file stops the server booting (the boot test imports this).
 * Pure apart from the JSON import.
 */
import { z } from 'zod';
import file from './manual-minutes.json' with { type: 'json' };

/** The eleven things the recap counts, in the order the ticket lists them (rows 1..11). */
export const RECAP_ROW_KEYS = [
  'receipts',
  'ai_reads',
  'allocation_api',
  'supplier_allocation',
  'documents',
  'entries',
  'quick_capture',
  'payment_matches',
  'conversions',
  'statements_read',
  'links_sent',
] as const;
export type RecapRowKey = (typeof RECAP_ROW_KEYS)[number];

export interface ManualMinutesRow {
  /** What the person saves each time, in seconds: the number the recap multiplies. */
  savedSeconds: number;
  /** For the record and the "basis" line: the manual way's and the app's own seconds. Not used in the sum. */
  manualSeconds: number;
  inAppSeconds: number;
  basis: string;
}
export type ManualMinutes = Readonly<Record<RecapRowKey, Readonly<ManualMinutesRow>>>;

const SECONDS = z.number().int().min(0).max(24 * 60 * 60);
const RowSchema = z
  .object({ savedSeconds: SECONDS, manualSeconds: SECONDS, inAppSeconds: SECONDS, basis: z.string().min(1) })
  .strict()
  // No invented precision: nobody saves more than the manual way took.
  .refine((r) => r.savedSeconds <= r.manualSeconds, { message: 'savedSeconds is more than manualSeconds' });

/** A row per key, no unknown key, no missing one. */
const FileSchema = z.object({ source: z.string().optional(), rows: z.object(Object.fromEntries(RECAP_ROW_KEYS.map((key) => [key, RowSchema])) as Record<RecapRowKey, typeof RowSchema>).strict() }).strict();

/** Throws (ZodError) on anything malformed; tests pass their own table. */
export function parseManualMinutes(raw: unknown): ManualMinutes {
  return FileSchema.parse(raw).rows;
}

/** The shipped file, checked once at import. */
export const MANUAL_MINUTES: ManualMinutes = parseManualMinutes(file);
