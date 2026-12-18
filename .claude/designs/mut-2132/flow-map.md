# MUT-2132 flow map: each document's legal next step (draft for the accountant)

Status: **draft, planner's recommendation 2026-12-17; needs the accountant's review** before the `DOCUMENT_FLOW` flag goes on (MUT-2142 guardrail; recorded on MUT-1325). Built into the Israel pack as `DealerRule.nextSteps` (pack 1.5.0, MUT-2152, ADR-637) so the portal and the phone read one table (`GET /v1/issuing/rules` and each document's `nextSteps`). **Built as written below, except the rows marked "not offered"** (MUT-2152 builder, 2026-12-17). Basel approved the map as drafted on 2026-12-17 ~20:50 and answered Q1 and Q2 (yes); their rows are planned in MUT-2167/MUT-2168 (`q1-q2-plan.md`).

Names per the glossary (ADR-567): 300 Transaction invoice / فاتورة صفقة / חשבונית עסקה; 305 Tax invoice; 320 Tax invoice/receipt; 330 Credit note; 400 Receipt; Quote. Quote action: **Issue from quote** (Basel 2026-12-17).

## Registered businesses (licensed dealer, company, nonprofit)

| Document, when | Main next step | Other steps | Starts with |
|---|---|---|---|
| Quote, open or partly issued | Issue from quote → the client's preferred target (preference TAX_INVOICE_FIRST → Tax invoice; PAYMENT_REQUEST_FIRST → Transaction invoice; ON_PAYMENT or none → Tax invoice/receipt) | the other `quoteTargets` (Tax invoice, Transaction invoice, Tax invoice/receipt). Cancel stays in the document's menu (not a document step) | client, lines or the share line (MUT-1975 `proposalOf`), the remaining amount |
| Quote, issued in full / cancelled / expired with nothing issued | none | (expired: Issue from quote stays allowed, MUT-1975 answer 4: shown as an other step) | |
| Transaction invoice (300), open | Record payment → Tax invoice/receipt for the amount paid | **Tax invoice for the open amount** (Basel Q2 = yes, 2026-12-17; **MUT-2168**, built: the 305 bills the 300's Owed share, the 300 closes, VAT counts once; withheld while a payment on the 300 waits for its own document). Cancel request stays in the menu | client, lines, open amount, `appliesToDocumentId` = the 300 |
| Transaction invoice, settled or cancelled | none | | |
| Tax invoice (305), something still to collect | Record payment → Receipt for the amount paid | Credit note | client, open amount |
| Tax invoice, collected in full | none | (Credit note stays in the menu, not as a next step) | |
| Tax invoice/receipt (320) | none | | |
| Receipt (400) with no tax document, registered business | **Tax invoice for the receipt's amount** (Basel Q1 = yes, 2026-12-17; §47; **MUT-2167**, built: the 305 links to the receipt and its Received, posts no second income, VAT once from the 305 on its date) | | client, amount = receipt total, `appliesToDocumentId` = the receipt |
| Receipt against an invoice | none | | |
| Credit note (330) | none | | |
| Delivery note (200), open (MUT-2143) | none until MUT-2173 (planned: Tax invoice, or tax invoice/receipt by the client's preference, from one or several of the client's open notes; waits Q3) | | |
| Delivery note, invoiced or cancelled | none | | |

## Exempt dealer (issues Receipt, Transaction invoice, Quote only)

| Document, when | Main next step | Other steps |
|---|---|---|
| Quote, open | Issue from quote → Transaction invoice (preference PAYMENT_REQUEST_FIRST or TAX_INVOICE_FIRST) or Receipt (ON_PAYMENT / none) | the other target |
| Transaction invoice, open | Record payment → Receipt | Cancel request |
| Receipt | none | |

A Tax invoice, Tax invoice/receipt or Credit note is never a step for an exempt dealer (pack contract test).

## Money recorded elsewhere
A payment recorded on the document's income without a document (Income, the client page, a cheque) leaves a document due (MUT-660). The document's main step then becomes **Issue the receipt (or tax invoice/receipt) for the recorded payment**, which issues `fromEntry` that payment, so nothing is counted twice. Derived from `documents-due.ts`, never stored.

## Partly done
- Part payments: the step offers the amount still to collect; each payment gets its own document.
- Partly issued quote: the step offers the remainder (MUT-1975 share line, N2).

## Chain
All documents reachable through `originalId` (credit note → original; receipt / tax invoice/receipt → the invoice it applies to) and `QuoteConversion` (quote → documents issued from it), from the root, in issue order. Cancelled and credited documents appear with their state; nothing is hidden.

## Questions for the accountant
Posted on MUT-2148 on 2026-12-18.
1. **VAT period (MUT-2167, ADR-642):** a tax invoice issued after its receipt uses the tax invoice's date for now. Is that right? (Basel's Q1 = yes on the step itself, 2026-12-17.)
2. Transaction invoice then Tax invoice (before payment): kept as an "other" step. **Answered by Basel 2026-12-17: yes, and the 300 closes (MUT-2168).**
3. **Flow map Q3 (MUT-2173):** is the order delivery note → tax invoice → receipt? Can one tax invoice cover several delivery notes? Meanwhile the delivery note is built (MUT-2143, flag `delivery_notes`, on in the next release, Basel 2026-12-18); the invoice from notes waits (rules in `../mut-2133/delivery-note/rules.md`).
4. **Software registration (MUT-567):** does adding document code 200 (delivery note) require updating the software registration with the Tax Authority?

## Outside papers in the chain (planned, epic MUT-2175)
Basel 2026-12-17: papers from outside MTB3A (an uploaded PDF or photo, a document issued in another app) can be linked into a document's chain, on income and on expenses. They carry no money and never create a next step; they show in Linked documents beside the chain. Plan: `../linked-papers/plan.md`.
