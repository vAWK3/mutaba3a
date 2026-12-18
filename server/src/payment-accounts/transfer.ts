import type { Context } from 'hono';
import { sessionAuth, type AppEnv } from '../auth/middleware.js';
import { printable, tailOf, validateTransferDetails, type TransferDetails } from '../banking/transfer-details.js';
import { ApiError } from '../errors.js';
import { holdsPrintedOnlyDetails, PRINTED_ONLY_CLEARED, type PaymentAccountKind, type PaymentAccountRecord, type PaymentAccountTransferFields } from '../repositories/ports.js';
import type { PaymentAccountView } from '../serializers.js';
import { checkedTail } from './rules.js';

/**
 * MUT-1606 (ADR-488): the business's printed receiving account, the route-side rules over `banking/transfer-details.ts`.
 * Full details live only on the one BANK account printed on invoices (Basel, 2026-12-09); owners and co-owners write
 * them; owners, co-owners and bookkeepers read them. Refusals name a reason and a field, never a value.
 */

/** The transfer fields a request may carry (absent = not sent). */
export interface TransferBody {
  bankName?: string | null | undefined;
  branchCode?: string | null | undefined;
  accountNumber?: string | null | undefined;
  holderName?: string | null | undefined;
  iban?: string | null | undefined;
  onDocuments?: boolean | undefined;
}

const TRANSFER_KEYS = ['bankName', 'branchCode', 'accountNumber', 'holderName', 'iban', 'onDocuments'] as const;
export const TRANSFER_ACTION = 'paymentAccounts.transferDetails';

const refused = (reason: string, field: string, message: string) => new ApiError('VALIDATION_FAILED', message, { reason, field });

/** Whether the request carries any MUT-1606 field. */
export function carriesTransfer(body: TransferBody): boolean {
  return TRANSFER_KEYS.some((key) => body[key] !== undefined);
}

/** 422 FEATURE_OFF while BUSINESS_DETAILS is off and the request carries a field of it. */
export function assertBusinessDetailsOn(c: Context<AppEnv>, carries: boolean, field: string): void {
  if (carries && !c.get('businessDetails')) throw refused('FEATURE_OFF', field, 'The business details are not available yet');
}

/**
 * Owners and co-owners. Where firm roles apply (MUT-305), the firm's OWNER role; elsewhere every member is an owner of
 * the profile (its creator, a co-owner, a member of a firm without roles), as ADR-482's writes already treat them.
 */
export function isOwner(auth: ReturnType<typeof sessionAuth>): boolean {
  if (auth.access !== 'member') return false;
  return auth.firmRole ? auth.firmRole === 'OWNER' : true;
}

/** Owners and co-owners only (Q8): a bookkeeper or a submitter gets 403 ROLE_NOT_PERMITTED. An accountant is refused by the store guard. */
export function assertTransferWriter(c: Context<AppEnv>): void {
  const auth = sessionAuth(c);
  if (auth.access !== 'member' || isOwner(auth)) return;
  throw new ApiError('ROLE_NOT_PERMITTED', 'Only the profile’s owners change the details printed on invoices', { action: TRANSFER_ACTION, role: auth.firmRole ?? auth.membershipRole });
}

/** MUT-2274: owners, co-owners and bookkeepers read an account's full details (ADR-488 d4), whatever the flags. */
export function readsFullBankDetails(auth: ReturnType<typeof sessionAuth>): boolean {
  return isOwner(auth) || (auth.access === 'member' && auth.firmRole === 'BOOKKEEPER');
}

/** What this reader sees of an account (ADR-488 d4): full for owners, co-owners and bookkeepers; a summary otherwise; nothing new while off. */
export function accountViewFor(c: Context<AppEnv>): PaymentAccountView {
  if (!c.get('businessDetails')) return 'none';
  const auth = sessionAuth(c);
  return isOwner(auth) || (auth.access === 'member' && auth.firmRole === 'BOOKKEEPER') ? 'full' : 'summary';
}

/** The sent transfer fields as a patch (null or "" clears). */
function sentFields(body: TransferBody): Partial<PaymentAccountTransferFields> {
  const out: Partial<PaymentAccountTransferFields> = {};
  for (const key of ['bankName', 'branchCode', 'accountNumber', 'holderName', 'iban'] as const) if (body[key] !== undefined) out[key] = body[key] ?? null;
  return out;
}

/** The checked, canonical details, or the 422 that names the reason and the field. */
function checkedDetails(bankCode: string | null, fields: Partial<PaymentAccountTransferFields>): PaymentAccountTransferFields {
  const check = validateTransferDetails({ bankCode, ...fields });
  if (!check.ok) throw refused(check.reason, check.field, 'Check the bank account’s details');
  const { bankName, branchCode, accountNumber, holderName, iban }: TransferDetails = check.value;
  return { bankName, branchCode, accountNumber, holderName, iban };
}

export interface CheckedTransfer {
  tail: string;
  transfer: Partial<PaymentAccountTransferFields> | undefined;
  onDocuments: boolean | undefined;
}

/**
 * A new account: its tail (taken from the number when left out, or matched against it), its transfer details and the
 * print mark. Full details need the mark (NOT_ON_DOCUMENTS); the mark needs an account number and a bank
 * (TRANSFER_DETAILS_REQUIRED); a card carries none (TRANSFER_BANK_ONLY).
 */
export function checkedNewTransfer(kind: PaymentAccountKind, bankCode: string | null, tailInput: string | undefined, body: TransferBody): CheckedTransfer {
  const fields = sentFields(body);
  if (!carriesTransfer(body)) {
    if (tailInput === undefined) throw refused('TAIL_INVALID', 'tail', 'tail must be the last 4 digits');
    return { tail: checkedTail(tailInput), transfer: undefined, onDocuments: undefined };
  }
  if (kind !== 'BANK') throw refused('TRANSFER_BANK_ONLY', 'kind', 'Transfer details belong to a bank account');
  const details = checkedDetails(bankCode, fields);
  const onDocuments = body.onDocuments === true;
  assertMarkFits({ ...details, bankCode }, onDocuments);
  const tail = tailFor(details.accountNumber, tailInput);
  return { tail, transfer: details, onDocuments };
}

/** The tail from the number (TAIL_MISMATCH when a sent tail differs), or the sent tail. */
function tailFor(accountNumber: string | null, tailInput: string | undefined): string {
  if (accountNumber === null) {
    if (tailInput === undefined) throw refused('TAIL_INVALID', 'tail', 'tail must be the last 4 digits');
    return checkedTail(tailInput);
  }
  if (tailInput !== undefined && checkedTail(tailInput) !== tailOf(accountNumber)) throw refused('TAIL_MISMATCH', 'accountNumber', 'The account number must end with the last 4 digits');
  return tailOf(accountNumber);
}

function assertMarkFits(details: PaymentAccountTransferFields & { bankCode: string | null }, onDocuments: boolean): void {
  if (!onDocuments && holdsPrintedOnlyDetails(details)) throw refused('NOT_ON_DOCUMENTS', 'onDocuments', 'Only the account printed on invoices keeps its full details');
  if (onDocuments && !printable(details)) throw refused('TRANSFER_DETAILS_REQUIRED', details.accountNumber === null ? 'accountNumber' : 'bankName', 'Printing needs the account number and the bank');
}

/**
 * A change to an existing account: the details after the patch, checked as a whole while it stays printed. An account
 * that stops being printed (onDocuments false, or archived) loses its full details; sending some for it is refused.
 */
export function checkedTransferPatch(existing: PaymentAccountRecord, bankCode: string | null, archived: boolean, body: TransferBody): Pick<CheckedTransfer, 'transfer' | 'onDocuments'> {
  if (!carriesTransfer(body)) {
    // A bank code change on the printed account must still match its IBAN and branch format.
    if (existing.onDocuments && !archived && bankCode !== existing.bankCode) checkedDetails(bankCode, { ...existing });
    return { transfer: undefined, onDocuments: undefined };
  }
  if (existing.kind !== 'BANK') throw refused('TRANSFER_BANK_ONLY', 'kind', 'Transfer details belong to a bank account');
  const sent = sentFields(body);
  const onDocuments = archived ? false : (body.onDocuments ?? existing.onDocuments);
  if (!onDocuments) {
    if (holdsPrintedOnlyDetails(sent)) throw refused('NOT_ON_DOCUMENTS', 'onDocuments', 'Only the account printed on invoices keeps its full details');
    const details = checkedDetails(bankCode, { bankName: sent.bankName === undefined ? existing.bankName : sent.bankName });
    return { transfer: { bankName: details.bankName, ...PRINTED_ONLY_CLEARED }, onDocuments: body.onDocuments };
  }
  // Becoming printed starts from nothing (an unprinted account keeps no full details); staying printed starts from its own.
  const base = existing.onDocuments ? existing : { ...existing, ...PRINTED_ONLY_CLEARED };
  const details = checkedDetails(bankCode, { bankName: base.bankName, branchCode: base.branchCode, accountNumber: base.accountNumber, holderName: base.holderName, iban: base.iban, ...sent });
  if (details.accountNumber !== null && tailOf(details.accountNumber) !== existing.tail) throw refused('TAIL_MISMATCH', 'accountNumber', 'The account number must end with the last 4 digits');
  assertMarkFits({ ...details, bankCode }, true);
  return { transfer: details, onDocuments: body.onDocuments };
}
