import type { DocumentLanguage } from '../issuing/labels.js';
import { formatMoney, type Currency } from '../money.js';
import { fontRuns, type PdfFontFamily } from '../pdf/fonts.js';
import { printPdf } from '../pdf/print.js';
import { csvDocument, type CsvCell } from '../period-pack/index.js';
import { STATEMENT_FONTS } from '../statements/pdf/layout.js';
import { longDate } from '../statements/pdf/model.js';

/** MUT-1287: a report as CSV and as PDF, in ar, en or he. One table: text columns, then amount columns. */
export interface ReportTable {
  title: ReportTitle;
  from: string | null;
  to: string;
  currency: string;
  columns: ReportColumn[];
  rows: Array<Array<string | bigint>>;
}

const LABELS = {
  trialBalance: ['ميزان المراجعة', 'Trial balance', 'מאזן בוחן'],
  accountCard: ['كشف حساب الأستاذ', 'Account card', 'כרטסת חשבון'],
  profitAndLoss: ['قائمة الأرباح والخسائر', 'Profit and loss', 'דוח רווח והפסד'],
  balanceSheet: ['الميزانية العمومية', 'Balance sheet', 'מאזן'],
  code: ['الرمز', 'Code', 'קוד'],
  account: ['الحساب', 'Account', 'חשבון'],
  opening: ['رصيد أول المدة', 'Opening', 'יתרת פתיחה'],
  debit: ['مدين', 'Debit', 'חובה'],
  credit: ['دائن', 'Credit', 'זכות'],
  closing: ['رصيد آخر المدة', 'Closing', 'יתרת סגירה'],
  date: ['التاريخ', 'Date', 'תאריך'],
  number: ['رقم القيد', 'Entry', 'מס׳ פקודה'],
  memo: ['البيان', 'Details', 'פרטים'],
  balance: ['الرصيد', 'Balance', 'יתרה'],
  amount: ['المبلغ', 'Amount', 'סכום'],
  total: ['المجموع', 'Total', 'סה״כ'],
  income: ['الإيرادات', 'Income', 'הכנסות'],
  expenses: ['المصروفات', 'Expenses', 'הוצאות'],
  net: ['صافي الربح', 'Net profit', 'רווח נקי'],
  assets: ['الأصول', 'Assets', 'נכסים'],
  liabilities: ['الالتزامات', 'Liabilities', 'התחייבויות'],
  equity: ['حقوق الملكية', 'Equity', 'הון'],
  earnings: ['أرباح لم تُقفل', 'Earnings not yet closed', 'רווח שטרם נסגר'],
} as const;
export type ReportLabel = keyof typeof LABELS;
export type ReportTitle = 'trialBalance' | 'accountCard' | 'profitAndLoss' | 'balanceSheet';
export type ReportColumn = ReportLabel;

const AT: Record<DocumentLanguage, 0 | 1 | 2> = { ar: 0, en: 1, he: 2 };
export const reportLabel = (label: ReportLabel, language: DocumentLanguage): string => LABELS[label][AT[language]];
const decimal = (minor: bigint, currency: string) => formatMoney({ minor, currency: currency as Currency });

export function reportCsv(table: ReportTable, language: DocumentLanguage): string {
  const cell = (value: string | bigint): CsvCell => (typeof value === 'bigint' ? { raw: decimal(value, table.currency) } : value);
  return csvDocument([table.columns.map((c) => (isAmount(c) ? `${reportLabel(c, language)} (${table.currency})` : reportLabel(c, language))), ...table.rows.map((r) => r.map(cell))]);
}

const AMOUNTS: ReadonlySet<ReportColumn> = new Set(['opening', 'debit', 'credit', 'closing', 'balance', 'amount']);
const isAmount = (column: ReportColumn) => AMOUNTS.has(column);

export function reportPdf(table: ReportTable, language: DocumentLanguage, business: string): Promise<Buffer> {
  const rtl = language !== 'en';
  const chain: readonly PdfFontFamily[] = STATEMENT_FONTS[language];
  const text = (value: string, style: Record<string, unknown> = {}) => ({ text: fontRuns(value, chain), alignment: rtl ? 'right' : 'left', baseDirection: rtl ? 'rtl' : 'ltr', ...style });
  // A number is its own left-to-right cell, so its sign stays with it.
  const amount = (minor: bigint, style: Record<string, unknown> = {}) => ({ text: fontRuns(decimal(minor, table.currency), chain), alignment: rtl ? 'left' : 'right', baseDirection: 'ltr', ...style });
  const flexible = Math.max(table.columns.indexOf('account'), table.columns.indexOf('memo'));
  const period = table.from ? `${longDate(table.from, language)} – ${longDate(table.to, language)}` : longDate(table.to, language);
  return printPdf({
    pageSize: 'A4',
    pageOrientation: table.columns.length > 4 ? 'landscape' : 'portrait',
    defaultStyle: { font: chain[0], fontSize: 9, baseDirection: rtl ? 'rtl' : 'ltr' },
    content: [
      text(business, { fontSize: 11 }),
      text(reportLabel(table.title, language), { fontSize: 14, bold: true }),
      text(`${period} · ${table.currency}`, { margin: [0, 0, 0, 8] }),
      {
        rtl,
        layout: 'lightHorizontalLines',
        table: {
          headerRows: 1,
          widths: table.columns.map((_, i) => (i === flexible ? '*' : 'auto')),
          body: [table.columns.map((c) => text(reportLabel(c, language), { bold: true })), ...table.rows.map((r) => r.map((v) => (typeof v === 'bigint' ? amount(v) : text(v))))],
        },
      },
    ],
  });
}
