# MUT-667 UX: issue in a foreign currency with the shekel equivalent, and export at 0% VAT

Epic MUT-566 · ux-architect (epic-ops), 2026-12-12 · inputs: `mut-667-research.md`, `mut-667-foreign-currency-plan.md` (T1-T14),
DESIGN.md, the portal `IssueDocumentDrawer` / `CustomerForm` / `DocumentsDuePage`, the phone `issue_document_screen.dart`
(fold cards: Customer, Type, Lines, Payment, Details, Totals) and `to_issue_screen.dart`.
Wireframes: `mut-667-wireframes.html` (B only, ar/en, light/dark, portal and phone). **Basel picked B on 2026-12-12**; A and C are in
git (commit 39023006c). Refined the same evening: rate override for every currency, Gulf currencies through the USD peg, rate source on screen.
Arabic in this file is a **DRAFT** until it goes through `docs/i18n/arabic-copy.md` (`arabic-copy-pass`) and Basel approves it.

## 1. The person and the moment

An Israeli freelancer or small studio bills a client in Berlin in USD, or an Arab-Israeli designer bills a client in Amman in
JOD, or an Israeli company pays in USD by contract. The income is already in MTB3A in its own currency (ADR-004); today it
waits in **To issue** with "Attach an invoice issued elsewhere" (`CURRENCY_NOT_ILS`), and the person issues in another app.
The need appears when the client says "send the invoice" (phone, often) or at month end at the desk (portal, contract open).
What they must not do: look up a rate, compute VAT in shekels, or know section 30(a)(5) by number.

## 2. Information architecture

### Objects and names

Terms follow the housekeeper's glossary (Confluence 40468573, 2026-12-12). Hebrew is a draft until MUT-689.

| Object | en | ar (DRAFT) | he (DRAFT) | Where it lives |
|---|---|---|---|---|
| Document currency | Currency | العملة | מטבע | the document; taken from the income entry. Never "foreign" on screen |
| Shekel equivalent | Shekel equivalent | المقابل بالشيكل | שווי בשקלים | under the document's totals (drawer, phone, PDF) |
| Rate row | {source} {rate} · {date} | {source} {rate} · {date} (concept: السعر وتاريخه) | {source} {rate} · {date} (concept: שער ותאריכו) | inside the shekel group, rate to 4 decimals, with Change |
| Rate source, official | Official rate | سعر الصرف الرسمي | שער יציג | USD, EUR, JOD: the Bank of Israel representative rate |
| Rate source, Gulf | Via the USD rate | عبر سعر الدولار | דרך שער הדולר | AED, SAR, QAR, BHD, OMR: Bank of Israel USD rate ÷ the fixed USD peg |
| Rate source, override | Your rate | سعرك | השער שלך | any currency except on a credit note; stored with source "issuer", frozen at issue |
| Rate source on the PDF | Bank of Israel / via the fixed peg / set by the issuer | بنك إسرائيل … | בנק ישראל … | the full source sentence prints on the document (copy deck); the screen uses the short source words above |
| Export of services (tax name) | 0% VAT · export of services | ضريبة 0٪ · تصدير خدمات | מע״מ בשיעור אפס · יצוא שירותים | the document's VAT treatment. Never «معفى»/«פטור» (Exempt dealer is a business type) |
| A client abroad (how people say it) | Abroad | في الخارج («زبون في الخارج») | בחו״ל («לקוח בחו״ל») | the country question's second option |
| Standard VAT | VAT 18% | ضريبة القيمة المضافة 18% | מע״מ 18% | the default; the switch back for a service used in Israel |
| Customer's country | Country | بلد الزبون | מדינת הלקוח | the client record; null = Israel |

Collisions to avoid: never label the shekel equivalent "conversion" or "exchange" (صرف العملات is the shipped Currency
exchange feature); "Billed" (المفوتر) is the income row's gross, so the document's own total is labelled with its currency
("Total (USD)" / «المجموع (USD)») and the shekel figures sit under the "Shekel equivalent" heading, so each says which is which.
Arabic uses «زبون» for the business's customer throughout.

### Where it lives

- **No new page, no new tab, no setting.** Currency and VAT treatment are facts of the document; the client's country is a
  field of the client. Behind the operator gate `issuing_foreign_currency` (T12): with it off, nothing here shows.
- **Portal:** the issue drawer (`?issue=`), the client form (Add client drawer and the client page's Details card),
  Income › To issue, the issued document panel (`?doc=`), the PDF.
- **Phone:** the issue screen (fold cards), the customer form inside the Customer card and the customer screen, To issue,
  the issued document screen, the PDF.

### Entry points (principle 1: starts where they already are)

1. **To issue item** (portal Income › To issue, phone To issue): a USD/EUR/JOD entry now shows **Issue** like a shekel one.
   No reason line, no currency chip (status only when wrong). This is the main door: the income already exists.
2. **Income save offer** (`IssueOffer`, after saving an Owed or Received): the offer appears for a foreign-currency entry too
   (today it is suppressed with ILS-only issuing). Same wording as a shekel offer.
3. **Issue a document from Documents** (portal Income › Documents, phone menu): no entry behind it; the currency starts from
   the client's last issued document, else ₪ (inferred, nothing to set up) and can be changed.
4. **The client page** ("Issue a document for this client"): same as 3, with the client already chosen.
5. **Credit note from an issued document**: currency and rate come from the original, both locked.

## 3. Journey

- **First time.** Rana recorded "Northwind Labs, 4,250.00 USD, owed" last week. To issue shows it with Issue. She taps it;
  the drawer opens with the client, the line and USD from the entry. Northwind has no country yet, so the drawer asks the
  one question: "Where is Northwind Labs based?" → Germany. Saved on the client. VAT becomes 0% · export, the shekel figures
  appear with the rate of Friday 11 كانون الأول (today is Saturday, no rate published). She opens the PDF beside the form,
  issues. Quiet success, the item leaves To issue.
- **Hundredth time.** Northwind's next invoice: nothing to answer. The drawer opens ready; she checks the ₪ total and issues.
  On the phone, right after the client's WhatsApp: To issue → Issue → Issue the tax invoice. Three taps.
- **Rare turns.** A client abroad whose service was used in Israel: switch to VAT 18% once on that document. A refund:
  credit note at the original's rate. A Dubai client paid in AED (once AED is recordable again): issues like any other, rate via the USD peg. A rate she knows better: Change, type it, Done.

## 4. Flows

### F1. Issue from a To issue item (happy path)
1. To issue › Northwind Labs · Owed 1043 · 4,250.00 USD › **Issue**.
2. Drawer/screen opens prefilled: client, type (the client's preference, MUT-660), one line for the amount, currency USD
   (locked: the document must keep the entry's amount, `ENTRY_MISMATCH`), date today.
3. Client's country is Germany → VAT treatment proposed: **0% · export** (T6). Totals in USD; the shekel group: net, VAT,
   total in ₪, "Official rate 3.6420 · 11 كانون الأول 2026" with Change.
4. Preview the PDF (portal: live beside the form; phone: Preview the document).
5. **Issue the tax invoice** → issued; the item leaves To issue; `document_issued {currency_kind: foreign, vat_treatment:
   zero_rated_export}`.

### F2. Edges

| # | Edge | What the person sees | Why |
|---|---|---|---|
| E1 | **No rate for today yet** (before ~15:30, a Saturday, a holiday) | The rate line simply carries the earlier date: "3.6420 · 11 كانون الأول 2026". No note, no warning. | T3: rate published on or before the document date. The date is the information; an explainer would be noise (minimal copy). |
| E2 | **Date changed** (backdated document) | The shekel group recalculates with the rate on or before the new date; the line shows the new rate and date. | iCount/Morning: rate follows the document date. |
| E3 | **Bank of Israel unreachable and no stored rate** (T3 → `FX_RATE_UNAVAILABLE`) | The shekel group shows "—"; one error line in the banner slot: "No official rate right now." with **Try again** and **Set a rate**. Set a rate opens the rate field (F4) with no reference; once a rate is set, Issue works and the document carries source "issuer". Draft kept; nothing numbered until issued. | Refused only while there is neither an official nor a person's rate (Basel 2026-12-12: override allowed). Loud only for a real problem. |
| E4 | **Client has no country** (null = Israel) and the document is foreign-currency | One inline question in the client area: "Where is Northwind Labs based?" [Israel] [Abroad ▾]. Answer saves to the client and sets the VAT treatment. Asked once per client, never again. With a shekel document, no question (null = Israel, nothing changes). | Ask only what can't be known, at the moment it matters (principle 2). A USD document is the moment the country starts to matter. |
| E5 | **Client abroad, service used in Israel** | Switch the treatment on that document to **VAT 18%**; the shekel VAT appears. The client keeps its country; the next document proposes 0% again. Undo = switch back. | T6: default proposed, person can switch. Case law (research §1) narrows export; the person knows, not us. No "are you sure". |
| E6 | **Credit note** for a foreign-currency invoice | Currency and rate are the original's, locked: "Rate of tax invoice 1042 · 3.6105 · 26 تشرين الثاني 2026". VAT treatment is the original's. | T3 / research steal #4 (and the iCount forum complaint): the shekel reversal equals what was reported. |
| E7 | **Gulf currency income** (AED, SAR, QAR, BHD, OMR), once they are recordable again (separate ticket; ADR-166 removed them) | Issues like any other: rate row "Via the USD rate 0.9917 · 11 كانون الأول 2026". The derived rate = Bank of Israel USD rate ÷ the currency's fixed USD peg, rounded to 4 decimals **before** use, so the printed figure reproduces the shekel amounts. PDF: "Rate 0.9917: Bank of Israel USD rate 3.6420 (11.12.2026) ÷ fixed AED peg 3.6725". Overridable like the rest. | Basel 2026-12-12: Gulf in v1 via the peg; ADR-004 (show source and date). |
| E8 | **Israeli client billed in USD** (Tamar Hi-Tech) | VAT 18%, no export option (country is Israel). Shekel VAT is the VAT due. Above the allocation threshold in ₪ (5,000), the existing allocation panel appears, showing shekel figures. | T6 (export only for a foreign client), T8. |
| E9 | **Receipt** (not VAT-bearing) | No VAT treatment control; the shekel group shows only the total in ₪ and the rate line (rate on the receipt's own date). | T6. |
| E10 | **Exempt dealer** | No VAT treatment control at all; shekel group shows the total in ₪ and the rate. | T6. |
| E11 | **Client abroad billed in ₪** | 0% VAT · export of services proposed; no shekel group (already shekels). | T6: zero-rated export works in ILS. |
| E12 | **Offline (phone)** | The existing offline card; the draft keeps itself; totals and the shekel group show "—" until back. | Survives interruptions (principle 4). |
| E13 | **Changing the client** in the drawer | Treatment re-proposed from the new client's country; currency stays (from the entry) or follows the new client's last document (no entry). | Inference, nothing to set up. |
| E14 | **Gate off** | Exactly today's screens; foreign entries keep their current reason. | T12. |

### F4. Set your own rate (every currency; not a credit note)
1. In the shekel group, the rate row reads "Official rate 3.6420 · 11 كانون الأول 2026" with **Change** at its end (portal and phone).
2. Change opens the rate field: portal, a small popover anchored to the row; phone, a bottom sheet. The field is prefilled with
   the current rate, LTR digits, decimal keypad, up to 4 decimals. Under it, the reference: "Official rate 3.6420 · 11 كانون الأول 2026"
   (Gulf: "Via the USD rate …").
3. Typing recomputes the shekel figures live (net, VAT, total; the phone sheet shows the shekel total inside it).
4. **Done** keeps it: the row reads "Your rate 3.6000" (no date: the person's rate belongs to the document date), Change stays.
   Done with the same value as the official rate keeps the official source.
5. **Use the official rate** (Gulf: "Use the rate via USD") inside the field is the way back; no confirm.
6. Issue freezes the rate with source `issuer`; the PDF prints "Rate set by the issuer: 3.6000 (12.12.2026)".

Edges: empty, zero or not a number → "Enter a rate above zero.", Done and Issue disabled. More than 10% from the reference → the
reference line turns to the attention colour (butter ink), nothing else; not blocking. Date changed after an override → the
person's rate stays (it is theirs), the reference updates. Credit note → no Change; the original's rate, locked. Analytics:
`document_issued` gains `rate_source: official | usd_peg | issuer` (planner: add to T14).

### F3. Client country (portal client form, phone customer form)
- A **Country** field after Address, a searchable select with Israel first, then the rest A-Z in the reader's language.
  Empty = Israel (shown as "Israel", placeholder, not a stored value: T7 null).
- Choosing a country other than Israel: the tax-number field's label becomes "Tax number (optional)", free text, the
  registry lookup and the 9-digit check stop (T7). Switching back to Israel restores them; what was typed stays.
- No explainer about VAT on the client form: the effect shows where it matters, on the document.

## 5. State inventory

### Portal issue drawer (wide, form | live PDF)
| State | Shows |
|---|---|
| Loading setup | Skeleton (existing) |
| Shekel document | Exactly today's drawer (no currency control in B/C; A shows Currency ₪ beside the date) |
| Foreign, ready | Currency (from entry, locked), treatment, totals in the document currency, shekel group, rate line |
| Foreign, preview loading | Totals and shekel group "—" (existing pattern), rate line kept from the last preview |
| No country (E4) | One-question row under the client; totals wait for the answer |
| Standard VAT on a client abroad (E5) | Treatment shows VAT 18%, shekel VAT filled |
| No rate (E3) | Error banner + Try again at the top of the body, shekel group "—", Issue disabled |
| Credit note (E6) | Rate line "Rate of tax invoice 1042 …", currency and treatment locked, no Change |
| Rate: official / via USD / yours | Rate row with its source word, rate, date (none for yours), Change |
| Rate field open (F4) | Popover anchored to the rate row: field, reference, Done, way back; figures recompute live |
| Rate field invalid | Field error line, Done and Issue disabled |
| Rate far from reference (>10%) | Reference line in attention ink |
| Allocation needed (E8) | Existing `ManualAllocationPanel` with shekel figures |
| Issued | Existing success: toast + the document panel |
| Read-only (no write access) | Existing `readOnly` |
| PDF pane | Live draft with the watermark; refreshes with the preview; under 760 px the pane folds into "Preview the PDF" |

### Phone issue screen (fold cards)
| State | Shows |
|---|---|
| Card not reached / answered | Existing FoldCard behaviour; Customer folds to "Northwind Labs · Germany" |
| Foreign, ready | B: "Shekel equivalent" card after Totals; A: two-column Totals; C: "Currency and VAT" line folded under Customer |
| No country (E4) | Customer card asks the country before folding |
| No rate (E3) | `_FailureCard`-style card: title + Try again; Issue disabled; Keep draft |
| Offline (E12) | Existing offline card |
| Credit note (E6) | Locked rate line in the shekel card, no Change |
| Rate field open (F4) | Bottom sheet: field (decimal keypad), reference, live shekel total, Done, way back |
| No rate (E3) | Failure card: Try again and Set a rate |

### To issue (portal and phone)
| State | Shows |
|---|---|
| Foreign entry, issuable | Same row as a shekel entry: client, entry number, amount in its currency, Issue |
| Gulf entry (E7) | Same as any other entry (once AED etc. are recordable) |
| Empty | Existing "Nothing to issue." |

### Client form
| State | Shows |
|---|---|
| Country empty | "Israel" as placeholder, tax-number field Israeli (registry, 9 digits) |
| Country abroad | Tax number (optional), free text up to 32, no lookup |

### PDF (he / ar / en labels)
Totals in the document currency; then the shekel block: net, VAT, total in ₪ and "Bank of Israel representative rate:
3.6420 (11.12.2026)"; with export, the legend under the totals and the client's country in the client block.

## 6. Copy deck

No explainer lines. Arabic DRAFT (needs `arabic-copy-pass` and Basel's approval). Hebrew DRAFT until MUT-689 (follows the
existing portal voice, plural imperative). Placeholders keep their names. Arabic percent sign ٪ in new strings.

### Portal `hosted.issue.fx.*` and phone `issueFx*`
| Key | en | ar (DRAFT) | he (DRAFT) |
|---|---|---|---|
| currency | Currency | العملة | מטבע |
| shekelEquivalent | Shekel equivalent | المقابل بالشيكل | שווי בשקלים |
| grossIn (document total, labelled with its currency) | Total ({currency}) | المجموع ({currency}) | סה״כ ({currency}) |
| rateRow | {source} {rate} · {date} | {source} {rate} · {date} | {source} {rate} · {date} |
| srcOfficial | Official rate | سعر الصرف الرسمي | שער יציג |
| srcPeg | Via the USD rate | عبر سعر الدولار | דרך שער הדולר |
| srcMine | Your rate | سعرك | השער שלך |
| change | Change | تغيير | שינוי |
| setRate | Set a rate | تحديد سعر | קביעת שער |
| rateField | Rate | السعر | שער |
| refOfficial | Official rate {rate} · {date} | سعر الصرف الرسمي {rate} · {date} | שער יציג {rate} · {date} |
| refPeg | Via the USD rate {rate} · {date} | عبر سعر الدولار {rate} · {date} | דרך שער הדולר {rate} · {date} |
| backOfficial | Use the official rate | استخدام سعر الصرف الرسمي | חזרה לשער היציג |
| backPeg | Use the rate via USD | استخدام السعر عبر الدولار | חזרה לשער דרך הדולר |
| rateInvalid | Enter a rate above zero. | أدخِل سعراً أكبر من صفر. | הזינו שער גדול מאפס. |
| done | Done (existing) | تمّ | סיום |
| rateOfOriginal | Rate of tax invoice {number} · {rate} · {date} | سعر صرف الفاتورة الضريبية {number} · {rate} · {date} | השער של חשבונית מס {number} · {rate} · {date} |
| vatExport | 0% VAT · export of services | ضريبة 0٪ · تصدير خدمات | מע״מ בשיעור אפס · יצוא שירותים |
| vatStandard | VAT {rate}% (existing) | ضريبة القيمة المضافة {rate}% | מע״מ {rate}% |
| treatment (control's name) | VAT | الضريبة | מע״מ |
| noRate | No official rate right now. | لا يتوفر سعر الصرف الرسمي الآن. | אין כרגע שער יציג. |
| tryAgain | Try again (existing) | إعادة المحاولة | לנסות שוב |
| whereBased | Where is {client} based? | في أي بلد {client}؟ | באיזו מדינה {client}? |
| israel | Israel | إسرائيل | ישראל |
| abroad | Abroad | في الخارج | בחו״ל |
| terms (C only) | Currency and VAT | العملة والضريبة | מטבע ומע״מ |
| change (C only) | Change | تغيير | שינוי |
| refusal FX_RATE_UNAVAILABLE | = noRate (with Try again and Set a rate) | = noRate | = noRate |
| refusal ZERO_RATED_NEEDS_FOREIGN_CUSTOMER | 0% VAT is for a client abroad. | ضريبة 0٪ لزبون في الخارج فقط. | מע״מ בשיעור אפס רק ללקוח בחו״ל. |

### Client form `hosted.client.business.*` and phone `issueCustomer*`
| Key | en | ar (DRAFT) | he (DRAFT) |
|---|---|---|---|
| country | Country | بلد الزبون | מדינת הלקוח |
| countrySearch | Search countries | ابحث عن بلد | חיפוש מדינה |
| taxIdForeign | Tax number (optional) | الرقم الضريبي (اختياري) | מספר מס (אופציונלי) |

### To issue
No new reason: every currency issues. `CURRENCY_NOT_ILS` is no longer produced with the gate on (T11); the earlier
`CURRENCY_NO_OFFICIAL_RATE` proposal is dropped.

### PDF `labels.ts` (T10; legal wording pending the accountant, Q-A1/Q-A3). The source is named here only.
| Key | en | ar (DRAFT) | he (DRAFT) |
|---|---|---|---|
| shekelEquivalent | Shekel equivalent | المقابل بالشيكل | שווי בשקלים |
| grossIn | Total ({currency}) | المجموع ({currency}) | סה״כ ({currency}) |
| rateOfficial | Bank of Israel representative rate: {rate} ({date}) | سعر الصرف الرسمي (بنك إسرائيل): {rate} ({date}) | שער יציג של בנק ישראל: {rate} ({date}) |
| ratePeg | Rate {rate}: Bank of Israel USD rate {usd} ({date}) ÷ fixed {currency} peg {peg} | السعر {rate}: سعر الدولار الرسمي (بنك إسرائيل) {usd} ({date}) ÷ ربط {currency} الثابت {peg} | שער {rate}: שער יציג של הדולר (בנק ישראל) {usd} ({date}) ÷ הצמדת {currency} הקבועה {peg} |
| rateIssuer | Rate set by the issuer: {rate} ({date}) | سعر حدّده مُصدِر المستند: {rate} ({date}) | שער שקבע מנפיק המסמך: {rate} ({date}) |
| exportLegend | VAT at 0% under section 30(a)(5) of the VAT Law · export of services | ضريبة القيمة المضافة 0٪ وفق البند 30(أ)(5) من قانون ضريبة القيمة المضافة · تصدير خدمات | מע״מ בשיעור אפס לפי סעיף 30(א)(5) לחוק מע״מ · יצוא שירותים |
| vatDue | VAT {rate}% (₪) | ضريبة القيمة المضافة {rate}% (₪) | מע״מ {rate}% (₪) |

Dates: Levantine months on screen (`getLocale`), `dd.mm.yyyy` on the PDF as today. No times shown anywhere (the 15:30
publication time is behaviour, not copy).

## 7. Decisions (each with principle and research example)

| # | Decision | Principle | Research |
|---|---|---|---|
| U1 | The currency is the income's, locked when issuing from an entry; inferred from the client's last document otherwise. No currency question on a shekel document. | 2 Nothing to set up; 3 Fewest decisions | Morning: customer-level defaults for currency |
| U2 | (revised 2026-12-12) The rate is filled automatically and shown with its source and date; the person may set their own on any currency, stored with source `issuer` and frozen. The official/derived rate stays as the reference beside the field, and the PDF names the source, so an override is never silent. Credit note: locked. | 2 Agency with a trail; 8 says only what's needed | iCount (editable rate) without research avoid #1 (no trail): the source is stored and printed |
| U3 | 0% export is proposed from the client's country; one switch back to 18% on the document, no confirm. | 3 Fewest decisions, undo over "are you sure" | Morning "VAT type" as a document setting; avoid #2 (loose per-line exempt box) |
| U4 | The country is asked once, inline, only when a foreign-currency document meets a client with none. | 2 Ask at the moment it matters | Invoice4u: store foreign customers once |
| U5 | All shekel figures in one group under the totals, not interleaved. | 5 Calm; no clutter (Basel 2026-12-12) | iCount/Morning: ILS total at the end |
| U6 | Credit note keeps the original rate, shown as "Rate of tax invoice N". | 4 Coherent across documents | Steal #4; iCount forum complaint |
| U7 | No rate → refused with one line and Try again; draft kept. | 5 Loud only for a real problem; 4 Survives interruptions | Steal #6 (block when no rate) |
| U8 | (revised 2026-12-12) Gulf currencies issue through the USD peg, derived rate rounded to 4 decimals before use; source word "Via the USD rate" on screen, the derivation on the PDF. | 8 Only what's needed; ADR-004 source and date | Avoid #6 met by showing the derivation |
| U9 | The portal drawer becomes wide with a live PDF pane on the end side (proposal: extends `size="wide"`'s use beyond review, DESIGN.md to note it). | 1 See what the client will get; desktop uses the width | Invoice4u: preview before issuing |
| U10 | No icon is new: the error banner uses `AlertIcon`; the export chip (B) has no icon. Placeholders mark where Claude Design may add one. | Icons only from our set | — |
| U11 | Glossary terms (Confluence 40468573): "Currency" never "foreign"; the shekel figures are a "Shekel equivalent", never "conversion"/"exchange" (the Currency exchange feature owns those); the rate source (Bank of Israel) is named on the document only; the document total carries its currency in its label so it is never confused with the shekel figure or the income row's "Billed". | 8 Says only what's needed; labels people use | Housekeeper glossary 2026-12-12 |
| U12 | The rate field opens from its own row (popover on the portal, sheet on the phone) and recomputes live; the way back sits inside the field; a far-off rate only tints the reference. | Grouping & mapping; continuous feedback; agency/undo | apple-design §1, §7, §16 |

## 8. Alternatives and the pick

Three were shown on 2026-12-12 (A document settings inline; B from the income with one "Shekel equivalent" group; C the client
decides). **Basel picked B.** A and C are in git (commit 39023006c) and dropped from the page.

### apple-design pass on the refined B
| # | Finding | Principle | Done in the wireframe |
|---|---|---|---|
| AD1 | The shekel figures must move while the rate is typed, not on Done. | §1 Response: continuous feedback | live recompute on every keystroke (portal block, phone sheet total) |
| AD2 | The rate field must come from the row it changes and go back to it. | §7 Spatial consistency: anchored origins, symmetric paths | popover anchored to the rate row (transform-origin at its end side); phone sheet rises from and returns to the bottom |
| AD3 | Change belongs in the rate row, not in the header or the totals. | §16 Grouping & mapping | Change at the end of the rate row inside "Shekel equivalent" |
| AD4 | A way back without "are you sure". | §16 Agency: forgiveness, undo over confirm | "Use the official rate" inside the field, no dialog |
| AD5 | Validate the rate inline, not on Issue. | §16 Feedback kinds: error inline | field error line; Done and Issue disabled until valid |
| AD6 | A typo in a rate is money; show the reference beside the field and tint it when far off. | §16 Responsibility | reference line always shown, attention ink above 10% difference, never blocking |
| AD7 | Text buttons in rows were 32 px tall. | §16 Craft; 44 pt targets | `.link` min-height 44 px |
| AD8 | Digits must stay LTR and use the decimal keypad in RTL. | §16 Flexibility | `dir="ltr"`, `inputmode="decimal"` |
| AD9 | No haptic or sound on the rate edit; the existing issue success keeps its own. | §13 Utility | none added |
| AD10 | Popover and sheet entrances under reduced motion. | §14 Reduced motion | entrance only with `prefers-reduced-motion: no-preference`; otherwise appears in place |

### Changes from what Basel saw
1. Rate row: shows its source word ("Official rate" / "Via the USD rate" / "Your rate") and a **Change** control (new).
2. No official rate (E3): the banner adds **Set a rate** next to Try again; issuing is possible with the person's rate.
3. Gulf currencies: issue through the USD peg (were blocked with a To issue reason; that reason row is gone).
4. PDF source line: three wordings (Bank of Israel / via the fixed peg with the derivation / set by the issuer).
5. English source wording changed from "Rate" to "Official rate" so the three sources read alike; Arabic was already «سعر الصرف الرسمي».
6. Row text buttons are 44 px tall (were 32).
7. Only B remains on the page.

## 9. Open product questions (for Basel, via the planner)

1. **Far-off override** — recommended: tint the reference above 10% and never block (the person may have a bank rate).
2. **Override date** — recommended: the person's rate shows no date on screen and prints with the document date on the PDF.
3. **Done with the official value** — recommended: keeps the official source (no "issuer" document for an unchanged rate).
4. **Receipt rate** — recommended: a receipt takes the rate of its own date; only a credit note keeps the original's
   (accountant to confirm with Q-A1/Q-A2).
5. **Document language for a client abroad** — out of this ticket.

## 10. Moments handoff (for the moments-designer)

State inventory: section 5 (drawer, phone, To issue, client form, PDF) plus F4's rate-field states (open, invalid, far-off,
yours, back to official). Moments worth considering:
- **Rate field open/close** (portal popover, phone sheet): motion candidate only (spring from the row); no still.
- **Shekel figures recomputing** while typing: candidate for a numeric roll or none (Calm; may be "none").
- **Issued** quiet success: existing toast; no new moment proposed.
- **No official rate** banner: existing `AlertIcon`; no new art.

Labelled placeholders on the page (all existing assets, nothing new to draw):
- `[ErrorIcon (exists; MErrorIcon on the phone)]` in the no-rate banner (portal) — existing `Icons.tsx`.
- `[existing ProfileLogo]` on the PDF header — existing component.
- `[status icons]` on the phone frames — device chrome, not product art.
No new icon is needed: Change, Set a rate and the chip are text controls; the chip's ▾ is the existing select affordance.

## 11. Moments pass (epic-ops moments-designer, 2026-12-12): no Claude Design asset

- Rate field open/close: portal reuses `hp-popover hp-grow-from-end` (`--duration-toggle` 350 ms, `--ease-spring`; reduced motion handled by the existing CSS; close unmounts in place like `MoreActionsMenu`); phone follows `currency_sheet.dart` (`showModalBottomSheet(isScrollControlled: true, useSafeArea: true, showDragHandle: true, sheetAnimationStyle: MediaQuery.disableAnimationsOf(context) ? AnimationStyle.noAnimation : null)`).
- Shekel figures recompute with no motion; tabular figures (`tabular-nums`, `FontFeature.tabularFigures()`) so the group doesn't shift width.
- Done, "Use the official rate", the >10% tint, the invalid line: no motion, no haptic. Issued: the existing `IssuedMoment` (phone) and toast (portal).
- Haptics: none new. The phone keeps its firm-only calls in `issue_document_screen.dart` (issue OK `selectionClick`, refusal `heavyImpact`, which also covers `FX_RATE_UNAVAILABLE`).
- Icons, all from our set: chip chevron `ChevronIcon` / `MChevronIcon`; no-rate banner `ErrorIcon` / `MErrorIcon` (there is no AlertIcon); offline `MOfflineIcon`; Change, Set a rate and Try again are text-only.
