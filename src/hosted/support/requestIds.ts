/**
 * MUT-1384 (AC5): the last request ids the server put on its errors (`ApiError.requestId`), newest last, so a question
 * can name the calls that failed. Fed by the API client; in memory only, never stored or sent anywhere but a question's
 * context pack.
 */
export const REQUEST_ID_RING_SIZE = 5;

let ring: string[] = [];

export function recordRequestId(id: string | null | undefined): void {
  if (!id || ring[ring.length - 1] === id) return;
  ring = [...ring.filter((kept) => kept !== id), id].slice(-REQUEST_ID_RING_SIZE);
}

export function recentRequestIds(): string[] {
  return [...ring];
}

export function resetRequestIdsForTests(): void {
  ring = [];
}
