import { parseAmountInput } from '../../lib/utils';
import { withheldMinorOf } from '../components/withholding';
import { minorToDecimal } from '../format/currencies';
import { minorStringToDecimal } from '../format/minor';
import type { Receivable, StatementChoicesRequest, StatementRead, StatementTransaction, StatementUndecidedRow } from '../api/client';

/**
 * MUT-793 (epic MUT-790): the review table's rules, pure. A statement's rows come from the server with a suggestion and
 * the person's stored choice (which wins). Rows sit in the section their *suggestion* puts them in, so changing a choice
 * never moves a row; the footer counts what the choices (else the suggestions) will write. The server decides
 * everything that is money (Confirm uses the same choice-else-suggestion rule); this only says what to show and send.
 */

export type StatementChoiceKind = 'EXPENSE' | 'INCOME' | 'LINK' | 'SKIP';
export type StatementSection = 'decide' | 'add' | 'inBooks' | 'skipped';
export const SECTION_ORDER: readonly StatementSection[] = ['decide', 'add', 'inBooks', 'skipped'];

type Decided = StatementTransaction | StatementUndecidedRow;

export interface ReviewRow {
  rowKey: string;
  page: number;
  date: string;
  description: string;
  /** Unsigned, minor units, as a decimal string. */
  amountMinor: string;
  currency: StatementTransaction['currency'];
  original: StatementTransaction['original'];
  /** Money in (true), out (false), or not read (null: the row is in To decide). */
  moneyIn: boolean | null;
  undecided: boolean;
  suggestion: Decided['suggestion'];
  matches: Decided['matches'];
  choice: Decided['choice'];
  /** MUT-1358: another of the person's profiles where this vendor was filed (their own history), or null. */
  suggestedProfileId: string | null;
  /** MUT-2768: why that profile. */
  suggestedProfile?: Decided['suggestedProfile'];
  /** MUT-1391: on what Claude sent, the profile the row goes to now; null: the person chooses one. Absent on an uploaded statement. */
  profileId?: string | null;
  /** MUT-2558: on a confirmed statement, the payment a money-in row is. */
  payment?: Decided['payment'];
}

export function rowsOf(read: StatementRead): ReviewRow[] {
  const reading = read.reading;
  if (!reading) return [];
  const signed = reading.transactions.map((t): ReviewRow => ({
    rowKey: t.rowKey,
    page: t.page,
    date: t.date,
    description: t.description,
    amountMinor: t.amountMinor.replace(/^-/, ''),
    currency: t.currency,
    original: t.original,
    moneyIn: !t.amountMinor.startsWith('-'),
    undecided: false,
    suggestion: t.suggestion,
    matches: t.matches,
    choice: t.choice,
    suggestedProfileId: t.suggestedProfileId ?? null,
    ...(t.suggestedProfile ? { suggestedProfile: t.suggestedProfile } : {}),
    ...(t.profileId !== undefined ? { profileId: t.profileId } : {}),
    ...(t.payment ? { payment: t.payment } : {}),
  }));
  const unsigned = reading.undecided.map((u): ReviewRow => ({
    rowKey: u.rowKey,
    page: u.page,
    date: u.date,
    description: u.description,
    amountMinor: u.amountMinor,
    currency: u.currency,
    original: null,
    moneyIn: null,
    undecided: true,
    suggestion: u.suggestion,
    matches: u.matches,
    choice: u.choice,
    suggestedProfileId: u.suggestedProfileId ?? null,
    ...(u.suggestedProfile ? { suggestedProfile: u.suggestedProfile } : {}),
    ...(u.payment ? { payment: u.payment } : {}),
  }));
  return [...unsigned, ...signed];
}

/** MUT-2558: the suggestion is a guess the person settles: which payment, a row another statement probably brought, or a refund no expense was found for. */
function asks({ suggestion }: ReviewRow): boolean {
  return suggestion.reason === 'choose' || suggestion.probable === true || (suggestion.reason === 'refund' && suggestion.choice === 'EXPENSE' && !suggestion.refundOf);
}

/** MUT-2558: the matches Link may point at: a payment for money in, an expense or a receipt for money out. */
export function linkable(row: ReviewRow): ReviewRow['matches'] {
  return row.matches.filter((m) => (m.kind === 'payment') === (row.moneyIn !== false));
}

/** MUT-2558: several payments fit and none is chosen yet: the row lists them, and Link alone would pick one for the person. */
export function choosesPayment(row: ReviewRow): boolean {
  return effectiveChoice(row) === 'SKIP' && !row.choice?.choice && linkable(row).some((m) => m.kind === 'payment');
}

export function sectionOf(row: ReviewRow): StatementSection {
  if (row.undecided || asks(row)) return 'decide';
  // MUT-1391: no profile was suggested. It stays here once one is chosen, as every row stays in its section.
  if (row.profileId !== undefined && row.suggestedProfileId === null && row.suggestion.choice === 'EXPENSE') return 'decide';
  if (row.suggestion.choice === 'LINK') return 'inBooks';
  if (row.suggestion.choice === 'SKIP') return 'skipped';
  return 'add';
}

export function groupRows(rows: readonly ReviewRow[]): Record<StatementSection, ReviewRow[]> {
  const groups: Record<StatementSection, ReviewRow[]> = { decide: [], add: [], inBooks: [], skipped: [] };
  for (const row of rows) groups[sectionOf(row)].push(row);
  return groups;
}

/** What the row will be: the person's choice, else the suggestion. A row with no sign read is Skip until one is chosen. */
export function effectiveChoice(row: ReviewRow): StatementChoiceKind {
  return row.choice?.choice ?? row.suggestion.choice;
}

/** The entry a Link row points at: the chosen one, else the suggested one. */
export function effectiveLink(row: ReviewRow): string | null {
  return (row.choice?.choice ? row.choice.link : row.suggestion.link)?.id ?? null;
}

/** MUT-1831: the entry a Link row points at with its kind (an expense, or a To-review receipt): as `effectiveLink`, else the best match. */
export function linkTargetOf(row: ReviewRow, id: string | null = effectiveLink(row)): { kind: 'expense' | 'receipt' | 'payment'; id: string } | null {
  const match = id ? row.matches.find((m) => m.id === id) : linkable(row)[0];
  if (match) return { kind: match.kind, id: match.id };
  const link = row.choice?.choice ? row.choice.link : row.suggestion.link;
  return link && (!id || link.id === id) ? { kind: link.kind, id: link.id } : null;
}

/** MUT-1358: the profile the row goes to: the person's choice, else the profile the statement was uploaded in. MUT-1391: '' while a row Claude sent has none. */
export function targetOf(row: ReviewRow, uploadProfileId: string): string {
  if (row.profileId !== undefined) return row.profileId ?? '';
  return row.choice?.targetProfileId ?? uploadProfileId;
}

/** Mirrors the server's Confirm: the stored category, else the suggestion's when it suggested an expense. */
export function effectiveCategory(row: ReviewRow): string | null {
  return row.choice?.categoryId ?? (row.suggestion.choice === 'EXPENSE' ? row.suggestion.categoryId ?? null : null);
}

export function effectiveClient(row: ReviewRow): string | null {
  return row.choice?.customerId ?? (row.suggestion.choice === 'INCOME' ? row.suggestion.customerId ?? null : null);
}

/**
 * MUT-1829 (ADR-536): is the value the row shows for `field` still the one the AI chose? False once the person changed it:
 * their choice names another category or entry, another kind of row, or (vendor) their own description. Each field goes alone.
 */
export function isAiValue(row: ReviewRow, field: 'vendor' | 'category' | 'link'): boolean {
  const s = row.suggestion;
  if (!s.ai?.includes(field)) return false;
  if (field === 'vendor') return !row.choice?.description || row.choice.description === row.description;
  if (effectiveChoice(row) !== s.choice) return false;
  if (field === 'category') return effectiveCategory(row) === (s.categoryId ?? null);
  return effectiveLink(row) === (s.link?.id ?? null);
}

/** MUT-1391: a row Claude sent that is to be written and has no profile yet: Confirm waits for it. */
export function lacksProfile(row: ReviewRow): boolean {
  return row.profileId === null && effectiveChoice(row) !== 'SKIP';
}

/** MUT-2558: money in linked to a payment that is no longer there to link: Confirm refuses it until the person chooses again. */
function lostPayment(row: ReviewRow): boolean {
  return row.moneyIn !== false && effectiveChoice(row) === 'LINK' && !row.matches.some((m) => m.id === effectiveLink(row));
}

/** An undecided or guessed row without a stored choice, one with no profile, or one whose payment is gone, still waits for the person. */
export function waitsForDecision(row: ReviewRow): boolean {
  return ((row.undecided || asks(row)) && !row.choice?.choice) || lacksProfile(row) || lostPayment(row);
}

/** The usual rates a client withholds at, to tell which of several open amounts a short payment is for. */
const USUAL_RATES = ['5', '10'] as const;

/**
 * MUT-2763: the owed amount a money-in row falls short of, and by how much. None when an open amount is exactly the row's
 * (that is what it pays), or when several are more and not exactly one is short by a usual rate: a guess there would
 * close the wrong one. Only an entry of a `workable` origin is paid here; any other counts when it is exactly the row's.
 */
export function shortEntryFor(row: Pick<ReviewRow, 'amountMinor' | 'currency'>, open: readonly Receivable[], workable: readonly Receivable['origin'][]): { receivable: Receivable; short: string } | null {
  const paid = parseAmountInput(minorStringToDecimal(row.amountMinor, row.currency), { currency: row.currency }) ?? 0;
  const entries = open.flatMap((receivable) => {
    const outstanding = receivable.currency === row.currency ? parseAmountInput(receivable.outstanding, { currency: row.currency }) : null;
    return outstanding === null ? [] : [{ receivable, outstanding, short: outstanding - paid }];
  });
  if (paid <= 0 || entries.some((e) => e.short === 0)) return null;
  const more = entries.filter((e) => e.short > 0 && workable.includes(e.receivable.origin));
  const fits = more.length > 1 ? more.filter((e) => USUAL_RATES.some((rate) => withheldMinorOf(e.outstanding, rate) === e.short)) : more;
  const [only] = fits;
  return only && fits.length === 1 ? { receivable: only.receivable, short: minorToDecimal(only.short, row.currency) } : null;
}

export interface ReviewCounts {
  expenses: number;
  income: number;
  linked: number;
  skipped: number;
}

export function countsOf(rows: readonly ReviewRow[]): ReviewCounts {
  const counts: ReviewCounts = { expenses: 0, income: 0, linked: 0, skipped: 0 };
  for (const row of rows) {
    const choice = effectiveChoice(row);
    if (choice === 'EXPENSE') counts.expenses += 1;
    else if (choice === 'INCOME') counts.income += 1;
    else if (choice === 'LINK') counts.linked += 1;
    else counts.skipped += 1;
  }
  return counts;
}

/** MUT-1358: the same counts per profile the rows go to, in the order of `profileIds` (profiles with no row are left out). */
export function countsByProfile(rows: readonly ReviewRow[], uploadProfileId: string, profileIds: readonly string[]): Array<{ profileId: string; counts: ReviewCounts }> {
  return profileIds.flatMap((profileId) => {
    const mine = rows.filter((r) => targetOf(r, uploadProfileId) === profileId);
    return mine.length > 0 ? [{ profileId, counts: countsOf(mine) }] : [];
  });
}

export interface ChoiceOptions {
  expense: boolean;
  income: boolean;
  link: boolean;
  skip: true;
}

/** Which choices the row's own money direction allows (the server checks the same rules). */
export function optionsOf(row: ReviewRow, profileHasIncome: boolean): ChoiceOptions {
  return {
    expense: true,
    income: profileHasIncome && row.moneyIn !== false,
    // Several payments and none chosen: the row's own list links one, never this.
    link: linkable(row).length > 0 && !(choosesPayment(row) && linkable(row).length > 1),
    skip: true,
  };
}

type ChoiceItem = StatementChoicesRequest['choices'][number];

/** The request item that sets `choice` on a row, carrying what the choice needs (the sign for a row not read, the best match for Link). */
export function itemFor(row: ReviewRow, choice: StatementChoiceKind): ChoiceItem {
  const item: ChoiceItem = { rowKey: row.rowKey, choice };
  // MUT-1358: a choice replaces the stored one whole, so the row keeps its profile.
  const target = row.profileId ?? row.choice?.targetProfileId;
  if (target) item.targetProfileId = target;
  if (row.undecided && choice === 'EXPENSE') item.sign = 'OUT';
  if (row.undecided && (choice === 'INCOME' || choice === 'LINK')) item.sign = 'IN';
  if (choice === 'LINK') {
    const link = linkTargetOf(row);
    if (link) item.linkTo = link;
  }
  if (choice === 'EXPENSE') {
    const category = effectiveCategory(row);
    if (category) item.categoryId = category;
  }
  if (choice === 'INCOME') {
    const client = effectiveClient(row);
    if (client) item.customerId = client;
  }
  return item;
}

/**
 * MUT-1358: the request item that sends a row to `profileId` (the upload's own sends it back). The profile alone: the
 * server works the row out again against that profile (its category, client and matches are the profile's own).
 */
export function moveItem(row: ReviewRow, profileId: string): ChoiceItem {
  const item: ChoiceItem = { rowKey: row.rowKey, targetProfileId: profileId };
  if (row.undecided && row.choice?.sign) item.sign = row.choice.sign;
  return item;
}

/** The request item that changes only the field a row's current choice carries (category, client, link, description or date). */
export function patchItem(row: ReviewRow, patch: Partial<Pick<ChoiceItem, 'categoryId' | 'customerId' | 'linkTo' | 'description' | 'occurredOn'>>): ChoiceItem {
  const choice = effectiveChoice(row);
  const base = itemFor(row, choice);
  const stored = row.choice;
  if (stored?.description) base.description = stored.description;
  if (stored?.occurredOn) base.occurredOn = stored.occurredOn;
  return { ...base, ...patch };
}

/** The stored choice as the client shows it the moment the change is made, before the server answers. */
export function applyOptimistic(read: StatementRead, items: readonly ChoiceItem[], at: string): StatementRead {
  if (!read.reading) return read;
  const byKey = new Map(items.map((i) => [i.rowKey, i] as const));
  const next = (row: Decided): Decided['choice'] => {
    const item = byKey.get(row.rowKey);
    if (!item) return row.choice;
    if (item.choice === null) return null;
    if (item.choice === undefined) {
      // A profile alone (MUT-1358): the row keeps no choice of its own until the server works it out for that profile.
      return { choice: null, categoryId: null, customerId: null, link: null, description: null, occurredOn: null, sign: item.sign ?? row.choice?.sign ?? null, targetProfileId: item.targetProfileId ?? null, updatedAt: at };
    }
    return {
      choice: item.choice,
      categoryId: item.categoryId ?? null,
      customerId: item.customerId ?? null,
      link: item.linkTo ?? null,
      description: item.description ?? null,
      occurredOn: item.occurredOn ?? null,
      sign: item.sign ?? row.choice?.sign ?? null,
      targetProfileId: item.targetProfileId ?? null,
      updatedAt: at,
    };
  };
  return {
    ...read,
    reading: {
      ...read.reading,
      transactions: read.reading.transactions.map((t) => {
        const target = byKey.get(t.rowKey)?.targetProfileId;
        return { ...t, choice: next(t), ...(t.profileId !== undefined && target ? { profileId: target } : {}) };
      }),
      undecided: read.reading.undecided.map((u) => ({ ...u, choice: next(u) })),
    },
  };
}

/** What the statement says its section totals are, against the rows read: the first mismatch, or null. */
export function totalMismatch(read: StatementRead): { read: string; printed: string; currency: StatementTransaction['currency'] } | null {
  const bad = read.reading?.checks.find((c) => !c.matches);
  return bad ? { read: bad.readMinor, printed: bad.printedMinor, currency: bad.currency ?? read.reading?.currency ?? 'ILS' } : null;
}

export type FailureKey = 'unreadable' | 'too_large' | 'too_many_rows' | 'generic';

export function failureKeyOf(failReason: string | null): FailureKey {
  if (failReason === 'unreadable' || failReason === 'too_large' || failReason === 'too_many_rows') return failReason;
  return 'generic';
}
