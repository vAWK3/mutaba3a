import type { JournalTx } from '../engine.js';
import type { GlEntry, Posting } from '../journal.js';

/** MUT-1283 (ADR-564 d9): the opening entry's own key: a profile has one. */
export const OPENING_KEY = 'opening';

/** The journal inside one transaction, plus what only the replay reads and writes. Both stores implement it. */
export interface ReplayTx extends JournalTx {
  posting: Posting;
  /** What every earlier record added, also one that posts for itself since: the opening entry holds them all. */
  everyOpeningRecord(organizationId: string): Promise<GlEntry[]>;
  hasOpeningEntry(organizationId: string): Promise<boolean>;
  /** REPLAYING → ACTIVE. False: they were active already. */
  activate(organizationId: string, at: Date): Promise<boolean>;
}

/** What opening the books would bring in, before anyone opens them. */
export interface ReplayPreview {
  records: number;
  since: string | null;
  openingDate: string;
}

/** Counts only: kept on the job's row and shown to whoever waits. */
export interface ReplayProgress {
  /** Records looked at, and how many there are. */
  done: number;
  total: number;
  entries: number;
  /** Records no exchange rate was found for: left out, and books check lists them. */
  withoutRate: number;
  /** Records no posting rule could take. */
  refused: number;
}
