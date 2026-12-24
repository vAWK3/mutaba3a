import { foldText } from '../../../lib/text/searchFold';
import type { ChequeRow, Currency } from '../../api/client';
import { addDays } from '../../data/billRules';
import { sumsByCurrency } from '../../components/cheques/toClear';

/** MUT-2549: the Cheques page's address, filters and totals. Pure; the server's states are only grouped, never re-decided. */

export const CHEQUE_LISTS = ['from', 'to'] as const;
export type ChequeList = (typeof CHEQUE_LISTS)[number];

export const CHEQUE_FILTER_STATES = ['in-hand', 'deposited', 'cleared', 'returned'] as const;
export type ChequeFilterState = (typeof CHEQUE_FILTER_STATES)[number];

export interface ChequesSearch {
  /** `to`: the cheques to suppliers; absent: from customers. */
  list?: 'to';
  state?: ChequeFilterState;
  q?: string;
  dueFrom?: string;
  dueTo?: string;
  /** The open record. */
  cheque?: string;
  /** Add cheque is open. */
  add?: true;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseCheques(raw: Record<string, unknown>): ChequesSearch {
  const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : undefined);
  const day = (v: unknown) => (typeof v === 'string' && DAY.test(v) ? v : undefined);
  const state = CHEQUE_FILTER_STATES.find((s) => s === raw.state);
  const q = text(raw.q);
  const dueFrom = day(raw.dueFrom);
  const dueTo = day(raw.dueTo);
  const cheque = typeof raw.cheque === 'string' && UUID.test(raw.cheque) ? raw.cheque : undefined;
  return {
    ...(raw.list === 'to' ? { list: 'to' as const } : {}),
    ...(state ? { state } : {}),
    ...(q ? { q } : {}),
    ...(dueFrom ? { dueFrom } : {}),
    ...(dueTo ? { dueTo } : {}),
    ...(cheque ? { cheque } : {}),
    ...(raw.add === true || raw.add === 1 || raw.add === '1' ? { add: true as const } : {}),
  };
}

export function filterStateOf(row: Pick<ChequeRow, 'state'>): ChequeFilterState {
  switch (row.state) {
    case 'DEPOSITED':
      return 'deposited';
    case 'CLEARED':
      return 'cleared';
    case 'BOUNCED':
    case 'RETURNED':
      return 'returned';
    default:
      return 'in-hand';
  }
}

/** Where a cheque's money sits: the bill, the expense or the received payment it belongs to. */
export function chequeOpensTarget(profileId: string, opens: NonNullable<ChequeRow['opens']>) {
  if (opens.kind === 'BILL') return { to: `/p/${profileId}/expenses`, search: { view: 'bills', bill: opens.id } };
  if (opens.kind === 'EXPENSE') return { to: `/p/${profileId}/expenses`, search: { view: 'receipts', expense: opens.id } };
  return { to: `/p/${profileId}/owed`, search: { view: 'received', payment: opens.id } };
}

/** The list's word for a state: the four the page filters by, "Handed over" for a cheque to a supplier still out. */
export function chequeStateKey(row: Pick<ChequeRow, 'state'>): string {
  if (row.state === 'ISSUED') return 'hosted.cheques.state.ISSUED';
  return `hosted.chequesPage.state.${filterStateOf(row)}`;
}

/** The other side's name as the lists show it. */
export const chequeName = (row: ChequeRow): string => row.counterparty?.name ?? row.drawerName ?? row.payeeName ?? '—';

export function filterCheques(rows: readonly ChequeRow[], search: ChequesSearch): ChequeRow[] {
  // MUT-2546: any spelling and any digits, as the search at the top; "8,300" finds 8300.00
  const needle = foldText(search.q ?? '');
  const amount = /^[\d.,]+$/.test(needle) ? needle.replace(/,/g, '') : null;
  return rows.filter(
    (r) =>
      (!search.state || filterStateOf(r) === search.state) &&
      (!search.dueFrom || r.maturityOn >= search.dueFrom) &&
      (!search.dueTo || r.maturityOn <= search.dueTo) &&
      (!needle || [chequeName(r), r.drawerName, r.payeeName, r.number].some((v) => !!v && foldText(v).includes(needle)) || (amount !== null && r.amount.includes(amount))),
  );
}

/** Still to clear first, soonest due first; then the settled ones, latest due first. */
export function orderCheques(rows: readonly ChequeRow[]): ChequeRow[] {
  return [...rows].sort((a, b) => (a.toClear === b.toClear ? 0 : a.toClear ? -1 : 1) || (a.toClear ? a.maturityOn.localeCompare(b.maturityOn) : b.maturityOn.localeCompare(a.maturityOn)));
}

const DUE_WEEK_DAYS = 7;

/** Per currency, never summed across: what is still in hand, and what is to clear and dated up to a week from today. */
export function chequeTotals(rows: readonly ChequeRow[], today: string): { inHand: { currency: Currency; amount: string }[]; dueThisWeek: { currency: Currency; amount: string }[] } {
  const week = addDays(today, DUE_WEEK_DAYS);
  return {
    inHand: sumsByCurrency(rows.filter((r) => r.state === 'IN_HAND')),
    dueThisWeek: sumsByCurrency(rows.filter((r) => r.toClear && r.maturityOn <= week)),
  };
}
