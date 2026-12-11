import type { ReviewItem } from '../../api/client';

export const REVIEW_ID = [
  '',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
] as const;

/** A To review row as the server sends it: a clean scanned receipt unless a test changes it. */
export function reviewItem(over: Partial<ReviewItem> = {}): ReviewItem {
  return {
    id: `receipt:${REVIEW_ID[1]}`,
    source: 'SCAN',
    kind: 'RECEIPT',
    direction: 'OUT',
    profileId: '00000000-0000-4000-8000-0000000000aa',
    read: { party: 'Shufersal', amountMinor: '4500', currency: 'ILS', date: '2026-11-05' },
    readState: 'READ',
    missing: [],
    alsoIn: null,
    rows: null,
    expiresOn: null,
    arrivedAt: '2026-11-06T09:00:00.000Z',
    opens: { kind: 'RECEIPT', id: REVIEW_ID[1] },
    documentKind: null,
    version: 1,
    ...over,
  };
}
