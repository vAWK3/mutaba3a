import { parseExpenseAmount, prepareExpenseCreate } from '../expenses/compose.js';
import { presetKeyForName } from '../expenses/presets.js';
import { validationError } from '../agreements/compose.js';
import type { IsoDate } from '../dates.js';
import { packFor, registeredCountries, type ChequeReturnReason, type ChequeReturnReasonList } from '../jurisdictions/index.js';
import { formatMoney, type Currency } from '../money.js';
import type { BounceReturnInput, LedgerStore } from '../repositories/ports.js';

/**
 * MUT-2057 (epic MUT-2005): what a person records when a received cheque bounces: the day, the bank's reason (its code from
 * the country's list, or OTHER with a note) and, optionally, the fee the bank charged. The body is optional: a bounce
 * without it (the portal before this ticket) records the state only.
 */
export const RETURN_NOTE_MAX = 120;
/** The free-text choice: any reason outside the list; it needs a note. */
export const CHEQUE_RETURN_REASON_OTHER = 'OTHER';

export interface BounceReturnBody {
  returnedOn: string;
  returnReasonCode: string;
  returnReasonNote?: string | null | undefined;
  bankFee?: { amount: string; currency: Currency; saveAsExpense?: boolean | undefined } | null | undefined;
}

export interface CheckedBounceReturn {
  input: BounceReturnInput;
  /** The fee is saved as an expense (default true when there is a fee). */
  saveFeeAsExpense: boolean;
}

/** The list the sheet shows: not the hidden bank-to-bank codes, common first. */
export function offeredReasons(list: ChequeReturnReasonList | undefined): ChequeReturnReason[] {
  return (list?.reasons ?? []).filter((r) => !r.hidden);
}

/** The reason with this code in any country's list (codes of one list only: Israel's today), for the cheque's label. */
export function reasonLabels(code: string | null): { ar: string; en: string; he: string } | null {
  if (!code) return null;
  const found = registeredCountries().flatMap((country) => packFor(country).chequeReturnReasons?.reasons ?? []).find((r) => r.code === code);
  return found ? { ar: found.ar, en: found.en, he: found.he } : null;
}

export function checkedBounceReturn(body: BounceReturnBody, ctx: { today: IsoDate; handedOn: IsoDate; list: ChequeReturnReasonList | undefined }): CheckedBounceReturn {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(body.returnedOn) ? (body.returnedOn as IsoDate) : null;
  if (!date) throw validationError('RETURN_DATE_INVALID', 'returnedOn is a date (YYYY-MM-DD)', { field: 'returnedOn' });
  if (date > ctx.today) throw validationError('RETURN_DATE_INVALID', 'The cheque cannot have been returned in the future', { field: 'returnedOn' });
  if (date < ctx.handedOn) throw validationError('RETURN_DATE_INVALID', 'The cheque cannot have been returned before it was handed over', { field: 'returnedOn' });

  const code = body.returnReasonCode.trim();
  const known = ctx.list?.reasons.some((r) => r.code === code) ?? false;
  if (code !== CHEQUE_RETURN_REASON_OTHER && !known) throw validationError('RETURN_REASON_INVALID', 'returnReasonCode is not in the list', { field: 'returnReasonCode' });
  const note = body.returnReasonNote?.trim() || null;
  if (code === CHEQUE_RETURN_REASON_OTHER && note === null) throw validationError('RETURN_NOTE_REQUIRED', 'Say why: Other needs a note', { field: 'returnReasonNote' });
  if (note !== null && note.length > RETURN_NOTE_MAX) throw validationError('RETURN_NOTE_TOO_LONG', `returnReasonNote is at most ${RETURN_NOTE_MAX} characters`, { field: 'returnReasonNote' });

  const fee = body.bankFee ? { amountMinor: parseExpenseAmount(body.bankFee.amount, body.bankFee.currency), currency: body.bankFee.currency } : null;
  return { input: { returnedOn: date, reasonCode: code, reasonNote: note, fee }, saveFeeAsExpense: fee !== null && body.bankFee?.saveAsExpense !== false };
}

/** MUT-2057: the profile's own Bank fees category (the preset entry, in any language), or none. */
export async function bankFeesCategoryId(store: Pick<LedgerStore, 'expenseCategories'>, organizationId: string): Promise<string | null> {
  const all = await store.expenseCategories.list(organizationId, { includeArchived: false });
  return all.find((c) => presetKeyForName(c.name) === 'bank_fees')?.id ?? null;
}

/**
 * MUT-2057: the bank's fee for a returned cheque as an expense on the return day. Written after the bounce (its own
 * transaction): a failure leaves the bounce standing with no fee link, and the person adds the expense by hand.
 * Returns the expense id, or null.
 */
export async function saveFeeExpense(store: LedgerStore, organizationId: string, userId: string, today: IsoDate, input: BounceReturnInput): Promise<string | null> {
  if (!input.fee) return null;
  const categoryId = await bankFeesCategoryId(store, organizationId);
  const body = { occurredOn: input.returnedOn, amount: formatMoney({ minor: input.fee.amountMinor, currency: input.fee.currency as Currency }), currency: input.fee.currency as Currency, ...(categoryId ? { categoryId } : {}) };
  const created = await store.expenses.create(await prepareExpenseCreate(store, organizationId, userId, today, body), new Date());
  return created.id;
}
