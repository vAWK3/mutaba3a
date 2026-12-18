import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { validationError } from '../agreements/compose.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { verifyUploadedObject } from '../attachments/verify.js';
import { ApiError } from '../errors.js';
import { isBusinessProfile } from '../personal-profile.js';
import { MAX_ISSUED_PAPERS, serializePaper } from '../linked/issued-papers.js';
import { MATCH_WINDOW_DAYS, matchesFor } from '../linked/linked-load.js';
import { rankMatches, type MatchSide } from '../matching/document-match.js';
import { formatMoney, type Currency } from '../money.js';
import type { ExpenseReceiptRecord, IssuedDocumentRecord, LedgerStore } from '../repositories/ports.js';
import { IssuedDocumentIdParamSchema, IssuedPaperSchema, LinkMatchesSchema, LinkTargetsQuerySchema, LinkTargetsSchema, PaperFromReceiptRequestSchema, ReceiptIdParamSchema } from '../schemas.js';
import { issuingProfileOf } from './issuing.js';
import { serializeExpenseReceipt } from '../serializers.js';
import type { AttachmentOptions } from './attachments.js';
import { PERSON } from './security.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const SINCE = 'Since 1.471.0-mut2178.';
const SINCE_MATCHES = 'Since 1.472.0-mut2200.';
const GROUP_MAX = 20;
const READ_MAX = 100;

/**
 * MUT-2178 (epic MUT-2175, ADR-643): the two server gaps the portal needed, behind LINKED_PAPERS (404 while off).
 *  - a To-review file linked to an issued document: the file is copied into a paper of that document and the original
 *    stays where it was (the paper table is `attachments`, the receipt's is `expense_receipts`);
 *  - the Link to… picker's read: the bills, expenses and issued documents a To-review file could go to.
 */
export function paperLinkRoutes(store: LedgerStore, options: AttachmentOptions, receiptsLibrary = false): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const on = (c: Context<AppEnv>) => {
    if (!c.get('linkedPapers')) throw new ApiError('NOT_FOUND', 'Not found');
  };
  const storage = (): AttachmentStorage => {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return options.storage;
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/papers/from-receipt',
      tags: ['Issuing'],
      summary: 'Link a To-review file to an issued document as a paper (MUT-2178)',
      description: `Copies a READY file of this profile's receipts library (waiting in To review, or filed) into a paper of this document (its kind, number and date as given); the original stays where it is, so Unlink and Undo behave as on any paper. 404 RECEIPT_NOT_FOUND for a file that is not this profile's; 422 ATTACHMENT_NOT_READY; 422 TOO_MANY_PAPERS. Needs the right to issue; 404 while LINKED_PAPERS is off. Audited as issued_document.paper_linked. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocumentIdParamSchema, body: jsonBody(PaperFromReceiptRequestSchema) },
      responses: { 201: json('Linked', IssuedPaperSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      on(c);
      if (!receiptsLibrary) throw new ApiError('NOT_FOUND', 'Not found'); // it reads the receipts library (MUT-389)
      const s = storage();
      const { documentId } = c.req.valid('param');
      const body = c.req.valid('json');
      const organization = await issuingProfileOf(store, c, 'issue');
      if (!(await store.issuing.getById(organization.id, documentId))) throw new ApiError('NOT_FOUND', 'No such document');
      const receipt = await store.expenseReceipts.getById(organization.id, body.receiptId);
      if (!receipt) throw new ApiError('NOT_FOUND', 'No such receipt', { reason: 'RECEIPT_NOT_FOUND' });
      if (receipt.status !== 'READY') throw validationError('ATTACHMENT_NOT_READY', 'The upload has not been completed');
      if ((await store.attachments.countPapers(organization.id, documentId)) >= MAX_ISSUED_PAPERS) throw validationError('TOO_MANY_PAPERS', `A document holds at most ${MAX_ISSUED_PAPERS} papers`);
      const now = c.get('now')();
      const keyed = await store.attachments.createPaper(
        {
          organizationId: organization.id,
          kind: 'OTHER',
          filename: receipt.filename,
          mimeType: receipt.mimeType,
          sizeBytes: receipt.sizeBytes,
          customerId: null,
          projectId: null,
          paymentId: null,
          invoiceNumber: body.number ?? null,
          invoiceDate: body.date ?? null,
          uploadedByKeyId: null,
          requestId: c.get('requestId') ?? null,
          issuedDocumentId: documentId,
          paperKind: body.kind,
          linkedAt: now,
          linkedByUserId: sessionAuth(c).user.id,
        },
        now,
      );
      await s.copy(receipt.storageKey, keyed.storageKey);
      const { generation } = await verifyUploadedObject(s, keyed);
      const ready = await store.attachments.completePaper(organization.id, keyed.id, now, generation);
      if (!ready) throw new ApiError('NOT_FOUND', 'No such paper on this document');
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: sessionAuth(c).user.id, action: 'issued_document.paper_linked', entityType: 'issued_document', entityId: documentId, metadata: { attachmentId: ready.id, kind: body.kind, fromReceiptId: receipt.id }, requestId: c.get('requestId') ?? null });
      return c.json(serializePaper(ready), 201);
    },
  );

  const minorOf = (value: string | undefined): bigint | null => (value && /^-?\d+$/.test(value) ? BigInt(value) : null);
  const fileSide = (r: ExpenseReceiptRecord): MatchSide => {
    const sg = r.suggested;
    return { party: sg?.vendorName?.value ?? null, number: sg?.documentNumber?.value ?? null, amountMinor: minorOf(sg?.totalMinor?.value), currency: sg?.currency?.value ?? null, date: sg?.date?.value ?? null };
  };
  const fold = (v: string | null | undefined) => (v ?? '').toLocaleLowerCase();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents/{documentId}/link-matches',
      tags: ['Issuing'],
      summary: 'To-review files that probably belong to this issued document (MUT-2200)',
      description: `The "Matches" group of Link a document on an issued document: READY To-review files of this profile (credit notes left out) whose party is the document's customer and whose number, or amount, or date (within ${MATCH_WINDOW_DAYS} days) agrees, best first, at most 20. It only orders the choices; nothing links without a person's tap. 404 while LINKED_PAPERS is off. ${SINCE_MATCHES}`,
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IssuedDocumentIdParamSchema },
      responses: { 200: json('Ranked files', LinkMatchesSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      on(c);
      const organization = await issuingProfileOf(store, c, 'read');
      const doc = await store.issuing.getById(organization.id, c.req.valid('param').documentId);
      if (!doc) throw new ApiError('NOT_FOUND', 'No such document');
      const name = typeof doc.customer?.name === 'string' ? doc.customer.name : null;
      const ranked = await matchesFor(store, organization.id, { party: name, number: String(doc.number), amountMinor: doc.grossMinor, currency: doc.currency, date: doc.documentDate });
      return c.json({ items: ranked.map((r) => ({ receipt: serializeExpenseReceipt(r.item), matchedBy: r.matchedBy })) }, 200);
    },
  );

  // The picker reads the receipts library's To review files, so it is mounted only where RECEIPTS_LIBRARY is on (MUT-389).
  if (receiptsLibrary) {
    app.openapi(
      createRoute({
        method: 'get',
        path: '/v1/receipts/{receiptId}/link-targets',
        tags: ['Receipts'],
        summary: 'Where a To-review file could be linked (MUT-2178)',
        description: `The Link to… picker: Matches first (the shared matcher against what the reader found on the file, ±${MATCH_WINDOW_DAYS} days), then the profile's newest supplier bills, expenses and issued documents, filtered by \`q\` (name, number or amount), at most ${GROUP_MAX} each. Read only; 404 RECEIPT_NOT_FOUND for a file that is not this profile's; 404 while LINKED_PAPERS is off. ${SINCE}`,
        security: PERSON,
        middleware: [requireScope('expenses:read')] as const,
        request: { params: ReceiptIdParamSchema, query: LinkTargetsQuerySchema },
        responses: { 200: json('Targets', LinkTargetsSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
      }),
      async (c) => {
        on(c);
        const { organization } = sessionAuth(c);
        const receipt = await store.expenseReceipts.getById(organization.id, c.req.valid('param').receiptId);
        if (!receipt) throw new ApiError('NOT_FOUND', 'No such receipt', { reason: 'RECEIPT_NOT_FOUND' });
        const q = fold(c.req.valid('query').q);
        const target = fileSide(receipt);
        const money = (minor: bigint, currency: string) => formatMoney({ minor, currency: currency as Currency }).replace(/[^\d.,-]/g, '');
        const hit = (parts: Array<string | null | undefined>) => q === '' || parts.some((p) => fold(p).includes(q));
        type Row = { type: 'bill' | 'expense' | 'issued'; id: string; title: string | null; number: string | null; docType: IssuedDocumentRecord['docType'] | null; date: string; amount: string; currency: Currency; side: MatchSide };
        const bills: Row[] = [];
        if (isBusinessProfile(organization)) {
          const page = await store.bills.list(organization.id, {}, { limit: READ_MAX, cursor: null });
          for (const b of page.items) bills.push({ type: 'bill', id: b.id, title: b.vendor, number: b.reference, docType: null, date: b.issueDate, amount: money(b.grossMinor, b.currency), currency: b.currency as Currency, side: { party: b.vendor, number: b.reference, amountMinor: b.grossMinor, currency: b.currency, date: b.issueDate } });
        }
        const expensePage = await store.expenses.list(organization.id, {}, { limit: READ_MAX, cursor: null });
        const expenses: Row[] = expensePage.items.map((e) => ({ type: 'expense', id: e.id, title: e.title ?? e.vendor, number: null, docType: null, date: e.occurredOn, amount: money(e.amountMinor, e.currency), currency: e.currency as Currency, side: { party: e.vendor, number: null, amountMinor: e.amountMinor, currency: e.currency, date: e.occurredOn } }));
        const issued: Row[] = [];
        try {
          const doc = await issuingProfileOf(store, c, 'read');
          const page = await store.issuing.list(doc.id, {}, { limit: READ_MAX, cursor: null });
          for (const d of page.items) {
            const name = typeof d.customer?.name === 'string' ? d.customer.name : null;
            issued.push({ type: 'issued', id: d.id, title: name, number: String(d.number), docType: d.docType, date: d.documentDate, amount: money(d.grossMinor, d.currency), currency: d.currency as Currency, side: { party: name, number: String(d.number), amountMinor: d.grossMinor, currency: d.currency, date: d.documentDate } });
          }
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
        }
        const searchable = (r: Row) => hit([r.title, r.number, r.amount]);
        const strip = (row: Row) => ({ type: row.type, id: row.id, title: row.title, number: row.number, docType: row.docType, date: row.date, amount: row.amount, currency: row.currency });
        const matches = rankMatches(target, [...bills, ...expenses, ...issued], (r) => ({ ...r.side, id: r.id }), MATCH_WINDOW_DAYS, GROUP_MAX).map((m) => strip(m.item));
        const group = (rows: Row[]) => rows.filter(searchable).slice(0, GROUP_MAX).map(strip);
        return c.json({ matches: q === '' ? matches : matches.filter((m) => hit([m.title, m.number, m.amount])), bills: group(bills), expenses: group(expenses), issued: group(issued) }, 200);
      },
    );
  }

  return app;
}
