# MUT-2005 UX: get paid and issue faster (portal + phone)

ux-architect for plan-mut-2005, 2026-12-18. Covers MUT-2006, MUT-2010, MUT-2057 (page W1) and MUT-2007, MUT-2056, MUT-2008 (page W2). Input: `shape.md`, `research.md`, `code-today.md`, `usage.md`, DESIGN.md (portal and phone), glossary.

Wireframes (each has A/B/C, ar/en/he, light/dark, Normal/Empty/Error/Offline, a "Part" switch, desktop portal at 1180px and the phone at 390×844):
- `wireframes-get-paid.html` (W1): Remind, Quote accept, Bounced cheque.
- `wireframes-issue.html` (W2): Issue (saved items and order number), Manage items, Repeat (with a simulated-date switch: 18 Dec, 1 Jan, 1 Feb, 4 Mar).

Both pages were tested in jsdom: every combination of part, alternative, language, state and theme rendered, and the test clicked through about 4,600 actions without a script error, a blank frame or `undefined`/`NaN` in the text. The scripts run inside an IIFE, wrap storage in try/catch, and call no `alert` or `confirm`.

**Recommendation: W1 A "At the row", W2 A "Inside the issue drawer".** The reasons are under Decisions.

All copy is a draft. It goes through `arabic-copy-pass` (ar) and `/slopmonster` (en) before Basel approves it. Icons are named from the custom set (`bell`, `email`, `copy`, `link`, `statement`, `cheque`, `quote`, `calendar`, `offline`, `pending`, `share`, `lock`, `check`, `add`). The set has no **WhatsApp mark**, no **repeat** icon and no **saved item** icon, so each one shows as a `[D? icon: …]` placeholder for the moments-designer.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Reminder | تذكير | Reminder | תזכורת | One per customer and currency. It lists the late documents that are ticked, and it is recorded when the person taps a channel. |
| Reminded mark | ذُكّر قبل 3 أيام · ذُكّر اليوم | Reminded 3 days ago · Reminded today | נשלחה תזכורת לפני 3 ימים | Shown with the `bell` icon on the row's secondary line, and only on a late row. |
| Statement link | رابط كشف الحساب | Statement link | קישור לדף החשבון | The existing StatementLink (MUT-665), one per customer and currency. |
| Quote acceptance | قُبل · {name} · {date, time} | Accepted · {name} · {date, time} | אושרה · … | Never called a signature. |
| Bounced cheque | مرتجع | Bounced | חזר | Glossary G4. |
| Return reason | سبب الإرجاع من البنك | Bank's return reason | סיבת ההחזרה של הבנק | The Bank of Israel appendix 305 code plus a label. |
| Bank fee | رسوم البنك | Bank fee | עמלת בנק | Optional. It can be saved as an expense (category Bank fees, supplier = the bank). |
| Saved item | بند محفوظ · البنود المحفوظة | Saved item · Saved items | פריט שמור · פריטים שמורים | **New glossary row needed.** I chose «بند» because it is the word for a line on a document; research suggested «صنف», which reads as inventory goods. |
| Price list | قائمة الأسعار | Price list | מחירון | Alternative B only. |
| Customer's order no. | رقم طلبية الزبون (field) · رقم الطلبية (printed) | Customer's order no. · Order no. | מס׳ ההזמנה של הלקוח · מס׳ הזמנה | **New glossary row needed.** |
| Repeat | تكرار · يتكرر كل شهر | Repeat · Repeats every month | חזרה · חוזר כל חודש | One schedule on one document. |
| Repeat item in To issue | (a row in للإصدار) | (a row in To issue) | (a row in להפקה) | Uses the existing To issue tab (S7) and adds no new noun. |

### Where each part lives

| Part | Portal | Phone |
|---|---|---|
| Remind (A) | Income › To collect: a text button on each late row. The customer page's To collect block. Home's late group (business Home already has Remind; MUT-2043). All of them open **one drawer**. | Income › To collect row, the customer screen, Home's overdue card. All of them open **one form sheet**, which replaces today's Send-sheet Remind in `home_actions.dart`. |
| Quote accept | Public page `/q#token` (no account). Owner side: the quote in Income › Documents (document panel), the bell row, and a push. | Owner side: push, then the quote screen with "Issue from quote". |
| Bounced cheque (A) | Income › Collected: the cheque row opens its drawer, and Bounced swaps the drawer body to a pane (the CorrectionPane pattern). | The cheque sheet, where Bounced opens a form sheet. |
| Saved items: pick (A) | The issue drawer's line combobox. | The issue screen's "Add line", which opens a picker sheet. |
| Saved items: manage (A) | The profile's settings › Invoicing › Saved items (`PROFILE_SECTIONS`). | Settings › profile › Invoicing › Saved items. |
| Order no. (A) | An add-row "+ Customer's order no." under Customer in the issue drawer. It is open by default when converting from a quote that has one. | The same add-row on the issue screen. |
| Repeat (A) | A "Repeat" row in the issue drawer, plus "Repeat…" in the issued document's panel rail. Occurrences appear in Income › To issue. | A Repeat row on the document screen and in the issue screen. Occurrences appear in To issue. |

### Links between objects
- A reminder belongs to a customer and a currency, and lists document ids. The message carries the statement link for that customer and currency.
- Accepting a quote changes nothing that is counted (quotes are never in To collect). "Issue from quote" works as it does today and carries the order number.
- A bounced cheque reopens the To collect amount (ADR-493). Its fee expense links back to the cheque.
- A saved item is copied into a line when picked. **Later price edits never change old lines.**
- A repeat schedule points at a source document. Each occurrence is a To issue row. Issuing it creates a normal document with its own number and allocation number.

---

## 2. Journey

**First time.** Rana has three customers late. She opens MTB3A on the phone between jobs. Home's late card lists names only (no amounts) with Remind. She taps Remind on رامي حداد and a sheet rises from the row with both late tax invoices ticked and a short Arabic message containing his statement link. She taps WhatsApp, her own WhatsApp opens with the text, she sends it and comes back. Rami's row now reads «ذُكّر اليوم». Three days later she opens To collect on the laptop and taps Remind on Rami again. The drawer opens as before, but the WhatsApp tap first asks «ذكّرته قبل 3 أيام عبر واتساب. تذكير مرة أخرى؟». She cancels.

**Hundredth time.** At the end of the month she issues the monthly social-media invoice. Typing «إدارة» in the line brings up her saved item with its price and VAT. On the first issue she sets Repeat › every month on the 1st. From then on, a To issue row appears on the 1st with an 08:00 push. She taps it, the normal drawer opens with the line filled, and she taps Issue. The allocation number is requested at that point as usual. If she ignores the row, it turns Late and stays. Nothing is ever issued without her.

**The customer.** Zaytouna's manager gets the quote link on WhatsApp, reads the lines, types his name and taps Accept. The page locks to «قُبل · مازن عودة · 18 كانون الأول 2026، 10:42». Rana gets a push ("مطعم زيتونة accepted quote 0012") and a bell row. She opens the quote and taps Issue from quote.

**The bank.** A bank SMS says cheque 004512 came back. In Collected she opens the cheque, taps Bounced, picks «لا يوجد رصيد كافٍ 2», types a 25 ₪ fee and keeps "Save the fee as an expense" on. The cheque shows Bounced, Rami owes 3,000 ₪ again, and the fee sits in Expenses.

---

## 3. Flows and edges

### F1 Remind (MUT-2006), recommended A
1. Entry: the Remind text button on a late To collect row, the customer page's To collect block, or Home's late group. Rows that are not late have no Remind. (Shape says "about overdue amounts"; reminders for not-yet-due amounts are Later.)
2. The drawer (portal) or form sheet (phone) opens with:
   - the customer and currency;
   - a currency switch, shown only when that customer is late in more than one currency;
   - the late documents of that currency, all ticked (at least one must stay ticked);
   - the last-reminded mark;
   - the message in the **customer's language** (switchable ع/EN/עב, editable; the phone shows a preview with Edit);
   - the statement link;
   - the channels: **WhatsApp** (with the number), **Mail**, **Copy**.
3. A tap on a channel hands off to the person's own app: `wa.me/<number>?text=` on WhatsApp, `mailto:` on mail, or the clipboard for Copy. The reminder is **recorded at the tap** and the toast reads "رامي حداد reminded · Undo". The row mark changes to Reminded today.
4. Edges:
   - **Re-ask:** if this customer and currency were reminded less than 7 days ago, a channel tap turns the footer into an in-place confirm naming the day count and channel: Cancel, or Remind again (DESIGN "Destructive confirm" pattern, not a dialog).
   - **No mobile number:** the WhatsApp button reads "Add mobile number". Tapping it reveals a field, and the number is saved to the customer when sent.
   - **No email:** Mail is disabled and reads "Add email".
   - **Undo:** removes the reminder record and puts the previous mark back. The message has already left; Undo only removes our record.
   - **Error** (statement link could not be fetched or created): a banner at the top of the body with Try again; channels are disabled.
   - **Offline (phone):** the message and the cached statement URL still work, so the person can send. The mark shows the `pending` icon ("Saves when online") until it syncs. The portal is online-only, so it shows the offline banner.
   - **Empty:** with nothing late, no Remind shows anywhere and Home's late group reads "Nothing overdue".
   - **Second device:** the mark comes from the server, so the other device shows it on its next load.
   - **Shared account or co-owner:** the record stores who reminded. The mark itself doesn't name the person; the name shows only in B's history.
   - **Payment recorded after a reminder:** the document leaves To collect. The reminder record stays for analytics.

### F2 Quote accept (MUT-2010), recommended A
- **Customer:**
  1. Opens `/q#token` on the phone and sees the business logo plate, the quote number, the date and **Valid until** (always shown), the lines, VAT and total, and "Not a tax document". The page is in the quote's language.
  2. At the end: a **Your name** field and **Accept quote**. Under 2 characters, the field shows "Type your full name" under it.
  3. Accept locks the page: «قُبل · {name} · {date, 24h time}», with no button left.
- **Customer-side states:**
  - Expired: «انتهت صلاحية عرض السعر في …» plus the business contact line, and no button.
  - Cancelled: «أُلغي عرض السعر هذا.»
  - Revoked link: «هذا الرابط لم يعد يعمل.»
  - Save failed: banner «لم يُحفظ القبول. حاول مرة أخرى.»; the typed name is kept.
  - Offline: banner and a disabled button.
  - Already accepted on another device: the locked view.
- **Owner:**
  1. Gets a push "{customer} accepted quote 0012" (lock-screen names allowed, ADR-548) and a bell row.
  2. The quote's panel shows the accepted line in place of "Shared {date}", with **Issue from quote** as the primary action.
  3. Issue from quote is unchanged (MUT-1975, MUT-2153 wording).
- **Owner-side edges:**
  - The owner cancels a quote that was already accepted: the public page shows Cancelled.
  - The owner issues from the quote before acceptance: the page still accepts; the quote is already Issued or Partly issued.
  - Two people accept: the first one wins, and the second sees the locked view.

### F3 Bounced cheque (MUT-2057), recommended A
1. In Collected, open the cheque (Deposited). The drawer offers **Cleared** and **Bounced**.
2. Bounced swaps the body to the bounce pane:
   - **Bank's return reason:** chips for the 8 common codes (2, 3, 6, 8, 10, 16, 18, 29), each with its number; "More reasons" opens the remaining codes as a radio list, plus **Other reason** (free text, "as the bank wrote it"). Codes 63 and 66 are hidden.
   - **Returned on:** the Levantine DateField, default today.
   - **Bank fee:** optional, in ₪.
   - **Save the fee as an expense:** a switch, default on, sub-line "Bank fees · Bank Leumi".
3. **Mark as bounced** stays disabled until a reason is picked (a danger button, as in CorrectionPane).
4. Result:
   - the cheque shows the **Bounced** chip (a problem state, so a chip is allowed);
   - the reason, date and fee (linked to its expense);
   - "3,000.00 ₪ to collect again from رامي حداد";
   - **Undo bounce**, the existing action, which should also remove the fee expense it created (server fact 3);
   - the toast "Marked as bounced · fee in expenses".
5. Edges:
   - Error: banner at the top and the form is kept.
   - Offline: banner, Save disabled.
   - Empty: "No cheques waiting to clear".
   - Fee without the switch: stored on the cheque only.
   - Cheque already cleared: no Bounced (the existing state machine). A post-clear return is Later.

### F4 Saved items (MUT-2007), recommended A
- **Pick:**
  1. In the issue drawer, a line's description is a combobox. Typing searches the saved items' names in all three languages.
  2. The list shows the active items in the document's currency first, then **Other currencies** (picking one copies the name, VAT and unit but **not the price**; a chip shows the original "$300.00"), then **New line: "<typed>"**.
  3. A pick fills the description in the **document's language**. An item without a name in that language shows "No Hebrew name" (neutral chip) and uses its Arabic name.
- **Save this line:** a text button under any typed line that isn't from an item. It opens a small popover (portal) or sheet (phone) with:
  - the name in the document language, prefilled;
  - "+ Names in other languages";
  - the price, VAT and unit, read from the line.
  If a saved item already has that name, the popover asks: **Update its price** or **Save as new**.
- **Manage:**
  - Lists Active and Archived. A row opens the edit drawer or sheet with the names in ar/en/he, price and currency, kind (Service or Goods), VAT (18%, zero rate, exempt) and unit.
  - **Archive** (never delete) sits at the footer start and gives an Undo toast. An archived item disappears from the picker and keeps its old lines.
  - Edges: Empty ("No saved items yet" plus New item); Error (Unreachable with Try again); Offline (banner, Save refused); personal profiles don't get saved items (Shape).

### F5 Customer's order no. (MUT-2056), recommended A
- An add-row "+ Customer's order no." under Customer opens a text field (LTR, at most 40 characters, free text). It is shown open when the source quote has one, so Issue from quote carries it.
- It prints in the document's header block under the bill-to line as «رقم الطلبية: 4500-1182» / "Order no." / «מס׳ הזמנה». The wireframe's "Where it prints" preview shows the spot.
- It is not shown on rows. It is searchable, and it appears in the document panel's details.

### F6 Repeat a document (MUT-2008), recommended A
1. **Set:**
   - On an issued document's panel or screen: "Repeat…".
   - In the issue drawer: a Repeat row ("Doesn't repeat ›").
   - The pane offers: **Every** month, 2 months, 3 months or year; **On day** 1–28 (MAX_BILLING_DAY); **First** (date); **Ends**: Never, After N times, or On a date.
   - Saving gives the toast "Repeats every month · next 1 January".
2. **Occurrence:** on each date a To issue row appears ("مطعم زيتونة · Social media management (monthly) · 1 January") with **Issue** and **Skip**, plus one 08:00 push for all rows due that day ("1 document to issue today · …", or "{n} documents to issue").
3. **Issue** opens the normal issue drawer filled with the lines. The date is today, and the allocation number is requested at issue. Issuing removes the row.
4. **Skip** removes the row with an Undo toast.
5. Either way the schedule moves on its own dates. The next row is due on the schedule's next date, not a month after the person acted (research: the QuickBooks trap).
6. **Missed dates:** each one stays as its own row, with the **Late** chip once its date has passed. They are never merged or dropped. The push says the count.
7. **Rail actions:**
   - **Pause / Resume:** no rows are created while paused. Rows already waiting stay.
   - **Skip next.**
   - **Edit.**
   - **End repeat:** an in-place confirm, "End this repeat? 2 waiting in To issue stay."
8. Edges:
   - Error or offline: Save refused with a banner, and the occurrence's Issue is refused offline.
   - Empty: "Nothing to issue".
   - A price change on the saved item doesn't change the schedule. The schedule holds its own copy of the lines and shows them at Edit.
   - The source document is cancelled: the schedule stays (it holds its own lines).
   - Profile plan cap: the issue is refused at issue time with the existing cap message, and the row stays.
   - Never auto-issued: there is no setting for it.

---

## 4. State inventory

| Screen / surface | States |
|---|---|
| To collect row | not late (no Remind); late with no mark; late plus "Reminded N days ago"; late plus "Reminded today"; mark with `pending` (phone, offline); flash after a send |
| Remind drawer / sheet | default; one currency or a currency switch; doc unticked (at least one stays); editing the message; message language switched; no mobile (Add mobile number, then field); no email (Mail disabled); re-ask confirm (<7 days); error banner (link); offline banner (phone sends, mark pending); in the queue (C: "2 of 4", Skip); queue finished (C) |
| Home late group | names plus days late plus mark, no amounts; Nothing overdue |
| Customer page To collect | per-currency group; late docs with chip; Remind per currency; B: Reminders history or "No reminders yet" |
| Public quote page | open; name too short; saving error; offline; accepted (locked); expired (contact line); cancelled; link revoked |
| Owner quote | shared (date); accepted line plus Issue from quote; expired chip; cancelled chip; bell row; push |
| Cheque drawer | deposited (Cleared / Bounced); bounce pane: no reason (Save disabled), reason chip, More reasons, Other plus text, fee typed, switch on or off, error, offline; bounced result plus Undo; cleared; C: prompt banner "Cleared?"; B: steps 1–3 |
| Issue drawer lines | item line; typed line plus Save this line; other-currency item with an empty price; missing name in the doc language; picker open (results, empty, error, other currencies, recent lines in C, New line) |
| Save-as-item popover | default; other names open; same-name conflict (Update its price / Save as new); error or offline |
| Saved items list | Active; Archived (Restore); empty; error; offline; C: suggestions group |
| Item edit | new; edit; archive (Undo toast) |
| Order field | collapsed add-row; open (empty or filled); C: auto-filled with the `info` icon "From this customer's last document" |
| Repeat pane | not set; editing; saved (rail: next date); paused (neutral chip); end confirm; ended |
| To issue (repeat rows) | due today; Late; several waiting; skipped (Undo); issuing drawer (stub of the normal drawer); error or offline at issue; empty |
| Push | 1 due today; N due |

---

## 5. Decisions (principle → research)

1. **W1 A "At the row" over B and C.**
   - *Starts where they already are* (principle 1) and *fewest decisions* (3): the late row is where the worry starts, and it is one tap to a ready message.
   - Home's existing Remind (MUT-2043) gets the same sheet, so one design serves three entry points (Basel asked for that).
   - B's history is useful in a dispute but adds a view and a tap. Its history list can sit on the customer page in A at no cost if wanted (question 3).
   - C's queue is calm-risky before we have usage data (usage.md: no events yet).
   - Research: Morning's remind-now on the document with a preview [verified].
2. **One message per customer and currency, listing the ticked late documents** (Shape question 1, recommended). Money keeps its currency (ADR-004), so a USD and an ILS debt are two messages, switched in the sheet. Unticking lets the person leave out a disputed invoice.
3. **Record at the channel tap, with Undo, never ask "did you send it?".**
   - *Fewest decisions* and *Undo instead of are-you-sure*.
   - Research says "reminded on" proves nothing about delivery, so the record is named "prepared/shared" in data (`channel`, `preparedAt`) while the UI says Reminded. A second tap to confirm would be a lie anyway: we can't see WhatsApp.
4. **The 7-day re-ask is an in-place confirm on the channel tap, naming days and channel.** It asks and never blocks (Shape). It uses the DESIGN destructive-confirm pattern, with no `window.confirm`. Research: state the last date and channel in the dialog (Morning).
5. **The mark is a secondary-line fact with the `bell` icon, not a chip.** *Status only when wrong*: being reminded isn't a problem, it's a fact the person needs to pace themselves. Overdue keeps its rose chip.
6. **The message goes in the customer's language and the person can edit it.** The message is short with no explainer, polite, and promotion-free (research §8.3, the spam-law exposure). We send nothing ourselves (Shape). *Arabic first*: the default for an Arabic customer is Levantine-friendly MSA.
7. **The phone works offline using a cached statement URL.** *Survives interruptions*: WhatsApp works without our server, so the mark queues. Server fact 1b.
8. **Quote: name plus Accept inline at the end of the page (A).** The customer has read the lines before agreeing, so *one obvious next step*. B's sheet adds a step; C's "decide first" asks before reading. Research: Morning locks after approval; Zoho records acceptance; never call it a signature (Electronic Signature Law, research §8.4). Valid until is always visible (avoid Square's "never expires").
9. **No note field on the public quote page.** *Says only what's needed*: customers already reply on WhatsApp. Research listed an optional note; I left it out (question 4).
10. **Bounced: the 8 common reasons as chips with their bank code, the rest behind More, plus Other.**
    - The bank's notice gives a number, so showing it lets people match by code.
    - Research: BoI appendix 305; 63 and 66 hidden; the list is data with a version date.
    - The fee is optional; the expense switch defaults on because the fee is a real cost the accountant wants. *Nothing to set up*: supplier = the cheque's bank, category Bank fees.
11. **W2 A "Inside the issue drawer" over B and C.**
    - *Drawer-first* (CLAUDE.md rule).
    - *Starts where they already are*: the line field is where the need appears, and it is the same on phone and portal.
    - B's wide drawer and Price list page cost a new place. C's learned offers need rules and data we don't have, and they crowd the after-issue moment.
    - Research: Morning's items (name, price, currency), Zoho's per-item VAT, QuickBooks' Reminder mode as the only mode.
12. **Names per document language; the pick uses the document's language.** A missing name falls back to Arabic with a neutral chip, which is a problem state and the only chip in the picker (*status only when wrong*).
13. **An other-currency item never brings its price.** Money keeps its currency (ADR-004). We don't convert silently; the person types the ILS price.
14. **Archive, never delete; editing an item never changes old lines** (research "avoid").
15. **Order number as an add-row, not a fixed field.** Most freelancers never get a PO, so *progressive disclosure* applies. It is open when the source quote has one. It prints under the bill-to line, where an accounts-payable clerk looks for it.
16. **Repeat lives on the document, and occurrences go into the existing To issue.**
    - No new list. Glossary S7 already names "To issue".
    - Each occurrence is one row (*a document is a document*); missed ones stay with Late (research: show missed occurrences, never silently pile them up or drop them).
    - Issue and Skip each clear exactly one row; the schedule's dates don't move.
    - One 08:00 push a day at most (*calm*).
    - Nothing issues itself (Shape risk), and there is no hidden setting (research "avoid").
17. **Day of month capped at 28** (`MAX_BILLING_DAY`). That avoids the "31st in February" question. The wireframe shows 1/10/15/28 plus "…" for any other day up to 28.

---

## 6. Server facts the UI needs (for the planner's server plans)

1. **Reminder record (extend MUT-2043's `CustomerReminder`, which today holds one row per customer):**
   - a. A history table: `id, profileId, customerId, currency, documentIds[], channel (WHATSAPP|MAIL|COPY), messageLanguage, preparedAt, preparedByUserId, undoneAt?`. No message text is stored (it is customer data and isn't needed); the documents and channel are enough. The "last reminded" per customer and currency is derived from it. Undo sets `undoneAt` (or deletes within its 6-second window).
   - b. The To collect / Owed rows, the customer page and Home's late group need, per customer and currency, `lastRemindedAt` and `lastChannel`. The **statement link URL** (live, existing or created on demand) must come with them so the phone can cache it and share offline. Creating it must be idempotent: one live link per customer and currency, as today.
   - c. `POST /profiles/{id}/reminders {customerId, currency, documentIds, channel, language}` replaces `/home/reminded`. Keep the old route as an alias until the phone floor rises. Home's `REMINDED_HIDDEN_DAYS` should read the new table.
   - d. The 7-day re-ask is decided in the client from `lastRemindedAt`. The server never refuses.
   - e. Event `customer_reminder_sent` (channel, overdue_days bucket, is_repeat, doc_count bucket), with no names.
   - f. The customer's mobile number: the sheet may save it to the customer (an existing customer update). The wa.me link is built on the client from an E.164-normalised number (IL default +972).
2. **Public quote page (`/q#token`) receives:**
   - business display name, logo, contact phone;
   - quote number, date, validUntil, language, lines (description, qty, unit price, VAT rate), totals per VAT, currency;
   - "not a tax document" flag;
   - state (OPEN|EXPIRED|CANCELLED|ACCEPTED, plus ISSUED or PARTLY_ISSUED shown as accepted if accepted, else open);
   - if accepted: `acceptedName` and `acceptedAt`.
   The token is a long random or signed id, noindex, revocable (the existing single-document link pattern).
   `POST accept {name}` stores `acceptedName, acceptedAt (server), ip, userAgent, quoteHash`. It is idempotent (the first one wins, and later calls return the accepted state). It is refused for EXPIRED or CANCELLED. Accepting doesn't change counts. It triggers a push plus a bell row to the owners (`quote_accepted`) and event `quote_accepted`. The quote's existing derived state needs ACCEPTED alongside OPEN, without breaking `issued_document_states` (the view and the TS must change together, code-today).
3. **Bounced cheque** adds to the bounce action:
   - `returnReasonCode` (int, from a versioned list) or `returnReasonText`;
   - `returnedOn` (date);
   - `feeMinor` (ILS) and `feeExpenseId?`.
   When `feeAsExpense`, the server creates the expense in the same transaction (category Bank fees, supplier = the cheque's bank, date returnedOn), and undo-bounce removes it. The reason list (code, ar, en, he, common flag, hidden flag, listVersion) is served as data, so the clients don't hard-code it.
4. **Saved item:**
   - `id, profileId, names {ar?, en?, he?}` (at least one), `unitPriceMinor, currency, kind (GOODS|SERVICE), vatTreatment (STANDARD|ZERO|EXEMPT)`, rate read at issue, `unit, archivedAt?, useCount, createdAt`.
   - Search is over all three names. A line created from an item records `savedItemId` for the analytics share (`document_line_from_saved_item`), but **copies** every value.
   - The same-name check is per profile, document language and name, and it returns the clash so the UI can offer Update or Save as new.
   - Purge entry needed.
5. **Order number:** `customerOrderNumber` VarChar(40) on IssuedDocument (quotes included). It is copied by Issue from quote and by repeat, printed in the PDF header labels (`labels.ts`, three languages), and included in search and export.
6. **Repeat schedule:**
   - Fields: `id, profileId, customerId, sourceDocumentId, documentType, currency, language, lines (snapshot: description, qty, price, VAT, unit, savedItemId?, customerOrderNumber?), intervalMonths (1|2|3|12), dayOfMonth (1–28), startDate, endKind (NEVER|COUNT|DATE), endCount?, endDate?, pausedAt?, endedAt?, createdByUserId`.
   - Occurrences: `scheduleId, dueDate, state (WAITING|ISSUED|SKIPPED), issuedDocumentId?`, unique on (scheduleId, dueDate).
   - A daily job creates the WAITING occurrence on its date (none while paused, none after end or count) and sends at most one push per profile per day (08:00 in the profile's zone).
   - To issue (`documents-due`) lists WAITING occurrences next to retainer charges.
   - Issue goes through the normal issue route with `repeatOccurrenceId`, which marks it ISSUED in the same transaction. Skip marks it SKIPPED (Undo sets it back to WAITING).
   - Dates are never recomputed from action dates. Ending leaves WAITING rows.
   - No auto-issue path exists in code.
   - Events: `document_repeat_set` and `documents_due_issued` with origin REPEAT.
   - Purge entries needed.
7. **Flags:** each part sits behind its own flag in `/v1/me.features`, so the phone and the portal can ship in order.

---

## 7. Product questions for Basel (beyond the picks), with recommended answers

1. **Does Copy count as a reminder** (it marks the row)? *Recommended: yes.* People paste into WhatsApp Business or SMS, and Undo is there if they don't send.
2. **Should saved items' names be required in every language the profile issues in?** *Recommended: no.* One name is enough, with a neutral "No Hebrew name" chip at pick time.
3. **Reminder history on the customer page in A** (B's list, read-only)? *Recommended: yes, as a collapsed "Reminders" row group on the customer page only*, because it helps when a customer says "you never told me".
4. **Optional note on the quote acceptance page?** *Recommended: no for v1.* Customers reply on WhatsApp, and a note invites negotiation the owner can't see in context.
5. **Month name in repeated lines** (iCount-style "{month}" in the description, rendered «كانون الثاني 2027»)? *Recommended: yes, as Later.* A small "+ Month" chip in the line when Repeat is on avoids editing every occurrence.
6. **Manual "Mark as accepted" on a quote** for a WhatsApp "yes" (Zoho)? *Recommended: yes, a text action in the owner's quote panel*, recording the owner as the accepter. It isn't in the Shape, so it needs his word.

---

## 8. Copy deck (draft; ar → arabic-copy-pass, en → /slopmonster)

The message templates (the text pasted into WhatsApp or mail) are built per the customer's language. They are in `message()` in the W1 page source:
- **ar:** «مرحبًا {first}، تذكير ودّي من {business} بما لم يُدفع بعد: • {doc} {no} · {amount} · موعد الدفع {date} … المجموع: … كشف الحساب: {link} إذا دفعتم، تجاهلوا هذه الرسالة. شكرًا لكم.»
- **he:** «שלום {first}, תזכורת ידידותית מ{business} על מה שטרם שולם: … דף החשבון: {link} אם כבר שילמתם, אפשר להתעלם מההודעה. תודה!»
- **en:** "Hello {first}, A friendly reminder from {business} about what is still open: … Statement: {link} If you've already paid, please ignore this message. Thank you."

The tables below are generated from the pages' own dictionaries, so they match the wireframes.

### Remind (MUT-2006)

| key | ar | en | he |
|---|---|---|---|
| remind | تذكير | Remind | תזכורת |
| remindTitle | تذكير {0} | Remind {0} | תזכורת ל{0} |
| message | الرسالة | Message | הודעה |
| statementLink | رابط كشف الحساب | Statement link | קישור לדף החשבון |
| whatsapp | واتساب | WhatsApp | וואטסאפ |
| mail | بريد | Mail | מייל |
| copy | نسخ | Copy | העתקה |
| addMobile | إضافة رقم الهاتف | Add mobile number | הוספת מספר נייד |
| addEmail | إضافة بريد | Add email | הוספת מייל |
| mobile | رقم الهاتف | Mobile number | מספר נייד |
| remindedToday | ذُكّر اليوم | Reminded today | נשלחה תזכורת היום |
| remindedAgo | ذُكّر قبل {0} | Reminded {0} ago | נשלחה תזכורת לפני {0} |
| pendingSync | يُحفظ عند الاتصال | Saves when online | יישמר כשיהיה חיבור |
| askAgain | ذكّرته قبل {0} عبر {1}. تذكير مرة أخرى؟ | You reminded them {0} ago on {1}. Remind again? | שלחת תזכורת לפני {0} ב{1}. לשלוח שוב? |
| askAgainToday | ذكّرته اليوم عبر {0}. تذكير مرة أخرى؟ | You reminded them today on {0}. Remind again? | שלחת תזכורת היום ב{0}. לשלוח שוב? |
| remindAgain | تذكير مرة أخرى | Remind again | לשלוח שוב |
| toastReminded | ذُكّر {0} | {0} reminded | נשלחה תזכורת ל{0} |
| toastCopied | نُسخت الرسالة | Message copied | ההודעה הועתקה |
| lateBy | متأخر {0} | {0} late | באיחור של {0} |
| noLate | لا متأخرات | Nothing overdue | אין איחורים |
| linkErr | تعذّر تجهيز رابط كشف الحساب. | Couldn't get the statement link. | לא הצלחנו להכין את הקישור לדף החשבון. |
| offlineBanner | لا يوجد اتصال. التذكير يُرسل، وعلامته تُحفظ عند الاتصال. | Offline. You can still send; the mark saves when you’re back online. | אין חיבור. אפשר לשלוח; הסימון יישמר כשיחזור החיבור. |
| history | التذكيرات | Reminders | תזכורות |
| noHistory | لا تذكيرات بعد | No reminders yet | עדיין אין תזכורות |
| byCust | حسب الزبون | By customer | לפי לקוח |
| lateDocs | {0} متأخرة | {0} late | {0} באיחור |
| lateGroup | متأخرون في الدفع | Late to pay | באיחור בתשלום |
| remindOneByOne | تذكيرهم واحدًا واحدًا | Remind them one by one | תזכורת אחד אחרי השני |
| skip | تخطي | Skip | דילוג |
| queueDone | انتهيت من القائمة | All caught up | סיימת את הרשימה |

### Quote accept (MUT-2010), public page and owner

| key | ar | en | he |
|---|---|---|---|
| notTaxDoc | ليس مستندًا ضريبيًا | Not a tax document | אינו מסמך מס |
| validUntil | ساري حتى | Valid until | בתוקף עד |
| yourName | اسمك | Your name | השם שלך |
| qNameShort | اكتب الاسم كاملًا | Type your full name | נא להקליד שם מלא |
| acceptQuote | قبول عرض السعر | Accept quote | אישור הצעת המחיר |
| accept | قبول | Accept | אישור |
| acceptedBy | قُبل · {0} · {1} | Accepted · {0} · {1} | אושרה · {0} · {1} |
| expiredOn | انتهت صلاحية عرض السعر في {0}. | This quote expired on {0}. | תוקף הצעת המחיר הסתיים ב-{0}. |
| cancelledQ | أُلغي عرض السعر هذا. | This quote was cancelled. | הצעת המחיר בוטלה. |
| linkGone | هذا الرابط لم يعد يعمل. | This link no longer works. | הקישור הזה כבר לא פעיל. |
| notSaved | لم يُحفظ القبول. حاول مرة أخرى. | Not saved. Try again. | לא נשמר. נסו שוב. |
| issueFromQuote | إصدار من عرض السعر | Issue from quote | הפקה מהצעת המחיר |
| pushAccepted | {0} قبل عرض السعر 0012 | {0} accepted quote 0012 | {0} אישר/ה את הצעת המחיר 0012 |
| sharedOn | شورك {0} | Shared {0} | שותפה {0} |

### Bounced cheque (MUT-2057)

| key | ar | en | he |
|---|---|---|---|
| bounced | مرتجع | Bounced | חזר |
| markBounced | تسجيله مرتجعًا | Mark as bounced | סימון כשיק שחזר |
| cReason | سبب الإرجاع من البنك | Bank’s return reason | סיבת ההחזרה של הבנק |
| cMore | أسباب أخرى | More reasons | סיבות נוספות |
| cOther | سبب آخر | Other reason | סיבה אחרת |
| cOtherPh | كما كتبه البنك | As the bank wrote it | כפי שהבנק כתב |
| cDate | تاريخ الإرجاع | Returned on | תאריך ההחזרה |
| cFee | رسوم البنك | Bank fee | עמלת בנק |
| optional | اختياري | optional | לא חובה |
| cFeeExp | حفظ الرسوم كمصروف | Save the fee as an expense | שמירת העמלה כהוצאה |
| cFeeExpSub | رسوم بنكية · بنك لئومي | Bank fees · Bank Leumi | עמלות בנק · בנק לאומי |
| cResultOwed | {0} للتحصيل من جديد من {1} | {0} to collect again from {1} | {0} לגבייה שוב מ{1} |
| cUndo | إلغاء الإرجاع | Undo bounce | ביטול ההחזרה |
| cSearch | بحث برقم أو كلمة | Search by code or word | חיפוש לפי קוד או מילה |
| cPrompt | الشيك 004512 أُودع قبل 7 أيام. صُرف؟ | Cheque 004512 was deposited 7 days ago. Cleared? | שיק 004512 הופקד לפני 7 ימים. נפרע? |
| noCheques | لا شيكات بانتظار الصرف | No cheques waiting to clear | אין שיקים שממתינים לפירעון |
| bouncedToast | سُجّل مرتجعًا | Marked as bounced | סומן כשיק שחזר |
| feeExpToast | سُجّل مرتجعًا · الرسوم في المصاريف | Marked as bounced · fee in expenses | סומן כשיק שחזר · העמלה בהוצאות |

### Saved items (MUT-2007)

| key | ar | en | he |
|---|---|---|---|
| savedItems | البنود المحفوظة | Saved items | פריטים שמורים |
| searchItems | ابحث أو اكتب سطرًا | Search or type a line | חיפוש או הקלדת שורה |
| newLine | سطر جديد | New line | שורה חדשה |
| otherCur | عملات أخرى | Other currencies | מטבעות אחרים |
| recentLines | من مستنداتك | From your documents | מהמסמכים שלך |
| noName | بلا اسم {0} | No {0} name | אין שם ב{0} |
| saveLine | حفظ البند | Save this line | שמירת השורה כפריט |
| saveItemTitle | حفظ كبند | Save as item | שמירה כפריט |
| nameIn | الاسم ({0}) | Name ({0}) | שם ({0}) |
| otherNames | أسماء بلغات أخرى | Names in other languages | שמות בשפות אחרות |
| sameName | يوجد بند بهذا الاسم بسعر {0}. | An item with this name exists at {0}. | קיים פריט בשם הזה במחיר {0}. |
| updatePrice | تحديث سعره | Update its price | עדכון המחיר |
| saveAsNew | حفظ كبند جديد | Save as new | שמירה כפריט חדש |
| savedToast | حُفظ في البنود | Saved to items | נשמר בפריטים |
| newItem | بند جديد | New item | פריט חדש |
| editItem | تعديل البند | Edit item | עריכת פריט |
| active | فعّالة | Active | פעילים |
| archived | مؤرشفة | Archived | בארכיון |
| archive | أرشفة | Archive | העברה לארכיון |
| restore | استعادة | Restore | שחזור |
| archivedToast | أُرشف {0} | {0} archived | {0} הועבר לארכיון |
| noItems | لا بنود محفوظة بعد | No saved items yet | עדיין אין פריטים שמורים |
| usedN | استُعمل {0} مرة | Used {0} times | שימוש {0} פעמים |
| priceList | قائمة الأسعار | Price list | מחירון |
| saveForNext | حفظ للمرة القادمة؟ | Save for next time? | לשמור לפעם הבאה? |
| suggested | كتبته {0} مرات | You wrote it {0} times | כתבת את זה {0} פעמים |
| kSvc | خدمة | Service | שירות |
| kGoods | بضاعة | Goods | טובין |
| vatStd | ضريبة 18% | VAT 18% | מע״מ 18% |
| vatZero | نسبة صفر | Zero rate | מע״מ אפס |
| vatExempt | معفى | Exempt | פטור |
| u_unit | وحدة | unit | יחידה |
| u_hour | ساعة | hour | שעה |
| u_month | شهر | month | חודש |
| u_pack | رزمة | pack | חבילה |

### Order number (MUT-2056)

| key | ar | en | he |
|---|---|---|---|
| orderNo | رقم طلبية الزبون | Customer’s order no. | מס׳ ההזמנה של הלקוח |
| orderPrint | رقم الطلبية | Order no. | מס׳ הזמנה |
| fromLastDoc | من آخر مستند لهذا الزبون | From this customer’s last document | מהמסמך האחרון של הלקוח |

### Repeat (MUT-2008)

| key | ar | en | he |
|---|---|---|---|
| repeat | تكرار | Repeat | חזרה |
| noRepeat | بلا تكرار | Doesn’t repeat | לא חוזר |
| every | كل | Every | כל |
| months1 | شهر | month | חודש |
| months2 | شهرين | 2 months | חודשיים |
| months3 | 3 أشهر | 3 months | 3 חודשים |
| months12 | سنة | year | שנה |
| onDay | في يوم | On day | ביום |
| firstOn | أول مرة | First | פעם ראשונה |
| ends | ينتهي | Ends | מסתיים |
| never | أبدًا | Never | אף פעם |
| afterN | بعد {0} مرات | After {0} times | אחרי {0} פעמים |
| onDate | في تاريخ | On a date | בתאריך |
| saveRepeat | حفظ التكرار | Save repeat | שמירת החזרה |
| repeatsEvery | يتكرر كل {0} · التالي {1} | Repeats every {0} · next {1} | חוזר כל {0} · הבא {1} |
| paused | متوقّف مؤقتًا | Paused | מושהה |
| pause | إيقاف مؤقت | Pause | השהיה |
| resume | استئناف | Resume | חידוש |
| skipNext | تخطي القادم | Skip next | דילוג על הבא |
| skip | تخطي | Skip | דילוג |
| endRepeat | إنهاء التكرار | End repeat | סיום החזרה |
| endAsk | إنهاء التكرار؟ {0} في للإصدار تبقى. | End this repeat? {0} waiting in To issue stay. | לסיים את החזרה? {0} שממתינים בלהפקה נשארים. |
| skippedToast | تُخطّي {0} | {0} skipped | {0} דולג |
| late | متأخر | Late | באיחור |
| toIssueEmpty | لا شيء للإصدار | Nothing to issue | אין מה להפיק |
| repeating | متكررة | Repeating | חוזרים |
| newRepeat | تكرار جديد | New repeat | חזרה חדשה |
| pushDue | مستند للإصدار اليوم · مطعم زيتونة | 1 document to issue today · مطعم زيتونة | מסמך להפקה היום · مطعم زيتونة |
| pushDueN | {0} مستندات للإصدار · مطعم زيتونة | {0} documents to issue · مطعم زيتونة | {0} מסמכים להפקה · مطعم زيتونة |
| offerRepeat | إصداره لمطعم زيتونة كل شهر؟ | Issue this to مطعم زيتونة every month? | להפיק את זה ל-مطعم زيتونة כל חודש? |
| offerRepeatBtn | كل شهر في يوم 1 | Every month on the 1st | כל חודש ב-1 |
| issuedToast | صدرت فاتورة ضريبية {0} | Tax invoice {0} issued | חשבונית מס {0} הופקה |

---

## 9. Final design after Basel's pick (2026-12-18)

Pages: `final-w1-get-paid.html` (https://claude.ai/artifact/ERjA4nwgXmjbVk2iWeMtus) and `final-w2-issue.html` (https://claude.ai/artifact/XuGjRuKpvpz6MHxMgRw4Sx). Both tested in jsdom: every part × ar/en/he × Normal/Empty/Error/Offline × light/dark, about 3,900 clicks, no script error, no blank frame, no `undefined`/`NaN`. Each page opens with a "Final design" card listing how the pick fits, what changed and the apple-design findings.

### W1 Get paid
- **Remind = C + A, B behind a switch.** Home shows a weekly "Late to pay" card (names, days late, last-reminded mark, no amounts) from the first open each Sunday, with "Remind them one by one" (the queue sheet) and ✕ "Hide until next week" (Undo in the toast). Nothing else on Home changes. To collect keeps A's Remind on each late row; a "Documents · By customer" switch groups the list by customer (B's view), remembered per person. The customer page shows To collect per currency with Remind and **past reminders, collapsed** (MUT-2212 answer). One drawer (portal) / one sheet (phone) serves every entry point; no history inside it.
- **Quote accept = A** (no separate pick given) **+ "Mark as accepted"** in the owner's quote panel, recorded as the owner (MUT-2010 answer). Server: `POST accept` gains an owner path (`acceptedByUserId`, `acceptedName` = the owner's display name, `source: OWNER`).
- **Bounced cheque = A** (no separate pick). No C "Cleared?" prompt.
- New state rows: Home weekly card (shown; hidden this week; nothing late → no card); To collect grouped view; customer page reminders (collapsed, open, none).
- Server fact for the card: the client decides the week (profile time zone, week starts Sunday) and stores `remindCardHiddenUntil` per user and profile (a user preference, no new table).

### W2 Issue faster
- **Issuing = A + C.** A's combobox line picker, "Add to price list" under a typed line, order no. add-row, Repeat row. C: "From your documents" lines (typed 3+ times) under the price list in the picker; the order no. fills itself with the `info` icon when this customer's last document had one; after Issue, one sheet with "Save for next time?" (typed lines, ticked) and, when the document looks like last month's, "Issue this every month?". With nothing to offer, the quiet toast.
- **Saved items = B + C.** The object is called **Price list** (قائمة الأسعار · מחירון) everywhere, picker group included; it has its own page under Income (portal and phone), also linked from Invoicing settings. Table: name, unit, VAT, uses, price; Active / Archived; New item drawer. C's suggestions sit on top, each with Save. The glossary row changes from "Saved item" to "Price list / item in the price list" (MUT-2226).
- **Recurrence = A + C.** A's Repeat row and "Repeat…" on the issued document, occurrences in To issue; C's "Issue this to … every month?" offer on the document and in the after-issue sheet. Not now never asks again for that customer and line set. No "Repeating" section (B).

### Copy changes (arabic-copy-pass run 2026-12-18, checker 8/8 clean, second-model pass not run)
| key | ar | en | he |
|---|---|---|---|
| hideWeek | إخفاء حتى الأسبوع القادم | Hide until next week | הסתרה עד השבוע הבא |
| hiddenToast | أُخفيت حتى الأسبوع القادم | Hidden until next week | הוסתר עד השבוע הבא |
| markAccepted | تسجيل القبول | Mark as accepted | סימון כמאושרת |
| saveLine | أضِف إلى قائمة الأسعار | Add to price list | הוספה למחירון |
| savedToast | أُضيف إلى قائمة الأسعار | Added to price list | נוסף למחירון |
All Arabic stays draft until Basel or a native reviewer approves (MUT-2226).
