import { createHash } from 'node:crypto';
import type { Currency } from '../money.js';
import { foldForMatch } from '../receipts/extract/normalize.js';
import { columnOf, columnsOf, isHeader, type Column, type ColumnRole } from './columns.js';
import { statementLines, type Cell, type StatementLine } from './layout.js';
import { currenciesNamed, dateOrderOf, datesIn, moneyIn, resolveDate, toMinor, type DateOrder, type MoneyToken } from './tokens.js';
import type { SectionCheck, StatementKind, StatementReading, StatementTransaction, StatementWindow, UndecidedRow, UnreadableReason, UnreadableRow } from './types.js';

/**
 * MUT-791: a bank or card statement read into its transactions. Pure: no I/O, nothing logged.
 *
 * Only the rows of a statement's tables count: a table starts at a header that names a date column and a money column,
 * and a card's section ends at its printed total. A row inside a table that can't be read is returned with its reason,
 * never dropped (AC2). A statement whose header the reader can't find (a poor scan) is read row by row: any line with a
 * date and money is a row. Each amount keeps its own currency (ADR-004); nothing is converted.
 */

/** A field under this confidence is not read (ADR-220's rule for receipts). */
export const MIN_CONFIDENCE = 0.6;
/** A line this long is prose (terms, interest notes), not a row. */
const PROSE_CHARS = 140;
/** A continuation line (a merchant's city, the end of a long name) is at most this long. */
const CONTINUATION_CHARS = 40;
/** At most this many label-only lines under a header belong to it (wrapped column names). */
const HEADER_LABEL_LINES = 3;

const word = (...words: string[]) =>
  new RegExp(`(?<![\\p{L}])(?:${words.map((w) => foldForMatch(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}])`, 'u');

const TOTAL = word('סה"כ', 'סהכ', 'סך הכל', 'סך הכול', 'total', 'totals', 'المجموع', 'الإجمالي', 'اجمالي', 'المجموع الكلي');
const OPENING = word('יתרה קודמת', 'יתרת פתיחה', 'יתרה מעברה', 'opening balance', 'balance brought forward', 'brought forward', 'previous balance', 'الرصيد السابق', 'الرصيد الافتتاحي', 'رصيد سابق');
const CLOSING = word('יתרת סגירה', 'יתרה לסוף', 'closing balance', 'balance carried forward', 'carried forward', 'الرصيد الختامي', 'الرصيد النهائي');
/** A line about a row's fee or rate, under the row (an Israeli card's foreign purchase prints one). */
const INFO = word('עמלה', 'פ.עמלה', 'fee', 'commission', 'عمولة', 'رسوم');
/** A card row that gives money back. */
const REFUND = word('זיכוי', 'החזר', 'refund', 'credit', 'reversal', 'استرداد', 'إرجاع', 'ارجاع');
const CARD = word('כרטיס', 'ישראכרט', 'מאסטרקארד', 'מאסטרקרד', 'ויזה', 'אמריקן אקספרס', 'דיינרס', 'card', 'visa', 'mastercard', 'بطاقة', 'البطاقة');
const STATEMENT_DATE = word('לתאריך', 'תאריך החיוב', 'מועד החיוב', 'תאריך הדוח', 'תאריך הפקה', 'statement date', 'billing date', 'as of', 'تاريخ الكشف', 'بتاريخ');
const BALANCE_HEADER = word('יתרה', 'היתרה', 'balance', 'الرصيد', 'رصيد');

const TAIL_PATTERNS: readonly RegExp[] = [
  /(?:המסתיים|שמסתיים|מסתיים)\s*(?:בספרות)?\s*[:-]?\s*(\d{4})(?!\d)/u,
  /ending\s*(?:in|with)?\s*[:-]?\s*(\d{4})(?!\d)/iu,
  /المنتهي(?:ة)?\s*(?:بـ|ب)?\s*(\d{4})(?!\d)/u,
  /[*xX•]{2,}\s?-?\s?(\d{4})(?!\d)/u,
  /\*(\d{4})\*/u,
];

const INSTALLMENT_PATTERNS: readonly RegExp[] = [
  /תשלום\s+(\d{1,2})\s+מתוך\s+(\d{1,2})/u,
  /(?:installment|payment)\s+(\d{1,2})\s+(?:of|\/)\s+(\d{1,2})/iu,
  /القسط\s+(\d{1,2})\s+من\s+(\d{1,2})/u,
  /دفعة\s+(\d{1,2})\s+من\s+(\d{1,2})/u,
];

function isZero(raw: string): boolean {
  return /^0*(?:\.0*)?$/.test(raw);
}

/** The money on a text, zeros left out (a "0.00 balance due" line is not an amount). */
function money(text: string): MoneyToken[] {
  return moneyIn(text).filter((m) => !isZero(m.raw));
}

function accountTailOf(lines: readonly StatementLine[]): string | null {
  for (const pattern of TAIL_PATTERNS) {
    for (const line of lines) {
      const match = pattern.exec(line.text);
      if (match?.[1]) return match[1];
    }
  }
  return null;
}

function kindOf(lines: readonly StatementLine[]): StatementKind {
  if (lines.some((l) => isHeader(l) && BALANCE_HEADER.test(l.folded))) return 'bank';
  if (lines.some((l) => CARD.test(l.folded))) return 'card';
  return 'unknown';
}

/** The account's currency: the one the statement names most; null when it names none, or mostly one we don't take. */
function accountCurrencyOf(lines: readonly StatementLine[]): Currency | null {
  const counts = new Map<Currency | 'other', number>();
  for (const line of lines) for (const c of currenciesNamed(line.folded)) counts.set(c, (counts.get(c) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const [top, second] = ranked;
  if (!top || top[0] === 'other' || (second && second[1] === top[1])) return null;
  return top[0];
}

function statementDateOf(lines: readonly StatementLine[], order: DateOrder): string | null {
  for (const line of lines) {
    if (!STATEMENT_DATE.test(line.folded)) continue;
    for (const token of datesIn(line.text)) {
      if (token.year === null) continue;
      const date = resolveDate(token, order, null);
      if (date) return date;
    }
  }
  // Else the latest full date a total line prints (a card prints its billing date on each section's total).
  const fromTotals = lines
    .filter((l) => TOTAL.test(l.folded))
    .flatMap((l) => datesIn(l.text).filter((t) => t.year !== null).map((t) => resolveDate(t, order, null)))
    .filter((d): d is string => d !== null)
    .sort();
  return fromTotals.at(-1) ?? null;
}

function installmentOf(text: string): { number: number; of: number } | null {
  for (const pattern of INSTALLMENT_PATTERNS) {
    const match = pattern.exec(text);
    if (match) {
      const number = Number(match[1]);
      const of = Number(match[2]);
      if (number >= 1 && of >= number && of <= 99) return { number, of };
    }
  }
  return null;
}

/** What a row's text says once its dates, money and instalment phrase are taken out. */
function cleanDescription(text: string): string {
  let out = text;
  for (const pattern of INSTALLMENT_PATTERNS) out = out.replace(pattern, ' ');
  const cuts = [...datesIn(out).map((d) => [d.index, d.length] as const), ...moneyIn(out).map((m) => [m.index, m.length] as const)].sort((a, b) => b[0] - a[0]);
  for (const [index, length] of cuts) out = out.slice(0, index) + ' ' + out.slice(index + length);
  return out
    .replace(/[₪$€£]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    // A one-letter column (an Israeli card's transaction type, ק or א) is not part of the name.
    .filter((w, i, all) => !(w.length === 1 && (i === 0 || i === all.length - 1)))
    .join(' ')
    .trim();
}

interface Placed {
  token: MoneyToken;
  role: ColumnRole | null;
  column: Column | null;
  conf: number;
}

/** Every amount on the row, with the column it sits under (null without positions). */
function placedMoney(line: StatementLine, columns: readonly Column[] | null): Placed[] {
  if (!line.cells || !columns) return money(line.text).map((token) => ({ token, role: null, column: null, conf: line.conf }));
  return line.cells.flatMap((cell) => {
    const column = columnOf(cell, columns);
    return money(cell.text).map((token) => ({ token, role: column?.role ?? null, column, conf: cell.conf }));
  });
}

interface Draft {
  page: number;
  date: string;
  description: string;
  category: string | null;
  amount: bigint;
  currency: Currency;
  original: { amountMinor: string; currency: Currency } | null;
  installment: { number: number; of: number } | null;
  balance: bigint | null;
}

type RowResult = { kind: 'row'; draft: Draft } | { kind: 'undecided'; draft: Draft } | { kind: 'unreadable'; reason: UnreadableReason };

interface Context {
  kind: StatementKind;
  currency: Currency | null;
}

/** The amount's own mark, else its column's, else the account's. */
function currencyOf(placed: Placed, context: Context): Currency | 'other' | null {
  return placed.token.currency ?? placed.column?.currency ?? context.currency;
}

/** The amount in minor units of its currency, or why it can't be. */
function minorOf(placed: Placed, context: Context): { minor: bigint; currency: Currency } | UnreadableReason {
  const currency = currencyOf(placed, context);
  if (currency === null || currency === 'other') return 'currency_unknown';
  const minor = toMinor(placed.token.raw, currency);
  return minor === null ? 'amount_unreadable' : { minor, currency };
}

/** The description and category cells of a row placed under columns; the whole line otherwise. */
function describe(line: StatementLine, columns: readonly Column[] | null): { description: string; category: string | null } {
  if (!line.cells || !columns || !columns.some((c) => c.role === 'description')) return { description: cleanDescription(line.text), category: null };
  const byRole = (role: ColumnRole) => line.cells!.filter((cell: Cell) => columnOf(cell, columns)?.role === role).map((c) => c.text);
  const category = byRole('category').join(' ').trim();
  return { description: cleanDescription(byRole('description').join(' ')), category: category || null };
}

/**
 * The row's movement, signed from the holder's side. A card's charge is money out unless printed negative or named a
 * refund; a bank row takes its debit or credit column, else its printed sign, else the change in the printed balance.
 */
function readRow(line: StatementLine, date: string, columns: readonly Column[] | null, previousBalance: bigint | null, context: Context): RowResult {
  const placed = placedMoney(line, columns);
  if (placed.length === 0) return { kind: 'unreadable', reason: 'amount_unreadable' };
  const mapped = placed.some((p) => p.role && p.role !== 'other');
  const pick = (...roles: ColumnRole[]) => placed.filter((p) => p.role !== null && roles.includes(p.role)).at(-1) ?? null;

  let movement: Placed | null;
  let balance: Placed | null = null;
  let original: Placed | null = null;
  let sign: 1n | -1n | null = null;
  // A single signed amount column: its minus is money out, its plain number money in.
  let signedColumn = false;

  if (mapped) {
    balance = pick('balance');
    const debit = pick('debit');
    const credit = pick('credit');
    movement = pick('charged') ?? debit ?? credit ?? pick('amount');
    original = pick('original');
    if (movement === debit && debit) sign = -1n;
    else if (movement === credit && credit) sign = 1n;
    else signedColumn = movement?.role === 'amount';
  } else {
    const isBank = context.kind === 'bank';
    if (isBank && placed.length >= 2) {
      balance = placed.at(-1)!;
      movement = placed.at(-2)!;
    } else {
      movement = placed.at(-1)!;
      if (placed.length >= 2) original = placed[0]!;
    }
  }
  // An amount mapped to no money column (a fee, a rate) is not the movement.
  if (!movement) return { kind: 'unreadable', reason: 'amount_unreadable' };
  if (movement.conf < MIN_CONFIDENCE || (balance && balance.conf < MIN_CONFIDENCE)) return { kind: 'unreadable', reason: 'low_confidence' };

  const read = minorOf(movement, context);
  if (typeof read === 'string') return { kind: 'unreadable', reason: read };
  let balanceMinor: bigint | null = null;
  if (balance) {
    const b = minorOf(balance, context);
    if (typeof b !== 'string' && b.currency === read.currency) balanceMinor = balance.token.negative ? -b.minor : b.minor;
  }

  if (sign === null) {
    if (context.kind === 'card') {
      // A card's charge is money out; printed negative, or named a refund, it is money in.
      sign = movement.token.negative || REFUND.test(line.folded) ? 1n : -1n;
    } else if (movement.token.negative) {
      // A bank (or a statement that names neither) prints money out with a minus.
      sign = -1n;
    } else if (previousBalance !== null && balanceMinor !== null && previousBalance + read.minor === balanceMinor) {
      sign = 1n;
    } else if (previousBalance !== null && balanceMinor !== null && previousBalance - read.minor === balanceMinor) {
      sign = -1n;
    } else if (signedColumn && context.kind === 'bank') {
      sign = 1n;
    }
  }
  // MUT-792: the sign is the only thing missing: the row is kept, unsigned, for the person to decide.
  const unsigned = sign === null;

  let originalOut: Draft['original'] = null;
  if (original && original !== movement) {
    const o = minorOf(original, context);
    if (typeof o !== 'string' && (o.currency !== read.currency || o.minor !== read.minor)) originalOut = { amountMinor: o.minor.toString(), currency: o.currency };
  }
  const { description, category } = describe(line, columns);
  return {
    kind: unsigned ? 'undecided' : 'row',
    draft: { page: line.page, date, description, category, amount: (sign ?? 1n) * read.minor, currency: read.currency, original: originalOut, installment: installmentOf(line.text), balance: balanceMinor },
  };
}

function lowConfidenceDate(line: StatementLine): boolean {
  if (!line.cells) return line.conf < MIN_CONFIDENCE;
  const cell = line.cells.find((c) => datesIn(c.text).length > 0);
  return cell ? cell.conf < MIN_CONFIDENCE : false;
}

function normalizedDescription(description: string): string {
  return foldForMatch(description).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** MUT-791: a row's key, the same for the same row in a re-upload of the same statement. */
export function rowKeyOf(parts: { accountTail: string | null; date: string; amountMinor: string; currency: Currency; description: string; occurrence: number }): string {
  const material = [parts.accountTail ?? '', parts.date, parts.amountMinor, parts.currency, normalizedDescription(parts.description), String(parts.occurrence)].join('|');
  return createHash('sha256').update(material).digest('hex').slice(0, 32);
}

interface Section {
  columns: Column[] | null;
  page: number;
  start: number;
  balance: bigint | null;
}

export function readStatement(windows: readonly StatementWindow[]): StatementReading {
  const lines = statementLines(windows);
  const order = dateOrderOf(lines.flatMap((l) => datesIn(l.text)));
  const statementDate = statementDateOf(lines, order);
  const kind = kindOf(lines);
  const currency = accountCurrencyOf(lines);
  const accountTail = accountTailOf(lines);
  const hasHeader = lines.some(isHeader);
  const context: Context = { kind, currency };

  const drafts: Draft[] = [];
  const unreadable: UnreadableRow[] = [];
  const undecidedDrafts: Draft[] = [];
  const checks: SectionCheck[] = [];
  let section: Section | null = hasHeader ? null : { columns: null, page: lines[0]?.page ?? 1, start: 0, balance: null };
  let last: Draft | null = null;
  const unread = (line: StatementLine, reason: UnreadableReason) => {
    unreadable.push({ page: line.page, text: line.text, reason });
    last = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (isHeader(line)) {
      const labels: StatementLine[] = [];
      for (let j = i + 1; j < lines.length && labels.length < HEADER_LABEL_LINES; j += 1) {
        const next = lines[j]!;
        if (next.page !== line.page || isHeader(next) || datesIn(next.text).length > 0 || money(next.text).length > 0) break;
        labels.push(next);
      }
      i += labels.length;
      const columns = columnsOf(line, labels);
      // A header repeated at the top of the next page continues the section its total hasn't closed yet.
      section = section ? { ...section, columns } : { columns, page: line.page, start: drafts.length, balance: null };
      last = null;
      continue;
    }
    if (!section || line.text.length > PROSE_CHARS) {
      last = null;
      continue;
    }
    if (TOTAL.test(line.folded) || CLOSING.test(line.folded)) {
      const printed = money(line.text).at(-1);
      if (printed && kind === 'card' && TOTAL.test(line.folded) && drafts.length > section.start && currency) {
        const printedMinor = toMinor(printed.raw, currency);
        const sum = drafts.slice(section.start).filter((d) => d.currency === currency).reduce((acc, d) => acc + d.amount, 0n);
        const readMinor = sum < 0n ? -sum : sum;
        if (printedMinor !== null) checks.push({ page: line.page, printedMinor: printedMinor.toString(), readMinor: readMinor.toString(), matches: printedMinor === readMinor });
      }
      if (hasHeader) section = null;
      else section.start = drafts.length;
      last = null;
      continue;
    }
    if (OPENING.test(line.folded)) {
      const opening = money(line.text).at(-1);
      const minor = opening && currency ? toMinor(opening.raw, currency) : null;
      if (opening && minor !== null) section.balance = opening.negative ? -minor : minor;
      last = null;
      continue;
    }
    const dates = datesIn(line.text);
    const amounts = money(line.text);
    if (dates.length === 0 && (line.text.includes('%') || INFO.test(line.folded))) continue;
    if (dates.length === 0 && amounts.length === 0) {
      if (last && line.text.length <= CONTINUATION_CHARS) last.description = `${last.description} ${line.text}`.trim();
      else last = null;
      continue;
    }
    if (dates.length === 0) {
      // Without a header, a dateless line with money is no row of ours (a limit, a summary).
      if (hasHeader) unread(line, 'date_unreadable');
      continue;
    }
    if (lowConfidenceDate(line)) {
      unread(line, 'low_confidence');
      continue;
    }
    const date = resolveDate(dates[0]!, order, statementDate);
    if (!date) {
      unread(line, 'date_unreadable');
      continue;
    }
    const result = readRow(line, date, section.columns, section.balance, context);
    if (result.kind === 'unreadable') {
      unread(line, result.reason);
      continue;
    }
    if (result.kind === 'undecided') {
      undecidedDrafts.push(result.draft);
      last = null;
      continue;
    }
    drafts.push(result.draft);
    if (result.draft.balance !== null) section.balance = result.draft.balance;
    last = result.draft;
  }

  const seen = new Map<string, number>();
  const transactions: StatementTransaction[] = drafts.map((d) => {
    const amountMinor = d.amount.toString();
    const identity = [d.date, amountMinor, d.currency, normalizedDescription(d.description)].join('|');
    const occurrence = seen.get(identity) ?? 0;
    seen.set(identity, occurrence + 1);
    return {
      page: d.page,
      date: d.date,
      description: d.description,
      category: d.category,
      amountMinor,
      currency: d.currency,
      original: d.original,
      installment: d.installment,
      balanceMinor: d.balance === null ? null : d.balance.toString(),
      rowKey: rowKeyOf({ accountTail, date: d.date, amountMinor, currency: d.currency, description: d.description, occurrence }),
    };
  });
  // The key marks the amount unsigned ("?"), so a decided row of the same amount never shares it.
  const seenUndecided = new Map<string, number>();
  const undecided: UndecidedRow[] = undecidedDrafts.map((d) => {
    const amountMinor = d.amount.toString();
    const identity = [d.date, amountMinor, d.currency, normalizedDescription(d.description)].join('|');
    const occurrence = seenUndecided.get(identity) ?? 0;
    seenUndecided.set(identity, occurrence + 1);
    return { page: d.page, date: d.date, description: d.description, amountMinor, currency: d.currency, rowKey: rowKeyOf({ accountTail, date: d.date, amountMinor: `?${amountMinor}`, currency: d.currency, description: d.description, occurrence }) };
  });
  return { kind, accountTail, statementDate, currency, transactions, unreadable, undecided, checks };
}
