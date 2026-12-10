import type { HostedProfile, IssueDocumentRequest, IssuedDocType, PaymentAccount } from '../api/client';
import { answerOf, hasTransferErrors, transferFields, transferFormErrors, type TransferForm } from './transferRules';

/**
 * MUT-1580 (ADR-488, ux.md F4): the transfer line of one tax invoice or payment request, pure. What the person chose
 * (the printed account, none, another saved account typed for this invoice, or details added), the `transfer` it
 * becomes on the preview and the issue, and the state the issue event names. Digits live only in the form and in the
 * request; never in an event.
 */
export type TransferChoice =
  | { kind: 'printed'; iban?: boolean }
  | { kind: 'none' }
  | { kind: 'other'; accountId: string; form: TransferForm; printNext: boolean }
  | { kind: 'added'; form: TransferForm; saveNext: boolean };

export type TransferRequest = NonNullable<IssueDocumentRequest['transfer']>;

/** Tax invoices and payment requests print a transfer block; every other type has no line (Q6). */
export const TRANSFER_LINE_TYPES: readonly IssuedDocType[] = ['TAX_INVOICE', 'PAYMENT_REQUEST'];

/** A typed form that passes the shared checks (the number ending in the saved account's last 4 when there is one). */
export function formReady(choice: TransferChoice, accounts: readonly PaymentAccount[]): boolean {
  if (choice.kind === 'other') {
    const account = accounts.find((a) => a.id === choice.accountId);
    return !hasTransferErrors(transferFormErrors(choice.form, { ...(account ? { tail: account.tail } : {}) }));
  }
  if (choice.kind === 'added') return !hasTransferErrors(transferFormErrors(choice.form));
  return true;
}

/** The `transfer` of the request: undefined = leave it out (the server's default); null = none; a form not ready is left out. */
export function transferRequestOf(choice: TransferChoice, printed: PaymentAccount | null, accounts: readonly PaymentAccount[]): TransferRequest | null | undefined {
  if (choice.kind === 'none') return null;
  if (choice.kind === 'printed') return printed ? { paymentAccountId: printed.id, ...(choice.iban !== undefined ? { iban: choice.iban } : {}) } : undefined;
  if (!formReady(choice, accounts)) return undefined;
  const fields = transferFields(choice.form);
  const iban = fields.iban ?? undefined;
  if (choice.kind === 'other') {
    return { paymentAccountId: choice.accountId, details: { branchCode: fields.branchCode, accountNumber: fields.accountNumber, holderName: fields.holderName, ...(iban ? { iban } : {}) }, ...(iban ? { iban: true } : {}) };
  }
  return { details: { ...fields, ...(iban ? { iban } : { iban: null }) }, ...(iban ? { iban: true } : {}) };
}

export type TransferState = 'printed' | 'changed_once' | 'changed_printed' | 'added_once' | 'added_saved' | 'removed' | 'absent';

/** The state `issue_document_transfer` carries. */
export function transferStateOf(choice: TransferChoice, lineShown: boolean): TransferState {
  if (!lineShown) return 'absent';
  switch (choice.kind) {
    case 'printed':
      return 'printed';
    case 'none':
      return 'removed';
    case 'other':
      return choice.printNext ? 'changed_printed' : 'changed_once';
    case 'added':
      return choice.saveNext ? 'added_saved' : 'added_once';
  }
}

/** Whether the choice prints the IBAN (the event's boolean). */
export function printsIban(choice: TransferChoice, printed: PaymentAccount | null, language: string): boolean {
  if (choice.kind === 'none') return false;
  if (choice.kind === 'printed') return choice.iban ?? (language === 'en' && !!printed?.iban);
  return choice.form.iban.trim() !== '';
}

/** Whether the line shows at all, from what the drawer knows (the accounts load inside the line). */
export function transferLineAsked(profile: Pick<HostedProfile, 'customersPayByTransfer'>, docType: IssuedDocType): boolean {
  return TRANSFER_LINE_TYPES.includes(docType) && answerOf(profile) !== false;
}

