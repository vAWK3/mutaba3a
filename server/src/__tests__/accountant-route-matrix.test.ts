import { OWN_DOCUMENT_REQUEST_ENDPOINTS } from '../routes/own-document-requests.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { SESSION_ORGANIZATION_INDEPENDENT_ROUTES } from '../app.js';
import { buildRouteAccessIndex, type RouteAccessIndex } from '../auth/middleware.js';
import { ACCOUNTANT_EXCLUDED_ROUTES, accountantMayRead } from '../auth/writability.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { ADMIN, issuingHarness, businessOf, expenseOn, idem, receiptedExpenseOn, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-559 (ADR-245): every profile-scoped route a session can call, enumerated from the published contract and the
 * route-access index (never a hand list of what is enforced), called as an accountant on a profile shared with them:
 *  - every write answers 403 READ_ONLY_PROFILE, ACCOUNTANT_READ_ONLY (layer 1, the method gate);
 *  - every GET outside the derived allowlist answers the same (layer 2, D1);
 *  - every allowlisted GET answers, and the list reads carry only the shared profile's rows.
 * The allowlist below is what the derivation yields today: a GET added later that it lets in fails here until it is
 * looked at and added, so nothing becomes readable to an accountant by accident.
 */
/** MUT-665: a read that is a POST only for its body; routes-statements.test.ts prints it as an accountant. */
const ALLOWED_READ_POSTS = ['POST /v1/customers/{customerId}/statement/pdf', 'POST /v1/receipts/zip-ticket', 'POST /v1/issued-documents/zip-ticket', 'POST /v1/issued-documents/download-check', 'POST /v1/period-downloads/documents-job', 'POST /v1/search'];
/** MUT-1599 (Basel 2026-12-13, A): the writes every accountant with a grant makes: their own internal notes (routes-issued-document-notes.test.ts runs them). */
const ALLOWED_NOTE_WRITES = ['POST /v1/issued-documents/{documentId}/notes', 'PATCH /v1/issued-documents/{documentId}/notes/{noteId}', 'DELETE /v1/issued-documents/{documentId}/notes/{noteId}', 'POST /v1/issued-documents/{documentId}/notes/{noteId}/restore'];

const ALLOWED_GETS = [
  'GET /v1/attachments',
  'GET /v1/attachments/{attachmentId}/download',
  // MUT-799 (TD-390): what a firm owes, read under the grant (bills:read; every bills write stays refused).
  // MUT-1883: the business profile as one record (an accountant reads the issuing setup too).
  'GET /v1/business-brand',
  // MUT-2012 (BUSINESS_PAPERS): an accountant reads the papers, their history and a file under the grant.
  'GET /v1/business-papers',
  'GET /v1/business-papers/{kind}/file',
  'GET /v1/business-papers/{kind}/history',
  // MUT-2400: the accountant's own office's custom types (the route answers 404 without a writing grant and Makhzan).
  'GET /v1/business-papers/types',
  'GET /v1/bill-payments',
  'GET /v1/bill-payments/{billPaymentId}',
  'GET /v1/bills',
  'GET /v1/bills/{billId}',
  'GET /v1/bills/{billId}/link-matches',
  // MUT-1060, MUT-1061: the books check's reads (an accountant reads a client's report; every fix is a write, refused).
  'GET /v1/books-check/batches/{batchId}',
  'GET /v1/books-check/counts',
  'GET /v1/books-check/latest',
  'GET /v1/conversions',
  'GET /v1/conversions/{conversionId}',
  'GET /v1/customer-balances', // MUT-664: the balances the statement already shows, every client at once
  'GET /v1/customers',
  'GET /v1/customers/{customerId}',
  'GET /v1/customers/{customerId}/statement',
  // MUT-2274: the ways to pay chosen for a customer (account number masked for the accountant).
  'GET /v1/customers/{customerId}/pay-methods',
  // MUT-2322 (COLLECTIONS): an accountant reads a customer's collections, the list and the policy (customers:read).
  'GET /v1/collections',
  'GET /v1/collections/policy',
  'GET /v1/customers/{customerId}/collections',
  // MUT-2323: an evidence file of a collection file (the handler answers 404 for an id nobody uploaded).
  'GET /v1/customers/{customerId}/collections/{currency}/case/evidence/{evidenceId}/file',
  'GET /v1/expense-categories',
  'GET /v1/expense-groups',
  'GET /v1/expense-groups/{groupId}',
  'GET /v1/expense-groups/{groupId}/summary',
  'GET /v1/expenses',
  'GET /v1/expenses/needs-receipt',
  'GET /v1/expenses/streak',
  'GET /v1/expenses/{expenseId}',
  'GET /v1/expenses/{expenseId}/link-matches',
  'GET /v1/expenses/{expenseId}/receipts/{receiptId}/download',
  // MUT-660: documents due, read under the grant when the owner holds `invoicing`.
  'GET /v1/documents-due',
  'GET /v1/documents-due/count',
  // MUT-2008, MUT-2219: an accountant reads a profile's repeat schedules and a document's repeat.
  'GET /v1/issued-documents/{documentId}/repeat',
  // MUT-2545: the quotes page and a quote's rounds; never a quote not sent yet.
  'GET /v1/quotes',
  'GET /v1/issued-documents/{documentId}/rounds',
  'GET /v1/repeat-schedules',
  'GET /v1/repeat-schedules/{scheduleId}',
  // MUT-1651 (D9): income marked not for invoice; money, never an expense row without a receipt.
  'GET /v1/income/without-document',
  // MUT-2386: the documents and the Owed and Received money beside them; money only, never an expense row.
  'GET /v1/income/amounts',
  // MUT-568: issued documents, read under the grant when the owner holds `invoicing`.
  'GET /v1/issued-documents',
  'GET /v1/issued-documents/{documentId}',
  // MUT-1641 (ADR-496, M6): the chip counts and a document's log; recipients come back null for an accountant.
  'GET /v1/issued-documents/counts', 'GET /v1/issued-documents/without-allocation',
  'GET /v1/issued-documents/{documentId}/events',
  'GET /v1/issued-documents/{documentId}/link-matches',
  // MUT-1599: a document's internal notes; the accountant adds and changes their own (ALLOWED_NOTE_WRITES).
  'GET /v1/issued-documents/{documentId}/notes',
  'GET /v1/issued-documents/{documentId}/pdf',
  'GET /v1/issuer',
  // MUT-646: the setup and the logo.
  'GET /v1/issuer/logo',
  // MUT-1633: the signature and stamp images, like the logo.
  'GET /v1/issuer/signature',
  'GET /v1/issuer/stamp',
  'GET /v1/issuing/setup',
  'GET /v1/issuing/rules',
  // MUT-647: invoices issued elsewhere, and their files.
  'GET /v1/issuing/external-invoices',
  'GET /v1/issuing/external-invoices/{externalInvoiceId}/file',
  // MUT-571: whether the profile is connected to the Tax Authority.
  'GET /v1/issuing/tax-authority',
  // MUT-1952 (ADR-560): the profile's issues the Tax Authority holds; an accountant reads them (the desk's own list is under /v1/clients).
  'GET /v1/issuing/allocation-holds',
  'GET /v1/issuing/styles',
  'GET /v1/issuing/gaps',
  // MUT-2657: the matters, whose names, fee, money and expenses the accountant already reads as projects and summaries.
  'GET /v1/matters',
  // MUT-569: the uniform file.
  'GET /v1/issuing/uniform-file',
  // MUT-1321: the sends of the uniform files to the Tax Authority (a read; sending is an owner write).
  'GET /v1/issuing/uniform-file/transmissions',
  // MUT-1472 (ADR-482): the client's cards and bank accounts (tails, to reconcile).
  'GET /v1/payment-accounts',
  'GET /v1/payment-accounts/{paymentAccountId}',
  // MUT-2274: the business's ways to pay, read under the grant (account number masked).
  'GET /v1/pay-methods',
  // MUT-1443 (ADR-493): the client's cheques (to clear, bounced); never a write.
  'GET /v1/cheques',
  'GET /v1/cheques/{chequeId}',
  // MUT-2057: the bank's return reasons (pack data).
  'GET /v1/cheques/return-reasons',
  'GET /v1/cheques/to-confirm',
  // Supplier credit notes sit beside the bills the accountant reads; never a write.
  'GET /v1/supplier-credits',
  'GET /v1/supplier-credits/suggest',
  'GET /v1/supplier-credits/{creditId}',
  'GET /v1/issuing/settings',
  // MUT-1607 (due suggestion), the document-consent read, MUT-1486 (the VAT period that holds today): reads, never a write.
  'GET /v1/issuing/due-suggestion',
  'GET /v1/issuing/type-suggestion',
  // MUT-2829: what to ask before a receipt is issued: a read, never a write.
  'GET /v1/issuing/recorded-money',
  'GET /v1/issuing/requests/{idempotencyKey}',
  'GET /v1/issuing/order-ref-suggestion',
  'GET /v1/issuing/document-consents',
  // MUT-1274 (AC6): the day closes and the X, which an accountant reads and downloads; closing stays an owner write.
  'GET /v1/issuing/day-closes',
  'GET /v1/issuing/day-closes/current',
  'GET /v1/issuing/day-closes/{id}',
  'GET /v1/expenses/vat-period',
  // MUT-1795: the VAT at risk on the client's Needs receipt (read, as Needs receipt).
  'GET /v1/expenses/vat-at-risk',
  'GET /v1/payments',
  // MUT-2560: which payment already recorded this may be; the same rows as GET /v1/payments.
  'GET /v1/payments/lookalikes',
  // MUT-314: the period download's mint, tagged expenses/payments/attachments:read (no list edit: D7).
  'GET /v1/period-downloads/documents-job',
  'GET /v1/period-downloads/ticket',
  'GET /v1/payments/{paymentId}',
  // MUT-575: a client's feed, admitted by its scope tags alone (expenses, payments and conversions read).
  'GET /v1/profile-entries',
  'GET /v1/projects',
  'GET /v1/projects/{projectId}',
  'GET /v1/receipts',
  'GET /v1/receipts/counts',
  'GET /v1/receipts/{receiptId}',
  'GET /v1/receipts/{receiptId}/download',
  'GET /v1/receipts/{receiptId}/link-targets',
  // MUT-1143: the original email behind a receipt from email.
  'GET /v1/receipts/{receiptId}/original-email',
  'GET /v1/receivables',
  // MUT-1662: the Written off bucket reads like the Owed list.
  'GET /v1/receivables/written-off',
  'GET /v1/receivables/{receivableId}',
  'GET /v1/receivables/{receivableId}/credits',
  // MUT-1515..1517 (BUDGET): an accountant reads a client's budgets.
  'GET /v1/profile/fiscal-year', 'GET /v1/budgets', 'GET /v1/budgets/suggestions', 'GET /v1/budgets/question-sets', 'GET /v1/budgets/glimpse', 'GET /v1/budgets/{budgetId}', 'GET /v1/budgets/{budgetId}/month/{month}', 'GET /v1/budget-lines/{lineId}',
  // MUT-2452 (OWN_WITHDRAWALS): what the owners took, amount, date and who.
  'GET /v1/own-withdrawals', 'GET /v1/own-withdrawals/{withdrawalId}',
  // MUT-2007 (SAVED_ITEMS): reads under the grant (MUT-2008's repeat reads are listed beside documents due).
  'GET /v1/saved-items',
  'GET /v1/summaries/activity',
  'GET /v1/summaries/customers/{customerId}',
  'GET /v1/summaries/expenses',
  'GET /v1/summaries/organization',
  'GET /v1/summaries/payables',
  'GET /v1/summaries/period',
  'GET /v1/summaries/projects/{projectId}',
  // MUT-1322: withholding tax per client for the annual return (summaries:read).
  'GET /v1/summaries/withholding',
  // MUT-313: the VAT summary an owner hands the accountant (bills:read and summaries:read, both theirs).
  'GET /v1/summaries/vat',
  'GET /v1/summaries/vat/rows',
  // MUT-2071: the desk band's balances (summaries:read + bills:read, as the VAT summary).
  'GET /v1/summaries/books',
  'GET /v1/vendors',
  'GET /v1/vendors/{vendorId}',
  // MUT-1990: the Suppliers list, counts of the expenses the accountant may see.
  'GET /v1/suppliers',
  // MUT-2551: the Suppliers list: names, this year's receipted spend and open bills, all of which an accountant already reads.
  'GET /v1/suppliers/overview',
  // MUT-1472: "As last time" reads the client's expenses.
  'GET /v1/vendors/{vendorId}/last-payment',
].sort();

/** The queries a route requires, so the call reaches it. */
const QUERIES: Record<string, string> = {
  'GET /v1/summaries/period': '?from=2026-11-01&to=2026-11-30&currency=ILS',
  'GET /v1/summaries/vat': '?from=2026-11-01&to=2026-11-30',
  'GET /v1/summaries/books': '?from=2026-11-01&to=2026-11-30',
  'GET /v1/payments/lookalikes': '?currency=ILS&amount=100.00&receivedOn=2026-11-05',
  'GET /v1/summaries/vat/rows': '?from=2026-11-01&to=2026-11-30&currency=ILS&side=output',
  'GET /v1/customers/{customerId}/statement': '?currency=ILS',
  'GET /v1/period-downloads/ticket': '?type=report&from=2026-10&to=2026-10',
  'GET /v1/period-downloads/documents-job': '?from=2026-10&to=2026-10',
  'GET /v1/issuing/uniform-file': '?from=2026-11-01&to=2026-11-05',
  'GET /v1/books-check/counts': '?month=2026-11',
  'GET /v1/budgets/suggestions': '?year=2026',
  'GET /v1/budgets/glimpse': '?month=2026-11',
  'GET /v1/issuing/document-consents': '?email=client@example.com',
};
const PLACEHOLDER = '00000000-0000-4000-8000-0000000000aa';
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

interface Operation {
  key: string;
  method: string;
  path: string;
  session: boolean;
}

let h: AccountantHarness;
let owner: Person;
let accountant: Person;
let profileId: string;
let operations: Operation[];
/** Profile-scoped routes only an API key may call (Malafat's): an accountant's session is refused before any profile. */
let keyOnly: Operation[];
let routeAccess: RouteAccessIndex;
/** One real record of the shared profile per path parameter, so every allowlisted detail GET runs its handler to the end. */
const ids: Record<string, string> = {};
let storage: MemoryAttachmentStorage;
const keyOf = (url: string) => new URL(url).pathname.replace(/^\/+/, '').replace(/^upload\//, '');

const hono = (path: string) => path.replace(/\{([^}]+)\}/g, ':$1');
const scopesOf = (op: Operation) => routeAccess.get(`${op.method} ${hono(op.path)}`)?.scopes ?? [];
const concrete = (path: string) => path.replace(/\{[^}]+\}/g, PLACEHOLDER);
const call = (op: Operation, query = '') =>
  h.app.request(`${concrete(op.path)}${query}`, {
    method: op.method,
    headers: { ...accountant.on(profileId), 'content-type': 'application/json', 'if-match': '1', ...idem() },
    ...(op.method === 'GET' || op.method === 'DELETE' ? {} : { body: '{}' }),
  });

beforeAll(async () => {
  storage = new MemoryAttachmentStorage();
  // MUT-507: the invoice inbox is mounted (INVOICE_INBOX, on the OCR reader), so its routes are walked too: never an accountant's.
  // MUT-2856: money rights on, so Malafat's two routes refuse an accountant themselves instead of answering 404 first.
  h = issuingHarness({ malafatMoneyRights: true, quotes: true, ownWithdrawals: true, entitlementsApi: true, partnerApps: true, issuingDevices: { on: true }, customerReminders: true, collections: true, howToPay: true, businessPapers: true, repeatDocuments: true, savedItems: true, budget: true, cheques: true, supplierCredits: true, linkedPapers: true, vatAtRisk: true, reviewInbox: true, booksCheck: { fx: null }, receiptsLibrary: true, attachments: storage, periodDownloads: true, documentsZipJob: true, receiptReading: { ocr: { read: async () => Promise.reject(new Error('not read here')) }, dispatcher: { enqueue: async () => undefined } }, invoiceInbox: { dispatcher: { enqueue: async () => undefined }, forAll: true }, invoiceCopies: true, taxAuthority: { client: new FakeTaxAuthority(), box: new TokenBox('matrix-secret-with-at-least-32-characters'), stateSecret: 'matrix-state', accountingSoftwareNumber: 987654321 } });
  owner = await person(h, { displayName: 'Basel Sader' });
  profileId = await businessOf(h, owner, 'Sader Studio');
  const other = await businessOf(h, owner, 'Other Studio');
  ids.otherProfileId = other;
  await receiptedExpenseOn(h, owner, profileId, 'Shared paper');
  await expenseOn(h, owner, other, 'Private rent');
  // MUT-799: the owner's other profile is a firm with a bill of its own; the accountant has no grant there.
  expect((await h.app.request(`/admin/v1/organizations/${other}`, json({ firmEnabled: true, ownerUserIds: [owner.userId] }, ADMIN, 'PATCH'))).status).toBe(200);
  const otherBill = await h.app.request('/v1/bills', json({ vendor: 'Private Landlord', currency: 'ILS', amount: '900.00', issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Private rent bill' }, { ...owner.on(other), ...idem() }));
  expect(otherBill.status).toBe(201);
  ids.otherBillId = (await read(otherBill)).id as string;
  // MUT-799: the shared profile is a firm, so the bills routes answer for the accountant (bills are a firm feature).
  expect((await h.app.request(`/admin/v1/organizations/${profileId}`, json({ firmEnabled: true, ownerUserIds: [owner.userId] }, ADMIN, 'PATCH'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Haddad Trading' }, { ...owner.on(profileId), ...idem() })));
  await h.app.request('/v1/customers', json({ name: 'Hidden Client' }, { ...owner.on(other), ...idem() }));
  const as = () => ({ ...owner.on(profileId), ...idem() });
  const seed = async (path: string, body: object) => {
    const res = await h.app.request(path, json(body, as()));
    if (res.status !== 201 && res.status !== 200) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return read(res);
  };
  ids.customerId = customer.id;
  ids.projectId = (await seed('/v1/projects', { customerId: customer.id, name: 'Rebrand', currency: 'ILS' })).id;
  // MUT-1443: paid by cheque, so the cheque reads have a row.
  const received = await seed('/v1/income', { kind: 'received', amount: '50.00', currency: 'ILS', occurredOn: '2026-11-01', customerId: customer.id, method: 'CHEQUE', cheque: { number: '1', bankCode: '12', branch: '600', account: '123456', maturityOn: '2026-12-01' } });
  ids.paymentId = received.id;
  ids.chequeId = received.cheque.id;
  ids.billId = (await seed('/v1/bills', { vendor: 'Al-Quds Stationery', currency: 'ILS', amount: '117.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 }, issueDate: '2026-11-01', dueDate: '2026-12-01', title: 'Paper' })).id;
  // MUT-1472: a card, and the bill's vendor (its last payment answers from the bill payment's expense).
  ids.paymentAccountId = (await seed('/v1/payment-accounts', { kind: 'CARD', tail: '4417' })).id;
  ids.vendorId = (await (h.store as MemoryLedgerStore).vendors.search(profileId, 'Al-Quds', 1))[0]!.vendor.id;
  ids.billPaymentId = (await seed('/v1/bill-payments', { currency: 'ILS', amount: '50.00', paidOn: '2026-11-05', method: 'BANK', allocations: [{ billId: ids.billId, amount: '50.00' }] })).id;
  ids.receivableId = (await seed('/v1/income', { kind: 'owed', amount: '80.00', currency: 'ILS', occurredOn: '2026-11-01', customerId: customer.id })).id;
  ids.conversionId = (await seed('/v1/conversions', { occurredOn: '2026-11-01', amount: '100.00', currency: 'USD', toAmount: '365.00', toCurrency: 'ILS' })).id;
  const budget = await seed('/v1/budgets', { fiscalYear: 2026, lines: [{ direction: 'OUT', currency: 'ILS', amounts: { '2026-11': '100.00' } }] });
  ids.budgetId = budget.budget.id;
  ids.lineId = budget.lines[0].id;
  ids.month = '2026-11';
  ids.withdrawalId = (await h.store.ownWithdrawals.create({ organizationId: profileId, personUserId: owner.userId, amountMinor: 10_000n, currency: 'ILS', occurredOn: '2026-11-02', note: null, noteFrom: null }, h.now())).id;
  ids.groupId = (await seed('/v1/expense-groups', { name: 'Jordan trip', startOn: '2026-11-01', endOn: '2026-11-03' })).id;
  ids.expenseId = await expenseOn(h, owner, profileId, 'Printer ink');
  const file = { filename: 'ink.pdf', mimeType: 'application/pdf', sizeBytes: 2048 };
  const expenseReceipt = await seed(`/v1/expenses/${ids.expenseId}/receipts`, file);
  storage.put(keyOf(expenseReceipt.upload.url), { sizeBytes: file.sizeBytes, contentType: file.mimeType });
  expect((await h.app.request(`/v1/expenses/${ids.expenseId}/receipts/${expenseReceipt.receipt.id}/complete`, { method: 'POST', headers: owner.on(profileId) })).status).toBe(200);
  ids.expenseReceiptId = expenseReceipt.receipt.id;
  const library = await seed('/v1/receipts/uploads', file);
  storage.put(keyOf(library.upload.url), { sizeBytes: file.sizeBytes, contentType: file.mimeType });
  expect((await h.app.request(`/v1/receipts/${library.receipt.id}/complete`, { method: 'POST', headers: owner.on(profileId) })).status).toBe(200);
  ids.receiptId = library.receipt.id;
  // MUT-1800: the library receipt read as a credit note makes a supplier credit, so its reads have a real one.
  const creditNote = (await h.store.expenseReceipts.getById(profileId, ids.receiptId!))!;
  expect((await h.store.expenseReceipts.setSuggested(profileId, creditNote.id, creditNote.version, { readerVersion: 't', documentKind: { value: 'CREDIT_NOTE', source: 'ocr', confidence: 0.95 } } as never)).kind).toBe('updated');
  ids.creditId = (await seed('/v1/supplier-credits', { receiptId: ids.receiptId, vendor: 'Al-Quds Stationery', currency: 'ILS', amount: '10.00', issueDate: '2026-11-05' })).id as string;
  QUERIES['GET /v1/supplier-credits/suggest'] = `?creditId=${ids.creditId}`;
  // Attachments are Malafat's to write (an owned profile has no key), so the store makes one.
  const attachment = await h.store.attachments.create({ organizationId: profileId, kind: 'INVOICE', filename: 'invoice.pdf', mimeType: 'application/pdf', sizeBytes: 2048, customerId: customer.id, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null }, h.now());
  const attachmentKey = `attachments/${profileId}/${attachment.id}`;
  await h.store.attachments.setKey(profileId, attachment.id, attachmentKey);
  storage.put(attachmentKey, { sizeBytes: 2048, contentType: 'application/pdf' });
  await h.store.attachments.complete(profileId, attachment.id, h.now());
  ids.attachmentId = attachment.id;
  // MUT-568: the owner issues one tax invoice, so every issuing GET reads a real document.
  await h.store.features.grant({ userId: owner.userId, feature: 'invoicing', grantedBy: 'test', at: h.now(), audit: [] });
  await h.app.request('/v1/issuer', json({ legalName: 'Sader Studio', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, owner.on(profileId), 'PUT'));
  await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, owner.on(profileId), 'PUT'));
  await h.store.issuing.addLogo(profileId, { contentType: 'image/png', bytes: new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')), sha256: '0'.repeat(64) }, h.now());
  // MUT-1633: a signature and a stamp, so their GETs answer 200.
  for (const kind of ['signature', 'stamp'] as const) await h.store.issuing.addSignImage(profileId, kind, { contentType: 'image/png', bytes: new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')), sha256: '0'.repeat(64) }, h.now());
  ids.documentId = (await seed('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-11-01', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] })).id;
  // MUT-2545: a quote, so its rounds read a real one.
  ids.quoteId = (await seed('/v1/issued-documents', { docType: 'QUOTE', documentDate: '2026-11-01', currency: 'ILS', language: 'en', customerId: customer.id, lines: [{ description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] })).id;
  // MUT-1274: the owner closes the day, so the close reads a real Z.
  ids.dayCloseId = (await seed('/v1/issuing/day-closes', {})).id;
  // MUT-647: an invoice issued elsewhere on the Owed, so its list and its file read a real one.
  const externalKey = `attachments/${profileId}/00000000-0000-4000-8000-0000000000e7`;
  storage.put(externalKey, { sizeBytes: 64, contentType: 'application/pdf' });
  const external = await h.store.issuing.attachExternal(
    { organizationId: profileId, entryKind: 'OWED', entryId: ids.receivableId!, attachmentId: '00000000-0000-4000-8000-0000000000e7', number: '3381', documentDate: '2026-11-01', createdByUserId: owner.userId, createdAt: h.now() },
    { filename: 'invoice-3381.pdf', mimeType: 'application/pdf', sizeBytes: 64, storageKey: externalKey, customerId: customer.id, paymentId: null, requestId: null },
  );
  ids.externalInvoiceId = external.record.id;
  QUERIES['GET /v1/issuing/recorded-money'] = `?customerId=${customer.id}&currency=ILS`;
  QUERIES['GET /v1/issuing/order-ref-suggestion'] = `?customerId=${customer.id}`;
  QUERIES['GET /v1/issuing/external-invoices'] = `?entryKind=OWED&entryIds=${ids.receivableId}`;
  accountant = await shared(h, owner, profileId);
  await expenseOn(h, accountant, accountant.personalId, 'My own lunch');
  // MUT-56: the seeded files stand for ones scanned clean, so every download handler runs to the end.
  await markAllClean(h.store);

  const doc = (await read(await h.app.request('/openapi.json'))) as { paths: Record<string, Record<string, Loose>> };
  routeAccess = buildRouteAccessIndex(h.app.openAPIRegistry.definitions, h.app.routes);
  const isSession = (security: Array<Record<string, unknown>>) => security.some((req) => 'session' in req || 'deviceSession' in req);
  const all = Object.entries(doc.paths)
    .filter(([path]) => path.startsWith('/v1/'))
    .flatMap(([path, item]) =>
      METHODS.filter((m) => item[m] && (item[m].security ?? []).length > 0).map((m) => ({ key: `${m.toUpperCase()} ${path}`, method: m.toUpperCase(), path, session: isSession(item[m].security) })),
    )
    // Profile-scoped: everything that acts on one profile (a session names it in X-Mutaba3a-Profile, a key implies it).
    // MUT-1882: /v1/people/* is dark (404) without the payroll vault this harness leaves out; see routes-people-directory.test.ts.
    // MUT-1280: /v1/ledger/* (the Bookkeeper's door) is dark without GENERAL_LEDGER; see routes-general-ledger.test.ts.
    // MUT-2687: a client's own document requests are dark without CLIENT_ANSWERS; see routes-own-document-requests.test.ts.
    .filter((op) => !SESSION_ORGANIZATION_INDEPENDENT_ROUTES.has(`${op.method} ${hono(op.path)}`) && !op.path.startsWith('/v1/operator/') && !op.path.startsWith('/v1/people/') && !op.path.startsWith('/v1/ledger/') && !OWN_DOCUMENT_REQUEST_ENDPOINTS.has(`${op.method} ${hono(op.path)}`));
  operations = all.filter((op) => op.session);
  keyOnly = all.filter((op) => !op.session);
});

describe('the accountant route matrix (MUT-559)', () => {
  it('walks a non-trivial inventory of profile-scoped routes', () => {
    expect(operations.length + keyOnly.length).toBeGreaterThan(110);
    expect(operations.length).toBeGreaterThan(70);
  });

  it('refuses every key-only profile route (Malafat’s writes and reads) with a 403 before any profile is selected', async () => {
    const wrong: string[] = [];
    for (const op of keyOnly) {
      const res = await call(op);
      if (res.status !== 403) wrong.push(`${op.key} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('derives exactly the reviewed GET allowlist from the routes’ scope tags (D1)', () => {
    const allowed = operations.filter((op) => op.method === 'GET' && accountantMayRead(`${op.method} ${hono(op.path)}`, scopesOf(op))).map((op) => op.key).sort();
    expect(allowed).toEqual(ALLOWED_GETS);
    // The records export has no scope tag, so it is refused (an accountant downloads a period instead, MUT-314).
    expect(allowed).not.toContain('GET /v1/records-export');
  });

  it('refuses every write with 403 READ_ONLY_PROFILE, ACCOUNTANT_READ_ONLY, before the route runs', async () => {
    const writes = operations.filter((op) => op.method !== 'GET' && !ALLOWED_READ_POSTS.includes(op.key) && !ALLOWED_NOTE_WRITES.includes(op.key));
    expect(operations.filter((op) => ALLOWED_NOTE_WRITES.includes(op.key)).map((op) => op.key).sort()).toEqual([...ALLOWED_NOTE_WRITES].sort());
    expect(writes.length).toBeGreaterThan(30);
    const wrong: string[] = [];
    for (const op of writes) {
      const res = await call(op);
      const body = await read(res);
      if (res.status !== 403 || body.error?.details?.reason !== 'ACCOUNTANT_READ_ONLY') wrong.push(`${op.key} → ${res.status} ${JSON.stringify(body.error ?? body)}`);
    }
    expect(wrong).toEqual([]);
  });

  it('refuses every GET outside the allowlist the same way', async () => {
    const refused = operations.filter((op) => op.method === 'GET' && !ALLOWED_GETS.includes(op.key));
    expect(refused.length).toBeGreaterThan(5);
    const wrong: string[] = [];
    for (const op of refused) {
      const res = await call(op);
      const body = await read(res);
      if (res.status !== 403 || body.error?.details?.reason !== 'ACCOUNTANT_READ_ONLY') wrong.push(`${op.key} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('answers every allowlisted GET on a real record of the shared profile, its handler run to the end under the store guard', async () => {
    const wrong: string[] = [];
    for (const key of ALLOWED_GETS) {
      const op = operations.find((o) => o.key === key)!;
      // The expense's receipt and the library's receipt are both {receiptId}.
      const path = op.path.replace(/\{([^}]+)\}/g, (_m, name: string) => (name === 'receiptId' && op.path.startsWith('/v1/expenses/') ? ids.expenseReceiptId : op.path.endsWith('/rounds') ? ids.quoteId : name === 'id' && op.path.startsWith('/v1/issuing/day-closes/') ? ids.dayCloseId : name === 'batchId' || name === 'scheduleId' || name === 'evidenceId' ? PLACEHOLDER : name === 'currency' ? 'ILS' : name === 'kind' ? 'books_approval' : ids[name]) ?? `missing-${name}`);
      const res = await h.app.request(`${path}${QUERIES[key] ?? ''}`, { headers: accountant.on(profileId) });
      // The streak is a person's own personal profile's (409 NOT_PERSONAL on a shared business profile).
      // No zip was asked for (MUT-1640). A schedule nobody made (MUT-2008) and a kind with no paper (MUT-2012) are 404 from the handler too. A batch nobody uploaded is 404 from the handler itself (MUT-1061), after the guard let the accountant in; so is the original email of a receipt that was uploaded (MUT-1143).
      const expected = key === 'GET /v1/expenses/streak' ? 409 : key === 'GET /v1/issued-documents/{documentId}/repeat' ? 200 : key === 'GET /v1/books-check/batches/{batchId}' || key === 'GET /v1/receipts/{receiptId}/original-email' || key === 'GET /v1/repeat-schedules/{scheduleId}' || key === 'GET /v1/business-papers/{kind}/file' || key === 'GET /v1/business-papers/types' || key === 'GET /v1/period-downloads/documents-job' || key === 'GET /v1/customers/{customerId}/collections/{currency}/case/evidence/{evidenceId}/file' ? 404 : 200;
      if (res.status !== expected) wrong.push(`${key} → ${res.status} ${await res.text()}`);
    }
    expect(wrong).toEqual([]);
  });

  it('every explicit exclusion names a route that exists (a renamed route can’t silently reopen)', () => {
    expect(ACCOUNTANT_EXCLUDED_ROUTES.size).toBeGreaterThan(0);
    for (const endpoint of ACCOUNTANT_EXCLUDED_ROUTES) expect(routeAccess.has(endpoint), endpoint).toBe(true);
  });

  it('refuses the retainer charges by explicit exclusion; their scope stays payments:read for Malafat', async () => {
    const op = operations.find((o) => o.key === 'GET /v1/retainers/{agreementId}/charges')!;
    expect(scopesOf(op)).toEqual(['payments:read']);
    const res = await call(op);
    expect(res.status).toBe(403);
    expect((await read(res)).error.details).toEqual({ reason: 'ACCOUNTANT_READ_ONLY' });
  });

  it('MUT-1646: an accountant with a grant reads the client’s VAT period; on a profile without a grant it is still refused', async () => {
    const res = await h.app.request('/v1/expenses/vat-period', { headers: accountant.on(profileId) });
    expect(res.status).toBe(200);
    expect(await read(res)).toHaveProperty('period');
    const refused = await h.app.request('/v1/expenses/vat-period', { headers: accountant.on(ids.otherProfileId!) });
    expect(refused.status).toBe(404); // a profile the accountant holds no grant on is not theirs to see
  });

  it('the list reads carry only the shared profile’s rows', async () => {
    const get = async (path: string) => read(await h.app.request(path, { headers: accountant.on(profileId) }));
    expect((await get('/v1/expenses')).items.map((e: Loose) => e.title).sort()).toEqual(['Printer ink', 'Shared paper']);
    expect((await get('/v1/customers')).items.map((c: Loose) => c.name)).toEqual(['Haddad Trading']);
    const payments = await get('/v1/payments');
    expect(payments.items).toHaveLength(1);
    expect(payments.items[0].id).toBe(ids.paymentId);
    expect(payments.items[0].amount).toBe('50.00');
    // MUT-799: the firm's bills and payables, and only the shared profile's (the other profile's bill is never listed).
    const bills = await get('/v1/bills');
    expect(bills.items.map((b: Loose) => b.title)).toEqual(['Paper']);
    expect((await get('/v1/bill-payments')).items.map((p: Loose) => p.id)).toEqual([ids.billPaymentId]);
    expect(JSON.stringify(await get('/v1/summaries/payables'))).not.toContain('900.00');
    expect((await h.app.request(`/v1/bills/${ids.otherBillId}`, { headers: accountant.on(profileId) })).status).toBe(404);
    const summary = JSON.stringify(await get('/v1/summaries/organization'));
    expect(summary).not.toContain('Hidden Client');
  });
});
