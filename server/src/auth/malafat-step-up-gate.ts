import type { Context, MiddlewareHandler } from 'hono';
import { matchedRoutes } from 'hono/route';
import type { IntegrationProvider, LedgerStore } from '../repositories/ports.js';
import type { DelegatedVia } from './delegation.js';
import { requiredScopeOf, type AppEnv } from './middleware.js';
import { STEP_UP_HEADER, stepUpRefused, verifyMalafatStepUp } from './malafat-step-up.js';

/**
 * MUT-1738 (ADR-513 d3): a delegated call (Malafat acting as the person) that changes anything in issuing carries a
 * fresh, single-use step-up assertion. Checked once per request, before idempotency (each retry needs a new
 * assertion), and never relaxed by TWO_FACTOR_ISSUING_GATE_ENABLED. Sets `stepUp` for the audit rows.
 */
export async function assertDelegatedStepUp(c: Context<AppEnv>, store: Pick<LedgerStore, 'integrations' | 'stepUp'>): Promise<void> {
  if (c.get('stepUp')) return;
  const auth = c.get('auth');
  if (!auth || auth.kind !== 'session' || !auth.via) throw stepUpRefused('not_delegated');
  await assertPartnerStepUp(c, store, { provider: 'MALAFAT', via: auth.via, userId: auth.user.id });
}

/**
 * MUT-1970 (ADR-557): the same proof for a partner app's delegated call outside /v1 (the business identity write), from
 * the app named in the path: its connection's registered step-up keys, single-use `jti`. Sets `stepUp`.
 */
export async function assertPartnerStepUp(c: Context<AppEnv>, store: Pick<LedgerStore, 'integrations' | 'stepUp'>, who: { provider: IntegrationProvider; via: DelegatedVia; userId: string }): Promise<void> {
  if (c.get('stepUp')) return;
  const now = c.get('now')();
  const integration = await store.integrations.findByProviderAndTenant(who.provider, who.via.tenantId);
  if (!integration) throw stepUpRefused('unknown_key');
  const keys = await store.stepUp.usableKeys(integration.id, now);
  const proof = await verifyMalafatStepUp(c.req.header(STEP_UP_HEADER), { via: who.via, userId: who.userId, now, keys });
  if (!(await store.stepUp.claimJti({ integrationId: integration.id, jti: proof.jti, expiresAt: proof.forgetAt, now }))) throw stepUpRefused('replay');
  c.set('stepUp', { amr: proof.amr });
}

/**
 * For the issuing paths: a delegated call to a route that needs `issuing:write` must pass `assertDelegatedStepUp`.
 * Off (MALAFAT_FIRM_ISSUING) it does nothing, so the gate's 404 stands. Reads and previews need no assertion.
 */
export function delegatedIssuingStepUp(store: Pick<LedgerStore, 'integrations' | 'stepUp'>): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const auth = c.get('auth');
    if (!c.get('malafatFirmIssuing') || !auth || auth.kind !== 'session' || !auth.via) return next();
    // Only the route that answers, the first registered with a scope: `{documentId}/pdf` also matches `preview/pdf` (MUT-2732).
    if (matchedRoutes(c).map((r) => requiredScopeOf(r.handler)).find(Boolean) === 'issuing:write') await assertDelegatedStepUp(c, store);
    return next();
  };
}
