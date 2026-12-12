import { receipt, type Segment } from '../__tests__/fixtures.js';
import type { OcrLine } from '../types.js';

/**
 * MUT-1792 (AC4): four hand-built Cellopark tax invoices (a local-authority parking operator, exempt from VAT), the
 * text layer as the PDF reader places it: three of the Jan-Sep 2026 layout (one with the title and the registration number sharing a row) (the date bare in the header beside
 * `לכבוד:`, then a billing period, then a payments table) and one of the Nov 2026 layout (a labelled date, the
 * vendor's name beside `לכבוד:`). The real PDFs hold a customer's name and card, so none is copied: every customer,
 * number and amount here is made up, the card tail masked to a made-up one. Layout facts from the ticket.
 */
export interface CelloparkFixture {
  id: string;
  layout: 'old' | 'new';
  lines: OcrLine[];
  receivedOn: string;
  /** The fields a reader must get right; each is a `ReceiptSuggestion` field's value. */
  truth: Record<string, string | number>;
}

const VENDOR = 'סלופארק טכנולוגיות בע"מ';
const REGISTRATION = '513513366';
const PHONE = '03-5551234';
const right = (text: string, x = 230): Segment => ({ text, x });
const left = (text: string, x = 10): Segment => ({ text, x });

const old = (n: string, date: string, period: string, item: string, total: string, charge: string, titleBesideRegistration = false): OcrLine[] =>
  receipt([
    VENDOR,
    ...(titleBesideRegistration ? [[right(`חשבונית מס מספר ${n}`), left(`ח.פ ${REGISTRATION}`)]] : [`ח.פ ${REGISTRATION}`, `חשבונית מס מספר ${n}`]),
    `טל: ${PHONE}`,
    [right('לכבוד: לקוח לדוגמה'), left(date)],
    `לתקופה מ: ${period}`,
    `תיאור כמות מחיר`,
    item,
    'לא חייב מע"מ סעיף 17',
    `סה"כ לתשלום ${total} ₪`,
    'פרטי תשלומים',
    `${charge} ********7391 כרטיס אשראי`,
  ]);

export const CELLOPARK_FIXTURES: CelloparkFixture[] = [
  {
    id: 'cellopark-old-2026-01',
    layout: 'old',
    lines: old('260100123', '25/01/2026', '25/12/25 עד: 24/01/26', 'חניה חודשית 120.00', '120.00', '27/01/2026'),
    receivedOn: '2026-12-11',
    truth: { date: '2026-01-25', documentNumber: '260100123', documentKind: 'TAX_INVOICE', totalMinor: '12000', currency: 'ILS', vendorName: VENDOR, registrationNo: REGISTRATION, vatMinor: '0', paidWith: 'CARD', cardTail: '7391', paymentDate: '2026-01-27' },
  },
  {
    id: 'cellopark-old-2026-09',
    layout: 'old',
    lines: old('260900877', '25/09/2026', '25/08/26 עד: 24/09/26', 'חניה חודשית 245.50', '245.50', '27/09/2026'),
    receivedOn: '2026-12-11',
    truth: { date: '2026-09-25', documentNumber: '260900877', documentKind: 'TAX_INVOICE', totalMinor: '24550', currency: 'ILS', vendorName: VENDOR, registrationNo: REGISTRATION, vatMinor: '0', paidWith: 'CARD', cardTail: '7391', paymentDate: '2026-09-27' },
  },
  {
    // A variant the ticket's facts allow: the title shares its row with the registration number.
    id: 'cellopark-old-2026-04-title-with-registration',
    layout: 'old',
    lines: old('260400555', '25/04/2026', '25/03/26 עד: 24/04/26', 'חניה חודשית 120.00', '120.00', '27/04/2026', true),
    receivedOn: '2026-12-11',
    truth: { date: '2026-04-25', documentNumber: '260400555', documentKind: 'TAX_INVOICE', totalMinor: '12000', currency: 'ILS', vendorName: VENDOR, registrationNo: REGISTRATION, vatMinor: '0', paidWith: 'CARD', cardTail: '7391', paymentDate: '2026-04-27' },
  },
  {
    id: 'cellopark-new-2026-11',
    layout: 'new',
    lines: receipt([
      `ח.פ ${REGISTRATION} טל: ${PHONE}`,
      [right(VENDOR), left('לכבוד: לקוח לדוגמה')],
      'חשבונית מס מספר 261100456',
      'תאריך: 26/11/2026',
      'תיאור כמות מחיר',
      'חניה חודשית 95.00',
      'לא חייב מע"מ סעיף 17',
      'סה"כ לתשלום 95.00 ₪',
      'פרטי תשלומים',
      '28/11/2026 ************7391 כרטיס אשראי',
    ]),
    receivedOn: '2026-12-11',
    truth: { date: '2026-11-26', documentNumber: '261100456', documentKind: 'TAX_INVOICE', totalMinor: '9500', currency: 'ILS', vendorName: VENDOR, registrationNo: REGISTRATION, vatMinor: '0', paidWith: 'CARD', cardTail: '7391', paymentDate: '2026-11-28' },
  },
];
