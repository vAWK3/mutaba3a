import type { Entitlement } from '../billing/entitlement.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-2420 (ADR-785): the last day an existing business works without confirmed billing details (BILLING_DETAILS_DUE).
 * After it the business is read-only until its owner confirms them; one on a pilot grant keeps the grant's own end when
 * that is later. Unset = no deadline.
 */
type DeadlineStore = Pick<LedgerStore, 'billingDetails'>;
const DAY_MS = 86_400_000;

/** The instant the business turns read-only while its details are unconfirmed; null without a deadline. */
export function detailsDeadlineOf(due: Date | null, entitlement: Pick<Entitlement, 'source' | 'until'> | undefined): Date | null {
  if (!due) return null;
  const end = new Date(due.getTime() + DAY_MS);
  const pilotEnd = entitlement && (entitlement.source === 'OPERATOR' || entitlement.source === 'PILOT_GRACE') ? entitlement.until : null;
  return pilotEnd && pilotEnd > end ? pilotEnd : end;
}

/**
 * The entitlements as the door and /v1/me read them: past its deadline, a business that owes its details is read-only.
 * Laid over the plan, never into it: the owner's plan and its limits stay what they pay for. Reads nothing before the date.
 */
export async function withDetailsDeadline(store: DeadlineStore, entitlements: ReadonlyMap<string, Entitlement>, now: Date): Promise<ReadonlyMap<string, Entitlement>> {
  const { due } = store.billingDetails;
  const late = due ? [...entitlements].filter(([, e]) => (e.state === 'ACTIVE' || e.state === 'GRACE') && now >= detailsDeadlineOf(due, e)!).map(([id]) => id) : [];
  if (late.length === 0) return entitlements;
  const owing = new Set(await store.billingDetails.owing(late));
  return new Map([...entitlements].map(([id, e]) => [id, owing.has(id) ? { ...e, state: 'READ_ONLY' as const, until: null, detailsDue: true } : e]));
}
