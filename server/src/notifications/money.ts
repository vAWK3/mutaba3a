import { firmRoleOf, roleCell, type FirmRole, type RoleDomain } from '../auth/firm-roles.js';
import { RECEIPT_AI_RECHECK_THRESHOLD } from '../receipts/ai/recheck.js';
import type { BellReceipt, ExpenseRecord } from '../repositories/ports.js';
import type { NotificationContext } from './context.js';
import type { NotificationMoney } from './types.js';

/**
 * MUT-2619 (ADR-790, amends ADR-631): the money a bell row may name. Worked out per reader each time the bell is read,
 * from the live entry, and never stored: a corrected amount shows corrected, a deleted entry shows nothing, and a
 * reader whose role cannot read the entry gets no amount and no name. Never part of a push.
 */

/** What the reader is on a profile: a member (with the firm role that applies, if any) or an accountant on a grant. */
export type Viewer = { member: true; role: FirmRole | null } | { member: false };

export async function viewerOf(ctx: NotificationContext, profileId: string): Promise<Viewer> {
  const [organization, membership] = await Promise.all([ctx.store.organizations.getById(profileId), ctx.store.memberships.find(ctx.userId, profileId)]);
  if (!organization || !membership) return { member: false };
  return { member: true, role: firmRoleOf(organization, membership.role) };
}

/** The role matrix's answer for one record; `ownerId` is who it belongs to where the cell says "own". An accountant (the caller checked the grant) reads expenses and receipts. */
export function mayReadRecord(viewer: Viewer, domain: RoleDomain, ownerId: string | null, userId: string): boolean {
  if (!viewer.member || !viewer.role) return true;
  const cell = roleCell(domain, viewer.role);
  if (cell === 'none') return false;
  return cell === 'own' ? ownerId === userId : true;
}

const bare = (headline: NotificationMoney['headline']): NotificationMoney => ({ headline, amountMinor: null, currency: null, party: null });

export function expenseMoney(expense: Pick<ExpenseRecord, 'amountMinor' | 'currency' | 'vendor' | 'approval'>, headline: NotificationMoney['headline'] = 'SPENT'): NotificationMoney {
  // Only an approved expense counts in the books (MUT-307): the others are not stated as spent.
  const state = expense.approval === 'PENDING' ? 'AWAITING_APPROVAL' : expense.approval === 'REJECTED' ? 'RETURNED' : expense.approval === 'TO_REVIEW' ? 'TO_CHECK' : headline;
  return { headline: state, amountMinor: expense.amountMinor.toString(), currency: expense.currency, party: expense.vendor || null };
}

/** A read receipt still to check: the amount only when the reading is sure; it is never stated as recorded. */
function waitingMoney(receipt: BellReceipt): NotificationMoney {
  const read = receipt.suggested;
  const total = read?.totalMinor;
  const sure = total !== undefined && read?.currency !== undefined && receipt.aiReadStatus !== 'PENDING' && !(total.source === 'ocr' && total.confidence < RECEIPT_AI_RECHECK_THRESHOLD);
  return { headline: 'TO_CHECK', amountMinor: sure ? total.value : null, currency: sure ? read!.currency!.value : null, party: read?.vendorName?.value ?? null };
}

/**
 * One receipt's money for this reader, from what the receipt became: its expense, bill or supplier credit as it is now,
 * or its reading while it still waits. Undefined: nothing may be said, and the row keeps its plain title.
 */
export async function receiptMoney(ctx: NotificationContext, receipt: BellReceipt): Promise<NotificationMoney | undefined> {
  if (receipt.deleted) return undefined;
  const profileId = receipt.organizationId;
  const viewer = await viewerOf(ctx, profileId);
  if (!viewer.member && receipt.unknownAt) return undefined;
  const may = (domain: RoleDomain, ownerId: string | null) => mayReadRecord(viewer, domain, ownerId, ctx.userId);

  if (receipt.expenseId) {
    const expense = await ctx.store.expenses.getById(profileId, receipt.expenseId);
    return expense && may('expenses', expense.createdByUserId) ? expenseMoney(expense) : undefined;
  }
  if (receipt.billId) {
    const bill = await ctx.store.bills.getById(profileId, receipt.billId);
    return bill && !bill.deletedAt && may('bills', null) ? { headline: 'BILL', amountMinor: bill.grossMinor.toString(), currency: bill.currency, party: bill.vendor || null } : undefined;
  }
  if (receipt.supplierCreditId) {
    const view = await ctx.store.supplierCredits.getById(profileId, receipt.supplierCreditId);
    return view && may('bills', null) ? { headline: 'CREDIT', amountMinor: view.credit.amountMinor.toString(), currency: view.credit.currency, party: view.credit.vendor || null } : undefined;
  }
  if (receipt.filingStatus !== 'TO_REVIEW') return undefined;
  return may('receipts', receipt.uploadedByUserId) ? waitingMoney(receipt) : bare('TO_CHECK');
}
