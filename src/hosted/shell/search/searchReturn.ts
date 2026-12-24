/**
 * MUT-2546: the way back from a search. Where it was opened and what had the focus there, so closing it, closing the
 * record it opened, and Back or Escape on a page it opened all land where the person was. In memory only.
 */
interface Origin {
  /** The address the search was opened over. */
  href: string;
  element: HTMLElement | null;
  /** The page a result went to; Escape there goes back. */
  page: string | null;
}

let origin: Origin | null = null;

export const SEARCH_BUTTON_ID = 'hp-search-button';

export function noteOrigin(href: string): void {
  const active = document.activeElement;
  origin = { href, element: active instanceof HTMLElement && active !== document.body ? active : null, page: null };
}
export const searchOrigin = (): Readonly<Origin> | null => origin;
export const notePage = (pathname: string): void => void (origin && (origin.page = pathname));
export const forgetOrigin = (): void => void (origin = null);

/** Focus where the person was, or the search button once that is gone. */
export function focusOrigin(): void {
  const target = origin?.element?.isConnected ? origin.element : document.getElementById(SEARCH_BUTTON_ID);
  target?.focus();
}
