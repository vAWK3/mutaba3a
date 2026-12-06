/**
 * MUT-1074 (epic MUT-1067, plan "classify"): which shop sent an order email and what kind of email it is. Pure: the
 * original sender (from `unwrap`), the subject and the start of the body in; `{shop, kind}` out. Keywords are per kind,
 * in en, ar and he. A shop that isn't in the table is `other`; a kind nothing matches is `other` too (it files as To
 * review, never skipped): only a KNOWN shop's shipping, delivery or cancellation email is skipped.
 */

export const SHOPS = ['aliexpress', 'amazon', 'shein', 'asos', 'ebay', 'next', 'decathlon', 'microsoft', 'apple', 'trezor', 'govpay', 'alibaba', 'netaqe'] as const;
export type Shop = (typeof SHOPS)[number] | 'other';

export const KINDS = ['order', 'payment', 'shipping', 'delivery', 'refund', 'cancellation', 'awaiting_payment', 'other'] as const;
export type EmailKind = (typeof KINDS)[number];

/** Sender domains (registrable, any subdomain) per shop. Checked against SPF/DMARC by the pipeline's attribution, not here. */
const SHOP_DOMAINS: Record<(typeof SHOPS)[number], RegExp> = {
  aliexpress: /(^|\.)aliexpress\.(com|ru|us)$/,
  amazon: /(^|\.)amazon\.[a-z.]{2,6}$/,
  shein: /(^|\.)(shein|sheingroup|romwe)\.com$/,
  asos: /(^|\.)asos\.com$/,
  ebay: /(^|\.)ebay\.[a-z.]{2,6}$/,
  next: /(^|\.)next\.(co\.uk|com)$/,
  decathlon: /(^|\.)decathlon\.[a-z.]{2,6}$/,
  microsoft: /(^|\.)microsoft\.com$/,
  apple: /(^|\.)apple\.com$/,
  trezor: /(^|\.)trezor\.io$/,
  govpay: /(^|\.)ecom\.gov\.il$/,
  alibaba: /(^|\.)alibaba\.com$/,
  netaqe: /(^|\.)netaqe\.com$/,
};

export function shopOf(from: string | null): Shop {
  const domain = /@([a-z0-9.-]+\.[a-z]{2,})/i.exec(from ?? '')?.[1]?.toLowerCase();
  if (!domain) return 'other';
  return SHOPS.find((shop) => SHOP_DOMAINS[shop].test(domain)) ?? 'other';
}

/** In priority order: a refund email that also says "order" is a refund. */
const KIND_WORDS: ReadonlyArray<readonly [Exclude<EmailKind, 'other'>, RegExp]> = [
  ['refund', /\b(refund(ed)?|return (received|processed)|credit note)\b|استرداد|استرجاع|مرتجع|إرجاع المبلغ|החזר כספי|זיכוי|החזר/],
  ['cancellation', /\b(cancell?ed|cancell?ation|has been cancell?ed)\b|تم إلغاء|إلغاء الطلب|ملغي|ביטול|בוטלה|בוטל/],
  ['delivery', /\b(has been delivered|was delivered|delivered:|out for delivery|delivery update|ready for collection)\b|تم التوصيل|تم تسليم|خرج للتوصيل|נמסרה|נמסר|יצאה למסירה/],
  ['shipping', /\b(has shipped|has been shipped|is being shipped|shipped:|on its way|is on the way|tracking (number|details)|dispatched)\b|تم شحن|تم الشحن|شحنتك|في الطريق|נשלחה|נשלח|במשלוח|בדרך אליך/],
  ['awaiting_payment', /\b(awaiting payment|waiting for payment|payment pending|pending payment|unpaid)\b/],
  ['payment', /\b(payment (received|accepted|confirmation|successful|confirmed)|your payment|paid)\b|تأكيد الدفع|تم الدفع|تم استلام الدفعة|אישור תשלום|התשלום התקבל/],
  ['order', /\b(order (confirmation|confirmed|received|summary|details)|thank you for your order|your order|receipt|invoice)\b|تأكيد الطلب|شكرا لطلبك|شكراً لطلبك|طلبك|إيصال|فاتورة|אישור הזמנה|תודה על הזמנתך|ההזמנה שלך|קבלה|חשבונית/],
];

const BODY_CHARS = 600;

function kindIn(text: string): EmailKind | null {
  const lower = text.toLowerCase();
  return KIND_WORDS.find(([, re]) => re.test(lower))?.[0] ?? null;
}

/** The subject decides first (it is what the shop wrote to say what this is); the start of the body when the subject says nothing. */
export function kindOf(subject: string | null, body: string): EmailKind {
  return (subject ? kindIn(subject) : null) ?? kindIn(body.slice(0, BODY_CHARS)) ?? 'other';
}

export interface Classification {
  shop: Shop;
  kind: EmailKind;
}

export function classify(input: { from: string | null; subject: string | null; body: string }): Classification {
  return { shop: shopOf(input.from), kind: kindOf(input.subject, input.body) };
}

/** An email of a known shop that is not a purchase record: filed nothing, shown in arrivals with "File anyway". */
export function isNotAPurchase(c: Classification): boolean {
  return c.shop !== 'other' && (c.kind === 'shipping' || c.kind === 'delivery' || c.kind === 'cancellation' || c.kind === 'awaiting_payment');
}
