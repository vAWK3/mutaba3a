# Accountant desk v2: what the desk shows, and acting for a client (MUT-762 follow-up)

Status: **Part A decided, B and D proposed, C awaiting Basel** (2026-11-30). Nothing here is built.

## Findings that start this (code read, 2026-11-30)

1. **Issued invoices.** The server already lets an accountant read them: `issuing` is in `ACCOUNTANT_DOMAINS` (`server/src/auth/writability.ts`), so `GET /v1/issued-documents` passes `issuing:read`. ADR-245's text lists no issuing scope, so it is stale. **No portal screen shows them**: the client book (`ClientBookPage`) has entries and receipts only. The accountant cannot see a client's issued invoices anywhere today.
2. **Writes.** ADR-245 decision 3 refuses every non-GET for an accountant (403 `ACCOUNTANT_READ_ONLY`). Recording or correcting expenses, VAT-claim marking and issuing for a client all need that overridden.
3. **Desk row today:** client, owner and profile, state (customers the accountant created), VAT period badge, entries this month, last activity, next action.

## Part A: the desk table (decided with Basel, 2026-11-30; wireframes shown, triage table on desktop, one line per client on phone)

Sorted by urgency, never by name: late or due-soon VAT first, then waiting-on-client, then the rest. A red or amber edge marks who needs the accountant; clear clients fade. Zeros are a dot.

| Column | Shows | Source |
|---|---|---|
| Client | name; owner underneath where it differs | have |
| Contact | email; phone when set | email: the owner's account email (**new on the row**); phone: Part D |
| Last filed | "Filed Oct 2026": the latest period the accountant confirmed as filed; "None yet" otherwise | have (`/v1/clients/vat-periods`, latest `CONFIRMED`) |
| Status | one of three words (below), with the due day beside the first | have, regrouped |
| Invoices | count of every document in the client's invoices since the last filed period, however it got there (issued here or recorded) | **new** count on `/v1/clients` |
| Receipts | the same for receipts, with "3 can't claim" under it when some have no allocation number or VAT fields | **new** counts |

**Status, three states** (the server's four collapse to three; `MORE_NEEDED` is shown as the first with a "more needed" mark):
1. *Waiting for documents*: `OPEN`, `MORE_NEEDED`.
2. *Client sent everything*: `CLIENT_DONE`.
3. *Filed*: `CONFIRMED` (the accountant's own confirmation; the system files nothing with the Tax Authority).

**Filters (chips with counts):** by how the client files: Monthly, Bi-monthly, Annual (`MONTHLY`, `BIMONTHLY`, `YEARLY`; `NONE` shows under All only); and by status. They combine. A filter never outlives the chips that set it.

**"Since last period"** = since the end of the last filed period; with none, since the book began. Open question for Basel: "invoices" is read as sales documents (income side) and "receipts" as purchase documents (expense side); confirm.

**Phone layout:** one line per client: name, the one most urgent pill, and "3 invoices · 12 receipts" underneath. Contact opens from a tap on the row.

**Arabic first:** the table mirrors; numbers stay right-aligned in the reading direction's end column.

## Part B: read an issued invoice (small, still read-only)

An "Invoices" part in the client book beside Entries: the list from `GET /v1/issued-documents`, one row opens the document. Add `ACCOUNTANT_ACCESS`-style tests that the scope is held and cancel/issue stay refused. Amend ADR-245's scope list to match the code.

## Part C: acting for a client (needs an ADR; **Basel's decision first**)

Wanted: record or correct expenses from receipts, mark which receipts count for VAT, issue invoices for non-technical clients.

Questions that decide the design, with a recommendation each:
1. **Who authorises a write?** Recommend a second, owner-granted level on the grant: `READ` (today) or `PREPARE` (expenses and receipts) or `ISSUE` (also invoices). The owner chooses when inviting, or the accountant requests and the owner approves. Never implicit from the role.
2. **Who is the writer of record?** Every row an accountant writes carries `createdByUserId` = the accountant and shows "added by {accountant}" to the owner. Audit rows `accountant.recorded`, `accountant.issued`.
3. **Issuing is legal.** An invoice carries the client's tax identity and, in Israel, allocation numbers from the Tax Authority connection (epic MUT-566). Issuing on behalf needs the client's own connection and two-step sign-in rules (ADR on issuing, `requiredForIssuing`). Recommend PREPARE first (phase C1), ISSUE later (C2) after a legal read on agency.
4. **Billing.** Whose plan covers the writes: the client's. The accountant plan stays about the number of books.
5. **Phone.** Same levels, same screens later.

Phases: A and B now (no ADR change); C1 PREPARE (ADR-371 overriding ADR-245 decision 3 for `expenses`, `attachments`); C2 ISSUE.

## Part D: phone numbers

A place to set a phone number, in two spots:
1. **The person's own phone** (You page, "Phone"): optional, stored on the user (`users.phone`, nullable, digits and a leading plus; no verification yet). Shown to an accountant only where a grant is active.
2. **The accountant's note for a client** on the desk row's drawer: used when the client has not set their own. Stored on the grant (`accountant_grants.contactPhone`), seen by the accountant only, never by the owner. The desk shows the client's own phone first.

Personal data: not logged, not in analytics, erased with the account, included in the owner's records export. API: additive `phone` on `/v1/me` user and `PATCH /v1/me`, `contactPhone` on the client row and `PATCH /v1/clients/{profileId}`; contract bump. Phone app gets the same field.

## Part E: the phone app and iPad (Flutter; phone = variation 1 Master and detail, iPad = variation 3 Table and inspector, chosen by Basel 2026-12-02)

Wireframes: Flutter repo `docs/spikes/accountant-desk-ipad-phone-wireframes.html`. Same rules as the portal (urgency order, three statuses, filing and status chips, counts since last filed, Contact, no totals). This overrides the 2026-11-29 decision that accountant iPad work waits for demand (MUT-976): accountants are in scope for iPad now, as the desktop's table with an inspector.

- **Phone, two screens.** *List*: the one-line triage rows (edge, name, "N invoices · N receipts (· N can't claim)", the urgent pill) under the filing and status chips. *Client page* (push): contact with Email and Call (Add phone when none; the accountant's note via `PATCH /v1/clients/{profileId}`), the status line with the existing period action (Ask for more / Confirm filed through the VAT review route), three count tiles, and Entries | Invoices tabs (Invoices read-only, hidden when the owner lacks invoicing).
- **iPad landscape (width >= 700pt): Table and inspector.** The desktop triage table (Client, Contact, Last filed, Status, Invoices, Receipts, same urgency order and chips) fills the width, with a trailing inspector (about 230pt) for the selected row: contact with Email and Call, the status line and period action, the count tiles, and Open book and Invoices. The first urgent client is selected on open; selection survives filter changes.
- **iPad portrait: the same table**, without Contact and Last filed; selecting a row opens the inspector as a bottom sheet (name, status pill, contact, Email, Call, Open book). Open book pushes the client page (the phone's client page, full width).
- **Phone and iPad share one client page** (Entries | Invoices, counts, contact, period action); only the list and the selection chrome differ by width.
- **Right to left.** Every edge, slide-over and chevron follows the reading direction.
- **Data.** The same `GET /v1/clients` desk fields (API 1.231.0-mut762) and `GET /v1/clients/vat-periods`; no new API.
- **Scope.** Edit, issue and any write for a client stay Part C.

## QA scenarios (Phase 5, for A, B and D)

- *Desk is ordered by urgency*: with clients in all three states, the late or waiting ones come first and clear ones fade.
- *Filter by filing period*: Monthly keeps only monthly clients; combined with a status chip it narrows further.
- *Counts*: a client with invoices and receipts since the last filed period shows both counts; filing the period resets them.
- *Contact*: email shows; a phone set by the client shows; with none, the accountant adds one and the desk shows it.
- *Phone and iPad (iOS)*: the desk lists clients by urgency; a tap opens the client page with Call and Email and the counts; on iPad landscape a row selects into the inspector beside the table, on portrait into a bottom sheet; Open book opens the client page; Invoices is read-only.
- *Invoices in the book*: open a client's Invoices, see the issued documents, open one; there is no issue or cancel control.

## Impact

New server aggregates on `/v1/clients` (additive, contract bump), portal desk columns and chips, one new client-book part. i18n ar and en (and the portal's third language). No migration for A and B. No cost beyond two counts per client on a list the accountant opens (index on review state and allocation flag to check).
