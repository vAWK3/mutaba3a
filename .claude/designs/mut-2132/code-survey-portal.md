# MUT-2132 code survey: portal and API (mini-crm, mac-main c6d41529c, 2026-12-17)

## Corrections to the epic's "What exists"
- MUT-1414 made both orders work (issue before or after income) but changed no button order. **No portal surface leads with Issue document today**, except per-row next-step buttons.
- MUT-1956 (customer step for a customer-less income) is designed (`.claude/designs/mut-1956-customer-first.md`, wireframes waiting for Basel) but not built. MUT-1957 (result card after money, `NextStepCard`) shipped.

## Issue drawer
- `src/hosted/components/IssueDocumentDrawer.tsx`: wrapper L136, `IssueForm` L154, `IssueStart` L73-105 (`customerId, docType, originalId, appliesToDocumentId, lines, amount, pricesIncludeVat, fromEntry, transfer, dueDays, currency, originalNumber, quote, validDays`).
- **Initial type L193**: `start.docType ?? (quote ? targets[0] : exempt ? 'RECEIPT' : 'TAX_INVOICE')`. Hard-coded; the pack's `defaultType` from `/v1/issuing/rules` is not read. `TYPES` L134 and `entryTypes` L628 hard-coded; `allowedTypes` L631 → `SegmentedControl` L991.
- Customer: `needsCustomer` L235 (false for RECEIPT and customer-less received entries, the old MUT-660 N1 rule ADR-558 overrode); picker ~L936-976; Add-client view L456-498 (MUT-1967). Never sends `skipCustomer`.
- **Never reads the client's documents preference.** Client-side preference logic lives in `src/hosted/components/issueOffers.ts` (`issueOffers` L15, `issueStartForNext` L33); `pages/views/issueStartForDue.ts`.
- After-money result card: `components/nextStep/NextStepCard.tsx`, `NextStepResult.tsx` (NEEDS_CUSTOMER picker).

## Where income / issuing is offered
| Place | File | Today |
|---|---|---|
| Income header | `pages/income/IncomePage.tsx` L60-85 | **Add primary**, Issue secondary (`canIssue = useCanIssue && facts.issuing && !facts.issuesElsewhere`) |
| Income › Documents (layout C, MUT-2030) | `IncomeDocumentsList` | To issue bucket row |
| Home | `pages/views/HomePage.tsx:32` → `pages/home/HomeTodo.tsx:103-107` | Add income only, **no Issue** (MUT-2131/2145 own the new business Home) |
| Client page | `pages/views/ClientDetailPage.tsx` ~L62-83 | **Add primary**; Documents tab has "Issue for this client" (`IssuedDocuments.tsx:125-128`) |
| Client book (accountant) | `pages/client-books/ClientBookPage.tsx:291` | Record income |
| ✦ corner | `shell/quickEntries.ts:13`, `SpecialCorner.tsx:112`, `components/IssueOffer.tsx:24-50` | Issue tile first, blank start |
| Owed rows | `pages/views/ReceivablesList.tsx:150-168` | "Issue tax invoice" always `TAX_INVOICE`, even for exempt or payment-request clients (bug) |
| Received rows | `pages/views/PaymentsList.tsx:136-149` | via `issueStartForDue` |
| To issue | `pages/views/DocumentsDuePage.tsx` | row Issue, Issue all |
| Other | `ReportsPage.tsx:363`, `session/AuthGate.tsx:166`, `IncomeDrawerHost.tsx:93` | |

## Server
- `server/src/routes/issuing.ts`: preview L1756, issue L1800 (`issueOne` L625-760; quote helpers L532-586), list L1822, `/{id}/convert-start` L1884, `/{id}` L1921, `/{id}/events` L1940, `/{id}/cancel` L1965, `/v1/issuing/rules` L1665, `/due-suggestion` L1617.
- `server/src/routes/documents-due.ts`: `/v1/documents-due`, `/issue` L243, `/receivables/{id}/settle-and-issue` L358, `/payments/{id}/apply` L520.
- Types `server/src/issuing/types.ts:6` (TAX_INVOICE, TAX_INVOICE_RECEIPT, CREDIT_NOTE, RECEIPT, PAYMENT_REQUEST, QUOTE); codes `jurisdictions/il/documents.ts:9-17`; dealers `jurisdictions/il/dealers.ts` (`issues`, `defaultType`, `entryTypes`, `quoteTargets`; `DealerRule` in `jurisdictions/pack.ts:202`); rules to clients `issuing/rules.ts:67-78`.
- Income in the same transaction (`issuing/ledger-plan.ts:120`); `fromEntry` takes over an entry. Idempotency-Key required, stored as `requestKey` `@@unique([organizationId, requestKey])`.
- Preference: `Customer.documentsPreference` (schema.prisma:1291), profile default `IssuerDetails.defaultDocumentsPreference` (ON_PAYMENT). Server reads: `issuing/documents-due.ts` (`preferenceOf`), `income/invoice-class.ts`, `issuing/next-step.ts`.
- **No "last type issued" anywhere.** Pattern to copy: `issuing/due-suggestion.ts` (customer's last → profile's last → terms) + `src/hosted/data/issuedQueries.ts:98 useDueSuggestion`.

## Links between documents (no migration needed to read a chain)
- `IssuedDocument.originalId`: a credit note's original **and** a 320/400's applies-to document (prisma.ts:10568,10727). Also `receivableId, paymentId, shareReceivableId, creditId, refundId`.
- `QuoteConversion` (insert-only; quoteId, documentId, mode, covers, outcome); `issuing/quote.ts`.
- Reads: `originalId`, `paymentRequest.linked[]`, `quote` (QuoteFacts + conversions), `fromQuote`, `paidBy[]` (billing list only).
- **No endpoint returns a chain or a document's legal next step.** `issuing/next-step.ts` (NONE/NEEDS_CUSTOMER/ISSUED/OFFER/WAITS) is on money-in responses only.
- Document page `pages/views/IssuedDocuments.tsx:203`; new layout (DOCUMENT_ACTIONS) L307-597 with `FromQuoteFact`, payment-request linked block L510-536, `views/issued/QuoteBlock.tsx`; actions `pages/views/issuedActions.ts` (`mainActionOf`: send → convert → record_payment → download; `menuOf`). Nothing shows receipts/credits on a tax invoice.

## Flags, analytics, glossary
- Flags: `server/src/config.ts` (`QUOTES` L583, `BUSINESS_HOME` L534, `DOCUMENT_ACTIONS` L467), grants `server/src/features.ts:35`, `/v1/me` features `routes/me.ts:396`.
- Analytics `docs/analytics/events.json` v2.180.0: `issue_document_started` (phone only; MUT-2103 adds portal), `document_issued`, `issued_document_action`, `money_next_step_shown/acted`, quick entry `issue_document`.
- Glossary `docs/i18n/glossary.md`: quote L248, transaction invoice L249, tax invoice L253, invoice-receipt L254, receipt L255, credit note L256, issue L420; Question 2 note L95.
- ADRs: 260, 266, 268, 270, 271, 276, 280, 287, 558, 607, 627.
- OpenAPI: `@hono/zod-openapi` routes, schemas `server/src/schemas.ts`, spec `server/openapi/openapi.yaml` (`openapi:generate` / `openapi:check`), portal types `src/hosted/api/schema.d.ts`.
- QA: `qa/features/portal/issuing.yaml, income.yaml, documents-due.yaml, documents-list.yaml, document-history.yaml, income-next-step.yaml, shell.yaml, home.yaml`.
