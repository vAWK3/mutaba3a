/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** MUT-2324: the chase drawer's footer slot. A pane draws its buttons into it, so the drawer's body swaps without a second drawer. */
export const PaneFooterSlot = createContext<HTMLElement | null>(null);

export function PaneFooter({ children }: { children: ReactNode }) {
  const slot = useContext(PaneFooterSlot);
  return slot ? createPortal(children, slot) : null;
}
