import { ApiError } from '../../errors.js';
import { readsEntitlementsOnly } from '../../platform/partner-apps.js';
import type { IntegrationProvider, LedgerStore } from '../../repositories/ports.js';
import { auditActorIdOf, type ActionContext } from '../actor.js';

/**
 * MUT-593 (ADR-254 D10): the operator's per-firm switch for Malafat acting as each person. Only a profile Malafat
 * feeds (a CONNECTED integration) has one. Off ends every delegated grant for the firm's tenant in the same
 * transaction, so switching it on again revives nothing; each person reconnects from Malafat.
 */
export function malafatDelegationActions({ store }: { store: LedgerStore }) {
  async function set(organizationId: string, enabled: boolean, ctx: ActionContext, returnHosts?: readonly string[], provider: IntegrationProvider = 'MALAFAT') {
    // MUT-1843: no person's token is made for an app that only reads.
    if (readsEntitlementsOnly(provider)) throw new ApiError('CONFLICT', 'This app takes no delegated access', { reason: 'NO_DELEGATION' });
    const integration = await store.integrations.findByOrganizationAndProvider(organizationId, provider);
    if (!integration || integration.status !== 'CONNECTED') {
      if (!(await store.organizations.getById(organizationId))) throw new ApiError('NOT_FOUND', 'No such organization');
      throw new ApiError('CONFLICT', 'Only a profile the partner app feeds can let it act for its members', { reason: provider === 'MALAFAT' ? 'NOT_MALAFAT_FED' : 'NOT_PARTNER_CONNECTED' });
    }
    const actorId = auditActorIdOf(ctx.actor);
    const result = await store.integrations.setDelegation({
      id: integration.id,
      enabled,
      by: actorId,
      at: ctx.at,
      audit: [
        {
          organizationId,
          actorType: 'ADMIN',
          actorId,
          action: provider === 'MALAFAT' ? (enabled ? 'organization.malafat_delegation_enabled' : 'organization.malafat_delegation_disabled') : enabled ? 'organization.partner_delegation_enabled' : 'organization.partner_delegation_disabled',
          entityType: 'organization',
          entityId: organizationId,
          metadata: { tenantId: integration.externalTenantId, provider },
          requestId: ctx.requestId,
        },
      ],
    });
    if (!result) throw new ApiError('NOT_FOUND', 'No such organization');
    // MUT-726 (ADR-513 d5): the origins a Tax Authority connect from Malafat may return to (https only).
    let hosts = result.integration.returnHosts;
    if (returnHosts) {
      hosts = [...new Set(returnHosts.map(httpsOriginOf))];
      const audit = [{ organizationId, actorType: 'ADMIN' as const, actorId, action: 'organization.malafat_return_hosts_set', entityType: 'organization', entityId: organizationId, metadata: { hosts }, requestId: ctx.requestId }];
      await store.integrations.setReturnHosts({ id: integration.id, hosts, at: ctx.at, audit });
    }
    return {
      organizationId,
      tenantId: result.integration.externalTenantId,
      delegationEnabledAt: result.integration.delegationEnabledAt?.toISOString() ?? null,
      grantsRevoked: result.grantsRevoked,
      returnHosts: hosts,
    };
  }

  return { set };
}

/** An https origin, or 422: a return address names a host, never a path. */
function httpsOriginOf(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ApiError('VALIDATION_FAILED', 'A return host is an https origin', { field: 'returnHosts' });
  }
  if (url.protocol !== 'https:') throw new ApiError('VALIDATION_FAILED', 'A return host is an https origin', { field: 'returnHosts' });
  return url.origin;
}
