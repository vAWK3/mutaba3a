import type { StatementWindow } from '../types.js';

/**
 * MUT-791: synthetic statements, laid out as an OCR service places a PDF's text layer (one run per cell, a box each).
 * Every name, number and amount here is invented; no real statement text is in the repo (MUT-505's rule).
 */

type Line = StatementWindow['lines'][number];
export type CellSpec = [text: string, x0: number, x1: number] | [text: string, x0: number, x1: number, conf: number];

export class Sheet {
  readonly lines: Line[] = [];
  private y = 20;
  constructor(readonly page: number) {}

  row(...cells: CellSpec[]): this {
    for (const [text, x0, x1, conf = 1] of cells) this.lines.push({ text, conf, box: [x0, this.y, x1, this.y + 10], page: this.page });
    this.y += 16;
    return this;
  }
}

export function windowOf(firstPage: number, ...sheets: Sheet[]): StatementWindow {
  return { firstPage, lines: sheets.flatMap((s) => s.lines), pdfText: null };
}

// An Israeli card statement, right to left: date, type, merchant, category, deal amount, charged amount, details.
const DATE: [number, number] = [520, 560];
const TYPE: [number, number] = [490, 505];
const MERCHANT: [number, number] = [330, 480];
const CATEGORY: [number, number] = [260, 320];
const DEAL: [number, number] = [180, 240];
const CHARGED: [number, number] = [100, 160];
const DETAILS: [number, number] = [20, 90];
const WIDE: [number, number] = [300, 560];

const at = (text: string, [x0, x1]: [number, number], conf?: number): CellSpec => (conf === undefined ? [text, x0, x1] : [text, x0, x1, conf]);

/** Two pages: a foreign section and a domestic one whose header repeats on page 2, then a page of terms. */
export function cardStatement(): StatementWindow {
  const p1 = new Sheet(1)
    .row(at('פירוט עסקאות לתאריך: 02/11/26', WIDE))
    .row(at('כרטיס המסתיים בספרות 1234', WIDE))
    // Foreign purchases.
    .row(at('תאריך', DATE), at('שם בית העסק', MERCHANT), at('סכום מקורי', DEAL), at('סכום החיוב', CHARGED))
    .row(at('ב₪', CHARGED))
    .row(at('05/10/26', DATE), at('ק', TYPE), at('CLOUD HOSTING CO', MERCHANT), at('12.00 $', DEAL), at('39.80', CHARGED))
    .row(at('AMSTERDAM', MERCHANT))
    .row(at('**עמלה: 1.10 ₪ %עמלה: 2.9', WIDE))
    .row(at('07/10/26', DATE), at('STREAM MEDIA', MERCHANT), at('₪ 45.90', DEAL), at('45.90', CHARGED))
    .row(at('סה"כ חיוב לתאריך 02/11/26', WIDE), at('85.70', CHARGED))
    // Domestic purchases.
    .row(at('תאריך', DATE), at('שם בית עסק', MERCHANT), at('ענף', CATEGORY), at('סכום', DEAL), at('סכום', CHARGED), at('פירוט נוסף', DETAILS))
    .row(at('עסקה', DATE), at('עסקה', DEAL), at('החיוב', CHARGED))
    .row(at('01/10/26', DATE), at('מאפיית הכרמל', MERCHANT), at('מזון', CATEGORY), at('84.20', DEAL), at('84.20', CHARGED))
    .row(at('29/07/26', DATE), at('חנות רהיטים', MERCHANT), at('ריהוט', CATEGORY), at('1,200.00', DEAL), at('200.00', CHARGED), at('תשלום 4 מתוך 6', DETAILS))
    .row(at('15/10/26', DATE), at('זיכוי חנות ספורט', MERCHANT), at('ספורט', CATEGORY), at('-60.00', DEAL), at('-60.00', CHARGED));
  const p2 = new Sheet(2)
    .row(at('תאריך', DATE), at('שם בית עסק', MERCHANT), at('ענף', CATEGORY), at('סכום', DEAL), at('סכום', CHARGED), at('פירוט נוסף', DETAILS))
    .row(at('עסקה', DATE), at('עסקה', DEAL), at('החיוב', CHARGED))
    .row(at('20/10/26', DATE), at('תחנת דלק', MERCHANT), at('דלק', CATEGORY), at('250.00', DEAL), at('250.00', CHARGED))
    .row(at('סה"כ חיוב לתאריך 02/11/26', WIDE), at('474.20', CHARGED))
    .row(at('מסגרת הכרטיס 20,500 ש"ח בתוקף עד 31/01/2027', WIDE))
    .row(at('ריבית שנתית 14.75% החל מתאריך 03/09/2026', WIDE), at('0.00', CHARGED));
  return windowOf(1, p1, p2);
}

/** A card section with rows the reader can't read: a garbled amount, no date, an unsure date, a currency we don't take. */
export function cardWithBadRows(): StatementWindow {
  const p = new Sheet(1)
    .row(at('לתאריך 02/11/26 כרטיס המסתיים בספרות 1234', WIDE))
    .row(at('תאריך', DATE), at('שם בית העסק', MERCHANT), at('סכום החיוב', CHARGED))
    .row(at('08/10/26', DATE), at('חנות א', MERCHANT), at('4O.OO', CHARGED))
    .row(at('חנות ב', MERCHANT), at('12.00', CHARGED))
    .row(at('09/10/26', DATE, 0.4), at('חנות ג', MERCHANT), at('30.00', CHARGED))
    .row(at('10/10/26', DATE), at('LONDON SHOP', MERCHANT), at('£ 5.00', CHARGED))
    .row(at('11/10/26', DATE), at('חנות דגן', MERCHANT), at('₪ 18.00', CHARGED));
  return windowOf(1, p);
}

// An Arabic bank statement in dinars, right to left: date, description, debit, credit, balance.
const B_DATE: [number, number] = [500, 560];
const B_DESC: [number, number] = [300, 480];
const B_DEBIT: [number, number] = [220, 280];
const B_CREDIT: [number, number] = [140, 200];
const B_BALANCE: [number, number] = [40, 120];

export function arabicBankStatement(): StatementWindow {
  const p = new Sheet(1)
    .row(at('كشف حساب بتاريخ 30/11/2026', [300, 560]))
    .row(at('رقم الحساب ****5678 العملة: دينار', [300, 560]))
    .row(at('التاريخ', B_DATE), at('البيان', B_DESC), at('مدين', B_DEBIT), at('دائن', B_CREDIT), at('الرصيد', B_BALANCE))
    .row(at('الرصيد السابق', B_DESC), at('1,000.000', B_BALANCE))
    .row(at('03/11/2026', B_DATE), at('راتب شهر تشرين الأول', B_DESC), at('850.500', B_CREDIT), at('1,850.500', B_BALANCE))
    .row(at('05/11/2026', B_DATE), at('فاتورة كهرباء', B_DESC), at('42.250', B_DEBIT), at('1,808.250', B_BALANCE));
  return windowOf(1, p);
}

/** An English bank statement as a bare text layer (no positions): signs from the minus and the running balance. */
export function englishBankText(): StatementWindow {
  return {
    firstPage: 1,
    lines: [],
    pdfText: [
      'Statement date: 30/11/2026',
      'Account ending in 9012 Currency: USD',
      'Date Description Amount Balance',
      'Opening balance 500.00',
      '02/11/2026 Coffee shop 4.50 495.50',
      '03/11/2026 Refund from store 20.00 515.50',
      '04/11/2026 Mystery 10.00 999.00',
      '05/11/2026 Card payment -30.00 485.50',
      'Closing balance 485.50',
    ].join('\n'),
  };
}

/** A card statement printing dates without their year, across a new year. */
export function yearlessCardText(): StatementWindow {
  return {
    firstPage: 1,
    lines: [],
    pdfText: ['Visa card ending 4444 Amounts in ILS', 'Statement date 15/01/2026', 'Date Merchant Charge amount', '28/12 Book shop 10.00', '05/01 Bakery 5.00'].join('\n'),
  };
}
