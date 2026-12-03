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
 *   when the entry says `declinedOlderVersion: once`. The answer to that ask is stored under the current version, so
 *   it is never asked a third time.
 * - Anything else (a version the entry doesn't know): don't ask.
 */
export type ConsentChoice = 'yes' | 'no';
export type ConsentSource = 'prompt' | 'settings' | 'legacy';

export interface ConsentRuleEntry {
  readonly version: number;
  readonly history: readonly number[];
  readonly reask: { readonly accepted: 'never'; readonly declinedOlderVersion: 'once' | 'never' };
}

export interface ConsentRuleAnswer {
  readonly version: number;
  readonly choice: ConsentChoice;
  readonly source: ConsentSource;
}

export function shouldAsk(entry: ConsentRuleEntry, answer: ConsentRuleAnswer | null): boolean {
  if (answer === null) return true;
  if (answer.choice === 'yes') return false;
  if (answer.version === entry.version) return false;
  if (answer.source === 'settings') return false;
  return entry.reask.declinedOlderVersion === 'once' && entry.history.includes(answer.version);
}
