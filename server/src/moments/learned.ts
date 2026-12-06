import type { LedgerStore } from '../repositories/ports.js';
import { usableProfile, type Rhythm } from './learn.js';
import { learningOn, type MomentsServerSettings } from './settings.js';

/** What the arbiter applies for one person (MUT-1230): the budget multiplier and the rhythm. 1 and null while learning is off or nothing usable is stored. */
export interface LearnedForPerson {
  multiplier: number;
  rhythm: Rhythm | null;
}

export const NOT_LEARNED: LearnedForPerson = { multiplier: 1, rhythm: null };

/** Reads the person's stored profile only when MOMENTS_LEARNING (and the engine) is on, so off costs no read. */
export async function learnedOf(store: Pick<LedgerStore, 'momentProfiles'>, settings: Pick<MomentsServerSettings, 'engine' | 'learning'>, userId: string, now: Date): Promise<LearnedForPerson> {
  if (!learningOn(settings)) return NOT_LEARNED;
  const stored = await store.momentProfiles.of(userId);
  const profile = usableProfile(stored.profile, true, now);
  return profile ? { multiplier: profile.multiplier, rhythm: profile.rhythm } : NOT_LEARNED;
}
