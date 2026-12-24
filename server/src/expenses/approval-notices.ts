import { firmRoleOf } from '../auth/firm-roles.js';
import { APPROVAL_QUEUE_LIMIT } from '../home/sources/firm.js';
import type { Logger } from '../logger.js';
import type { EventPush } from '../push/event-push.js';
import type { ExpenseRecord, LedgerStore, NotificationEventRecord, NotificationReminderKind, Organization } from '../repositories/ports.js';
import { approvalOf, mayApprove } from './approval.js';

/**
 * MUT-2525 (epic MUT-2509, ADR-767), APPROVAL_NOTICES: tell approvers what waits, and tell the sender the decision.
 * Called after an expense's write has committed, on the store beneath the guard (a submitter's write notifies other
 * members). Never fails the write. No amount, supplier or reason leaves here: ids and counts only.
 *
 * Several within 15 minutes become one: the first goes at once; a later one replaces the phone's notification (collapse
 * key) and updates the same bell row with the new count. A sent-back expense always gets its own.
 */
export const APPROVAL_NOTICE_WINDOW_MS = 15 * 60_000;

export interface Approver {
  userId: string;
  name: string;
}

export interface ApprovalNotices {
  readonly enabled: boolean;
  /** An expense was written; says something only when it now waits for approval. */
  submitted(organization: Organization, expense: ExpenseRecord, now: Date): Promise<void>;
  /** An owner or bookkeeper decided it. */
  decided(organization: Organization, expense: ExpenseRecord, now: Date): Promise<void>;
  /** Who decides expenses on this profile: owners, co-owners and bookkeepers, active people only. */
  approversOf(organization: Organization): Promise<Approver[]>;
}

export const NO_APPROVAL_NOTICES: ApprovalNotices = { enabled: false, submitted: async () => {}, decided: async () => {}, approversOf: async () => [] };

type NoticeStore = Pick<LedgerStore, 'memberships' | 'users' | 'expenses' | 'notifications'>;

/** An id as the bell row keeps it (`subjectRef` holds 32 characters), and back. */
export const refOfId = (id: string): string => id.replace(/-/g, '');
export const idOfRef = (ref: string): string | null => (/^[0-9a-f]{32}$/i.test(ref) ? `${ref.slice(0, 8)}-${ref.slice(8, 12)}-${ref.slice(12, 16)}-${ref.slice(16, 20)}-${ref.slice(20)}` : null);
/** An approved row's `subjectRef`: the one expense's id, or how many. */
export const approvedCountOf = (ref: string | null): number => (!ref ? 0 : idOfRef(ref) ? 1 : Number(ref) || 0);

export const RETURNED_PREFIX = 'returned:';
export const APPROVED_PREFIX = 'approved:';

export function createApprovalNotices(deps: { store: NoticeStore; eventPush: EventPush; logger: Pick<Logger, 'warn'> }): ApprovalNotices {
  const { store, eventPush, logger } = deps;

  async function approversOf(organization: Organization): Promise<Approver[]> {
    const memberships = await store.memberships.listByOrganization(organization.id);
    const deciding = memberships.filter((m) => mayApprove(firmRoleOf(organization, m.role)));
    const people = await Promise.all(deciding.map((m) => store.users.getById(m.userId)));
    return people.flatMap((u) => (u && u.status === 'ACTIVE' ? [{ userId: u.id, name: u.displayName }] : []));
  }

  /** The person's row of this kind on this profile whose 15 minutes are still running. */
  async function openRow(userId: string, profileId: string, kind: NotificationReminderKind, now: Date, prefix: string): Promise<NotificationEventRecord | undefined> {
    const rows = await store.notifications.recentOf(userId, new Date(now.getTime() - APPROVAL_NOTICE_WINDOW_MS), 50);
    return rows.find((r) => r.kind === kind && r.profileId === profileId && r.eventKey.startsWith(prefix));
  }

  const windowOf = (now: Date) => Math.floor(now.getTime() / APPROVAL_NOTICE_WINDOW_MS);

  async function tellApprovers(organization: Organization, expense: ExpenseRecord, now: Date): Promise<void> {
    const approvers = (await approversOf(organization)).filter((a) => a.userId !== expense.createdByUserId);
    if (approvers.length === 0) return;
    const { items } = await store.expenses.list(organization.id, { approval: 'PENDING' }, { limit: APPROVAL_QUEUE_LIMIT, cursor: null });
    for (const approver of approvers) {
      const count = items.filter((e) => e.createdByUserId !== approver.userId).length;
      if (count === 0) continue;
      const open = await openRow(approver.userId, organization.id, 'approvals_waiting', now, 'approvals:');
      await eventPush.send(
        approver.userId,
        'approvals_waiting',
        { eventKey: open?.eventKey ?? `approvals:${organization.id}:${windowOf(now)}`, data: { profileId: organization.id }, vars: { count }, subjectRef: String(count), collapseKey: `approvals-${refOfId(organization.id)}`, replaceBell: true },
        now,
      );
    }
  }

  async function tellSender(organization: Organization, expense: ExpenseRecord, now: Date): Promise<void> {
    const sender = expense.createdByUserId;
    if (!sender || sender === expense.decidedByUserId || !(await store.memberships.find(sender, organization.id))) return;
    const profileId = organization.id;
    if (approvalOf(expense) === 'REJECTED') {
      await eventPush.send(sender, 'expense_decided', { eventKey: `${RETURNED_PREFIX}${expense.id}:${(expense.decidedAt ?? now).getTime()}`, data: { profileId, expenseId: expense.id }, vars: { returned: 1, count: 1 }, subjectRef: refOfId(expense.id), collapseKey: `returned-${refOfId(expense.id)}` }, now);
      return;
    }
    const open = await openRow(sender, profileId, 'expense_decided', now, APPROVED_PREFIX);
    const count = approvedCountOf(open?.subjectRef ?? null) + 1;
    await eventPush.send(
      sender,
      'expense_decided',
      {
        eventKey: open?.eventKey ?? `${APPROVED_PREFIX}${profileId}:${windowOf(now)}`,
        data: count === 1 ? { profileId, expenseId: expense.id } : { profileId },
        vars: { returned: 0, count },
        subjectRef: count === 1 ? refOfId(expense.id) : String(count),
        collapseKey: `approved-${refOfId(profileId)}`,
        replaceBell: true,
      },
      now,
    );
  }

  const quietly = async (what: () => Promise<void>) => {
    try {
      await what();
    } catch (err) {
      logger.warn({ err, event: 'approval_notice_failed' }, 'approval notice not sent');
    }
  };

  return {
    enabled: true,
    approversOf,
    submitted: async (organization, expense, now) => {
      if (approvalOf(expense) === 'PENDING') await quietly(() => tellApprovers(organization, expense, now));
    },
    decided: async (organization, expense, now) => {
      const state = approvalOf(expense);
      if (state === 'APPROVED' || state === 'REJECTED') await quietly(() => tellSender(organization, expense, now));
    },
  };
}
