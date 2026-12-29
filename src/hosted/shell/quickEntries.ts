/**
 * MUT-1935 (epic MUT-1928, option A, Basel 2026-12-13): the ✦ corner's Add tiles, the portal's copy of the phone's More
 * quick entries (`quick_entries.dart`, `quickEntriesFor`). Pure, so the rules are unit tests. A tile the profile or the
 * role cannot use is hidden, never greyed: the portal has no profile picker, a tile always acts on the open profile.
 *
 * Each tile opens the drawer that already records its thing. Issue document opens over the current page (the profile
 * layout's issue drawer, `?issueDocument=1`); the others open on the page that owns their drawer (`?newExpense=1`,
 * `?newIncome=received`, `?allocationCheck=1`; Cheque in and Cheque out add `by=cheque` / `paidBy=cheque`, MUT-1942), the
 * shell's Add invoices drawer (`?addInvoices=1`, MUT-1941) or that page itself (Statements).
 */

/** In the order the grid shows them; the values are the analytics contract's (`more_item_opened.item`, `quick_entry_completed.item`). */
export const QUICK_ENTRY_IDS = ['issue_document', 'invoice', 'cheque_in', 'cheque_out', 'expense', 'statement', 'allocation_check'] as const;
export type QuickEntryId = (typeof QUICK_ENTRY_IDS)[number];

/** The `hosted.special.<key>.name` of each tile (the phone's approved wording). */
export const QUICK_ENTRY_TEXT: Record<QuickEntryId, string> = {
  issue_document: 'issueDocument',
  invoice: 'invoice',
  cheque_in: 'chequeIn',
  cheque_out: 'chequeOut',
  expense: 'expense',
  statement: 'statement',
  allocation_check: 'allocation',
};

/** What the open profile allows, read by the caller from the role, the write gate and the person's switches. */
export interface QuickEntryFacts {
  /** A firm submitter: their own expenses only. */
  submitter: boolean;
  /** A business profile (the Tax Authority's allocation numbers are a business's). */
  business: boolean;
  /** The business's country gives allocation numbers (absent: it does). */
  clearance?: boolean;
  /** The role and the write gate let the person record Received on the profile. */
  recordsReceived: boolean;
  /** The role and the write gate let the person add an expense. */
  writesExpenses: boolean;
  /** Invoicing is set up here and the role issues. */
  issues: boolean;
  /** The profile has the invoice inbox (MUT-507's gate). */
  invoiceInbox: boolean;
  /** The person's `cheques` switch. */
  cheques: boolean;
  /** Statements are on for the profile and the person may upload. */
  statements: boolean;
}

export function quickEntriesFor(facts: QuickEntryFacts): QuickEntryId[] {
  return QUICK_ENTRY_IDS.filter((id) => shows(id, facts));
}

function shows(id: QuickEntryId, f: QuickEntryFacts): boolean {
  // A firm submitter's portal is their own expenses (DR2): Expense and Cheque out, as on the phone.
  if (f.submitter && id !== 'expense' && id !== 'cheque_out') return false;
  switch (id) {
    case 'issue_document':
      return f.issues;
    case 'invoice':
      return f.recordsReceived && f.invoiceInbox;
    case 'cheque_in':
      // The ticket's rule (MUT-1935 AC 3): a personal profile has no Cheque in
      return f.business && f.recordsReceived && f.cheques;
    case 'cheque_out':
      return f.writesExpenses && f.cheques;
    case 'expense':
      return f.writesExpenses;
    case 'statement':
      return f.statements;
    case 'allocation_check':
      // MUT-574: on a business profile, shown not connected too (it opens the Tax Authority step)
      return f.business && f.clearance !== false;
  }
}

export type QuickEntryTarget = { overlay: 'issueDocument' | 'addInvoices' } | { to: string; search: Record<string, string | boolean> };

/** Where a tile goes. `connected`: the profile is connected to the Tax Authority (the allocation check). */
export function quickEntryTarget(profileId: string, id: QuickEntryId, connected = false): QuickEntryTarget {
  const base = `/p/${profileId}`;
  switch (id) {
    case 'issue_document':
      return { overlay: 'issueDocument' };
    case 'invoice':
      return { overlay: 'addInvoices' };
    case 'cheque_in':
      return { to: `${base}/owed`, search: { view: 'received', newIncome: 'received', by: 'cheque' } };
    case 'cheque_out':
      return { to: `${base}/expenses`, search: { newExpense: true, paidBy: 'cheque' } };
    case 'expense':
      return { to: `${base}/expenses`, search: { newExpense: true } };
    case 'statement':
      return { to: `${base}/expenses/statements`, search: {} };
    case 'allocation_check':
      return connected ? { to: `${base}/expenses`, search: { allocationCheck: true } } : { to: `${base}/you/invoicing`, search: { step: 'taxAuthority' } };
  }
}

type Search = Record<string, unknown>;

/**
 * Whether the flow a tile started is still open at this address. Once it is not, the entry ended: `quick_entry_completed`
 * goes once. The allocation check hands over to the new-expense drawer ("Add as expense"), so either keeps it open.
 */
export function quickEntryOpen(id: QuickEntryId, pathname: string, search: Search): boolean {
  const on = (suffix: string) => pathname.endsWith(suffix);
  switch (id) {
    case 'issue_document':
      return Boolean(search.issueDocument);
    case 'invoice':
      return Boolean(search.addInvoices);
    case 'cheque_in':
      return on('/owed') && Boolean(search.newIncome);
    case 'cheque_out':
    case 'expense':
      return on('/expenses') && Boolean(search.newExpense);
    case 'statement':
      return pathname.includes('/expenses/statements');
    case 'allocation_check':
      // Not connected: the Tax Authority step, on the profile's Invoicing settings (`/you/invoicing` redirects there)
      return (on('/expenses') && Boolean(search.allocationCheck || search.newExpense)) || pathname.includes('/profiles/') || on('/invoicing');
  }
}
