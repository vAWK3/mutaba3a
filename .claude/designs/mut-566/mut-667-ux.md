# MUT-667 UX: issue in a foreign currency with the shekel equivalent, and export at 0% VAT

Epic MUT-566 · ux-architect (epic-ops), 2026-12-12 · inputs: `mut-667-research.md`, `mut-667-foreign-currency-plan.md` (T1-T14),
DESIGN.md, the portal `IssueDocumentDrawer` / `CustomerForm` / `DocumentsDuePage`, the phone `issue_document_screen.dart`
(fold cards: Customer, Type, Lines, Payment, Details, Totals) and `to_issue_screen.dart`.
Wireframes: `mut-667-wireframes.html` (A / B / C, ar/en, light/dark, portal and phone). **Recommended: B.**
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
| Rate and its date | Rate {rate} · {date} | سعر الصرف الرسمي {rate} · {date} (concept: السعر وتاريخه) | שער יציג {rate} · {date} (concept: שער ותאריכו) | one line in the shekel group, rate to 4 decimals |
| Rate source | Bank of Israel | بنك إسرائيل | בנק ישראל | **on the document (PDF) only**, not on screen |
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
  credit note at the original's rate. A Dubai client paid in AED: stays in To issue with its own reason (D-2).

## 4. Flows

### F1. Issue from a To issue item (happy path)
1. To issue › Northwind Labs · Owed 1043 · 4,250.00 USD › **Issue**.
2. Drawer/screen opens prefilled: client, type (the client's preference, MUT-660), one line for the amount, currency USD
   (locked: the document must keep the entry's amount, `ENTRY_MISMATCH`), date today.
3. Client's country is Germany → VAT treatment proposed: **0% · export** (T6). Totals in USD; the shekel group: net, VAT,
   total in ₪, "Rate 3.6420 · 11 كانون الأول 2026".
4. Preview the PDF (portal: live beside the form; phone: Preview the document).
5. **Issue the tax invoice** → issued; the item leaves To issue; `document_issued {currency_kind: foreign, vat_treatment:
   zero_rated_export}`.

### F2. Edges

| # | Edge | What the person sees | Why |
|---|---|---|---|
| E1 | **No rate for today yet** (before ~15:30, a Saturday, a holiday) | The rate line simply carries the earlier date: "3.6420 · 11 كانون الأول 2026". No note, no warning. | T3: rate published on or before the document date. The date is the information; an explainer would be noise (minimal copy). |
| E2 | **Date changed** (backdated document) | The shekel group recalculates with the rate on or before the new date; the line shows the new rate and date. | iCount/Morning: rate follows the document date. |
| E3 | **Bank of Israel unreachable and no stored rate** (T3 → `FX_RATE_UNAVAILABLE`) | The shekel group shows "—" and one error line in the banner slot: "No official rate right now. Try again later." with **Try again**. Issue is disabled. The draft stays (phone: Keep draft). Nothing is numbered. | Plan decision: refused, not editable (research "avoid: editable rate with no trail"). Loud only for a real problem. |
| E4 | **Client has no country** (null = Israel) and the document is foreign-currency | One inline question in the client area: "Where is Northwind Labs based?" [Israel] [Abroad ▾]. Answer saves to the client and sets the VAT treatment. Asked once per client, never again. With a shekel document, no question (null = Israel, nothing changes). | Ask only what can't be known, at the moment it matters (principle 2). A USD document is the moment the country starts to matter. |
| E5 | **Client abroad, service used in Israel** | Switch the treatment on that document to **VAT 18%**; the shekel VAT appears. The client keeps its country; the next document proposes 0% again. Undo = switch back. | T6: default proposed, person can switch. Case law (research §1) narrows export; the person knows, not us. No "are you sure". |
| E6 | **Credit note** for a foreign-currency invoice | Currency and rate are the original's, locked: "Rate of tax invoice 1042 · 3.6105 · 26 تشرين الثاني 2026". VAT treatment is the original's. | T3 / research steal #4 (and the iCount forum complaint): the shekel reversal equals what was reported. |
| E7 | **Gulf currency income** (AED, SAR, QAR, BHD, OMR) | Stays in To issue with Attach and Not for invoice, and its own reason: "No official rate for AED. Attach an invoice issued elsewhere, or mark it not for invoice." The drawer's currency list never offers them. | D-2 pending Basel; reason `CURRENCY_NO_OFFICIAL_RATE` (T11). |
| E8 | **Israeli client billed in USD** (Tamar Hi-Tech) | VAT 18%, no export option (country is Israel). Shekel VAT is the VAT due. Above the allocation threshold in ₪ (5,000), the existing allocation panel appears, showing shekel figures. | T6 (export only for a foreign client), T8. |
| E9 | **Receipt** (not VAT-bearing) | No VAT treatment control; the shekel group shows only the total in ₪ and the rate line (rate on the receipt's own date). | T6. |
| E10 | **Exempt dealer** | No VAT treatment control at all; shekel group shows the total in ₪ and the rate. | T6. |
| E11 | **Client abroad billed in ₪** | 0% VAT · export of services proposed; no shekel group (already shekels). | T6: zero-rated export works in ILS. |
| E12 | **Offline (phone)** | The existing offline card; the draft keeps itself; totals and the shekel group show "—" until back. | Survives interruptions (principle 4). |
| E13 | **Changing the client** in the drawer | Treatment re-proposed from the new client's country; currency stays (from the entry) or follows the new client's last document (no entry). | Inference, nothing to set up. |
| E14 | **Gate off** | Exactly today's screens; foreign entries keep their current reason. | T12. |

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
| Credit note (E6) | Rate line "Rate of tax invoice 1042 …", currency and treatment locked |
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
| Credit note (E6) | Locked rate line in the shekel card |

### To issue (portal and phone)
| State | Shows |
|---|---|
| Foreign entry, issuable | Same row as a shekel entry: client, entry number, amount in its currency, Issue |
| Gulf entry (E7) | Reason line, Attach, Not for invoice |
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
| rate | Rate {rate} · {date} | سعر الصرف الرسمي {rate} · {date} | שער יציג {rate} · {date} |
| rateOfOriginal | Rate of tax invoice {number} · {rate} · {date} | سعر صرف الفاتورة الضريبية {number} · {rate} · {date} | השער של חשבונית מס {number} · {rate} · {date} |
| vatExport | 0% VAT · export of services | ضريبة 0٪ · تصدير خدمات | מע״מ בשיעור אפס · יצוא שירותים |
| vatStandard | VAT {rate}% (existing) | ضريبة القيمة المضافة {rate}% | מע״מ {rate}% |
| treatment (control's name) | VAT | الضريبة | מע״מ |
| noRate | No official rate right now. Try again later. | لا يتوفر سعر الصرف الرسمي الآن. حاول لاحقاً. | אין כרגע שער יציג. נסו שוב מאוחר יותר. |
| tryAgain | Try again (existing) | إعادة المحاولة | לנסות שוב |
| whereBased | Where is {client} based? | في أي بلد {client}؟ | באיזו מדינה {client}? |
| israel | Israel | إسرائيل | ישראל |
| abroad | Abroad | في الخارج | בחו״ל |
| terms (C only) | Currency and VAT | العملة والضريبة | מטבע ומע״מ |
| change (C only) | Change | تغيير | שינוי |
| refusal FX_RATE_UNAVAILABLE | = noRate | = noRate | = noRate |
| refusal ZERO_RATED_NEEDS_FOREIGN_CUSTOMER | 0% VAT is for a client abroad. | ضريبة 0٪ لزبون في الخارج فقط. | מע״מ בשיעור אפס רק ללקוח בחו״ל. |

### Client form `hosted.client.business.*` and phone `issueCustomer*`
| Key | en | ar (DRAFT) | he (DRAFT) |
|---|---|---|---|
| country | Country | بلد الزبون | מדינת הלקוח |
| countrySearch | Search countries | ابحث عن بلد | חיפוש מדינה |
| taxIdForeign | Tax number (optional) | الرقم الضريبي (اختياري) | מספר מס (אופציונלי) |

### To issue `hosted.documentsDue.reasons.*` and phone `toIssueReason*`
| Key | en | ar (DRAFT) | he (DRAFT) |
|---|---|---|---|
| CURRENCY_NO_OFFICIAL_RATE | No official rate for {currency}. Attach an invoice issued elsewhere, or mark it not for invoice. | لا يوجد سعر صرف رسمي لـ{currency}. أرفق فاتورة صادرة من جهة أخرى، أو علّمها خارج الفوترة. | אין שער יציג ל־{currency}. צרפו חשבונית שהופקה במקום אחר, או סמנו "לא לחשבונית". |

### PDF `labels.ts` (T10; legal wording pending the accountant, Q-A1/Q-A3). The source is named here only.
| Key | en | ar (DRAFT) | he (DRAFT) |
|---|---|---|---|
| shekelEquivalent | Shekel equivalent | المقابل بالشيكل | שווי בשקלים |
| grossIn | Total ({currency}) | المجموع ({currency}) | סה״כ ({currency}) |
| rate | Official rate (Bank of Israel): {rate} ({date}) | سعر الصرف الرسمي (بنك إسرائيل): {rate} ({date}) | שער יציג (בנק ישראל): {rate} ({date}) |
| exportLegend | VAT at 0% under section 30(a)(5) of the VAT Law · export of services | ضريبة القيمة المضافة 0٪ وفق البند 30(أ)(5) من قانون ضريبة القيمة المضافة · تصدير خدمات | מע״מ בשיעור אפס לפי סעיף 30(א)(5) לחוק מע״מ · יצוא שירותים |
| vatDue | VAT {rate}% (₪) | ضريبة القيمة المضافة {rate}% (₪) | מע״מ {rate}% (₪) |

Dates: Levantine months on screen (`getLocale`), `dd.mm.yyyy` on the PDF as today. No times shown anywhere (the 15:30
publication time is behaviour, not copy).

## 7. Decisions (each with principle and research example)

| # | Decision | Principle | Research |
|---|---|---|---|
| U1 | The currency is the income's, locked when issuing from an entry; inferred from the client's last document otherwise. No currency question on a shekel document. | 2 Nothing to set up; 3 Fewest decisions | Morning: customer-level defaults for currency |
| U2 | The rate is shown, never edited; its date always printed beside it. An earlier date (weekend, morning) needs no note. | 8 Says only what's needed | Avoid #1 (editable rate with no trail); Morning: rate follows document date, no manual edit |
| U3 | 0% export is proposed from the client's country; one switch back to 18% on the document, no confirm. | 3 Fewest decisions, undo over "are you sure" | Morning "VAT type" as a document setting; avoid #2 (loose per-line exempt box) |
| U4 | The country is asked once, inline, only when a foreign-currency document meets a client with none. | 2 Ask at the moment it matters | Invoice4u: store foreign customers once |
| U5 | All shekel figures in one group under the totals, not interleaved. | 5 Calm; no clutter (Basel 2026-12-12) | iCount/Morning: ILS total at the end |
| U6 | Credit note keeps the original rate, shown as "Rate of tax invoice N". | 4 Coherent across documents | Steal #4; iCount forum complaint |
| U7 | No rate → refused with one line and Try again; draft kept. | 5 Loud only for a real problem; 4 Survives interruptions | Steal #6 (block when no rate) |
| U8 | Gulf currencies keep their To issue reason; never offered in the currency list. | 8 Only what's needed | Avoid #6 |
| U9 | The portal drawer becomes wide with a live PDF pane on the end side (proposal: extends `size="wide"`'s use beyond review, DESIGN.md to note it). | 1 See what the client will get; desktop uses the width | Invoice4u: preview before issuing |
| U10 | No icon is new: the error banner uses `AlertIcon`; the export chip (B) has no icon. Placeholders mark where Claude Design may add one. | Icons only from our set | — |
| U11 | Glossary terms (Confluence 40468573): "Currency" never "foreign"; the shekel figures are a "Shekel equivalent", never "conversion"/"exchange" (the Currency exchange feature owns those); the rate source (Bank of Israel) is named on the document only; the document total carries its currency in its label so it is never confused with the shekel figure or the income row's "Billed". | 8 Says only what's needed; labels people use | Housekeeper glossary 2026-12-12 |

## 8. The three alternatives (wireframes)

- **A · Document settings inline.** Currency sits beside the date as a field on every document; the VAT treatment is a
  segmented control in the totals; totals read in two columns (USD | ₪) with the rate under them. Best at: everything visible
  and editable in one glance, familiar to Morning/iCount users. Costs: a currency field on every shekel document, a
  two-column totals table that crowds 375 px, more to read. Learns from: iCount, Morning document settings.
- **B · From the income, one "Shekel equivalent" group.** No currency control; the amount shows its currency. A foreign document
  gets one extra group under the totals, "Shekel equivalent" (net, VAT, total, rate line). Export shows as one chip under the
  client name ("Germany · 0% VAT · export of services"); tapping it offers VAT 18%. Best at: shekel documents untouched, foreign documents add
  one grouped block, fewest controls. Costs: the switch to 18% is behind a chip; currency changes only from Documents
  entry (a small currency menu on the amount). Learns from: Morning customer defaults + progressive disclosure.
- **C · The client decides.** Choosing a client is the moment: a one-question pane for an unknown country, then a single
  folded line "Currency and VAT: USD · 0% VAT · export of services" with Change, which swaps the body to a pane (currency, VAT). The
  form below is a plain form; shekel figures sit as one row in the totals. Best at: zero controls in the main form,
  strongest "nothing to set up". Costs: the treatment is hidden behind Change, a pane for a rare edit, the person must
  trust a summary line. Learns from: Morning's customer-level defaults pushed to the limit.

**Recommendation: B** — the currency is already a fact of the income, so shekel documents stay exactly as they are and
everything foreign lives in one grouped "Shekel equivalent" block that appears only when needed (calm, no clutter, fewest
decisions).

## 9. Open product questions (for Basel, via the planner)

1. **D-1 wireframe pick** — recommended **B**.
2. **D-2 Gulf currencies** — recommended: stay blocked with their own reason (E7); revisit with a USD-peg cross rate only if a
   pilot user asks.
3. **Show or hide the 18% switch for a client abroad** — recommended: show it (B's chip), because export is narrowed by case
   law and only the person knows where the service was used.
4. **Ask the country inline on the first foreign document (E4)** — recommended: yes, once per client; never on a shekel
   document.
5. **Receipt rate** — recommended: a receipt takes the rate of its own date (money arrives that day), only a credit note keeps
   the original's. Accountant to confirm with Q-A1/Q-A2.
6. **Document language for a client abroad** — out of this ticket: the original stays Hebrew/Arabic (research §1); the English
   copy is the existing language choice.
