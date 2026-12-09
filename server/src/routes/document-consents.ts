import { createRoute, type OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { idempotent } from '../idempotency.js';
import { currentConsent, normalizeContact, type NormalizedContact } from '../issuing/consent.js';
import { DEFAULT_COUNTRY } from '../issuing/jurisdictions.js';
import type { DigitalConsentInput, DigitalConsentRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { DigitalConsentQuerySchema, DigitalConsentSchema, DigitalConsentsSchema, RecordDigitalConsentRequestSchema, type InlineConsentSchema } from '../schemas.js';
import { PERSON_OR_MALAFAT } from './security.js';
import { errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-1184 (§18ב, ADR-D of epic MUT-1175): the digital-document consent log. One row per statement, never updated or
 * deleted (a trigger); withdrawing is a new row. Kept per contact (an E.164 phone or a lowercased email), so a walk-in
 * buyer's consent needs no customer and a client's own consent counts when the recipient matches it.
 */
export interface ConsentRouteDeps {
  store: LedgerStore;
  /** The issuing profile of the caller: `settings` = owners only, `read` = any who may read issuing. */
  issuingProfile: (c: Context<AppEnv>, access: 'settings' | 'read') => Promise<Organization>;
}

const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
type ContactInput = { phone: string } | { email: string };
type InlineConsent = z.infer<typeof InlineConsentSchema>;

/** The profile's country decides how a local phone number reads (the issuer's, else the default). */
export async function contactOf(store: LedgerStore, organizationId: string, input: ContactInput): Promise<NormalizedContact> {
  const issuer = await store.issuing.getIssuer(organizationId);
  const contact = normalizeContact(input, issuer?.country ?? DEFAULT_COUNTRY);
  if (!contact) throw new ApiError('VALIDATION_FAILED', 'That is not a valid phone number or email', { field: 'recipient', reason: 'CONTACT_INVALID' });
  return contact;
}

/** The consent row to write: `givenAt` defaults to now and may not be in the future. */
export function consentInputOf(
  statement: Pick<InlineConsent, 'givenAt' | 'method' | 'wordingVersion' | 'source'>,
  contact: NormalizedContact,
  fields: { state: 'GIVEN' | 'WITHDRAWN'; customerId: string | null; userId: string; requestKey: string },
  now: Date,
): DigitalConsentInput {
  const givenAt = statement.givenAt ? new Date(statement.givenAt) : now;
  if (givenAt.getTime() > now.getTime()) throw new ApiError('VALIDATION_FAILED', 'The consent date is in the future', { field: 'givenAt', reason: 'GIVEN_AT_IN_FUTURE' });
  return { customerId: fields.customerId, contactKind: contact.kind, contact: contact.contact, state: fields.state, givenAt, method: statement.method, wordingVersion: statement.wordingVersion, source: statement.source, recordedByUserId: fields.userId, requestKey: fields.requestKey };
}

const serialize = (r: DigitalConsentRecord) => ({ id: r.id, customerId: r.customerId, contactKind: r.contactKind, contact: r.contact, state: r.state, givenAt: r.givenAt.toISOString(), recordedAt: r.recordedAt.toISOString(), method: r.method, wordingVersion: r.wordingVersion, source: r.source });

export function registerDocumentConsentRoutes(app: OpenAPIHono<AppEnv>, deps: ConsentRouteDeps): void {
  const { store } = deps;
  const tags = ['Issuing'];

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issuing/document-consents',
      tags,
      summary: 'Record a customer\'s consent to receive documents digitally (or its withdrawal)',
      description:
        'MUT-1184 (§18ב). Append-only: withdrawing is a new row. The contact is normalized (an Israeli phone to E.164, an email lowercased), 422 CONTACT_INVALID otherwise. `givenAt` defaults to now and may not be in the future. The same Idempotency-Key replays the first row. Owners and co-owners. Additive since 1.345.0-mut1184.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write'), idempotent(store, 'document_consent.record')] as const,
      request: { headers: IdempotencyHeaderSchema, body: { required: true as const, content: { 'application/json': { schema: RecordDigitalConsentRequestSchema } } } },
      responses: { 201: json('Recorded', DigitalConsentSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await deps.issuingProfile(c, 'settings');
      const { user } = sessionAuth(c);
      const body = c.req.valid('json');
      const contact = await contactOf(store, organization.id, body.contact);
      if (body.customerId && !(await store.customers.getById(organization.id, body.customerId))) throw new ApiError('NOT_FOUND', 'No such customer');
      const now = c.get('now')();
      const input = consentInputOf(body, contact, { state: body.state, customerId: body.customerId ?? null, userId: user.id, requestKey: c.req.valid('header')['idempotency-key'] }, now);
      const { record } = await store.issuing.recordConsent(organization.id, input, now);
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: body.state === 'GIVEN' ? 'document_consent.recorded' : 'document_consent.withdrawn', entityType: 'document_consent', entityId: record.id, metadata: { contactKind: contact.kind, method: body.method }, requestId: c.get('requestId') });
      return c.json(serialize(record), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/document-consents',
      tags,
      summary: 'Digital-document consents of a contact or a customer',
      description: 'Pass `phone`, `email` or `customerId`. Each contact comes back with its current state (its latest row) and its history, oldest first. Additive since 1.345.0-mut1184.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: DigitalConsentQuerySchema },
      responses: { 200: json('The contacts', DigitalConsentsSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await deps.issuingProfile(c, 'read');
      const q = c.req.valid('query');
      const picked = [q.phone, q.email, q.customerId].filter((v) => v !== undefined).length;
      if (picked !== 1) throw new ApiError('VALIDATION_FAILED', 'Pass exactly one of phone, email or customerId', { field: 'query', reason: 'ONE_FILTER' });
      const rows = q.customerId
        ? await store.issuing.consentHistory(organization.id, { customerId: q.customerId })
        : await store.issuing.consentHistory(organization.id, await contactOf(store, organization.id, q.phone !== undefined ? { phone: q.phone } : { email: q.email! }).then((k) => ({ contactKind: k.kind, contact: k.contact })));
      const byContact = new Map<string, DigitalConsentRecord[]>();
      for (const r of rows) byContact.set(`${r.contactKind}:${r.contact}`, [...(byContact.get(`${r.contactKind}:${r.contact}`) ?? []), r]);
      // A customer's rows name contacts whose later rows may carry no customer: read each contact's whole history.
      const contacts = [];
      for (const list of byContact.values()) {
        const first = list[0]!;
        const history = q.customerId ? await store.issuing.consentHistory(organization.id, { contactKind: first.contactKind, contact: first.contact }) : list;
        contacts.push({ contactKind: first.contactKind, contact: first.contact, current: serialize(currentConsent(history)!), history: history.map(serialize) });
      }
      return c.json({ contacts }, 200);
    },
  );
}
