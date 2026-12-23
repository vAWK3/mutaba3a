import type { ReviewDecisionRecord, ReviewItemState, ReviewStatus, ReviewVersionRecord } from './records.js';

/**
 * MUT-2257 (ADR-661 §3, §4): an item's status is derived, never set by hand: the latest live (not withdrawn) decision on
 * the latest sent version decides it. A decision on an older version says nothing about a newer one, so a new version
 * reopens the item. A meeting answer (`source: meeting`) is the operator's record until the reviewer confirms or
 * corrects it: `to_confirm`, never `answered`.
 */
export function latestSentVersion(versions: readonly ReviewVersionRecord[]): ReviewVersionRecord | null {
  let latest: ReviewVersionRecord | null = null;
  for (const v of versions) if (v.sentAt !== null && (latest === null || v.n > latest.n)) latest = v;
  return latest;
}

/** The decisions that still count: withdrawn ones are kept on record but ignored. Oldest first. */
export function liveDecisionsOn(decisions: readonly ReviewDecisionRecord[], versionId: string): ReviewDecisionRecord[] {
  return decisions.filter((d) => d.versionId === versionId && d.withdrawnAt === null).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

export function statusOf(state: Pick<ReviewItemState, 'item' | 'versions' | 'decisions'>): ReviewStatus {
  if (state.item.closedAt !== null) return 'closed';
  const version = latestSentVersion(state.versions);
  if (!version) return 'open';
  const last = liveDecisionsOn(state.decisions, version.id).at(-1);
  if (!last) return 'open';
  if (last.source === 'meeting') return 'to_confirm';
  switch (last.outcome) {
    case 'answered':
    case 'confirmed':
    case 'corrected':
      return 'answered';
    case 'approved':
      return 'approved';
    case 'changes_asked':
      return 'changes_asked';
  }
}

/** Statuses the reviewer still has to act on (the reviewer's Open tab, the mail's count). */
export const OPEN_FOR_REVIEWER: readonly ReviewStatus[] = ['open', 'to_confirm'];
