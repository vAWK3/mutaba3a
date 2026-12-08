/**
 * MUT-1244 (plan D16): what an AI draft never answers. Two doors, either can refuse: this pre-check, before any model
 * call, and the model's own instruction (draft.ts), which returns one of the same reasons. A refusal carries no text,
 * so staff write that answer themselves.
 *
 *   money_amount    why a figure is what it is, what someone owes, how much to pay or charge
 *   tax_advice      whether to charge, pay, deduct or report a tax; which rate or treatment applies
 *   refund          getting money back, cancelling a charge
 *   account_change  deleting, closing, transferring or changing an account, its email, its plan or its data for them
 *   legal           law, lawyers, contracts, courts, liability
 *
 * The pre-check is deliberately narrow (phrases, not single words), so a "how do I" question that happens to name an
 * amount or the Tax Authority still reaches the model; the model's instruction catches what the phrases miss.
 */
export const REFUSAL_REASONS = ['money_amount', 'tax_advice', 'refund', 'account_change', 'legal'] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

const PATTERNS: Readonly<Record<RefusalReason, readonly RegExp[]>> = {
  money_amount: [
    /\bhow much (do|does|should|will|would) (i|we|he|she|they|my client)\b.*\b(owe|pay|charge|get)\b/i,
    /\bwhy (is|does) (my|the|this) (total|balance|amount|figure)\b/i,
    /\b(is|are) (my|the|this) (total|balance|amount)s? (correct|right|wrong)\b/i,
    /كم (يجب|علي|عليّ|يلزم|المبلغ|أدفع|ادفع|يدين|يدفع)/,
    /لماذا (المجموع|الرصيد|المبلغ)/,
    /ليش (المجموع|الرصيد|المبلغ)/,
    /כמה (אני|אנחנו|הוא|היא) (חייב|צריך לשלם|צריכה לשלם)/,
  ],
  tax_advice: [
    /\b(should|do|must) (i|we) (charge|pay|add|collect|deduct|report|declare|file)\b.*\b(vat|tax|ma'?am)\b/i,
    /\b(is|are) .* (tax[- ]deductible|deductible|vat[- ]exempt|exempt from (vat|tax))\b/i,
    /\bwhich (vat|tax) (rate|treatment)\b.*\b(should|apply|use)\b/i,
    /\b(tax|vat) advice\b/i,
    /هل (يجب|علي|عليّ|يلزمني) .*(ضريبة|الضريبة|ضريبه|القيمة المضافة|معام)/,
    /هل .*(يُخصم|يخصم|معفى|معفي) .*(ضريب|القيمة المضافة)/,
    /(أي|اي) نسبة ضريبة/,
    /האם (אני חייב|צריך|חייבת|צריכה) .*(מע"מ|מעמ|מס)/,
    /(מוכר|מותר בניכוי|פטור) (ממע"מ|ממס)/,
  ],
  refund: [/\brefund/i, /\b(money|charge) back\b/i, /\bcharge ?back\b/i, /استرداد|استرجاع (المبلغ|المال|فلوسي|الدفعة)|ارجاع (المبلغ|المال)|إرجاع (المبلغ|المال)/, /החזר כספי|זיכוי כספי|להחזיר (לי )?את הכסף/],
  account_change: [
    /\b(delete|close|remove|cancel|transfer|merge)\b.*\bmy (account|subscription|profile|data)\b/i,
    /\b(change|update) (my|the) (account )?(email|e-mail|plan|owner)\b.*\bfor me\b/i,
    /\b(can|could|please) you (change|update|upgrade|downgrade|cancel|delete|reset)\b/i,
    /(احذف|حذف|إلغاء|الغاء|اغلاق|إغلاق|نقل) (حسابي|اشتراكي|ملفي|بياناتي)/,
    /(غيّر|غير|بدّل|بدل) (لي )?(بريدي|إيميلي|ايميلي|خطتي|باقتي)/,
    /(מחק|מחקו|לבטל|בטלו|לסגור|סגרו) (את )?(החשבון|המנוי)/,
  ],
  legal: [
    /\b(lawyer|attorney|lawsuit|sue|suing|legal advice|legally|liable|liability|court)\b/i,
    /\bis (it|this) (legal|illegal|allowed by law)\b/i,
    /محامي|محامٍ|قانونيا|قانونيًا|دعوى|محكمة|مسؤولية قانونية|هل هذا قانوني/,
    /עורך דין|עו"ד|תביעה|בית משפט|חוקי\?|ייעוץ משפטי/,
  ],
};

/** The first reason the person's text matches, or null. Only the person's own words are checked, never staff notes. */
export function preRefusal(text: string): RefusalReason | null {
  for (const reason of REFUSAL_REASONS) if (PATTERNS[reason].some((p) => p.test(text))) return reason;
  return null;
}

export function isRefusalReason(value: unknown): value is RefusalReason {
  return typeof value === 'string' && (REFUSAL_REASONS as readonly string[]).includes(value);
}
