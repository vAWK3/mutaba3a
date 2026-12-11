# MUT-1362 Plan: catch the same expense saved in two of my profiles

Planner (epic-ops, Sonnet), 2026-12-11. Branch `plan/mut-1362` off mac-main 33cb85b8e. Research: `research.md`. UX and
wireframes: `ux.md`, `wireframes.html`. ADR draft: `adr-draft.md`. Decisions already made by Basel are in memory
`cross-profile-duplicates-mut-1362` and in the MUT-1444 pick (the "Also in {profile}" chip on To review rows).

## What exists (mac-main 33cb85b8e)

| Piece | Where | State |
|---|---|---|
| `ExpenseReceipt.contentSha256` | `schema.prisma` (index `[organizationId, contentSha256]`), `receipts/intake.ts` (email: at once), `receipts/reading/reader.ts` (uploads: the read or hash-only job) | live; null for a few seconds after an upload |
| Books check engine (pure) | `server/src/books-check/engine.ts`, `rules/r1-copies.ts` (same hash, one profile), `rules/r6-duplicate-expenses.ts` (`matchScore`, bucketed by currency+amount) | live, `ENGINE_VERSION = 3` |
| R8 reserved | `types.ts` comment "R8 is MUT-1362's"; `RULES` skips it | free |
| Apply / dismiss / undo | `books-check/apply.ts` (`DELETE_COPY`, `DELETE_EXTRA`, 30-day undo, org-scoped `ApplyContext`) | live, every call scoped to ONE `organizationId` |
| To review read model | `server/src/review/` (MUT-1489, Done), `ReviewItem.alsoIn {profileName}` reserved, always `null` | live behind `REVIEW_INBOX` (default false) |
| Review rows / drawer | portal `src/hosted/pages/review/*`, phone `review_item.dart`, `review_repository.dart` | `alsoIn` is in the OpenAPI schema; no client draws it yet |
| Books check report | portal `src/hosted/pages/check/*`, `data/booksCheckRules.ts`; phone `screens/receipts/books_check/*` | live; no R8 |
| Who owns a profile | `personal-profile.ts` `ownsProfile` / `profileOwnerOf` (creator, or OWNER member where `canCoOwn`) | live |

Nothing compares records across profiles today: the engine reads one `Snapshot`, every store method takes one
`organizationId`, the apply route is scoped to the profile in the URL.

## Technical decisions (planner, RULES §3)

1. **Two surfaces, one server fact.** The warning is `ReviewItem.alsoIn` on To review rows (the MUT-1444 pick: chip
   "Also in {profile}", action Open, drawer Keep here / Remove). It is not a separate dialog and "Save anyway" is
   simply confirming the row. R8 (copies already saved) is a Books check rule. Both read the same sibling set.
   A batch upload also raises R8 through MUT-1061's batch run, so the existing batch banner warns even where
   `REVIEW_INBOX` is still off.
2. **Sibling set = profiles with the same creator.** `siblingProfiles(org)`: every live profile whose
   `profileOwnerOf` equals this profile's, excluding itself, Malafat firms (no creator) and any profile reached only
   through an accountant grant or a share (their creator is someone else). It is decided from the profile, not the
   caller, so batch and month-close runs (no user) behave the same. One query on `organizations(ownerUserId)` /
   `personalOwnerUserId`; capped by `MAX_OWNED_PROFILES`, so at most a handful. Single source: new
   `server/src/books-check/siblings.ts`; the review adapter and the snapshot loader both call it.
3. **Engine stays pure.** `Snapshot` gains `siblings: SnapSibling[]` (`{profileId, name, receipts, expenses}`), loaded
   only for what can match: sibling receipts whose hash is in this profile's hash set, and sibling expenses whose
   `(currency, amountMinor)` is in this profile's expense buckets, within the same 13-month window. One store method
   `booksCheck.siblingRows(siblingIds, {hashes, buckets, bounds})`, two indexed reads per sibling (hash index exists; the
   expense read uses the existing `(organizationId, occurredOn)` index plus the amount filter). No pair-by-pair compare.
4. **R8 findings.** `rules/r8-cross-profile.ts`, after R1 and R6, `ENGINE_VERSION` 4 (re-emits; dismissals hold while
   the fingerprint does).
   - **Receipt pair (EXACT):** a live READY receipt here and one in a sibling with the same `contentSha256`, neither
     filed to a bill, this one not an R1 copy. `subjectKey` `R8:r:<lowId>:r:<highId>` (ids sorted, so both profiles'
     runs emit the same key). One finding per pair (three profiles holding one file: three pairs).
   - **Expense pair (SUGGESTED):** same currency and amount, at most `MATCH_DATE_WINDOW_DAYS` apart, `matchScore`
     vendor `similar`, neither posted by a bill, not both carrying receipts (two documented purchases, as R6). Dropped
     when the two expenses are the filing targets of an R8 receipt pair already raised (the pair covers them).
     `subjectKey` `R8:e:<low>:e:<high>`. Different currency never matches.
   - Fingerprint covers both sides' `id:version`, so a change on either side re-opens a dismissed pair.
   - `refs` hold only this profile's ids. The other side lives in `actionArgs`:
     `{ thisReceiptId|thisExpenseId, otherProfileId, otherReceiptId|otherExpenseId }`; the report response adds
     `otherProfile: {id, name, actionable}` per R8 finding and never an amount, vendor or date of the other record
     (guardrail: name only). R8 is never in `FIX_ALL_RULES` (the person picks the side).
5. **Apply across two profiles.** New action `KEEP_ONE_OF_PAIR` (R8 only). `POST …/apply` takes
   `choice: { keepIn: 'here' | 'other' }`.
   - `here` deletes the other profile's copy, `other` deletes this profile's copy. A deleted receipt is soft-deleted
     (existing `deleteReceipt`, 30-day undo); a deleted expense goes with its receipts (existing `deleteExpense`).
   - Both profiles are re-checked live inside the request: the caller `ownsProfile` of both (else 403
     `NOT_OWNER`; the report shows "Keep in {other}" only when `actionable`), both still siblings, the other side's
     versions equal the fingerprint (new `booksCheck.versionsOfIn(orgId, …)`), the other profile's closed months and
     bill-posted rules honoured by the existing store methods (a refusal is `BOOKS_CHECK_STALE` or the store's own
     error, nothing half-done: the existing `rollBack`).
   - The undo `inverse` steps carry their `organizationId`; `undoFinding` restores into the right profile. The audit
     row is written in both profiles (`books_check.applied`, metadata rule + side only, never ids of the other record in
     logs beyond the audit's own entity id).
   - `dismiss` ("Both are right") writes the dismissal for the finding's key in BOTH profiles (same key, same
     fingerprint), so the other report never re-asks. `restore` removes both.
6. **`alsoIn` on the review row.** `review/sources/receipts.ts` gets the sibling hash lookup once per page:
   `receipts.profilesHoldingHashes(siblingIds, hashes)` → `Map<sha, {profileId, profileName}>` (live READY receipt,
   oldest first). `ReviewItem.alsoIn` becomes `{ profileId, profileName }` (additive: `profileId` so Open can switch
   profile; OpenAPI + generated clients). A row whose hash is not stored yet has `alsoIn: null` and picks it up on
   the next fetch (the hash lands seconds after upload; the list refetches on focus and on its poll). Income invoice
   copies, statements and inbox entries stay `null` (out of scope: expenses only).
7. **Plan gate.** R8 is part of the Books check, so it is gated exactly as the rest (`booksCheckAccess`): a free
   profile sees R8's count only. `alsoIn` is not gated (it is a flag on a row the person already has).
8. **Telemetry** (events ship with the ticket, RULES §4; names go into `docs/analytics/events.json` on the server branches,
   phone emitters wait for them): `review_also_in_opened` {surface: row|drawer}, and the existing
   `books_check_finding_applied` / `_dismissed` gain rule value `r8` plus `keep_side` (`here|other`) on applied.
   Success is read from these: R8 findings per 100 profile-owners, share applied vs dismissed, share of rows whose
   chip is followed by Remove.
9. **Flags.** None new. Chip and drawer banner ride `REVIEW_INBOX`; R8 rides the Books check's own gate.
10. **No automatic fix of Basel's existing pair** (his rule): R8 is `SUGGESTED`/`EXACT` but never part of Fix all and
    never applied by a job.

## Review pass (adversarial, planner)

- **Name leak to a co-owner.** The sibling set is by creator, but a co-owner of one profile may not own the others.
  Fix: both `alsoIn` (review adapter) and the report's `otherProfile` are filtered by the CALLER: the other profile's
  name is returned only when the caller `ownsProfile` it; otherwise `alsoIn` is `null` and an R8 row says "another
  profile" with `actionable: false` and no name. Tested in 1363 and 1364.
- **R1 first.** An R1 copy inside this profile is skipped by R8 until R1 is applied, so one pair is never raised twice.
- **Statement/bill-posted expenses** never take part (no delete action exists for them).
- **Counts.** `RunCounts.byRule` gains R8; Home's count and the batch banner pick it up through the same counts.
- **Hash backfill.** Pre-MUT-1092 receipts with no hash: R8 file matches only hashed files, noted in the epic.

## Tickets

| Order | Ticket | Repo | Surface | Size | Build | Depends on |
|---|---|---|---|---|---|---|
| 1 | MUT-1363 `alsoIn` on To review receipt rows | mini-crm | server | S | sonnet | none (MUT-1489 is merged) |
| 2 | MUT-1364 R8 engine rule, cross-profile apply, dismiss both, undo | mini-crm | server | M | opus (auth across two profiles, deletes in another profile, undo) | 1363 for `siblings.ts` |
| 3 | MUT-1365 portal chip + drawer banner + R8 rows | mini-crm | portal | M | sonnet | 1363, 1364, the chosen wireframe |
| 4 | MUT-1366 phone chip + drawer + R8 rows, iPad | mutaba3a-flutter | phone, iPad | M | sonnet | 1363, 1364, MUT-966's `ListDetailSplit` (merged) |

The shared first piece (`siblings.ts`) lands with MUT-1363 so 1364 starts from it.

## Risks

- **Deleting in another profile** is the one new permission shape: tested for a co-owner who owns only one side, a
  profile re-parented between runs, an accountant on one side, a closed month on the other side.
- **Hash not yet stored** at the first fetch: the chip appears a few seconds late. Accepted; the batch's R8 covers it.
- **A legitimately shared document** (one invoice, half personal, half business) is a real "Both are right"; the
  dismissal is remembered in both profiles.
- **Counts across profiles.** Each profile's report counts its own R8 side; deleting on one side makes the other's
  finding STALE at the next run (assertFresh), which already hides it.
