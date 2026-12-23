# MUT-1371 Receipts and documents library follow-ups: Shape (epic-ops planner, 2026-12-23)

Planned against mini-crm `mac-main` 8529193c1 and mutaba3a-flutter `mac-main` a00d48e3.

## Problem

The receipts library (MUT-255/260, v2 MUT-1331) and the period downloads (MUT-314, MUT-1170/1171) shipped with a
handful of loose ends. On the portal, junk in To review cannot be deleted. The period download still offers the
receipts-only zip while the phone already offers the Documents zip, so the two disagree. A very large Documents zip
can outlast Cloud Run's 900 s request. The server leaves abandoned uploads behind forever. The gallery keeps saying
"Reading…" until it is reloaded. A refused zip throws the person's selection away. None of these is a new feature:
each one makes something people already use do what they expect.

## Who it is for

- A freelancer or small-firm owner who scans or forwards receipts and clears To review on the portal at the desk
  (usually in a batch, end of week or month).
- Their accountant, who downloads a period's papers from the portal or from a share link.
- The phone user who downloads a period's Documents zip on the phone (MUT-1171).

## Jobs

- When a wrong photo, a duplicate or a non-receipt lands in To review, I want to delete it on the spot, so that
  the To review count means real work.
- When the expense is already recorded, I want to put the receipt on it, so that I don't create a duplicate
  (MUT-429; now served by MUT-2178's Link to…, see below).
- When I download a month for my accountant on the portal, I want the same Documents zip the phone gives me
  (receipts and the documents I issued), so that I send one file.
- When the period is big, I want the zip to be prepared and handed to me when it's ready, so that the download
  doesn't break halfway.
- When a zip is refused as too big, I want my selection kept, so that I drop a few and try again.
- When I upload a pile, I want the cards to turn from Reading… to read by themselves.

## What exists today (checked in the code, 2026-12-23)

| Child | State on mac-main | Plan |
|---|---|---|
| MUT-429 file onto an existing expense | **Mostly built by MUT-2178** (Done): Link to… on a To-review file lists Matches, then bills, expenses, issued documents; an expense target calls `POST /v1/receipts/{id}/file`. `LINKED_PAPERS` is on in `production.tfvars`. Gap: every refusal shows one generic "couldn't link" banner; no QA flow links to an expense. | Rewrite: plain refusals (too many receipts, expense deleted, already filed) + QA flow `portal.linked-papers.link-to-expense`. No new screen. |
| MUT-430 delete from the gallery | Not on the main review page (`ReceiptReview.tsx`). The Books check drawer (MUT-2091) has Delete with `InPlaceConfirm`; `useDeleteLibraryReceipt` exists. The phone already deletes (MUT-1327) with Undo. | Build on the portal; UI → wireframes. |
| MUT-818 sweep unfinished uploads + budget | No sweep exists (only the expense-move abandoned rule). `startExpenseReceipt` applies the budget only when `uploadLimiter` is passed (agents). | Build (server). |
| MUT-934 poll the gallery | `useReceiptsPage` has no `refetchInterval`; only `useReceipt` polls. | Build (portal, no new UI). |
| MUT-947 prove the statement reader | Bench data on disk is Isracard only (`~/Work/Barmajiyat/Mutaba3a/expense-import/statements`). | Build once real statements of another bank are on disk (inbox item to Basel). |
| MUT-1173 portal Documents zip | `DownloadPeriodRow` and `PeriodDownloads` offer `report`, `receipts` (+ `vat-detailed`); `PeriodDownloadType` excludes `documents`. | Build; UI → wireframes. |
| MUT-1194 large Documents zip | MUT-1640 (88dbee92a) added `POST/GET /v1/period-downloads/documents-job` behind `DOCUMENTS_ZIP_JOB` (default false) and `background: true` on the ticket. Neither client uses it. | Phone uses the job (Flutter); the portal's use of it lands in MUT-1173. UI → wireframes. |
| MUT-1337 From phone source | `ExpenseReceipt.source` is `UPLOAD`/`EMAIL`. The server already knows a phone call: `principal.sessionKind === 'device'` (`usage/kinds.ts` `doorOf`). Phone parses `source == 'email'` only, so a new value is safe. Basel 2026-12-06: no source filter now. MUT-2181 needs "portal or phone". | Server-only: set `PHONE` from the device session; wire `phone`. No phone change, no filter. |
| MUT-1343 selection survives a refused zip | `useReceiptSelection` keeps state in memory only. | Build (portal, no new layout). |

## Usage (PostHog 304889, last 60 days, raw counts, no test-traffic filter configured)

- `receipt_filed`: 36 events from 3 people. `receipt_preview_opened`: 3 from 2.
- `period_downloaded`, `documents_zip_downloaded`, `documents_zip_refused`, `receipts_selected_downloaded`,
  `receipts_zip_refused`, `receipts_filtered`: **never sent from production** (not in the taxonomy). The zip and
  filter work of MUT-1331/1585 has not reached production users yet, or nobody has used it.
- Sentry (30 days): no unresolved issue on receipts, uploads or period downloads.

So: small numbers, early in the library's life. These tickets are about correctness and trust before volume, not
about a measured drop-off.

## Success and the events that show it

- `receipt_deleted` (new, portal `place: review`; the phone's existing delete event is reused if one exists) — junk
  leaves To review; To-review age goes down.
- `receipt_filed` with `via: link_to` for an expense target (existing event / MUT-2178 properties) — fewer duplicate
  expenses.
- `period_downloaded` `file: documents` on the portal (extends the existing union), and
  `documents_zip_prepared` (new: `outcome: ready | failed | expired`, `seconds_bucket`) for the job path on both
  surfaces.
- `receipts_zip_refused` followed by `receipts_selected_downloaded` in the same session — the retry after a refusal
  works (MUT-1343).
- Server: `receipt_uploads_swept` count in the nightly job log (no PostHog; ops metric).

## v1 scope

The nine children as rewritten above, plus one new portal ticket only if the wireframe pick asks for bulk delete
(see open question 1).

## Later

- The stream refuses a background-sized Documents period (`PERIOD_TOO_LARGE`, reason `USE_JOB`) once both clients
  and old phone versions have moved to the job. An API contract other clients use: Basel's call when it comes.
- A "From phone" source filter on the gallery (Basel 2026-12-06: not now).
- Learning portal-vs-phone habits from `source` (MUT-2181).

## Out of scope

- Restore of a deleted receipt (ADR-461: the phone's Undo delays the DELETE; the portal does the same).
- Deleting a Filed receipt from the gallery (it is managed from its expense; MUT-430 AC).
- Any change to the receipts zip caps (200 files, 500 MB).

## Risks

- Delete is destructive: an Undo window (delayed DELETE, as the phone) avoids an "are you sure?", but a tab closed
  inside the window must still delete or still keep — decided in the plan (keep: the DELETE is sent on close via
  `fetch(..., { keepalive: true })`, and a failure leaves the receipt in To review, which is safe).
- The Documents job flag (`DOCUMENTS_ZIP_JOB`) must be on in production before either client relies on it; both
  clients fall back to the stream when the ticket says nothing about `background`.
- MUT-818's sweep deletes objects: it must only touch `PENDING_UPLOAD` rows older than 24 h and never a row whose
  upload completed in the meantime (conditional update, then object delete).
- MUT-947 needs real statements from Basel; it cannot be built on invented data alone.

## Open product questions (each with the recommended answer; *pending Basel*)

1. **Where does Delete live on the portal?** Recommended: on the review page, beside Move / Link to, with an Undo
   toast instead of a confirm (phone parity, principle "Undo instead of are-you-sure"); plus Delete in the gallery's
   selection bar for several at once. The wireframes show three alternatives. *pending Basel (pick)*
2. **How does a big Documents zip reach the person?** Recommended: the download row turns into "Preparing…" with a
   progress line, the person may leave, and the row offers Download when it's ready (the portal also shows it on
   return); the phone shows the same row and a local notification when ready. *pending Basel (pick)*
3. **Portal period download: replace the receipts zip with the Documents zip, or offer both?** Recommended: replace
   (MUT-1173's own words, and phone parity): one file the accountant needs. *pending Basel (pick, part of the
   wireframes)*
4. **MUT-947 data:** Basel drops two or three real statements of another bank (Hapoalim, Leumi, Discount, Arab
   Israel Bank, Bank of Palestine…) in `~/Work/Barmajiyat/Mutaba3a/statement-bench/` (outside every repo).
