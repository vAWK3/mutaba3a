## Shape (epic-ops planner, 2026-12-02)

**Where the epic stands.** The October scope is built: one-page client profile (MUT-3), client payment history (MUT-4), the 3-field income (MUT-5), Record payment as a primary action (MUT-6), clients as "who owes me" (MUT-7), home (MUT-8), MUT-60/62/169. Since then the product moved: the local Dexie web app is retired (MUT-292), the portal client page is now Ledger card | Documents | Details (MUT-664a), the phone has a client screen (MUT-663) and a ledger card (MUT-774), payments can issue their document in the same step (MUT-661, ADR-280), and the statement has one entry point for PDF and CSV (MUT-665, ADR-355 point 9). The guardrails above that mention Dexie and `useMemo` tables now read as: hosted server routes, portal + phone.

**Problem now.** Two money moments still break: (1) one bank transfer that pays several Owed entries has to be split by hand, one drawer per entry, on both apps; (2) money logged as Received without an entry stays loose on the client, and the only way to "use" it is to record it again, which counts it twice. And the statement can't be made for a past month on the portal, or as a spreadsheet on the phone.

**Who.** The owner (or the person keeping the books) of an established small business or practice, at the desk on the portal after reading the bank statement, or on the phone right after a client says "I transferred it".

**Jobs.**
- When one transfer arrives for several things, I want to record it once and see which entries it closed, so Owed now is right without arithmetic.
- When I logged money before knowing what it was for, I want to apply it to the entries it paid, so nothing is counted twice and nothing stays loose.
- When a client asks "what's open?" or "send me October", I want that statement in the format they need, from where I am.

**Success, and the events that show it.** Lump sums recorded on both apps (`payment_recorded` with `entries` ≥ 2, `surface`); unallocated Received applied (`payment_applied`, `entries`); unallocated money per client trending to zero (server summary `unallocated`); statements made per format and period (`statement_made` with `format`, `period`). Today: PostHog shows 16 `income_recorded` in 60 days from 12 people and no payment or statement events at all (these surfaces are not instrumented yet), so the baseline is "no data"; the tickets add the events. Sentry: no production issues on settle, allocation, statement or payment in 90 days.

**v1 scope.**
- MUT-85 (portal + server, Planned, not touched here): one payment, N allocations, oldest first, exact, per currency.
- MUT-411 (phone): Record payment on the client screen covers several entries with MUT-85's rule; Recent shows a lump sum against every entry it paid (`settlesOwedIds`).
- MUT-1015 (server, opus), MUT-412 (portal), MUT-1016 (phone): apply an unallocated Received to Owed entries, same rule, no second payment.
- MUT-802 (phone): Spreadsheet (CSV) as the third format in MUT-665's send sheet.
- MUT-803 (portal, optional): Last month and a chosen range in the Statement drawer.

**Later.** One receipt that applies several tax invoices from one transfer. Overpayment kept as client credit. Bulk "mark paid" across clients. Bank-statement matching (MUT bank-statements) suggesting the split.

**Out of scope.** Credit balances (MUT-6 D1 stands: no overpayment), Malafat-owned receivables (INSTALLMENT / RETAINER_CHARGE stay with `/v1/payments`), emailing statements from the app, MUT-9's remaining QA (another session).

**Risks.** Money correctness across N allocations (all or nothing, 409 on a race, idempotent retry: MUT-709's rule). Tax-invoice Owed (origin ISSUED_DOCUMENT) can only be paid by a receipt (ADR-280.4), so a lump sum cannot simply include them. Q3=C means a payment can carry one money document per allocation, widening today's one-document-per-payment invariant (MUT-85, opus). Stale MUT-85 plan (written 2026-10-23, before MUT-661/664a): its "Receivables tab" flash target no longer exists. MUT-665 is being built now; MUT-802 lands on its sheet afterwards.

**Open product questions (recommendation, pending Basel).**
- Q1 (pick): the "settle several entries" design on portal and phone, shared by MUT-85, MUT-411 and MUT-412: three alternatives: [wireframes](https://claude.ai/artifact/VjM6inUFmQm5AGUyruRJwb). Recommended A (amount first, entries follow; money received earlier is a source in the same drawer). *Pending Basel.*
- Q2 (pick): the statement period control (MUT-803): is "Last month" enough, or a range, or a month picker. Three alternatives: [wireframes](https://claude.ai/artifact/HFfFYzpNsiCrNmkZu79Wfp). Recommended C (month picker with Levantine names + Range). *Pending Basel.*
- Q3 (decision, **answered by Basel 2026-12-02: C**): when one transfer pays several entries, one document is issued per entry in the same step (MUT-661's control, on by default; money first, a refused document waits in To issue). Tax-invoice Owed stay out of the lump sum with their own receipt. Applied money that already has its document issues nothing new.
- Q4 (decided here, technical): MUT-411's optional AC2 is in: the phone client screen gets the lump sum (it replaces today's "which entry first" picker).

**Build order.** MUT-85 (server half now, drawer after the pick; opus) → MUT-1015 (opus) → MUT-412 + MUT-411 → MUT-1016. MUT-802 after MUT-665 lands. MUT-803 after its pick and MUT-665.

**Plan docs.** mini-crm branch `plan/mut-1`, `.claude/designs/mut-1/` (research.md, ux.md, both wireframe pages, plan files).
