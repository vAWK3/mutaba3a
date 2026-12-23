import type { LedgerDoor } from '../../api/client';
import { useLedgerBooks } from '../../data/ledgerQueries';

/** Whether a new journal entry can be written now: the books are open and this person writes. */
export function useCanWriteEntries(door: LedgerDoor, writes: boolean, enabled: boolean): boolean {
  return useLedgerBooks(door, enabled).data?.books?.status === 'ACTIVE' && writes;
}
