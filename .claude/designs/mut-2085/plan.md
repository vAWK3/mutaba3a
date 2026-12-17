# MUT-2085 + MUT-2131 technical plan

epic-ops planner, 2026-12-17. Read `shape.md` first. Line numbers are at `d51af7bde`. The tickets are the source of truth; this file is their long form.

## MUT-2088 · Server: each account's expected statement day and its state

**Repo** mini-crm (`server/`). **Size** M. **Build** sonnet. **Flag** none (nothing shows it until MUT-2090). **Depends on** nothing. No screen, no wording.

### Rule (pure, `server/src/bank-statements/statement-schedule.ts`)
Input: `{ today, timezone, account: { id, statementDay, archivedAt }, reads: [{ id, status, createdAt, periodTo }] }`. No store, no clock inside.

Constants in one place, each commented: `DEFAULT_DAY = 1`, `LEARN_FROM_MONTHS = 2`, `LEARN_WINDOW = 6`, `EARLY_DAYS = 7`, `STALE_DAYS = 45`, `LATE_AFTER_DAYS = 5`, `HISTORY_MONTHS = 13`.

1. **uploadedOn** = local date of `createdAt` in the profile's timezone (`localDateHourIn`). **coveredTo** = `periodTo ?? uploadedOn`.
2. **Expected day.** `statementDay` set → that, `CHOSEN`. Else CONFIRMED reads uploaded in 2 or more different months → the median day of the newest 6 months, `LEARNED`. Each month counts once, by its first upload, so an evening of catching up is one sample. Else 1, `DEFAULT`.
   Median: clamp each day to 28; place the days on a 28-day ring; cut the ring at its largest gap (tie: the order starting at the smallest day); take the middle one, the later of the two when even. So `{30, 1, 2}` → 1, `{3, 5}` → 5, `{28, 1}` → 1, `{1, 15}` → 15.
3. **Cycle.** `lastDue` = the latest expected day on or before today; `prevDue`, `nextDue` = a month either side (`addMonths` + `clampDay`).
4. A read **answers** `lastDue` when `coveredTo ≥ prevDue`, or when `uploadedOn ≥ lastDue − 7` and `uploadedOn − coveredTo ≤ 45` days. It answers `nextDue` early only by the second test (with `nextDue`), so a half-month upload never skips a month.
5. **State**, first that fits:

| State | When | `dueOn` |
|---|---|---|
| `ADDED` | a CONFIRMED read answers `lastDue` | `nextDue`, or the one after when `nextDue` is already answered |
| `TO_CONFIRM` | a DONE or REVIEW read answers `lastDue`; carries its `readId` (newest) | `lastDue` |
| `DUE` | no CONFIRMED read in 13 months | `lastDue` when it is today, else `nextDue` |
| `DUE` | today <= `lastDue + LATE_AFTER_DAYS` | `lastDue` |
| `LATE` | otherwise | `lastDue` |

An account that never had a statement is never late, and one left alone for 13 months stops being late.
`lastAddedOn` = the newest CONFIRMED read's uploadedOn, or null.

Basel's answer (option A, 2026-12-17, relayed by the board): late only after 5 days (day 5 is still due), and the day is learned only from uploads in two different months. Due on the 10th: `DUE` from the 10th to the 15th, `LATE` from the 16th. ADR-640's wording belongs to MUT-2088's builder.

### Storage
- Migration `<date>_mut2088_statement_day`: `payment_accounts."statementDay" SMALLINT NULL`, CHECK `BETWEEN 1 AND 28`; index `bank_statement_reads ("organizationId", "paymentAccountId", "createdAt")`. Additive, template `20261211100000_mut1639_payment_account_issuer`. Learned days are never stored.
- Follow `issuer` through: `schema.prisma:5992`, `ports.ts:6939/7023`, `prisma.ts:6375` and mapper `:9152`, `memory.ts:7212`, `serializers.ts:855`, `schemas.ts:5055/5109`.
- Device snapshot 41 → 42 (`memory.ts:477` and its comment), step in `src/hosted/local/migrations/index.ts` copying the `issuer: null` one (`:391`), `everyRecord.ts` and the format fingerprint. Take the next free number at merge.
- `BankStatementReadRepository.scheduleReads(organizationId, since)`: `{id, status, createdAt, periodTo, paymentAccountId}` where the account is set and status is DONE, REVIEW or CONFIRMED, newest first, at most 500. Never selects `result`. Prisma, memory, store contract test.

### API (contract minor bump)
- `PATCH /v1/payment-accounts/{id}` accepts `statementDay: integer 1..28 | null`; null goes back to learning. Same scope, If-Match and roles as today; the audit keeps the field name only (already generic). `GET` returns `statementDay`. Not on POST.
- `GET /v1/bank-statements/schedule` (`expenses:read`), in `routes/bank-statements.ts`, so it is 404 when statements are off and 403 for a submitter, like its neighbours:
```
{ accounts: [{ paymentAccountId, kind, label, issuer, tail,
               expectedDay, source: DEFAULT|LEARNED|CHOSEN,
               state: ADDED|TO_CONFIRM|DUE|LATE, dueOn, lastAddedOn|null, readId|null }] }
```
  Live accounts only. Order: LATE, TO_CONFIRM, DUE, ADDED, then `dueOn`, then creation. Personal profiles use this route.
- `GET /v1/profiles/{id}/home` gains `statements: { status: ok|error, accounts: [same item] } | null`: null when statements are off. Own 1.5 s budget through `guarded` (`home/payload.ts`). `HomeFlags.statements` comes from the same test as `app.ts:1409`; lift that test into one constant. No amount anywhere.
- One loader, `bank-statements/schedule-load.ts`, serves both.

### Acceptance criteria
1. Confirmed statements uploaded in fewer than 2 different months return day 1, `DEFAULT`; in 2 or more, the learned day, `LEARNED`. Several uploaded in one month count once.
2. A chosen day returns `CHOSEN` and stays after more uploads; `null` goes back to learning; 0, 29 and 1.5 are refused (422 with the field).
3. Archived accounts are absent from both reads.
4. With no statement for that month, the account is `DUE` through day 5 after the expected day and `LATE` from day 6; an account that never had one is `DUE`; an upload waiting to be confirmed is `TO_CONFIRM`.
5. Undoing or deleting a statement changes the answer on the next read.
6. Statements off: the schedule is 404 and Home's `statements` is null, with no statement query made. Signed out: the route doesn't exist.
7. Another profile's accounts and statements never count. Reads with no linked account teach nothing.
8. A slow or failing schedule leaves Home's other sections intact (`status: error`).
9. `openapi:check` passes; generated portal types are updated; no tail, label or day is logged.

### Tests (red first)
- Pure: each expected-day example above; month ends; 31-day upload; DST and a non-Israeli timezone; due today; 5 and 6 days after; three uploads in one evening; early upload; catch-up of an old statement; half-month upload; no rows (`periodTo` null); changed day mid-cycle; year end.
- Store contract: `statementDay` round trip, CHECK, `scheduleReads` filter and scope.
- Routes: PATCH, schedule, Home section, the roles (owner, co-owner, bookkeeper, submitter 403), flag off, failing source.
- Root: local-mode migration 41 → 42, then the root suite (it imports server code).

**QA.** No user-visible step. `portal.home.statements-due` (MUT-2090) records it end to end.
**Analytics.** None here; MUT-2090 sends the event when a day is chosen.
**Risks.** Migration restarts the shared dev server: warn before merge. `contract version`, snapshot and ADR numbers collide with parallel branches: take the next free at merge.
**Cost.** One indexed query and one account list per read.

## MUT-2163 · Server: Home read gains recent customers and received documents

**Repo** mini-crm (`server/`). **Parent** MUT-2131. **Size** S. **Build** sonnet. **Flag** `BUSINESS_HOME` (already on). **Depends on** nothing; lands before or after MUT-2088 (both add one section to `home/payload.ts`).

### Contract (additive, minor bump)
`GET /v1/profiles/{id}/home` gains:
```
received:  { status: ok|error, items: [{ id, kind: ReceiptDocumentKind|null, party|null, receivedOn }] }   // ≤ 5
customers: { status: ok|error, items: [{ id, name, lastActivityOn }] }                                        // ≤ 5
```
`documents` (issued) doesn't change: the phone parses it. No amount in either.

### Where
- `home/sources/received.ts`: `store.expenseReceipts.list(org, { filed only }, { limit: 5, cursor: null })`, newest upload first. Party = `approved.vendor`, else the suggested one. **Filed only**: one still to review is already under To review, and would show twice.
- `home/sources/customers.ts`: a customer is recent by its latest of: created, named on a newly issued document, named on a newly recorded income. Candidates, read at once: the newest 5 ACTIVE customers (new `customers.listRecent(org, limit)`, prisma and memory, served backwards by the existing `(organizationId, createdAt, id)` index), and the customers of the newest 50 issued documents and newest 50 income entries (existing lists, newest first; drop voided and deleted). Pure merge: latest date per customer, archived dropped, newest 5. No migration.
- Both through `guarded` in `buildHome`, schemas in `routes/profile-home.ts`.
- Roles as the route has them; issued documents feed `customers` only where `ctx.canIssue`.

### Acceptance criteria
1. The newest 5 filed received documents, newest upload first, with supplier name and kind; one to review never appears.
2. The 5 most recently active customers; issuing to or recording income from an old customer brings it to the top; archived ones are absent.
3. Empty lists, not errors, on a new business.
4. One section failing or running late leaves the rest intact.
5. Personal 409, submitter and accountant 403, flag off 404, as today.
6. No amount, tax number, email or phone in the payload.
7. The phone's existing Home parser still reads the payload (its fixture plus the new keys).
8. `openapi:check` passes; generated types updated.

### Tests
Pure merge (ties, same customer in all three, archived); `listRecent` store contract; route per role; failing source; payload has no `Minor` key.
**QA.** None visible; `portal.home.business` (MUT-2145) records it. **Analytics.** None.

## MUT-2180 · Server: an upload can name its account. S, sonnet

Found in review: the upload takes only the file, and `bank-statements/job.ts:149` links the account after reading, only when the statement prints its digits. Add on an account's row needs to say which account.
1. `POST /v1/bank-statements/reads?paymentAccountId=` (query: the body is the raw file). Checked before anything is stored or metered: live, this profile's, else 422 with the field.
2. Stored at `create` in the existing `paymentAccountId` column: no migration. `create` in ports, prisma, memory.
3. `job.ts`: printed digits decide as today (`findByTail`). Only when `reading.accountTail` is null: keep `record.paymentAccountId` if that account is still live and of the reading's kind, else null. Every account has four digits, so digits that match none never belong to the pressed one.
4. While reading or failed, the schedule ignores the read (it counts DONE, REVIEW, CONFIRMED).
5. Same file again: the read already there, unchanged.
Tests: the five outcomes in the job, 422s with no scan counted, store contract for `create`, the root suite. Contract minor bump.

## MUT-2092 · Copy, ar/en/he. S, sonnet

Ready now: one deck serves A, B and C. Source: `ux.md` §6. Output: the final table in `.claude/designs/mut-2085/copy.md`, glossary rows, the Review Desk item. **No locale files**: each UI ticket adds its own keys from the table, so nothing unused ships.
1. Arabic through `arabic-copy-pass` (UI text, MSA, the glossary's words, Levantine months); English through `/slopmonster`; Hebrew checked against shipped strings and the glossary.
2. ICU plurals for every count (ar: zero, one, two, few, many, other; he: one, two, other).
3. Glossary rows: this month, show / hide, statement day, recent documents, recent customers, the four review names; `to-review` updated. `npm run i18n:glossary` passes.
4. The seven phone "To review" places (`code-survey-phone.md` §3) and the account states' VoiceOver labels. A day that has passed but isn't late yet uses the plain Due line: no new words.
5. Send the table to the Review Desk. UI tickets may build on the draft; they don't merge before it is approved.
Depends on nothing. If the pick changes words, only those rows change.

## Screen tickets: layout A · Lane and page (Basel, 2026-12-17)

Order, spacing, components and states: `ux.md`. Motion and icons: the moments pass.

### Issuing on Home follows MUT-2140's layout A (Basel, 2026-12-17)
Source: `plan/mut-2132`, `.claude/designs/mut-2132/ux.md`.
- A business that issues here: one filled button, Issue document, through `useIssueStart` (`from: home`). Record without document is a text button beside it and replaces Add income. Receipts and statements are secondary weight.
- Issues elsewhere, or no right to issue: Add income. Personal profiles: no Issue document.
- Type chips, the suggestion and the next step stay in the drawer and on the document page, never on Home.
- Until MUT-2141 is merged, Issue document opens `?issueDocument`.

### Shared portal pieces (built by the first ticket that needs them)
- `src/hosted/api/client.ts` `getProfileHome`, hook `src/hosted/data/profileHomeQueries.ts` `useProfileHome(profileId)`: business and firm profiles with `business_home`, never for a submitter or signed out. Each section reads its own `status`.
- `useStatementSchedule(profileId)`: business profiles read it from `useProfileHome`; personal ones from `GET /v1/bank-statements/schedule` (404 or 403 = off). Invalidate both after an upload, Confirm, Undo, delete or a change to an account.
- Home strings that break the glossary today ("Clients overdue", "See all") are fixed by MUT-2145.

### MUT-2090 · Portal Add lane. M, sonnet
`ux.md` §3.1, §4.1 to §4.3. For everyone who has the lane today: business, personal, submitter, signed out. Waits for icons D1 `card` and D2 `bank`.
1. Split `AddLane` (`HomeTodo.tsx:72`) into `pages/home/add/{AddLane,ReceiptsAction,StatementsAction,IncomeAction}.tsx`. `ReceiptDropZone` and the scan-limit notice stay. Where the business issues here, MUT-2145's lead card comes first and Add income isn't drawn.
2. `useStatementSchedule(profileId)`: business from `useProfileHome`, personal from `GET /v1/bank-statements/schedule` (404 or 403 = no section). Invalidated after an upload, Confirm, Undo, delete or an account change. If the Home read fails, one Add statement without dates.
3. Rows in the server's order, never re-sorted. First three, or every late one if more. Show all opens the accounts drawer. Name through `accountName()` in a shrinking span; the tail never shrinks.
4. Add opens the file picker in place and uploads through `useStatementUpload`, which gains the account (`?paymentAccountId=`, MUT-2180) and then opens the read, as today. The plan-limit notice shows in the lane. TO_CONFIRM opens its `readId`.
5. One shared `StatementDay` control, in the row and in the account's drawer: `PATCH statementDay`, If-Match, arrows move, Escape closes and returns focus. No animation.
6. `Button` gains `tonal`. The card and bank icons go through the icon codegen.
7. A `DUE` row whose day has passed prints its date with no mark until the server says `LATE`.
Events `home_add_action {action, due}`, `statement_day_set {source_before, to}`. QA: `portal.home.statements-due` new; `waiting` and `upload` updated.

### MUT-2135 · Portal To review says what it is. S, sonnet
Independent: ships on today's page, before MUT-2145. The one change personal profiles also get. `ux.md` §4.4.
1. `components` of `ReviewGroup.tsx`: up to four groups from `useReviewCounts` (expenses = OUT, income = IN, income or expense? = `unknownDirection`, statements = `total − IN − OUT − unknown`; the server says statements count in `total` only, `review/sources/bank-statements.ts:61`). A group at 0 isn't drawn.
2. Rows: `useReviewNewest(profileId, group, enabled)`: `GET /v1/review?limit=2` with `direction=OUT|IN|UNKNOWN` or `kind=STATEMENT`, only for groups above 0. Under `reviewKey`, so every write refreshes it. Row = party or "no name", first chip (`chipOf`, `chipLabel`), date. No amount. A row opens `/review?view=…&item=…`.
3. `/review?view=` gains `unknown` and `statements`: `REVIEW_VIEWS` and `directionOfView` (`reviewRows.ts:69`), `parseReviewPage` (`filters.ts:248`), `useReview` passes `kind` for statements, the page's tabs. `view=unknown` stays a link target with the matching tab lit.
4. `HomeGroup` gains `headingLevel` (2 default, 3) and `bare` (no own border) for the shared box.
5. The rows fail or load alone: the group keeps its title and count.
Event `home_review_group_opened {group}`. QA: `portal.home.review-groups` new; `portal.review` views updated.

### MUT-2145 · Portal business Home. L, sonnet
`ux.md` §3.1, §3.2, §4.4, §4.5, §5. Only signed-in members of a business or firm profile with `business_home`, never a submitter; everyone else keeps today's page under the new lane.
1. `HomePage.tsx` picks `BusinessHome` or `HomeTodo`. New `pages/home/business/{BusinessHome,NeedsYou,RecentDocuments,RecentCustomers}.tsx`. `WaitingLane`'s reads move to one hook, `useWaiting(profile)`, used by both pages, so no condition is copied.
2. The lead card: purpose line, Issue document, Record without document (`useIssueStart`, `from: home`; until MUT-2141 is merged, `?issueDocument` and the income drawer). It sits above today's drop zone and statement link, so this ticket doesn't wait for MUT-2090's icons.
3. Two boxes under Needs you: the review groups (`bare`, h3), then one line per other group (`RowNavLink`). The existing groups' conditions and links don't change. The server's `needsYou` cards aren't used: they cover less (no approvals, month close, invoices to review).
4. Recent: `documents` and `received` merged by date on the client (pure function, newest 5, issued first on a tie), and `customers`. Issued opens the document; received opens its expense or receipt; a customer opens their page.
5. Columns 348 px and the rest; sticky lane with the foot rule, container query under 560 px, wrapping recent lists. A slot is left for `FiguresReveal`, not drawn until MUT-2146.
6. The In & out switch isn't drawn here; `?view=in-out` still opens In & out, with a way back through Home in the pill.
7. A section with nothing isn't drawn; a failed one is one row with Try again. A Home read that fails never hides the lane or Needs you.
8. `DESIGN.md:141`, `COMPONENT_REGISTRY.md`, `home.yaml` `waiting` (becomes the personal case). "Clients overdue" and "See all" take the glossary's words.
Events `home_viewed`, `home_document_opened {direction, problem}`, `home_customer_opened`. QA: `portal.home.business`, `business-new`, `section-error` new. Depends on MUT-2163, MUT-2135, MUT-2092. Doesn't wait for MUT-2141 or MUT-2090.

### MUT-2146 · Portal reveal. M, sonnet
`ux.md` §4.6, §4.7, §5; ADR-641. `pages/home/business/FiguresReveal.tsx`, in the space MUT-2145 leaves. No server work, no new art.
1. **Its own read.** `GET /v1/summaries/activity` for this month, only on Show. Not `useReportActivity`: its key is shared with Reports and In & out, and its `placeholderData` shows the last period's figures while loading. Own key (`profileKey(id, 'home-figures', month)`), no placeholder, `gcTime: 0`, removed on hide. Needs `summaries:read` and `expenses:read`.
2. Income = `received`, Expenses = `spent`, per currency, `DecimalAmount`, never summed. Each figure links to its page for the month.
3. Hides on the button, Escape (top thing only), leaving Home, profile change, `visibilitychange` to hidden, `pagehide` (and `pageshow` from the back-forward cache starts hidden). A reply that arrives after hiding is dropped.
4. Hidden: no digits, masks or aria values. Covers have one fixed size and are opaque; only their opacity changes, never blur. The figure is painted in front of the cover and isn't in the page before its cover starts to lift.
5. Reversible halfway. Reduced motion: one 150 ms cross-fade for all, set by the component (`--duration-fade` is 0 there, `theme.css:144`), no rise, no stagger.
6. Over 400 ms: covers stay still, the Button's spinner shows. Failure: one row with Try again.
7. A new business gets no block: absent when the Home read's `documents`, `received` and `customers` are all empty and ok. That says so without asking for a figure. Any failed section: the block shows.
Events `home_figures_revealed {surface}`, `home_figures_hidden {how}`. QA: `portal.home.figures-reveal` new. `DESIGN.md:141` and `home.yaml` `waiting` get the ADR-641 exception.

### MUT-2164 · Phone statements. M, sonnet
`ux.md` §3.3, §3.4, §4.2, §4.8. Waits for icons D1 `card` and D2 `bank`.
1. `HomePayload.statements` parsed leniently (missing or null = no section; an unknown state = the row is skipped). It may stay in the Home cache: no amounts.
2. `home/sections/statements_section.dart` between Quick actions and the next section; iPad per §3.4 in `_HomeColumns`.
3. Only accounts that need something, else the nearest next day; Show all opens the accounts list (540 pt sheet on iPad).
4. Day picker shared with `payment_accounts_sheet.dart`; `selectionClick` on the frame the day changes, none when it is the same day. No animation.
5. Add uses the existing statement upload (`bank_statements_repository.dart`) with the account (MUT-2180). Record: a new Statement tile after Scan (`record_entries.dart:38`), gone when statements are off; `record_sheet_entry_tapped` gains `statement`.
6. `DUE` with a past date has no mark; only the server's `LATE` does. Largest text: Late and Add under the name.

### MUT-2165 · Phone To review names. S, sonnet
ARB keys only, split by meaning: `expensesViewToReview`, `invoiceInboxSegmentToReview*`, `reviewTitle` on Capture, `receiptReviewCheck` (he). Places in `code-survey-phone.md` §3. One shared key that serves two meanings becomes two. A chip on a receipt that already shows what it is stays a short status. Golden or widget test per place at the largest text.

### MUT-2166 · Phone reveal. M, sonnet
`ux.md` §4.6 to §4.8; ADR-641. No new art. Doesn't need MUT-2164.
1. `home/sections/month_section.dart` with its own `autoDispose` provider over `/v1/summaries/activity`, memory only, never the Home cache. Same role rule as the portal.
2. Hides through the lifecycle hook at `app.dart:425` (`inactive` on iOS is when the app switcher takes its picture, so hide there too, with `hidden` and `paused`), on leaving Home and on a profile change. A late reply is dropped.
3. `ExcludeSemantics` isn't enough: while hidden the figures aren't in the tree.
4. `lightImpact` once per Show, on the frame the first cover lifts: after the figures arrive, not on the tap. None on failure, offline, Hide, leaving, or turning back halfway.
5. Reduced motion: one cross-fade over `MMotion.reduceMotionFade`, no rise, no stagger; the haptic stays.
6. Offline: says Offline; never an old figure.
7. Absent for a new business by the same test as the portal; a server without `received` and `customers` shows the block.

### Analytics, one contract for portal and phone
- `home_viewed` and `home_document_opened` exist for ios and android (2.172.0). Add the emitter `portal`; never define them twice. `home_viewed` keeps `profile_kind, cards, nudges, partial` and gains optional `late_statements` (bool). `home_document_opened` keeps `problem` and gains optional `direction` (issued | received).
- New: `home_add_action`, `statement_day_set`, `home_review_group_opened`, `home_customer_opened`, `home_figures_revealed`, `home_figures_hidden`, `home_statement_tapped`. Never a name, number, tail, day or amount.
- The first ticket to merge in each group bumps the contract; the phone copies it.

### Flag
`business_home` (on). Where it is off, for personal profiles and signed out, today's Home stays. MUT-2135 is the one change that also reaches it.

### Build order
- Now: MUT-2088 (in build), then MUT-2163, then MUT-2180. MUT-2092 beside them.
- Portal, one builder at a time (they share `HomeTodo.tsx` and `hosted.css`): MUT-2135 → MUT-2145 → MUT-2146, then MUT-2090 when MUT-2180 is in and the icons are picked. If the icons come early, MUT-2090 may go before MUT-2146.
- Phone: MUT-2165 → MUT-2166 → MUT-2164 (icons, MUT-2180).
- Nothing with new words merges before MUT-2092's table is approved.
