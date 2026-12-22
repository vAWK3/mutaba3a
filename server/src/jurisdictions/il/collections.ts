import type { CollectionsRules } from '../../collections/rules.js';

/**
 * MUT-2322 (epic MUT-2321): Israel's collection defaults. Every value is to be confirmed by a lawyer (MUT-2326); until
 * `reviewed.on` is set, production refuses COLLECTIONS=true. Offsets from research.md §3 (Basel's inbox
 * mut-2321-1222022621-5, recommended): friendly +3, firm +10, final +21 (pay within 7 days), pre-legal +35 (30 days,
 * the specified-sum route's waiting time, research.md §4.3). Quiet hours: no prompt 21:00 to 08:00, from Friday 16:00
 * and all Saturday (research.md §4.4; holidays are a later data addition).
 */
export const IL_COLLECTIONS: CollectionsRules = {
  stages: [
    { key: 'friendly', offsetDays: 3, deadlineDays: null },
    { key: 'firm', offsetDays: 10, deadlineDays: null },
    { key: 'final', offsetDays: 21, deadlineDays: 7 },
    { key: 'prelegal', offsetDays: 35, deadlineDays: 30 },
  ],
  minDaysBetweenSteps: 7,
  homeDailyCap: 3,
  quietHours: {
    nightFromMinutes: 21 * 60,
    nightToMinutes: 8 * 60,
    restDays: [
      { weekday: 'fri', fromMinutes: 16 * 60, toMinutes: 24 * 60 },
      { weekday: 'sat', fromMinutes: 0, toMinutes: 24 * 60 },
    ],
  },
  reviewed: { by: null, on: null },
};
