import { todayIn } from '../dates.js';
import { currentPeriod } from '../reminders/periods.js';
import { effectiveKind } from '../routes/vat-periods.js';
import { listAll } from '../repositories/list-all.js';
import type { LedgerStore } from '../repositories/ports.js';
import { vatPackFor } from '../vat-periods/pack.js';
import type { InviteAccountantFacts, InviteAccountantProfile } from './eligibility.js';

/** Far enough ahead to bound "every entry ever" in the period pack's own counting rules. */
const NO_UPPER_BOUND = '9999-12-31';
const AUDIT_PAGE = 100;

/**
 * MUT-609: what `inviteAccountantEligible` reads for one profile, from the stores that already hold it (the period
 * pack's counts, the filing periods, the grants, the audit row each period download writes). Null when the profile is
 * not found. Counts only; nothing here reads an amount or a name.
 */
export async function inviteAccountantFactsOf(store: LedgerStore, userId: string, profileId: string, now: Date): Promise<{ profile: InviteAccountantProfile; facts: InviteAccountantFacts } | null> {
  const [organization, user, grants] = await Promise.all([store.organizations.getById(profileId), store.users.getById(userId), store.accountantGrants.listByOrganization(profileId)]);
  if (!organization || !user) return null;
  const today = todayIn(organization.timezone, now);
  const business = organization.profileType === 'BUSINESS';
  const hasLiveGrant = grants.some((g) => g.status === 'ACTIVE' || (g.status === 'PENDING' && g.inviteExpiresAt.getTime() > now.getTime()));

  let entries = 0;
  let currentPeriodEnd: string | null = null;
  let previousPeriodEnd: string | null = null;
  let lastPeriodDownloadAt: Date | null = null;
  if (business && !hasLiveGrant) {
    const [estimate, views, audits] = await Promise.all([
      store.periodPack.estimate(profileId, { occurredBefore: NO_UPPER_BOUND }, now),
      store.vatPeriods.viewsOf([profileId]),
      listAll((cursor) => store.audit.list(profileId, { action: 'period.downloaded' }, { limit: AUDIT_PAGE, cursor })),
    ]);
    entries = estimate.expenses + estimate.income;
    lastPeriodDownloadAt = audits.reduce<Date | null>((latest, a) => (latest === null || a.createdAt > latest ? a.createdAt : latest), null);
    const view = views.get(profileId);
    const kind = view ? effectiveKind(view) : 'NONE';
    if (view && kind !== 'NONE') {
      const periods = vatPackFor(view.country).vat.periods;
      currentPeriodEnd = currentPeriod(kind, today, periods.latestEnded)?.endDate ?? null;
      previousPeriodEnd = periods.latestEnded(kind, today)?.endDate ?? null;
    }
  }
  return {
    profile: { profileType: organization.profileType, owned: true },
    facts: { entries, accountCreatedAt: user.createdAt, hasLiveGrant, today, currentPeriodEnd, previousPeriodEnd, lastPeriodDownloadAt },
  };
}
