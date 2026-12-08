# MUT-1402 Money out, wave 3: "How was it paid?" (MUT-1420) and the two lists (MUT-1423)

epic-ops planner, 2026-12-08. Basel picked this at the board on 2026-12-08. Builds on
`plan/nav-shell` (`.claude/designs/nav-shell/plan.md` §10 category model A, §11 words option 1,
§13 picks), MUT-1417 directives (`plan/mut-1417`), MUT-1448 (server, In Review, 71da03f27,
ADR-480) and MUT-1418 (one Expenses page, In Review, e0d0b2468). Projects are postponed
(MUT-1462): nothing here touches projects.

Research: `research.md`. UX, flows, states, copy: `ux.md`. Wireframes: `wireframes.html`
(three alternatives, Basel's pick in the Epic Inbox).

## What already exists (reuse)

- **Bills** (MUT-308/309, ADR-360/361): `Bill` with issue and due date, partial payments;
  `BillPayment` posts read-only expenses; portal `BillsList` (payables strip per currency, Open /
  Overdue / Paid filter, currency tabs), `BillPayPane` (methods BANK, CASH), `ReceiptBillForm`
  (the review page's Expense · Bill switch), `billRules.ts` (`DEFAULT_TERM_DAYS = 30`,
  `TERM_CHIPS = [0, 30, 60]`, `billTone`, `billDueLabel`). Phone: `bills_screen.dart`,
  `bill_payment_sheet.dart`, `needs_receipt_screen.dart`, `receipt_review_sheet.dart`.
- **MUT-1448** (server): bills on every business profile (`access.bills: none` on personal),
  `PaymentMethod` + CARD, CHEQUE; `POST /v1/bill-payments` answers `receiptAsk: { expenseIds }`;
  `GET /v1/expenses/needs-receipt` widened; a receipt may be filed onto a posted expense; a posted
  expense may be marked No receipt.
- **MUT-1418**: `/p/:id/expenses?view=review|bills|receipts|needs`.
- **Post-save offer pattern:** MUT-648 IssueOffer (portal and phone) after saving income.

## Decisions (technical ones taken here; product ones marked *pending Basel*)

- **D1 Due days: 30, not 45.** Basel, 2026-12-08: bills default to due in 30 days, the owner
  can change it. The ticket's 45 (the meeting's example) is superseded. The setting is
  `Organization.billTermDays` (default 30, 0..365), edited in This profile › settings, used by
  every bill form and by "Not paid yet". `DEFAULT_TERM_DAYS` becomes the fallback only.
- **D2 The answers.** Paid: Cash · Card · Cheque · Bank transfer → the expense keeps
  `paidWith`. Not paid yet → a **Bill** (To pay) due on the bill date + the profile's days, the
  date changeable with the existing chips. *Pending Basel (pick):* the meeting listed "unpaid"
  and "due within N days" separately; the recommendation folds them into one answer with the due
  date shown and changeable, since an unpaid bill always has a due date.
- **D3 Route, not a second payable model** (category model A). A scan under review answers
  before it becomes anything (the review page's Expense · Bill switch is replaced by the
  question). A typed or already-saved expense answered "Not paid yet" goes through the new
  atomic `POST /v1/expenses/{id}/make-bill` (MUT-1468), which also serves Books check's fix
  (MUT-1422) and the phone's quick log.
- **D4 Later** never blocks a save: `paidWith` stays null. MUT-1422 turns "no answer" into a
  Books check item (for expenses created after the release, so old rows don't flood it). No new
  reminder or push.
- **D5 Cheques wait for MUT-1443.** Cheque records `paidWith: CHEQUE` (or a bill payment by
  CHEQUE) and nothing more. The ticket's "upload or scan the cheque", the issued cheque's
  "until it clears" state and a bounced cheque (an entry only, Basel) belong to MUT-1424, built
  on MUT-1443's model. Basel's "a post-dated cheque shows as Received, to clear" is the Money in
  side (MUT-1415). When MUT-1424 lands it adds the cheque step after the Cheque answer.
- **D6 Where the question is asked:** business profiles that can write bills see all answers;
  without bills write (firm submitter, accountant) the paid answers only; signed-out local mode
  the paid answers only (no bills there, ADR-360 d8). *Pending Basel (decision):* personal
  profiles: recommended no question at all (no bills, and the method changes nothing there).
- **D7 Batch:** a batch approve of scans never asks; those stay unanswered (Later). A single
  review asks.
- **D8 Pre-select, don't guess:** the vendor's last answer is pre-selected (as the suggestion
  engine does for category, MUT-1027); the scan's own reading (card slip, MUT-1421) pre-selects
  when that ticket lands. Nothing is saved without the person's tap.
- **D9 The two lists (MUT-1423)** are MUT-1418's **Bills** and **Needs receipt** views, not new
  pages: Bills opens on Open (unpaid), per-currency payables strip, overdue tone, days left
  (`billDueLabel`); both gain Supplier and Date filters in the URL. Row actions: Pay (Bills),
  Add receipt / No receipt (Needs receipt, exist).
- **D10 Pay, then the receipt:** `BillPayPane` offers Bank transfer · Cash · Card · Cheque; when
  the answer carries `receiptAsk.expenseIds`, the same drawer moves to "Add the receipt"
  (upload; on the phone scan; Later). Later leaves the posted expense in Needs receipt.
- **D11 Bills on every business profile in the portal:** `billsVisible`/`billsWritable` stop
  checking `profile.firm` and read `profile.access.bills` (the server publishes `none` on
  personal). Lands with MUT-1423 (first client ticket).
- **D12 Income side out of scope:** CARD/CHEQUE on the income form belong to Money in
  (MUT-1401), and CHEQUE there needs MUT-1443's fields (MUT-1448 refuses a CHEQUE receipt line
  without them).
- **D13 Icons:** our sets have no cash, card, cheque or bank icon. The methods are text choices
  (as `BillPayPane` today). An alternative that shows method icons needs a Claude Design order
  (moments pass) and builds without them until picked.

## Tickets and order

| Order | Ticket | Repo | Size | Build | Waits for |
|---|---|---|---|---|---|
| 1 | MUT-1468 Server: paidWith, make-bill, billTermDays | mini-crm | M | opus | MUT-1448 merged |
| 1 | MUT-1423 Portal: Bills and Needs receipt views, pay → add the receipt | mini-crm | M | sonnet | MUT-1448, MUT-1418 merged; pick (pay → receipt step) |
| 2 | MUT-1420 Portal: How was it paid? + due days setting | mini-crm | M | sonnet | MUT-1468, MUT-1423; pick |
| 3 | Phone: Bills and Needs receipt, pay → add the receipt | mutaba3a-flutter | M | sonnet | MUT-1448, MUT-1466, MUT-1441; pick |
| 4 | Phone: How was it paid? + due days setting | mutaba3a-flutter | M | sonnet | MUT-1468, phone ticket above; pick |

Then MUT-1422 (Books check rules, reads `paidWith` null), MUT-1421 (pre-select from the scan),
MUT-1443 → MUT-1424 (cheque step after the Cheque answer).

## Telemetry

- `expense_paid_answered {answer: cash|card|cheque|bank|unpaid|later, source: scan|manual|quick|books_check, surface}`
- `bill_receipt_asked {surface}` and `bill_receipt_added {how: scan|upload, surface}` / `bill_receipt_later`
- `bill_term_days_changed {days}`
- `expense_view_opened` (MUT-1418) gains `filter: supplier|date` when used.
Success (epic Shape): share of new expenses with a payment answer; Needs receipt rows cleared
within 30 days.

## Adversarial pass (plan-eng-review checklist, done by the planner)

- *Double counting on make-bill:* the expense is soft-deleted in the same transaction as the bill
  is created; the bill is not spend until paid (ADR-360). Test: spent totals, payables, VAT summary
  and P&L before/after. Fixed in MUT-1468 AC7.
- *Closed month:* make-bill on an expense in a closed month refuses (existing close rule).
- *Receipts:* moved, not copied; a receipt already on a bill stays one-of (ExpenseReceipt CHECK).
- *Retry:* Idempotency-Key on make-bill; the phone queues `paidWith` offline but make-bill needs a
  connection (the sheet says Offline and keeps Later).
- *Statement-made expenses* already prove payment by a bank row: make-bill refuses
  `FROM_STATEMENT`, and the question pre-selects Bank transfer for them.
- *Customer-linked expenses* (re-billed to a client): a bill has no customer; refuse rather than
  drop the link silently.
- *Old phones* without the question keep working: `paidWith` is optional.
- *Accountant desk* reads `paidWith` through the existing expense read (no new scope).

## Revision 1 (after the ux-architect, 2026-12-08)

Wireframes published: https://claude.ai/artifact/MGjvejp49rgjujSVcvNo2b (A recommended). Epic
Inbox: pick `mut-1420-1208135934`, decision `mut-1420-1208135934-2`.

- **D8 narrowed:** pre-select only from evidence: the vendor's last answer (including Not paid
  yet), the document's reading (MUT-1421), a statement row (card statement → Card, bank
  statement → Bank transfer). The phone keypad pre-selects nothing.
- **D10 depends on the pick:** A = an optional receipt slot inside Record payment; B = the
  "Add the receipt" step after paying; C = nothing asked, the row shows in Needs receipt.
- **D3 gap:** choosing Not paid yet hides Customer (a bill has none) and shows a field error
  when one is already set, instead of letting make-bill refuse it. Category stays (Bill has
  `categoryId`; the ux note saying otherwise is wrong).
- **Due chips follow the setting:** On the bill date · N days · 60 (90 when N is 60), replacing
  the fixed `TERM_CHIPS`.
- **Closed month:** the four paid answers may be set on an expense in a closed month (no money
  changes, it shows in history); Not paid yet stays refused there. *Pending Basel (decision).*
  MUT-1468 therefore lets `PATCH paidWith` through the close guard.
- **Offline phone:** Not paid yet is disabled with "Offline" unless the builder finds bill
  creation already queues offline.
- **Telemetry:** in A and C, no answer at save counts as `answer: none`, not a Later tap.
- **Batch:** if A is picked, the Receipts selection bar gains C's bulk "Paid with…".

## Revision 2: Basel's answers (2026-12-08, ~14:20)

- **Pick: A** (ask in the form before saving; receipt slot in Record payment). **Decision: yes to
  all four:** one "Not paid yet" with the due date shown; personal profiles are not asked; the
  paid answers may be set in a closed month (make-bill stays refused there); Hebrew bill labels
  say חשבון, not חשבונית.
- **New: payment accounts** (his words: "a card that ends with 4 numbers, or bank account …
  businesses can have multiple cards or multiple bank accounts … like how we track cheques …
  statements when uploaded should also be linked to specific cards or specific bank accounts").
  - **D14** A profile keeps `PaymentAccount`s: CARD by its last 4 digits, BANK by bank code and
    last 4; label, one default per kind, archive. Only the last 4 digits ever (as MUT-791's
    `accountTail`); no full number, expiry or CVV; a label with 5+ digits is refused; never in
    logs, Sentry or PostHog. (`docs/admin-panel/06-SECURITY.md` is not in the repo; the rule goes
    into the MUT-1472 ADR.)
  - **D15** `paymentAccountId` on Expense, BillPayment and income Payment; the kind must match the
    method; omitted → the kind's default. CASH and CHEQUE take none (cheques: MUT-1443).
  - **D16** Statements link to an account: auto by the reader's `kind` + `accountTail`, else a
    one-tap suggestion; confirmed rows carry `paidWith` (card statement → CARD, bank → BANK) and the
    account. Own-transfer detection uses the accounts' tails.
  - **D17** Not folded into MUT-1468 (already being built): new server ticket MUT-1472 after it;
    clients MUT-1473 (portal) and MUT-1474 (phone) add the account picker to the forms MUT-1420,
    MUT-1423, MUT-1469, MUT-1470 build, plus the income Received form and statement review.
  - The picker sits inside A's form after Card or Bank transfer; its shape and where accounts are
    managed are a new pick (`accounts-wireframes.html`, three alternatives).
- **Tickets now:** MUT-1468 (server, building) → MUT-1472 (server, accounts; L, opus) → MUT-1473 /
  MUT-1474 (accounts UI; wait for the accounts pick). MUT-1420, MUT-1423, MUT-1469, MUT-1470 build
  A without the picker; the account tickets add it.
- **D10 settled by pick A:** the receipt is an optional slot inside Record payment (upload on the
  portal; scan or upload on the phone), filed onto `receiptAsk.expenseIds` after the payment
  posts; left empty, the posted expense is in Needs receipt. No separate "Add the receipt" step.
- **Refined A** (ux.md §8b, wireframes-a.html, https://claude.ai/artifact/85zNJALY4mpazfw4EpfBnh):
  question under amount and date; tap the chosen answer again to clear it; due chips On the bill
  date · N · 60 (90 when N ≥ 60); Customer hidden for Not paid yet; Hebrew חשבון everywhere.
  Sent to Basel once as `mut-1420-1208142237` (builders follow it unless he objects).
- **Accounts pick** `mut-1472-1208142237` (https://claude.ai/artifact/7iV5gUWL28baqDVZZS2w8B, B
  recommended: one default line "Isracard •••• 4417 · Change", added inline) and its five rules
  `mut-1472-1208142237-2`. MUT-1473 AC1 (a This-profile list) holds only if A is picked.

## Revision 3: accounts B (Basel, 2026-12-08)

- **Pick B, yes to all five rules:** one line "Isracard •••• 4417 · Change", added inline, no
  settings page; submitters pick but can't add; per profile; vendor's last account before the
  default ("As last time"); card income goes into the bank account it settles into ("Into Leumi
  •••• 5521"); a statement with no last 4 digits asks "Which card?".
- Refined B: `accounts-b.html` (https://claude.ai/artifact/MoUAvrzSjjHafg6wF5LVnd), ux.md §9b.
  Sent back once with the card-slip question as `decision` (builders follow refined B unless he
  objects). Server consequences on MUT-1472 (comment 16381): write roles, vendor last-payment
  read, income CARD takes a BANK account, `accountSuggestion.tail: null`.
