import { isVisibleProfile, visibilityUserOf } from '../profile-visibility.js';
import type { LedgerStore } from '../repositories/ports.js';
import { NOTIFICATION_WINDOW_DAYS } from './types.js';

export type NotificationStore = Pick<LedgerStore, 'support' | 'memberships' | 'organizations' | 'users' | 'accountantRequests' | 'accountantGrants' | 'notifications' | 'budgets' | 'expenses'>;

export interface NotificationContext {
  store: NotificationStore;
  userId: string;
  userEmail: string;
  now: Date;
  /** ACCOUNTANT_REQUESTS (ADR-626): the request source answers only while it is on. */
  accountantRequests: boolean;
  /** MUT-2525: whether this client can word and open the approval rows (`knowsApprovalNotices`). */
  approvalNotices: boolean;
}

/**
 * MUT-2525 (ADR-767): a phone (X-App-Platform) from before MUT-2526 can't open the approval rows and would light its dot for
 * nothing, so it gets them only once it says so with `X-Mutaba3a-Notices: approvals`. The portal always does.
 */
export function knowsApprovalNotices(header: (name: string) => string | undefined): boolean {
  return !header('x-app-platform') || (header('x-mutaba3a-notices') ?? '').split(',').some((v) => v.trim() === 'approvals');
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
