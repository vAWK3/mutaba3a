import { firmRoleOf } from '../../auth/firm-roles.js';
import { officeNameFor } from '../../budgets/office-name.js';
import { answeredRequestIdOf } from '../../document-requests/office-news.js';
import { receiptBellTarget } from '../../receipts/bell-target.js';
import { mayApprove } from '../../expenses/approval.js';
import { approvedCountOf, idOfRef, RETURNED_PREFIX } from '../../expenses/approval-notices.js';
import { APPROVAL_QUEUE_LIMIT } from '../../home/sources/firm.js';
import type { BellReceipt, ExpenseRecord, NotificationEventRecord } from '../../repositories/ports.js';
import { windowStart, profileNameFor, type NotificationContext } from '../context.js';
import { expenseMoney, mayReadRecord, receiptMoney, viewerOf } from '../money.js';
import { NOTIFICATION_LIMIT, type NotificationItem, type NotificationMoney, type NotificationTarget } from '../types.js';

const targetOf = (kind: Exclude<NonNullable<NotificationItem['reminderKind']>, 'approvals_waiting' | 'expense_decided' | 'money_received' | 'document_request' | 'document_sent_back'>, profileId: string | null, periodKey: string | null, eventKey: string): NotificationTarget => {
  const profile = profileId ? { profileId } : {};
  const period = periodKey ? { periodKey } : {};
  switch (kind) {
    // MUT-2523: invoice copies wait to be checked where receipts do.
    case 'receipts_ready':
    case 'invoices_arrived':
      return { type: 'receipts', ...profile };
    case 'accountant_accepted':
      return { type: 'accountant', ...profile };
    case 'receipts_asked':
    case 'period_ready':
    case 'period_taken':
      return { type: 'period', ...profile, ...period };
    // MUT-2012: the profile's business papers (the subject is the paper's kind).
    case 'business_paper_expiring':
      return { type: 'business_papers', ...profile };
    // MUT-1515: the Budget page (the subject is who prepared it).
    case 'budget_ready':
      return { type: 'budget', ...profile };
    // MUT-2575: that month of the client's Payroll. A type of its own, so a phone that doesn't know it leaves the row out.
    case 'payroll_hours_filed':
      return { type: 'payroll', ...profile, ...(periodKey ? { month: periodKey } : {}) };
    // MUT-2696: the request on the client's page. Not `document_request`, which is the client's own side.
    case 'document_request_answered': {
      const requestId = answeredRequestIdOf(eventKey);
      return { type: 'client_document_request', ...profile, ...(requestId ? { requestId } : {}) };
    }
    // MUT-2528: the business's people.
    case 'member_joined':
      return { type: 'people', ...profile };
    case 'quote_accepted':
    case 'quote_changes_asked': {
      const documentId = quoteIdOf(eventKey);
      // MUT-2572: `quote`, not `document`: installed apps would show a `document` row of a kind they don't know as "Receipts read".
      return { type: kind === 'quote_accepted' ? 'document' : 'quote', ...profile, ...(documentId ? { documentId } : {}) };
    }
  }
};

/** The quote an event came from: `quote-accepted:<quoteId>:<userId>` (MUT-2010), `quote-changes:<quoteId>:<requestId>:<userId>` (MUT-2572). */
export const quoteIdOf = (eventKey: string): string | null => {
  const [prefix, quoteId] = eventKey.split(':');
  return (prefix === 'quote-accepted' || prefix === 'quote-changes') && quoteId ? quoteId : null;
};

/** The grant an accountant_accepted event came from: its key is `grant-accepted:<grantId>` (`:<userId>` when sent to each owner). */
export const acceptedGrantIdOf = (eventKey: string): string | null => {
  const [prefix, grantId] = eventKey.split(':');
  return prefix === 'grant-accepted' && grantId ? grantId : null;
};

/**
 * MUT-2084 (copy MUT-2061, notifRowAccepted): the accountant's name for an accepted invite, looked up when the list is
 * built from the profile's live grants and those the accountant left within the window. Null when the grant has gone
 * (the owner removed the accountant): the row is left out, as nothing is left to say about it.
 */
async function acceptedAccountantName(ctx: NotificationContext, profileId: string, eventKey: string): Promise<string | null> {
  const grantId = acceptedGrantIdOf(eventKey);
  if (!grantId) return null;
  const [live, left] = await Promise.all([ctx.store.accountantGrants.listByOrganization(profileId), ctx.store.accountantGrants.listLeft(profileId, windowStart(ctx.now))]);
  const grant = [...live, ...left].find((g) => g.id === grantId);
  if (!grant?.accountantUserId) return null;
  return (await ctx.store.users.getById(grant.accountantUserId))?.displayName ?? null;
}

/**
 * MUT-1515: who prepared the budget a budget_ready event is about (its key is `budget-ready:<budgetId>`), while it still
 * waits. Null once it is approved or deleted: the row is left out, as nothing is left to do about it.
 */
async function waitingBudget(ctx: NotificationContext, profileId: string, eventKey: string): Promise<{ preparedBy: string | null } | null> {
  const [prefix, budgetId] = eventKey.split(':');
  const budget = prefix === 'budget-ready' && budgetId ? await ctx.store.budgets.getById(profileId, budgetId) : null;
  if (!budget || budget.status !== 'DRAFT' || !budget.preparedByUserId) return null;
  // Its bookkeeper by name; the accountant by the office's.
  const member = await ctx.store.memberships.find(budget.preparedByUserId, profileId);
  return { preparedBy: member ? ((await ctx.store.users.getById(budget.preparedByUserId))?.displayName ?? null) : await officeNameFor(ctx.store, profileId, budget.preparedByUserId) };
}

/**
 * MUT-2575: the client's name, only while the person may still open that month: not after their access ended, nor once they
 * joined the business. An office's staff hold no access of their own, so the rule is asked here and not `profileNameFor`.
 */
async function hoursClientName(ctx: NotificationContext, r: NotificationEventRecord): Promise<string | null> {
  if (!r.profileId || !r.subjectRef || !(await ctx.hoursDesk?.opens(ctx.userId, r.profileId, r.subjectRef))) return null;
  return (await ctx.store.organizations.getById(r.profileId))?.name ?? null;
}

/** MUT-2696: as the hours: the client's name while the person may still open the request, asked by the request's own rule. */
async function answeredClientName(ctx: NotificationContext, r: NotificationEventRecord): Promise<string | null> {
  const requestId = answeredRequestIdOf(r.eventKey);
  return (r.profileId && requestId && (await ctx.answeredRequest?.(ctx.userId, r.profileId, requestId, ctx.now))) || null;
}

type ApprovalRow = Pick<NotificationItem, 'count' | 'decision' | 'target' | 'money'>;

/** MUT-2525: what still waits for this person's approval here: a queue row with nothing behind it is left out. */
async function waitingFor(ctx: NotificationContext, profileId: string): Promise<ExpenseRecord[]> {
  const [organization, membership] = await Promise.all([ctx.store.organizations.getById(profileId), ctx.store.memberships.find(ctx.userId, profileId)]);
  if (!organization || !membership || !mayApprove(firmRoleOf(organization, membership.role))) return [];
  const { items } = await ctx.store.expenses.list(profileId, { approval: 'PENDING' }, { limit: APPROVAL_QUEUE_LIMIT, cursor: null });
  return items.filter((e) => e.createdByUserId !== ctx.userId);
}

/** MUT-2525: an approval row's count, decision, money and target; null = leave it out (nothing waits, or its expense is gone). */
async function approvalRow(ctx: NotificationContext, r: NotificationEventRecord, profileId: string, withMoney: boolean): Promise<ApprovalRow | null> {
  if (r.kind === 'approvals_waiting') {
    const waiting = await waitingFor(ctx, profileId);
    if (waiting.length === 0) return null;
    const count = Number(r.subjectRef) || 1;
    // MUT-2619: one expense names its amount; the person may approve it, so they read it.
    const money = withMoney && count === 1 && waiting.length === 1 ? expenseMoney(waiting[0]!, 'AWAITING_APPROVAL') : undefined;
    return { count, ...(money ? { money } : {}), target: { type: 'expense_queue', profileId } };
  }
  const returned = r.eventKey.startsWith(RETURNED_PREFIX);
  const expenseId = r.subjectRef ? idOfRef(r.subjectRef) : null;
  const expense = expenseId ? await ctx.store.expenses.getById(profileId, expenseId) : null;
  if (expenseId && !expense) return null;
  const money = withMoney && expense && mayReadRecord(await viewerOf(ctx, profileId), 'expenses', expense.createdByUserId, ctx.userId) ? expenseMoney(expense, returned ? 'RETURNED' : 'APPROVED') : undefined;
  return { count: returned ? 1 : approvedCountOf(r.subjectRef), decision: returned ? 'REJECTED' : 'APPROVED', ...(money ? { money } : {}), target: { type: 'expense', profileId, ...(expenseId ? { expenseId } : {}) } };
}

const RECEIPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The person's stored events this client can word. */
async function ownRows(ctx: NotificationContext): Promise<NotificationEventRecord[]> {
  const all = await ctx.store.notifications.recentOf(ctx.userId, windowStart(ctx.now), NOTIFICATION_LIMIT);
  return all.filter((r) => (ctx.approvalNotices || (r.kind !== 'approvals_waiting' && r.kind !== 'expense_decided')) && (ctx.joinNotices || r.kind !== 'member_joined') && (ctx.takenNotices || r.kind !== 'period_taken') && (ctx.invoiceNotices || r.kind !== 'invoices_arrived') && (ctx.hoursNotices || r.kind !== 'payroll_hours_filed') && (ctx.answeredNotices || r.kind !== 'document_request_answered'));
}

const receiptsOf = async (ctx: NotificationContext, rows: readonly NotificationEventRecord[]): Promise<Map<string, BellReceipt>> =>
  new Map((await ctx.store.expenseReceipts.forBell(rows.filter((r) => r.kind === 'receipts_ready').map((r) => r.eventKey))).map((r) => [r.id, r]));

/**
 * MUT-2619: the rows each row stands for. Receipts of one upload batch are one row (the newest that still has its
 * receipt); every other row stands for itself. `rows` come newest first.
 */
function foldBatches(rows: readonly NotificationEventRecord[], receipts: ReadonlyMap<string, BellReceipt>): NotificationEventRecord[][] {
  const groups: NotificationEventRecord[][] = [];
  const batches = new Map<string, NotificationEventRecord[]>();
  for (const row of rows) {
    const receipt = row.kind === 'receipts_ready' ? receipts.get(row.eventKey) : undefined;
    const key = receipt?.uploadBatchId && !receipt.deleted ? `${receipt.organizationId}:${receipt.uploadBatchId}` : null;
    const group = key ? batches.get(key) : undefined;
    if (group) group.push(row);
    else {
      const made = [row];
      groups.push(made);
      if (key) batches.set(key, made);
    }
  }
  return groups;
}

/**
 * The reminders the server pushes (ADR-531: receipts_ready, receipts_asked, period_ready, accountant_accepted), from the
 * bell events `EventPush.send` stores. An event whose profile the person can no longer see is left out. `subject` is the
 * period key, or for accountant_accepted the accountant's name (MUT-2084).
 */
export async function reminderItems(ctx: NotificationContext, options: { money: boolean } = { money: true }): Promise<NotificationItem[]> {
  const rows = await ownRows(ctx);
  // MUT-2606: a "Receipts read" row is resolved from its event key, the receipt's id, when it is read: rows stored
  // with no profile work too, and a receipt that moved opens where it is now.
  const receipts = await receiptsOf(ctx, rows);
  const names = new Map<string, Promise<string | null>>();
  const nameOf = (id: string) => (names.has(id) ? names.get(id)! : (names.set(id, profileNameFor(ctx, id)), names.get(id)!));
  const items = await Promise.all(
    foldBatches(rows, receipts).map(async (group): Promise<NotificationItem | null> => {
      const row = group[0]!;
      const receipt = row.kind === 'receipts_ready' ? receipts.get(row.eventKey) : undefined;
      const found = receipt ? receiptBellTarget(receipt) : null;
      // A receipt id with no receipt behind it is one that is gone.
      const gone = row.kind === 'receipts_ready' && !receipt && RECEIPT_ID.test(row.eventKey);
      const r = found ? { ...row, profileId: found.profileId } : row;
      const profileName = r.kind === 'payroll_hours_filed' ? await hoursClientName(ctx, r) : r.kind === 'document_request_answered' ? await answeredClientName(ctx, r) : r.profileId ? await nameOf(r.profileId) : null;
      if (r.profileId && profileName === null) return null;
      const base = { id: `reminder:${r.id}`, kind: 'reminder' as const, reminderKind: r.kind, profileId: r.profileId, profileName, at: r.createdAt.toISOString(), read: group.every((g) => g.readAt !== null) };
      if (r.kind === 'approvals_waiting' || r.kind === 'expense_decided') {
        const approval = r.profileId ? await approvalRow(ctx, r, r.profileId, options.money) : null;
        return approval ? { ...base, subject: null, ...approval } : null;
      }
      // MUT-2523: the row's subject is how many arrived.
      if (r.kind === 'invoices_arrived') return { ...base, subject: null, count: Number(r.subjectRef) || 1, target: targetOf(r.kind, r.profileId, null, r.eventKey) };
      // MUT-2696: the row's subject is how it was answered.
      if (r.kind === 'document_request_answered') return { ...base, subject: null, answer: r.subjectRef === 'DECLINED' ? 'DECLINED' : 'ARRIVED', target: targetOf(r.kind, r.profileId, null, r.eventKey) };
      let subject = r.subjectRef;
      if (r.kind === 'accountant_accepted') {
        subject = r.profileId ? await acceptedAccountantName(ctx, r.profileId, r.eventKey) : null;
        if (subject === null) return null;
      }
      if (r.kind === 'budget_ready') {
        const waiting = r.profileId ? await waitingBudget(ctx, r.profileId, r.eventKey) : null;
        if (waiting === null) return null;
        subject = waiting.preparedBy;
      }
      const target = targetOf(r.kind, r.profileId, r.subjectRef, r.eventKey);
      // MUT-2619: several read together name how many, never one of their amounts.
      if (group.length > 1) {
        const toCheck = group.some((g) => receipts.get(g.eventKey)!.filingStatus === 'TO_REVIEW');
        const money: NotificationMoney | undefined = toCheck ? { headline: 'TO_CHECK', amountMinor: null, currency: null, party: null } : undefined;
        return { ...base, subject, count: group.length, ...(money ? { money } : {}), target: { type: 'receipts', profileId: found!.profileId } };
      }
      const money = receipt && options.money ? await receiptMoney(ctx, receipt) : undefined;
      return { ...base, subject, ...(money ? { money } : {}), target: { ...target, ...(found ?? {}), ...(gone ? { deleted: true } : {}) } };
    }),
  );
  return items.filter((i): i is NotificationItem => i !== null);
}

/** One indexed read says whether any event is unread; only then are the visible ones checked, so the dot never lights on a hidden item. */
export async function remindersUnread(ctx: NotificationContext): Promise<boolean> {
  if (!(await ctx.store.notifications.hasUnread(ctx.userId, windowStart(ctx.now)))) return false;
  return (await reminderItems(ctx, { money: false })).some((i) => !i.read);
}

/** Marks a row read, with the rows folded into it. False when the event is not the person's. */
export async function markReminderRead(ctx: NotificationContext, eventId: string): Promise<boolean> {
  const rows = await ownRows(ctx);
  const group = foldBatches(rows, await receiptsOf(ctx, rows)).find((g) => g.some((r) => r.id === eventId));
  if (!group) return ctx.store.notifications.markRead(ctx.userId, eventId, ctx.now);
  for (const row of group) await ctx.store.notifications.markRead(ctx.userId, row.id, ctx.now);
  return true;
}
