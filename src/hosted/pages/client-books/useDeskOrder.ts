import { useEffect } from 'react';
import { rememberClientBookOrder } from './clientBookWriteRules';
import { takeLastBook } from './travel';

/** The row's flash lasts as long as the portal's saved-row flash (`saved-flash-fade`, 1.5 s). */
const FLASH_MS = 1500;

/**
 * MUT-1728 (ux.md §11): the desk keeps the order of its visible rows so a book's ‹ › step through them, and on Back
 * flashes the row of the client the person finished on (the existing `row-flash`, reused as is; no new animation).
 */
export function useDeskOrder(profileIds: readonly string[], owner: string): void {
  const key = profileIds.join('|');
  useEffect(() => {
    rememberClientBookOrder(key ? key.split('|') : [], owner);
  }, [key, owner]);

  useEffect(() => {
    const id = takeLastBook();
    if (!id) return undefined;
    const row = document.querySelector<HTMLElement>(`[data-client-row="${CSS.escape(id)}"]`);
    if (!row) return undefined;
    row.classList.add('row-flash');
    const timer = window.setTimeout(() => row.classList.remove('row-flash'), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, []);
}
