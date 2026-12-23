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

/**
 * MUT-2236 (ADR-708): an expense an agent added (Claude, through MCP), waiting for its person. It has its own group with
 * its own Confirm, Confirm all and Delete; it stays out of the generic bulk confirm and the review drawer's walk.
 */
export const isAgentExpense = (item: Pick<ReviewItem, 'opens'>): boolean => item.opens.kind === 'EXPENSE';

/** MUT-2236: the agent's name in «Expenses from {app}». Only Claude writes through MCP today (ADR-197); it stays Latin inside <bdi>. */
export const AGENT_APP = 'Claude';

/** MUT-2236: how many of the counts are an agent's expenses waiting (absent on an older server: none). */
export const agentCount = (counts: { fromAgent?: number }): number => counts.fromAgent ?? 0;

/** MUT-1391: what Claude sent at once (a statement's lines): one row, opening its lines; confirmed there as a group. */
export const isClaudeBatch = (item: Pick<ReviewItem, 'kind'>): boolean => item.kind === 'BATCH';

/** Statements and batches are one row that opens its own review; everything else with nothing missing confirms in the list. */
export function actionOf(item: ReviewItem): ReviewAction {
  if (item.readState === 'READING') return 'wait';
  // MUT-2236: its group's own buttons confirm it; the row's generic action is to open its expense.
  if (isAgentExpense(item)) return 'open';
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
    case 'EXPENSE':
      return { to: `${base}/expenses`, search: { expense: item.opens.id } };
  }
}

export interface ReviewGroups {
  /** "Income or expense?" first: the rows that cannot be filed until that is answered. */
  question: ReviewItem[];
  /** MUT-2236: «Expenses from Claude», an agent's expenses waiting for the person. */
  agent: ReviewItem[];
  rest: ReviewItem[];
}

/** The list's order: the direction question first, then an agent's expenses, then the rest; each keeps the server's newest-first order. */
export function groupReview(items: readonly ReviewItem[]): ReviewGroups {
  const own = items.filter((i) => !isAgentExpense(i));
  return { question: own.filter((i) => actionOf(i) === 'direction'), agent: items.filter(isAgentExpense), rest: own.filter((i) => actionOf(i) !== 'direction') };
}

/** The review page's views. `unknown` and `statements` are Home's groups (MUT-2135) as link targets with their tab lit. */
export const REVIEW_VIEWS = ['all', 'income', 'expenses', 'unknown', 'statements'] as const;
export type ReviewView = (typeof REVIEW_VIEWS)[number];

/** The server's `direction` filter for a view; `all` and `statements` send none (a statement holds both directions). */
export const directionOfView = (view: ReviewView): 'IN' | 'OUT' | 'UNKNOWN' | undefined => (view === 'income' ? 'IN' : view === 'expenses' ? 'OUT' : view === 'unknown' ? 'UNKNOWN' : undefined);

/** The server's `kind` filter for a view: only Statements to review narrows by kind. */
export const kindOfView = (view: ReviewView): 'STATEMENT' | undefined => (view === 'statements' ? 'STATEMENT' : undefined);

/** MUT-2135: Home's four groups, by what the row is (`ux.md` 4.4), in the order they are drawn. A group's key is its view's name. */
export const REVIEW_GROUPS = ['expenses', 'income', 'unknown', 'statements'] as const;
export type ReviewGroupKey = (typeof REVIEW_GROUPS)[number];

/**
 * The count of each group from `/v1/review/counts`. Statements count in `total` only (they hold both directions), so they
 * are what is left after the three direction groups (`review/sources/bank-statements.ts`). Never below 0.
 */
export function groupCounts(counts: { total: number; unknownDirection: number; byDirection: { IN: number; OUT: number }; fromAgent?: number; fromClaude?: { reviews: number } }): Record<ReviewGroupKey, number> {
  const { IN, OUT } = counts.byDirection;
  // MUT-2236: an agent's expenses are money out with a group of their own on Home; MUT-1391: so are the sets Claude sent, in `total` only.
  return { expenses: Math.max(0, OUT - agentCount(counts)), income: IN, unknown: counts.unknownDirection, statements: Math.max(0, counts.total - IN - OUT - counts.unknownDirection - (counts.fromClaude?.reviews ?? 0)) };
}

/** The list in the order the page shows it (the direction question first), which is the drawer's walk. An agent's expenses open their own drawer, outside it. */
export const orderReview = (items: readonly ReviewItem[]): ReviewItem[] => {
  const { question, rest } = groupReview(items);
  // MUT-1391: what Claude sent opens its own lines, never the drawer.
  return [...question, ...rest].filter((i) => !isClaudeBatch(i));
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
