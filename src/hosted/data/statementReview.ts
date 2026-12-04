import { currencyExponent } from '../../lib/utils';
import type { StatementChoicesRequest, StatementRead, StatementTransaction, StatementUndecidedRow } from '../api/client';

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
  }));
  return [...unsigned, ...signed];
}

export function sectionOf(row: ReviewRow): StatementSection {
  if (row.undecided) return 'decide';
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

/** The expense a Link row points at: the chosen one, else the suggested one, else the best match. */
export function effectiveLink(row: ReviewRow): string | null {
  return (row.choice ? row.choice.link : row.suggestion.link)?.id ?? null;
}

/** Mirrors the server's Confirm: the stored category, else the suggestion's when it suggested an expense. */
export function effectiveCategory(row: ReviewRow): string | null {
  return row.choice?.categoryId ?? (row.suggestion.choice === 'EXPENSE' ? row.suggestion.categoryId ?? null : null);
}

export function effectiveClient(row: ReviewRow): string | null {
  return row.choice?.customerId ?? (row.suggestion.choice === 'INCOME' ? row.suggestion.customerId ?? null : null);
}

/** An undecided row without a stored choice still waits for the person. */
export function waitsForDecision(row: ReviewRow): boolean {
  return row.undecided && !row.choice;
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

export interface ChoiceOptions {
  expense: boolean;
  income: boolean;
  link: boolean;
  skip: true;
}

/** Which choices the row's own money direction allows (the server checks the same rules). */
export function optionsOf(row: ReviewRow, profileHasIncome: boolean): ChoiceOptions {
  const outOrUnknown = row.moneyIn !== true;
  return {
    expense: true,
    income: profileHasIncome && row.moneyIn !== false,
    link: outOrUnknown && row.moneyIn === false && row.matches.length > 0,
    skip: true,
  };
}

type ChoiceItem = StatementChoicesRequest['choices'][number];

/** The request item that sets `choice` on a row, carrying what the choice needs (the sign for a row not read, the best match for Link). */
export function itemFor(row: ReviewRow, choice: StatementChoiceKind): ChoiceItem {
  const item: ChoiceItem = { rowKey: row.rowKey, choice };
  if (row.undecided && choice === 'EXPENSE') item.sign = 'OUT';
  if (row.undecided && choice === 'INCOME') item.sign = 'IN';
  if (choice === 'LINK') {
    const link = effectiveLink(row) ?? row.matches[0]?.id;
    if (link) item.linkTo = { kind: 'expense', id: link };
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
    return {
      choice: item.choice,
      categoryId: item.categoryId ?? null,
      customerId: item.customerId ?? null,
      link: item.linkTo ?? null,
      description: item.description ?? null,
      occurredOn: item.occurredOn ?? null,
      sign: item.sign ?? row.choice?.sign ?? null,
      updatedAt: at,
    };
  };
  return {
    ...read,
    reading: {
      ...read.reading,
      transactions: read.reading.transactions.map((t) => ({ ...t, choice: next(t) })),
      undecided: read.reading.undecided.map((u) => ({ ...u, choice: next(u) })),
    },
  };
}

/** What the statement says its section totals are, against the rows read: the first mismatch, or null. */
export function totalMismatch(read: StatementRead): { read: string; printed: string } | null {
  const bad = read.reading?.checks.find((c) => !c.matches);
  return bad ? { read: bad.readMinor, printed: bad.printedMinor } : null;
}

export type FailureKey = 'unreadable' | 'too_large' | 'too_many_rows' | 'generic';

export function failureKeyOf(failReason: string | null): FailureKey {
  if (failReason === 'unreadable' || failReason === 'too_large' || failReason === 'too_many_rows') return failReason;
  return 'generic';
}

/** A minor-unit string (as the API sends it) as a canonical decimal string; string arithmetic only (hosted-portal.md §7.3). */
export function minorStringToDecimal(minor: string, currency: StatementTransaction['currency'], negative = false): string {
  const exponent = currencyExponent(currency);
  const digits = minor.replace(/^-/, '').replace(/^0+(?=\d)/, '').padStart(exponent + 1, '0');
  const zero = /^0+$/.test(digits);
  const sign = negative && !zero ? '-' : '';
  return exponent === 0 ? `${sign}${digits}` : `${sign}${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}
