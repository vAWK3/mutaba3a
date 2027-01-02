import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import { rulesOf } from '../jurisdictions/index.js';
import { formatMoney, type Currency } from '../money.js';
import { afterIssueOf, missingAllocations, type MissingAllocation } from '../issuing/after-issue.js';
import { legalAmountsOf } from '../issuing/legal-amounts.js';
import { resolveIssuedFilter, type IssuedSelectionFilter } from '../issuing/selection.js';
import { canIssueOn } from '../personal-profile.js';
import type { IssuedDocumentRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { DownloadCheckRequestSchema, DownloadCheckSchema, IssuedDocumentIdParamSchema, LateAllocationRequestSchema, LateAllocationSchema, MissingAllocationsSchema } from '../schemas.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { PERSON_OR_MALAFAT } from './security.js';

/** The most documents one download check reads by filter (the zip itself takes 200; a send shows its notice beyond). */
const CHECK_MAX = 1000;
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

export interface AfterIssueDeps {
  store: LedgerStore;
  manualAllocationUrl: string | null;
  profileFor(c: Context<AppEnv>, access: 'read' | 'issue'): Promise<Organization>;
  audit(c: Context<AppEnv>, action: string, documentId: string): Promise<unknown>;
}

const invalid = (reason: string, message: string, field: string) => new ApiError('VALIDATION_FAILED', message, { reason, field });

function itemOf({ document, customerTaxId }: MissingAllocation) {
  const legal = legalAmountsOf(document);
  const money = (minor: bigint) => formatMoney({ minor, currency: legal.currency as Currency });
  const name = (document.customer as { name?: unknown }).name;
  return { id: document.id, docType: document.docType, number: document.number, documentDate: document.documentDate, customerName: typeof name === 'string' ? name : '', customerTaxId, currency: legal.currency as Currency, net: money(legal.netMinor), vat: money(legal.vatMinor), gross: money(legal.grossMinor) };
}

/** The business's after-issue rules (null: its country has none), its allocation page, and today on its calendar. */
async function contextOf(c: Context<AppEnv>, deps: AfterIssueDeps, organization: Organization) {
  const pack = await rulesOf(deps.store, organization.id);
  const rules = afterIssueOf(pack.country);
  const requestUrl = pack.clearance ? (deps.manualAllocationUrl ?? pack.clearance.DEFAULT_MANUAL_ALLOCATION_URL) : null;
  return { pack, rules, requestUrl, today: todayIn(organization.timezone, c.get('now')()) };
}

/**
 * MUT-2799: what an issued document's own read adds: whether it still needs an allocation number, the one added after
 * issuing, and (MUT-2800) when its original went out.
 */
export async function afterIssueFactsOf(c: Context<AppEnv>, store: LedgerStore, organization: Organization, document: IssuedDocumentRecord) {
  const pack = await rulesOf(store, organization.id);
  const rules = afterIssueOf(pack.country);
  const original = (await store.issuing.originalsOf(organization.id, [document.id])).get(document.id);
  const missing = rules ? (await missingAllocations(store, rules, organization.id, todayIn(organization.timezone, c.get('now')()), [document.id])).length > 0 : false;
  const added = document.allocationNumber || !pack.clearance ? null : ((await store.issuing.clearanceReferences(organization.id, [document.id], pack.clearance.kind)).get(document.id) ?? null);
  // Only what is so: a document nothing happened to since reads exactly as it was issued.
  return {
    ...(missing ? { allocationNumberMissing: true } : {}),
    ...(added ? { addedAllocationNumber: added } : {}),
    ...(original && !original.undelivered ? { originalGivenAt: original.createdAt.toISOString() } : {}),
  };
}

/** MUT-2799, MUT-2800. Registered before /v1/issued-documents/{documentId}, so these paths are never read as an id. */
export function registerAfterIssueRoutes(app: OpenAPIHono<AppEnv>, deps: AfterIssueDeps): void {
  const { store } = deps;

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents/without-allocation',
      tags: ['Issuing'],
      summary: 'The issued documents still without an allocation number',
      description: 'MUT-2799. Tax invoices and invoice-receipts that need a number (type, date, threshold, client) and have none, newest first. `available` false where the country has no allocation numbers. Since 1.674.0-mut2799.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: json('The documents', MissingAllocationsSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await deps.profileFor(c, 'read');
      const { rules, requestUrl, today } = await contextOf(c, deps, organization);
      const items = rules ? (await missingAllocations(store, rules, organization.id, today)).map(itemOf) : [];
      return c.json({ available: rules !== null, items, total: items.length, requestUrl: rules ? requestUrl : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/download-check',
      tags: ['Issuing'],
      summary: 'What to show before downloading, sending or sharing these documents',
      description:
        'MUT-2799, MUT-2800. Reads only. `copies`: how many go out as the original and how many already had it, and the choices to offer (none: ask nothing); null for someone who may not issue and on a read-only business, whose downloads are copies. `allocation`: those of them without an allocation number. Over 1000 by filter is 422 TOO_MANY. Since 1.674.0-mut2799.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { body: jsonBody(DownloadCheckRequestSchema) },
      responses: { 200: json('The check', DownloadCheckSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await deps.profileFor(c, 'read');
      const body = c.req.valid('json');
      const { rules, requestUrl, today } = await contextOf(c, deps, organization);
      const documents = await (async () => {
        if (body.ids) {
          const found = await Promise.all(body.ids.map((id) => store.issuing.getById(organization.id, id)));
          if (found.some((d) => !d)) throw new ApiError('NOT_FOUND', 'No such document');
          return found as IssuedDocumentRecord[];
        }
        const resolved = await resolveIssuedFilter(store, organization, body.filter as IssuedSelectionFilter, today, CHECK_MAX);
        if (resolved.capped) throw new ApiError('TOO_MANY', 'Too many documents at once', { count: resolved.count, max: CHECK_MAX });
        return resolved.documents;
      })();
      const ids = documents.map((d) => d.id);
      const { user, access, membershipRole } = sessionAuth(c);
      const copies = await (async () => {
        // MUT-2875: a read-only business's downloads are copies too.
        if (access === 'accountant' || c.get('writeRefusal') || !canIssueOn(organization, user.id, membershipRole)) return null;
        const originals = await store.issuing.originalsOf(organization.id, ids);
        const given = documents.filter((d) => originals.get(d.id)?.undelivered === false);
        const certified = given.some((d) => rules?.certifiedCopy.mayProduce(d.docType) === true);
        return {
          original: documents.length - given.length,
          given: given.length,
          givenAt: documents.length === 1 && given.length === 1 ? originals.get(given[0]!.id)!.createdAt.toISOString() : null,
          choices: certified ? (['COPY', 'CERTIFIED_COPY'] as const).slice() : [],
        };
      })();
      const allocation = await (async () => {
        if (!rules) return null;
        const all = await missingAllocations(store, rules, organization.id, today);
        const asked = new Set(ids);
        return { items: all.filter((m) => asked.has(m.document.id)).map(itemOf), total: all.length, requestUrl };
      })();
      return c.json({ count: documents.length, copies, allocation }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/allocation-number',
      tags: ['Issuing'],
      summary: 'Record the allocation number of an already issued document',
      description:
        'MUT-2799. The number requested by hand after issuing. Kept on the document’s record; the issued PDF is not changed or signed again. Once recorded it stays: the same number again answers 200, another 409 ALLOCATION_NUMBER_RECORDED. 422 ALLOCATION_NUMBER_INVALID, ALLOCATION_NOT_NEEDED or VAT_ID_INVALID. Since 1.674.0-mut2799.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocumentIdParamSchema, body: jsonBody(LateAllocationRequestSchema) },
      responses: { 200: json('Recorded', LateAllocationSchema), ...conflictResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await deps.profileFor(c, 'issue');
      const { documentId } = c.req.valid('param');
      const body = c.req.valid('json');
      const document = await store.issuing.getById(organization.id, documentId);
      if (!document) throw new ApiError('NOT_FOUND', 'No such document');
      const { pack, rules, today } = await contextOf(c, deps, organization);
      if (!rules || !pack.clearance) throw invalid('ALLOCATION_NOT_NEEDED', 'This document needs no allocation number', 'allocationNumber');
      const number = pack.expense.normalizeAllocationNumber(body.allocationNumber)!;
      const { kind } = pack.clearance;
      const recorded = () => new ApiError('CONFLICT', 'This document already has another allocation number', { reason: 'ALLOCATION_NUMBER_RECORDED' });
      const answer = async () => c.json({ allocationNumber: number, remaining: (await missingAllocations(store, rules, organization.id, today)).length }, 200);
      const kept = document.allocationNumber ?? (await store.issuing.clearanceReferences(organization.id, [documentId], kind)).get(documentId) ?? null;
      if (kept !== null) {
        if (kept !== number) throw recorded();
        return answer();
      }
      const [missing] = await missingAllocations(store, rules, organization.id, today, [documentId]);
      if (!missing) throw invalid('ALLOCATION_NOT_NEEDED', 'This document needs no allocation number', 'allocationNumber');
      // The client's number is kept on the client only when the client has none.
      const typed = body.customerTaxId?.trim();
      const taxId = typed ? pack.taxId.normalize(typed) : null;
      if (typed && taxId === null) throw invalid('VAT_ID_INVALID', 'This is not a valid VAT or company number', 'customerTaxId');
      const customer = taxId && document.customerId ? await store.customers.getById(organization.id, document.customerId) : null;
      const written = await store.issuing.recordClearance(organization.id, documentId, { jurisdiction: pack.country, kind, reference: number, source: 'MANUAL' }, c.get('now')());
      if (!written) throw new ApiError('NOT_FOUND', 'No such document');
      if (written.reference !== number) throw recorded();
      if (customer && !customer.taxId) await store.customers.update(organization.id, customer.id, customer.version, { taxId }, c.get('now')());
      if (written.created) await deps.audit(c, 'issued_document.allocation_number_added', documentId);
      return answer();
    },
  );
}
