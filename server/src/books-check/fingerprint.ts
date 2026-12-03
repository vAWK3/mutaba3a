import { createHash } from 'node:crypto';

/**
 * MUT-1060 (plan D5): a finding's `dataFingerprint` is the sha256 of the involved records' `id:version`, sorted, so the
 * same records at the same versions give the same fingerprint in any order. Any edit moves a version and so the
 * fingerprint: a dismissal holds only while nothing it was about has changed.
 */
export function dataFingerprint(records: ReadonlyArray<{ id: string; version: number }>): string {
  const parts = [...new Set(records.map((r) => `${r.id}:${r.version}`))].sort();
  return createHash('sha256').update(parts.join('\n')).digest('hex');
}
