import type { AnsweredRequestReader } from '../document-requests/office-news.js';
import type { OpenRequestsReader } from '../document-requests/client-side.js';
import type { HoursDesk } from '../payroll/hours/desk.js';
import { isVisibleProfile, visibilityUserOf } from '../profile-visibility.js';
import type { LedgerStore } from '../repositories/ports.js';
import { NOTIFICATION_WINDOW_DAYS } from './types.js';
import { businessName } from '../business-brand/names.js';

export type NotificationStore = Pick<LedgerStore, 'support' | 'memberships' | 'organizations' | 'users' | 'accountantRequests' | 'accountantGrants' | 'notifications' | 'budgets' | 'expenses' | 'expenseReceipts' | 'bills' | 'supplierCredits' | 'payments' | 'customers' | 'businessBrand'>;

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
  /** MUT-2619: whether this client can word and open the `money_received` row. */
  moneyNotices?: boolean;
  /** MUT-2687: whether this client can word and open the `document_request` and `document_sent_back` rows. */
  requestNotices?: boolean;
  /** MUT-2687: the open document requests of a profile, beneath the guard; null while CLIENT_ANSWERS is off. */
  clientRequests?: OpenRequestsReader | null;
  /** MUT-2575: whether this client can word and open the `payroll_hours_filed` row. */
  hoursNotices: boolean;
  /** MUT-2575: whether the person may still open the month a row names (PAYROLL_HOURS); null while it is off, and no row says so. */
  hoursDesk: Pick<HoursDesk, 'opens'> | null;
  /** MUT-2696: whether this client can word and open the `document_request_answered` row. */
  answeredNotices?: boolean;
  /** MUT-2696: whether the person may still open the request a row names; null without Makhzan, and no row says so. */
  answeredRequest?: AnsweredRequestReader | null;
}

export type ClientNotices = Pick<NotificationContext, 'approvalNotices' | 'joinNotices' | 'takenNotices' | 'invoiceNotices' | 'moneyNotices' | 'requestNotices' | 'hoursNotices' | 'answeredNotices'>;

/**
 * MUT-2525 (ADR-767), MUT-2528, MUT-2519, MUT-2523, MUT-2575: a phone (X-App-Platform) from before it can word a bell row would light its dot for nothing,
 * so it gets the row only once it names it in `X-Mutaba3a-Notices` (`approvals`, `joined`, `taken`, `invoices`, `money`, `requests`, `hours`, `answered`). The portal always does
 * (document requests since MUT-2690, which gave it their page).
 */
export function clientNotices(header: (name: string) => string | undefined): ClientNotices {
  const portal = !header('x-app-platform');
  const named = namedNotices(header);
  return { approvalNotices: portal || named.has('approvals'), joinNotices: portal || named.has('joined'), takenNotices: portal || named.has('taken'), invoiceNotices: portal || named.has('invoices'), moneyNotices: portal || named.has('money'), requestNotices: portal || named.has('requests'), hoursNotices: portal || named.has('hours'), answeredNotices: portal || named.has('answered') };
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
  return businessName(ctx.store, organization, (await ctx.store.users.getById(ctx.userId))?.locale ?? 'ar');
}
