import type { ServerEvents } from '../analytics/server-events.js';
import { todayIn, type IsoDate } from '../dates.js';
import { overdueItemsOf, type OverdueItem } from '../reminders/customer-reminder.js';
import type { CustomerReminderLogRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { nextStep, stageReached, type NextStep, type SentStep } from './engine.js';
import { levelOf, type CustomerLevel, type EffectivePolicy } from './policy.js';
import { stagesForLevel, type CollectionEndReason, type CollectionLevel, type CollectionSequencePatch, type CollectionSequenceRecord, type CollectionStage } from './records.js';

/**
 * MUT-2322 (epic MUT-2321): a sequence's reads and its state changes, shared by the routes, the daily sweep and Home.
 * Every change is an optimistic write at the version read, an audit row (currency, stage, reason only) and a server
 * event (no name, phone, amount or date).
 */

export interface SequenceView {
  sequence: CollectionSequenceRecord;
  /** Null while paused, ended or with nothing left to send. */
  nextStep: NextStep | null;
  /** The steps already sent, oldest first. */
  sent: SentStep[];
  overdue: OverdueItem[];
  /** MUT-2338: the customer's level, and the stages it runs (the policy's). */
  level: CollectionLevel;
  levelSource: CustomerLevel['levelSource'];
  stages: CollectionStage[];
}

/** The steps of a sequence from its log rows, each on the profile's day it was sent. */
export function sentStepsOf(rows: readonly CustomerReminderLogRecord[], timezone: string): SentStep[] {
  return rows.flatMap((r) => (r.stage ? [{ stage: r.stage, on: todayIn(timezone, r.remindedAt) }] : []));
}

export function oldestDueOf(items: readonly OverdueItem[]): IsoDate | null {
  return items.length === 0 ? null : items.map((i) => i.receivable.dueDate).reduce((a, b) => (b < a ? b : a));
}

/** The view of one sequence now: its overdue facts, its sent steps and the next one. */
export async function viewOf(store: LedgerStore, organization: Organization, policy: EffectivePolicy, sequence: CollectionSequenceRecord, now: Date, steps?: readonly CustomerReminderLogRecord[]): Promise<SequenceView> {
  const today = todayIn(organization.timezone, now);
  const [overdue, rows, stored] = await Promise.all([
    overdueItemsOf(store, organization, sequence.customerId, sequence.currency, now),
    steps ? Promise.resolve(steps) : store.customerReminders.stepsOf(organization.id, [sequence.id]).then((m) => m.get(sequence.id) ?? []),
    store.customers.collectionLevelOf(organization.id, sequence.customerId),
  ]);
  const { level, levelSource } = levelOf(stored, policy);
  const sent = sentStepsOf(rows, organization.timezone);
  return { sequence, sent, overdue, level, levelSource, stages: stagesForLevel(level, policy.stages).map((s) => s.key), nextStep: nextStep({ sequence, policy, level, overdue: { oldestDueOn: oldestDueOf(overdue) }, sent, today }) };
}

export interface ChangeContext {
  store: LedgerStore;
  events: ServerEvents;
  organization: Organization;
  /** Null for the daily sweep. */
  userId: string | null;
  requestId: string | null;
  at: Date;
}

export async function auditSequence(ctx: ChangeContext, action: string, sequence: CollectionSequenceRecord, metadata: Record<string, string>): Promise<void> {
  await ctx.store.audit.append({ organizationId: ctx.organization.id, actorType: ctx.userId ? 'USER' : 'SYSTEM', actorId: ctx.userId, action, entityType: 'collection_sequence', entityId: sequence.id, metadata: { currency: sequence.currency, ...metadata }, requestId: ctx.requestId });
}

/** One write at the version read; `stale` and `not_found` come back to the caller. */
export function applyPatch(ctx: ChangeContext, sequence: CollectionSequenceRecord, patch: CollectionSequencePatch) {
  return ctx.store.collectionSequences.update(ctx.organization.id, sequence.id, sequence.version, patch, ctx.at);
}

export const ENDED_PATCH = (reason: CollectionEndReason, at: Date): CollectionSequencePatch => ({ state: 'ENDED', endedAt: at, endReason: reason, pausedAt: null, pauseReason: null, promisedOn: null });

/**
 * Ends a sequence for `reason`, with its audit row and `collection_sequence_ended`. Returns the ended record, or null
 * when it moved meanwhile (another write won; the caller reads again or leaves it to the next sweep).
 */
export async function endSequence(ctx: ChangeContext, sequence: CollectionSequenceRecord, reason: CollectionEndReason, sent: readonly SentStep[]): Promise<CollectionSequenceRecord | null> {
  const result = await applyPatch(ctx, sequence, ENDED_PATCH(reason, ctx.at));
  if (result.kind !== 'updated') return null;
  await auditSequence(ctx, 'collections.sequence_ended', result.record, { reason });
  ctx.events.emit('collection_sequence_ended', { reason: reason.toLowerCase(), stage_reached: stageReached(sent) ?? 'none' });
  return result.record;
}

/** MUT-2322 (T6): a customer was archived: each open sequence ends CUSTOMER_ARCHIVED (a lost race is left to the daily run). */
export async function endArchivedCollections(ctx: ChangeContext, customerId: string): Promise<void> {
  const open = await ctx.store.collectionSequences.openOf(ctx.organization.id, customerId);
  if (open.length === 0) return;
  const steps = await ctx.store.customerReminders.stepsOf(ctx.organization.id, open.map((q) => q.id));
  for (const sequence of open) await endSequence(ctx, sequence, 'CUSTOMER_ARCHIVED', sentStepsOf(steps.get(sequence.id) ?? [], ctx.organization.timezone));
}
