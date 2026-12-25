import type { HoursDesk } from '../payroll/hours/desk.js';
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
  /** MUT-2528: whether this client can word and open the `member_joined` row. */
  joinNotices: boolean;
  /** MUT-2519: whether this client can word and open the `period_taken` row. */
  takenNotices: boolean;
  /** MUT-2523: whether this client can word the `invoices_arrived` row. */
  invoiceNotices: boolean;
  /** MUT-2575: whether this client can word and open the `payroll_hours_filed` row. */
  hoursNotices: boolean;
  /** MUT-2575: whether the person may still open the month a row names (PAYROLL_HOURS); null while it is off, and no row says so. */
  hoursDesk: Pick<HoursDesk, 'opens'> | null;
}

export type ClientNotices = Pick<NotificationContext, 'approvalNotices' | 'joinNotices' | 'takenNotices' | 'invoiceNotices' | 'hoursNotices'>;

/**
 * MUT-2525 (ADR-767), MUT-2528, MUT-2519, MUT-2523, MUT-2575: a phone (X-App-Platform) from before it can word a bell row would light its dot for nothing,
 * so it gets the row only once it names it in `X-Mutaba3a-Notices` (`approvals`, `joined`, `taken`, `invoices`, `hours`). The portal always does.
 */
export function clientNotices(header: (name: string) => string | undefined): ClientNotices {
  const portal = !header('x-app-platform');
  const named = namedNotices(header);
  return { approvalNotices: portal || named.has('approvals'), joinNotices: portal || named.has('joined'), takenNotices: portal || named.has('taken'), invoiceNotices: portal || named.has('invoices'), hoursNotices: portal || named.has('hours') };
}

/** What the client names in `X-Mutaba3a-Notices`. MUT-2514: `channels` on `POST /v1/push-devices` = it has the Android channels. */
export const namedNotices = (header: (name: string) => string | undefined): ReadonlySet<string> => new Set((header('x-mutaba3a-notices') ?? '').split(',').map((v) => v.trim()));

export const windowStart = (now: Date): Date => new Date(now.getTime() - NOTIFICATION_WINDOW_DAYS * 86_400_000);

/** A profile the person may see items for: a member's, or one an accountant has an ACTIVE grant on. MUT-2122: never their own hidden Personal. */
export async function profileNameFor(ctx: NotificationContext, profileId: string): Promise<string | null> {
  const [membership, grant] = await Promise.all([ctx.store.memberships.find(ctx.userId, profileId), ctx.store.accountantGrants.findActive(ctx.userId, profileId)]);
  if (!membership && !grant) return null;
  const organization = await ctx.store.organizations.getById(profileId);
  if (!organization || !isVisibleProfile(await visibilityUserOf(ctx.store, ctx.userId), organization)) return null;
  return organization.name;
}
