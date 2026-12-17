import { useLanguage } from '../../../lib/i18n/core';
import type { PaymentAccountKind } from '../../api/client';
import { accountName } from '../../data/paymentAccountRules';

/** What every surface needs of an account to name it: its kind, its own name (if any) and the last four digits. */
export interface NamedAccount {
  kind: PaymentAccountKind;
  label: string | null;
  tail: string;
}

/** The word for an account with no name of its own (glossary: card / account). */
export function useKindWord(): (kind: PaymentAccountKind) => string {
  const { t } = useLanguage();
  return (kind) => t(kind === 'CARD' ? 'hosted.paymentAccounts.card' : 'hosted.paymentAccounts.account');
}

/** "Isracard •••• 4821" as plain text, for an aria-label: the same words the visible name prints. */
export function accountText(account: NamedAccount, kindWord: string): string {
  return `${accountName(account, kindWord)} •••• ${account.tail}`;
}
