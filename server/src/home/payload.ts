import type { HomeContext } from './context.js';
import { rankHome, type RankedHome } from './rank.js';
import { homeAccountant, type HomeAccountant } from './sources/accountant.js';
import { loadStatementSchedule, type StatementScheduleItem } from '../bank-statements/schedule-load.js';
import { homeCustomers, noTaxIdCards, type HomeCustomer } from './sources/customers.js';
import { homeDocuments, type HomeDocument } from './sources/documents.js';
import { homeReceived, type HomeReceived } from './sources/received.js';
import { businessDetailsCards, toIssueCards } from './sources/issuing.js';
import { nudgeCards } from './sources/nudges.js';
import { overdueOwedCards } from './sources/owed.js';
import { approvalCards, monthNotClosedCards } from './sources/firm.js';
import { collectionCaseCards, collectionStepsDueCard } from './sources/collections.js';
import { billCards, booksCheckCards, chequeCards } from './sources/payables.js';
import { accountantRequestCards, needsReceiptCards, vatPeriodCards } from './sources/period.js';
import type { HomeCandidate } from './types.js';

/** A source slower than this is dropped for this read (shape risk 1: one slow source never blanks Home). */
export const SOURCE_BUDGET_MS = 1_500;

export type HomeSource = (ctx: HomeContext) => Promise<HomeCandidate[]>;

/** Needs you's sources, by name (the name is what a failure logs: no ids, no names, no amounts). */
export const NEEDS_YOU_SOURCES: Readonly<Record<string, HomeSource>> = {
  vat_period: vatPeriodCards,
  accountant_request: accountantRequestCards,
  business_details: businessDetailsCards,
  to_issue: toIssueCards,
  overdue_owed: overdueOwedCards,
  collection_steps_due: collectionStepsDueCard,
  collection_case_ready: collectionCaseCards,
  needs_receipt: needsReceiptCards,
  cheques: chequeCards,
  bills: billCards,
  books_check: booksCheckCards,
  expenses_to_approve: approvalCards,
  month_not_closed: monthNotClosedCards,
  clients_no_tax_id: noTaxIdCards,
};

export interface HomePayload {
  profileId: string;
  generatedAt: string;
  needsYou: { status: 'ok' | 'partial'; cards: RankedHome['cards']; overflow: RankedHome['overflow'] };
  documents: { status: 'ok' | 'error'; items: HomeDocument[] };
  /** MUT-2163: the newest filed receipts. */
  received: { status: 'ok' | 'error'; items: HomeReceived[] };
  /** MUT-2163: recent customers. */
  customers: { status: 'ok' | 'error'; items: HomeCustomer[] };
  accountant: (HomeAccountant & { status: 'ok' }) | { status: 'error'; state: null; unreadThreads: 0; openInquiries: 0; pendingRequests: 0; latest: null; openDocumentRequests: [] } | null;
  /** MUT-2088 (ADR-640): null where statements are off. */
  statements: { status: 'ok' | 'error'; accounts: StatementScheduleItem[] } | null;
}

export interface HomeDeps {
  /** Overrides for tests: a source that throws or hangs. */
  sources?: Readonly<Record<string, HomeSource>>;
  budgetMs?: number;
  /** Told the name of each source that failed or ran out of time. */
  onSourceFailed?: (source: string, reason: 'error' | 'timeout', err: unknown) => void;
}

export class SourceTimeout extends Error {}

export function withBudget<T>(run: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SourceTimeout()), ms);
  });
  return Promise.race([run, timeout]).finally(() => clearTimeout(timer));
}

/**
 * MUT-2043 (ADR-630): the business Home. Every source runs at once, each under its own budget; a source that fails or
 * runs late drops its cards and marks Needs you `partial`; the Documents and Accountant sections fail on their own.
 * Nudges are read only when no other card is waiting. Never throws for a source.
 */
export async function buildHome(ctx: HomeContext, deps: HomeDeps = {}): Promise<HomePayload> {
  const sources = deps.sources ?? NEEDS_YOU_SOURCES;
  const ms = deps.budgetMs ?? SOURCE_BUDGET_MS;
  const guarded = async <T>(name: string, run: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> => {
    try {
      return { ok: true, value: await withBudget(run(), ms) };
    } catch (err) {
      deps.onSourceFailed?.(name, err instanceof SourceTimeout ? 'timeout' : 'error', err);
      return { ok: false };
    }
  };

  const [cardResults, documents, received, customers, accountant, statements] = await Promise.all([
    Promise.all(Object.entries(sources).map(([name, source]) => guarded(name, () => source(ctx)))),
    guarded('documents', () => homeDocuments(ctx)),
    guarded('received', () => homeReceived(ctx)),
    guarded('customers', () => homeCustomers(ctx)),
    ctx.owner ? guarded('accountant', () => homeAccountant(ctx)) : Promise.resolve(null),
    ctx.flags.statements ? guarded('statements', () => loadStatementSchedule(ctx.store, ctx.organization, ctx.now)) : Promise.resolve(null),
  ]);

  let candidates = cardResults.flatMap((r) => (r.ok ? r.value : []));
  let partial = cardResults.some((r) => !r.ok);
  // Nudges only when nothing real is waiting and every source answered (a failed source may be hiding a card).
  if (candidates.length === 0 && !partial) {
    const nudges = await guarded('nudges', () => nudgeCards(ctx));
    if (nudges.ok) candidates = nudges.value;
    else partial = true;
  }
  const ranked = rankHome(candidates, ctx.today);
  return {
    profileId: ctx.organization.id,
    generatedAt: ctx.now.toISOString(),
    needsYou: { status: partial ? 'partial' : 'ok', cards: ranked.cards, overflow: ranked.overflow },
    documents: documents.ok ? { status: 'ok', items: documents.value } : { status: 'error', items: [] },
    received: received.ok ? { status: 'ok', items: received.value } : { status: 'error', items: [] },
    customers: customers.ok ? { status: 'ok', items: customers.value } : { status: 'error', items: [] },
    accountant: accountant === null ? null : accountant.ok ? { status: 'ok', ...accountant.value } : { status: 'error', state: null, unreadThreads: 0, openInquiries: 0, pendingRequests: 0, latest: null, openDocumentRequests: [] },
    statements: statements === null ? null : statements.ok ? { status: 'ok', accounts: statements.value } : { status: 'error', accounts: [] },
  };
}
