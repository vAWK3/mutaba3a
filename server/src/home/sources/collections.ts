import { caseOpenFor } from '../../collections/case.js';
import { caseViewOf } from '../../collections/case-load.js';
import { effectivePolicyOf } from '../../collections/policy.js';
import { viewOf } from '../../collections/sequences.js';
import type { HomeContext } from '../context.js';
import type { HomeCandidate } from '../types.js';
import { customerNames } from './issuing.js';

/**
 * MUT-2322 (epic MUT-2321, plan T15): one card per customer and currency whose collection step is due today or
 * earlier, oldest due first, at most the policy's daily cap. Its action is Remind with the stage; never an amount. Only
 * while COLLECTIONS is on and for the people who send steps (the route decides `flags.collections`).
 */
export async function collectionStepCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!ctx.flags.collections) return [];
  const { store, organization, now, today } = ctx;
  const active = (await ctx.shared.openCollections()).filter((q) => q.state === 'ACTIVE');
  if (active.length === 0) return [];
  const policy = await effectivePolicyOf(store, organization.id);
  if (!policy) return [];
  const steps = await store.customerReminders.stepsOf(organization.id, active.map((q) => q.id));
  const views = await Promise.all(active.map((q) => viewOf(store, organization, policy, q, now, steps.get(q.id) ?? [])));
  const due = views
    .flatMap((v) => (v.nextStep?.due ? [{ sequence: v.sequence, step: v.nextStep }] : []))
    .sort((a, b) => a.step.dueOn.localeCompare(b.step.dueOn) || a.sequence.id.localeCompare(b.sequence.id))
    .slice(0, policy.rules.homeDailyCap);
  if (due.length === 0) return [];
  const names = await customerNames(ctx, [...new Set(due.map((d) => d.sequence.customerId))]);
  return due.map(({ sequence, step }) => {
    const name = names.get(sequence.customerId);
    return {
      id: `collection_step_due:${sequence.customerId}:${sequence.currency}`,
      type: 'collection_step_due' as const,
      urgency: step.dueOn < today ? ('overdue' as const) : ('due' as const),
      dueOn: step.dueOn,
      subject: { kind: 'customer' as const, id: sequence.customerId, ...(name ? { name } : {}) },
      target: { route: 'remind' as const, params: { customerId: sequence.customerId, currency: sequence.currency, stage: step.stage } },
    };
  });
}

/**
 * MUT-2323: one card per customer and currency whose collection file is ready (and not taken further since its
 * sequence started, not dismissed), for owners and co-owners (they act on it). Its action opens the customer's page at
 * the file. Never an amount.
 */
export async function collectionCaseCards(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!ctx.flags.collections || !ctx.owner) return [];
  const { store, organization, now } = ctx;
  const open = await ctx.shared.openCollections();
  if (open.length === 0) return [];
  const policy = await effectivePolicyOf(store, organization.id);
  if (!policy?.rules.case) return [];
  const views = await Promise.all(open.map(async (q) => ({ sequence: q, view: await caseViewOf(store, organization, policy, { customerId: q.customerId, currency: q.currency, now }) })));
  const ready = views.filter((v) => caseOpenFor(v.view, v.sequence));
  if (ready.length === 0) return [];
  const names = await customerNames(ctx, [...new Set(ready.map((r) => r.sequence.customerId))]);
  return ready.map(({ sequence }) => {
    const name = names.get(sequence.customerId);
    return {
      id: `collection_case_ready:${sequence.customerId}:${sequence.currency}`,
      type: 'collection_case_ready' as const,
      urgency: 'open' as const,
      subject: { kind: 'customer' as const, id: sequence.customerId, ...(name ? { name } : {}) },
      target: { route: 'customer' as const, params: { customerId: sequence.customerId, currency: sequence.currency, section: 'case' } },
    };
  });
}
