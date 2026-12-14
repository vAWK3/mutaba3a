import { EXPORT_TERMS } from '../../../export-terms/terms.js';
import { DOC_TYPE_TITLES } from '../../../issuing/labels.js';
import { IL_DOC_TYPE_CODES as DOC_TYPE_CODES } from '../documents.js';
import type { UniformFile } from './export.js';
import type { RecordCode } from './layout.js';

/**
 * MUT-569: what the software prints after producing the file (spec §2.6 b and appendix 4): the business, the folder, the
 * dates, the records written per type, and the documents report (count and shekel total per document type). A
 * self-contained HTML page in the person's language (ar | en | he), put in the download next to the files.
 * MUT-1206 (ADR-426): the money words it prints come from the export terms map. Record codes and names stay as the spec has them.
 */
export type ReportLanguage = 'ar' | 'en' | 'he';

export interface ReportMeta {
  businessName: string;
  vatId: string;
  range: { from: string; to: string };
  producedAt: Date;
  software: { name: string; registrationNumber: string; version: string };
}

const LABELS = {
  ar: {
    title: 'إنتاج الملف الموحّد (מבנה אחיד 1.31)',
    done: 'تمّ إنتاج الملف الموحّد بنجاح.',
    vatId: 'رقم المشتغل المرخّص',
    business: 'اسم العمل',
    folder: 'حُفظت الملفات في',
    range: 'المدة',
    produced: 'تاريخ الإنتاج',
    software: 'البرنامج',
    registration: 'رقم شهادة التسجيل',
    records: 'السجلات في BKMVDATA.TXT',
    code: 'الرمز',
    description: 'الوصف',
    count: 'العدد',
    total: 'المجموع',
    documents: 'تقرير المستندات',
    docNumber: 'نوع المستند',
    docType: 'المستند',
    amount: 'المجموع (₪)',
    none: 'لا توجد مستندات في هذه التواريخ.',
    trialBalance: 'ميزان المراجعة',
    account: 'الحساب',
    accountName: 'الاسم',
    opening: 'الافتتاحي',
    debit: 'مدين',
    credit: 'دائن',
    closing: 'الختامي',
    entries: 'القيود',
    foreign: `${EXPORT_TERMS.ar.expenses} بعملة أخرى خارج القيود`,
    recordNames: { A100: 'سجل الافتتاح', B100: 'حركة قيد', C100: 'رأس مستند', D110: 'سطر مستند', D120: 'تفاصيل دفعة', B110: 'حساب', M100: 'صنف', Z900: 'سجل الإغلاق' },
  },
  en: {
    title: 'Uniform file production (מבנה אחיד 1.31)',
    done: 'The uniform file was produced successfully.',
    vatId: 'VAT number',
    business: 'Business name',
    folder: 'Files saved in',
    range: 'Dates',
    produced: 'Produced',
    software: 'Software',
    registration: 'Registration certificate',
    records: 'Records in BKMVDATA.TXT',
    code: 'Code',
    description: 'Description',
    count: 'Count',
    total: 'Total',
    documents: 'Documents report',
    docNumber: 'Type',
    docType: 'Document',
    amount: 'Total (₪)',
    none: 'No documents in these dates.',
    trialBalance: 'Trial balance',
    account: 'Account',
    accountName: 'Name',
    opening: 'Opening',
    debit: 'Debit',
    credit: 'Credit',
    closing: 'Closing',
    entries: 'Entries',
    foreign: `${EXPORT_TERMS.en.expenses} in other currencies, left out`,
    recordNames: { A100: 'Opening record', B100: 'Journal line', C100: 'Document header', D110: 'Document line', D120: 'Payment details', B110: 'Account', M100: 'Item', Z900: 'Closing record' },
  },
  he: {
    title: 'הפקת הקובץ במבנה אחיד (מבנה אחיד 1.31)',
    done: 'הקובץ במבנה אחיד הופק בהצלחה.',
    vatId: 'מספר עוסק',
    business: 'שם העסק',
    folder: 'הקבצים נשמרו ב',
    range: 'תקופה',
    produced: 'תאריך ההפקה',
    software: 'תוכנה',
    registration: 'מספר תעודת רישום',
    records: 'רשומות ב-BKMVDATA.TXT',
    code: 'קוד',
    description: 'תיאור',
    count: 'מספר',
    total: 'סה״כ',
    documents: 'דוח מסמכים',
    docNumber: 'סוג',
    docType: 'מסמך',
    amount: 'סה״כ (₪)',
    none: 'אין מסמכים בתאריכים אלה.',
    trialBalance: 'מאזן בוחן',
    account: 'חשבון',
    accountName: 'שם',
    opening: 'פתיחה',
    debit: 'חובה',
    credit: 'זכות',
    closing: 'סגירה',
    entries: 'פקודות יומן',
    foreign: `${EXPORT_TERMS.he.expenses} במטבע אחר, מחוץ ליומן`,
    recordNames: { A100: 'רשומת פתיחה', B100: 'תנועת יומן', C100: 'כותרת מסמך', D110: 'שורת מסמך', D120: 'פרטי תשלום', B110: 'חשבון בהנהלת חשבונות', M100: 'פריט', Z900: 'רשומת סגירה' },
  },
} as const;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const day = (iso: string) => iso.split('-').reverse().join('/');
const shekels = (minor: bigint) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(minor) / 100);
const israelStamp = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(at)
    .replace(',', '');

/** A signed amount: a debit balance positive, a credit balance negative. */
const signedShekels = (minor: bigint) => (minor < 0n ? '-' : '') + shekels(minor < 0n ? -minor : minor);

const ltr = (s: string) => `<bdi dir="ltr">${escape(s)}</bdi>`;

export function uniformFileReport(file: Pick<UniformFile, 'folder' | 'recordCounts' | 'byType' | 'totalRecords' | 'trialBalance'>, meta: ReportMeta, language: ReportLanguage): string {
  const l = LABELS[language];
  const row = (label: string, value: string) => `<tr><th>${label}</th><td>${value}</td></tr>`;
  const recordRows = file.recordCounts
    .map(({ code, count }) => `<tr><td>${code}</td><td>${l.recordNames[code as Exclude<RecordCode, 'A000' | 'INI_SUMMARY'>] ?? ''}</td><td class="n">${count}</td></tr>`)
    .join('');
  const documentRows = file.byType
    .map((t) => `<tr><td>${DOC_TYPE_CODES[t.docType]}</td><td>${escape(DOC_TYPE_TITLES[language][t.docType])}</td><td class="n">${t.count}</td><td class="n">${shekels(t.grossMinor)}</td></tr>`)
    .join('');
  const tb = file.trialBalance;
  const trialRows = tb
    ? tb.rows
        .map((r) => `<tr><td>${ltr(r.group)}</td><td>${ltr(r.key)}</td><td>${escape(r.name)}</td><td class="n">${signedShekels(r.opening)}</td><td class="n">${shekels(r.debit)}</td><td class="n">${shekels(r.credit)}</td><td class="n">${signedShekels(r.closing)}</td></tr>`)
        .join('')
    : '';
  const trialSection = tb
    ? `<h2>${l.trialBalance}</h2>
<table><tr><th>${l.code}</th><th>${l.account}</th><th>${l.accountName}</th><th>${l.opening}</th><th>${l.debit}</th><th>${l.credit}</th><th>${l.closing}</th></tr>${trialRows}<tr><th colspan="4">${l.total}</th><td class="n">${shekels(tb.debit)}</td><td class="n">${shekels(tb.credit)}</td><td></td></tr></table>
<table>${row(l.entries, String(tb.transactions))}${tb.foreignExpenses > 0 ? row(l.foreign, String(tb.foreignExpenses)) : ''}</table>`
    : '';
  return `<!doctype html>
<html lang="${language}" dir="${language === 'en' ? 'ltr' : 'rtl'}"><head><meta charset="utf-8"><title>${l.title}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;margin:32px;color:#392F4B}h1{font-size:20px}h2{font-size:16px;margin-top:24px}
table{border-collapse:collapse;margin-top:8px}th,td{border:1px solid #E6E2ED;padding:6px 10px;text-align:start}.n{text-align:end;font-variant-numeric:tabular-nums}</style>
</head><body>
<h1>${l.title}</h1><p>${l.done}</p>
<table>${row(l.vatId, ltr(meta.vatId))}${row(l.business, escape(meta.businessName))}${row(l.folder, ltr(file.folder.replace(/\//g, '\\')))}${row(l.range, `${ltr(day(meta.range.from))} – ${ltr(day(meta.range.to))}`)}${row(l.produced, ltr(israelStamp(meta.producedAt)))}${row(l.software, ltr(`${meta.software.name} ${meta.software.version}`))}${row(l.registration, ltr(meta.software.registrationNumber))}</table>
<h2>${l.records}</h2>
<table><tr><th>${l.code}</th><th>${l.description}</th><th>${l.count}</th></tr>${recordRows}<tr><th colspan="2">${l.total}</th><td class="n">${file.totalRecords}</td></tr></table>
<h2>${l.documents}</h2>
${file.byType.some((t) => t.count > 0) ? '' : `<p>${l.none}</p>`}<table><tr><th>${l.docNumber}</th><th>${l.docType}</th><th>${l.count}</th><th>${l.amount}</th></tr>${documentRows}</table>
${trialSection}
</body></html>
`;
}
