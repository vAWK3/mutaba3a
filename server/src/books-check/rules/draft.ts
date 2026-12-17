import type { Finding } from '../types.js';

/** What a rule returns: a finding before the engine adds its fingerprint (from the records in `refs`) and checks dismissals. */
export type DraftFinding = Omit<Finding, 'dataFingerprint'> & {
  /**
   * MUT-1795 (R17): when set, the fingerprint is these parts alone (no versions), so a dismissal holds while the same
   * records are named, whatever edits they get, and re-opens when one joins. Never stored.
   */
  fingerprintParts?: readonly string[];
};

/** Oldest first by upload time, then id: "keep the oldest" reads the same in every store. */
export const byAge = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }): number => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
