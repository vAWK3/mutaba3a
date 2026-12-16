# MUT-1372, MUT-1928, MUT-1101: leftovers planned for the pilot

epic-ops planner, 2026-12-15 (session "Plan · MUT-1372 / 1928 / 1101"). The tickets are the source of truth; this file
keeps the technical choices in one place so the first build branch carries them. No UI layout is new here: the portal
✦ corner follows MUT-1928 batch 2 option A (Basel, 2026-12-13; `.claude/designs/more-quick-entries-batch-2.md`).

Pilot: 1 accountant (Android) + 2 of his client businesses (Android), Basel, 3 friends' businesses (iOS, one iPad).
Rule used to keep or move a ticket: does it protect a pilot user's money, sign-in or data, or close a visible gap, at
six accounts? If not, it waits for a trigger.

## MUT-1372 Reliability

| Ticket | Decision | Build | Repo |
|---|---|---|---|
| MUT-870 firm rule on client/matter writes | Build | opus (permissions) | mini-crm server |
| MUT-1278 no-client 320 VAT missing | Build, after MUT-2076 merges | opus (VAT correctness) | mini-crm server |
| MUT-1342 inv- mail to a closed inbox bounces 550 | Build | sonnet | mini-crm server |
| MUT-201 operations lookup for device sessions | Build | opus (auth scoping, contract) | mini-crm server |
| MUT-2079 phone settles "may already be saved" via the lookup | Build, after MUT-201 | opus (outbox sync) | flutter |
| MUT-213 cap an offline-opened session | Build, N = 30 days pending Basel | opus (auth) | flutter |
| MUT-940 official Thmanyah Serif Display (web + PDF) | Build; written OK is Basel's email | sonnet | mini-crm |
| MUT-2080 official Thmanyah Serif Display (phone) | Build, with MUT-940 | sonnet | flutter |
| MUT-1539 Sentry `$user.geo` scrub drift | Build (operator change + check) | sonnet | mini-crm tooling |
| MUT-1357 purge catalogue | Already fixed (5741243dd), closed | — | — |
| MUT-512, MUT-1640, MUT-295, MUT-233 | Moved to follow-up epic MUT-2078 | — | — |
| MUT-833, MUT-842, MUT-859 | Moved back to tech-debt epic MUT-804 | — | — |

### Technical choices

- **MUT-870.** Enforce in the routes, not in `mayWriteFor` (which also feeds read gates and the portal's hide rules):
  a small guard `assertFirmWriteAllowed(principal, profile, role)` in `server/src/auth/writability.ts`, called by
  `POST/PATCH/archive /v1/customers*` and `POST/PATCH /v1/projects*` when the profile has no writer of record
  (`writerOfRecord === null`) and is a firm. Allowed: owner, co-owner, and firm roles that ADR-066 lists as writers
  (partner, manager); refused: everyone else with the existing `FORBIDDEN` problem (403, `reason: FIRM_ROLE`). API keys
  keep their scopes. Memory and Prisma stores need no change. Tests: one route test per verb per role
  (allowed/refused), plus the existing portal gate test still green. OpenAPI: the 403 is already declared; add the
  `reason` enum value and run `openapi:check`.
- **MUT-1278.** Take the second fix (the VAT loader also reads documents with no Owed), not the walk-in client: it
  does not depend on MUT-1177, and MUT-2076's `output-vat.ts` already loads output rows by tax event. Add to
  `outputVatRowsOf` the issued 305/320 documents of the period that no Owed stands behind (ledger-plan mode `link`, no
  receivable), dated on the document date, VAT from the document's totals, `kind: 'document'`. A credit note against
  such a document nets in its own period as today. Guard against double counting with a test where the same 320 also
  has an Owed (must count once). Acceptance compares the summary's output VAT with the uniform file's C100 totals on a
  seeded profile. Depends on MUT-2076 (branch `fix/mut-2076-output-vat`) merged first.
- **MUT-1342.** Move the "door at intake" check (`invoice-copies.ts`, design MUT-1297 §9) into `copiesRecipient` so
  the webhook answers `refuse` (410 `ADDRESS_NOT_ACCEPTING`; the Worker already maps 410 to SMTP 550) when the owner is
  denied (`invoice_inbox_off`) or has no inbox grant. A co-owner's address keeps working when that co-owner is allowed.
  The job keeps its own check for mail stored before the change. One `before-release.md` line: "MUT-1342: copies to a
  closed inbox now bounce".
- **MUT-201 / MUT-2079.** Session auth on `GET /v1/operations/{key}` with the lookup scoped to the caller: org keys of
  the session's current organization (membership checked) and the user's own `UserIdempotencyKey` rows. Same response
  shape (COMPLETED with stored status and body, PENDING, 404); API-key behaviour unchanged. New `security` entry in
  OpenAPI (`sessionAuth` beside `apiKey`); `payments:read` no longer required for sessions. Rate limit: the existing
  per-session limiter. Phone: `OutboxUploader._settleSuperseded` and `remove()` call the lookup before the "may already be
  saved" fallback; COMPLETED 2xx → take the created id from the stored body and settle; 404 → treat as never saved;
  PENDING or network error → keep today's state and retry on the next pass (capped by the outbox's existing backoff).
- **MUT-213.** Add `cachedAt` (ISO UTC) to `cached_me_v1`; entries without it count as confirmed at first read after
  upgrade (write `cachedAt = now` then) so nobody is locked out by the update. In the launch path that opens on the
  cached `Me` (`auth_providers.dart`), a cache older than `kOfflineSessionMaxAge` (30 days, one constant) lands on sign-in
  with the token kept; `revalidate()` signs them back in when the network returns. `cachedAt` refreshes on every
  successful `/me`. Fixture `test/fixtures/cached_me_v1.json` gains the field (old fixture kept as a migration test).
- **MUT-940 / MUT-2080.** Fonts downloaded from Thmanyah's official site only, byte hashes re-pinned once
  (`src/assets/fonts/thmanyah.sha256.json`; the phone's equivalent pin), and the server PDF copies
  (`server/assets/fonts/pdf/`) replaced too. If the official files are not downloadable without an account, the
  builder stops and puts a `blocked` inbox item; nothing is taken from a mirror. The written OK goes on the release
  checklist as an unchecked line until Basel has it.
- **MUT-1539.** Re-apply the `$user.geo.**` remove rule per project through the Sentry API with the token
  `make sentry-check` already uses; if that token lacks `project:write`, write the four exact Settings steps into
  `before-release.md` and leave the ticket In Review for Basel. Done when `make -C mini-crm sentry-check` prints
  `sentry privacy settings: ok`.

## MUT-1928 More quick entries (portal leftovers)

Order: MUT-1944 → MUT-1935 → MUT-1941 and MUT-1942 (parallel). MUT-1960 (phone) any time. MUT-1946 moved to MUT-989
(waits for MUT-1575).

- **MUT-1944 contract.** `quick_entry_completed.emitters` gains `portal`; `more_item_opened.item` description notes the
  Add values are sent by the portal too; contract minor bump on top of whatever mac-main holds at build (2.161.0 is on
  `feature/mut-1939-allocation-check-event`; re-read before bumping). Flutter's vendored copy updated in the same pass.
- **MUT-1935 portal ✦ corner.** `specialItems.ts` gains an entry kind (`{ kind: 'entry', id, icon, overlay }` beside
  the existing link rows). Entries: issue_document, invoice, cheque_in, cheque_out, expense, statement (+
  allocation_check from MUT-1943 when its branch is merged). Tiles 3 across above the three existing rows (option A).
  Same role rules as the phone (`quickEntriesFor`): hidden, never greyed. Names reuse the approved phone wording
  (`state/copy/MUT-1928-copy.md`) under `hosted.special.<id>.name`; no `.sub` lines for entries. Icons from the
  generated set (`TaxInvoiceIcon`, `ChequeIcon`, `ReceiptIcon`, `StatementIcon`, the MUT-1945 allocation icon). Each tile
  opens a drawer by URL key (`?newIncome=received&by=cheque`, `?newExpense=1&paidBy=cheque`, `?newExpense=1`,
  `?addInvoices=1`, statements upload, issue drawer). Sends `more_item_opened{item}` on tap and
  `quick_entry_completed{item,outcome}` when the drawer closes. Depends on MUT-1943 (on `feature/mut-574-allocation-check`)
  being merged, since both touch `SpecialCorner.tsx` / `specialItems.ts`.
- **MUT-1941.** `AddInvoicesDrawer` (`?addInvoices=1`, registered in `ProfileDrawerSearch` + `SHELL_OVERLAY_KEYS`)
  hosts `InvoiceUploadList` / `useInvoiceFiles`; "Review" hands off to `InvoiceReviewDrawer`. No new upload code.
- **MUT-1942.** The two tiles open `IncomeCaptureDrawer` with `by=cheque` and the expense drawer with `paidBy=cheque`;
  if either search key is not honoured today, add it to the drawer's search schema with a test.
- **MUT-1960 phone.** Make the More sheet a `DraggableScrollableSheet` (or hand the scroll's overscroll at offset 0 to the
  sheet's drag) so a drag down from the top closes it at 375×667; widget test at that size.

## MUT-1101 Pilot end (analytics leftovers)

No app UI. These are PostHog work in project 304889 (`switch-project 304889` first; the MCP starts in Kataloj).

- **MUT-1719 first:** the event audit decides which funnels in MUT-1717 have data.
- **MUT-1716:** Basel's accounts as their own series need an `operator` value on the `cohort`/`pilot_cohort` super
  property (contract minor bump in mini-crm `docs/analytics/events.json`, server sets it for accounts flagged operator
  in the console). Then the last-4-weeks per-tester tile.
- **MUT-1717, MUT-1718:** funnels and adoption tiles on dashboard 1200002, test-account filter on, production only.
- **MUT-1720:** no new code: the scheduled task `mtb3a-weekly-pilot-checkin` writes the weekly note (what moved, who is
  stuck) as a new dated section on one Confluence page, "MTB3A pilot weekly read" (MTB3A space), reading the
  MUT-1716 view.
- **MUT-837:** closed as superseded (MUT-1104 mails; per-tester read replaces "last step").

## QA

Sprint mode (Basel, 2026-12-15): builders run targeted tests only; the release-qa specs named on each ticket are
written with the ticket and recorded in the one QA pass before the release.
