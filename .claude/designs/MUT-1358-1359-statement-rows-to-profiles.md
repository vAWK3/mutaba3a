# MUT-1358 / MUT-1359: a statement row goes to the profile it belongs to (epic MUT-1369, under MUT-790)

Decisions: Basel, 2026-12-07 (memory `statement-rows-to-profiles-mut-1358`). Settled, not reopened here. ADR-504 records the build; ADR-503 (MUT-1390) supplies the suggestion rule and the writable-profile list.

## Problem
A card or bank statement mixes spending for several profiles. A read belongs to one profile (ADR-362/391), so the person uploads the same file in each profile: a second scan is metered and every row is sorted twice.

## Solution
One upload, in a profile. In the review each row may be sent to another profile where the person writes expenses. One Confirm writes every row into its own profile in one transaction.

### Server (MUT-1358)
- `PUT …/choices` items take `targetProfileId` (absent or the upload's own = the upload's profile). `choice` may be left out: only the profile is set and the suggestion for that profile decides (the DB `choice` becomes nullable; migration `20261211140000_mut1358_statement_row_profile` adds `targetProfileId`, additive).
- Targets = the upload's profile + `writableExpenseProfiles` (ADR-503 d3: owned, co-owned or BOOKKEEPER; never an accountant's read-only book, a firm SUBMITTER, a Malafat firm). Anything else: 422 `TARGET_NOT_ALLOWED`, nothing stored. Confirm re-checks and refuses the same way.
- Each row's suggestion, matches, duplicate check (row keys), own-transfer tails, vendor category, clients and the Malafat income rule are computed against the row's target profile; category, client and link of a choice are validated against it.
- `suggestedProfileId` per row (ADR-503: vendor history only, the person's own filings in the last 24 months; filed in exactly one other writable profile; mixed or unknown: null; no AI). The read carries `targets: [{id, name}]`.
- Confirm: one transaction. Each entry is created in its target (`captureSource 'statement'`, `statementConfirmId`), row keys recorded per target, MUT-1200's closed-month refusal checked per target (any closed target refuses all), LINK marks in the target. The Confirm record and the read stay the upload's. Expenses carry the target profile's own account of the same kind and last digits (never the upload's account). Counts gain optional `profiles[]` (only when a row went elsewhere).
- Undo: all or nothing across profiles with ADR-391's per-entry checks, entries found by the Confirm's id.
- One scan, metered to the upload's profile at upload (unchanged). Audit: each entry's row is in its own profile; the Confirm's row (upload's) carries ids and counts. No new telemetry from the API (ADR-090).
- Old clients (no `targetProfileId`) behave exactly as today; OpenAPI additive.

### Portal (MUT-1359)
- A profile picker on each row, only when `targets.length >= 2`; with one the review looks exactly as today. Bulk "Move selected to…". The suggested profile is shown as a suggestion (one tap). Footer counts per profile; the Confirm summary names each profile with its counts; Needs receipt links per profile. ar/en/he, RTL, drawer-first, minimal copy, behind `BANK_STATEMENTS`. Events: `statement_row_profile_set`, `statement_rows_moved`, and `statement_confirmed` gains `profiles` (count).
- AI suggestions carry the AI mark: the AI ticket (MUT-1361) is out of scope; the mark is reused from receipts when it lands.

## Out of scope
Uploading outside a profile; moving an entry after Confirm (existing flows); phone (MUT-1360); AI (MUT-1361).

## Consequences
The same file uploaded later in B shows only the rows B took as already in the books; a row that went to A is not a duplicate in B (row keys are per profile).

## QA scenarios (release-QA)
1. `portal.statements.split-profiles`: with two profiles, upload a statement, send the coffee row to the second profile, Confirm; the summary names both profiles with counts; the expense is in the second profile and not the first.
2. With one profile the review has no picker.
3. Bulk move selected rows to the second profile; each row shows it.
4. Undo returns every row to review.
