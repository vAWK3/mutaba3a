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
/** A request to pay: the Israeli «חשבון עסקה», a proforma. */
const BILL = boundary(
  alt('חשבון עסקה', 'חשבון עיסקה', 'חשבונית עסקה', 'חשבונית עיסקה', 'חשבונית פרופורמה', 'פרופורמה', 'فاتورة صفقة', 'فاتورة عملية', 'proforma invoice', 'pro forma invoice', 'proforma', 'pro forma'),
);
const TAX_INVOICE = boundary(alt('חשבונית מס', 'فاتورة ضريبية', 'فاتورة ضريبة', 'tax invoice'));
const RECEIPT = boundary(alt('קבלה', 'ايصال', 'إيصال', 'receipt'));

const MASKED_CARD = /(?:[*xX•·]{2,}\s?\d{4}|\d{4}\s?[*xX•·]{2,}|\*{4,})/u;
const APPROVAL = boundary(alt('אישור', 'מספר אישור', 'אושר', 'approval', 'approved', 'auth code', 'اعتماد', 'موافقة'));

export interface DocumentKindReading {
  value: ReceiptDocumentKind;
  rule: number;
  conf: number;
}

function kindsOf(text: string): ReceiptDocumentKind[] {
  if (TAX_INVOICE_RECEIPT.test(text)) return ['TAX_INVOICE_RECEIPT'];
  const found: ReceiptDocumentKind[] = [];
  if (BILL.test(text)) found.push('BILL');
  if (TAX_INVOICE.test(text)) found.push('TAX_INVOICE');
  // «קבלה» inside a tax invoice's «חשבונית מס» row is part of the title above; a row naming both is handled there.
  if (RECEIPT.test(text)) found.push('RECEIPT');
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
  if (kinds.size === 1) return { value: [...kinds][0]!, rule: RULE_TITLE, conf };
  if (kinds.size > 1) return null;
  const masked = rows.some((r) => MASKED_CARD.test(r.text));
  const approved = rows.some((r) => APPROVAL.test(r.folded));
  if (masked && approved) return { value: 'CARD_SLIP', rule: RULE_SLIP, conf: Math.min(...rows.map((r) => r.conf)) };
  return null;
}
