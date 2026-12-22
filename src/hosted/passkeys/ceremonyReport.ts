import { api, type Schemas } from '../api/client';
import { isRefusal } from './barmajiyatPasskey';

/**
 * BAR-77 (ADR-721): a passkey sign-in that did not finish is reported to the API, which sends the analytics event
 * (`passkey_sign_in_cancelled|failed`, `passkey_fallback_used`) with a coarse browser family. Enums only: no account, no
 * address, no token, no message. Fire and forget: a failed report never reaches the person.
 */
export type CeremonyReport = Schemas['PasskeyCeremonyReport'];
type FailedReason = Extract<CeremonyReport, { outcome: 'failed' }>['reason'];

/** The portal's failure codes (`BarmajiyatOutcome.code`) as the contract's four reasons. */
export function failureReason(code: string): FailedReason {
  if (isRefusal(code) && code !== 'Timeout') return 'refused';
  if (code === 'Timeout' || code === 'TimeoutError') return 'timeout';
  if (code === 'NETWORK') return 'network';
  return 'other';
}

export function reportCeremony(report: CeremonyReport): void {
  void api.passkeyCeremony(report).catch(() => undefined);
}
