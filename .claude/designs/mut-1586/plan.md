# MUT-1586 plan: tickets and technical plans

epic-ops planner, 2026-12-13. The tickets are the source of truth; this file mirrors them for the build branches.

Build order: **MUT-1598** (server log) and **MUT-1599** (server notes) run in parallel → **portal** (history + notes) and
**phone** (history + notes) after both, once Basel picks the layout. **MUT-1600** closes with a test and an ADR line.

| Ticket | Repo | Build | Size | Depends on | Waits for Basel |
|---|---|---|---|---|---|
| MUT-1598 Server: the document log completes (write-offs, names, original/copy) | mini-crm | sonnet | S | none | no |
| MUT-1599 Server: internal notes on issued documents | mini-crm | opus | M | none | Q1/Q2 (build to the recommendation) |
| MUT-1600 Copy mark rule confirmed: ADR line + test | mini-crm | sonnet | S | none | no (answered 2026-12-13) |
| MUT-1909 Portal: history and notes on the document page | mini-crm | sonnet | M | 1598, 1599 | no (A picked 2026-12-13) |
| MUT-1910 Phone: history and notes on the document page | mutaba3a-flutter | sonnet | M | 1598, 1599 | no (A picked 2026-12-13) |

---

## MUT-1598 Server: the document log completes (write-offs, names, original/copy)

**Goal.** `GET /v1/issued-documents/{id}/events` covers every state change with a readable user: write-off entries, the
actor's name, and the paper's mark. **Repo** mini-crm · **Surface** API (`server/`), local mode, `docs/analytics/events.json`.

### Acceptance criteria
1. Two new kinds, `WRITTEN_OFF {amount}` and `WRITE_OFF_UNDONE {amount, source: undo|payment}`, read from the audit trail
   (`receivable.written_off`, `receivable.write_off_undone`) of the document's own Owed (`document.receivableId`, a document
   that owns its Owed: 305 / 320 per settlement rules). Payment requests and linked documents get none. Ordered with the
   rest by time; rank after PAYMENT_REVERSED, before CREDITED.
2. **Basel, 2026-12-13 (overrides the earlier hiding of your own name): a person's own entries show "You" (ar «أنت», en "You", he «את/ה»).** Every entry therefore also gains `isSelf: boolean` (the caller did it) and the portal and phone print the "You" label for it, the name otherwise; a test covers it. Every entry gains `actor: {id, name} | null`. `name` is the user's display name (`displayNameOf` pattern, one batched
   read per request, no N+1); null when the account is gone. `actorUserId` stays for compatibility (deprecated in the
   description).
3. SENT, SHARED and DOWNLOADED gain `copyMark: ORIGINAL | COPY` from `copyLabel(copyIndex)`.
4. Accountants still get `to: null`; they do get names (the people working on the books).
5. Memory store (local mode) returns the same entries: the store contract `store-contract-issued-states.ts` gains a
   write-off → undo → write-off case and the copy marks.
6. A test pins that `receivable.written_off` rows are never deleted while the document is kept. Built: the purge removes a closed profile's audit rows with the profile (FK), after which the log is unreachable, so the pin is a source scan that the retention sweep and erasure never touch audit rows (builder deviation, see MUT-1598).
7. `events.json` gains the epic's events (emitters portal, ios, android; `surface` shared):
   `document_history_opened {doc_type, from: page|panel, surface}`,
   `document_note_added {doc_type, length_bucket: 1-50|51-200|201+, by: owner|member|accountant, surface}`,
   `document_note_edited {surface}`, `document_note_deleted {surface}`. No text, names, numbers or amounts. Contract minor bump.
8. OpenAPI (`IssuedDocumentEventsSchema`) and `schema.d.ts` regenerated, API minor bump; `openapi:check`.
9. ADR (numbered at merge): amends the MUT-1641 log ADR: the log reads insert-only rows, including the audit trail where
   the fact itself is a mutable column (write-offs).

**QA scenarios.** Server tests only (route, `document-events.test.ts`, store parity). User-visible flows are recorded by the
portal and phone tickets (`portal.income.document-history`, `ios.income.document-history`).

**Depends on** nothing. **Blocks** the portal and phone tickets. **Size** S · **Build** sonnet · **Flag** none (additive).

### Plan (technical)
- `server/src/issuing/document-events.ts`: add the two kinds to `DOCUMENT_EVENT_KINDS` (rank order as AC1), a
  `writeOffs: ReadonlyArray<{at, action: 'written_off'|'undone', actorUserId, amountMinor, source?}>` input on
  `DocumentEventFacts`, mapped in `documentEventsOf`. Keep it pure; unit tests in `__tests__/document-events.test.ts`.
- `server/src/repositories/prisma.ts` `documentEvents`: when `d.receivableId` and the doc owns its Owed (reuse the owner
  rule used by settlement; `docType !== 'PAYMENT_REQUEST'` and the Owed's origin is this document), read
  `auditEvent.findMany({where: {organizationId, entityType: 'receivable', entityId: d.receivableId, action: {in: [...]}}, orderBy: createdAt})`
  (index `[entityType, entityId]` exists). Amount from `metadata.amount` (a formatted Money object: parse back to minor
  with the existing Money helpers; if the metadata shape is a string, add `amountMinor` to new audit rows' metadata and
  fall back to parsing for old rows. The builder checks the shape first).
- `server/src/repositories/memory.ts` `documentEventsFor`: same from the memory audit list.
- Names: in the route, collect distinct actor ids, one `store.users.findMany(ids)` (add a batch read to the users port if
  missing), map to `displayName`. Serializer `serializeDocumentEvent(e, currency, hideRecipients, names)` adds `actor`
  and `copyMark`.
- Schemas: `IssuedDocumentEventSchema` in `server/src/schemas.ts`: `actor`, `copyMark`, new kinds, `source`.
- Tests: route test in `routes-issuing-states.test.ts` (write-off + undo appears with the right actor name; accountant
  sees names but no `to`); retention test (AC6) beside the issuing retention sweep tests.
- Root `test:run` after (root imports server code). Cost: one extra indexed query per log read. Risk: low.

---

## MUT-1599 Server: internal notes on issued documents

**Goal.** People who work on the books write internal notes on an issued document; notes never reach the customer.
**Repo** mini-crm · **Surface** API (`server/`), local mode.

### Acceptance criteria
1. Table `issued_document_notes` (Prisma migration): `id uuid`, `organizationId`, `documentId`, `body text` (1–2000 chars
   after trim, plain text, newlines kept), `createdByUserId`, `createdAt`, `editedAt?`, `deletedAt?`. Index
   `(organizationId, documentId, createdAt)`. No FK to the document (house style for issuing rows); deleted with the
   document by the retention sweep.
2. Routes (`requireScope('issuing:read')` for GET, `issuing:write` for writes, plus the accountant rule in AC5):
   - `GET /v1/issued-documents/{id}/notes` → `{items: [{id, body, author: {id, name}|null, createdAt, editedAt, mine: bool}]}`,
     oldest first, deleted ones absent.
   - `POST /v1/issued-documents/{id}/notes` `{body}` with `Idempotency-Key` → 201 the note. 404 for a document not on
     the profile.
   - `PATCH /v1/issued-documents/{id}/notes/{noteId}` `{body}` → author only (403 `NOT_NOTE_AUTHOR` otherwise); sets
     `editedAt`.
   - `DELETE /v1/issued-documents/{id}/notes/{noteId}` → author only; soft delete (`deletedAt`). *Pending Basel Q2*:
     built to the recommendation (author edits and deletes own).
3. Audit events `issued_document.note_added|note_edited|note_deleted` (ids only, never the body).
4. **Never to the customer.** Notes are read only by the notes routes and the person's own data export. A source-scan test
   fails if any module under `server/src/issuing/pdf/`, `issuing/send*.ts`, `issuing/send-batch.ts`, `issuing/selection.ts`
   (zip), `issuing/export.ts` (uniform file), `routes/share-links.ts`, `routes/shared.ts` or the SMS text builder imports the
   notes port. A PDF content test: a document with a note renders a PDF (original, copy, view copy, draft preview) and a
   share payload without the note text.
5. Accountants with access (read or write grant) may read, add, and edit or delete their own notes. *Pending Basel Q1*:
   built to the recommendation. The three write routes go in `ACCOUNTANT_WRITE_ROUTES` (`server/src/auth/writability.ts`)
   and the accountant store guard (`auth/store-guard.ts`) lets exactly the notes writes through. Share-link sessions and
   Malafat delegated tokens are refused. `route-security.test.ts` and `accountant-route-matrix.test.ts` updated.
6. The person's own data download (`routes/records-export.ts`, and local mode's `recordsFile.ts` / `restore.ts`) includes
   notes; restore brings them back.
7. Local mode: memory store implements the notes port; store contract tests cover add, edit, delete, author rule, ordering.
8. OpenAPI, `schema.d.ts`, API minor bump; server typecheck, lint, test, `test:db`, `openapi:check`; root `test:run`.
9. ADR (numbered at merge): internal notes are their own insert-and-soft-delete rows, read by nothing that leaves MTB3A.

**QA scenarios.** Server tests above. Recorded flows in the portal and phone tickets (`portal.income.document-notes`,
`ios.income.document-notes`).

**Depends on** nothing. **Blocks** the portal and phone tickets. **Size** M · **Build** opus: a permission change for
accountants (writes through the accountant gate and store guard) and the never-to-the-customer guarantee. **Flag** none.

### Plan (technical)
- `server/prisma/schema.prisma` + migration `issued_document_notes` (additive; no backfill; safe on live data).
- Port `issuing.notes` in `repositories/ports.ts` (`list`, `add`, `edit`, `remove`), Prisma and memory implementations.
- Routes in a new `server/src/routes/issued-document-notes.ts` mounted beside `issuingRoutes` (keeps `issuing.ts` from
  growing), using `issuingProfileOf(store, c, 'read')` for reads and a `'note'` access that passes for any person with
  read access (owner, member with issuing, accountant with a grant), refusing Malafat delegated tokens and share links.
- Names via the same batched user read as MUT-1598 (share the helper: `server/src/issuing/actor-names.ts`).
- Idempotency: reuse the issuing idempotency middleware (request key column `requestKey varchar(128)` unique per
  `(documentId, requestKey)`, as `issued_document_copies`).
- Retention: `accounts/issuing-retention-sweep.ts` deletes the notes rows with their document; test it.
- Tests: route tests (author rule, accountant add/edit own, accountant refused on someone else's), source-scan test (AC4),
  PDF/share content test, store contract, records export round trip.

---

## MUT-1600 Copy mark rule confirmed: ADR line + test

**Answer (Basel, 2026-12-13).** Every copy after the original carries the copy mark; the short «نسخة» / Copy / «העתק»
stays; no copy count. This is what ADR-261 ships.

**Goal.** Write the confirmed rule down and pin it with a test. **Repo** mini-crm · **Surface** API.

### Acceptance criteria
1. DECISIONS.md: a dated "Confirmed" note under ADR-261 (MUT-1600, Basel 2026-12-13): the three points above.
2. A test renders copy 0, copy 1 and copy 2 of one document in he, ar and en: copy 0 reads the original mark
   (מקור / أصل / Original), copies 1 and 2 read only the copy mark (העתק / نسخة / Copy), and no copy number or count
   appears on the page.
3. The view copy (`GET …/pdf`) reads the copy mark (existing gate test referenced, extended to ar and en if missing).

**QA scenarios.** None recorded (server test). **Depends on** nothing. **Size** S · **Build** sonnet · **Flag** none.

---

## MUT-1909 Portal: history and notes on the document page

**Layout A picked (Basel, 2026-12-13); notes rule A.** Design source: `ux.md` §13 (refinements R1–R13), §14 (`/apple-design` AD1–AD12), §15 (moments M1–M11). Those sections win over §1–12.

AC 1–3 finalised:
1. History in the rail (page ≥ 760 px) and first in the list panel (MUT-1593), under the facts and the payment-request block: one closed **History** row (count, tabular; `[icon: error]` before it while the last send is bounced/failed) that opens in place; newest first, grouped by day; 6 entries then **Show all (n)** (R6). Each entry: what happened, `HH:mm` at the end, muted person line: «أنت»/You/«את/ה» when `isSelf`, the name, "Former member", or none when `actor === null` (R2).
2. **Internal notes** group above the History row, always open (R7): notes oldest first, meta "{person} · {date HH:mm}[ · edited]", overflow (Edit/Delete) only on `mine`; in-place composer (Enter new line, Ctrl/⌘+Enter save, Escape keeps the draft, Cancel discards, R8); counter with 200 left; failed save inline (F7); delete collapses + Undo toast with drain bar → `POST …/notes/{id}/restore` (R10).
3. Delivery fact links to History (opens + scrolls the rail, R5). No actions on entries; Send again stays the bar's main button.

Moments (§15): note saved/edited/restored → `.row-flash` (`useSavedFlashRows` pattern) + polite live-region "Saved"; delete → shipped toast with `drain`; disclosure = `grid-template-rows` 0fr→1fr + opacity on `--duration-toggle`/`--ease-spring`, interruptible (AD1), 150 ms fade under reduced motion. No haptics or sound on the portal. **No Claude Design asset; no new icon** (all from `assets/icons/source/`).

Analytics: `document_history_opened {doc_type, from: page|panel, via: delivery|row, surface: portal}` once per page view (if MUT-1598 shipped the event without `via`, add it in this ticket's contract bump), `document_note_added|edited|deleted`.

Plan (technical, for the builder to confirm): a `DocumentHistory` + `DocumentNotes` pair under `src/hosted/pages/views/issued/` used by `IssuedDocumentPage` (`IssuedDocuments.tsx`) in both the page and the panel (AC6: one implementation); TanStack queries `['issued-doc', id, 'events'|'notes']` separate from the document query; mutations with `Idempotency-Key`; local mode through the same Hono routes. Copy keys per `ux.md` §5 (`actor.you` replaces `notes.you`; B/C keys dropped). Tests: component tests for every §4 state, RTL, accountant (no `to`), reduced motion class; QA specs `portal.income.document-history`, `portal.income.document-notes`.

## MUT-1910 Phone: history and notes on the document page

**Layout A picked (Basel, 2026-12-13); notes rule A.** Design source: `ux.md` §13–15 (mini-crm `.claude/designs/mut-1586/`).

AC 1–3 finalised:
1. Under the facts card on `issued_document_page.dart` / `issued_document_screen.dart`: the **Internal notes** group (always open), then a **History** row (count, `[icon: error]` while bounced/failed, mirrored `[icon: chevron]`) that **pushes** `/documents/issued/:id/history` (R3). iPad detail pane: History opens in place instead.
2. History screen: title «السجل» with the document number under it (AD10); newest first, grouped by day, `ListView.builder`; entries as in R2 ("You" on `isSelf`); time under the text at AX sizes (R12); Back restores the document's scroll position.
3. Notes: "Add an internal note" / "Add a note" opens the shipped bottom sheet from the row (`MMotion.sheetOpen/Close`, drag-to-dismiss keeps the draft, Cancel discards, R8); counter with 200 left; failed save inline; own notes have the overflow (Edit / Delete); delete collapses with the shipped undo snackbar → restore route.

**Haptics (moments §15), each on the frame the visual lands, never on the tap:**
- note saved (201 received, row appears): `HapticFeedback.lightImpact()` + `SemanticsService.sendAnnouncement` of the shipped "Saved";
- note edited (row updated): `lightImpact()`;
- save failed (error line appears): `HapticFeedback.mediumImpact()`;
- undo (row back in place): `HapticFeedback.selectionClick()`;
- nothing on delete, on opening History, on scrolling, or on a bounced entry.
Reduced motion (`MediaQuery.disableAnimations`): sheet and collapse become fades; the row flash stays as colour. Haptics are system-gated in silent/low-power settings; no extra handling. **No sound. No Claude Design asset; no new icon.**

Analytics: `document_history_opened {doc_type, from: page, via: delivery|row, surface: ios|android}` on the push; `document_note_added|edited|deleted`. Needs the mini-crm contract version that carries `via` (see MUT-1909) before the phone branch merges.

Plan (technical, for the builder to confirm): an `IssuedDocumentHistoryScreen` route, a `DocumentNotesSection` widget + note composer sheet, repository calls for `…/events` and `…/notes` (+ restore) with idempotency keys, in-memory cache for offline reads. Copy keys `issuedHistory*`, `issuedNote*`, `actorYou` from `ux.md` §5. Tests: widget tests for every §4 state, RTL, accountant, haptic calls via a `HapticFeedback` channel mock; QA `ios.income.document-history`, `ios.income.document-notes` (+ android).
