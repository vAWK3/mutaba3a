# ADR-502 (draft, lands with MUT-1363/1364): Books check and To review may read the person's other profiles, only their own, by name only

Status: proposed (epic-ops planner, 2026-12-11). Number to be confirmed against `.claude/DECISIONS.md` at merge (ADR-501 is the highest on mac-main 33cb85b8e). Amends ADR-432 (the engine reads one profile) and ADR-099/ADR-163 (profile isolation) in one narrow way.

## Context
A person with several profiles can save the same receipt or purchase in two of them. R1 and R6 only look inside one profile, so the expense counts twice (Basel did it on 2026-12-07). Profiles are isolated by design: every store method takes one `organizationId`.

## Decision
1. **Sibling set.** A profile's siblings are the profiles with the same creator (`profileOwnerOf`), excluding itself. Never a Malafat firm, a client's books reached through an accountant grant, or a profile shared with the person. Computed from the profile, not the caller, so batch and month-close runs agree.
2. **Reads are narrow.** The engine stays pure; the snapshot carries sibling receipts whose file hash matches one of this profile's, and sibling expenses in this profile's (currency, amount) buckets. Nothing else crosses, and the report names the other profile and never its amounts, vendors or dates.
3. **R8** (`ENGINE_VERSION` 4): same `contentSha256` is EXACT, same purchase by `matchScore` is SUGGESTED. One finding per pair with a key that sorts the two ids, emitted by each profile's own run. Never in Fix all.
4. **Writes across profiles** happen only through `KEEP_ONE_OF_PAIR`, and only when the caller owns both profiles (`ownsProfile`) at the moment of the request; the other side's versions are re-checked; deletes use the existing soft-delete with the 30-day undo; the audit row is written in both profiles.
5. **"Both are right"** stores the dismissal in both profiles.
6. **To review** rows carry `alsoIn {profileId, profileName}` from the same sibling set (hash match, live READY receipt).

## Consequences
- First code that reads another profile's rows; guarded by one function (`books-check/siblings.ts`) and by tests for a co-owner of one side, an accountant, a share, a deleted receipt and a different currency.
- Receipts uploaded before MUT-1092 and never backfilled have no hash: R8's file match covers hashed files only; the purchase match still sees their expenses.
- Plan gate unchanged (counts only on free plans).
