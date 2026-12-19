# MUT-1955: choose the currency on the document itself (plan, copy, wireframes)

Epic MUT-566 · Story, Highest · planner, 2026-12-19 · **status: wireframes and copy wait for Basel** (Review Desk). Planning only: no product code, no UI code before Basel picks a wireframe and approves the copy. Builds on ADR-544 (frozen rate, shekel figures, the pack lists the currencies), ADR-004 (money keeps its currency), MUT-667 and MUT-1866..1869 (done), and **MUT-1956 (merged, ADR-705)**, whose customer step now sits in the same drawer. Relates MUT-1951, MUT-1957.

Wireframes: `.claude/designs/mut-1955-wireframes/index.html` (option-a, option-b, option-c). Five scenes each, portal beside the Flutter phone, Arabic RTL first, then English and Hebrew, light and dark. Tests: `.claude/designs/mut-1955-tests.md`.

**Build order:** after MUT-1956's portal and phone tickets are on main (they are, for the portal; the phone ticket must be merged before T3 here): same files (`IssueDocumentDrawer.tsx`, phone `invoicing_providers.dart`, `issue_document_screen.dart`).

---

## 0. Problem and what already exists

Basel, 2026-12-13: «That's a very weird way of issuing in a different currency.» A document takes the currency of the income it comes from (`start.currency ?? 'ILS'`, `IssueDocumentDrawer.tsx:194`; phone `IssueDraft.currency` is `final`, fixed when the sheet opens, `invoicing_providers.dart:384`). The drawer has no control. To issue a USD invoice the person must first record a USD income.

What the code already does, so this ticket is mostly UI:

- **The server takes any pack currency on the request.** `IssueBody.currency` is validated against `rules.currency.issuing`; `fxChoiceFor` (`routes/issuing.ts:1202`) reads the Bank of Israel rate or the person's own (`fxRateOverride`); the allocation request and the threshold use the shekel gross (MUT-667, ADR-544).
- **The Owed the document creates already takes the document's currency** (`ledger-plan.ts:65`, `owed()` uses `input.currency`; the payments of a 320/400 too, `:82`). So AC4 needs a test, not code.
- **An entry-linked document must match its entry's currency**: `fromEntryRefusal` (`ledger-plan.ts:207`) answers 409 `ENTRY_MISMATCH`, field `currency`. A credit note must keep its original's (`CURRENCY_MISMATCH`, `issuing.ts:1206`). A quote's conversion keeps the quote's (`QUOTE_MISMATCH`).
- **Everything a foreign document needs in the drawer exists** (MUT-1868, 1869): `ShekelEquivalent`, `RateOverridePopover`, the client-country question (`asksCountry`), the VAT treatment menu, `currency_kind` analytics. They key off `foreign = currency !== 'ILS'`, so they appear as soon as the currency can change.
- The picker's list is `/v1/issuing/rules` `rules.currency.issuing` (ILS first, then the pack's foreign list while the owner's `issuing_foreign_currency` gate is on; USD, EUR, JOD today). `foreignCurrenciesOf` / `issuableCurrency` (`src/hosted/data/issuingRules.ts:26,32`) already read it. With the gate off the list is ILS alone and the control does not appear.

## 1. Acceptance criteria (from the ticket, sharpened)

1. A new tax invoice (and every money-bearing type) can be issued in USD straight from the drawer with no income first. It shows the total in USD and the shekel equivalent, and requests an allocation number when the **shekel** total is above the threshold, even when the USD figure alone is below it.
2. The default is ILS, on every entry that does not carry its own currency.
3. Issuing from a USD income starts in USD and does not change (§3).
4. The Owed created by a document is in the document's currency; the income a 320/400 creates too.
5. Portal and phone behave the same. Gate off: nothing changes anywhere, no control.
6. Release-QA scenarios on portal and iOS (§8).

## 2. The behaviour (all options; they differ only in where the choice lives)

1. **Default ILS.** The control shows ILS ₪. With the gate off it is not shown.
2. **Choose.** One of `rules.currency.issuing`: ILS, USD, EUR, JOD. The code is always shown (LTR, Western digits); a name only in the menu.
3. **On change** (a reversible change, no confirmation): the typed amounts are kept as numbers and **never converted** (Q3); `committedRate`/`rateDraft` and the chosen VAT treatment are cleared; the shekel equivalent, rate line, client-country question and treatment menu appear for a foreign currency and disappear for ILS; the preview reruns; an own rate typed earlier is dropped (it belonged to the other currency).
4. **Threshold stays ILS.** The preview's allocation line (ADR-555) and the request use the shekel gross; the UI shows the line with the shekel figure. Nothing about the threshold changes.
5. **Locked currencies.** The control is read-only, with a lock and one label, when the document inherits its currency:

   | Source | Currency | Label (draft) |
   |---|---|---|
   | From an income (`fromEntry received`) | the income's | عملة الدخل |
   | From an Owed (`fromEntry owed`) | the Owed's | عملة المستحق |
   | Credit note, similar to an original, issue-again of an original | the original's | عملة المستند الأصلي |
   | Quote conversion | the quote's | عملة عرض السعر |
   | Cheque bundle (`fromEntry bundle`) | ILS (a bundle is a shekel entry; verify T1) | عملة الدخل |

   «Refused or explained» (ticket): the lock **is** the refusal, and a tap on the locked field shows one line (Q2). A request that still arrives with another currency keeps the server's 409 `ENTRY_MISMATCH` (field currency); the UI maps it to the same line instead of a generic error.
6. **A repeat or a "similar document"** starts in its source's currency and may change it only when the source was not a credit note and has no linked entry (Q6).
7. **Malafat-managed firms**: unchanged (their documents come from Malafat; the control shows only where today's foreign rules allow it; verify T2).

## 3. Entry points (portal and phone)

"Now" is main (7dfc18510); "Then" is this ticket. Portal `src/hosted/…`; phone `mutaba3a-flutter/mutaba3a/lib/…`.

### Portal

| # | Entry | Where | Now | Then |
|---|---|---|---|---|
| P1 | New document (Income page, Issued documents) | `pages/income/IncomePage.tsx:132`, `pages/views/IssuedDocuments.tsx` | ILS only; no control | The control, default ILS |
| P2 | Issue from a Received (offer toast, 1957 card) | `IssueOffer.tsx`, `IncomeDrawerHost.tsx` | Currency = income's, silent | Locked, labelled (§2.5). A no-client Received also meets 1956's customer step first |
| P3 | Issue from an Owed (Receivables, PaymentsList "Issue") | `PaymentsList.tsx:145,266` | Owed's, silent | Locked |
| P4 | To issue row, Issue all | `DocumentsDuePage.tsx`, `issueStartForDue.ts` | Each item's own currency, silent | Locked per row; Issue all unchanged (each item keeps its currency; a group is per customer) |
| P5 | Issue again / similar document | the issued document's menu | Source's currency | Source's currency; changeable unless a credit note or entry-linked (§2.6) |
| P6 | Credit note | `start.originalId` | Original's | Locked |
| P7 | Quote conversion | `start.quote` | Quote's | Locked |
| P8 | Cheque bundle receipt | `bundleReceipt.ts`, `fromEntry bundle` | ILS | Locked ILS (verify T1) |
| P9 | New quote | issue drawer, type Quote | ILS | The control (a quote may be in USD; verify the server allows it, T1) |
| P10 | Price list / "save for next" | `SaveForNextSheet currency={currency}` | Saves in the document's currency | Unchanged; Q5 asks what a price-list item does when the document's currency differs |

### Phone

| # | Entry | Where | Now | Then |
|---|---|---|---|---|
| F1 | New document | `IssueDraft.open`, Type card in `issue_cards.dart` | `currency: Currency.ils`, no control | `IssueDraft.currency` becomes changeable (`setCurrency`, clears the rate and treatment); control on the Type card (A), the Lines card header (B) or under the Customer card (C) |
| F2 | Issue from an entry | `IssueDraft.open(entry …)`, `issue_offer_gate.dart` | Entry's currency | `currencyLocked: true` with the label |
| F3 | To issue, Issue all | `to_issue_screen.dart`, `documents_due_providers.dart` | Item's currency | Locked per row |
| F4 | Credit note, similar, quote | `issue_cards.dart` | Original's / quote's | Locked |
| F5 | FX cards | `issue_fx_cards.dart` (`ShekelEquivalentCard`, `NoRateCard`, `CountryQuestionCard`, `RateSheet`) | Appear when `draft.currency != ils` | Unchanged; they react to the change |
| F6 | Offline | the sheet reads the cached rules; the rate needs the network | Rate unavailable offline (`FX_RATE_UNAVAILABLE` card) | Foreign currencies are offered only when the rules are cached; the existing no-rate card covers the rest |

All entries end in the same state: `currency` + `currencyLocked`.

## 4. Three options

| | **A · Field beside the date (recommended)** | B · Pill on the money | C · Suggested from the client |
|---|---|---|---|
| Portal | A third field in the Type/Date row; menu of the pack's currencies | Pill on the Price column and the totals | A one-line offer under the client when it is abroad (or was last issued in USD); a quiet Change currency link otherwise |
| Phone | Chips on the Type card (every choice visible) | Pill on the Lines card header | The offer under the Customer card, link opens the menu |
| Discoverability | High, same place every time | Medium: found when looking at prices | Low for a local client who wants USD (the link) |
| Taps to a USD invoice | 2 | 2 | 1 when suggested, 3 otherwise |
| Server | none | none | + client's last currency (S2) |
| Risk | Row gets crowded on small phones | Small target; changing after typing prices | Guesses; a wrong default is silent unless seen |
| Size | M portal / M phone | M / M | M / M + S server |

### /apple-design judgement

| Principle | A | B | C |
|---|---|---|---|
| Spatial consistency | Good: one place on every document | Best: the currency is where the amount is | Weak: appears and disappears with the client |
| Focus and restraint | Good: one extra field, only when foreign is on | Best: no new field | Good: nothing unless it helps; hidden path costs |
| Feedback / continuity | Equivalent card appears under the totals | Same, next to the pill | An offer line is a visible reason |
| Reversibility | Change back to ILS; amounts kept | Same | Stay ILS / Change link |
| Accessibility | A labelled select; phone chips are radio items | A pill is a small target | Two surfaces to reach one control |

**Recommendation: A.** It is the plain answer to "choose the currency on the document", needs no server fact and no learning, and the phone shows all four choices as chips. B is lovely when it works and a worse target on a phone. C helps exporters but hides the control from the person who simply wants a dollar invoice, which is the complaint.

## 5. Server contract changes

Small. The request, the rules and the ledger already take a currency.

| # | Need | Why | Size |
|---|---|---|---|
| S1 | **Verify and test a standalone foreign document of every type** (305, 320, 400, payment request, quote): no `fromEntry`, `currency: USD`, with and without `fxRateOverride`; the Owed/payments in USD; allocation requested on the shekel gross; a 400/320 payment line with a cheque method in a foreign currency (Q4). Fix what the tests show. | AC1, AC4; today only entry-led paths were exercised | S |
| S2 | Option C only: `lastCurrency` on the customer read (`GET /v1/customers/{id}`), from the customer's latest non-draft document; null if none | The offer | S |
| S3 | Name the entry-currency refusal: the 409 already carries `mismatch: 'currency'`; add to the OpenAPI example and the portal/phone mapping | The "explained" half | S |
| S4 | Analytics contract (`docs/analytics/events.json`, minor bump) before the clients, §7 | Events ship with the ticket | S |
| S5 | **No migration, no new request field.** If Q4 says cheques in a foreign currency are not supported, S1 adds a 422 reason for it | | |

Local (signed-out) mode: invoicing is off there, so none of this shows.

## 6. Copy (DRAFT; ar/en/he)

Arabic MSA, common words, verbs where one is needed; Hebrew as the portal writes it; words from `docs/i18n/glossary.md` (currency: العملة / מטבע / Currency; the glossary's avoid list bans «מטבע חוץ», so «foreign» never appears). **Not yet through `arabic-copy-pass` or `/slopmonster`; draft until Basel or a native reviewer approves.** Keys: portal `hosted.issue.currency.*`, phone `issueCurrency*`.

| Key | ar | en | he |
|---|---|---|---|
| `label` | العملة | Currency | מטבע |
| `lockedIncome` | عملة الدخل | Income's currency | מטבע ההכנסה |
| `lockedOwed` | عملة المستحق | Owed's currency | מטבע החוב |
| `lockedOriginal` | عملة المستند الأصلي | Original's currency | מטבע המסמך המקורי |
| `lockedQuote` | عملة عرض السعر | Quote's currency | מטבע הצעת המחיר |
| `lockedTip` (one line on tap; Q2) | لا تتغيّر عملة المستند عن عملة الدخل | A document keeps its income's currency | מסמך נשאר במטבע ההכנסה שלו |
| `offer` (option C) | الإصدار بعملة {code}؟ | Issue in {code}? | להפיק ב-{code}? |
| `change` (option C) | تغيير العملة | Change currency | שינוי מטבע |
| menu items | ILS ₪ · USD $ · EUR € · JOD | same | same |

Reused unchanged: `hosted.issue.fx.*` (equivalent group, rate line, no-rate card, set rate), the allocation line, the VAT treatment and country texts. For the Owed label, check the glossary's business wording (للتحصيل / «To collect») at review: «المستحق» may need that word. Not copy-edited beyond the draft.

## 7. Analytics (never an amount, a rate or a name)

| Event | When | Properties |
|---|---|---|
| `document_currency_changed` | the person changes the currency | `surface: portal_drawer \| phone_sheet`, `from_kind: base \| foreign`, `to_kind: base \| foreign`, `doc_type` (the code itself is not sent; `currency_kind` is the contract's way) |
| `document_currency_locked_shown` | the locked field's line is opened (Q2) | `source: income \| owed \| original \| quote`, `doc_type` |
| `document_issued` (existing) | add property | `currency_chosen: bool` (true when the person changed the default); `currency_kind` already exists |

Success: share of foreign documents issued with no income first (today ~0 by construction); `fx_rate_overridden` rate unchanged; no rise in `document_issue_refused` with `FX_RATE_UNAVAILABLE`.

## 8. QA scenarios (release-qa; portal on FakeApi, iOS on "QA iPhone")

Portal `qa/features/portal/issuing.yaml`, specs `qa/specs/portal/issuing.spec.ts`, ids `portal.issuing.currency-*`:

| id | Steps | Outcome |
|---|---|---|
| `default-ils` | New document › Tax invoice | control shows ILS; no equivalent card |
| `usd-direct` | Same › USD › client abroad › one line 5,000 › Issue | total in USD, shekel equivalent at the BOI rate, issued; the Owed is in USD |
| `usd-allocation` | Same with a USD amount whose shekel total is above the threshold | the allocation line shows with the shekel figure; the number arrives |
| `usd-own-rate` | USD › Set rate › Done | document at the typed rate; `fx_rate_overridden` |
| `switch-back` | USD › ILS | equivalent card and country question gone; amounts kept |
| `from-usd-income` | Income USD › Issue | starts USD, locked, label shown, tap shows one line |
| `credit-note-locked` | a USD invoice › Credit note | locked to USD |
| `gate-off` | foreign gate off | no control anywhere |

iOS `qa/features/ios/invoicing.yaml`, ids `ios.invoicing.currency-*`: `default-ils`, `usd-direct`, `from-usd-income-locked`, `switch-back`.

Re-run only what this changes: MUT-1868/1869 FX scenarios are touched through the shared cards (re-run `usd-direct` equivalents only); the customer step (1956), result card (1957), refusals (1952) and allocation scenarios are skipped, because the control does not touch their states.

## 9. Ticket split and sizes (children of MUT-566)

| # | Ticket | Repo | What | Size | Build |
|---|---|---|---|---|---|
| T1 | Server: S1 tests and fixes, S3, S4 contract (+S2 only for option C) | mini-crm server | | S | sonnet |
| T2 | Portal: `CurrencyField` (per option), `currencyLocked` + source in `IssueStart`, callers pass the source, reset rules (§2.3), i18n ×3, analytics, QA specs | mini-crm portal | | M | opus (drawer is 1.7k lines and shared with 1956) |
| T3 | Phone: `IssueDraft.currency` mutable, `currencyLocked`, control, FX cards reset, ARB ×3, analytics, iOS QA | mutaba3a-flutter | | M | sonnet |

T1 first, T2 and T3 in parallel. Estimate (agent time, QA excluded): T1 ~0.25 day, T2 ~1 day, T3 ~1 day. Knowledge files are updated by the builders.

## 10. Open questions for Basel (recommended default each)

1. **A, B or C?** Recommended A.
2. **A locked currency**: just the lock and the label, or also one line on tap? Recommended label plus the one line on tap (the ticket says refused or explained).
3. **Changing the currency after typing amounts**: keep the numbers (5,000 stays 5,000, now in USD) or convert at the rate? Recommended keep, never convert (the person typed a price in the new currency; converting invents a figure).
4. **Payment lines of a 320/400 in a foreign currency** (cash and transfer fine; a cheque or card?): allowed, or offered only for cash/transfer? Recommended: allow what the server allows after S1's tests, and refuse a foreign cheque line with one line; decide after the test.
5. **Price-list items in another currency**: a saved item carries its currency; on a USD document show only items in USD and ILS items converted? Recommended: show the items in the document's currency only; others stay out.
6. **Issue again / similar document**: may the currency change? Recommended yes, unless a credit note or entry-linked.
7. **Which types offer the control**: all money-bearing (305, 320, 400, payment request, quote)? Recommended yes; none for a delivery note.
8. **Gate off or pack without foreign currencies**: no control at all (recommended) or a disabled one?
9. **Copy**: approve the draft table in §6 (and the Owed label's business word).

## 11. Decisions and the fixed contract (Basel 2026-12-19; server built on `feature/mut-1955-document-currency`)

Basel's answers: **1** = B+C (a currency pill on the Price column and the totals; plus a one-line offer under the client from its last document's currency). **2** = lock + label + one line on tap. **3** = keep the numbers, never convert. **4** = decided by the server tests: foreign cheque and card lines are **allowed** (see below), so no refusal line is needed. **5** = price-list picker shows all items: the document's currency first, the others in a second list below; picking one of those inserts its own amount unchanged, as a number in the document's currency (no conversion). **6** = issue again may change currency unless a credit note or entry-linked. **7** = control on 305, 320, 400, payment request, quote; none on a delivery note (a credit note shows it locked). **8** = gate off: no control at all.

**API contract (API 1.502.0-mut1955; phone and portal build to this):**

| What | Contract |
|---|---|
| Issue / preview / draft request | Unchanged: `currency` (one of `rules.currency.issuing`) and optional `fxRateOverride: { rate }`. No new request field. |
| Every money type in a foreign currency, no `fromEntry` | 201 for TAX_INVOICE, PAYMENT_REQUEST, TAX_INVOICE_RECEIPT, RECEIPT (with `payment` or `payments[]`), QUOTE. `fx` filled (BOI or ISSUER) on all but QUOTE. The Owed (`receivableId`) and each Received (`paymentId`, payment lines) are in the document's currency. |
| **Quote** | A quote carries **no `fx`** (`fx: null`, MUT-1975: not a money document) and **reads no rate**: it issues in USD even when no official rate is published. `fxRateOverride` on a quote → **422 `FX_RATE_NOT_APPLICABLE`** (field `fxRateOverride`). Clients: no shekel equivalent, no rate control and no "waiting for a rate" on a quote. (Server fix in this ticket: before, a foreign quote with no rate was refused `FX_RATE_UNAVAILABLE`.) |
| Q4: foreign payment lines | CARD and CHEQUE lines in USD/EUR/JOD are accepted; the cheque row is recorded in the document's currency. No new refusal code. |
| Entry currency | A `fromEntry` document in another currency than the entry: **422 `VALIDATION_FAILED`, `details.reason: ENTRY_MISMATCH`, `details.mismatch: "currency"`**, `field: fromEntry` (it is 422, not 409). Clients map it to the locked line (`lockedTip.income` / `.owed`). |
| Credit note | Unchanged: another currency than its original → 422 `CURRENCY_MISMATCH`; own rate → 422 `FX_RATE_FIXED_BY_ORIGINAL`. |
| Quote conversion | Unchanged: 422 `QUOTE_MISMATCH` (field `currency`). |
| Currency not issuable | Gate off or a currency outside the pack → 422 `CURRENCY_NOT_SUPPORTED`. |
| **New client field (S2, option C)** | **`lastCurrency: string \| null`** on **`GET /v1/customers/{customerId}`** only, for session and device-session callers (absent for API keys and from the list `GET /v1/customers`): the currency of the customer's newest issued document by document date, delivery notes skipped (looks at its newest 10); `null` when none. Derived, no column, no migration. |
| Default | ILS unless the start carries a currency (entry, original, quote, repeat/similar). The offer never changes the currency by itself: it shows `Issue in {code}?` when `lastCurrency` is a foreign currency in `rules.currency.issuing`, differs from the current one, and the person has not chosen yet. A client abroad with no history gets no offer (no country-to-currency guess). |

**Analytics contract 2.214.0** (`docs/analytics/events.json`; the phone copies the file byte-identical, sha256 `f4623cc5925a767689dd3c27ba601b5d7369d9a26feaca07c52d4e8718f46a1e`): `document_currency_changed { from_kind: base|foreign, to_kind: base|foreign, via: menu|offer, doc_type: tax_invoice|tax_invoice_receipt|receipt|payment_request|quote }`; `document_currency_locked_shown { source: income|owed|original|quote, doc_type }`; `document_issued.currency_chosen: boolean` (only where foreign currencies are on, beside `currency_kind`). The plan's `surface` property is the shared `surface` every event already carries.

**Lock sources** (portal `currencyLockOf`, phone the same): `fromEntry received` or `bundle` → income; `fromEntry owed` → owed; credit note (`originalId`) or a receipt/invoice for an earlier document (`appliesToDocumentId`) → original; `quote` conversion → quote.

**Copy as built (draft until Basel or a native reviewer approves; Arabic checker clean):** keys `hosted.issue.currency.*` and `hosted.priceList.otherCurrencies`. The Owed label follows the glossary's business word (للتحصيل / To collect / לגבייה, S6b), not «المستحق». Tips are one per source.

| Key | ar | en | he |
|---|---|---|---|
| `label` | العملة | Currency | מטבע |
| `locked.income` | عملة الدخل | Income’s currency | מטבע ההכנסה |
| `locked.owed` | عملة المبلغ للتحصيل | Currency of the amount to collect | מטבע הסכום לגבייה |
| `locked.original` | عملة المستند الأصلي | Original’s currency | מטבע המסמך המקורי |
| `locked.quote` | عملة عرض السعر | Quote’s currency | מטבע הצעת המחיר |
| `lockedTip.income` | يصدر المستند بعملة الدخل نفسها. | A document keeps its income’s currency. | המסמך מופק במטבע ההכנסה. |
| `lockedTip.owed` | يصدر المستند بعملة المبلغ للتحصيل نفسها. | A document keeps the currency of the amount to collect. | המסמך מופק במטבע הסכום לגבייה. |
| `lockedTip.original` | يصدر المستند بعملة المستند الأصلي نفسها. | A document keeps its original’s currency. | המסמך מופק במטבע המסמך המקורי. |
| `lockedTip.quote` | يصدر المستند بعملة عرض السعر نفسها. | A document keeps its quote’s currency. | המסמך מופק במטבע הצעת המחיר. |
| `offer` | الإصدار بعملة {code}؟ | Issue in {code}? | להפיק ב-{code}? |
| `priceList.otherCurrencies` | عملات أخرى | Other currencies | מטבעות אחרים |
