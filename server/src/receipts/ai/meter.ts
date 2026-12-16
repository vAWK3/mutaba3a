import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { hardCapOf, weekCapOf } from '../../usage/caps.js';
import { usageEvent } from '../../usage/event.js';
import { usageStampFor } from '../../usage/plan-of.js';
import type { AiLimitWindow } from './gate.js';

/**
 * MUT-1013 (epic MUT-1006): counting the AI's work against the payer's month. An AI read (`AI_READ`, an image read or a
 * totals re-check) moves the AI_READS meter under its hard cap with the usage repository's conditional upsert, so two
 * reads racing at cap − 1 count one and the other is refused. MUT-1647: the month's and the calendar week's caps are
 * checked in that one transaction (`usage.record`'s `weekCap`), so a Starter read at 2 of 3 can't pass twice. The receipt id is the event's entity key: a receipt is
 * counted once, ever (a retried job counts nothing). A text-only category pick (`AI_CATEGORY`) is metered, never capped.
 * Both run as the reader's job (door JOB).
 */

export type AiMeterResult = 'counted' | 'duplicate' | 'cap';
/** MUT-1647: `meterAiReadIn`'s result, with the window that refused. */
export type AiMeterOutcome = { result: 'counted' | 'duplicate' } | { result: 'cap'; window: AiLimitWindow };

type MeterStore = Pick<LedgerStore, 'billing' | 'memberships' | 'organizations' | 'integrations' | 'planLimits' | 'usage'>;

async function jobStamp(store: MeterStore, organization: Organization, now: Date) {
  return usageStampFor(store, { organization, principal: { kind: 'job' }, actorUserId: null }, now);
}

/** Count one AI read of `receiptId` before the model is called. `cap`: nothing counted, send nothing. */
export async function meterAiRead(store: MeterStore, input: { organization: Organization; receiptId: string; detail: 'FILL' | 'RECHECK' }, now: Date): Promise<AiMeterResult> {
  return (await meterAiReadIn(store, input, now)).result;
}

/** `meterAiRead`, and at a cap the window that refused (the reader's `ai_read_limit_reached`). */
export async function meterAiReadIn(store: MeterStore, input: { organization: Organization; receiptId: string; detail: 'FILL' | 'RECHECK' }, now: Date): Promise<AiMeterOutcome> {
  const stamp = await jobStamp(store, input.organization, now);
  const cap = hardCapOf(stamp.plan, 'AI_READS', stamp.caps, stamp.limits) ?? 0;
  const result = await store.usage.record(usageEvent(stamp, { kind: 'AI_READ', detail: input.detail, entityKey: input.receiptId, organizationId: input.organization.id }, now), cap, weekCapOf(stamp.plan, 'AI_READS', stamp.limits));
  return result.kind === 'recorded' ? { result: 'counted' } : result.kind === 'duplicate' ? { result: 'duplicate' } : { result: 'cap', window: result.window };
}

/** Meter one text-only category pick for `receiptId` (never refused). */
export async function meterAiCategory(store: MeterStore, input: { organization: Organization; receiptId: string }, now: Date): Promise<AiMeterResult> {
  const stamp = await jobStamp(store, input.organization, now);
  const result = await store.usage.record(usageEvent(stamp, { kind: 'AI_CATEGORY', detail: null, entityKey: input.receiptId, organizationId: input.organization.id }, now), null);
  return result.kind === 'recorded' ? 'counted' : result.kind === 'duplicate' ? 'duplicate' : 'cap';
}
