/**
 * MUT-1226 (AC1, plan §1.6): at most one interrupting moment per tab session. The tab remembers it in sessionStorage
 * (a reload keeps it, a new tab starts clean); storage that cannot be read or written means "not used", so a locked-down
 * browser still shows its asks, only without the tab memory.
 */
export const TAB_MOMENT_KEY = 'mut-moment-tab';

export function tabMomentUsed(): boolean {
  try {
    return sessionStorage.getItem(TAB_MOMENT_KEY) !== null;
  } catch {
    return false;
  }
}

export function markTabMomentUsed(id: string): void {
  try {
    sessionStorage.setItem(TAB_MOMENT_KEY, JSON.stringify({ id, at: new Date().toISOString() }));
  } catch {
    // The memory is a convenience; the arbiter's own budget still holds.
  }
}

/** Sign-out starts the next person's tab clean. */
export function clearTabMoment(): void {
  try {
    sessionStorage.removeItem(TAB_MOMENT_KEY);
  } catch {
    // nothing to clear
  }
}
