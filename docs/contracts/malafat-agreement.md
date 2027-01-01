# MTB3A and Malafat agree: the list to check (MUT-2769)

One connected test firm with the money switch **on** (`moneyOwnerMtb3aAt`), in Malafat's QA environment, which runs an
MTB3A of its own (`qa/mutaba3a.sh` there). A row passes when it is done in each app, read back in the other with the same
figures, and has a recorded, passing flow. The switch stays off for real firms until Basel turns it on.

Flow names: `web.money.*` is Malafat's `qa/features/web/money.yaml`; `portal*.` is this repo's `qa/features`. **Missing** =
no flow covers it. **Not run** = written, never passed. Existing Malafat flows mostly run with the switch off, so each
needs a run with it on before it counts here.

## Records

| # | Case | Done in Malafat, read in MTB3A | Done in MTB3A, read in Malafat | Must be the same |
|---|---|---|---|---|
| 1 | Agreement: fixed fee, installments, retainer, contingency | `web.money.fee-agreement`, `fee-agreement-split`, `retainer-agreement`, `contingency-agreement`; reading it in MTB3A: `web.money.fee-agreement-in-mtb3a` (not run), fixed fee with installments | Agreements are made in Malafat only (its matter owns them) | Client, matter, each installment's amount, currency, due date, VAT basis |
| 2 | Payment | `web.money.payment-one-item`, `payment-several-items`; reading it in MTB3A: missing | `portal.malafat-firm-money.pays-installment` (not run); read in Malafat: `web.money.both-apps-agree` (not run) | Amount, date, method, what it paid, what is left ready to apply |
| 3 | Correct and reverse a payment | `web.money.payment-correct`, `payment-reverse` | Reversing: `web.money.mtb3a-corrections-in-malafat` (not run). A Malafat payment is corrected in Malafat only; MTB3A's portal reverses it | The entry is owed again once; one reversal |
| 4 | Credit and write-off | `web.money.lower-credit`, `lower-owed-invoice`, `lower-owed-retainer` | `web.money.mtb3a-corrections-in-malafat` (not run) | Owed after the credit, and its reason |
| 5 | Expense with its receipt | `web.money.add-expense`, `matter-expenses`, `receipt-review` | `web.money.both-apps-agree` (not run) for the amount and matter; its file: `web.money.mtb3a-expense-file` (not run) | Amount, currency, category, matter, file |
| 6 | Issued invoice, receipt, credit note | `web.money.issue-documents`, `issue-credit-note-paid` | `web.money.mtb3a-document-in-malafat` (not run; needs `QA_MUTABA3A_ISSUING=true`) | Number, type, total, allocation number, PDF |
| 7 | Client tax ID | `web.money.client-tax-id-to-mtb3a` | Part of `web.money.two-way-from-mtb3a`: check the number too | The number |
| 8 | Client and matter | `web.money.two-way-from-malafat` | `web.money.two-way-from-mtb3a` | One client on each side, one General matter |
| 9 | Income with no client, or before the matter exists | n/a | With a client and no matter: `web.money.both-apps-agree` (not run). With no client: missing (MAL-1935's list) | Goes on the General matter once Malafat sends it; nothing entered again |
| 10 | Tax withheld at source | After MAL-1906 | After MUT-2763's screens | Received, withheld, the entry settled by both |

## Totals

Read in both apps after rows 1 to 10, per currency: owed, overdue, received, withheld, ready to apply, expenses; for one
client, one matter and the firm. `web.money.both-apps-agree` (**not run**) does it for owed, overdue, ready to apply and a
matter's expenses. Malafat's figures are read from its screens, MTB3A's from the calls its portal makes, since Malafat's QA
environment does not serve the portal. Received and withheld are not in it yet (withheld waits for MAL-1906).

## Once, never twice

| # | Case | Covered by |
|---|---|---|
| 11 | The same payment entered in both apps | `portal.malafat-firm-money.same-payment` (not run); Malafat's question before saving: MAL-1935 |
| 12 | Two entries of one payment become one: the one with an issued document stays, otherwise MTB3A's | `portal.malafat-firm-money.join-pair` (not run) |
| 13 | The answer to a save is lost | `web.money.payment-correct-recover` for a correction; `web.money.save-answer-lost` (not run) for a new payment, an agreement and an expense (MUT-2685, MAL-1988, MAL-1989) |
| 14 | Double press, or the same request sent twice | Server tests; no flow needed |

## Other ways in

| # | Case | Covered by |
|---|---|---|
| 15 | A Personal card statement sends a row to the firm, and Malafat shows it | Missing |
| 16 | The Claude connector reads and adds the firm's expenses, for a person allowed to | Missing |
| 17 | A person with two sign-in emails sees the right profiles from each, and is told when one is missing | Missing; needs a decision on what the message says |
| 18 | Partner, Bookkeeper and associate, in each app | `server/src/__tests__/malafat-firm-matrix.test.ts` holds every answer; `web.money.origin-and-roles` |

## Before the switch is turned on for a real firm

1. MTB3A is released with MUT-2672, 2684, 2685, 2560, 2785 to 2788 and 1894, **before** the Malafat release that has
   MAL-1935: an older MTB3A ignores a matter marked General.
2. Every row above has passed with the switch on, on the release commits.
3. Clients made in Malafat before MAL-1935 have a General matter (`scripts/backfill-general-matters.ts`, Basel's command).
4. Basel turns it on.
