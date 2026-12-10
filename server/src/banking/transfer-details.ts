/**
 * MUT-1606 (ADR-488): the business's own receiving bank account, as invoices print it ("pay by transfer to…"): the pure
 * checks the server, local mode and the portal share (pure TS, no imports beyond this folder; see israeli-banks.ts for
 * why it lives in `server/src`).
 *
 * Every refusal names a reason and a field, never the value: account details are customer data and never reach an
 * error message, a log line, Sentry or PostHog.
 */

/** What a person types; absent = not sent, null or "" = none. */
export interface TransferDetailsInput {
  bankCode?: string | null | undefined;
  bankName?: string | null | undefined;
  branchCode?: string | null | undefined;
  accountNumber?: string | null | undefined;
  holderName?: string | null | undefined;
  iban?: string | null | undefined;
}

/** The checked, canonical values (digits only, the IBAN without spaces and in capitals, a branch padded for Israel). */
export interface TransferDetails {
  bankCode: string | null;
  bankName: string | null;
  branchCode: string | null;
  accountNumber: string | null;
  holderName: string | null;
  iban: string | null;
}

export type TransferDetailsReason = 'BANK_DETAILS_INVALID' | 'IBAN_INVALID' | 'IBAN_MISMATCH' | 'FIELD_TOO_LONG';
export type TransferDetailsField = keyof TransferDetails;
export type TransferDetailsCheck = { ok: true; value: TransferDetails } | { ok: false; reason: TransferDetailsReason; field: TransferDetailsField };

export const BANK_NAME_MAX = 60;
export const HOLDER_NAME_MAX = 80;
export const IBAN_MAX = 34;

/** ISO 13616 lengths for the countries MTB3A's people bank in or are paid from; any other country: 15 to 34. */
const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  IL: 23, PS: 29, JO: 30, EG: 29, AE: 23, SA: 24, QA: 29, BH: 22, KW: 30, LB: 28, TR: 26,
  DE: 22, GB: 22, FR: 27, NL: 18, BE: 16, IT: 27, ES: 24, CH: 21, AT: 20, IE: 22, SE: 24, PL: 28, PT: 25, GR: 27, CY: 28,
};

const blank = (text: string | null | undefined): string | null => {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/** Spaces, dashes and dots dropped (how account numbers are written); null when empty. */
const digitsOf = (text: string | null | undefined): string | null => blank(text?.replace(/[\s.-]/g, ''));

/** ISO 13616 mod-97 over the rearranged IBAN (letters as 10..35), in chunks so no number overflows. */
function mod97(iban: string): number {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const digits = rearranged.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let remainder = 0;
  for (let i = 0; i < digits.length; i += 7) remainder = Number.parseInt(String(remainder) + digits.slice(i, i + 7), 10) % 97;
  return remainder;
}

/** The IBAN without spaces, in capitals; null when empty. */
export function normalizeIban(iban: string | null | undefined): string | null {
  return blank(iban?.replace(/\s/g, '').toUpperCase());
}

/** A well-formed IBAN: two letters, two check digits, the country's length (15–34 elsewhere), and mod-97 = 1. */
export function ibanValid(iban: string): boolean {
  const value = normalizeIban(iban) ?? '';
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(value) || value.length > IBAN_MAX) return false;
  const length = IBAN_LENGTHS[value.slice(0, 2)];
  if (length !== undefined && value.length !== length) return false;
  return mod97(value) === 1;
}

/** An Israeli IBAN's parts (IL kk bbb sss aaaaaaaaaaaaa): bank, branch and account, leading zeros dropped; null when not IL. */
export function ilIbanParts(iban: string): { bankCode: string; branchCode: string; accountNumber: string } | null {
  const value = normalizeIban(iban) ?? '';
  if (!/^IL\d{21}$/.test(value)) return null;
  const strip = (digits: string) => digits.replace(/^0+(?=\d)/, '');
  return { bankCode: strip(value.slice(4, 7)), branchCode: strip(value.slice(7, 10)), accountNumber: strip(value.slice(10)) };
}

const sameNumber = (a: string, b: string) => a.replace(/^0+(?=\d)/, '') === b.replace(/^0+(?=\d)/, '');

/**
 * Checks the details of one bank account. With an Israeli `bankCode` the branch is up to 3 digits (stored as 3) and
 * the account 4 to 9 digits; without one, the branch is up to 4 digits and the account 4 to 20. An IBAN must be
 * well formed (IBAN_INVALID); an Israeli one must name the same bank, branch and account as the separate fields
 * given beside it (IBAN_MISMATCH). `bankCode` itself is checked by the caller (payment-accounts/rules.ts).
 */
export function validateTransferDetails(input: TransferDetailsInput): TransferDetailsCheck {
  const bankCode = blank(input.bankCode);
  const bankName = blank(input.bankName);
  const holderName = blank(input.holderName);
  const branch = digitsOf(input.branchCode);
  const accountNumber = digitsOf(input.accountNumber);
  const iban = normalizeIban(input.iban);
  const fail = (reason: TransferDetailsReason, field: TransferDetailsField): TransferDetailsCheck => ({ ok: false, reason, field });

  if (bankName !== null && bankName.length > BANK_NAME_MAX) return fail('FIELD_TOO_LONG', 'bankName');
  if (holderName !== null && holderName.length > HOLDER_NAME_MAX) return fail('FIELD_TOO_LONG', 'holderName');
  const israeli = bankCode !== null;
  if (branch !== null && !(israeli ? /^\d{1,3}$/ : /^\d{1,4}$/).test(branch)) return fail('BANK_DETAILS_INVALID', 'branchCode');
  if (accountNumber !== null && !(israeli ? /^\d{4,9}$/ : /^\d{4,20}$/).test(accountNumber)) return fail('BANK_DETAILS_INVALID', 'accountNumber');
  const branchCode = branch !== null && israeli ? branch.padStart(3, '0') : branch;

  if (iban !== null) {
    if (!ibanValid(iban)) return fail('IBAN_INVALID', 'iban');
    const parts = ilIbanParts(iban);
    if (parts) {
      if (bankCode !== null && !sameNumber(parts.bankCode, bankCode)) return fail('IBAN_MISMATCH', 'iban');
      if (branchCode !== null && !sameNumber(parts.branchCode, branchCode)) return fail('IBAN_MISMATCH', 'iban');
      if (accountNumber !== null && !sameNumber(parts.accountNumber, accountNumber)) return fail('IBAN_MISMATCH', 'iban');
    }
  }
  return { ok: true, value: { bankCode, bankName, branchCode, accountNumber, holderName, iban } };
}

/** Enough to print "pay by transfer to…": an account number and a bank (its code or its name). */
export function printable(details: Pick<TransferDetails, 'bankCode' | 'bankName' | 'accountNumber'>): boolean {
  return details.accountNumber !== null && (details.bankCode !== null || details.bankName !== null);
}

/** The account number's last 4 digits: the account's `tail` (MUT-1472) must equal it. */
export function tailOf(accountNumber: string): string {
  return accountNumber.slice(-4);
}
