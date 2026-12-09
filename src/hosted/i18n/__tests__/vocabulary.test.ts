import { describe, expect, it } from 'vitest';
import ar from '../ar.json';
import en from '../en.json';
import he from '../he.json';

/** MUT-1202 (ADR-426): the business-seat vocabulary, pinned in the three languages the portal ships. */
type Tree = { [key: string]: string | Tree };
const pick = (tree: Tree, key: string): string => key.split('.').reduce<string | Tree>((node, part) => (node as Tree)[part], tree) as string;

const EXPECTED: Record<string, [string, string, string]> = {
  // key: [en, ar, he]
  'hosted.destinations.income': ['Income', 'الدخل', 'הכנסות'],
  // MUT-1430 (ADR-486): the pill is Home · Income · Expenses · Customers; Income's tabs and the ✦ menu carry the rest
  'hosted.destinations.expenses': ['Expenses', 'المصاريف', 'הוצאות'],
  'hosted.destinations.customers': ['Customers', 'الزبائن', 'לקוחות'],
  'hosted.invoices.tabs.received': ['Received', 'المستلَم', 'התקבל'],
  'hosted.invoices.tabs.toIssue': ['To issue', 'للإصدار', 'להפקה'],
  'hosted.invoices.tabs.documents': ['Documents', 'المستندات', 'מסמכים'],
  'hosted.special.label': ['Special features', 'ميزات خاصة', 'תכונות מיוחדות'],
  'hosted.special.groups.name': ['Groups', 'المجموعات', 'קבוצות'],
  'hosted.payments.title': ['Money in', 'الداخل', 'כסף נכנס'],
  'hosted.conversions.title': ['Currency exchange', 'صرف العملات', 'החלפת מטבע'],
  'hosted.special.exchange.name': ['Currency exchange', 'صرف العملات', 'החלפת מטבע'],
  'hosted.receivables.columns.gross': ['Billed', 'المفوتَر', 'חויב'],
  'hosted.receivables.columns.paid': ['Received', 'المستلَم', 'התקבל'],
  'hosted.client.matterColumns.paid': ['Received', 'المستلَم', 'התקבל'],
  'hosted.status.item.PAID': ['Settled', 'مسدّد', 'מסולק'],
  'hosted.settle.paidOn': ['Received on', 'تاريخ الاستلام', 'תאריך הקבלה'],
  'hosted.settle.paidInFull': ['Received in full', 'مستلَم بالكامل', 'התקבל במלואו'],
  // MUT-1204: the leftovers MUT-1202 missed
  'hosted.status.project.PAID_IN_FULL': ['Settled', 'مسدّد', 'מסולק'],
  'hosted.status.project.PARTIALLY_PAID': ['Partly received', 'مستلَم جزئيًا', 'התקבל חלקית'],
  'hosted.status.item.PARTIALLY_PAID': ['Partly received', 'مستلَم جزئيًا', 'התקבל חלקית'],
  // MUT-1589 (epic MUT-1584, Basel 2026-12-09): an issued document reads Paid, as everywhere else.
  'hosted.client.documentsTab.settlement.PAID': ['Paid', 'دُفع بالكامل', 'שולם'],
  'hosted.issue.paymentRequest.status.PAID': ['Paid', 'دُفع بالكامل', 'שולם'],
  'hosted.redate.payments': ['Received on this entry', 'المستلَم على هذا القيد', 'התקבל ברשומה הזו'],
  'hosted.carryOver.receive.counts.payments': ['Money in', 'الداخل', 'כסף נכנס'],
  'hosted.carryOver.changed.paid-before-entry-moved': [
    "Amounts received dated before their entry were moved to the entry's date",
    'نُقلت المبالغ المستلَمة المؤرَّخة قبل قيدها إلى تاريخ القيد',
    'סכומים שהתקבלו בתאריך שקודם לרישום הועברו לתאריך הרישום',
  ],
  'hosted.booksCheck.cause.R5x': ['By recorded exchange', 'بالصرف المسجّل', 'לפי החלפת המטבע שנרשמה'],
};

describe('the business-seat vocabulary (ADR-426)', () => {
  it.each(Object.entries(EXPECTED))('%s', (key, [english, arabic, hebrew]) => {
    expect(pick(en as Tree, key)).toBe(english);
    expect(pick(ar as Tree, key)).toBe(arabic);
    expect(pick(he as Tree, key)).toBe(hebrew);
  });

  it('says exchange, not conversion, for a currency trade, in every language', () => {
    const keys = [
      'hosted.conversions.title',
      'hosted.conversions.record',
      'hosted.conversions.empty.title',
      'hosted.conversions.drawer.newTitle',
      'hosted.conversions.drawer.editTitle',
      'hosted.conversions.drawer.deleteConfirm',
      'hosted.conversions.drawer.gone',
      'hosted.conversions.errors.conflict',
      'hosted.savedFlash.conversionSaved',
      'hosted.carryOver.receive.counts.conversions',
      'hosted.carryOver.notCarried.conversion-incomplete',
      'hosted.carryOver.notCarried.conversion-same-currency',
    ];
    for (const [tree, retired] of [[en, /onversion/], [ar, /تحويل|التحويل/], [he, /המרה|המרות/]] as const) {
      for (const key of keys) expect(pick(tree as Tree, key), key).not.toMatch(retired);
    }
  });
});
