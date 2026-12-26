/**
 * MUT-1206 (ADR-426, amendment): the one map of accounting words that official exports print, in English, Arabic and
 * Hebrew. In-app text keeps the ordinary words (Income, Received, Owed); only what leaves the app as a ledger card, a
 * statement, the period pack or the uniform file's report uses these. Pure data, no imports: the portal cannot import
 * server code, so its statement CSV and public statement page keep their own copies and the root test
 * `src/hosted/i18n/__tests__/exportTerms.test.ts` fails when a copy drifts from this file.
 * Words: Basel approved them on the Review Desk, 2026-12-07 (MUT-1201 §5).
 */
export type ExportLang = 'en' | 'ar' | 'he';

export const EXPORT_LANGS: readonly ExportLang[] = ['en', 'ar', 'he'];

export interface ExportTerms {
  /** The period pack's income sheet and its Summary column. */
  revenue: string;
  /** A charge on a client's ledger card. */
  accountsReceivable: string;
  /** A payment received: the statement's movement and its received column. */
  cashReceipts: string;
  receiptReversed: string;
  expenses: string;
  settled: string;
  /** The statement's billed column. */
  billedAmount: string;
  currencyExchange: string;
  /** For when an export gains an exchange line; none carries one yet. */
  fxGainLoss: string;
  refund: string;
  creditNote: string;
}

export const EXPORT_TERMS: Readonly<Record<ExportLang, ExportTerms>> = {
  en: {
    revenue: 'Revenue',
    accountsReceivable: 'Accounts receivable',
    cashReceipts: 'Cash receipts',
    receiptReversed: 'Receipt reversed',
    expenses: 'Expenses',
    settled: 'Settled',
    billedAmount: 'Billed amount',
    currencyExchange: 'Currency exchange',
    fxGainLoss: 'FX gain/loss',
    refund: 'Refund',
    creditNote: 'Credit note',
  },
  ar: {
    revenue: 'الإيرادات',
    accountsReceivable: 'الذمم المدينة',
    cashReceipts: 'المقبوضات',
    receiptReversed: 'مقبوض معكوس',
    expenses: 'المصروفات',
    settled: 'مسدّد',
    billedAmount: 'المبلغ المفوتَر',
    currencyExchange: 'صرف العملات',
    fxGainLoss: 'أرباح وخسائر فروق العملة',
    refund: 'استرداد',
    creditNote: 'إشعار دائن',
  },
  he: {
    revenue: 'הכנסות',
    accountsReceivable: 'חייבים',
    cashReceipts: 'תקבולים',
    receiptReversed: 'תקבול מבוטל',
    expenses: 'הוצאות',
    settled: 'מסולק',
    billedAmount: 'סכום החיוב',
    currencyExchange: 'החלפת מטבע',
    fxGainLoss: 'הפרשי שער',
    refund: 'החזר',
    creditNote: 'זיכוי',
  },
};

/** Which term names each client-statement movement kind (the ledger card's rows and the statement CSV's Type column). */
export const STATEMENT_MOVEMENT_TERM = {
  CHARGE: 'accountsReceivable',
  PAYMENT: 'cashReceipts',
  PAYMENT_REVERSAL: 'receiptReversed',
  REFUND: 'refund',
  CREDIT: 'creditNote',
} as const satisfies Record<string, keyof ExportTerms>;
