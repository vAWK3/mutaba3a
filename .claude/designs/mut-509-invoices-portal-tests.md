# MUT-509 test plan: Income › Invoices (portal)

Plan: `.claude/designs/mut-509-invoices-portal.md`.

How the tests run:
- **Unit and component tests:** Vitest with Testing Library, as the repo does.
  - Page tests drive the real router and query client through `src/hosted/__tests__/harness.tsx` (`fetch` stubbed per `"METHOD /path"`, with `ok` / `fail` / `never`).
  - Pure rules get plain unit tests.
  - Node 22 (Node 25+ breaks the localStorage tests, TD-054).
  - While building, only the affected files run, through the heavy queue's light lane with `--maxWorkers=3`. `npm run test:run`, `lint`, `typecheck` and `build` run once at the end.
- **Release QA:** Playwright through `release-qa`, over an in-memory API.

TDD: each slice's tests are written red first (CLAUDE.md Phase 2).

## 1. Pure rules: `src/hosted/data/__tests__/invoiceInbox.test.ts`

| Function | Cases |
|---|---|
| `rowsOf(items, dailyGroups, expanded)` | Item rows keep server order. A `dailyGroup` key gives one group row, with its kids after it when expanded and none when collapsed. A Z report is a group of one. Mixed VAT rates in one day → one group row per rate, with no total (`total: null`) and the count. A group with `complete: false` is flagged incomplete. A group row is tagged `kind: 'group'` and never sorts among items. |
| `filterOf(row)` / `filterCounts(rows)` | Each filter's rule (§5.3 of the plan): reading failed, field missing (number, date, currency, gross; VAT only for TAX_INVOICE / INVOICE_RECEIPT), `rateUnusual`, `billToYou`, scan not CLEAN, refused by the last approval, mixed or incomplete group → attention. attach / settle / credit → matched. add / daily → new. duplicate, the same number twice in To review, or `duplicateOf` → duplicates. The counts add up to All (a row may sit in attention and also in one other filter; the test pins which). |
| `actionOptionsOf(row, {receiptsLibrary})` | Each suggestion's option list and default (the plan's table). A kid row has only In the total / Leave out. `move_to_receipts` with the library off → Skip only. Null suggestion → no options. |
| `checkedByDefault(row)` | True for a confident attach, add or daily row. False for duplicate, bill, reading, failed, scan PENDING or INFECTED, a missing field, `rateUnusual`, a mixed or incomplete group. |
| `approveItemOf(row, choice)` | attach → `{action:'attach', entryKind, entryId}`; settle and credit → `receivableId`; "Add as Received" on a TAX_INVOICE → `fields.docType: 'INVOICE_RECEIPT'`, and the reverse; Register anyway → `allowDuplicate: true`; Skip → `action:'skip'`; a client chosen in the cell → `customer:{id}`; an explicit Add «typed name» → `customer:{name, taxId:null}`; an unchanged read name → no `customer` key. |
| `buildApproveBatches(rows)` | ≤ 50 ids per request, items and dailyTotals counted together. A group is never split across requests; a group of 50 makes its own request. Kids left out are dropped. Mixed rates → one `dailyTotals` entry per rate with the same `day` and `currency` (parsed from the key `daily:<date>:<currency>`). Bill rows set to Move go to `moves`, not to `items`. Unchecked rows are not sent. Order is stable. |
| `approveSummary(results, moved)` | attach + settle + credit → linked; add → added; one count per daily-total group (not per id) → daily; skipped; refused; moved. Zero parts are omitted. One sentence, the parts joined in order. A replayed `approved` counts as approved. |
| `refusalTarget(reason, details)` | Each of the 24 reasons maps to `{place: 'field'\|'matches'\|'banner'\|'client'\|'switch'\|'group', field?}`; `FIELD_MISSING` takes `details.field`; an unknown reason → banner with the general words. |
| `nextInvoiceId(queue, id)` | Next after the current one; wraps to the first; null when it is the only one; skips the current id if it repeats (the `nextReceiptId` cases). |
| `groupKeyOf` / `parseDailyKey` | Round trip of `daily:2026-12-03:ILS`; a rate suffix (G4) is accepted. |
| `netFromEdits(gross, vat)` | gross − VAT in minor units as a string; a negative result → error, never sent. |

`src/hosted/format/__tests__/minor.test.ts`: `minorStringToDecimal` keeps the cases it had in `statementReview.test.ts` (moved, not changed). ILS / USD / JOD exponents (JOD is 3). Large values never pass through a float.

## 2. Data hooks: `src/hosted/data/__tests__/incomeInvoiceQueries.test.tsx`

- **`useInvoiceInboxAvailability(profile)`:**
  - 200 → on with `toReview`;
  - 404, 403 `PROFILE_KIND_NOT_ALLOWED`, 403 `READ_ONLY_PROFILE`, 503 → off, never retried;
  - 500 or network → on, count null;
  - no request at all for a Personal profile, a non-owned profile, a Malafat-managed one, or local mode;
  - a later 404 wins over cached counts (the receipts rule).
- **The To-review list** loads pages of 100 until `nextCursor` is null or 500 items. Registered and All use pages of 50 with Show more. `view=all` sends `status=ALL` (G1).
- **Polling:**
  - every 3 s while an item is `reading: 'pending'` or `scanStatus: 'PENDING'`;
  - every 10 s after 30 s;
  - stops after 5 min of wall time, and on a failed refetch;
  - counts are invalidated when a reading ends.
  - Fake timers.
- **`useIncomeInvoice(id)`:** polls like `useReceipt`; no retry on 404.
- **`useIncomeInvoiceFile(id, disposition, enabled)`:** fetched only when enabled; reused until a minute before `expiresAt`; refetched once on expiry. 422 `ATTACHMENT_NOT_READY` → state `checking`; 404 → `removed`.
- **`usePatchIncomeInvoice`:** sends If-Match with `version`; updates the item in the cache from the answer; on 412 refetches and rejects with `stale`.
- **`useApproveIncomeInvoices`:** one request per batch, in sequence, each with its own Idempotency-Key from `useAttemptKey`. A retry of the same attempt reuses the key. Afterwards it invalidates income-invoices, counts, receivables, payments, external-invoices, documents-due and `BILLING_KEY`. Progress is reported per batch.
- **`useDiscard`, `useMoveToReceipts`:** Idempotency-Key; invalidations; the receipts list is invalidated after a move.

## 3. Upload: `src/hosted/data/__tests__/useInvoiceFiles.test.tsx`, `fileHash.test.ts`, `receiptUpload.test.ts` (extended), `useScanAllowance.test.tsx`

- `sha256Of(file)` → the 64-character lowercase hex of a known vector (`abc`).
- `putWithProgress` (mocked `XMLHttpRequest`):
  - progress events reach `onProgress` as 0–100;
  - the headers are sent and credentials are not;
  - a non-2xx answer → `ApiError(status)`;
  - a network error → `ApiError(0, 'NETWORK')`.
- `useInvoiceFiles.onFiles`:
  - Client-side file rules refuse by name and send nothing for those files.
  - 120 files → three start requests (50, 50, 20), all with one `uploadBatchId`.
  - Three PUTs at a time.
  - One `complete` per chunk.
  - Row states run Waiting → Uploading % → Reading… (`ready`, `reading: pending`) or Checking (`scanStatus: PENDING`) → Read once the list says done.
  - `duplicateOf` marks the row.
  - `UPLOAD_MISMATCH`, or a failed PUT → Failed with Retry; Retry PUTs again and completes only that id.
  - 409 `PLAN_LIMIT` on start without a gift → `planLimit` set, nothing PUT.
  - 409 `PLAN_LIMIT` with `gift: 'available'` → files held; `continueWithGift` posts the gift, then starts again.
  - `complete` with `refused: PLAN_LIMIT` and `limit` → `planLimit` from `planLimitFromDetails`. Continue (gift) accepts the gift, then calls `complete` with only the held ids, with no new PUT.
  - 429 `RATE_LIMITED` → toast with seconds, and the rest of the chunk is reported, not sent. 429 `TOO_MANY_PENDING_UPLOADS` → its own toast. 503 → storage toast.
  - Starter at cap (usage) → the notice; no request at all.
  - Afterwards: list and counts are invalidated, and `BILLING_KEY` too.
- `useScanAllowance` (extracted): the Starter-at-cap, gift-before-typing and held-files rules. **`useReceiptFiles.test.tsx` and `ReceiptUploader.test.tsx` stay unchanged and green**, which proves the extraction didn't change receipts.
- `planLimitFromDetails` in `data/__tests__/planUsage.test.ts`: the same `PlanLimit` as `planLimitOf` gives for the 409 with the same details.

## 4. Page: `src/hosted/pages/__tests__/IncomeInvoices.test.tsx` (harness)

**Tabs and gating:**
- A Business profile, owned, with counts 200 `{toReview: 9}` → Income shows the tabs «Owed» and «Invoices · 9», both on `/owed` and on `/owed/invoices`. The selected tab has `aria-current="page"`.
- These cases show no Invoices tab, and `/p/:id/owed/invoices` redirects to `/owed`:
  - a Personal profile (no counts request made);
  - counts 404 (switch off);
  - counts 403 `PROFILE_KIND_NOT_ALLOWED`;
  - a co-owned profile → tab shown; a member who isn't an owner (403 `NOT_OWNER`) → not;
  - local mode (`signedOutServer` / `useIsLocalMode`).
- Read-only (write gate closed): no strip, no checkboxes, no Approve. Rows open the read-only drawer.

**Upload:**
- Choose files and a drop on the strip both reach `useInvoiceFiles`.
- The dragging state adds the selected style.
- The progress list has `role="status"` and announces each file's state.
- After everything finishes it folds into «{n} invoices added».

**Table:**
- Rows from a fixture of the ux.md sample (9 items: attach, invoice-receipt attach, new client, three walk-ins of 3 Dec, a Z report of 2 Dec, a duplicate, a bill to you):
  - one group row «3 Dec total · 3 receipts» with the server's ₪ 445.50;
  - the Z report as its own total;
  - 7 rows checked;
  - the duplicate and the bill unchecked.
- Expanding a group (`aria-expanded`) shows its kids; leaving one out shows «2 of 3» and no total.
- A mixed-rate day shows two group rows without totals.
- Each filter chip's count, and the rows it shows; `?filter=` in the URL.
- Dates render through `formatDay`. In Arabic the month is «كانون الأول».
- Amounts render in `<bdi>`, never `dir="ltr"`. The number cell is `dir="ltr"`.
- Cell edit: a click opens an input. Blur sends `PATCH` with `If-Match: <version>` and only the changed field. A total edit also sends `netMinor`. Escape sends nothing. A 412 shows the server value and the toast. A 422 shows the field error.
- The action Select sends the choice into the approval (checked via the approve body).
- Keyboard on a row checkbox:
  - ↓ / J and ↑ / K move focus;
  - Space toggles;
  - Enter opens `?invoice=<id>`;
  - X toggles a group;
  - keys inside an editing input do nothing extra.
- Preview popover:
  - opens after hover delay and on focus;
  - one file request, inline;
  - 422 `ATTACHMENT_NOT_READY` → «Checking the file…»;
  - Escape closes;
  - no request for rows never hovered or focused.
- Reading rows show «Reading…» and have no action. The list polls (fake timers) and the row becomes actionable when done.

**Approve checked:**
- The bar shows «Approve selected · 7»; one request.
- The body has `items` and `dailyTotals` as `buildApproveBatches` says; the Idempotency-Key is present.
- The answer mixes approved, skipped and refused. The toast reads «Attached 2 · Added 1 · Daily totals 2 · Skipped 1 · Not approved 1».
- Approved rows leave the list; the refused row stays checked with its reason chip and is counted in Needs attention.
- Counts and the tab number update.
- 60 checked rows → two requests in sequence, with progress text.
- A bill set to Move → `move-to-receipts` after the approvals, counted «Moved 1».
- Offline → the button is disabled with the offline label.

**Views:**
- Registered lists APPROVED rows with their outcome words and opens the read-only drawer with «Open entry», whose link goes to `/receivables?income=<id>` or `/payments?payment=<id>`.
- All (G1) lists DISCARDED and MOVED rows with their state.
- The empty To review shows the empty scene and the strip.

## 5. Review drawer: `src/hosted/components/invoices/__tests__/InvoiceReviewDrawer.test.tsx`

**Opening:**
- `?invoice=<id>` opens a `role="dialog"` named «Invoice issued elsewhere», wide.
- The pager reads «1 of 9»; › and ‹ change the URL key; arrows mirror in RTL (an icon class check).
- Escape closes; focus returns to the row.

**Original:** `ReceiptPreview` with the income-invoice source asks `GET /v1/income-invoices/{id}/file?disposition=inline` for a PDF; an image uses `attachment`.

**Form and read marks:**
- Fields filled from `fields`. Fields read and not in `editedFields` show «From the invoice»; an edited field doesn't.
- Rate is shown only when `rateUnusual`.
- Due date only for Owed.
- While `reading: 'pending'`: the status line, editable fields, and polling.

**Owed / Received:**
- TAX_INVOICE → Owed selected. Switching to Received makes approve send `fields.docType: 'INVOICE_RECEIPT'`.
- CREDIT_NOTE and DAILY_SUMMARY → no switch.

**Matches:**
- Candidates from `suggestion` are read through `GET /v1/receivables/{id}` / `GET /v1/payments/{id}`.
- The first is preselected for attach.
- «Add as a new entry» switches the primary label from «Attach and next» to «Approve and next».
- A different amount shows `amountDiffers`.

**Client:**
- A directory client with the same `taxId` is preselected.
- Otherwise the read name shows with «New» and approve sends **no** `customer`.
- Typing another name and picking «Add client «X»» sends `customer: {name: 'X', taxId: null}`, and no `POST /v1/customers` is made (deferred create).
- With G2 `client.customerId` set → that client is preselected.
- Hidden for attach and daily.

**Approve and next:**
- `approved` → info toast with Show (the link target per entry kind), the next invoice opens, and counts are invalidated.
- The last one closes the drawer.
- Each attempt has its own Idempotency-Key; a retry after a network error reuses it.

**Refusals:** one case per reason group in `refusalTarget`.
- `FIELD_MISSING{field:'vatMinor'}` → error under VAT, `aria-invalid`.
- `AMOUNTS_DONT_ADD_UP` → under VAT.
- `RATE_UNCONFIRMED` → the Rate field appears with its error.
- `DATE_INVALID`, `AMOUNT_INVALID`, `WRONG_DOC_TYPE`.
- `CUSTOMER_REQUIRED_FOR_OWED` / `CUSTOMER_NOT_FOUND` / `TAX_ID_INVALID` → client field.
- `DOCUMENT_NUMBER_EXISTS` → the duplicate banner; Attach to this entry sends `attach` with that entry; Register anyway sends `allowDuplicate`.
- `ENTRY_NOT_OPEN` (and siblings) → matches error and a refetch of the item.
- `NOT_SCANNED`, `STALE` (refetch), `BUSY`, `NOT_REVIEWABLE` (Next offered) → banner.
- 5xx → the general banner.
- The banner is at the top of the body with `role="alert"`; it stays until the next approve.

**Duplicate on open:** a `suggestion.action === 'duplicate'` item opens with the warning banner (`.hp-banner-warning`, not error).

**Bill to you:**
- Title «Supplier bill», info banner, no income form, primary «Move to Receipts».
- Success → toast Show `/expenses/receipts/<receiptId>`, then the next invoice.
- 409 `NOT_BILL_TO_YOU` and `FILE_INFECTED` → banner.
- Library off (receipts counts 404) → no Move button.

**Discard:** the footer Discard turns into `InPlaceConfirm` with Cancel focused. Escape cancels without closing the drawer. Confirm → `POST …/discard` with an Idempotency-Key, then the next invoice. 409 `NOT_REVIEWABLE` → banner.

**Read-only:** a Registered item renders `readOnly` (lock note, no footer) with the outcome line.

**Press feedback:** the drawer's controls are covered by `pages/__tests__/pressFeedback.test.tsx` (extend its list).

## 6. Shared components changed

- **`src/hosted/components/__tests__/ClientPicker.test.tsx`**, new cases:
  - `deferCreate` offers «Add client «name»», calls `onAddDeferred(name)`, and makes no create request.
  - The existing create-now cases are unchanged.
- **`Drawer` wide:**
  - `src/styles/__tests__/drawerFit.test.ts` covers `.drawer--wide`: `--drawer-width-wide` capped at `100%`, full width at 375 px;
  - `brand.test.ts` checks the new token resolves in all four theme states.
- **`ReceiptPreview`:** a test that the income-invoice source fetches through its own endpoint and keeps the expiry and refetch-once rule (`useSignedFile`). The receipt cases in `Receipts.test.tsx` stay green.
- **`ExternalInvoiceColumn`** (new `src/hosted/components/__tests__/ExternalInvoiceColumn.test.tsx`):
  - Invoicing on → as today: Attach, and the row drop.
  - Invoicing off with the inbox on → the column shows, the chip reads «Invoice 3381», there is no Attach button and no row drop.
  - Both off → no column.
  - A daily total's three `part` links → the chip reads «Daily total · 3».
- **`AttachExternalInvoiceDrawer.test.tsx`**, extended: the existing view lists each part with Open and Remove, and Remove deletes that link only.
- **`useExternalInvoices`:** returns a `Map<entryId, ExternalInvoice[]>`; every caller's existing tests are updated and still pass (`ReceivablesList`, `PaymentsList` via `pages/__tests__/views.test.tsx`).
- **Routes:** `shell/__tests__/destinations.routes.test.ts` walks `/p/:id/owed/invoices` → Income.
- **i18n:** `src/hosted/i18n/__tests__/parity.test.ts` (every `hosted.invoices.*` key in ar, en and he, plural objects with the ar forms) and `vocabulary.test.ts` (Owed / Received words). `HostedLanguageProvider.hebrew.test.tsx` covers the Invoices tab in Hebrew (`dir="rtl"`).
- **Direction:** `direction.test.ts` passes with the new `hp-invoice-*` CSS (logical properties only).

## 7. Release QA (`qa/features/portal/invoices.yaml`, `qa/specs/portal/invoices.spec.ts`)

The support file is `qa/support/incomeInvoicesApi.ts`, an in-memory API on `openSignedInPortal` with the profile `OFFICE_A`, modelled on `statementsApi.ts`:
- **Seed:** the ux.md sample.
- **Reading:** uploaded items are `pending` for two list polls, then `done` with seeded fields chosen by filename (`3381.pdf`, `IMG_7710.jpg`, …).
- **Approve:** applies the rules the scenarios need: attach, add, daily, skip, `DOCUMENT_NUMBER_EXISTS` unless `allowDuplicate`, `FIELD_MISSING` for a missing VAT.
- **Recording:** `calls(method, pathRe)` records every request.
- **Options:**
  - `off` (every income-invoices call 404);
  - `personal` (the profile is PERSONAL, counts 403);
  - `starterAtCap`;
  - `giftOpen`;
  - `completeLimitAfter: n`.

| Test (tag) | Steps in `step(...)` | Ends on |
|---|---|---|
| `@portal.invoices.upload-approve-owed` | Open Income › Invoices; set a PDF on the drop input; wait for Read; open the row; check the marked fields; Approve | The toast «Added as Owed», the counts tab N−1; on Owed (`/receivables`), the new entry's Document chip «Invoice 3381» opens the original |
| `@portal.invoices.approve-invoice-receipt` | Open the invoice-receipt; Received is selected; Approve | It appears under Registered as «Added as Received» |
| `@portal.invoices.new-client` | Open 3383; the client shows «Nujoum Trading · New»; Approve | The approve body has no `customer`; the new client is listed in Clients |
| `@portal.invoices.attach-match` | Open 3381; the match card is selected; Attach and next | The approve body has `attach` with the Owed; the drawer shows the next invoice |
| `@portal.invoices.bulk-approve` | Set 20 files; watch 20 progress rows read; filter Needs attention; type the missing number in its cell; move with J/K and check with Space; Approve selected | The PATCH had If-Match; the approve requests are ≤ 50 ids; the summary sentence matches the counts; refused rows remain with a reason |
| `@portal.invoices.daily-total` | Expand «3 Dec total»; leave one receipt out; Approve selected | `dailyTotals` holds the two ids for 3 Dec ILS and the Z report on its own; the summary counts 2 daily totals |
| `@portal.invoices.duplicate` | Open the second 3381; read the banner; Register anyway | The body has `allowDuplicate: true`; in the table, before, its row was unchecked with action Skip |
| `@portal.invoices.bill-to-you` | Open the Bezeq bill; Move to Receipts; Show | `move-to-receipts` was called; the receipt review page opens |
| `@portal.invoices.plan-limit` | Starter at cap: set a file; then the gift open: set a file, Continue; then the partial `complete` refusal: Continue | Nothing sent at cap (the notice and upgrade); the gift is posted, then the upload; Continue calls `complete` with only the held ids |
| `@portal.invoices.not-offered` | Open Income on the personal profile; on a server with the inbox off; signed out; go to `/owed/invoices` | No Invoices tab; redirected to `/owed` |
| `@portal.invoices.arabic` | Switch to Arabic; open Invoices and one invoice; switch to Hebrew | `dir="rtl"`; «المستحق», «الفواتير · 9», «اعتمِد المحدَّد · 7», «كانون الأول»; Hebrew tab labels read RTL |
| `@portal.invoices.registered` | Open Registered; open an approved invoice; then All | Read-only drawer with the outcome and Open entry; All shows a Discarded row |
| `@portal.invoices.reading-failed` | Open the unreadable invoice; Approve; fill VAT; Approve | `FIELD_MISSING` shows under VAT; the second approve succeeds |

Every spec is run once until it passes:

```
release-qa run --attach --only portal.invoices.<id>
```

`release-qa lint` must report no errors and no new unmapped files. Features that changed shared files are re-run by the QA rule, and only the ones the change can affect:
- `portal.receipts.*`, for the `useReceiptFiles` extraction and the `ReceiptPreview` source;
- the `invoicing.yaml` Document-column features, for `ExternalInvoiceColumn`;
- `portal.income.*`, only the ones whose paths include `ClientPicker.tsx`.

Every other flow is skipped with one line saying why.

## 8. What each AC is proved by

| AC | Unit / component | QA |
|---|---|---|
| 1 Inbox on Business, count, not Personal | §2 availability; §4 tabs and gating | not-offered, upload-approve-owed (count) |
| 1a Hosted only | §4 local mode | not-offered |
| 2 Upload many, per-file progress | §3 | bulk-approve, upload-approve-owed |
| 3 To review / Registered / All | §2 list views; §4 views | registered |
| 4 Single review | §5 | upload-approve-owed, approve-invoice-receipt, new-client, attach-match, reading-failed |
| 5 Bulk table | §1 batches, defaults, filters; §4 table and approve | bulk-approve |
| 6 Daily total (paid Owed under walk-in, server) | §1 rowsOf / batches; §4 groups | daily-total |
| 7 Duplicates | §1 filters; §5 duplicate | duplicate |
| 8 Bill to you | §5 bill | bill-to-you |
| 9 Document column | §6 ExternalInvoiceColumn | attach-match, upload-approve-owed |
| 10 Scan allowance | §3 | plan-limit |
| 11 ar / en / he RTL | §6 i18n, direction | arabic |
| 12 Release QA | — | all 13, lint clean |
