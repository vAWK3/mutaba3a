/**
 * MUT-788: Home's Get started card. It is due for a business profile that was created within the window, until both
 * items are done or the person closes it. Pure: the page reads the counts and the clock, this decides.
 */

/** The card stays for two weeks after the business profile is created, then goes for good. */
export const GET_STARTED_WINDOW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface GetStartedFacts {
  /** The profile is a business the person owns (the card is for businesses only). */
  business: boolean;
  /** ISO instant the profile was created. */
  createdAt: string;
  /** Clients and expenses already on the profile (any count above zero ticks the item). */
  clientCount: number;
  expenseCount: number;
}

export interface GetStartedItems {
  client: boolean;
  expense: boolean;
}

export function getStartedItems(facts: Pick<GetStartedFacts, 'clientCount' | 'expenseCount'>): GetStartedItems {
  return { client: facts.clientCount > 0, expense: facts.expenseCount > 0 };
}

/** Due: a business, inside the window, not both items done, and not closed by the person. */
export function getStartedDue(facts: GetStartedFacts, now: Date, dismissed: boolean): boolean {
  if (!facts.business || dismissed) return false;
  const items = getStartedItems(facts);
  if (items.client && items.expense) return false;
  const created = Date.parse(facts.createdAt);
  if (Number.isNaN(created)) return false;
  return now.getTime() - created < GET_STARTED_WINDOW_DAYS * DAY_MS;
}

/** Per-viewer convenience only: the closed card stays closed on this browser. The window is the real limit. */
export const dismissedKey = (profileId: string) => `mtb3a.getStarted.closed.${profileId}`;

export function readDismissed(profileId: string): boolean {
  try {
    return window.localStorage.getItem(dismissedKey(profileId)) === '1';
  } catch {
    return false;
  }
}

export function writeDismissed(profileId: string): void {
  try {
    window.localStorage.setItem(dismissedKey(profileId), '1');
  } catch {
    // Storage can be blocked: the card then returns on the next visit, which is acceptable.
  }
}
