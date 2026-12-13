# MUT-1586 Document history: log and internal notes — Shape

epic-ops planner, 2026-12-13. Basel's epic text stays on the ticket; this is the Shape added below it.

## What exists today (read in code on mac-main da6af6842)

- **The log's data is already served.** MUT-1641 (Done, api-v0.31.0) added `GET /v1/issued-documents/{documentId}/events`
  (`server/src/issuing/document-events.ts`, `documentEventsOf`; store port `issuing.documentEvents`, Prisma and memory
  stores, so local mode has it). Kinds: ISSUED, SENT (channel EMAIL/SMS, `to`), SEND_FAILED, BOUNCED, SHARED,
  DOWNLOADED (copyIndex 0 = the original), PAYMENT, PAYMENT_REVERSED, CREDITED, CANCELLED. Each has time and
  `actorUserId`. Accountants get `to: null`. It is read from insert-only rows; there is no log table.
- **Gaps against "every state change, with time and user":**
  1. Write-offs (MUT-1662) change the document's Owed but are not entries. They live in mutable columns on `receivables`
     (`writtenOffMinor/On/At`, no user); the insert-only record with the user is the audit trail
     (`receivable.written_off`, `receivable.write_off_undone`, actor, time).
  2. Entries carry a user id, not a name. The pattern to reuse is `displayNameOf` (`server/src/accountants/grants.ts`).
  3. Copy entries don't say which mark the paper carried (original or copy), though `copyLabel(copyIndex)` decides it.
- **No screen reads the log.** Portal `IssuedDocumentPage` (`src/hosted/pages/views/IssuedDocuments.tsx`, also inside the
  list's panel, MUT-1593) and phone `issued_document_page.dart` / `issued_document_screen.dart` show status, facts and the
  action bar (MUT-1584 layout B), nothing of the history. MUT-1584 rejected a timeline layout because it "overlaps the
  document log (MUT-1586)", so the page has room reserved for this.
- **Internal notes don't exist.** `IssuedDocument.notes` is the **printed** note (`notesBlock` in `pdf/look.ts`, label
  «ملاحظات» / «הערות» / Notes). Issued documents are immutable, so internal notes need their own rows.
- **Reprints are already marked** (ADR-261, MUT-640): `POST …/pdf` records a copy; the first produced copy prints "מקור"
  (original), every later one "העתק" (copy); `GET …/pdf` is an unrecorded view copy that reads "העתק"; the zip and archive
  use kept originals or signed copies and never produce a counted copy (ADR at line 8513). Instruction 18B signing is in
  place. What is open is only the accountant's confirmation of the rule and its wording (MUT-1600).

## Problem

After a document is issued, nothing in MTB3A tells the person what happened to it: whether it went out and to which
address, whether the send bounced, who recorded the payment, whether a copy was printed, who wrote off the rest. The
facts are stored (MUT-1641) but no screen shows them. And what people decide about a document ("customer asked to pay in
two parts", "accountant: re-issue in January") lives in WhatsApp or their heads, because the only note field prints on
the document.

## For whom

- The owner or bookkeeper of a business profile that issues documents: at the desk (portal) when a customer disputes a
  document, on the phone when a customer calls ("did you send it?").
- Co-owners and team members (MUT-959): who did what, without asking each other.
- The accountant with access to the client's books: reads the history (no recipient addresses, M6) and, pending Basel,
  reads and adds notes.

## Jobs

- When a customer says "I never got it", I want to see when and to which address it went and whether it bounced, so I
  can answer on the call and send it again.
- When a payment looks wrong, I want to see who recorded it and when, so I ask the right person.
- When something is agreed about a document, I want to write it on the document, so it is there next time anyone opens it
  and never reaches the customer.
- When the accountant reviews my documents, I want them to see the same history and notes, so they don't ask me.

## Success

- Customers' "did you send it" questions answered from the page: the history opens and the person then sends again
  (`document_history_opened` followed by `issued_document_action{action: send_again}` in the same session).
- Notes written on documents: `document_note_added` per active issuing profile per month.
- Zero notes text in any PDF, share page, email or zip (tests, not analytics).
- No usage data today: Basel is the only real user (memory: no payers yet). The numbers above are what to watch after
  release, not a baseline.

PostHog events (to `docs/analytics/events.json` in the server tickets, emitted by portal and phone):
`document_history_opened {doc_type, from: page|panel, surface}`,
`document_note_added {doc_type, length_bucket, by: owner|member|accountant, surface}`,
`document_note_edited {surface}`, `document_note_deleted {surface}`. No event carries note text, names, numbers or amounts.

## v1 scope

1. Server, log: write-off and undo entries (from the audit trail), the actor's display name on every entry, and the
   paper's mark (original or copy) on copy entries.
2. Server, notes: internal notes per issued document (add, edit own, delete own), with author and time, kept and deleted
   with the document (7 years, retention rules), structurally absent from every PDF, share page, email, SMS, zip and the
   uniform file; included in the person's own data download.
3. Portal: history and notes on the document page and in the list's panel.
4. Phone: the same on `issued_document_page.dart` (iPhone, iPad split).
5. Spike (MUT-1600): the accountant confirms the copy rule; a build ticket only if the answer differs from what ships.

## Later

- Notes on other records (expenses, supplier bills, Owed without a document, clients).
- "Opened by the customer" entries (needs a tracked share link or email open tracking; privacy review first).
- Search the documents list by note text.
- Mentions or notifications on notes (MUT-1561 inquiries is the accountant↔client conversation; notes stay internal).
- A profile-wide activity feed.

## Out of scope

- The printed note (`IssuedDocument.notes`) stays as it is.
- Accountant↔client conversation about a document: MUT-1561 (thread kinds, ADR-470), not notes.
- Malafat firm documents through Malafat's UI (Malafat stores nothing; the MTB3A screens show notes for those documents too).

## Risks

1. **Leaking a note to the customer** is the one failure that matters. Mitigation: notes live in their own table that the
   PDF view model, the share payload, send, send-batch, zip and uniform-file code never read; a source-scan test fails if
   any of those modules imports the notes repository, plus content tests on the rendered PDF.
2. Audit rows as a log source: the audit trail must keep write-off rows as long as the document (7 years). Audit rows are
   never deleted for an organization today (smoke.ts note), only per-person terms rows; the plan adds a test pinning that
   write-off rows survive.
3. Names of former members: `displayNameOf` returns null once an account is deleted; entries then read "Former member"
   (copy deck), never an id.
4. Accountant permissions: grants hold `issuing:read` only. Letting an accountant add notes needs an allow-list entry
   (like `ACCOUNTANT_READ_POSTS`), which is a permission change: Build opus on MUT-1599.

## Product questions (recommended answer first; *pending Basel* in the inbox)

- **Q1 Who sees and writes notes.** Everyone who can open the document in MTB3A (owner, co-owners, members with issuing,
  the accountant with access) reads and adds notes; each note shows its author and time; never the customer.
  *Alternative:* team only, the accountant neither sees nor adds.
- **Q2 Changing a note.** The author edits or deletes their own note (an edited note says "edited"); nobody else changes
  it. *Alternative:* notes are permanent once saved.
- **Q3 Downloads and prints in the history.** Show them, with "original" or "copy": it answers "was this printed before"
  and makes the copy rule visible. *Alternative:* show only sends, payments, credits, cancellations and write-offs.
- **Q4 Layout.** Three wireframe alternatives (pick item).

## Technical decisions (planner, RULES §3)

- T1 No log table: extend `documentEventsOf` with WRITTEN_OFF and WRITE_OFF_UNDONE read from `audit_events` for the
  document's own Owed (`entityType 'receivable'`, `entityId = document.receivableId`), insert-only with actor and time.
  Payment requests and documents that don't own their Owed get none (their Owed's write-off belongs to the document that
  owns it). ADR amends the MUT-1641 ADR: "read from insert-only rows, including the audit trail for mutable facts".
- T2 Names: the route resolves `actor {id, name}` in one batched user read per request; null name → "Former member";
  null actor → system (e.g. a bounce reported by the provider keeps the sender as actor, so this is rare).
- T3 Copy mark: `copyMark: ORIGINAL | COPY` on SENT, SHARED and DOWNLOADED from `copyLabel(copyIndex)`.
- T4 Notes table `issued_document_notes` (id, organizationId, documentId, body ≤ 2000 chars plain text, createdByUserId,
  createdAt, editedAt?, deletedAt?). Soft delete hides it everywhere; rows go with the document at retention purge.
- T5 Notes are not log entries on the server; the clients merge them into the history only if the picked layout does so.
- T6 Flags: none. Every server change is additive; each surface ships its UI when it lands.
