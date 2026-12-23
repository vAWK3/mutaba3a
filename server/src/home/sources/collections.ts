import { caseOpenFor } from '../../collections/case.js';
import { caseViewOf } from '../../collections/case-load.js';
import { dueStepsOf } from '../../collections/due.js';
import { effectivePolicyOf } from '../../collections/policy.js';
import { isDismissed } from '../dismissals.js';
import type { Currency } from '../../money.js';
import type { HomeContext } from '../context.js';
import type { HomeCandidate } from '../types.js';
import { customerNames } from './issuing.js';

/**
 * MUT-2341 (epic MUT-2321, ux-refined §7): ONE card, Reminders to send, with a row per customer and currency whose
 * collection step is due, oldest due first, at most the policy's daily cap. Never an amount. Only while COLLECTIONS is
 * on and for the people who send steps (the route decides `flags.collections`), and not while the person dismissed it
 * for today. Its target is Remind on the oldest row.
 */
export async function collectionStepsDueCard(ctx: HomeContext): Promise<HomeCandidate[]> {
  if (!ctx.flags.collections) return [];
  const { store, organization, now, today } = ctx;
  const open = await ctx.shared.openCollections();
  if (!open.some((q) => q.state === 'ACTIVE')) return [];
  if ((await ctx.shared.dismissals()).some((d) => d.item === 'collection_steps_due' && isDismissed(d.until, today))) return [];
  const policy = await effectivePolicyOf(store, organization.id);
  if (!policy) return [];
  const due = (await dueStepsOf(store, organization, policy, open, now)).slice(0, policy.rules.homeDailyCap);
  const first = due[0];
  if (!first) return [];
  const names = await customerNames(ctx, [...new Set(due.map((d) => d.sequence.customerId))]);
  const items = due.map(({ sequence, step, view }) => ({
    customerId: sequence.customerId,
    name: names.get(sequence.customerId) ?? '',
    currency: sequence.currency as Currency,
    stage: step.stage,
    dueOn: step.dueOn,
    level: view.level,
    stages: view.stages,
    sent: view.sent.map((s) => s.stage),
  }));
  return [
    {
      id: 'collection_steps_due',
      type: 'collection_steps_due',
      urgency: first.step.dueOn < today ? 'overdue' : 'due',
      dueOn: first.step.dueOn,
      count: items.length,
      items,
      target: { route: 'remind', params: { customerId: first.sequence.customerId, currency: first.sequence.currency, stage: first.step.stage } },
    },
  ];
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
