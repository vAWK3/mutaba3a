import { useCallback, useEffect, useLayoutEffect, useState, type KeyboardEvent, type RefObject } from 'react';
import { focusablesWithin } from '../../../lib/dom/focusable';

/**
 * Where each open panel gives focus back to: its trigger, then what the panel that held the trigger would have.
 * A drawer swapped for another (Help for a guide and back, MUT-1243) is triggered from inside a panel that is gone
 * by the time it closes; the chain still reaches the button that opened the first one.
 */
const returnChains = new WeakMap<Element, Element[]>();
/** A long Help ↔ guide back-and-forth keeps only the nearest openers. */
const MAX_CHAIN = 8;

function returnChainOf(trigger: Element | null): Element[] {
  if (!trigger || trigger === document.body) return [];
  const holder = trigger.closest('.drawer[role="dialog"]');
  return [trigger, ...((holder && returnChains.get(holder)) ?? [])].slice(0, MAX_CHAIN);
}

/**
 * Keyboard focus for a modal drawer (MUT-80, D13).
 *
 * - The element focused when the drawer first renders is its trigger.
 * - After mount, focus moves to the dialog unless a field took it (`autoFocus`).
 * - Tab and Shift+Tab wrap at the ends. This is a keydown handler on the panel,
 *   not a document-wide focus guard, so a modal opened on top keeps its focus.
 * - When the drawer really unmounts (not StrictMode's rehearsal), focus goes
 *   back to the trigger, unless something else has taken it meanwhile. A trigger
 *   that has left the page hands over to its own drawer's trigger (`returnChains`).
 */
export function useDrawerFocus(panelRef: RefObject<HTMLElement | null>) {
  const [chain] = useState(() => (typeof document === 'undefined' ? [] : returnChainOf(document.activeElement)));

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (panel) returnChains.set(panel, chain);
  }, [panelRef, chain]);

  useEffect(() => {
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
  }, [panelRef]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    return () => {
      if (!panel?.contains(document.activeElement)) return;
      queueMicrotask(() => {
        if (panel.isConnected) return;
        const active = document.activeElement;
        if (active && active !== document.body) return;
        const target = chain.find((element) => element instanceof HTMLElement && element.isConnected);
        if (target instanceof HTMLElement) target.focus({ preventScroll: true });
      });
    };
  }, [panelRef, chain]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      const panel = panelRef.current;
      if (event.key !== 'Tab' || !panel) return;
      const items = focusablesWithin(panel);
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!first) {
        event.preventDefault();
      } else if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [panelRef],
  );

  return { onKeyDown };
}
