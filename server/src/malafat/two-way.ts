import { ApiError } from '../errors.js';
import type { ExternalEntityType, IntegrationProvider, LedgerStore, Organization, PartnerEventType } from '../repositories/ports.js';

/**
 * MUT-1899 (ADR-662 d3, d5): the two-way link between MTB3A and Malafat on a profile whose money MTB3A owns.
 *
 * - MTB3A is the customer's source. A customer or matter a person makes here is announced on the partner feed
 *   (`customer.changed`, `matter.created`); Malafat re-reads it with its key and adds its own client or matter.
 * - Malafat links what it already knows by `POST /v1/customers|projects` with its `externalReference`. On such a profile
 *   an unknown reference adopts the entity it names (`linkTo`), else the one it was made from (Malafat gives what it makes
 *   from MTB3A's this side's own id), or for a customer the one with the same tax ID, instead of making a second copy.
 */

/** A Malafat-synced profile whose money MTB3A owns (the operator's switch). */
export function moneyInMtb3a(organization: Pick<Organization, 'memberSyncAt' | 'moneyOwnerMtb3aAt'>): boolean {
  return organization.memberSyncAt !== null && organization.moneyOwnerMtb3aAt !== null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type EntityEvent = Extract<PartnerEventType, 'customer.changed' | 'matter.created'>;

/** Tells Malafat a customer or matter changed here. Nothing on any other profile. */
export async function announce(store: Pick<LedgerStore, 'partnerEvents'>, organization: Pick<Organization, 'id' | 'memberSyncAt' | 'moneyOwnerMtb3aAt'>, type: EntityEvent, entity: { id: string; version: number }, at: Date): Promise<void> {
  if (!moneyInMtb3a(organization)) return;
  await store.partnerEvents.entityChanged(organization.id, type, entity.id, entity.version, at);
}

/**
 * The entity an unknown external reference adopts, or null to create one. `linkTo` names it; without it, it is the one
 * whose id is the external id, so a link that broke off is finished by whatever Malafat sends next (MAL-1935), or for a
 * customer the one with its tax ID. The entity must belong to the profile and carry no reference of this provider yet.
 */
export async function adoptionTarget(
  store: Pick<LedgerStore, 'externalReferences' | 'customers' | 'projects'>,
  organization: Pick<Organization, 'id' | 'memberSyncAt' | 'moneyOwnerMtb3aAt'>,
  entityType: Extract<ExternalEntityType, 'CUSTOMER' | 'PROJECT'>,
  provider: IntegrationProvider,
  hint: { externalId: string; linkTo?: string | undefined; taxId?: string | null | undefined },
): Promise<string | null> {
  if (!moneyInMtb3a(organization) || provider !== 'MALAFAT') {
    if (hint.linkTo) throw new ApiError('VALIDATION_FAILED', '`linkTo` needs a profile whose money MTB3A owns', { field: 'linkTo', reason: 'LINK_NOT_ALLOWED' });
    return null;
  }
  const byId = (id: string) => (entityType === 'CUSTOMER' ? store.customers.getById(organization.id, id) : store.projects.getById(organization.id, id));
  let target: string | null = null;
  if (hint.linkTo) {
    const found = await byId(hint.linkTo);
    if (!found) throw new ApiError('VALIDATION_FAILED', '`linkTo` does not name an entity of this profile', { field: 'linkTo', reason: 'LINK_TARGET_NOT_FOUND' });
    target = found.id;
  } else {
    target = UUID_RE.test(hint.externalId) ? ((await byId(hint.externalId))?.id ?? null) : null;
  }
  if (!target && !hint.linkTo && entityType === 'CUSTOMER' && hint.taxId) {
    target = (await store.customers.findByTaxId(organization.id, hint.taxId))?.id ?? null;
  }
  if (!target) return null;
  const refs = await store.externalReferences.findByEntities(organization.id, entityType, [target]);
  if (refs.some((r) => r.provider === provider)) {
    if (hint.linkTo) throw new ApiError('CONFLICT', 'This entity is already linked to another Malafat record', { field: 'linkTo', reason: 'ALREADY_LINKED' });
    return null;
  }
  return target;
}
