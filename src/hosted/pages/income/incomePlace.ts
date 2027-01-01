import type { Currency, IncomeAmountItem } from '../../api/client';
import type { IncomeDocType, IncomePageSearch } from '../../data/filters';
import { monthBounds } from '../../data/filters';
import { usePortalNav } from '../../session/features';
import { entryRow, incomeRow, type IncomeDocumentRow } from '../views/incomeDocumentRows';
import type { IncomeViewFacts } from '../views/incomeViews';

/**
 * MUT-2539 (epic MUT-2445, ADR-763): Income of the new navigation: one list with its states and filters in the address.
 * Pure rules: what an address (a new one or any old Income link) asks for, the query it makes, and the row each item draws.
 */
export function useIncomePlace(facts: Pick<IncomeViewFacts, 'documents'>): boolean {
  return usePortalNav() && facts.documents === true;
}

export const INCOME_STATES = ['all', 'to-collect', 'collected', 'to-issue', 'written-off', 'reversed'] as const;
export type IncomeState = (typeof INCOME_STATES)[number];

export interface IncomeFilters {
  state: IncomeState;
  q?: string | undefined;
  customerId?: string | undefined;
  projectId?: string | undefined;
  currency?: Currency | undefined;
  from?: string | undefined;
  to?: string | undefined;
  docType?: IncomeDocType | undefined;
  external?: true | undefined;
  late?: true | undefined;
  notSent?: true | undefined;
  /** MUT-2799: the documents without an allocation number, instead of the list. */
  noNumber?: true | undefined;
}

const STATE_OF: Partial<Record<NonNullable<IncomePageSearch['state']>, IncomeState>> = {
  'to-collect': 'to-collect', unpaid: 'to-collect', overdue: 'to-collect', collected: 'collected', paid: 'collected', 'to-issue': 'to-issue', 'written-off': 'written-off', reversed: 'reversed',
};

/** The filters an address asks for. The old views, chips and drawers (`?view=received`, `?state=overdue`, `?writtenOff=1`) name the state they became. */
export function incomeFiltersOf(search: IncomePageSearch): IncomeFilters {
  const late = search.late || search.state === 'overdue' ? (true as const) : undefined;
  const fromView: IncomeState = search.writtenOff ? 'written-off' : search.view === 'to-issue' ? 'to-issue' : search.status === 'SETTLED' ? 'collected' : search.view === 'owed' || search.status === 'OPEN' || late ? 'to-collect' : search.view === 'received' ? 'collected' : 'all';
  const state = (search.state && STATE_OF[search.state]) ?? fromView;
  const month = search.month ? monthBounds(search.month) : undefined;
  // To issue has no type, project or other program to choose; late is money to collect.
  // MUT-2761: Reversed is the payments list, which narrows by customer, matter and dates alone.
  const reversed = state === 'reversed';
  const plain = state !== 'to-issue' && !reversed;
  return {
    state,
    q: reversed ? undefined : search.q,
    customerId: search.customerId,
    from: search.from ?? search.receivedFrom ?? month?.from,
    to: search.to ?? search.receivedTo ?? month?.to,
    currency: plain ? search.currency : undefined,
    projectId: plain || reversed ? search.projectId : undefined,
    docType: plain ? (search.docType ?? (search.notes ? 'DELIVERY_NOTE' : undefined)) : undefined,
    external: plain ? search.external : undefined,
    late: state === 'to-collect' ? late : undefined,
    notSent: plain && !search.external ? search.notSent : undefined,
    noNumber: plain ? search.noNumber : undefined,
  };
}

/** The address of a set of filters: always the page's own, whatever link brought the person in. */
export function incomeSearchOf({ state, ...filters }: IncomeFilters): IncomePageSearch {
  return Object.fromEntries(Object.entries({ view: 'documents', state: state === 'all' ? undefined : state, ...filters }).filter(([, v]) => v !== undefined)) as IncomePageSearch;
}

export const incomeNarrowed = ({ state: _state, ...rest }: IncomeFilters): boolean => Object.values(rest).some((v) => v !== undefined); // eslint-disable-line @typescript-eslint/no-unused-vars

const SERVER_STATE = { all: undefined, 'to-collect': 'unpaid', collected: 'paid', 'to-issue': 'to-issue', 'written-off': 'written-off', reversed: undefined } as const;

/** `GET /v1/income/amounts` for the filters; the export sends the same. */
export function incomeQueryOf({ state, external, late, notSent, noNumber: _noNumber, ...rest }: IncomeFilters) { // eslint-disable-line @typescript-eslint/no-unused-vars
  const query = { ...rest, state: late ? ('overdue' as const) : SERVER_STATE[state], source: external ? ('external' as const) : undefined, notSent: notSent ? ('true' as const) : undefined };
  return Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined)) as { [K in keyof typeof query]?: NonNullable<(typeof query)[K]> };
}

export interface IncomeListRow extends IncomeDocumentRow {
  /** One Owed may be two rows (what was collected, what was written off), so the state is in the key. */
  key: string;
  kind: 'document' | 'owed' | 'received';
  customerId: string | null;
  /** A delivery note no invoice bills yet. */
  toInvoice: boolean;
  /** MUT-2568: a delivery note marked not for invoice. */
  notForInvoice: boolean;
  /** Issued in another program: its type (null when unknown) and number. */
  external: { docType: string | null; number: string; papers?: number | undefined } | null;
  creditNotes: { id: string; number: string; amount: string }[];
  /** The Owed whose write-off Undo takes back. */
  writtenOff: string | null;
}

export function incomeListRow(item: IncomeAmountItem, words: { today: string; walkIn: string; noClient: string }): IncomeListRow {
  if (item.source !== 'document') {
    return {
      ...entryRow(item, words.today, words.noClient),
      key: `${item.source}:${item.id}:${item.state}`,
      kind: item.source,
      customerId: item.customerId,
      toInvoice: false,
      notForInvoice: false,
      external: item.external ? { docType: item.external.docType, number: item.external.number, papers: item.external.papers } : null,
      creditNotes: [],
      writtenOff: item.writtenOff?.receivableId ?? null,
    };
  }
  const row = incomeRow(item.document, words.today, words.walkIn);
  // The document of a written-off amount still reads open: nothing more is asked for it.
  const off = item.writtenOff ? { word: 'WRITTEN_OFF' as const, chip: null, left: null } : {};
  return {
    ...row,
    ...off,
    key: `document:${row.id}`,
    kind: 'document',
    customerId: item.document.customerId,
    toInvoice: item.toInvoice === true,
    notForInvoice: item.notForInvoice === true,
    external: null,
    creditNotes: (item.creditNotes ?? []).map((n) => ({ id: n.id, number: n.displayNumber, amount: n.amount })),
    writtenOff: item.writtenOff?.receivableId ?? null,
  };
}

/** The state word a calm row says: the page's own words, so a row and its tab read the same. */
export function incomeWordKey(row: Pick<IncomeListRow, 'word' | 'toInvoice'> & { notForInvoice?: boolean }): string {
  if (row.notForInvoice) return 'hosted.documentsDue.notForInvoice';
  if (row.toInvoice) return 'hosted.moneyPages.toIssue';
  if (row.word === 'UNPAID') return 'hosted.moneyPages.toCollectState';
  if (row.word === 'PAID') return 'hosted.moneyPages.collected';
  if (row.word === 'WRITTEN_OFF') return 'hosted.moneyPages.writtenOff';
  return `hosted.issue.state.${row.word}`;
}
