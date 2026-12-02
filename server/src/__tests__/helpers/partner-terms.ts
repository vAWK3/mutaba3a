import { CURRENT_PARTNER_TERMS } from '../../partners/terms.js';
import type { LedgerStore } from '../../repositories/ports.js';

/**
 * MUT-1065: the operator has made the current partner terms final, so a partner can accept them (a DRAFT version answers
 * 409 TERMS_NOT_FINAL). Idempotent enough for setups: a second FINAL row changes nothing a test reads.
 */
export async function makePartnerTermsFinal(store: Pick<LedgerStore, 'partners'>, at: Date = new Date('2026-10-01T00:00:00Z')): Promise<void> {
  await store.partners.setTermsStatus({ termsVersion: CURRENT_PARTNER_TERMS.version, state: 'FINAL', textSha256: { ...CURRENT_PARTNER_TERMS.sha256 }, createdBy: 'test', at, audit: [] });
}
