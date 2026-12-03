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
  readonly illustration: string;
  readonly motif: string;
  readonly strings: {
    readonly title: string;
    readonly taken: readonly string[];
    readonly notTaken: readonly string[];
    readonly accept: string;
    readonly decline: string;
  };
}

export const CONSENT_CATALOG = catalogFile as unknown as { readonly version: string; readonly consents: readonly ConsentEntry[] };

export const USAGE_CONSENT_ID = 'usage_analytics';

export const USAGE_CONSENT: ConsentEntry = (() => {
  const entry = CONSENT_CATALOG.consents.find((consent) => consent.id === USAGE_CONSENT_ID);
  if (!entry) throw new Error('The consent catalog has no usage_analytics entry');
  return entry;
})();
