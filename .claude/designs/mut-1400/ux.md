# MUT-1400 UX: clients and profiles, identified, numbered, searched and confirmed

ux-architect (epic-ops), 2026-12-08. Inputs: `research.md`, `shape.md`, the code on mac-main 8856184ee (desk `src/hosted/pages/client-books/`, `ProfileEditForm.tsx`, `InvoicingSteps.tsx`, `ClientBusinessDetails.tsx`, `IssuedDocuments.tsx`), the phone on `origin/mac-main` (`screens/client_books/` with `DeskLayout` phone / tablet / tabletWithInspector, `profile_create_screen.dart`, `customer/`). Wireframes: `wireframes.html` (A/B/C, ar/en/he, light/dark, Normal/Empty/Error/Offline). **Recommended: A.** Waiting for Basel's pick. The moments-designer runs after the pick.

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Lives in |
|---|---|---|---|---|
| Accountant's client (a profile that shares its books) | عميل | Client | לקוח | the desk (Client books) |
| Business's own customer | زبون (MUT-1433 owns the rename) | Customer | לקוח | a profile's Clients page |
| Client card (accountant's view of one client) | بطاقة العميل (no visible title; the name is the title) | Client card | כרטיס לקוח | desk: drawer / sheet / iPad inspector |
| Tax identity (a profile's) | تفاصيل المصلحة | Business details | פרטי העסק | profile chip › Business details |
| Business type | نوع المصلحة | Business type | סוג העסק | tax identity |
| Licensed / Exempt dealer / Company / Partnership / Nonprofit | مشتغل مرخّص / مشتغل معفى / شركة / شراكة / جمعية | Licensed dealer / Exempt dealer / Company / Partnership / Nonprofit | עוסק מורשה / עוסק פטור / חברה / שותפות / עמותה | |
| Income tax track | مسار ضريبة الدخل: عادي / صاحب مصلحة صغيرة | Income tax track: Regular / Small business | מסלול מס הכנסה: רגיל / בעל עסק זעיר | individuals only |
| Company number | رقم الشركة (ח.פ.) | Company number (ח.פ.) | ח.פ. | |
| ID number | رقم الهوية | ID number | מספר זהות (column: ת.ז.) | |
| Withholding file | ملف الخصومات | Withholding file | תיק ניכויים | |
| VAT file (only if different) | ملف ضريبة القيمة المضافة | VAT file | תיק מע״מ | progressive: "+ Different VAT file" |
| Client number (the accountant's) | رقم العميل | Client no. | מס׳ לקוח | card, desk column |
| Private notes | ملاحظاتك (🔒 لك وحدك) | Your notes (🔒 Only you) | ההערות שלך | card |
| Confirmation | مؤكَّد / للتأكيد / بلا نوع | Confirmed / To confirm / No type | מאושר / לאישור / ללא סוג | chip on desk + card |

Hebrew "Company" changes from the current תאגיד to חברה, because partnership and nonprofit are now their own types (all three are תאגידים). Flag to the planner's open question 2.

### Where it lives (Model 2, two handles)

- **Accountant** (the person, but the clients are the accountant's books): the desk `/client-books`. Search at the top, filter chips (All · To confirm · No type), a No. column, the card on `?card=<profileId>` (A). Numbering ranges are a You › Account setting ("Client numbers", one row per type with its start), not on the desk.
- **Owner**: the profile chip › **Business details** (belongs to the profile). Setup (`/setup`, New profile drawer, phone `profile_create_screen`) asks the business type once. Invoicing setup's Details step reads the same tax identity and stops asking dealer type (it shows it, with a link to Business details).
- **Owner's customer**: the customer page's **Details** card (name, ID or company number, email, phone, address); Send by email on the issued document page and in the customer's document list.

### Entry points

| Need appears | Entry |
|---|---|
| A call / letter with a number | desk search (portal: focused on arrival, `/` shortcut; phone: top of desk; iPad: top of table) |
| Composing a message to some clients | messages Who step: the same search, same matching |
| A client edited their business details | "To confirm" chip count on the desk (A/B), the queue (C); one push/email to the accountant per day max (calm), grouped |
| A new client accepted the invite | appears as To confirm (or No type) |
| Owner creates a business profile | setup question |
| Existing business profile without a type | one moment (A: Home card; B: profile sheet; C: Books check), then the Books check finding forever until answered |
| Accountant changed owner's details | one notification "Your accountant updated your business details" → Business details, changed fields marked with an icon (tooltip "Changed by Suha") |
| Document issued | the document page's Send by email (A/B), or the issue drawer's send switch (C) |

## 2. Journey

**Accountant, first week with MTB3A (40 clients invited).** Clients accept over days; each lands as To confirm with what they declared. Suha opens the desk between calls, taps To confirm · 12, opens each, fixes the type, accepts the proposed number, Confirm. Undo on the toast if she slips. The 9th client has no type: she sets it, the number is proposed then.
**Accountant, the hundredth time.** A client calls: "it's 515..." She types 515 on the desk, the row shows "Company number · 515…", opens the card, copies the withholding file into the Tax Authority form. On the phone between meetings: the same search, card as a sheet, tap the phone number to call.
**Owner, first time.** Creates "كراج الصفا", picks Business, answers one question (Licensed dealer) or Later. Later: a Books check finding stays. Days later the accountant confirms; the owner gets one notification and sees "Confirmed by Suha Khatib · 8 كانون الأول 14:32" on Business details.
**Owner, issuing.** Issues an invoice to Rami; taps Send by email; first time types Rami's email and ticks "Agreed to get documents by email" (MUT-1184 consent), Send. The email is saved on Rami's card; next time it is one tap.

## 3. Flows (A, recommended; B and C differences after each)

### F1 Search a client (desk, Who step)
1. Type anything. Matching is client-side over the loaded list after folding (Arabic tashkeel, أإآ→ا, ة→ه, ى→ي; Hebrew final letters, geresh/gershayim; Arabic-Indic digits; dashes and spaces in numbers).
2. Digits ≥ 3 match client no. (prefix), ח.פ. and withholding (contains), ID last 4, phone. A full valid 9-digit ID goes to the server (digest); the row shows "Looking up ID…" until it answers.
3. Each row shows which field matched as a small chip: "ID number · ••••9922", "Trade name · كراج الصفا". Name matches show nothing extra.
Edges: no match → "No client book matches “q”." (existing string); offline → client-side search works, a full ID shows "Offline" instead of looking up; error loading the desk → the existing Unreachable + Retry; empty desk → existing empty state [D? still: empty desk].
B: same. C: the search field is larger and a result opens on the right of a master/detail split.

### F2 Open the card, copy, call
Row → card (portal drawer `?card=`, phone sheet from the row, iPad inspector beside the table, first urgent client preselected as today). Copy on every number, phone and email ("Copied" for 1.5 s on the button, no toast). Phone number is a `tel:` link on phone. Full ID shown only here (audited read).
Edges: client stopped sharing → card read-only with the existing "no longer shared" line; card fails to load → banner in the drawer + Retry.
B: no card; the row expands in place. C: the card is the right pane.

### F3 Confirm (and correct)
1. Card footer: Edit · Confirm. Confirm alone accepts what the client declared.
2. Edit turns registration fields into inputs (type select, track select for individuals, ID/ח.פ. with check-digit validation, withholding, "+ Different VAT file", legal name) and the number field (proposed next free in the type's range). Footer becomes Cancel · Confirm (saves and confirms in one).
3. Fields the client changed since the last confirmation carry a dot (tooltip "Changed by client") and "Was: …" under the value.
4. After Confirm: row chip → Confirmed, toast "Confirmed · <name> · Undo" (6 s, drain bar), card shows "Confirmed by <name> · <date 24h>". Owner gets one notification.
Edges: no type → Confirm disabled until a type is set (Edit); number taken → "101 is taken" under the field, Confirm stays enabled but refuses; invalid ID → "Not a valid number"; offline → Confirm reads "Waiting for connection" and is disabled (we don't queue confirmations: it's a statement about the present, ADR-worthy, and the stamp's date must be true); server error → banner "Not confirmed." at the top of the card; two accountants of one office confirming the same client → last one wins, stamp shows who; client edits while the card is open → on Confirm the server answers 409, the card reloads with the new values marked.
B: Confirm is a button in the row; type and number are edited in their cells (a cell change on a confirmed client turns it back to To confirm, which is the B risk). C: the To confirm queue: Start → one client at a time, already in edit mode, Skip / Confirm & next, progress "2 of 4", all done → [D? motion: queue done] "All clients confirmed".

### F4 Number a client
Proposed at the moment the type is known (Edit or queue), never before (see Challenges 3). Editable, digits only, unique per accountant. Ranges come from You › Account › Client numbers (default 100s companies … 500s nonprofits, 600s other).

### F5 Private notes
A textarea on the card, autosaved on blur (survives interruptions), lock icon with "Only you" as its label. Never shown to the client, never in exports.

### F6 Owner: business type at setup
A: New profile drawer (and phone screen): Name, Personal | Business, then (Business only) "What are you registered as?" five radio rows; footer Later · Create (Create needs a choice or Later). B: one list "What is this profile?" with seven options (Personal, the five types, "Business, not sure"). C: step 2 of 2, five tiles [D? still: one per type] plus "My accountant fills it" (offered only when an accountant already has access; otherwise Later).
Later → profile created, Books check finding "Business type not set · Set".
Track is not asked at setup (Challenges 1). Edges: offline at setup → as today (portal signed-out mode runs locally; phone queues the create).

### F7 Owner: existing profile prompt (moments engine, once)
A: a Home card "What are you registered as?" with five chips and Later. B: the profile chip sheet shows the question under the profile. C: only the Books check finding. All: answered → gone; Later → Books check finding stays until answered.

### F8 Owner: Business details
Profile chip › Business details: legal name, trade name, business type, track (individuals), ID / ח.פ., withholding, + Different VAT file. Stamp "Confirmed by <accountant> · <date>". Fields the accountant changed carry an info icon (tooltip "Changed by Suha"). Editing a registration field drops the stamp silently (the chip changes; no explainer).

### F9 Customer card and Send by email
Customer page Details card: name, ID or company number (copy), email, phone (copy), address; Edit opens the existing business details editor (`ClientBusinessDetails`) extended with email/phone.
A: document page actions: **Send by email** (primary) · Download. Opens a drawer (phone: bottom sheet): To (prefilled from the customer, or empty), "Agreed to get documents by email" checkbox only when no consent is on record (MUT-1184), Text message row disabled with "Soon". Send → drawer closes, the document's facts gain "Sent · rami@… · 14:32" (a fact row, not a toast), the email is saved on the customer.
B: a "Send ▾" menu (Email · Text message Soon · Download · Share), the form opens inline under the title; phone uses an action sheet. C: the issue drawer's last step has "Send by email" switch (on when an email and consent exist), primary "Issue and send"; the issued moment confirms [D? motion: issued + sent]; the document page keeps Send by email for re-sends.
Edges: invalid email → Send disabled; send failed → banner "Not sent. Try again." in the drawer; offline → Send reads "Waiting for connection" (phone too: Send is disabled rather than queued, as with Confirm); bounced later → the Sent row turns to a warning icon with "Not delivered" (needs the send ticket to track bounces).

## 4. State inventory

| Screen | States |
|---|---|
| Desk list (portal/phone/iPad) | loading (Skeleton) · empty (no clients) · unreachable (Retry) · offline (bar; search works) · filtered empty · search no match · full-ID lookup pending · rows with matched-field chip · row selected (iPad) |
| Client card | read · edit · confirming (busy button) · confirmed (stamp, toast with Undo) · to confirm (changed dots, "Was") · no type (Confirm disabled) · number taken · invalid ID · confirm failed (banner) · conflict (reloaded) · read-only (stopped sharing) · offline (Waiting for connection) |
| C queue | not started (N chip) · in progress (n of N) · skipped · done [D? motion] · hidden when N = 0 |
| Setup question | unanswered (Create disabled) · answered · Later · created · (C) accountant fills it |
| Existing profile prompt | shown once · answered · Later → finding |
| Books check finding | open · resolved |
| Business details (owner) | unconfirmed · confirmed (stamp) · changed by accountant (icons) · editing · saved |
| Customer Details card | complete · missing email ("No email yet") · editing |
| Send by email | closed · open with email · open without email · consent needed · sending · sent (fact row) · failed · offline · SMS disabled "Soon" |

## 5. Copy deck (ar / en / he)

| Key | ar | en | he |
|---|---|---|---|
| desk.search | اسم، رقم، هوية أو هاتف | Name, number, ID or phone | שם, מספר, ת.ז. או טלפון |
| desk.filter.toConfirm | للتأكيد · {n} | To confirm · {n} | לאישור · {n} |
| desk.filter.noType | بلا نوع · {n} | No type · {n} | ללא סוג · {n} |
| desk.col.no | رقم | No. | מס׳ |
| desk.col.type | النوع | Type | סוג |
| desk.col.confirmation | التأكيد | Confirmation | אישור |
| desk.lookingUp | نبحث برقم الهوية… | Looking up ID… | מחפש ת.ז.… |
| card.clientNo | رقم العميل | Client no. | מס׳ לקוח |
| card.registration | التسجيل | Registration | רישום |
| card.contact | التواصل | Contact | קשר |
| card.notes | ملاحظاتك | Your notes | ההערות שלך |
| card.onlyYou (icon label) | لك وحدك | Only you | רק לך |
| card.confirm | تأكيد | Confirm | אישור |
| card.confirmed | مؤكَّد | Confirmed | מאושר |
| card.confirmedBy | أكّدته {name} · {date} (أكّده for a male accountant) | Confirmed by {name} · {date} | אושר ע״י {name} · {date} |
| card.changedByClient (icon label) | غيّره العميل | Changed by client | שונה ע״י הלקוח |
| card.was | كان: {v} | Was: {v} | היה: {v} |
| card.taken | الرقم {n} مستخدم | {n} is taken | המספר {n} תפוס |
| card.invalid | رقم غير صحيح | Not a valid number | מספר לא תקין |
| card.confirmFailed | لم يُحفَظ التأكيد. | Not confirmed. | האישור לא נשמר. |
| card.confirmedToast | تمّ التأكيد · {name} · تراجع | Confirmed · {name} · Undo | אושר · {name} · ביטול |
| common.waiting | بانتظار الاتصال | Waiting for connection | ממתין לחיבור |
| queue.start | ابدأ | Start | התחלה |
| queue.of | {i} من {n} | {i} of {n} | {i} מתוך {n} |
| queue.next | تأكيد والتالي | Confirm & next | אישור והבא |
| queue.skip | تخطٍّ | Skip | דילוג |
| queue.done | كل العملاء مؤكَّدون | All clients confirmed | כל הלקוחות מאושרים |
| tax.title | تفاصيل المصلحة | Business details | פרטי העסק |
| tax.legalName / tradeName | الاسم القانوني / الاسم التجاري | Legal name / Trade name | שם משפטי / שם מסחרי |
| tax.type | نوع المصلحة | Business type | סוג העסק |
| tax.track | مسار ضريبة الدخل | Income tax track | מסלול מס הכנסה |
| tax.track.REGULAR / SMALL | عادي / صاحب مصلحة صغيرة | Regular / Small business | רגיל / בעל עסק זעיר |
| tax.companyNo / idNo | رقم الشركة (ח.פ.) / رقم الهوية | Company number (ח.פ.) / ID number | ח.פ. / מספר זהות |
| tax.withholding | ملف الخصومات | Withholding file | תיק ניכויים |
| tax.diffVat | ملف ضريبة مختلف | Different VAT file | תיק מע״מ שונה |
| tax.changedByAccountant (icon label) | عدّلته {name} | Changed by {name} | שונה ע״י {name} |
| setup.question | بماذا أنت مسجَّل؟ | What are you registered as? | איך העסק רשום? |
| setup.later | لاحقًا | Later | אחר כך |
| setup.B.question | ما هذا الملف؟ | What is this profile? | מה הפרופיל הזה? |
| setup.B.unsure | أعمال، لست متأكدًا | Business, not sure | עסקי, לא בטוח |
| setup.C.accountant | محاسبي يعبّئه | My accountant fills it | רואה החשבון ימלא |
| check.typeMissing | نوع المصلحة غير محدد · حدّد | Business type not set · Set | סוג העסק לא הוגדר · הגדרה |
| notify.accountantUpdated | عدّل محاسبك تفاصيل المصلحة | Your accountant updated your business details | רואה החשבון עדכן את פרטי העסק |
| customer.details | التفاصيل | Details | פרטים |
| customer.idOrCompany | رقم الهوية أو الشركة | ID or company number | ת.ז. או ח.פ. |
| customer.noEmail | لا بريد بعد | No email yet | אין דוא״ל עדיין |
| send.email | أرسل بالبريد | Send by email | שליחה במייל |
| send.to | إلى | To | אל |
| send.consent | وافق على استلام المستندات بالبريد | Agreed to get documents by email | הסכים לקבל מסמכים במייל |
| send.go | أرسل | Send | שליחה |
| send.sentFact | أُرسلت · {email} · {time} | Sent · {email} · {time} | נשלח · {email} · {time} |
| send.failed | لم تُرسَل. حاول مجددًا. | Not sent. Try again. | לא נשלח. נסו שוב. |
| send.sms / soon | رسالة نصية / قريبًا | Text message / Soon | SMS / בקרוב |
| send.C.issueSend | أصدِر وأرسِل | Issue and send | הפקה ושליחה |

Dates: day + Levantine month + 24-hour time, Latin digits (`getLocale`, `CLOCK_24H`; phone `HH:mm` + `levantine_months.dart`). The confirmedBy Arabic verb agrees with the accountant's gender only if known; otherwise use the noun form «تأكيد {name} · {date}». Native-speaker check needed on صاحب مصلحة صغيرة and ملف الخصومات (research flagged both [M]).

## 6. Decisions (principle · research)

1. **One card holds every identifier, with copy** (A) · Fewest decisions, Starts where they are (a form open in another tab) · Karbon/TaxDome client record, Xero identifiers by entity type.
2. **Search everything from one box, show what matched** · Starts where they are (they hold a number, not a name) · research §5.6 (avoid substring search that fails on ة/ه and dashes).
3. **ID masked in lists, full on the card** · Accessible privacy without friction; planner's PII rule.
4. **Confirm = one tap; correcting is Edit then the same Confirm** · Fewest decisions; Undo instead of "are you sure" (toast with drain).
5. **"Was: …" beside a changed field, a dot with a tooltip** · Says only what's needed (status notes behind an icon, Basel 2026-12-06).
6. **Number proposed when the type is settled** · Nothing to set up (accept the proposal) · Finbot auto-number with override.
7. **Offline: search works, Confirm and Send wait (disabled, "Waiting for connection")** · Survives interruptions, honestly: both are statements with a timestamp.
8. **Setup asks one question; track never at setup** · Nothing to set up / no self-declaration (Basel's rule) · Kol Zchut: a new exempt dealer is small by default.
9. **Sent is a fact on the document, not a toast** · Calm; minimal copy.
10. **SMS visible but disabled "Soon"** · honest about what exists; pending Basel (shape Q5).
11. **Hebrew לקוח for both** · pending Basel (shape Q1); the desk and the business pages already say whose.

## 7. Alternatives

| | A · The client card (recommended) | B · The spreadsheet desk | C · The To-confirm queue |
|---|---|---|---|
| Thesis | Desk stays a list; one card (drawer / sheet / inspector) holds identifiers, number, notes, Confirm | Identifiers are columns, edited in the cell; Confirm in the row; rows expand | The desk leads with a queue of clients to confirm, one at a time; master/detail browse |
| Best at | the hundredth visit; drawer-first; least new UI; same shape on all three surfaces | many clients at once for Excel-minded offices | onboarding an office; every client edit afterwards |
| Costs | 40 open-confirm-close loops in week one | phone loses the card; accidental inline edits reset confirmation; masked IDs as columns are noise; setup's 7-option list mixes Personal with dealer types | two desk modes; queue usually empty later; send moves into issuing (bigger change) |
| Learns from | Karbon, TaxDome, Xero PM, Green Invoice customer card | Hashavshevet card list, Finbot card index | review queues (Karbon Work), the VAT period drawer, Green Invoice send-at-issue |

**Why A:** the job the accountant repeats forever is find → read/copy → occasionally confirm; A makes that two taps on every surface and reuses the desk, drawer, inspector and sheet the code already has. The first-week load is real but finite; A's "To confirm · N" chip plus Undo keeps it fast. If Basel likes C's queue, it can be added later to A as a "Start" on the To confirm chip without changing anything else.

## 8. Challenges to the planner's technical decisions

1. **Income-tax track at setup breaks "one question".** Don't ask it at setup or the prompt. Default: Exempt → Small business, Licensed → Regular (Kol Zchut: new exempt dealers are registered small unless they decline); the accountant corrects it on Confirm; the owner can change it in Business details.
2. **"A client edit resets confirmation" must mean registration fields only** (legal name, type, track, ID/ח.פ., withholding, VAT file). Trade name, phone, email, address and logo must not reset it, or the To confirm list fills with noise. Accountant edits never reset it.
3. **Proposing the client number "in the type's range" at take-on numbers clients by the unconfirmed type**, which is the error this epic fixes. Propose at Confirm (or when the accountant sets a type); a client with no number shows "—".
4. **"Owner is told when the accountant changes something"** should be one notification per Confirm (not per field), with changed fields marked by an icon in Business details; and none when the accountant confirms without changes.
5. **Send by email depends on MUT-1184** (consent and SEND channel). If 1184 isn't built first, the send ticket must carry the consent checkbox and the record itself. Also the send ticket needs bounce tracking or the "Sent" fact over-promises.
6. **Offline Confirm** should not queue (the stamp date would be false); the phone ticket should disable it rather than reuse the generic write queue.
7. **Hebrew COMPANY label** changes from תאגיד to חברה once Partnership and Nonprofit are separate types; it touches invoicing strings (MUT-1406).

## 9. Placeholders for the moments-designer

`[D? still: empty desk]`, `[D? still: pick a client]` (C), `[D? motion: stamp]` (confirm), `[D? motion: queue done]` (C), `[D? still: <type>]` tiles and `[D? still: accountant]` (C setup), `[D? still: profile created]`, `[D? motion: issued + sent]` (C). Haptic candidates: Confirm (success), Copy (light), Send (success).
