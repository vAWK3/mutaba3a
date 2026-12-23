import { useCallback } from 'react';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { parseLedgerSearch, upOne, type LedgerSearch } from './ledgerRules';

type Raw = Record<string, unknown>;
const CLOSED: Partial<LedgerSearch> = { account: undefined, gl: undefined, newEntry: undefined, ledger: undefined };

/**
 * The ledger's place in the address and in the browser's history (ux-refined.md §2): each drill is one entry, so the browser's
 * Back, the drawer's arrow and Escape go up the same one level. How many are ours is kept on the entry itself, so a reload keeps
 * the count and a link opened cold (none) steps by replacing.
 */
export function useLedgerNav() {
  const navigate = useNavigate();
  const router = useRouter();
  const search = parseLedgerSearch(useSearch({ strict: false }) as Raw);
  // Read when used: a toast's Open outlives the render it was made in.
  const depthNow = useCallback(() => (router.state.location.state as { ledgerDepth?: number }).ledgerDepth ?? 0, [router]);

  const setSearch = useCallback(
    (patch: Partial<LedgerSearch>, how?: 'push') => {
      const ledgerDepth = depthNow() + (how === 'push' ? 1 : 0);
      void navigate({ to: '.', search: ((prev: Raw) => ({ ...prev, ...patch })) as never, replace: how !== 'push', state: ((prev: object) => ({ ...prev, ledgerDepth })) as never });
    },
    [navigate, depthNow],
  );
  const up = () => (depthNow() > 0 ? router.history.back() : setSearch(search.newEntry || search.ledger ? CLOSED : { account: undefined, gl: undefined, ...upOne(search) }));
  const close = () => (depthNow() > 0 ? router.history.go(-depthNow()) : setSearch(CLOSED));
  return { search, setSearch, up, close, depth: depthNow() };
}
