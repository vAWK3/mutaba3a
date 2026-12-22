import { ApiError } from '../errors.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { effectivePolicyOf, type EffectivePolicy } from './policy.js';
import type { CollectionSequenceRecord, CollectionStage } from './records.js';
import { viewOf, type SequenceView } from './sequences.js';

/**
 * MUT-2322 (plan T7): which step a send or a logged contact records. With a stage asked for, it must be the sequence's
 * next one (409 STAGE_NOT_NEXT), and a named sequence must be the open active one (409 SEQUENCE_NOT_ACTIVE). Without
 * one, a send while a step is due records that step (a manual Remind counts, Basel's shape question 5, recommended);
 * otherwise it is a plain send. Null: not a step.
 */
export interface StepOfSend {
  sequence: CollectionSequenceRecord;
  stage: CollectionStage;
  /** True when the step was recorded by a send that did not name it (a manual Remind, or "I called instead"). */
  auto: boolean;
  view: SequenceView;
  policy: EffectivePolicy;
}

export async function stepOfSend(store: LedgerStore, organization: Organization, input: { customerId: string; currency: string; stage?: CollectionStage | null; sequenceId?: string | null; now: Date }): Promise<StepOfSend | null> {
  const policy = await effectivePolicyOf(store, organization.id);
  const open = (await store.collectionSequences.openOf(organization.id, input.customerId)).find((q) => q.currency === input.currency && q.state === 'ACTIVE') ?? null;
  const notActive = () => new ApiError('CONFLICT', 'There is no active collection in this currency', { reason: 'SEQUENCE_NOT_ACTIVE' });
  if (input.sequenceId && open?.id !== input.sequenceId) throw notActive();
  if (!open || !policy) {
    if (input.stage) throw notActive();
    return null;
  }
  const view = await viewOf(store, organization, policy, open, input.now);
  const next = view.nextStep;
  if (input.stage) {
    if (!next || next.stage !== input.stage) throw new ApiError('CONFLICT', 'That step is not the next one', { reason: 'STAGE_NOT_NEXT', next: next?.stage ?? null });
    return { sequence: open, stage: input.stage, auto: false, view, policy };
  }
  return next && next.due ? { sequence: open, stage: next.stage, auto: true, view, policy } : null;
}
