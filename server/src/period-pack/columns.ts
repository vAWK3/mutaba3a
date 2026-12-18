import { EXPORT_TERMS } from '../export-terms/terms.js';
import type { UserLocale } from '../repositories/ports.js';

/**
 * MUT-314 (ADR-248): every word a period download writes, in English, Arabic and Hebrew (the downloader's language, 13235):
 * sheet names, column headers and widths, the Summary's labels, the index's columns, and the few coded values a
 * reader sees (VAT treatment, payment method, source). The one place a column list lives (red flag 8).
 * MUT-1206 (ADR-426): the money words (Revenue, Expenses) come from the export terms map; keys, order and widths are fixed.
 */
export type Lang = UserLocale;
type Words = Readonly<Record<Lang, string>>;

export interface Column {
  key: string;
  label: Words;
  width: number;
}

/** A term in all three languages, from the export terms map. */
const term = (name: 'revenue' | 'expenses'): Words => ({ en: EXPORT_TERMS.en[name], ar: EXPORT_TERMS.ar[name], he: EXPORT_TERMS.he[name] });

const col = (key: string, en: string, ar: string, he: string, width: number): Column => ({ key, label: { en, ar, he }, width });

export const SHEET_NAMES = {
  expenses: term('expenses'),
  income: term('revenue'),
  summary: { en: 'Summary', ar: 'الملخص', he: 'סיכום' },
} as const satisfies Record<string, Words>;

export const EXPENSE_COLUMNS: readonly Column[] = [
  col('ref', 'Ref', 'رقم القيد', 'מס׳ רשומה', 9),
  col('date', 'Date', 'التاريخ', 'תאריך', 12),
  col('vendor', 'Supplier', 'المورّد', 'ספק', 24),
  col('description', 'Description', 'الوصف', 'תיאור', 30),
  col('category', 'Category', 'الفئة', 'קטגוריה', 18),
  col('client', 'Client', 'الزبون', 'לקוח', 22),
  col('project', 'Project', 'المشروع', 'פרויקט', 22),
  col('currency', 'Currency', 'العملة', 'מטבע', 9),
  col('amount', 'Amount', 'المبلغ', 'סכום', 14),
  col('net', 'Net', 'الصافي', 'נטו', 14),
  col('vat', 'VAT', 'الضريبة', 'מע״מ', 12),
  col('vatRate', 'VAT rate %', 'نسبة الضريبة %', 'שיעור מע״מ %', 11),
  col('vatTreatment', 'VAT treatment', 'المعاملة الضريبية', 'סיווג מע״מ', 18),
  col('notes', 'Notes', 'ملاحظات', 'הערות', 30),
  col('receipts', 'Receipts', 'الإيصالات', 'קבלות', 10),
  col('receiptFiles', 'Receipt files', 'ملفات الإيصالات', 'קבצי קבלות', 30),
  col('loggedBy', 'Logged by', 'سجّله', 'נרשם על ידי', 20),
  col('loggedAt', 'Logged at', 'وقت التسجيل', 'זמן הרישום', 17),
  // MUT-1059: the time the receipt printed (HH:MM), blank when none was read.
  col('receiptTime', 'Receipt time', 'وقت الإيصال', 'שעת הקבלה', 12),
  col('id', 'Id', 'المعرّف', 'מזהה', 38),
];

export const INCOME_COLUMNS: readonly Column[] = [
  col('ref', 'Ref', 'رقم القيد', 'מס׳ רשומה', 9),
  col('date', 'Date received', 'تاريخ الاستلام', 'תאריך התשלום', 13),
  col('client', 'Client', 'الزبون', 'לקוח', 22),
  col('project', 'Project', 'المشروع', 'פרויקט', 22),
  col('currency', 'Currency', 'العملة', 'מטבע', 9),
  col('amount', 'Amount', 'المبلغ', 'סכום', 14),
  col('method', 'Method', 'طريقة الدفع', 'אמצעי תשלום', 14),
  col('reference', 'Reference', 'المرجع', 'אסמכתא', 18),
  col('receiptNumber', 'Receipt number', 'رقم الإيصال', 'מס׳ קבלה', 16),
  // MUT-660: invoicing profiles only (report.ts drops it elsewhere).
  col('invoiceStatus', 'invoice_status', 'invoice_status', 'invoice_status', 16),
  col('notes', 'Notes', 'ملاحظات', 'הערות', 30),
  col('source', 'Source', 'المصدر', 'מקור', 11),
  col('loggedBy', 'Logged by', 'سجّله', 'נרשם על ידי', 20),
  col('loggedAt', 'Logged at', 'وقت التسجيل', 'זמן הרישום', 17),
  col('id', 'Id', 'المعرّف', 'מזהה', 38),
];

export const SUMMARY_LABELS = {
  profile: { en: 'Profile', ar: 'الملف', he: 'פרופיל' },
  from: { en: 'From', ar: 'من', he: 'מתאריך' },
  to: { en: 'To', ar: 'إلى', he: 'עד תאריך' },
  generatedAt: { en: 'Generated at', ar: 'أُنشئ في', he: 'הופק ב' },
  activity: { en: 'Line of business', ar: 'مجال العمل', he: 'תחום פעילות' },
  firstRecord: { en: 'First record', ar: 'أول قيد', he: 'רשומה ראשונה' },
} as const satisfies Record<string, Words>;

/** The Summary's per-currency table: never summed across currencies (ADR-004). */
export const SUMMARY_COLUMNS: readonly Column[] = [
  col('currency', 'Currency', 'العملة', 'מטבע', 14),
  col('expenses', EXPORT_TERMS.en.expenses, EXPORT_TERMS.ar.expenses, EXPORT_TERMS.he.expenses, 11),
  col('gross', 'Expenses gross', 'إجمالي المصروفات', 'הוצאות ברוטו', 16),
  col('net', 'Expenses net', 'صافي المصروفات', 'הוצאות נטו', 16),
  col('vat', 'Expenses VAT', 'ضريبة المصروفات', 'מע״מ הוצאות', 16),
  col('income', EXPORT_TERMS.en.revenue, EXPORT_TERMS.ar.revenue, EXPORT_TERMS.he.revenue, 11),
  col('incomeTotal', `${EXPORT_TERMS.en.revenue} total`, `إجمالي ${EXPORT_TERMS.ar.revenue}`, `סה״כ ${EXPORT_TERMS.he.revenue}`, 16),
];

/** The receipts zip's index.csv (D8): one line per receipt file. */
export const INDEX_COLUMNS: readonly Column[] = [
  col('file', 'File', 'الملف', 'קובץ', 0),
  col('ref', 'Ref', 'رقم القيد', 'מס׳ רשומה', 0),
  col('date', 'Date', 'التاريخ', 'תאריך', 0),
  col('vendor', 'Supplier', 'المورّد', 'ספק', 0),
  col('currency', 'Currency', 'العملة', 'מטבע', 0),
  col('amount', 'Amount', 'المبلغ', 'סכום', 0),
  col('status', 'Status', 'الحالة', 'סטטוס', 0),
  col('rowId', 'Row id', 'معرّف القيد', 'מזהה רשומה', 0),
];

/**
 * MUT-1336: the library's selection zip's index.csv, one line per receipt file. Invoice date: the filed expense's or bill's
 * date, else the date read, else blank. Upload date: the day it arrived. Status: To review or Filed; Source: Upload or Email;
 * File status: `ok` or `missing`.
 */
export const SELECTION_INDEX_COLUMNS: readonly Column[] = [
  col('invoiceDate', 'Invoice date', 'تاريخ الفاتورة', 'תאריך החשבונית', 0),
  col('uploadDate', 'Upload date', 'تاريخ الرفع', 'תאריך ההעלאה', 0),
  col('vendor', 'Supplier', 'المورّد', 'ספק', 0),
  col('amount', 'Amount', 'المبلغ', 'סכום', 0),
  col('currency', 'Currency', 'العملة', 'מטבע', 0),
  col('status', 'Status', 'الحالة', 'סטטוס', 0),
  col('source', 'Source', 'المصدر', 'מקור', 0),
  col('originalName', 'File name', 'اسم الملف', 'שם הקובץ', 0),
  col('file', 'File', 'الملف', 'קובץ', 0),
  col('fileStatus', 'File status', 'حالة الملف', 'מצב הקובץ', 0),
];

export const RECEIPT_STATUS_LABELS = {
  TO_REVIEW: { en: 'To review', ar: 'للمراجعة', he: 'לבדיקה' },
  FILED: { en: 'Filed', ar: 'مُدرجة', he: 'נרשמה' },
} as const satisfies Record<string, Words>;

export const RECEIPT_SOURCE_LABELS = {
  UPLOAD: { en: 'Upload', ar: 'رفع', he: 'העלאה' },
  EMAIL: { en: 'Email', ar: 'بريد', he: 'דוא״ל' },
} as const satisfies Record<string, Words>;

/**
 * MUT-1170: the documents zip's index.csv, one line per file in `receipts/` and `issued/`. Kind is `receipt` or `issued`;
 * Party is a receipt's vendor or a document's client; Print is an issued file's `original` (the signed original as kept)
 * or `copy` (a signed copy made for the zip), blank for a receipt. Row id: the expense's, or the document's.
 */
export const DOCUMENTS_INDEX_COLUMNS: readonly Column[] = [
  col('kind', 'Kind', 'النوع', 'סוג', 0),
  col('file', 'File', 'الملف', 'קובץ', 0),
  col('ref', 'Ref', 'رقم القيد', 'מס׳ רשומה', 0),
  col('date', 'Date', 'التاريخ', 'תאריך', 0),
  col('party', 'Supplier or client', 'المورّد أو الزبون', 'ספק או לקוח', 0),
  col('currency', 'Currency', 'العملة', 'מטבע', 0),
  col('amount', 'Amount', 'المبلغ', 'סכום', 0),
  col('status', 'Status', 'الحالة', 'סטטוס', 0),
  col('print', 'Original or copy', 'أصل أو نسخة', 'מקור או העתק', 0),
  // MUT-2056: the customer's order number on an issued document, blank for a receipt file and a document without one.
  col('orderRef', 'Customer order no.', 'رقم طلب الزبون', 'מס׳ הזמנת לקוח', 0),
  col('rowId', 'Row id', 'معرّف القيد', 'מזהה רשומה', 0),
];

export const VAT_TREATMENT_LABELS: Readonly<Record<string, Words>> = {
  STANDARD_RATED: { en: 'Standard rated', ar: 'خاضع للنسبة الأساسية', he: 'שיעור רגיל' },
  ZERO_RATED: { en: 'Zero rated', ar: 'نسبة صفرية', he: 'שיעור אפס' },
  EXEMPT: { en: 'Exempt', ar: 'معفى', he: 'פטור' },
  OUT_OF_SCOPE: { en: 'Out of scope', ar: 'خارج نطاق الضريبة', he: 'מחוץ לתחום המס' },
};

export const PAYMENT_METHOD_LABELS: Readonly<Record<string, Words>> = {
  CASH: { en: 'Cash', ar: 'نقدًا', he: 'מזומן' },
  BANK: { en: 'Bank', ar: 'تحويل بنكي', he: 'העברה בנקאית' },
  // MUT-1448 (ADR-480).
  CARD: { en: 'Card', ar: 'بطاقة', he: 'כרטיס אשראי' },
  CHEQUE: { en: 'Cheque', ar: 'شيك', he: 'שיק' },
};

/** MUT-1810: the note on a supplier credit's Expenses row (Arabic and Hebrew drafts, docs/i18n/arabic-copy.md). */
export const SUPPLIER_CREDIT_NOTE = { en: 'Supplier credit note', ar: 'إشعار دائن من المورّد', he: 'חשבונית זיכוי מספק' } as const satisfies Words;

/** MUT-643: the note on a refund's Income row. */
export const REFUND_NOTE = { en: 'Refund with a credit note', ar: 'مبلغ مُعاد مع إشعار دائن', he: 'החזר עם חשבונית זיכוי' } as const satisfies Words;

export const SOURCE_LABELS = {
  CAPTURE: { en: 'MTB3A', ar: 'متابعة', he: 'MTB3A' },
  INTEGRATION: { en: 'Malafat', ar: 'Malafat', he: 'Malafat' },
  ISSUED_DOCUMENT: { en: 'Issued document', ar: 'مستند صادر', he: 'מסמך שהופק' },
} as const satisfies Record<string, Words>;

/** MUT-1416: the Summary's Line of business value, in the downloader's language. */
export const ACTIVITY_LABELS = {
  SERVICES: { en: 'Services', ar: 'خدمات', he: 'מתן שירותים' },
  LIBERAL_PROFESSION: { en: 'Liberal profession', ar: 'مهنة حرة', he: 'מקצוע חופשי' },
} as const satisfies Record<string, Words>;

export const headersOf = (columns: readonly Column[], lang: Lang): string[] => columns.map((c) => c.label[lang]);
