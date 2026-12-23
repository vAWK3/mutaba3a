import { isVisibleProfile, visibilityUserOf } from '../profile-visibility.js';
import type { LedgerStore } from '../repositories/ports.js';
import { NOTIFICATION_WINDOW_DAYS } from './types.js';

export type NotificationStore = Pick<LedgerStore, 'support' | 'memberships' | 'organizations' | 'users' | 'accountantRequests' | 'accountantGrants' | 'notifications' | 'budgets'>;

export interface NotificationContext {
  store: NotificationStore;
  userId: string;
  userEmail: string;
  now: Date;
  /** ACCOUNTANT_REQUESTS (ADR-626): the request source answers only while it is on. */
  accountantRequests: boolean;
}

export const windowStart = (now: Date): Date => new Date(now.getTime() - NOTIFICATION_WINDOW_DAYS * 86_400_000);

/** A profile the person may see items for: a member's, or one an accountant has an ACTIVE grant on. MUT-2122: never their own hidden Personal. */
export async function profileNameFor(ctx: NotificationContext, profileId: string): Promise<string | null> {
  const [membership, grant] = await Promise.all([ctx.store.memberships.find(ctx.userId, profileId), ctx.store.accountantGrants.findActive(ctx.userId, profileId)]);
  if (!membership && !grant) return null;
  const organization = await ctx.store.organizations.getById(profileId);
  if (!organization || !isVisibleProfile(await visibilityUserOf(ctx.store, ctx.userId), organization)) return null;
  return organization.name;
}
