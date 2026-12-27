/**
 * How a statement row says it gives money back. The one list for the reader (a card row's sign) and the suggestions (a
 * statement of unknown kind). Bare "credit" is not here (MUT-2565): a purchase of prepaid credit is money out.
 */
export const REFUND_WORDS: readonly string[] = ['זיכוי', 'החזר', 'refund', 'reversal', 'استرداد', 'استرجاع', 'إرجاع', 'ارجاع'];
