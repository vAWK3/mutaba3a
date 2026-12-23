import { useMemo, useState } from 'react';
import { EntityTypeahead, type TypeaheadOption } from '../../../components/ui/EntityTypeahead';
import { useLanguage } from '../../../lib/i18n/core';
import { foldText } from '../../../lib/text/searchFold';
import type { LedgerAccount } from '../../api/client';
import { accountName, lineRefusal } from './ledgerRules';

export interface AccountPickerProps {
  accounts: readonly LedgerAccount[];
  value: string | null;
  onPick: (accountId: string) => void;
  ariaLabel: string;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  placeholder?: string;
  /** For a hand-written line: the accounts kept by their records come last, marked. */
  manual?: boolean;
  /** Empties itself after a pick: a jump, not a field. */
  jump?: boolean;
}

const SHOWN = 50;

/** An account by its code or its name, in any of the portal's languages. Groups and archived accounts take nothing, so they are not offered. */
export function AccountPicker({ accounts, value, onPick, ariaLabel, id, invalid, describedBy, disabled, placeholder, manual = false, jump = false }: AccountPickerProps) {
  const { t, language } = useLanguage();
  const [typed, setTyped] = useState<string | null>(null);
  const labelOf = (a: LedgerAccount) => `${a.code} · ${accountName(a, language)}`;
  const chosen = accounts.find((a) => a.id === value);
  const text = typed ?? (chosen ? labelOf(chosen) : '');

  const options = useMemo(() => {
    const query = foldText(typed ?? '');
    const open = accounts.filter((a) => lineRefusal(accounts, a.id) !== 'closed');
    const found = open.filter((a) => !query || [a.code, a.nameAr, a.nameEn, a.nameHe, labelOf(a)].some((name) => foldText(name).includes(query)));
    const byCode = (a: LedgerAccount, b: LedgerAccount) => a.code.localeCompare(b.code);
    const ordered = manual ? [...found.filter((a) => a.allowManual).sort(byCode), ...found.filter((a) => !a.allowManual).sort(byCode)] : found.sort(byCode);
    return ordered.slice(0, SHOWN).map((a): TypeaheadOption<LedgerAccount> => ({ id: a.id, label: labelOf(a), isNew: false, item: a, ...(manual && !a.allowManual ? { secondary: t('hosted.ledgerBooks.controlShort') } : {}) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labelOf follows the language
  }, [accounts, typed, manual, language, t]);

  return (
    <EntityTypeahead
      id={id}
      options={options}
      inputValue={text}
      onInputChange={setTyped}
      onSelect={(option) => {
        setTyped(jump ? '' : null);
        onPick(option.id);
      }}
      // Text that named no account goes back to the account that stands.
      onBlur={() => setTyped(jump ? '' : null)}
      ariaLabel={ariaLabel}
      invalid={invalid}
      describedBy={describedBy}
      disabled={disabled}
      placeholder={placeholder}
    />
  );
}
