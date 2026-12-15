import type { IssuedDocType } from './types.js';

/** The languages a document is printed in (Arabic first, ADR-077). */
export const DOCUMENT_LANGUAGES = ['ar', 'he', 'en'] as const;
export type DocumentLanguage = (typeof DOCUMENT_LANGUAGES)[number];

/** A document type's name in the document's language: its ledger rows' title ("חשבונית מס 1042") and the PDF's. MUT-2037: the Tax Authority's own names (glossary). */
export const DOC_TYPE_TITLES: Readonly<Record<DocumentLanguage, Readonly<Record<IssuedDocType, string>>>> = {
  he: { TAX_INVOICE: 'חשבונית מס', TAX_INVOICE_RECEIPT: 'חשבונית מס/קבלה', RECEIPT: 'קבלה', CREDIT_NOTE: 'חשבונית מס זיכוי', PAYMENT_REQUEST: 'חשבונית עסקה' },
  ar: { TAX_INVOICE: 'فاتورة ضريبية', TAX_INVOICE_RECEIPT: 'فاتورة ضريبية/إيصال', RECEIPT: 'إيصال', CREDIT_NOTE: 'إشعار دائن', PAYMENT_REQUEST: 'فاتورة صفقة' },
  en: { TAX_INVOICE: 'Tax invoice', TAX_INVOICE_RECEIPT: 'Tax invoice/receipt', RECEIPT: 'Receipt', CREDIT_NOTE: 'Credit note', PAYMENT_REQUEST: 'Transaction invoice' },
};

/** The titles printed by IL pack versions before {@link TITLES_RENAMED_IN_PACK}: a document issued then keeps them on every reprint. */
export const LEGACY_DOC_TYPE_TITLES: Readonly<Record<DocumentLanguage, Readonly<Record<IssuedDocType, string>>>> = {
  he: { TAX_INVOICE: 'חשבונית מס', TAX_INVOICE_RECEIPT: 'חשבונית מס קבלה', RECEIPT: 'קבלה', CREDIT_NOTE: 'חשבונית זיכוי', PAYMENT_REQUEST: 'דרישת תשלום' },
  ar: { TAX_INVOICE: 'فاتورة ضريبية', TAX_INVOICE_RECEIPT: 'فاتورة ضريبية وإيصال', RECEIPT: 'إيصال', CREDIT_NOTE: 'إشعار دائن', PAYMENT_REQUEST: 'طلب دفع' },
  en: { TAX_INVOICE: 'Tax invoice', TAX_INVOICE_RECEIPT: 'Tax invoice-receipt', RECEIPT: 'Receipt', CREDIT_NOTE: 'Credit note', PAYMENT_REQUEST: 'Payment request' },
};

/** MUT-2037: the IL pack version that introduced the glossary's document names. */
export const TITLES_RENAMED_IN_PACK = '1.3.0';

const versionParts = (v: string): number[] => v.split('.').map((n) => Number.parseInt(n, 10) || 0);
export function packBefore(version: string, than: string): boolean {
  const a = versionParts(version);
  const b = versionParts(than);
  for (let i = 0; i < 3; i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}

/** A document's type name as it was printed under the pack it was issued under (no version = the current names). */
export function docTypeTitle(language: DocumentLanguage, docType: IssuedDocType, packVersion?: string | null): string {
  return (packVersion && packBefore(packVersion, TITLES_RENAMED_IN_PACK) ? LEGACY_DOC_TYPE_TITLES : DOC_TYPE_TITLES)[language][docType];
}

/** MUT-662 (D16): the framed notice under a transaction invoice's title (the legal name stays "not a tax invoice"). */
export const PAYMENT_REQUEST_NOTICE: Readonly<Record<DocumentLanguage, string>> = {
  he: 'חשבונית עסקה · אינה חשבונית מס',
  ar: 'فاتورة صفقة · ليست فاتورة ضريبية',
  en: 'Transaction invoice · not a tax invoice',
};

export const LEGACY_PAYMENT_REQUEST_NOTICE: Readonly<Record<DocumentLanguage, string>> = {
  he: 'חשבון עסקה · אינו חשבונית מס',
  ar: 'طلب دفع · ليس فاتورة ضريبية',
  en: 'Payment request · not a tax invoice',
};

/** MUT-662: printed on a cancelled payment request's later copies. */
export const CANCELLED_MARK: Readonly<Record<DocumentLanguage, string>> = { he: 'בוטל', ar: 'ملغى', en: 'Cancelled' };

/**
 * MUT-662: how a number is shown on screens and PDFs. A payment request reads PR-0007 and its cancellation CX-0002 in
 * every language; the stored number (and the uniform file) stays the plain int. Other types print their number as is.
 */
export function documentNumberLabel(docType: IssuedDocType | 'CANCELLATION', number: number): string {
  if (docType === 'PAYMENT_REQUEST') return `PR-${String(number).padStart(4, '0')}`;
  if (docType === 'CANCELLATION') return `CX-${String(number).padStart(4, '0')}`;
  return String(number);
}

/** MUT-660: the one line Issue all prints when the entry has no title of its own. */
export const DEFAULT_LINE_DESCRIPTION: Readonly<Record<DocumentLanguage, string>> = {
  he: 'שירותים מקצועיים',
  ar: 'خدمات مهنية',
  en: 'Professional services',
};
