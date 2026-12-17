# MUT-2132 code survey: phone (mutaba3a-flutter, mac-main bfa38116, 2026-12-17)

Paths under `mutaba3a-flutter/mutaba3a/`.

## Issue flow
- Route `AppRoutes.issueDocument(profileId)` (`lib/presentation/routes/app_router.dart:1750`, builder :489-493, optional `IssueStart` extra). Screen `lib/presentation/screens/invoicing/issue_document_screen.dart`, fold cards in `issue_cards.dart` (`CustomerCard` :108, `TypeCard` :491, Lines, Payment, Details). Order :1439-1448: customer → type (if `asksType`) → lines → payment → review.
- Entry helper `issue_document_entry.dart`: `openIssueDocument()` :32 fires `issue_document_started{from}`; `issuesFromEntry()` :22 gate.
- Draft: `IssueDraft` / `IssueDraftController`, `lib/presentation/providers/invoicing_providers.dart:224-603`; `open()` :493.
- **Initial type today** (:511-520): `start.docType ?? taxInvoice`, falling back to `allowed.first` / receipt. No client preference, no last-to-client, no last-by-business.
- Customer step: `_choose` (`issue_cards.dart:351`) Recent (`recentIssuedCustomersProvider`, `invoicing_providers.dart:205`, last 20 documents → 3 clients), all clients, search, "No customer" for receipts. `_pick` :206 sets the customer only; type unchanged.
- Allowed types: `docTypesFor()` `lib/domain/models/issued_document.dart:495-532` (client-side list; server rules already serve `quoteTargets`).
- Quotes: `quotesOnProvider` (:621, `me.user.hasQuotes`); `quote_convert_sheet.dart`, `quote_convert_card.dart`; targets from `issuingRulesProvider…quoteTargetsFor(dealerType)` (`issued_document_screen.dart:661-672`).

## Where income can be added
| Place | File | Issue leads today? |
|---|---|---|
| Home Quick actions | `screens/home/sections/quick_actions_section.dart:34-39` | yes (from: more) |
| Home Needs you (to-issue cards) | `home_actions.dart:122-164` | n/a, opens issue |
| Record sheet (+) | `screens/record/record_sheet.dart`, `record_entries.dart:36-40` | Income page: Issue first; Home: Scan then Issue; keypad takes most of the sheet |
| Income page | `screens/recent/income_pane.dart:580-588`, `income_add_row.dart`, `shell/section_add.dart:59-63` | yes |
| Customer page | `customer_actions_bar.dart:37-41`, `customer_screen.dart:110-138,229` | **no**: Record payment, New Owed, Issue last; no type passed |
| More → Add | `shell/quick_entries.dart:7-8` | yes |
| Capture keypad | `capture/home/capture_issue_pill.dart`; offer after save `issue_offer_gate.dart`, `widgets/next_step_card.dart`, `issueOffers()` `issued_document.dart:570` | secondary pill |
| App-icon quick actions / widgets | `domain/services/quick_actions_sync.dart`, `ios/CaptureWidgets/*.swift`, Android `CaptureWidgetProvider.kt`; land via `record_launch.dart:37-49` | open Record sheet on business Home |

## Document page
- `screens/invoicing/issued_document_screen.dart` (layout B `_pageB` :615 when `document_actions` on or quote), actions `issued_status.dart` (`IssuedAction` :224, `mainActionOf` :288, `menuOf` :301).
- Actions: recordPayment (`_paymentStart` :552: receipt for 305, invoice-receipt for 300), similar, creditNote (`_creditStart` :583), convert, cancelQuote, cancelRequest, send, share, viewPdf, clientDocs. Main button: send → record payment → convert → share.
- Links shown today: credit note → its invoice (:679-698); converted doc → its quote (:772-781); quote → conversions (`quote_conversions.dart`); payment request → receipts (`request.linked` :1241). **Missing**: tax invoice → receipts/credits, receipt → the invoice it pays. `IssuedDocument` has no applies-to field (`issued_document.dart:1264+`); `paidBy` (:1347) only on billing list.

## Client documents preference
- `lib/domain/models/documents_preference.dart` (TAX_INVOICE_FIRST, PAYMENT_REQUEST_FIRST, ON_PAYMENT, NO_DOCUMENT). Fresh read `documents_due_repository.dart:91`; cached `CustomerDetails.documentsPreference`, drift `clients_table.dart:50`; profile default `IssuerDetails.defaultPreference`. Read by offer gate, record payment, next step card; **not by the issue screen**.

## Analytics / flags
- `trackPhoneEvent` (`providers/analytics_providers.dart:56`); contract `domain/services/analytics/analytics_contract.dart` v2.177.0, sha256 parity with mini-crm `docs/analytics/events.json` → new events land in mini-crm first.
- Events: `issue_document_started{from}`, `document_issued`, `issued_document_action{action}`, `record_sheet_*`, `home_quick_action_tapped`.
- Flags: `/v1/me` `user.features` → `hasX` getters (`domain/models/auth.dart:216-392`).

## QA
`qa/features/ios/issuing.yaml`, `invoicing.yaml` (issue, issue-as-you-record, issued-document-actions, document-history), `income.yaml` (documents-first), `home.yaml`, `record.yaml` (entries-by-page), `clients.yaml` :177-266, `convert.yaml`, `quick-actions.yaml`.
