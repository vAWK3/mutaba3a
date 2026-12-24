import type { MouseEvent } from 'react';
import { useRouter } from '@tanstack/react-router';
import { usePortalNav } from '../../session/features';

/**
 * MUT-2553: Back on a record's page goes where the person came from. A click handler for the page's Back link, which
 * keeps its own address for a new tab; null with the sidebar off, or where this tab opened on the page (a mail link).
 */
export function useHistoryBack(): ((event: MouseEvent) => void) | null {
  const router = useRouter();
  if (!usePortalNav() || !router.history.canGoBack()) return null;
  return (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    router.history.back();
  };
}
