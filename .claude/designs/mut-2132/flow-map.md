# MUT-2132 flow map: each document's legal next step (draft for the accountant)

Status: **draft, planner's recommendation 2026-12-17; needs the accountant's review** before the `DOCUMENT_FLOW` flag goes on (MUT-2142 guardrail; recorded on MUT-1325). Built into the Israel pack as `DealerRule.nextSteps` (pack 1.5.0, MUT-2152, ADR-637) so the portal and the phone read one table (`GET /v1/issuing/rules` and each document's `nextSteps`). **Built as written below, except the rows marked "not offered"** (MUT-2152 builder, 2026-12-17).

Names per the glossary (ADR-567): 300 Transaction invoice / فاتورة صفقة / חשבונית עסקה; 305 Tax invoice; 320 Tax invoice/receipt; 330 Credit note; 400 Receipt; Quote. Quote action: **Issue from quote** (Basel 2026-12-17).

## Registered businesses (licensed dealer, company, nonprofit)

| Document, when | Main next step | Other steps | Starts with |
|---|---|---|---|
| Quote, open or partly issued | Issue from quote → the client's preferred target (preference TAX_INVOICE_FIRST → Tax invoice; PAYMENT_REQUEST_FIRST → Transaction invoice; ON_PAYMENT or none → Tax invoice/receipt) | the other `quoteTargets` (Tax invoice, Transaction invoice, Tax invoice/receipt). Cancel stays in the document's menu (not a document step) | client, lines or the share line (MUT-1975 `proposalOf`), the remaining amount |
| Quote, issued in full / cancelled / expired with nothing issued | none | (expired: Issue from quote stays allowed, MUT-1975 answer 4: shown as an other step) | |
| Transaction invoice (300), open | Record payment → Tax invoice/receipt for the amount paid | **Tax invoice for the open amount: not offered** (issuing links only a 320 or 400 to a 300, so the 300 would stay open and the 320 after it would report the VAT twice; needs an issuing change, question 2). Cancel request stays in the menu | client, lines, open amount |
| Transaction invoice, settled or cancelled | none | | |
| Tax invoice (305), something still to collect | Record payment → Receipt for the amount paid | Credit note | client, open amount |
| Tax invoice, collected in full | none | (Credit note stays in the menu, not as a next step) | |
| Tax invoice/receipt (320) | none | | |
| Receipt (400) with no tax document, registered business | **Not offered** (a tax invoice is issued only for an Owed; one for the receipt's Received would post the income a second time; needs an issuing change and question 1). Was: Tax invoice for the receipt's amount (§47; MUT-1414) | | |
| Receipt against an invoice | none | | |
| Credit note (330) | none | | |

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
1. Receipt first, tax invoice after, for a registered business: offer it as the main step, or not at all?
2. Transaction invoice then Tax invoice (before payment): keep as an "other" step?
3. Goods (later, MUT-2143): Delivery note → Tax invoice → Receipt; one tax invoice from several delivery notes.
