import type { BooksCheckExpenseSubject, BooksCheckFinding, BooksCheckLatest, BooksCheckReceiptSubject, BooksCheckRule, BooksCheckSubjects } from '../api/client';
import { currencyExponent } from '../../lib/utils';

/**
 * The books check's report as the portal draws it (MUT-1062, ux.md §4 layout A). Pure, so every rule is a unit test:
 * the server finds and fixes, this file only groups what it sent and says which button a row has. Views never match.
 */

export const KINDS = ['copy', 'samepay', 'profiles', 'match', 'unfiled', 'noreceipt', 'billproof', 'billdue', 'paywith', 'cheque', 'writtenoff', 'recon', 'books', 'detail'] as const;
export type Kind = (typeof KINDS)[number];

/** Severity order of the groups: doubles overstate costs and VAT, then matches, then the rest (ux §5 decision 3). */
export const KIND_OF_RULE: Record<BooksCheckRule, Kind> = { R1: 'copy', R6: 'copy', R2: 'match', R5: 'match', R3: 'unfiled', R4: 'noreceipt', R7: 'detail', R8: 'profiles', R27: 'samepay', R9: 'detail', R10: 'paywith', R11: 'billdue', R12: 'billproof', R13: 'cheque', R14: 'writtenoff', R15: 'detail', R16: 'noreceipt', R17: 'noreceipt', R18: 'recon', R19: 'recon', R20: 'recon', R21: 'recon', R22: 'books', R23: 'books', R24: 'books', R25: 'books', R26: 'books' };

/** Fix all takes only the sure copies, pairs and matches (the server's FIX_ALL_RULES, plan D3). */
const FIX_ALL_RULES: ReadonlySet<BooksCheckRule> = new Set(['R1', 'R2', 'R5']);

/** Exact rows fold after this many, behind «{n} more» (ux §5 decision 7). */
export const EXACT_SHOWN = 3;

const NO_SUBJECTS: BooksCheckSubjects = { receipts: {}, expenses: {} };

export function isFixAllRow(finding: Pick<BooksCheckFinding, 'rule' | 'confidence'>): boolean {
  return finding.confidence === 'EXACT' && FIX_ALL_RULES.has(finding.rule);
}

/** What one side of a pair shows: the vendor, the amount in its own currency, the day. Amounts stay minor-unit strings. */
export type SideRole = 'receipt' | 'expense' | 'copy' | 'original' | 'invoice';
export interface Side {
  role: SideRole;
  /** `receipt` sides open their original; `expense` sides are the books' own row. */
  of: 'receipt' | 'expense';
  id: string;
  vendor: string | null;
  amountMinor: string | null;
  currency: string | null;
  date: string | null;
  /** The receipt's file can be shown now. */
  hasPreview?: boolean;
  /** MUT-2091: the report's `subjects` name it, so it can open in its drawer (a deleted one is not there). */
  found: boolean;
}

/** The cause label (a label, not a sentence; ux §1) with its variables. */
export interface Cause {
  key: 'R22' | 'R23' | 'R24' | 'R25' | 'R26' | 'R13' | 'R18' | 'R19' | 'R20' | 'R21' | 'R1' | 'R8r' | 'R8e' | 'R2' | 'R5x' | 'R5s' | 'R6' | 'R7a' | 'R7c' | 'R7v' | 'R7vat' | 'R9' | 'R10' | 'R11' | 'R12' | 'R14' | 'R16' | 'R3' | 'R4' | 'same' | 'close';
  vars?: Record<string, string>;
}

export type RowAction =
  /** One tap: the server applies it (`POST …/apply`). `labelKey` is the deck's `act.*` key. */
  | { type: 'apply'; labelKey: string; vars?: Record<string, string> }
  /** Opens the receipt's review page (Approve). */
  | { type: 'review'; labelKey: string; receiptId: string }
  /** Opens the expense's drawer (choose a category or a vendor). */
  | { type: 'expense'; labelKey: string; expenseId: string }
  /** MUT-1409 (R9): opens the profile's Business details drawer. */
  | { type: 'businessDetails'; labelKey: string }
  /** MUT-1662 (R14): opens the Written off list over Owed. */
  | { type: 'writtenOff'; labelKey: string }
  /** MUT-1422 (R11, R12): opens the bill: Pay bill, or the bill with its payment and documents. */
  | { type: 'bill'; labelKey: string; billId: string; pane: 'pay' | null }
  /** MUT-1575 (R16): opens the profile's Employees, where the payslip is filed and its salary step finds this expense. */
  | { type: 'addPayslip'; labelKey: string; expenseId: string; month: string }
  /** MUT-1796 (R17): opens Needs receipt narrowed to the VAT period. */
  | { type: 'needsReceipt'; labelKey: string; from: string; to: string }
  /** MUT-2117 (R18): opens the bank or card statement read (at its row when `readId` is there); nothing is applied. */
  | { type: 'statement'; labelKey: string; readId: string | null }
  /** MUT-2117 (R13, R21): opens the cheques (To clear), where the photo is added and the bank row looked for. */
  | { type: 'cheque'; labelKey: string }
  /** Files a picked file onto the expense. */
  | { type: 'addReceipt'; labelKey: string; expenseId: string }
  | { type: 'none' };

export interface Candidate {
  expenseId: string;
  amountMatch: 'exact' | 'conversion' | 'notes' | 'slip' | 'fx';
  side: Side;
}

/** MUT-1365 (R8, layout A): the pair card's facts. Nothing of the other copy but its profile and its kind (ADR-502). */
export interface PairInfo {
  /** What the pair is: the same file (receipts) or the same purchase (expenses). */
  of: 'receipt' | 'expense';
  /** The other profile; `name` null = «another profile» (the caller does not own it). Missing on an old finding. */
  other: { id: string; name: string | null } | null;
  /** The sides the person may keep, as the server says; nothing else decides whether a Keep in shows. */
  keepIn: ReadonlyArray<'here' | 'other'>;
}

/** MUT-2560 (R27): one of two entries that may be the same payment, as the finding carries it. */
export interface PaymentSide {
  number: string;
  customer: string | null;
  project: string | null;
  from: 'MTB3A' | 'MALAFAT';
  amountMinor: string | null;
  currency: string | null;
  date: string | null;
}
export interface PaymentPairInfo {
  /** The one that stays. */
  keep: PaymentSide;
  drop: PaymentSide;
  /** Why they can't be made one here; null = Keep one is offered. */
  blocked: 'BOTH_DOCUMENTS' | 'CHEQUE' | 'AMOUNTS_DIFFER' | null;
}

export interface Row {
  id: string;
  finding: BooksCheckFinding;
  kind: Kind;
  /** The chip: EXACT shows «exact», anything else «possible». */
  exact: boolean;
  /** Fix all takes it. */
  fixAll: boolean;
  /** The row's headline: the first side. */
  headline: Side | null;
  sides: Side[];
  cause: Cause | null;
  action: RowAction;
  /** A SUGGESTED match with several expenses to choose from (best first); empty otherwise. */
  candidates: Candidate[];
  /** Locked to a bill (MUT-308): no button, only Dismiss. */
  postedByBill: boolean;
  /** MUT-2089: a record it names is gone (deleted since the check): the row reads Changed since the check, never blanks. */
  gone: boolean;
  /** An R8 pair; null on every other rule. */
  pair: PairInfo | null;
  /** An R27 pair; null on every other rule. */
  payments: PaymentPairInfo | null;
}

const receiptSide = (subject: BooksCheckReceiptSubject | undefined, id: string, role: SideRole): Side => ({
  role,
  of: 'receipt',
  id,
  vendor: subject?.vendorName ?? null,
  amountMinor: subject?.totalMinor ?? null,
  currency: subject?.currency ?? null,
  date: subject?.date ?? null,
  hasPreview: subject?.hasPreview,
  found: subject !== undefined,
});

const expenseSide = (subject: BooksCheckExpenseSubject | undefined, id: string): Side => ({
  role: 'expense',
  of: 'expense',
  id,
  vendor: subject?.vendorName ?? null,
  amountMinor: subject?.amountMinor ?? null,
  currency: subject?.currency ?? null,
  date: subject?.occurredOn ?? null,
  found: subject !== undefined,
});

const str = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

/** Minor units as a canonical decimal string with the currency's digits, by string arithmetic only (never a float). */
export function minorStringToDecimal(minor: string, currency: string): string {
  const exponent = currencyExponent(currency as Parameters<typeof currencyExponent>[0]);
  const negative = minor.startsWith('-');
  const digits = (negative ? minor.slice(1) : minor).replace(/^0+(?=\d)/, '').padStart(exponent + 1, '0');
  const body = exponent === 0 ? digits : `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
  return negative ? `-${body}` : body;
}

const CAUSE_OF_MATCH: Record<Candidate['amountMatch'], Cause['key']> = { exact: 'same', conversion: 'R5x', notes: 'R5x', slip: 'close', fx: 'R5s' };

function candidatesOf(finding: BooksCheckFinding, subjects: BooksCheckSubjects): Candidate[] {
  if (finding.rule !== 'R5') return [];
  return finding.candidates.map((c) => ({ expenseId: c.expenseId, amountMatch: c.amountMatch, side: expenseSide(subjects.expenses[c.expenseId], c.expenseId) }));
}

/** One row of the report from a finding and the records the server named for it. Nothing is computed from the books. */
export function rowOf(finding: BooksCheckFinding, subjects: BooksCheckSubjects = NO_SUBJECTS): Row {
  const args = finding.actionArgs;
  const receipt = (id: string, role: SideRole = 'receipt') => receiptSide(subjects.receipts[id], id, role);
  const expense = (id: string) => expenseSide(subjects.expenses[id], id);
  // MUT-2089: only judged when the server named the records (an older server or counts access sends none).
  const named = subjects !== NO_SUBJECTS;
  const gone = named && (finding.receiptIds.some((id) => !subjects.receipts[id]) || finding.expenseIds.some((id) => !subjects.expenses[id]));
  const base = { id: finding.id, finding, kind: KIND_OF_RULE[finding.rule], exact: finding.confidence === 'EXACT', fixAll: isFixAllRow(finding), candidates: candidatesOf(finding, subjects), pair: null as PairInfo | null, payments: null as PaymentPairInfo | null, gone };
  const lockedExpenseIds = [...finding.expenseIds, ...base.candidates.map((c) => c.expenseId)];
  const postedByBill = lockedExpenseIds.some((id) => subjects.expenses[id]?.postedByBill === true);
  const done = (headline: Side | null, sides: Side[], cause: Cause | null, action: RowAction): Row => ({ ...base, headline, sides, cause, action: postedByBill && action.type !== 'review' ? { type: 'none' } : action, postedByBill });

  switch (finding.rule) {
    case 'R1': {
      const keep = str(args.keepReceiptId) ?? finding.receiptIds[0] ?? '';
      const copies = strings(args.deleteReceiptIds);
      const first = copies[0] ?? finding.receiptIds[1] ?? '';
      const sides = [receipt(first, 'copy'), receipt(keep, 'original')];
      return done(sides[0]!, sides, { key: 'R1' }, { type: 'apply', labelKey: 'act.R1' });
    }
    case 'R2': {
      const ids = strings(args.receiptIds).length > 0 ? strings(args.receiptIds) : finding.receiptIds;
      const sides = ids.map((id) => {
        const kind = subjects.receipts[id]?.kind;
        return receipt(id, kind === 'invoice' ? 'invoice' : 'receipt');
      });
      const target = str(args.expenseId);
      if (target) sides.push(expense(target));
      const numbers = new Set(ids.map((id) => subjects.receipts[id]?.documentNumber).filter((n): n is string => !!n));
      const number = numbers.size === 1 ? [...numbers][0]! : null;
      const cause: Cause | null = number ? { key: 'R2', vars: { no: number } } : null;
      // With an expense to file onto the server applies it; without one the pair is recorded as one expense from review.
      const unfiled = ids.find((id) => subjects.receipts[id]?.filingStatus !== 'FILED') ?? ids[0] ?? '';
      // MUT-2093: documents of one payment agree in amount; a group whose amounts differ (or one has none) is never
      // offered as one expense.
      const totals = new Set(ids.map((id) => `${subjects.receipts[id]?.currency ?? ''}|${subjects.receipts[id]?.totalMinor ?? ''}`));
      const agree = totals.size === 1 && !totals.has('|');
      const action: RowAction = !agree ? { type: 'none' } : target ? { type: 'apply', labelKey: 'act.R5' } : { type: 'review', labelKey: 'act.R2', receiptId: unfiled };
      return done(sides[0] ?? null, sides, cause, action);
    }
    case 'R3': {
      const id = str(args.receiptId) ?? finding.receiptIds[0] ?? '';
      const side = receipt(id);
      return done(side, [side], { key: 'R3' }, { type: 'review', labelKey: 'act.R3', receiptId: id });
    }
    case 'R4': {
      const id = str(args.expenseId) ?? finding.expenseIds[0] ?? '';
      const side = expense(id);
      return done(side, [side], { key: 'R4' }, { type: 'addReceipt', labelKey: 'act.R4', expenseId: id });
    }
    case 'R5': {
      const receiptId = str(args.receiptId) ?? finding.receiptIds[0] ?? '';
      const top = base.candidates[0];
      const expenseId = str(args.expenseId) ?? top?.expenseId ?? '';
      const sides = [receipt(receiptId), expense(expenseId)];
      const match = base.candidates.find((c) => c.expenseId === expenseId)?.amountMatch ?? top?.amountMatch;
      return done(sides[0]!, sides, match ? { key: CAUSE_OF_MATCH[match] } : null, { type: 'apply', labelKey: 'act.R5' });
    }
    case 'R6': {
      const keep = str(args.keepExpenseId) ?? finding.expenseIds[0] ?? '';
      const extra = str(args.deleteExpenseId) ?? finding.expenseIds[1] ?? '';
      const sides = [expense(extra), expense(keep)];
      return done(sides[0]!, sides, { key: 'R6' }, { type: 'apply', labelKey: 'act.R6' });
    }
    case 'R16': {
      // MUT-1575 (ADR-628): a Salaries expense no payslip proves; filing the payslip attaches it here (same amount, its month).
      const id = str(args.expenseId) ?? finding.expenseIds[0] ?? '';
      const side = expense(id);
      return done(side, [side], { key: 'R16' }, { type: 'addPayslip', labelKey: 'act.R16', expenseId: id, month: str(args.month) ?? '' });
    }
    case 'R9':
      return done(null, [], { key: 'R9' }, { type: 'businessDetails', labelKey: 'act.R9' });
    case 'R10': {
      // MUT-1422: an expense with no answer to "How was it paid?"; the expense's own drawer asks it (Not paid yet makes it a bill).
      const id = str(args.expenseId) ?? finding.expenseIds[0] ?? '';
      const side = expense(id);
      return done(side, [side], { key: 'R10' }, { type: 'expense', labelKey: 'act.R10', expenseId: id });
    }
    case 'R11':
    case 'R12': {
      // MUT-1422: a bill past due, or a paid bill with no קבלה: the finding carries what the row draws.
      const id = str(args.billId) ?? '';
      const side: Side = { role: 'invoice', of: 'expense', id, vendor: str(args.vendor), amountMinor: str(args.amountMinor), currency: str(args.currency), date: finding.rule === 'R11' ? str(args.dueOn) : str(args.paidOn), found: false };
      const vars = { date: side.date ?? '' };
      return done(side, [side], { key: finding.rule, vars }, { type: 'bill', labelKey: `act.${finding.rule}`, billId: id, pane: finding.rule === 'R11' ? 'pay' : null });
    }
    case 'R8': {
      // MUT-1365: this profile's side of the pair, in full; the other side is only its profile (never amount, vendor or date).
      const receiptId = str(args.thisReceiptId);
      const side = receiptId ? receipt(receiptId) : expense(str(args.thisExpenseId) ?? finding.expenseIds[0] ?? '');
      const other = finding.otherProfile;
      const pair: PairInfo = { of: receiptId ? 'receipt' : 'expense', other: other ? { id: other.id, name: other.name } : null, keepIn: other?.keepIn ?? [] };
      return { ...done(side, [side], { key: receiptId ? 'R8r' : 'R8e' }, { type: 'none' }), pair };
    }
    // MUT-1903: R15 (no accepted Form 101 this year) is drawn by the employer's Form 101 surfaces (MUT-1905); none here yet.
    case 'R13':
      // MUT-2117: a live cheque with no photo; the cheque's own slot takes it (To clear).
      return done(null, [], { key: 'R13' }, { type: 'cheque', labelKey: 'act.R13' });
    case 'R15':
      return done(null, [], null, { type: 'none' });
    case 'R17':
      // MUT-1796 (ADR-635): one finding per profile and VAT period; the row's words are the VAT line's (the figure comes from the same read), and Open lands on Needs receipt narrowed to the period.
      return done(null, [], null, { type: 'needsReceipt', labelKey: 'act.R17', from: str(args.from) ?? '', to: str(args.to) ?? '' });
    case 'R18': {
      // MUT-2117: a statement row nothing in the books stands for; the statement read opens at it.
      const month = finding.subjectOn ?? '';
      return done(null, [], { key: 'R18', vars: { date: month } }, { type: 'statement', labelKey: 'act.R18', readId: str(args.readId) });
    }
    case 'R19': {
      const id = str(args.expenseId) ?? finding.expenseIds[0] ?? '';
      const side = expense(id);
      return done(side, [side], { key: 'R19' }, { type: 'statement', labelKey: 'act.R19', readId: null });
    }
    case 'R20': {
      // MUT-2117: the statement says how it was paid; the fix sets the expense's method and account to it (the same call as R7).
      const id = str(args.expenseId) ?? finding.expenseIds[0] ?? '';
      const side = expense(id);
      const accountId = (str(args.field) === 'paymentAccountId' ? str(args.value) : str(args.paymentAccountId)) ?? '';
      return done(side, [side], { key: 'R20', vars: { accountId } }, { type: 'apply', labelKey: 'act.R20', vars: { accountId } });
    }
    case 'R21':
      return done(null, [], { key: 'R21' }, { type: 'cheque', labelKey: 'act.R21' });
    // MUT-1284: the records against the books. Only R23 has a fix (post the record again).
    case 'R22':
      return done(null, [], { key: 'R22', vars: { currency: str(args.currency) ?? '' } }, { type: 'none' });
    case 'R23':
      return done(null, [], { key: 'R23' }, { type: 'apply', labelKey: 'act.R23' });
    case 'R24':
    case 'R25':
    case 'R26':
      return done(null, [], { key: finding.rule }, { type: 'none' });
    case 'R27': {
      const side = (name: 'keep' | 'drop'): PaymentSide => ({
        number: str(args[`${name}Number`]) ?? '',
        customer: str(args[`${name}Customer`]),
        project: str(args[`${name}Project`]),
        from: args[`${name}From`] === 'MALAFAT' ? 'MALAFAT' : 'MTB3A',
        amountMinor: str(args[`${name}AmountMinor`]),
        currency: str(args.currency),
        date: str(args[`${name}On`]),
      });
      const payments: PaymentPairInfo = { keep: side('keep'), drop: side('drop'), blocked: str(args.blocked) as PaymentPairInfo['blocked'] };
      const { keep, drop } = payments;
      const headline: Side = { role: 'receipt', of: 'expense', id: finding.id, vendor: keep.customer ?? drop.customer, amountMinor: keep.amountMinor, currency: keep.currency, date: keep.date, found: false };
      return { ...done(headline, [headline], { key: 'R8e' }, { type: 'none' }), payments };
    }
    case 'R14': {
      // MUT-1662: an owed item written off while its tax invoice stands: the finding carries what the row draws.
      const id = str(args.receivableId) ?? '';
      const side: Side = { role: 'invoice', of: 'expense', id, vendor: str(args.customerName), amountMinor: str(args.amountMinor), currency: str(args.currency), date: str(args.writtenOffOn), found: false };
      return done(side, [side], { key: 'R14', vars: { number: String(args.taxInvoiceNumber ?? '') } }, { type: 'writtenOff', labelKey: 'act.R14' });
    }
    default: {
      // R7: details of one expense
      const id = str(args.expenseId) ?? finding.expenseIds[0] ?? '';
      const side = expense(id);
      const field = str(args.field);
      const filed = finding.receiptIds[0] ? [receipt(finding.receiptIds[0])] : [];
      if (field === 'amountMinor') {
        const to = str(args.value) ?? '';
        const currency = side.currency ?? '';
        const dec = (m: string | null) => (m && currency ? minorStringToDecimal(m, currency) : '');
        return done(side, [side, ...filed], { key: 'R7a', vars: { a: dec(side.amountMinor), b: dec(to) } }, { type: 'apply', labelKey: 'act.R7a', vars: { b: dec(to) } });
      }
      if (field === 'vat') return done(side, [side, ...filed], { key: 'R7vat' }, { type: 'apply', labelKey: 'act.R7vat' });
      if (field === 'vendor') return done(side, [side, ...filed], { key: 'R7v' }, { type: 'expense', labelKey: 'act.R7v', expenseId: id });
      return done(side, [side], { key: 'R7c' }, { type: 'expense', labelKey: 'act.R7c', expenseId: id });
    }
  }
}

export interface Group {
  kind: Kind;
  /** Needs-you rows first, then the exact ones. */
  rows: Row[];
  /** The exact rows before the fold. */
  shown: Row[];
  /** How many exact rows sit behind «{n} more». */
  hidden: number;
}

/** The open findings as groups in severity order; needs-you rows first, exact rows folded after three. */
export function groupsOf(findings: readonly BooksCheckFinding[], subjects: BooksCheckSubjects | undefined, expanded: ReadonlySet<Kind> = new Set()): Group[] {
  const rows = findings.map((f) => rowOf(f, subjects ?? NO_SUBJECTS));
  return KINDS.flatMap((kind) => {
    const inKind = rows.filter((r) => r.kind === kind);
    if (inKind.length === 0) return [];
    const needs = inKind.filter((r) => !r.exact);
    const exact = inKind.filter((r) => r.exact);
    const fold = !expanded.has(kind) && exact.length > EXACT_SHOWN;
    const shownExact = fold ? exact.slice(0, EXACT_SHOWN) : exact;
    return [{ kind, rows: [...needs, ...exact], shown: [...needs, ...shownExact], hidden: fold ? exact.length - EXACT_SHOWN : 0 }];
  });
}

export interface Summary {
  /** What Fix all would apply. */
  fixAll: number;
  /** Everything else that is open: the number on the nav, on Home and in the strip. */
  need: number;
}

export function summaryOf(findings: readonly BooksCheckFinding[]): Summary {
  const fixAll = findings.filter(isFixAllRow).length;
  return { fixAll, need: findings.length - fixAll };
}

/** The open findings per kind, from the counts a free or trial plan gets (R1+R6, R8, R2+R5, R3, R4, R7). */
export function kindCountsOf(byRule: Record<BooksCheckRule, number>): Record<Kind, number> {
  const counts: Record<Kind, number> = { copy: 0, samepay: 0, profiles: 0, match: 0, unfiled: 0, noreceipt: 0, billproof: 0, billdue: 0, paywith: 0, cheque: 0, writtenoff: 0, recon: 0, books: 0, detail: 0 };
  for (const rule of Object.keys(byRule) as BooksCheckRule[]) counts[KIND_OF_RULE[rule]] += byRule[rule];
  return counts;
}

export function totalOf(byRule: Record<BooksCheckRule, number>): number {
  return Object.values(byRule).reduce((sum, n) => sum + n, 0);
}

/** What the page shows. `counts` is the free and trial teaser. */
export type PageState = 'first' | 'running' | 'report' | 'empty' | 'counts';

export function pageStateOf(latest: Pick<BooksCheckLatest, 'access' | 'run' | 'running' | 'findings'>): PageState {
  if (latest.run === null) return latest.running ? 'running' : 'first';
  if (latest.access === 'counts') return 'counts';
  return (latest.findings ?? []).length === 0 ? 'empty' : 'report';
}

/** `{ruleLower}` for the contract's enum: r1…r17. */
export function ruleEvent(rule: BooksCheckRule): 'r1' | 'r2' | 'r3' | 'r4' | 'r5' | 'r6' | 'r7' | 'r8' | 'r9' | 'r10' | 'r11' | 'r12' | 'r13' | 'r14' | 'r15' | 'r16' | 'r17' {
  return rule.toLowerCase() as 'r1' | 'r2' | 'r3' | 'r4' | 'r5' | 'r6' | 'r7' | 'r8' | 'r9' | 'r10' | 'r11' | 'r12' | 'r13' | 'r14' | 'r15' | 'r16' | 'r17';
}

/** The contract's bucket for a Fix all's size. */
export function countBucket(count: number): 'one' | 'two_to_five' | 'six_to_twenty' | 'over_twenty' {
  if (count <= 1) return 'one';
  if (count <= 5) return 'two_to_five';
  return count <= 20 ? 'six_to_twenty' : 'over_twenty';
}

/** The contract's bucket for days since the report was last opened. */
export function daysBucket(days: number): 'within_7_days' | 'within_30_days' | 'over_30_days' {
  if (days <= 7) return 'within_7_days';
  return days <= 30 ? 'within_30_days' : 'over_30_days';
}

/** Whether the banner has anything to say: a batch that matched nothing and needs nobody stays silent (calm). */
export function batchBannerOf(batch: { state: 'reading' | 'done' | 'none'; matched: number; needYou: number } | undefined): { matched: number; needYou: number } | null {
  if (!batch || batch.state !== 'done') return null;
  return batch.matched + batch.needYou === 0 ? null : { matched: batch.matched, needYou: batch.needYou };
}
