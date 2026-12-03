import type { Finding } from '../types.js';

/** What a rule returns: a finding before the engine adds its fingerprint (from the records in `refs`) and checks dismissals. */
export type DraftFinding = Omit<Finding, 'dataFingerprint'>;

/** Oldest first by upload time, then id: "keep the oldest" reads the same in every store. */
export const byAge = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }): number => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
