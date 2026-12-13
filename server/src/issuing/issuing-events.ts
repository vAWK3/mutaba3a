import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import type { Logger } from '../logger.js';
import { ApiError } from '../errors.js';
import { isMalafatFirm } from '../personal-profile.js';
import type { IssuedDocType } from './types.js';

/**
 * MUT-725 (epic MUT-713, ADR-513; docs/analytics/events.json `serverEvents`): the server's issuing events on a Malafat
 * firm, where Malafat itself is one of the surfaces and sends no app events. Codes only: never a number, a client, an
 * amount or a date. The API has no PostHog client yet (observability/telemetry-gate.ts), so, as `receipt_ai_read` and
 * the accountant threads' events, the sink is a structured log line with the event's name.
 */
export type IssuingSurface = 'portal' | 'phone' | 'malafat';

/** The refusals a Malafat firm's apps show (ADR-513 d3); any other refusal is not counted. */
export const COUNTED_REFUSALS = ['TWO_STEP_REQUIRED', 'ISSUING_SETUP_INCOMPLETE', 'HAS_DOCUMENT', 'ROLE', 'MANAGED_IN_MALAFAT', 'MATTER_REQUIRED', 'PROJECT_CUSTOMER_MISMATCH', 'CUSTOMER_TAX_ID_REQUIRED'] as const;
export type IssuingRefusalReason = (typeof COUNTED_REFUSALS)[number];

export interface IssuingEvents {
  issued(event: { doc_type: Lowercase<IssuedDocType>; surface: IssuingSurface; managed_by: 'malafat' }): void;
  refused(event: { reason: Lowercase<IssuingRefusalReason>; surface: IssuingSurface }): void;
  /** MUT-726: a change to a managed firm's invoicing setup (made from Malafat). */
  setupChanged(event: { managed_by: 'malafat'; field: SetupChangeField }): void;
  /** MUT-1739: Malafat asked for a link to open a document's PDF. */
  opened(event: { doc_type: Lowercase<IssuedDocType>; surface: IssuingSurface }): void;
  /** MUT-1740: Malafat pushed a brand pack that changed something. */
  brandSynced(event: { field_count: number; images_changed: boolean }): void;
}

/** MUT-726: what part of the setup changed. */
export type SetupChangeField = 'details' | 'defaults' | 'numbering' | 'starting_numbers' | 'tax_authority';

export function loggedIssuingEvents(logger: Pick<Logger, 'info'>): IssuingEvents {
  return {
    issued: (e) => logger.info({ event: 'firm_document_issued', ...e }, 'firm_document_issued'),
    refused: (e) => logger.info({ event: 'issuing_refused', ...e }, 'issuing_refused'),
    setupChanged: (e) => logger.info({ event: 'issuing_setup_changed', ...e }, 'issuing_setup_changed'),
    opened: (e) => logger.info({ event: 'firm_document_opened', ...e }, 'firm_document_opened'),
    brandSynced: (e) => logger.info({ event: 'firm_brand_synced', ...e }, 'firm_brand_synced'),
  };
}

export const SILENT_ISSUING_EVENTS: IssuingEvents = { issued: () => {}, refused: () => {}, setupChanged: () => {}, opened: () => {}, brandSynced: () => {} };

/** Which app the call came from: Malafat acting as the person, the phone's device session, else the portal. */
export function surfaceOf(auth: { via: unknown; session: { kind: string } | null }): IssuingSurface {
  if (auth.via) return 'malafat';
  return auth.session?.kind === 'device' ? 'phone' : 'portal';
}

/** The counted reason of a refusal, if it is one: `details.reason`, or MUT-710's two-step refusal. */
export function refusalReasonOf(error: unknown): IssuingRefusalReason | null {
  if (!(error instanceof ApiError)) return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' && (COUNTED_REFUSALS as readonly string[]).includes(reason) ? (reason as IssuingRefusalReason) : null;
}

/**
 * Middleware for the issuing paths: after the handler, a counted refusal on a Malafat firm (while MALAFAT_FIRM_ISSUING
 * is on) sends `issuing_refused`. Reads `c.error`, so it never changes the response.
 */
export function countIssuingRefusals(events: IssuingEvents) {
  return async (c: Context<AppEnv>, next: () => Promise<void>) => {
    await next();
    if (!c.error || !c.get('malafatFirmIssuing')) return;
    const reason = refusalReasonOf(c.error);
    const auth = c.get('auth');
    if (!reason || !auth || auth.kind !== 'session' || !isMalafatFirm(auth.organization)) return;
    events.refused({ reason: reason.toLowerCase() as Lowercase<IssuingRefusalReason>, surface: surfaceOf(auth) });
  };
}
