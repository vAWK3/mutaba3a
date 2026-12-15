# MUT-2025 Shape (epic-ops planner, 2026-12-14)

Basel's epic text stays the source; this adds the plan. Business profiles only. Personal profiles read and behave as today.

## Problem

On a business profile an amount's state (Owed, Received, Paid) is a word MTB3A chose and a flag the person sets. The law and the accountant read the same money through documents: a quote promises nothing, a payment request (חשבון עסקה) bills without a tax event, a tax invoice bills and reports VAT, a receipt or invoice-receipt proves the money came in. When our words and our states don't follow the document, the person sees "Owed" next to a quote, an owed amount issues an invoice with the wrong VAT (the $4,250 bug from release QA), and the accountant translates every screen back into official terms.

## Who

- The owner or bookkeeper of a business profile (עוסק מורשה, עוסק פטור, company), portal at the desk and phone on the go. Arabic first.
- The accountant on the desk (/client-books): reads the same amounts in formal terms (חייבים / זכאים, ذمم مدينة / دائنة).

## Jobs

- When I look at money in, I want each amount to say which document stands behind it and what that makes it (to collect, collected), so I know what to chase and what to issue.
- When I send a quote, I want it kept apart from what clients owe, so my numbers don't promise money nobody owes yet.
- When I record what a client owes, I want to say whether the price includes VAT or VAT comes on top, so the invoice I issue from it is right.
- When a supplier's document arrives, I want it to say whether I still have to pay and whether its VAT is mine to deduct, so I pay on time and my accountant can claim it.
- When my accountant opens my books, I want them to see the same amounts in their own terms, without me learning those terms.

## Success (PostHog, mtb3a project 304889)

- Share of business Owed rows whose backing document is set within 7 days (existing `income_view_opened`, plus `amount_state` property on list events below).
- Owed created with `vatMode` = plus_vat vs included (property on the existing owed-created event); issuing from an owed with a corrected total (none expected after MUT-2028).
- Quotes never counted: server test, not an event.
- Expenses: share of business expenses with a document kind; To pay rows paid before due.
- No usage baseline for the new words (one real user, ADR "no payers yet"); we measure from release.

## v1 scope

1. Glossary (MUT-2026), widened by Basel 2026-12-14 ("search each name, make a comprehensive glossary ... consistent naming throughout portal/app/landing page/help and feature guides"): every term a person reads, one wording per language, document names in the Tax Authority's own terms with sources, state words with reasons, accountant register kept to accountant surfaces, and a lint over ar/en/he. Basel approves on the Review Desk before any string changes.
2. Server (MUT-2027): one pure derivation, `amountBackingOf`, gives every business income amount its backing document(s) and its state; additive API fields; quotes never in Owed totals; a read-only classification report instead of a data backfill (state is derived, never stored, as ADR-496 M2).
3. VAT mode on Owed (MUT-2028 server+portal, MUT-2033 phone): included / plus VAT stored on the Owed, issuing follows.
4. Expenses (MUT-2029): document kind sets To pay / Paid and marks deductible input VAT, derived the same way.
5. Screens (MUT-2030 portal, MUT-2034 phone): rows show document and state in the new words; three wireframe alternatives first.
6. Personal profiles (MUT-2031): ADR on the boundary, personal glossary, pinning tests.
7. Consistency sweep, one ticket per surface, each turning the lint to fail mode for its files: MUT-2035 portal, MUT-2036 phone, MUT-2037 server/PDF/mail/push, MUT-2038 landing/help/in-app guides, MUT-2039 Confluence guides/glossary/store drafts (housekeeper), MUT-2032 repo docs (CLAUDE.md, override ADR, DESIGN.md).

## Later

- ("Proposed" is not a state word: quotes keep MUT-1975's own statuses and never count.)
- Quote funnel reporting (MUT-2024 spike). Supplier quotes / purchase orders. Delivery notes (תעודת משלוח). Ledger posting from document states (MUT-1277).

## Out of scope

- Personal profiles' behaviour and words (only written down, MUT-2031).
- Changing how documents are issued, numbered or allocated (MUT-566 owns it).
- Cross-currency totals (ADR-004 stands).

## Risks

- Words change under people who know the old ones: ship behind a flag `business_terms`, both platforms switch in the same release.
- The glossary lint (MUT-683) rules out חייבים everywhere; the formal register needs a surface-scoped exception or the lint blocks the accountant desk.
- MUT-1975 (quotes) is in flight on another session; MUT-2027 must read `QUOTE` if present without depending on its merge order.
- Phone ships through stores: the server stays additive (old phones keep reading `status`).

## Open product questions (each in Basel's inbox once; recommendation used meanwhile, *pending Basel*)

- D1 Glossary approval (Review Desk item MUT-2026): the settlements that change shipped words, and the drafter's questions.
- D2 VAT mode default and exempt dealers: recommended *the profile remembers the last choice; first time VAT included (today's behaviour); hidden for עוסק פטור (no VAT is ever added)*.
- D3 Supplier document with no payment proof: recommended *offer To pay (one tap makes it a bill; Bills already exist on every business profile, ADR-480)*.
- D4 Screens: pick one of three wireframe alternatives (MUT-2030 / MUT-2034).
