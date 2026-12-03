import { checkFile, type FileRuleReason } from '../attachments/rules.js';

/**
 * MUT-992 (ADR-393 d3): what an employee document may be, and where it lives. PDF, JPEG, PNG or HEIC (a phone's camera)
 * up to 15 MB. The object key holds ids only, under the profile's prefix, so the profile purge (profileStoragePrefix)
 * takes it with everything else. Pure.
 */
export const PAYROLL_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic'] as const;
export type PayrollMimeType = (typeof PAYROLL_MIME_TYPES)[number];
export const PAYROLL_MAX_FILE_BYTES = 15 * 1024 * 1024;

/** ADR-393 d3: a payroll download link lives 60 seconds (the house default is longer). */
export const PAYROLL_DOWNLOAD_TTL_SECONDS = 60;

export function checkPayrollFile(input: { mimeType: string; sizeBytes: number; filename: string }): { ok: true } | { ok: false; reason: FileRuleReason } {
  if (!(PAYROLL_MIME_TYPES as readonly string[]).includes(input.mimeType)) return { ok: false, reason: 'MIME_TYPE_UNSUPPORTED' };
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > PAYROLL_MAX_FILE_BYTES) return { ok: false, reason: 'FILE_TOO_LARGE' };
  // The filename's own rules are the attachments' (no path, no control characters, at most 200).
  return checkFile({ mimeType: 'application/pdf', sizeBytes: 1, filename: input.filename });
}

export function payrollStorageKey(organizationId: string, fileId: string): string {
  return `org/${organizationId}/payroll/${fileId}`;
}
