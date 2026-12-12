import { useInvoiceInboxAvailability } from '../../data/incomeInvoiceQueries';
import type { IncomeView } from '../../data/filters';
import { issuesElsewhere, useInvoicingWorthAsking, useIssuingSetup } from '../../data/issuingQueries';
import { useReviewInbox } from '../../data/reviewQueries';
import { useProfile } from '../../session/me';

/**
 * MUT-1413 (ADR-486): Income is one page and its views are `?view=`: Owed · Invoices · N (where the profile has the invoice
 * inbox, MUT-509, its own page) · Received · To issue · Documents (where issuing is on; To issue goes while the profile
 * issues its invoices elsewhere, MUT-1296). Invoices comes first while the profile issues elsewhere (MUT-1296). MUT-1652
 * (MUT-1650 D9, amends ADR-457): on a profile that issues elsewhere the same view is To attach, the invoices made in the
 * other system still to attach. Pure, so the order is a unit test.
 */
export interface IncomeViewFacts {
  /** The invoice inbox's chip: its count of invoices to review (0: none waiting). Null: no inbox here. */
  invoices: { toReview: number | null } | null;
  issuing: boolean;
  issuesElsewhere: boolean;
}

/** A chip is one of the page's views, or Invoices, which is the inbox's own page. */
export type IncomeChip = IncomeView | 'invoices';

export interface IncomeChipOption {
  value: IncomeChip;
  /** `hosted.invoices.tabs.<key>`, with a count where one belongs. */
  key: 'owed' | 'invoices' | 'invoicesCount' | 'received' | 'toIssue' | 'toAttach' | 'documents';
  count?: number;
}

export function incomeChipsFor(facts: IncomeViewFacts): IncomeChipOption[] {
  const owed: IncomeChipOption = { value: 'owed', key: 'owed' };
  const invoices: IncomeChipOption | null = facts.invoices
    ? facts.invoices.toReview
      ? { value: 'invoices', key: 'invoicesCount', count: facts.invoices.toReview }
      : { value: 'invoices', key: 'invoices' }
    : null;
  const lead = invoices ? (facts.issuesElsewhere ? [invoices, owed] : [owed, invoices]) : [owed];
  const rest: IncomeChipOption[] = [
    { value: 'received', key: 'received' },
    ...(facts.issuing ? [{ value: 'to-issue' as const, key: facts.issuesElsewhere ? ('toAttach' as const) : ('toIssue' as const) }] : []),
    { value: 'documents', key: 'documents' },
  ];
  return [...lead, ...rest];
}

/** Where a view lives: Owed is the bare page, the others carry `?view=`; Invoices is its own page. */
export function incomeChipTarget(profileId: string, chip: IncomeChip): { to: string; search: { view?: IncomeView } } {
  const base = `/p/${profileId}/owed`;
  if (chip === 'invoices') return { to: `${base}/invoices`, search: {} };
  return { to: base, search: chip === 'owed' ? {} : { view: chip } };
}

/** A view the profile does not have (To issue without issuing) opens as the nearest one it has. To attach is To issue's view. */
export function incomeViewAvailable(view: IncomeView, facts: Pick<IncomeViewFacts, 'issuing' | 'issuesElsewhere'>): IncomeView {
  return view === 'to-issue' && !facts.issuing ? 'documents' : view;
}

export function useIncomeViewFacts(): IncomeViewFacts & { ready: boolean } {
  const profile = useProfile();
  const { availability, toReview } = useInvoiceInboxAvailability(profile);
  const setup = useIssuingSetup(profile.id, useInvoicingWorthAsking(profile));
  // MUT-1630: with To review the Invoices chip goes: copies waiting are To review's Income, registered ones are in Documents.
  const reviewOn = useReviewInbox();
  return { invoices: availability === 'on' && !reviewOn ? { toReview } : null, issuing: !!setup.data, issuesElsewhere: issuesElsewhere(profile), ready: !setup.isLoading };
}

/** Old Income addresses and the view each one is now (ADR-192 E1: no old link breaks). */
export const LEGACY_INCOME_PATHS: Record<string, IncomeView> = {
  receivables: 'owed',
  payments: 'received',
  'documents/to-issue': 'to-issue',
  'documents/issued': 'documents',
};

/** What a row offers next, so the one step that moves it on is the primary button (the others stay beside it). */
export type NextStep = 'issue' | 'record-payment' | 'issue-receipt';

/** An Owed row: no document yet and issuing open → Issue; otherwise it is waiting for its payment → Record payment. */
export function nextStepForOwed(row: { canIssue: boolean; issuable: boolean; notForInvoice: boolean; settleable: boolean }): NextStep | null {
  if (row.canIssue && row.issuable && !row.notForInvoice) return 'issue';
  return row.settleable ? 'record-payment' : null;
}

/** A Received row: a receipt is due for it (the To issue list says so) and the person can issue → Issue receipt. */
export function nextStepForReceived(row: { canIssue: boolean; receiptDue: boolean }): NextStep | null {
  return row.canIssue && row.receiptDue ? 'issue-receipt' : null;
}
