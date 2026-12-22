import { todayIn } from '../dates.js';
import { isDismissed } from '../home/dismissals.js';
import { canIssueOn, isBusinessProfile } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { isQuiet, type NextStep } from './engine.js';
import { effectivePolicyOf, type EffectivePolicy } from './policy.js';
import type { CollectionSequenceRecord } from './records.js';
import { viewOf, type SequenceView } from './sequences.js';

/**
 * MUT-2341 (epic MUT-2321): which collection steps are due now, the one computation behind Home's Reminders to send
 * item and the daily push (MUT-2339).
 */
export interface DueStep {
  sequence: CollectionSequenceRecord;
  step: NextStep;
  view: SequenceView;
}

/** Every due step of these sequences (the active ones count), oldest due first; not capped. */
export async function dueStepsOf(store: LedgerStore, organization: Organization, policy: EffectivePolicy, sequences: readonly CollectionSequenceRecord[], now: Date): Promise<DueStep[]> {
  const active = sequences.filter((q) => q.state === 'ACTIVE');
  if (active.length === 0) return [];
  const steps = await store.customerReminders.stepsOf(organization.id, active.map((q) => q.id));
  const views = await Promise.all(active.map((q) => viewOf(store, organization, policy, q, now, steps.get(q.id) ?? [])));
  return views
    .flatMap((view) => (view.nextStep?.due ? [{ sequence: view.sequence, step: view.nextStep, view }] : []))
    .sort((a, b) => a.step.dueOn.localeCompare(b.step.dueOn) || a.sequence.id.localeCompare(b.sequence.id));
}

/** The most open sequences one read takes; more is a page for Collections, not a to-do. */
export const OPEN_COLLECTIONS_READ = 500;

export interface ProfileDue {
  organizationId: string;
  /** As Home shows it: capped at the policy's daily cap. */
  count: number;
  oldestDueOn: string;
}

/**
 * The person's due steps across the business profiles they send steps on, leaving out those they dismissed today.
 * Profiles with the most due first, then the oldest due. Whether Collections is on for them is the caller's to decide.
 */
export async function collectionsDueToday(store: LedgerStore, userId: string, now: Date, options: { skipQuiet?: boolean } = {}): Promise<{ count: number; profiles: ProfileDue[] }> {
  const profiles: ProfileDue[] = [];
  for (const membership of await store.memberships.listByUser(userId)) {
    const organization = await store.organizations.getById(membership.organizationId);
    if (!organization || !isBusinessProfile(organization) || !canIssueOn(organization, userId, membership.role)) continue;
    const today = todayIn(organization.timezone, now);
    const dismissals = await store.homeDismissals.listOf(organization.id, userId);
    if (dismissals.some((d) => d.item === 'collection_steps_due' && isDismissed(d.until, today))) continue;
    const open = await store.collectionSequences.list(organization.id, { states: ['ACTIVE'] }, { limit: OPEN_COLLECTIONS_READ, cursor: null });
    if (open.items.length === 0) continue;
    const policy = await effectivePolicyOf(store, organization.id);
    if (!policy || (options.skipQuiet && isQuiet(policy.rules.quietHours, organization.timezone, now))) continue;
    const due = (await dueStepsOf(store, organization, policy, open.items, now)).slice(0, policy.rules.homeDailyCap);
    if (due.length > 0) profiles.push({ organizationId: organization.id, count: due.length, oldestDueOn: due[0]!.step.dueOn });
  }
  profiles.sort((a, b) => b.count - a.count || a.oldestDueOn.localeCompare(b.oldestDueOn) || a.organizationId.localeCompare(b.organizationId));
  return { count: profiles.reduce((sum, p) => sum + p.count, 0), profiles };
}
