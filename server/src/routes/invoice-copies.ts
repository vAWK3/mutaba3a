import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { idempotent } from '../idempotency.js';
import { INVOICE_COPIES_CREATED, INVOICE_COPIES_REPLACED, INVOICE_COPIES_TURNED_OFF, INVOICE_COPIES_TURNED_ON, INVOICE_COPY_ADDRESS_ENTITY } from '../income-invoices/audit.js';
import { copiesAddressOf, newCopiesLocalPart } from '../income-invoices/copies-address.js';
import { effectiveFieldsOf } from '../income-invoices/fields.js';
import { invoiceInboxDenied, invoiceInboxGrantOnly, invoiceInboxProfileOf } from '../income-invoices/gate.js';
import type { InvoiceCopyAddressRecord, InvoiceCopyRecentEmail, JsonObject, LedgerStore, Organization } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, InvoiceCopiesSchema, InvoiceCopyEmailsSchema, SetInvoiceCopiesEnabledRequestSchema } from '../schemas.js';
import { PERSON } from './security.js';
import { errorResponses, IdempotencyHeaderSchema, validationResponse } from './shared.js';

/**
 * MUT-1297 (epic MUT-1294, ADR-458): a Business profile's address for invoice copies. Most invoicing, POS and ERP
 * systems can BCC a copy of every document they issue; mail to this address becomes To-review items in the invoice
 * inbox (email/inbound/invoice-copies.ts).
 *
 *   GET  /v1/invoice-copies                the address, whether it is on, and when mail last came (made on first read by a writer)
 *   PUT  /v1/invoice-copies/enabled        on or off; off refuses mail to it at SMTP
 *   POST /v1/invoice-copies/replace        a new address, on; the old one refuses mail for good (5 a day per profile)
 *   GET  /v1/invoice-copies/emails         Recent emails: the last 30 days, at most 20, with what each one became
 *
 * Mounted beside the inbox (hosted only, behind INVOICE_INBOX and INVOICE_COPIES), with its gate and its grant rule.
 * A separate prefix, so it never collides with /v1/income-invoices/{invoiceId}. Audits carry ids only.
 */

export const INVOICE_COPIES_PATH = '/v1/invoice-copies';
/** Recent emails' window and length (ADR-458 decision 12). */
export const RECENT_EMAILS_DAYS = 30;
export const RECENT_EMAILS_LIMIT = 20;
/** Replace's limit per profile per rolling day (decision 14). */
export const REPLACES_PER_DAY = 5;

const DAY_MS = 86_400_000;
const TAG = ['Invoice copies'];
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const errorOf = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

type WireEmail = z.infer<typeof InvoiceCopyEmailsSchema>['emails'][number];

/** What an email became, as the clients show it. "Filed" is never shown: in the app it means approved. */
export function wireOutcomeOf({ email, items }: InvoiceCopyRecentEmail): WireEmail['outcome'] {
  switch (email.outcome) {
    case 'RECEIVED':
      return 'reading';
    case 'FILED':
      return items.length > 0 && items.every((i) => i.status === 'DISCARDED' && i.discardReason === 'DUPLICATE') ? 'duplicate' : 'to_review';
    case 'DUPLICATE':
      return 'duplicate';
    case 'NO_ATTACHMENT':
      return 'no_attachment';
    case 'OVER_CAP':
      return 'held';
    case 'EXPIRED':
      return 'not_added';
    case 'NOT_ACCEPTED':
      return 'not_accepted';
  }
}

export function serializeCopyEmail(recent: InvoiceCopyRecentEmail): WireEmail {
  const { email, items } = recent;
  return {
    id: email.id,
    receivedAt: email.receivedAt.toISOString(),
    subject: email.outcome === 'NOT_ACCEPTED' ? null : email.subject,
    outcome: wireOutcomeOf(recent),
    items: items.map((r) => {
      const fields = effectiveFieldsOf(r);
      return { id: r.id, status: r.status, number: fields.number ?? null, client: fields.billedToName ?? null, duplicateOf: r.duplicateOf };
    }),
    notAdded: email.ignoredCount,
    heldUntil: email.outcome === 'OVER_CAP' && email.heldUntil ? email.heldUntil.toISOString() : null,
  };
}

export interface InvoiceCopiesRouteOptions {
  /** INVOICE_INBOX_FOR_ALL: no grant needed. */
  forAll: boolean;
}

export function invoiceCopiesRoutes(store: LedgerStore, options: InvoiceCopiesRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  // MUT-1339: the operator's deny wins over the grant and over INVOICE_INBOX_FOR_ALL.
  const denied = invoiceInboxDenied(store);
  app.use(INVOICE_COPIES_PATH, denied);
  app.use(`${INVOICE_COPIES_PATH}/*`, denied);
  if (!options.forAll) {
    const grantOnly = invoiceInboxGrantOnly(store);
    app.use(INVOICE_COPIES_PATH, grantOnly);
    app.use(`${INVOICE_COPIES_PATH}/*`, grantOnly);
  }

  function audit(c: Context<AppEnv>, action: string, addressId: string, metadata?: JsonObject) {
    const { organization, user } = sessionAuth(c);
    return store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType: INVOICE_COPY_ADDRESS_ENTITY, entityId: addressId, ...(metadata ? { metadata } : {}), requestId: c.get('requestId') });
  }

  async function view(organization: Organization, address: InvoiceCopyAddressRecord | null, now: Date): Promise<z.infer<typeof InvoiceCopiesSchema>> {
    const [newest] = await store.invoiceCopies.recent(organization.id, new Date(now.getTime() - RECENT_EMAILS_DAYS * DAY_MS), 1);
    return { address: address ? copiesAddressOf(address.localPart) : null, enabled: address?.status === 'ON', lastReceivedAt: newest?.email.receivedAt.toISOString() ?? null };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: INVOICE_COPIES_PATH,
      tags: TAG,
      summary: 'The profile\'s address for invoice copies (MUT-1297)',
      description:
        'The selected Business profile\'s copies address, `inv-` and 12 characters `@mtb3a.cloud`. The first read by a person who can write makes it, on; a reader who can\'t write sees `address: null` until then. ' +
        'Mail to it from the profile\'s invoicing system becomes To-review items in the invoice inbox (`source: "email"`). Additive since 1.317.0-mut1297.',
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      responses: { 200: json('The address', InvoiceCopiesSchema), 404: errorOf('NOT_FOUND: invoice copies are off, or the person lacks the inbox'), ...errorResponses },
    }),
    async (c) => {
      const organization = invoiceInboxProfileOf(c, false);
      const now = c.get('now')();
      let address = await store.invoiceCopies.liveAddress(organization.id);
      if (!address && sessionAuth(c).scopes.includes('payments:write')) {
        const made = await store.invoiceCopies.ensureAddress(organization.id, sessionAuth(c).user.id, newCopiesLocalPart(), now);
        address = made.address;
        if (made.created) await audit(c, INVOICE_COPIES_CREATED, address.id);
      }
      return c.json(await view(organization, address, now), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: `${INVOICE_COPIES_PATH}/enabled`,
      tags: TAG,
      summary: 'Turn the copies address on or off (MUT-1297)',
      description: 'Off: mail to the address is refused (the sending system is told it was not delivered). Idempotent; only a change is audited. Turning it on makes the caller its owner (whose inbox grant opens it). Additive since 1.317.0-mut1297.',
      security: PERSON,
      middleware: [requireScope('payments:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: SetInvoiceCopiesEnabledRequestSchema } } } },
      responses: { 200: json('The address', InvoiceCopiesSchema), 404: errorOf('NOT_FOUND'), 409: errorOf('NO_ADDRESS: GET /v1/invoice-copies makes it first'), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = invoiceInboxProfileOf(c, true);
      const now = c.get('now')();
      const { enabled } = c.req.valid('json');
      const done = await store.invoiceCopies.setEnabled(organization.id, enabled, sessionAuth(c).user.id, now);
      if (!done) throw new ApiError('NO_ADDRESS', 'This profile has no copies address yet');
      if (done.changed) await audit(c, enabled ? INVOICE_COPIES_TURNED_ON : INVOICE_COPIES_TURNED_OFF, done.address.id);
      return c.json(await view(organization, done.address, now), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${INVOICE_COPIES_PATH}/replace`,
      tags: TAG,
      summary: 'Replace the copies address (MUT-1297)',
      description:
        `A new address, on; the old one refuses mail for good and is never issued again. At most ${REPLACES_PER_DAY} a day per profile (429 RATE_LIMITED with Retry-After). ` +
        'Send an Idempotency-Key: a retry answers the same address. Additive since 1.317.0-mut1297.',
      security: PERSON,
      middleware: [requireScope('payments:write'), idempotent(store, 'invoice-copies.replace')] as const,
      request: { headers: IdempotencyHeaderSchema },
      responses: {
        200: json('The new address', InvoiceCopiesSchema),
        404: errorOf('NOT_FOUND'),
        409: errorOf('NO_ADDRESS: GET /v1/invoice-copies makes it first'),
        ...validationResponse,
        ...errorResponses,
        429: errorOf(`RATE_LIMITED: ${REPLACES_PER_DAY} replaces a day per profile; Retry-After says when`),
      },
    }),
    async (c) => {
      const organization = invoiceInboxProfileOf(c, true);
      const now = c.get('now')();
      if ((await store.invoiceCopies.replacedSince(organization.id, new Date(now.getTime() - DAY_MS))) >= REPLACES_PER_DAY) {
        const retryAfterSeconds = 3600;
        c.header('Retry-After', String(retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'This address was replaced too many times today', { retryAfterSeconds });
      }
      const done = await store.invoiceCopies.replace(organization.id, newCopiesLocalPart(), sessionAuth(c).user.id, now);
      if (!done) throw new ApiError('NO_ADDRESS', 'This profile has no copies address yet');
      await audit(c, INVOICE_COPIES_REPLACED, done.to.id, { fromId: done.from.id, toId: done.to.id });
      return c.json(await view(organization, done.to, now), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${INVOICE_COPIES_PATH}/emails`,
      tags: TAG,
      summary: 'Recent emails to the copies address (MUT-1297)',
      description: `The last ${RECENT_EMAILS_DAYS} days, newest first, at most ${RECENT_EMAILS_LIMIT}: what each email became and the items it filed. Additive since 1.317.0-mut1297.`,
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      responses: { 200: json('Recent emails', InvoiceCopyEmailsSchema), 404: errorOf('NOT_FOUND'), ...errorResponses },
    }),
    async (c) => {
      const organization = invoiceInboxProfileOf(c, false);
      const now = c.get('now')();
      const recent = await store.invoiceCopies.recent(organization.id, new Date(now.getTime() - RECENT_EMAILS_DAYS * DAY_MS), RECENT_EMAILS_LIMIT);
      return c.json({ emails: recent.map(serializeCopyEmail) }, 200);
    },
  );

  return app;
}
