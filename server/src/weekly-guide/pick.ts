import type { UsedFeature } from '../moments/ladder.js';
import type { UserLocale } from '../repositories/ports.js';
import { guideTextOf, type GuideEntry } from './catalog.js';

export interface GuidePickInput {
  order: readonly GuideEntry[];
  /** What the person already uses (`ladderOf().used`). */
  used: ReadonlySet<UsedFeature>;
  /** The features whose guide they were already sent. */
  sent: ReadonlySet<string>;
  /** The features that are on for them: a guide never teaches one they cannot open. */
  available: ReadonlySet<UsedFeature>;
  /** The language their mail is written in. */
  locale: UserLocale;
}

/** The next guide for a person, or null when there is none left. Pure. */
export function pickGuide({ order, used, sent, available, locale }: GuidePickInput): GuideEntry | null {
  return order.find((e) => available.has(e.usedWhen) && !used.has(e.usedWhen) && !sent.has(e.usedWhen) && guideTextOf(e.guideId, locale) !== null) ?? null;
}
