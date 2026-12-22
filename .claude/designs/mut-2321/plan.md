# MUT-2321 Collections: technical plan

Planner (epic-ops), 2026-12-22. Files here: `shape.md`, `research.md`, `ux.md` + `wireframes-collections.html` (ux-architect), this file, `copy-deck.md` (draft, for the Review Desk). Plan branch `plan/mut-2321` (mini-crm); the first build ticket's branch starts from it.

Builds on shipped work: Remind (MUT-2006/2212/2213, `CustomerReminderLog`), How to pay (MUT-2274..2278, ADR-693), business papers storage (MUT-2012/2224), Home cards (MUT-2043), fee agreements (MUT-100).

## Technical decisions (planner, RULES §3)

- **T1 No materialised steps.** A step is computed, not stored: `nextStep(sequence, policy, overdue, log, today)` (pure, `server/src/collections/engine.ts`) returns `{stage, dueOn, deadlineOn?} | null`. Sending a step is an ordinary reminder record (MUT-2006 route) carrying `sequenceId` and `stage`. No job writes drafts; nothing can be sent by the server because nothing is queued. Why: one source of truth (the log), no drift between a draft row and the overdue facts, no job to fail.
- **T2 Data (new tables, no live-data migration).**
  - `collection_policies` (one per org, optional; absent = jurisdiction defaults): `organizationId PK, stages jsonb [{key: friendly|firm|final|prelegal, offsetDays, deadlineDays?}], autoStart bool default false, caseMinDaysOverdue int?, caseMinAmount jsonb {currency: minor}?, caseMinAttempts int?, version, updatedAt, updatedByUserId`. Nulls fall back to the pack.
  - Jurisdiction pack `server/src/jurisdictions/il/collections.ts`: stage defaults (+3/+10/+21/+35 days, final and pre-legal deadline 7 and 30 days), case defaults (days overdue, attempts, evidence kinds), `smallClaimsCeiling: [{from: '2026-01-01', minor: 3_990_000n, currency: 'ILS'}]`, `quietHours`, and `reviewed: {by: null, on: null}`. Values are data with an effective date; no legal figure in logic. In production config, `COLLECTIONS=true` with `reviewed.on` empty fails startup validation (the MUT-2326 gate in code); dev, test and QA may turn it on.
  - `collection_sequences`: `id, organizationId, customerId, currency, state ACTIVE|PAUSED|ENDED, anchorOn (YYYY-MM-DD: oldest overdue due date, or a promise date), startedAt, startedByUserId, pausedAt?, pauseReason? DISPUTED|PROMISED|PAYMENT_PLAN|OTHER, promisedOn?, endedAt?, endReason? PAID|STOPPED|CASE|CUSTOMER_ARCHIVED, version, createdAt, updatedAt`. Partial unique `(organizationId, customerId, currency) WHERE state <> 'ENDED'`. User ids are plain ids (PURGE_UNKEYED_USER_COLUMNS).
  - `customer_reminder_log` gains `sequenceId uuid null`, `stage varchar(16) null` (CHECK in the four keys), and channel values `PHONE_CALL`, `IN_PERSON`, `LETTER` for attempts the person logs by hand (no text, ever). This table is the contact log; no second log.
  - `collection_cases` (decisions only; readiness is computed): `id, organizationId, customerId, currency, dismissedAt?, dismissedUntil?, dismissedByUserId?, actedAt?, actedByUserId?, lastExportedAt?, readyNotedAt?` unique `(organizationId, customerId, currency)`.
  - `case_evidence`: `id, organizationId, customerId, currency?, kind AGREEMENT|SERVICE_PROOF|CORRESPONDENCE|POSTAL_RECEIPT|OTHER, attachmentId unique, createdAt, createdByUserId, deletedAt?`. Files go through the existing attachments pipeline (`attachments/storage.ts`, scan, magic bytes) with a new attachment kind `CASE_EVIDENCE`.
- **T3 Evidence store: the attachments pipeline, not `BusinessPaper` (closes the epic's open question).** Business papers are org-level certificates with expiry, versions and public share links; evidence is per customer, private, never shared by link, and its kinds are not the jurisdiction paper kinds. Reusing `BusinessPaper` would bend its expiry sweep and share rules. Same storage, scan and purge path; a small own table.
- **T4 Inferred checklist (nothing to set up).** Signed agreement = a fee agreement (`agreements`) on this customer, or `AGREEMENT` evidence. Proof of service = an issued tax invoice, tax invoice/receipt or delivery note on one of the overdue receivables, or `SERVICE_PROOF` evidence. Contact attempts = non-undone log rows in this currency ≥ policy minimum. Pre-legal notice = the `prelegal` stage sent ≥ its deadline days ago (lawyer to confirm whether WhatsApp/mail counts or a `POSTAL_RECEIPT` is required; that is a data switch `prelegalNeedsPostalReceipt`). Each item: `met | missing` plus the source (`agreement|evidence|document|log`).
- **T5 Readiness rule.** `ready = daysOverdue ≥ min && outstanding ≥ minAmount[currency] && attempts ≥ min && not dismissed (dismissedUntil > today)`. Checklist completeness is shown, not required, for "ready" (the person may still act). Case surface only for profiles whose jurisdiction pack has collections case rules (Israel in v1); sequences work for every business profile.
- **T6 Stops.** Full payment, credit or write-off ends the sequence (`PAID`) lazily on read (the engine sees nothing overdue) and durably in the daily sweep. Pause and stop are owner actions; resume only by an owner action. A promise date pauses with `PROMISED`; the sweep resumes it the day after `promisedOn` with `anchorOn = promisedOn` (the owner's own instruction, so no new decision is taken for them). Archiving a customer ends it (`CUSTOMER_ARCHIVED`).
- **T7 One open step per customer and currency**, and the existing `overdue_owed` Home card for that customer is suppressed while it has an active sequence (no double to-do). Steps are never shown for a stage already sent; a manual Remind while a sequence is active records the due stage if one is due, else no stage.
- **T8 Outstanding is one function.** `outstandingMinorOf(r) = gross − paid − credited − writtenOff` in `server/src/money/outstanding.ts`, used by the engine, the case rule and `overdueItemsOf` (today it misses `writtenOffMinor`; fixed in MUT-2322 with a test).
- **T9 Flag.** `COLLECTIONS` → `collections` in `/v1/me.features`; requires `customer_reminders`. Config, app/app-shell, features.ts, feature-grants, me.ts, middleware, Terraform variable + `production.tfvars.example`, `.env.example`, `before-release.md` (same path as `how_to_pay`). Routes 404 off; Home omits the new cards off.
- **T10 Permissions.** Start, pause, resume, stop, send a step, log an attempt: `canIssueOn` (owners, co-owners, bookkeepers; as MUT-2006). Policy edit, case act/dismiss, evidence add/remove, export: owners and co-owners (`canCoOwn`). Accountants: read only (GET routes). Personal profiles: 404 `NOT_A_BUSINESS_PROFILE`.
- **T11 Privacy.** No message text stored. Audit rows `collections.sequence_started|paused|resumed|stopped|ended`, `collections.policy_changed`, `collections.attempt_logged`, `collections.case_acted|case_dismissed|case_exported`, `collections.evidence_added|evidence_removed` with currency, stage, kind only. Evidence never logged; purge catalog entries for every new table; export ZIP is streamed, never cached.
- **T12 Events (server, `docs/analytics/events.json` contract minor bump; no names, phones, amounts or dates).** `collection_sequence_started {trigger: owner|auto}`, `collection_sequence_paused {reason}`, `collection_sequence_resumed {by: owner|promise_lapsed}`, `collection_sequence_ended {reason, stage_reached}`, `collection_step_sent {stage, channel, days_late_bucket, is_manual_remind}`, `collection_attempt_logged {channel}`, `collection_case_ready` (sweep, once per case), `collection_case_acted`, `collection_case_dismissed {days}`, `collection_case_exported {evidence_bucket, language}`, `collection_evidence_added {kind}`. `home_card_shown` gains `collection_step_due` and `collection_case_ready`. Client events belong to the UI tickets.
- **T13 Export.** `POST /v1/customers/{id}/collections/{currency}/case-file?language=` streams a ZIP (fflate): `case-summary.pdf` (pdfmake-rtl: parties from IssuerDetails and the customer, debt lines from the statement builder, contact timeline from the log, checklist, lawyer-approved disclaimer key), `statement.pdf` (existing `statements/pdf`), the overdue receivables' issued document PDFs, and evidence files. Limits: 50 files, 40 MB, else 413 `CASE_FILE_TOO_LARGE`. Rate limit 10/hour/person.
- **T14 Jobs.** `POST /jobs/v1/collections/sweep` (job token, daily 07:00 Asia/Jerusalem, Terraform `google_cloud_scheduler_job`): ends paid sequences, resumes lapsed promises, notes newly ready cases (`readyNotedAt`, event), and starts sequences when `policy.autoStart` is on. No push, no mail in v1 (the To-do is the only surface; calm). Counts-only response.
- **T15 API (OpenAPI, `hosted:types`, API minor bump).**
  - `GET|PUT /v1/collections/policy` (PUT with If-Match).
  - `GET /v1/collections?state=due|active|paused|case_ready&cursor=` (one row per customer and currency: customer id/name, currency, stage, dueOn, state; no amounts in the list row, outstanding only on the customer read).
  - `GET /v1/customers/{id}/collections` → per currency `{sequence, nextStep, attempts, case: {available, ready, checklist[], dismissedUntil}}`.
  - `POST /v1/customers/{id}/collections/{currency}/start|pause|resume|stop` (`pause {reason, promisedOn?}`).
  - `POST /v1/customers/{id}/contact-attempts {currency, channel: phone_call|in_person|letter, on}`; undo through the existing reminder undo route.
  - `POST /v1/customers/{id}/reminders/draft` and `/reminders` accept optional `stage` and `sequenceId`; the draft returns `stage`, `deadlineOn` and `quietNow` (policy quiet hours in the profile's timezone). Backward compatible for the phone floor.
  - Case: `POST .../case/act`, `POST .../case/dismiss {days}`, evidence `POST .../case/evidence/upload` → signed URL, `POST .../case/evidence/{id}/complete`, `DELETE .../case/evidence/{id}`, `GET .../case/evidence/{id}/file`, export above.
  - Home: card types `collection_step_due` (subject customer, `dueOn`, target `remind` with `{customerId, currency, stage}`) and `collection_case_ready` (target `customer` with `{customerId, currency, section: case}`), ranked after `overdue_owed`.
- **ADR**: one ADR at build time (next free number at integration, after ADR-723): "Collections: computed steps over the reminder log, data-held legal values, evidence on the attachments pipeline".

## Tickets

| Key | Title | Repo | Size | Build | Depends on | Buildable now |
|---|---|---|---|---|---|---|
| MUT-2322 | Server: collection sequences (policy, engine, start/pause/stop, steps through Remind, contact log, Home card, sweep, flag) | mini-crm | L | opus (changes the shipped reminder contract the phone uses; state machine) | none | **yes** (no UI) |
| MUT-2323 | Server: case readiness, checklist, evidence, act/dismiss | mini-crm | M | opus (customer personal data store, permissions) | MUT-2322 | **yes** (no UI) |
| MUT-2333 | Server: case-file export (summary PDF + ZIP) | mini-crm | M | sonnet | MUT-2323 | **yes** (no UI; the PDF's wording waits for MUT-2326 before the flag) |
| MUT-2324 | Portal: Collections | mini-crm | L | sonnet | MUT-2322, 2323, export, **Basel's pick**, icons | no |
| MUT-2325 | Phone: Collections | mutaba3a-flutter | L | sonnet | server merged contract, **Basel's pick**, icons | no |
| MUT-2326 | Copy and legal review | — | — | not a build ticket | Basel / native reviewer / lawyer | n/a: deck on the Review Desk |



Flag `COLLECTIONS` stays off until MUT-2326 is signed (code gate T2).

## QA scenarios (written by the UI tickets; server tickets add route tests only)

- `portal.collections.start-step` start a sequence on a late customer, the step shows in To-do, send via Copy, the log row and stage mark, Undo.
- `portal.collections.pause-promise` pause with a promise date, the step disappears, resumes after the date.
- `portal.collections.case` case ready, checklist met/missing, attach evidence, export the file, dismiss.
- `portal.collections.paid-stops` record full payment, the step and sequence end.
- `ios.collections.step-send` and `ios.collections.case` the same on the phone (Remind sheet, scan evidence, share export).

## Reconciled with ux.md (2026-12-22, after the ux-architect)

- **Names.** The object is the **collection file** (ملف التحصيل / תיק גבייה / Collection file), never "case" in the UI; code and routes keep `case` (internal). Glossary rows come with the copy deck (MUT-2326).
- **Evidence store.** ux.md §6.8 suggested `BusinessPaper` with a nullable customer; the planner keeps T3 (own `case_evidence` table on the attachments pipeline). Same user-visible behaviour; papers' expiry and public share rules stay untouched.
- **Agreement sources** add an accepted quote (MUT-2010) beside a fee agreement and AGREEMENT evidence (decision `mut-2321-1222022621-4`, recommended yes).
- **Spacing.** Policy data gains `minDaysBetweenSteps` (7) and a daily cap of due steps shown on Home (data); the engine dates a step at `max(anchor + offset, previous sent + minDaysBetweenSteps, promisedOn)`.
- **Contact kinds.** Log channels: `PHONE_CALL`, `IN_PERSON`, `LETTER` (printed or registered; `registered` flag) plus the existing ones. "I called instead" records the due stage with channel `PHONE_CALL`. A contact with a promise date pauses the sequence `PROMISED` until it.
- **Print letter.** Final and pre-legal steps offer a printed letter: `GET /v1/customers/{id}/collections/{currency}/letter?stage=&language=` (PDF on the business letterhead via `doc-layout`; the wording is the approved template). Added to MUT-2333.
- **Close / reopen file.** Close = `case/act` (ends the sequence, reason CASE); Reopen = start a new sequence. Dismiss `{days}` stays as an API capability; the UI uses it only if the pick draws it.
- **Push.** Not in v1 unless Basel answers B on `mut-2321-1222022621-3`.
- **Missing icons** for the moments-designer: pause, resume, phone-call, collection-file, registered-mail, pre-legal-notice.

## UI plan after Basel's answers (2026-12-22, epic-ops planner)

Basel: layout **A + C** ("A should be dismissable and only open once per day ... both on mobile and on portal"); per-customer start, autoStart off; per-customer level Reminders only | Escalate; one daily push; days 3/10/21/35; accepted quote = agreement, tax invoice = proof; copy deck approved (lawyer before the flag). Refined design: `ux-refined.md` + `wireframes-refined.html`. Moments: `~/Work/tools/epic-ops/state/claude-design/MUT-2321-collections/` (I1-I6 icons, Epic Inbox `mut-2321-1222111051`). New strings: Review Desk `mut-2324-collections-new-strings.md`.

| Key | Title | Repo | Size | Build | Depends on |
|---|---|---|---|---|---|
| MUT-2338 | Server: per-customer level | mini-crm | S | sonnet | MUT-2322 |
| MUT-2341 | Server: grouped Reminders to send card + dismiss for today | mini-crm | S | sonnet | MUT-2322 (MUT-2338 for `level` in items) |
| MUT-2339 | Server: daily 09:00 push, count only | mini-crm | S | sonnet | MUT-2341 |
| MUT-2324 | Portal: Collections UI (+ client events contract) | mini-crm | L | sonnet | MUT-2338, MUT-2341; icons I1-I6 for those slots |
| MUT-2325 | Phone: Collections UI + push tap | mutaba3a-flutter | L | sonnet | MUT-2338, 2341, 2339, MUT-2324's events |

Build order: 2338 → 2341 → (2339 ∥ 2324) → 2325. Reconciliations: the level route is `PUT …/collections/level` (ux says POST); the dismissal store is the generic `home_dismissals` table (ux §7); bookkeepers may pause/resume/stop (the merged routes' `canIssueOn`), level and file stay owner/co-owner (T6 text superseded). Default level Reminders only is data, pending Basel (`mut-2338-1222105218`).
