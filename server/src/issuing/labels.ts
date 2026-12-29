import { issuedUnderCore } from '../jurisdictions/core.js';
import type { IssuedDocType } from './types.js';

/** The languages a document is printed in (Arabic first, ADR-077). */
export const DOCUMENT_LANGUAGES = ['ar', 'he', 'en'] as const;
export type DocumentLanguage = (typeof DOCUMENT_LANGUAGES)[number];

/** A document type's name in the document's language: its ledger rows' title ("חשבונית מס 1042") and the PDF's. MUT-2037: the Tax Authority's own names (glossary). */
export const DOC_TYPE_TITLES: Readonly<Record<DocumentLanguage, Readonly<Record<IssuedDocType, string>>>> = {
  he: { TAX_INVOICE: 'חשבונית מס', TAX_INVOICE_RECEIPT: 'חשבונית מס/קבלה', RECEIPT: 'קבלה', CREDIT_NOTE: 'חשבונית מס זיכוי', PAYMENT_REQUEST: 'חשבונית עסקה', QUOTE: 'הצעת מחיר', DELIVERY_NOTE: 'תעודת משלוח' },
  // MUT-2143: «سند تسليم», Basel's choice of 2026-12-18 (glossary row delivery-note).
  ar: { TAX_INVOICE: 'فاتورة ضريبية', TAX_INVOICE_RECEIPT: 'فاتورة ضريبية/إيصال', RECEIPT: 'إيصال', CREDIT_NOTE: 'إشعار دائن', PAYMENT_REQUEST: 'فاتورة صفقة', QUOTE: 'عرض سعر', DELIVERY_NOTE: 'سند تسليم' },
  en: { TAX_INVOICE: 'Tax invoice', TAX_INVOICE_RECEIPT: 'Tax invoice/receipt', RECEIPT: 'Receipt', CREDIT_NOTE: 'Credit note', PAYMENT_REQUEST: 'Transaction invoice', QUOTE: 'Quote', DELIVERY_NOTE: 'Delivery note' },
};

/** The titles printed by IL pack versions before {@link TITLES_RENAMED_IN_PACK}: a document issued then keeps them on every reprint. */
export const LEGACY_DOC_TYPE_TITLES: Readonly<Record<DocumentLanguage, Readonly<Record<IssuedDocType, string>>>> = {
  he: { TAX_INVOICE: 'חשבונית מס', TAX_INVOICE_RECEIPT: 'חשבונית מס קבלה', RECEIPT: 'קבלה', CREDIT_NOTE: 'חשבונית זיכוי', PAYMENT_REQUEST: 'דרישת תשלום', QUOTE: 'הצעת מחיר', DELIVERY_NOTE: 'תעודת משלוח' },
  ar: { TAX_INVOICE: 'فاتورة ضريبية', TAX_INVOICE_RECEIPT: 'فاتورة ضريبية وإيصال', RECEIPT: 'إيصال', CREDIT_NOTE: 'إشعار دائن', PAYMENT_REQUEST: 'طلب دفع', QUOTE: 'عرض سعر', DELIVERY_NOTE: 'سند تسليم' },
  en: { TAX_INVOICE: 'Tax invoice', TAX_INVOICE_RECEIPT: 'Tax invoice-receipt', RECEIPT: 'Receipt', CREDIT_NOTE: 'Credit note', PAYMENT_REQUEST: 'Payment request', QUOTE: 'Quote', DELIVERY_NOTE: 'Delivery note' },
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

/**
 * MUT-2419 (ADR-785): the types' names under the core rules: no country's legal title. Core issues four of them; the
 * others are named so the record is total. Arabic and Hebrew are drafts until Basel approves them.
 */
const CORE_DOC_TYPE_TITLES: Readonly<Record<DocumentLanguage, Readonly<Record<IssuedDocType, string>>>> = {
  he: { ...DOC_TYPE_TITLES.he, TAX_INVOICE: 'חשבונית', CREDIT_NOTE: 'הודעת זיכוי' },
  ar: { ...DOC_TYPE_TITLES.ar, TAX_INVOICE: 'فاتورة' },
  en: { ...DOC_TYPE_TITLES.en, TAX_INVOICE: 'Invoice' },
};

/** A document type's current name in a mail, a message or a list, by the rules its document was issued under. */
export function docTypeName(language: DocumentLanguage, docType: IssuedDocType, rulesVersion?: string | null): string {
  return (issuedUnderCore(rulesVersion) ? CORE_DOC_TYPE_TITLES : DOC_TYPE_TITLES)[language][docType];
}

/** A document's type name as it was printed under the pack it was issued under (no version = the current names). */
export function docTypeTitle(language: DocumentLanguage, docType: IssuedDocType, packVersion?: string | null): string {
  if (issuedUnderCore(packVersion)) return docTypeName(language, docType, packVersion);
  return (packVersion && packBefore(packVersion, TITLES_RENAMED_IN_PACK) ? LEGACY_DOC_TYPE_TITLES : DOC_TYPE_TITLES)[language][docType];
}

/** MUT-662 (D16): the framed notice under a transaction invoice's title (the legal name stays "not a tax invoice"). */
export const PAYMENT_REQUEST_NOTICE: Readonly<Record<DocumentLanguage, string>> = {
  he: 'חשבונית עסקה · אינה חשבונית מס',
  ar: 'فاتورة صفقة · ليست فاتورة ضريبية',
  en: 'Transaction invoice · not a tax invoice',
};

export const LEGACY_PAYMENT_REQUEST_NOTICE: Readonly<Record<DocumentLanguage, string>> = {
  he: 'חשבונית עסקה · אינו חשבונית מס',
  ar: 'طلب دفع · ليس فاتورة ضريبية',
  en: 'Payment request · not a tax invoice',
};

/**
 * MUT-1975 (N1, N2): the one line a share of a quote starts as, in the quote's language. It names the quote, never the
 * document it becomes (the type's own name stays in DOC_TYPE_TITLES alone). Arabic is a draft until the arabic-copy-pass.
 */
export const QUOTE_SHARE_LINE: Readonly<Record<DocumentLanguage, { percent: (percent: string, quote: string) => string; amount: (quote: string) => string; remaining: (quote: string) => string }>> = {
  he: { percent: (p, q) => `${p}% מהצעת מחיר ${q}`, amount: (q) => `חלק מהצעת מחיר ${q}`, remaining: (q) => `יתרת הצעת מחיר ${q}` },
  ar: { percent: (p, q) => `${p}% من عرض السعر ${q}`, amount: (q) => `جزء من عرض السعر ${q}`, remaining: (q) => `رصيد عرض السعر ${q}` },
  en: { percent: (p, q) => `${p}% of quote ${q}`, amount: (q) => `Part of quote ${q}`, remaining: (q) => `Remaining balance of quote ${q}` },
};

/**
 * MUT-2143 (ADR-639): the framed line under a delivery note's title (our choice; no legal text requires it).
 */
export const DELIVERY_NOTE_NOTICE: Readonly<Record<DocumentLanguage, string>> = {
  he: 'אינה חשבונית מס',
  ar: 'ليست فاتورة ضريبية',
  en: 'Not a tax invoice',
};

/** MUT-1975: added to a quote's notice on a copy produced after its valid-until date. */
export const EXPIRED_MARK: Readonly<Record<DocumentLanguage, string>> = { he: 'פג תוקף', ar: 'منتهي', en: 'Expired' };

/** MUT-662: printed on a cancelled payment request's later copies (MUT-1975: and a cancelled quote's). */
export const CANCELLED_MARK: Readonly<Record<DocumentLanguage, string>> = { he: 'בוטל', ar: 'ملغى', en: 'Cancelled' };

/**
 * MUT-662: how a number is shown on screens and PDFs. A payment request reads PR-0007 and its cancellation CX-0002 in
 * every language; the stored number (and the uniform file) stays the plain int. MUT-1975: a quote reads QT-0007.
 * MUT-2143: a delivery note reads 200-0007 (its own series, the Tax Authority's code first). Other types print their
 * number as is.
 */
export function documentNumberLabel(docType: IssuedDocType | 'CANCELLATION', number: number): string {
  if (docType === 'PAYMENT_REQUEST') return `PR-${String(number).padStart(4, '0')}`;
  if (docType === 'QUOTE') return `QT-${String(number).padStart(4, '0')}`;
  if (docType === 'DELIVERY_NOTE') return `200-${String(number).padStart(4, '0')}`;
  if (docType === 'CANCELLATION') return `CX-${String(number).padStart(4, '0')}`;
  return String(number);
}

/** MUT-660: the one line Issue all prints when the entry has no title of its own. */
export const DEFAULT_LINE_DESCRIPTION: Readonly<Record<DocumentLanguage, string>> = {
  he: 'שירותים מקצועיים',
  ar: 'خدمات مهنية',
  en: 'Professional services',
};
