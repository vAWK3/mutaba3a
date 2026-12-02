import { z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { decodeCursor, encodeCursor } from '../pagination.js';
import type { ExternalEntityType, ExternalReferenceRecord, IntegrationProvider, LedgerStore, PageCursor, PageRequest, UserLocale } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/** Responses every authenticated route can produce. */
export const errorResponses = {
  401: { description: 'Missing, malformed, unknown, revoked, expired or wrong-environment key', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
  403: { description: 'Key lacks the required scope', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
  429: { description: 'Rate limited', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
} as const;

export const conflictResponse = {
  409: { description: 'Conflict; `details.reason` says which (see the API description)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
} as const;

export const validationResponse = {
  422: { description: 'Validation or idempotency-key failure', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
} as const;

export const notFoundResponse = {
  404: { description: 'No such entity in this organization', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
} as const;

export const IdempotencyHeaderSchema = z.object({
  'idempotency-key': z.string().min(8).max(128).openapi({ description: 'Client-generated key, unique per operation attempt (plan §14.2).' }),
});

/**
 * MUT-464: the language a session request reads in — the first Arabic, English or Hebrew tag (`iw`, the old Hebrew code, counts as `he`) of `Accept-Language` by quality
 * (the portal sends its UI language), else the account's locale. Sets `Content-Language` and `Vary` on the response.
 */
export function requestLanguage(c: Context<AppEnv>): UserLocale {
  c.header('Vary', 'Accept-Language', { append: true });
  const lang = preferredLanguage(c.req.header('accept-language')) ?? sessionAuth(c).user.locale;
  c.header('Content-Language', lang);
  return lang;
}

export function preferredLanguage(header: string | undefined): UserLocale | null {
  if (!header) return null;
  const tags = header
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find((v) => v !== undefined);
      const primary = tag.trim().toLowerCase().split('-')[0];
      return { primary: primary === 'iw' ? 'he' : primary, q: q === undefined ? 1 : Number(q), index };
    })
    .filter((t) => t.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  const match = tags.find((t) => t.primary === 'ar' || t.primary === 'en' || t.primary === 'he');
  return match ? (match.primary as UserLocale) : null;
}

/** External references and imports need a CONNECTED integration for the provider. */
export async function requireConnectedIntegration(store: LedgerStore, organizationId: string, provider: IntegrationProvider): Promise<void> {
  const integration = await store.integrations.findByOrganizationAndProvider(organizationId, provider);
  if (!integration || integration.status !== 'CONNECTED') {
    throw new ApiError('CONFLICT', `No connected ${provider} integration; bind the tenant first (POST /v1/integration/bind)`, {
      reason: 'INTEGRATION_NOT_CONNECTED',
      provider,
    });
  }
}

export function toPageRequest(query: { limit: number; cursor?: string | undefined }): PageRequest {
  return { limit: query.limit, cursor: query.cursor ? decodeCursor(query.cursor) : null };
}

export function encodeNextCursor(cursor: PageCursor | null): string | null {
  return cursor ? encodeCursor(cursor) : null;
}

/**
 * Where a dated, newest-first ledger page starts (MUT-91): after `cursor`, or
 * AT `anchor` (inclusive) so a client can land on a record it just saved. The
 * anchor is read through the tenant-scoped getter, so another organization's id
 * is a plain 404, the same answer as an unknown one.
 */
export async function ledgerPageStart<C extends { occurredOn: string; id: string; inclusive?: boolean }>(
  query: { cursor?: string | undefined; anchor?: string | undefined },
  decode: (encoded: string) => C,
  loadAnchor: (id: string) => Promise<{ occurredOn: string; id: string } | null>,
  notFoundMessage: string,
): Promise<C | null> {
  if (query.anchor && query.cursor) throw new ApiError('VALIDATION_FAILED', 'anchor and cursor cannot be combined', { field: 'anchor' });
  if (query.anchor) {
    const record = await loadAnchor(query.anchor);
    // A reason, so a client can tell a stale anchor from a removed profile (both 404) and just drop it.
    if (!record) throw new ApiError('NOT_FOUND', notFoundMessage, { field: 'anchor', reason: 'ANCHOR_NOT_FOUND' });
    return { occurredOn: record.occurredOn, id: record.id, inclusive: true } as C;
  }
  return query.cursor ? decode(query.cursor) : null;
}

/** One lookup for a whole page: entity id → its reference (if any). */
export async function referencesByEntity(
  store: LedgerStore,
  organizationId: string,
  entityType: ExternalEntityType,
  entityIds: string[],
): Promise<Map<string, ExternalReferenceRecord>> {
  if (entityIds.length === 0) return new Map();
  const refs = await store.externalReferences.findByEntities(organizationId, entityType, entityIds);
  return new Map(refs.map((r) => [r.entityId, r]));
}

export function versionMismatch(currentVersion: number): ApiError {
  return new ApiError('CONFLICT', 'The entity changed since you read it; re-read and retry with the current version', {
    reason: 'VERSION_MISMATCH',
    currentVersion,
  });
}
