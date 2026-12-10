import { printable, tailOf, validateTransferDetails } from '../banking/transfer-details.js';
import { ApiError } from '../errors.js';
import type { JsonObject, LedgerStore, Organization, PaymentAccountRecord } from '../repositories/ports.js';
import type { IssuedDocType } from './types.js';
import { customersPayByTransferOf } from '../serializers.js';

/**
 * MUT-1607 (ADR-488, plan mut-1580-1578): the transfer details one tax invoice or payment request prints, resolved at
 * issue and frozen on the document as `issuer.transfer`. Only the ONE printed BANK account keeps its full number; for
 * another saved account the person types the details for this document only (`details`), and they live on the
 * document alone (Basel, 2026-12-09, MUT-1580 comment 16660). Refusals name a reason and a field, never a value.
 */

/** What the request says (the schema's `transfer`): absent = the profile's default, null = none. */
export interface TransferRequest {
  /** Left out: `details` name the account for this document alone (MUT-1620). */
  paymentAccountId?: string | undefined;
  /** Print the IBAN too; omitted: when the document is in English (customer country isn't known to MTB3A). */
  iban?: boolean | undefined;
  /** For an account that isn't the printed one: this document only, never saved on the account. */
  details?: { bankCode?: string | null | undefined; bankName?: string | null | undefined; branchCode?: string | null | undefined; accountNumber?: string | null | undefined; holderName?: string | null | undefined; iban?: string | null | undefined } | undefined;
}

/** Tax invoices and payment requests print a transfer block; every other type refuses `transfer` (Q6). */
export const TRANSFER_DOC_TYPES: readonly IssuedDocType[] = ['TAX_INVOICE', 'PAYMENT_REQUEST'];

const refused = (reason: string, message: string, field = 'transfer') => new ApiError('VALIDATION_FAILED', message, { reason, field });
const invalid = (message: string) => refused('TRANSFER_ACCOUNT_INVALID', message);

interface Frozen extends JsonObject {
  bankCode: string | null;
  bankName: string | null;
  branchCode: string | null;
  accountNumber: string | null;
  holderName: string | null;
  iban: string | null;
}

/** The details of the printed account itself, or 422 when it can't print. */
function ofPrintedAccount(account: PaymentAccountRecord): Frozen {
  const frozen = { bankCode: account.bankCode, bankName: account.bankName, branchCode: account.branchCode, accountNumber: account.accountNumber, holderName: account.holderName, iban: account.iban };
  if (!printable(frozen)) throw invalid('This account has no transfer details to print');
  return frozen;
}

/** Another saved account, with the details typed for this document: checked like an account's own, and the number must be this account's. */
function ofTypedDetails(account: PaymentAccountRecord, details: NonNullable<TransferRequest['details']>): Frozen {
  // MUT-1620: a bank typed here must be the account's own (the bank comes from the account).
  const typedCode = details.bankCode?.trim() || null;
  const typedName = details.bankName?.trim() || null;
  if ((typedCode !== null && !(account.bankCode !== null && sameCode(typedCode, account.bankCode))) || (typedName !== null && typedName !== account.bankName)) throw refused('BANK_DETAILS_INVALID', 'The bank is the account’s own', 'transfer.details.bankCode');
  const check = validateTransferDetails({ bankCode: account.bankCode, bankName: account.bankName, branchCode: details.branchCode, accountNumber: details.accountNumber, holderName: details.holderName, iban: details.iban });
  if (!check.ok) throw refused(check.reason, 'Check the bank account’s details', `transfer.details.${check.field}`);
  const frozen = check.value;
  if (!printable(frozen)) throw refused('TRANSFER_DETAILS_REQUIRED', 'Printing needs the account number and the bank', 'transfer.details.accountNumber');
  if (tailOf(frozen.accountNumber as string) !== account.tail) throw refused('TAIL_MISMATCH', 'The account number must end with the last 4 digits', 'transfer.details.accountNumber');
  return { ...frozen };
}

/** MUT-1620: details typed for this document with no saved account: a bank (code or name) and the number, checked as an account write. */
function ofTypedAlone(details: NonNullable<TransferRequest['details']>): Frozen {
  const bankCode = details.bankCode?.trim() || null;
  if (bankCode !== null && !/^\d{1,3}$/.test(bankCode)) throw refused('BANK_DETAILS_INVALID', 'Check the bank’s code', 'transfer.details.bankCode');
  const check = validateTransferDetails({ ...details, bankCode });
  if (!check.ok) throw refused(check.reason, 'Check the bank account’s details', `transfer.details.${check.field}`);
  const frozen = check.value;
  if (!printable(frozen)) throw refused('TRANSFER_DETAILS_REQUIRED', 'Printing needs the account number and the bank', 'transfer.details.accountNumber');
  return { ...frozen };
}

const sameCode = (a: string, b: string) => a.replace(/^0+(?=\d)/, '') === b.replace(/^0+(?=\d)/, '');

/** The IBAN is printed only when asked for (or, unasked, on an English document), and only when the account has one. */
function withIbanChoice(frozen: Frozen, ask: boolean | undefined, language: string): Frozen {
  const print = ask ?? language === 'en';
  return print ? frozen : { ...frozen, iban: null };
}

/**
 * The snapshot for `issuer.transfer`, or null (nothing printed). `businessDetails` is the BUSINESS_DETAILS flag:
 * off, a request that carries `transfer` is 422 FEATURE_OFF and nothing is printed.
 */
export async function resolveTransfer(
  store: LedgerStore,
  input: { organization: Organization; docType: IssuedDocType; language: string; transfer: TransferRequest | null | undefined; businessDetails: boolean },
): Promise<JsonObject | null> {
  const { organization, docType, language, transfer, businessDetails } = input;
  if (transfer !== undefined && !businessDetails) throw refused('FEATURE_OFF', 'The business details are not available yet');
  if (transfer !== undefined && !TRANSFER_DOC_TYPES.includes(docType)) throw refused('TRANSFER_NOT_FOR_TYPE', 'Only a tax invoice or a payment request prints transfer details');
  if (!businessDetails || !TRANSFER_DOC_TYPES.includes(docType) || transfer === null) return null;
  if (transfer === undefined) {
    // The default: the printed account, when the business said its customers pay by transfer. An older phone build lands here.
    if (customersPayByTransferOf(organization) !== true) return null;
    const printed = (await store.paymentAccounts.list(organization.id, { includeArchived: false })).find((a) => a.onDocuments && a.kind === 'BANK');
    if (!printed || !printable(printed)) return null;
    return withIbanChoice(ofPrintedAccount(printed), undefined, language);
  }
  if (transfer.paymentAccountId === undefined) {
    if (!transfer.details) throw refused('TRANSFER_DETAILS_REQUIRED', 'Type this account’s details for this document', 'transfer.details');
    return withIbanChoice(ofTypedAlone(transfer.details), transfer.iban, language);
  }
  const account = await store.paymentAccounts.getById(organization.id, transfer.paymentAccountId);
  if (!account || account.kind !== 'BANK' || account.archivedAt !== null) throw invalid('Choose one of the profile’s bank accounts');
  if (account.onDocuments) {
    if (transfer.details) throw refused('DETAILS_NOT_NEEDED', 'The printed account keeps its own details', 'transfer.details');
    return withIbanChoice(ofPrintedAccount(account), transfer.iban, language);
  }
  if (!transfer.details) throw refused('TRANSFER_DETAILS_REQUIRED', 'Type this account’s details for this document', 'transfer.details');
  return withIbanChoice(ofTypedDetails(account, transfer.details), transfer.iban, language);
}
