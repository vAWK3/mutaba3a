# ADR-380 (draft, lands with MUT-1060): Books check is a deterministic server engine with stored findings

Status: proposed (epic-ops planner, 2026-12-02). Number to be confirmed against `.claude/DECISIONS.md` at merge (ADR-379 is the highest on mac-main 8853d7a79).

## Context
Receipts arrive in batches and are read by OCR (often with blank fields) while expenses are typed by hand. Nothing links the two, so approving a batch doubles expenses. The portal and phone both need the same answers.

## Decision
1. One server engine (`server/src/books-check/`) computes findings from a snapshot of one profile; it is pure, deterministic, no LLM and no third-party call during a run (FX rates come from our own `FxDailyRate` table, filled before the run).
2. Findings are stored per run with a stable `subjectKey` and a `dataFingerprint`; dismissals hold while the fingerprint is unchanged.
3. Two confidence levels. Only EXACT findings of R1/R2/R5 can be applied in bulk; everything else is one at a time.
4. Applying goes through the existing store methods and their invariants (If-Match versions, filing limits, bill-posted read-only). Each apply records its inverse; undo is per item and refuses when the records moved.
5. Books-check deletes are soft with a 30-day deferred purge so they can be undone.
6. Views (portal, phone) only render findings and call the actions; they never match.
7. Gated on the payer's plan: paid plans get findings and actions; Starter and trial get counts only.

## Consequences
- New tables `BooksCheckRun`, `BooksCheckFinding`, `BooksCheckDismissal`, `BooksCheckFixAll`, `FxDailyRate`; new receipt columns `contentSha256` (shared with MUT-1067), `uploadBatchId`; expense `occurredTime`.
- MUT-971 and MUT-601 read counts from this engine instead of their own queries; MUT-1027's later duplicate flag reads R6.
- Rule changes bump `engineVersion`; a new version re-emits findings (dismissals keyed by subjectKey survive when the fingerprint holds).
