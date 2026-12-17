import { useSyncExternalStore } from 'react';

const QUERY = '(min-width: 760px)';
const subscribe = (notify: () => void) => {
  const list = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(QUERY) : null;
  list?.addEventListener('change', notify);
  return () => list?.removeEventListener('change', notify);
};
const snapshot = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(QUERY).matches : true);

/** MUT-2142: whether the document page's rail sits beside the PDF (760 px and up), where Linked documents joins it; narrower, it follows the PDF. */
export const useWideRail = (): boolean => useSyncExternalStore(subscribe, snapshot, () => true);
