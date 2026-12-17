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

/**
 * MUT-2090: one account's name as the product writes it everywhere, "Visa •••• 4821": the name, then the last four digits.
 * The name shortens with an ellipsis when the line is short; the digits never do (`.hp-account-tail` does not shrink).
 * A Latin name sits in its own `<bdi>` inside a block that follows the page's direction, so it never flips the order of
 * the line in right-to-left text; the digits are an LTR run.
 */
export function AccountName({ account }: { account: NamedAccount }) {
  const kindWord = useKindWord()(account.kind);
  return (
    <span className="hp-account-name">
      <bdi className="hp-account-label">{accountName(account, kindWord)}</bdi> <bdi dir="ltr" className="hp-account-tail">•••• {account.tail}</bdi>
    </span>
  );
}
