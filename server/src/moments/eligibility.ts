import { consentStatesOf } from '../consent/view.js';
import { getStartedFactsOf } from '../get-started/facts.js';
import { getStartedSteps } from '../get-started/steps.js';
import { eligibleFeaturePrompts, FEATURE_CATALOG, featureKey, type FeaturePrompt } from '../prompts/feature-catalog.js';
import { featureCountsOf, ladderOf } from '../prompts/feature-facts.js';
import { promptPolicy, promptView, resolvePrompt } from '../prompts/policy.js';
import type { LedgerStore } from '../repositories/ports.js';
import { MOMENTS_CATALOG, serverDecides, type MomentEntry, type MomentsCatalog } from './catalog.js';
import type { MomentCandidate } from './choose.js';
import { ladderFromCatalog, type Ladder } from './ladder.js';
import { heldByNewsOf } from './news-hold.js';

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
 * MUT-1233: a feature tip whose feature the last sent product-news issue covers is not eligible for its `newsHoldDays` (catalog) after `sentAt`.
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
  taxEnvironment: string | null;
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
    getStartedFactsOf({ store, userId, now, invoicingForAll: input.invoicingForAll, taxEnvironment: input.taxEnvironment }),
    store.users.getById(userId),
    ladderOf(store, userId, now, { rungs: input.ladder ?? ladderFromCatalog(input.catalog ?? MOMENTS_CATALOG), periodReviewedOnPhone: input.periodReviewedOnPhone }),
  ]);
  const steps = getStartedSteps(started);
  const cardSteps = me?.getStartedDismissedAt || steps.every((s) => s.done) ? [] : steps;
  return eligibleFeaturePrompts({ surface: input.surface, stored: input.userPrompts, now, cardSteps, facts: { ...counts, periodReviewedOnPhone: input.periodReviewedOnPhone }, ladder });
}

export async function eligibleMoments(input: EligibilityInput): Promise<EligibilityResult> {
  const catalog = input.catalog ?? MOMENTS_CATALOG;
  const { store, userId, now } = input;
  const onSurface = catalog.moments.filter((m) => m.surfaces.includes(input.surface) && m.interrupting);
  const needs = (pred: (m: MomentEntry) => boolean) => onSurface.some(pred);

  const [answers, profilePrompts, unread, features] = await Promise.all([
    needs((m) => m.source.kind === 'consent') ? store.consents.answersOf(userId) : [],
    input.profileId && needs((m) => m.source.kind === 'prompt' && m.source.scope === 'profile') ? store.reminders.profilePromptsOf(input.profileId) : null,
    needs((m) => m.source.kind === 'server' && m.source.detector === 'accountant_message') ? store.accountantMessages.unreadCount(userId) : 0,
    input.discoveryPossible && needs((m) => m.source.kind === 'prompt' && m.source.key.startsWith('feature.')) ? featurePromptsFor(input) : [],
  ]);
  // MUT-1233: only read when a feature tip could be offered at all.
  const heldByNews = features.length > 0 ? await heldByNewsOf(store, now, catalog) : new Set<string>();
  const consentAsk = new Map(consentStatesOf(answers).map((s) => [s.id, s.ask]));
  const featureByKey = new Map(features.map((f) => [f.key, f]));

  const eligible: MomentEntry[] = [];
  const featurePrompts = new Map<string, FeaturePrompt>();
  for (const entry of onSurface) {
    const { source } = entry;
    const named = input.clientCandidates.has(entry.id);
    if (!serverDecides(entry) && !named) continue;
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
        const stored = source.scope === 'user' ? input.userPrompts : profilePrompts;
        if (source.scope === 'profile' && stored === null) break;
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
