# Supplier credit notes (MUT-1799, MUT-1800), plan

epic-ops planner, 2026-12-12, epic MUT-1402. Basel picked it from /epic-builder on 2026-12-12.
Research: `research.md`. UX, flows, copy: `ux.md`. Wireframes: `wireframes.html` (three
alternatives; Basel's pick pending). Branch `plan/mut-1799`; the first build branch (MUT-1799)
starts from it so these docs land with the first merge.

## Shape

**Problem.** A supplier's credit note (חשבונית זיכוי, إشعار دائن) is read today as a tax
invoice, a receipt or nothing; confirming it records a new expense, so spend goes up when it
should go down, and attaching it to an expense clears Needs receipt. Bills can only be lowered
by paying them, so a bill a supplier partly cancelled still shows the full amount due.

**For:** Business-profile owners and their bookkeepers/accountants (firm roles), Israel first.

**Jobs.** When a supplier sends a credit note, I want it recognised and set against the bill it
corrects, so what I owe and what I spent are right without asking my accountant. When nothing
matches yet, I want the credit kept on the supplier so I don't pay their next bill in full.

**Success (PostHog):** `receipt_kind_corrected` with `to: credit_note` or `from: credit_note`
falls over time (the reader gets it right); `supplier_credit_applied` by `matched_by`
(`reference` share high = the suggestion works); `supplier_credit_kept_open` then later applied;
zero credit notes confirmed as expenses (server refuses; `review_item_refused` reason).

**v1:** CREDIT_NOTE kind on scans (all intake paths share the reader); never spend, never proof;
phone shows the kind; supplier credits with apply/undo to bills and expenses on the server;
portal apply UI; bill outstanding net of credits everywhere it is read (phone included, via the
wire). **Later:** phone apply; VAT effect (D2, pending accountant); credits on supplier
statements; חשבשבת export of credits (MUT-1629 follow-up). **Out:** client credit notes
(MUT-1798); auto-apply (never); cash refunds from a supplier as money in.

**Risks.** Reader false positives: «זיכוי» appears in card refund slips («עסקת זיכוי») and gift
vouchers («שובר זיכוי»): titles only in the title zone, and those two phrases excluded. Bills'
outstanding feeds payment allocation, aging, payables strips and the phone: one function
(`billOutstanding`) must be the only reader. Closed periods for the spend effect (MUT-1810).

**Open product questions** (each with the recommendation the plan follows meanwhile):
- Q1 **decided, Basel 2026-12-12: A.** A credit applied to an already-paid expense lowers spend
  by the credit on the credit note's date; past months and reports already sent stay as they
  were. Built in MUT-1810.
- Q2 **decided, Basel 2026-12-12: A.** Apply inside the To review drawer (up to 3 suggested bills,
  referenced-number match pre-selected, amount capped), plus "Credit left · Apply" on the bill. MUT-1809.
- D2 VAT effect: pending the pilot accountant. Blocks only MUT-1811. Default approved by Basel:
  a credit reduces input VAT in the period it is applied.

## Decisions taken here (technical, RULES §3)

- **T1 One classifier.** CREDIT_NOTE extends `RECEIPT_DOCUMENT_KINDS` (MUT-1421); no second
  classifier. Title words (longest first, title zone only): he «חשבונית מס זיכוי», «חשבונית
  זיכוי», «תעודת זיכוי», «הודעת זיכוי»; ar «إشعار دائن», «اشعار دائن», «فاتورة دائنة»,
  «إشعار إضافة دائن»; en "credit note", "tax credit note", "credit memo", "credit invoice".
  «חשבונית מס זיכוי» wins over «חשבונית מס» (same rule as «חשבונית מס קבלה»). Excluded as
  titles: «עסקת זיכוי» (card refund slip), «שובר זיכוי» (voucher), «إشعار مدين» / "debit note"
  (a debit note is a supplier charge: stays a tax invoice/bill). «إشعار خصم» is ambiguous across
  regions: not a title word in v1.
- **T2 Amount stays positive.** The kind carries the sign; a total printed negative (−1,170.00)
  under a credit title is read as its absolute value. `REFUND`/`OTHER_TENDER` keyword rules are
  not changed globally; `total.ts` gets a credit-note branch (when the classifier says
  CREDIT_NOTE, a «סה"כ זיכוי» / "total credit" row is a total, not a split sign).
- **T3 Referenced number.** The reader also reads the original invoice's number when the note
  prints it («בגין חשבונית מס' 12345», «עבור חשבונית», "ref. invoice", «على الفاتورة رقم») into
  `suggested.referencedNumber` (fill-absent, ADR-220). Used only for matching.
- **T4 Never spend, never proof.** CREDIT_NOTE: To review confirm refuses
  (`REVIEW_ITEM_OPENS_ONLY`, `why: CREDIT_NOTE`); `approveReceipt` refuses a new expense
  (`409 RECEIPT_IS_CREDIT_NOTE`) on every path (route, bulk confirm, MCP `file_inbox_entry`,
  email); Needs receipt proof excludes it (prisma `NO_PROOF_RECEIPT`, memory store);
  books-check `KIND_OF.CREDIT_NOTE = null` and a stored known kind never falls back to filename
  words; `receiptShownRank` ranks it with bills (2). Filing to an existing expense stays allowed
  (it's a document on it) but never counts as proof.
- **T5 Supplier credit is its own record** (`SupplierCredit`), not a negative expense or bill
  (ADR-004 positive minor units). Applications are append-only rows (`SupplierCreditApplication`,
  reversed, never deleted: MUT-566). `Bill.creditedMinor` and `SupplierCredit.appliedMinor` are
  denormalised sums of live applications, written in the same transaction under the profile
  lock, like `paidMinor` (ADR-360). Outstanding = gross − paid − credited; SETTLED when paid +
  credited ≥ gross. The bill-payment allocation adapter already carries `creditedMinor`
  (`bills/allocate.ts`, today 0n): it gets the bill's value.
- **T6 Caps.** An application ≤ min(credit left, target left) in the same currency: a bill's
  outstanding, or an expense's amount less credits already on it. Different currency: refused
  (`CURRENCY_MISMATCH`); no conversion in v1.
- **T7 Suggestions, never auto.** Rank: (1) a live bill or expense of this profile whose
  `reference`/receipt document number equals `referencedNumber` (digits-normalised), same
  vendor when known; (2) same vendor + currency, open bills with outstanding ≥ amount, issued
  within 180 days before the credit date, nearest amount first; (3) same for expenses. Max 5.
  Pure function `supplier-credits/suggest.ts`.
- **T8 VAT seam.** `supplier-credits/vat-effect.ts` exports `supplierCreditVatEffect(credit,
  application)` returning `{ kind: 'NONE' }` in v1; `summaries/vat-summary.ts` calls it and adds
  nothing. MUT-1811 replaces the body after the accountant answers D2. Read net/VAT of the note
  are stored on the credit (`netMinor`, `vatMinor`) for that day, never reported now.
- **T9 Flags.** None for MUT-1799 (correctness fix; the chip ships on the same per-kind
  precision bar as MUT-1421: report precision before merge, and if CREDIT_NOTE < 90% the
  classifier returns it at rule 0.5 so no chip shows, while T4 guards still apply to a
  person-set kind). `SUPPLIER_CREDITS` server switch (env in `config.ts`, off by default, routes answer 404 while
  off, like `INVOICE_INBOX`; not a per-user grant in `features.ts`) for MUT-1800's routes; the
  portal reads it from `/v1/me` and hides the UI until MUT-1809 is QA'd.

## Sprint build mode (Basel, 2026-12-12)

Builders build and merge one ticket after another, no QA per ticket; one QA pass before the
release. So: every ticket merges on its own and leaves main shippable (MUT-1799 is a
correctness fix with no flag; MUT-1800/1809/1810 sit behind `SUPPLIER_CREDITS`, off by
default, so a half-built chain is dark); each ticket still writes its `qa/features` entry and
tagged spec, which the final pass records; affected tests per ticket, full suites once at the end.

## Tickets and order

| # | Key | Repo | What | Build | Size | Waits on |
|---|---|---|---|---|---|---|
| 1 | MUT-1799 | mini-crm | CREDIT_NOTE kind: reader, guards, chip, OpenAPI, events | sonnet | M | — |
| 2 | MUT-1808 | flutter | Phone shows CREDIT_NOTE in To review; no confirm for it | sonnet | S | 1 |
| 3 | MUT-1800 | mini-crm | Server: supplier credits, apply/undo, bill outstanding, suggestions, VAT seam | opus | L | 1 |
| 4 | MUT-1809 | mini-crm | Portal: apply from To review and bill; lines on bill/expense; credit left | sonnet | M | 3 (pick: A) |
| 5 | MUT-1810 | mini-crm | Spend nets credits applied to paid expenses | opus | M | 3 (Q1 decided: A) |
| 6 | MUT-1811 | mini-crm | VAT effect of supplier credits (D2) | opus | S | accountant |
| 7 | MUT-1812 | flutter | Phone: apply a credit note (follow-up) | — | — | 3, 4 (not planned now) |

