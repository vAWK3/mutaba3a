import { featureOnFor } from '../features.js';
import { getStartedFactsOf } from '../get-started/facts.js';
import { getStartedSteps } from '../get-started/steps.js';
import type { UsedFeature } from '../moments/ladder.js';
import { isBusinessProfile, ownedOrCoOwnedProfilesOf } from '../personal-profile.js';
import { isVisibleProfile, visibilityUserOf } from '../profile-visibility.js';
import type { GuidePerson, LedgerStore, Organization } from '../repositories/ports.js';

/** MUT-2053 (ADR-745 d6): who the weekly guide is for, and which features are on for them. */
const DAY_MS = 86_400_000;
export const GUIDE_MIN_ACCOUNT_DAYS = 7;

/** The profiles the person owns or co-owns and shows (a hidden Personal is not one). */
export async function guideProfilesOf(store: LedgerStore, userId: string): Promise<Organization[]> {
  const user = await visibilityUserOf(store, userId);
  return (await ownedOrCoOwnedProfilesOf(store, userId)).filter((o) => isVisibleProfile(user, o));
}

/** An owner: a visible profile of their own. Everyone has a Personal one, so an accountant needs a business of their own to count. */
export const isGuideOwner = (person: Pick<GuidePerson, 'accountant'>, profiles: readonly Organization[]): boolean => (person.accountant ? profiles.some(isBusinessProfile) : profiles.length > 0);

export type GuidePersonSkip = 'closing' | 'new-account' | 'never-signed-in' | 'no-consent' | 'opted-out';

/** Why the person gets no guide whatever is left to teach, or null. `includeNeverSignedIn`: Basel, 2026-12-22, false in v1. */
export function guidePersonSkip(person: GuidePerson, now: Date, includeNeverSignedIn: boolean): GuidePersonSkip | null {
  if (person.closing) return 'closing';
  if (now.getTime() - person.createdAt.getTime() < GUIDE_MIN_ACCOUNT_DAYS * DAY_MS) return 'new-account';
  if (!person.signedIn && !includeNeverSignedIn) return 'never-signed-in';
  if (!person.marketing) return 'no-consent';
  if (person.optedOut) return 'opted-out';
  return null;
}

/** The server's switches that decide whether a feature exists for a person. */
export interface GuideFeatureSwitches {
  invoicingForAll: boolean;
  agentAccessForAll: boolean;
  /** The Tax Authority connection's environment; null = none configured. */
  taxEnvironment: string | null;
  ownerInvites: boolean;
  emailReceipts: { on: boolean; allPaid: boolean };
}

/** The features on for the person, read where the Get started card reads them. */
export async function guideFeaturesOf(store: LedgerStore, userId: string, now: Date, profiles: readonly Organization[], switches: GuideFeatureSwitches): Promise<Set<UsedFeature>> {
  const { invoicingForAll, agentAccessForAll, taxEnvironment, ownerInvites, emailReceipts } = switches;
  const steps = new Set(getStartedSteps(await getStartedFactsOf({ store, userId, now, invoicingForAll, agentAccessForAll, taxEnvironment })).map((s) => s.id));
  const on = new Set<UsedFeature>(['scan', 'bankTexts', 'portal', 'payments', 'conversions']);
  if (steps.has('invoicing')) on.add('invoicing');
  if (steps.has('tax_authority')) on.add('taxAuthority');
  if (steps.has('accountant')) on.add('accountantAccess');
  if (steps.has('claude')) on.add('claude');
  if (profiles.some(isBusinessProfile)) {
    on.add('clients').add('bills');
    if (ownerInvites) on.add('coOwners');
  }
  if (emailReceipts.on && (await featureOnFor(store, userId, 'email_receipts', emailReceipts.allPaid))) on.add('emailReceipts');
  return on;
}
