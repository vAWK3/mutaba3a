/**
 * MUT-1013 / MUT-1008 (epic MUT-1006): the version of the consent a person gives when they turn AI receipt reading on.
 * Bump it when the privacy policy's AI sub-processor wording changes: everyone who agreed under an older version reads
 * as off until they agree again, and the review's offer shows again (MUT-1013 AC12). At most 16 characters (the column).
 */
/** MUT-1319 (ADR-464): `2026-12-06`, Anthropic's own API in whatever region it uses, replacing Google Cloud's AI in the EU. */
export const RECEIPT_AI_CONSENT_VERSION = '2026-12-06';

/**
 * MUT-1253 (ADR-386, ADR-371): the consent-engine agreement turning AI reading on needs: "AI can make mistakes, check
 * each receipt; MTB3A answers for its service and servers, not for what the AI reads". A yes under its current
 * catalog version, kept with the account; the opt-in refuses without it (409 AI_AGREEMENT_REQUIRED).
 */
export const RECEIPT_AI_AGREEMENT_ID = 'receipt_ai';

/** The person's stored AI-reading choice (users' `receiptAi*` columns). Server-only: never on the wire as is. */
export interface ReceiptAiState {
  consentAt: Date | null;
  consentVersion: string | null;
  /** The consent version under which the person answered the offer "Not now"; null = never. */
  offerDismissedVersion: string | null;
  /** When the one-time 30-day backfill ran; null = never. */
  backfilledAt: Date | null;
}

export const RECEIPT_AI_OFF: ReceiptAiState = { consentAt: null, consentVersion: null, offerDismissedVersion: null, backfilledAt: null };

/** On: a consent recorded under the current version. An older version reads as off (AC12). */
export function receiptAiOn(state: Pick<ReceiptAiState, 'consentAt' | 'consentVersion'> | null, current: string = RECEIPT_AI_CONSENT_VERSION): boolean {
  return state !== null && state.consentAt !== null && state.consentVersion === current;
}

/**
 * The offer was answered "Not now" under the current version. MUT-1647: no longer read (the offer is approach (b) of
 * the `receiptAi` ask, whose own state counts its Not now); the column stays, unread.
 */
export function receiptAiOfferDismissed(state: Pick<ReceiptAiState, 'offerDismissedVersion'> | null, current: string = RECEIPT_AI_CONSENT_VERSION): boolean {
  return state !== null && state.offerDismissedVersion === current;
}
