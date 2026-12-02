import { closingSince } from '../access/owner-closing.js';
import { profileOwnerOf } from '../personal-profile.js';
import type { LedgerStore, PartnerReferralFact, PaymentFacts } from '../repositories/ports.js';
import { activePartner, type PartnerProgramConfig } from './program.js';
import { churnedAtOf, funnelOf } from './report.js';

/**
 * MUT-583 (epic MUT-579): what the partner himself sees in the Partner tab of Client books, and the desk's "Via your
 * link" badge. Derived at read time from billing truth with the MUT-581 helpers; nothing here is stored.
 *
 * The privacy line (plan, Basel): a referred client is NAMED only while they share a book with this partner through an
 * ACTIVE accountant grant (MUT-559) on a profile they own, and their account is not closing. Everyone else is a count
 * ("N others"). The name is the shared profile's own name, never an email. No amounts anywhere.
 */

/** A referred person's state, as the row badge and the chips say it. */
export type PartnerClientStatus = 'paying' | 'inTrial' | 'signedUp' | 'stopped';

export interface PartnerCounts {
  /** Every non-VOID referral, any source, expired included: the "Signed up" chip, which acts as All. */
  signedUp: number;
  inTrial: number;
  payingNow: number;
  everPaid: number;
  /** Paid once, with no subscription active or trialing now (the report's churned). */
  stopped: number;
}

export interface PartnerNamedClient {
  profileId: string;
  name: string;
  status: PartnerClientStatus;
  everPaid: boolean;
  /** When the referral began (ISO). */
  joinedAt: string;
}

export interface PartnerClientsView {
  counts: PartnerCounts;
  named: PartnerNamedClient[];
  /** Counted referrals not named (no active grant to this partner). */
  othersCount: number;
}

/** One person's state: paying beats trial beats stopped; never paid and no subscription is "signed up". */
export function partnerClientStatusOf(f: PaymentFacts): PartnerClientStatus {
  if (f.activeSubscription) return 'paying';
  if (f.trialing) return 'inTrial';
  if (churnedAtOf(f)) return 'stopped';
  return 'signedUp';
}

/** The five chips' counts over the partner's non-VOID referrals (`funnelOf`, so they match the operator report). */
export function partnerCountsOf(counted: readonly PaymentFacts[], now: Date): PartnerCounts {
  const funnel = funnelOf(counted, now);
  return { signedUp: funnel.signedUp, inTrial: funnel.inTrial, payingNow: funnel.payingNow, everPaid: funnel.everPaid, stopped: funnel.churned };
}

const STATUS_ORDER: Record<PartnerClientStatus, number> = { paying: 0, inTrial: 1, signedUp: 2, stopped: 3 };

/** Paying, In trial, Signed up, Stopped; then newest first; then by profile id (stable). */
export function sortNamed(rows: PartnerNamedClient[]): PartnerNamedClient[] {
  return rows.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.joinedAt.localeCompare(a.joinedAt) || a.profileId.localeCompare(b.profileId));
}

type ViewStore = Pick<LedgerStore, 'partners' | 'accountantGrants' | 'organizations' | 'users'>;

/**
 * The counts, the named clients and the others for one partner. Reads: his referrals' facts (one), his ACTIVE grants
 * (one), then one profile and one owner read per grant (bounded by his client books). A referee with several shared
 * profiles is named once, on the oldest accepted one (the grants come oldest accept first).
 */
export async function partnerClientsOf(store: ViewStore, partnerUserId: string, now: Date): Promise<PartnerClientsView> {
  const [facts, grants] = await Promise.all([store.partners.factsFor(partnerUserId), store.accountantGrants.listActiveByAccountant(partnerUserId)]);
  const counted = facts.filter((f) => f.status !== 'VOID');
  const referees = new Map<string, PartnerReferralFact>(counted.map((f) => [f.userId, f]));
  const shared = await Promise.all(
    grants.map(async (grant) => {
      const organization = await store.organizations.getById(grant.organizationId);
      const ownerId = organization ? profileOwnerOf(organization) : null;
      if (!organization || !ownerId || !referees.has(ownerId)) return null;
      const owner = await store.users.getById(ownerId);
      if (!owner || closingSince(owner) !== null) return null;
      return { organization, ownerId };
    }),
  );
  const named = new Map<string, PartnerNamedClient>();
  for (const hit of shared) {
    if (!hit || named.has(hit.ownerId)) continue;
    const f = referees.get(hit.ownerId)!;
    named.set(hit.ownerId, { profileId: hit.organization.id, name: hit.organization.name, status: partnerClientStatusOf(f), everPaid: f.firstPaidAt !== null, joinedAt: f.startedAt.toISOString() });
  }
  return { counts: partnerCountsOf(counted, now), named: sortNamed([...named.values()]), othersCount: counted.length - named.size };
}

/**
 * The desk's "Via your link" badge: of these profile owners, the ones this accountant brought through his /join link
 * (source PARTNER_LINK, not VOID). PROVISIONED and PILOT referrals get no badge (he made or brought those himself).
 * Empty unless he is an active partner now (a revoked feature hides the badge with the tab). One referral read.
 */
export async function partnerLinkRefereesOf(store: Pick<LedgerStore, 'partners' | 'features' | 'users'>, config: PartnerProgramConfig, accountantUserId: string, ownerUserIds: readonly string[]): Promise<ReadonlySet<string>> {
  if (ownerUserIds.length === 0 || !(await activePartner(store, config, accountantUserId))) return new Set();
  const referrals = await store.partners.referralsOf(ownerUserIds);
  return new Set(referrals.filter((r) => r.partnerUserId === accountantUserId && r.source === 'PARTNER_LINK' && r.status !== 'VOID').map((r) => r.referredUserId));
}
