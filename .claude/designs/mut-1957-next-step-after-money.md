# MUT-1957: every payment ends with a next step (plan, copy, wireframes)

Status: **Approved (Basel, 2026-12-14): option B, recommendations 1–8, ADR-558; copy approved.** **Copy APPROVED by Basel, 2026-12-14** (the whole deck, including the lines added for his answers: Ask the accountant, Show original error, the option B result card). New lines a builder must add still go through arabic-copy-pass and are listed in its report. Planning only: no product code, no UI code before Basel approves a wireframe and the copy. Jira MUT-1957 (Bug, Highest, epic MUT-566). Relates MUT-648, MUT-660, MUT-661, MUT-662, MUT-1951, MUT-1952, MUT-1956.
Wireframes: `.claude/designs/mut-1957-wireframes/index.html` (option-a, option-b, option-c). Phone code read (not changed): `mutaba3a-flutter/mutaba3a/lib`.

## 1. Problem and what the code says

Basel recorded $2,000 USD (first as Owed then settled, then directly as Received, per his correction). No document, no offer, no word. The ticket blames the `PAYMENT_REQUEST_FIRST` preference. The code says the cause is wider, and the server is not the part that is silent:

- **The server already does the right thing for payment request first with no request.** `paymentDue` falls through to `TAX_INVOICE_RECEIPT` (`server/src/issuing/documents-due.ts:221`), and `settle-and-issue` issues it when `issue` is true (`routes/documents-due.ts:281-325`).
- **Every client gates the document on shekels only, and says nothing when the gate is shut.** Portal `RecordPaymentDrawer.tsx:174` (`currency === 'ILS'`), `SettleClientDrawer.tsx:161`; phone `record_payment_sheet.dart:51`, `settle_client_sheet.dart:396`. A USD payment sends `issue: false` (or hits plain `/settle`), the server answers `not_requested`, and both clients print nothing for it (`RecordPaymentDrawer.tsx:208`, `record_payment_sheet.dart:245-247`, `settle_client_sheet.dart:482-483`). The server's own pack already issues USD (`documents-due.ts:273-278`, MUT-667 and the `issuing_foreign_currency` gate), and the Received offer already follows it (`IncomeCaptureDrawer.tsx:293` `issuableCurrency`, phone `issue_offer_gate.dart:142`). So the settle paths are the stale ones.
- **The Received offer is a client-side guess that can be silent.** It needs "Offer to issue after saving" on, the setup able to issue, and no preference of No document (`issue_offer_gate.dart:137-151`, `IncomeCaptureDrawer.tsx:111-112`, `issueOffers.ts:20`). When any of them fails there is no line at all.
- **The server never tells the client what happens next.** No money-received response carries it, so each client re-derives it and they drift.

So the fix is the ticket's rule, but its home is one server decision, with both clients rendering it.

## 2. Path inventory: every route that records money received

"Today" is per preference: **DWP** document with payment (ON_PAYMENT), **PRF** payment request first (open request / none), **TIF** tax invoice first, **ND** no document.

| # | Path | Where | Today |
|---|---|---|---|
| S1 | Plain settle `POST /v1/receivables/{id}/settle` | `server/src/routes/receivables.ts:698-720` (`settleOwed` :58) | Records the payment only. No document, no next step, any preference. |
| S2 | Settle and issue `POST /v1/receivables/{id}/settle-and-issue` | `routes/documents-due.ts:281-325` | `issue` defaults true. DWP, PRF (open request or none): issues (an invoice-receipt, referring to the request when there is one, `documents-due.ts:198-205`). TIF with the tax invoice: receipt. TIF with no tax invoice yet: `not_due` (the payment is not due, the Owed's tax invoice is). ND or not-for-invoice: `not_due`. `issue:false`: `not_requested`. Tax-invoice Owed: `payTaxInvoice` :243. Statuses are all there; the answer carries no place. |
| S3 | Settle several `POST /v1/receivables/settle` | `routes/documents-due.ts:391-415` | Per entry `issues[]`. Invoicing off: `issues: []` (silent). `issue:false`: `not_requested`. |
| S4 | Apply received money `POST /v1/payments/{id}/apply` | `routes/documents-due.ts:423-460` (`applyReceived` `receivables.ts:268`) | Same shape as S3. |
| S5 | Direct Received `POST /v1/income` (kind received) | `routes/income.ts:41-98` | Records the payment only. The response has no next step. The offer is client-side (below). |
| S6 | Cheques `POST /v1/cheques`, cheque intake | `routes/cheques.ts:108,409`, `routes/cheque-intake.ts:187` | Records cheque payments only. Client offers one receipt for n cheques. |
| S7 | Malafat `POST /v1/payments` | `routes/payments.ts:249-302` | Malafat's own flow; the profile issues elsewhere. Out of scope (no change). |
| S8 | Issue all and documents due `POST /v1/documents-due/issue` | `routes/documents-due.ts:188` | Money is already recorded. Per item `issued` / `held` / `refused`; the toast counts them. Not money-in, but it is the other place a person is left with documents unissued: the result must name where held and refused ones wait. |

Portal (`src/hosted`):

| Path | Where | Today |
|---|---|---|
| Record payment (one Owed) | `components/RecordPaymentDrawer.tsx:169-178, 205-210, 255-265` | Control only when `canIssue`, ILS, not marked, preference not ND. Otherwise plain settle and the toast is only "Payment recorded". `issueNote` adds nothing for `not_requested` and `not_due`. |
| Settle a client's Owed, apply | `components/SettleClientDrawer.tsx:159-161, 181-191, 213, 264-272` | Same gate. `not_due` says "No document"; `not_requested` and an empty `issues[]` say nothing. |
| Direct Received | `components/IncomeCaptureDrawer.tsx:278-312`, `issueOffers.ts` | Toast offers 320 and 400 for any preference but ND, if "Offer after saving" is on and the currency is issuable. Silent for ND, setting off, setup incomplete (a daily setup hint only). |
| Cheque bundle | `IncomeCaptureDrawer.tsx:242-256`, `RecordPaymentDrawer.tsx:234-250` | One receipt offered; `noDocument` suppresses it silently. |
| Issue all | `pages/views/DocumentsDuePage.tsx` | Toast with counts. |

Phone (`mutaba3a-flutter/mutaba3a/lib`):

| Path | Where | Today |
|---|---|---|
| Record payment (one Owed) | `presentation/screens/recent/record_payment_sheet.dart:50-64, 233-249` (`settleAndIssue`, `recent_providers.dart:770-800`) | ILS-only gate; note empty for `issued`-without-number, `notRequested`, `notDue`. |
| Settle several / apply | `presentation/screens/customer/settle_client_sheet.dart:395-398, 467-490` | `notRequested` adds no line (`case ... notRequested: break`, :483). `notDue` says "No document". |
| Direct Received | `presentation/screens/invoicing/issue_offer_gate.dart:93-160`, `domain/models/issued_document.dart:538-544` | Quiet SnackBar offer. Returns null silently for: issues elsewhere (:118, correct), setup cannot issue (:137), "Offer after saving" off (:151), ND preference, Owed on payment. A synced entry only (the gate waits for the server id). |

## 3. The one rule

One pure server function, `server/src/issuing/next-step.ts`: `nextStepAfterMoney(input) -> NextStep`. Every money-in route calls it after the money is written and returns it as `next`. Clients render `next`; they do not decide. It reuses `documentsDue` for the payment (so it can never disagree with To issue) and the issuing eligibility the routes already have (`issuingFor`).

Inputs: the payment's due item (from `documentsDue`), the effective preference, the request that was made (`issue`: `true` / `false` / absent), the issue result when one was attempted, whether invoicing applies to the profile, the setup, the profile's "Offer to issue after saving".

```
NextStep =
  | null                                   // invoicing does not apply to this profile: nothing to say (unchanged)
  | { state: 'ISSUED', document }          // issued in this step
  | { state: 'OFFER',  offers: [{ docType, appliesToDocumentId? }] }   // Later is the other choice
  | { state: 'WAITS',  place: 'TO_ISSUE' | 'WITHOUT_DOCUMENT',
      why: 'LATER' | 'HELD' | 'FAILED' | 'SETUP_INCOMPLETE' | 'OFFER_OFF' | 'TAX_INVOICE_FIRST' | 'NO_DOCUMENT' | 'NOT_FOR_INVOICE',
      reason?: string }                    // the raw refusal code, the same code MUT-1952 maps
```

| Preference | Settle (S1-S4, S6) | Direct Received (S5) |
|---|---|---|
| DWP | `issue` true (default, the form's control): **ISSUED**. `issue` false: **WAITS** TO_ISSUE / LATER. | **OFFER** [320] (client) or [320] by N1 (no client). Offer setting off: **WAITS** TO_ISSUE / OFFER_OFF. |
| PRF, open request | Issues the invoice-receipt that refers to it: **ISSUED**. | **OFFER** [320 with `appliesToDocumentId`]. |
| PRF, no request | **OFFER** [320] (no auto-issue: the ticket asks the person). Later: **WAITS** TO_ISSUE / LATER. | **OFFER** [320]. |
| TIF with a tax invoice | Receipt: **ISSUED** (control on) or WAITS / LATER. | **OFFER** [receipt applying it]. |
| TIF, no tax invoice yet | **WAITS** TO_ISSUE / TAX_INVOICE_FIRST (the tax invoice is what is due). | same |
| ND, or marked not for invoice | **WAITS** WITHOUT_DOCUMENT / NO_DOCUMENT (or NOT_FOR_INVOICE). | same |
| Any, issue refused | **WAITS** TO_ISSUE / HELD or FAILED, with `reason` (MUT-1952 owns the message and Ask for help). | n/a |
| Any, setup incomplete | **WAITS** TO_ISSUE / SETUP_INCOMPLETE (the MUT-722 hint keeps its Set up action). | same |
| Currency | The pack decides (`pack.currency.issuing`). A USD payment is no longer special-cased by the clients. | same |

"Later" is not a call: the payment is already due a document, so it is already in To issue. Tapping Later only records analytics and closes the toast.

Replay: `next` is derived from current state, so a retry of the same Idempotency-Key returns ISSUED for a document issued before (as today's `moneyDocumentOn` check does).

## 4. API changes (additive)

- `NextStep` schema (above) in `schemas.ts`; field `next` (nullable, optional) added to `SettleReceivableResponse`, `SettleAndIssueResponse`, `SettleBatchResponse` (per entry and for the payment), `ApplyPaymentResponse`, the Received branch of `IncomeCaptureResponse`, and the cheque create responses. `issue.status` stays for old clients.
- `SettleAndIssueRequest.issue` and the batch/apply `issue`: absent now means "the rule's default" (issue, except PRF with no request, which answers OFFER). `true` and `false` mean what they mean today.
- `POST /v1/documents-due/issue`: each result item gains `next` (WAITS for held and refused).
- `API_VERSION` bump, `openapi:check`, contract tests on the memory and Prisma stores. No migration. Old phones keep working: they ignore `next`.
- Local (signed-out) mode: invoicing is off, so `next` is null; nothing changes.

## 5. Copy deck (APPROVED, ar/en/he)

Arabic written as Arabic, checked with `arabic_deslop.py` (6/6 strings, 7/7 categories clean), MSA, verbs, common words, زبون for the person's customer. A second pass from another model family was not run. **Draft until Basel or a native reviewer approves.** Reused keys keep their current text.

| Key (portal `hosted.nextStep.*`, phone `nextStep*`) | ar | en | he |
|---|---|---|---|
| `waitsToIssue` (reuses `hosted.settleClient.doc.held`, `settleClientDocHeld`) | بانتظارك في «للإصدار» | Waits in To issue | ממתין ב«להפקה» |
| `keptWithout` (link text is the place) | محفوظ في «بلا مستند» | Kept in Without document | נשמר ב«ללא מסמך» |
| `taxInvoiceWaits` | الفاتورة الضريبية بانتظارك في «للإصدار» | The tax invoice waits in To issue | חשבונית המס ממתינה ב«להפקה» |
| `later` | لاحقًا | Later | אחר כך |
| `forRequest` ({number}) | لطلب الدفع {number} | For payment request {number} | לדרישת התשלום {number} |
| `issueAllWaits` ({count}, plural forms per language) | {count} بانتظارك في «للإصدار» | {count} wait in To issue | {count} ממתינים ב«להפקה» |
| Offer button, 320 (reuses `hosted.issue.offer.TAX_INVOICE_RECEIPT`, `issueOfferTaxInvoiceReceipt`) | إصدار فاتورة ضريبية وإيصال | Issue a tax invoice-receipt | הפקת חשבונית מס קבלה |
| Offer button, receipt (reuses `issue.offer.RECEIPT`) | إصدار إيصال | Issue a receipt | הפקת קבלה |
| Issued line (reuses `settle.issue.issued`, `recordPaymentIssued`) | صدر المستند {number}. | Document {number} issued. | המסמך {number} הופק. |
| Held, failed (reuse `settle.issue.held` / `failed`) | unchanged | unchanged | unchanged |
| Saved line (reuses `settle.saved`) | تم تسجيل الدفعة · {amount} من {client} | Payment recorded · {amount} from {client} | התשלום נרשם · {amount} מאת {client} |

No explainer lines. The place name is the link. "To issue" and "Without document" are the names the product already uses («للإصدار»، «بلا مستند»). Notes for the reviewer: «محفوظ» for the Without-document line is new wording (the neighbours say «بانتظارك»); «بانتظارك» is kept for To issue because it is the existing approved phrase; Hebrew «אחר כך» is shorter than «מאוחר יותר» for a button. The settle form's own control label ("Issue a tax invoice-receipt for this payment") is unchanged.

## 6. Wireframes and recommendation

Three options, each with the portal and the phone side by side, the four preference cases, a switch between settling an Owed and a direct Received, ar/en/he and light/dark. Icons come from our set (`tax-invoice-receipt`, `success`, `pending`, `file`, `schedule`, `chevron`); where a better one is wanted it goes to Claude Design.

- **A, confirmation line (recommended).** The save toast or snackbar always has a second line: issued, offered with Issue | Later, or where it waits (a link). Same surface as MUT-648, one new component, no extra tap. Fits apple-design: feedback at the point of action, restraint, one home for results. Weak spot: a toast times out; the line already named the place, and the offer toast holds 10 s.
- **B, result step.** The drawer or sheet becomes a result card. Hard to miss, one extra tap on every save.
- **C, decide in the form.** A Document row in every form, then a toast confirms. Honest, but heavier forms and against restraint; the phone capture form is built to be short.

## 7. Analytics (never skipped; ships with the tickets)

Portal `trackPortal` and phone PostHog, no amounts, no names, no ids:
- `money_next_step_shown`: `path` (`settle`, `settle_many`, `apply`, `received`, `cheque`, `issue_all`), `state` (`issued`, `offer`, `waits`), `place`, `why`, `doc_type`, `preference`, `currency`, `surface` (`portal`, `phone`).
- `money_next_step_acted`: `action` (`issue`, `later`, `open_place`), `doc_type`, `path`, `preference`.
- Existing `income_recorded` gains `next_state`.
- Server: `payment.recorded` / `income.received` audit metadata gains `nextState`, so the audit log answers "what was this person told".
- Insight to build in PostHog project 304889: share of money recorded that ends `waits` by `why`; offers accepted vs Later per preference. A rising `SETUP_INCOMPLETE` or `FAILED` is the signal that issuing itself is broken (MUT-1952).

## 8. QA scenarios (release-QA; portal on FakeApi, iOS on "QA iPhone")

Each is a feature in `qa/features/<app>/*.yaml`, a tagged spec, steps as the person says them. Seeds: a profile with invoicing on, a client per preference, one payment request for the open-request client.

| id (portal `portal.income.next-step-*`, iOS `ios.recent.next-step-*`) | Steps | Outcome |
|---|---|---|
| `dwp-settle` | Settle Rami's owed with the control on | Document number shown; Show opens it |
| `prf-open-request` | Settle the owed that has a payment request | Invoice-receipt issued that names the request |
| `prf-no-request-settle` | Settle the owed ($2,000 USD), no request | Offer "Issue a tax invoice-receipt" with Later; Later leaves it in To issue and the line says so; Issue issues it |
| `prf-no-request-received` | Record $2,000 received for the same client | Same offer; accepting opens the issue flow linked to the entry |
| `nd-settle` | Settle for a No document client | Line "Kept in Without document" with a link that opens it |
| `offer-off` | Turn off "Offer to issue after saving", record Received | Line "Waits in To issue", no button |
| `usd-not-silent` | Settle a USD owed for a DWP client | Document issued (the shekel gate is gone), never a bare "recorded" |
| `issue-all-waits` | Issue all with one held | Toast names how many wait in To issue |

Skipped, with reasons: guides and Reports (no change to them); Malafat profiles (S7, unchanged); signed-out mode (invoicing off, `next` null).

## 9. Ticket split (children of MUT-566; order T1, then T2 and T3 in parallel, then T4)

| # | Ticket | Size |
|---|---|---|
| T1 | Server: `nextStepAfterMoney`, `next` on S1-S6 and S8, `issue` default, OpenAPI, contract tests, audit `nextState` | M |
| T2 | Portal: one `NextStepToast` rendering `next` in RecordPaymentDrawer, SettleClientDrawer, IncomeCaptureDrawer, cheque bundle and Issue all; drop the ILS-only gates; i18n ar/en/he; analytics | M |
| T3 | Phone: the same in record_payment_sheet, settle_client_sheet, issue_offer_gate (consume `next`, drop local gating); ARB keys; analytics; offline path | M |
| T4 | Release-QA specs and catalog, portal and iOS, per section 8 | S |

Knowledge files (CHANGELOG, SYSTEM_OVERVIEW, DECISIONS: new ADR "next step after money is one server answer", COMPONENT_REGISTRY, PATTERNS, TEST_PLAN) are updated by T1 to T3 when built, not now.

## 10. Overlaps

- **MUT-1956 (customer-less income issues silently; Basel's override of N1).** N1 in `mut-660-documents-due.md` says money with no client is due an invoice-receipt (320). 1956 says an income with no customer must ask for a customer, with Skip only where the document type allows no customer, so a 320 for no client is the very thing 1956 questions. This plan does not decide it: the offer for a no-client Received is `documentsDue`'s answer, so when Basel overrides N1 the offer changes in one place. The first step of the issue flow (customer or Skip) is 1956's, and the offer here only opens that flow. T2 and T3 touch the same files as 1956 (`IncomeCaptureDrawer`, `issue_offer_gate`, `IssueDraft.open`); build 1956's flow change after or in the same branch family, not in parallel on the same file.
- **MUT-1952 (a refused issue shows nothing; In Progress).** Both fix "nothing on screen". 1957 owns the state after money is recorded; 1952 owns every refusal on the issue path (its code-to-message map and Ask for help). The boundary: `WAITS` with `why` HELD or FAILED carries the raw `reason`, the same code 1952 maps. Until 1952 lands, 1957 shows the existing generic held/failed lines. 1957 must not add its own refusal messages.
- MUT-1951 (a VAT number that passes the check on a PERSON customer should prompt "Business?") is not in this plan.

## 11. Open questions for Basel

1. **Cause.** The code says a USD payment hits the ILS-only gate in all four settle UIs, whatever the preference. OK to fix that here (remove the gates, the pack decides)? Recommended yes.
2. **Payment request first with an open request:** the ticket says "the receipt for it". The server and MUT-662 issue a tax invoice-receipt (320) that refers to the request. Keep that? Recommended yes.
3. **Settle with payment request first and no request:** offer 320 with Later (the ticket), not an automatic issue like the other preferences. Confirm.
4. **Offer to issue after saving off:** still name where it waits ("Waits in To issue"), the setting hides only the button. Confirm.
5. **Tax invoice first with no tax invoice yet:** the line says the tax invoice waits in To issue; no offer to issue the payment's document. Confirm.
6. **Profiles without invoicing** keep saying nothing. Confirm.
7. **Offline phone:** a Received saved offline gets its next step on sync (the gate already waits for the server id). Until then only the existing Done moment. Confirm, or name a line to show offline.
8. **No document place:** confirm money for a No document client lands in the Without document list (`incomeClass`, `invoice-class.ts`, says yes) and that the link opens it on the portal (Income) and the phone.
9. **Offer toast** holds 10 s instead of 6 s. Confirm.
10. **N1 and MUT-1956** as in section 10: your decision on a no-client Received.
