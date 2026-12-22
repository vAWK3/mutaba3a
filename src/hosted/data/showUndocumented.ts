import { useState } from 'react';
import { trackPortal } from '../analytics/portalAnalytics';
import { useMeOrNull } from '../session/me';

/**
 * MUT-2387 (epic MUT-2025, ADR-730): "Show without document" on Income and Expenses. Off by default, one boolean per page,
 * person and profile, kept in this browser (the statement-format precedent); never in the URL, never sent to the server.
 * A storage that throws reads off and keeps the choice for the page only.
 */
export type UndocumentedPage = 'income' | 'expenses';

export function showUndocumentedKey(userId: string, profileId: string, page: UndocumentedPage): string {
  return `mutaba3a-show-undocumented:${userId}:${profileId}:${page}`;
}

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/** `offered` false (signed out, a submitter, a list without the switch) always reads off and writes nothing. */
export function useShowUndocumented(page: UndocumentedPage, profileId: string, offered: boolean) {
  const userId = useMeOrNull()?.user.id;
  const key = showUndocumentedKey(userId ?? '', profileId, page);
  const [picked, setPicked] = useState<{ key: string; on: boolean } | null>(null);
  const shown = offered && userId !== undefined;
  const on = shown && (picked?.key === key ? picked.on : read(key));
  const set = (next: boolean) => {
    if (!shown) return;
    try {
      if (next) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch {
      // Private windows can refuse storage; the page keeps the choice until it closes
    }
    setPicked({ key, on: next });
    void trackPortal('undocumented_shown_changed', { page, on: next });
  };
  return { offered: shown, on, set };
}
