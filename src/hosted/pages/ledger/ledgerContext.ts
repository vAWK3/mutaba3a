import { createContext, useContext } from 'react';
import type { Currency, LedgerDoor, LedgerReportQuery } from '../../api/client';
import type { LedgerSearch } from './ledgerRules';

/** A record behind a journal entry, as the ledger names it. */
export interface LedgerSource {
  type: string;
  id: string;
}

/** What the ledger needs from the page around it: a client's book, or the Bookkeeper's own profile. */
export interface LedgerHost {
  door: LedgerDoor;
  /** The period's days, both included, and its words. */
  period: { from: string; to: string; label: string };
  /** A writing grant, or the Bookkeeper. */
  writes: boolean;
  /** Opens the record's own drawer in place of the ledger's; null where the page has none for that kind. */
  openSource: (source: LedgerSource) => (() => void) | null;
  /** The record's drawer is open: the ledger's waits behind it. */
  covered: boolean;
}

export interface LedgerScope extends LedgerHost {
  search: LedgerSearch;
  /** `push`: one more step to come back from; else the address is replaced. */
  setSearch: (patch: Partial<LedgerSearch>, how?: 'push') => void;
  currency: Currency;
  query: LedgerReportQuery;
}

export const LedgerContext = createContext<LedgerScope | null>(null);

export function useLedger(): LedgerScope {
  const scope = useContext(LedgerContext);
  if (!scope) throw new Error('useLedger outside the ledger');
  return scope;
}
