import { FEATURE_REGISTRY, featureOfOffKey, openToEveryone, SELF_GRANTED_BY, type Feature, type FeatureEntry, type FeatureSwitches } from '../features.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-2621: what is kept off, and when Basel is due a reminder to turn it on: seven days after it went off, and every
 * seven days after that until he decides. It arrives in Monday's support-numbers mail (support/weekly.ts; Basel, 2026-12-26).
 */
export const KEPT_OFF_REMINDER_DAYS = 7;

const DAY_MS = 86_400_000;

export interface KeptOffHold {
  feature: Feature;
  /** The person it is off for, or null: off for everyone (the registry's record). */
  userId: string | null;
  by: string;
  why: string | null;
  since: Date;
  decidedAt: Date | null;
}

export interface DueReminder extends KeptOffHold {
  /** 1 on the 7th day, 2 on the 14th, ... */
  number: number;
}

/** The records due a reminder at `now`, oldest first. A decided one never is. */
export function dueReminders(holds: readonly KeptOffHold[], now: Date): DueReminder[] {
  return holds
    .filter((h) => h.decidedAt === null)
    .map((h) => ({ ...h, number: Math.floor((now.getTime() - h.since.getTime()) / (KEPT_OFF_REMINDER_DAYS * DAY_MS)) }))
    .filter((h) => h.number >= 1)
    .sort((a, b) => a.since.getTime() - b.since.getTime());
}

/** The features the registry keeps off for everyone. */
export function registryHolds(registry: Readonly<Partial<Record<Feature, FeatureEntry>>> = FEATURE_REGISTRY): KeptOffHold[] {
  return (Object.entries(registry) as Array<[Feature, FeatureEntry]>).flatMap(([feature, entry]) =>
    entry.kind === 'launch' && entry.keptOff
      ? [{ feature, userId: null, by: entry.keptOff.by, why: entry.keptOff.why, since: new Date(entry.keptOff.since), decidedAt: entry.keptOff.decided ? new Date(entry.keptOff.decided) : null }]
      : [],
  );
}

/**
 * What Monday's mail reminds of: features kept off for everyone and due. One a server switch has since opened to everyone is
 * turned on, so it is left out. Turning a feature off for one person is not kept off (AC5/AC6 are about everyone).
 */
export function offForEveryoneDue(switches: FeatureSwitches, now: Date, registry: Readonly<Partial<Record<Feature, FeatureEntry>>> = FEATURE_REGISTRY): DueReminder[] {
  return dueReminders(registryHolds(registry), now).filter((h) => !openToEveryone(h.feature, switches, registry[h.feature]!));
}

/** Everything due now: the registry's and each person an operator turned something off for (their own switch isn't ours to remind of). */
export async function keptOffDue(store: Pick<LedgerStore, 'features'>, now: Date): Promise<DueReminder[]> {
  const people = (await store.features.offs()).flatMap((off) => {
    const feature = featureOfOffKey(off.feature);
    return feature === null || off.by === SELF_GRANTED_BY ? [] : [{ feature, userId: off.userId, by: off.by, why: off.reason, since: off.since, decidedAt: null }];
  });
  return dueReminders([...registryHolds(), ...people], now);
}
