import type { Column, Lang } from '../period-pack/index.js';

/**
 * MUT-2211 (epic MUT-2005, ADR-672): the five lists an export can take, each as the list route that serves it. The export
 * reads a list by calling that route (same session, same filters, same guard), so its rows are the route's rows, any page size.
 * Columns are trilingual; each amount is in its own currency beside a currency column (ADR-004: never summed across currencies).
 */
export const LIST_NAMES = ['income', 'expenses', 'customers', 'documents', 'suppliers'] as const;
export type ListName = (typeof LIST_NAMES)[number];

type Item = Record<string, unknown>;
const col = (key: string, en: string, ar: string, he: string, width: number): Column => ({ key, label: { en, ar, he }, width });

/** MUT-2743: the columns that carry Israel's words, as a business outside its rules reads them. */
const NEUTRAL: Record<string, Column['label']> = {
  vat: { en: 'Tax', ar: 'الضريبة', he: 'מס' },
  taxId: { en: 'Tax number', ar: 'الرقم الضريبي', he: 'מספר מס' },
};

/** The source with its headers in the words of the business's rules (`vat.statutory`: the country names the tax). */
export function inWordsOf(rules: { vat: { statutory: boolean } }, source: ListSource): ListSource {
  if (rules.vat.statutory) return source;
  return { ...source, columns: source.columns.map((c) => ({ ...c, label: NEUTRAL[c.key] ?? c.label })) };
}

/** What a row's lookups give: ids to names, read once from the profile's own lists. */
export interface Lookups {
  customers: ReadonlyMap<string, string>;
  categories: ReadonlyMap<string, string>;
}

export interface ListSource {
  /** The list route, and the page size it takes at most. */
  path: string;
  pageSize: number;
  columns: readonly Column[];
  /** Which cells are money (written as numbers) and which are dates. */
  money: ReadonlySet<string>;
  /** Which name lookups the rows need. */
  needs: readonly ('customers' | 'categories')[];
  row(item: Item, lookups: Lookups, lang: Lang): Record<string, string>;
}

const text = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
const nested = (v: unknown, key: string): string => (v && typeof v === 'object' ? text((v as Item)[key]) : '');

const STATE_WORDS: Record<string, Record<Lang, string>> = {
  OPEN: { en: 'To collect', ar: 'للتحصيل', he: 'לגבייה' },
  SETTLED: { en: 'Collected', ar: 'محصَّل', he: 'התקבל' },
};

export const LIST_SOURCES: Record<ListName, ListSource> = {
  income: {
    path: '/v1/receivables',
    pageSize: 200,
    needs: ['customers'],
    money: new Set(['gross', 'paid', 'outstanding']),
    columns: [
      col('postingDate', 'Date', 'التاريخ', 'תאריך', 12),
      col('dueDate', 'Due date', 'موعد الدفع', 'תאריך לתשלום', 12),
      col('customer', 'Client', 'الزبون', 'לקוח', 24),
      col('title', 'Description', 'الوصف', 'תיאור', 30),
      col('currency', 'Currency', 'العملة', 'מטבע', 9),
      col('gross', 'Amount', 'المبلغ', 'סכום', 14),
      col('paid', 'Paid', 'المحصَّل', 'שולם', 14),
      col('outstanding', 'Outstanding', 'المتبقي', 'יתרה', 14),
      col('status', 'State', 'الحالة', 'מצב', 14),
    ],
    row: (i, l, lang) => ({ postingDate: text(i['postingDate']), dueDate: text(i['dueDate']), customer: l.customers.get(text(i['customerId'])) ?? '', title: text(i['title']), currency: text(i['currency']), gross: text(i['gross']), paid: text(i['paid']), outstanding: text(i['outstanding']), status: STATE_WORDS[text(i['status'])]?.[lang] ?? text(i['status']) }),
  },
  expenses: {
    path: '/v1/expenses',
    pageSize: 200,
    needs: ['categories', 'customers'],
    money: new Set(['amount', 'vat']),
    columns: [
      col('occurredOn', 'Date', 'التاريخ', 'תאריך', 12),
      col('vendor', 'Supplier', 'المورّد', 'ספק', 24),
      col('title', 'Description', 'الوصف', 'תיאור', 30),
      col('category', 'Category', 'التصنيف', 'קטגוריה', 18),
      col('customer', 'Client', 'الزبون', 'לקוח', 22),
      col('currency', 'Currency', 'العملة', 'מטבע', 9),
      col('amount', 'Amount', 'المبلغ', 'סכום', 14),
      col('vat', 'VAT', 'الضريبة', 'מע״מ', 12),
      col('paidWith', 'Paid with', 'طريقة الدفع', 'אמצעי תשלום', 14),
      col('notes', 'Notes', 'ملاحظات', 'הערות', 30),
    ],
    row: (i, l) => ({ occurredOn: text(i['occurredOn']), vendor: text(i['vendor']), title: text(i['title']), category: l.categories.get(text(i['categoryId'])) ?? '', customer: l.customers.get(text(i['customerId'])) ?? '', currency: text(i['currency']), amount: text(i['amount']), vat: nested(i['vat'], 'vat'), paidWith: text(i['paidWith']), notes: text(i['notes']) }),
  },
  customers: {
    path: '/v1/customers',
    pageSize: 200,
    needs: [],
    money: new Set(),
    columns: [
      col('name', 'Name', 'الاسم', 'שם', 28),
      col('kind', 'Type', 'النوع', 'סוג', 12),
      col('taxId', 'Tax ID', 'الرقم الضريبي', 'ע.מ / ח.פ', 16),
      col('contactName', 'Contact', 'جهة الاتصال', 'איש קשר', 22),
      col('email', 'Email', 'البريد الإلكتروني', 'אימייל', 28),
      col('phone', 'Phone', 'الهاتف', 'טלפון', 16),
      col('address', 'Address', 'العنوان', 'כתובת', 30),
      col('country', 'Country', 'الدولة', 'מדינה', 9),
      col('status', 'Status', 'الحالة', 'מצב', 10),
    ],
    row: (i) => ({ name: text(i['name']), kind: text(i['kind']), taxId: text(i['taxId']), contactName: text(i['contactName']), email: text(i['email']), phone: text(i['phone']), address: text(i['address']), country: text(i['country']), status: text(i['status']) }),
  },
  documents: {
    path: '/v1/issued-documents',
    pageSize: 100,
    needs: [],
    money: new Set(['net', 'vat', 'gross', 'outstanding']),
    columns: [
      col('number', 'Number', 'الرقم', 'מספר', 14),
      col('docType', 'Type', 'النوع', 'סוג', 20),
      col('documentDate', 'Date', 'التاريخ', 'תאריך', 12),
      col('dueDate', 'Due date', 'موعد الدفع', 'תאריך לתשלום', 12),
      col('customer', 'Client', 'الزبون', 'לקוח', 24),
      col('currency', 'Currency', 'العملة', 'מטבע', 9),
      col('net', 'Net', 'الصافي', 'נטו', 14),
      col('vat', 'VAT', 'الضريبة', 'מע״מ', 12),
      col('gross', 'Total', 'المجموع', 'סה״כ', 14),
      col('outstanding', 'Outstanding', 'المتبقي', 'יתרה', 14),
    ],
    row: (i) => ({ number: text(i['displayNumber']) || text(i['number']), docType: text(i['docType']), documentDate: text(i['documentDate']), dueDate: text(i['dueDate']), customer: nested(i['customer'], 'name'), currency: text(i['currency']), net: text(i['net']), vat: text(i['vat']), gross: text(i['gross']), outstanding: text(i['outstanding']) }),
  },
  suppliers: {
    path: '/v1/suppliers',
    pageSize: 100,
    needs: [],
    money: new Set(),
    columns: [
      col('name', 'Name', 'الاسم', 'שם', 28),
      col('expenseCount', 'Expenses', 'المصاريف', 'הוצאות', 10),
      col('lastOccurredOn', 'Last expense', 'آخر مصروف', 'הוצאה אחרונה', 14),
    ],
    row: (i) => ({ name: text(i['name']), expenseCount: text(i['expenseCount']), lastOccurredOn: text(i['lastOccurredOn']) }),
  },
};

/** MUT-2386: the mark an undocumented row carries, in the glossary's words; only while "Show without document" is on. */
const MARK_WORDS: Record<string, Record<Lang, string>> = {
  TO_ISSUE: { en: 'To issue', ar: 'للإصدار', he: 'להפקה' },
  TO_ATTACH: { en: 'To attach', ar: 'للإرفاق', he: 'לצירוף' },
  WITHOUT_DOCUMENT: { en: 'Without document', ar: 'بلا مستند', he: 'ללא מסמך' },
  NEEDS_RECEIPT: { en: 'Needs receipt', ar: 'ينقصها إيصال', he: 'חסרה קבלה' },
  WITHOUT_RECEIPT: { en: 'Without receipt', ar: 'بلا إيصال', he: 'ללא קבלה' },
};
const mark = col('mark', 'Document', 'المستند', 'מסמך', 18);
const markWord = (code: unknown, lang: Lang): string => MARK_WORDS[text(code)]?.[lang] ?? '';

/**
 * The two lists with the switch on (`filters.undocumented = with`). Income: the documents list's columns over
 * `/v1/income/amounts`, an entry's amount under Total. Expenses: the same list without `receipt=with`, its undocumented
 * rows marked (`backing.awaiting`, on a row no document backs).
 */
export const UNDOCUMENTED_SOURCES: Partial<Record<ListName, ListSource>> = {
  documents: {
    ...LIST_SOURCES.documents,
    path: '/v1/income/amounts',
    money: new Set([...LIST_SOURCES.documents.money]),
    columns: [...LIST_SOURCES.documents.columns, mark],
    row: (i, lookups, lang) =>
      i['source'] === 'document'
        ? { ...LIST_SOURCES.documents.row(i['document'] as Item, lookups, lang), mark: '' }
        : { number: text(i['number']), docType: '', documentDate: text(i['date']), dueDate: text(i['dueDate']), customer: text(i['client']), currency: text(i['currency']), net: '', vat: '', gross: text(i['amount']), outstanding: text(i['left']), mark: markWord(i['mark'], lang) },
  },
  expenses: {
    ...LIST_SOURCES.expenses,
    columns: [...LIST_SOURCES.expenses.columns, mark],
    row: (i, lookups, lang) => {
      const backing = i['backing'] as { documents?: unknown[]; awaiting?: unknown } | undefined;
      const undocumented = !!backing && (backing.documents ?? []).length === 0;
      return { ...LIST_SOURCES.expenses.row(i, lookups, lang), mark: undocumented ? markWord(backing.awaiting, lang) : '' };
    },
  },
};

const INCOME_WORDS: Record<string, Record<Lang, string>> = {
  ...MARK_WORDS,
  ISSUED_ELSEWHERE: { en: 'From another program', ar: 'من برنامج آخر', he: 'מתוכנה אחרת' },
  WRITTEN_OFF: { en: 'Written off', ar: 'مشطوب', he: 'נמחק' },
  NOT_INVOICED: { en: 'Not invoiced yet', ar: 'لم تُصدر فاتورته بعد', he: 'טרם הופקה חשבונית' },
};

/** MUT-2539: the whole Income list (`filters.list = full`): the same columns, its other rows named under Document. */
export const FULL_INCOME_SOURCE: ListSource = {
  ...UNDOCUMENTED_SOURCES.documents!,
  row: (i, lookups, lang) => {
    const word = (code: unknown) => INCOME_WORDS[text(code)]?.[lang] ?? '';
    if (i['source'] === 'document') return { ...LIST_SOURCES.documents.row(i['document'] as Item, lookups, lang), mark: i['writtenOff'] ? word('WRITTEN_OFF') : i['toInvoice'] === true ? word('NOT_INVOICED') : '' };
    const row = UNDOCUMENTED_SOURCES.documents!.row(i, lookups, lang);
    const number = nested(i['external'], 'number');
    return { ...row, ...(number ? { number } : {}), mark: word(i['state'] === 'WRITTEN_OFF' ? 'WRITTEN_OFF' : i['mark']) };
  },
};
