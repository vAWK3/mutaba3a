import { ApiError } from '../errors.js';
import { teamFeaturesOn } from '../firm.js';
import type { LedgerStore, MembershipRecord, MembershipRole } from '../repositories/ports.js';
import type { Access, Domain } from './writability.js';

/**
 * MUT-305 (ADR-099 decision 2: D1, D6, O7; `.claude/designs/mut-305-firm-roles.md`): firm roles.
 *
 * FIRM_ROLE_MATRIX is the code twin of `firm-books.md` §4.2 (between the `firm-role-matrix` markers; a drift test keeps
 * them identical). It narrows the session column of the writability matrix by the member's role, so the one
 * derivation (`sessionAccessFor` / `sessionScopesFor` in writability.ts) answers for `requireScope`, the store guard
 * and GET /v1/me alike. No route carries its own role list.
 */

export type FirmRole = MembershipRole;
export const FIRM_ROLES: readonly FirmRole[] = ['OWNER', 'BOOKKEEPER', 'SUBMITTER'];

/** A cell of the brief's table, verbatim. */
export type RoleCell = 'as session' | 'read-write' | 'read-write + approve' | 'read' | 'own' | 'none';

/** The writability domains, plus the firm domains their tickets add to the writability matrix later (vendors and receipts live in `expenses` today). */
export type RoleDomain = Domain | 'vendors' | 'receipts' | 'bills' | 'close' | 'members';

export interface FirmRoleRow {
  domain: RoleDomain;
  OWNER: RoleCell;
  BOOKKEEPER: RoleCell;
  SUBMITTER: RoleCell;
}

export const FIRM_ROLE_MATRIX: readonly FirmRoleRow[] = [
  { domain: 'customers', OWNER: 'as session', BOOKKEEPER: 'as session', SUBMITTER: 'read' },
  { domain: 'projects', OWNER: 'as session', BOOKKEEPER: 'as session', SUBMITTER: 'read' },
  { domain: 'agreements', OWNER: 'as session', BOOKKEEPER: 'as session', SUBMITTER: 'none' },
  { domain: 'payments', OWNER: 'as session', BOOKKEEPER: 'as session', SUBMITTER: 'none' },
  { domain: 'attachments', OWNER: 'as session', BOOKKEEPER: 'as session', SUBMITTER: 'none' },
  { domain: 'summaries', OWNER: 'read', BOOKKEEPER: 'read', SUBMITTER: 'none' },
  { domain: 'audit', OWNER: 'none', BOOKKEEPER: 'none', SUBMITTER: 'none' },
  { domain: 'expenses', OWNER: 'read-write + approve', BOOKKEEPER: 'read-write + approve', SUBMITTER: 'own' },
  { domain: 'capture', OWNER: 'as session', BOOKKEEPER: 'as session', SUBMITTER: 'none' },
  { domain: 'identity', OWNER: 'read-write', BOOKKEEPER: 'read-write', SUBMITTER: 'read-write' },
  { domain: 'conversions', OWNER: 'as session', BOOKKEEPER: 'as session', SUBMITTER: 'none' },
  { domain: 'vendors', OWNER: 'read-write', BOOKKEEPER: 'read-write', SUBMITTER: 'read' },
  { domain: 'receipts', OWNER: 'read-write', BOOKKEEPER: 'read-write', SUBMITTER: 'own' },
  { domain: 'bills', OWNER: 'read-write', BOOKKEEPER: 'read-write', SUBMITTER: 'none' },
  { domain: 'close', OWNER: 'read-write', BOOKKEEPER: 'read-write', SUBMITTER: 'none' },
  { domain: 'members', OWNER: 'read-write', BOOKKEEPER: 'read', SUBMITTER: 'none' },
  // MUT-305 R2: every writability domain has a row. A session never holds `integration`. Owners and bookkeepers issue
  // (Basel, 2026-11-29; overrides MUT-723 D1/D3's "only partners issue" for MTB3A's roles).
  { domain: 'integration', OWNER: 'none', BOOKKEEPER: 'none', SUBMITTER: 'none' },
  // MUT-1882: the people directory is a partner key's door; a session reaches those people through payroll.
  { domain: 'people', OWNER: 'none', BOOKKEEPER: 'none', SUBMITTER: 'none' },
  { domain: 'issuing', OWNER: 'as session', BOOKKEEPER: 'as session', SUBMITTER: 'none' },
  // MUT-1280 (ADR-564 d7): the books are the Bookkeeper's; owners never see debits or credits (Basel, 2026-12-05).
  { domain: 'ledger', OWNER: 'none', BOOKKEEPER: 'read-write', SUBMITTER: 'none' },
  // MUT-1515 (ADR-743): a bookkeeper prepares a budget, an owner approves it; a submitter sees no money summaries.
  { domain: 'budgets', OWNER: 'as session', BOOKKEEPER: 'as session', SUBMITTER: 'none' },
  // MUT-1751 (ADR-519): what the business has switched on; every member reads it, no session writes it.
  { domain: 'entitlements', OWNER: 'read', BOOKKEEPER: 'read', SUBMITTER: 'read' },
];

/**
 * R1: the role that applies on this profile, or null when none does. An OWNER's role applies where team features are on
 * (firm.ts `teamFeaturesOn`: the owner's `team_access`, Malafat's sync, or a firm until MUT-960). A BOOKKEEPER's or a
 * SUBMITTER's always does: those roles come only from an invitation or Malafat's roster, so they narrow even after the
 * owner's `team_access` is removed (MUT-959, D6: members keep exactly the access they had) and even on a record loaded
 * without the owner's flag. An accountant holds no membership, so null.
 */
export function firmRoleOf(organization: Parameters<typeof teamFeaturesOn>[0], membershipRole: MembershipRole | null): FirmRole | null {
  if (!membershipRole) return null;
  if (membershipRole !== 'OWNER') return membershipRole;
  return teamFeaturesOn(organization) ? membershipRole : null;
}

export function roleCell(domain: RoleDomain, role: FirmRole): RoleCell {
  const row = FIRM_ROLE_MATRIX.find((r) => r.domain === domain);
  if (!row) throw new Error(`No firm role row for ${domain}`);
  return row[role];
}

/** The session's access on the profile (`base`), narrowed by a role cell. A role never widens what the profile allows. */
export function narrowByRole(base: Access, cell: RoleCell): Access {
  switch (cell) {
    case 'none':
      return 'none';
    case 'read':
      return base === 'none' ? 'none' : 'read';
    default:
      // as session, read-write, read-write + approve, own: whatever the profile gives the session.
      return base;
  }
}

/** Whether the role reads (or writes) a firm domain no writability row carries yet (members). Null role: no narrowing. */
export function roleAllows(role: FirmRole | null, domain: RoleDomain, need: 'read' | 'write'): boolean {
  if (!role) return true;
  const access = narrowByRole('read-write', roleCell(domain, role));
  return need === 'read' ? access !== 'none' : access === 'read-write';
}

/** R3: the refusal for something the role, not the profile, takes away. */
export function roleNotPermitted(role: FirmRole, target: { domain: RoleDomain } | { action: string }): ApiError {
  const what = 'domain' in target ? target.domain : target.action;
  return new ApiError('ROLE_NOT_PERMITTED', `Your role on this profile (${role}) can't do this: ${what}`, { ...target, role });
}

/** R6 (Jira MUT-305 comment 12253; Basel, 2026-11-29): who may take a firm's whole records file away. Never a SUBMITTER. */
export const RECORDS_EXPORT_ROLES: ReadonlySet<FirmRole> = new Set(['OWNER', 'BOOKKEEPER']);

/**
 * O7 (§2.4): the `{ write: 'expenses' }` store methods a SUBMITTER's `own` cell allows: recording and changing their
 * own expenses and receipts (the rows are narrowed by `ownRowsView`; a receipt route reads the receipt first), the
 * vendor a typed name resolves to, the lazy category seed a category list runs, and the category edits (MUT-964).
 */
export const SUBMITTER_OWN_WRITES: ReadonlySet<string> = new Set([
  'expenses.create',
  'expenses.update',
  'expenses.softDelete',
  /** MUT-1468: how their own expense was paid. */
  'expenses.setPaidWith',
  /** MUT-574 (ADR-629): the Tax Authority's answer on their own expense's allocation number (the route reads the expense first). */
  'expenses.recordAllocationCheck',
  'expenseCategories.seed',
  /** MUT-964 (Basel, 2026-11-30): every role that can open a firm's expenses adds, renames, archives and restores categories. */
  'expenseCategories.create',
  'expenseCategories.update',
  /** MUT-2136: a template's offer and the categories review are category edits too. */
  'expenseCategories.applyChanges',
  'vendors.resolve',
  'vendors.touch',
  'expenseReceipts.create',
  'expenseReceipts.setKey',
  'expenseReceipts.complete',
  'expenseReceipts.softDelete',
  'expenseReceipts.setSuggested',
  'expenseReceipts.fileAsExpense',
  'expenseReceipts.fileOntoExpense',
  'expenseReceipts.refile',
  'expenseReceipts.completeOnExpense',
  /** MUT-1421: correct the kind of their own scan (the chip). */
  'expenseReceipts.setDocumentKind',
  /** MUT-970: fill in their own scans before review. */
  'expenseReceipts.setDraft',
  'inboxEntries.fileAsExpense',
  /** MUT-1456: their own expenses onto a project with no customer (the route checks both). */
  'projects.setEntries',
]);

/** O7: every other `{ write: 'expenses' }` method: the firm's tagging data (groups, vendors; categories are open to every role since MUT-964) and moves out of the firm. */
export const SUBMITTER_REFUSED_WRITES: ReadonlySet<string> = new Set([
  'expenses.moveToProfile',
  // MUT-1094: the books check's fixes act on the firm's whole books (the routes refuse a submitter first).
  'booksCheck.markApplied',
  // MUT-1219: approving with the pair filed is the books check's fix, as above.
  'expenseReceipts.fileAsExpenseWithPair',
  'booksCheck.setFindingStatus',
  'booksCheck.dismiss',
  'booksCheck.undismiss',
  'booksCheck.createFixAll',
  'booksCheck.markFixAllUndone',
  'booksCheck.deleteReceipt',
  'booksCheck.restoreReceipt',
  'booksCheck.unfileReceipt',
  'booksCheck.deleteExpense',
  'booksCheck.restoreExpense',
  // MUT-2819: a resolution and its Undo (the resolve and undo routes refuse a submitter first).
  'booksCheck.commit',
  'expenseGroups.create',
  'expenseGroups.update',
  'expenseGroups.softDelete',
  'expenseGroups.setOverride',
  'expenseGroups.clearOverride',
  'vendors.removeIfUnused',
  // MUT-2890: a supplier's country decides what the VAT file claims.
  'vendors.setCountry',
  // MUT-2547: Unassigned is for the people who keep the books (its routes refuse a submitter first).
  'vendors.learnName',
  'expenseReceipts.setUnknown',
  'expenseReceipts.setParty',
  'expenseReceipts.moveToProfile',
  /** MUT-791: a statement lists the firm's whole account, not one person's expenses. */
  'bankStatementReads.create',
  /** MUT-1391: an agent sends lines for the person's own profiles, never as a firm's submitter. */
  'bankStatementReads.createAgentReview',
  'bankStatementReads.remove',
  'bankStatementReads.saveChoices',
  'bankStatementReads.recordRowKeys',
  // MUT-1135: Confirm writes the firm's books from the whole account; "No receipt" is part of the statement's follow-up.
  'expenses.setReceiptWaived',
  /** MUT-1651: the month's "No receipt" and its undo, refused like the single mark. */
  'expenses.waiveNeedsReceiptMonth',
  /** MUT-2767: the same for chosen rows. */
  'expenses.waiveReceipts',
  'expenses.unwaiveReceipts',
  'bankStatementReads.confirm',
  'bankStatementReads.undoConfirm',
  'bankStatementReads.fileRemoved',
  /** MUT-1472 (Basel, 2026-12-08): a submitter picks a card or bank account but never adds or changes one. */
  'paymentAccounts.create',
  'paymentAccounts.update',
  'bankStatementReads.setPaymentAccount',
]);

type MethodAccessLike = 'read' | 'control' | 'operator' | 'sessionOnly' | 'provision' | { read: Domain } | { write: Domain };

/**
 * The role's own refusal for one classified store method, after the profile's (storeRefusal) passed, or null.
 * `sessionAccess` is the profile's session access for a domain (writability.ts `sessionAccessFor` with no role).
 */
export function roleStoreRefusal(role: FirmRole, sessionAccess: ((domain: Domain) => Access) | null, repo: string, method: string, access: MethodAccessLike): ApiError | null {
  if (typeof access !== 'object') return null;
  const domain = 'read' in access ? access.read : access.write;
  const cell = roleCell(domain, role);
  const narrowed = narrowByRole(sessionAccess ? sessionAccess(domain) : 'read-write', cell);
  if ('read' in access) return narrowed === 'none' ? roleNotPermitted(role, { domain }) : null;
  if (narrowed !== 'read-write') return roleNotPermitted(role, { domain });
  if (cell === 'own' && !SUBMITTER_OWN_WRITES.has(`${repo}.${method}`)) return roleNotPermitted(role, { domain });
  return null;
}

/**
 * O7: a SUBMITTER's reads and the two expense writes, narrowed to their own rows in the store (the
 * `accountantExpenseView` pattern), so the list, one row (404), the totals, a group's sum, an edit and a delete agree.
 */
export function ownRowsView(userId: string): (repo: string, method: string, args: readonly unknown[]) => unknown[] {
  const own = { createdByUserId: userId };
  const uploaded = { uploadedByUserId: userId };
  return (repo, method, args) => {
    const merged = (index: number, extra: Record<string, unknown>) => {
      const next = [...args];
      while (next.length < index) next.push(undefined);
      next[index] = { ...(args[index] as object | undefined), ...extra };
      return next;
    };
    switch (`${repo}.${method}`) {
      case 'expenses.list':
      case 'expenses.totalsByCurrency':
      case 'expenses.countsByCategory':
      case 'expenses.supplierSummaries':
      case 'expenses.spentByVendor':
        return merged(1, own);
      case 'expenses.getById':
        return merged(2, own);
      // MUT-2546: every profile the search is given.
      case 'search.expenses':
        return [(args[0] as readonly object[]).map((scope) => ({ ...scope, ...own })), ...args.slice(1)];
      // MUT-1472: a submitter's "As last time" is from their own expenses.
      case 'expenses.lastPaymentForVendor':
        return merged(2, own);
      case 'expenses.update':
        return merged(5, own);
      case 'expenses.softDelete':
        return merged(4, own);
      case 'expenseReceipts.list':
      case 'expenseReceipts.countByFilingStatus':
        return merged(1, uploaded);
      case 'expenseReceipts.getById':
        return merged(2, uploaded);
      default:
        return [...args];
    }
  };
}

/**
 * §2.5: the profiles among a person's `memberships` where their role's expenses cell is `own` and roles apply, for
 * the cross-profile feed (`FeedPageRequest.ownExpensesOnly`). Reads only the organizations of such memberships.
 */
export async function ownOnlyProfilesOf(store: Pick<LedgerStore, 'organizations'>, memberships: ReadonlyArray<Pick<MembershipRecord, 'organizationId' | 'role'>>): Promise<string[]> {
  const candidates = memberships.filter((m) => roleCell('expenses', m.role) === 'own');
  const organizations = await Promise.all(candidates.map((m) => store.organizations.getById(m.organizationId)));
  return candidates.filter((m, i) => {
    const organization = organizations[i];
    return organization !== null && organization !== undefined && firmRoleOf(organization, m.role) !== null;
  }).map((m) => m.organizationId);
}
