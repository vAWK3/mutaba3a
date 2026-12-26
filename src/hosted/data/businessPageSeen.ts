/**
 * MUT-2617 (moments pass): the Business page's panels rise into place the first time a person opens it, and never again.
 * A per-viewer convenience in localStorage; with storage blocked nothing plays.
 */
const KEY = 'mtb3a.business.seen';

function read(): string[] {
  const parsed = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
  return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
}

export function hasSeenBusinessPage(userId: string): boolean {
  try {
    return read().includes(userId);
  } catch {
    return true;
  }
}

export function markBusinessPageSeen(userId: string): void {
  try {
    const seen = read();
    if (!seen.includes(userId)) localStorage.setItem(KEY, JSON.stringify([...seen, userId]));
  } catch {
    // Storage blocked or full: `hasSeenBusinessPage` answers true there, so nothing plays twice.
  }
}
