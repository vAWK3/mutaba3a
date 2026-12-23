import { daysBetween, type IsoDate } from '../dates.js';
import { consentStatesOf } from '../consent/view.js';
import { getStartedFactsOf } from '../get-started/facts.js';
import { getStartedSteps } from '../get-started/steps.js';
import { eligibleFeaturePrompts, FEATURE_CATALOG, featureKey, type FeaturePrompt } from '../prompts/feature-catalog.js';
import { featureCountsOf, ladderOf } from '../prompts/feature-facts.js';
import { promptPolicy, promptView, resolvePrompt } from '../prompts/policy.js';
import { approachOfMoment, RECEIPT_AI_ASK_KEY, receiptAiAskClosed } from '../prompts/receipt-ai-ask.js';
import { receiptAiAskFor } from '../receipts/ai/view.js';
import type { LedgerStore, ProfileType } from '../repositories/ports.js';
import { MARKETING_ASK_MOMENT_ID } from '../prompts/marketing-email-ask.js';
import { MOMENTS_CATALOG, serverDecides, type MomentEntry, type MomentsCatalog } from './catalog.js';
import type { MomentCandidate } from './choose.js';
import { ladderFromCatalog, type Ladder } from './ladder.js';
import { inviteAccountantFactsOf } from './invite-accountant-facts.js';
import { heldByNewsOf } from './news-hold.js';
import { unreadFromThreads } from '../accountant-messages/received-from-threads.js';

/**
 * MUT-1224 (ADR-441): which catalog moments are eligible for one person now, from the state each one already keeps.
 * Nothing moves (AC7): a `prompt` moment is eligible only while its ADR-383 key is due, a `consent` moment only while
 * ADR-386's `shouldAsk` says so, so an ask a person already answered can never come back through the engine.
 *
 *   prompt   due (users.prompts / organizations.prompts) and: feature.* keys → the MUT-611 facts say so and the feature
 *            ladder (MUT-1229) picks it: the first unlocked feature not yet used, so at most one feature tip is eligible;
 *            needsCandidate keys (notifications, dailyCheckin, rhythm, inviteAccountant) → the client named it
 *   consent  person scope → shouldAsk; device scope → the client named it (only the device knows)
 *   client   the client named it
 *   server   accountant_message → an unread accountant message
 *
 * MUT-609: `ask.invite_accountant` is decided here (`inviteAccountantEligible`), not named by a client.
 *
 * MUT-1233: a feature tip whose feature the last sent product-news issue covers is not eligible for its `newsHoldDays` (catalog) after `sentAt`.
 *
 * MUT-1647: the AI reading ask's three moments share the `receiptAi` key; exactly the one whose approach
 * `prompts/receipt-ai-ask.ts` says is due is eligible (the review one is not interrupting, so never here).
 */
export interface EligibilityInput {
  store: LedgerStore;
  userId: string;
  surface: 'phone' | 'portal';
  /** Catalog ids the client detected as due. */
  clientCandidates: ReadonlySet<string>;
  /** A profile the person owns (the route has checked), for its profile-scoped asks. */
  profileId: string | null;
  /** The person's `users.prompts` as stored. */
  userPrompts: unknown;
  /** Whether discovery is possible at all (Tips level not off, and the budget has room): skips the facts' queries when not. */
  discoveryPossible: boolean;
  periodReviewedOnPhone: boolean;
  invoicingForAll: boolean;
  /** MUT-1158: AGENT_ACCESS_FOR_ALL, for the Get started facts. Absent = off. */
  agentAccessForAll?: boolean;
  taxEnvironment: string | null;
  /** MUT-1209: co-owner invites are on on this server (OWNER_INVITES): the co-owner tip needs them. Absent = off. */
  ownerInvites?: boolean;
  /** MUT-1647: RECEIPT_AI is on here: the AI reading ask's moments need it. Absent = off. */
  receiptAi?: boolean;
  now: Date;
  catalog?: MomentsCatalog;
  /** MUT-1229: the feature ladder (catalog + MOMENTS_LADDER_OVERRIDE); absent = the catalog's own. */
  ladder?: Ladder;
}

export interface EligibilityResult {
  /** Eligible moments with their first-eligible time (stamped now for new ones). */
  candidates: MomentCandidate[];
  /** For a feature tip, the guide its Show me how opens. */
  featurePrompts: ReadonlyMap<string, FeaturePrompt>;
}

// ---- MUT-609: the invite-your-accountant offer ------------------------------------------------------------------

const DAY_MS = 86_400_000;
/** Days of an account's life before the offer may come (never day one). */
export const INVITE_ACCOUNT_MIN_DAYS = 7;
/** Entries a profile needs before the offer makes sense. */
export const INVITE_MIN_ENTRIES = 20;
/** The period's last N days (today included) and the first N days of the next one. */
export const INVITE_PERIOD_END_DAYS = 5;
export const INVITE_PERIOD_START_DAYS = 10;
/** Days after a period download the offer may still come. */
export const INVITE_AFTER_DOWNLOAD_DAYS = 2;

export interface InviteAccountantProfile {
  profileType: ProfileType | null;
  /** The person owns (or co-owns) the profile: the route has checked. */
  owned: boolean;
}

export interface InviteAccountantFacts {
  /** Live expenses plus posted payments, ever. */
  entries: number;
  accountCreatedAt: Date;
  /** An ACTIVE grant, or a PENDING one that has not expired. */
  hasLiveGrant: boolean;
  /** Today in the profile's zone. */
  today: IsoDate;
  /** End of the period that holds today; null with no filing period. */
  currentPeriodEnd: IsoDate | null;
  /** End of the latest period that has ended; null with none. */
  previousPeriodEnd: IsoDate | null;
  lastPeriodDownloadAt: Date | null;
}

/**
 * MUT-609 (epic MUT-1222): the offer is due on an owned Business profile with no accountant on MTB3A (none active, none
 * pending), 20 entries or more, at a period end (its last 5 days, or the first 10 of the next period) or within 2 days
 * after a period download, and never in the account's first 7 days. Pure; the caps and the answers live in ADR-383's
 * `inviteAccountant` state (3 offers ever, Not now = later, I don't have an accountant = stop).
 */
export function inviteAccountantEligible(profile: InviteAccountantProfile, facts: InviteAccountantFacts, now: Date): boolean {
  if (!profile.owned || profile.profileType !== 'BUSINESS') return false;
  if (facts.hasLiveGrant || facts.entries < INVITE_MIN_ENTRIES) return false;
  if (now.getTime() - facts.accountCreatedAt.getTime() < INVITE_ACCOUNT_MIN_DAYS * DAY_MS) return false;
  const toEnd = facts.currentPeriodEnd === null ? null : daysBetween(facts.today, facts.currentPeriodEnd);
  if (toEnd !== null && toEnd >= 0 && toEnd < INVITE_PERIOD_END_DAYS) return true;
  const sinceEnd = facts.previousPeriodEnd === null ? null : daysBetween(facts.previousPeriodEnd, facts.today);
  if (sinceEnd !== null && sinceEnd >= 1 && sinceEnd <= INVITE_PERIOD_START_DAYS) return true;
  const sinceDownload = facts.lastPeriodDownloadAt === null ? null : now.getTime() - facts.lastPeriodDownloadAt.getTime();
  return sinceDownload !== null && sinceDownload >= 0 && sinceDownload <= INVITE_AFTER_DOWNLOAD_DAYS * DAY_MS;
}

/** The prompt keys whose due state is not enough: a detector here must also say yes. */
const PROMPT_DETECTORS: Readonly<Record<string, (input: EligibilityInput, profileId: string) => Promise<boolean>>> = {
  inviteAccountant: async (input, profileId) => {
    const loaded = await inviteAccountantFactsOf(input.store, input.userId, profileId, input.now);
    return loaded !== null && inviteAccountantEligible(loaded.profile, loaded.facts, input.now);
  },
};

async function featurePromptsFor(input: EligibilityInput): Promise<FeaturePrompt[]> {
  const { store, userId, now } = input;
  // Cheap gate first: some feature key must still be due before any count is read.
  const anyDue = FEATURE_CATALOG.some((entry) => {
    if (!entry.surfaces.includes(input.surface)) return false;
    const key = featureKey(entry.id);
    const policy = promptPolicy(key);
    return policy !== null && promptView(resolvePrompt(input.userPrompts, key), policy, now).due;
  });
  if (!anyDue) return [];
  const [counts, started, me, ladder] = await Promise.all([
    featureCountsOf(store, userId, now),
    getStartedFactsOf({ store, userId, now, invoicingForAll: input.invoicingForAll, ...(input.agentAccessForAll !== undefined ? { agentAccessForAll: input.agentAccessForAll } : {}), taxEnvironment: input.taxEnvironment }),
    store.users.getById(userId),
    ladderOf(store, userId, now, { rungs: input.ladder ?? ladderFromCatalog(input.catalog ?? MOMENTS_CATALOG), periodReviewedOnPhone: input.periodReviewedOnPhone }),
  ]);
  const steps = getStartedSteps(started);
  const cardSteps = me?.getStartedDismissedAt || steps.every((s) => s.done) ? [] : steps;
  return eligibleFeaturePrompts({ surface: input.surface, stored: input.userPrompts, now, cardSteps, steps, ownerInvites: input.ownerInvites ?? false, facts: { ...counts, periodReviewedOnPhone: input.periodReviewedOnPhone }, ladder });
}

export async function eligibleMoments(input: EligibilityInput): Promise<EligibilityResult> {
  const catalog = input.catalog ?? MOMENTS_CATALOG;
  const { store, userId, now } = input;
  const onSurface = catalog.moments.filter((m) => m.surfaces.includes(input.surface) && m.interrupting);
  const needs = (pred: (m: MomentEntry) => boolean) => onSurface.some(pred);

  const [answers, profilePrompts, unread, features] = await Promise.all([
    needs((m) => m.source.kind === 'consent') ? store.consents.answersOf(userId) : [],
    input.profileId && needs((m) => m.source.kind === 'prompt' && m.source.scope === 'profile') ? store.reminders.profilePromptsOf(input.profileId) : null,
    // MUT-1715: the thread unread count (the same one /v1/me reads).
    needs((m) => m.source.kind === 'server' && m.source.detector === 'accountant_message') ? unreadFromThreads(store, userId).then((u) => u.total) : 0,
    input.discoveryPossible && needs((m) => m.source.kind === 'prompt' && m.source.key.startsWith('feature.')) ? featurePromptsFor(input) : [],
  ]);
  // MUT-1647: which AI reading approach is due, read only when one of its moments is on this surface and its state is open.
  const receiptAiAsk =
    input.receiptAi && needs((m) => m.source.kind === 'prompt' && m.source.key === RECEIPT_AI_ASK_KEY) && !receiptAiAskClosed(input.userPrompts, now) ? await receiptAiAskFor(store, userId, now, true) : null;
  // MUT-1233: only read when a feature tip could be offered at all.
  const heldByNews = features.length > 0 ? await heldByNewsOf(store, userId, now, catalog) : new Set<string>();
  const consentAsk = new Map(consentStatesOf(answers).map((s) => [s.id, s.ask]));
  const featureByKey = new Map(features.map((f) => [f.key, f]));

  // MUT-609: a prompt moment with a detector is asked only once its own state says due (cheap first), and only when the server decides.
  const detected = new Set<string>();
  if (input.profileId) {
    for (const entry of onSurface) {
      const { source } = entry;
      if (source.kind !== 'prompt' || source.scope !== 'profile' || !serverDecides(entry)) continue;
      const detector = PROMPT_DETECTORS[source.key];
      const policy = promptPolicy(source.key);
      if (!detector || !policy) continue;
      if (!promptView(resolvePrompt(profilePrompts, source.key), policy, now).due) continue;
      if (await detector(input, input.profileId)) detected.add(entry.id);
    }
  }

  const eligible: MomentEntry[] = [];
  const featurePrompts = new Map<string, FeaturePrompt>();
  for (const entry of onSurface) {
    const { source } = entry;
    const named = input.clientCandidates.has(entry.id);
    if (!serverDecides(entry) && !named) continue;
    // MUT-2381: a step of the sign-up flow (GET /v1/me `marketingEmailAsk`), never the arbiter's, whatever a client names.
    if (entry.id === MARKETING_ASK_MOMENT_ID) continue;
    switch (source.kind) {
      case 'client':
        eligible.push(entry);
        break;
      case 'consent':
        // A device-scope consent has no server state (the client named it); a person-scope one asks only while shouldAsk.
        if (consentAsk.has(source.consentId) ? consentAsk.get(source.consentId) : named) eligible.push(entry);
        break;
      case 'prompt': {
        const policy = promptPolicy(source.key);
        if (!policy) break;
        // A profile that was never asked reads null too (the column is NULL until the first answer); the route has checked the person owns it.
        const stored = source.scope === 'user' ? input.userPrompts : profilePrompts;
        if (PROMPT_DETECTORS[source.key] && source.scope === 'profile' && !detected.has(entry.id)) break;
        if (source.key === RECEIPT_AI_ASK_KEY) {
          if (receiptAiAsk !== null && approachOfMoment(entry.id) === receiptAiAsk) eligible.push(entry);
          break;
        }
        if (!promptView(resolvePrompt(stored, source.key), policy, now).due) break;
        if (source.key.startsWith('feature.')) {
          const prompt = featureByKey.get(source.key);
          if (!prompt || heldByNews.has(entry.id)) break;
          featurePrompts.set(entry.id, prompt);
        }
        eligible.push(entry);
        break;
      }
      case 'server':
        if (source.detector === 'accountant_message' && unread > 0) eligible.push(entry);
        break;
    }
  }

  const stamps = await store.moments.firstEligibleOf(userId);
  const fresh = eligible.filter((m) => !stamps[m.id]).map((m) => m.id);
  if (fresh.length > 0) await store.moments.markFirstEligible(userId, fresh, now);
  return { candidates: eligible.map((entry) => ({ entry, firstEligibleAt: stamps[entry.id] ?? now })), featurePrompts };
}
