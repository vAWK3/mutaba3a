import { ApiError } from '../../errors.js';
import { canConnectToMalafat } from '../../personal-profile.js';
import { UniqueViolation } from '../../repositories/memory.js';
import type { IntegrationProvider, IntegrationRecord, LedgerStore } from '../../repositories/ports.js';
import { auditActorIdOf, type ActionContext } from '../actor.js';

/**
 * MUT-1881 (ADR-543, ADR-514 d1): the operator connects a profile to a partner app's tenant (Mthool first; Sader's
 * firm to Malafat and Mthool). The service connection a partner's key would otherwise bind itself: no key is involved,
 * so the row has no `connectedByApiKeyId`. Delegated OAuth for the tenant is the separate per-firm switch
 * (malafatDelegation.ts). Idempotent for the same tenant; audited as the operator.
 */
export function partnerConnectionActions({ store }: { store: LedgerStore }) {
  /**
   * What `connect` would do, with every refusal it would make and no write: the operator's CLI dry run reads this, so the
   * script and the route can never disagree about a refusal.
   */
  async function inspect(
    organizationId: string,
    provider: IntegrationProvider,
    input: { externalTenantId: string },
  ): Promise<{ outcome: 'connect' | 'reconnect' | 'unchanged'; integration: IntegrationRecord | null }> {
    const organization = await store.organizations.getById(organizationId);
    if (!organization) throw new ApiError('NOT_FOUND', 'No such organization');
    const existing = await store.integrations.findByOrganizationAndProvider(organizationId, provider);
    if (existing?.status === 'CONNECTED') {
      if (existing.externalTenantId !== input.externalTenantId) {
        throw new ApiError('ORGANIZATION_MISMATCH', 'This profile is already connected to a different tenant', { connectedTenantId: existing.externalTenantId });
      }
      return { outcome: 'unchanged', integration: existing };
    }
    if (!existing && !canConnectToMalafat(organization)) throw new ApiError('CONFLICT', 'A Personal profile cannot be connected to a partner app', { reason: 'PERSONAL_PROFILE' });
    const takenBy = await store.integrations.findByProviderAndTenant(provider, input.externalTenantId);
    if (takenBy && takenBy.organizationId !== organizationId && takenBy.status === 'CONNECTED') {
      throw new ApiError('ORGANIZATION_MISMATCH', 'This tenant is already connected to another organization');
    }
    return { outcome: existing ? 'reconnect' : 'connect', integration: existing };
  }

  async function connect(
    organizationId: string,
    provider: IntegrationProvider,
    input: { externalTenantId: string; displayName: string },
    ctx: ActionContext,
  ): Promise<{ integration: IntegrationRecord; created: boolean }> {
    const { outcome, integration: existing } = await inspect(organizationId, provider, input);
    if (outcome === 'unchanged') return { integration: existing!, created: false };
    let integration: IntegrationRecord;
    try {
      integration = await store.integrations.connect({ organizationId, provider, externalTenantId: input.externalTenantId, displayName: input.displayName, connectedByApiKeyId: null, at: ctx.at });
    } catch (err) {
      if (err instanceof UniqueViolation) throw new ApiError('ORGANIZATION_MISMATCH', 'This tenant is already connected to another organization');
      throw err;
    }
    await store.audit.append({
      organizationId,
      actorType: 'ADMIN',
      actorId: auditActorIdOf(ctx.actor),
      action: existing ? 'organization.partner_reconnected' : 'organization.partner_connected',
      entityType: 'integration',
      entityId: integration.id,
      metadata: { provider },
      requestId: ctx.requestId,
    });
    return { integration, created: !existing };
  }

  return { connect, inspect };
}
