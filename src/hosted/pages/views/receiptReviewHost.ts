import { createContext, useContext } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { usePortalNav } from '../../session/features';

/**
 * MUT-2091: the receipt review opened as a drawer over another page (the Books check). There, what would move on to the
 * next receipt (Approve, Move, Link to, a bill) closes the drawer instead, and the page the drawer is over stays put.
 */
export interface ReceiptReviewHostValue {
  /** The receipt was approved, moved, linked or billed: the review is done with it. */
  onDone: () => void;
}

export const ReceiptReviewHost = createContext<ReceiptReviewHostValue | null>(null);

/** Where the review goes when it is done with a receipt: the next one (the review page) or back to the host (a drawer). */
export function useReviewOnward(): (to: string) => void {
  const host = useContext(ReceiptReviewHost);
  const navigate = useNavigate();
  // MUT-2553: with the sidebar on, moving on replaces the reviewed receipt, so Back still leaves where the person came from.
  const nav = usePortalNav();
  return (to: string) => {
    if (host) host.onDone();
    else void navigate({ to, ...(nav ? { replace: true } : {}) });
  };
}

/** The review sits in a drawer: its page header and back link are the drawer's own. */
export function useReviewEmbedded(): boolean {
  return useContext(ReceiptReviewHost) !== null;
}
