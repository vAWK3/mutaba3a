import type { AccountantClientWithStats, Schemas } from '../../api/client';
import { isEnded } from './clientBooksRules';
import { matchClient, type MatchField, type SearchableClient } from './clientSearch';
import { deskStatusOf, type ClientVat } from './vatPeriodRules';
import { daysUntil } from '../../format/dates';

export type { AccountantClientWithStats };
/** One account the accountant created for a customer (GET /v1/accountant/customers). */
export type DeskCustomer = Schemas['ProvisionedCustomerRow'];

/**
 * MUT-768 (accountant channel, DR-2..DR-6): the desk's rows. One row per client book (GET /v1/clients), joined by
 * profile with the accountant's customers (GET /v1/accountant/customers). A customer without a client book still
 * shows, under their own name. The state is the word on the badge; the next action is the row's ONE button.
 *
 * `activating` is the portal's own state (DR-5, B15): the server has no such state. It is the customer ids the person
 * sent to Stripe in the last two minutes, until the list says paid.
 */
export type DeskState = 'await' | 'expired' | 'card' | 'activating' | 'active' | 'ended';
export type DeskFilter = 'all' | 'awaiting' | 'needcard' | 'active';
/**
 * Take card on an unclaimed, unpaid account (ADR-295: the accountant's checkout works only before the claim), New code
 * on a locked code, Resend link once it expired. Once claimed the customer pays at the end of their own setup.
 */
export type NextAction = 'newCode' | 'resend' | 'takeCard';

export interface DeskRow {
  /** The profile id, or the customer's user id when they have no client book. */
  key: string;
  client: AccountantClientWithStats | null;
  customer: DeskCustomer | null;
  state: DeskState;
  /** The business: the client book's name, else the customer's profile, else their own name. */
  name: string;
  /** MUT-2861: the business's names per language, for what the screen shows. */
  names?: AccountantClientWithStats['names'];
  ownerName: string | null;
  email: string | null;
}

function customerState(customer: DeskCustomer, activating: ReadonlySet<string>): DeskState {
  switch (customer.state) {
    case 'awaiting_claim':
    case 'code_locked':
      return !customer.paid && activating.has(customer.userId) ? 'activating' : 'await';
    case 'link_expired':
      return 'expired';
    case 'claimed':
      // MUT-1353 (ADR-469): a trial the accountant gave covers the customer, so no card is due.
      if (customer.paid || customer.trial) return 'active';
      return activating.has(customer.userId) ? 'activating' : 'card';
  }
}

export function buildDeskRows(clients: readonly AccountantClientWithStats[], customers: readonly DeskCustomer[], activating: ReadonlySet<string>): DeskRow[] {
  const byProfile = new Map(customers.flatMap((c) => (c.profile ? [[c.profile.id, c] as const] : [])));
  const joined = new Set<string>();
  const rows: DeskRow[] = clients.map((client) => {
    const customer = byProfile.get(client.profileId) ?? null;
    if (customer) joined.add(customer.userId);
    // An ended share wins: setup actions on a book the accountant can no longer open would only fail.
    const state: DeskState = isEnded(client) ? 'ended' : customer ? customerState(customer, activating) : 'active';
    return { key: client.profileId, client, customer, state, name: client.name, names: client.names, ownerName: client.ownerName ?? customer?.displayName ?? null, email: customer?.email ?? null };
  });
  for (const customer of customers) {
    if (joined.has(customer.userId)) continue;
    rows.push({ key: customer.userId, client: null, customer, state: customerState(customer, activating), name: customer.profile?.name ?? customer.displayName, ownerName: customer.displayName, email: customer.email });
  }
  return rows;
}

/** `takesCard` (MUT-2630): false while plans are bought per business, where the server takes no card for the whole person. */
export function nextActionOf(row: Pick<DeskRow, 'state' | 'customer'>, takesCard = true): NextAction | null {
  if (row.state === 'expired') return 'resend';
  if (row.state !== 'await' || !row.customer) return null;
  if (row.customer.state === 'code_locked') return 'newCode';
  // MUT-1353 (Basel Q2): no Take card while a trial runs; the client pays from their own Billing before it ends.
  return !takesCard || row.customer.paid || row.customer.trial ? null : 'takeCard';
}

/**
 * MUT-2543: the setup still open for a client the accountant created, whatever covers them: a trial or a paid plan
 * hides Take card, never the link, the code and the email of someone who hasn't signed in. Once they have, only a trial's
 * length is left (the server refuses the rest, CUSTOMER_CLAIMED). The drawer holds the others.
 */
export type SetupAction = NextAction | 'trialLength';
export function setupActionOf(row: Pick<DeskRow, 'state' | 'customer'>, takesCard = true): SetupAction | null {
  const next = nextActionOf(row, takesCard);
  if (next || !row.customer || row.state === 'ended') return next;
  if (row.customer.state === 'code_locked') return 'newCode';
  if (row.customer.state !== 'claimed') return 'resend';
  return row.customer.trial?.changeable ? 'trialLength' : null;
}

/** The Customer drawer's Take card: the server takes it only while unclaimed (ADR-295) and unpaid. */
export function canTakeCardFor(row: Pick<DeskRow, 'state' | 'customer'>, takesCard = true): boolean {
  return Boolean(takesCard && row.customer && row.customer.state !== 'claimed' && !row.customer.paid && !row.customer.trial && row.state !== 'ended');
}

// ---- MUT-1353 (epic MUT-1351, ADR-469): the accountant's trial on the desk --------------------------------------------

export type DeskTrial = NonNullable<DeskCustomer['trial']>;
/** The desk turns a trial butter this close to its last day: the accountant's cue to call the client. */
export const TRIAL_ENDS_SOON_DAYS = 7;

/** "Trial until <date>", or "Trial ends in N days" (butter) within the last week; null without a trial. */
export function trialBadgeOf(trial: DeskTrial | null | undefined, today: string): { kind: 'until' | 'soon'; daysLeft: number } | null {
  if (!trial) return null;
  const daysLeft = daysUntil(today, trial.lastDay);
  if (daysLeft < 0) return null;
  return { kind: daysLeft <= TRIAL_ENDS_SOON_DAYS ? 'soon' : 'until', daysLeft };
}

const AWAITING: ReadonlySet<DeskState> = new Set(['await', 'expired']);
/** Activating stays under Active: a row mid-payment must not vanish from the list. */
const ACTIVE: ReadonlySet<DeskState> = new Set(['active', 'activating']);

export function matchesDeskFilter(row: Pick<DeskRow, 'state'>, filter: DeskFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'awaiting':
      return AWAITING.has(row.state);
    case 'needcard':
      return row.state === 'card';
    case 'active':
      return ACTIVE.has(row.state);
  }
}

export function filterCounts(rows: readonly Pick<DeskRow, 'state'>[]): Record<DeskFilter, number> {
  const count = (filter: DeskFilter) => rows.filter((row) => matchesDeskFilter(row, filter)).length;
  return { all: count('all'), awaiting: count('awaiting'), needcard: count('needcard'), active: count('active') };
}

/**
 * MUT-1408: which field of the row matches the query (the shared fold: case, Arabic and Hebrew letter variants, digits),
 * or null. A row with no client book is searched by its business, owner and email only.
 */
export function matchDeskRow(row: Pick<DeskRow, 'name' | 'ownerName' | 'email' | 'client'>, query: string): MatchField | null {
  if (row.client) {
    const client = row.client as SearchableClient;
    return matchClient({ ...client, name: row.name, ownerName: row.ownerName, ownerEmail: client.ownerEmail ?? row.email }, query);
  }
  return matchClient({ name: row.name, ownerName: row.ownerName, ownerEmail: row.email }, query);
}

/** The business, the owner, the email or any identifier contains the query. */
export function matchesDeskRow(row: Pick<DeskRow, 'name' | 'ownerName' | 'email' | 'client'>, query: string): boolean {
  return matchDeskRow(row, query) !== null;
}

// ---- Desk v2 (MUT-762): urgency, edge and the one pill ----------------------------------------------------------------

const DAY_MS = 86_400_000;
/** A filing day this close is "due soon". */
const DUE_SOON_DAYS = 7;

/** Whole days from today to the filing day: negative once past, null where none is stated. */
export function dueInDays(due: string | null, now: Date): number | null {
  if (due === null) return null;
  const [y, m, d] = due.split('-').map(Number);
  return Math.round((Date.UTC(y!, m! - 1, d!) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS);
}

export type PillKind = 'late' | 'due' | 'waiting' | 'sent' | 'filed' | 'none';
export interface Pill {
  kind: PillKind;
  /** Days late (positive) or days left; only on `late` and `due`. */
  days: number | null;
}

/** The single most urgent word for a client's VAT period. */
export function pillOf(item: ClientVat | undefined, now: Date): Pill {
  const period = item?.period;
  if (!period) return { kind: 'none', days: null };
  const status = deskStatusOf(period.state);
  if (status === 'sent') return { kind: 'sent', days: null };
  if (status === 'filed') return { kind: 'filed', days: null };
  const left = dueInDays(period.due, now);
  if (left !== null && left < 0 && period.state === 'OPEN') return { kind: 'late', days: -left };
  if (left !== null && left >= 0 && left <= DUE_SOON_DAYS && period.state === 'OPEN') return { kind: 'due', days: left };
  return { kind: 'waiting', days: null };
}

const WAITING_BASE = 50;
const SENT_BASE = 20;
const LATE_BASE = 100;
const SOON_BASE = 40;
const ENDED_SCORE = -1;
const CUSTOMER_ONLY_SCORE = 10;
const CANT_CLAIM_WEIGHT = 4;
const RECEIPT_CAP = 99;

/** How much the accountant is needed on this row: late VAT, due soon, waiting, sent; receipts break ties. Never shown. */
export function urgencyOf(row: DeskRow, item: ClientVat | undefined, now: Date): number {
  if (row.state === 'ended') return ENDED_SCORE;
  if (!row.client) return CUSTOMER_ONLY_SCORE;
  const pill = pillOf(item, now);
  let score = 0;
  if (pill.kind === 'late') score = WAITING_BASE + LATE_BASE + Math.min(pill.days ?? 0, 60);
  else if (pill.kind === 'due') score = WAITING_BASE + SOON_BASE - (pill.days ?? 0);
  else if (pill.kind === 'waiting') score = WAITING_BASE;
  else if (pill.kind === 'sent') score = SENT_BASE;
  return score + (row.client.receiptsCantClaim ?? 0) * CANT_CLAIM_WEIGHT + Math.min(row.client.receiptsSince ?? 0, RECEIPT_CAP);
}

/** Most urgent first; equals by name, so the order never jumps. */
export function sortByUrgency(rows: readonly DeskRow[], items: ReadonlyMap<string, ClientVat> | null, now: Date): DeskRow[] {
  const score = new Map(rows.map((row) => [row.key, urgencyOf(row, row.client ? items?.get(row.client.profileId) : undefined, now)] as const));
  return [...rows].sort((a, b) => score.get(b.key)! - score.get(a.key)! || a.name.localeCompare(b.name));
}

/** MUT-2543: every client that opens, most urgent first: the list a book steps through when it wasn't opened from the desk. */
export function wholeDeskOrder(clients: readonly AccountantClientWithStats[], vat: readonly ClientVat[], now = new Date()): string[] {
  const open = clients.filter((client) => !isEnded(client) && (client as { needsPlan?: boolean }).needsPlan !== true);
  return sortByUrgency(buildDeskRows(open, [], new Set()), new Map(vat.map((item) => [item.profileId, item])), now).map((row) => row.key);
}

export type Edge = 'danger' | 'warning' | 'accent';

/** The coloured edge of the row: late is danger, due soon or receipts that can't claim is warning, sent everything is accent. */
export function edgeOf(row: DeskRow, item: ClientVat | undefined, now: Date): Edge | null {
  if (row.state === 'ended' || !row.client) return null;
  const pill = pillOf(item, now);
  if (pill.kind === 'late') return 'danger';
  if (pill.kind === 'due' || (row.client.receiptsCantClaim ?? 0) > 0) return 'warning';
  return pill.kind === 'sent' ? 'accent' : null;
}
