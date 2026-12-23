import type { BudgetRouteDeps } from '../routes/budgets.js';
import type { LedgerStore } from '../repositories/ports.js';
import { profileOwnerOf } from '../personal-profile.js';

/**
 * MUT-1515 (Basel, 2026-12-19): one notice to each owner when an accountant or a bookkeeper prepared a budget. The bell
 * only: no push (the phone has no budgets yet, MUT-2296), no mail, no count on Home. `store` is the unscoped one, since
 * the notice is the owner's row, not the writer's.
 */
export function budgetReadyNotice(store: Pick<LedgerStore, 'memberships' | 'notifications'>): NonNullable<BudgetRouteDeps['budgetReady']> {
  return async ({ organization, budget, preparedByUserId, now }) => {
    const owners = new Set((await store.memberships.listOwnersOf([organization.id])).map((o) => o.userId));
    const creator = profileOwnerOf(organization);
    if (creator) owners.add(creator);
    owners.delete(preparedByUserId);
    for (const userId of owners) await store.notifications.record({ userId, profileId: organization.id, kind: 'budget_ready', eventKey: `budget-ready:${budget.id}`, subjectRef: null, at: now });
  };
}
