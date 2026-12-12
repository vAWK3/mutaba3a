import { z } from 'zod';
import { currencyExponent, isSupportedCurrency } from '../../money.js';
import { toMinor } from '../../receipts/extract/amounts.js';
import { isConfident, round2 } from '../../receipts/extract/confidence.js';
import { israeliBankByCode } from '../../banking/israeli-banks.js';
import type { ChequeField, ChequeFields } from './extract.js';

/**
 * MUT-1478 AC 2: the AI fallback's one tool, `record_cheque`, and how its answer becomes cheque fields (as the receipt
 * reader's `record_receipt`, MUT-1009): each field is read on its own, one malformed or under the confidence floor is
 * dropped alone. Nothing here logs or throws with a value in it.
 */

export const RECORD_CHEQUE_TOOL = 'record_cheque';
const KEYS = ['number', 'bankCode', 'branch', 'account', 'amount', 'currency', 'date', 'payeeName', 'drawerName'] as const;

export const RECORD_CHEQUE_INPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    number: { type: 'string', description: 'The cheque number, digits only (the first group of the magnetic line along the bottom edge). Omit if unclear.' },
    bankCode: { type: 'string', description: 'The bank code, two digits (the line along the bottom edge, or printed beside the bank name). Omit if unclear.' },
    branch: { type: 'string', description: 'The branch number, three digits. Omit if unclear.' },
    account: { type: 'string', description: 'The account number, digits only, whole. Omit if unclear.' },
    amount: { type: 'string', description: 'The amount in digits, as printed: digits and a decimal point, no currency sign or thousands separators (e.g. "1250.00"). Omit if unclear.' },
    currency: { type: 'string', description: 'ISO 4217 code of the amount (ILS, USD, EUR…). Omit if not shown.' },
    date: { type: 'string', description: 'The date written on the cheque, YYYY-MM-DD. A post-dated cheque is dated in the future: record it as written. Omit if unclear.' },
    payeeName: { type: 'string', description: 'The name after "לפקודת", "Pay to the order of" or «ادفعوا لأمر». Omit if empty.' },
    drawerName: { type: 'string', description: 'The name of the account holder who wrote the cheque, printed at the top. Omit if unclear.' },
    confidence: {
      type: 'object',
      additionalProperties: false,
      description: 'For each field you filled, how sure you are it is right, from 0 to 1.',
      properties: Object.fromEntries(KEYS.map((key) => [key, { type: 'number', minimum: 0, maximum: 1 }])),
    },
  },
} as const;

export const CHEQUE_SYSTEM_PROMPT = [
  'You read one Israeli bank cheque from a photo and record what it says by calling the record_cheque tool once.',
  'Cheques are printed in Hebrew, Arabic or English, with a magnetic CMC-7 line along the bottom edge: cheque number, bank, branch and account.',
  'Record only what is written. Leave a field out rather than guess.',
  'The amount in digits is the boxed figure, not the amount in words. The date is the date written on the cheque, even when it is in the future.',
  'For each field you record, give your confidence from 0 to 1 in `confidence`.',
].join('\n');

const DIGITS = (min: number, max: number) => z.string().trim().regex(new RegExp(`^\\d{${min},${max}}$`));
const DECIMAL = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === 'number' ? (Number.isFinite(v) && v >= 0 ? String(v) : '') : v.trim().replace(/,/g, '')))
  .pipe(z.string().regex(/^\d{1,13}(\.\d{1,3})?$/));
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d);
const CODE = z.string().trim().toUpperCase().pipe(z.string().regex(/^[A-Z]{3}$/));
const NAME = z.string().trim().min(2).max(60);
const CONFIDENCE = z.number().min(0).max(1);

function pick<T>(schema: z.ZodType<T>, value: unknown): T | undefined {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** The tool's input as cheque fields; null only when it is not an object at all. */
export function parseRecordCheque(raw: unknown): ChequeFields | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const confidences = (input.confidence !== null && typeof input.confidence === 'object' ? input.confidence : {}) as Record<string, unknown>;
  const sure = <T>(key: (typeof KEYS)[number], value: T | undefined): ChequeField<T> | undefined => {
    const confidence = pick(CONFIDENCE, confidences[key]);
    if (value === undefined || confidence === undefined || !isConfident(confidence)) return undefined;
    return { value, confidence: round2(confidence) };
  };

  const code = pick(CODE, input.currency);
  const currency = sure('currency', code !== undefined && isSupportedCurrency(code) ? code : undefined);
  const exponent = currency ? currencyExponent(currency.value) : 2;
  const decimal = pick(DECIMAL, input.amount);
  const minor = decimal === undefined ? undefined : toMinor(decimal, exponent)?.toString();
  const bank = pick(DIGITS(1, 3), input.bankCode);

  const fields: Record<string, unknown> = {
    number: sure('number', pick(DIGITS(4, 12), input.number)),
    // A code the list lacks is still a bank (the same rule as the OCR reader).
    bankCode: sure('bankCode', bank !== undefined ? (israeliBankByCode(bank)?.code ?? bank.padStart(2, '0')) : undefined),
    branch: sure('branch', pick(DIGITS(3, 3), input.branch)),
    account: sure('account', pick(DIGITS(5, 12), input.account)),
    amountMinor: sure('amount', minor),
    currency,
    date: sure('date', pick(DATE, input.date)),
    payeeName: sure('payeeName', pick(NAME, input.payeeName)),
    drawerName: sure('drawerName', pick(NAME, input.drawerName)),
  };
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as ChequeFields;
}
