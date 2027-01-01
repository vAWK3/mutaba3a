import type { ServerEvents } from '../analytics/server-events.js';
import { todayIn } from '../dates.js';
import { overdueItemsOf } from '../reminders/customer-reminder.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { isBusinessProfile } from '../personal-profile.js';
import { effectivePolicyOf, levelOf } from './policy.js';
import { caseOpenFor } from './case.js';
import { caseViewOf } from './case-load.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import type { CollectionSequenceRecord } from './records.js';
import { applyPatch, auditSequence, endSequence, oldestDueOf, sentStepsOf, type ChangeContext } from './sequences.js';
import { silentFor } from '../reviewers.js';

/**
 * MUT-2322 (plan T14): the daily collections run (07:00 Asia/Jerusalem, Cloud Scheduler with the job token), on the
 * unguarded store. It records what the facts already say: a sequence with nothing overdue ends PAID, one whose customer
 * was archived ends CUSTOMER_ARCHIVED, a promise that lapsed resumes counting from the promised day; and, only where a
 * profile turned auto start on, a late customer with no sequence (or whose last one ended PAID) gets one. Every write is
 * at the version read, so a second run the same day does nothing more. No push, no mail (the To-do is the surface).
 */
export interface CollectionsSweepSummary {
  ended: number;
  resumed: number;
  started: number;
  /** MUT-2323: collection files noted ready for the first time. */
  casesReady: number;
  /** MUT-2323: removed evidence files deleted after their 30 days. */
  evidencePurged: number;
  failed: number;
}

/** MUT-2323: removed evidence is kept this long (the person may ask for it back), then deleted with its file. */
export const EVIDENCE_KEEP_DAYS = 30;

const PAGE = 200;

export async function runCollectionsSweep(deps: { store: LedgerStore; events: ServerEvents; now: Date; storage?: Pick<AttachmentStorage, 'remove'> | null; onError?: (err: unknown) => void }): Promise<CollectionsSweepSummary> {
  const { store, events, now } = deps;
  const summary: CollectionsSweepSummary = { ended: 0, resumed: 0, started: 0, casesReady: 0, evidencePurged: 0, failed: 0 };
  const orgs = new Map<string, Organization | null>();
  const orgOf = async (id: string) => {
    if (!orgs.has(id)) orgs.set(id, await store.organizations.getById(id));
    return orgs.get(id)!;
  };
  const ctxOf = (organization: Organization): ChangeContext => ({ store, events, organization, userId: null, requestId: null, at: now });

  let cursor = null;
  do {
    const page = await store.collectionSequences.listOpen({ limit: PAGE, cursor });
    for (const sequence of page.items) {
      try {
        const organization = await orgOf(sequence.organizationId);
        if (!organization) continue;
        // MUT-2860: nothing about the store reviewers' business is counted.
        await silentFor(organization.id, async () => {
          const outcome = await sweepOne(store, events, ctxOf(organization), sequence);
          if (outcome) summary[outcome] += 1;
          else if (await noteReady(store, events, ctxOf(organization), sequence)) summary.casesReady += 1;
        });
      } catch (err) {
        summary.failed += 1;
        deps.onError?.(err);
      }
    }
    cursor = page.nextCursor;
  } while (cursor);

  for (const organizationId of await store.collectionPolicies.autoStartProfiles()) {
    try {
      const organization = await orgOf(organizationId);
      if (!organization || !isBusinessProfile(organization)) continue;
      summary.started += await silentFor(organization.id, () => autoStart(store, events, ctxOf(organization)));
    } catch (err) {
      summary.failed += 1;
      deps.onError?.(err);
    }
  }
  // MUT-2323: removed evidence past its days goes, with its file (the rows first: a lost object is only storage).
  if (deps.storage) {
    try {
      for (const key of await store.caseEvidence.purgeOld(new Date(now.getTime() - EVIDENCE_KEEP_DAYS * 86_400_000))) {
        await deps.storage.remove(key);
        summary.evidencePurged += 1;
      }
    } catch (err) {
      summary.failed += 1;
      deps.onError?.(err);
    }
  }
  return summary;
}

/** MUT-2323: a still-open sequence whose file just became ready is noted once (`readyNotedAt`, `collection_case_ready`). */
async function noteReady(store: LedgerStore, events: ServerEvents, ctx: ChangeContext, sequence: CollectionSequenceRecord): Promise<boolean> {
  const policy = await effectivePolicyOf(store, ctx.organization.id);
  if (!policy?.rules.case) return false;
  const decision = await store.collectionCases.get(ctx.organization.id, sequence.customerId, sequence.currency);
  if (decision?.readyNotedAt) return false;
  const view = await caseViewOf(store, ctx.organization, policy, { customerId: sequence.customerId, currency: sequence.currency, now: ctx.at });
  if (!caseOpenFor(view, sequence)) return false;
  await store.collectionCases.set({ organizationId: ctx.organization.id, customerId: sequence.customerId, currency: sequence.currency, patch: { readyNotedAt: ctx.at }, at: ctx.at });
  events.emit('collection_case_ready', {});
  return true;
}

async function sweepOne(store: LedgerStore, events: ServerEvents, ctx: ChangeContext, sequence: CollectionSequenceRecord): Promise<'ended' | 'resumed' | null> {
  const { organization, at } = ctx;
  const customer = await store.customers.getById(organization.id, sequence.customerId);
  const sent = async () => sentStepsOf((await store.customerReminders.stepsOf(organization.id, [sequence.id])).get(sequence.id) ?? [], organization.timezone);
  if (!customer || customer.status !== 'ACTIVE') return (await endSequence(ctx, sequence, 'CUSTOMER_ARCHIVED', await sent())) ? 'ended' : null;
  const overdue = await overdueItemsOf(store, organization, sequence.customerId, sequence.currency, at);
  if (overdue.length === 0) return (await endSequence(ctx, sequence, 'PAID', await sent())) ? 'ended' : null;
  const today = todayIn(organization.timezone, at);
  if (sequence.state === 'PAUSED' && sequence.pauseReason === 'PROMISED' && sequence.promisedOn !== null && sequence.promisedOn < today) {
    // The owner's own instruction: count again from the promised day.
    const result = await applyPatch(ctx, sequence, { state: 'ACTIVE', anchorOn: sequence.promisedOn, pausedAt: null, pauseReason: null, promisedOn: null });
    if (result.kind !== 'updated') return null;
    await auditSequence(ctx, 'collections.sequence_resumed', result.record, { by: 'promise_lapsed' });
    events.emit('collection_sequence_resumed', { by: 'promise_lapsed' });
    return 'resumed';
  }
  return null;
}

/** One profile's auto start: every late customer and currency with no open sequence and none the owner stopped or took to a case. */
async function autoStart(store: LedgerStore, events: ServerEvents, ctx: ChangeContext): Promise<number> {
  const { organization, at } = ctx;
  const policy = await effectivePolicyOf(store, organization.id);
  if (!policy?.autoStart) return 0;
  const today = todayIn(organization.timezone, at);
  const late = await store.receivables.list(organization.id, { status: 'OPEN', dueBefore: today }, { limit: 500, cursor: null });
  const pairs = [...new Set(late.items.filter((r) => !r.deletedAt).map((r) => `${r.customerId}|${r.currency}`))];
  let started = 0;
  for (const pair of pairs) {
    const [customerId, currency] = pair.split('|') as [string, string];
    const latest = await store.collectionSequences.latestOf(organization.id, customerId, currency);
    if (latest && (latest.state !== 'ENDED' || latest.endReason !== 'PAID')) continue;
    const overdue = await overdueItemsOf(store, organization, customerId, currency, at);
    const oldest = oldestDueOf(overdue);
    if (oldest === null) continue;
    const result = await store.collectionSequences.start({ organizationId: organization.id, customerId, currency, anchorOn: oldest, userId: null, at });
    if (result.kind !== 'created') continue;
    await auditSequence(ctx, 'collections.sequence_started', result.record, { trigger: 'auto' });
    const { level } = levelOf(await store.customers.collectionLevelOf(organization.id, customerId), policy);
    events.emit('collection_sequence_started', { trigger: 'auto', level: level.toLowerCase() });
    started += 1;
  }
  return started;
}
