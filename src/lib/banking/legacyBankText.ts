/**
 * MUT-1578: a best-effort read of the old free-text bank box (invoice settings before MUT-1580), only to prefill the
 * transfer form. Israeli shape: bank (2 digits), branch (3), account (4 to 9), as "12-532-284417" or labelled lines.
 * It returns what it is sure of and never guesses a bank's name; nothing here is ever printed or stored.
 */
export interface LegacyBankParse {
  bankCode: string;
  branchCode: string;
  accountNumber: string;
  iban: string;
}

const EMPTY: LegacyBankParse = { bankCode: '', branchCode: '', accountNumber: '', iban: '' };

export function parseLegacyBankText(text: string): LegacyBankParse {
  const result = { ...EMPTY };
  const iban = text.replace(/\s/g, '').toUpperCase().match(/IL\d{21}/);
  if (iban) result.iban = iban[0];
  const triple = text.match(/(?<!\d)(\d{2})[\s\-/.](\d{3})[\s\-/.](\d{4,9})(?!\d)/);
  if (triple) {
    result.bankCode = triple[1]!;
    result.branchCode = triple[2]!;
    result.accountNumber = triple[3]!;
    return result;
  }
  const labelled = (pattern: RegExp, digits: RegExp) => text.match(pattern)?.[1]?.match(digits)?.[0] ?? '';
  result.bankCode = labelled(/(?:bank|بنك|בנק)\D{0,12}(\d{2})(?!\d)/i, /^\d{2}$/);
  result.branchCode = labelled(/(?:branch|فرع|סניף)\D{0,12}(\d{3})(?!\d)/i, /^\d{3}$/);
  result.accountNumber = labelled(/(?:account|acct|حساب|חשבון)\D{0,12}(\d{4,9})(?!\d)/i, /^\d{4,9}$/);
  return result;
}
