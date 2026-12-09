# MUT-1400 UX: clients and profiles, identified, numbered and searched

ux-architect (epic-ops), refined 2026-12-08 after Basel's pick. Inputs: `research.md`, `shape.md`, the desk, profile, invoicing, customer and issued-document code on mac-main 8856184ee, and the phone's `screens/client_books/` (`DeskLayout`), `profile_create_screen.dart` and `customer/`. Wireframe: `wireframes.html` (one design; ar/en/he, light/dark, Normal/Empty/Error/Offline).

## 0. Basel's pick (2026-12-08) and what it changed

His words: "what's مؤكد? don't add unnecessary shit … clear vision and access to important stuff … /apple-design … don't use confusing language or verbs … the table to view like B, but on tap have a drawer with client's info, and a button to access client full details". On «مؤكَّد»: drop it.

- **The desk is B's table, read-only:** number, client, type, ID / company number, withholding file and phone as columns. No inline editing.
- **A row opens a drawer with the key info and one button, Full details.** Editing happens only in Full details.
- **There is no confirm step.** Gone: Confirm, Confirmed / To confirm, the stamp, the confirm toast, the queue, the filter chips. The accountant edits and saves. The owner gets one notice per change. A client's own change to a registration field shows «غيّره العميل» on that field until the accountant has opened that client.
- **Cut:** the disabled SMS row (it gave nothing to act on), the "matched field" chip where the matching column is already visible (the cell is highlighted instead), the question-form label "What are you registered as?" (now the plain noun "Business type"), (the income-tax track was cut here, then restored by Basel on 2026-12-08 as its own explained step; see F6).

## 1. Information architecture

### Objects and names

| Object | ar | en | he |
|---|---|---|---|
| Accountant's client | عميل | Client | לקוח |
| Business's own customer | زبون (rename owned by MUT-1433) | Customer | לקוח (Basel 2026-12-08: לקוח for both; desk stays כרטסות לקוחות) |
| Client books (desk) | دفاتر العملاء | Client books | כרטסות לקוחות |
| Full details (one client) | التفاصيل كاملة | Full details | כל הפרטים |
| Business details (owner, per profile) | تفاصيل المصلحة | Business details | פרטי העסק |
| Business type | نوع المصلحة | Business type | סוג העסק |
| Types | مشتغل مرخّص · مشتغل معفى · شركة · شراكة · جمعية | Licensed dealer · Exempt dealer · Company · Partnership · Nonprofit | עוסק מורשה · עוסק פטור · חברה · שותפות · עמותה |
| Income tax track (individuals only) | مسار ضريبة الدخل: عادي / صاحب مصلحة صغيرة | Income tax track: Regular / Small business | מסלול מס הכנסה: רגיל / בעל עסק זעיר |
| Company number | رقم الشركة (ח.פ.) | Company number (ח.פ.) | ח.פ. |
| ID number | رقم الهوية | ID number | מספר זהות |
| Withholding file | ملف الخصومات | Withholding file | תיק ניכויים |
| VAT file (only if different) | ملف ضريبة القيمة المضافة | VAT file | תיק מע״מ |
| Client no. | رقم العميل | Client no. | מס׳ לקוח |
| Private notes | ملاحظاتك | Your notes | ההערות שלך |

### Where things live (Model 2)

- **Accountant:** the desk `/client-books`. Search sits at the top, then the table. A row opens the drawer `?client=<profileId>`, and Full details goes to `/client-books/$profileId/details`, a section of the client's book page. On the phone: list → sheet → pushed Full details screen. On the iPad: table → inspector (landscape) or drawer (portrait) → pushed Full details. The default number ranges are a You › Account row, "Client numbers".
- **Owner:** profile chip › Business details. Setup (`/setup`, the New profile drawer, the phone's profile create screen) asks the business type once. Invoicing setup reads the same record and stops asking dealer type.
- **Owner's customer:** the Details card on the customer page. Send by email is on the issued document page.

### Entry points

| The need appears | Entry |
|---|---|
| A call or a letter with a number | desk search |
| A message to some clients | the messages Who step (same search) |
| A client changed a registration field | the dot on that cell in the table, and «غيّره العميل» in the drawer and Full details |
| The accountant changed the owner's details | one notice per change: "Business type changed · Suha Khatib", which opens Business details |
| A new business profile | the setup question |
| An existing business profile without a type | one Home card (moments engine), then a Books check finding |
| A document issued | Send by email on the document page |

## 2. Journey

- **The accountant, every day.** A client calls with "515…". Suha types 515, the row's company-number cell lights up, she taps the row, the drawer shows the type, the number, the withholding file and the phone, each with Copy, and she pastes into the Tax Authority form. To fix a type she taps Full details › Edit › Save. On the phone between meetings it's the same: search, tap, sheet, tap to call.
- **The first week with a new office.** Clients arrive with whatever they declared. Rows with no type show "—" in the Type column, and she fixes them in Full details. A client number is proposed once the type is known.
- **The owner.** Creates "كراج الصفا" and picks Business, then a type or Later. Later leaves a Books check finding. When the accountant corrects something, the owner gets one notice per change, and the field shows «غيّره المحاسب» until they have opened Business details.
- **The owner, issuing.** Issues an invoice to Rami and taps Send by email. The first time, they type Rami's email and tick consent. After that, it's one tap.

## 3. Flows

### F1 Search (desk and the Who step)
1. Matching runs on the device over the loaded list after folding: Arabic tashkeel, أإآ→ا, ة→ه, ى→ي; Hebrew final letters and geresh; Arabic-Indic digits; dashes and spaces inside numbers.
2. Three or more digits match the client no. (prefix), ח.פ. and withholding (anywhere in the number), the last 4 of an ID, and the phone. A full valid 9-digit ID goes to the server (digest), and the row reads "Looking up ID…" until it answers.
3. **Show what matched without extra chrome.** On the table the matching cell is highlighted. On the phone the row's second line shows the matched value in place of the type. Only a match on a field with no column (owner, email) adds a small chip.

Edges: no match → "No client book matches “q”." When offline, search still works, and a full ID reads "Offline". An unreachable desk shows the existing Retry. An empty desk shows the existing empty state.

### F2 Drawer: key info
A row opens the drawer (a sheet on the phone, the inspector on the iPad). It holds:
- the name and trade name, and the client no.;
- the business type;
- the main identifier (company number or ID, shown in full: an audited read);
- the withholding file, if there is one;
- the phone (tap to call on the phone) and the email.

Each value has Copy, and «غيّره العميل» shows on a field the client changed. There is one button, **Full details**. Escape, ✕ or the scrim close it.

Edges: the client stopped sharing → the drawer shows the existing "no longer shared" line and no Full details. The drawer fails to load → a banner in the drawer with Retry.

### F3 Full details: edit
- **Read view:** back link ‹ Client books, the name, Client no., Edit, then Registration (legal name, trade name, business type, income tax track for individuals, ID / company number, withholding file, VAT file only if it has one), Contact (owner, phone, email) and Your notes 🔒.
- **Edit:** the fields become inputs. "+ Different VAT file" appears only in edit. The client no. field is prefilled with the next free number in the type's range when the client has none, as soon as a type is set. The footer reads Cancel · Save.
- **Validation inline:** "Not a valid number" (check digit) and "101 is taken" under the field. Save stays disabled until both are fixed.
- **After Save:** back to the read view, and the row tints when the person returns to the table (the existing `SavedNotice` / row flash; no toast). The owner gets one notice per changed field.

Edges:
- **Offline:** Save is disabled; the offline bar says why.
- **Server error:** banner "Not saved." at the top.
- **Conflict (the client edited at the same time):** reload with their values marked «غيّره العميل».
- **Two accountants in one office:** last save wins.

### F4 «Changed by the client»
Only registration fields mark (legal name, type, track, ID / company number, withholding file, VAT file); trade name and contact edits don't. The table shows a dot on that cell, labelled «غيّره العميل». The drawer and Full details show the words beside the field. The marks clear when the accountant leaves a client they opened, per accountant.

### F5 Notes
A textarea in Full details that saves on blur. The lock icon's label is "Only you".

### F6 Setup: business type
New profile (portal drawer, phone screen): Name, Personal | Business, then for Business the heading "Business type" with five radio rows. The footer reads Later · Create, and Create needs a type or Later. Later → a Books check finding "Business type not set · Set". **Income tax track step (Basel, 2026-12-08):** when the type is Licensed dealer or Exempt dealer, the next step is "Income tax track" with two options, each with one plain line (copy deck `tax.track.*.line`); it must be answered: no default, no Later on this step (Later on the type skips it). Company forces Company; Partnership and Nonprofit skip it. Existing business profiles get the same step inside their one-time prompt. The accountant can still set it on Full details; owners change it in Business details. No art (moments pass: README in state/claude-design/MUT-1400-income-tax-track/); phone haptic `selectionClick` when an option fills.

### F7 Existing business profiles
A Home card appears once (moments engine), with the profile name, "Business type", five chips and Later. Later → the Books check finding.

### F8 Owner's Business details
The same fields as Full details minus the client no. and notes. A field the accountant changed shows «غيّره المحاسب» until opened. There is no stamp.

### F9 Customer card and Send by email
- **Details card:** name, ID or company number (Copy), email ("No email yet" when missing), phone (Copy), address, and Edit.
- **Document page:** Send by email (primary) and Download. Send opens a drawer (a sheet on the phone) with To, prefilled when the customer has an email. The checkbox "Agreed to get documents by email" shows only when no consent is on record (MUT-1184). Then Send.
- **After sending:** the document's facts gain a "Sent · rami@… · 14:32" row, and the email is saved on the customer.

Edges: an invalid email keeps Send disabled; a failure shows the banner "Not sent. Try again."; offline keeps Send disabled.

## 4. State inventory

| Screen | States |
|---|---|
| Desk table / phone list / iPad table | loading (Skeleton) · empty · unreachable (Retry) · offline (bar) · no match · full-ID lookup · matched cell highlighted · changed-by-client dot · selected row (iPad) |
| Drawer / sheet / inspector | key info · changed field labelled · copied (1.5 s on the button) · no longer shared · load failed |
| Full details | read · edit · invalid number · number taken · saving · not saved (banner) · conflict · offline (Save disabled) |
| New profile | Personal · Business without a type (Create disabled) · type chosen · Later → created + Books check finding |
| Home card (existing profile) | shown once · answered · Later |
| Owner's Business details | read · changed by the accountant (label) · edit |
| Customer Details card | complete · no email yet · edit |
| Send by email | open with email · open without email · consent needed · sending · sent (fact row) · failed · offline |

## 5. Copy deck (ar / en / he)

| Key | ar | en | he |
|---|---|---|---|
| desk.title | دفاتر العملاء | Client books | כרטסות לקוחות |
| desk.search | اسم، رقم، هوية أو هاتف | Name, number, ID or phone | שם, מספר, ת.ז. או טלפון |
| desk.col.no / client / type | رقم / العميل / النوع | No. / Client / Type | מס׳ / לקוח / סוג |
| desk.col.reg / wh / phone | الهوية / الشركة · ملف الخصومات · الهاتف | ID / Company no. · Withholding file · Phone | ת.ז. / ח.פ. · תיק ניכויים · טלפון |
| desk.noMatch | لا دفتر يطابق «{q}». | No client book matches “{q}”. | אין כרטסת שמתאימה ל-“{q}”. |
| desk.lookingUp | نبحث برقم الهوية… | Looking up ID… | מחפש ת.ז.… |
| client.full | التفاصيل كاملة | Full details | כל הפרטים |
| client.no | رقم العميل | Client no. | מס׳ לקוח |
| client.registration / contact | التسجيل / التواصل | Registration / Contact | רישום / קשר |
| client.notes / onlyYou | ملاحظاتك / لك وحدك | Your notes / Only you | ההערות שלך / רק לך |
| client.changedByClient | غيّره العميل | Changed by the client | שונה ע״י הלקוח |
| client.taken | الرقم {n} مستخدم | {n} is taken | המספר {n} תפוס |
| client.invalid | رقم غير صحيح | Not a valid number | מספר לא תקין |
| client.notSaved | لم يُحفَظ. | Not saved. | לא נשמר. |
| common.copy / copied | نسخ / نُسخ | Copy / Copied | העתקה / הועתק |
| common.edit / save / cancel | تعديل / حفظ / إلغاء | Edit / Save / Cancel | עריכה / שמירה / ביטול |
| tax.title | تفاصيل المصلحة | Business details | פרטי העסק |
| tax.legalName / tradeName | الاسم القانوني / الاسم التجاري | Legal name / Trade name | שם משפטי / שם מסחרי |
| tax.type | نوع المصلحة | Business type | סוג העסק |
| tax.track | مسار ضريبة الدخل | Income tax track | מסלול מס הכנסה |
| tax.track.REGULAR / SMALL | عادي / صاحب مصلحة صغيرة | Regular / Small business | רגיל / בעל עסק זעיר |
| tax.companyNo / idNo | رقم الشركة (ח.פ.) / رقم الهوية (ת.ז.) | Company number (ח.פ.) / ID number (ת.ז.) | מספר חברה (ח.פ.) / מספר זהות (ת.ז.) |
| tax.vatOrCompany (the one combined field, Basel 2026-12-08) | رقم المشتغل أو رقم الشركة | VAT file or company number | מספר עוסק או ח.פ. |
| tax.track.REGULAR.line | ضريبة على الربح بعد المصاريف · تقرير سنوي كامل | Tax on profit after expenses · full annual report | מס על הרווח אחרי הוצאות · דוח שנתי מלא |
| tax.track.SMALL.line ({cap}, {share} from the pack) | دخل حتى {cap} في السنة، بلا موظفين · ضريبة على {share} منه، بلا تقرير سنوي كامل | Up to {cap} a year, no employees · taxed on {share} of it, no full annual report | מחזור עד {cap} בשנה, בלי עובדים · מס על {share} ממנו, בלי דוח שנתי מלא |
| tax.withholding | ملف الخصومات | Withholding file | תיק ניכויים |
| tax.vat / diffVat | ملف ضريبة القيمة المضافة / ملف ضريبة مختلف | VAT file / Different VAT file | תיק מע״מ / תיק מע״מ שונה |
| tax.changedByAccountant | غيّره المحاسب | Changed by your accountant | שונה ע״י רואה החשבון |
| notify.changed | تغيّر {field} · {accountant} | {field} changed · {accountant} | {field} שונה · {accountant} |
| setup.later | لاحقًا | Later | אחר כך |
| check.typeMissing | نوع المصلحة غير محدد · حدّد | Business type not set · Set | סוג העסק לא הוגדר · הגדרה |
| customer.details | التفاصيل | Details | פרטים |
| customer.idOrCompany → tax.vatOrCompany | رقم المشتغل أو رقم الشركة | VAT file or company number | מספר עוסק או ח.פ. |
| customer.noEmail | لا بريد بعد | No email yet | אין דוא״ל עדיין |
| send.title | أرسل بالبريد | Send by email | שליחה במייל |
| send.to / go | إلى / أرسل | To / Send | אל / שליחה |
| send.consent | وافق على استلام المستندات بالبريد | Agreed to get documents by email | הסכים לקבל מסמכים במייל |
| send.sent | أُرسلت · {email} · {time} | Sent · {email} · {time} | נשלח · {email} · {time} |
| send.failed | لم تُرسَل. حاول مجددًا. | Not sent. Try again. | לא נשלח. נסו שוב. |

Dates use the day, the Levantine month and a 24-hour time (`getLocale`, `CLOCK_24H`; on the phone `HH:mm` with `levantine_months.dart`). A native speaker should check صاحب مصلحة صغيرة and ملف الخصومات. Hebrew COMPANY moves from תאגיד to חברה now that partnership and nonprofit are their own types.

## 6. Decisions

1. **Read-only table with identifier columns** (Basel). Principle: clear vision of the important things; the accountant reads the numbers at a glance, the way they read their Excel sheet (research: Hashavshevet card list).
2. **Drawer for key info, Full details for editing.** Principles: show the common path first and the rest one level deeper (Simplicity); drawer-first (DESIGN.md).
3. **No confirm step** (Basel). The accountant's edit is the correction. Changes show where they happened, nothing more.
4. **The matching cell lights up instead of adding a chip** (fewer elements; Grouping & mapping).
5. **One notice per change for the owner**, and a field label until it has been seen (Utility: feedback only where it earns its place).
6. **Offline: search works, Save and Send are disabled** (honest status; no false dates).
7. **Setup asks Business type, then, for individual dealers, the Income tax track with one plain line per option** (Basel, 2026-12-08: "ask at setup … an onboarding moment for it explaining and making them choose"). Overrides the earlier "no track at setup" choice.
8. **No SMS row until there is an SMS** (Purpose: decide what not to build).

## 7. /apple-design pass (findings → changes in the wireframe)

1. **Simplicity:** confirm states, chips, stamp, queue and the disabled SMS row didn't help anyone act, so they're removed; the common path (find, read, copy) stays on top and editing sits one level deeper.
2. **Direct, specific labels:** "Full details", "Business type" and "Changed by the client" replace the verb-heavy or vague labels ("What are you registered as?", «مؤكَّد»).
3. **Grouping & mapping:** the search hit lights the cell it matched, not a chip beside it. Copy sits on the same row as its value, and each field's changed label sits on the field it describes.
4. **Spatial consistency:** the drawer comes from the inline end and goes back there. The phone sheet rises from the bottom and returns there. Full details pushes forward and ‹ Client books returns. Focus goes back to the row that opened it.
5. **Materials & depth (dim to focus):** the portal drawer now has a scrim, because reading one client is a focused task. The iPad inspector has no scrim, because it sits beside the table as a parallel panel.
6. **Response:** rows, buttons and copy react on press (`.btn:active` scale 0.97, the existing `press` class). Copy changes its own label at once ("Copied"), with no toast.
7. **Feedback kinds:** status (offline bar), completion (the Sent fact row, the saved-row tint), error ("Not saved.", "Not sent."). Validation is inline as the person types (check digit, number taken), never on submit.
8. **Agency / forgiveness:** Edit has Cancel. Nothing destructive happens on this surface, so there are no confirmation dialogs.
9. **Reduced motion:** the drawer uses a 150 ms fade instead of the slide. Nothing loops.
10. **Wayfinding:** Full details always has ‹ Client books; the drawer has ✕ and Escape; the phone sheet has ✕, a tap on the scrim and the grab handle.
11. **Craft (type):** numbers are Plex Mono with tabular figures and never wrap mid-number. People's text uses `dir="auto"`, and IDs and emails stay LTR inside RTL rows.

## 8. Placeholders for the moments-designer

`[D? still: empty desk, existing art]` and `[D? still: profile created, existing art]`. Both can likely reuse existing scenes. Haptics are a candidate on Copy (light) and Send (success). Nothing else needs art.

## 9. Still for the planner (technical, not Basel)

- **The send ticket depends on MUT-1184** (consent and the SEND channel), and needs bounce tracking or the "Sent" row over-promises.
- **Only registration fields raise «غيّره العميل».** Marks clear per accountant once that accountant has opened the client.
- **Number proposal happens at the first type set**, not at take-on.
- **Owner notices:** one per changed field, grouped into one notification when several fields change in the same Save.
