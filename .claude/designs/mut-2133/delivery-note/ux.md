# MUT-2133 Delivery note (תעודת משלוח, code 200): UX, IA, flows, copy

ux-architect (epic-ops), 2026-12-17. **Extends** MUT-2132 layout A (`plan/mut-2132:.claude/designs/mut-2132/ux-refined.md`): one Issue button, type chips with the suggested type already chosen, the next step as the document's main button, Linked documents as one bare list. Nothing here replaces that. Wireframes: `wireframes.html` beside this file (A/B/C, ar/en/he, light/dark, portal 1280 + iPhone 16 / SE).

**Status:** three alternatives for Basel's pick. Copy is draft until Basel approves it on the Review Desk (Arabic through `arabic-copy-pass`, English `/slopmonster`).

---

## 0. What the rules fix (not choices)

From the Income Tax bookkeeping directives (s.8, s.17, s.18, Addendum 12 for farmers) and the uniform file (code 200). Every alternative does all of this:

| Rule | What the person sees |
|---|---|
| Business name and number | From the profile, on the PDF header. Not editable in the drawer. |
| Date | The document date (= delivery date). Defaults to today. |
| Customer name and address | Customer required (no private sale). Address prefilled from the customer, editable, may stay empty when the customer is known. |
| Description, unit of measure, quantity | Every line. Quantity > 0, up to 3 decimals (kg). |
| Issuer's signature | A signature line on the PDF; the profile's signature image (Invoicing › Design) fills it when set. |
| Exit time (farmers, the carrier's copy) | One **Exit time** field, 24-hour, prefilled with the time the drawer opened. Shown for every business: a farm can't be told apart from a farm-like business reliably, and an empty-looking extra field costs less than a missed legal line. |
| No prices required, no VAT | Prices optional. With prices: line amounts and a total, **no VAT row**. Uniform file reports 0 amounts either way. |
| Own consecutive series, never edited, cancel rules, original/copy marks | Series `200-NNNN`, starts at 1. No Edit action. Cancel as other documents. MUT-1600 marks (الأصل / نسخة). |
| No allocation number | No allocation line, ever, even above the threshold. |
| Not income, not VAT, not owed | Never in totals, Owed, To collect, VAT, the Glance or reports. Lists show quantities, not money. |
| Says it is not a tax invoice (our choice) | Under the title on the PDF: «ليست فاتورة ضريبية» / Not a tax invoice / «אינה חשבונית מס». |
| Only goods businesses | How it turns on is the product question (§3). |

Out of scope, kept out of the UI (no disabled teasers): tax invoice from several delivery notes (waits for the accountant), return note (code 210). So the issued page has **no Next step** and Linked documents stays hidden until a later epic links something to a note.

---

## 1. Information architecture

**Object:** Delivery note · سند تسليم (recommended, §6) · תעודת משלוח. A document like the others: same drawer, same document page, same Documents list, same customer page tab.

| Surface | Portal | Phone |
|---|---|---|
| Issue | Issue drawer, type chip «سند تسليم» | Issue screen, Type card chip |
| Lines | Drawer lines editor, delivery-note shape (§4) | Lines card, same shape |
| Issued | Document page (MUT-1584 B): PDF + rail + bar | Document screen: PDF + bar |
| Find | Income › Documents, filter chip «سندات التسليم» (only when the business has any) | Income › Documents, same chip |
| Customer | Client page › Documents tab (rows show quantities) | Customer page › Documents |
| Turn on | §3 (per alternative) | same rule; the switch (A, C) lives in the profile's Invoicing settings on both |
| Accountant | `/client-books/$profileId` documents: read-only, Download | n/a |

**Entry points:** every MUT-2132 Issue entry (Income header, client page, ✦ corner, Record sheet, Home quick action). B adds one more (§2 B).

**Data the UI needs that doesn't exist yet** (technical, planner decides): `unit` on `IssuedDocumentLine` (free text ≤ 20, with the profile's recent units), `deliveryAddress` and `exitTime` on the document, line `unitPriceMinor` nullable or a `pricesShown` flag, series 200 in the counter, `DELIVERY_NOTE` in `/v1/issuing/rules` `issues` for goods businesses, and a search alias so «تعودة» finds Arabic delivery notes (people say it).

---

## 2. The three alternatives

### A · One more chip (turned on by a switch)
**Thesis:** a delivery note is just another document; the owner turns it on once in Invoicing settings and it becomes the last type chip.
- **Turn on:** Business profile › Invoicing › group «المستندات» → `RowSwitch` **سندات التسليم**, off by default, owner only (inert for others). No explainer line.
- **Lines:** the normal lines table gains **Unit** next to Quantity; the price column is hidden on a delivery note until **Add prices** (a `.hp-link-button` under the lines). Remove prices the same way.
- **Best at:** smallest change; one mental model ("documents"); predictable.
- **Costs:** the owner has to know the switch exists (settings is where people never look: principle 1 "starts where they are" is weak). A goods business that never finds it keeps writing notes on paper.
- **Learns from:** Morning / Green Invoice: every document type, 200 included, is a type in one "new document" picker; the client signs the copy.

### B · Deliver goods (its own entry, quantity first)
**Thesis:** sending goods is a different job from billing; goods businesses get **Deliver goods** beside Issue, and a quantity-first editor with no money in it.
- **Turn on:** none. Delivery note sits behind a **More types** chip in the chips for every business that can issue. After the first delivery note, Income and the client page get a second header button **تسليم بضاعة / Deliver goods** (`Button` secondary), and the phone Record sheet gets it as the second row.
- **Lines:** item rows with a large stepper (− 12 +) and a unit chip; description from recent items. **No price ever** on B.
- **Issued page:** after sending, the main button becomes **Deliver again** (same customer and lines, today's date and time); no Next step.
- **Best at:** the weekly butcher run: one tap, adjust the count, issue. Clean separation of goods from money.
- **Costs:** two buttons where Basel just chose one (contradicts layout A's D1 "Issue document is the one filled button": B keeps Issue filled and Deliver goods secondary, but it's still a second door). Every business sees More types → Delivery note, including service businesses. Prices can't be printed, and some butchers want them on the note.
- **Learns from:** Odoo: the delivery order is separate from the invoice, quantity first, units of measure per line, "Validate" issues it.

### C · Learned (inferred, no setup) · **recommended**
**Thesis:** MTB3A notices the business sells goods and the chip is just there; for a customer who usually gets delivery notes, it is the suggested type and the last note's lines come prefilled.
- **Turn on:** inferred, no question asked. The delivery-note chip shows among the type chips when any of these is true: the business issued a line of kind `GOODS`; it recorded goods-purchase expenses (categories such as livestock, feed, stock); its line of business is a goods one. Otherwise the type sits behind **More types** (so the first note is one tap away even with no signal). A business whose issued lines are all `SERVICE` (5 or more documents) never sees it. The same `RowSwitch` exists in Invoicing settings, its value derived from the inference, so an owner can hide it or force it on.
- **Suggestion:** MUT-2151's sources apply unchanged: a customer whose last opening document was a delivery note gets it preselected with the `suggested` icon (Last for this customer).
- **Lines:** as A (Quantity + Unit, price hidden until Add prices) **plus** the customer's last delivery-note lines prefilled with quantities selected for editing, marked by the same `suggested` icon on the Lines heading. Prices shown if that customer's last note had them.
- **Customer page:** the Documents tab gets one plain line above the rows for this month: `12 notes · 64 head · 2,140 kg` (per unit, never mixed, no money). It prepares for "tax invoice from delivery notes" without promising it.
- **Best at:** principle 2 "nothing to set up" and principle 3 "fewest decisions". The 50th Monday delivery to ملحمة الأخوين is: Issue → (customer) → check the counts → Issue. Keeps Basel's single Issue button.
- **Costs:** inference rules on the server (one more input to `/v1/issuing/rules`); a misread business sees the chip (one chip, harmless) or must use More types once; prefilled lines must never be issued unread (the quantities are selected, and Issue is the same button as always).
- **Learns from:** iCount and Rivhit (goods businesses: notes are a daily routine, repeated per customer, units per item); our own MUT-2151 suggestion engine (the differentiator none of the researched apps have).

**Recommendation: C.** It extends A-for-issue exactly as picked (chips, suggestion, one button), needs no settings visit (Basel's no-self-declaration rule, principle 2), and serves the pilot's real rhythm (same butchers, similar loads, weekly). The switch still exists for the rare wrong guess. B's speed is mostly reproduced by C's prefilled lines without a second door. A is the fallback if Basel wants the owner to opt in explicitly.

---

## 3. The turn-on question for Basel (one line each)

1. **Switch** (A): Invoicing settings › «سندات التسليم», off until the owner turns it on.
2. **Always, behind More types** (B): every issuing business can reach it in one extra tap; no setting.
3. **Inferred** (C, recommended): shown when the business's own records show goods (goods lines, goods purchases, goods line of business); More types otherwise; the switch only overrides.

---

## 4. Flows

### 4.1 Issue a delivery note (C, portal)
1. Income › **Issue document** (or client page, ✦, Owed is not an entry: a note isn't money).
2. Customer step (MUT-1956). Skip (private sale) is not offered for this type: if the person skipped first, the delivery-note chip isn't among the chips (as with other types that need a customer).
3. After the customer: chip **سند تسليم** preselected if suggested; else tap it. The drawer body reshapes in place (150 ms cross-fade, opacity only): payment block and VAT disappear, **Address**, **Date** + **Exit time** appear, lines become Description · Quantity · Unit.
4. Lines prefilled from this customer's last note (C); quantity fields selected. Unit: a combo field; suggestions are the profile's recent units (seeded رأس, كغم) then free text.
5. Footer: Cancel, **Issue delivery note** («إصدار سند تسليم»). Meta at the footer's start: the number it will get (`No. 8`).
6. Issued → the document page opens with MUT-1584's just-issued ring on **Send** (main). No toast.

### 4.2 Phone
Same order in cards: Customer → Type → Lines → Delivery (Address, Date, Exit time) → pinned **Issue delivery note**. Exit time uses the platform time picker in 24-hour. Quantity uses the decimal keypad.

### 4.3 Issued page
- Rail: back, h1 «سند تسليم 200-0007», status line (date · exit time, e.g. `16 كانون الأول · 05:40`), facts (Customer, Address, Quantity summary per unit), **no Next step**, Linked documents hidden (chain < 2).
- Bar: Actions + main. Main = **Send** until it has gone out, then **Download** (phone: **Share**). B: **Deliver again** after sending.
- Actions: Send, Download, Issue a similar document (the existing «إصدار مستند مشابه»; this is the "Copy" Basel listed: it copies into a new note, never edits this one), divider, **Cancel delivery note** (danger ink, existing cancel rules and confirm).
- PDF: header (business name, number, address), title + number, **«ليست فاتورة ضريبية»** in a bordered line under the title, original/copy mark (MUT-1600), customer block with address, date and exit time, lines table (Description, Quantity, Unit [, Price, Amount]), total only with prices, then two signature lines: **Issuer's signature** (with the image when set) and **Received by**. The receiver line is our choice: the butcher signs the copy (Morning does the same); the law only needs the issuer's.

### 4.4 Lists
- **Income › Documents:** a filter chip row appears only when the business has issued a delivery note: All · Invoices · Receipts · **Delivery notes**. Delivery-note rows: number, customer, date, and the quantity summary in the amount column (`12 head`), muted, never in the total line. The tab count includes them.
- **Client page › Documents:** same rows; C adds the month line.
- **To issue / Owed / Home totals:** never list a delivery note.

### 4.5 Cancel
Actions › Cancel delivery note → the existing cancel confirm (reason optional as today) → the page shows the neutral `Badge` «ملغى» in the status line and a struck «ملغى» stamp on the PDF; the number stays used (no gap). Bar: Download only.

---

## 5. State inventory

| Screen | State | Shows |
|---|---|---|
| Drawer / issue screen | default | as §4.1 |
| | **first delivery note** | Footer meta `No. 1 · Change`. Change opens one field **First number** (default 1) for businesses that numbered notes elsewhere. Only before the first note is issued; afterwards the meta has no Change. |
| | no address on the customer | Address field empty, no error; issuing is allowed (directive: may be left out when known). The address typed is saved to the customer. |
| | line quantity 0 or empty | the existing field error «أدخِل كمية أكبر من صفر.» on that line; Issue stays enabled and focuses the first error on press. |
| | **offline** | the shell's offline bar; Issue disabled; fields stay editable (draft keeps itself, principle 4). |
| | **error** (refused / server) | banner slot at the top of the body (rose): «لم يصدر سند التسليم. لم يتغيّر شيء.» + **Try again**. Never a toast. |
| | staff without issuing / accountant | no Issue entry at all (MUT-2132 `canIssue`). |
| | personal profile, issues elsewhere | unchanged from today; no delivery note. |
| Document page | just issued | ring on Send |
| | sent | Download main (B: Deliver again) |
| | **cancelled** | Badge «ملغى», PDF stamp, bar Download only, no Actions except Download |
| | **read-only / accountant** | no Send, no Cancel, no Issue similar: Actions = Download; desk breadcrumb |
| | offline | bar disabled (MUT-1584) |
| | loading | PDF skeleton, rail skeletons of final size |
| Documents list | no notes yet | no filter chip row (nothing to filter) |
| | filter on, none this period | the existing empty row with the period |
| | cancelled row | struck title + neutral «ملغى» badge (status only when wrong) |

---

## 6. Words

### 6.1 The Arabic name (for Basel's pick)
| Candidate | For | Against |
|---|---|---|
| **سند تسليم** (recommended) | Common in Levant/Gulf commerce and ERPs; «سند» is the trade word for a business slip; «تسليم» says what happened (goods handed over); short on a chip; doesn't collide with any button. | Tier T4 (common usage, no Israeli official text): picking it over Kol Zchut's T2 overrides glossary rule 10 → Basel's call. «سند قبض» is on the receipt row's avoid list, but only as a receipt synonym. |
| شهادة إرسال (glossary today) | Kol Zchut (T2), literal of תעודת משלוח | «شهادة» reads as a certificate or testimony; nobody in the market says it. «إرسال» is our **Send** verb, so the page would read «إرسال شهادة الإرسال» and the Send button and the type would share a word. |
| إذن تسليم | Warehouse word (Egypt, Levant) | «إذن» reads as permission; more internal-warehouse than customer-facing. Second choice. |
| إشعار تسليم | Understood | «إشعار» is already credit note (إشعار دائن) and notifications: two meanings on one page. |
| تعودة مشلوح / تعودة | What Arabic speakers in Israel actually say | Hebrew loan, colloquial, never written in MSA. Use it only as a **search alias** so «تعودة» finds delivery notes. |

### 6.2 Proposed glossary rows (ar · en · he)
| id | en | ar | he | note |
|---|---|---|---|---|
| delivery-note | Delivery note | سند تسليم (was شهادة إرسال) | תעודת משלוח | plural سندات تسليم / Delivery notes / תעודות משלוח; code 200; search alias «تعودة» |
| quantity | Quantity | الكمية | כמות | exists in the portal (`hosted.issue.quantity`) |
| unit | Unit | الوحدة | יחידה | the unit-of-measure column and field |
| unit-default | unit | وحدة | יח׳ | default when nothing is chosen |
| head | head | رأس | ראש | livestock count; a unit label, so no plural agreement in the column; in summaries `12 رأس` (tabular shorthand, for the Arabic pass to confirm), he `12 ראשים` |
| kg | kg | كغم | ק״ג | |
| exit-time | Exit time | ساعة الخروج | שעת יציאה | 24-hour, Plex Mono |
| not-tax-invoice | Not a tax invoice | ليست فاتورة ضريبية | אינה חשבונית מס | PDF line under the title |
| issuer-signature | Issuer's signature | توقيع المُصدِر | חתימת המנפיק | PDF |
| received-by | Received by | توقيع المستلم | חתימת המקבל | PDF |
| delivery-notes-switch | Delivery notes | سندات التسليم | תעודות משלוח | settings `RowSwitch` label = the plural term (A, C) |
| add-prices / remove-prices | Add prices / Remove prices | إضافة الأسعار / إزالة الأسعار | הוספת מחירים / הסרת מחירים | lines link |
| delivery-address | Address | العنوان | כתובת | |
| first-number | First number | الرقم الأول | מספר ראשון | first note only |
| more-types (B, C) | More types | أنواع أخرى | סוגים נוספים | chip |
| deliver-goods (B only) | Deliver goods | تسليم بضاعة | משלוח סחורה | header button |
| deliver-again (B only) | Deliver again | تسليم مشابه | משלוח דומה | main button after send |

### 6.3 Copy deck (new strings; portal `hosted.deliveryNote.*`, phone `deliveryNote*`)
| Key | ar | en | he |
|---|---|---|---|
| `type` | سند تسليم | Delivery note | תעודת משלוח |
| `typePlural` (filter chip, switch) | سندات التسليم | Delivery notes | תעודות משלוח |
| `issue` (button) | إصدار سند تسليم | Issue delivery note | הפקת תעודת משלוח |
| `address` | العنوان | Address | כתובת |
| `date` | التاريخ | Date | תאריך |
| `exitTime` | ساعة الخروج | Exit time | שעת יציאה |
| `unit` | الوحدة | Unit | יחידה |
| `quantity` | الكمية | Quantity | כמות |
| `addPrices` / `removePrices` | إضافة الأسعار / إزالة الأسعار | Add prices / Remove prices | הוספת מחירים / הסרת מחירים |
| `numberMeta` | رقم {n} | No. {n} | מס׳ {n} |
| `firstNumber` | الرقم الأول | First number | מספר ראשון |
| `notTaxInvoice` | ليست فاتورة ضريبية | Not a tax invoice | אינה חשבונית מס |
| `issuerSignature` | توقيع المُصدِر | Issuer's signature | חתימת המנפיק |
| `receivedBy` | توقيع المستلم | Received by | חתימת המקבל |
| `cancel` | إلغاء سند التسليم | Cancel delivery note | ביטול תעודת המשלוח |
| `refused` (banner) | لم يصدر سند التسليم. لم يتغيّر شيء. | The delivery note wasn't issued. Nothing changed. | תעודת המשלוח לא הופקה. שום דבר לא השתנה. |
| `tryAgain` | إعادة المحاولة | Try again | ניסיון נוסף |
| `monthLine` (C) | هذا الشهر: {notes} · {qty} | This month: {notes} · {qty} | החודש: {notes} · {qty} |
| `moreTypes` (B, C) | أنواع أخرى | More types | סוגים נוספים |
| `deliverGoods` (B) | تسليم بضاعة | Deliver goods | משלוח סחורה |
| `deliverAgain` (B) | تسليم مشابه | Deliver again | משלוח דומה |

Existing strings reused: Send «إرسال», Download «تنزيل», Share «مشاركة», Actions «الإجراءات», Issue a similar document «إصدار مستند مشابه», Cancelled «ملغى», Original «الأصل», Copy «نسخة», QUANTITY_INVALID. No explainer lines anywhere. Western digits, Levantine months, 24-hour times.

---

## 7. Decisions (each with its principle)

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | The delivery note lives in the same Issue drawer as a chip (A, C); B is the only alternative with a second door | 3 Fewest decisions; extends MUT-2132 D1 | Morning one picker |
| D2 | The drawer reshapes in place when the chip is the note (money blocks go, delivery fields come), no second drawer | 6 Feels physical / spatial consistency | — |
| D3 | Prices hidden by default, one link to add | 8 Says only what's needed; 3 progressive disclosure | uniform file 0 amounts |
| D4 | Exit time always shown, prefilled now, 24-hour | 2 Nothing to set up (no "are you a farmer?") | Addendum 12 |
| D5 | Address prefilled from the customer, editable, saved back | 2 | directive: may be omitted when known |
| D6 | No vehicle or driver field; the existing Note carries it when needed | 8 minimal; not in the directive | — |
| D7 | Unit is free text with recent units (رأس, كغم first), not a fixed list | 2; 7 Arabic first (people's own words) | Odoo units, iCount items |
| D8 | Lists show quantities per unit, never money, never in totals | 5 Calm; the rule "not income" | — |
| D9 | No Next step and no Linked documents on a note until invoice-from-notes ships; no disabled teaser | 8; memory no-clutter | — |
| D10 | Receiver signature line on the PDF besides the issuer's | 1 Starts where they are (the butcher signs at the door) | Morning |
| D11 | Cancelled only: neutral badge + stamp | memory "status only when wrong" | MUT-2132 D7 |
| D12 | First number editable only before the first note | 4 Survives a move from paper or another system, without breaking the no-gap rule after | — |
| D13 (C) | Last note's lines prefilled for that customer, quantities selected | 2; 3 | MUT-2151 suggestion engine |

---

## 8. /apple-design pass (principle per finding)
- **Response (§1):** chips and steppers react on press (portal `press`, phone `pressScale` 0.96). The stepper repeats on hold with an accelerating step, and stops the instant the finger lifts.
- **Spatial consistency (§7):** the drawer body reshapes in place with an opacity cross-fade (150 ms) when the type changes; nothing slides that would move the field under the person's finger. The unit suggestions open under their field and close back into it.
- **Interruptibility (§3):** typing during the reshape is accepted; the drawer and phone push follow drag as today.
- **Feedback (§16):** completion = the just-issued ring on Send; error = banner slot; no toast. Haptic candidates for the moments pass: stepper tick on each step (selection), success on issue (reuse MUT-1584's, never doubled).
- **Restraint (§16.6):** one filled button per surface (B is the exception and its cost). No money UI on a note unless asked.
- **Familiarity (§16.4):** 24-hour time picker is the platform's; decimal keypad for quantity; the PDF looks like the paper notes butchers already sign.
- **Flexibility (§16.5):** at `textScaler ≥ 1.6` the lines become one card per line (Description, then Quantity + Unit on one row); the type chips become radios (MUT-2132). SE 375×667: Issue stays pinned; the Delivery card is collapsed to one line (`16 كانون الأول · 05:40 · Change`) so lines are above the fold.
- **Reduced motion (§14):** the reshape and the just-issued ring become instant.
- **Accessibility:** quantity fields' names include the line ("Quantity, Awassi sheep"); the unit combo is a `combobox` with a listbox; the PDF line "Not a tax invoice" is real text, not an image.

## 9. Icons (our set only; no stand-ins)
- **Needs `delivery-note` icon:** document-type icon for Linked documents rows and list rows (when row icons ship, MUT-2132 C6) and the B header button / Record sheet row.
- **Needs `deliver-goods` icon** (B only) if B is picked.
- `suggested` (already ordered by MUT-2132) is reused in C for the chip and the prefilled-lines heading.
- Stepper − / +: check the set has `minus` and `add`; `add` exists, **needs `minus` icon** if B is picked.
- Until delivered: slots left out, text-only buttons (RULES §4). Wireframes show dashed boxes with the icon name only.

## 10. Notes for the planner
- **Analytics** (ship with the tickets): `document_issued` gains `doc_type: delivery_note`, `prices_shown`, `lines_prefilled` (C), `units` (list); `delivery_note_turned_on {via: switch|inferred}`; `issue_more_types_opened` (B, C); B: `deliver_goods_started {from}`. New events go to `docs/analytics/events.json` first (contract bump).
- **Inference (C)** is server-side in `/v1/issuing/rules` so the portal and phone agree; parity fixture.
- Tech debt to file if not done now: line `unit` on other document types (a 305 for 486.5 kg wants "kg" too).
