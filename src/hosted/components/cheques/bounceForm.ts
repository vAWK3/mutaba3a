import type { BounceChequeRequest, ChequeRow } from '../../api/client';

/** MUT-2216: what the bounce drawer holds while the person fills it. */
export interface BounceDraft {
  /** A code from the bank's list, `OTHER`, or empty (nothing picked yet). */
  code: string;
  note: string;
  returnedOn: string;
  /** The bank fee as typed; empty is no fee. */
  fee: string;
  saveFee: boolean;
}

export const BOUNCE_NOTE_MAX = 120;
const FEE_PATTERN = /^\d{1,9}([.,]\d{1,2})?$/;

export interface BounceErrors {
  code?: string;
  note?: string;
  date?: string;
  fee?: string;
}

/** i18n keys of what is wrong; the reason is required, "Other" needs the bank's words, the day is not in the future, a fee is a positive amount. */
export function bounceErrors(draft: BounceDraft, today: string): BounceErrors {
  const errors: BounceErrors = {};
  if (!draft.code) errors.code = 'hosted.cheques.bounce.errors.reason';
  else if (draft.code === 'OTHER' && draft.note.trim() === '') errors.note = 'hosted.cheques.bounce.errors.note';
  if (!draft.returnedOn) errors.date = 'hosted.income.errors.dateRequired';
  else if (draft.returnedOn > today) errors.date = 'hosted.income.errors.dateFuture';
  const fee = draft.fee.trim();
  if (fee !== '' && (!FEE_PATTERN.test(fee) || Number(fee.replace(',', '.')) <= 0)) errors.fee = 'hosted.cheques.bounce.errors.fee';
  return errors;
}

/** The request body: the fee is in the cheque's own currency; the note only goes with `OTHER`. */
export function bounceBody(draft: BounceDraft, currency: ChequeRow['currency']): BounceChequeRequest {
  const fee = draft.fee.trim();
  return {
    returnedOn: draft.returnedOn,
    returnReasonCode: draft.code,
    ...(draft.code === 'OTHER' ? { returnReasonNote: draft.note.trim().slice(0, BOUNCE_NOTE_MAX) } : {}),
    ...(fee !== '' ? { bankFee: { amount: fee.replace(',', '.'), currency, saveAsExpense: draft.saveFee } } : {}),
  };
}
