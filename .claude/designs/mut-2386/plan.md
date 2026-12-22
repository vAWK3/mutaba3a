# MUT-2386 / 2387 / 2388: "Show without document" on Income and Expenses

Epic MUT-2025. Decided by Basel, 2026-12-22: document-first stays the default (ADR-497 D1/D9, ADR-603, ADR-622 stand); a switch, off by default and remembered per profile on the device, mixes undocumented records into the same list by date, each marked. The layout waits for his wireframe pick; everything in section 1 does not.

## 1. MUT-2386 server (Build: sonnet, size S)

### Expenses: no new read
`GET /v1/expenses` without `receipt` already returns every expense, and on a business profile each row carries `backing.awaiting`: `NEEDS_RECEIPT` or `WITHOUT_RECEIPT` (marked "no receipt"), null when proven or rejected. That is acceptance criterion 1. Pin it with route tests; add no second field.
- A client marks a row only when `backing.documents` is empty. A row with a tax invoice alone (awaiting NEEDS_RECEIPT, ADR-620) is listed today without a mark and stays so.
- A rejected expense with no receipt keeps its Rejected word, no second mark.

### Income: `GET /v1/income/amounts`
New read, own route file `server/src/routes/income-amounts.ts`, mounted before the income routes (as `income-without-document.ts` is, so the word is never read as an id). Session security and `issuing:read`, `issuingProfileOf(store, c, 'read')`: 404 with invoicing off or on a personal profile.

Query: `state` (`unpaid` | `overdue` | `paid`), `customerId`, `currency`, `from`, `to`, `q`, the amount range, `count=only`, `limit`, `cursor`, each meaning what it means on `GET /v1/issued-documents`. Newest first only.

Items are a union:
- `{ source: 'document', document }`: exactly the item `GET /v1/issued-documents?billing=true` returns, `paidBy` included. Share the serialization; don't copy it.
- `{ source: 'owed' | 'received', id, number, title, customerId, client, date, dueDate, overdue, amount, left, currency, state: TO_COLLECT | PARTLY_COLLECTED | COLLECTED, mark: TO_ISSUE | TO_ATTACH | WITHOUT_DOCUMENT }`.

### The rule (pure: `server/src/income/undocumented-amounts.ts`)
Money is shown once: every allocation is counted with its Owed, so a payment is a row only for what it has not allocated.
- **Undocumented Owed**: live, `origin` not ISSUED_DOCUMENT, no tax invoice or invoice-receipt, no live payment request, no outside invoice attached.
  - `undocPaid` = live allocations to it from payments that are themselves undocumented (no document, no outside invoice, share not in `documentedShares`).
  - `open` = gross - credited - paid - written off. Check where a write-off (ADR-537) is stored; it must never be in the amount.
  - `amount` = `open + undocPaid`; 0 is no row (the documents that proved it are already rows). `open = 0` is COLLECTED; `open > 0` with `undocPaid > 0` is PARTLY_COLLECTED with `left = open`; else TO_COLLECT. Date: `postingDate`.
- **Undocumented Received**: posted, no document, no outside invoice. `amount` = its amount minus every live allocation; 0 is no row. COLLECTED. Date: `receivedOn`.
- **Mark**: WITHOUT_DOCUMENT when marked not for invoice, or when no document is due for it (`documentsDue`); else TO_ISSUE, or TO_ATTACH while the profile issues elsewhere. Reuse `documentsDue` / MUT-2027's `awaiting`; write no second due rule.
- `state`: unpaid = TO_COLLECT and PARTLY_COLLECTED; overdue = unpaid past its due date in the profile's day; paid = COLLECTED.

### Paging
Two ordered sources merged: the issued list on its own keyset, and the undocumented rows from `store.issuing.dueInputs` (read whole, as the Without document bucket already does). Order: date descending, documents before entries on the same day, then each source's own order. The cursor carries a position per source, opaque. Read `limit + 1` of each, merge, keep `limit`, advance only the source a kept row came from.

### Export
`/v1/list-exports` for documents takes `undocumented=with` and reads `/v1/income/amounts`; for expenses, dropping `receipt=with` must give the marked rows. Both get a mark column only when switched on; without it the file is byte for byte today's.

### Accountants (ADR-258, ADR-497, ADR-512)
Plain read grants still get no expense without a receipt. Income amounts are money, readable under the grant like the bucket. Add the route to the accountant matrix and test both grants.

### Analytics (contract minor bump, next free version)
`undocumented_shown_changed` (portal, ios, android): `page` income | expenses, `on` boolean. No amounts, names or counts. In this ticket, so the phone waits on nothing.

### Tests
Pure table: Owed open / partly / fully paid by undocumented money; 100 owed with a receipt for 40 gives an entry of 60 beside the 40 receipt; payment over a billed Owed gives no row; lump sum over two Owed plus a remainder; written off part and whole; credited; outside invoice on each side; not for invoice on each side; two currencies. Property test: for a mixed book, documents plus entries sum per currency to what is owed plus what was received, once. Route: paging across a tie day with `limit=1` equals one big page; every filter; personal 404; invoicing off 404; both accountant grants; memory and Postgres stores agree. Existing responses unchanged. OpenAPI regenerated, `src/hosted/api/schema.d.ts`, API minor bump. ADR: next free number at merge.

### Settled: a profile with invoicing off
Its Income is still the Owed and Received lists, which show every entry already. No switch there. The switch exists only where Income is the document-first list (`business_terms` and issuing set up), and on Expenses only on the document-first list.

## 2. MUT-2387 portal, MUT-2388 phone (Build: sonnet, size M each; after the pick)
- **Remembered**: one boolean per page and profile on the device, through the repo's existing device store. Never on the server, never in the URL.
- **On**: Income reads `/v1/income/amounts`; Expenses drops `receipt=with`. Off: today's queries, unchanged.
- **Each record once**: while on, the Without document / Without receipt closing row is hidden, since its records are in the list. Needs receipt and To issue stay reachable where they are today.
- **Marks** (glossary words): expenses Needs receipt / Without receipt; income To issue (To attach) / Without document. The ticket's "No receipt" is written **Without receipt**: the glossary replaced it. One mark per row; Overdue still wins the state cell.
- **Tap**: an undocumented expense opens the expense drawer or sheet at its receipt; an entry opens its Owed or Received drawer, which offers issue or attach.
- **To pay**: bills keep their rows and place. Undocumented expenses mix into the Paid rows by date.
- Only for people who see these lists today: not submitters, not the accountant desk, not the client page.
- **QA**: `portal.income-documents.show-without-document`, `portal.expenses-documents.show-without-document`, and scenarios added to the matching `ios.income` / `ios.expenses` features. Written with the build, run in the one QA pass before the release (Basel, 2026-12-19).
- **Store text (MUT-2039 leftover, goes with MUT-2388's branch, not uploaded):** in the phone repo, line 6 of the ios and android descriptions says payment requests / طلبات دفع / דרישות תשלום; the glossary word is transaction invoices / فواتير صفقة / חשבוניות עסקה. Recheck the store length limits. The Hebrew release notes' "להנפקה" is "להפקה"; leave notes of a release that already shipped.

## 3. Pick
Basel picked **layout A** on 2026-12-22: the switch stands in the open beside the existing control (the State control on Income, the All / To pay / Paid tabs on Expenses), on its own line on a phone. B and C are not built.

## 4. Wording leftovers in the apps (from the MUT-2039 check, 2026-12-22)
The glossary replaced Owed / Open with To collect / To pay; these strings still have the old words. The help guides already use the new ones.
- Cheque returned toasts. Portal (MUT-2387, `src/hosted/i18n/{en,ar,he}.json`, the cheque `bounce` / `return` toasts) and phone (MUT-2388, `chequeToastBounced`, `chequeToastReturned`): "owed again" / «مستحق من جديد» / «שוב בחוב» → to collect again / «للتحصيل من جديد» / «לגבייה שוב»; "Bill open again" / «الفاتورة مفتوحة من جديد» → "Bill to pay again" / «الفاتورة للدفع من جديد» / «החשבונית שוב לתשלום». Portal he `return` says «שוב לגבייה» for a bill you pay: wrong side, same fix.
- Phone `issueSetupBody` (ar): «بيانات المنشأة» → «بيانات المصلحة».
Check each against `docs/i18n/glossary.md` and run `npm run i18n:glossary`.

## 5. Merging
Basel, 2026-12-22: merge the MUT-2386, MUT-2387 and MUT-2388 branches into local `main` once their checks pass, before recorded QA. QA is owed before the next release (`qa-owed`). No deploy, no release.
