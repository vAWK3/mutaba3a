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
  'hosted.destinations.received': ['Received', 'المستلَم', 'התקבל'],
  'hosted.payments.title': ['Money in', 'الداخل', 'כסף נכנס'],
  'hosted.conversions.title': ['Currency exchange', 'صرف العملات', 'החלפת מטבע'],
  'hosted.deeper.conversions.label': ['Currency exchange', 'صرف العملات', 'החלפת מטבע'],
  'hosted.receivables.columns.gross': ['Billed', 'المفوتَر', 'חויב'],
  'hosted.receivables.columns.paid': ['Received', 'المستلَم', 'התקבל'],
  'hosted.client.matterColumns.paid': ['Received', 'المستلَم', 'התקבל'],
  'hosted.status.item.PAID': ['Settled', 'مسدّد', 'מסולק'],
  'hosted.settle.paidOn': ['Received on', 'تاريخ الاستلام', 'תאריך הקבלה'],
  'hosted.settle.paidInFull': ['Received in full', 'مستلَم بالكامل', 'התקבל במלואו'],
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
