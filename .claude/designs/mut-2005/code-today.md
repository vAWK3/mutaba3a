# MUT-2005 code today (mac-main 35b2edec3 mini-crm, 70fad455 flutter; 2026-12-18)

What exists that the epic builds on. Paths: mini-crm root unless marked `flutter:` (= `mutaba3a-flutter/mutaba3a/lib/`).

## Owed and reminders (MUT-2006)
- Overdue is derived: Receivable OPEN and `dueDate < today` in the profile's zone (`server/src/home/sources/owed.ts`, `agreements/status.ts`, `issuing/settlement.ts`).
- **A reminder record already exists** (MUT-2043, ADR-630 d7): `CustomerReminder` (`customer_reminders`, one row per customer: `remindedAt`, `remindedByUserId`), `store.customerReminders.markReminded/lastRemindedOf`, route `POST /v1/profiles/{profileId}/home/reminded {customerId}` (behind BUSINESS_HOME). Home hides an overdue customer for `REMINDED_HIDDEN_DAYS` = 3 (`server/src/home/rules.ts`).
- Phone: Home's overdue card Remind (`flutter: presentation/screens/home/sections/home_actions.dart` `_remind`) sends the newest overdue document by email through the Send sheet, then calls `/home/reminded`. No WhatsApp, no statement link, no reminded mark on Owed rows.
- Portal: Owed list `src/hosted/pages/views/ReceivablesList.tsx` (row actions record payment, redate; no Remind), `pages/income/OwedStrip.tsx`, Home `pages/home/OverdueGroup.tsx` ("A Remind action waits for reminders").
- Statement link: `StatementLink` (one live per customer and currency, no PIN, no expiry, language, openCount). The token is an HMAC of the id, so the same URL can be rebuilt (`server/src/statements/links.ts` `statementLinkUrl` → `/s#token`). Routes `server/src/routes/statements.ts`. Portal `components/ledger/StatementLinkSection.tsx`, public `pages/statement-link/StatementLinkPage.tsx`. Phone `flutter: screens/customer/statement/statement_link_section.dart`, `domain/services/share_out.dart` (`shareOutProvider`).
- wa.me builder exists only server-side for the operator (`server/src/billing/pilot-ending.ts`).

## Issuing (MUT-2007, 2056, 2008, 2010, 2017)
- `IssuedDocument` (schema ~3806), `IssuedDocumentLine` (~3963: description, kind GOODS|SERVICE, quantityMilli, unitPriceMinor, discountMinor, pricesIncludeVat, vatRateBasisPoints, unit). Currency per document, VAT per line.
- Portal drawer `src/hosted/components/IssueDocumentDrawer.tsx` (~1600 lines, holds the line editor); parts in `src/hosted/components/issuing/`. Phone `flutter: presentation/screens/invoicing/issue_document_screen.dart`, `issue_cards.dart`.
- Routes `server/src/routes/issuing.ts`; OpenAPI single file `server/openapi/openapi.yaml`; zod in `server/src/schemas.ts`.
- PDF `server/src/issuing/pdf/` (render, layout, model, labels, look, styles V1/V2), PAdES signing `pdf/sign/`. `uqr` 0.1.3 is a dependency; no QR on issued PDFs yet. `DOCUMENT_LOOK_V2` flag (config.ts ~799).
- No customer order/PO field anywhere.
- Quotes (MUT-1975, ADR-627) are built: `QUOTE` type, `validUntil`, `QuoteConversion`, derived states OPEN|PARTLY_CONVERTED|CONVERTED|EXPIRED|CANCELLED (`server/src/issuing/quote.ts` + SQL view `issued_document_states`, change both together), flag `QUOTES`. Portal `src/hosted/data/quotes.ts`, `pages/views/issued/QuoteBlock.tsx`; phone `flutter: domain/models/quote.dart`, `quote_convert_*`.
- Single-document links: signed `/v1/document-views/{org}/{doc}/{expires}/{signature}`; `SHARED` document event.
- Recurring: `Agreement` RECURRING + `RetainerCharge` + `RetainerVersion` (`server/src/retainers/*`, `INTERVAL_MONTHS=[1,2,12]`, `MAX_BILLING_DAY=28`). A charge posts a `Receivable` (origin RETAINER_CHARGE) that shows in To issue (`server/src/issuing/documents-due.ts`, `routes/documents-due.ts`, portal `pages/views/DocumentsDuePage.tsx`). Retainers carry an amount, not lines.
- Flags: env entries in `server/src/config.ts`, wired through `index.ts`/`app.ts`/`app-shell.ts`/middleware, named in `/v1/me.features` (`routes/me.ts` ~451), Terraform var + `production.tfvars.example` + `.env.example`.

## Data in and out (MUT-2009)
- No file import in the portal. Server `routes/import.ts` (`/v1/import/preview|commit`, API-key, JSON rows, CUSTOMER and PROJECT, `IMPORT_MAX_ROWS=500`, preview token `import/preview-token.ts`).
- `Customer` (`taxId` VarChar 32, normalised by `jurisdictions/il/tax-id.ts`; index not unique; no dedupe). `Vendor` (`registrationKey` unique per org, `VendorName`; created implicitly by expenses; no POST route). Name matching `server/src/vendors/keys.ts` (`scoreVendorName`, Levenshtein).
- Writers: `server/src/period-pack/csv.ts`, `xlsx.ts` (hand-written SpreadsheetML over fflate), trilingual columns `columns.ts`; download tickets `routes/period-downloads.ts`. `exceljs` is a server devDependency (tests only). `src/lib/csv.ts` (`csvDocument`, `guardFormula`).
- Upload scan: `Attachment.scanStatus` + ClamAV service (`server/src/attachments/scan/`, `server/scanner/`); rules `attachments/rules.ts`, `verify.ts`.
- Phone: no customer/supplier import or export; `file_picker` available.

## Business papers (MUT-2012)
- Profile sections `src/hosted/shell/youRoutes.ts` `PROFILE_SECTIONS` (`business` = Business details: `BusinessDetailsDrawer.tsx`, `TaxIdentityForm.tsx`). Phone `flutter: screens/settings/business_details_screen.dart`.
- `Attachment` (GCS private bucket, `org/{orgId}/{id}`, kinds INVOICE|RECEIPT|OTHER|EMPLOYEE_DOCUMENT|PAYSLIP, plus `paperKind`, `issuedDocumentId` from MUT-2176). `ProfileTaxIdentity.withholdingFileNumber` (number only, no certificate).
- Owner reminder machinery: `server/src/reminders/` (daily check-in sweep), `vat-periods/run.ts`, push `server/src/push/` (`EventPush`), bell rows `notification_events` (ADR-631).
- Purge: `server/src/accounts/purge-plan.ts`, `repositories/prisma-purge-tables.ts` (every new table needs an entry).
- Accountant reads: `server/src/auth/writability.ts` `ACCOUNTANT_DOMAINS` (attachments:read included).

## Cheques (MUT-2057)
- `Cheque` (schema ~6081), states in `server/src/cheques/states.ts` (RECEIVED: IN_HAND → DEPOSITED → CLEARED | BOUNCED; bounce and undo-bounce). A bounce reopens the Owed (`Receivable.bouncedChequeId`, ADR-493). Phone `flutter: screens/cheques/`.

## Receipts QR (MUT-2018)
- `server/src/receipts/extract/qr.ts`: `QR_PARSERS = [parseTlvQr]`, `readQrFields` (first non-null parser wins, `source:'qr'`, confidence 1). Fixtures `extract/__tests__/qr-fixtures.ts`.

## Website (MUT-2019..2022)
- Page registry `src/pages/landing/seo/pages.ts`; `seoFiles.ts` (`sitemapXml`, `robotsTxt`) emitted from `vite.config.ts` ~580-597. Hosts only from `config/hosts.json` (test `scripts/__tests__/no-hardcoded-hosts.test.ts`).
- Help centre `src/pages/landing/help/` (HelpShell, HelpLayout, HelpArticlePage), content `src/content/help/pages/*.json` (schema `helpPageSchema.ts`, types explainer | qa). Real HTML: `scripts/prerender-web.mjs`. Gate smoke list `release/gate.config.mjs` (surface `web`).
- Cookieless counter `src/pages/landing/analytics/landingAnalytics.ts`. VAT rates `server/src/jurisdictions/il/vat.ts` (`standardVatRateOn`), no client copy. Due terms `server/src/issuing/due-suggestion.ts`.

## Analytics
- `docs/analytics/events.json` (version 2.196.0; `events`, `serverEvents`); guard drops unlisted events; phone mirrors it in `flutter: domain/services/analytics/analytics_contract.dart` with a parity test, so a phone event lands in mini-crm first.

## QA kit
- `qa/features/portal/*.yaml` (~95; near this epic: income, documents-due, client-statement, cheques, business-details, linked-papers, issue-*, quotes spec, reports, sharing, share-link), `qa/features/web`, `qa/features/web-built` (help, seo). No owed or import feature files yet.
