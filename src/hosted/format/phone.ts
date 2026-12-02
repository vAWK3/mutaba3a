/**
 * MUT-762: a phone number as the server accepts it (server/src/phone.ts): an optional leading +, then digits with spaces,
 * dashes or parentheses between, 6 to 20 digits in all. The server is the judge; this only spares a round trip.
 */
const SHAPE = /^\+?[\d\s\-()]+$/;
const MIN_DIGITS = 6;
const MAX_DIGITS = 20;

export function isValidPhone(text: string): boolean {
  const value = text.trim();
  if (!SHAPE.test(value)) return false;
  const digits = value.replace(/\D/g, '').length;
  return digits >= MIN_DIGITS && digits <= MAX_DIGITS;
}
