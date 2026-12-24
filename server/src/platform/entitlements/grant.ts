import { randomUUID } from 'node:crypto';
import { ApiError } from '../../errors.js';
import type { AuditActorType, IntegrationProvider, LedgerStore } from '../../repositories/ports.js';
import { catalogItem, visibleTo, type CatalogItem } from './catalog.js';
import type { ItemLimits, ProfileEntitlementRecord } from './resolve.js';

/**
 * MUT-1782 (ADR-519 d6): switching a catalog item on for a profile, and ending it. A connected app does it for what it
 * sells; the operator for anything that is sold. Each touches only its own row: another seller's keeps the item on.
 */
export interface GrantActor {
  actorType: AuditActorType;
  actorId: string | null;
  requestId: string | null;
}

/** Who switches it on: a connected app, or the operator. */
export type Granter = { app: IntegrationProvider } | 'OPERATOR';

export interface GrantInput {
  organizationId: string;
  key: string;
  by: Granter;
  limits?: Readonly<Record<string, number | null>> | undefined;
  endsAt?: Date | null | undefined;
  sourceRef?: string | null | undefined;
  /** What the row keeps as `grantedBy`: a key's id, the app's service, the operator. */
  grantedBy: string;
  actor: GrantActor;
  at: Date;
}

const sourceOf = (by: Granter) => (by === 'OPERATOR' ? ({ source: 'OPERATOR', sourceProvider: null } as const) : ({ source: 'PARTNER', sourceProvider: by.app } as const));

/** The item, if this granter may touch it: 404 for a key that is not in the catalog, 403 for one it does not sell. */
function sellable(key: string, by: Granter): CatalogItem {
  const item = by === 'OPERATOR' || visibleTo(by.app, key) ? catalogItem(key) : null;
  if (!item) throw new ApiError('UNKNOWN_CATALOG_ITEM', 'There is no such item in the catalog', { key });
  // MTB3A's own items follow the plan and the owner's grants; a row for one could only say something else.
  if (item.sellers.length === 0) throw new ApiError('NOT_A_SELLER', 'This item comes with the plan and is not sold', { key });
  if (by !== 'OPERATOR' && !item.sellers.includes(by.app)) throw new ApiError('NOT_A_SELLER', 'This app does not sell this item', { key, provider: by.app });
  return item;
}

function limitsFor(item: CatalogItem, given: GrantInput['limits']): ItemLimits | null {
  if (!given || Object.keys(given).length === 0) return null;
  const unknown = Object.keys(given).filter((name) => !item.limits.includes(name));
  if (unknown.length > 0) throw new ApiError('VALIDATION_FAILED', `This item has no such limit: ${unknown.join(', ')}`, { field: 'limits', reason: 'UNKNOWN_LIMIT', limits: unknown, allowed: [...item.limits] });
  return { ...given };
}

/** `changed` false: it already stood exactly so (a retry), and nothing was written. */
export async function grantItem(store: Pick<LedgerStore, 'entitlements'>, input: GrantInput): Promise<{ row: ProfileEntitlementRecord; changed: boolean }> {
  const item = sellable(input.key, input.by);
  const limits = limitsFor(item, input.limits);
  const endsAt = input.endsAt ?? null;
  if (endsAt && endsAt <= input.at) throw new ApiError('VALIDATION_FAILED', 'endsAt must be in the future', { field: 'endsAt' });
  const id = randomUUID();
  const { source, sourceProvider } = sourceOf(input.by);
  return store.entitlements.grant({
    row: { id, organizationId: input.organizationId, key: input.key, limits, source, sourceProvider, sourceRef: input.sourceRef ?? null, startsAt: input.at, endsAt, revokedAt: null, grantedBy: input.grantedBy, createdAt: input.at },
    audit: [{ organizationId: input.organizationId, ...input.actor, action: 'entitlement.granted', entityType: 'profile_entitlement', entityId: id, metadata: { key: input.key, source, ...(sourceProvider ? { provider: sourceProvider } : {}), ...(input.sourceRef ? { sourceRef: input.sourceRef } : {}), ...(limits ? { limits: { ...limits } } : {}), endsAt: endsAt?.toISOString() ?? null } }],
  });
}

/** Ends the granter's own row. False: it had none standing. */
export async function endItem(store: Pick<LedgerStore, 'entitlements'>, input: { organizationId: string; key: string; by: Granter; actor: GrantActor; at: Date }): Promise<boolean> {
  sellable(input.key, input.by);
  const { source, sourceProvider } = sourceOf(input.by);
  return store.entitlements.end({
    organizationId: input.organizationId,
    key: input.key,
    source,
    sourceProvider,
    at: input.at,
    audit: (id) => [{ organizationId: input.organizationId, ...input.actor, action: 'entitlement.ended', entityType: 'profile_entitlement', entityId: id, metadata: { key: input.key, source, ...(sourceProvider ? { provider: sourceProvider } : {}) } }],
  });
}
