import type { GetStartedStep } from '../get-started/steps.js';
import { nextOnLadder, type Ladder, type LadderFacts, type UsedFeature } from '../moments/ladder.js';
import { promptPolicy, promptView, resolvePrompt, type PromptState } from './policy.js';

/**
 * MUT-611 (ADR-384): the one well-timed prompt about a feature the person would use. The catalog says which features may
 * be offered, where, and what must hold; `nextFeaturePrompt` is the whole decision, pure so every rule has a test.
 * Clients render the copy from the copy deck's `tips.<id>.title`, `tips.showMe` and `tips.notNow`; the server returns
 * no copy. State is the policy's `feature.<id>` key (`policy.ts`): Not now sends `stop`, Show me how sends `accept`, so
 * each prompt shows once ever.
 *
 * MUT-1229: under the moments engine the feature ladder (`moments/ladder.ts`) picks among the eligible prompts instead of
 * catalog order: the first unlocked feature the person has not used. This module is the ladder's fact source: each entry
 * names its catalog moment (`momentId`), and `eligible` below holds the trigger each tip already had.
 *
 * MUT-1209: six more (widgets and Siri, Malafat, co-owners, Tax Authority, Claude, invoicing), copy in the deck's `## tips`.
 * They come only through the moments engine (`momentsOnly`): the legacy GET /v1/me/prompts/next serves apps that know the
 * first three ids, so it never returns them. Their triggers are in `eligible` below; docs/moments/README.md lists them.
 */
export const FEATURE_PROMPT_IDS = ['scan', 'bankTexts', 'portal', 'widgets', 'malafat', 'coOwners', 'taxAuthority', 'claude', 'invoicing'] as const;
export type FeaturePromptId = (typeof FEATURE_PROMPT_IDS)[number];
export type PromptSurface = 'portal' | 'phone';

export interface FeatureEntry {
  id: FeaturePromptId;
  /** The catalog moment (`moments/catalog.json`) this prompt is: the ladder rung it sits on. A test checks both ends agree. */
  momentId: string;
  /** Where it may be shown. */
  surfaces: readonly PromptSurface[];
  /**
   * The guide the Show me how button opens, per surface: the id of a guide file in the portal's `src/content/guides/`
   * whose `surfaces` include that surface. A surface without one gets `guideId: null` (the tip then has no Show me how).
   * A test checks every id here names a file there, on its surface (MUT-1522).
   */
  guides: Readonly<Partial<Record<PromptSurface, string>>>;
  /** MUT-1209: offered only through the moments engine (GET /v1/me/moments/next), never by the legacy prompt route. */
  momentsOnly?: true;
}

/** In priority order: the first eligible entry wins. */
export const FEATURE_CATALOG: readonly FeatureEntry[] = [
  // MUT-1523: the portal's scan tip opens the portal receipt guide. MUT-1524: the phone's portal tip opens the web guide.
  { id: 'scan', momentId: 'tip.scan', surfaces: ['portal', 'phone'], guides: { portal: 'attach-a-receipt-on-the-portal', phone: 'scan-a-receipt' } },
  { id: 'bankTexts', momentId: 'tip.bank_texts', surfaces: ['phone'], guides: { phone: 'share-a-bank-text' } },
  { id: 'portal', momentId: 'tip.portal', surfaces: ['phone'], guides: { phone: 'use-mtb3a-on-the-web' } },
  // MUT-1209: the six catalog tips. A guide is linked only on the surfaces its file lists (MUT-1522).
  { id: 'widgets', momentId: 'tip.widgets', surfaces: ['phone'], guides: {}, momentsOnly: true },
  { id: 'malafat', momentId: 'tip.malafat', surfaces: ['portal', 'phone'], guides: {}, momentsOnly: true },
  { id: 'coOwners', momentId: 'tip.co_owners', surfaces: ['portal', 'phone'], guides: { portal: 'add-a-co-owner' }, momentsOnly: true },
  { id: 'taxAuthority', momentId: 'tip.tax_authority', surfaces: ['portal', 'phone'], guides: { portal: 'tax-authority', phone: 'tax-authority' }, momentsOnly: true },
  { id: 'claude', momentId: 'tip.claude', surfaces: ['portal', 'phone'], guides: { portal: 'connect-claude' }, momentsOnly: true },
  { id: 'invoicing', momentId: 'tip.invoicing', surfaces: ['portal', 'phone'], guides: { portal: 'issue-first-invoice', phone: 'issue-first-invoice' }, momentsOnly: true },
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
  /** MUT-1209: Business profiles the person owns. */
  businessProfiles: number;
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
  /** MUT-1209: every Get started step the person has, card shown or not: which features are on for them, and done. */
  steps: readonly GetStartedStep[];
  /** MUT-1209: co-owner invites are on on this server (OWNER_INVITES). */
  ownerInvites?: boolean;
  facts: FeatureFacts;
  /** MUT-1229: the feature ladder, set only under the moments engine; absent = catalog order (the legacy rule). */
  ladder?: FeatureLadder;
}

/** The ladder with what it reads: the person's facts and the features they already use (`prompts/feature-facts.ts` ladderOf). */
export interface FeatureLadder {
  rungs: Ladder;
  facts: LadderFacts;
  used: ReadonlySet<UsedFeature>;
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

/** The Get started step `id`: offered to the person and in what state; undefined when the feature is not on for them. */
const stepOf = (steps: readonly GetStartedStep[], id: GetStartedStep['id']): GetStartedStep | undefined => steps.find((s) => s.id === id);
/** The card is showing `id` as a step still to do: its row already says it, so no tip does. */
const cardShows = (input: FeaturePromptInput, id: GetStartedStep['id']): boolean => input.cardSteps.some((s) => s.id === id && !s.done);
/** The feature the ladder knows the person already uses (only the moments engine reads it). */
const uses = (input: FeaturePromptInput, feature: UsedFeature): boolean => input.ladder?.used.has(feature) ?? false;
/** A Get started feature that is on for the person, not done, and not on the card now. */
const stepWaiting = (input: FeaturePromptInput, id: GetStartedStep['id']): boolean => stepOf(input.steps, id)?.done === false && !cardShows(input, id);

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
    // MUT-1209. The ladder adds each one's prerequisite (catalog `after`) and drops it once used (`usedWhen`); the used
    // checks here hold even when MOMENTS_LADDER_OVERRIDE clears a rung's usedWhen.
    case 'widgets':
      return !uses(input, 'widgets');
    case 'malafat':
      return facts.businessProfiles > 0 && !uses(input, 'malafat');
    case 'coOwners':
      return input.ownerInvites === true && facts.businessProfiles > 0 && !uses(input, 'coOwners');
    case 'taxAuthority':
      return stepWaiting(input, 'tax_authority') && !uses(input, 'taxAuthority');
    case 'claude':
      return stepWaiting(input, 'claude') && !uses(input, 'claude');
    case 'invoicing':
      // Set up to issue (the step is done) and nothing issued yet: the deck's "Invoicing is set up and ready".
      return stepOf(input.steps, 'invoicing')?.done === true && !uses(input, 'invoicing');
  }
}

/**
 * Every prompt that is due and whose own trigger holds on `surface`, in catalog order (no Tips switch, no gap, no ladder).
 * `legacy`: the legacy prompt route, which never offers a `momentsOnly` entry.
 */
function dueAndTriggered(input: FeaturePromptInput, legacy: boolean): FeaturePrompt[] {
  const out: FeaturePrompt[] = [];
  for (const entry of FEATURE_CATALOG) {
    if (!entry.surfaces.includes(input.surface)) continue;
    if (legacy && entry.momentsOnly) continue;
    const key = featureKey(entry.id);
    const policy = promptPolicy(key);
    if (!policy || !promptView(resolvePrompt(input.stored, key), policy, input.now).due) continue;
    if (!eligible(entry.id, input)) continue;
    out.push({ id: entry.id, key, guideId: entry.guides[input.surface] ?? null });
  }
  return out;
}

/**
 * MUT-1229: the ladder's choice among `candidates`: the first rung that is unlocked, unused and among them. At most one,
 * so the rest wait their turn (and their expiry clock does not start). Without a ladder, every candidate stays.
 */
function onLadder(candidates: FeaturePrompt[], ladder: FeatureLadder | undefined): FeaturePrompt[] {
  if (!ladder) return candidates;
  const momentOf = new Map(FEATURE_CATALOG.map((entry) => [entry.id, entry.momentId]));
  const among = new Set(candidates.flatMap((c) => momentOf.get(c.id) ?? []));
  const chosen = nextOnLadder(ladder.facts, ladder.rungs, ladder.used, among);
  return candidates.filter((c) => momentOf.get(c.id) === chosen);
}

/**
 * The prompt to offer now on `surface`, or null (the legacy GET /v1/me/prompts/next and the moments route with the engine
 * off). First eligible in catalog order wins; with a ladder, the ladder's choice. Never a `momentsOnly` entry.
 */
export function nextFeaturePrompt(input: FeaturePromptInput): FeaturePrompt | null {
  if (!featurePromptsOpen(input)) return null;
  return onLadder(dueAndTriggered(input, true), input.ladder)[0] ?? null;
}

/**
 * MUT-1224 (ADR-441): every feature prompt that is due and eligible on `surface`, in catalog order, without the Tips
 * switch and the 14-day gap: under the moments engine the Tips level and the discovery spacing (`moments/budget.ts`)
 * take their place. MUT-1229: with a ladder, only its choice.
 */
export function eligibleFeaturePrompts(input: Omit<FeaturePromptInput, 'tipsOn'>): FeaturePrompt[] {
  return onLadder(dueAndTriggered({ ...input, tipsOn: true }, false), input.ladder);
}
