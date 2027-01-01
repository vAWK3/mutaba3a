import { ApiError } from '../../errors.js';
import { canConnectToMalafat } from '../../personal-profile.js';
import { UniqueViolation } from '../../repositories/memory.js';
import { readsEntitlementsOnly } from '../../platform/partner-apps.js';
import type { IntegrationProvider, IntegrationRecord, LedgerStore } from '../../repositories/ports.js';
import { auditActorIdOf, type ActionContext } from '../actor.js';
import { isReviewers, ReviewersBusinessError } from '../../reviewers.js';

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
    // MUT-1843 (ADR-755): Makhzan has no tenant ids of its own; it knows a business by its MTB3A profile id.
    if (readsEntitlementsOnly(provider) && input.externalTenantId !== organizationId) throw new ApiError('VALIDATION_FAILED', 'This app’s tenant id is the profile id', { field: 'externalTenantId', reason: 'TENANT_NOT_PROFILE' });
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

  /** What `disconnect` would do, with its refusals and no write (the CLI's dry run). */
  async function inspectDisconnect(organizationId: string, provider: IntegrationProvider): Promise<{ outcome: 'disconnect' | 'unchanged'; integration: IntegrationRecord }> {
    if (!readsEntitlementsOnly(provider)) throw new ApiError('CONFLICT', 'This app ends its own connection', { reason: 'DISCONNECTED_BY_APP' });
    if (!(await store.organizations.getById(organizationId))) throw new ApiError('NOT_FOUND', 'No such organization');
    const integration = await store.integrations.findByOrganizationAndProvider(organizationId, provider);
    if (!integration) throw new ApiError('NOT_FOUND', 'This profile was never connected to this app');
    // MUT-2860: the store reviewers' business stays connected.
    if (isReviewers(organizationId)) throw new ApiError('CONFLICT', new ReviewersBusinessError().message, { reason: 'REVIEWERS_BUSINESS' });
    return { outcome: integration.status === 'CONNECTED' ? 'disconnect' : 'unchanged', integration };
  }

  /**
   * MUT-1843: ends the connection of an app that has no door to end it itself. What the profile was granted stays, so
   * connecting again brings it back. Idempotent; audited once.
   */
  async function disconnect(organizationId: string, provider: IntegrationProvider, ctx: ActionContext): Promise<{ integration: IntegrationRecord; changed: boolean }> {
    const { outcome, integration } = await inspectDisconnect(organizationId, provider);
    if (outcome === 'unchanged') return { integration, changed: false };
    const ended = await store.integrations.disconnect(integration.id, ctx.at);
    await store.audit.append({
      organizationId,
      actorType: 'ADMIN',
      actorId: auditActorIdOf(ctx.actor),
      action: 'organization.partner_disconnected',
      entityType: 'integration',
      entityId: integration.id,
      metadata: { provider },
      requestId: ctx.requestId,
    });
    return { integration: ended ?? integration, changed: true };
  }

  return { connect, inspect, disconnect, inspectDisconnect };
}
