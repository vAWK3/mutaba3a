# MUT-1175 research: the five pieces Sondok needs first

Planner: epic-ops planner, 2026-12-05. Scope (Basel, 2026-12-05): walk-in customer (MUT-1177), card as a payment
method (part of MUT-1178), a minimal day close (part of MUT-1180), a higher document limit for the pilot (part of
MUT-1182), recording consent when a receipt is sent (MUT-1184). Server first, for the next api release.

This note does not repeat the market research. That research is in `~/Work/Barmajiyat/pos-research/`:
`cash-register-research.md` (rules, competitors, glossary), `sondok-compliance.html` (the same, as a page),
`accountant-legal-questions.md` (open questions) and `sondok-phase0-tickets-draft.md` (the ticket drafts). This note
keeps only what decides these five pieces, plus what the MTB3A code does today.

## The person's day

- **Who:** the cashier or owner of a small restaurant or dry cleaner. The first pilots are a restaurant on Loyverse
  and a dry cleaner on Rivhit. They use a phone or tablet at the counter, the customer is waiting, and a queue may be
  forming behind them. Most customers are anonymous and pay cash or card on the business's own terminal.
- **Today:** Loyverse issues no Israeli tax document. Rivhit does, but it is Hebrew-only and costs extra per register.
  The fallback is a paper receipt book, with the takings counted by hand at night.
- **What these pieces must not do:** ask the cashier for a customer record, slow the sale, or let a paid sale end
  without its document.

## What the rules say (from the research, verified there)

| Piece | Rule | What it means for us |
|---|---|---|
| Walk-in | A 320 or 400 names its buyer only when known. Allocation numbers are needed only for a 320 at or over the threshold to a buyer with a VAT number. | Issue with no customer record. Ask for a VAT number only when the buyer gives one. The uniform file already writes the walk-in account `0` / «לקוח מזדמן» when a document has no customer (`uniform-file/accounts.ts`). |
| Card | The uniform file's D120 field 1306 has codes 1 cash, 2 cheque, 3 credit card, 4 transfer. The card fields are 1313 (acquirer code), 1314 (card name) and 1315 (deal type). Cash law: payment method on every document. | A card payment is recorded, not charged (the business's own terminal). Code 3, with card details where given. |
| Day close | A register runs a numbered Z every day. The counters must never reset. The X and Z show totals per code and per payment method. Whether a per-sale document system also needs a Z is accountant question א1, which is open. | Build a numbered close that can't be deleted, covering everything issued since the last one. It is cheap and protects the books whatever the answer. |
| Pilot volume | The Firm cap is 1,000 documents a month. A restaurant issues 100 to 500 a day. | Pilots are already never refused (ADR-296 P6, `usage/plan-of.ts`). Firm is never refused either. The real gaps are the meter, which reads "at cap" from day 2, and a Sondok business left on Starter, which is refused after 3. |
| Consent | §18ב: the recipient consents in advance, in writing or electronically, and the consent is kept. Accountant question ג8 (the wording) is open. | Record who consented, when, how and to which contact, before a document is sent to them. Keep the record unchangeable. |

## What MTB3A does today (mac-main fba3ca8b6)

- **320 needs a customer.** `routes/issuing.ts` `composeFrom()`; `issuing/ledger-plan.ts` `owed(requireCustomer())`.
  A 400 already issues with no customer: its Received has `customerId = null` and it posts no Owed.
- **Output VAT is read from Owed rows** (`summaries/vat-summary.ts` `vatRowsOf`). So a walk-in 320 must still post an
  Owed, or its VAT is missing from the accountant's VAT summary. `Receivable.customerId` is NOT NULL.
  - **Finding:** the MUT-660 N1 case (a 320 issued for a captured Received with no client) links and posts no Owed, so
    its VAT looks missing from the VAT summary today. Filed as tech debt (see the epic).
- **Payment methods are `CASH | BANK` only.** This holds in the Prisma enum, the published `PaymentMethodSchema`, the
  uniform file (`PAYMENT_CODES = { CASH: 1, BANK: 4 }`), the journal (`money()` maps anything that isn't CASH to BANK)
  and the PDF labels.
  - On the phone, `PaymentMethod.fromWire` reads anything that isn't BANK as cash, so a card would show as cash.
  - The portal hard-codes `['CASH', 'BANK']` in its pickers and labels.
- **No day close exists.** Document counters are per type and never reset (`IssuedDocumentCounter`). Issued documents
  are protected by an immutability trigger.
- **Documents are never sent by MTB3A.** `POST /v1/issued-documents/{id}/pdf` returns a PDF and records the copy with a
  channel (`DOWNLOAD | EMAIL | SHARE`); the app then shares it. There is no recipient or consent on the server.
- **Document caps.** The cap is the payer's plan cap: Starter 3, Solo 50, Business 250, Firm 1,000.
  - Only Starter, and Solo and Business with `PAID_HARD_CAPS` on, are refused.
  - A live pilot grant (`EntitlementGrant.cohort`) is counted and never refused.
- **Rate limit:** 300 requests a minute per principal (`RATE_LIMIT_PER_MINUTE`). That is enough for one counter. Shared
  limits across instances stay in MUT-1182.
- **Partner credentials (MUT-1176) are not in this scope.** Until MUT-1176 ships, Sondok can call only as the owner's
  own session (a phone device session token) on `/v1/issued-documents`. Everything below works on that route and on
  MUT-1176's device route once it lands, because both go through one issue path.

## Similar apps: what to take, what to avoid

These come from the research's competitor table (Loyverse, Tranzila POS, Rivhit, iCount, Green Invoice, Cardcom) and
were not re-searched for these server pieces.

- **Take:**
  - The walk-in is the default buyer, and the buyer's details are optional extras (Loyverse, Green Invoice).
  - The card is recorded with its last 4 digits and deal type, not charged (Green Invoice, iCount "manual card").
  - The Z covers everything since the last Z, with a number that never resets (every register; נספח א').
  - Consent is captured at the moment of sending, in one tap, with the contact it was given for (Green Invoice digital
    receipt).
- **Avoid:**
  - Making a fake "walk-in" client the user sees in the Clients list. Rivhit does this, and the walk-in fills reports
    and pickers.
  - Card numbers beyond the last 4 digits, which bring PCI scope.
  - A day defined by the calendar only, which loses the late-evening sales after midnight.
  - A consent screen full of legal prose, which goes against Basel's copy rule.

## Open questions that don't block these pieces

These are noted on the tickets.

- **Accountant א1 (register tape / Z):** decides whether the Z is mandatory and per device. Build now either way.
- **Accountant ב12 (cash law, block or warn):** stays with MUT-1178's rest. Card recording doesn't depend on it.
- **Accountant ג8 (consent wording):** decides the words Sondok shows. The server records whatever wording version
  was shown.
- **Accountant א6 (signature for digital documents):** not affected by these pieces.
