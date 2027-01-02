import type { PaymentMethod } from '../../../repositories/ports.js';
import { isNoMoneyDocType, type DealerType, type StatutoryDocType } from '../../../issuing/types.js';
import { ilStatutoryCode as statutoryCode } from '../documents.js';
import {
  BANK, CARDS, CASH, EXPENSE_PAYMENTS, UNCATEGORIZED_EXPENSE, VAT_IN, VAT_OUT, WITHHOLDING_RECEIVABLE, customerKeyOf, expenseAccount, incomeAccount,
  type BookAccount,
} from './accounts.js';
import type { UniformFileDocument } from './export.js';
import { linesOfDocument } from '../../../issuing/payment-lines.js';
import { convertMinor } from '../../../issuing/fx.js';

/**
 * MUT-1156 (ADR-397): the double-entry journal (B100) MTB3A's records make, on a cash basis (Basel, 2026-12-03): income is
 * recognised when the money is received. Pure: the route reads the records and passes them in.
 *
 *  - 320 invoice-receipt:  Dr cash or bank (gross) / Cr income per VAT rate (net) / Cr output VAT. The customer is never touched.
 *  - 305 tax invoice:      Dr customer / Cr income / Cr output VAT, only when its Owed is settled (`settled`): an invoice is
 *                          issued against money already received. An open invoice posts nothing. MUT-2167: a 305 for a
 *                          receipt stands on no Owed and is settled; with the receipt's Dr cash / Cr customer the income
 *                          is counted once, by the 305.
 *  - 400 receipt:          Dr cash or bank / Cr customer; an exempt dealer (no invoices) Cr exempt income instead.
 *  - MUT-1322 (ADR-705):   on a 320 or 400, what the client withheld at source is Dr the withholding account (WHTREC) beside
 *                          the money; the credit side is the document's gross as before.
 *  - 330 credit note:      the income and VAT reversed against the customer (nothing when its tax invoice never posted income);
 *                          a refund (`refunds`) then Dr customer / Cr cash or bank.
 *  - 300 payment request:  nothing.
 *  - expense in shekels:   Dr its category (net) + Dr input VAT / Cr expense payments (gross). Where no VAT split is recorded, or
 *                          the dealer is exempt, the whole amount is the expense. Other currencies are left out and counted.
 * Every entry balances. Opening balances and the year's carry-over are `openingBalances` (export.ts).
 */
export type Side = 'D' | 'C';

export interface JournalLine {
  account: string;
  side: Side;
  minor: bigint;
}

export interface JournalEntry {
  /** ISO date: B100 1362 and 1363. */
  date: string;
  /** The moment it was recorded: 1375. */
  enteredAt: Date;
  /** 1356. */
  label: string;
  /** 1357/1358: the document the entry came from (a C100 in the file); an expense: its id, type 0. */
  ref: { number: string; type: number };
  /** 1359/1360: a credit note's tax invoice. */
  base: { number: string; type: number } | null;
  /** 1361. */
  details: string;
  lines: JournalLine[];
}

export interface UniformFileExpense {
  id: string;
  occurredOn: string;
  amountMinor: bigint;
  currency: string;
  title: string | null;
  vendor: string | null;
  categoryId: string | null;
  netMinor: bigint | null;
  vatMinor: bigint | null;
  createdAt: Date;
}

export interface JournalRefund {
  /** In `currency`, the Owed's: a foreign one is not shekels. */
  amountMinor: bigint;
  currency: string;
  method: PaymentMethod;
}

export interface JournalInput {
  dealerType: DealerType;
  documents: readonly UniformFileDocument[];
  expenses: readonly UniformFileExpense[];
  /** Category id → name. */
  categories: ReadonlyMap<string, string>;
  /** A credit note's tax invoice: id → type and number. */
  originals: ReadonlyMap<string, { docType: string; number: number }>;
  /** Tax invoices (ids) whose Owed is settled by payments and credit notes; a tax invoice not listed posts nothing. */
  settled: { has(id: string): boolean };
  /** Refund id → what went back to the client. */
  refunds: ReadonlyMap<string, JournalRefund>;
}

export interface Journal {
  entries: JournalEntry[];
  /** Every account the entries use except customers (their names come from the documents). */
  accounts: Map<string, BookAccount>;
  /** Customer account keys the entries use. */
  customerKeys: Set<string>;
  /** Expenses in another currency, left out. */
  foreignExpenses: number;
}

const LABELS = { TAX_INVOICE: 'חשבונית מס', TAX_INVOICE_RECEIPT: 'חשבונית מס קבלה', CREDIT_NOTE: 'חשבונית זיכוי', RECEIPT: 'קבלה', PAYMENT_REQUEST: 'חשבונית עסקה' } as const;
const EXPENSE_LABEL = 'הוצאה';
const DETAILS_WIDTH = 50;
const BASE_CURRENCY = 'ILS';

// MUT-1448: cheque money lands in the bank; MUT-1273: card money in its own account.
const money = (method: PaymentMethod | undefined): BookAccount => (method === 'CASH' ? CASH : method === 'CARD' ? CARDS : BANK);

/** `total` split in proportion to `weights` by largest remainder: the parts always add up to `total` (as compose's). */
function spreadBy(total: bigint, weights: bigint[]): bigint[] {
  const sum = weights.reduce((s, w) => s + w, 0n);
  if (sum === 0n) return weights.map(() => 0n);
  const parts = weights.map((w) => (total * w) / sum);
  const order = weights.map((w, i) => ({ i, remainder: (total * w) % sum })).sort((a, b) => (a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1));
  let left = total - parts.reduce((s, p) => s + p, 0n);
  for (const { i } of order) {
    if (left === 0n) break;
    parts[i] = parts[i]! + 1n;
    left -= 1n;
  }
  return parts;
}

export interface IncomeBucket {
  rate: number;
  net: bigint;
  vat: bigint;
}

/**
 * A document's income per VAT rate. Line nets are before the document discount and line VAT is after it, so each
 * rate's net is its lines' nets less its share of the discount; the buckets add up to the document's net and VAT.
 */
export function incomeBuckets(doc: Pick<UniformFileDocument, 'lines' | 'discountMinor' | 'netMinor' | 'vatMinor' | 'vatRateBasisPoints'>): IncomeBucket[] {
  if (doc.lines.length === 0) return [{ rate: doc.vatRateBasisPoints, net: doc.netMinor, vat: doc.vatMinor }];
  const rates = [...new Set(doc.lines.map((l) => l.vatRateBasisPoints))].sort((a, b) => a - b);
  const gross = rates.map((rate) => doc.lines.filter((l) => l.vatRateBasisPoints === rate).reduce((s, l) => s + l.netMinor, 0n));
  const shares = spreadBy(doc.discountMinor, gross);
  return rates
    .map((rate, i) => ({ rate, net: gross[i]! - shares[i]!, vat: doc.lines.filter((l) => l.vatRateBasisPoints === rate).reduce((s, l) => s + l.vatMinor, 0n) }))
    .filter((b) => b.net !== 0n || b.vat !== 0n);
}

const clip = (text: string) => [...text].slice(0, DETAILS_WIDTH).join('');
const nonZero = (lines: JournalLine[]) => lines.filter((l) => l.minor !== 0n);

function documentEntry(doc: UniformFileDocument, input: JournalInput, accounts: Map<string, BookAccount>, customers: Set<string>): JournalEntry | null {
  // MUT-1975: a quote is never in the books (the source never pages one; this keeps the rule here too). MUT-2143: nor a
  // delivery note (goods handed over: the tax invoice that follows is the entry).
  if (isNoMoneyDocType(doc.docType)) return null;
  const customer = customerKeyOf(doc.customerId);
  const buckets = incomeBuckets(doc);
  const incomeLines = (side: Side): JournalLine[] =>
    buckets.flatMap((b) => {
      const account = incomeAccount(b.rate);
      accounts.set(account.key, account);
      return [{ account: account.key, side, minor: b.net }];
    });
  const vat = buckets.reduce((s, b) => s + b.vat, 0n);
  const lines: JournalLine[] = [];
  const customerLine = (side: Side, minor: bigint) => {
    customers.add(customer);
    lines.push({ account: customer, side, minor });
  };
  const moneyLine = (side: Side, minor: bigint, method: PaymentMethod | undefined) => {
    const account = money(method);
    accounts.set(account.key, account);
    lines.push({ account: account.key, side, minor });
  };
  /**
   * MUT-1481: a 320's or 400's money, one debit per payment line on its method's account (change on cash never counts).
   * MUT-1322 (ADR-705): what the client withheld at source is debited to the withholding account beside the money.
   */
  const paidLines = (side: Side) => {
    const withheld = doc.withheldMinor ?? 0n;
    const paid = linesOfDocument(doc);
    if (paid.length === 0) moneyLine(side, doc.grossMinor - withheld, undefined);
    for (const line of paid) moneyLine(side, line.amountMinor, line.method);
    if (withheld > 0n) {
      accounts.set(WITHHOLDING_RECEIVABLE.key, WITHHOLDING_RECEIVABLE);
      lines.push({ account: WITHHOLDING_RECEIVABLE.key, side, minor: withheld });
    }
  };
  const vatLine = (side: Side) => {
    accounts.set(VAT_OUT.key, VAT_OUT);
    lines.push({ account: VAT_OUT.key, side, minor: vat });
  };
  const type = statutoryCode(doc.docType);
  // MUT-2167 (ADR-642): only a credit note cites its base document; a tax invoice's receipt or transaction invoice is no base.
  const base = doc.docType === 'CREDIT_NOTE' && doc.originalId ? input.originals.get(doc.originalId) : undefined;
  const entry = (): JournalEntry => ({
    date: doc.documentDate,
    enteredAt: doc.issuedAt,
    label: LABELS[doc.docType as Exclude<StatutoryDocType, 'DELIVERY_NOTE'>],
    ref: { number: String(doc.number), type },
    base: base ? { number: String(base.number), type: statutoryCode(base.docType as StatutoryDocType) } : null,
    details: clip(typeof doc.customer.name === 'string' ? doc.customer.name : ''),
    lines: nonZero(lines),
  });

  switch (doc.docType) {
    case 'PAYMENT_REQUEST':
      return null;
    case 'TAX_INVOICE':
      if (!input.settled.has(doc.id)) return null;
      customerLine('D', doc.grossMinor);
      lines.push(...incomeLines('C'));
      vatLine('C');
      return entry();
    case 'TAX_INVOICE_RECEIPT':
      paidLines('D');
      lines.push(...incomeLines('C'));
      vatLine('C');
      return entry();
    case 'CREDIT_NOTE': {
      // Income that was never recognised (an invoice not yet settled) has nothing to reverse.
      if (!(base?.docType === 'TAX_INVOICE' && doc.originalId && !input.settled.has(doc.originalId))) {
        lines.push(...incomeLines('D'));
        vatLine('D');
        customerLine('C', doc.grossMinor);
      }
      const refund = doc.refundId ? input.refunds.get(doc.refundId) : undefined;
      if (refund && refund.amountMinor > 0n) {
        const back = refundBack(doc, refund);
        customerLine('D', back);
        moneyLine('C', back, refund.method);
      }
      return entry();
    }
    case 'RECEIPT':
      paidLines('D');
      if (input.dealerType === 'EXEMPT') {
        const account = incomeAccount(0);
        accounts.set(account.key, account);
        lines.push({ account: account.key, side: 'C', minor: doc.grossMinor });
      } else {
        customerLine('C', doc.grossMinor);
      }
      return entry();
  }
}

/**
 * MUT-2873: the money a credit note gave back, in shekels and never more than the note. A dollar refund is at the note's
 * own rate, frozen at issue (its original's), never one looked up now; refunding all of it is the note's shekel total.
 */
function refundBack(doc: UniformFileDocument, refund: JournalRefund): bigint {
  const { foreign, fxRate } = doc;
  if (refund.currency === (doc.currency ?? BASE_CURRENCY)) return refund.amountMinor < doc.grossMinor ? refund.amountMinor : doc.grossMinor;
  if (!foreign || !fxRate || refund.currency !== foreign.currency) throw new RangeError(`uniform file: the refund of credit note ${doc.number} of ${doc.documentDate} is in ${refund.currency} with no rate on record; no file is made for this range`);
  if (refund.amountMinor >= foreign.grossMinor) return doc.grossMinor;
  const back = convertMinor(refund.amountMinor, fxRate, refund.currency, BASE_CURRENCY);
  return back < doc.grossMinor ? back : doc.grossMinor;
}

function expenseEntry(expense: UniformFileExpense, input: JournalInput, accounts: Map<string, BookAccount>): JournalEntry {
  const categoryName = expense.categoryId ? input.categories.get(expense.categoryId) : undefined;
  const category = expense.categoryId && categoryName !== undefined ? expenseAccount(expense.categoryId, categoryName) : UNCATEGORIZED_EXPENSE;
  const split = input.dealerType !== 'EXEMPT' && expense.vatMinor !== null && expense.vatMinor > 0n && expense.netMinor !== null;
  const net = split ? expense.netMinor! : expense.amountMinor;
  const lines: JournalLine[] = [{ account: category.key, side: 'D', minor: net }];
  accounts.set(category.key, category);
  if (split) {
    accounts.set(VAT_IN.key, VAT_IN);
    lines.push({ account: VAT_IN.key, side: 'D', minor: expense.vatMinor! });
  }
  accounts.set(EXPENSE_PAYMENTS.key, EXPENSE_PAYMENTS);
  lines.push({ account: EXPENSE_PAYMENTS.key, side: 'C', minor: expense.amountMinor });
  return {
    date: expense.occurredOn,
    enteredAt: expense.createdAt,
    label: EXPENSE_LABEL,
    ref: { number: expense.id.replace(/-/g, '').slice(0, 20), type: 0 },
    base: null,
    details: clip(expense.vendor?.trim() || expense.title?.trim() || ''),
    lines: nonZero(lines),
  };
}

/** The entries, by date; on a day documents (by type code, then number) come before expenses (by id). */
export function buildJournal(input: JournalInput): Journal {
  const accounts = new Map<string, BookAccount>();
  const customerKeys = new Set<string>();
  const documents = [...input.documents].sort((a, b) => a.documentDate.localeCompare(b.documentDate) || statutoryCode(a.docType) - statutoryCode(b.docType) || a.number - b.number);
  const expenses = [...input.expenses].sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const entries: JournalEntry[] = [];
  for (const doc of documents) {
    const entry = documentEntry(doc, input, accounts, customerKeys);
    if (entry && entry.lines.length > 0) entries.push(entry);
  }
  let foreignExpenses = 0;
  for (const expense of expenses) {
    if (expense.currency !== BASE_CURRENCY) foreignExpenses += 1;
    else if (expense.amountMinor > 0n) entries.push(expenseEntry(expense, input, accounts));
  }
  // Stable: a day's documents stay ahead of its expenses.
  entries.sort((a, b) => a.date.localeCompare(b.date));
  for (const entry of entries) {
    const sum = (side: Side) => entry.lines.filter((l) => l.side === side).reduce((s, l) => s + l.minor, 0n);
    if (sum('D') !== sum('C')) throw new Error(`uniform file: the ${entry.label} ${entry.ref?.number ?? ''} entry of ${entry.date} does not balance`);
  }
  return { entries, accounts, customerKeys, foreignExpenses };
}
