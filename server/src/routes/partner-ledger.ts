import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { receiveEvent } from '../general-ledger/partner-events/post.js';
import { LEDGER_EVENT_PAYLOADS, LedgerEventInputSchema, LedgerEventReceivedSchema, LedgerEventStatusSchema } from '../general-ledger/partner-events/schemas.js';
import { eventTypeOf, RESERVED_EVENT_TYPES, type PartnerEventKind } from '../general-ledger/partner-events/types.js';
import type { PartnerLedgerEvent } from '../general-ledger/partner-events/records.js';
import { requestFingerprint, requireKey } from '../idempotency.js';
import { partnerLedgerCaller, type PartnerCaller, type PartnerDoorOptions } from '../platform/partner-door.js';
import type { AuditActorType } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../schemas.js';

/**
 * MUT-1290 (epic MUT-1277, ADR-565): partner apps and the books.
 *
 *   POST /partner/v1/{provider}/profiles/{profileId}/ledger/events             ledger:post   a business event, by its own id
 *   GET  /partner/v1/{provider}/profiles/{profileId}/ledger/events/{eventId}   ledger:post   what became of it
 *
 * The routes check the credential themselves (platform/partner-door.ts); app.ts keeps the plain service-token door off
 * them. GENERAL_LEDGER off: 404 before any credential is read.
 */
const BASE = '/partner/v1/{provider}/profiles/{profileId}/ledger';
export const PARTNER_LEDGER_PATTERN = /^\/partner\/v1\/[^/]+\/profiles\/[^/]+\/ledger(\/|$)/;
const EVENTS = `${BASE}/events`;
const EVENT = `${EVENTS}/{eventId}`;
const keyOf = (method: string, path: string) => `${method} ${path.replace(/\{([^}]+)\}/g, ':$1')}`;
export const PARTNER_LEDGER_ENDPOINTS: ReadonlySet<string> = new Set([keyOf('POST', EVENTS), keyOf('GET', EVENT)]);

const Params = z.object({
  provider: IntegrationProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }),
  profileId: z.string().uuid().openapi({ param: { name: 'profileId', in: 'path' }, description: 'The MTB3A profile the app maps its tenant to.' }),
});
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const jsonResponse = <T extends z.ZodTypeAny>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const SECURITY = [{ serviceToken: [] }, { apiKey: [] }, { issuingDevice: [] }];
const DOOR_ERRORS = {
  401: errorResponse('UNAUTHENTICATED, SERVICE_UNAUTHORIZED, or a key or device token that does not verify'),
  403: errorResponse('INSUFFICIENT_SCOPE; PRINCIPAL_NOT_ACCEPTED: a person’s token'),
  404: errorResponse('Not connected to this app, not a business profile, its books are not open, or off on this server'),
  503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED'),
};
const SINCE = ' MUT-1290 (ADR-565). Since 1.542.0-mut1290.';

export interface PartnerLedgerOptions extends PartnerDoorOptions {
  /** MUT-1783: sends the change to the app at once, best effort. Null while PARTNER_WEBHOOKS is off. */
  announce: ((organizationId: string) => void) | null;
}

const AUDIT_ACTOR: Record<PartnerCaller['kind'], AuditActorType> = { service: 'SYSTEM', apiKey: 'API_KEY', device: 'DEVICE' };
const received = ({ id, eventId, answer }: PartnerLedgerEvent) => ({ id, eventId, ...answer, reason: answer.status === 'held' ? ('UNMAPPED_ROLE' as const) : null });

export function partnerLedgerRoutes(options: PartnerLedgerOptions): OpenAPIHono<AppEnv> {
  const { store } = options;
  const app = new OpenAPIHono<AppEnv>();
  const tags = ['Partner apps'];
  for (const [name, schema] of LEDGER_EVENT_PAYLOADS) app.openAPIRegistry.register(name, schema);

  app.openapi(
    createRoute({
      method: 'post',
      path: EVENTS,
      tags,
      summary: 'Post a business event into a connected profile’s books',
      description:
        'The app says what happened; MTB3A decides the accounts, and the accountant may map each part elsewhere. Never an account, a debit or a credit. Scope `ledger:post`: the app’s service token (any profile connected to it), the profile’s API key, or a device paired with that scope.\n\n' +
        '`Idempotency-Key` is the event’s own id, for ever: sent again with the same body it gets the first answer (`Idempotent-Replayed: true`), with another body 422. A refusal is not remembered, so after the reason is gone the same event may be sent again.\n\n' +
        '201: posted. 202: kept, and it posts by itself once the accountant maps the parts in `roles`; do not send it again. To correct an event, send a new one with `supersedes`. Status changes are in GET /partner/v1/{provider}/events as `ledger_event.posted`, `ledger_event.held` and `ledger_event.reversed`.' +
        SINCE,
      security: SECURITY,
      request: {
        params: Params,
        headers: z.object({ 'idempotency-key': z.string().min(8).max(128).openapi({ description: 'The event’s id in the app: 8–128 characters of [A-Za-z0-9_-:.].' }) }),
        body: { required: true, content: { 'application/json': { schema: LedgerEventInputSchema } } },
      },
      responses: {
        201: jsonResponse('Posted', LedgerEventReceivedSchema),
        202: jsonResponse('Held until the accountant maps it', LedgerEventReceivedSchema),
        ...DOOR_ERRORS,
        409: errorResponse('PERIOD_CLOSED: the month is closed (details.month); CONFLICT reason ALREADY_SUPERSEDED (details.eventId is the later event)'),
        422: errorResponse('EVENT_TYPE_NOT_ENABLED; IDEMPOTENCY_KEY_REUSED; VALIDATION_FAILED, details.reason TENDERS_DIFFER, VAT_ON_ZERO_RATE, ACQUIRER_NOT_CARD, SETTLEMENT_DIFFERS, GROSS_DIFFERS, KIND_REPEATED, LABEL_NOT_TAKEN, NO_RATE, UNKNOWN_EVENT or OTHER_TYPE'),
      },
    }),
    async (c) => {
      const { provider, profileId } = c.req.valid('param');
      const caller = await partnerLedgerCaller(c, options, provider, profileId, 'ledger:post');
      const eventId = requireKey(c, 'a ledger event');
      const body = c.req.valid('json');
      if ((RESERVED_EVENT_TYPES as readonly string[]).includes(body.type)) throw new ApiError('EVENT_TYPE_NOT_ENABLED', 'This event type is not taken yet', { type: body.type });
      const type = body.type as PartnerEventKind;
      // ADR-393: a payroll run is totals only, and a label is free text.
      if (type === 'payroll.run_summary' && body.reference.label !== undefined) throw new ApiError('VALIDATION_FAILED', 'A payroll run takes no label', { field: 'reference.label', reason: 'LABEL_NOT_TAKEN' });
      const payload = eventTypeOf(type).schema.safeParse(body.payload);
      if (!payload.success) throw new ApiError('VALIDATION_FAILED', 'The payload does not fit its type', { field: 'payload', issues: payload.error.issues.slice(0, 20).map((i) => ({ path: ['payload', ...i.path].join('.'), message: i.message })) });

      const at = c.get('now')();
      const { event, replayed } = await store.generalLedger.partner(profileId, (tx) =>
        receiveEvent(tx, {
          organizationId: profileId, provider, eventId, type, schemaVersion: body.schemaVersion, occurredOn: body.occurredOn, currency: body.currency,
          externalId: body.reference.externalId, label: body.reference.label ?? null, branchKey: body.dimensions?.branchKey ?? null, deviceKey: body.dimensions?.deviceKey ?? null,
          payload: payload.data, fingerprint: requestFingerprint('POST', c.req.path, JSON.stringify(body)), supersedes: body.supersedes ?? null, credential: caller.kind, credentialId: caller.credentialId,
        }, at),
      );
      if (replayed) c.header('Idempotent-Replayed', 'true');
      else {
        const { status } = event.answer;
        await store.audit.append({ organizationId: profileId, actorType: AUDIT_ACTOR[caller.kind], actorId: caller.credentialId, action: 'general_ledger.partner_event_received', entityType: 'gl_partner_event', entityId: event.id, metadata: { provider, type, status }, requestId: c.get('requestId') });
        c.get('serverEventSink').emit('gl_partner_event_received', { provider: provider.toLowerCase(), type: type.replace('.', '_'), status });
        options.announce?.(profileId);
      }
      return event.answer.status === 'posted' ? c.json(received(event), 201) : c.json(received(event), 202);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: EVENT,
      tags,
      summary: 'What became of a posted business event',
      description: `Its status now, by the app’s own event id. Scope \`ledger:post\`; only events this app posted.${SINCE}`,
      security: SECURITY,
      request: { params: Params.extend({ eventId: z.string().min(8).max(128).openapi({ param: { name: 'eventId', in: 'path' } }) }) },
      responses: { 200: jsonResponse('The event', LedgerEventStatusSchema), ...DOOR_ERRORS },
    }),
    async (c) => {
      const { provider, profileId, eventId } = c.req.valid('param');
      await partnerLedgerCaller(c, options, provider, profileId, 'ledger:post');
      const event = await store.generalLedger.partner(profileId, (tx) => tx.event(profileId, provider, eventId));
      if (!event) throw new ApiError('NOT_FOUND', 'Not found');
      const entry = event.entryId ? await store.generalLedger.getEntry(profileId, event.entryId) : null;
      const { id, type, occurredOn, heldRoles, version, receivedAt } = event;
      return c.json(
        { id, eventId, status: event.status.toLowerCase() as 'posted' | 'held' | 'reversed', entryNumber: entry?.number ?? null, entryDate: entry?.entryDate ?? null, reason: event.status === 'HELD' ? ('UNMAPPED_ROLE' as const) : null, roles: heldRoles, type, occurredOn, version, receivedAt: receivedAt.toISOString() },
        200,
      );
    },
  );

  return app;
}
