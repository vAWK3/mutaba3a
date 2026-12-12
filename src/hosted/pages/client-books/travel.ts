/**
 * MUT-1728 (D2 `client-book-travel`, ANIMATION-SPEC §15): which way the book that mounts next should arrive. The band's
 * arrows set the screen side of the pressed arrow (-1 left, +1 right); anything else (a desk row, a link) is `open`.
 * Read once by the book as it mounts; reduced motion is handled in CSS (a cross-fade, no travel).
 */
export type BookTravel = 'open' | -1 | 1;

let next: BookTravel = 'open';
let lastBook: string | null = null;

export function setBookTravel(value: BookTravel): void {
  next = value;
}

/** What the book mounting now should do, then back to `open` so a later link doesn't inherit a step. */
export function takeBookTravel(): BookTravel {
  const value = next;
  next = 'open';
  return value;
}

/** The book the person finished on, so Back flashes that client's desk row (ux.md §11), not the one they opened. */
export function setLastBook(profileId: string | null): void {
  lastBook = profileId;
}

export function takeLastBook(): string | null {
  const value = lastBook;
  lastBook = null;
  return value;
}
