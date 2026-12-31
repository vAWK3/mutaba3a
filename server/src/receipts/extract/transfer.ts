import { moneyIn } from './amounts.js';
import { currenciesOn, readCurrency } from './currency.js';
import { readDate, readRowDate, type DateWindow } from './dates.js';
import { classifyDocumentKind, TITLE_ROWS } from './document-kind.js';
import { hasKeyword, keywords } from './keywords.js';
import { foldForMatch } from './normalize.js';
import { currencyExponent, type Currency } from '../../money.js';
import type { Row } from './types.js';

/**
 * MUT-1576: a bank's confirmation that a transfer went out. It is one only when a title in the first rows says so and a
 * payee or transfer-amount label is there, and no invoice or receipt title is. Only the payee's name is kept: never an
 * account or ID number. Pure.
 */

const TITLE = keywords(
  'אישור העברה', 'אישור ביצוע העברה', 'העברה בנקאית', 'אישור תשלום בהעברה',
  'إشعار تحويل', 'تأكيد تحويل', 'تأكيد حوالة', 'إشعار حوالة',
  'transfer confirmation', 'payment confirmation',
);
const PAYEE_LABELS = ['שם המוטב', 'שם מוטב', 'מוטב', 'שם המקבל', 'לטובת', 'اسم المستفيد', 'المستفيد', 'beneficiary name', 'beneficiary', 'payee name', 'payee', 'recipient name', 'recipient'];
const AMOUNT_LABEL = keywords('סכום ההעברה', 'סכום העברה', 'סכום', 'مبلغ التحويل', 'مبلغ الحوالة', 'المبلغ', 'transfer amount', 'amount transferred', 'payment amount', 'amount');
/** A row naming a fee or a balance never holds the amount transferred. */
const NOT_AMOUNT = keywords('עמלה', 'עמלת', 'העמלה', 'יתרה', 'היתרה', 'عمولة', 'العمولة', 'رسوم', 'الرسوم', 'رصيد', 'الرصيد', 'fee', 'fees', 'commission', 'charges', 'balance');
const DATE_LABEL = keywords('תאריך ביצוע', 'תאריך ערך', 'תאריך העברה', 'תאריך ההעברה', 'تاريخ التنفيذ', 'تاريخ القيمة', 'تاريخ التحويل', 'execution date', 'value date', 'transfer date', 'payment date');
const DID_NOT_HAPPEN = keywords('נדחתה', 'נדחה', 'בוטלה', 'מבוטלת', 'נכשלה', 'עתידית', 'مرفوضة', 'مرفوض', 'ملغاة', 'ألغيت', 'فشلت', 'مجدولة', 'rejected', 'cancelled', 'canceled', 'failed', 'declined', 'scheduled');
/** Words that make a label's row about an account, not a name («חשבון המוטב», "Beneficiary account"). */
const ACCOUNT_WORDS = /(?:account|bank|iban|branch|address|\bid\b|חשבון|בנק|סניף|ת"ז|حساب|بنك|فرع|هوية)/iu;

/** The confidence rule of every field a transfer's labels give. */
export const TRANSFER_RULE = 0.9;
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PAYEE = new RegExp(`(?<![\\p{L}])(?:${PAYEE_LABELS.map(escaped).join('|')})(?![\\p{L}])\\s*[:\\-–]?\\s*(.*)$`, 'iu');

export interface TransferReading {
  /** Rejected, cancelled, future-dated or money received: nothing is suggested as spending. */
  blank: boolean;
  payee: { value: string; conf: number } | null;
  amount: { minor: bigint; conf: number } | null;
  currency: { code: Currency; conf: number } | null;
  date: { iso: string; conf: number } | null;
}

const nameOf = (text: string): string | null => {
  const name = text.replace(/[\s,:\-–]*[\d*•\-/]{4,}.*$/u, '').trim();
  return (name.match(/\p{L}/gu)?.length ?? 0) >= 2 && name.length <= 200 && !ACCOUNT_WORDS.test(name) ? name : null;
};

function payeeOf(rows: readonly Row[]): TransferReading['payee'] {
  for (const [i, row] of rows.entries()) {
    const found = PAYEE.exec(row.text);
    if (!found || ACCOUNT_WORDS.test(row.text.slice(0, found.index))) continue;
    const rest = found[1]!.trim();
    const under = rows[i + 1];
    const value = rest ? nameOf(rest) : under && !under.text.includes(':') ? nameOf(under.text) : null;
    if (value) return { value, conf: rest ? row.conf : under!.conf };
  }
  return null;
}

/** The amount beside its label (or alone on the line under it); two different ones, or two currencies, are none. */
function amountOf(rows: readonly Row[]): { amount: TransferReading['amount']; currency: TransferReading['currency']; labelled: boolean } {
  const labelled = rows.flatMap((row, i) => {
    if (!hasKeyword(row.folded, AMOUNT_LABEL) || hasKeyword(row.folded, NOT_AMOUNT)) return [];
    const under = rows[i + 1];
    return [moneyIn(row.text, null, true).length || !under ? row : under];
  });
  const named = new Set(labelled.flatMap((row) => currenciesOn(row).supported));
  const elsewhere = named.size ? null : readCurrency(rows, null);
  const code = named.size === 1 ? [...named][0]! : (elsewhere?.code ?? null);
  const found = labelled.flatMap((row) => moneyIn(row.text, code ? currencyExponent(code) : null, true).map((minor) => ({ minor, conf: row.conf })));
  const one = named.size <= 1 && new Set(found.map((f) => f.minor)).size === 1 ? found[0]! : null;
  return { amount: one, currency: code && named.size <= 1 ? { code, conf: elsewhere?.conf ?? labelled[0]?.conf ?? 1 } : null, labelled: labelled.length > 0 };
}

export function readTransfer(rows: readonly Row[], options: { window: DateWindow | null; ownNames?: readonly string[] | undefined }): TransferReading | null {
  if (!rows.slice(0, TITLE_ROWS).some((row) => hasKeyword(row.folded, TITLE))) return null;
  const kind = classifyDocumentKind(rows);
  if (kind && kind.value !== 'CARD_SLIP') return null;
  const payee = payeeOf(rows);
  const { amount, currency, labelled } = amountOf(rows);
  if (!payee && !labelled) return null;

  const dateRow = rows.find((row) => hasKeyword(row.folded, DATE_LABEL) && readRowDate(row) !== null);
  const printed = dateRow ? readRowDate(dateRow) : null;
  const date = printed ? readRowDate(dateRow!, options.window) : readDate(rows, options.window);
  const future = printed !== null && options.window !== null && printed.iso > options.window.to;
  const received = payee !== null && (options.ownNames ?? []).some((own) => foldForMatch(own) === foldForMatch(payee.value));
  const blank = future || received || rows.some((row) => hasKeyword(row.folded, DID_NOT_HAPPEN));
  return { blank, payee, amount, currency, date: date ? { iso: date.iso, conf: date.conf } : null };
}
