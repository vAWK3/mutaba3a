# MUT-1297 — Email copies: a per-profile address that turns emailed invoices into To-review income

**Approved (Basel, 2026-12-06): build it, with every open question answered as recommended.**

Epic MUT-1294. Design B picked on MUT-1295 (`.claude/designs/mut-1294/ux.md`, `wireframes.html` › Email copies). Builds on MUT-507 (the invoice inbox, ADR-448), MUT-509 (portal Invoices), MUT-510 (phone Invoices) and the receipts-by-email intake (epic MUT-1067: ADR-389, ADR-390, ADR-449; MUT-1073 pipeline, MUT-1080 launch).
Status: **draft for Basel's approval.** Planning only; nothing is built. Server, portal and phone in one ticket, built in slices (below). API **1.317.0-mut1297** (re-checked at merge: main is 1.309.0-mut1294, other builders hold 1.310–1.315, MUT-1296 proposes 1.316.0).

## Problem and acceptance criteria

Most invoicing, POS and ERP systems can BCC or email a copy of every document they issue. If those copies reach MTB3A, a business records its income without doing anything per invoice.

The ticket's AC, with Basel's comment of 2026-12-05 (design B) folded in:

1. **The address.** Each owned or co-owned Business profile has its own address for invoice copies, separate from `receipts@mtb3a.cloud`. It can be turned off and replaced with a new one; the old one stops accepting mail.
2. **What arrives.** Every PDF or image attachment on an email to the address becomes a To-review item in that profile's invoice inbox, read and matched exactly like an uploaded file. An email with no attachment is kept as unreadable and shown, never silently dropped.
3. **Seller check.** An attachment that is a bill addressed to this business (not issued by it) is not income; it is offered to Receipts.
4. **Duplicates.** The same document number arriving twice becomes one item, flagged.
5. **Safety.** The MUT-1067 rules apply: sender checks, size and type limits, plan allowance, spam handling. No email body text is stored beyond what review needs.
6. **Settings.** Portal and phone show the address with Copy and an On switch. Basel's comment adds: the address is one row with Copy at the top of the Invoices page (portal Income › Invoices, phone Invoices), reachable from the profile's invoicing settings (a «عنوان النسخ» row under MUT-1296's switch «نُصدر الفواتير في نظام آخر»). Its page holds the address with Copy, an On switch, Replace address, and Recent emails with their outcome. Nothing else. (The AC's "nothing else" predates the comment; this brief follows the comment. Open question 8.)
7. **Server.** Audited, in OpenAPI, telemetry release-only (ADR-236).
8. **Language.** Arabic, English, Hebrew; right to left.

## What exists and is reused (read from the code, main `8c16cefa0`)

| Piece | Where | How MUT-1297 uses it |
|---|---|---|
| Cloudflare Email Worker | `server/infrastructure/frontdoor/worker/inbound-mail.js` (+ `inbound-mail.test.mjs`) | Same Worker, same HMAC envelope. Gains an address filter and a refusal answer (below). |
| Webhook + Cloud Task job | `server/src/routes/receipt-email-inbound.ts` (`POST /v1/email/inbound`, `POST /jobs/v1/email/inbound`, `POST /admin/v1/dev-inbound`) | Same routes. The webhook looks up a copies address before storing; the job branches on RCPT TO. |
| Envelope signature, size cap 25 MiB | `server/src/email/inbound/envelope.ts` | Unchanged. |
| MIME parse, header caps (MUT-1140) | `server/src/email/inbound/mime.ts` | Unchanged. |
| Split: PDF/JPEG/PNG by magic bytes, ≥2 KB, logos skipped, ≤10 MB each, ≤10 per email, inside forwarded `message/rfc822` too | `server/src/email/inbound/split.ts` (`splitReceipts`) | Unchanged; called as is. |
| DKIM/ARC/DMARC, Cloudflare's verdict | `server/src/email/inbound/auth.ts` (`authenticateMessage`, `dmarc`, `cloudflareVerdict`) | Called by a new, smaller sender rule (`copies-sender.ts`). `attribute.ts` is **not** used: its rules are about a verified person forwarding (To/Cc must name us under the signature), which a BCC from an invoicing system never satisfies. |
| Body render | `server/src/email/inbound/body-pdf.ts` (`renderBodyPdf`) | The no-attachment email (open question 4). |
| Quarantine keys, inline dispatcher | `server/src/email/inbound/outcomes.ts`, `InlineInboundDispatcher` | Same quarantine keys; own kept-original key and own log line. |
| Invoice inbox store, read job, matcher, seller check | `server/src/repositories/{memory,prisma}-income-invoices.ts`, `server/src/income-invoices/reading/job.ts`, `suggest.ts`, `match.ts`, `reading/parties.ts` (`isBillToYou`) | Items are created `source: 'EMAIL'` (the column exists, commented "EMAIL comes with MUT-1297"), then read, matched and seller-checked by the existing job with no change, except the duplicate-number step (decision 6). |
| Inbox gate | `server/src/income-invoices/gate.ts` (`invoiceInboxProfileOf`), the `invoice_inbox` grant middleware in `routes/income-invoices.ts`, `INVOICE_INBOX_FOR_ALL` | The settings routes use the same gate and grant rule; the intake checks the same door for the address's owner. |
| Scan meter, cap and usage key | `incomeInvoices.complete` (SCAN/INVOICE under the plan's scan cap, keyed per item; ADR-448 decision 22) | Each emailed attachment is one scan, counted when it is filed, in the same way. |
| Malware scan sweep | `server/src/repositories/prisma-scans.ts` (kind `income_invoice`) | Emailed items start `scanStatus PENDING` like uploads and are scanned by the same sweep. |
| Invoice sweep | `invoice-read-sweep` (Cloud Scheduler, every 5 min, `income_invoices.tf`) | Gains the copies upkeep (release held mail, expire, retry stuck, drop old rows). No new scheduler job. |
| Portal | `src/hosted/pages/views/InvoicesPage.tsx` (its `top` slot is reserved for MUT-1297), `CopyField`, `RowGroup`/`RowSwitch` (`YouRows.tsx`), `Drawer` | The row and the drawer are built from these. |
| Phone | `lib/presentation/screens/invoices/invoices_screen.dart`, `ReceiptEmailCopyButton` (`receipts/email/receipt_email_strip.dart`), `copyReceiptEmailAddress` | The copy button is lifted to a shared widget (70% overlap rule) and used by both. |

## Decisions this plan makes (new ADR-45x, next free number at merge; extends ADR-390 and ADR-448)

1. **Own tables, not `inbound_emails`.** `inbound_emails` is keyed to a person and a verified sender (`userId` required, `senderId`, `mode`, `shop`, Gmail confirmations), and its maintenance, release and Recent-emails queries all assume receipts. Mixing invoice copies in would make every receipts query filter by channel and would put this ticket inside files MUT-1080 and MUT-1307 are editing now. Two additive tables, `invoice_copy_addresses` and `invoice_copy_emails`, plus three nullable columns on `income_invoices`.
2. **One shared intake door, routed by RCPT TO.** The Worker, the webhook, the quarantine and the Cloud Task stay single. The webhook knows a copies address by its pattern; the job sends receipts@ mail to `processInbound` (unchanged) and copies mail to the new `processInvoiceCopy`. Receipts mail is never parsed by the copies code and the reverse.
3. **Address format: `inv-<12 chars>@mtb3a.cloud`** (open question 3). The receipts domain, already on Cloudflare Email Routing with its own MX/SPF/DMARC (MUT-1257); the apex `mtb3a.com` stays Microsoft 365's and is never touched (the wireframe's `@in.mtb3a.com` can't be routed for the same reason). The local part is `inv-` plus 12 characters from `abcdefghjkmnpqrstuvwxyz23456789` (no 0/o/1/l/i, so it can be typed into a POS settings screen from the phone; ~59 bits, unguessable). The address is the credential: an invoicing system is not a person who can verify a sender address. A local part is never issued twice.
4. **Cloudflare routing: the catch-all goes to the Worker, which filters.** Email Routing rules are exact addresses (a per-profile rule would hit the zone's rule limit), so the catch-all becomes **Send to Worker** instead of Drop. The Worker forwards only `receipts@` and `^inv-[a-hj-km-np-z2-9]{12}@mtb3a\.cloud$`; anything else is refused at SMTP (`550 5.1.1`) without calling the API. Deploy order: new Worker first, then the catch-all change.
5. **"Refused" means an SMTP refusal, decided at the webhook** (open question 7). After the signature checks, a copies RCPT TO is looked up (one indexed read). Unknown, OFF or REPLACED answers **410 `ADDRESS_NOT_ACCEPTING`**, nothing is stored or queued, and the Worker turns 410 into `setReject('550 5.1.1 This address does not accept mail')`, so the sending system tells its user. Other 4xx keep today's meaning (accepted and dropped). The job checks the address again (it may be switched off between the two).
6. **A duplicate document number closes the later emailed copy** (open question 1). Three layers:
   - the same Message-ID to the same address (a provider retry): one row, no item;
   - the same bytes as a live item of the profile within 90 days (`contentSha256`): that attachment is not filed and costs no scan; if every attachment is known, the email's outcome is Duplicate;
   - the same number, known only after the read: when an `EMAIL` item's read ends, the job looks for another live item (To review or Approved) of the profile with the same document type and normalised number, or a live MUT-647 link with that number (`incomeInvoices.matchFacts().sameNumber`). If one exists and is older, this item is closed **Discarded with `discardReason DUPLICATE` and `duplicateOf`** (its file goes after 30 days, like any discard; the scan stays counted, ADR-448 decision 22). If the other is a newer `EMAIL` item still untouched by a person (version 1, no `edited`), that one is closed instead, so two reads that finish in either order keep the older. Uploads keep MUT-509's behaviour (flagged, left To review); a person's upload is never closed automatically. At approval `DOCUMENT_NUMBER_EXISTS` still guards everything (ADR-448 decision 23).
   - The number is matched through a new indexed column `income_invoices.readNumber` (the read's number, trimmed, upper-cased, inner spaces removed), written by `finishRead` and `finishAiRead` in both stores. A Duplicate in Recent emails links the item it duplicates.
7. **Sender check: authenticated mail, honouring the sender's own DMARC policy** (open question 2). Required: Cloudflare's first Authentication-Results (as ADR-390); a single From. Accepted when DMARC passes (ours and Cloudflare's), or when the From domain publishes no DMARC record and either Cloudflare's SPF or one DKIM signature passes. Refused as **Not accepted** when DMARC fails on a domain whose policy is `quarantine` or `reject`, or when nothing authenticates at all. A DMARC fail under `p=none` with SPF or a DKIM pass is accepted (common for POS systems that send "as" the shop through their own servers). No To/Cc rule: copies arrive by BCC. No allowed-senders list (AC6: nothing else in settings); Replace address is the answer to a leaked address.
8. **Spam handling.** Unparseable header blocks, mail without Cloudflare's verdict and mail to a closed door are counted in the log only, nothing stored (ADR-390's rule). A **Not accepted** email stores an outcome-only row with its time and no subject (attacker-controlled text is not kept), so a business can see why its POS copies don't arrive. Flood guard: at most **500 emails per address per rolling 24 hours** (a busy POS sends one per sale); past it, mail is counted and not stored. Malware: every item is scanned by the MUT-56 sweep before it can be opened or approved.
9. **The door at intake.** `INVOICE_COPIES` and `INVOICE_INBOX` on; the profile is still a Business profile that is not a Malafat firm; the address's `ownerUserId` (the person who created, last turned on or replaced it) still owns or co-owns the profile, else the profile's owner; and that person holds the `invoice_inbox` grant unless `INVOICE_INBOX_FOR_ALL`. Closed: counted (`inbox_closed`), nothing stored, no bounce (the address itself is still valid; the grant may come back). No new operator grant: the `invoice_inbox` grant covers copies (one switch per person, ADR-448 decision 29).
10. **Plan allowance: the scan cap, held when full** (open questions 5 and 6). An emailed attachment costs one scan, under the same cap and usage key as an upload (`SCAN`/`INVOICE`, `income-invoice:<id>`), so the person's month reads the same whether they dropped or emailed. Filing is all or nothing per email, in one transaction. At the cap the email is **held** (outcome OVER_CAP, its `.eml` kept up to 31 days under the profile's prefix) and files itself oldest first when room returns (the 1st, an upgrade, a gift taken), picked up by the 5-minute invoice sweep; past 31 days it expires and the `.eml` is deleted. One notice a month to the payer (`invoice-copies-held`, ar/en/he). The over-cap gift is never taken on the person's behalf.
11. **The email with no attachment** (open question 4). Its body (plain, else HTML as text) is rendered to one PDF (`renderBodyPdf`) and filed as a To-review item with its read **FAILED `no_attachment`**, never sent to OCR and **not metered** (nothing was read). MUT-509/510's "Couldn't read" state shows it; the person fills it in or discards it. Recent emails says "No attachment". This is the only case where body text is stored, because it is the document under review. An email whose attachments were all over 10 MB or not PDF/JPEG/PNG files nothing and shows "No attachment" too, with the count not added.
12. **What is kept.** The quarantine `.eml` is deleted when the task ends (as today). The kept original (`org/<profile>/invoice-copies/<id>.eml`) exists only while an email is RECEIVED (a task in flight) or OVER_CAP; it is deleted when the email is filed, a duplicate or expired. The subject (one line, ≤80 characters) is stored for Recent emails, never logged. No From address, no recipient list, no body (except decision 11). Rows are deleted after 30 days; items keep `copyEmailId` NULL after that.
13. **Who the items belong to.** `uploadedByUserId` = the address's `ownerUserId`, so ADR-448 decision 16 (the AI fallback runs for an uploader who opted in) applies unchanged. Usage is stamped for the payer as an upload's is (`usageStampFor`, principal job, actor = owner).
14. **Replace** issues a new local part, marks the old row REPLACED (kept, so mail to it is refused for good and the local part is never reused), and the new one is On. At most 5 replaces per profile a day (429).
15. **Lazy creation.** The first `GET /v1/invoice-copies` by a person who may write creates the profile's address, On (ADR-389 D1's "made on first read" pattern). Mail can only reach an address someone was shown.
16. **Switch, dark by default.** Env `INVOICE_COPIES` (needs `INVOICE_INBOX`; config refuses it otherwise), Terraform `invoice_copies` (default false; needs `invoice_inbox_enabled`). Off: the settings routes answer 404, `invoice_copies` is never in `/v1/me` features, the webhook answers 410 for every copies address (Worker: SMTP refusal), the job files nothing.
17. **Hosted only.** Mounted outside `PORTAL_ROUTES`, like the inbox (ADR-448 decision 3). Accountants are excluded (`ACCOUNTANT_EXCLUDED_ROUTES`).

## Component diagram

```
sending system (POS / ERP / invoicing SaaS, BCC)            receipts@ mail: unchanged path
        │ SMTP to inv-7k2m9q4xwd3p@mtb3a.cloud
        ▼
Cloudflare Email Routing (mtb3a.cloud)
  receipts@ rule ─────────────┐   catch-all ──► Worker mtb3a-inbound (inbound-mail.js)
                              ▼        │ not receipts@ and not ^inv-…$ → setReject 550 (no API call)
                        Worker ◄───────┘ >25 MiB → 552
        │ POST /v1/email/inbound  (HMAC envelope: ts, MAIL FROM, RCPT TO, size, Message-ID hash)
        ▼
API webhook (receipt-email-inbound.ts)
  signature / clock / size ─► RCPT TO is a copies address?
        ├─ yes: invoiceCopies.addressByLocalPart ─► not ON (or INVOICE_COPIES off) ─► 410 ADDRESS_NOT_ACCEPTING ─► Worker 550
        │                                        └► ON ─┐
        └─ no (receipts@): as today ────────────────────┤
                                                        ▼
                          quarantine .eml + envelope ─► dispatcher.enqueue(id) ─► 202
                                                        │ Cloud Task (READ_QUEUE, OIDC)
                                                        ▼
POST /jobs/v1/email/inbound  runStored: envelope.to ─► receipts@ → processInbound (unchanged)
                                                   └► inv-…    → processInvoiceCopy (email/inbound/invoice-copies.ts)
processInvoiceCopy
  header caps ─► Cloudflare verdict ─► address ON ─► door (decision 9) ─► flood guard
  ─► sender check (copies-sender.ts) ── fail ─► row NOT_ACCEPTED
  ─► Message-ID seen for this address ─► row DUPLICATE
  ─► parseMime ─► splitReceipts ─► none ─► body PDF ─► item (read FAILED no_attachment, unmetered) ─► row NO_ATTACHMENT
  ─► drop bytes the profile holds (90 d) ─► all known ─► row DUPLICATE
  ─► row RECEIVED + kept original ─► intake (income-invoices/email-intake.ts):
         write each file to storageKey(org, attachmentId), head → generation
         invoiceCopies.file(): ONE transaction: insert TO_REVIEW items (source EMAIL, read PENDING, copyEmailId)
                               + SCAN/INVOICE usage per item under the scan cap + row RECEIVED → FILED
         ├─ cap ─► files removed, row OVER_CAP (held 31 d), one notice a month
         └─ filed ─► audit income_invoice.emailed (SYSTEM) per item ─► reader.requested(item) ─► kept original deleted
                                                        │
                                                        ▼
existing invoice read job (income-invoices/reading/job.ts): OCR ─► readIssuedInvoice (seller check: billToYou)
  ─► finishRead (+ readNumber) ─► NEW: duplicate-number step for EMAIL items (decision 6) ─► suggestion (match.ts)
  ─► AI fallback (ADR-371) as today
                                                        │
                                                        ▼
To review in Income › Invoices / phone Invoices: approve as Owed / Received, attach, settle, daily total,
billToYou → Move to Receipts (existing)

invoice-read-sweep (every 5 min) ─► + invoiceCopiesUpkeep: release held (room back), expire held > 31 d,
                                    refile RECEIVED stuck > 15 min, delete rows > 30 d
```

## Data model (migration `<ts>_mut1297_invoice_copies`, additive)

`server/prisma/schema.prisma`, `server/prisma/migrations/<ts>_mut1297_invoice_copies/migration.sql`. Timestamp after MUT-1296's migration if it lands first.

```prisma
/// MUT-1297 (ADR-45x): a Business profile's address for invoice copies. One live (ON or OFF) per profile; REPLACED rows
/// stay so their local part is refused for good and never issued again.
model InvoiceCopyAddress {
  id             String       @id @db.Uuid
  organizationId String       @db.Uuid
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  /// `inv-` + 12 of [a-hj-km-np-z2-9]; the address is `<localPart>@<receipts domain>`.
  localPart      String       @unique @db.VarChar(32)
  /// ON | OFF | REPLACED (closed in code).
  status         String       @db.VarChar(8)
  /// Who created, last turned on or replaced it: whose grant opens the door, and the items' uploader. SET NULL on purge.
  ownerUserId    String?      @db.Uuid
  owner          User?        @relation("InvoiceCopyAddressOwner", fields: [ownerUserId], references: [id], onDelete: SetNull)
  replacedAt     DateTime?
  createdAt      DateTime
  updatedAt      DateTime
  emails         InvoiceCopyEmail[]

  @@index([organizationId])
  @@map("invoice_copy_addresses")
}

/// MUT-1297: one row per email to a copies address that got past the door (Recent emails, holds, dedupe).
model InvoiceCopyEmail {
  /// The quarantine id the webhook gave the mail.
  id             String             @id @db.Uuid
  organizationId String             @db.Uuid
  organization   Organization       @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  addressId      String             @db.Uuid
  address        InvoiceCopyAddress @relation(fields: [addressId], references: [id], onDelete: Cascade)
  /// SHA-256 of the Message-ID (the Worker's signed `x-mtb3a-mid`); never the Message-ID itself.
  messageIdHash  String             @db.Char(64)
  /// = messageIdHash, NULL on DUPLICATE and NOT_ACCEPTED rows (the unique index skips NULLs).
  dedupeKey      String?            @db.Char(64)
  /// The payer's usage subject when it arrived: what a release scopes by.
  subjectKey     String             @db.VarChar(80)
  /// RECEIVED | FILED | DUPLICATE | NO_ATTACHMENT | OVER_CAP | EXPIRED | NOT_ACCEPTED (closed in code).
  outcome        String             @db.VarChar(16)
  /// One line, ≤80 characters; NULL for NOT_ACCEPTED. Never logged.
  subject        String?            @db.VarChar(80)
  itemCount      Int                @default(0)
  /// Attachments not filed: not PDF/JPEG/PNG, logos, over 10 MB or past 10 per email.
  ignoredCount   Int                @default(0)
  /// `org/<profile>/invoice-copies/<id>.eml` while RECEIVED or OVER_CAP; NULL otherwise.
  rawStorageKey  String?
  heldUntil      DateTime?
  receivedAt     DateTime
  createdAt      DateTime
  updatedAt      DateTime
  items          IncomeInvoice[]

  @@unique([addressId, dedupeKey], map: "invoice_copy_emails_one_message_per_address")
  @@index([organizationId, receivedAt(sort: Desc)])
  @@index([addressId, receivedAt])
  @@index([outcome, heldUntil])
  @@index([subjectKey, outcome])
  @@map("invoice_copy_emails")
}
```

On `IncomeInvoice` (all nullable, no backfill):
- `copyEmailId String? @db.Uuid` + relation to `InvoiceCopyEmail` with `onDelete: SetNull`, `@@index([copyEmailId])`.
- `readNumber String? @db.VarChar(64)`: the read's document number, normalised; `@@index([organizationId, readNumber])`.
- `discardReason String? @db.VarChar(16)`: `DUPLICATE` when the job closed it (decision 6); NULL for a person's discard.

Raw SQL in the migration: `CREATE UNIQUE INDEX invoice_copy_addresses_one_live ON invoice_copy_addresses ("organizationId") WHERE status <> 'REPLACED';` (Prisma can't express a partial index; same pattern as `external_invoices`' one-live index). The `IncomeInvoice.source` column's comment changes to "UPLOAD | EMAIL".

Purge and export: `server/src/repositories/prisma-purge-tables.ts` lists both tables and `invoice_copy_addresses.ownerUserId: 'anonymize'` (the catalog test fails otherwise); the kept originals live under `org/<profile>/` so the storage purge takes them. `prisma-records-export-columns.test.ts` gets the new columns classified (not exported: operational).

## Store (ports, memory, Prisma)

`server/src/repositories/ports.ts`: `InvoiceCopyRepository` on `LedgerStore.invoiceCopies`; `server/src/repositories/memory-invoice-copies.ts` and `prisma-invoice-copies.ts` (new); wired in `memory.ts`, `prisma.ts`; guarded in `server/src/auth/store-guard.ts` (session routes see only the profile-scoped reads and writes).

| Method | Contract |
|---|---|
| `liveAddress(organizationId)` | The ON or OFF row, or null. |
| `ensureAddress(organizationId, ownerUserId, localPart, at)` | Inserts ON if no live row exists; returns the live row either way (two tabs: one row, the partial unique index decides). |
| `setEnabled(organizationId, enabled, actorUserId, at)` | ON ↔ OFF; turning on sets `ownerUserId` to the actor. Returns `{ row, changed }`. |
| `replace(organizationId, newLocalPart, actorUserId, at)` | One transaction: live → REPLACED (`replacedAt`), new row ON. `not_found` without a live row. |
| `addressByLocalPart(localPart)` | Any status (the webhook and the job). |
| `startEmail(input, at)` | Inserts a row; on the (addressId, dedupeKey) conflict answers `{ kind: 'exists', email }`. |
| `file(input, at)` | ONE transaction: inserts the TO_REVIEW items (`source EMAIL`, `readStatus PENDING`, `readRequestedAt`, `copyEmailId`, scan PENDING with the given generation), records SCAN/INVOICE usage per item under the scan cap (same rule and keys as `incomeInvoices.complete`), and moves the row from one of `from` to FILED with `itemCount`. At the cap nothing is written: `{ kind: 'plan_limit', used, cap }`. A row no longer in `from`: `{ kind: 'not_open', email }`. |
| `fileUnread(input, at)` | The no-attachment item: inserts one TO_REVIEW item with `readStatus FAILED`, `readFailReason 'no_attachment'`, no usage, and the row → NO_ATTACHMENT. |
| `settle(id, { outcome, from, rawStorageKey?, heldUntil? }, at)` | Conditional outcome move; false if not in `from`. |
| `recent(organizationId, since, limit)` | Newest first, with each row's items (`id, status, readNumber, billed-to name, discardReason, duplicateOf`). |
| `countSince(addressId, since)` | The flood guard. |
| `listHeld(scope, now, limit)` / `listHeldExpired(now, limit)` / `listStuck(before, limit)` / `deleteRowsBefore(before)` | The upkeep, as `inboundEmails`' equivalents. |
| `incomeInvoices.existingContentHashes(organizationId, hashes, since)` | New on the income-invoice repo: live (TO_REVIEW, APPROVED, MOVED) items' hashes. |
| `incomeInvoices.sameNumber(organizationId, { docType, readNumber, excludeId })` | Live items with that type and number, oldest first (indexed). |
| `incomeInvoices.closeAsDuplicate(id, duplicateOf, at, purgeAfter)` | Only while TO_REVIEW, `source EMAIL`, version 1 and `edited` null: → DISCARDED, `discardReason DUPLICATE`, `duplicateOf`. False otherwise. |
| `finishRead` / `finishAiRead` (changed) | Also write `readNumber` from the read's `number.value` (normalised). |

## API contract

New module `server/src/routes/invoice-copies.ts`, mounted in `server/src/app.ts` inside the `if (deps.invoiceInbox && …)` block, behind `INVOICE_COPIES`. Tag `Invoice copies`. Security `PERSON`. Profile from the session's selected profile; the gate is `invoiceInboxProfileOf(c, write)`; the per-person grant middleware is lifted out of `routes/income-invoices.ts` into an exported `invoiceInboxGrant(store, forAll)` so both modules share one rule. A separate prefix (not `/v1/income-invoices/copies`) so it can never collide with `/v1/income-invoices/{invoiceId}`.

| Route | Scope | Request | 200 | Errors |
|---|---|---|---|---|
| `GET /v1/invoice-copies` | `payments:read` | — | `InvoiceCopies { address: string \| null, enabled: boolean, lastReceivedAt: string \| null }`. Creates the address on first read by a writer (decision 15); a reader who can't write sees `address: null` until one exists. | 404 (off, no grant), 403 `PROFILE_KIND_NOT_ALLOWED`, 403 `READ_ONLY_PROFILE` (only for the creating write; the GET itself never 403s a co-owner who can read) |
| `PUT /v1/invoice-copies/enabled` | `payments:write` | `{ enabled: boolean }` | `InvoiceCopies`. Idempotent; audits only a change. | 404, 403, 409 `NO_ADDRESS` (nothing to switch), 422 |
| `POST /v1/invoice-copies/replace` | `payments:write`, `Idempotency-Key` | — | `InvoiceCopies` with the new address, `enabled: true` | 404, 403, 409 `NO_ADDRESS`, 429 `RATE_LIMITED` (5 a day per profile; `Retry-After`) |
| `GET /v1/invoice-copies/emails` | `payments:read` | — | `{ emails: InvoiceCopyEmail[] }`: at most 20, last 30 days. Each: `id, receivedAt, subject \| null, outcome ('reading' \| 'to_review' \| 'duplicate' \| 'no_attachment' \| 'held' \| 'not_added' \| 'not_accepted'), items: [{ id, status, number \| null, client \| null, duplicateOf \| null }], notAdded: number, heldUntil \| null` | 404, 403 |

- `outcome` is worked out on read: RECEIVED → `reading`; FILED → `to_review`, or `duplicate` once every item of it was closed as a duplicate; DUPLICATE → `duplicate`; NO_ATTACHMENT → `no_attachment`; OVER_CAP → `held`; EXPIRED → `not_added`; NOT_ACCEPTED → `not_accepted`. "Filed" is never shown (it means approved in the app, MUT-1073 amendment).
- `GET /v1/income-invoices` and `/{id}` already serialise `source: 'email'`; `readFailReason: 'no_attachment'` is a new value of an existing string field. No other change to MUT-507's contract.
- **Webhook `POST /v1/email/inbound`:** new response **410 `ADDRESS_NOT_ACCEPTING`** (a copies RCPT TO that is unknown, OFF, REPLACED, or `INVOICE_COPIES` off). Nothing stored, no rate-limit budget spent (the signature already passed). Description updated; additive.
- **Job `POST /jobs/v1/email/inbound`:** `outcome` gains the copies codes (lower-case strings; the schema is already `z.string()`).
- **`POST /admin/v1/dev-inbound`** (non-production, not in OpenAPI): gains `?to=` (default `receipts@`). A copies `to` runs the same address check first and answers 410 like the webhook, then the copies job with `trustFrom` (skips Cloudflare's verdict and the sender check, never the address, door, flood guard or cap).
- **`/v1/me`:** `invoice_copies` in `features` exactly when `invoice_inbox` is and `INVOICE_COPIES` is on (`server/src/routes/me.ts`, beside decision 28's rule). Clients show the row only then.
- **Errors registry** (`server/src/errors.ts`): `ADDRESS_NOT_ACCEPTING` (410), `NO_ADDRESS` (409).
- **OpenAPI:** `server/openapi/openapi.yaml` regenerated (`npm --prefix server run openapi:generate`; `openapi:check` in CI); schemas in `server/src/schemas.ts` (`InvoiceCopiesSchema`, `SetInvoiceCopiesEnabledRequestSchema`, `InvoiceCopyEmailsSchema`); `src/hosted/api/schema.d.ts` regenerated (`npm run hosted:types`). `API_VERSION` in `server/src/app.ts` → `1.317.0-mut1297`, with every test that pins the version (`grep -rl` the current version in `server/src`, the list MUT-1296's brief names).

**Audit** (`server/src/income-invoices/audit.ts`; ids only, never an address, subject or anything a document says):
- `invoice_copies.created`, `invoice_copies.turned_on`, `invoice_copies.turned_off`, `invoice_copies.replaced` (`{ fromId, toId }`), entity `invoice_copy_address`, actor USER.
- `income_invoice.emailed` per filed item (`{ copyEmailId, sizeBytes }`), and `income_invoice.closed_duplicate` (`{ duplicateOf }`), actor SYSTEM. Both join `INCOME_INVOICE_ACTIONS`, so `routes/audit.ts` keeps them session-only; `invoice_copy_address` joins `SESSION_ONLY_ENTITY_TYPES`.

**Logs** (`invoice_copy_received {outcome, attachments, items, reason?}`): codes and counts only, own event name so MUT-1080's `receipt_email_received` metric and dashboard stay receipts-only. Errors go through `reportError` (Sentry via `telemetry-gate.ts`: release-only, ADR-236). No server-side PostHog event.

## Error states, end to end

| Situation | What happens | What the person sees |
|---|---|---|
| Address off, replaced, unknown, or `INVOICE_COPIES` off | Webhook 410 → Worker SMTP 550 | Their invoicing system reports the copy undelivered |
| Not a Cloudflare delivery, header block past the caps | Counted, nothing stored | Nothing |
| Door closed (grant revoked, profile no longer Business, owner gone) | Counted `inbox_closed`, nothing stored | Nothing (they can't open Invoices either) |
| Sender fails the check | Row NOT_ACCEPTED (time only) | Recent emails: «لم تُقبل» |
| Over 500 a day on one address | Counted `flood`, nothing stored | Nothing; Replace address if it was leaked |
| Same Message-ID again | Row DUPLICATE | «مكرّرة» |
| Every attachment's bytes already on the profile | Row DUPLICATE, no scan | «مكرّرة» |
| Same number after the read | The later copy Discarded (DUPLICATE), scan counted | Recent emails: «مكرّرة», linking the earlier item |
| No attachment | Body as PDF, To review, unreadable, unmetered | «بلا مرفق»; the item shows "Couldn't read" |
| A bill to the business | Item To review, `billToYou`, suggestion `move_to_receipts` | The existing "A bill to you" row with Move to Receipts |
| Scan cap reached | Row OVER_CAP, held 31 days, one notice a month | «تنتظر حتى {date}»; mail once a month |
| Held past 31 days | EXPIRED, `.eml` deleted | «لم تُضف» |
| Storage or database failure in the task | 503, Cloud Tasks retries; RECEIVED rows stuck 15 min are refiled by the sweep | «تُقرأ…» until it lands |

## Portal (`src/hosted/**`)

Drawer-first; DESIGN.md roles; minimal copy.
- `src/hosted/data/invoiceCopiesQueries.ts` (new): `useInvoiceCopies(profileId)`, `useInvoiceCopyEmails(profileId, open)`, `useSetInvoiceCopiesEnabled`, `useReplaceInvoiceCopiesAddress`; off = `/v1/me` has no `invoice_copies` (no request made).
- `src/hosted/components/invoices/InvoiceCopiesRow.tsx` (new): the one row at the top of Income › Invoices: «عنوان النسخ» + the address (LTR, `dir="ltr"`) + Copy (`CopyField`'s copy behaviour, polite status). The label and address are one button that opens the drawer. Off: «عنوان النسخ · متوقف» and no Copy. Rendered through `InvoicesPage`'s existing `top` prop, passed in `src/hosted/router.tsx` (`invoicesRoute`, path `/owed/invoices`).
- `src/hosted/components/invoices/InvoiceCopiesDrawer.tsx` (new): `CopyField` (address, Copy), `RowGroup` › `RowSwitch` «مفعَّل», a `RowButton` «استبدال العنوان» (rose ink) with a confirm («يتوقف العنوان الحالي عن استقبال الرسائل.» · استبدال / إلغاء), then «آخر الرسائل»: one row per email, title from its first item ("Invoice 3383 · Nujoum Trading") else the subject else the time, the time under it, a status chip (`to_review` mint, `duplicate`/`not_accepted` rose, `held` butter, others neutral), "+N" when several items. A row with items opens the first in `InvoiceReviewDrawer` (`?invoice=`). Read-only: switch and Replace inert.
- `src/hosted/data/filters.ts`: `parseInvoicesPage` gains `copies?: true` (the drawer's open state in the URL, as `invoice` is).
- `src/hosted/pages/invoicing/IssuesElsewhereSection.tsx` (MUT-1296's new section in `InvoicingSetupPage.tsx`, which leaves a slot for this row): a `RowNavLink` «عنوان النسخ» to `/p/$profileId/owed/invoices?copies=1` under MUT-1296's switch, shown only while that switch is on and `invoice_copies` is in features. **Depends on MUT-1296** (where the switch lives on a profile without MTB3A invoicing); if MUT-1296 is not merged first, this row lands with whichever ticket merges second.
- `src/hosted/components/invoices/InvoiceReviewDrawer.tsx`: the "Couldn't read" line reads «لا مرفق في الرسالة» for `readFailReason: 'no_attachment'`.
- `src/hosted/i18n/{ar,en,he}.json`: `hosted.invoiceCopies.*` (copy deck below).
- `src/hosted/api/client.ts`: export the new types.
- Analytics (`docs/analytics/events.json`, contract minor bump; `src/hosted/analytics/portalAnalytics.ts`): `invoice_copies_address_copied {surface: 'row' | 'drawer'}` and `invoice_copies_switched {on}`. Release-only through the existing gate.

## Phone (`mutaba3a-flutter/mutaba3a`)

- `lib/domain/models/invoice_copies.dart` (new): `InvoiceCopies`, `InvoiceCopyEmail`, `InvoiceCopyOutcome`.
- `lib/data/repositories/invoice_copies_repository.dart` (new): the four routes, `Result<T, ApiError>` like `income_invoices_repository.dart`.
- `lib/presentation/providers/invoice_copies_providers.dart` (new): `invoiceCopiesProvider(profileId)`, `invoiceCopyEmailsProvider(profileId)`, a controller for enable/replace; served only when `me.features` has `invoice_copies`.
- `lib/presentation/widgets/address_copy_button.dart` (new): the copy button lifted out of `ReceiptEmailCopyButton` (haptic, «تم النسخ» for 2 s) with an `onCopied` callback; `receipt_email_strip.dart` keeps `ReceiptEmailCopyButton` as a thin wrapper that sends its own event, so receipts behaviour and keys don't change.
- `lib/presentation/screens/invoices/invoice_copies_row.dart` (new): the row above the segments in `invoices_screen.dart` `_body` (address, Copy; tap opens the screen; off reads «عنوان النسخ · متوقف»).
- `lib/presentation/screens/invoices/invoice_copies_screen.dart` (new): title «عنوان النسخ», back to Invoices; the address box with Copy, «مفعَّل» switch, «استبدال العنوان» with a confirm dialog, «آخر الرسائل» rows with chips; a row with items opens the item in `invoice_review_sheet.dart`. iPad: same screen, width-capped (as the receipts sheet).
- `lib/presentation/routes/app_router.dart`: `AppRoutes.invoiceCopiesSegment = 'copies'` under the invoices route, `AppRoutes.invoiceCopies(profileId)`.
- `lib/presentation/screens/settings/invoicing/issues_elsewhere_section.dart` (MUT-1296's new section in `invoicing_setup_screen.dart`, "the MUT-1297 row goes under it later"): a «عنوان النسخ» row under the switch, pushing `AppRoutes.invoiceCopies` (same dependency note as the portal).
- `lib/presentation/screens/invoices/invoice_labels.dart`: the `no_attachment` read-fail label.
- `lib/presentation/l10n/app_{ar,en,he}.arb` (+ regenerated `app_localizations*.dart`).
- `lib/domain/services/analytics/analytics_contract.dart`: the two events (contract bump in step with the portal).

## i18n / copy deck (minimal: only what a person needs to act)

| Key | ar | en | he |
|---|---|---|---|
| title / row label | عنوان النسخ | Copies address | כתובת להעתקים |
| copy / copied | نسخ / تم النسخ | Copy / Copied | העתקה / הועתק |
| off (row) | عنوان النسخ · متوقف | Copies address · Off | כתובת להעתקים · כבויה |
| switch | مفعَّل | On | פעילה |
| replace | استبدال العنوان | Replace address | החלפת כתובת |
| replace confirm | يتوقف العنوان الحالي عن استقبال الرسائل. | The current address stops accepting mail. | הכתובת הנוכחית תפסיק לקבל דואר. |
| replace / cancel | استبدال / إلغاء | Replace / Cancel | החלפה / ביטול |
| recent | آخر الرسائل | Recent emails | הודעות אחרונות |
| empty | لا رسائل بعد | No emails yet | אין הודעות עדיין |
| reading | تُقرأ… | Reading… | בקריאה… |
| to review | للمراجعة | To review | לבדיקה |
| duplicate | مكرّرة | Duplicate | כפולה |
| no attachment | بلا مرفق | No attachment | ללא קובץ מצורף |
| held | تنتظر حتى {date} | Waiting until {date} | ממתינה עד {date} |
| not added | لم تُضف | Not added | לא נוספה |
| not accepted | لم تُقبل | Not accepted | לא התקבלה |
| N not added (suffix) | {n} لم تُضف | {n} not added | {n} לא נוספו |
| read-fail reason | لا مرفق في الرسالة | The email had no attachment | בהודעה לא היה קובץ מצורף |
| mail `invoice-copies-held` | subject «نسخ فواتير تنتظر» · body «{n} بانتظار {date}» · button «الخطط» | Invoice copies waiting · {n} until {date} · Plans | העתקי חשבוניות ממתינים · {n} עד {date} · תוכניות |

Dates through `formatDay` / `formatPlanDay` (Levantine month names). The address is always LTR inside RTL text (`dir="ltr"` / `TextDirection.ltr`). Hebrew reviewed with the MUT-686 glossary. The mail goes in `server/src/email/templates/copy.ts` + `look.ts` (the receipts cap notice's look).

## Server files to add or touch

- Add: `server/src/email/inbound/invoice-copies.ts` (`processInvoiceCopy`, `invoiceCopiesUpkeep`), `server/src/email/inbound/copies-sender.ts` (decision 7, pure over `auth.ts`), `server/src/income-invoices/copies-address.ts` (local part generator and pattern, `isCopiesAddress`, `copiesAddressOf(localPart)` from `RECEIPTS_ADDRESS`'s domain), `server/src/income-invoices/email-intake.ts` (write files, `invoiceCopies.file`, audit, read ask), `server/src/routes/invoice-copies.ts`, `server/src/repositories/memory-invoice-copies.ts`, `server/src/repositories/prisma-invoice-copies.ts`, the migration.
- Touch: `server/src/routes/receipt-email-inbound.ts` (webhook address check and 410, `runStored` branch, dev-inbound `?to=`, `InboundRouteOptions.copies`), `server/src/routes/income-invoices.ts` (export the grant middleware; the sweep branch also runs `invoiceCopiesUpkeep`), `server/src/income-invoices/reading/job.ts` (duplicate-number step for EMAIL items), `server/src/income-invoices/audit.ts`, `server/src/routes/audit.ts`, `server/src/routes/me.ts`, `server/src/auth/writability.ts` (accountant exclusion), `server/src/auth/store-guard.ts`, `server/src/repositories/{ports,memory,prisma,memory-income-invoices,prisma-income-invoices,prisma-purge-tables}.ts`, `server/src/schemas.ts`, `server/src/errors.ts`, `server/src/config.ts` (`INVOICE_COPIES`, refused without `INVOICE_INBOX`), `server/src/index.ts`, `server/src/app.ts` (wiring, dark-launch table: `INBOUND_ENDPOINTS` on when `EMAIL_RECEIPTS || INVOICE_COPIES`; receipts mail still files only under `EMAIL_RECEIPTS`, which `processInbound`'s door already checks; `API_VERSION`), `server/src/email/templates/{copy,look}.ts`, `server/prisma/schema.prisma`, `server/openapi/openapi.yaml`, `server/.env.example`.

## Terraform, env, Cloudflare

- `server/infrastructure/terraform/variables.tf`: `invoice_copies` (bool, default false): "sets INVOICE_COPIES=true; needs invoice_inbox_enabled; turn on only after the Worker and the catch-all change (before-release MUT-1297)".
- `server/infrastructure/terraform/income_invoices.tf`: `INVOICE_COPIES = "true"` merged into `local.invoice_inbox_api_env` when both are on.
- `server/infrastructure/terraform/main.tf`: the `INBOUND_HMAC_SECRET` mount condition becomes `local.email_receipts_on || local.invoice_copies_on`; a precondition `!var.invoice_copies || var.invoice_inbox_enabled`. The secret resource itself is unchanged (`email_receipts.tf`, `prevent_destroy`).
- `server/infrastructure/terraform/tests/invoice_copies.tftest.hcl` (new): off by default adds nothing; on sets the env and mounts the secret; on without the inbox fails the precondition.
- `server/infrastructure/frontdoor/worker/inbound-mail.js` + `inbound-mail.test.mjs`: the address filter (decision 4) and `410 → setReject(550)` (decision 5).
- `docs/operations/before-release.md`, new section "MUT-1297: invoice copies": (1) release with the migration; (2) redeploy `mtb3a-inbound` (same `wrangler deploy` command as MUT-1080 step 2); (3) Email Routing › Catch-all: **Send to a Worker** › `mtb3a-inbound` (replaces MUT-1080 step 5's Drop; the `receipts@` rule stays); (4) check: a mail to `nobody@mtb3a.cloud` bounces 550, `receipts@` still files, `info@mtb3a.com` still reaches Microsoft 365; (5) `invoice_copies = true`, apply (plan: only `google_cloud_run_v2_service.api` env, plus the secret mount if `email_receipts` is still off). Never touches the `mtb3a.com` zone.
- Local/QA: mini-crm `.env.example` and the Flutter repo's `qa/scripts/local-api.sh` add `INVOICE_COPIES=true` next to `INVOICE_INBOX=true` (that script's health line too).

## Reuse analysis (COMPONENT_REGISTRY, PATTERNS)

Reused unchanged: Worker transport and signature, envelope, MIME parse and caps, `splitReceipts`, `authenticateMessage`/`dmarc`/`cloudflareVerdict`, `renderBodyPdf`, quarantine keys and dispatcher, the invoice store's item shape, the read job, matcher, seller check, AI fallback, scan sweep, the inbox gate and grant, the scan meter, `CopyField`, `RowGroup`/`RowSwitch`/`RowButton`, `Drawer`, `InvoiceReviewDrawer`, `invoice_review_sheet.dart`. Lifted for sharing: the inbox grant middleware (server) and the copy button (phone). New, because nothing fits by 70%: the address table and its routes (receipts has one global address and per-person senders), the copies sender rule (no person to verify), the email-row table (decision 1), the drawer and screen (the receipts drawer manages senders and Gmail confirmations; none of that applies). New patterns for PATTERNS.md: "a secret per-profile inbound address, refused at SMTP when off" and "a read-time duplicate closes the later automatic copy, never a person's".

## Impact

- Receipts by email: same Worker and webhook. Risks: the Worker filter refusing receipts@ (a test pins it), the dark-launch change mounting the webhook while `EMAIL_RECEIPTS` is off (receipts mail still meets `processInbound`'s closed door: a test pins it).
- Invoice inbox: new rows appear `source: 'email'`; MUT-509/510 already handle `source`, reading failed and billToYou. The `readNumber` write is additive. Duplicate closing touches only EMAIL items.
- Account purge, records export: covered above.
- Signed-out local mode: unaffected (hosted only).
- No change to `mtb3a.com` DNS.

## Cost

- Cloudflare Email Routing and Workers: free tier (100k Worker requests a day); the catch-all adds Worker invocations for spam to random addresses, refused without an API call.
- API: one indexed read per copies email at the webhook; the task as for receipts (memory budget already sized by MUT-1148).
- OCR: one read per filed attachment, already priced as a scan and capped by the plan; no-attachment items cost no read. AI reads only for opted-in uploaders under `AI_READS` (unchanged).
- Storage: the same as uploading the same files; originals kept only while held (≤31 days).
- No new scheduler job, no new secret, no new service.

## QA scenarios (release-QA)

How inbound mail is simulated (as receipts by email does, `integration_test/qa/receipts_email_in_support.dart`): the local API's `POST /admin/v1/dev-inbound?to=<copies address>&from=<sender>` with an `.eml` body and `X-Admin-Token` (never mounted in production). It runs the webhook's address check and the copies job in-process with `trustFrom` (no DNS). The real Cloudflare path is checked once by hand in before-release step (4).

| # | Ticket scenario | Steps as the person says them | Promised outcome |
|---|---|---|---|
| 1 | Email a tax invoice PDF | Email a tax invoice to the profile's copies address; open Invoices | It is in To review, read, Owed selected; Recent emails shows it "To review" |
| 2 | Two invoices in one message | Email one message with two invoice PDFs | Two To-review items; Recent emails shows one email "To review · +1" |
| 3 | A supplier's bill | Email a Bezeq bill addressed to the business | To review as "A bill to you" with Move to Receipts; not suggested as income |
| 4 | Address off | Turn the switch off; email an invoice to the address | The send is refused (410 / SMTP 550); nothing new in To review or Recent emails |
| 5 | Copy on the phone | Open Invoices on the phone, tap Copy on the address row | The clipboard holds the address; "Copied" shows |
| 6 | Same number twice (AC4) | Email the same invoice number twice (different files) | One item stays To review; the second email reads "Duplicate" |
| 7 | No attachment (AC2) | Email a message with no attachment | One "Couldn't read" item; Recent emails "No attachment" |
| 8 | Replace (comment) | Replace the address; email the old one | A new address shows; the old one is refused |

Catalog mapping:
- **Portal** (`qa/features/portal/invoices.yaml`, spec `qa/specs/portal/invoices.spec.ts`, in-memory API `qa/support/incomeInvoicesApi.ts` gains the copies routes and an `emailCopy()` seed that adds items with `source: 'email'` and their Recent-emails row): new features `copies-row` (row shows address, Copy puts it on the clipboard; off reads "Off"), `copies-drawer` (switch off/on, Replace with confirm, Recent emails chips; scenarios 4 and 8 on the UI side), `copies-arrive` (scenarios 1, 2, 3, 6, 7 as seeded emails reviewed in the sheet), tag `@portal.invoices.<id>`, `tier: secondary`, `paths` covering the new portal files. The server's own refusal (410) is a route test, not a portal flow.
- **iOS** (per screen, `qa/features/MERGE-MAP.md` rules): add the scenarios to the existing `ios.invoice-inbox.inbox` feature (`qa/features/ios/invoice-inbox.yaml`, ticket `MUT-1297`, `paths` + the new phone files): `integration_test/qa/invoice_inbox_copies_scenario.dart` (scenarios 1, 2, 3, 5 through dev-inbound against the local API) and `invoice_inbox_copies_off_scenario.dart` (4 and 8), both added to `invoice_inbox_inbox_test.dart`'s `qaFlow([...])`. Shared helper `seedInvoiceCopy({to, from, attachments})` in `integration_test/qa/invoice_inbox_support.dart` (the receipts `seedInboundEmail` shape, multipart with PDFs from `integration_test/qa/fixtures/invoice_fixtures.dart`). Runs on "QA iPhone" via `release-qa release --only ios.invoice-inbox.inbox`; the settings-row path is added to MUT-1296's `ios.profiles.invoicing-setup` feature (`qa/features/ios/profiles.yaml`) as one more scenario, `integration_test/qa/profiles_invoice_copies_row_scenario.dart` (open Profile › Invoicing with the switch on, tap «عنوان النسخ», tap Copy), once MUT-1296 is merged.
- `release-qa lint` clean in both repos, no new unmapped files.

## Build order (slices, checkpoint commits, TDD in each)

1. **Store.** Migration, `ports.ts`, memory and Prisma repos, `readNumber`/`discardReason`/`copyEmailId`, purge catalog; contract tests red → green on both stores.
2. **Settings API.** `INVOICE_COPIES` config, `routes/invoice-copies.ts`, grant middleware lifted, `/v1/me` feature, audit, errors, OpenAPI, accountant exclusion, `API_VERSION`.
3. **Intake.** Webhook address check and 410, job branch, `copies-sender.ts`, `invoice-copies.ts`, `email-intake.ts`, dev-inbound `?to=`, holds and notice mail, upkeep in the sweep.
4. **Duplicate number.** `sameNumber`, `closeAsDuplicate`, the job step.
5. **Edge.** Worker filter and 410 mapping with its node tests; Terraform var, env, mount, precondition, tftest; before-release entry. (No apply, no deploy: Basel's.)
6. **Portal.** Queries, row, drawer, setup row, read-fail label, i18n ×3, analytics, component tests, QA features and spec passing (`release-qa run --attach --only …`).
7. **Phone.** Model, repo, providers, shared copy button, row, screen, route, settings row, l10n ×3, widget tests, QA scenarios passing on the simulator.
8. **Knowledge.** ADR-45x in DECISIONS.md, CHANGELOG, SYSTEM_OVERVIEW (intake section), COMPONENT_REGISTRY (row, drawer, screen, copy button), PATTERNS (the two patterns), TEST_PLAN; Flutter CHANGELOG/DESIGN as MUT-510 did. Debt found goes to Jira (epic MUT-804).

Checks per slice through the heavy queue (light lane, `--maxWorkers=3`, Node 22); the full suites once at the end (root `test:run`, `lint`, `typecheck`, `build`; server `typecheck`, `lint`, `openapi:check`, `test`; Flutter `flutter analyze`, `flutter test --concurrency=2`).

## Overlap with work in flight

- **MUT-1080 (receipts-by-email launch, `feature/mut-1080-launch`):** edits `email_receipts.tf` (log metric and dashboard on `receipt_email_received`), `docs/operations/before-release.md`, `docs/analytics/events.json`, portal receipts files. MUT-1297 touches the same before-release Cloudflare steps (its step 5 Drop becomes Send to Worker after MUT-1297's Worker), the same Worker file (MUT-1080 deploys it; MUT-1297 changes it), the `INBOUND_HMAC_SECRET` mount in `main.tf`, and `events.json` (contract bump order). MUT-1297 logs under its own event name so MUT-1080's metric is untouched. MUT-1080 should merge first; MUT-1297's before-release entry is written as a follow-on step.
- **MUT-1307 (more shop parsers, `feature/mut-1307-shop-order-emails`):** edits `email/inbound/classify.ts` and `receipts/extract/shops/index.ts`. MUT-1297 doesn't touch either, nor `pipeline.ts`; it only imports `split.ts`, `mime.ts`, `auth.ts`, `body-pdf.ts`, `envelope.ts`, `outcomes.ts` unchanged. No textual overlap expected; `receipt-email-inbound.ts` is the one shared intake file MUT-1297 edits.
- **MUT-1296 (the "issue elsewhere" switch, brief `mut-1296-issue-elsewhere-switch.md` in this folder):** it reserves a slot for this row in its new `IssuesElsewhereSection.tsx` and `issues_elsewhere_section.dart`; API 1.316.0 before 1.317.0; its migration (a column on the profile) before this one. Without MTB3A invoicing, its setup screen shows only that section, which is what makes the settings row reachable for an inbox-only business.

## Open questions for Basel

1. **Same number twice: close the later copy, or keep both To review?** Recommend: close the later **emailed** copy automatically (Discarded as Duplicate, shown in Recent emails, linked to the earlier one); uploads keep today's flag. Invoicing systems resend the same invoice (reminders, «העתק» copies), and keeping each one To review means skipping them by hand every time. Alternative: keep both To review with the existing Duplicate flag (no new rule, more rows to skip).
2. **How strict is the sender check?** Recommend: accept authenticated mail and refuse only what the sender's own domain says to refuse (DMARC fail under `quarantine`/`reject`, or no authentication at all); show it as "Not accepted". Requiring a DMARC pass like receipts@ would refuse many POS systems that send "as" the shop through their own servers. The address being secret, plus Replace, is the main guard.
3. **Address format.** Recommend `inv-7k2m9q4xwd3p@mtb3a.cloud` (random, typeable, on the receipts domain, routed by the catch-all through the Worker). Alternatives: plus-addressing `invoices+<token>@mtb3a.cloud` (keeps the catch-all on Drop, but some invoicing systems' forms refuse "+"), or a subdomain `@in.mtb3a.cloud` (more DNS records, no gain). A readable part from the profile name (the wireframe's `nour.sales@`) isn't possible for Arabic and Hebrew names and makes the address guessable.
4. **An email with no attachment.** Recommend: its body becomes one "Couldn't read" To-review item, not metered, so a system that sends the invoice in the body is still seen and can be filled in. Alternative: only a "No attachment" row in Recent emails and nothing in To review.
5. **Which plans get the address?** Recommend: wherever the inbox is open, metered by the scan cap like an upload (ADR-448 decision 22), so Starter gets it within its scans. Alternative: paid plans only, as receipts by email (Basel, 2026-12-02).
6. **Over the scan allowance.** Recommend: hold the email up to 31 days and file it when room returns, one notice a month (the MUT-1067 rule). Alternative: refuse at the cap (the copy is lost; the POS won't resend).
7. **"Refused" for a turned-off address.** Recommend an SMTP refusal (the sending system tells its user the copy didn't arrive). Alternative: accept and drop silently, as unknown mail to receipts@ is today.
8. **Settings scope.** The ticket says "address, Copy, on/off, nothing else"; your comment adds Replace address and Recent emails. Recommend following the comment (this brief does).
