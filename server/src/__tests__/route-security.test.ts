import { FakeMakhzan, HOOK_SECRET } from './helpers/makhzan.js';
import { IdNumberVault } from '../payroll/id-number.js';
import { HoursSealer } from '../payroll/hours/figures.js';
import { profileIdVault } from '../pii/sealed-id.js';
import { beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { createApp, SESSION_ORGANIZATION_INDEPENDENT_ROUTES } from '../app.js';
import { DELEGATED_PERSON_ROUTES, DELEGATED_PROFILE_PATH_ROUTES } from '../auth/delegation.js';
import { buildRouteAccessIndex, type RouteAccessIndex } from '../auth/middleware.js';
import { domainOfScope, matrixRow } from '../auth/writability.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * ADR-037 decision 5: every /v1 route declares the principals it accepts in its
 * OpenAPI `security`, and authenticate() enforces exactly that declaration.
 * Everything here is generated from the published document, so a new route is
 * covered the moment it exists.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const PLACEHOLDER = '00000000-0000-4000-8000-0000000000aa';
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

/** MUT-42: a hosted profile's expenses — sessions only, never a key. */
/** MUT-717: the four expense reads Malafat's key makes too, on its connected firm (the handlers check that). */
const EXPENSE_KEY_READS = ['GET /v1/entitlements', 'GET /v1/expenses', 'GET /v1/expenses/{expenseId}', 'GET /v1/expenses/{expenseId}/receipts/{receiptId}/download', 'GET /v1/summaries/expenses'];

const EXPENSE_OPERATIONS = [
  'GET /v1/expenses',
  'GET /v1/expenses/{expenseId}',
  'GET /v1/expenses/{expenseId}/receipts/{receiptId}/download',
  'PATCH /v1/expense-categories/{categoryId}',
  'DELETE /v1/expenses/{expenseId}',
  'DELETE /v1/expenses/{expenseId}/receipts/{receiptId}',
  'GET /v1/expense-categories',
  // MUT-2136 (ADR-648): template offers, taking one, and the categories review.
  'GET /v1/expense-categories/offers',
  'POST /v1/expense-categories/offers/apply',
  'POST /v1/expense-categories/review',
  // MUT-339: a personal profile's logging streak.
  'GET /v1/expenses/streak',
  'GET /v1/summaries/expenses',
  'PATCH /v1/expenses/{expenseId}',
  'POST /v1/expense-categories',
  'POST /v1/expenses',
  'POST /v1/expenses/{expenseId}/receipts',
  'POST /v1/expenses/{expenseId}/receipts/{receiptId}/complete',
  // MUT-589 (ADR-255): a saved expense, with its receipts, to another of the person's profiles.
  'GET /v1/expenses/{expenseId}/move-preview',
  'POST /v1/expenses/{expenseId}/move',
  // MUT-267 (ADR-094): expense groups belong to the expenses domain.
  'GET /v1/expense-groups',
  'POST /v1/expense-groups',
  'GET /v1/expense-groups/{groupId}',
  'PATCH /v1/expense-groups/{groupId}',
  'DELETE /v1/expense-groups/{groupId}',
  // MUT-254 (ADR-183): the vendor typeahead belongs to the expenses domain.
  'GET /v1/vendors',
  'GET /v1/vendors/{vendorId}',
  'GET /v1/suppliers',
  // MUT-2551: the portal's Suppliers list and Add supplier.
  'GET /v1/suppliers/overview',
  'POST /v1/vendors',
  'PATCH /v1/vendors/{vendorId}',
  'PUT /v1/expense-groups/{groupId}/expenses/{expenseId}',
  'DELETE /v1/expense-groups/{groupId}/expenses/{expenseId}',
  'GET /v1/expense-groups/{groupId}/summary',
  // MUT-255: the receipts library is the expenses domain too.
  'POST /v1/receipts/uploads',
  'POST /v1/receipts/{receiptId}/upload-url',
  'POST /v1/receipts/{receiptId}/complete',
  'GET /v1/receipts',
  'GET /v1/receipts/counts',
  // MUT-1336: the selection zip's mint (a read: only a ticket is made).
  'POST /v1/receipts/zip-ticket',
  'GET /v1/receipts/{receiptId}',
  'GET /v1/receipts/{receiptId}/download',
  // MUT-1143: the original email behind a receipt from email.
  'GET /v1/receipts/{receiptId}/original-email',
  'PATCH /v1/receipts/{receiptId}/suggestion',
  'POST /v1/receipts/draft-fill',
  // MUT-1421: what kind of document a To-review receipt is.
  'PATCH /v1/receipts/{receiptId}',
  'POST /v1/receipts/{receiptId}/approve',
  // MUT-389: filing onto an existing expense.
  'POST /v1/receipts/{receiptId}/file',
  // MUT-1328: onto another expense of the profile, or back to To review.
  'POST /v1/receipts/{receiptId}/refile',
  // MUT-503: to another of the person's profiles.
  'POST /v1/receipts/{receiptId}/move',
  'DELETE /v1/receipts/{receiptId}',
  // MUT-1472 (ADR-482): the profile's cards and bank accounts, and a vendor's last payment ("As last time").
  'GET /v1/payment-accounts',
  'GET /v1/payment-accounts/{paymentAccountId}',
  'POST /v1/payment-accounts',
  'PATCH /v1/payment-accounts/{paymentAccountId}',
  'DELETE /v1/payment-accounts/{paymentAccountId}',
  'GET /v1/vendors/{vendorId}/last-payment',
  // MUT-1443 (ADR-493): cheques received and paid with.
  'GET /v1/cheques',
  'GET /v1/cheques/{chequeId}',
  'POST /v1/cheques',
  'PATCH /v1/cheques/{chequeId}',
  'POST /v1/cheques/{chequeId}/{action}',
  'POST /v1/cheque-bundles',
  // MUT-1478: a cheque photo read for the person to confirm.
  'POST /v1/cheques/read',
  // MUT-1443: photographed cheques waiting to be confirmed or dismissed.
  'GET /v1/cheques/to-confirm',
  'POST /v1/cheques/to-confirm/{intakeId}/confirm',
  'POST /v1/cheques/to-confirm/{intakeId}/dismiss',
  // Supplier credit notes: their own document kind, applied to bills.
  'GET /v1/supplier-credits',
  'GET /v1/supplier-credits/suggest',
  'GET /v1/supplier-credits/{creditId}',
  'POST /v1/supplier-credits',
  'POST /v1/supplier-credits/{creditId}/applications',
  'POST /v1/supplier-credits/{creditId}/applications/{applicationId}/reverse',
  'POST /v1/supplier-credits/{creditId}/keep',
];

/** MUT-65: personal-profile income capture — session-only (Malafat has its own richer payment/allocation routes). */
// MUT-223 adds the two re-date PATCHes: a person's own entries and captured payments, never a key's.
const INCOME_OPERATIONS = ['POST /v1/income/{incomeId}/payslip', 'POST /v1/income/{incomeId}/payslip/{attachmentId}/complete', 'POST /v1/income', 'DELETE /v1/income/{incomeId}', 'PATCH /v1/income/{incomeId}', 'POST /v1/receivables/{receivableId}/settle', 'PATCH /v1/payments/{paymentId}', 'PUT /v1/payments/{paymentId}/client', 'PUT /v1/payments/{paymentId}/withholding', 'GET /v1/payments/lookalikes'];

/** MUT-453: Malafat's reverse and credit, also open to a person on rows a person recorded (both principals). */
const CORRECTION_OPERATIONS = ['POST /v1/payments/{paymentId}/reverse', 'POST /v1/receivables/{receivableId}/credits'];

/** MUT-161: logged currency conversions — session-only. MUT-194 (ADR-075) adds PATCH and DELETE. */
/** MUT-791: a statement read is the person's own expense data: sessions only, never an API key. */
const BANK_STATEMENT_OPERATIONS = ['POST /v1/bank-statements/reads', 'GET /v1/bank-statements/reads', 'GET /v1/bank-statements/reads/{readId}', 'DELETE /v1/bank-statements/reads/{readId}', 'PUT /v1/bank-statements/reads/{readId}/choices',
  // MUT-1135: Confirm, Undo and Needs receipt.
  'POST /v1/bank-statements/reads/{readId}/confirm', 'POST /v1/bank-statements/reads/{readId}/confirm/undo',
  // MUT-1495: a short-lived signed link to the statement's file and to its first page's thumbnail.
  'GET /v1/bank-statements/reads/{readId}/file', 'GET /v1/bank-statements/reads/{readId}/rows', 'GET /v1/bank-statements/reads/{readId}/thumbnail',
  // MUT-1472: which card or bank account the statement is from.
  'PATCH /v1/bank-statements/reads/{readId}',
  // MUT-2088 (ADR-640): each card or bank account's expected statement day and state.
  'GET /v1/bank-statements/schedule', 'GET /v1/expenses/needs-receipt', 'GET /v1/expenses/vat-period', 'POST /v1/expenses/{expenseId}/receipt-waived',
  // MUT-1795 (ADR-635): the VAT at risk on Needs receipt.
  'GET /v1/expenses/vat-at-risk', 'POST /v1/expenses/vat-at-risk/later', 'DELETE /v1/expenses/vat-at-risk/later',
  // MUT-1651 (ADR-497): the month's "No receipt", its undo, and the Without receipt / Without document buckets.
  'POST /v1/expenses/needs-receipt/waive-month', 'POST /v1/expenses/needs-receipt/waive', 'POST /v1/expenses/needs-receipt/unwaive', 'GET /v1/expenses/without-receipt', 'GET /v1/income/amounts', 'GET /v1/income/without-document',
  // MUT-1060 (ADR-432): the books check reads the person's own expenses and receipts: sessions only, never an API key.
  'POST /v1/books-check/runs', 'GET /v1/books-check/latest', 'GET /v1/books-check/counts',
  // MUT-1061: an upload batch's summary.
  'GET /v1/books-check/batches/{batchId}',
  // MUT-1094: apply, dismiss, Undo, Fix all.
  'POST /v1/books-check/findings/{findingId}/apply', 'POST /v1/books-check/findings/{findingId}/resolve', 'POST /v1/books-check/findings/{findingId}/dismiss', 'POST /v1/books-check/findings/{findingId}/undo', 'POST /v1/books-check/findings/{findingId}/restore',
  'POST /v1/books-check/runs/{runId}/fix-all', 'POST /v1/books-check/fix-alls/{fixAllId}/undo'];

/** MUT-507 (ADR-448 decision 2): the invoice inbox — a person's session or the phone's device session, never a key or Malafat. */
const INCOME_INVOICE_OPERATIONS = [
  'POST /v1/income-invoices/uploads',
  'POST /v1/income-invoices/uploads/complete',
  'GET /v1/income-invoices',
  'GET /v1/income-invoices/counts',
  'GET /v1/income-invoices/{invoiceId}',
  'GET /v1/income-invoices/{invoiceId}/file',
  'PATCH /v1/income-invoices/{invoiceId}',
  'POST /v1/income-invoices/{invoiceId}/discard',
  // Slice 5: approve, and a supplier's bill to receipts.
  'POST /v1/income-invoices/approve',
  'POST /v1/income-invoices/daily-totals/{receivableId}/undo',
  'POST /v1/income-invoices/{invoiceId}/move-to-receipts',
  // MUT-1297 (ADR-458): the copies address, beside the inbox under the same rule.
  'GET /v1/invoice-copies',
  'PUT /v1/invoice-copies/enabled',
  'POST /v1/invoice-copies/replace',
  'GET /v1/invoice-copies/emails',
  // MUT-1489: To review's list and count.
  'GET /v1/review', 'GET /v1/review/counts',
  // MUT-2542: everything waiting on a person.
  'GET /v1/waiting', 'GET /v1/waiting/{source}', 'GET /v1/books/months',
  // MUT-2546: the one search, on a profile and over a person's businesses.
  'POST /v1/search', 'POST /v1/me/search',
  // MUT-1490: re-route and bulk confirm.
  'POST /v1/review/{itemId}/route', 'POST /v1/review/confirm',
  // MUT-2547: Unassigned.
  'GET /v1/unassigned', 'GET /v1/unassigned/count', 'POST /v1/unassigned/mark', 'POST /v1/unassigned/assign', 'POST /v1/unassigned/move', 'POST /v1/unassigned/delete',
];

/** MUT-1456 (ADR-475): bring back, delete and entries are a person's; PATCH and archive stay open to the key too. */
const PROJECT_PERSON_OPERATIONS = ['POST /v1/projects/{projectId}/unarchive', 'DELETE /v1/projects/{projectId}', 'POST /v1/projects/{projectId}/entries', 'DELETE /v1/projects/{projectId}/entries', 'GET /v1/matters'];
const CONVERSION_OPERATIONS = ['POST /v1/conversions', 'GET /v1/conversions', 'GET /v1/conversions/{conversionId}', 'PATCH /v1/conversions/{conversionId}', 'DELETE /v1/conversions/{conversionId}'];
/** MUT-308 (ADR-360): a firm's bills and bill payments — sessions and device sessions only (PERSON), never a key or Malafat. */
const BILL_OPERATIONS = [
  'GET /v1/bills',
  'POST /v1/bills',
  'GET /v1/bills/{billId}',
  'PATCH /v1/bills/{billId}',
  'DELETE /v1/bills/{billId}',
  // MUT-2177: papers linked to a bill.
  'GET /v1/bills/{billId}/link-matches',
  'POST /v1/bills/{billId}/papers',
  'DELETE /v1/bills/{billId}/papers/{receiptId}',
  'GET /v1/bill-payments',
  'POST /v1/bill-payments',
  'GET /v1/bill-payments/{billPaymentId}',
  'POST /v1/bill-payments/{billPaymentId}/reverse',
  // MUT-1468: an expense that was not paid yet made a bill (bills:write).
  'POST /v1/expenses/{expenseId}/make-bill',
  // MUT-2177: the Matches group of the paper link picker.
  'GET /v1/expenses/{expenseId}/link-matches',
  'GET /v1/summaries/payables',
  // MUT-313: the VAT summary reads bills and expenses, so it is session-only.
  'GET /v1/summaries/vat',
  'GET /v1/summaries/vat/rows',
  // MUT-2071: the books band reads bills too, so it is session-only.
  'GET /v1/summaries/books',
];
/** MUT-642: the company/nonprofit lookup — session-only, hosted only. */
const BUSINESS_LOOKUP_OPERATIONS = ['GET /v1/business-lookup'];
/** MUT-568 (ADR-260): issuing — session-only. */
const ISSUING_OPERATIONS = [
  // MUT-1883 (ADR-542): the business profile as one record and its brand's own fields.
  'GET /v1/business-brand',
  'GET /v1/business-brand/logo',
  'GET /v1/business-brand/names',
  'PUT /v1/business-brand',
  'PUT /v1/business-brand/contacts',
  'GET /v1/issuer',
  'PUT /v1/issuer',
  // MUT-646: the setup.
  'PUT /v1/issuer/defaults',
  'PUT /v1/issuer/logo',
  'GET /v1/issuer/logo',
  'DELETE /v1/issuer/logo',
  // MUT-1633: the signature and stamp images, like the logo.
  'PUT /v1/issuer/signature',
  'GET /v1/issuer/signature',
  'DELETE /v1/issuer/signature',
  'PUT /v1/issuer/stamp',
  'GET /v1/issuer/stamp',
  'DELETE /v1/issuer/stamp',
  'PUT /v1/issuing/numbering',
  'GET /v1/issuing/setup',
  'GET /v1/issuing/rules',
  // MUT-647: invoices issued elsewhere.
  'POST /v1/issuing/external-invoices/read',
  'POST /v1/issuing/external-invoices',
  'GET /v1/issuing/external-invoices',
  'GET /v1/issuing/external-invoices/{externalInvoiceId}/file',
  'DELETE /v1/issuing/external-invoices/{externalInvoiceId}',
  // MUT-570: the styles list.
  'GET /v1/issuing/styles',
  'POST /v1/issuing/setup/intro-seen',
  // MUT-571/572: the Tax Authority connection and a held allocation's choice.
  'GET /v1/issuing/tax-authority',
  'POST /v1/issuing/tax-authority/connect',
  'DELETE /v1/issuing/tax-authority',
  'POST /v1/issuing/allocation-decisions',
  'GET /v1/issuing/allocation-holds',
  // MUT-574: checking a received allocation number (a draft, or a saved expense).
  'POST /v1/allocation-numbers/check',
  'POST /v1/expenses/{expenseId}/allocation-check',
  'GET /v1/issuing/settings',
  'PUT /v1/issuing/starting-numbers/{docType}',
  'GET /v1/issuing/gaps',
  // MUT-1274: the day close (Z), its X and the closes.
  'GET /v1/issuing/day-closes/current', 'POST /v1/issuing/day-closes', 'GET /v1/issuing/day-closes', 'GET /v1/issuing/day-closes/{id}',
  // MUT-569: the uniform file.
  'GET /v1/issuing/uniform-file',
  // MUT-1321: sending the uniform files to the Tax Authority.
  'POST /v1/issuing/uniform-file/transmissions',
  'GET /v1/issuing/uniform-file/transmissions',
  'POST /v1/issuing/uniform-file/transmissions/{id}/refresh',
  // MUT-1184: digital-document consent per customer.
  'GET /v1/issuing/document-consents',
  'POST /v1/issuing/document-consents',
  // MUT-1607: a per-document due date suggestion.
  'GET /v1/issuing/due-suggestion',
  'GET /v1/issuing/type-suggestion',
  // MUT-2829: what to ask before a receipt is issued.
  'GET /v1/issuing/recorded-money',
  'GET /v1/issuing/requests/{idempotencyKey}',
  'GET /v1/issuing/order-ref-suggestion',
  'POST /v1/issued-documents/preview',
  'POST /v1/issued-documents',
  'GET /v1/issued-documents',
  'GET /v1/issued-documents/{documentId}',
  // MUT-1641: the status chips' counts and a document's log.
  'GET /v1/issued-documents/counts',
  'GET /v1/issued-documents/{documentId}/events',
  // MUT-1975: what converting a quote would cover and start with (a read).
  'GET /v1/issued-documents/{documentId}/convert-start',
  // MUT-1599: internal notes (a person's session only; never Malafat's delegated token or a key).
  'GET /v1/issued-documents/{documentId}/notes',
  // MUT-2178: a To-review file as a paper, and the Link to… picker's read.
  'POST /v1/issued-documents/{documentId}/papers/from-receipt',
  'GET /v1/receipts/{receiptId}/link-targets',
  'GET /v1/issued-documents/{documentId}/link-matches',
  // MUT-2176: outside papers on an issued document, and the Matches read.
  'POST /v1/issued-documents/{documentId}/papers',
  'POST /v1/issued-documents/{documentId}/papers/{attachmentId}/complete',
  'POST /v1/issued-documents/{documentId}/papers/{attachmentId}/link',
  'DELETE /v1/issued-documents/{documentId}/papers/{attachmentId}',
  'GET /v1/issuing/paper-matches',
  'POST /v1/issued-documents/{documentId}/notes',
  'PATCH /v1/issued-documents/{documentId}/notes/{noteId}',
  'PATCH /v1/issuing/settings',
  'DELETE /v1/issued-documents/{documentId}/notes/{noteId}',
  'POST /v1/issued-documents/{documentId}/notes/{noteId}/restore',
  // MUT-640: the PDF.
  'GET /v1/issued-documents/{documentId}/pdf',
  'POST /v1/issued-documents/{documentId}/pdf',
  // MUT-1435: send to a customer by email.
  'POST /v1/issued-documents/send-batch',
  'POST /v1/issued-documents/zip-ticket',
  // MUT-2799, MUT-2800: the check before a download, the documents without an allocation number, and recording one.
  'POST /v1/issued-documents/download-check',
  'GET /v1/issued-documents/without-allocation',
  'POST /v1/issued-documents/{documentId}/allocation-number',
  'POST /v1/period-downloads/documents-job',
  'POST /v1/issued-documents/{documentId}/send',
  'POST /v1/issued-documents/preview/pdf',
  // MUT-1615: the letterhead picker's preview PDF (a person's session; DOCUMENT_LOOK_V2).
  'POST /v1/issuing/letterhead/preview/pdf',
  // MUT-662: cancelling a payment request (owner only).
  'POST /v1/issued-documents/{documentId}/cancel',
  // MUT-2829: a payment that has its receipt, put on the invoice it was for, and taken off (owner or bookkeeper).
  'POST /v1/issued-documents/{documentId}/recorded-payment',
  'DELETE /v1/issued-documents/{documentId}/recorded-payment/{paymentId}',
  // MUT-2568: a delivery note marked not for invoice (owner or bookkeeper).
  'PUT /v1/issued-documents/{documentId}/not-for-invoice',
  // MUT-660: documents due, Issue all and the not-for-invoice marks.
  'GET /v1/documents-due',
  'GET /v1/documents-due/count',
  // MUT-1751: what the profile has switched on.
  'GET /v1/entitlements',
  'GET /v1/period-downloads/documents-job',
  // MUT-2008 (ADR-657): repeat schedules, beside documents due.
  'POST /v1/repeat-schedules', 'GET /v1/repeat-schedules', 'GET /v1/repeat-schedules/{scheduleId}', 'PATCH /v1/repeat-schedules/{scheduleId}', 'POST /v1/repeat-schedules/{scheduleId}/pause', 'POST /v1/repeat-schedules/{scheduleId}/resume', 'POST /v1/repeat-schedules/{scheduleId}/end', 'POST /v1/repeat-schedules/{scheduleId}/skip', 'GET /v1/repeat-schedules/{scheduleId}/issue-start', 'GET /v1/issued-documents/{documentId}/repeat',
  // MUT-1515..1517 (ADR-743): a profile's budgets (BUDGET).
  'GET /v1/profile/fiscal-year', 'PUT /v1/profile/fiscal-year', 'GET /v1/budgets', 'POST /v1/budgets', 'GET /v1/budgets/suggestions', 'GET /v1/budgets/question-sets', 'GET /v1/budgets/glimpse',
  'GET /v1/budgets/{budgetId}', 'DELETE /v1/budgets/{budgetId}', 'POST /v1/budgets/{budgetId}/approve', 'POST /v1/budgets/{budgetId}/unapprove', 'POST /v1/budgets/{budgetId}/lines', 'GET /v1/budgets/{budgetId}/month/{month}',
  'GET /v1/budget-lines/{lineId}', 'PATCH /v1/budget-lines/{lineId}', 'POST /v1/budget-lines/remove', 'POST /v1/budget-lines/restore',
  // MUT-2452 (ADR-750 d5): Pay yourself, read from the business or from You (OWN_WITHDRAWALS).
  'GET /v1/own-withdrawals', 'POST /v1/own-withdrawals', 'GET /v1/own-withdrawals/{withdrawalId}', 'PATCH /v1/own-withdrawals/{withdrawalId}', 'DELETE /v1/own-withdrawals/{withdrawalId}',
  // MUT-2007 (ADR-649): saved items, per profile (SAVED_ITEMS).
  'GET /v1/saved-items', 'POST /v1/saved-items', 'PATCH /v1/saved-items/{itemId}', 'POST /v1/saved-items/{itemId}/archive', 'POST /v1/saved-items/{itemId}/restore',
  // MUT-2006 (ADR-630 d7): customer reminders (CUSTOMER_REMINDERS).
  'POST /v1/customers/{customerId}/reminders/draft', 'POST /v1/customers/{customerId}/reminders', 'GET /v1/customers/{customerId}/reminders', 'POST /v1/customer-reminders/{reminderId}/undo',
  // MUT-2274: ways to pay, the business's and a customer's (HOW_TO_PAY or the owner's grant).
  'GET /v1/pay-methods', 'PUT /v1/pay-methods', 'GET /v1/customers/{customerId}/pay-methods', 'PUT /v1/customers/{customerId}/pay-methods', 'DELETE /v1/customers/{customerId}/pay-methods',
  // MUT-2322 (COLLECTIONS): the policy, the list, a customer's collections, a sequence's changes and logged contacts.
  'GET /v1/collections/policy', 'PUT /v1/collections/policy', 'GET /v1/collections', 'GET /v1/customers/{customerId}/collections', 'PUT /v1/customers/{customerId}/collections/level', 'POST /v1/customers/{customerId}/collections/{currency}/start', 'POST /v1/customers/{customerId}/collections/{currency}/pause', 'POST /v1/customers/{customerId}/collections/{currency}/resume', 'POST /v1/customers/{customerId}/collections/{currency}/stop', 'POST /v1/customers/{customerId}/contact-attempts',
  // MUT-2323: the collection file: act, dismiss and its evidence.
  'POST /v1/customers/{customerId}/collections/{currency}/case/act', 'POST /v1/customers/{customerId}/collections/{currency}/case/dismiss', 'POST /v1/customers/{customerId}/collections/{currency}/case/evidence/upload', 'POST /v1/customers/{customerId}/collections/{currency}/case/evidence/{evidenceId}/complete', 'DELETE /v1/customers/{customerId}/collections/{currency}/case/evidence/{evidenceId}', 'GET /v1/customers/{customerId}/collections/{currency}/case/evidence/{evidenceId}/file',
  // MUT-2333: the collection file as one ZIP and the printed letter.
  'POST /v1/customers/{customerId}/collections/{currency}/case-file', 'GET /v1/customers/{customerId}/collections/{currency}/letter',
  'POST /v1/documents-due/issue',
  'POST /v1/documents-due/not-for-invoice',
  // MUT-661: a payment and its document in one step.
  'POST /v1/receivables/{receivableId}/settle-and-issue',
  // MUT-1662: won't be paid and its undo (a person's session or a Malafat firm by role).
  'GET /v1/receivables/written-off',
  'POST /v1/receivables/{receivableId}/write-off',
  'POST /v1/receivables/{receivableId}/undo-write-off',
  // MUT-85 (ADR-372): the lump sum, beside settle-and-issue (it issues each entry's document in the same step).
  'POST /v1/receivables/settle',
  // MUT-1015 (ADR-373): apply a Received to Owed entries, and issue each entry's document.
  'POST /v1/payments/{paymentId}/apply',
  'PUT /v1/receivables/{receivableId}/not-for-invoice',
  'PUT /v1/payments/{paymentId}/not-for-invoice',
];

/**
 * MUT-66: the unsorted inbox — session-only throughout. The four CRUD
 * operations name no profile at all (like the identity routes); the two
 * filing operations do, and declare the scope of the record they create.
 */
const INBOX_OPERATIONS = [
  'GET /v1/inbox',
  'GET /v1/inbox/count',
  'POST /v1/inbox',
  'PATCH /v1/inbox/{entryId}',
  'DELETE /v1/inbox/{entryId}',
  'POST /v1/inbox/{entryId}/file-as-expense',
  'POST /v1/inbox/{entryId}/file-as-income',
];

/** MUT-182: a person's own standalone profiles — session-only, naming no X-Mutaba3a-Profile (like /v1/me). MUT-300: the owner's firm request. */
// MUT-373: a co-owner leaves, or the creator removes one, from their session.
// MUT-1098 (ADR-387): the main owner invites and cancels, and the invitee accepts, from their session (never Malafat's token).
/** MUT-2456 (ADR-750 d6): a person's goals, on no profile. Any credential but their own session is 404, as if they weren't there. */
/** A person's own You: goals (MUT-2456) and what is regular (MUT-2462). */
const SAVINGS_GOAL_OPERATIONS = [
  'GET /v1/regular-items', 'POST /v1/regular-items', 'PATCH /v1/regular-items/{itemId}', 'DELETE /v1/regular-items/{itemId}', 'PUT /v1/regular-items/dismissed', 'PUT /v1/regular-items/{itemId}/months/{month}', 'DELETE /v1/regular-items/{itemId}/months/{month}', 'GET /v1/year-outlook',
  'GET /v1/savings-goals', 'POST /v1/savings-goals', 'GET /v1/savings-goals/{goalId}', 'PATCH /v1/savings-goals/{goalId}', 'DELETE /v1/savings-goals/{goalId}',
  'POST /v1/savings-goals/{goalId}/entries', 'DELETE /v1/savings-goals/{goalId}/entries/{entryId}', 'POST /v1/savings-goals/{goalId}/bought', 'DELETE /v1/savings-goals/{goalId}/bought',
];
const PROFILE_OPERATIONS = [
  'POST /v1/profiles',
  'PATCH /v1/profiles/{profileId}',
  'GET /v1/profiles/{profileId}/type-change',
  'DELETE /v1/profiles/{profileId}/owners/{userId}',
  'POST /v1/profiles/{profileId}/owner-invites',
  'DELETE /v1/profiles/{profileId}/owner-invites/{inviteId}',
  'POST /v1/owner-invites/accept',
  // MUT-834: the handover request, its cancel, and the co-owner's in-app answer.
  'POST /v1/profiles/{profileId}/handover',
  'DELETE /v1/profiles/{profileId}/handover',
  'POST /v1/owner-invites/{inviteId}/accept-handover',
  'POST /v1/owner-invites/{inviteId}/decline-handover',
];

/** MUT-559 (ADR-245): an owner's accountants, and an accountant accepting or leaving — session-only, no X-Mutaba3a-Profile. */
const ACCOUNTANT_OPERATIONS = [
  'POST /v1/profiles/{profileId}/accountants',
  'GET /v1/profiles/{profileId}/accountants',
  'DELETE /v1/profiles/{profileId}/accountants/{grantId}',
  // MUT-1725: the owner lets the accountant write, or makes it read-only again.
  'PUT /v1/profiles/{profileId}/accountants/{grantId}/write',
  'POST /v1/accountant-invites/accept',
  // MUT-575: the accountant's client books.
  'GET /v1/clients',
  'PATCH /v1/clients/{profileId}',
  'DELETE /v1/clients/{profileId}',
  // MUT-764: an operator-approved accountant creates a customer's account.
  'POST /v1/accountant/customers',
  // MUT-2001 (ADR-626): the accountant's requests and the Invites list, and the person's answers.
  'POST /v1/clients/requests',
  'GET /v1/clients/requests',
  'POST /v1/clients/requests/{id}/cancel',
  'POST /v1/clients/requests/{id}/resend',
  'POST /v1/clients/invites/{grantId}/accept',
  'POST /v1/clients/invites/{grantId}/decline',
  'GET /v1/me/accountant-requests',
  'POST /v1/me/accountant-requests/{id}/accept',
  'POST /v1/me/accountant-requests/{id}/decline',
  // MUT-765: the accountant's customers and the setup actions while unclaimed.
  'GET /v1/accountant/customers',
  'POST /v1/accountant/customers/{userId}/link',
  'PUT /v1/accountant/customers/{userId}/email',
  'PUT /v1/accountant/customers/{userId}/trial',
  // MUT-2375: what the customer told the accountant about marketing email, until they claim the account.
  'PUT /v1/accountant/customers/{userId}/marketing-email',
  // MUT-766: the activation Checkout for an unclaimed customer.
  'POST /v1/accountant/customers/{userId}/checkout-session',
  // MUT-782 (ADR-343): VAT periods. The client's Done and read, and the accountant's two writes under /v1/clients.
  'GET /v1/profiles/{profileId}/vat-periods/current',
  'POST /v1/profiles/{profileId}/vat-periods/{periodKey}/done',
  // MUT-2519: Books by month, the owner's.
  'GET /v1/profiles/{profileId}/books-year',
  'GET /v1/clients/vat-periods',
  'PUT /v1/clients/{profileId}/vat-period',
  'POST /v1/clients/{profileId}/vat-periods/{periodKey}/review',
  // MUT-1952 (ADR-560): the accountant's decision on a held allocation number.
  'GET /v1/clients/{profileId}/allocation-holds',
  'POST /v1/clients/{profileId}/allocation-holds/{heldKey}/decision',
  'GET /v1/clients/{profileId}/vat-periods/{periodKey}/missing-receipts',
  // MUT-980 (epic MUT-977): the accountant's message templates, the office name and the preview.
  'GET /v1/clients/message-templates',
  'POST /v1/clients/message-templates',
  'GET /v1/clients/message-templates/starters',
  'POST /v1/clients/message-templates/starters/{key}/copy',
  'GET /v1/clients/message-templates/{id}',
  'PATCH /v1/clients/message-templates/{id}',
  'POST /v1/clients/message-templates/{id}/archive',
  'GET /v1/clients/message-settings',
  'PUT /v1/clients/message-settings',
  'POST /v1/clients/messages/preview',
  // MUT-981 (epic MUT-977): sending, the client's own messages and the mutes (session-only, no profile).
  'POST /v1/clients/messages/recipients',
  'POST /v1/clients/messages/test',
  'POST /v1/clients/messages',
  'GET /v1/clients/messages',
  'GET /v1/clients/messages/{id}',
  'POST /v1/clients/messages/{id}/cancel',
  'POST /v1/clients/messages/{id}/messages/{messageId}/retry',
  'GET /v1/me/accountant-messages',
  'GET /v1/me/accountant-messages/{id}',
  'POST /v1/me/accountant-messages/{id}/read',
  'GET /v1/me/accountant-message-mutes',
  'PUT /v1/me/accountant-message-mutes/{accountantUserId}',
  // MUT-1711 (ADR-508): accountant-client conversations (session-only, no profile).
  'GET /v1/threads',
  // MUT-1732: the client starts a conversation by grant.
  'POST /v1/threads',
  'GET /v1/threads/{id}',
  'POST /v1/threads/{id}/messages',
  'POST /v1/threads/{id}/seen',
  // MUT-1714: the file on a message.
  'POST /v1/threads/{id}/files',
  'POST /v1/threads/{id}/files/{fileId}/complete',
  'GET /v1/threads/{id}/files/{fileId}/download',
  'GET /v1/threads/{id}/file-sources',
  'POST /v1/threads/{id}/files/from-source',
  // MUT-1563 (ADR-747): questions about one record; the accountant's behind a live grant, the owner's own.
  'GET /v1/inquiries', 'GET /v1/clients/{profileId}/inquiries', 'POST /v1/clients/{profileId}/inquiries', 'POST /v1/clients/{profileId}/inquiries/{id}/close',
  'POST /v1/me/accountant-message-blocks/{accountantUserId}',
  'DELETE /v1/me/accountant-message-blocks/{accountantUserId}',
  'GET /v1/clients/threads',
  'GET /v1/clients/{profileId}/threads',
  'POST /v1/clients/{profileId}/threads',
  'POST /v1/clients/{profileId}/threads/{id}/messages',
  'POST /v1/clients/{profileId}/threads/{id}/seen',
  'POST /v1/clients/{profileId}/threads/{id}/files',
  'POST /v1/clients/{profileId}/threads/{id}/files/{fileId}/complete',
  'GET /v1/clients/{profileId}/threads/{id}/files/{fileId}/download',
  'GET /v1/clients/{profileId}/threads/{id}/file-sources',
  'POST /v1/clients/{profileId}/threads/{id}/files/from-source',
  // MUT-603 (ADR-382, ADR-383): the owner's rhythm, period status, soft asks and reminder preferences.
  'PUT /v1/profiles/{profileId}/reporting-rhythm',
  'GET /v1/profiles/{profileId}/period-status',
  // MUT-2043 (ADR-630): the phone's business Home and its Remind mark.
  'GET /v1/profiles/{profileId}/home',
  'POST /v1/profiles/{profileId}/home/reminded',
  // MUT-2341: put a Home item away until tomorrow, and undo it.
  'POST /v1/profiles/{profileId}/home/dismissals',
  'DELETE /v1/profiles/{profileId}/home/dismissals/{item}',
  // MUT-2083 (ADR-631): the bell's list and read mark.
  'GET /v1/me/notifications',
  'POST /v1/me/notifications/{id}/read',
  'POST /v1/me/notifications/read-all',
  'GET /v1/me/prompts',
  'GET /v1/me/prompts/next',
  'POST /v1/me/prompts/{key}/answer',
  // MUT-2381: the marketing-email ask after a self-service sign-up.
  'POST /v1/me/marketing-email-ask',
  'POST /v1/profiles/{profileId}/prompts/{key}/answer',
  'GET /v1/me/reminders',
  'PUT /v1/me/reminders',
  // MUT-1002 (ADR-385): the daily check-in's settings.
  'GET /v1/me/reminders/daily-checkin',
  'PUT /v1/me/reminders/daily-checkin',
  // MUT-992 (ADR-395): payroll, the owner's door and the accountant's (session-only, the profile named in the path).
  'GET /v1/profiles/{profileId}/payroll/employees',
  'POST /v1/profiles/{profileId}/payroll/employees',
  'GET /v1/profiles/{profileId}/payroll/employees/{employeeId}',
  'PATCH /v1/profiles/{profileId}/payroll/employees/{employeeId}',
  'DELETE /v1/profiles/{profileId}/payroll/employees/{employeeId}',
  'PATCH /v1/profiles/{profileId}/payroll/employees/{employeeId}/items/{itemKey}',
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/items/{itemKey}/uploads',
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/items/{itemKey}/uploads/{fileId}/complete',
  'GET /v1/profiles/{profileId}/payroll/employees/{employeeId}/items/{itemKey}/download',
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/upload-link',
  'DELETE /v1/profiles/{profileId}/payroll/employees/{employeeId}/upload-link',
  // MUT-1902: the employee's Form 101 invitation.
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/invitations',
  'GET /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/invitations',
  'DELETE /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/invitations',
  // MUT-1903: the review, the archive and the queue.
  'GET /v1/profiles/{profileId}/payroll/form-101/queue',
  'GET /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101',
  'GET /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}',
  'GET /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/attachments/{attachmentId}/download',
  'GET /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/pdf',
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/signed',
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/accept',
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/reject',
  'GET /v1/profiles/{profileId}/payroll/employees/{employeeId}/payslips',
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/payslips',
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}/complete',
  'DELETE /v1/profiles/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}',
  'GET /v1/profiles/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}/download',
  'POST /v1/profiles/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}/read',
  'PUT /v1/profiles/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}/expense',
  'GET /v1/clients/{profileId}/payroll/employees',
  'POST /v1/clients/{profileId}/payroll/employees',
  'GET /v1/clients/{profileId}/payroll/employees/{employeeId}',
  'PATCH /v1/clients/{profileId}/payroll/employees/{employeeId}',
  'DELETE /v1/clients/{profileId}/payroll/employees/{employeeId}',
  'PATCH /v1/clients/{profileId}/payroll/employees/{employeeId}/items/{itemKey}',
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/items/{itemKey}/uploads',
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/items/{itemKey}/uploads/{fileId}/complete',
  'GET /v1/clients/{profileId}/payroll/employees/{employeeId}/items/{itemKey}/download',
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/upload-link',
  'DELETE /v1/clients/{profileId}/payroll/employees/{employeeId}/upload-link',
  // MUT-1902: the employee's Form 101 invitation.
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/invitations',
  'GET /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/invitations',
  'DELETE /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/invitations',
  // MUT-1903: the review, the archive and the queue.
  'GET /v1/clients/{profileId}/payroll/form-101/queue',
  'GET /v1/clients/{profileId}/payroll/hours',
  'GET /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101',
  'GET /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}',
  'GET /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/attachments/{attachmentId}/download',
  'GET /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/pdf',
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/signed',
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/accept',
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/form-101/versions/{versionId}/reject',
  'GET /v1/clients/{profileId}/payroll/employees/{employeeId}/payslips',
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/payslips',
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}/complete',
  'DELETE /v1/clients/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}',
  'GET /v1/clients/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}/download',
  'POST /v1/clients/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}/read',
  'PUT /v1/clients/{profileId}/payroll/employees/{employeeId}/payslips/{payslipId}/expense',
  // MUT-994: the desk's month status and MUT-997's ID match (accountant only).
  'GET /v1/clients/payroll/month-status',
  'POST /v1/clients/{profileId}/payroll/match-ids',
  // MUT-1176: the owner's door to partner devices (session-only, the profile named in the path).
  'POST /v1/profiles/{profileId}/devices', 'GET /v1/profiles/{profileId}/devices', 'DELETE /v1/profiles/{profileId}/devices/{deviceId}',
  // MUT-1406 (ADR-474): a business profile's tax identity, the owner's door (session-only, the profile named in the path).
  // MUT-2418 (ADR-785): the business's billing details, the owner's door.
  'GET /v1/profiles/{profileId}/billing-details',
  'PUT /v1/profiles/{profileId}/billing-details',
  'GET /v1/profiles/{profileId}/tax-identity',
  'PUT /v1/profiles/{profileId}/tax-identity',
  'GET /v1/profiles/{profileId}/tax-identity/id-number',
  'POST /v1/profiles/{profileId}/tax-identity/later',
  'POST /v1/profiles/{profileId}/tax-identity/seen',
  // MUT-1853 (ADR-541, Q4): a bookkeeper reminds the owners (session-only, the profile named in the path).
  'POST /v1/profiles/{profileId}/tax-identity/remind',
  // MUT-1407: an accountant's client numbering and record (session-only, the client named in the path).
  'GET /v1/clients/numbering',
  // MUT-1837: an accountant searches their client books' issued documents (session-only, no profile header).
  'GET /v1/clients/documents',
  // MUT-2542: what waits across an accountant's clients (session-only, no profile header).
  'GET /v1/clients/waiting',
  // MUT-2546: an accountant searches their clients and their documents (session-only, no profile header).
  'POST /v1/clients/search',
  'PUT /v1/clients/numbering',
  'GET /v1/clients/{profileId}/next-number',
  'PUT /v1/clients/{profileId}/record',
  // MUT-1548: an accountant sets up their office (session-only, no profile header).
  'PUT /v1/accountant-office',
  // MUT-1549: account managers and a staff member's all clients (session-only).
  'PUT /v1/clients/{profileId}/manager',
  'POST /v1/clients/manager-reassign',
  'PUT /v1/accountant-office/members/{userId}/scope',
  // MUT-1726: the client's customer on the office's books (session-only).
  'PUT /v1/clients/{profileId}/customer-link',
  // MUT-1727: client fees and charges on the office's books (session-only).
  'GET /v1/clients/{profileId}/fee',
  'PUT /v1/clients/{profileId}/fee',
  'POST /v1/clients/{profileId}/charges',
  'GET /v1/clients/billing',
  // MUT-2398: documents an office asks its clients for through Makhzan (session-only, the client named in the path).
  'GET /v1/clients/document-requests', 'GET /v1/clients/{profileId}/document-requests', 'POST /v1/clients/{profileId}/document-requests', 'GET /v1/clients/{profileId}/document-requests/options', 'GET /v1/clients/{profileId}/document-requests/usage', 'GET /v1/clients/{profileId}/document-requests/{requestId}',
  'POST /v1/clients/{profileId}/document-requests/{requestId}/link', 'POST /v1/clients/{profileId}/document-requests/{requestId}/remind', 'POST /v1/clients/{profileId}/document-requests/{requestId}/cancel', 'POST /v1/clients/{profileId}/document-requests/{requestId}/add-to-papers',
  'POST /v1/clients/{profileId}/document-requests/{requestId}/documents/{documentId}/send-back', 'GET /v1/clients/{profileId}/document-requests/{requestId}/documents/{documentId}/file', 'POST /v1/clients/{profileId}/document-requests/{requestId}/documents/{documentId}/add-to-papers',
  // MUT-2689: an office's saved document lists, and one ask sent to many clients (session-only, the person's own office).
  'GET /v1/clients/document-request-lists', 'POST /v1/clients/document-request-lists', 'PATCH /v1/clients/document-request-lists/{listId}', 'DELETE /v1/clients/document-request-lists/{listId}',
  'GET /v1/clients/document-request-batches', 'POST /v1/clients/document-request-batches', 'POST /v1/clients/document-request-batches/check', 'GET /v1/clients/document-request-batches/{batchId}', 'POST /v1/clients/document-request-batches/{batchId}/retry',
  // MUT-2688: a PDF for a client to sign (session-only, the client named in the path).
  'POST /v1/clients/{profileId}/signature-requests',
  // MUT-2687: the client's side of the same requests (session-only, on the selected profile).
  'GET /v1/document-requests', 'GET /v1/document-requests/{requestId}', 'POST /v1/document-requests/{requestId}/sign-link', 'POST /v1/document-requests/{requestId}/documents/{documentId}/files', 'POST /v1/document-requests/{requestId}/decline', 'POST /v1/document-requests/{requestId}/confirmation/code', 'POST /v1/document-requests/{requestId}/confirmation', 'GET /v1/document-requests/{requestId}/documents/{documentId}/signed-copy',
  // MUT-1410: the accountant's door to a client's tax identity (session-only, the client named in the path).
  'GET /v1/clients/{profileId}/tax-identity',
  'PUT /v1/clients/{profileId}/tax-identity',
  'GET /v1/clients/{profileId}/tax-identity/id-number',
  'POST /v1/clients/{profileId}/tax-identity/seen',
  // MUT-1164: the accounting export's card map (owner, co-owner, an accountant with an ACTIVE grant; the profile named in the path).
  'GET /v1/profiles/{profileId}/accounting-export/card-map',
  'PUT /v1/profiles/{profileId}/accounting-export/card-map',
  'GET /v1/profiles/{profileId}/accounting-export/missing',
];

/** MUT-560 (ADR-247): an owner's share links — session-only, no X-Mutaba3a-Profile. */
const SHARE_LINK_OPERATIONS = ['POST /v1/profiles/{profileId}/share-links', 'GET /v1/profiles/{profileId}/share-links', 'DELETE /v1/profiles/{profileId}/share-links/{linkId}'];

/** MUT-228: reference exchange rates — session-only, naming no X-Mutaba3a-Profile (like /v1/me). */
/** MUT-665: an owner's live statement links (session-only, on the profile named by X-Mutaba3a-Profile). */
const STATEMENT_LINK_OPERATIONS = [
  'GET /v1/customers/{customerId}/statement-links', 'POST /v1/customers/{customerId}/statement-links', 'DELETE /v1/statement-links/{linkId}', 'POST /v1/statement-links/{linkId}/restore',
  // MUT-2010: a quote's link and Mark as accepted, the same way (session or device, on X-Mutaba3a-Profile).
  'POST /v1/issued-documents/{documentId}/accept-link', 'DELETE /v1/issued-documents/{documentId}/accept-link', 'POST /v1/issued-documents/{documentId}/acceptance', 'DELETE /v1/issued-documents/{documentId}/acceptance',
  // MUT-2545: the quotes page, a quote's rounds and the quotes not sent yet, the same way.
  'GET /v1/quotes', 'GET /v1/issued-documents/{documentId}/rounds', 'POST /v1/quote-drafts', 'GET /v1/quote-drafts/{draftId}', 'PUT /v1/quote-drafts/{draftId}', 'DELETE /v1/quote-drafts/{draftId}',
  // MUT-2617: the Business page's card states, the same way.
  'GET /v1/business-summary',
  // MUT-2012: business papers and their links, the same way.
  'GET /v1/business-papers', 'POST /v1/business-papers/{kind}/upload', 'POST /v1/business-papers/files/{fileId}/complete', 'PUT /v1/business-papers/{kind}', 'PATCH /v1/business-papers/{kind}', 'DELETE /v1/business-papers/{kind}', 'POST /v1/business-papers/{kind}/restore', 'GET /v1/business-papers/{kind}/history', 'GET /v1/business-papers/{kind}/file', 'POST /v1/business-papers/{kind}/links', 'GET /v1/business-papers/links', 'DELETE /v1/business-paper-links/{linkId}',
  // MUT-2400: the accountant's custom document types: the office's list, and adding one to the client.
  'GET /v1/business-papers/types', 'POST /v1/business-papers/types',
  // MUT-2057: the bank's cheque return reasons; MUT-2009: contact imports; MUT-2211: a list export (the same way).
  'GET /v1/cheques/return-reasons', 'POST /v1/contact-imports', 'POST /v1/contact-imports/{importId}/preview', 'POST /v1/contact-imports/{importId}/commit', 'POST /v1/list-exports',
];
const FX_OPERATIONS = ['GET /v1/fx-rates'];

/** MUT-270: the entries feed — session-only, naming no X-Mutaba3a-Profile (it reads across the person's memberships). */
// MUT-575: one profile's feed (profile-scoped, X-Mutaba3a-Profile), session-only like /v1/entries.
const ENTRIES_OPERATIONS = ['GET /v1/entries', 'GET /v1/profile-entries'];

/** MUT-325: Download my records, signed in — session-only, on the profile named by X-Mutaba3a-Profile. MUT-314: a period download's mint, likewise. */
const RECORDS_EXPORT_OPERATIONS = ['GET /v1/records-export', 'GET /v1/records-export/receipts/{receiptId}', 'GET /v1/records-export/conversation-files/{fileId}', 'GET /v1/period-downloads/ticket'];

/** MUT-175: portal Reports' activity summary — it reads a profile's expenses too, so it is session-only like /v1/summaries/expenses. */
// MUT-447: the verdict reads across a person's profiles (session-only, person-level, like GET /v1/entries).
const REPORTS_OPERATIONS = ['GET /v1/summaries/activity', 'GET /v1/summaries/verdict'];

/** MUT-362: Settings › Billing — session-only, naming no X-Mutaba3a-Profile (the person pays, like /v1/me). */
const BILLING_OPERATIONS = [
  'GET /v1/billing',
  'POST /v1/billing/checkout-session',
  'POST /v1/billing/portal-session',
  'POST /v1/billing/card-retry',
  'GET /v1/billing/yearly-switch',
  'POST /v1/billing/yearly-switch',
  'GET /v1/billing/retention',
  'POST /v1/billing/pause',
  'DELETE /v1/billing/pause',
  'POST /v1/billing/cancellation',
  'DELETE /v1/billing/cancellation',
  'POST /v1/billing/stay-offer',
  'POST /v1/billing/plan-change/preview',
  'POST /v1/billing/plan-change',
  'DELETE /v1/billing/plan-change',
  'POST /v1/billing/over-cap-gift',
  'POST /v1/billing/pilot-welcome',
  'POST /v1/billing/pilot-watch-consent',
  'POST /v1/billing/pilot-dropped-seen',
  'POST /v1/billing/starter',
  'PUT /v1/billing/active-businesses',
  // MUT-2630 / MUT-2634: Billing by business and its pack switches.
  'GET /v1/billing/businesses',
  'POST /v1/billing/businesses/{profileId}/packs/{pack}/preview',
  'PUT /v1/billing/businesses/{profileId}/packs/{pack}',
  'DELETE /v1/billing/businesses/{profileId}/packs/{pack}',
  'POST /v1/billing/solo-trial/offered',
  // MUT-950: the person's own cursor for plan-limit notices.
  'POST /v1/billing/plan-limits-seen',
];

/** MUT-434: the consent page and Connected apps — the portal's cookie session only (no device session, no key). */
const AGENT_CONSENT_OPERATIONS = ['GET /v1/oauth/requests/{requestId}', 'POST /v1/oauth/requests/{requestId}/decision', 'GET /v1/oauth/grants', 'DELETE /v1/oauth/grants/{grantId}'];

/**
 * MUT-459 (ADR-212): the operator console — the portal's cookie session only (no device session, no key); operatorGate
 * answers 404 to a signed-in non-operator.
 */
const OPERATOR_OPERATIONS = [
  'GET /v1/operator/signup-reviews',
  'POST /v1/operator/signup-reviews/{userId}/approve',
  'POST /v1/operator/signup-reviews/{userId}/decline',
  'POST /v1/operator/signup-reviews/{userId}/resend',
  'POST /v1/operator/step-up/options',
  'POST /v1/operator/step-up',
  // MUT-461: accounts.
  'GET /v1/operator/accounts',
  'GET /v1/operator/accounts/{userId}',
  'POST /v1/operator/accounts/{userId}/disable',
  'POST /v1/operator/accounts/{userId}/enable',
  'POST /v1/operator/accounts/{userId}/sessions/revoke',
  'POST /v1/operator/accounts/{userId}/setup-link',
  // MUT-462: grants, flags and firm requests.
  'GET /v1/operator/accounts/{userId}/billing-grants',
  'POST /v1/operator/accounts/{userId}/billing-grants',
  'DELETE /v1/operator/accounts/{userId}/billing-grants/{grantId}',
  'PUT /v1/operator/accounts/{userId}/features/{feature}/state',
  // MUT-593: the per-firm Malafat switch.
  'POST /v1/operator/organizations/{organizationId}/integrations/{provider}/delegation',
  'POST /v1/operator/organizations/{organizationId}/malafat-delegation',
  'POST /v1/operator/organizations/{organizationId}/money-owner',
  // MUT-2496: the paper copies in Makhzan.
  'POST /v1/operator/organizations/{organizationId}/paper-copies',
  'GET /v1/operator/paper-copies',
  // MUT-764: approving an accountant to create customers, and the accounts not yet claimed.
  'GET /v1/operator/accounts/{userId}/accountant-provisioning',
  'PUT /v1/operator/accounts/{userId}/accountant-provisioning',
  'DELETE /v1/operator/accounts/{userId}/accountant-provisioning',
  'GET /v1/operator/provisioned-accounts',
  // MUT-1108: Operator › Pilot ending.
  'GET /v1/operator/pilot-ending',
  // MUT-1953: Operator > Allocation orphans.
  'GET /v1/operator/allocation-orphans',
  // MUT-735: Operator › Usage.
  'GET /v1/operator/usage/overview',
  'GET /v1/operator/usage/people',
  'GET /v1/operator/accounts/{userId}/usage',
  'GET /v1/operator/acquisition/summary',
  'GET /v1/operator/usage/routes',
  'GET /v1/operator/usage/export.csv',
  // MUT-580: the partner program on an account (referral, link, rotation, override).
  'GET /v1/operator/accounts/{userId}/partner',
  'POST /v1/operator/accounts/{userId}/partner-link/rotate',
  'PUT /v1/operator/accounts/{userId}/referral',
  'POST /v1/operator/accounts/{userId}/referral/remove',
  // MUT-581: the partner funnel report, one partner's referrals and the CSV.
  'GET /v1/operator/partners',
  'GET /v1/operator/partners/{partnerId}/referrals',
  'GET /v1/operator/partners/export.csv',
  // MUT-1065: the partner terms' status (make final, back to draft).
  'GET /v1/operator/partner-terms',
  'PUT /v1/operator/partner-terms/status',
  // MUT-1112: the anonymous consent answer counts.
  'GET /v1/operator/consents',
  // MUT-1224: the moments catalog with its switches, and the switch.
  'GET /v1/operator/moments',
  'PUT /v1/operator/moments/{momentId}',
  'PUT /v1/operator/organizations/{organizationId}/integrations/{provider}',
  // MUT-1843: ends Makhzan's connection (it has no door to end its own).
  'DELETE /v1/operator/organizations/{organizationId}/integrations/{provider}',
  // MUT-1230: one person's learned moments profile, read-only.
  'GET /v1/operator/moments/person',
  // MUT-1233: the monthly product news (draft, approve, send).
  // MUT-2052: what campaign mail did.
  'GET /v1/operator/mail',
  'GET /v1/operator/product-news',
  'PUT /v1/operator/product-news/{month}',
  'POST /v1/operator/product-news/{month}/approve',
  'POST /v1/operator/product-news/{month}/send',
  // MUT-1240 (ADR-470): the support desk (no step-up on its writes, D3).
  'GET /v1/operator/support/threads',
  'GET /v1/operator/support/threads/{id}',
  'POST /v1/operator/support/threads/{id}/messages',
  'POST /v1/operator/support/threads/{id}/assign',
  'POST /v1/operator/support/threads/{id}/status',
  'POST /v1/operator/support/threads/{id}/priority',
  'GET /v1/operator/support/saved-replies',
  'POST /v1/operator/support/saved-replies',
  'DELETE /v1/operator/support/saved-replies/{id}',
  'GET /v1/operator/support/settings',
  'PUT /v1/operator/support/settings',
  'GET /v1/operator/support/metrics',
  'GET /v1/operator/support/name',
  'PUT /v1/operator/support/name',
  // MUT-1244: an AI draft of a reply (404 while SUPPORT_AI_DRAFTS_ENABLED is off).
  'POST /v1/operator/support/threads/{id}/draft',
  // MUT-1245 (ADR-500): calls offered from a thread, the booked time and the outcome.
  'POST /v1/operator/support/threads/{id}/calls',
  'POST /v1/operator/support/calls/{callId}/booked',
  'POST /v1/operator/support/calls/{callId}/outcome',
  // MUT-2258 (ADR-661): the review desk from the console (operatorGate; every write steps up).
  'GET /v1/operator/reviews',
  'POST /v1/operator/reviews',
  'GET /v1/operator/reviews/{id}',
  'POST /v1/operator/reviews/{id}/versions',
  'POST /v1/operator/reviews/{id}/send',
  'POST /v1/operator/reviews/{id}/meeting-answer',
  'POST /v1/operator/reviews/{id}/close',
  'POST /v1/operator/reviews/{id}/notes',
  'GET /v1/operator/reviewers',
  'PUT /v1/operator/reviewers/{userId}',
  'DELETE /v1/operator/reviewers/{userId}',
];

/** MUT-2258 (ADR-661): the reviewer's own desk, from the portal or the phone; never an API key or an agent. */
const REVIEWER_OPERATIONS = [
  'GET /v1/reviews',
  'GET /v1/reviews/{id}',
  'POST /v1/reviews/{id}/decisions',
  'DELETE /v1/reviews/{id}/decisions/{decisionId}',
  'POST /v1/reviews/{id}/notes',
  'POST /v1/reviews/{id}/seen',
  'GET /v1/reviews/me/profile',
  'PUT /v1/reviews/me/profile',
];

/** MUT-593 (ADR-254): You › Connected apps, from the portal or the phone; never a delegated token. */
const CONNECTED_APP_OPERATIONS = ['GET /v1/me/connected-apps', 'DELETE /v1/me/connected-apps/{grantId}', 'GET /v1/me/business-apps'];
/** BAR-85: team changes confirmed on the Barmajiyat page; a person's own session only. */
const TEAM_CONFIRM_OPERATIONS = ['POST /v1/team/confirm/start', 'POST /v1/team/confirm/complete', 'POST /v1/team/changes', 'POST /v1/team/invites/{id}/accept'];
/** MUT-1158: the person's own switch for connecting an AI (portal and phone sessions; never an API key or an agent). */
const AGENT_SWITCH_OPERATIONS = ['PUT /v1/me/agent-access'];
/** MUT-596: who is on the selected profile, read-only (a Malafat firm's seats); a person's, never a key's. */
const MEMBER_OPERATIONS = [
  'GET /v1/members',
  // MUT-1893 (ADR-837): an owner gives somebody already on the Barmajiyat team a role; who may, and for whom: routes-team-role.test.ts.
  'POST /v1/members',
  // MUT-306: the firm owner's invitations, role changes and removals; the invitee's accept and decline.
  'POST /v1/members/invitations',
  'POST /v1/members/invitations/{invitationId}/resend',
  'POST /v1/members/invitations/{invitationId}/revoke',
  'PATCH /v1/members/{userId}',
  'DELETE /v1/members/{userId}',
  'POST /v1/invitations/{invitationId}/accept',
  'POST /v1/invitations/{invitationId}/decline',
];

/** MUT-307 (firm-books §5): approving or rejecting a waiting expense, and the owner's approval switch; MUT-312 the month close. A person's only. */
const FIRM_BOOKS_OPERATIONS = [
  'POST /v1/expenses/{expenseId}/decision',
  'PUT /v1/firm/approval',
  'GET /v1/firm/approvers',
  // MUT-312: the month close.
  'GET /v1/close',
  'POST /v1/close',
  'POST /v1/close/reopen',
];

/**
 * MUT-593 (ADR-254 §4.2): what Malafat's delegated token may never reach, by path prefix — the person's own
 * credentials, sessions, account, billing, agents and connected apps, the operator console, the records export, and
 * every person-level read across profiles. Matched by prefix, so a new route under one of these is covered at once.
 */
const NEVER_DELEGATED_PREFIXES = [
  '/v1/me/password',
  '/v1/me/closure',
  '/v1/me/connected-apps',
  '/v1/me/business-apps',
  '/v1/team',
  '/v1/me/passkey-prompt',
  '/v1/me/terms-acceptance',
  '/v1/me/malafat-suggestions',
  '/v1/me/trial-prompt',
  '/v1/me/receipt-ai',
  // MUT-1112: a person's consents are their own act, never an agent's or Malafat's.
  '/v1/me/consents',
  // MUT-1224: moments are shown to a person, never to an agent or Malafat.
  '/v1/me/moments',
  // MUT-1240: asking for help is the person's own act, never an agent's or Malafat's.
  '/v1/support/threads',
  '/v1/passkeys',
  '/v1/sessions',
  '/v1/device-sessions',
  '/v1/billing',
  '/v1/oauth',
  '/v1/operator',
  '/v1/records-export',
  '/v1/inbox',
  '/v1/entries',
  '/v1/summaries/verdict',
  '/v1/accountant-invites',
  '/v1/owner-invites',
  '/v1/clients',
];

/** MUT-1280: the books' chart and mappings, on a named client (the accountant) and on the selected profile (a Bookkeeper). */
const LEDGER_OPERATIONS = ['/v1/clients/{profileId}/ledger', '/v1/ledger'].flatMap((base) => [
  `GET ${base}/held-events`, `GET ${base}/years`, `POST ${base}/years/{year}/close`, `POST ${base}/years/{year}/reopen`, `GET ${base}/books`, `GET ${base}/books/preview`, `POST ${base}/books`, `GET ${base}/accounts`, `POST ${base}/accounts`, `PATCH ${base}/accounts/{accountId}`,
  `DELETE ${base}/accounts/{accountId}`, `POST ${base}/accounts/{accountId}/archive`, `GET ${base}/mappings`, `PUT ${base}/mappings/{kind}/{key}`,
  // MUT-1281: the journal.
  `GET ${base}/entries`, `GET ${base}/entries/{entryId}`,
  // MUT-1286: hand-written entries.
  `POST ${base}/entries`, `POST ${base}/entries/{entryId}/reversal`,
  // MUT-1287: the reports.
  `GET ${base}/reports/trial-balance`, `GET ${base}/reports/account-card`, `GET ${base}/reports/profit-and-loss`, `GET ${base}/reports/balance-sheet`,
]);
/** The portal's read surface (hosted-portal.md §5–§6), the two identity routes, and the expense operations. */

const SESSION_OPERATIONS = [
  ...LEDGER_OPERATIONS,
  ...REVIEWER_OPERATIONS,
  ...AGENT_CONSENT_OPERATIONS,
  ...AGENT_SWITCH_OPERATIONS,
  ...OPERATOR_OPERATIONS,
  ...BILLING_OPERATIONS,
  ...REPORTS_OPERATIONS,
  ...EXPENSE_OPERATIONS,
  ...INCOME_OPERATIONS,
  ...CORRECTION_OPERATIONS,
  ...CONVERSION_OPERATIONS,
  ...BILL_OPERATIONS,
  ...BANK_STATEMENT_OPERATIONS,
  ...INCOME_INVOICE_OPERATIONS,
  ...ISSUING_OPERATIONS,
  ...INBOX_OPERATIONS,
  ...PROFILE_OPERATIONS, ...SAVINGS_GOAL_OPERATIONS,
  ...ACCOUNTANT_OPERATIONS,
  ...SHARE_LINK_OPERATIONS,
  ...STATEMENT_LINK_OPERATIONS,
  ...FX_OPERATIONS,
  ...ENTRIES_OPERATIONS,
  ...RECORDS_EXPORT_OPERATIONS,
  ...CONNECTED_APP_OPERATIONS,
  ...TEAM_CONFIRM_OPERATIONS,
  'DELETE /v1/sessions/current',
  'GET /v1/agreements',
  'GET /v1/agreements/{agreementId}',
  'GET /v1/attachments',
  'GET /v1/attachments/{attachmentId}/download',
  // MUT-664: every client's balance, the client page's ledger figures
  'GET /v1/customer-balances',
  'GET /v1/customers',
  'GET /v1/customers/{customerId}',
  // MUT-478: the statement is a read like the customer summary, so the portal (and its local mode) can show it later
  'GET /v1/customers/{customerId}/statement',
  // MUT-665: the statement as a PDF, read like the statement (POST only because of the note).
  'POST /v1/customers/{customerId}/statement/pdf',
  'GET /v1/fee-proposals',
  'GET /v1/fee-proposals/{proposalId}',
  ...MEMBER_OPERATIONS, ...FIRM_BOOKS_OPERATIONS,
  // MUT-201: a session looks up what happened to its own Idempotency-Key (API keys too).
  'GET /v1/operations/{idempotencyKey}',
  'GET /v1/me',
  // MUT-2121 (ADR-638): the person's default profile and Hide Personal (organization-independent, like GET /v1/me)
  'PATCH /v1/me',
  // MUT-191: the person's Malafat suggestion preferences (organization-independent, like GET /v1/me)
  'PATCH /v1/me/malafat-suggestions',
  // MUT-237: a person changes their own password (organization-independent, like GET /v1/me)
  // MUT-710 (ADR-274 D8)
  'GET /v1/me/two-factor',
  'POST /v1/me/two-factor/challenge',
  'POST /v1/me/two-factor/enrolment',
  'POST /v1/me/two-factor/enrolment/confirm',
  'POST /v1/me/two-factor/recovery-codes',
  'DELETE /v1/me/two-factor',
  'POST /v1/me/password',
  // MUT-324: a person accepts the current terms (organization-independent, like GET /v1/me)
  'POST /v1/me/terms-acceptance',
  // MUT-418: the person's answers to the trial's card prompt (organization-independent, like GET /v1/me)
  'PATCH /v1/me/trial-prompt',
  'PATCH /v1/me/locale',
  'PATCH /v1/me/books-check-window',
  // MUT-333: a person closes their account, or keeps it (organization-independent, like GET /v1/me)
  'POST /v1/me/barmajiyat-link',
  'POST /v1/sessions/current/confirm',
  'POST /v1/me/closure',
  'DELETE /v1/me/closure',
  // MUT-115: a person's own passkeys (organization-independent, like GET /v1/me)
  'GET /v1/passkeys',
  'POST /v1/passkeys/creation-options',
  'POST /v1/passkeys',
  'PATCH /v1/passkeys/{passkeyId}',
  'DELETE /v1/passkeys/{passkeyId}',
  // MUT-370: the person's answer to the passkey suggestion
  'PATCH /v1/me/passkey-prompt',
  // MUT-780: a phone's push token (organization-independent)
  'POST /v1/push-devices',
  'DELETE /v1/push-devices',
  // MUT-535: the person's monthly summary switch (organization-independent, like GET /v1/me)
  'GET /v1/me/monthly-summary-mail',
  'PATCH /v1/me/monthly-summary-mail',
  // MUT-615: the person's reminder mail categories (organization-independent)
  'GET /v1/me/mail-prefs',
  'PUT /v1/me/mail-prefs',
  'GET /v1/me/get-started',
  'POST /v1/me/get-started/dismiss',
  // MUT-787: the person's business role switch (organization-independent, like GET /v1/me)
  'POST /v1/me/signup-choice',
  // MUT-762: the person's own phone number.
  'PUT /v1/me/phone',
  'POST /v1/me/security-alerts/seen',
  // MUT-1013: the person's own AI receipt reading opt-in and its offer answer (a person's consent, never an agent's or Malafat's).
  'PUT /v1/me/receipt-ai',
  'POST /v1/me/receipt-ai/offer-dismissed',
  // MUT-1112: the person's own consents and answers (organization-independent, like GET /v1/me).
  'GET /v1/me/consents',
  'PUT /v1/me/consents/{consentId}',
  // MUT-1240: the person's own support threads (organization-independent, PERSON).
  'GET /v1/support/threads',
  'POST /v1/support/threads',
  'GET /v1/support/threads/{id}',
  'POST /v1/support/threads/{id}/messages',
  'POST /v1/support/threads/{id}/seen',
  // MUT-1245: the person's pick of a call time.
  'POST /v1/support/threads/{id}/calls/{callId}/pick',
  // MUT-1224: the moments arbiter, the person's ledger events and the push plan (organization-independent).
  'GET /v1/me/moments/next',
  'POST /v1/me/moments/events',
  'GET /v1/me/moments/push-plan',
  // MUT-580: a partner's own link and counts (organization-independent, like GET /v1/me).
  'GET /v1/partner',
  // MUT-585: a partner accepting the partner terms himself.
  'POST /v1/partner/terms',
  // MUT-1072: a person's own receipts-by-email senders (organization-independent, PERSON only).
  'GET /v1/receipt-email',
  'POST /v1/receipt-email/senders',
  'POST /v1/receipt-email/senders/{senderId}/resend',
  'PATCH /v1/receipt-email/senders/{senderId}',
  'DELETE /v1/receipt-email/senders/{senderId}',
  // MUT-1073: the person's Recent emails.
  'GET /v1/receipt-email/arrivals',
  // MUT-1088: dismissing their own Gmail forwarding confirmation.
  'DELETE /v1/receipt-email/gmail-confirmations/{confirmationId}',
  'POST /v1/receipt-email/intro-seen',
  'PUT /v1/receipt-email/enabled',
  'GET /v1/payments',
  'GET /v1/payments/{paymentId}',
  'GET /v1/projects',
  'GET /v1/projects/{projectId}',
  // MUT-2612: Malafat's matters with their money.
  'GET /v1/matters',
  'GET /v1/receivables',
  'GET /v1/receivables/{receivableId}',
  'GET /v1/receivables/{receivableId}/credits',
  'GET /v1/retainers/{agreementId}/charges',
  'GET /v1/summaries/customers/{customerId}',
  'GET /v1/summaries/organization',
  // MUT-483: a period's billed, received and credited.
  'GET /v1/summaries/period',
  'GET /v1/summaries/projects/{projectId}',
  // MUT-1322: withholding tax per client (summaries:read, as the period).
  'GET /v1/summaries/withholding',
  'GET /v1/vat-rates',
  // MUT-65: a session may now create a customer or a project on its own personal profile.
  'POST /v1/customers',
  'POST /v1/projects',
  // MUT-1456 (ADR-475): a person changes, archives, brings back and deletes a project, and puts entries on it.
  'PATCH /v1/projects/{projectId}',
  'POST /v1/projects/{projectId}/archive',
  'POST /v1/projects/{projectId}/unarchive',
  'DELETE /v1/projects/{projectId}',
  'POST /v1/projects/{projectId}/entries',
  'DELETE /v1/projects/{projectId}/entries',
  // MUT-642: and update a customer on a profile it writes (the VAT number and address issuing needs).
  'PATCH /v1/customers/{customerId}',
  // MUT-642: the company/nonprofit lookup (hosted only).
  'GET /v1/business-lookup',
].sort();
/** MUT-64: the same surface, minus cookie-only sign-out, plus the device-only sign-out. A device token gets exactly a cookie session's reach. */
// MUT-434: connecting an agent is the portal's (cookie) alone; the phone has no consent page.
const DEVICE_SESSION_OPERATIONS = [...SESSION_OPERATIONS.filter((k) => k !== 'DELETE /v1/sessions/current' && !AGENT_CONSENT_OPERATIONS.includes(k) && !OPERATOR_OPERATIONS.includes(k)), 'DELETE /v1/device-sessions/current'].sort();
/** Sign-in (MUT-38, MUT-64), the setup-link pair (MUT-235), the public FX snapshot (MUT-287), the Stripe webhook (MUT-360, signed by Stripe) and the Resend webhook (MUT-359, signed by Svix): no session or key. */
const PUBLIC_OPERATIONS = ['POST /v1/sessions', 'POST /v1/device-sessions', 'POST /v1/account-setup/check', 'POST /v1/account-setup', 'GET /v1/public/fx-rates', 'GET /v1/plans', 'POST /v1/billing/stripe/webhook', 'POST /v1/email/resend/webhook', 'POST /v1/sms/dlr', 'GET /v1/document-links/{organizationId}/{documentId}/{copyIndex}/{expires}/{signature}', 'GET /v1/document-views/{organizationId}/{documentId}/{expires}/{signature}', 'POST /v1/signups', 'POST /v1/account-recovery', 'GET /v1/self-service',
  // MUT-115: passkey sign-in and its challenge, public like the password sign-in.
  'POST /v1/passkey-challenges', 'POST /v1/sessions/passkey', 'POST /v1/device-sessions/passkey',
  // MUT-571: the Tax Authority sends the browser back here; it trusts only its signed state.
  'GET /v1/issuing/tax-authority/callback',
  // MUT-618 (ADR-256): the emailed sign-in code, asked for and used while signed out.
  'POST /v1/sign-in-codes', 'POST /v1/device-sign-in-codes', 'POST /v1/sessions/code', 'POST /v1/device-sessions/code',
  // MUT-710 (ADR-274): finishing a two-step sign-in, a fresh emailed code, and a setup link's second step: signed out, the challenge or link token in the body.
  'POST /v1/sessions/two-factor', 'POST /v1/device-sessions/two-factor', 'POST /v1/two-factor/email-code', 'POST /v1/account-setup/two-factor',
  // MUT-765: a provisioned link's claim code (the link token in the body).
  'POST /v1/account-setup/claim-code',
  // MUT-981: an accountant message's mute page and its one-click unsubscribe (the signed token is the credential).
  'POST /v1/mail-preferences/accountant-messages', 'POST /v1/mail-preferences/accountant-messages/unsubscribe',
  // MUT-559: an accountant invite's check, and signing up from it (the token in the body, D3).
  'POST /v1/accountant-invites/check', 'POST /v1/accountant-invites/waiting', 'POST /v1/accountant-invites/signup',
  // MUT-993: an employee's upload link (the token in the body is the credential).
  'POST /v1/upload-links/check', 'POST /v1/upload-links/uploads', 'POST /v1/upload-links/uploads/complete',
  // MUT-1902: an employee's Form 101 (the invitation's token in the body, then its own signed session).
  'POST /v1/form-101/hello', 'POST /v1/form-101/code', 'POST /v1/form-101/sign-in', 'POST /v1/form-101/passcode', 'POST /v1/form-101/draft', 'POST /v1/form-101/new-version',
  'PUT /v1/form-101/parts/{part}', 'POST /v1/form-101/parts/{part}/confirm', 'POST /v1/form-101/attachments', 'POST /v1/form-101/attachments/complete', 'POST /v1/form-101/attachments/reuse',
  'POST /v1/form-101/missing', 'POST /v1/form-101/lock', 'POST /v1/form-101/versions', 'POST /v1/form-101/download',
  // MUT-306: a firm invitation's check, and a new address's account from it (the token in the body, D3).
  'POST /v1/invitations/check', 'POST /v1/invitations/redeem',
  // MUT-1098: an owner invite's check, decline and signup (the token in the body).
  'POST /v1/owner-invites/check', 'POST /v1/owner-invites/decline', 'POST /v1/owner-invites/signup',
  // MUT-1176: a partner device's pairing code (the code in the body is the credential).
  'POST /v1/issuing-device/pair',
  // MUT-1240: the signed-out Ask for help (Turnstile and an ip limit).
  'POST /v1/support/public',
  // MUT-560: a share link's visitor has no account; the token and the viewer token travel in the body.
  'POST /v1/share-links/check', 'POST /v1/share-links/unlock', 'POST /v1/share-links/entries', 'POST /v1/share-links/summary', 'POST /v1/share-links/expense-receipts',
  // MUT-314: the period download's stream (the ticket is its credential) and a share link's mint.
  'POST /v1/period-downloads/stream', 'POST /v1/share-links/download-ticket',
  // MUT-665: a live statement link's visitor has no account; the token travels in the body.
  'POST /v1/statement-links/view', 'POST /v1/statement-links/pdf',
  // MUT-2010: a quote link's visitor has no account; the token travels in the body.
  'POST /v1/quote-links/view', 'POST /v1/quote-links/accept', 'POST /v1/quote-links/request-changes', 'POST /v1/quote-links/pdf',
  // MUT-2012: a business paper link's visitor has no account; the token travels in the body.
  'POST /v1/business-paper-links/view',
  // MUT-2211: a list export's file, by its one-time ticket (public: the browser downloads it).
  'GET /v1/list-exports/stream', 'POST /v1/list-exports/stream',
  // MUT-2274: the statement page's beacon, through the same guards (the token in the body).
  'POST /v1/statement-links/pay-event',
  // BAR-38: Sign in with Barmajiyat Identity; the person is not signed in yet.
  'POST /v1/auth/identity', 'POST /v1/auth/identity/link', 'POST /v1/auth/identity/link/code', 'POST /v1/auth/identity/signup', 'POST /v1/auth/identity/passkey-ceremony',
  // MUT-595: Sign in with Malafat; the person is not signed in yet.
  'GET /v1/auth/malafat/office', 'GET /v1/auth/malafat/start', 'GET /v1/auth/malafat/callback', 'POST /v1/auth/malafat/exchange', 'POST /v1/auth/malafat/link', 'POST /v1/auth/malafat/link/two-factor', 'POST /v1/auth/malafat/consent',
  // MUT-535 (D8): the monthly summary's opt-out page; the signed token in the body is its credential and it changes one switch.
  'POST /v1/mail-preferences/monthly-summary',
  // ADR-279: promotional mail's opt-out page, and a mail client's one-click unsubscribe (its own one-mail token).
  'POST /v1/mail-preferences/offers', 'POST /v1/mail-preferences/unsubscribe', 'POST /v1/mail-preferences/category', 'POST /v1/mail-preferences/marketing-off',
  // MUT-2052: where a campaign mail's link leads; the signed token in the path, the answer is a portal path.
  'POST /v1/mail-links/{token}',
  // MUT-580: whether a /join code opens; answers {valid} only.
  'GET /v1/join/{code}',
  // MUT-1065: whether the partner terms are in force (the website's /partner-terms reads it).
  'GET /v1/partner-terms',
  // MUT-1072: confirming a receipts sender from its link (the token in the body).
  'POST /v1/receipt-email/verify',
  // MUT-1073: the Cloudflare Email Worker's inbound mail (an HMAC over the envelope, checked before the body is read).
  'POST /v1/email/inbound'];
/** MUT-115: a person's own passkeys, from either transport. */
const PASSKEY_OPERATIONS = ['GET /v1/passkeys', 'POST /v1/passkeys/creation-options', 'POST /v1/passkeys', 'PATCH /v1/passkeys/{passkeyId}', 'DELETE /v1/passkeys/{passkeyId}', 'PATCH /v1/me/passkey-prompt'];
// MUT-710 (ADR-274 D8): the person's own two-step sign-in, cookie or device.
const TWO_FACTOR_OPERATIONS = ['GET /v1/me/two-factor', 'POST /v1/me/two-factor/challenge', 'POST /v1/me/two-factor/enrolment', 'POST /v1/me/two-factor/enrolment/confirm', 'POST /v1/me/two-factor/recovery-codes', 'DELETE /v1/me/two-factor'];
const IDENTITY_OPERATIONS = ['POST /v1/push-devices', 'GET /v1/receipt-email', 'GET /v1/receipt-email/arrivals', 'POST /v1/receipt-email/intro-seen', 'PUT /v1/receipt-email/enabled', 'POST /v1/receipt-email/senders', 'POST /v1/receipt-email/senders/{senderId}/resend', 'PATCH /v1/receipt-email/senders/{senderId}', 'DELETE /v1/receipt-email/senders/{senderId}', 'DELETE /v1/receipt-email/gmail-confirmations/{confirmationId}', 'DELETE /v1/push-devices', 'GET /v1/me', 'PATCH /v1/me', 'GET /v1/partner', 'POST /v1/partner/terms', 'PATCH /v1/me/malafat-suggestions', 'PATCH /v1/me/locale', 'PATCH /v1/me/books-check-window', 'GET /v1/me/get-started', 'POST /v1/me/get-started/dismiss', 'GET /v1/me/monthly-summary-mail', 'PATCH /v1/me/monthly-summary-mail', 'GET /v1/me/mail-prefs', 'PUT /v1/me/mail-prefs', 'POST /v1/me/signup-choice', 'PUT /v1/me/phone', 'POST /v1/me/security-alerts/seen', 'PUT /v1/me/receipt-ai', 'POST /v1/me/receipt-ai/offer-dismissed', 'PATCH /v1/me/trial-prompt', 'GET /v1/me/consents', 'PUT /v1/me/consents/{consentId}', 'GET /v1/me/moments/next', 'POST /v1/me/moments/events', 'GET /v1/me/moments/push-plan', 'GET /v1/support/threads', 'POST /v1/support/threads', 'GET /v1/support/threads/{id}', 'POST /v1/support/threads/{id}/messages', 'POST /v1/support/threads/{id}/seen', 'POST /v1/support/threads/{id}/calls/{callId}/pick', 'POST /v1/me/password', 'POST /v1/me/terms-acceptance', 'DELETE /v1/sessions/current', 'POST /v1/me/barmajiyat-link', 'POST /v1/sessions/current/confirm', 'POST /v1/me/closure', 'DELETE /v1/me/closure', ...PASSKEY_OPERATIONS, ...TWO_FACTOR_OPERATIONS];
/** MUT-64: the device-session equivalent of IDENTITY_OPERATIONS — GET /v1/me is shared, sign-out is its own route. */
const DEVICE_IDENTITY_OPERATIONS = ['POST /v1/push-devices', 'GET /v1/receipt-email', 'GET /v1/receipt-email/arrivals', 'POST /v1/receipt-email/intro-seen', 'PUT /v1/receipt-email/enabled', 'POST /v1/receipt-email/senders', 'POST /v1/receipt-email/senders/{senderId}/resend', 'PATCH /v1/receipt-email/senders/{senderId}', 'DELETE /v1/receipt-email/senders/{senderId}', 'DELETE /v1/receipt-email/gmail-confirmations/{confirmationId}', 'DELETE /v1/push-devices', 'GET /v1/me', 'PATCH /v1/me', 'GET /v1/partner', 'POST /v1/partner/terms', 'PATCH /v1/me/malafat-suggestions', 'PATCH /v1/me/locale', 'PATCH /v1/me/books-check-window', 'GET /v1/me/get-started', 'POST /v1/me/get-started/dismiss', 'GET /v1/me/monthly-summary-mail', 'PATCH /v1/me/monthly-summary-mail', 'GET /v1/me/mail-prefs', 'PUT /v1/me/mail-prefs', 'POST /v1/me/signup-choice', 'PUT /v1/me/phone', 'POST /v1/me/security-alerts/seen', 'PUT /v1/me/receipt-ai', 'POST /v1/me/receipt-ai/offer-dismissed', 'PATCH /v1/me/trial-prompt', 'GET /v1/me/consents', 'PUT /v1/me/consents/{consentId}', 'GET /v1/me/moments/next', 'POST /v1/me/moments/events', 'GET /v1/me/moments/push-plan', 'GET /v1/support/threads', 'POST /v1/support/threads', 'GET /v1/support/threads/{id}', 'POST /v1/support/threads/{id}/messages', 'POST /v1/support/threads/{id}/seen', 'POST /v1/support/threads/{id}/calls/{callId}/pick', 'POST /v1/me/password', 'POST /v1/me/terms-acceptance', 'DELETE /v1/device-sessions/current', 'POST /v1/me/barmajiyat-link', 'POST /v1/sessions/current/confirm', 'POST /v1/me/closure', 'DELETE /v1/me/closure', ...PASSKEY_OPERATIONS, ...TWO_FACTOR_OPERATIONS];

interface Operation {
  key: string;
  method: string;
  path: string;
  security: Array<Record<string, unknown>> | undefined;
}

const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

let app: ReturnType<typeof createApp>;
let operations: Operation[];
/** MUT-593: the published document, for the delegated routes' request shapes. */
let openapiDoc: Loose;
let routeAccess: RouteAccessIndex;
let sessionCookie: string;
let deviceToken: string;
let orgId: string;
let fullKey: string;
const scopedKeys: string[] = [];

beforeAll(async () => {
  app = createApp({
    // MUT-2856: on, so its two routes are checked too.
    malafatMoneyRights: true,
    // MUT-1563: the question routes mounted, so they are walked too (dark they answer 404 before authentication).
    documentInquiries: true,
    // MUT-1443: cheques mounted, so their routes are walked too.
    cheques: true,
    // MUT-2456: a person's goals mounted, so a key's 404 is the route's own answer and not the switch's.
    savingsGoals: true,
    // MUT-2462: Your year, the same.
    yourYear: true,
    moneyIn: true,
    // MUT-2452: Pay yourself mounted, so its routes are walked too (dark they answer 404 before authentication).
    ownWithdrawals: true,
    // MUT-1800: supplier credits mounted, so their routes are walked too (dark they answer 404 before authentication).
    supplierCredits: true,
    // MUT-1164: the accounting export's card map mounted, so its routes are walked too.
    accountingExport: true,
    store: new MemoryLedgerStore(),
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: 'test',
    // The whole session surface, the receipts library included (on wherever RECEIPTS_LIBRARY is set).
    receiptsLibrary: true,
    // MUT-559: and accountant access (ACCOUNTANT_ACCESS), whose routes otherwise answer 404 first.
    accountantAccess: true,
    accountantProvisioning: true,
    vatPeriodReminders: true,
    // MUT-1711, MUT-1715: and accountant-client conversations, on with accountant messages, whose routes otherwise answer 404 first.
    accountantMessages: true,
    // MUT-2001: and accountant client requests (ACCOUNTANT_REQUESTS), whose routes otherwise answer 404 first.
    accountantRequests: true,
    // MUT-992: and payroll (PAYROLL), whose routes otherwise answer 404 first.
    payroll: { vault: new IdNumberVault('route-security-payroll-key-32-characters!', 'route-security-pepper-32-characters-long'), form101: true },
    payrollHours: { sealer: new HoursSealer('route-security-payroll-key-32-characters!') },
    // MUT-1406: and the tax identity (CLIENT_IDENTITY), whose routes otherwise answer 404 first.
    clientIdentity: { vault: profileIdVault('route-security-profile-key-32-characters!', 'route-security-pepper-32-characters-long') },
    accountantOffice: true,
    clientFees: true,
    clientAnswers: 'all', makhzan: { client: new FakeMakhzan().client, webhookSecret: HOOK_SECRET },
    // MUT-1060: the books check, so its doors are tested like the rest.
    booksCheck: { fx: null },
    // MUT-1489: To review's two reads.
    reviewInbox: true,
    partnerProgram: { on: true, attributeProvisioned: true, attributePilot: true },
    // MUT-1072/1073: receipts by email on, so its routes answer their auth refusals rather than the dark-launch 404.
    emailReceipts: { on: true, allPaid: true },
    malafatDelegation: true,
    // MUT-1176: and partner devices (ISSUING_DEVICES), whose routes otherwise answer 404 first.
    partnerApps: true,
    issuingDevices: { on: true },
    // MUT-1751: and the entitlements read (ENTITLEMENTS_API).
    entitlementsApi: true,
    // BAR-85: team changes confirmed on the Barmajiyat page, so their doors answer their auth refusals.
    teamConfirm: {} as never,
    // MUT-560: and share links (SHARE_LINKS).
    shareLinks: true,
    // MUT-1098: and owner invites (OWNER_INVITES), whose routes otherwise answer 404 first.
    ownerInvites: true,
    // MUT-314: and period downloads (PERIOD_DOWNLOADS).
    periodDownloads: true,
    documentsZipJob: true,
    // MUT-791: and bank statements (BANK_STATEMENTS), which mount only with a reader and a bucket.
    attachments: new MemoryAttachmentStorage(),
    receiptReading: { ocr: { read: async () => Promise.reject(new Error('not read here')) }, dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher: { enqueue: async () => undefined } },
    // MUT-507: and the invoice inbox (INVOICE_INBOX), mounted the same way.
    invoiceInbox: { dispatcher: { enqueue: async () => undefined }, forAll: true },
    invoiceCopies: true,
  });
  const doc = (await (await app.request('/openapi.json')).json()) as { paths: Record<string, Record<string, Loose>> };
  openapiDoc = doc;
  operations = Object.entries(doc.paths)
    .filter(([path]) => path.startsWith('/v1/'))
    .flatMap(([path, item]) =>
      METHODS.filter((m) => item[m]).map((m) => ({ key: `${m.toUpperCase()} ${path}`, method: m.toUpperCase(), path, security: item[m].security })),
    );
  routeAccess = buildRouteAccessIndex(app.openAPIRegistry.definitions, app.routes);

  const org = await (await app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin))).json() as { id: string };
  orgId = org.id;
  const key = async (scopes: string[]) => ((await (await app.request(`/admin/v1/organizations/${org.id}/api-keys`, json({ name: 'k', scopes }, admin))).json()) as { secret: string }).secret;
  fullKey = await key(['integration:read']);
  scopedKeys.push(await key(['audit:read']), await key(['integration:read']));

  const created = await provisionUser(app, { email: 'nour@firm.ps', displayName: 'Nour', organizationId: org.id });
  const signIn = await app.request('/v1/sessions', json({ email: 'nour@firm.ps', password: created.password }, { origin: 'http://localhost' }));
  expect(signIn.status).toBe(201);
  sessionCookie = (signIn.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

  const deviceSignIn = (await (await app.request('/v1/device-sessions', json({ email: 'nour@firm.ps', password: created.password }))).json()) as { token: string };
  deviceToken = deviceSignIn.token;
});

const accepts = (op: Operation, scheme: 'apiKey' | 'session' | 'deviceSession') => (op.security ?? []).some((req) => scheme in req);
const scopesOf = (op: Operation) => routeAccess.get(`${op.method} ${op.path.replace(/\{([^}]+)\}/g, ':$1')}`)?.scopes ?? [];
/** hosted-portal.md §5 layer 2: writes in a domain Malafat owns are read-only to a session; everything else key-only is not its business. */
const malafatWriteDomain = (op: Operation) =>
  scopesOf(op)
    .filter((s) => s.endsWith(':write'))
    .map(domainOfScope)
    .find((d) => d !== undefined && matrixRow(d).writerOfRecord === 'MALAFAT');
const concrete = (path: string) => path.replace(/\{[^}]+\}/g, PLACEHOLDER);
const request = (op: Operation, headers: Record<string, string>) =>
  app.request(concrete(op.path), {
    method: op.method,
    headers: { 'content-type': 'application/json', 'idempotency-key': 'route-security-key', 'if-match': '1', ...headers },
    ...(op.method === 'GET' || op.method === 'DELETE' ? {} : { body: '{}' }),
  });

describe('route security declarations', () => {
  it('inspects a non-trivial inventory', () => {
    expect(operations.length).toBeGreaterThan(55);
  });

  it('every /v1 operation declares its principals, except the public sign-in', () => {
    const undeclared = operations.filter((op) => !PUBLIC_OPERATIONS.includes(op.key) && (!op.security || op.security.length === 0)).map((op) => op.key);
    expect(undeclared).toEqual([]);
    for (const key of PUBLIC_OPERATIONS) expect(operations.find((op) => op.key === key)?.security).toEqual([]);
  });

  it('exactly the portal read surface and the identity routes accept sessions', () => {
    expect(operations.filter((op) => accepts(op, 'session')).map((op) => op.key).sort()).toEqual(SESSION_OPERATIONS);
  });

  it('exactly the same surface (minus cookie sign-out, plus device sign-out) accepts a device session (MUT-64)', () => {
    expect(operations.filter((op) => accepts(op, 'deviceSession')).map((op) => op.key).sort()).toEqual(DEVICE_SESSION_OPERATIONS);
  });
});

/**
 * MUT-718 (ADR-368): Malafat's allocation engine, reached as the person. No portal or phone session uses these (they
 * record money through /v1/income and settle), so they are the one place the token goes where a session does not.
 */
const PERSON_ENGINE_OPERATIONS = ['POST /v1/allocations/preview', 'POST /v1/payments', 'POST /v1/payments/{paymentId}/allocations', 'POST /v1/payments/{paymentId}/correct/preview', 'POST /v1/payments/{paymentId}/correct'];

/** MUT-2856 (ADR-841): a Partner gives a person's money right on Malafat's roles screen; MTB3A has no screen for it. */
const MALAFAT_PARTNER_OPERATIONS = ['PUT /v1/members/money-rights/{uid}'];

/** MUT-718 (ADR-369): Malafat's fee agreements and retainers, written as a Partner. Malafat-only for any session. */
const PERSON_AGREEMENT_OPERATIONS = [
  'POST /v1/agreements/preview',
  'POST /v1/agreements',
  'POST /v1/agreements/{agreementId}/supplements',
  'POST /v1/agreements/{agreementId}/reduce/preview',
  'POST /v1/agreements/{agreementId}/reduce',
  'POST /v1/agreements/{agreementId}/correct/preview',
  'POST /v1/agreements/{agreementId}/correct',
  'POST /v1/agreements/{agreementId}/cancel',
  'POST /v1/installments/{installmentId}/trigger',
  'POST /v1/retainers/preview',
  'POST /v1/retainers',
  'POST /v1/retainers/{agreementId}/changes/preview',
  'POST /v1/retainers/{agreementId}/changes',
  'POST /v1/retainers/{agreementId}/cancel/preview',
  'POST /v1/retainers/{agreementId}/cancel',
];

describe('Malafat’s delegated token (MUT-593, ADR-254)', () => {
  const delegated = () => operations.filter((op) => (op.security ?? []).some((req) => 'delegated' in req));

  it('is opted into the brief’s person features, and only where a person may already go', () => {
    expect(delegated().length).toBeGreaterThan(40);
    const withoutPerson = delegated().filter((op) => !accepts(op, 'session') || !accepts(op, 'deviceSession')).map((op) => op.key);
    expect(withoutPerson.sort()).toEqual([...PERSON_ENGINE_OPERATIONS, ...PERSON_AGREEMENT_OPERATIONS, ...MALAFAT_PARTNER_OPERATIONS].sort());
  });

  it('never reaches a credential, session, account, billing, agent, operator or cross-profile route', () => {
    const leaked = delegated().filter((op) => NEVER_DELEGATED_PREFIXES.some((prefix) => op.path.startsWith(prefix))).map((op) => op.key);
    expect(leaked).toEqual([]);
  });

  it('takes no profile id in a body or query, so the tenant check in the header is the only door (review finding 1)', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const resolve = (schema: any): any => (schema?.$ref ? openapiDoc.components.schemas[schema.$ref.split('/').pop()] : schema);
    const PROFILE_FIELDS = ['profileId', 'organizationId', 'profileIds'];
    const offenders = delegated().filter((op) => {
      const spec = openapiDoc.paths[op.path][op.method.toLowerCase()];
      const query = (spec.parameters ?? []).some((p: Loose) => p.in === 'query' && PROFILE_FIELDS.includes(p.name));
      const body = resolve(spec.requestBody?.content?.['application/json']?.schema);
      return query || PROFILE_FIELDS.some((f) => f in (body?.properties ?? {}));
    });
    expect(offenders.map((op) => op.key)).toEqual([]);
  });

  it('reaches a route that names no profile in the header only when the tenant check covers it', () => {
    const honoKey = (op: Operation) => `${op.method} ${op.path.replace(/\{([^}]+)\}/g, ':$1')}`;
    const covered = new Set([...DELEGATED_PERSON_ROUTES, ...DELEGATED_PROFILE_PATH_ROUTES]);
    const uncovered = delegated()
      .filter((op) => SESSION_ORGANIZATION_INDEPENDENT_ROUTES.has(honoKey(op)) && !covered.has(honoKey(op)))
      .map((op) => op.key);
    expect(uncovered).toEqual([]);
  });
});

describe('authenticate() enforces each declaration', () => {
  it('reads every key-reachable operation’s scopes from its middleware', () => {
    const unscoped = operations.filter((o) => accepts(o, 'apiKey') && scopesOf(o).length === 0).map((o) => o.key);
    expect(unscoped).toEqual([]);
  });

  it('a session is refused on every key-only operation: READ_ONLY_PROFILE on Malafat’s writes, PRINCIPAL_NOT_ACCEPTED elsewhere', async () => {
    const wrong: string[] = [];
    const readOnly: string[] = [];
    for (const op of operations.filter((o) => accepts(o, 'apiKey') && !accepts(o, 'session'))) {
      const res = await request(op, { cookie: sessionCookie, 'x-mutaba3a-profile': orgId, origin: 'http://localhost' });
      const body = (await res.json()) as Loose;
      const domain = malafatWriteDomain(op);
      const want = domain ? 'READ_ONLY_PROFILE' : 'PRINCIPAL_NOT_ACCEPTED';
      if (res.status !== 403 || body.error?.code !== want) wrong.push(`${op.key} → ${res.status} ${body.error?.code}, want ${want}`);
      if (domain) {
        readOnly.push(op.key);
        // This organization has no Malafat integration: the refusal says so, and names nobody.
        expect(body.error.details, op.key).toEqual({ domain, writerOfRecord: null });
      }
    }
    expect(wrong).toEqual([]);
    expect(readOnly.length).toBeGreaterThan(20);
  });

  it('a device bearer is refused on every key-only operation the same way a cookie session is (MUT-64)', async () => {
    const wrong: string[] = [];
    for (const op of operations.filter((o) => accepts(o, 'apiKey') && !accepts(o, 'deviceSession'))) {
      const res = await request(op, { authorization: `Bearer ${deviceToken}`, 'x-mutaba3a-profile': orgId });
      const body = (await res.json()) as Loose;
      const domain = malafatWriteDomain(op);
      const want = domain ? 'READ_ONLY_PROFILE' : 'PRINCIPAL_NOT_ACCEPTED';
      if (res.status !== 403 || body.error?.code !== want) wrong.push(`${op.key} → ${res.status} ${body.error?.code}, want ${want}`);
    }
    expect(wrong).toEqual([]);
  });

  /** MUT-1280: ledger routes refuse a key as LEDGER_ACCOUNTANT_ONLY (routes-general-ledger.test.ts), not by kind. */
  const LEDGER_KEY = /\/ledger\//;

  /** Off on this harness, so the route isn't there for anyone; the link with its switch on: routes-barmajiyat-door.test.ts. */
  const HIDDEN_WHILE_OFF = [...SAVINGS_GOAL_OPERATIONS, 'POST /v1/me/barmajiyat-link', 'POST /v1/sessions/current/confirm'];

  it('an API key is refused on every session-only operation', async () => {
    const sessionOnly = operations.filter((o) => accepts(o, 'session') && !accepts(o, 'apiKey') && !LEDGER_KEY.test(o.key));
    expect(sessionOnly.map((o) => o.key).sort()).toEqual([...AGENT_CONSENT_OPERATIONS, ...AGENT_SWITCH_OPERATIONS, ...OPERATOR_OPERATIONS, ...REVIEWER_OPERATIONS, ...IDENTITY_OPERATIONS, ...EXPENSE_OPERATIONS, ...INCOME_OPERATIONS, ...CONVERSION_OPERATIONS, ...BILL_OPERATIONS, ...BANK_STATEMENT_OPERATIONS, ...INCOME_INVOICE_OPERATIONS, ...ISSUING_OPERATIONS, ...BUSINESS_LOOKUP_OPERATIONS, ...INBOX_OPERATIONS, ...PROFILE_OPERATIONS, ...SAVINGS_GOAL_OPERATIONS, ...ACCOUNTANT_OPERATIONS, ...SHARE_LINK_OPERATIONS, ...STATEMENT_LINK_OPERATIONS, ...FX_OPERATIONS, ...ENTRIES_OPERATIONS, ...RECORDS_EXPORT_OPERATIONS, ...BILLING_OPERATIONS, ...REPORTS_OPERATIONS, ...CONNECTED_APP_OPERATIONS, ...TEAM_CONFIRM_OPERATIONS, ...MEMBER_OPERATIONS, ...FIRM_BOOKS_OPERATIONS, ...PROJECT_PERSON_OPERATIONS].filter((k) => !EXPENSE_KEY_READS.includes(k)).sort());
    for (const op of sessionOnly) {
      const res = await request(op, { authorization: `Bearer ${fullKey}` });
      const hidden = HIDDEN_WHILE_OFF.includes(op.key);
      expect(res.status, op.key).toBe(hidden ? 404 : 403);
      expect(((await res.json()) as Loose).error.code, op.key).toBe(hidden ? 'NOT_FOUND' : 'PRINCIPAL_NOT_ACCEPTED');
    }
  });

  it('an API key is refused on every device-session-only operation (MUT-64)', async () => {
    const deviceOnly = operations.filter((o) => accepts(o, 'deviceSession') && !accepts(o, 'apiKey') && !LEDGER_KEY.test(o.key));
    expect(deviceOnly.map((o) => o.key).sort()).toEqual([...DEVICE_IDENTITY_OPERATIONS, ...AGENT_SWITCH_OPERATIONS, ...REVIEWER_OPERATIONS, ...EXPENSE_OPERATIONS, ...INCOME_OPERATIONS, ...CONVERSION_OPERATIONS, ...BILL_OPERATIONS, ...BANK_STATEMENT_OPERATIONS, ...INCOME_INVOICE_OPERATIONS, ...ISSUING_OPERATIONS, ...BUSINESS_LOOKUP_OPERATIONS, ...INBOX_OPERATIONS, ...PROFILE_OPERATIONS, ...SAVINGS_GOAL_OPERATIONS, ...ACCOUNTANT_OPERATIONS, ...SHARE_LINK_OPERATIONS, ...STATEMENT_LINK_OPERATIONS, ...FX_OPERATIONS, ...ENTRIES_OPERATIONS, ...RECORDS_EXPORT_OPERATIONS, ...BILLING_OPERATIONS, ...REPORTS_OPERATIONS, ...CONNECTED_APP_OPERATIONS, ...TEAM_CONFIRM_OPERATIONS, ...MEMBER_OPERATIONS, ...FIRM_BOOKS_OPERATIONS, ...PROJECT_PERSON_OPERATIONS].filter((k) => !EXPENSE_KEY_READS.includes(k)).sort());
    for (const op of deviceOnly) {
      const res = await request(op, { authorization: `Bearer ${fullKey}` });
      const hidden = HIDDEN_WHILE_OFF.includes(op.key);
      expect(res.status, op.key).toBe(hidden ? 404 : 403);
      expect(((await res.json()) as Loose).error.code, op.key).toBe(hidden ? 'NOT_FOUND' : 'PRINCIPAL_NOT_ACCEPTED');
    }
  });

  /**
   * Refusals about the person's standing, not the credential: MUT-710 (D10) the issuing gate asks for the second step
   * (routes-two-factor-gate.test.ts); MUT-765 the accountant's customer routes need the operator's approval
   * (routes-accountant-claim.test.ts); MUT-507 the invoice inbox takes a business profile only, and this harness's
   * profile is personal (routes-income-invoices.test.ts).
   */
  const NOT_A_PRINCIPAL_REFUSAL = new Set(['TWO_FACTOR_SETUP_REQUIRED', 'ACCOUNTANT_NOT_APPROVED', 'PROFILE_KIND_NOT_ALLOWED']);

  /** MUT-2592: the harness's profile has no type, so it is a business the caller doesn't own: the invoice inbox is its owner's. */
  const ownersOnly = (key: string, code: string) => code === 'READ_ONLY_PROFILE' && /\/v1\/(income-invoices|invoice-copies)\b/.test(key);

  /**
   * MUT-2586: closing an account without its password asks for a confirmation on the Barmajiyat page within 10 minutes.
   * The session was let in, and the body sent here names no password (routes-barmajiyat-confirm.test.ts).
   */
  const unconfirmedClosure = (key: string, code: string) => key === 'POST /v1/me/closure' && code === 'RECENT_SIGN_IN_REQUIRED';

  it('a session is let through on every operation that declares it (no handler re-refuses it)', async () => {
    const refused: string[] = [];
    // Sign-out would end the shared session mid-loop; routes-sessions.test.ts covers it.
    for (const op of operations.filter((o) => accepts(o, 'session') && o.key !== 'DELETE /v1/sessions/current')) {
      const res = await request(op, { cookie: sessionCookie, 'x-mutaba3a-profile': orgId, origin: 'http://localhost' });
      const code = res.status === 401 || res.status === 403 ? ((await res.json()) as Loose).error?.code : null;
      // MUT-710 (D10): the issuing gate lets the principal through and asks for the second step; routes-two-factor-gate.test.ts covers it.
      if (code && !NOT_A_PRINCIPAL_REFUSAL.has(code) && !ownersOnly(op.key, code) && !unconfirmedClosure(op.key, code)) refused.push(`${op.key} → ${res.status} ${code}`);
    }
    expect(refused).toEqual([]);
  });

  it('a device token is let through on every operation that declares it, same as a cookie session (MUT-64)', async () => {
    const refused: string[] = [];
    // Sign-out would end the shared device session mid-loop; routes-device-sessions.test.ts covers it.
    for (const op of operations.filter((o) => accepts(o, 'deviceSession') && o.key !== 'DELETE /v1/device-sessions/current')) {
      const res = await request(op, { authorization: `Bearer ${deviceToken}`, 'x-mutaba3a-profile': orgId });
      const code = res.status === 401 || res.status === 403 ? ((await res.json()) as Loose).error?.code : null;
      // MUT-710 (D10): the issuing gate lets the principal through and asks for the second step; routes-two-factor-gate.test.ts covers it.
      if (code && !NOT_A_PRINCIPAL_REFUSAL.has(code) && !ownersOnly(op.key, code) && !unconfirmedClosure(op.key, code)) refused.push(`${op.key} → ${res.status} ${code}`);
    }
    expect(refused).toEqual([]);
  });

  it('every operation reachable by an API key enforces a scope', async () => {
    const unscoped: string[] = [];
    for (const op of operations.filter((o) => accepts(o, 'apiKey'))) {
      const codes = await Promise.all(scopedKeys.map(async (k) => ((await (await request(op, { authorization: `Bearer ${k}` })).json()) as Loose).error?.code));
      if (!codes.includes('INSUFFICIENT_SCOPE')) unscoped.push(`${op.key} → ${codes.join(', ')}`);
    }
    expect(unscoped).toEqual([]);
  });
});
