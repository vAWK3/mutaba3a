/**
 * MUT-1112 (epic MUT-1110, ADR-386): whether to ask a person a consent again. Pure, with no imports, so the portal can
 * re-export this very file (MUT-1115) and the phone's Dart twin (MUT-1113) is held to the same case table,
 * `__tests__/fixtures/reask-cases.json`, copied byte for byte beside the Flutter catalog.
 *
 * - No answer: ask.
 * - A yes, under any version: never ask again (`reask.accepted: never`).
 * - A no under the current version: final.
 * - A no from Settings or You (`source: settings`): final under any version; it was a deliberate "off".
 * - A no from the prompt, or a legacy device answer, under an older version listed in `history`: asked once more
 *   when the entry says `declinedOlderVersion: once`. The answer to that ask is stored under the current version.
 * - MUT-778 (Basel, 2026-12-12): a no from the prompt under the current version is asked again once it is
 *   `declinedPromptAfterDays` old (90 for usage counts), when the entry says so; each new no starts the wait again.
 * - Anything else (a version the entry doesn't know): don't ask.
 */
export type ConsentChoice = 'yes' | 'no';
/**
 * MUT-2318 (ADR-724): `marketing_email` adds its own sources, never seen by the engine's asks: `signup` (the sign-up
 * screen's box), `unsubscribe` (a mail's link), `existing_account` (the backfill), `pilot_offline` (a pilot grant).
 */
export type ConsentSource = 'prompt' | 'settings' | 'legacy' | 'signup' | 'unsubscribe' | 'existing_account' | 'pilot_offline';

export interface ConsentRuleEntry {
  readonly version: number;
  readonly history: readonly number[];
  readonly reask: { readonly accepted: 'never'; readonly declinedOlderVersion: 'once' | 'never'; readonly declinedPromptAfterDays?: number };
}

export interface ConsentRuleAnswer {
  readonly version: number;
  readonly choice: ConsentChoice;
  readonly source: ConsentSource;
  /** When it was given (a Date, or an ISO string in the shared case table); without it no time-based re-ask applies. */
  readonly answeredAt?: Date | string;
}

const DAY_MS = 86_400_000;

export function shouldAsk(entry: ConsentRuleEntry, answer: ConsentRuleAnswer | null, now: Date = new Date()): boolean {
  if (answer === null) return true;
  if (answer.choice === 'yes') return false;
  if (answer.source === 'settings') return false;
  if (answer.version === entry.version) return declinedLongEnoughAgo(entry, answer, now);
  return entry.reask.declinedOlderVersion === 'once' && entry.history.includes(answer.version);
}

function declinedLongEnoughAgo(entry: ConsentRuleEntry, answer: ConsentRuleAnswer, now: Date): boolean {
  const days = entry.reask.declinedPromptAfterDays;
  if (days === undefined || answer.source !== 'prompt' || answer.answeredAt === undefined) return false;
  const at = new Date(answer.answeredAt).getTime();
  return Number.isFinite(at) && now.getTime() - at >= days * DAY_MS;
}
