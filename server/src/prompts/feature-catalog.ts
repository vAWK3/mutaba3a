import type { GetStartedStep } from '../get-started/steps.js';
import { promptPolicy, promptView, resolvePrompt, type PromptState } from './policy.js';

/**
 * MUT-611 (ADR-384): the one well-timed prompt about a feature the person would use. The catalog says which features may
 * be offered, where, and what must hold; `nextFeaturePrompt` is the whole decision, pure so every rule has a test.
 * Clients render the copy from the copy deck's `tips.<id>.title`, `tips.showMe` and `tips.notNow`; the server returns
 * no copy. State is the policy's `feature.<id>` key (`policy.ts`): Not now sends `stop`, Show me how sends `accept`, so
 * each prompt shows once ever.
 *
 * Awaiting copy, so not built (the ticket lists them, the copy deck's `## tips` has none): widgets and Siri, Malafat,
 * co-owners, Tax Authority, Claude, invoicing. Adding one is a catalog row plus its deck keys.
 */
export const FEATURE_PROMPT_IDS = ['scan', 'bankTexts', 'portal'] as const;
export type FeaturePromptId = (typeof FEATURE_PROMPT_IDS)[number];
export type PromptSurface = 'portal' | 'phone';

export interface FeatureEntry {
  id: FeaturePromptId;
  /** Where it may be shown. */
  surfaces: readonly PromptSurface[];
  /**
   * The guide the Show me how button opens: the id of a guide file in the portal's `src/content/guides/`, or null when
   * there is none (the banner then has no Show me how). A test checks every id here names a file there.
   */
  guideId: string | null;
}

/** In priority order: the first eligible entry wins. */
export const FEATURE_CATALOG: readonly FeatureEntry[] = [
  { id: 'scan', surfaces: ['portal', 'phone'], guideId: null },
  { id: 'bankTexts', surfaces: ['phone'], guideId: null },
  { id: 'portal', surfaces: ['phone'], guideId: null },
];

/** At most one feature prompt in this many days, across every `feature.*` key. */
export const FEATURE_PROMPT_GAP_DAYS = 14;
/** The scan tip: this many expenses without a receipt in the profile's current period (summed over the profiles the person owns). */
export const SCAN_MIN_MISSING_RECEIPTS = 5;
/** The bank-texts tip: this many expenses typed in by hand ... */
export const BANK_TEXTS_MIN_BY_HAND = 3;
/** ... in this many days (and none shared in, which would mean they already use the share sheet). */
export const BANK_TEXTS_WINDOW_DAYS = 30;

const DAY_MS = 86_400_000;

/** The policy's key shape is lower-case with dashes (`feature.bank-texts`), so `bankTexts` is stored as `feature.bank-texts`; the response carries the key to answer. */
export const featureKey = (id: FeaturePromptId): string => `feature.${id.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

export interface FeatureFacts {
  /** Expenses without a receipt in each owned profile's current period, summed. Counts only. */
  missingReceipts: number;
  /** Expenses the person typed in over the last BANK_TEXTS_WINDOW_DAYS days. */
  handEntered: number;
  /** Expenses that arrived through the share sheet over the same window. */
  sharedIn: number;
  /** The phone says the person reviewed a period on the phone. */
  periodReviewedOnPhone: boolean;
}

export interface FeaturePromptInput {
  surface: PromptSurface;
  /** The Tips switch (`reminderPrefs.tips`). */
  tipsOn: boolean;
  /** `users.prompts` as stored. */
  stored: unknown;
  now: Date;
  /** The Get started steps the card is showing now; empty when the card is dismissed, finished or absent. */
  cardSteps: readonly GetStartedStep[];
  facts: FeatureFacts;
}

export interface FeaturePrompt {
  id: FeaturePromptId;
  key: string;
  guideId: string | null;
}

/** When a feature prompt was last answered: a stop's time, or a Not-yet's hide start. Null when none has been. */
export function lastFeaturePromptAt(stored: unknown): Date | null {
  let latest: number | null = null;
  const all = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  for (const key of Object.keys(all)) {
    if (!key.startsWith('feature.')) continue;
    const policy = promptPolicy(key);
    if (!policy) continue;
    const state: PromptState = resolvePrompt(all, key);
    const at = state.stoppedAt ?? (state.hiddenUntil ? new Date(Date.parse(state.hiddenUntil) - policy.hideDays * DAY_MS).toISOString() : null);
    if (at !== null && (latest === null || Date.parse(at) > latest)) latest = Date.parse(at);
  }
  return latest === null ? null : new Date(latest);
}

/** The cheap gates (the Tips switch and the 14-day gap) that need no counts: false means no prompt whatever the facts say. */
export function featurePromptsOpen(input: Pick<FeaturePromptInput, 'tipsOn' | 'stored' | 'now'>): boolean {
  if (!input.tipsOn) return false;
  const last = lastFeaturePromptAt(input.stored);
  return last === null || input.now.getTime() - last.getTime() >= FEATURE_PROMPT_GAP_DAYS * DAY_MS;
}

function eligible(id: FeaturePromptId, input: FeaturePromptInput): boolean {
  const { facts, cardSteps } = input;
  switch (id) {
    case 'scan':
      // Never a step the Get started card is showing: its scan row already says it.
      return facts.missingReceipts >= SCAN_MIN_MISSING_RECEIPTS && !cardSteps.some((s) => s.id === 'scan' && !s.done);
    case 'bankTexts':
      return facts.handEntered >= BANK_TEXTS_MIN_BY_HAND && facts.sharedIn === 0;
    case 'portal':
      return facts.periodReviewedOnPhone;
  }
}

/** The prompt to offer now on `surface`, or null. First eligible in catalog order wins. */
export function nextFeaturePrompt(input: FeaturePromptInput): FeaturePrompt | null {
  if (!featurePromptsOpen(input)) return null;
  for (const entry of FEATURE_CATALOG) {
    if (!entry.surfaces.includes(input.surface)) continue;
    const key = featureKey(entry.id);
    const policy = promptPolicy(key);
    if (!policy || !promptView(resolvePrompt(input.stored, key), policy, input.now).due) continue;
    if (!eligible(entry.id, input)) continue;
    return { id: entry.id, key, guideId: entry.guideId };
  }
  return null;
}

/**
 * MUT-1224 (ADR-441): every feature prompt that is due and eligible on `surface`, in catalog order, without the Tips
 * switch and the 14-day gap: under the moments engine the Tips level and the discovery spacing (`moments/budget.ts`)
 * take their place.
 */
export function eligibleFeaturePrompts(input: Omit<FeaturePromptInput, 'tipsOn'>): FeaturePrompt[] {
  const out: FeaturePrompt[] = [];
  for (const entry of FEATURE_CATALOG) {
    if (!entry.surfaces.includes(input.surface)) continue;
    const key = featureKey(entry.id);
    const policy = promptPolicy(key);
    if (!policy || !promptView(resolvePrompt(input.stored, key), policy, input.now).due) continue;
    if (!eligible(entry.id, { ...input, tipsOn: true })) continue;
    out.push({ id: entry.id, key, guideId: entry.guideId });
  }
  return out;
}
