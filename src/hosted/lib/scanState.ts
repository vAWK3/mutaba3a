/**
 * MUT-56: a stored file's malware scan, as the API reports it (`scanStatus` on an Attachment or an ExpenseReceipt). Absent
 * only where nothing is scanned (the signed-out portal), which treats the file as downloadable. Anything the portal doesn't
 * know is not downloadable: the server enforces the same rule.
 */
export type ScanState = 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED';

export function canDownload(scanStatus: string | undefined): boolean {
  return scanStatus === undefined || scanStatus === 'CLEAN';
}

/** The note a file shows instead of Download: key under `scan.` in the surface's i18n block, or null when it is downloadable. */
export function scanNote(scanStatus: string | undefined): 'pending' | 'infected' | 'failed' | null {
  if (canDownload(scanStatus)) return null;
  if (scanStatus === 'PENDING') return 'pending';
  return scanStatus === 'INFECTED' ? 'infected' : 'failed';
}
