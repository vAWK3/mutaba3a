/**
 * The Israeli ID check digit (Luhn-like over 9 digits). Pure, no imports: `sealed-id.ts` re-exports it, and the Form 101
 * rules (MUT-1901), which the portal shares, use it without reaching Node.
 */
const IL_ID_LENGTH = 9;

export function isValidIlId(digits: string): boolean {
  if (!/^\d{9}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < IL_ID_LENGTH; i++) {
    const step = Number(digits[i]) * ((i % 2) + 1);
    sum += step > 9 ? step - 9 : step;
  }
  return sum % 10 === 0 && digits !== '000000000';
}
