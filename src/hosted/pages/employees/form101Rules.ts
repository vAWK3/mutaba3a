import type { Schemas } from '../../api/client';
import { apiErrorReason, ApiError } from '../../api/client';

/**
 * MUT-1905 (story MUT-1887, ux.md §4 E5-E6): the employer's side of Form 101 as pure rules: what state a year is in
 * for one employee (chips only for problems), which tax year an invitation defaults to, how a signed file's refusal
 * reads, and the review drawer's URL key. The server holds the truth; this only names it.
 */
type Version = Schemas['Form101VersionSummary'];

export const FORM_101_FEATURE = 'form_101';
export const FORM_101_IN_APP_FEATURE = 'form_101_sign_in_app';

export type Form101State = 'ok' | 'waiting' | 'rejected' | 'missing' | 'defective';

/**
 * The year's state for one employee. Accepted: fine. Sent and waiting: no chip (the row is in the waiting group).
 * Rejected, Missing (no form and no invitation at all) and Defective (the year has begun and no form is accepted) are
 * the problems. A year that has not begun is fine while it waits.
 */
export function form101StateOf(versions: readonly Version[], taxYear: number, hasInvitation: boolean, today: Date): Form101State {
  const ofYear = versions.filter((v) => v.taxYear === taxYear).sort((a, b) => b.versionNo - a.versionNo);
  if (ofYear.some((v) => v.status === 'ACCEPTED')) return 'ok';
  const latest = ofYear[0];
  if (latest?.status === 'EMPLOYEE_SIGNED') return 'waiting';
  if (latest?.status === 'REJECTED') return 'rejected';
  const begun = today.getFullYear() >= taxYear;
  if (!latest && !hasInvitation) return begun ? 'missing' : 'ok';
  return begun ? 'defective' : 'ok';
}

/** December: next year's form; otherwise this year's (ux.md E5). */
export function defaultTaxYear(today: Date): number {
  return today.getMonth() === 11 ? today.getFullYear() + 1 : today.getFullYear();
}

/** The review drawer's key: `<employeeId>:<versionId>`, both UUIDs (no `:` in either). */
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const REVIEW_KEY = new RegExp(`^(${UUID}):(${UUID})$`, 'i');
export const reviewKeyOf = (employeeId: string, versionId: string) => `${employeeId}:${versionId}`;
export function parseReviewKey(value: unknown): { employeeId: string; versionId: string } | null {
  const m = typeof value === 'string' ? REVIEW_KEY.exec(value) : null;
  return m ? { employeeId: m[1]!, versionId: m[2]! } : null;
}

/** An invitation's link: the token travels in the fragment only (ADR-396). */
export const form101LinkUrl = (origin: string, token: string): string => `${origin}/101#${token}`;

/** What a refused signed file says (ux.md E6 U step 5), by the server's reason. */
export type SignRefusal = 'wrongFile' | 'noSignature' | 'expired' | 'altered' | 'notPdf' | 'tooLarge' | 'pending' | 'offline' | 'failed';
const REFUSALS: Readonly<Record<string, SignRefusal>> = {
  F101_WRONG_FILE: 'wrongFile',
  F101_NO_SIGNATURE: 'noSignature',
  F101_UNTRUSTED_CERT: 'noSignature',
  F101_CERT_EXPIRED: 'expired',
  F101_MODIFIED: 'altered',
  F101_SIGNING_PENDING: 'pending',
};
export function signRefusalOf(error: unknown): SignRefusal {
  if (!(error instanceof ApiError)) return 'failed';
  if (error.code === 'NETWORK') return 'offline';
  return REFUSALS[apiErrorReason(error) ?? ''] ?? 'failed';
}

export const SIGNED_FILE_MAX_BYTES = 15 * 1024 * 1024;
/** A signed file is a PDF of at most 15 MB; anything else is refused on the page before it is sent. */
export function signedFileProblem(file: Pick<File, 'type' | 'name' | 'size'>): 'notPdf' | 'tooLarge' | null {
  const pdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!pdf) return 'notPdf';
  return file.size > SIGNED_FILE_MAX_BYTES ? 'tooLarge' : null;
}

/** Waiting forms, oldest first (the server sorts, this keeps it so after a merge of pages). */
export function oldestFirst<T extends { lockedAt: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.lockedAt.localeCompare(b.lockedAt));
}
