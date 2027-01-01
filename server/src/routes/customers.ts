import type { Context } from 'hono';
import type { ServerEvents } from '../analytics/server-events.js';
import { endArchivedCollections } from '../collections/sequences.js';
import { featureOn } from '../feature-grants.js';
import { remindedFieldOf } from '../reminders/customer-reminder.js';
import { isCountryCode } from '../countries.js';
import { isForeignCustomer } from '../issuing/export.js';
import { officeWriterField, officeWritersOf } from '../office-writes/writers.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { actorOf, keyAuth, lazyPostingOf, requireFirmRecordsWriter, requireScope, type AppEnv } from '../auth/middleware.js';
import { todayFor, validationError } from '../agreements/compose.js';
import { postDueItems } from '../agreements/posting.js';
import { buildStatement, decodeStatementCursor } from '../statements/build.js';
import { serializeStatement } from '../statements/serialize.js';
import { chequeRefsFor } from '../statements/cheque-refs.js';
import { statementTags, type StatementLineTags } from '../statements/tags.js';
import { customerBalances } from '../statements/balances.js';
import { ledgerEntries } from '../statements/lines.js';
import { formatMoney, type Currency } from '../money.js';
import type { StatementLine } from '../statements/build.js';
import { documentsDueOf } from '../issuing/issuer-pack.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { ApiError } from '../errors.js';
import { rulesOf, type CountryRules } from '../jurisdictions/index.js';
import { customerTaxIdGap, type CustomerTaxFacts } from '../tax-identity/required.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { adoptionTarget, announce } from '../malafat/two-way.js';
import { UniqueViolation } from '../repositories/memory.js';
import type { IntegrationProvider, CustomerRecord, IssuedDocumentRecord, LedgerStore, Organization, UpdateCustomerPatch } from '../repositories/ports.js';
import {
  CreateCustomerRequestSchema,
  CustomerBalancesSchema,
  CustomerIdParamSchema,
  CustomerPageSchema,
  CustomerSchema,
  CustomerStatementQuerySchema,
  CustomerStatementSchema,
  IfMatchHeaderSchema,
  ListCustomersQuerySchema,
  UpdateCustomerRequestSchema,
} from '../schemas.js';
import { percentOfBasisPoints, serializeCustomer } from '../serializers.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { lastCurrencyOf } from '../issuing/last-currency.js';
import { issuingProfileOf } from './issuing.js';
import {
  conflictResponse,
  encodeNextCursor,
  errorResponses,
  IdempotencyHeaderSchema,
  notFoundResponse,
  referencesByEntity,
  requireConnectedIntegration,
  toPageRequest,
  validationResponse,
  versionMismatch,
} from './shared.js';

const customerJson = { content: { 'application/json': { schema: CustomerSchema } } };

/** /v1/customers — the party money is owed by (M2 brief §2.2). */

/** MUT-642: a customer's VAT, company or ID number as the business's rules store it (Israel: 9 digits), or 422 TAX_ID_INVALID. */
function validTaxId(raw: string, rules: CountryRules): string {
  const taxId = rules.taxId.normalize(raw);
  if (!taxId) throw new ApiError('VALIDATION_FAILED', 'Not a valid VAT, company or ID number (9 digits with the check digit)', { field: 'taxId', reason: 'TAX_ID_INVALID' });
  return taxId;
}

/** MUT-1866: a client's country, ISO 3166-1 alpha-2 upper case; empty = none (the issuer's); else 422 COUNTRY_INVALID. */
function validCountry(raw: string | null | undefined): string | null {
  const code = raw?.trim().toUpperCase() ?? '';
  if (!code) return null;
  if (!isCountryCode(code)) throw new ApiError('VALIDATION_FAILED', 'Not a country code (ISO 3166-1, two letters)', { field: 'country', reason: 'COUNTRY_INVALID' });
  return code;
}

/** MUT-1866 (ADR-262 for the home country only): a client abroad keeps their tax number as typed; at home it is read by the business's own rules. */
function taxIdFor(raw: string | null | undefined, country: string | null, rules: CountryRules): string | null {
  const text = raw?.trim() ?? '';
  if (!text) return null;
  return isForeignCustomer({ country }, rules.country) ? text : validTaxId(text, rules);
}

function countryAndTaxId(rawCountry: string | undefined, rawTaxId: string | undefined, rules: CountryRules): { country: string | null; taxId: string | null } {
  const country = validCountry(rawCountry);
  return { country, taxId: taxIdFor(rawTaxId, country, rules) };
}

/**
 * MUT-1853 (ADR-541): with TAX_DETAILS_REQUIRED on, a person (a session; an integration's key mirrors another system's
 * records) saves a BUSINESS customer at home only with its number when this write creates it or changes its kind, number
 * or country. 422 VALIDATION_FAILED `{ field: 'taxId', reason: 'TAX_ID_REQUIRED' }`.
 */
function assertCustomerTaxId(c: Context<AppEnv>, result: CustomerTaxFacts, touched: boolean, rules: CountryRules): void {
  if (!c.get('taxDetailsRequired') || c.get('auth').kind !== 'session') return;
  if (rules.issuing.customerTaxIdRequiredFor.length > 0 && customerTaxIdGap(result, touched, rules.country)) throw new ApiError('VALIDATION_FAILED', 'A business customer needs its VAT file or company number', { field: 'taxId', reason: 'TAX_ID_REQUIRED' });
}

/** MUT-1621: a contact name belongs to a business only (422 FIELD_NOT_FOR_KIND). */
function customerKindFields(kind: 'PERSON' | 'BUSINESS', contactName: string | null | undefined): { kind: 'PERSON' | 'BUSINESS'; contactName: string | null } {
  if (contactName && kind === 'PERSON') throw new ApiError('VALIDATION_FAILED', 'A contact name belongs to a business', { field: 'contactName', reason: 'FIELD_NOT_FOR_KIND' });
  return { kind, contactName: contactName ?? null };
}
/** MUT-1726 (design §17.2): on an office's books, the client book each customer bills (ACCOUNTANT_OFFICE on); else none. */
async function clientBooksOfCustomers(c: Context<AppEnv>, store: LedgerStore, organizationId: string, ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
  return c.get('accountantOffice') && ids.length > 0 ? store.clientRecords.clientsOfCustomers(organizationId, ids) : new Map();
}

/** The `clientBook` field of one customer read: present only for a customer an office bills a client book as. */
function clientBookField(books: ReadonlyMap<string, string>, id: string): { clientBook?: { profileId: string } } {
  const profileId = books.get(id);
  return profileId ? { clientBook: { profileId } } : {};
}

export function customerRoutes(store: LedgerStore, events?: ServerEvents): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers',
      tags: ['Customers'],
      summary: 'Create a customer',
      description:
        'With `externalReference`, creation is idempotent on that reference: a known reference returns the existing customer with 200 and changes nothing. Requires a CONNECTED integration for the provider. A session may create a customer on its own personal profile (MUT-65); it has no external reference to link, so externalReference is refused there.',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('customers:write'), requireFirmRecordsWriter('customers'), idempotent(store, 'customers.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: { required: true, content: { 'application/json': { schema: CreateCustomerRequestSchema } } } },
      responses: {
        200: { description: 'Already exists for this external reference', ...customerJson },
        201: { description: 'Created', ...customerJson },
        ...conflictResponse,
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const auth = c.get('auth');
      const { organization } = auth;
      const actor = actorOf(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      const reference = body.externalReference;

      if (auth.kind === 'session' && reference) {
        throw validationError('EXTERNAL_REFERENCE_NOT_ALLOWED', 'A session has no external reference to link', { field: 'externalReference' });
      }
      if (body.linkTo && !reference) throw validationError('LINK_NEEDS_REFERENCE', '`linkTo` needs an `externalReference`', { field: 'linkTo' });

      const rules = await rulesOf(store, organization.id);
      const { country, taxId } = countryAndTaxId(body.country, body.taxId, rules);
      if (reference) {
        await requireConnectedIntegration(store, organization.id, reference.provider);
        const existing = await findByReference(store, organization.id, reference);
        if (existing) return c.json(serializeCustomer(existing.customer, existing.ref), 200);
        // MUT-1899 (ADR-662 d3): on a profile whose money MTB3A owns, Malafat's client adopts the customer made here.
        const adopt = await adoptionTarget(store, organization, 'CUSTOMER', reference.provider, { externalId: reference.externalId, linkTo: body.linkTo, taxId });
        if (adopt) {
          const ref = await store.externalReferences.link({ organizationId: organization.id, entityType: 'CUSTOMER', entityId: adopt, ...reference }, now);
          await store.audit.append({ organizationId: organization.id, actorType: actor.actorType, actorId: actor.actorId, action: 'customer.linked', entityType: 'customer', entityId: adopt, metadata: { externalReference: reference }, requestId: c.get('requestId') });
          return c.json(serializeCustomer((await store.customers.getById(organization.id, adopt))!, ref), 200);
        }
      }

      const kindFields = customerKindFields(body.kind ?? 'PERSON', body.contactName);
      assertCustomerTaxId(c, { kind: kindFields.kind, taxId, country }, true, rules);
      let customer: CustomerRecord;
      try {
        customer = await store.customers.create(
          { organizationId: organization.id, name: body.name, email: body.email ?? null, phone: body.phone ?? null, notes: body.notes ?? null, vatTreatment: body.vatTreatment ?? null, country, taxId, address: body.address?.trim() || null, ...customerKindFields(body.kind ?? 'PERSON', body.contactName) },
          now,
          reference,
        );
      } catch (err) {
        if (err instanceof UniqueViolation && reference) {
          const raced = await findByReference(store, organization.id, reference);
          if (raced) return c.json(serializeCustomer(raced.customer, raced.ref), 200);
        }
        throw err;
      }

      await store.audit.append({
        organizationId: organization.id,
        actorType: actor.actorType,
        actorId: actor.actorId,
        action: 'customer.created',
        entityType: 'customer',
        entityId: customer.id,
        ...(reference ? { metadata: { externalReference: reference } } : {}),
        requestId: c.get('requestId'),
      });
      const ref = reference ? await store.externalReferences.findByExternalId(organization.id, reference.provider, 'CUSTOMER', reference.externalId) : null;
      if (!reference) await announce(store, organization, 'customer.changed', customer, now);
      return c.json(serializeCustomer(customer, ref), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers',
      tags: ['Customers'],
      summary: 'List customers',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('customers:read')] as const,
      request: { query: ListCustomersQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: CustomerPageSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const q = c.req.valid('query');
      const page = await store.customers.list(
        organization.id,
        { ...(q.status ? { status: q.status } : {}), ...(q.q ? { q: q.q } : {}), ...(q.externalId ? { provider: q.provider, externalId: q.externalId } : {}) },
        toPageRequest(q),
      );
      const ids = page.items.map((i) => i.id);
      // MUT-1725: "Added by ‹office›" on the customers an accountant's office made or changed.
      const [refs, writers, books] = await Promise.all([referencesByEntity(store, organization.id, 'CUSTOMER', ids), officeWritersOf(store, organization.id, 'customer', ids), clientBooksOfCustomers(c, store, organization.id, ids)]);
      const reminded = await remindedFieldOf(store, organization.id, await featureOn(c, store, 'customer_reminders'), ids);
      return c.json({ items: page.items.map((i) => ({ ...serializeCustomer(i, refs.get(i.id)), ...officeWriterField(writers, i.id), ...clientBookField(books, i.id), ...reminded(i.id) })), nextCursor: encodeNextCursor(page.nextCursor) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers/{customerId}',
      tags: ['Customers'],
      summary: 'Get a customer',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('customers:read')] as const,
      request: { params: CustomerIdParamSchema },
      responses: { 200: { description: 'The customer', ...customerJson }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const customer = await mustGet(store, organization.id, c.req.valid('param').customerId);
      const [refs, writers, books] = await Promise.all([referencesByEntity(store, organization.id, 'CUSTOMER', [customer.id]), officeWritersOf(store, organization.id, 'customer', [customer.id]), clientBooksOfCustomers(c, store, organization.id, [customer.id])]);
      const reminded = await remindedFieldOf(store, organization.id, await featureOn(c, store, 'customer_reminders'), [customer.id]);
      // MUT-1955 (S2): the issue drawer's currency offer; the people's apps only (an API key reads no issued documents through here).
      const lastCurrency = c.get('auth').kind === 'apiKey' ? undefined : await lastCurrencyOf(store, organization.id, customer.id);
      return c.json({ ...serializeCustomer(customer, refs.get(customer.id)), ...officeWriterField(writers, customer.id), ...clientBookField(books, customer.id), ...reminded(customer.id), ...(lastCurrency !== undefined ? { lastCurrency } : {}) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/customers/{customerId}',
      tags: ['Customers'],
      summary: 'Update a customer (optimistic, If-Match)',
      description: 'MUT-642: a session may update a customer on a profile it writes (its own, not a Malafat-fed one), e.g. to add the VAT number and address an issued document needs.',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('customers:write'), requireFirmRecordsWriter('customers'), ifMatch()] as const,
      request: { params: CustomerIdParamSchema, headers: IfMatchHeaderSchema, body: { required: true, content: { 'application/json': { schema: UpdateCustomerRequestSchema } } } },
      responses: { 200: { description: 'Updated', ...customerJson }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const actor = actorOf(c);
      const body = c.req.valid('json');
      const patch: UpdateCustomerPatch = {};
      if (body.name !== undefined) patch.name = body.name;
      if (body.email !== undefined) patch.email = body.email;
      if (body.phone !== undefined) patch.phone = body.phone;
      if (body.notes !== undefined) patch.notes = body.notes;
      if (body.vatTreatment !== undefined) patch.vatTreatment = body.vatTreatment;
      if (body.address !== undefined) patch.address = body.address?.trim() || null;
      // MUT-1853: the number, the kind and the country decide the rules together, so they are read against the stored
      // customer when any of them changes. A missing customer falls through to the update's 404.
      const touchesTax = body.taxId !== undefined || body.kind !== undefined || body.country !== undefined;
      const current = touchesTax || body.contactName !== undefined ? await store.customers.getById(organization.id, c.req.valid('param').customerId) : null;
      const rules = await rulesOf(store, organization.id);
      // MUT-1866: the tax number is read by the country the client has after this update; a client moving home keeps a
      // number only if it is a valid Israeli one.
      const countryAfter = body.country !== undefined ? validCountry(body.country) : (current?.country ?? null);
      if (body.country !== undefined) patch.country = countryAfter;
      if (body.taxId !== undefined) patch.taxId = taxIdFor(body.taxId, countryAfter, rules);
      else if (current?.taxId && body.country !== undefined) {
        // MUT-1958: re-read against the new country (a move home with a foreign number is 422), but write it only when it changes.
        const reread = taxIdFor(current.taxId, countryAfter, rules);
        if (reread !== current.taxId) patch.taxId = reread;
      }
      if (current && touchesTax) {
        // Q6: only a real change is held to the rule (a switch to Business, a number cleared or a move home); a form that
        // sends the same kind back while editing the phone saves as before.
        const changed = (body.kind !== undefined && body.kind !== current.kind) || (patch.taxId !== undefined && patch.taxId !== current.taxId) || countryAfter !== (current.country ?? null);
        assertCustomerTaxId(c, { kind: body.kind ?? current.kind, taxId: patch.taxId !== undefined ? patch.taxId : current.taxId, country: countryAfter }, changed, rules);
      }
      // MUT-1621: the kind and the contact name; the result must be valid (a contact name only on a business), and a
      // switch to PERSON clears it.
      if (body.kind !== undefined || body.contactName !== undefined) {
        if (current) {
          const kind = body.kind ?? current.kind;
          const contactName = body.contactName !== undefined ? body.contactName : kind === 'PERSON' ? null : current.contactName;
          const fields = customerKindFields(kind, contactName);
          if (body.kind !== undefined) patch.kind = fields.kind;
          if (body.contactName !== undefined || (body.kind === 'PERSON' && current.contactName)) patch.contactName = fields.contactName;
        }
      }
      // MUT-660: a person sets it, on an invoicing profile only (an API key or Malafat gets 404, as the issuing routes do).
      if (body.documentsPreference !== undefined) {
        await issuingProfileOf(store, c, 'read');
        patch.documentsPreference = body.documentsPreference;
      }

      const result = await store.customers.update(organization.id, c.req.valid('param').customerId, c.get('expectedVersion'), patch, c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such customer');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);

      await store.audit.append({
        organizationId: organization.id,
        actorType: actor.actorType,
        actorId: actor.actorId,
        action: 'customer.updated',
        entityType: 'customer',
        entityId: result.record.id,
        metadata: { fields: Object.keys(patch), version: result.record.version },
        requestId: c.get('requestId'),
      });
      const refs = await referencesByEntity(store, organization.id, 'CUSTOMER', [result.record.id]);
      if (c.get('auth').kind !== 'apiKey') await announce(store, organization, 'customer.changed', result.record, c.get('now')());
      return c.json(serializeCustomer(result.record, refs.get(result.record.id)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/archive',
      tags: ['Customers'],
      summary: 'Archive a customer',
      description: 'Idempotent. Refused with 409 HAS_ACTIVE_PROJECTS while any of its projects is ACTIVE. Nothing is ever deleted.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('customers:write'), idempotent(store, 'customers.archive')] as const,
      request: { params: CustomerIdParamSchema, headers: IdempotencyHeaderSchema },
      responses: { 200: { description: 'Archived (or already was)', ...customerJson }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, apiKey } = keyAuth(c);
      const customer = await mustGet(store, organization.id, c.req.valid('param').customerId);
      const refs = await referencesByEntity(store, organization.id, 'CUSTOMER', [customer.id]);
      if (customer.status === 'ARCHIVED') return c.json(serializeCustomer(customer, refs.get(customer.id)), 200);

      const activeProjects = await store.projects.countActiveByCustomer(organization.id, customer.id);
      if (activeProjects > 0) {
        throw new ApiError('CONFLICT', 'Archive or move the customer’s active projects first', { reason: 'HAS_ACTIVE_PROJECTS', activeProjects });
      }
      const archived = await store.customers.archive(organization.id, customer.id, c.get('now')());
      if (!archived) throw new ApiError('NOT_FOUND', 'No such customer');
      await store.audit.append({
        organizationId: organization.id,
        actorType: 'API_KEY',
        actorId: apiKey.id,
        action: 'customer.archived',
        entityType: 'customer',
        entityId: archived.id,
        requestId: c.get('requestId'),
      });
      // MUT-2322: chasing an archived customer ends (CUSTOMER_ARCHIVED); the daily run catches any this misses.
      if (events) await endArchivedCollections({ store, events, organization, userId: null, requestId: c.get('requestId'), at: c.get('now')() }, archived.id);
      return c.json(serializeCustomer(archived, refs.get(archived.id)), 200);
    },
  );

  // ---- MUT-664: every client's balance (MUT-663's Clients list) ----
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customer-balances',
      tags: ['Customers'],
      summary: 'Every client\'s balance per currency',
      description: 'MUT-664: per client and currency, the closing balance of the whole statement with no period (charges − credits − payments + reversals). Negative: the client is in credit. Clients with no movement are absent; money with no client is not here. Dated installments whose date has arrived are posted first, as on the statement.',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:read')] as const,
      responses: { 200: { description: 'The balances', content: { 'application/json': { schema: CustomerBalancesSchema } } }, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const now = c.get('now')();
      const asOf = todayFor(organization, now);
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, asOf, now, posting.actor);
      const rows = await store.receivables.periodSources(organization.id, null);
      const balances = customerBalances(ledgerEntries(rows, { asOf, timezone: organization.timezone }));
      return c.json({ asOf, balances: balances.map((b) => ({ customerId: b.customerId, currency: b.currency as Currency, balance: formatMoney({ minor: b.balanceMinor, currency: b.currency as Currency }) })) }, 200);
    },
  );

  // ---- MUT-478: the customer statement (ledger card) ----
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers/{customerId}/statement',
      tags: ['Customers'],
      summary: 'The customer statement: dated charges, credits, payments and reversals with a running balance, in one currency',
      description:
        'Oldest first. Charges are debits; credits, payments are credits; a reversed payment shows its PAYMENT line and a PAYMENT_REVERSAL debit. Amounts are gross. With no projectId and no period, closingBalance equals the customer summary\'s outstanding − unallocated for the currency. Lines before `from` fold into openingBalance; openingBalance, totals and closingBalance are the whole period\'s and the same on every page, and runningBalance carries across pages. A project statement shows payments as their allocations to that project; unallocated money appears only on the whole-customer statement. Dated installments and retainer charges whose date has arrived are posted first.',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:read')] as const,
      request: { params: CustomerIdParamSchema, query: CustomerStatementQuerySchema },
      responses: { 200: { description: 'One page of the statement', content: { 'application/json': { schema: CustomerStatementSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const q = c.req.valid('query');
      const now = c.get('now')();
      const asOf = todayFor(organization, now);
      if (q.from && q.to && q.from > q.to) throw validationError('PERIOD_INVALID', 'from must not be after to', { field: 'from' });
      const customer = await mustGet(store, organization.id, c.req.valid('param').customerId);
      if (q.projectId) {
        const project = await store.projects.getById(organization.id, q.projectId);
        if (!project || project.customerId !== customer.id) throw validationError('PROJECT_NOT_FOUND', "projectId does not name one of this customer's projects", { field: 'projectId' });
      }
      const cursor = q.cursor ? decodeStatementCursor(q.cursor) : null;
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, asOf, now, posting.actor);
      const sources = await store.receivables.statementSources(organization.id, customer.id, q.currency);
      const view = { asOf, timezone: organization.timezone, from: q.from ?? null, to: q.to ?? null, projectId: q.projectId ?? null };
      const page = buildStatement(sources, view, { limit: q.limit, cursor, order: q.order });
      // MAL-1816: an API key reads no feature grant and no issued document (the matrix's issuing row), so its statement carries
      // no document tags, as before invoicing; asking for them refused the whole statement to Malafat.
      const tags = c.get('auth').kind === 'apiKey' ? undefined : await tagsFor(store, organization, customer.id, q.currency, page.lines, c.get('invoicingForAll'), c.get('malafatFirmIssuing'));
      const cheques = await chequeRefsFor(store, organization.id, page.lines);
      return c.json(serializeStatement({ customerId: customer.id, currency: q.currency, view, page, tags, cheques }), 200);
    },
  );

  return app;
}

/** MUT-664: the documents on each line of a page and the one it is due; none when invoicing is off for the profile. */
export async function tagsFor(store: LedgerStore, organization: Organization, customerId: string, currency: string, lines: readonly StatementLine[], invoicingForAll: boolean, malafatFirmIssuing = false): Promise<Map<string, StatementLineTags> | undefined> {
  if (lines.length === 0 || !(await invoicingOn(store, organization, invoicingForAll, malafatFirmIssuing))) return undefined;
  const issued: IssuedDocumentRecord[] = [];
  let cursor: { createdAt: Date; id: string } | null = null;
  do {
    const page = await store.issuing.list(organization.id, { customerId, currency }, { limit: 200, cursor });
    issued.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  const owedIds = lines.filter((l) => l.kind === 'CHARGE').map((l) => l.receivableId!);
  const paymentIds = lines.filter((l) => l.kind === 'PAYMENT').map((l) => l.paymentId!);
  const [owed, received, all] = await Promise.all([
    owedIds.length ? store.issuing.liveExternal(organization.id, 'OWED', owedIds) : [],
    paymentIds.length ? store.issuing.liveExternal(organization.id, 'RECEIVED', paymentIds) : [],
    documentsDueOf(store, organization),
  ]);
  const due = all.filter((i) => i.customerId === customerId);
  // MUT-1975 (N2): each share's document names its quote on the card.
  const converted = await store.issuing.fromQuoteOf(organization.id, issued.filter((d) => d.docType !== 'QUOTE' && d.docType !== 'CREDIT_NOTE').map((d) => d.id));
  const fromQuotes = new Map([...converted].map(([id, f]) => [id, { id: f.conversion.quoteId, number: documentNumberLabel('QUOTE', f.quoteNumber), percent: percentOfBasisPoints(f.conversion.percentBasisPoints) }]));
  return statementTags(lines, { issued, external: [...owed, ...received], due, fromQuotes });
}

async function mustGet(store: LedgerStore, organizationId: string, id: string): Promise<CustomerRecord> {
  const customer = await store.customers.getById(organizationId, id);
  if (!customer) throw new ApiError('NOT_FOUND', 'No such customer');
  return customer;
}

async function findByReference(store: LedgerStore, organizationId: string, reference: { provider: IntegrationProvider; externalId: string }) {
  const ref = await store.externalReferences.findByExternalId(organizationId, reference.provider, 'CUSTOMER', reference.externalId);
  if (!ref) return null;
  const customer = await store.customers.getById(organizationId, ref.entityId);
  return customer ? { customer, ref } : null;
}

