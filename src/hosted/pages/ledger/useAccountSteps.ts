import { useEffect } from 'react';
import { useTrialBalance } from '../../data/ledgerQueries';
import { useLedger } from './ledgerContext';
import { neighbourOf } from './ledgerRules';

/** ↑ ↓ while a card is open and nothing is being typed: the account before or after it in the trial balance. */
export function useAccountSteps(active: boolean) {
  const { door, query, search, setSearch } = useLedger();
  const rows = useTrialBalance(door, query).data?.rows;
  useEffect(() => {
    if (!active || !rows || !search.account) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || (event.target as HTMLElement).closest?.('input, textarea, select, [role="listbox"]')) return;
      const next = neighbourOf(rows, search.account!, event.key === 'ArrowDown' ? 1 : -1);
      event.preventDefault();
      if (next) setSearch({ account: next });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, rows, search.account, setSearch]);
}
