/**
 * MUT-1406 (ADR-474 d4): an Israeli withholding file number (תיק ניכויים). Nine digits; dashes and spaces are dropped.
 * There is no published check digit, so a number is never refused for its digits: one that doesn't start with 9 (as an
 * employer's deductions file does) only carries the warning `WITHHOLDING_FILE_UNUSUAL`.
 */
export type WithholdingFile = { ok: true; value: string; unusual: boolean } | { ok: false };

export function parseWithholdingFile(raw: string): WithholdingFile {
  const digits = raw.replace(/[\s-]/g, '');
  if (!/^\d{9}$/.test(digits) || /^0+$/.test(digits)) return { ok: false };
  return { ok: true, value: digits, unusual: !digits.startsWith('9') };
}
