/**
 * MUT-762 (desk v2, part D): the one rule for a phone number a person or an accountant types. Kept as typed (spaces,
 * dashes and parentheses stay, so the desk shows what was entered), so the rule only says what may be entered: an optional
 * leading +, then digits with spaces, dashes or parentheses between, 6 to 20 digits in all. Personal data: never logged,
 * never in analytics, never in an audit row.
 */
export const PHONE_MIN_DIGITS = 6;
export const PHONE_MAX_DIGITS = 20;
/** The stored column's width (VarChar(32)): digits plus separators. */
export const PHONE_MAX_LENGTH = 32;

const SHAPE = /^\+?[0-9 ()-]+$/;

/** The trimmed number when it is a valid phone, else null. */
export function readPhone(raw: string): string | null {
  const value = raw.trim();
  if (value.length === 0 || value.length > PHONE_MAX_LENGTH || !SHAPE.test(value)) return null;
  const digits = value.replace(/\D/g, '').length;
  return digits >= PHONE_MIN_DIGITS && digits <= PHONE_MAX_DIGITS ? value : null;
}

/**
 * International digits for wa.me: "+972 52-123-4567" or "00972…" → "972521234567"; anything else (a local number) → null.
 * MUT-2006: one normaliser for the operator's pilot notice and the customer reminder's WhatsApp number.
 */
export function whatsappDigits(phone: string | null): string | null {
  if (!phone) return null;
  const compact = phone.replace(/[\s().-]/g, '');
  const match = /^(?:\+|00)(\d{8,15})$/.exec(compact);
  return match ? match[1]! : null;
}
