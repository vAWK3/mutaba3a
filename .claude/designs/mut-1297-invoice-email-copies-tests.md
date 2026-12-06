# MUT-1297 test plan: email copies (invoice copies address)

Plan: `.claude/designs/mut-1297-invoice-email-copies.md`. Decisions are cited as "D<n>" from that brief.

How the tests run:
- **Server:** Vitest. Store contracts run on both stores (`store-memory-*.test.ts` always; `store-prisma-*.test.ts` against Postgres in `test:db`). Routes through `createApp` with the memory store, the inline inbound dispatcher (`InlineInboundDispatcher.drain()`) and the inline read dispatcher, a fake OCR client and a stub `resolveTxt` over `email/inbound/__tests__/fixtures-synthetic/dns.json`, as `routes-receipt-email-inbound.test.ts` does. `.eml` fixtures are built in the test (helpers below), never real mail.
- **Worker:** `node --test server/infrastructure/frontdoor/worker/inbound-mail.test.mjs` (no dependencies).
- **Terraform:** `terraform test` with the new `tests/invoice_copies.tftest.hcl`.
- **Portal:** Vitest + Testing Library through `src/hosted/__tests__/harness.tsx` (`fetch` stubbed per `"METHOD /path"`).
- **Phone:** `flutter test` (widget tests with the repo's harness, `test/presentation/screens/invoices/invoice_test_harness.dart`).
- **Release QA:** portal Playwright over the in-memory API; iOS integration flows on "QA iPhone" against the local API with dev-inbound.
- Node 22. While building, only affected files, light lane, `--maxWorkers=3`, `flutter test --concurrency=2`; full suites once at the end.

TDD: each slice's tests are written red first, in the order at the end.

## Test helpers (new)

- `server/src/email/inbound/__tests__/copies-mail.ts`: `copyEml({ from, to, subject, attachments: [{ filename, mime, bytes }], body?, messageId?, cfAuth? })` builds a multipart `.eml` with a Cloudflare `Authentication-Results` line (pass by default; `cfAuth` overrides); `taxInvoicePdf(number, { issuer, billedTo })` returns a tiny PDF whose text the fake OCR maps to a read (the MUT-507 job tests' fake-OCR pattern).
- `server/src/__tests__/helpers/invoice-copies.ts`: `businessWithInbox(store, { grant: true })` (owner, Business profile, `invoice_inbox` grant, a plan with scan room), `postInbound(app, { to, raw, sign: true })` (signs the envelope with the test secret).

## 1. Pure rules

### `server/src/income-invoices/__tests__/copies-address.test.ts`
| Case | Expect |
|---|---|
| `newLocalPart()` × 1,000 | Each matches `^inv-[a-hj-km-np-z2-9]{12}$`; no 0/o/1/l/i; all distinct |
| `isCopiesAddress` | True for `inv-…@mtb3a.cloud` (any case); false for `receipts@mtb3a.cloud`, `inv-…@mtb3a.com`, `inv-short@mtb3a.cloud`, `inv-…+x@mtb3a.cloud`, an address with a display name |
| `copiesAddressOf(localPart)` | Uses `RECEIPTS_ADDRESS`'s domain |

### `server/src/email/inbound/__tests__/copies-sender.test.ts` (D7)
| Case | Expect |
|---|---|
| DMARC pass (ours and Cloudflare's) | `accept` |
| No DMARC record, Cloudflare SPF pass | `accept` |
| No DMARC record, one DKIM pass for another domain | `accept` |
| DMARC fail, policy `none`, SPF pass | `accept` |
| DMARC fail, policy `quarantine` / `reject` | `refuse` (`dmarc_policy`) |
| Nothing passes (no SPF, no DKIM pass) | `refuse` (`unauthenticated`) |
| No Cloudflare verdict, or a forged one below the first | `refuse` (`no_cloudflare_verdict`); reuses `forged-cf-verdict-below.eml` |
| Two From addresses | `refuse` (`from-count`) |
| To/Cc don't name the address (a BCC) | Still `accept` (no To/Cc rule) |

### `server/src/income-invoices/__tests__/read-number.test.ts`
| Case | Expect |
|---|---|
| `normalizeNumber(' inv 3381 ')` | `INV3381`; null/empty → null; longer than 64 → null |

## 2. Store contracts

### `server/src/repositories/__tests__/store-contract-invoice-copies.ts` (+ `store-memory-invoice-copies.test.ts`, `store-prisma-invoice-copies.test.ts`)
| AC / D | Case | Expect |
|---|---|---|
| AC1 | `ensureAddress` twice (and concurrently on Prisma) | One ON row; both calls return it |
| AC1 | `setEnabled(false)` then `(true)` | OFF then ON; `changed` true each time, false on a repeat; turning on sets `ownerUserId` to the actor |
| AC1 | `replace` | Old row REPLACED with `replacedAt`; new row ON; `liveAddress` returns the new one; the old local part still found by `addressByLocalPart` with status REPLACED |
| AC1 | `replace` with no live row | `not_found` |
| AC1 | Insert a second live row directly | Refused by the partial unique index (Prisma) / the memory store's equivalent check |
| AC5 | `startEmail` twice with the same (addressId, dedupeKey) | Second answers `exists` with the first row |
| AC5 | Rows with `dedupeKey` NULL (DUPLICATE, NOT_ACCEPTED) | Any number allowed |
| AC2 | `file` with room for all | Items TO_REVIEW, `source EMAIL`, `readStatus PENDING`, `copyEmailId`, scan PENDING with the generation; usage SCAN/INVOICE per item keyed `income-invoice:<id>`; row FILED with `itemCount` |
| AC5, D10 | `file` with room for one of two | Nothing written: `plan_limit` with `used`, `cap`; no items, no usage, row still RECEIVED |
| D10 | `file` on a row already FILED (`from: ['RECEIVED']`) | `not_open`; nothing written |
| D11 | `fileUnread` | One TO_REVIEW item, `readStatus FAILED`, `readFailReason no_attachment`; **no** usage; row NO_ATTACHMENT |
| D12 | `recent` | Newest first, ≤ limit, only the profile's, only since `since`, items with their status, number, discardReason, duplicateOf |
| D8 | `countSince` | Counts rows of that address since the time, any outcome |
| D10 | `listHeld` / `listHeldExpired` / `listStuck` / `deleteRowsBefore` | Same contracts as `inboundEmails`' (scope by subjectKey, oldest first, limit); deleting a row sets its items' `copyEmailId` NULL |
| — | Purge of the profile | Both tables' rows gone (cascade); `ownerUserId` anonymized on user purge |

### `server/src/repositories/__tests__/store-contract-income-invoices.ts` (extended)
| D | Case | Expect |
|---|---|---|
| D6 | `finishRead` DONE with a number | `readNumber` set, normalised; never moves `version` |
| D6 | `finishAiRead` filling a number the OCR left empty | `readNumber` set |
| D6 | `sameNumber(org, {docType, readNumber, excludeId})` | Live (TO_REVIEW, APPROVED) items of that type and number, oldest first; not other profiles', not DISCARDED, not the excluded id; a different doc type with the same number is not returned |
| D6 | `closeAsDuplicate` on an untouched EMAIL item | DISCARDED, `discardReason DUPLICATE`, `duplicateOf`, `purgeAfter`; true |
| D6 | `closeAsDuplicate` on an UPLOAD item, an edited item (`edited` set or version > 1), or one not To review | False; nothing written |
| D6 | `existingContentHashes` | Live items' hashes within the window only |

## 3. Routes and pipeline (server)

### `server/src/__tests__/routes-invoice-copies.test.ts` (settings API)
| AC / D | Case | Expect |
|---|---|---|
| D16 | `INVOICE_COPIES` off | Every route 404; `/v1/me` has no `invoice_copies` |
| D9 | On, no `invoice_inbox` grant (not for-all) | 404 |
| D9 | On, `INVOICE_INBOX_FOR_ALL` | Opens without a grant |
| AC1 | First GET by the owner | 200 with `inv-…@mtb3a.cloud`, `enabled: true`; audit `invoice_copies.created`; a second GET returns the same address |
| AC1 | GET by a co-owner | The same address (one per profile) |
| AC1 | Personal profile / firm / Malafat firm | 403 `PROFILE_KIND_NOT_ALLOWED` |
| — | Accountant session on a client's profile | Refused (accountant exclusion) |
| — | Read-only person, no address yet | 200 `address: null`; nothing created |
| AC1 | `PUT /enabled {false}` then `{false}` | OFF; one `invoice_copies.turned_off` audit only |
| AC1 | `PUT /enabled` with no address | 409 `NO_ADDRESS` |
| AC1 | `POST /replace` | New address, `enabled: true`; old local part now REPLACED; audit `invoice_copies.replaced {fromId,toId}`; the same Idempotency-Key replays the same answer |
| D14 | Sixth replace in a day | 429 with `Retry-After` |
| — | Read-only writer of record | PUT/POST 403 `READ_ONLY_PROFILE` |
| D12 | `GET /emails` | ≤20, last 30 days, outcome codes mapped (`reading`, `to_review`, `duplicate` (incl. FILED whose items were all closed as duplicates), `no_attachment`, `held` with `heldUntil`, `not_added`, `not_accepted` with `subject: null`); never the word "filed" |
| AC7 | OpenAPI | The four routes and the webhook's 410 are in `openapi.yaml` (`openapi:check`); audit metadata holds ids only (no address, subject or document text) |

### `server/src/__tests__/routes-invoice-copies-inbound.test.ts` (webhook, job, pipeline)
| AC / QA | Case | Expect |
|---|---|---|
| QA1, AC2 | One tax-invoice PDF to an ON address | 202; after drain: one TO_REVIEW item `source: 'email'`, read DONE, `docType TAX_INVOICE`, suggestion `add` (Owed); one scan counted; audit `income_invoice.emailed`; the email row FILED; the kept original and the quarantine deleted |
| QA2 | Two PDFs in one message | Two items, two scans, one row with `itemCount: 2` |
| AC2 | A PDF, a JPEG, a 10 KB logo PNG and a `.docx` | Two items; `ignoredCount: 2` |
| AC5 | 11 PDFs | 10 items, `ignoredCount: 1` |
| AC5 | A 12 MB PDF only | No item; row NO_ATTACHMENT with `ignoredCount: 1` |
| AC2 | Invoices inside a forwarded `message/rfc822` | Filed like outer ones |
| QA3, AC3 | A bill issued by another business to this profile (its registration number in the bill-to block) | Item To review with `billToYou: true` and suggestion `move_to_receipts`; never `add` |
| QA4, AC1, D5 | Address OFF | Webhook 410 `ADDRESS_NOT_ACCEPTING`; nothing in storage; nothing queued; no row |
| D5 | Address REPLACED; an `inv-…` local part never issued | 410 the same way |
| D5 | Address switched off after the webhook, before the job | Job outcome `turned_off`; nothing stored; quarantine deleted |
| D16 | `INVOICE_COPIES` off, `EMAIL_RECEIPTS` on | A copies address 410; receipts@ mail files as before |
| D2 | `EMAIL_RECEIPTS` off, `INVOICE_COPIES` on | Webhook mounted; a receipts@ email files nothing (receipts door closed: `unknown_sender door_closed`); a copies email files |
| D2 | receipts@ mail with copies on | Goes to `processInbound` only; no `invoice_copy_emails` row |
| D9 | Owner lost the `invoice_inbox` grant | Counted `inbox_closed`; nothing stored |
| D9 | Profile switched to Personal | Counted; nothing stored |
| D9 | `ownerUserId` no longer a co-owner | The profile owner's grant decides |
| D7, AC5 | DMARC fail under `p=reject` (fixture `forged-from-unaligned-dkim.eml` with a reject policy in `dns.json`) | Row NOT_ACCEPTED with `subject: null`; no item; no scan |
| D7 | No Cloudflare verdict | Counted `refused`; no row |
| D8 | 501st email in 24 h on one address | Counted `flood`; no row |
| D6, AC4 | The same Message-ID twice | One row FILED, second DUPLICATE (dedupeKey NULL); items once |
| D6, AC4 | The same PDF bytes in two emails | Second email: row DUPLICATE, no item, no second scan |
| QA6, AC4 | The same number in two different PDFs, read in order | The second item DISCARDED `discardReason DUPLICATE`, `duplicateOf` the first; audit `income_invoice.closed_duplicate`; `GET /emails` shows the second email `duplicate`; To review counts one |
| AC4 | The same number, the later read finishing first | The newer item is closed when the older one's read ends; the older stays To review |
| AC4 | The same number, but the earlier is an UPLOAD the person edited | The emailed one is closed (the earlier is live); the edited upload is never closed |
| AC4 | The same number on a tax invoice and on a receipt | Neither closed (different types) |
| AC4 | The same number as a live MUT-647 link | The emailed item closed as duplicate |
| AC4 | The earlier item was discarded by the person | Not a duplicate; the new one stays |
| QA7, D11 | No attachment, text body | One item, read FAILED `no_attachment`, **no** scan counted, never sent to OCR; row NO_ATTACHMENT; the item's file is the rendered body PDF |
| D11 | No attachment and an empty body | Row NO_ATTACHMENT; no item |
| AC5, D10 | Scan cap reached | Row OVER_CAP with `heldUntil` +31 d; kept original exists; no item; one `invoice-copies-held` mail to the payer; a second held email the same month sends none |
| D10 | Upkeep after room returns (new month / plan change) | Held email files oldest first, stops at the cap; FILED; original deleted |
| D10 | Upkeep past 31 days | EXPIRED; original deleted; `GET /emails` `not_added` |
| D10 | A RECEIVED row stuck 15 min | Refiled from its kept original by the upkeep, once |
| D12 | Upkeep, rows older than 30 days | Deleted; their items keep `copyEmailId` NULL |
| D13 | Owner opted into AI reads; OCR misses the number | The AI phase runs for the emailed item (uploader = owner) |
| AC5 | Log lines | `invoice_copy_received` with codes and counts only (no address, subject, filename); no `receipt_email_received` line for copies mail |
| — | Storage write fails mid-intake | Job answers 503 (retry); written files removed; row stays RECEIVED |
| — | dev-inbound `?to=` OFF address | 410; ON address files with `trustFrom`; production config never mounts it |

### Other server tests (extended)
- `server/src/__tests__/routes-income-invoices.test.ts`: an emailed item serialises `source: 'email'`; `readFailReason: 'no_attachment'` passes the schema; the sweep (no body) also runs the copies upkeep and reports its counts.
- `server/src/__tests__/routes-receipt-email-inbound.test.ts`: unchanged receipts behaviour with copies on (regression).
- `server/src/repositories/__tests__/prisma-account-purge-catalog.test.ts` and `prisma-purge-tables.test.ts`: pass with the two tables listed.
- `server/src/repositories/__tests__/prisma-records-export-columns.test.ts`: the new columns classified.
- `server/src/__tests__/config.test.ts` (or the existing config test file): `INVOICE_COPIES` without `INVOICE_INBOX` refused at startup.
- Me route test: `invoice_copies` appears only with `invoice_inbox` and the flag.

## 4. Worker and Terraform

### `server/infrastructure/frontdoor/worker/inbound-mail.test.mjs`
| Case | Expect |
|---|---|
| `receipts@mtb3a.cloud` | Posted to the API (unchanged) |
| `inv-7k2m9q4xwd3p@mtb3a.cloud` | Posted to the API |
| `nobody@mtb3a.cloud`, `inv-SHORT@…`, `inv-…@other.domain` | `setReject('550 5.1.1 …')`, no fetch |
| API 410 | `setReject('550 5.1.1 …')`, returns `'rejected'` |
| API other 4xx | Accepted and dropped (unchanged) |
| API 5xx | Throws (temporary failure, unchanged) |

### `server/infrastructure/terraform/tests/invoice_copies.tftest.hcl`
| Case | Expect |
|---|---|
| Defaults | No `INVOICE_COPIES` env; `INBOUND_HMAC_SECRET` mounted only per `email_receipts` |
| `invoice_copies = true`, inbox on, `email_receipts = false` | `INVOICE_COPIES=true`; secret mounted |
| `invoice_copies = true`, inbox off | Precondition fails |
| `email_receipts.tftest.hcl` | Still passes (mount condition widened, not changed for receipts) |

## 5. Portal

### `src/hosted/data/__tests__/invoiceCopiesQueries.test.tsx`
- No `invoice_copies` in features → no request. GET → data; PUT toggles and invalidates GET and emails; replace sends an Idempotency-Key and replaces the cached address; 409/429 surface as errors the drawer shows.

### `src/hosted/components/invoices/__tests__/InvoiceCopiesRow.test.tsx`
- Shows «عنوان النسخ» and the address in an LTR span inside RTL; Copy writes the clipboard, announces «تم النسخ» politely, sends `invoice_copies_address_copied {surface:'row'}`; off shows «عنوان النسخ · متوقف» without Copy; pressing the row sets `?copies=1`; nothing renders without the feature.

### `src/hosted/components/invoices/__tests__/InvoiceCopiesDrawer.test.tsx`
- Address with Copy; the switch calls PUT and reflects the answer; Replace asks to confirm with the one line, sends POST on confirm, nothing on cancel, shows the new address; read-only: switch and Replace inert; Recent emails: one row per outcome code with its chip and label (ar, en, he), "+1" for two items, a row with items opens `?invoice=<first id>`; empty «لا رسائل بعد»; the date via `formatDay` (Levantine months).

### Page and setup tests (extended)
- `src/hosted/pages/__tests__/IncomeInvoices.test.tsx`: the row sits above the drop strip when the feature is on, and is absent when off; `?copies=1` opens the drawer; an emailed item with `readFailReason: 'no_attachment'` shows «لا مرفق في الرسالة».
- `src/hosted/pages/invoicing/__tests__/` (MUT-1296's `IssuesElsewhereSection` test): the «عنوان النسخ» row shows only with MUT-1296's switch on and the feature, linking to `/p/<id>/owed/invoices?copies=1`.
- i18n parity test: every `hosted.invoiceCopies.*` key in ar, en and he.
- `scripts/__tests__/analytics-taxonomy.test.ts`: the two new events in `docs/analytics/events.json`.

## 6. Phone (`mutaba3a-flutter/mutaba3a`)

- `test/data/repositories/invoice_copies_repository_test.dart`: the four calls, error mapping (404 → off, 409 `NO_ADDRESS`, 429).
- `test/domain/models/invoice_copies_test.dart`: JSON round-trip; unknown outcome → a safe default.
- `test/presentation/widgets/address_copy_button_test.dart`: copies, haptic, «تم النسخ» for 2 s then back; `onCopied` called; `ReceiptEmailCopyButton` still sends `receiptEmailAddressCopied` (regression).
- `test/presentation/screens/invoices/invoice_copies_row_test.dart`: shown only with `invoice_copies`; LTR address in RTL; Copy; off text; tap pushes the copies screen.
- `test/presentation/screens/invoices/invoice_copies_screen_test.dart`: switch → PUT; Replace → confirm → POST → new address; read-only inert; Recent emails chips per outcome in ar, en, he; a row with items opens the review sheet; iPad width cap.
- `test/presentation/screens/invoices/invoices_screen_test.dart` (extended): the row sits above the segments.
- `test/presentation/screens/settings/invoicing/` (MUT-1296's `issues_elsewhere_section` test): the row under the switch, pushing the copies screen.
- l10n: the arb parity test covers the new keys.

## 7. Release QA

- Portal: `qa/features/portal/invoices.yaml` features `copies-row`, `copies-drawer`, `copies-arrive`; `qa/specs/portal/invoices.spec.ts` one `test` each, tagged `@portal.invoices.<id>`, every action in `step(...)`; the in-memory API (`qa/support/incomeInvoicesApi.ts`) serves the copies routes and seeds emailed items. Run each once until it passes (`release-qa run --attach --only <id>`).
- iOS: `ios.invoice-inbox.inbox` gains `integration_test/qa/invoice_inbox_copies_scenario.dart` and `invoice_inbox_copies_off_scenario.dart` (in `invoice_inbox_inbox_test.dart`'s `qaFlow`), seeding mail through `seedInvoiceCopy` → `POST /admin/v1/dev-inbound?to=…` on the local API (`INVOICE_COPIES=true` in `qa/scripts/local-api.sh`). Run on "QA iPhone" (`release-qa release --only ios.invoice-inbox.inbox`, `--wait` for the shared device).
- `release-qa lint` clean in both repos.

## TDD order

1. Pure rules (§1) → `copies-address.ts`, `copies-sender.ts`, `normalizeNumber`.
2. Store contracts (§2) → migration, ports, memory, Prisma.
3. Settings routes (§3 first table) → `routes/invoice-copies.ts`, me feature, config.
4. Webhook and job (§3 second table, top half: address, door, sender, split, file, holds) → `invoice-copies.ts`, `email-intake.ts`, webhook/job edits, dev-inbound.
5. Duplicate number (§3 AC4 rows, §2 extended rows) → `job.ts` step.
6. Worker and Terraform (§4).
7. Portal (§5), then its QA features (§7).
8. Phone (§6), then its QA scenarios (§7).
9. Full suites; knowledge files.
