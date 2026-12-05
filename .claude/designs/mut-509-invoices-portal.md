# MUT-509 — Portal: Income › Invoices (invoices issued elsewhere become income)

Epic MUT-1294. Design B picked by Basel on MUT-1295 (`.claude/designs/mut-1294/ux.md`, `wireframes.html`, B / Portal). Server: MUT-507 (merged in `1e433d181`, ADR-448, `.claude/designs/mut-507-invoice-inbox.md` "As built", `server/src/routes/income-invoices.ts`, API 1.305.0-mut507, dark behind `INVOICE_INBOX`, which needs `SERVER_OCR`). Phone is MUT-510; the profile switch is MUT-1296; email copies are MUT-1297.
Status: **plan, waiting for Basel's approval.** Portal only, except the server follow-ups listed under "Server gaps".

## 1. Problem

A business that issues its invoices in a POS or ERP has no way to get them into MTB3A as income except typing each one. MUT-507 built the inbox on the server: upload copies, read them in the background, suggest a match, approve one or many into Owed / Received. The portal has no screen for it. This ticket adds Income › Invoices: drop files, review them in a sheet-like table or one at a time beside the original, approve.

## 2. Acceptance criteria

Each AC from the ticket, with what this plan does. **Changed** marks a departure, with the reason.

| # | AC | Plan |
|---|---|---|
| 1 | The inbox is on owned and co-owned Business profiles, with a To-review count; not on Personal. | Income gets tabs «المستحق \| الفواتير · N». The tab shows only where `GET /v1/income-invoices/counts` answers 200 (§4.2). N is `counts.toReview`. Personal, firm and Malafat-firm profiles, non-owner members and accountants get 403 and see no tab. |
| 1a | **Changed:** the ticket's "works signed out" | **Hosted only** (Basel; ADR-448 decision 3). Signed out the tab is hidden: the local app has no such route, so counts answers 404, and the page also checks `useIsLocalMode()` before it asks. A direct link to `/owed/invoices` on a profile without the inbox redirects to `/owed`. |
| 2 | Upload by Choose files or drag and drop, one or many images and PDFs, with per-file progress. | A drop strip with Choose files at the top of the tab; the whole tab also takes a drop. Each file has its own row: Waiting, Uploading %, Checking, Reading…, Read, or Failed with the reason (§5.2). |
| 3 | Lists: To review / Registered / All. | A segmented control. To review = `TO_REVIEW`; Registered = `APPROVED`. **All needs server gap G1** (the list has no "all" status). |
| 4 | One-at-a-time review drawer: the original beside the income form filled from what was read; which fields were read; Owed or Received from the doc type, changeable; match candidates (attach or add new); client picker with "Add client «name»"; approve opens the next. | `InvoiceReviewDrawer`, a wide drawer by URL key `?invoice=<id>` with a «1 من N» pager (§5.4). Read fields carry the read mark (G3 for the "check it" variant). Owed / Received switch writes `docType`. Matches come first. |
| 5 | Bulk review table: editable client / number / date / amount / VAT / type; a suggested action per row (link to match, add as Owed / Received, combine into daily total, skip); original preview on hover and focus; filters Needs attention / Matched / New / Duplicates; keyboard navigation; "Approve checked" with the summary linked N / added N / combined N / skipped N. | `InvoiceSheet` (§5.3) and the sticky bar «اعتمِد المحدَّد · N» (§5.5). Cells save on blur with `PATCH` and If-Match. Batches of at most 50 per request. |
| 6 | Daily total: a Z report, or checked walk-in rows of one day, become one entry. | Walk-in rows of one day and currency arrive grouped into one expandable "daily total" row, from the server's `dailyGroup` key. A Z report is a group of one. |
| 6a | **Changed:** "one Received entry" | **A paid Owed under the profile's «زبائن نقديون» client** (Basel, 2026-12-05; ADR-448 decision 7), so the day's VAT reaches the VAT summary. The server does it. The UI calls it «إجمالي يومي» and the result shows up in both Owed (paid) and Received. |
| 6b | (follows from the server) | A day that mixes VAT rates is shown as one daily-total row per rate, because the server refuses a mixed group (`MIXED_VAT_RATES`, ADR-448 decision 20). |
| 7 | Duplicates warn and offer "Attach to this entry" or "Register anyway". | Banner in the drawer; in the table the row's action list has the same two choices plus Skip, and Skip is the default. |
| 8 | Bills to you are offered the move to Receipts. | Banner plus "Move to Receipts" (`POST …/move-to-receipts`). Offered only where the receipts library is on (`useReceiptsAvailability`). Otherwise the bill can only be discarded. |
| 9 | Owed and Received entries made or matched this way show the invoice number and open the original (MUT-647's Document column). | `ExternalInvoiceColumn` also shows where the inbox is on, even with invoicing off (ADR-448 decision 15). The chip shows the number. A daily total lists its originals. With invoicing off there is no Attach in that column, because attaching from a row stays invoicing-only on the server. |
| 10 | Over the scan allowance the upload says so and offers the upgrade (MUT-733). | `PlanLimitNotice` / `GiftNotice` on the drop strip, before the upload (Starter at its cap, or the gift known from usage) or from the server's 409 `PLAN_LIMIT` / `complete`'s `limit`. |
| 11 | Arabic, English and Hebrew, right to left where it applies. | All strings under `hosted.invoices.*` in `src/hosted/i18n/{ar,en,he}.json`. Logical CSS only. Months come from `formatDay` / `getLocale`, so Arabic gets the Levantine names. |
| 12 | Release-QA features in `qa/features/portal/` and passing specs in `qa/specs/portal/`. | `qa/features/portal/invoices.yaml`, `qa/specs/portal/invoices.spec.ts`, and an in-memory API in `qa/support/incomeInvoicesApi.ts` (§11). |
| — | **Out of scope** (Basel) | MUT-1296's switch ("Invoices takes To issue's place"): Invoices is always the second tab here. MUT-1297's copies address: the page leaves a slot above the drop strip (`InvoicesPage`'s `top` slot), nothing renders in it. |
| — | **Dropped from the wireframe** | The wireframe shows Undo in the summary toast. The server has no un-approve, so there is no Undo (Q1). |

## 3. What the server gives (contract read from `income-invoices.ts`, `schemas.ts`)

- `POST /v1/income-invoices/uploads`: up to 50 `{filename, mimeType, sizeBytes, sha256}`. Answers 201 `{items:[{invoice, upload:{url, method:'PUT', headers, expiresAt}}]}`. Refusals: 409 `PLAN_LIMIT` with `gift`, 429 `RATE_LIMITED` (`retryAfterSeconds`, or `reason: TOO_MANY_PENDING_UPLOADS`), 422 file rules, 503 `ATTACHMENTS_NOT_CONFIGURED`. Needs an Idempotency-Key.
- `POST /v1/income-invoices/uploads/complete`: `{ids ≤ 50}`. Answers 200, one result per id: `ready`, or `refused` with `PLAN_LIMIT | NOT_FOUND | UPLOAD_INCOMPLETE | UPLOAD_MISMATCH`, plus `duplicateOf`. A top-level `limit` comes with any `PLAN_LIMIT`. Refused items stay `PENDING_UPLOAD` for 24 h. Calling `complete` again once the plan has room makes them ready, with no second upload.
- `GET /v1/income-invoices?status=TO_REVIEW|APPROVED|DISCARDED|MOVED&cursor&limit≤200`: `{items, nextCursor, dailyGroups:[{key, date, currency, count, totalMinor, complete}]}`.
- `GET …/counts`: `{toReview, reading}`. `GET …/{id}`: the item with fresh candidates. `GET …/{id}/file?disposition=inline|attachment`: a signed URL, or 422 `ATTACHMENT_NOT_READY` until scanned, or 404 `FILE_REMOVED`.
- `PATCH …/{id}` (If-Match `version`): `edited` fields, and null clears one. Errors: 409 `NOT_REVIEWABLE`, 412 / `VERSION_MISMATCH`.
- `POST …/{id}/discard`, `POST …/{id}/move-to-receipts` → `{invoice, receiptId}`. Move errors: 409 `NOT_BILL_TO_YOU`, `FILE_INFECTED`; 404 where the library is off.
- `POST …/approve` (Idempotency-Key): `{items:[{id, action: attach|settle|add|credit|skip, entryKind?, entryId?, receivableId?, fields?, customer?: {id}|{name, taxId?}, method?, allowDuplicate?}], dailyTotals:[{ids, day, currency, allowDuplicate?}]}`, at most 50 ids in all. Answers 200 `{results:[{id, status: approved|refused|skipped, reason, outcome, entry, differenceMinor, outstandingMinor, details}], approved}`.
- An item: `id, status, version, filename, mimeType, sizeBytes, createdAt, scanStatus, reading (pending|done|failed|null), readFailReason, fields {number, documentDate, dueDate, currency, netMinor, vatMinor, grossMinor, vatRateBasisPoints, docType, billedToName, billedToRegistrationNo}, editedFields[], issuer {name, registrationNo}, billToYou, rateUnusual, suggestion {action: attach|settle|add|daily|credit|duplicate|move_to_receipts, candidates ≤5 [{entryKind, entryId}]}, dailyGroup ("daily:<date>:<currency>"), outcome, approvedAt, discardedAt`.
- The gate: 403 `PROFILE_KIND_NOT_ALLOWED` (`details.profileKind`), 403 `READ_ONLY_PROFILE` (`NOT_OWNER`), accountants excluded. Where the server switch is off, or signed out, the routes are not mounted, so they answer 404.

## 4. Solution

### 4.1 Where it lives

```
/p/$profileId/owed               OverviewPage (Income)   ── SectionTabs: [المستحق] [الفواتير · N]
/p/$profileId/owed/invoices      InvoicesPage (new)      ── SectionTabs: [المستحق] [الفواتير · N]
      ?view=to-review|registered|all   ?filter=attention|matched|new|duplicates   ?invoice=<id> (drawer)
```

`owed` already maps to the Income destination (`shell/destinations.ts`, `DESTINATION_OF_SEGMENT.owed`), so the new route needs no destination change. The route-walking test (`shell/__tests__/destinations.routes.test.ts`) covers it.

### 4.2 Whether the tab shows: the counts call, as the receipts library does (MUT-260 D4/A11)

The portal learns that a dark server feature is on in one of two ways. One is `/v1/me` `user.features` (`moments`, `payroll`). The other is an availability call whose 404 or 503 means "not here" (`useReceiptsAvailability` in `data/receiptQueries.ts`). The inbox follows the second, because its answer is per profile, which `features` is not:

`useInvoiceInboxAvailability(profile)` → `'checking' | 'on' | 'off'` with `toReview`:
- It doesn't ask, and answers off, when the portal is in local mode, `profile.type !== 'BUSINESS'`, `profile.owned !== true`, or the profile is Malafat-managed (`writerOfRecord === 'MALAFAT'` / `managedInMalafat`).
- Otherwise it calls `GET …/counts` (staleTime 60 s, no retry on 403/404/503): 200 means on; 403/404/503 means off; any other failure means on with the count unknown. That last rule is the receipts precedent: the tab stays, only its number is missing.

Nothing new is needed on the server (G5 explains why `features` isn't used). The tab label is «الفواتير · N» when N > 0 and «الفواتير» otherwise.

### 4.3 Component diagram

```
OverviewPage (extended) ─┐
InvoicesPage (new) ──────┴─ IncomeTabs  (pages/views/incomeTabs.ts → SectionTabs)
InvoicesPage
 ├─ [top slot: MUT-1297 copies address, empty]
 ├─ InvoiceDropStrip ─────── useInvoiceFiles ── useScanAllowance (extracted from useReceiptFiles)
 │    └─ InvoiceUploadList (per-file progress, role=status)      ├─ sha256Of (data/fileHash.ts)
 │    └─ PlanLimitNotice / GiftNotice (reused)                    └─ putWithProgress (data/receiptUpload.ts, XHR)
 ├─ SegmentedTabs view  (src/components/filters/SegmentedTabs)
 ├─ InvoiceFilters (chips + counts)  (hp-filter chips, as VAT period's)
 ├─ InvoiceSheet ── HostedTable (select column, cells, rowClassName; group + kid rows as tagged rows)
 │    ├─ InvoiceCell* (text button → inline input on edit; Select for type, client, action)
 │    └─ InvoicePreviewPopover (useIncomeInvoiceFile, inline URL, on hover/focus)
 ├─ InvoiceApproveBar (sticky; «اعتمِد المحدَّد · N»; progress while chunks run)
 └─ InvoiceReviewDrawer (Drawer size="wide", URL key ?invoice=)
      ├─ OriginalPreview (ReceiptPreview, generalised with a `source`)
      ├─ InvoiceBanners (duplicate · bill to you · refusal) in the banner slot
      ├─ SegmentedTabs Owed | Received
      ├─ InvoiceMatchChoice (RadioCards) ── useReceivable / usePayment per candidate (≤5)
      ├─ ClientPicker (extended: deferred "Add client «name»")
      ├─ fields: DateInput, Input (number, amounts), Select (currency, rate when asked)
      └─ footer: [Discard → InPlaceConfirm]  ……  [Cancel] [Attach and next | Approve and next]

Data:  api/client.ts (+10 methods, types)  ·  data/incomeInvoiceQueries.ts  ·  data/invoiceInbox.ts (pure rules)
       data/useInvoiceFiles.ts  ·  data/useScanAllowance.ts  ·  data/fileHash.ts  ·  format/minor.ts
MUT-647: components/ExternalInvoiceColumn.tsx + AttachExternalInvoiceDrawer.tsx (extended), data/externalInvoiceQueries.ts
```

### 4.4 Reuse (COMPONENT_REGISTRY, PATTERNS)

| Need | Reused / extended | Why not new |
|---|---|---|
| Income tabs | `SectionTabs`; a `incomeTabs()` helper like `issuedTabs.ts` `documentTabs()` | Same pattern as Documents' tabs. |
| Availability | Copy of `useReceiptsAvailability`'s rule, own hook over our counts | One rule (404/503 off), already documented as D4/A11. |
| Upload | `checkReceiptFile` rules (same 10 MB PDF/JPEG/PNG; `data/receiptFileRules.ts`); `putToSignedUrl` gains a sibling `putWithProgress` (XHR, the only way to get upload progress); `useUploadReceipts`' "a 429 refuses the rest" rule | The receipts upload is per file (start, PUT, complete). The inbox is batch start, then PUTs, then batch complete, so the orchestration is its own (`useInvoiceFiles`), and the rules are shared. |
| Scan allowance | **Extract** `useScanAllowance()` from `useReceiptFiles` (Starter at cap, `giftBeforeTyping`, held files, `continueWithGift`); both hooks use it | DRY. `useReceiptFiles`' tests stay as they are and must pass unchanged. |
| Plan limit UI | `PlanLimitNotice`, `GiftNotice`, `planLimitOf`, `useAcceptGift` | As is. A `planLimitFromDetails(limit)` adapter for `complete`'s 200 answer goes in `data/planUsage.ts`. |
| Table | `HostedTable` with a select column, `rowClassName`, `stickyEnd`; the statement review's recipe (`pages/statements/StatementPage.tsx`: checkbox per row with `data-row-key`, arrow keys, Select per row, per-row save, footer counts) | The registry's table component; the statement review is the closest precedent (MUT-793). Group and kid rows are tagged rows ("a row that isn't a record says so", PATTERNS). |
| Per-item batch | The `POST /v1/documents-due/issue` precedent: `DocumentsDuePage`'s selection, `useTp` counts, the one-sentence result toast (`issueSummary`) | Same answer shape (PATTERNS "a batch answers per item"). |
| Original | `ReceiptPreview` gains `source: {kind: 'receipt'} \| {kind: 'incomeInvoice'}`; the `useReceiptDownload` logic (URL used until a minute before expiry, refetch once on expiry) moves into a `useSignedFile(fetcher, key)` both use | The preview is identical; only the URL fetcher differs. |
| Read marks | `hosted.receipts.review.fromReceipt` look (`.form-hint` with the dot); new key "From the invoice" | Same cue, own words. |
| Owed / Received | `SegmentedTabs`; labels reuse `hosted.external.owed` / `.received` | Existing words. |
| Match candidates | `RadioCards` (`components/RadioCards.tsx`); `useReceivable` / `usePayment` (`data/incomeQueries.ts`) | Existing. |
| Client | `ClientPicker` **extended**: `deferCreate` mode. "Add client «name»" is offered and picked, but the client is created by the approval (`customer: {name, taxId}`), not at pick time. A discarded invoice then leaves no stray client. | Otherwise 100% the same picker. |
| Drawer | `Drawer` **extended**: `size?: 'default' \| 'wide'` (a new token `--drawer-width-wide`, capped at the viewport, full width at ≤ 760 px where the original stacks above the form) | One drawer component. DESIGN.md gets one line. |
| Destructive confirm | `InPlaceConfirm` / `useConfirmStep` in the footer (Discard), as `ExpenseDrawer` | DESIGN rule. |
| Toasts | `useToast` info tone with an action (Show) | DESIGN rule. |
| Document column | `useExternalInvoiceColumn`, `AttachExternalInvoiceDrawer`, `useExternalInvoices` **extended** (§6) | MUT-647 AC. |
| Money | `DecimalAmount`; `minorStringToDecimal` **moves** from `data/statementReview.ts` to `format/minor.ts` (the statement review imports it from there); `parseAmountToMinor` (`src/lib/utils.ts`) for edits | No new money code. |
| Dates | `formatDay` (`format/dates.ts`, `getLocale`), `DateInput` | Levantine months. |

Overlap with `IncomeCaptureDrawer` is under 70%. It posts `/v1/income` with matter, notes and a single amount, while this form has net / VAT / gross / number / doc type and approves through the inbox. So the form is new and is built from the same field primitives.

## 5. Screens, API calls and every error state

### 5.1 The page

- **Calls:** `counts` (via availability), `list(status, limit=100)`, and `useCustomerDirectory` for client names (already cached app-wide).
- **To review loads every page** up to 500 items (5 × 100). The filters, their counts, the daily groups and "Approve checked" all work on the whole inbox, and the server calls an inbox small ("bounded all the same"). Past 500, a "Show more" row loads the next 100.
- **Registered / All** use ordinary paging (`useCursorList`, 50, "Show more").
- **Empty To review:** `Empty` with the `empty-state` Scene and «لا فواتير للمراجعة». The drop strip stays above it.

| State | UI |
|---|---|
| Loading | `Skeleton` rows under the strip. |
| List fails (network, 5xx) | `QueryView`'s `Unreachable` with Retry. The strip stays usable. |
| 403 / 404 on the list after the tab showed (switch turned off mid-session) | Redirect to `/owed` and invalidate availability. |
| Read-only (`useWriteGate().writable === false`, e.g. the lapse gate) | Strip, checkboxes, cell edits and Approve are hidden. The table and drawer open read-only (`Drawer readOnly`). |
| Offline (`useOnline`) | Approve and the strip are disabled, with the statement review's offline label. |

### 5.2 Upload (`InvoiceDropStrip`, `useInvoiceFiles`)

1. **Before any request:**
   - Starter at its scans cap → `PlanLimitNotice` (nothing is sent).
   - Gift open from usage → `GiftNotice`; the files are held, and Continue sends them.
   - `checkReceiptFile` per file; a refused file gets its row "Failed" with the reason by name.
2. **Hash** each file (`crypto.subtle.digest('SHA-256')`, lowercase hex). The row shows Waiting.
3. **Start**, in chunks of 50 (`uploadBatchId` = one uuid per drop), with an Idempotency-Key per chunk attempt (`useAttemptKey`).
4. **PUT** each file with `putWithProgress`, three at a time. The row shows Uploading %.
5. **Complete**, the chunk's ids in one call, then per result:
   - `ready` → the row shows Reading… (or Checking while `scanStatus` is PENDING), then Read once the list shows `reading: done`.
   - `refused` → the row shows the reason.
   - `duplicateOf` → the row carries a «مكرّرة» chip.
6. **Then:** invalidate list and counts, and `BILLING_KEY` (the scan meter moved).

| Error | Where | UI |
|---|---|---|
| 409 `PLAN_LIMIT` on start | strip | `PlanLimitNotice` (upgrade, `UpgradeTo`), or `GiftNotice` with Continue: accept the gift, then start again with the held files. |
| `complete` → some `refused: PLAN_LIMIT` with `limit` | strip + rows | Notice from `planLimitFromDetails(limit)`. With a gift, Continue = accept the gift, then `complete` again with the held ids (the bytes are already stored). Rows: «لم تُرفع: اكتمل حدّ المسح». |
| 429 `RATE_LIMITED` | toast | `hosted.receipts.errors.rateLimited` ({seconds}); the rest of the chunk is reported, not sent (receipts rule). |
| 429 `TOO_MANY_PENDING_UPLOADS` | toast | `hosted.receipts.errors.tooManyPending`. |
| 422 file rule from the server | row | Same words as the client-side check. |
| 503 `ATTACHMENTS_NOT_CONFIGURED` | toast | `hosted.receipts.errors.storage`. |
| PUT fails (network / non-2xx) | row | Failed · «حاول مجددًا» (retry that file: PUT again, then complete). Nothing is deleted: an unfinished item is removed by the server after a day. |
| `UPLOAD_INCOMPLETE` / `UPLOAD_MISMATCH` | row | Failed · retry (PUT again). |
| `NOT_FOUND` on complete | row | Failed. |
| Reading `failed` | row in table | "Couldn't read" chip; the row is in Needs attention; the drawer opens with empty fields to fill. |

The progress list stays under the strip until every file is Read or Failed, then folds into one line: «أُضيفت N فواتير» (plural), with the failures listed.

### 5.3 The table (`InvoiceSheet`)

**Columns** (wide ≥ 1100 px):

| ☐ | Document (type + number, `dir="ltr"` on the number) | Client | Date | Total | VAT | As (Owed / Received / Expense / Daily total) | Action |
|---|---|---|---|---|---|---|---|

From 760 to 1100 px, VAT and As fold into the Total cell's second line. Under 760 px a row is two lines (document · client · total / action chip) and editing happens in the drawer only. The page never scrolls sideways (DESIGN 375 px).

**Rows** (pure `rowsOf(items, dailyGroups)` in `data/invoiceInbox.ts`):
- an item row;
- a **group row** per daily group: date, «N إيصالات» or «تقرير Z», the server's `totalMinor`, «إجمالي يومي», `aria-expanded`;
- **kid rows** for its items when expanded.

A day mixing VAT rates becomes one group row per rate. The server total covers the whole day, so these rows show the count without a total until G4.

**Cell editing:** a cell is a text button. Enter or a click mounts the input; blur or Enter saves, Escape cancels. This keeps a 500-row table light.
- Number, date, total and VAT `PATCH` with If-Match `version`. A total or VAT edit also sends `netMinor = gross − VAT`.
- Type is a Select of the five doc types; it `PATCH`es `docType`.
- Client is a Select: the directory's clients, plus «أضف «billedToName»». This is a choice held on the row and sent as `customer` with the approval. It is not a PATCH (see risks).

**Action** (Select, from `actionOptionsOf(item)`; the default comes from `suggestion.action`):

| Suggestion | Options (default first) |
|---|---|
| `attach` | Attach to entry · Add as Owed / Received · Skip |
| `settle` | Settle the Owed · Add as Received · Skip |
| `credit` | Credit the Owed · Skip |
| `add` | Add as Owed (tax invoice) or Add as Received (invoice-receipt, receipt) · the other one · Skip |
| `daily` (group row) | Combine into daily total · Skip. A kid row only has In the total / Leave out. |
| `duplicate` | Skip · Attach to this entry (when the server names the entry) · Register anyway |
| `move_to_receipts` | Move to Receipts · Skip (the receipts library on); otherwise Skip only |
| null (reading / failed) | none: «جارٍ القراءة…» or «تعذّرت القراءة» |

"Add as Received" on a tax invoice sends `fields: {docType: 'INVOICE_RECEIPT'}` with the approval; "Add as Owed" on an invoice-receipt sends `TAX_INVOICE`.

**Checked by default:** confident rows only. That leaves out duplicates, bills to you, reading or failed, scan not CLEAN, a required field missing (number, date, currency, gross; VAT on a tax invoice or invoice-receipt), `rateUnusual`, an incomplete or mixed-rate group, and kid rows the person left out. The wireframe's 7 of 9.

**Filters** (chips with counts, pure `filterOf(row)`):

| Filter | Rows |
|---|---|
| الكل | everything |
| تحتاج انتباهك | reading failed, required field missing, `rateUnusual`, `billToYou`, scan not CLEAN, refused by the last approval, mixed-rate or incomplete group |
| مطابقة | `attach`, `settle`, `credit` |
| جديدة | `add`, `daily` |
| مكرّرة | `duplicate`, the same number twice in To review, or `duplicateOf` from this session's upload (G8) |

**Preview:** hover (300 ms) or focus on the Document cell opens `InvoicePreviewPopover`: the image, or an inline PDF frame, from `GET …/file?disposition=inline`, fetched only then and cached until a minute before expiry. 422 `ATTACHMENT_NOT_READY` → «جارٍ فحص الملف». 404 → «الملف لم يعد متاحًا». Escape closes it. It is `aria-describedby`-linked, as `TruncatedTitle`.

**Keyboard** (on a row checkbox, the statement recipe):
- ↓ / J and ↑ / K move;
- Space checks;
- Enter or O opens the drawer;
- X expands a group.

Keys inside an editing input are left alone. The approve bar shows the key hints (`.kbd`).

**Reading and scan polling:** the To-review list refetches every 3 s while any row is `reading: 'pending'` or `scanStatus: 'PENDING'`, slows to 10 s after 30 s, and stops 5 minutes after it started; a window focus refetches. Counts are invalidated when a poll sees a reading end (the receipts rule: `useCursorList`'s `pollWhile`, plus the wall-clock limit from `readingTimedOut`).

| Cell error | UI |
|---|---|
| 412 / `VERSION_MISMATCH` | Refetch the item; the cell shows the server's value; toast «تغيّرت هذه الفاتورة. راجِعها مجددًا». |
| 409 `NOT_REVIEWABLE` | Refetch the list; the row leaves To review. |
| 422 (bad value) | Field error under the cell input (`form-group` / `aria-invalid`); nothing is saved. |
| network | The cell keeps the typed value with an error outline; Retry on the next blur. |

### 5.4 The single-review drawer (`InvoiceReviewDrawer`, `?invoice=<id>`)

**Calls:**
- `GET …/{id}`, polled like `useReceipt` while `reading: 'pending'`;
- `GET …/{id}/file` through the preview;
- `useReceivable` / `usePayment` for each candidate (≤ 5, G6);
- the directory;
- `POST …/approve` with one item (or one daily total). The drawer's corrections travel as the approval's `fields` (stored with it), so the drawer itself never PATCHes. A refused approval keeps the typed values in the form, and nothing is half-saved;
- `POST …/discard`;
- `POST …/move-to-receipts`.

**Layout:** wide drawer (DESIGN.md gets "Drawer `size="wide"`: review beside an original"). The header has the title («فاتورة صادرة من جهة أخرى», or «فاتورة مورّد» for a bill to you) and the pager «‹ 1 من N ›» over the current view's rows. The body splits original | form; under 760 px the original stacks on top (the `hp-receipt-review` grid).

**Form, top to bottom:**
1. Banner slot (one at a time, by priority):
   - refusal;
   - duplicate (`.hp-banner-warning`: «الفاتورة 3381 موجودة» + [إرفاق بهذا القيد] [سجّلها على أي حال]);
   - bill to you (`.hp-banner-info`: «فاتورة عليك من {issuer}» + [نقل إلى الإيصالات]; the form is not shown);
   - still reading (`role="status"`: «جارٍ قراءة الفاتورة…», the fields stay editable).
2. Owed | Received (`SegmentedTabs`). Hidden for a credit note («إشعار دائن») and a Z report / daily group («إجمالي يومي»). Switching writes `docType` with the approval.
3. Matches («يطابق», when there are candidates): `RadioCards`. Each card reads «المستحق · {client} · {amount}» / «{date} · بلا فاتورة», and the last card is «إضافة كقيد جديد». The first candidate is preselected when the suggestion is attach, settle or credit. Where amounts differ: «يختلف المجموع عن مبلغ هذا القيد {amount}» (existing `hosted.external.amountDiffers`).
4. Client (`ClientPicker deferCreate`): preselected from G2, else a directory client with the same `taxId`. Otherwise the input shows the read name with a «جديد» chip, and approval sends **no** `customer`, so the server resolves by registration, then name, then creates. Only a name the person typed and picked as «أضف العميل «…»» sends `customer: {name, taxId}`. Hidden for attach (the entry has its client) and daily totals.
5. Fields: number (`dir="ltr"`), date, due (Owed only), currency, before VAT, VAT, total; Rate only when `rateUnusual` or after `RATE_UNCONFIRMED`. Each field read and not edited has the read mark and «من الفاتورة».
6. The pager's › moves on without approving: that is Skip in the drawer.
7. Footer:
   - left: Discard (`Button variant="danger"`) → `InPlaceConfirm` «تُحذف هذه الفاتورة من القائمة.» (Cancel / Discard);
   - right: Cancel, then the primary: «إرفاق والتالي» when a match is chosen, «اعتمِد والتالي» otherwise, «نقل إلى الإيصالات» for a bill. Busy while saving (`aria-busy`).

**Approve:**
1. Send `{items:[{id, action, entryKind/entryId | receivableId, fields: <changed fields>, customer?, allowDuplicate?}]}` (daily: `dailyTotals:[{ids, day, currency}]`), with an Idempotency-Key per attempt.
2. On `approved`: info toast «أُضيفت كمستحق» / «أُرفقت بالقيد» / «سُجّلت كمقبوض» / «إجمالي يومي» with [عرض] (link to `/p/:id/receivables?income=<receivableId>` or `/p/:id/payments?payment=<paymentId>`), invalidate list, counts, receivables, payments, `external-invoices` and `documents-due`, then open `nextInvoiceId(queue, id)`. With none left, close the drawer.
3. On `refused`: stay, and map the reason (`refusalTarget(reason)`, pure).

| Reason | Where | Words (en) |
|---|---|---|
| `FIELD_MISSING` (`details.field`) | under that field | "Fill this in." |
| `AMOUNTS_DONT_ADD_UP` | under VAT | "Before VAT plus VAT must equal the total." |
| `RATE_UNCONFIRMED` | Rate field appears, with error | "Confirm the VAT rate." |
| `AMOUNT_INVALID` | under total | "Enter an amount." |
| `DATE_INVALID` | under date | "Enter a date within the allowed range." |
| `WRONG_DOC_TYPE` | Owed / Received switch | "This document can't be added this way." |
| `CUSTOMER_REQUIRED_FOR_OWED`, `CUSTOMER_NOT_FOUND` | client field | "Pick a client." |
| `TAX_ID_INVALID` | client field | "The client's registration number isn't valid." |
| `DOCUMENT_NUMBER_EXISTS` (`entry`) | duplicate banner | "Invoice {number} is already here." + Attach to this entry / Register anyway |
| `ENTRY_NOT_FOUND`, `ENTRY_NOT_OPEN`, `RECEIVABLE_NOT_OPEN`, `EXTERNAL_INVOICE_EXISTS`, `ISSUED_HERE`, `HAS_DOCUMENT`, `CURRENCY_MISMATCH`, `EXCEEDS_OUTSTANDING`, `CREDIT_EXCEEDS_OUTSTANDING` | matches section (error), and the item is refetched for fresh candidates | One line per reason, e.g. "That entry already has an invoice." / "MTB3A issued that entry's document." / "The amount is more than what is open on that entry." |
| `NOT_SCANNED` | banner (info) | "The file is still being checked. Try again in a moment." |
| `BILL_TO_YOU` | bill banner | as above |
| `STALE` | banner (warning); item refetched | "This invoice changed. Check it and approve again." |
| `BUSY` | banner (error) | "Couldn't approve now. Try again." |
| `NOT_FOUND`, `NOT_REVIEWABLE` | banner; [التالي] | "This invoice is no longer to review." |
| `MIXED_DAILY_GROUP`, `MIXED_VAT_RATES` | banner on a daily group | "These can't be one daily total." / "Approve each VAT rate as its own total." |
| HTTP 403 / 422 / 5xx / network on the request | banner (error) | `incomeApiErrors` style: "Couldn't approve. Try again." |

**Other actions:**
- Discard: 409 `NOT_REVIEWABLE` → banner as above.
- Move to receipts: success → toast «نُقلت إلى الإيصالات» [عرض] (`/p/:id/expenses/receipts/<receiptId>`) then next. 409 `NOT_BILL_TO_YOU` → banner; `FILE_INFECTED` → banner (error) «لم يجتز الملف فحص الأمان.»; 404 → the button is never offered where the library is off.
- **Registered and All rows** open the same drawer read-only (`readOnly`): the original, the fields as approved, and the outcome line «أُضيفت كمستحق · {client}» with [فتح القيد]. Discarded and Moved rows say so.

### 5.5 Approve checked (`InvoiceApproveBar`, `buildApproveBatches`)

1. Shown when ≥ 1 row is checked: «{n} محدَّدة» · key hints · [اعتمِد المحدَّد · N].
2. `buildApproveBatches(rows)` (pure):
   - checked item rows → `items` (Skip rows as `action:'skip'`, so the server answers `skipped`);
   - checked groups → `dailyTotals {ids (kids left out are dropped), day, currency}`, one per rate;
   - checked bill rows with Move → a separate list of move calls;
   - packed into requests of ≤ 50 ids, a group never split across requests.
3. Requests run one after another; the bar shows «جارٍ الاعتماد… 50 من 120». Then the moves run one at a time.
4. **Summary**, an info toast built from the results by `approveSummary(results)`. Each part shows only when non-zero:
   - «أُرفقت N» (attach + settle + credit, the ticket's "linked");
   - «أُضيفت N» (add);
   - «إجمالي يومي N» (daily totals; the ticket's "combined");
   - «تُخطّيت N» (skipped);
   - «نُقلت إلى الإيصالات N»;
   - «لم تُعتمد N».
5. Refused rows stay checked, get a reason chip (the same words, shortened), and count in Needs attention.
6. Invalidate as in §5.4. Focus goes to the first remaining row's checkbox, else the strip's Choose files.

## 6. MUT-647's Document column (`ExternalInvoiceColumn.tsx`, `AttachExternalInvoiceDrawer.tsx`, `externalInvoiceQueries.ts`)

- `shown = (useInvoicingWorthAsking(profile) && setup.data) || inboxAvailability === 'on'`. With invoicing off and the inbox on, `attach` is null (no Attach button, no row drop), because `POST /v1/issuing/external-invoices` stays invoicing-only.
- `useExternalInvoices` returns `Map<entryId, ExternalInvoice[]>`, so a daily total's several `part` links are all kept. Today the Map keeps one per entry.
- The chip reads «الفاتورة {number}» (existing `hosted.external.invoiceNumber`) for one link, and «إجمالي يومي · {n}» for parts.
- The drawer's existing view lists each original (number, `docType` label, Open), with Remove per link (`DELETE`; the server keeps a file another live link uses).
- Used by `ReceivablesList` (OWED) and `PaymentsList` (RECEIVED); `DocumentsDuePage` is unchanged.

## 7. i18n (ar first; en; he)

New namespace `hosted.invoices` in `src/hosted/i18n/{ar,en,he}.json`. Existing keys are reused where the word exists: `hosted.external.owed|received|invoiceNumber|amountDiffers`, `hosted.receipts.errors.*`, `hosted.statements.offline`, and plan-limit keys. Counts use `useTp` plural objects (ar six forms). The Hebrew is a draft for a native read before release. `parity.test.ts` and `vocabulary.test.ts` must pass (Owed = المستحق, Received = المقبوض/מתקבל as in the glossary).

| Key | ar | en | he |
|---|---|---|---|
| `tabs.owed` (reuse `destinations`/glossary) | المستحق | Owed | חוב פתוח |
| `tabs.invoices` / `tabs.invoicesN` | الفواتير / الفواتير · {count} | Invoices / Invoices · {count} | חשבוניות / חשבוניות · {count} |
| `view.toReview` `.registered` `.all` | للمراجعة · مسجّلة · الكل | To review · Registered · All | לבדיקה · נרשמו · הכול |
| `filter.attention` `.matched` `.new` `.duplicates` | تحتاج انتباهك · مطابقة · جديدة · مكرّرة | Needs attention · Matched · New · Duplicates | דורשות תשומת לב · תואמות · חדשות · כפולות |
| `drop.label`, `drop.choose` | أفلِت الفواتير هنا · اختر ملفات | Drop invoices here · Choose files | גררו חשבוניות לכאן · בחירת קבצים |
| `upload.waiting` `.uploading` `.checking` `.reading` `.read` `.failed` `.retry` | بالانتظار · جارٍ الرفع… · جارٍ الفحص… · جارٍ القراءة… · مقروءة · تعذّر الرفع · حاول مجددًا | Waiting · Uploading… · Checking… · Reading… · Read · Couldn't upload · Try again | ממתין · מעלה… · בבדיקה… · בקריאה… · נקראה · ההעלאה נכשלה · לנסות שוב |
| `upload.added` (plural) | أُضيفت {count} فواتير… | {count} invoices added | נוספו {count} חשבוניות |
| `columns.document` `.client` `.date` `.total` `.vat` `.as` `.action` | المستند · العميل · التاريخ · المجموع · الضريبة · يُسجَّل · الإجراء | Document · Client · Date · Total · VAT · As · Action | מסמך · לקוח · תאריך · סה״כ · מע״מ · נרשם כ · פעולה |
| `docType.TAX_INVOICE` `…INVOICE_RECEIPT` `…RECEIPT` `…CREDIT_NOTE` `…DAILY_SUMMARY` | فاتورة ضريبية · فاتورة/إيصال · إيصال · إشعار دائن · تقرير Z | Tax invoice · Invoice-receipt · Receipt · Credit note · Z report | חשבונית מס · חשבונית מס/קבלה · קבלה · חשבונית זיכוי · דוח Z |
| `action.attach` `.settle` `.credit` `.addOwed` `.addReceived` `.daily` `.skip` `.registerAnyway` `.attachExisting` `.move` | إرفاق بالقيد · تسديد المستحق · قيد دائن على المستحق · إضافة كمستحق · إضافة كمقبوض · إلى الإجمالي اليومي · تخطٍّ · سجّلها على أي حال · إرفاق بهذا القيد · نقل إلى الإيصالات | Attach to entry · Settle the Owed · Credit the Owed · Add as Owed · Add as Received · Into daily total · Skip · Register anyway · Attach to this entry · Move to Receipts | צירוף לרישום · סגירת החוב · זיכוי החוב · הוספה כחוב פתוח · הוספה כהתקבל · לסיכום היומי · דילוג · לרשום בכל זאת · צירוף לרישום הזה · העברה לקבלות |
| `daily.title` (date), `daily.count` (plural) | إجمالي {date} · {count} إيصالات | {date} total · {count} receipts | סיכום {date} · {count} קבלות |
| `approveBar.selected` (plural), `approveBar.approve` | {count} محدَّدة · اعتمِد المحدَّد · {count} | {count} selected · Approve selected · {count} | {count} נבחרו · אישור הנבחרות · {count} |
| `summary.linked` `.added` `.daily` `.skipped` `.moved` `.refused` (plural each) | أُرفقت {count} · أُضيفت {count} · إجمالي يومي {count} · تُخطّيت {count} · نُقلت {count} · لم تُعتمد {count} | Attached {count} · Added {count} · Daily totals {count} · Skipped {count} · Moved {count} · Not approved {count} | צורפו · נוספו · סיכומים יומיים · דולגו · הועברו · לא אושרו |
| `review.title`, `review.billTitle`, `review.pager` | فاتورة صادرة من جهة أخرى · فاتورة مورّد · {n} من {total} | Invoice issued elsewhere · Supplier bill · {n} of {total} | (reuse `external.attachedTitle`) · חשבונית ספק · {n} מתוך {total} |
| `review.matches`, `review.addNew`, `review.noInvoice` | يطابق · إضافة كقيد جديد · بلا فاتورة | Matches · Add as a new entry · No invoice | תואם · הוספה כרישום חדש · ללא חשבונית |
| `review.fromInvoice`, `review.newClient`, `review.addClient` | من الفاتورة · جديد · أضف العميل «{name}» | From the invoice · New · Add client «{name}» | מהחשבונית · חדש · הוספת הלקוח «{name}» |
| `review.attachNext` `.approveNext` `.discard` `.discardConfirm` | إرفاق والتالي · اعتمِد والتالي · تجاهُل · تُحذف هذه الفاتورة من القائمة. | Attach and next · Approve and next · Discard · This invoice leaves the list. | צירוף והבאה · אישור והבאה · התעלמות · החשבונית תוסר מהרשימה. |
| `banner.duplicate`, `banner.bill` | الفاتورة {number} موجودة · فاتورة عليك من {issuer} | Invoice {number} is already here · A bill to you from {issuer} | חשבונית {number} כבר קיימת · חשבונית אליך מ-{issuer} |
| `refusal.<REASON>` (§5.4 table, 24 keys) | … | … | … |
| `toast.addedOwed` `.attached` `.addedReceived` `.daily` `.moved` `.show` | أُضيفت كمستحق · أُرفقت بالقيد · سُجّلت كمقبوض · أُضيف إجمالي يومي · نُقلت إلى الإيصالات · عرض | Added as Owed · Attached · Added as Received · Daily total added · Moved to Receipts · Show | … |
| `outcome.*` (Registered rows) | أُضيفت كمستحق · أُرفقت · سُدّد · قيد دائن · إجمالي يومي · نُقلت · تُجوهلت | Added as Owed · Attached · Settled · Credited · Daily total · Moved · Discarded | … |
| `empty.toReview`, `empty.registered` | لا فواتير للمراجعة · لا فواتير مسجّلة | Nothing to review · No registered invoices | אין חשבוניות לבדיקה · אין חשבוניות רשומות |
| `preview.checking`, `preview.removed` | جارٍ فحص الملف… · الملف لم يعد متاحًا | Checking the file… · The file is no longer available | … |

No explainer lines anywhere: no "we read your invoices", no "nothing becomes income until you approve". The copy is statuses, counts, labels and actions only.

## 8. DESIGN.md mapping

| Element | Component | Colour role | Type |
|---|---|---|---|
| Page title «الدخل» | `PageHeader` | Text | `--text-title` |
| Tabs | `SectionTabs` (underline) | Accent text on the selected tab | `--text-body` |
| Count in tab | text inside the label, `<bdi>` | Muted | `--text-label` |
| Drop strip | `.hp-invoice-drop` (dashed `--border`; while dragging `--accent-subtle` + `--on-accent-subtle`), Choose files `Button` primary | Surface / Selected | `--text-body` |
| Upload rows | `RowGroup`-style rows; progress bar 4 px `--accent` on `--surface-2` (the Get started bar) | Accent; failure text `--error` | `--text-label` |
| View switch | `SegmentedTabs` | Selected | `--text-body` |
| Filter chips with counts | `Badge`-style chips (VAT period recipe), selected = `--accent-subtle` | Selected / Surface | `--text-label`, counts `--text-micro` mono in `<bdi>` |
| Table | `HostedTable` on `Table.css`; `stickyEnd` for Action | Surface, `--divider`; current row `--surface-2`; focused row the focus ring | `--text-body`; amounts `DecimalAmount` (Plex Mono) |
| Group row | tagged row `.hp-invoice-group` (semibold), kids `.hp-invoice-kid` indented with `padding-inline-start` on `--bg` | Surface / Canvas | `--text-body` |
| Doc type / As | plain text; As «مصروف» for a bill uses `Badge variant="neutral"` | Text / neutral badge | `--text-label` |
| Action chips (narrow layout) | `Badge`: attach/settle/credit = `accent`, add/daily = `success`, duplicate = `warning`, move = `info`, reading = `neutral` | as named; never peach | `--text-micro` |
| Reason chip on a refused row | `Badge variant="warning"` (attention, not failure) | Attention | `--text-micro` |
| Approve bar | sticky `.hp-invoice-approve-bar` on `--surface` with the `--divider` top line; `Button` primary | Accent (fill) | `--text-label` + button `--text-body` |
| Key hints | `.kbd` (mono, `--border`) | Lines | `--text-micro` |
| Preview popover | portal tooltip surface (`TruncatedTitle`'s), `--drawer-shadow` | Surface | — |
| Drawer | `Drawer size="wide"` | Surface; footer on `--bg` | title `--text-body` semibold |
| Pager | text buttons `.hp-link-button` with mirrored ‹ › (they point, so they mirror in RTL) | Accent text | `--text-label` |
| Original | `ReceiptPreview` (`.hp-receipt-preview*`) | Surface | `--text-label` |
| Duplicate banner | `.hp-banner-warning` + `AlertIcon` (**not** rose as in the wireframe: a duplicate is a notice, DESIGN "Attention") | Attention | `--text-body` |
| Bill-to-you banner | `.hp-banner-info` + `InfoIcon` (**not** peach: peach has no web role) | Info | `--text-body` |
| Refusal banner | `.hp-banner-error`, `role="alert"` | Error | `--text-body` |
| Read mark | `.form-hint` with the dot, as receipts' «من الإيصال» | Muted + accent dot | `--text-label` |
| «جديد» chip on client | `Badge variant="accent"` | Selected | `--text-micro` |
| Owed / Received | `SegmentedTabs` | Selected | `--text-body` |
| Matches | `RadioCards` | Selected for the chosen card | `--text-body`; amounts mono |
| Footer | `drawer-footer-left` Discard `Button variant="danger"` → `InPlaceConfirm`; `drawer-footer-right` Cancel (`secondary`) + primary | Error / Accent | `--text-body` |
| Toasts | `useToast` info + action (Show) | Info | `--text-body` |
| Empty | `Empty` with `Scene` (`empty-state`, drop-in) | — | `--text-headline` |

All new `hp-invoice-*` classes use logical properties only. Targets are ≥ 44 px (row buttons, the checkbox hit area). `press` goes on row buttons, the pager and chips. Reduced motion: the popover and progress show no motion.

## 9. Cost and performance

- **Server:**
  - one `counts` read per Income visit (60 s stale);
  - one list read per page;
  - polling only while something is being read or scanned (3 s, then 10 s, stops at 5 min): about 20–60 small reads per upload session;
  - candidate reads ≤ 5 per opened drawer (G6 would make it 0);
  - signed URLs only for a hovered row or the open drawer.
- **No new infrastructure.** Each finished file counts one scan (ADR-448 decision 22); a daily total adds none.
- **Client:**
  - the To-review list is capped at 500 rows held at once;
  - cells mount inputs only while editing;
  - SHA-256 runs on the main thread through WebCrypto (async, about 20 ms per MB);
  - three PUTs run at once;
  - approve requests run one after another (≤ 50 ids each), so the server's per-item transactions never race each other from one person.
- **Bundle:** the page is a route-level lazy chunk, as other pages.

## 10. Build order (each slice independently testable; checkpoint commits)

| # | Slice | Contents | Proven by | Size |
|---|---|---|---|---|
| 0 | **Server follow-ups** (separate MUT ticket under MUT-1294, not this branch's portal work) | G1 `status=ALL`; G2 resolved client on the item; G8 `duplicateOf` on the item. Optional: G3, G4, G6 | Server route tests, `openapi:check`, `hosted:types` | S (G1+G2+G8), M with the optional ones |
| 1 | Data layer | `api/client.ts` methods and types; `data/incomeInvoiceQueries.ts` (keys under `['p', id, 'income-invoices', …]`, availability, list with paging and poll, one item with poll, file URL, PATCH, discard, move, approve); `data/invoiceInbox.ts` pure rules; `format/minor.ts` move | Unit tests (pure rules, hooks with the harness) | M |
| 2 | Tabs and page shell | Route `/owed/invoices`, `incomeTabs`, `OverviewPage` tabs, availability gating and redirect, view switch, empty states, read-only | Page test (harness): tab on Business owned, off on Personal / local / 404 / 403 | S |
| 3 | Upload | `useScanAllowance` extracted (receipts' tests unchanged), `fileHash`, `putWithProgress`, `useInvoiceFiles`, `InvoiceDropStrip`, `InvoiceUploadList`, plan limit and gift, `planLimitFromDetails` | Hook and component tests; `useReceiptFiles.test.tsx` green | M |
| 4 | Table, read side | `InvoiceSheet` rows, groups and kids, filters and counts, doc and action labels, reading and scan states, polling, preview popover | Component tests | M |
| 5 | Review drawer | `Drawer size="wide"` (+ `drawerFit.test`), `ReceiptPreview` source, `ClientPicker deferCreate`, form, matches, banners, approve-and-next, pager, discard, move, refusal mapping, read-only for Registered | Component tests per reason | L |
| 6 | Bulk | Selection and defaults, cell editing (PATCH If-Match), action Select, keyboard, approve bar, batching ≤ 50, summary, refused rows | Component tests + pure batch tests | L |
| 7 | Daily totals | Group check / leave-out, split by rate, Z report as group, group refusal | Pure + component tests | S |
| 8 | MUT-647 column | Inbox-on visibility without Attach, parts Map, chip number, parts list in drawer | `ExternalInvoiceColumn` tests, `AttachExternalInvoiceDrawer.test.tsx` extended | S |
| 9 | Copy, RTL, docs | ar/en/he complete, parity and vocabulary; 375 px pass; DESIGN.md (wide drawer, banners), COMPONENT_REGISTRY, PATTERNS (deferred create), SYSTEM_OVERVIEW, CHANGELOG, TEST_PLAN | `parity.test.ts`, `direction.test.ts`, `brand.test.ts` | S |
| 10 | Release-QA | `qa/support/incomeInvoicesApi.ts`, `invoices.yaml`, `invoices.spec.ts` (13 tests), each run until it passes (`release-qa run --attach --only portal.invoices.<id>`), `release-qa lint` clean | QA | M–L |

Checks per slice, in the heavy queue on Node 22:
- light lane: `npm run lint`, `npm run typecheck`, and the affected Vitest files with `--maxWorkers=3`;
- the full `npm run test:run` and `npm run build` once, at the end.

## 11. QA scenarios (release-QA, web, `qa/features/portal/invoices.yaml`, `qa/specs/portal/invoices.spec.ts`)

**Area:** `app: portal`, `area: invoices`, `tier: secondary` (behind a server switch).

**Area paths:**
- `src/hosted/pages/views/InvoicesPage.tsx`
- `src/hosted/pages/views/incomeTabs.ts`
- `src/hosted/components/invoices/**`
- `src/hosted/data/{incomeInvoiceQueries,invoiceInbox,useInvoiceFiles,useScanAllowance,fileHash}.ts`
- `src/hosted/format/minor.ts`

The specs drive the portal over an in-memory API, `qa/support/incomeInvoicesApi.ts`, modelled on `statementsApi.ts`. It serves uploads, PUT, complete, list, counts, item, file, PATCH, approve, discard, move, receivables, payments, external-invoices and customers.
- Items start `reading: pending` for two polls, then `done` with seeded fields.
- `approve` applies the same per-item rules for the reasons the scenarios use.
- `off`, `personal` and `planLimit` options cover the gates.
- Each test is tagged `@portal.invoices.<id>`; every user-visible action is in `step(...)`.

| id | Steps (as the user says them) | Expect | Feature `paths` (beyond the area) | Ticket scenario |
|---|---|---|---|---|
| `upload-approve-owed` | Open Income › Invoices; drop a tax invoice PDF; watch it read; open it; approve | Per-file progress (Uploading → Reading… → Read); the drawer shows the original beside the form with number, dates, VAT and total marked «From the invoice», Owed selected; Approve adds an Owed with the due date; toast «Added as Owed · Show»; To review count drops by 1 | `src/hosted/components/ReceiptPreview.tsx`, `src/hosted/components/Drawer.tsx` | upload a tax invoice and approve as Owed |
| `approve-invoice-receipt` | Open an invoice-receipt; approve | Received is selected from the type; approve answers `approved`; the Registered tab lists it as «Added as Received» | — | approve an invoice-receipt |
| `new-client` | Open an invoice billed to a client not in the list; keep «Add client «Nujoum Trading»»; approve | The client field shows the name with «New»; the request sends no `customer` when unchanged, or `{name, taxId}` when the person picked Add for a typed name; the new client appears in Clients | `src/hosted/components/ClientPicker.tsx` | create a new client from the invoice |
| `attach-match` | Open an invoice that matches an open Owed; keep the match; «Attach and next» | The match card shows client, amount, date and «No invoice»; approve sends `attach` with the entry; the next invoice opens; on Owed, the entry's Document column shows «Invoice 3381» and opens the original | `src/hosted/components/ExternalInvoiceColumn.tsx`, `src/hosted/components/AttachExternalInvoiceDrawer.tsx`, `src/hosted/data/externalInvoiceQueries.ts` | attach to a matching Owed |
| `bulk-approve` | Drop 20 invoices; filter Needs attention, then All; fix a missing number in the table; move with J/K, Space; Approve selected | 20 progress rows; filter counts add up; the cell saves with If-Match; confident rows are checked by default; approve sends ≤ 50 per request; the summary reads «Attached N · Added N · Daily totals N · Skipped N»; refused rows stay with a reason | — | drop 20, review in the table, approve checked, summary counts |
| `daily-total` | Look at three walk-in receipts of one day and a Z report; expand the day; leave one out; approve | One group row per day with the server total and «3 receipts»; leaving one out shows «2 of 3»; approve sends `dailyTotals` with two ids; the Z report is its own total; a mixed-rate day shows one row per rate | — | combine a day's walk-ins into a daily total |
| `duplicate` | Open an invoice whose number is already on an entry | Warning banner «Invoice 3381 is already here» with Attach to this entry / Register anyway; Register anyway sends `allowDuplicate`; in the table its default action is Skip and it is unchecked | — | duplicate warning |
| `bill-to-you` | Open a supplier's bill | Title «Supplier bill», info banner, «Move to Receipts»; the move opens the next invoice and the toast's Show opens the receipt in Receipts | — | bill to you offers move to Receipts |
| `plan-limit` | On a plan at its scans cap, drop two files; then on a paid plan with the gift open | Starter: the limit notice with the upgrade, nothing sent; paid: the gift notice, Continue accepts and the files upload; a partial `complete` refusal shows the notice and Continue completes the held items | `src/hosted/components/PlanLimitNotice.tsx`, `src/hosted/data/useScanAllowance.ts` | (AC 10) |
| `not-offered` | Open Income on a Personal profile; on a Business profile with the server's inbox off; signed out | No Invoices tab in each case; `/owed/invoices` redirects to `/owed` | — | Personal profile has no inbox |
| `arabic` | Switch to Arabic; open Income › Invoices and one invoice; then Hebrew | Right to left; «المستحق \| الفواتير · N», «اعتمِد المحدَّد · N»; dates with Levantine months (كانون الأول); amounts with ₪ in `<bdi>`; the pager arrows mirror; Hebrew labels read right to left | — | the same in Arabic |
| `registered` | Open Registered, then All; open an approved invoice | Read-only drawer with the outcome and «Open entry»; All lists discarded and moved items with their state (after G1) | — | (AC 3) |
| `reading-failed` | Open an invoice that couldn't be read; fill in the fields; approve | «Couldn't read» chip, in Needs attention; empty fields; `FIELD_MISSING` on VAT shows under VAT; after filling, approve succeeds | — | (AC 4, refusals) |

`release-qa lint` must report no errors and no new unmapped files under `src/hosted/**`. A changed `useReceiptFiles.ts` is already in `receipts.yaml`'s paths; `ExternalInvoiceColumn.tsx` is mapped in `invoicing.yaml`, so its feature is a direct hit and is re-run per the QA re-run rule.

## 12. Server gaps (each a precise follow-up; list on a new MUT ticket under MUT-1294)

| Gap | What the UI needs | Server change | Needed for |
|---|---|---|---|
| **G1** | An "All" list (AC 3) | `ListIncomeInvoicesQuerySchema.status` accepts `ALL` (every status but `PENDING_UPLOAD`, newest first). Store `incomeInvoices.list` with a status set; the cursor is unchanged. | **Must** (AC 3) |
| **G2** | Whether the read client already exists, so «New» is honest | `IncomeInvoice.client: {customerId: uuid \| null}`, resolved with the approve rule (registration number, else the one folded-name match), stored with the suggestion at read time and recomputed in `GET /{id}` | **Should.** Without it: a directory `taxId` match only, which can show «New» for a client the server will find by name. No duplicate client is created, because the UI then sends no `customer`. |
| **G8** | The Duplicates filter after a reload | `IncomeInvoice.duplicateOf` (same file) persisted on the item, not only in `complete`'s answer. Optionally `suggestion: duplicate` also for a To-review item sharing a number | **Should** |
| G3 | "From the invoice — check it" for low-confidence or AI-filled fields, as receipts do | `IncomeInvoice.readFields: Record<field, {source: 'qr'\|'ocr'\|'ai', confidence}>` from `read` | Nice |
| G4 | A server total for each approvable daily group (one rate) | `dailyGroup` key and `dailyGroups` include the VAT rate (`daily:<date>:<currency>:<rateBp>`), or `rates[]` per group | Nice (until then, split groups show no total) |
| G6 | Candidate details without N reads | `suggestion.candidates[]` carry `{customerId, amountMinor, currency, date, number?, outstandingMinor}` in `GET /{id}` (and the list) | Nice |
| G7 | Undo after approve (wireframe) | An un-approve per batch within a window | Only if Basel wants it (Q1) |
| G5 | Not needed | The counts call's 404 / 403 says whether the inbox is here; `/v1/me` `features` is per person, not per profile | — |

**Built (API 1.306.0-mut509, 2026-12-05, ADR-448 decisions 25–28).** G1: `status=ALL` is To review, Approved and Moved; Discarded is left out (Basel's contract), so the All view lists discarded items only through `status=DISCARDED`. G2: `matchedCustomer: {id, name} | null` on every item, worked out per page with approve's rule, not stored. G8: `duplicateOf: uuid | null` stored on the item. Also `/v1/me` `user.features` names `invoice_inbox` for an owner or co-owner of a Business profile while the switch is on; the counts call stays the per-profile answer.

## 13. Risks

1. **The client choice made in a table cell isn't stored** (it travels with the approval). A reload loses it. Mitigation: the drawer is the main place to set a client; the table cell shows the choice and the row stays unchecked until the client is resolved. Alternative: G2 plus a server field for a chosen customer (not planned).
2. **The read client and the server's resolution can disagree** without G2: «New» shown, existing client used. The data stays correct, the label is wrong. G2 fixes it.
3. **A wide drawer is a new variant.** `drawerFit.test.ts` must cover it at 375 px and 760 px; DESIGN.md gets the rule.
4. **A table of up to 500 rows with editing:** cells mount inputs only on edit. If it is still slow, page at 100 with "Show more" and compute filters over loaded rows only (the counts then say so).
5. **Polling long batches:** reads can take minutes (90 s lease, 3 tries). Polling stops at 5 min; a later focus or manual refresh picks up the rest.
6. **Hebrew copy** needs a native read before release.
7. **AI read consent** (ADR-448 consequence) is open: the invoice drawer shows no `ReceiptAiOffer` and no AI wording until Basel decides.
8. **Two tabs approving the same item:** the server's claim answers the second with the stored outcome (`approved`); the UI treats it as approved.
9. **The inbox tab shows for every eligible Business profile** while the switch is on, including businesses that issue in MTB3A (Q2).

## 14. Open questions for Basel

- **Q1. Undo after approving.** The wireframe shows Undo on the summary toast, but the server has no un-approve. Drop it for v1, since each entry can still be deleted from Owed or Received? Or add a server Undo (G7)? Recommended: drop.
- **Q2. Who sees the Invoices tab before MUT-1296's switch.** Every owned Business profile on a server with the inbox on (an empty tab with the drop strip for those who issue in MTB3A)? Or only profiles that have used it or turned the switch on, which would mean waiting for MUT-1296? Recommended: every eligible Business profile, second tab, as designed.


## Approved (Basel, 2026-12-05)

Plan approved with the server additions (list `status=ALL`, `invoice_inbox` in `/v1/me` features, the client the server will match on the item, the duplicate flag stored on the item). Decisions:
- No Undo in v1: approve is final (no server un-approve).
- Phone: the share step «إيصالات مصاريف / فواتير أصدرتُها» stays, shown only to people with a Business profile that has the inbox.
- Phone scan: one invoice per page (no PDF assembly).
- Defaults taken: All includes invoices moved to Receipts, not discarded ones; while the inbox is on, every owned or co-owned Business profile sees Invoices (MUT-1296 comes later); no AI wording in the review until the invoice AI consent is decided (ADR-448).
