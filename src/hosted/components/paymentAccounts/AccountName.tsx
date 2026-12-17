import { accountName } from '../../data/paymentAccountRules';
import { useKindWord, type NamedAccount } from './accountNaming';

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
