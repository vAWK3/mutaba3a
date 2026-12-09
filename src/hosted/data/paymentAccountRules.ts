import type { PaymentAccount, PaymentAccountKind } from '../api/client';

/**
 * MUT-1473 (ADR-482, accounts B): the payment-account line's rules, pure. A card or a bank account is known by its last 4
 * digits only; the line names one after Card or Bank transfer. Which one shows: the vendor's last (rule 3, "As last
 * time"), else the kind's default, else the only one, else none (the line offers + Add).
 */

/** The account kind a paid answer takes: Card a card, Bank transfer a bank account; Cash and Cheque none (MUT-1443). */
export function accountKindOf(answer: string | null | undefined): PaymentAccountKind | null {
  return answer === 'CARD' ? 'CARD' : answer === 'BANK' ? 'BANK' : null;
}

/** Card income settles into a bank account (rule 4): card or bank received, the account is a bank's. */
export function incomeAccountKind(method: string | null | undefined): PaymentAccountKind | null {
  return method === 'CARD' || method === 'BANK' ? 'BANK' : null;
}

/** MUT-1414: the Record payment and Received forms show the account line for these methods (Card and Bank transfer); Cash and Cheque show none. */
export const methodTakesAccount = (method: string | null | undefined): boolean => incomeAccountKind(method) !== null;

export type Preselected = 'vendor' | 'default' | 'only' | 'none';

export function livePaymentAccounts(accounts: readonly PaymentAccount[] | undefined, kind: PaymentAccountKind): PaymentAccount[] {
  return (accounts ?? []).filter((a) => a.kind === kind && !a.archived);
}

/** The account the line shows before anyone chooses, and why. */
export function preselectAccount(accounts: readonly PaymentAccount[], lastAccountId: string | null | undefined): { account: PaymentAccount | null; source: Preselected } {
  const last = lastAccountId ? accounts.find((a) => a.id === lastAccountId) : undefined;
  if (last) return { account: last, source: 'vendor' };
  const preferred = accounts.find((a) => a.isDefault);
  if (preferred) return { account: preferred, source: 'default' };
  if (accounts.length === 1) return { account: accounts[0]!, source: 'only' };
  return { account: null, source: 'none' };
}

/** "Isracard •••• 4417", "Card •••• 4417": the name when it has one, else the kind's word. The digits are the caller's mono run. */
export function accountName(account: Pick<PaymentAccount, 'label'>, kindWord: string): string {
  return account.label?.trim() || kindWord;
}

export const TAIL_LENGTH = 4;
export const LABEL_MAX = 40;
/** Five or more digits in a row (spaces, dashes and dots ignored) look like an account number: refused, as the server does. */
export function looksLikeAccountNumber(label: string): boolean {
  return /\d{5,}/.test(label.replace(/[\s.\-‐-―]/g, ''));
}

export type AccountFieldError = 'tail' | 'label' | 'labelNumber' | 'bankCode';
export function accountFormError(values: { tail: string; label: string; bankCode: string; kind: PaymentAccountKind }): AccountFieldError | null {
  if (!/^\d{4}$/.test(values.tail)) return 'tail';
  if (looksLikeAccountNumber(values.label)) return 'labelNumber';
  if (values.label.length > LABEL_MAX) return 'label';
  if (values.kind === 'BANK' && values.bankCode && !/^\d{1,3}$/.test(values.bankCode)) return 'bankCode';
  return null;
}

/** The server's refusals of an account write, by `details.reason`, as the field that carries them. */
export function accountRefusalField(reason: string | undefined): AccountFieldError | 'duplicate' | 'generic' {
  switch (reason) {
    case 'LOOKS_LIKE_ACCOUNT_NUMBER':
      return 'labelNumber';
    case 'TAIL_INVALID':
      return 'tail';
    case 'LABEL_TOO_LONG':
      return 'label';
    case 'BANK_CODE_INVALID':
    case 'BANK_CODE_ONLY_FOR_BANK':
      return 'bankCode';
    case 'DUPLICATE_ACCOUNT':
      return 'duplicate';
    default:
      return 'generic';
  }
}

/** Owners and bookkeepers add, change and archive accounts; a firm submitter or an accountant picks only (rule 1). */
export function mayManageAccounts(profile: { role: string | null; owned?: boolean | null }): boolean {
  return profile.role === 'OWNER' || profile.role === 'BOOKKEEPER' || (profile.role === null && profile.owned === true);
}

/** An edit's `paymentAccountId`: left out unless the answer takes an account and the choice changed; null clears it. */
export function updatePaymentAccountId(existing: { paymentAccountId?: string | null }, paidWith: string, chosen: string): { paymentAccountId?: string | null } {
  if (accountKindOf(paidWith) === null) return {};
  return chosen === (existing.paymentAccountId ?? '') ? {} : { paymentAccountId: chosen || null };
}
