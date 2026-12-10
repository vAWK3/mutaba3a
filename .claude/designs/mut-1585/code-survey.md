# MUT-1585 code survey (2026-12-10, origin/mac-main e6614ea1a; Flutter 51a49e25)

Facts the plan rests on. Paths are mini-crm unless marked (F) = mutaba3a-flutter/mutaba3a.

## Where the list is
- `/p/$profileId/documents` is the **Files** list (attachments, `DocumentsList.tsx`). Not this epic.
- The **issued-documents list** is Income's Documents view: `/p/$profileId/owed?view=documents` → `IncomePage.tsx` → `IssuedDocumentsPage` (`src/hosted/pages/views/IssuedDocuments.tsx:76-197`). The same component is the client page's Documents tab (`ClientDetailPage.tsx:131`, `customerId` prop).
- Today: plain table (Document / Client / Date / Status = payment-request badge or "Issued" / Amount). No chips, search, sort, selection, preview. `parseIncomePage` gives the documents view no URL keys. Client-tab filters are `useState` selects.
- **Only the newest 50 ever show**: `useIssuedDocuments` (`data/issuedQueries.ts:19`) is a plain `useQuery` with `limit: 50`; `nextCursor` ignored.
- Row = `<Link>` to `/p/…/documents/issued/$id` (`IssuedDocumentPage`); its back link is a fixed `<Link … search={{view:'documents'}}>`. No router scroll restoration.
- Phone (F): `lib/presentation/screens/invoicing/issued_documents_list.dart` (used by `issued_documents_screen.dart` and Income's Documents tab `screens/recent/income_pane.dart:~370`). `InvoicingRepository.documents()` sends only `limit, customerId, cursor`. Rows: DocTypeIcon, title, customer · day · payment-request status, gross formatted as **shekels** (bug vs ADR-004 for foreign currency). Model already parses `settlement/outstanding/dueDate/overdue/delivery`. No chips, search, select. iPad uses `ListDetailSplit` from 700 pt.

## API
- `GET /v1/issued-documents` (`server/src/routes/issuing.ts:1076`), query `docType, customerId, currency, from, to, limit (≤100), cursor`. Fixed order `issuedAt DESC, id DESC`.
- Each row already carries MUT-1605 state via `withState` (`issuing.ts:1163`): `settlement OPEN|PARTLY_PAID|PAID|CANCELLED|null`, `outstanding`, `dueDate`, `overdue`, `delivery {state NOT_SENT|SENT|SHARED, at, channel, to, emailState}`. `stateOf` `server/src/issuing/settlement.ts:48`, `deliveryOf` `server/src/issuing/delivery.ts:42`.
- SQL filters only for the existing params (`store.issuing.list`, `repositories/prisma.ts:2249`); state is computed in memory after the page is read (4 batched queries). Customer name is only in the `customer` JSON snapshot. **No index on (organizationId, issuedAt)**, the sort key. `memory.ts` mirrors `issuing.list`.
- Portal statuses: `pages/views/issuedStatus.ts` (`statusOf`), actions `issuedActions.ts`; phone mirror (F) `issued_status.dart`.

## Send
- `POST /v1/issued-documents/{id}/send` (`issuing.ts:1404`), body `{channel:'EMAIL', to, consent?, saveToCustomer?}`, `Idempotency-Key`. Flag `DOCUMENT_SEND` (`config.ts:430`) → `user.features` `document_send`. Consent (MUT-1184) inside `recordSend` (409 `DIGITAL_CONSENT_REQUIRED`). Email carries a 30-day signed link. Rate limit `DOCUMENT_SEND_POLICY.perProfilePerHour = 60` (`issuing/send.ts:15`), 429 `RATE_LIMITED`. Metered `DOCUMENT_SENT_EMAIL`.
- Portal drawer `components/SendDocumentDrawer.tsx` (MUT-1411). No bulk send anywhere. Phone has no send (MUT-1439 not built).
- `offerSendAfterIssue` (MUT-1621) is stored and returned in `/v1/me`, used by neither client yet.

## PDF, copies, zip
- `GET …/{id}/pdf` = uncounted view copy (העתק), cached 10 min. `POST …/{id}/pdf` = counted copy (first = ORIGINAL). **A zip must never loop the counted POST.**
- Precedent: `period-downloads` `type=documents` (`routes/period-downloads.ts:246-270`) zips the kept signed original if one exists, else a freshly signed copy, writes nothing (`periodDownloadStoreGuard`). Receipts selection zip: `POST /v1/receipts/zip-ticket {ids ≤200 | filter}` (`routes/receipts.ts:272`) → `POST /v1/period-downloads/stream`; portal `data/receiptZip.ts` (`ZIP_MAX_FILES = 200`), `data/periodDownload.ts`. fflate on the server.
- New POST routes go in `server/src/__tests__/route-security.test.ts`; read-only POSTs in `ACCOUNTANT_READ_POSTS` (`auth/writability.ts:207`).

## Portal parts to reuse
- Selection: `data/receiptSelection.ts` (`selectionReducer`: enter, toggle, shift-range, selectLoaded, selectAllMatching, clear), `components/ReceiptSelectionBar.tsx` (live count, Select all N, Clear, action, failure + Try again).
- Chips with counts: invoice inbox `components/invoices/InvoiceSheet.tsx` (`hp-chip`), receipts `ReceiptFilterBar`, `ReceiptCountLine`.
- `HostedTable` (`aria-sort` headers), `QueryView`, `ShowMore`, `NoMatch`, `SearchInput` (`src/components/filters/SearchInput.tsx`), `useReplaceSearch` (URL state), `Drawer` (`size="wide"` 1040 px), `PdfPages.tsx` (pdf.js, lazy), `IssuedStatusLine`, `IssuedActionBar`, `MoreActionsMenu`, `Badge`.
- No list virtualisation library.

## Analytics
- `docs/analytics/events.json` 2.77.0. Existing: `issued_document_action`, `document_sent {channel}`, `income_view_opened`, receipts precedents (`receipts_filtered`, `receipts_selected_downloaded {count, mode}`, `receipts_zip_refused {reason}`, `receipt_preview_opened`). Portal `trackPortal` (`src/hosted/analytics/portalAnalytics.ts`); phone (F) `PhoneEvent` in `lib/domain/services/analytics/analytics_contract.dart` (vendored contract 2.68.0, sha-pinned).

## Local mode
- The issued list is not reachable signed out (`issuingProfile` 404s without invoicing; Income falls to Files). New params are ignored there.

## QA
- Portal: `qa/features/portal/income.yaml` `views` (:477), `invoicing.yaml` (`issued-document-page`, `issued-actions-bar` both manual, `document-send-*`), `receipts.spec.ts` is the selection/zip precedent.
- Phone (F): `qa/features/ios/income.yaml` `documents-first`, `invoicing.yaml` `documents-ipad`, `issued-document-actions` (manual).
