/**
 * MUT-980 (ADR-159 §5): a message never carries an amount. A light guard, not a classifier: a currency sign or code
 * within three characters of a digit, on either side, refuses the body (422 AMOUNT_NOT_ALLOWED).
 */
const CURRENCY = String.raw`(?:[₪$€£]|\b(?:ILS|USD|EUR|JOD|JD|GBP|EGP|LBP|KWD|KD)\b|شيكل|شيقل|دينار|دولار|جنيه|ليرة|ج\.م|ل\.ل|د\.ك|ש״ח|ש"ח|שקל|שקלים)`;
const AMOUNT = new RegExp(`${CURRENCY}\\s{0,3}\\d|\\d\\s{0,3}${CURRENCY}`, 'i');

export function hasAmount(text: string): boolean {
  return AMOUNT.test(text);
}
