# Usability test: Books check (MUT-1064, epic MUT-1055)

Run at stage 1 of the launch (the feature on, the website quiet), by Basel himself: no in-app survey, no self-declaration
form. The epic's bar: **at least 4 of 5 people finish a batch review without help**, or the gaps are filed and fixed
before the website block is published. The tasks use the finding types Basel's own books produce (the 2026-12-02
batch of 22 receipts for the نال profile, shaped in `server/src/books-check/__fixtures__/batch-2026-12-02.ts`).

## Who (5 people, at least)

| # | Who | Language | Surface |
|---|---|---|---|
| 1 | Basel, a business profile with a real batch | Arabic | Portal |
| 2 | Basel, a personal profile | Arabic | Portal |
| 3 | A pilot accountant's client, small business | Arabic | Portal |
| 4 | A second pilot client or accountant with a client profile | Arabic or Hebrew | Portal |
| 5 | A person on a free profile (Starter) | Arabic | Portal |
| (phone) | Any of 1 to 4, again | Arabic | Phone, once the build with the Books check is out |

- Persons 1 to 4 are on a paid plan (full report); person 5 sees the counts and the teaser only.
- Everyone brings a **real batch**: a folder of their own receipts, 10 or more, with at least one receipt for an expense
  already recorded and one copy of a file. Do not supply samples.
- Hebrew on the portal only while `HEBREW_UI` is on; the phone rounds wait for the phone release.

## Setup (before)

- The feature is on for the account (`books_check`, stage 1 of `docs/operations/before-release.md`); the account has not
  opened the Books check before.
- Recording of screen and voice only with the person's yes; say it is the app being tested, not them. Recordings stay in
  the research folder, never the repo.
- Say once: "Think aloud. I won't help unless you ask or you are stuck for two minutes. If you ask I'll note it and give
  the smallest hint."

## Tasks

Each: what the person is told (in their language, as they would say it), what success looks like, what to watch. Mark
each **done alone**, **done with a hint**, **not done**. The finding types match what Basel's batch produced.

| # | Told | Success | Watch for |
|---|---|---|---|
| T1 | "Add these receipts to MTB3A." | They upload the batch in one go; the bar appears on Receipts with "{n} matched, {n} need you" within about a minute. | Did they drop the files together? Did they notice the bar? |
| T2 | "See what it found." | They press View and reach the report; they can say what the groups are (copies, receipts for recorded expenses, ...). | Did they read the rows or skip to the bar? Did «exact» and «possible» read as different? |
| T3 | "Put right the ones it is sure of." (dollar invoices against shekel expenses with a recorded conversion, and the one byte-identical copy) | They press Fix exact; the rows leave at once; they can say how many were fixed. | Did they trust the button? Did they look at a row first? |
| T4 | "There are two documents for one payment, the invoice and the receipt. Deal with it." (the invoice and receipt pair) | They use the row's action to record them as one expense, or dismiss with a reason they can say. | Did they find the action? Did the pair read as one payment? |
| T5 | "One amount is off by a few agorot. Decide." (153.00 against 153.03) | They read both amounts, then use the receipt's amount or dismiss. | Did the two amounts read left to right? Did they know which side was which (Receipt, Expense)? |
| T6 | "Undo what Fix exact did." | They press Undo in the notice (or the report's own Undo) and the rows come back where they were. | Did they find Undo in time? Did they understand that a changed record stays? |
| T7 | "That one is not a match. Hide it, then bring it back." | They press Not a match (or Dismiss), then find Dismissed at the bottom and Restore. | Did they find the dismissed list? |
| T8 | (person 5 only) "Find out whether this works on your plan." | They open Books check on the free profile, see the counts, and find See plans. | Did the teaser read as a teaser? Did they press See plans? |

## What to record (one row per person, per task)

| Field | Values |
|---|---|
| Person, language, surface, plan | |
| Result | done alone / done with a hint / not done |
| Time | seconds, T1 to T3 |
| Where they hesitated or went wrong | one line, in their words |
| A hint given | which, and when |
| Quote | one line |

## Pass and what happens next

- **Pass:** at least 4 of 5 people reach **done alone** on T1 to T6 (the "batch review"). T7 and T8 are reported but do
  not fail the test; T8 counts only for person 5.
- Every problem becomes a Jira ticket in MUT (label `usability`, child of the epic MUT-1055) with the task, the quote and a
  proposed fix; a fix that changes what a person sees follows the product rule (Basel decides screens and copy).
- A failed bar means fix and rerun on the failed tasks with new people, then publish the website block (stage 2), not before.
- Post the findings on the epic: the table filled in, the tickets and the pass or fail.

## Not part of this test

- Plan limits and prices (plan data, not UI).
- The accountant's view of a client's report beyond the person-4 round.
- Hebrew on the phone before its build.
