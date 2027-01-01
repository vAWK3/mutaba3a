import { DATE_LABEL, hasKeyword, ISSUE_DATE, keywords } from './keywords.js';
import type { Row } from './types.js';

/**
 * MUT-2797: the rows that talk about another invoice (a toll, utility or telecom bill's "your previous invoice was paid
 * by card on …"). Their dates and numbers are that invoice's, never the document's own. Pure.
 */

/** Words that name an earlier invoice or payment outright. */
const PREVIOUS = keywords(
  'חשבונית קודמת', 'החשבונית הקודמת', 'חשבון קודם', 'החשבון הקודם', 'תשלום קודם', 'התשלום הקודם', 'תשלום אחרון', 'התשלום האחרון',
  'previous invoice', 'previous bill', 'previous payment', 'last invoice', 'last payment',
  'الفاتورة السابقة', 'الدفعة السابقة', 'اخر دفعة',
);
/** An invoice (feminine in Hebrew) was paid or charged: a sentence, not a title. «שולם» is left out: it heads amounts. */
const WAS_PAID = keywords('שולמה', 'נפרעה', 'חויבה', 'חוייבה', 'נגבתה', 'was paid', 'has been paid', 'was charged', 'تم دفع', 'تم تسديد');
/** Under a messages heading, any payment is spoken of. */
const PAYMENT = keywords('שולם', 'חויב', 'אשראי', 'בכרטיס', 'paid', 'charged', 'دفع', 'تسديد');
const INVOICE_WORD = /(?<![\p{L}])(?:[והבלמ]{0,2}(?:חשבונית|חשבון)|invoice|bill|(?:ال|لل|بال)?فاتورة)(?![\p{L}])/u;
/** "This invoice was paid": the document speaking of itself. */
const ITSELF = keywords('חשבונית זו', 'חשבון זה', 'this invoice', 'this bill', 'هذه الفاتورة');
const MESSAGES_HEADING = /^[\s*•:\-–]*(?:הודעות(?: ללקוח)?|הודעה ללקוח|messages?|رسائل|الرسائل)[\s*•:\-–]*$/u;
const WORDS = /\p{L}{2,}/gu;
const DATE = /\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}/;

/** A sentence wraps: the prose row under one that printed no date carries it on. A labelled date is its own row. */
const carriesOn = (row: Row): boolean => (row.folded.match(WORDS)?.length ?? 0) >= 2 && !hasKeyword(row.folded, DATE_LABEL);

export function otherInvoiceRows(rows: readonly Row[]): ReadonlySet<number> {
  const out = new Set<number>();
  let messages = false;
  rows.forEach((row, index) => {
    const { folded } = row;
    if (MESSAGES_HEADING.test(folded)) {
      messages = true;
      return;
    }
    // The issue date's own label outweighs any wording around it.
    if (hasKeyword(folded, ISSUE_DATE) || hasKeyword(folded, ITSELF)) return;
    const invoice = INVOICE_WORD.test(folded);
    const spoken = hasKeyword(folded, PREVIOUS) || (invoice && hasKeyword(folded, WAS_PAID)) || (messages && (invoice || hasKeyword(folded, PAYMENT)));
    if (!spoken) return;
    out.add(index);
    const below = rows[index + 1];
    if (below && !DATE.test(row.text) && carriesOn(below)) out.add(index + 1);
  });
  return out;
}
