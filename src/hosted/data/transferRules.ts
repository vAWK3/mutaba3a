import { parseLegacyBankText } from '../../lib/banking/legacyBankText';
import { ISRAELI_BANKS } from '../../../server/src/banking/israeli-banks';
import { tailOf, validateTransferDetails, type TransferDetailsField } from '../../../server/src/banking/transfer-details';
import type { Language } from '../../lib/i18n/types';
import type { CreatePaymentAccountRequest, HostedProfile, PaymentAccount } from '../api/client';
import { offers } from './jurisdiction';

/**
 * MUT-1578 (ADR-488, plan mut-1580-1578): the business's transfer details, pure. The form a person types, the checks the
 * server makes (the shared `transfer-details` module, so the page and the API agree), the request it becomes and how a
 * saved account reads. Never a digit in an event or a log.
 */

export const OTHER_BANK = 'other';
/** MUT-2420: a country without a bank list: the bank is typed and there is no branch. */
export const TYPED_BANK = 'typed';

const nameTyped = (bank: string): boolean => bank === OTHER_BANK || bank === TYPED_BANK;

/** A form as the business's country fills it: from the bank list, or typed. */
export const transferFormFor = (profile: Parameters<typeof offers>[0], form: TransferForm): TransferForm => (offers(profile, 'BANK_LIST') ? form : { ...form, bank: TYPED_BANK });

export interface TransferForm {
  /** An Israeli bank code from the list, or `OTHER_BANK` / `TYPED_BANK` (then `bankName` is typed), or '' (not chosen). */
  bank: string;
  bankName: string;
  branch: string;
  account: string;
  holder: string;
  iban: string;
}

export const EMPTY_TRANSFER_FORM: TransferForm = { bank: '', bankName: '', branch: '', account: '', holder: '', iban: '' };

export type TransferFieldError = 'bank' | 'bankName' | 'branch' | 'account' | 'holder' | 'iban' | 'tail';
export type TransferErrors = Partial<Record<TransferFieldError, true>>;

/** The shared check's field, as the form's. */
const FIELD_OF: Partial<Record<TransferDetailsField, TransferFieldError>> = { bankName: 'bankName', branchCode: 'branch', accountNumber: 'account', holderName: 'holder', iban: 'iban' };

const bankCodeOf = (form: TransferForm) => (form.bank && !nameTyped(form.bank) ? form.bank : null);

/**
 * What blocks the form, by field. `tail`: the account number must end in it (a non-printed account's last 4). `required`
 * asks for the bank, the branch and the account number (Continue); false only checks what was typed (a field's blur).
 */
export function transferFormErrors(form: TransferForm, options: { tail?: string; required?: boolean } = {}): TransferErrors {
  const errors: TransferErrors = {};
  const required = options.required ?? true;
  if (required && !form.bank) errors.bank = true;
  if (required && nameTyped(form.bank) && !form.bankName.trim()) errors.bankName = true;
  const checked = validateTransferDetails({ bankCode: bankCodeOf(form), bankName: nameTyped(form.bank) ? form.bankName : null, branchCode: form.branch, accountNumber: form.account, holderName: form.holder, iban: form.iban });
  if (!checked.ok) {
    const field = FIELD_OF[checked.field];
    if (field) errors[field] = true;
  }
  if (required && form.bank !== TYPED_BANK && !form.branch.trim()) errors.branch ??= true;
  if (required && !form.account.trim()) errors.account ??= true;
  const digits = form.account.replace(/[\s.-]/g, '');
  if (options.tail && digits && !errors.account && tailOf(digits) !== options.tail) errors.tail = true;
  return errors;
}

export const hasTransferErrors = (errors: TransferErrors): boolean => Object.keys(errors).length > 0;

/** The `transferAccount` of a create-profile request, or the transfer part of an account write. */
export function transferFields(form: TransferForm): Pick<CreatePaymentAccountRequest, 'bankCode' | 'bankName' | 'branchCode' | 'accountNumber' | 'holderName' | 'iban'> {
  const code = bankCodeOf(form);
  return {
    bankCode: code,
    bankName: nameTyped(form.bank) ? form.bankName.trim() || null : null,
    branchCode: form.branch.trim() || null,
    accountNumber: form.account.trim() || null,
    holderName: form.holder.trim() || null,
    iban: form.iban.trim() || null,
  };
}

/** A refusal's field from `details.field` (the server names the field, never the value). */
export function transferFieldOfRefusal(field: unknown, reason: string | undefined): TransferFieldError {
  if (reason === 'TAIL_MISMATCH') return 'tail';
  if (field === 'iban' || reason === 'IBAN_INVALID' || reason === 'IBAN_MISMATCH') return 'iban';
  if (field === 'branchCode') return 'branch';
  if (field === 'holderName') return 'holder';
  if (field === 'bankName') return 'bankName';
  return 'account';
}

export function bankNameOf(account: Pick<PaymentAccount, 'bankCode' | 'bankName'>, language: Language): string {
  const bank = ISRAELI_BANKS.find((b) => b.code === account.bankCode);
  if (bank) return bank.names[language === 'he' ? 'he' : language === 'en' ? 'en' : 'ar'];
  return account.bankName ?? '';
}

/** "هبوعليم 12": the bank's short name (without the word bank) and its code, as the rows read. */
export function bankLabel(account: Pick<PaymentAccount, 'bankCode' | 'bankName'>, language: Language, withCode = true): string {
  const listed = ISRAELI_BANKS.some((b) => b.code === account.bankCode);
  const name = listed ? bankNameOf(account, language).replace(/^(بنك|Bank|בנק)\s+/i, '') : bankNameOf(account, language);
  return withCode && account.bankCode ? `${name} ${account.bankCode}`.trim() : name;
}

export const isPrinted = (account: PaymentAccount): boolean => account.onDocuments === true;

/** MUT-2809: whether the invoicing setup's switch is on: the saved answer; unanswered, whether an account is printed. */
export const showsBankDetails = (answer: boolean | null, printed: boolean): boolean => answer ?? printed;

/** The live bank accounts: the printed one first (the rest keep their order). */
export function transferAccountsOf(accounts: readonly PaymentAccount[] | undefined): PaymentAccount[] {
  const banks = (accounts ?? []).filter((a) => a.kind === 'BANK' && !a.archived);
  return [...banks.filter(isPrinted), ...banks.filter((a) => !isPrinted(a))];
}

/** Whether the printed account's full details came back (owners, co-owners, bookkeepers); accountants get the summary. */
export const hasFullDetails = (account: PaymentAccount): boolean => typeof account.accountNumber === 'string' && account.accountNumber !== '';

export function formOfAccount(account: PaymentAccount, holderFallback = ''): TransferForm {
  const israeli = ISRAELI_BANKS.some((b) => b.code === account.bankCode);
  return {
    bank: israeli ? (account.bankCode ?? '') : (account.bankName || account.bankCode ? OTHER_BANK : ''),
    bankName: israeli ? '' : (account.bankName ?? ''),
    branch: account.branchCode ?? '',
    account: account.accountNumber ?? '',
    holder: account.holderName ?? holderFallback,
    iban: account.iban ?? '',
  };
}

/** The profile's answer: yes, no, or null (not asked / Later). */
export const answerOf = (profile: Pick<HostedProfile, 'customersPayByTransfer'>): boolean | null => profile.customersPayByTransfer ?? null;

/** MUT-1606: the server names the feature in `/v1/me` `features`. */
export const businessDetailsOn = (me: { user: { features: readonly string[] } } | null | undefined): boolean => me?.user.features.includes('business_details') === true;

/** The add form's start from the retired free text box, when a business typed its account there. */
export function prefillOf(text: string, holder: string): TransferForm {
  const parsed = parseLegacyBankText(text);
  const israeli = ISRAELI_BANKS.some((bank) => bank.code === parsed.bankCode);
  return { ...EMPTY_TRANSFER_FORM, bank: israeli ? parsed.bankCode : '', branch: parsed.branchCode, account: parsed.accountNumber, iban: parsed.iban, holder };
}
