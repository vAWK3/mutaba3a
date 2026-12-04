import catalogFile from '../../../server/src/consent/catalog.json';
import type { ConsentRuleEntry } from '../../../server/src/consent/rules';

/**
 * MUT-1115 (epic MUT-1110, ADR-386): the portal reads the one consent catalog the server owns, and asks again by the
 * server's own pure `shouldAsk` (the same file, no copy; the phone's Dart twin is held to its case table). The
 * eslint import ban on `server/src` allows exactly these two files.
 */
export { shouldAsk } from '../../../server/src/consent/rules';

export interface ConsentEntry extends ConsentRuleEntry {
  readonly id: string;
  readonly scope: 'person' | 'device';
  readonly surfaces: readonly string[];
  readonly illustration?: string;
  readonly motif?: string;
  /** Either the ✓/✕ data lists, or plain `points` (MUT-1253, an agreement), or both (server `catalog.ts`). */
  readonly strings: {
    readonly title: string;
    readonly taken?: readonly string[];
    readonly notTaken?: readonly string[];
    readonly points?: readonly string[];
    readonly accept: string;
    readonly decline: string;
  };
}

export const CONSENT_CATALOG = catalogFile as unknown as { readonly version: string; readonly consents: readonly ConsentEntry[] };

export const USAGE_CONSENT_ID = 'usage_analytics';

function entryOf(id: string): ConsentEntry {
  const entry = CONSENT_CATALOG.consents.find((consent) => consent.id === id);
  if (!entry) throw new Error(`The consent catalog has no ${id} entry`);
  return entry;
}

export const USAGE_CONSENT: ConsentEntry = entryOf(USAGE_CONSENT_ID);

/** MUT-1253: the agreement turning AI receipt reading on needs (the server refuses without a yes to its current version). */
export const RECEIPT_AI_AGREEMENT_ID = 'receipt_ai';
export const RECEIPT_AI_AGREEMENT: ConsentEntry = entryOf(RECEIPT_AI_AGREEMENT_ID);

/** A yes to `entry` under its current version, in /v1/me `consents` (the server's `acceptedCurrent`). */
export function acceptedNow(entry: ConsentEntry, consents: ReadonlyArray<{ id: string; answer: { version: number; choice: string } | null }> | undefined): boolean {
  const answer = consents?.find((consent) => consent.id === entry.id)?.answer;
  return answer?.choice === 'yes' && answer.version === entry.version;
}
