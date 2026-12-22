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
 * MUT-2375 (ADR-728): `by_accountant`, `by_operator`, `by_malafat`: whoever opened the account for the person recorded it.
 * MUT-2377: `setup_page`: the person's own answer on the setup page of an account opened for them (`signup` stays the self-service screen's box).
 * MUT-2381: `signup_ask`: a yes to the one more ask after a self-service sign-up.
 */
export type ConsentSource = 'prompt' | 'settings' | 'legacy' | 'signup' | 'unsubscribe' | 'setup_page' | 'signup_ask' | 'existing_account' | 'pilot_offline' | ProvisionerConsentSource;
export type ProvisionerConsentSource = 'by_accountant' | 'by_operator' | 'by_malafat';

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

const PROVISIONER_SOURCES: ReadonlySet<string> = new Set<ProvisionerConsentSource>(['by_accountant', 'by_operator', 'by_malafat']);
/** The person's own answers. `existing_account` is among them: the backfill carried over what they had already chosen. */
const OWN_SOURCES: ReadonlySet<string> = new Set<ConsentSource>(['signup', 'setup_page', 'signup_ask', 'settings', 'unsubscribe', 'existing_account']);

/** MUT-2375: recorded by whoever opened the account, not by the person. */
export const isProvisionerSource = (source: string): source is ProvisionerConsentSource => PROVISIONER_SOURCES.has(source);
/** MUT-2375: the person's own answer to a consent with a history. */
export const isOwnSource = (source: string): boolean => OWN_SOURCES.has(source);

/**
 * MUT-2375 (ADR-728): whether a change to a consent with a history is written, one rule for both stores.
 * - A provisioner never replaces the person's own answer.
 * - The person's own answer always replaces one that isn't theirs (a provisioner's, a pilot grant's), even with the same
 *   choice: the record must say who answered.
 * - Otherwise only a different version or choice is a change.
 */
export function replacesAnswer(existing: Pick<ConsentRuleAnswer, 'version' | 'choice' | 'source'> | null, change: Pick<ConsentRuleAnswer, 'version' | 'choice' | 'source'>): boolean {
  if (existing === null) return true;
  if (isProvisionerSource(change.source) && isOwnSource(existing.source)) return false;
  if (isOwnSource(change.source) && !isOwnSource(existing.source)) return true;
  return existing.version !== change.version || existing.choice !== change.choice;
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
