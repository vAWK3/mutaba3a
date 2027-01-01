import { isValidIsraeliRegistration, type Reading } from './fields.js';
import { ALLOCATION, CUSTOMER_NUMBER, hasKeyword, REGISTRATION } from './keywords.js';
import { foldForMatch } from './normalize.js';
import { otherInvoiceRows } from './other-invoice.js';
import { confOf } from './rows.js';
import { withoutReference } from './referenced-number.js';
import type { Row } from './types.js';

/**
 * MUT-1059 (D13): the number a receipt or invoice prints as its own: `מס' קבלה 4411`, `חשבונית מס/קבלה מספר 20458`,
 * `رقم الفاتورة: 3017`, `Receipt No. UESWCH-00020`, `Invoice #INV-2026-0042`. Read beside its label (the label's row,
 * the number just before the label on a right-to-left row, or the row under a label that ends its row), never
 * an allocation, registration or customer number, a date, an amount or a phone. When the receipt prints an invoice
 * number and a different receipt number, the one of the document's own kind (its title) wins; unknown kind, none.
 * Pure.
 */

const words = (...list: string[]) => list.map((w) => foldForMatch(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

/** The invoice or receipt words. Longest first, so `חשבונית מס/קבלה` wins over `חשבונית`. */
const RECEIPT_WORDS = ['קבלה', 'الايصال', 'ايصال', 'receipt', 'rcpt'];
const INVOICE_WORDS = ['חשבונית', 'الفاتورة', 'فاتورة ضريبية', 'فاتورة', 'invoice', 'inv', 'tax invoice', 'מסמך', 'المستند', 'مستند', 'document', 'doc'];
/** The words a title says (strong ones only: `inv` or `doc` appear inside other words). */
const TITLE_RECEIPT = ['קבלה', 'ايصال', 'receipt'];
const TITLE_INVOICE = ['חשבונית', 'فاتورة', 'invoice'];
const CREDIT_TITLES = words('חשבונית מס זיכוי', 'חשבונית מס/זיכוי', 'חשבונית זיכוי', 'תעודת זיכוי', 'הודעת זיכוי', 'إشعار دائن', 'اشعار دائن', 'tax credit note', 'credit note', 'credit memo');
const BASE = `(?:${CREDIT_TITLES}|${words('חשבונית מס/קבלה', 'חשבונית מס קבלה', 'חשבונית מס')}(?:\\s*/?\\s*${words('קבלה')})?|${words(...INVOICE_WORDS, ...RECEIPT_WORDS)})`;
/** `no.`, `מס'`, `מספר`, `رقم`, `#`: the word that says a number follows. */
const NUMBER_WORD = `(?:${words("מס'", 'מספר', 'מס', 'رقم', 'number', 'num', 'no', 'nr', 'n°')}|#)`;
const GAP = String.raw`[\s:#.|\-–—/'"]*`;
const TOKEN = String.raw`[a-z0-9][a-z0-9\-/_]{1,38}`;
/** A token followed by a currency is an amount (`קבלה 1500 ש"ח`), not a number. */
const CURRENCY_MARK = `(?:${words('₪', '$', '€', 'ש"ח', 'שח', 'nis', 'ils', 'usd', 'eur', 'jod', 'דולר', 'شيكل', 'دينار', 'دولار')})`;
const BASE_FORM = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?<pre>${NUMBER_WORD}\.?\s*)?(?<base>${BASE})(?![\p{L}])(?<post>\s*${NUMBER_WORD}(?![\p{L}])\.?)?(?<gap>${GAP})(?<num>${TOKEN})(?![\p{L}\d])(?![.,]\d)(?!\s*${CURRENCY_MARK})`,
  'gu',
);
/** A label that ends its row, whose number is before it or on the row under it. */
const LABEL_ONLY = new RegExp(String.raw`(?<![\p{L}\p{N}])(?<pre>${NUMBER_WORD}\.?\s*)?(?<base>${BASE})(?![\p{L}])(?<post>\s*${NUMBER_WORD}(?![\p{L}])\.?)?[\s:#.|\-–—/]*$`, 'u');
const LONE_TOKEN = new RegExp(String.raw`^[\s:#.|\-–—/]*(${TOKEN})[\s:#.|\-–—/]*$`, 'u');
const TRAILING_TOKEN = new RegExp(String.raw`(?:^|\s)(${TOKEN})[\s:#.|\-–—/]*$`, 'u');

/** A row with a `no.` / `מס'` / `رقم` word is a label row, not the title. */
const NUMBER_LABEL_ROW = new RegExp(String.raw`(?<![\p{L}\p{N}])${NUMBER_WORD}(?![\p{L}])`, 'u');
const RULE_NUMBERED = 0.9;
const RULE_BARE = 0.7;
const BARE_MIN_LENGTH = 4;
const MAX_LENGTH = 40;
const NINE_DIGITS = /^\d{9}$/;
const DATE_LIKE = /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/;

type Kind = 'invoice' | 'receipt' | 'both';
interface Candidate {
  value: string;
  kind: Kind;
  rule: number;
  conf: number;
}

function kindOf(base: string): Kind {
  const hasReceipt = RECEIPT_WORDS.some((w) => base.includes(foldForMatch(w)));
  const hasInvoice = INVOICE_WORDS.some((w) => base.includes(foldForMatch(w)));
  return hasReceipt && hasInvoice ? 'both' : hasReceipt ? 'receipt' : 'invoice';
}

/** A printed token that is a number of the document: has a digit, is no date, no registration, no barcode. */
function usable(token: string, bare: boolean): string | null {
  const value = token.replace(/[-/_]+$/, '');
  if (!/\d/.test(value) || value.length > MAX_LENGTH || DATE_LIKE.test(value)) return null;
  if (/^\d{13,}$/.test(value)) return null;
  if (bare && /^20\d{2}$/.test(value)) return null;
  if (bare && (value.length < BARE_MIN_LENGTH || (NINE_DIGITS.test(value) && isValidIsraeliRegistration(value)))) return null;
  return value.toUpperCase();
}

const OTHER_LABELS = [ALLOCATION, REGISTRATION];
const NUMBER_AFTER = new RegExp(String.raw`^[\s:#.|\-–—]*${TOKEN}`, 'u');
const NUMBER_BEFORE = new RegExp(String.raw`${TOKEN}[\s:#.|\-–—]*$`, 'u');

/**
 * MUT-1792: a row that also prints another number's label (a registration, an allocation or a customer number) keeps
 * its document number: each such label goes with the number beside it (after it; before it only when none follows, the
 * right-to-left order), and the rest of the row is read as usual. A row with only such a label is blank. Customer-number rows are not here (skipped whole).
 */
function withoutOtherLabels(folded: string): string {
  let out = folded;
  for (const set of OTHER_LABELS) {
    for (const pattern of set) {
      for (const m of [...out.matchAll(new RegExp(pattern.source, 'gu'))].reverse()) {
        const end = m.index + m[0].length;
        const after = NUMBER_AFTER.exec(out.slice(end));
        const before = after ? null : NUMBER_BEFORE.exec(out.slice(0, m.index));
        const from = before ? m.index - before[0].length : m.index;
        out = `${out.slice(0, from)} ${out.slice(end + (after ? after[0].length : 0))}`;
      }
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function candidatesIn(rows: readonly Row[]): Candidate[] {
  const out: Candidate[] = [];
  // MUT-2797: nor is a number in a sentence about another invoice, even when it is the only one read.
  const elsewhere = otherInvoiceRows(rows);
  rows.forEach((row, index) => {
    if (elsewhere.has(index)) return;
    // A customer-number row stays out whole: its columns come jumbled («מספר לקוח: תאריך חשבונית: 141263»), and the number is the customer's.
    if (hasKeyword(row.folded, CUSTOMER_NUMBER)) return;
    // MUT-1799: «בגין חשבונית 4471» names the invoice a credit note corrects, never the document's own number.
    const folded = withoutReference(withoutOtherLabels(row.folded));
    let matched = false;
    for (const m of folded.matchAll(BASE_FORM)) {
      matched = true;
      const bare = !m.groups!.pre && !m.groups!.post && !/[#'"]/.test(m.groups!.gap ?? '');
      const value = usable(m.groups!.num!, bare);
      if (value) out.push({ value, kind: kindOf(m.groups!.base!), rule: bare ? RULE_BARE : RULE_NUMBERED, conf: confOf(row, (part) => part.folded.includes(m.groups!.num!)) });
    }
    if (matched) return;
    const label = LABEL_ONLY.exec(folded);
    if (!label || (!label.groups!.pre && !label.groups!.post)) return;
    const before = TRAILING_TOKEN.exec(folded.slice(0, label.index));
    const below = elsewhere.has(index + 1) ? undefined : rows[index + 1];
    const under = below ? LONE_TOKEN.exec(below.folded) : null;
    const token = before?.[1] ?? under?.[1];
    const value = token ? usable(token, false) : null;
    if (value) out.push({ value, kind: kindOf(label.groups!.base!), rule: RULE_NUMBERED, conf: before ? row.conf : below!.conf });
  });
  return out;
}

/** The kind the receipt's own title says (a receipt, an invoice), from its first rows that are not label rows; null when it says both or neither. */
function titleKind(rows: readonly Row[]): 'invoice' | 'receipt' | null {
  const top = rows.slice(0, 4).filter((r) => !NUMBER_LABEL_ROW.test(r.folded)).map((r) => r.folded).join(' ');
  const receipt = TITLE_RECEIPT.some((w) => top.includes(foldForMatch(w)));
  const invoice = TITLE_INVOICE.some((w) => top.includes(foldForMatch(w)));
  return receipt === invoice ? null : receipt ? 'receipt' : 'invoice';
}

export function readDocumentNumber(rows: readonly Row[]): Reading<string> | null {
  const candidates = candidatesIn(rows);
  const best = (list: readonly Candidate[]): Reading<string> | null => {
    if (new Set(list.map((c) => c.value)).size !== 1) return null;
    const top = list.reduce((a, c) => (c.rule * c.conf > a.rule * a.conf ? c : a));
    return { value: top.value, rule: top.rule, conf: top.conf };
  };
  if (new Set(candidates.map((c) => c.value)).size <= 1) return best(candidates);
  const own = titleKind(rows);
  return own ? best(candidates.filter((c) => c.kind === own || c.kind === 'both')) : null;
}

/** MUT-2764: labels of a number that names one order, or one payment. Never a customer, account, card or terminal number. */
const ORDER_LABELS = words("מספר הזמנה", "מס' הזמנה", 'מס הזמנה', 'رقم الطلب', 'رقم الطلبية', 'order number', 'order no.', 'order no', 'order #', 'order id');
const PAYMENT_LABELS = words(
  'מספר אסמכתא', "מס' אסמכתא", 'אסמכתא', 'מספר אישור תשלום', 'מספר אישור', "מס' אישור", 'מספר עסקה', "מס' עסקה", 'מספר פעולה',
  'رقم التأكيد', 'رقم العملية', 'رقم المرجع', 'رقم الحوالة', 'رقم الإيصال البنكي',
  'confirmation number', 'confirmation no.', 'confirmation no', 'confirmation #', 'transaction number', 'transaction no.', 'transaction no', 'transaction id', 'reference number', 'reference no.', 'reference no', 'voucher number', 'voucher no.', 'voucher no',
);
const LABELLED_MIN = 4;

/** The one number printed beside one of `labels`: after it, before it (right to left), or alone on the row under it. */
function labelled(rows: readonly Row[], labels: string): Reading<string> | null {
  const label = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${labels})(?![\p{L}])`, 'u');
  const found: Reading<string>[] = [];
  rows.forEach((row, index) => {
    if (hasKeyword(row.folded, CUSTOMER_NUMBER)) return;
    const folded = withoutOtherLabels(row.folded);
    const at = label.exec(folded);
    if (!at) return;
    const after = folded.slice(at.index + at[0].length);
    const beside = new RegExp(String.raw`^${GAP}(${TOKEN})(?![\p{L}\d])(?![.,]\d)`, 'u').exec(after)?.[1] ?? TRAILING_TOKEN.exec(folded.slice(0, at.index))?.[1];
    const below = rows[index + 1];
    const under = !beside && below ? LONE_TOKEN.exec(below.folded)?.[1] : undefined;
    const token = beside ?? under;
    const value = token ? usable(token, false) : null;
    if (value && value.length >= LABELLED_MIN) found.push({ value, rule: RULE_NUMBERED, conf: under ? below!.conf : row.conf });
  });
  return new Set(found.map((f) => f.value)).size === 1 ? found[0]! : null;
}

export const readOrderNumber = (rows: readonly Row[]): Reading<string> | null => labelled(rows, ORDER_LABELS);
export const readPaymentNumber = (rows: readonly Row[]): Reading<string> | null => labelled(rows, PAYMENT_LABELS);
