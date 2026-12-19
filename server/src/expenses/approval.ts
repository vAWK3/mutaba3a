import { firmRoleOf, roleCell, roleNotPermitted, type FirmRole } from '../auth/firm-roles.js';
import { ApiError } from '../errors.js';
import { teamFeaturesOn } from '../firm.js';
import type { ExpenseApproval, ExpenseApprovalPatch, ExpenseFilter, ExpenseRecord, LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-307 (firm-books §5, ADR-099): expense approval on a firm.
 *
 * - One rule sets a new expense's state on every creation path (`initialApprovalFor`): PENDING when the firm requires
 *   approval and the writer is a SUBMITTER, APPROVED otherwise. Bill postings and statement confirms never ask (they
 *   are bookkeepers' and owners' writes, so their default APPROVED is the same answer).
 * - Every money total reads `COUNTED` rows only (§5.2); lists show every state.
 * - An OWNER or BOOKKEEPER decides a PENDING row (`decisionPatch`); a SUBMITTER's edit of their REJECTED row sends it
 *   back to PENDING (DR9, `resubmitPatch`). Turning the setting off decides nothing (§5.3).
 */

type ApprovalOrganization = Parameters<typeof teamFeaturesOn>[0] & Pick<Organization, 'requireApproval'>;

/**
 * MUT-2236 (ADR-708): the state an agent's expense starts in (MCP add_expense and file_inbox_entry into a profile). It
 * waits To review for the person who connected the agent and counts nowhere: every money total passes `COUNTED`, and a
 * filter without a state leaves it out. Only that person's session confirms it (`confirmAgentExpensePatch`), never MCP.
 */
export const AGENT_EXPENSE_APPROVAL = 'TO_REVIEW' as const satisfies ExpenseApproval;

/** The filter fragment every money total passes (§5.2). */
export const COUNTED: Pick<ExpenseFilter, 'approval'> = { approval: 'APPROVED' };

/** A row's state; a row from before MUT-307 (or a device's record) has none and is APPROVED. */
export function approvalOf(expense: Pick<ExpenseRecord, 'approval'>): ExpenseApproval {
  return expense.approval ?? 'APPROVED';
}

/**
 * Whether the profile requires approval right now: the owner's switch (MUT-960, ADR-512: a per-profile setting, no
 * longer tied to the firm flag). Only a SUBMITTER's expense ever waits, and a SUBMITTER exists only on a team, so the
 * switch reads nothing more (a record loaded without its owner's `team_access` answers the same).
 */
export function approvalRequired(organization: Pick<Organization, 'requireApproval'>): boolean {
  return organization.requireApproval === true;
}

/** §5.1: the state a new expense starts in, for the role that applies on this profile (`firmRoleOf`). */
export function initialApprovalFor(role: FirmRole | null, organization: ApprovalOrganization): ExpenseApproval {
  return role === 'SUBMITTER' && approvalRequired(organization) ? 'PENDING' : 'APPROVED';
}

/**
 * §5.1 for a creation path that knows the writer but not their role (receipt approve, inbox filing, MCP): reads the
 * membership only when the firm requires approval, so every other profile pays nothing.
 */
export async function initialApprovalOf(store: Pick<LedgerStore, 'memberships'>, organization: ApprovalOrganization & Pick<Organization, 'id'>, userId: string): Promise<ExpenseApproval> {
  if (!approvalRequired(organization)) return 'APPROVED';
  const membership = await store.memberships.find(userId, organization.id);
  return initialApprovalFor(firmRoleOf(organization, membership?.role ?? null), organization);
}

/** §4.2: the roles whose expenses cell carries `+ approve` (OWNER, BOOKKEEPER). */
export function mayApprove(role: FirmRole | null): role is FirmRole {
  return role !== null && roleCell('expenses', role) === 'read-write + approve';
}

/** The decision action a refusal names (`ROLE_NOT_PERMITTED { action }`). */
export const APPROVE_ACTION = 'expenses:approve';

/** A refusal for a person who can't decide expenses here, or null. */
export function decisionRefusal(organization: ApprovalOrganization, role: FirmRole | null): ApiError | null {
  if (!teamFeaturesOn(organization)) return new ApiError('CONFLICT', 'This profile has no team features', { reason: 'NOT_FIRM' });
  if (!mayApprove(role)) return roleNotPermitted(role ?? 'SUBMITTER', { action: APPROVE_ACTION });
  return null;
}

export type ExpenseDecision = 'APPROVED' | 'REJECTED';

/** The longest rejection reason (a sentence the submitter reads on the row). */
export const REJECTION_REASON_MAX = 500;

/** §5.3: the columns a decision writes. Only a PENDING row is decided (409 NOT_PENDING otherwise). */
export function decisionPatch(expense: Pick<ExpenseRecord, 'approval'>, decision: ExpenseDecision, reason: string | null, userId: string, at: Date): ExpenseApprovalPatch {
  if (approvalOf(expense) !== 'PENDING') throw new ApiError('CONFLICT', 'This expense is not waiting for approval', { reason: 'NOT_PENDING', approval: approvalOf(expense) });
  const trimmed = reason?.trim() ?? '';
  if (decision === 'REJECTED' && trimmed === '') throw new ApiError('VALIDATION_FAILED', 'Say why it is rejected', { field: 'reason', reason: 'REASON_REQUIRED' });
  return { approval: decision, decidedByUserId: userId, decidedAt: at, rejectionReason: decision === 'REJECTED' ? trimmed : null };
}

/**
 * DR9: a SUBMITTER saving their own REJECTED row sends it back to PENDING and clears the reason (and who decided).
 * Any other edit leaves the state alone ({}).
 */
export function resubmitPatch(expense: Pick<ExpenseRecord, 'approval' | 'createdByUserId'>, role: FirmRole | null, userId: string): ExpenseApprovalPatch {
  if (role !== 'SUBMITTER' || expense.createdByUserId !== userId || approvalOf(expense) !== 'REJECTED') return {};
  return { approval: 'PENDING', decidedByUserId: null, decidedAt: null, rejectionReason: null };
}

/**
 * §4.2 "own": a SUBMITTER changes or deletes their rows only while they aren't APPROVED. Applied only while the firm
 * requires approval, so with the setting off nothing changes for anyone (AC1).
 */
export function assertSubmitterMayChange(expense: Pick<ExpenseRecord, 'approval'>, role: FirmRole | null, organization: ApprovalOrganization): void {
  if (role === 'SUBMITTER' && approvalRequired(organization) && approvalOf(expense) === 'APPROVED') {
    throw roleNotPermitted(role, { action: 'expenses:edit_approved' });
  }
}

/** The audit action a decision writes. */
export function decisionAuditAction(decision: ExpenseDecision): 'expense.approved' | 'expense.rejected' {
  return decision === 'APPROVED' ? 'expense.approved' : 'expense.rejected';
}

/**
 * MUT-2236 (ADR-708): Confirm on an agent's waiting expense: it enters the books as it is, under the approval rule that
 * applies to the person who confirms it (MUT-307 §5.1; a firm submitter's row then waits for an owner). A row in any
 * other state is not waiting (null: the route answers REVIEW_ITEM_CHANGED).
 */
export async function confirmAgentExpensePatch(store: Pick<LedgerStore, 'memberships'>, expense: Pick<ExpenseRecord, 'approval'>, organization: ApprovalOrganization & Pick<Organization, 'id'>, userId: string): Promise<ExpenseApprovalPatch | null> {
  if (approvalOf(expense) !== AGENT_EXPENSE_APPROVAL) return null;
  return { approval: await initialApprovalOf(store, organization, userId) };
}
