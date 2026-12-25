import { entitlementsFor } from '../../billing/coverage.js';
import { limitsViewOf } from '../../billing/plan-limits-store.js';
import { agentAccessOf, holdsFeature, isOff, onFor, type Feature } from '../../features.js';
import { teamFeaturesOn, withOwnerTeamAccessOne } from '../../firm.js';
import { invoicingOn } from '../../issuing/invoicing-on.js';
import { taxAuthorityPlanFor } from '../../issuing/tax-authority-plan.js';
import { isBusinessProfile, profileOwnerOf } from '../../personal-profile.js';
import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { payerPlanOf } from '../../usage/plan-of.js';
import type { GRANT_KEYS } from './catalog.js';
import { digestOf, resolveEntitlements, type EntitlementFacts, type EntitlementItem } from './resolve.js';

/** What this server opens to everyone, or to nobody: the switches the product's own gates read beside a person's grants. */
export interface EntitlementSwitches {
  invoicingForAll: boolean;
  malafatFirmIssuing: boolean;
  agentAccessForAll: boolean;
  /** 'off': nobody; 'granted': the owner's grant; 'all': everyone (still never an owner who holds the denial). */
  invoiceInbox: 'off' | 'granted' | 'all';
  emailReceipts: 'off' | 'granted' | 'all';
  accountantAccess: boolean;
}

export type EntitlementStore = Pick<LedgerStore, 'entitlements' | 'billing' | 'planLimits' | 'features' | 'memberships' | 'organizations' | 'integrations'>;

export interface ProfileEntitlements {
  profileId: string;
  version: number;
  nextChangeAt: Date | null;
  items: EntitlementItem[];
  /** MUT-1783: this reading differed from the last one, and the connected apps are being told. */
  changed: boolean;
}

/**
 * MUT-1751 (ADR-519): what a profile has, the one answer every app and every credential reads. It runs beneath the store
 * guard: the caller's route has already decided who may ask about which profile.
 *
 * The version counts changes of the answer itself, not of the rows behind it. Each reading is compared with the last one
 * kept, so a plan change, a grant, a trial that simply ended or a Malafat disconnect moves it, whoever caused it and
 * without that code knowing; nothing can change the answer and leave the version behind.
 */
export class EntitlementService {
  constructor(
    private readonly store: EntitlementStore,
    private readonly switches: EntitlementSwitches,
  ) {}

  async of(organization: Organization, now: Date): Promise<ProfileEntitlements> {
    const [facts, rows] = await Promise.all([this.factsOf(organization, now), this.store.entitlements.liveRows(organization.id)]);
    const { items, nextChangeAt } = resolveEntitlements(facts, rows, now);
    const { version, changed } = await this.store.entitlements.observe({ organizationId: organization.id, digest: digestOf(items), at: now });
    return { profileId: organization.id, version, nextChangeAt, items, changed };
  }

  async factsOf(organization: Organization, now: Date): Promise<EntitlementFacts> {
    const { store } = this;
    const malafat = await store.integrations.findByOrganizationAndProvider(organization.id, 'MALAFAT');
    const [entitlements, plan, paidPlan, limits, grants] = await Promise.all([
      entitlementsFor(store, [{ organization, malafatConnected: malafat?.status === 'CONNECTED' }], now),
      payerPlanOf(store, organization, now),
      payerPlanOf(store, organization, now, { paidOnly: true }),
      limitsViewOf(store, now),
      this.grantsOf(organization),
    ]);
    const changes = limits.scheduled.filter((s) => s.plan === plan).map((s) => s.effectiveFrom.getTime());
    return {
      entitlement: entitlements.get(organization.id)!,
      plan,
      paidPlan,
      limits: limits.limits,
      limitsChangeAt: changes.length > 0 ? new Date(Math.min(...changes)) : null,
      grants,
      taxAuthority: plan !== 'none' && taxAuthorityPlanFor(plan).allowed,
    };
  }

  private async grantsOf(organization: Organization): Promise<EntitlementFacts['grants']> {
    const { store, switches } = this;
    const owner = profileOwnerOf(organization);
    const [held, team, invoicing] = await Promise.all([
      owner ? store.features.activeFor(owner) : Promise.resolve([] as readonly string[]),
      withOwnerTeamAccessOne(store, organization),
      invoicingOn(store, organization, switches.invoicingForAll, switches.malafatFirmIssuing),
    ]);
    const door = (state: 'off' | 'granted' | 'all', feature: Feature) => (state === 'off' || !onFor(held, feature, state === 'all') ? null : state === 'all' ? ('EVERYONE' as const) : ('OPERATOR' as const));
    const grants: Record<keyof typeof GRANT_KEYS, 'EVERYONE' | 'OPERATOR' | null> = {
      invoicing: invoicing ? (switches.invoicingForAll ? 'EVERYONE' : 'OPERATOR') : null,
      team_access: teamFeaturesOn(team) ? 'OPERATOR' : null,
      accountant_access: owner !== null && switches.accountantAccess && holdsFeature(held, 'accountant_access') ? 'OPERATOR' : null,
      email_receipts: owner === null ? null : door(switches.emailReceipts, 'email_receipts'),
      invoice_inbox: owner === null || !isBusinessProfile(organization) || isOff(held, 'invoice_inbox') ? null : door(switches.invoiceInbox, 'invoice_inbox'),
      agent_access: owner !== null && agentAccessOf(held, switches.agentAccessForAll) ? (switches.agentAccessForAll ? 'EVERYONE' : 'OPERATOR') : null,
    };
    return grants;
  }
}
