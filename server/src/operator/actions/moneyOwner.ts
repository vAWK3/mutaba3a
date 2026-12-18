import { ApiError } from '../../errors.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { auditActorIdOf, type ActionContext } from '../actor.js';

/**
 * MUT-1899 (ADR-649 d7): the operator's per-profile switch "MTB3A owns the money". Only a profile Malafat feeds (a
 * CONNECTED integration) has one. On, the profile's writer of record is not Malafat and the money guards open; members
 * stay Malafat's. Off returns the profile to Malafat's ledger rules. Audited, one row per change.
 */
export function moneyOwnerActions({ store }: { store: LedgerStore }) {
  async function set(organizationId: string, enabled: boolean, ctx: ActionContext) {
    const integration = await store.integrations.findByOrganizationAndProvider(organizationId, 'MALAFAT');
    if (!integration || integration.status !== 'CONNECTED') {
      if (!(await store.organizations.getById(organizationId))) throw new ApiError('NOT_FOUND', 'No such organization');
      throw new ApiError('CONFLICT', 'Only a profile Malafat feeds has a money owner to switch', { reason: 'NOT_MALAFAT_FED' });
    }
    const actorId = auditActorIdOf(ctx.actor);
    const organization = await store.organizations.setMoneyOwnerMtb3a({
      id: organizationId,
      enabled,
      at: ctx.at,
      audit: [
        {
          organizationId,
          actorType: 'ADMIN',
          actorId,
          action: enabled ? 'organization.money_owner_enabled' : 'organization.money_owner_disabled',
          entityType: 'organization',
          entityId: organizationId,
          metadata: { tenantId: integration.externalTenantId },
          requestId: ctx.requestId,
        },
      ],
    });
    if (!organization) throw new ApiError('NOT_FOUND', 'No such organization');
    return { organizationId, tenantId: integration.externalTenantId, moneyOwnerMtb3aAt: organization.moneyOwnerMtb3aAt?.toISOString() ?? null };
  }
  return { set };
}
