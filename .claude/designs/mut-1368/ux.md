# MUT-1368 UX: one account for the accountant's office

epic-ops ux-architect, 2026-12-11. Design ticket MUT-1428. Inputs: `shape.md`, `research.md`, `../unify-business-firm.md` Part II (§11–§22; B1–B12 are final and not reopened here), memory rules, `DESIGN.md`, the current desk (`src/hosted/pages/client-books/`), the shell (`src/hosted/shell/`), `src/hosted/i18n/{ar,en,he}.json`, MColors.
Wireframes: `wireframes.html` (three alternatives, portal + phone at 375, ar/en, light/dark, clickable, states reachable). **Basel picked A, with B's next-client arrows (2026-12-11).** That also keeps the desk name «دفاتر العملاء» (D1), and the brief takes D6 and D8 (§16.4, §17.2). §11 describes the refined A, §12 the apple-design pass, §13 what changed since he saw it. B and C stay in the page for reference.

---

## 1. Information architecture

### 1.1 Objects and their names

Names reuse what already ships where a key exists (marked *existing*). Arabic uses common words only; "plan" stays «برنامج».

| Object | Arabic | English | Hebrew | Note |
|---|---|---|---|---|
| The desk | دفاتر العملاء *(existing `clientBooks.title`)* | Client books | כרטסות לקוחות *(existing)* | The brief said «دفاتر الزبائن»; the shipped string is «دفاتر العملاء». Keep it (D1). |
| A client of the office | العميل *(existing `desk.cols.client`)* | Client | לקוח *(existing)* | |
| A client's book (working in it) | دفتر ‹العميل› | ‹Client› · client book | כרטסת ‹לקוח› | Band label, §2.2 |
| A profile's customers (who owe that profile) | الزبائن *(existing `destinations.customers`)* | Customers | לקוחות *(existing)* | Inside a client book this is the client's customers |
| The office | المكتب / ‹office name› | Office | המשרד | A Business profile in the chip, nothing new in the name |
| The office's customer linked to a client | الزبون في دفاتر المكتب | Customer in office books | כרטיס בספרי המשרד | Hebrew avoids a second לקוח (D2) |
| Fees (the billing entry) | الأتعاب | Fees | שכר טרחה | The entry is named for the money, not the people (D2) |
| Fee cadence | شهرياً · كل شهرين · سنوياً · بلا | Monthly · Every 2 months · Yearly · None | חודשי · דו-חודשי · שנתי · ללא | |
| One-off charge | خدمة لمرة واحدة | One-off service | שירות חד-פעמי | |
| Next billing | الموعد القادم | Next | החיוב הבא | |
| Owed to the office | مستحق للمكتب | Owed to the office | חוב למשרד | Per row, never summed (§4) |
| Account manager | المسؤول | Manager | אחראי | |
| "My clients" filter | عملائي | My clients | הלקוחות שלי | |
| Team | الفريق | Team | צוות | Office profile settings section |
| Partner / staff | شريك / موظف | Partner / Staff | שותף / עובד | Not «محاسب» for staff: in an accounting office everyone is one (D9) |
| Writing switch (client side) | يضيف ويعدّل | Can add and edit | יכול להוסיף ולערוך | |
| Client type (ADR-474 `BusinessType`) | شركة · مشتغل مرخّص · مشتغل معفى · شراكة · جمعية *(existing `taxIdentity.types.*`)* | Company · Licensed dealer · Exempt dealer · Partnership · Nonprofit | חברה · עוסק מורשה · עוסק פטור · שותפות · עמותה *(existing)* | Desk split and filter, a Type column |
| Office invitation | دعوة العملاء · بريد المكتب · رابط الدعوة | Client invitations · Office email · Invite link | הזמנות לקוחות · אימייל המשרד · קישור הזמנה | Belongs to the office profile, never a person |
| Writer mark | أضافها ‹المكتب› / عدّلها ‹المكتب› | Added by ‹office› / Edited by ‹office› | נוסף ע"י ‹משרד› / נערך ע"י ‹משרד› | Pattern of existing `employees.by` |

### 1.2 Where things live (ADR-472, B3; final)

```
Portal
 ├─ Corner "Client books"  ──► /client-books   (desk; the accountant lands here after sign-in)
 │     ├─ Clients (table)  ──► /client-books/$profileId  (working in a client's book, acting-for band)
 │     ├─ Fees             ──► /client-books?tab=fees    (A, C)  |  /client-books/fees (B)
 │     └─ Team ›           ──► /p/$office/profiles/$office/team  (shortcut to the office's settings)
 ├─ Profile chip ● ‹office› ──► the office's own books (Home · Income · Expenses · Customers)
 │     └─ «إعدادات ‹office›» › Team section (members, roles, move clients)
 └─ You island: the person only (unchanged)

Phone
 ├─ ✦ More › Client books ──► desk list ──► client book (band) ──► Record expense (sheet)
 ├─ Bottom-bar chip ● ‹office› ──► office books like any business
 └─ Fees and Team: web only for now (Basel 2026-12-11)
Client owner (both surfaces): rows carry the office mark; chip › settings › Sharing › office row › "Can add and edit"
```

### 1.3 Entry points

- Sign-in as a person with an office → lands on Client books (§19). The hundredth time starts there.
- An alert for a client (reply, VAT period, receipt by email) → its manager; tapping it opens that client's book at the item.
- A client's receipts arrive on WhatsApp → the clerk opens the client from the desk search (number, name, ID, phone: the existing search) and records from the receipt.
- The office customer page → "Client book ›" opens the book (both-ways link, §17.2).
- Fees → a row → the fee drawer → "Open in office books ›".

---

## 2. Journeys

### 2.1 Partner (سامي، owner of the office)
- **First time.** Approved as accountant; at set-up names the office «مكتب حداد وخوري» (Q4: the office profile is created from that name). Lands on an empty desk: one action, Add client, and the existing line «أو اطلب من العميل المشاركة». Opens the Team shortcut, invites Rana as partner and three staff. When a client accepts, the client row appears with its office customer already linked (§17.1), so Fees shows the client with "—" for the fee.
- **Hundredth time.** Opens the laptop at 08:30: the desk, all clients, chips only where something is wrong (VAT late, receipts to record, a reply). Sorts out a reply, then on the 1st of the month opens Fees: rows show next billing and only the late fees in rose. Reassigns Lina's clients to Iyad for her holiday from Team › Move clients.

### 2.2 Data-entry clerk (لينا، staff)
- **First time.** Accepts the invite, signs in, lands on the desk showing only her clients (her manager rows). No Fees tab and no Team link (staff).
- **Hundredth time.** WhatsApp has receipts from مطعم الزيتونة. Desk → search «زيتونة» → book (dark band: «دفتر مطعم الزيتونة 1001») → Record expense → receipt read → Save → the row flashes with the office mark. Back to the desk (A) or the next client in the list (B). On the phone at a client's shop: More › Client books › client › Record expense from the camera.

### 2.3 Client owner (owner of مطعم الزيتونة)
- **First time with writing on.** One notice (Q1, recommended: existing grants turn writing on). Rows the office wrote carry the office mark; tap shows «أضافها مكتب حداد وخوري · 9 كانون الأول 14:32». Sharing shows the office with «يضيف ويعدّل» on.
- **Hundredth time.** Nothing to do; the mark is quiet. If they want the office to stop writing, one switch in Sharing; the office keeps reading.

---

## 3. Flows (happy path, then edges)

### F1 Desk → client book → record expense → back (portal, all alternatives)
1. Desk (A, C: Clients tab; B: list pane). Row: number, name, one chip only when something is wrong, manager.
2. Click row → book. A/C: the floating chrome is replaced by the acting-for band (inverted ink, like the chip's lit state): Back «‹ دفاتر العملاء», the client's logo slot, «دفتر ‹client›», number, ▾ switcher (clients + «‹office› · المكتب»), Manager ▾ (owners), the client's pill (Home · Income · Expenses · Customers). B: the same band sits on top of the book pane, with ‹ › to the previous/next client instead of Back.
3. Expenses, current month → Record expense → drawer: receipt beside the fields (prefilled from the read), amount, date, vendor, category → Save.
4. Drawer closes; the new row flashes (existing `row-flash`), carrying the office mark. No toast (DESIGN.md: the row on screen is the confirmation).
5. Back → desk, the client's row flashes so the eye lands where it left.
- **Amend:** click any row → the same drawer in edit with Delete on the footer's start (DESIGN.md). Saving an owner-made row turns its mark into "Edited by ‹office›".
- **Not in a client book:** no issue-document action, no Sharing, no profile settings, no members (§16.3). These simply aren't rendered; nothing says why.
- **Edges:**
  - *Empty desk:* «لا عملاء بعد» + Add client + «أو اطلب من العميل المشاركة» (existing strings) + `[D? still: empty desk]`.
  - *Save error:* drawer stays open, error banner at the top of the drawer body (DESIGN.md banner slot), fields kept.
  - *Offline (phone):* Save still works; the row appears with a `[D? icon: waiting to send]` mark until it is sent (status only when wrong). The phone already queues? If not, the sheet keeps the draft and Save is disabled with the «بلا اتصال» chip; builder to confirm which (§9 Q-B).
  - *No permission:* staff opening a client they don't manage (URL, alert from before a reassign) → the same "Not found" as a profile never theirs (§15.3) with one button back to the desk. Nothing reveals the client exists.
  - *Closed month:* the month header shows «مقفل»; Record expense becomes «إعادة فتح كانون الأول» (decision #8 2026-12-10: the office may reopen); row drawers open read-only.
  - *Client turned writing off:* band shows «للقراءة فقط» chip (tooltip: «أوقف صاحب العمل الإضافة والتعديل»); Record expense is gone; drawers read-only; desk row shows the same chip.
  - *Lapsed client (LOCKED/READ_ONLY plan):* same as writing off, tooltip «انتهى اشتراك ‹client›» (ADR-181 door). The office can tell the client; MTB3A doesn't explain plans to the office.
  - *Grant ended:* existing «لم يعد مُشاركاً» page and row (unchanged).
  - *Second device / two staff on one row:* last save wins with the existing conflict handling; the mark shows the office, never the staff member (B12).

### F2 Phone essentials (More › Client books)
More sheet (Reports, Client books) → desk list (All / My clients for owners; staff see theirs) → client book: dark band with ‹, the client's name, number, read-only chip when it applies → Expenses of the month → pinned «تسجيل مصروف» → sheet with the receipt photo slot `[D? still: receipt photo from camera]`, amount, vendor, date, Save → row flashes with the office mark. Closed month: the pinned action is «إعادة فتح ‹month›». Error: banner just above Save (phone rule, DESIGN.md). B adds ‹ › in the band; C opens on «للإنجاز».

### F3 Fees: link customer → set fee (portal)
1. Desk → Fees tab (A, C) or Fees corner (B).
2. Table: No. · Client · Customer in office books · Fee (amount · cadence) · Next · Owed to the office. No totals strip. «غير مربوط» in rose is the only link status shown (problem state).
3. Row → fee drawer:
   - **Customer in office books** (first section, top priority B10): linked customer + Change + Unlink + "Open in office books ›"; when not linked, a Link button → search the office's customers (exact-name and tax-ID matches first) or «زبون جديد: ‹client›».
   - **Fee:** cadence segmented control (Monthly · Every 2 months · Yearly · None); when not None: amount, starts (month), billing day.
   - **One-off service:** description + amount + Add (posts once).
4. Save → row flashes; Next updates.
- **Edges:** unlinking never deletes the customer; a fee with no link can't be saved (Save says Link first by staying disabled with the link section in rose); a lapsed client keeps its fee (the office still bills it); a VAT treatment field follows the office profile's default and only shows when the office is VAT-registered (builder: reuse the income drawer's VAT control); error banner at top of drawer.
- **C only:** Fees is a period run: period picker (كانون الثاني 2027) + «سجّل كمستحق (n)» → rows turn «سُجّل». This replaces automatic posting on the billing day (§17.5) with a manual step; see costs.

### F4 Team → set manager / invite / move clients (portal)
- **Set manager (one client):** desk Manager ▾ cell (A, C) or Manager ▾ in the band (all) → drawer listing office members with role and client count, plus «بلا مسؤول».
- **Bulk:** tick rows (owners only) → dark bar «‹n› محدد · تعيين المسؤول» → same drawer. Team › «نقل العملاء» moves all of one member's clients at once (the holiday / leaver case). B has no row ticks; Move clients covers bulk there.
- **Invite:** Team › Staff › Invite → drawer: email, role (Partner / Staff), «كل العملاء» switch (decided, Basel 2026-12-11; also a switch per staff row in Team). Limit reached: Invite stays, the drawer shows «وصلت إلى الحد: 5» (data line) and the plan's upgrade path is the existing plan-limit 409 flow.
- **Remove:** in-place confirm in the row: «إزالة لينا؟ 5 عملاء بلا مسؤول.» (consequence with a number, DESIGN.md).
- Partners count «2 من 3», staff «3 من 5» are data lines (allowed).

### F5 Office books (tertiary)
Chip ● ‹office› → the office's own Home, Income, Expenses, Customers. Income › Owed shows fee rows «أتعاب كانون الأول · مطعم الزيتونة». The office customer page has "Client book ›". Nothing new to learn.

### F6 Client owner
- Expenses (portal table / phone list): office-written rows carry `[D? icon: office wrote]`; the text «أضافها ‹office›» is the icon's tooltip / long-press and accessible label (MUT-1142 rule). The row's drawer/detail shows «أضافها مكتب حداد وخوري · 9 كانون الأول 14:32» (24-hour, Levantine month).
- Sharing: Accountants › office row › «يضيف ويعدّل» switch. Off → instant, undo by switching back; no confirm dialog (reversible, Apple Agency). The office keeps reading.

---

## 4. State inventory

| Screen | States |
|---|---|
| Desk (clients) | loading (skeleton rows, existing) · empty · normal · filtered "My clients" · search no match (existing `clientBooks.searchEmpty`) · staff (own clients, no ticks/Fees/Team) · rows selected (bulk bar) · row chips: VAT due / late, receipts to record, new reply, read-only (writing off / plan ended), fees late (owners) · grant ended row (existing) · load error (existing page banner) |
| Client book | normal (can write) · read-only: writing off · read-only: plan ended · closed month · empty month («لا شيء في هذه الفترة.», existing) · switcher open · not found (no permission / never theirs) · grant ended (existing page) |
| Expense drawer | record (prefilled from receipt) · reading receipt (existing) · edit · read-only (closed / writing off / lapsed) · saving (busy primary) · error banner |
| Fees table | normal · not linked row · no fee row («—») · fees late row · empty (no clients) · C: period run before / after posting |
| Fee drawer | linked · not linked · picking customer · cadence None (fields hidden) · one-off added · saving · error |
| Team section | normal · invite pending row («مدعوّ · تنتهي ‹date›», existing) · at limit · remove confirm · move clients drawer · staff viewer (no section: owners only) |
| Phone desk / book / record | as portal, plus offline (waiting-to-send mark) and the error banner above Save |
| Client owner rows | own row (no mark) · added by office · edited by office |
| Client owner Sharing | writing on · writing off · pending invite / ended (existing chips) |

No screen in any alternative carries a money total: the desk shows chips only, Fees shows per-row amounts, office Home is unchanged (no totals on home).

---

## 5. Copy deck (minimal; drafts until the Arabic pass)

| Key (proposed) | ar | en | he |
|---|---|---|---|
| desk.tabs.clients | العملاء | Clients | לקוחות |
| desk.tabs.fees | الأتعاب | Fees | שכר טרחה |
| desk.tabs.todo (C) | للإنجاز | To do | לביצוע |
| desk.team | الفريق | Team | צוות |
| desk.filters.mine | عملائي | My clients | הלקוחות שלי |
| desk.cols.manager | المسؤول | Manager | אחראי |
| desk.noManager | بلا مسؤول | No manager | ללא אחראי |
| desk.selected | {n} محدد | {n} selected | {n} נבחרו |
| desk.setManager | تعيين المسؤول | Set manager | הגדרת אחראי |
| desk.pill.toRecord | {n} إيصالات | {n} receipts | {n} קבלות |
| desk.pill.reply | ردّ جديد | New reply | תגובה חדשה |
| desk.pill.feesLate | أتعاب متأخرة | Fees late | שכר טרחה באיחור |
| clientBooks.band | دفتر {client} | {client} · client book | כרטסת {client} |
| clientBooks.back | دفاتر العملاء *(existing)* | Client books | כרטסות לקוחות |
| clientBooks.readOnly.chip | للقراءة فقط | Read-only | לקריאה בלבד |
| clientBooks.readOnly.off | أوقف صاحب العمل الإضافة والتعديل | The owner turned off adding and editing | הבעלים כיבה הוספה ועריכה |
| clientBooks.readOnly.plan | انتهى اشتراك {client} | {client}'s plan ended | המנוי של {client} הסתיים |
| clientBooks.switchOffice | {office} · المكتب | {office} · office | {office} · המשרד |
| writer.added | أضافها {office} | Added by {office} | נוסף ע"י {office} |
| writer.edited | عدّلها {office} | Edited by {office} | נערך ע"י {office} |
| writer.addedOn | أضافها {office} · {date} {time} | Added by {office} · {date} {time} | נוסף ע"י {office} · {date} {time} |
| close.reopenMonth | إعادة فتح {month} *(existing)* | Reopen {month} | פתיחה מחדש של {month} |
| fees.cols.inOffice | في دفاتر المكتب | In office books | בספרי המשרד |
| fees.cols.fee | الأتعاب | Fee | שכר טרחה |
| fees.cols.next | الموعد القادم | Next | החיוב הבא |
| fees.cols.owed | مستحق للمكتب | Owed to the office | חוב למשרד |
| fees.notLinked | غير مربوط | Not linked | לא מקושר |
| fees.drawer.title | أتعاب {client} | Fees · {client} | שכר טרחה · {client} |
| fees.link.heading | الزبون في دفاتر المكتب | Customer in office books | כרטיס בספרי המשרד |
| fees.link.link / change / unlink | ربط / تغيير / فكّ الربط | Link / Change / Unlink | קישור / החלפה / ביטול הקישור |
| fees.link.new | زبون جديد: {client} | New customer: {client} | כרטיס חדש: {client} |
| fees.link.open | فتح في دفاتر المكتب | Open in office books | פתיחה בספרי המשרד |
| fees.cadence.* | شهرياً / كل شهرين / سنوياً / بلا | Monthly / Every 2 months / Yearly / None | חודשי / דו-חודשי / שנתי / ללא |
| fees.starts / billingDay | يبدأ من / يوم الفوترة | Starts / Billing day | החל מ- / יום החיוב |
| fees.oneOff | خدمة لمرة واحدة | One-off service | שירות חד-פעמי |
| fees.oneOff.descr / add | الوصف / إضافة | Description / Add | תיאור / הוספה |
| fees.rowLabel (office Owed) | أتعاب {month} · {client} | {month} fee · {client} | שכר טרחה {month} · {client} |
| fees.run (C) | سجّل كمستحق ({n}) | Record as owed ({n}) | רישום כחוב ({n}) |
| fees.posted (C) | سُجّل | Recorded | נרשם |
| team.partners / staff | الشركاء / الموظفون | Partners / Staff | שותפים / עובדים |
| team.count | {a} من {b} | {a} of {b} | {a} מתוך {b} |
| team.role.partner / staff | شريك / موظف | Partner / Staff | שותף / עובד |
| team.allClients | كل العملاء | All clients | כל הלקוחות |
| team.clientsCount | {n} عملاء | {n} clients | {n} לקוחות |
| team.move / to | نقل العملاء / إلى | Move clients / To | העברת לקוחות / אל |
| team.removeAsk | إزالة {name}؟ {n} عملاء بلا مسؤول. | Remove {name}? {n} clients will have no manager. | להסיר את {name}? ל-{n} לקוחות לא יהיה אחראי. |
| team.limit | وصلت إلى الحد: {n} | Limit reached: {n} | הגעת למגבלה: {n} |
| sharing.canWrite | يضيف ويعدّل | Can add and edit | יכול להוסיף ולערוך |
| errors.save | تعذّر الحفظ. تحقّق من الاتصال وحاول مجدداً. | Couldn't save. Check your connection and try again. | לא ניתן לשמור. בדקו את החיבור ונסו שוב. |
| common.offline | بلا اتصال | Offline | אין חיבור |
| desk.cols.type | النوع | Type | סוג |
| taxIdentity.types.* *(existing)* | شركة / مشتغل مرخّص / مشتغل معفى / شراكة / جمعية | Company / Licensed dealer / Exempt dealer / Partnership / Nonprofit | חברה / עוסק מורשה / עוסק פטור / שותפות / עמותה |
| team.invites / officeEmail / inviteLink / copy | دعوة العملاء / بريد المكتب / رابط الدعوة / نسخ | Client invitations / Office email / Invite link / Copy | הזמנות לקוחות / אימייל המשרד / קישור הזמנה / העתקה |
| sharing.inviteAccountant / officeEmailOrLink | دعوة محاسب / بريد المكتب أو رابط دعوته | Invite an accountant / Office's email or invite link | הזמנת רואה חשבון / האימייל או קישור ההזמנה של המשרד |
| common.notFound | هذه الصفحة غير موجودة | Not found | הדף לא נמצא |
| clientBooks.prev / next | العميل السابق: {client} / العميل التالي: {client} | Previous client: {client} / Next client: {client} | הלקוח הקודם: {client} / הלקוח הבא: {client} |
| clientBooks.position | {a} من {b} | {a} of {b} | {a} מתוך {b} |

Arabic plurals ({n} إيصالات / عملاء) go through the existing plural helper (`tp`), as `desk.overdueBills` does. Every Arabic string above goes through `arabic-copy-pass` before a builder uses it; English through `/slopmonster`.

---

## 6. Decisions (principle + research)

| # | Decision | Principle | Research / precedent |
|---|---|---|---|
| D1 | Keep «دفاتر العملاء» (shipped) for the desk and «العميل» for the office's clients; customers stay «الزبائن». | 7 Arabic first, 8 says only what's needed (one name per object); Familiarity | Shipped strings; research §3 "keep the two apart" |
| D2 | Name the billing entry by the money: «الأتعاب» / Fees / שכר טרחה. The office customer reads "Customer in office books" (Hebrew «כרטיס בספרי המשרד», no second לקוח). | 8, Apple "direct, specific labels" | Research §3: שכר טרחה is the trade word; the clients-vs-customers risk |
| D3 | The acting-for marker is a full-width band in inverted ink (`--text` on `--bg`), the chip's own lit treatment, replacing the floating chrome; Back on its start. Not butter (attention), not lavender (Personal on phone), not peach (Malafat). | Apple wayfinding (where am I, how do I get out); one colour one meaning (DESIGN.md) | QBOA switcher + "Back to practice", adding the persistent bar it lacks (research steal 1) |
| D4 | The band's name is a switcher (clients + the office); Manager ▾ sits in the band for owners. | 3 fewest decisions; Agency | QBOA company dropdown |
| D5 | Inside a client book, actions the office may not take are absent, not disabled with an explanation. | 8 no explainer hints; Simplicity | QBOA: admin stays with the owner (steal 3) |
| D6 | Desk rows: one chip only when something is wrong; no status column; fees appear on the desk only as «أتعاب متأخرة». Amounts owed to the office stay on Fees (amends §17.2, which put the figure on the desk row). | 5 calm; status-only-when-wrong; no totals on home | SUMIT keeps fee state on the client card, not the work list |
| D7 | Record from a receipt reuses the expense drawer with the receipt beside the fields; the row flash is the confirmation. | 1 starts where they are (WhatsApp receipt), 5 quiet success | DESIGN.md row-flash + SavedNotice |
| D8 | The writer mark is an icon with tooltip/long-press; the text lives in the drawer/detail. | Memory MUT-1142 (source notes behind an icon); 5 calm | FreshBooks' gap: no "entered by accountant" (research steal 4) |
| D9 | Office roles read Partner / Staff (شريك / موظف), not the existing «محاسب» for BOOKKEEPER. | 8 labels people use | Pilot office: partners, auditor, data entry, admin |
| D10 | The link to the office customer is the first section of the fee drawer and the only rose state in the Fees table; it is made automatically and editable. | 2 nothing to set up; Agency | No researched app links them (research §1, open ground); Karbon/Xero sync contacts |
| D11 | Cadence is a 4-way segmented control including "Every 2 months"; one-off services sit in the same drawer. | 3 fewest decisions | Karbon lacks bi-monthly; Israeli VAT is bi-monthly (research steal 6) |
| D12 | Team stays the office profile's settings section with a "Team ›" shortcut from the desk; bulk reassign = row ticks + "Move clients" per member. | Familiarity (one place per profile, ADR-472) | §18 |
| D13 | Turning writing off is one switch with no confirm; turning it on again is the undo. | 2 Agency + forgiveness | Green Invoice permission toggles |
| D14 | Phone shows only the essentials (desk, book, record, marker, client "Added by"); Fees and Team stay web. | Flexibility (desktop = deep work) | Basel 2026-12-11 |

---

## 7. The three alternatives

| | A · Desk is home, framed book | B · Split view | C · Work queue first, billing run |
|---|---|---|---|
| Thesis | Home is the client table; opening a client covers the top with a dark band naming them, with Back; Fees is the desk's second tab. | List stays beside the open book; one click switches client; Fees and Team are corners above the list. | Home is what waits across all clients; the list is a second tab; fees are recorded as a monthly run. |
| Best at | Never doubting whose book is open; least new to learn; fits ADR-472. | A clerk keying ten clients in a row. | The first week of the month, hundredth time. |
| Costs | Hopping between two clients goes through the list or the switcher. | Narrower book; weaker acting-for frame; phone falls back to A's list → book anyway. | New pattern; needs a "what waits" taxonomy (risk: invented workflow states, MUT-1400 memory); the run replaces automatic posting on the billing day (§17.5). |
| Learns from | QuickBooks Online Accountant | Xero HQ, Mail split view | Karbon work items, SUMIT collections, payroll runs |
| Phone | More › desk › book (band, Back) › record | same, with ‹ › next client in the band | opens on «للإنجاز», then book › record |

**Recommendation: A**, taking two things from the others: B's ‹ › next-client arrows in the band (for the clerk) and C's "To do" only as the existing desk chips (no new queue). A is the only one where the acting-for frame is unmistakable on both surfaces, it adds no new navigation pattern, and Fees stays a separate entry without a second home.

---

## 8. Placeholders for the moments-designer (after Basel's pick)

`[D? icon: client books]` (corner, More row) · `[D? icon: office wrote]` (the writer mark; new icon, not in the set today) · `[D? icon: waiting to send]` (phone offline row) · `[D? icon: receipt attached]` (exists in the set? check `assets/icons/source/`) · `[D? icon: customer]` · `[D? icon: fees]`, `[D? icon: team]` (B's corners only) · `[D? logo: client profile]` (band; `ProfileLogo` exists) · `[D? still: empty desk]` · `[D? still: not found]` · `[D? still: receipt photo from camera]`. Motion candidates: the band arriving from the row (spatial consistency: the book opens from the row and Back returns to it), the row flash after save.

---

## 9. Open points for the planner

- **Q-A (copy):** brief asked for «دفاتر الزبائن»; the shipped key says «دفاتر العملاء». This UX keeps «العملاء» (D1). Confirm with Basel if he meant to rename.
- **Q-B (phone offline):** does the Flutter expense sheet already queue offline saves? If yes, the waiting-to-send mark; if no, keep the draft and disable Save with «بلا اتصال».
- **§17.2 amended by D6:** owed-to-the-office figure moves from the desk row to Fees; desk shows only «أتعاب متأخرة».
- **Q3 (auditor "All clients")** decided: a switch per staff member (invite drawer and Team rows).
- **Fee without a link:** blocked in the drawer (link first). Alternative: allow and post to an auto-created customer. Recommend blocked, since the link is made automatically in nearly every case.

## 10. QA scenario mapping (§22)

Scenario 4 (record for a client) = F1 + F2 + F6; 5 (write limits) = F1 edges; 6 (writing off) = F6 + F1 edge; 7 (link and bill) = F3; 8 (office books) = F5; 2 (manager per client) = F4 + F1 no-permission edge.

---

## 11. Refined A (after Basel's pick)

**Next-client arrows in the band** (portal and phone):
- **Order:** the desk's current list: the active filter (All / My clients; a staff member's own clients), search and sort, in the order the rows were on screen when the book was opened. Stepping never reaches a client the person can't open, so the no-permission edge can't happen through the arrows.
- **Ends:** stop at the ends, never wrap. The arrow at the end is disabled (35% opacity, not removed, so the band doesn't shift). Wrapping from the last client to the first is a silent jump with no spatial meaning, and a clerk going down the list needs to know when it is finished.
- **Position:** «4 من 12» / "4 of 12" between the arrows (data, allowed by the minimal-copy rule). It answers "where am I in the list" without the list.
- **Labels:** each arrow's accessible name and tooltip name the target («العميل التالي: صيدلية النور»), so hovering tells where it goes.
- **Keyboard:** Alt + the reading-direction arrow steps (in Arabic Alt+← is next). Only in a book with no drawer open.
- **What stepping keeps:** the section (Expenses) and the month; it closes the switcher, Manager drawer and any drawer. Back returns to the desk with the client you finished on flashed, not the one you started on.
- **Phone:** the same arrows and position sit at the band's end, Back at its start. No swipe between clients: a horizontal swipe from the edge is the system back gesture on iOS, and a swipe in the middle fights the list's own row swipes.

The A/B/C switcher stays; A is marked «اختيار باسل · 11 كانون الأول» and its tab carries ✓.

## 12. Apple-design pass on A

Each finding names its principle. **Applied** = changed in `wireframes.html`. **For the build** = goes into the build tickets. **For moments** = goes to the moments-designer.

| # | Finding | Principle | Action |
|---|---|---|---|
| AD1 | Chevrons were Latin-direction in Arabic: Back «‹ دفاتر العملاء» pointed into the page. In RTL, Back now points to the start (›) and forward links to the end (‹), across the band, the phone nav, Team › and Open in office books ›. | Familiarity; "RTL is designed, not mirrored" (ux-architect 7); Spatial consistency | Applied |
| AD2 | The arrows stop at the ends instead of wrapping. | Rubber-banding / soft boundaries (§9 of the skill): a boundary should be felt, not teleported through | Applied |
| AD3 | Position «4 من 12» in the band. | Wayfinding: where am I, what's there | Applied |
| AD4 | Arrow labels name the target client. | Accessibility; direct, specific labels | Applied |
| AD5 | Band controls were 40px tall; now 44px, with arrows 44×44. | Accessibility (44pt targets) | Applied |
| AD6 | Press feedback on pointer-down for rows, band buttons, phone rows (scale 0.97 in 100ms); none under reduced motion. | Response: feedback on press, not release; Reduced motion | Applied (wireframe), and the builder uses the existing `--m-press-scale`/`--m-dur-press` tokens |
| AD7 | Alt+arrow stepping on the desktop. | Flexibility: the desktop is for deep work with keyboard and pointer | Applied |
| AD8 | Stepping or Back must never lose a half-typed expense: arrows are covered by the drawer's scrim while a drawer is open, and the drawer should keep its draft if the person closes it by mistake (check what `ExpenseDrawer` does today). | Interruptibility; Agency + forgiveness | Applied (scrim) / for the build (draft) |
| AD9 | The book should open from its row and Back return to it (the band grows from the row; Back shrinks to it), and a step slides the book in from the side of the arrow pressed, critically damped spring (damping 1.0, response ~0.35), cross-fade under reduced motion. | Spatial consistency (enter and exit on the same path); Behaviour over animation (springs); Reduced motion | For moments: `[D? motion: book opens from row / steps from arrow side]` |
| AD10 | The band is opaque ink, while the rest of the chrome is glass. Keep it opaque: it is the heavier material that marks a different place (someone else's books), and the translucent chip would let the office's own context show through. | Materials & depth: heavier material separates structural regions | Kept, recorded |
| AD11 | The switcher popover (▾ on the name) should scale from its trigger, not from the page centre. | Spatial consistency (anchor to source) | For the build (`transform-origin` on the trigger) |
| AD12 | Save confirmation is the row flash only; the phone adds a light success haptic on the same frame as the flash, none on failure (the error banner speaks). | Multimodal feedback: causality, harmony, utility | For moments: `[D? haptic: expense saved]` |
| AD13 | A read-only client reached by the arrows loses the Record button, which moves the band's layout. Keep the toolbar's height fixed so stepping between writable and read-only clients doesn't jump. | Craft; Spatial consistency | For the build |
| AD14 | The theme toggle changes all colours at once. Ease dark↔light (no abrupt brightness jump). | Reduced motion and accessibility (§14) | For the build (follows the portal's existing theme change) |

## 13. Changes since Basel saw it

1. **A now has the ‹ › next-client arrows** in the band on the portal and the phone (he asked for this), between Back and the client's name, with «4 من 12». They follow the desk's current filter and order and stop at the ends (my call; he saw B's arrows, which wrapped).
2. **Chevrons point in the reading direction in Arabic.** Back reads «› دفاتر العملاء» in Arabic and «‹ Client books» in English; forward links (Team, Open in office books) the other way. In what he saw, every chevron pointed left.
3. **Band buttons are 44px**, the arrows are named for the client they go to, and Alt+arrow steps on the desktop.
4. **Press feedback** on rows and band buttons, off under reduced motion.
5. A's card is marked as his pick, and its cost line now says the list is out of sight while in a book, with the arrows as the way across. Nothing else in A changed: the desk table, Fees, Team, office books, client-owner screens and states are as he saw them.

### Corrections and answers from Basel, 2026-12-11 (after the pick)

6. **Access belongs to the office profile, by invitation** ("accountant is scoped to profile, not to user"). The client owner's Sharing lists the office by name and «+ دعوة محاسب» invites an office by its email or invite link; the pending row shows the office, never a person. The desk never says "shared with ‹person›". Team gains a «دعوة العملاء» section with the office's email and invite link; staff reach clients only through the office (members), with no per-person client invites. Brief §14.0 and ADR-512 d4 say the same.
7. **Clients split by business type** (ADR-474 `BusinessType`). The desk has a type segment beside All / My clients (All · Company · Licensed dealer · Exempt dealer · Partnership · Nonprofit, each with its count of the person's own clients) and a Type column; the phone list has the same segment as a scrolling row, and the type under each client's name. The ‹ › arrows and the «n من m» position follow the type filter too (Company: «1 من 2»). The seeded 12 clients span all five types (4 licensed dealers, 3 exempt dealers, 2 companies, 2 partnerships, 1 nonprofit; the nonprofit «جمعية الأمل الخيرية» replaces the yoga studio). Labels reuse the shipped `hosted.taxIdentity.types.*` keys: Arabic «مشتغل مرخّص» / «مشتغل معفى», not «عوسك مورشه» / «عوسك فطور» as the request spelled them; changing those is an app-wide copy change for the Arabic pass, not this epic.
8. **"All clients" is decided:** the pending tag is gone; Team shows a switch on each staff row (Iyad on by default), and the invite drawer has the same switch.
9. **Basel's six answers are final** and are written into shape.md (Decided), Part II (§13.5 creator's plan only, §14.2, §15.2, §16.1, §16.3, §17.5) and ADR-512. None of them changes a screen beyond item 8.

## 14. Hand-off to the moments-designer

- **State inventory:** §4, plus: the band's arrows have first / middle / last / single-client states (single client hides them); the desk's type segment has a type with no clients (table with headers and no rows); Team's all-clients switch on/off; the client owner's Sharing has an office invite pending.
- **Placeholders:** §8, plus `[D? icon: mail]` and `[D? icon: link]` (Team's office invitation rows), `[D? logo: office]` (the client owner's Sharing), plus `[D? motion: book opens from row / steps from arrow side]` (AD9) and `[D? haptic: expense saved]` (AD12).
- **Wireframe:** `wireframes.html`, alternative A (the other two stay for reference).
