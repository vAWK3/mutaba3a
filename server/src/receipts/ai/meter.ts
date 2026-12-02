import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { hardCapOf } from '../../usage/caps.js';
import { usageEvent } from '../../usage/event.js';
import { usageStampFor } from '../../usage/plan-of.js';

/**
 * MUT-1013 (epic MUT-1006): counting the AI's work against the payer's month. An AI read (`AI_READ`, an image read or a
 * totals re-check) moves the AI_READS meter under its hard cap with the usage repository's conditional upsert, so two
 * reads racing at cap − 1 count one and the other is refused. The receipt id is the event's entity key: a receipt is
 * counted once, ever (a retried job counts nothing). A text-only category pick (`AI_CATEGORY`) is metered, never capped.
 * Both run as the reader's job (door JOB).
 */

export type AiMeterResult = 'counted' | 'duplicate' | 'cap';

type MeterStore = Pick<LedgerStore, 'billing' | 'memberships' | 'organizations' | 'integrations' | 'planLimits' | 'usage'>;

async function jobStamp(store: MeterStore, organization: Organization, now: Date) {
  return usageStampFor(store, { organization, principal: { kind: 'job' }, actorUserId: null }, now);
}

/** Count one AI read of `receiptId` before the model is called. `cap`: nothing counted, send nothing. */
export async function meterAiRead(store: MeterStore, input: { organization: Organization; receiptId: string; detail: 'FILL' | 'RECHECK' }, now: Date): Promise<AiMeterResult> {
  const stamp = await jobStamp(store, input.organization, now);
  const cap = hardCapOf(stamp.plan, 'AI_READS', stamp.caps, stamp.limits) ?? 0;
  const result = await store.usage.record(usageEvent(stamp, { kind: 'AI_READ', detail: input.detail, entityKey: input.receiptId, organizationId: input.organization.id }, now), cap);
  return result.kind === 'recorded' ? 'counted' : result.kind === 'duplicate' ? 'duplicate' : 'cap';
}

/** Meter one text-only category pick for `receiptId` (never refused). */
export async function meterAiCategory(store: MeterStore, input: { organization: Organization; receiptId: string }, now: Date): Promise<AiMeterResult> {
  const stamp = await jobStamp(store, input.organization, now);
  const result = await store.usage.record(usageEvent(stamp, { kind: 'AI_CATEGORY', detail: null, entityKey: input.receiptId, organizationId: input.organization.id }, now), null);
  return result.kind === 'recorded' ? 'counted' : result.kind === 'duplicate' ? 'duplicate' : 'cap';
}
