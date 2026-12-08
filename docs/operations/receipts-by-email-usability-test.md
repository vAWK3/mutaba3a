# Usability test: receipts by email (MUT-1080, epic MUT-1067)

Run at stage 2 of the launch (selected paid accounts, after stage 1 has had a clean week), with people who have the
`email_receipts` grant. The epic's bar: **at least 4 of 5 people finish every task without help**, and every problem is
fixed or filed. The session script follows `ux.md` §9 (the QA scenarios), turned into things a person is asked to do.

## Who (5 people, at least)

| # | Who | Language | Surface |
|---|---|---|---|
| 1 | A freelancer, personal profile | Arabic | Phone (iPhone) |
| 2 | A freelancer, personal profile | Arabic | Portal |
| 3 | A small firm's owner, business profile | Arabic | Portal, then phone |
| 4 | A firm's bookkeeper or an accountant with a client profile | Arabic or Hebrew | Portal |
| 5 | A person in Hebrew | Hebrew | Phone (the portal only if `HEBREW_UI` is on) |

- Two of the five use Gmail, one Outlook or iCloud, so the automatic-forward task is tried on each.
- Everyone has a real purchase email in their inbox (an order, a supplier invoice, a booking). Ask them to find one
  beforehand; do not supply a sample: the point is a real email.
- Granted before the session by the operator (Operator › account › features › `email_receipts`). Check they are on a
  paid plan with room in the month's cap.

## Setup (the facilitator, 10 minutes before)

- The person's account has **no** senders other than the account email, and has never seen the first-run card
  (`users.receiptEmailIntroSeenAt` empty: a person who never opened the card; ask Basel to clear the column for a tester who has).
- The recording tool and consent: record screen and voice only with the person's yes, say it is the app being tested,
  not them. Store recordings in the research folder, not the repo; no recording leaves it.
- A second device or tab ready for the confirmation link.
- Say once: "Think aloud. I won't help unless you ask or you are stuck for two minutes. If you ask, I'll note it and
  give the smallest hint."

## Tasks

Each task has what the person is told (in their language, as the person would say it), what success looks like, and what
to watch. Mark each: **done alone**, **done with a hint**, **not done**.

| # | Told | Success | Watch for |
|---|---|---|---|
| T1 | "You want your receipts to arrive without photographing them. Find how." | They open Receipts and reach the receipts-by-email card or strip, and see the address. Under 60 s. | Did the first-run card explain itself without a sentence? Did they find Copy? |
| T2 | "Send yourself a receipt from your email." | They copy the address, open their mail app, forward the purchase email to it. The email arrives in To review with the «من البريد» icon within about a minute. | Did they copy (not retype)? Did they try their other email address first (not added yet)? Did they wait or give up? |
| T3 | "Open it and file it." | They open the receipt in To review, check the read fields, pick a category, approve. | Did they notice the email icon and what happens on hover or tap? Did they understand "To review"? Did they correct a wrong field? |
| T4 | "You'd like to forward from your work address too." | They open the sheet, add the address, receive the link, confirm it in the other tab, and see it Verified. | The wait for the link; the expired-link and resend path if it happens; whether they understood why a link was needed. |
| T5 | "Forward something from that new address." | The email files like the first one. | Whether they know the difference between the two addresses in the list. |
| T6 | "Make Gmail (or Outlook) send receipts by itself." (Gmail users only; Outlook and iCloud: skip) | They find the automatic forward row, follow the help link, set up the filter, and when Gmail asks to confirm, tap Confirm in Gmail in the app. | The Gmail confirmation card; whether they understood it was Gmail asking, not us. |
| T7 | "What happened to the email you sent about the shipping?" (the facilitator forwards a shipping update from the person's account, or the person forwards one) | They find Recent emails and read «ليس إيصالًا · تحديث شحن». | Whether Recent emails was found; whether the wording was enough. |
| T8 | "Imagine you hit the month's limit. What would you do?" (talk only; do not change data) | They say See plans, or "it waits until the 1st". | Whether they understood the hold. |

## What to record (one row per person, per task)

| Field | Values |
|---|---|
| Person, language, surface, account type | |
| Result | done alone / done with a hint / not done |
| Time | seconds, T1 to T5 |
| Where they hesitated or went wrong | one line, in their words |
| A hint given | which, and when |
| Quote | one line |

## Pass and what happens next

- **Pass:** at least 4 of 5 people reach **done alone** on T1 to T5 (T6 to T8 are reported but do not fail the test).
- Every problem becomes a Jira ticket in MUT (label `usability`, child of the epic MUT-1067) with the task, the quote and
  a proposed fix; fixes that change what a person sees follow the product rule (Basel decides screens and copy).
- A failed bar means fix and run again with new people on the failed tasks, not a stage-3 release.
- Post the findings on the epic MUT-1067: the table above filled in, the tickets, and the pass or fail.

## Not part of this test

- The cap numbers and plan pricing (plan data, not UI).
- The accountant's client-view addition (Q-B2) unless Basel allowed it; if allowed, add one task for the person in row 4:
  "Add your own address for your client's profile."
- Hebrew on the portal while `HEBREW_UI` is off.
