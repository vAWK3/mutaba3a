# MUT-1444 Shape: one To review for everything that arrives untyped (in and out)

Planner, 2026-12-08. Basel's scope change (MUT-1444 comment 16446): anything that arrives and can't be sorted or
filed with confidence goes to **one neutral inbox**, money in and money out: receipts, invoices, cheques, statements.
Research: `research.md`. Terms: Confluence "Intake and triage terms (MUT-1444)" (page 38371329, housekeeper).

## Problem

Paper reaches MTB3A by camera, email, upload, the person's own Claude and statement PDFs. Today each source waits in
its own place: Expenses › To review (scans, email), Income's invoice copies To review (MUT-507/509), the statement
review (MUT-791, dark), the planned "From Claude" review (MUT-1391/1392), the planned cheque To confirm (MUT-1483/1415),
the person's Unsorted inbox (ADR-048) and Books check. A person has to know five places, and an item whose direction
the reader can't tell (a cheque, a PDF that is either a supplier's invoice or the person's own) has nowhere to go.

## Who

The owner or bookkeeper of a business or personal profile, phone at the counter, laptop at month end, often with 2+
profiles. Not the accountant (reads the books, never sees items before they are confirmed; MUT-1415 AC7).

## Jobs

- When I throw a paper at MTB3A (photo, forward, upload, Claude), I want it read and waiting in one place, so I never
  wonder where it went.
- When I sit down to catch up, I want to see only what needs me, each row saying what's missing, so I confirm clean
  ones in bulk and fix the rest in one drawer.
- When MTB3A can't tell income from expense, or which profile, I want one question, not a form.

## The line (planner's decision, pending Basel only where marked)

**To review = before the books. Books check = in the books.** Nothing counts as money until a person confirms it
(MUT-506 review-first, MUT-1483 AC3). Once confirmed, gaps on the record (Later answers, Needs receipt, cheque with no
image, a חשבון עסקה with no קבלה, copies already saved in two profiles) belong to Books check, the audit report.
Consequences:
- MUT-1422: "How was it paid? · Later" and the other expense rules are Books check rules, not review rows. (Changes the
  ticket title's "Later answers" item: they do not enter the inbox.)
- MUT-1362: the upload-time warning is a review row mark ("Also in <profile>"), R8 stays in Books check.
- MUT-1421: the document kind (receipt, bill/חשבון עסקה, tax invoice, קבלה, cheque, invoice I issued, statement) is a
  chip on the row, correctable in one tap; it decides where Confirm files it.

## What enters

| Source | Item | Direction from |
|---|---|---|
| Camera / upload (receipts) | one document | reader kind (MUT-1421); cheque by CMC-7 (MUT-1401 §13.1) |
| Email-in (MUT-1067) | one per attachment | reader; cheque direction rule C10 (MUT-1483) |
| Invoice copies (MUT-507) | one per document | always Income |
| Statement read (MUT-791/1358) | **one row per statement**, opening its existing review | its kind (card/bank) → Expense |
| From Claude (MUT-1391) | **one row per batch**, opening its review | Expense |
| Unsorted capture (ADR-048) | one per entry, no profile | its `kind` |
| Unsorted cheque (MUT-1483 AC5) | one | unknown → "Income or expense?" |

Direction: Income · Expense · Unknown. Unknown asks "Income or expense?" as the row's primary action.

## Success (PostHog, through the telemetry gate)

`review_opened {surface, count, unknown_count}`, `review_item_confirmed {source, kind, direction, changed_kind,
changed_direction, bulk}`, `review_item_rerouted {from_kind, to_kind}`, `review_item_dismissed {source}`. Measures:
median days from arrival to confirm; share of items confirmed without a change; Unknown share falling over time.

## v1

One list (placement = Basel's pick), one row anatomy (source, what was read, what's missing, one action), one review
drawer per kind (existing drawers reused), bulk confirm for clean rows, re-route (kind, direction, profile) without
re-uploading, one count. Server: one read model over every source (adapter per source) and one re-route write.
Behind `REVIEW_INBOX`.

## Later

Learned routing per vendor ("always to Business"), auto-file for repeat vendors above a threshold (only if Basel asks),
WhatsApp intake (MUT-1081), iPad layout polish.

## Out

Accountants' view of items before confirm; a new reader; changing Books check's engine.

## Risks

Re-routing between tables (receipt ↔ invoice copy ↔ cheque) must keep the file, the read and the meter once;
co-owned profiles must not leak another owner's Unsorted items; the count must stay calm (one badge).

## Product questions (each with the recommendation, pending Basel)

1. **Placement** (the wireframe pick, A/B/C).
2. **Name:** keep **To review / للمراجعة / לבדיקה**, widened to in and out (recommended; housekeeper and MUT-1067
   research rule out a second name). Unknown-direction rows carry the question, not a new place name.
3. **Profiles:** the list shows the current profile's items plus the person's Unsorted items (no profile) with
   "Which profile?" (recommended), not every profile at once.
4. **Income › invoice copies To review (MUT-509):** absorbed into the one list (recommended), not linked.
5. **Later answers:** Books check, not the inbox (recommended, the line above).
