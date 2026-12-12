import type { ReviewItem } from '../api/client';

/**
 * MUT-1491 (epic MUT-1402): the To review row model, pure. A row says where it came from, what was read, the one thing it
 * still lacks (the first `missing` code, or that it is being read or could not be) and the one thing to do about it.
 */

export type ReviewChip = 'reading' | 'failed' | 'ALSO_IN' | 'DIRECTION' | 'PROFILE' | 'AMOUNT' | 'DATE' | 'NUMBER' | 'PARTY' | 'PAID_HOW';

/** What the row's one button does: confirm as it is, answer the direction in place, file an unsorted entry here, or open the review. */
export type ReviewAction = 'confirm' | 'direction' | 'file' | 'open' | 'wait';

export function chipOf(item: ReviewItem): ReviewChip | null {
  if (item.readState === 'READING') return 'reading';
  if (item.readState === 'FAILED' && item.missing.length === 0) return 'failed';
  // MUT-1365: the same file is already in another of the person's profiles; the question of which to keep comes before any missing field.
  if (item.alsoIn && !item.missing.includes('DIRECTION')) return 'ALSO_IN';
  return item.missing[0] ?? null;
}

/** Statements and batches are one row that opens its own review; everything else with nothing missing confirms in the list. */
export function actionOf(item: ReviewItem): ReviewAction {
  if (item.readState === 'READING') return 'wait';
  if (item.missing.includes('DIRECTION')) return 'direction';
  if (item.opens.kind === 'INBOX_ENTRY') return 'file';
  // MUT-1365: a copy already in another profile opens (its drawer says where, and keeps or removes it); bulk confirm skips it.
  if (item.alsoIn) return 'open';
  // MUT-1799: a supplier's credit note is never a purchase: it opens its own review, and bulk confirm skips it.
  if (item.kind === 'CREDIT_NOTE' || item.documentKind === 'CREDIT_NOTE') return 'open';
  if (item.missing.length === 0 && (item.opens.kind === 'RECEIPT' || item.opens.kind === 'INVOICE_COPY')) return 'confirm';
  return 'open';
}

/** MUT-1365: the row's one chip as words: «Also in {profile}» names the profile, the others are the deck's chip labels. */
export function chipLabel(t: (key: string, vars?: Record<string, string | number>) => string, item: ReviewItem, chip: ReviewChip): string {
  return chip === 'ALSO_IN' ? t('hosted.review.alsoIn.chip', { p: item.alsoIn?.profileName ?? '' }) : t(`hosted.review.chip.${chip}`);
}

/** Bulk confirm takes the rows that confirm as they are. */
export const isConfirmable = (item: ReviewItem): boolean => actionOf(item) === 'confirm';

/** Where the row's own review lives (the existing pages; an unsorted entry has none: it files in the list). */
export function reviewPathOf(profileId: string, item: ReviewItem): { to: string; search?: Record<string, string> } | null {
  const base = `/p/${profileId}`;
  switch (item.opens.kind) {
    case 'RECEIPT':
      return { to: `${base}/expenses/receipts/${item.opens.id}` };
    case 'INVOICE_COPY':
      return { to: `${base}/owed/invoices`, search: { invoice: item.opens.id } };
    case 'STATEMENT':
      return { to: `${base}/expenses/statements/${item.opens.id}` };
    case 'INBOX_ENTRY':
      return null;
  }
}

export interface ReviewGroups {
  /** "Income or expense?" first: the rows that cannot be filed until that is answered. */
  question: ReviewItem[];
  rest: ReviewItem[];
}

/** The list's order: the direction question first, then the rest; each keeps the server's newest-first order. */
export function groupReview(items: readonly ReviewItem[]): ReviewGroups {
  return { question: items.filter((i) => actionOf(i) === 'direction'), rest: items.filter((i) => actionOf(i) !== 'direction') };
}

export const REVIEW_VIEWS = ['all', 'income', 'expenses'] as const;
export type ReviewView = (typeof REVIEW_VIEWS)[number];

/** The server's `direction` filter for a view; `all` sends none. */
export const directionOfView = (view: ReviewView): 'IN' | 'OUT' | undefined => (view === 'income' ? 'IN' : view === 'expenses' ? 'OUT' : undefined);

/** The list in the order the page shows it (the direction question first), which is the drawer's walk. */
export const orderReview = (items: readonly ReviewItem[]): ReviewItem[] => {
  const { question, rest } = groupReview(items);
  return [...question, ...rest];
};

/** The item `step` places from `id` in the walk, or null at either end (or when `id` is not in the list). */
export function walkTo(items: readonly ReviewItem[], id: string, step: 1 | -1): ReviewItem | null {
  const ordered = orderReview(items);
  const at = ordered.findIndex((i) => i.id === id);
  return at < 0 ? null : (ordered[at + step] ?? null);
}

/** "i of n": the item's 1-based place in the walk, and the walk's length; null when it is not in the list. */
export function placeInWalk(items: readonly ReviewItem[], id: string): { index: number; total: number } | null {
  const ordered = orderReview(items);
  const at = ordered.findIndex((i) => i.id === id);
  return at < 0 ? null : { index: at + 1, total: ordered.length };
}

/** After Confirm the drawer moves to the next item, or the previous one when the confirmed item was last; null when none is left. */
export function afterConfirm(items: readonly ReviewItem[], id: string): ReviewItem | null {
  return walkTo(items, id, 1) ?? walkTo(items, id, -1);
}
