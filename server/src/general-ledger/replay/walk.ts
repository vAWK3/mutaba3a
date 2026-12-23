import { PostingRefused, syncSources, type JournalTx } from '../engine.js';
import type { DatedRef, Posting } from '../journal.js';

export interface WalkResult {
  entries: number;
  withoutRate: DatedRef[];
  refused: DatedRef[];
}

/** MUT-1283: brings each record into the books, one at a time and in order: the same path as a live write. A record its rule can't post is named and passed over. */
export async function walk(tx: JournalTx, posting: Posting, organizationId: string, refs: readonly DatedRef[], options: { at: Date; opening: boolean }): Promise<WalkResult> {
  const out: WalkResult = { entries: 0, withoutRate: [], refused: [] };
  for (const ref of refs) {
    try {
      const { posted, withoutRate } = await syncSources(tx, posting, organizationId, [ref], { at: options.at, replay: true, opening: options.opening });
      out.entries += posted.length;
      if (withoutRate.some((r) => r.type === ref.type && r.id === ref.id)) out.withoutRate.push(ref);
    } catch (error) {
      // Refused before anything of it was written.
      if (!(error instanceof PostingRefused)) throw error;
      out.refused.push(ref);
    }
  }
  return out;
}
