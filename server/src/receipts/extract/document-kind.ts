import type { ReceiptDocumentKind } from '../../repositories/ports.js';
import { foldForMatch } from './normalize.js';
import type { Row } from './types.js';

/**
 * MUT-1421: what kind of document a scan is, from the words it prints as its title, in Hebrew, Arabic and English. Pure.
 *
 * The title zone is the first rows of the page: a title there is a title (rule 0.9); the same words in the body are an
 * item or a footer ("send your receipt to…") and never decide (rule 0.5, below the reader's floor, so never kept).
 * Longest title first: «חשבונית מס קבלה» is one kind, not a tax invoice and a receipt. Titles of different kinds on one
 * page (a bill that also says «קבלה» in its title zone) are a tie: nothing is said, and no chip shows. A card slip is a
 * masked card number beside an approval word, with no title at all.
 */

/** The rows that can hold a title. */
export const TITLE_ROWS = 8;
const RULE_TITLE = 0.9;
const RULE_SLIP = 0.8;

const alt = (...words: string[]) => `(?:${words.map((w) => foldForMatch(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|')})`;
const boundary = (body: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}])`, 'u');

/** Tax invoice and receipt in one title: «חשבונית מס/קבלה», «حاتورة ضريبية وإيصال», "tax invoice / receipt". */
const TAX_INVOICE_RECEIPT = boundary(
  `${alt('חשבונית מס')}\\s*[/\\-–]?\\s*${alt('קבלה')}|${alt('فاتورة ضريبية', 'فاتورة ضريبة')}\\s*[/\\-–]?\\s*و?\\s*${alt('ايصال', 'إيصال')}|${alt('tax invoice')}\\s*[/\\-–&]?\\s*(?:and\\s*)?${alt('receipt')}`,
);
/**
 * MUT-1799: a supplier's credit note: «חשבונית מס זיכוי» (also «חשבונית מס/זיכוי»), «חשבונית זיכוי», «תעודת זיכוי», «הודעת זיכוי»,
 * «إشعار دائن», "credit note", "credit memo". Only as a title. «עסקת זיכוי» (a card refund slip) and «שובר זיכוי» (a voucher) never match, and a
 * debit note («إشعار مدين», "debit note") is a supplier's charge: not here. «إشعار خصم» means different things by region: not a title word.
 */
const CREDIT_NOTE = boundary(
  `${alt('חשבונית מס')}\\s*[/\\-–]?\\s*${alt('זיכוי')}|${alt('חשבונית')}\\s+${alt('זיכוי')}|${alt(
    'תעודת זיכוי', 'הודעת זיכוי', 'اشعار دائن', 'إشعار دائن', 'إشعار إضافة دائن', 'فاتورة دائنة', 'tax credit note', 'credit note', 'credit memo', 'credit invoice',
  )}`,
);
/** A request to pay: a transaction invoice (חשבונית עסקה), a proforma. The older vendor spelling is matched by escape so a scan using it is still read; it is no longer our own wording (MUT-2153). */
const BILL = boundary(
  alt('\u05D7\u05E9\u05D1\u05D5\u05DF \u05E2\u05E1\u05E7\u05D4', 'חשבון עיסקה', 'חשבונית עסקה', 'חשבונית עיסקה', 'חשבונית פרופורמה', 'פרופורמה', 'فاتورة صفقة', 'فاتورة عملية', 'proforma invoice', 'pro forma invoice', 'proforma', 'pro forma'),
);
const TAX_INVOICE = boundary(alt('חשבונית מס', 'فاتورة ضريبية', 'فاتورة ضريبة', 'tax invoice'));
const RECEIPT = boundary(alt('קבלה', 'ايصال', 'إيصال', 'receipt'));

/**
 * MUT-2177: a delivery note («תעודת משלוח», «תעודת מסירה», «سند تسليم», «شهادة إرسال», "delivery note") and an order («הזמנת רכש», «הזמנה מספר»,
 * «طلبية», «أمر شراء», "purchase order"): papers that carry no money. Titles only. A bare «הזמנה» ("בגין הזמנה 7731" on a tax invoice) and a bare "PO" ("P.O. Box") are not words here.
 */
const DELIVERY_NOTE = boundary(alt('תעודת משלוח', 'תעודת מסירה', 'سند تسليم', 'سند التسليم', 'شهادة إرسال', 'شهادة ارسال', 'delivery note', 'delivery slip'));
const ORDER = boundary(alt('הזמנת רכש', 'הזמנת עבודה', 'הזמנה מספר', 'הזמנה מס', 'طلبية', 'أمر شراء', 'امر شراء', 'purchase order', 'order confirmation'));

const MASKED_CARD = /(?:[*xX•·]{2,}\s?\d{4}|\d{4}\s?[*xX•·]{2,}|\*{4,})/u;
const APPROVAL = boundary(alt('אישור', 'מספר אישור', 'אושר', 'approval', 'approved', 'auth code', 'اعتماد', 'موافقة'));

export interface DocumentKindReading {
  value: ReceiptDocumentKind;
  rule: number;
  conf: number;
}

function kindsOf(text: string): ReceiptDocumentKind[] {
  // «חשבונית מס זיכוי» is one kind, not a tax invoice: the credit title wins over the invoice words inside it.
  if (CREDIT_NOTE.test(text)) return ['CREDIT_NOTE'];
  if (TAX_INVOICE_RECEIPT.test(text)) return ['TAX_INVOICE_RECEIPT'];
  const found: ReceiptDocumentKind[] = [];
  if (BILL.test(text)) found.push('BILL');
  if (TAX_INVOICE.test(text)) found.push('TAX_INVOICE');
  // «קבלה» inside a tax invoice's «חשבונית מס» row is part of the title above; a row naming both is handled there.
  if (RECEIPT.test(text)) found.push('RECEIPT');
  if (DELIVERY_NOTE.test(text)) found.push('DELIVERY_NOTE');
  if (ORDER.test(text)) found.push('ORDER');
  return found;
}

export function classifyDocumentKind(rows: readonly Row[]): DocumentKindReading | null {
  const title = rows.slice(0, TITLE_ROWS);
  const kinds = new Set<ReceiptDocumentKind>();
  let conf = 1;
  for (const row of title) {
    const found = kindsOf(row.folded);
    if (found.length > 0) conf = Math.min(conf, row.conf);
    for (const kind of found) kinds.add(kind);
  }
  // A tax invoice and a receipt each titled on their own rows are the one document, an invoice-receipt.
  if (kinds.has('TAX_INVOICE') && kinds.has('RECEIPT')) {
    kinds.delete('TAX_INVOICE');
    kinds.delete('RECEIPT');
    kinds.add('TAX_INVOICE_RECEIPT');
  }
  // A credit note titled on its own row beside a «חשבונית מס» row is still the credit note.
  if (kinds.has('CREDIT_NOTE') && kinds.has('TAX_INVOICE')) kinds.delete('TAX_INVOICE');
  if (kinds.size === 1) return { value: [...kinds][0]!, rule: RULE_TITLE, conf };
  if (kinds.size > 1) return null;
  const masked = rows.some((r) => MASKED_CARD.test(r.text));
  const approved = rows.some((r) => APPROVAL.test(r.folded));
  if (masked && approved) return { value: 'CARD_SLIP', rule: RULE_SLIP, conf: Math.min(...rows.map((r) => r.conf)) };
  return null;
}
