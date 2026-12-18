# MUT-2005 UX: your data, business papers, and the website (W3, W4)

ux-architect, 2026-12-18. Covers MUT-2009 (import and export), MUT-2012 (business papers), MUT-2020 (calculators), MUT-2021 (feature pages), MUT-2022 (blog). Wireframes: `wireframes-data-papers.html` (W3), `wireframes-website.html` (W4). Arabic and Hebrew below are drafts for `arabic-copy-pass` and a native Hebrew reviewer. English goes through /slopmonster. None of it is approved copy.

Recommendation: **W3 = A** ("At the list"), plus C's phone entry where a file shared to MTB3A opens the import. **W4 = A** ("Siblings of the help centre"), plus B's "Link to this result" on the calculators.

---

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Import (action) | استيراد من ملف | Import from file | ייבוא מקובץ | New glossary row `import-from-file` |
| Export (action) | تصدير | Export | ייצוא | New row `export` |
| Import run | (no name shown) | – | – | Server object only; the person sees the steps and the result |
| Column matching | طابِق الأعمدة | Match columns | התאמת עמודות | |
| Already here (a duplicate) | موجود من قبل | Already here | כבר קיים | Not "duplicate" on screen: plain words |
| Can't add (a refused row) | لا يمكن إضافته | Can't add | לא ניתן להוסיף | Each row gives its reason |
| Customer / Supplier | زبون / مورّد | Customer / Supplier | לקוח / ספק | Glossary `customer`, `supplier` |
| Business details | تفاصيل المصلحة | Business details | פרטי העסק | Existing section name |
| Business papers (the group) | أوراق المصلحة | Business papers | מסמכי העסק | New row `business-papers` |
| Books-management approval | مصادقة إدارة دفاتر الحسابات | Books-management approval | אישור ניהול ספרים | Arabic needs the gov.il check |
| Withholding-tax certificate | مصادقة خصم الضريبة من المصدر | Withholding-tax certificate | אישור ניכוי מס במקור | Arabic needs the gov.il check |
| Certificate of incorporation | شهادة تسجيل الشركة | Certificate of incorporation | תעודת התאגדות | Companies only |
| Owner's ID | هوية صاحب المصلحة | Owner's ID | תעודת זהות של בעל העסק | |
| Bank-account confirmation | مصادقة الحساب البنكي | Bank-account confirmation | אישור ניהול חשבון | |
| Business licence | رخصة المصلحة | Business licence | רישיון עסק | |
| Paper link | رابط لهذه الورقة | Link to this paper | קישור למסמך | Expires and can be stopped |
| Tools / Features / Blog (website) | أدوات / الميزات / المدونة | Tools / Features / Blog | כלים / תכונות / בלוג | Header sections beside Help |
| End-of-month payment term | جاري (جاري+60) | End of month (+60) | שוטף (שוטף+60) | Basel 2026-12-18: never the Hebrew loanword in Arabic or English; the Arabic word is جاري (arabic-copy-pass, native review); English says “end of month”; only the Hebrew page writes שוטף+. New glossary row needed (MUT-2226). |

### Where things live (recommended A)

- **Portal.** Customers has one list with two tabs, Customers and Suppliers. Import from file and Export sit as text buttons in the title row, and Import opens the drawer `?import=contacts`. Income, Expenses, Customers and Documents each get an Export text button in their title row, which opens a popover anchored to that button. Profile settings › Business details gets a group "Business papers" with six rows under the business form.
- **Phone.** Customers ⋯ menu › Import from file goes to a pushed flow. A file shared to MTB3A (share extension, `.xlsx` or `.csv`) opens the same flow at Columns. Each list's top bar has an Export button that opens a picker sheet, then the iOS or Android share sheet. Business papers is a group on the Business details screen.
- **Accountant.** Client books › a client › Papers is read-only and shows the same rows with Download. There is no share and no edit. It appears only where the grant includes `attachments:read`.
- **Website.** Header: Help · Tools · Features · Blog, then the language switch and Sign in. Paths go through `localizedPath`: `/tools/vat-calculator`, `/tools/payment-due-date`, `/features`, `/features/<slug>`, `/blog`, `/blog/<slug>`, with `/en/…` and `/he/…`.

### Links between them
- The import result's "Show customers" opens the list with the new rows tinted by the saved-row flash. There is no second toast.
- An expiry reminder (bell row or push) opens Business details › the paper's row, with Replace in focus.
- A calculator links to its blog post and the post links back. Each page carries one quiet "Create an account" link at its end.

---

## 2. Journeys

**Rana (graphic studio, moving from another invoicing tool), first week.** She exports her customers from the old tool as Excel. On the laptop she opens Customers › Import from file, drops the file, accepts the guessed columns, sets the three rows that are "Already here" (two share a tax ID with customers she already added), sees two rows she can't add, and adds 14. She downloads the two rows she couldn't add, fixes them in Excel, and imports that small file again.

**The hundredth time.** At month end her accountant asks for "what's still open". Rana opens Income, filters To collect for December (already her habit), taps Export › Excel and sends the file. On the phone: Income, the Export button, Excel, then WhatsApp to the accountant.

**Papers.** A company customer's purchasing clerk asks for the withholding-tax certificate before paying. Rana opens Business details › Business papers › Withholding-tax certificate › Share › WhatsApp, with a 7-day link. Thirteen days before 31 December, the bell (and a push on the phone) says a paper expires on 31 Dec. She asks her accountant for the new certificate and replaces it from the same row.

**Accountant.** Client books › Rana › Papers lets the accountant download the books-management approval when a bank asks for it.

**Website.** Someone searches «جاري+60 متى يُدفع» on a phone. They land on the due-date calculator with the answer box above the fold, change the date, send the result link in WhatsApp, and later follow the quiet link to sign up.

---

## 3. Flows and edges

### Import (A)
1. **Entry:** Customers › Import from file (or Suppliers, where the import kind defaults to Suppliers). An empty Customers list offers Import from file beside New customer.
2. **File:** drop or choose a file. A sample template link is offered. Edges:
   - not xlsx or csv, or unreadable → banner in the drawer body: "Can't read this file".
   - more than 500 rows → banner with the count and the limit.
   - a virus-scan hold → the existing scan states.
   - an empty file → "No rows".
   - an encoding problem (mojibake in the headers) → the server re-tries as Windows-1255 and Windows-1256. If that still fails, the banner asks for UTF-8 or xlsx.
3. **Columns:** one row per file column, showing its header and the first value, then a picker of MTB3A fields: Name, Tax ID, Phone, Email, Customer or supplier, Address, Notes, Don't import. Guesses come from Arabic, Hebrew and English header names. "Import as" is Customers, Suppliers, or From a column. Name must be mapped: until it is, Next stays off and says why under the picker.
4. **Preview:** three groups, in this order:
   - Already here, with a Skip / Add as new choice per row (default Skip), naming the match and the reason (Same tax ID / Same name).
   - Can't add, with the reason per row: No name, Tax ID isn't valid (check digit), Email isn't valid.
   - New (count, first rows, "and 10 more").
   The primary button names the count: "Add 14".
5. **Result:** Added · Skipped · Not added counts, the not-added rows with reasons, "Download the rows not added" (the same columns plus a reason column), and Show customers.

Further edges:
- **Interrupted:** the preview token lives 24 h. Closing the drawer and coming back with the same file resumes at Preview, because the file hash matches.
- **Offline at commit:** banner "No connection", the primary is off, and the choices are kept.
- **Second device:** a run committed elsewhere means the token is spent, and the banner says it was already added.
- **Shared account:** only owners and co-owners import; the bookkeeper role imports if it can create customers. For others the button is not shown.
- **Undo:** none for a whole import. Each created customer can be archived as today. A whole-run undo would hide a mistake that may already have reached a document.

### Export (A)
The person taps Export on a list's title row. A popover anchored to the button offers Excel (the default, remembered per person) or CSV, the row count, and Download. The download starts and a toast says "Downloaded · income-to-collect-2026-12.xlsx".

On the phone, the picker sheet shows the format and the count, and Share opens the OS share sheet with the file.

Edges:
- 0 rows → "Nothing to export" and Download is off.
- Offline → the button is off and the banner shows.
- More than 10,000 rows → the server builds the file in the background and the bell says when it's ready (the period-downloads ticket pattern).
- What goes in the file: the filters as shown, and on Income the state (To collect / Collected / To issue).

### Papers (A)
- **List:** six rows in a fixed order. A row shows the kind, then "Until 31 Mar 2027", or the file name when the paper has no expiry. A butter chip "Expires in 13 days" appears only within 30 days of expiry; a rose chip "Expired 31 Dec" appears after it. Healthy rows carry no chip. Actions are Share (a paper exists) or Add (missing).
- **Add / Replace:** a drawer (phone: form sheet) with Scan · Photo · File, Expiry date (optional, our DateField with Levantine months) and Save. Replace keeps the old file in history (7-year retention, never shown in the list) and stops its open links.
- **Share:** a drawer (phone: sheet).
  - "Link works for": 1 day / 7 days (default) / 30 days.
  - The link itself, then WhatsApp, Mail and Copy link.
  - Choosing a channel creates the link and moves to Active links.
- **Active links:** each link shows the paper, "until 25 Dec", "Opened: 2" and Stop. Stop takes effect at once, with an Undo toast and a drain bar.
- **Expiry reminder:** to the owner (and co-owners) 30 days and 7 days before, at 09:00 in the profile's zone, through the bell and push. Lock-screen text: "A paper expires on 31 Dec". It shows no kind or name with App Lock on (the reminder voice rules, MUT-602).
- **Edges:**
  - no expiry date → no reminder, no chip.
  - expired → the chip turns rose and a share still works, because the person may need to send an old one.
  - offline → Save and the share channels are off.
  - an accountant → the same rows read-only, with Download.
  - a personal profile → no Business papers group.
  - a link opened after expiry or after Stop → the public page says "This link has ended" with the business name only.

### Website (A)
- **VAT calculator.** The amount field (LTR, decimal keypad) with Before VAT / Including VAT. Before VAT, VAT 18% and Total update while typing. The rate line reads "Rate 18% since 1 Jan 2025". Then one worked example and two lines on how it counts. Edges:
  - empty or invalid input → the field error "Enter an amount".
  - JavaScript off → the prerendered fixed example table.
  - the rate changes → the page shows the rate for today, from the build's rate table.
- **Due-date calculator.** Invoice date (our date input; the chosen date is shown below it with Levantine months), Days 30 / 45 / 60 / 90 / 120, Count from End of month (ar «آخر الشهر (جاري)») / Invoice date. The answer box shows the date and its weekday. With JavaScript off, a fixed table shows the three examples.
- **Features index:** seven rows (icon placeholder, name, one line). **Feature page:** title, one line, one still, three numbered steps, "On phone and web", related help, the quiet link.
- **Blog index:** a list of titles with dates. A language with no posts shows "No posts in this language yet." and links to the other languages. **Post:** title, then Published · Reviewed by (a named accountant) · Last reviewed, the lead, an example, how it counts, a link to the calculator, a related post, and the quiet link.

---

## 4. State inventory

| Screen | States |
|---|---|
| Customers list (import entry) | loading (skeleton) · rows · empty (Import from file + New customer) · unreachable (Retry) · no permission (no Import button) |
| Import · File | idle · dragging over · uploading (progress) · scanning · file error (type / rows over 500 / encoding / empty) |
| Import · Columns | guessed · Name missing (Next off) · two columns on one field (the second turns into Don't import, and a line says so) |
| Import · Preview | loading · groups · nothing new (primary "Done", nothing to add) · offline (primary off) · token expired (back to File, with the file name kept) |
| Import · Result | counts · not-added list · all added (no list) |
| Export popover / sheet | normal · 0 rows (off) · offline (off) · large (bell when ready) · failed (toast with Try again) |
| Business papers group | loading · rows (missing / saved / saved+expiry / expiring ≤30 d / expired) · all missing (six Add rows) · unreachable · accountant read-only |
| Add / Replace paper | empty · file chosen (thumbnail placeholder) · uploading · scan hold · error under the file · saving |
| Share paper | choosing days · creating link (busy) · link ready · offline (off) |
| Active links | list · empty (row "No active links") · stopped (Undo toast) |
| Public paper page (customer) | the paper (PDF or image, business name) · ended · not found |
| VAT calculator | result · input error · JS off |
| Due-date calculator | result · JS off |
| Features index / feature page | normal; a feature whose flag is off in production is not listed (build-time check) |
| Blog index / post | list · nothing in this language · post · JS off (nothing changes, all static) |

---

## 5. Copy deck (drafts; Arabic MSA common words)

### Import
| key | ar | en | he |
|---|---|---|---|
| import.action | استيراد من ملف | Import from file | ייבוא מקובץ |
| import.drop | أفلت ملف Excel أو CSV هنا | Drop an Excel or CSV file here | גררו לכאן קובץ Excel או CSV |
| import.limits | xlsx أو csv · حتى 500 سطر | xlsx or csv · up to 500 rows | xlsx או csv · עד 500 שורות |
| import.sample | تنزيل نموذج | Download a sample | הורדת קובץ לדוגמה |
| import.steps | الملف · الأعمدة · المعاينة · النتيجة | File · Columns · Preview · Result | קובץ · עמודות · תצוגה מקדימה · תוצאה |
| import.match | طابِق الأعمدة | Match columns | התאמת עמודות |
| import.as | استورد كـ: زبائن · مورّدين · حسب عمود | Import as: Customers · Suppliers · From a column | לייבא בתור: לקוחות · ספקים · לפי עמודה |
| import.skipCol | لا تستورد | Don't import | לא לייבא |
| import.needName | اختر عمود الاسم | Choose the name column | בחרו את עמודת השם |
| import.already | موجود من قبل | Already here | כבר קיימים |
| import.sameTax / sameName | نفس رقم المشتغل / نفس الاسم | Same tax ID / Same name | אותו מספר עוסק / אותו שם |
| import.skip / addNew | تخطَّ / أضف كجديد | Skip / Add as new | דילוג / הוספה כחדש |
| import.cant | لا يمكن إضافته | Can't add | לא ניתן להוסיף |
| import.noName / badTax / badEmail | بلا اسم / رقم المشتغل غير صحيح / البريد غير صحيح | No name / Tax ID isn't valid / Email isn't valid | חסר שם / מספר עוסק לא תקין / אימייל לא תקין |
| import.add | أضف {n} | Add {n} | הוספת {n} |
| import.result | أُضيف · تُخطّي · لم يُضَف | Added · Skipped · Not added | נוספו · דולגו · לא נוספו |
| import.downloadNot | تنزيل الأسطر التي لم تُضَف | Download the rows not added | הורדת השורות שלא נוספו |
| import.fileTooBig | لا يمكن قراءة الملف: فيه {n} سطرًا والحد 500 | Can't read this file: it has {n} rows, the limit is 500 | לא ניתן לקרוא את הקובץ: יש בו {n} שורות, המגבלה 500 |
| import.unreadable | لا يمكن قراءة الملف | Can't read this file | לא ניתן לקרוא את הקובץ |
| import.spent | أُضيف هذا الملف من قبل | This file was already added | הקובץ הזה כבר נוסף |

### Export
| key | ar | en | he |
|---|---|---|---|
| export.action | تصدير | Export | ייצוא |
| export.rows | {n} سطرًا (plural template) | {n} rows | {n} שורות |
| export.download / share | تنزيل / مشاركة | Download / Share | הורדה / שיתוף |
| export.done | تم التنزيل · {file} | Downloaded · {file} | הורד · {file} |
| export.none | لا أسطر للتصدير | Nothing to export | אין מה לייצא |
| export.ready (bell) | الملف جاهز · {list} | Your file is ready · {list} | הקובץ מוכן · {list} |

### Papers
| key | ar | en | he |
|---|---|---|---|
| papers.group | أوراق المصلحة | Business papers | מסמכי העסק |
| papers.until | حتى {date} | Until {date} | עד {date} |
| papers.expiresIn | ينتهي بعد {n} يومًا | Expires in {n} days | פג תוקף בעוד {n} ימים |
| papers.expired | انتهى في {date} | Expired {date} | פג תוקף ב-{date} |
| papers.add / replace / share | أضف / استبدل / مشاركة | Add / Replace / Share | הוספה / החלפה / שיתוף |
| papers.expiry | تاريخ الانتهاء · اختياري | Expiry date · Optional | תאריך תפוגה · רשות |
| papers.linkFor | الرابط صالح لـ: يوم · 7 أيام · 30 يومًا | Link works for: 1 day · 7 days · 30 days | הקישור תקף: יום · 7 ימים · 30 ימים |
| papers.channels | واتساب · بريد · نسخ الرابط | WhatsApp · Mail · Copy link | וואטסאפ · מייל · העתקת קישור |
| papers.active | روابط فعّالة | Active links | קישורים פעילים |
| papers.opened | فُتح: {n} | Opened: {n} | נפתח: {n} |
| papers.stop / stopped | أوقف / أُوقف الرابط | Stop / Link stopped | הפסקה / הקישור הופסק |
| papers.reminder (push title) | ورقة تنتهي في {date} | A paper expires on {date} | מסמך פג תוקף ב-{date} |
| papers.public.ended | انتهى هذا الرابط | This link has ended | הקישור הזה הסתיים |
| papers.(i) on Link works for | (the (i) contextual help, per the 2026-12-18 rule) «بعد هذه المدة لا يفتح الرابط. يمكنك إيقافه قبلها من روابط فعّالة.» | After this the link no longer opens. You can stop it sooner under Active links. | אחרי הזמן הזה הקישור לא ייפתח. אפשר להפסיק אותו קודם בקישורים פעילים. |

### Website
| key | ar | en | he |
|---|---|---|---|
| vat.title / lead | حاسبة ضريبة القيمة المضافة / المبلغ قبل الضريبة أو شاملها، بنسبة 18%. | VAT calculator / Before or including VAT, at 18%. | מחשבון מע״מ / לפני מע״מ או כולל, בשיעור 18%. |
| vat.fields | المبلغ · قبل الضريبة · شامل الضريبة · الضريبة · المجموع | Amount · Before VAT · Including VAT · VAT · Total | סכום · לפני מע״מ · כולל מע״מ · מע״מ · סה״כ |
| vat.rate | النسبة 18% منذ 1 كانون الثاني 2025 | Rate 18% since 1 Jan 2025 | שיעור 18% מ-1 בינואר 2025 |
| due.title / lead | حاسبة موعد الدفع / من آخر الشهر (جاري+) أو من تاريخ الفاتورة. | Payment due-date calculator / End of month + days, or from the invoice date. | מחשבון מועד תשלום / שוטף+ או מתאריך החשבונית. |
| due.fields | تاريخ الفاتورة · المدة بالأيام · العدّ من: آخر الشهر (جاري) · تاريخ الفاتورة · موعد الدفع | Invoice date · Days · Count from: End of month · Invoice date · Due date | תאריך החשבונית · ימים · סופרים מ: סוף החודש (שוטף) · תאריך החשבונית · לתשלום עד |
| common | مثال · كيف يُحسب · ذات صلة · نسخ النتيجة · رابط لهذه النتيجة | Example · How it counts · Related · Copy result · Link to this result | דוגמה · איך זה מחושב · קשור · העתקת התוצאה · קישור לתוצאה |
| blog.byline | نُشر · راجعه · آخر مراجعة | Published · Reviewed by · Last reviewed | פורסם · נבדק על ידי · נבדק לאחרונה |
| blog.none | لا مقالات بهذه اللغة بعد. | No posts in this language yet. | אין עדיין מאמרים בשפה הזו. |
| quiet | تصدر فواتيرك وتتابع من دفع؟ أنشئ حسابًا | Issue invoices and track who paid? Create an account | מפיקים חשבוניות ועוקבים מי שילם? פתיחת חשבון |
| features.lead | ما تفعله متابعة اليوم. | What MTB3A does today. | מה MTB3A עושה היום. |

The due-date page carries no legal sentence. If the Prompt Payment law is linked later, it is a link with its official title only, added once someone has checked it.

---

## 6. Decisions (principle · research example)

1. **Import and export start from the list** (W3 A). *Starts where they are (1), fewest decisions (3).* Morning puts customer import on the customer list, and an export taken from the list keeps the filter the person already set, so the file matches the screen. B's form makes them pick the filters again.
2. **A four-step drawer for import, not an in-page grid.** *Fewest decisions (3), accessible (9).* Morning: map, preview, save. Steps read well with VoiceOver and at 375 px, while the C grid needs sideways scrolling on a phone. Drawer-first (CLAUDE.md).
3. **Duplicates are never added silently. The default is Skip, and Add as new is one tap.** *Calm (5), agency.* Avoid Wave's clean-up-afterwards. A tax-ID match outranks a name match. A name match normalises spaces, Arabic diacritics, tatweel and alef forms, plus Hebrew geresh and gershayim. "Update the existing customer" is left out of v1: it would silently overwrite data the person can't see in the preview.
4. **Refused rows go back as a file.** *Survives interruptions (4).* The person fixes them in Excel, where they already work, and imports the small file.
5. **No whole-import undo.** *Calm, safety.* Archive per customer stays. An undo after documents were issued to new customers would break history.
6. **Export defaults to Excel, and CSV is one choice away.** Israeli users live in Excel, with Hebrew and Arabic that break in a CSV without a BOM (research §4). The CSV gets a UTF-8 BOM and `guardFormula`.
7. **The phone exports through the OS share sheet and imports through Files or the share extension.** *Starts where they are (1).* Excel files reach a phone in WhatsApp and Mail, so "Open in MTB3A" from WhatsApp lands in Columns (taken from C).
8. **Papers are a group inside Business details, with rows, not cards.** *No clutter (memory), one place for the business record (suite identity).* Six rows fit one screen. The date is the feature (research: "the date is the feature").
9. **A status chip appears only when something is wrong** (≤ 30 days, expired). *Status only when wrong (memory).*
10. **One paper per link, 7 days by default, Stop with Undo.** *Responsibility.* MUT-2012 and Shape risk "papers are sensitive". The C option's many-papers link is rejected for that reason.
11. **Reminders at 30 and 7 days, no setting on the paper.** *Nothing to set up (2).* The cadence is behaviour, not copy. Mail and push preferences stay where they already are.
12. **The accountant gets read and download only.** The existing `attachments:read` grant. The accountant never gets a share action, because the owner decides who sees the owner's ID.
13. **The website reuses the help-centre shell** (W4 A). *Familiarity, craft.* One prerendered template family, the answer first (Morning magazine pattern, research §4), and no signup wall before the result.
14. **One quiet sign-up link per page, at the end.** *Calm (5).* The help header's filled Create an account button is not used on these pages. Sign in stays in the header.
15. **"Link to this result" on the calculators** (from B). *Starts where they are (1).* A due date gets sent in WhatsApp, so the URL carries `?d=2027-03-10&n=60&b=eom`. Values only, nothing personal, and it is not counted.
16. **Named reviewer and last-reviewed date on every post.** E-E-A-T, and no anonymous tax claims. A post without a reviewer is not published.

---

## 7. Server facts the UI needs

### Import (MUT-2009)
- The existing `/v1/import/preview|commit` is API-key and JSON-row only. This feature adds session-auth, multipart routes per profile. Today only CUSTOMER and PROJECT exist; SUPPLIER needs a Vendor create path (there is no POST route today).
- `POST /v1/profiles/{profileId}/contacts/import/preview` (multipart `file`) returns:
  - `previewToken` and `expiresAt` (24 h)
  - `fileName` and `rowCount`
  - `columns[]`: `{index, header, samples[3], guess: FieldKey|null}`
  - `defaultKind`
  - errors as 422 with `{code: TOO_MANY_ROWS|UNREADABLE|EMPTY|SCAN_PENDING, rowCount?}`
- `IMPORT_MAX_ROWS` = 500 (existing).
- `PUT …/import/preview/{token}/mapping` with `{mapping: {colIndex: FieldKey}, kind: CUSTOMER|SUPPLIER|FROM_COLUMN, kindColumn?}` returns `rows[]`: `{row, values, outcome: CREATE|MATCH|REFUSE, match?: {id, name, by: TAX_ID|NAME}, reasons?: [{field, code: MISSING_NAME|INVALID_TAX_ID|INVALID_EMAIL|TOO_LONG}]}` plus counts. Paging is not needed at 500 rows.
- `POST …/import/commit` with `{previewToken, decisions: {row: SKIP|CREATE}}` returns `{created, skipped, refused, refusedFileTicket}`. It is idempotent per token (a second commit returns 409 `ALREADY_COMMITTED` with the first result).
- Rows are written in one transaction, so a run either all lands or none of it does. "Per-row result" means the outcomes, not partial writes.
- The duplicate check runs against customers or suppliers of the same profile, and inside the file too (two rows with the same tax ID → the second is MATCH to the first).
- The tax ID goes through `jurisdictions/il/tax-id.ts` (check digit). The file goes through the attachment scan. No names or values in logs, Sentry or PostHog. Events carry counts in buckets only (`contacts_import_finished`).

### Export
- `GET /v1/profiles/{profileId}/exports/{list}` with `list = income|expenses|customers|documents`, `format = xlsx|csv`, and **the same query parameters the list endpoint takes** (one shared filter schema, so the file equals the screen).
- It returns a download ticket (the `period-downloads` pattern) and `rowCount`. Above 10,000 rows the ticket is async, with a bell row when it's ready.
- Columns come from the trilingual `period-pack/columns.ts` in the person's language. Amounts are in their currency, never converted (ADR-004).
- The XLSX has its filters in the file's properties and a top block (the research asks for the filters at the top of the file). The CSV has none, so parsers stay clean; the filters go in the file name instead (`income-to-collect-2026-12.csv`).
- `list_exported` (list, format) with no counts of money.

### Papers (MUT-2012)
- `BusinessPaper {id, profileId, kind: BOOKS_APPROVAL|WITHHOLDING_CERT|INCORPORATION|OWNER_ID|BANK_CONFIRMATION|BUSINESS_LICENCE, attachmentId, expiresOn: date|null, createdAt, replacedAt|null}`. There is one current paper per kind; replaced ones are kept for retention and never listed.
- The attachment kind is OTHER with `paperKind`, and new tables go in `purge-plan.ts`.
- `PaperLink {id, paperId, tokenHash, expiresAt, revokedAt|null, openCount, lastOpenedAt}`:
  - created with `days ∈ {1, 7, 30}` (default 7);
  - the token is ≥ 128-bit random, and the public URL is `/p#<token>` (fragment, never logged);
  - `noindex`;
  - each open is recorded with no IP kept beyond the existing view log;
  - Replace revokes the paper's open links;
  - Undo after Stop clears `revokedAt` within the toast window (6 s), and a later restore is not offered.
- **Reminders:** the daily sweep in `server/src/reminders/` sends at 30 and 7 days before `expiresOn`, at 09:00 profile zone, to owners and co-owners, through bell (`notification_events`) and push. Each threshold is sent once per paper (a stored `remindedAt30/7`). A replaced paper resets them. Events: `business_paper_reminder_sent`.
- **Accountant:** `GET …/papers` is readable under `attachments:read`. Sharing (`POST …/papers/{id}/links`) is owner and co-owner only.
- Events: `business_paper_saved {kind, has_expiry}` and `business_paper_shared {kind, days, channel}`.

### Website
- The VAT rate comes from `server/src/jurisdictions/il/vat.ts` at build time (a generated JSON the site imports), so the page shows the rate for today and its start date. There is no client-side copy to keep in sync by hand.
- Due date:
  - End of month + N = last day of the invoice month + N days.
  - Invoice date + N = date + N.
  - Weekday from UTC.
  - No business-day shifting, because that would be a claim about law we haven't verified.
- Feature pages are content files in the help schema (a `feature` type), each with its production flag. The prerender skips a page whose flag is off in `production.tfvars`.
- Posts are the help explainer type plus `publishedOn`, `reviewer {name, role}` and `lastReviewedOn`. The schema refuses a post without a reviewer.
- Sign-up clicks are counted by the cookieless counter with `from = tool|feature|blog` and the page slug kind, never the inputs.

---

## 8. Placeholders for the moments pass (none drawn)
- `[D? still: customers empty scene]` (the Customers empty state with the import offer)
- `[D? still: import done]` (optional; quiet success may need none)
- `[D? icon: file]`, `[D? icon: export]` and `[D? icon: paper <kind>]`: check the custom set first. If an icon is missing, it is ordered from Claude Design and the slot is left out until then.
- W4: `[D? icon: <feature>]` × 7, `[D? still: <feature> on phone and web]` × 7 and the search icon (C only). B would also need post header stills.

---

## Final design after Basel's pick (2026-12-18)

Pages: `final-w3-data-papers.html` (https://claude.ai/artifact/GG5PnSyi1EGU3XPbLka12S) and `final-w4-website.html` (https://claude.ai/artifact/ScohwTaKrXGc8VGVeaQzr7), both clicked through in jsdom in ar/en/he and light/dark with no errors.

### W3 = B, import and export split
- Profile settings gain three sections: **Import from file**, **Export**, **Business papers** (no combined "Import and export"). The phone lists the same three under More; the phone imports (Files, or a file shared from WhatsApp) and exports (share sheet) (MUT-2223 answer). Each list's toolbar keeps one quiet link into Import or Export (same section, not a second flow).
- Paper links: 7 days by default, 1 and 30 offered (MUT-2012 answer). Expiry warn badge only from 30 days out.

### W4 per page
- Calculators **B + C**: own wide page, big result, Copy result and Link to this result; the posts that need a calculator embed it.
- Features index **A**, feature page **A**.
- Blog index **C**: one searchable list (All · Tools · Features · Articles), kind tag per row, question titles; navigation stays A's (Help, Tools, Features, Blog). Blog post **C**: question title, date, named reviewer (the pilot accountant on tax posts, MUT-2022 answer), embedded calculator. 12 topics that match a live feature or guide (MUT-2023 answer).
- **App CTA (lead funnel, MUT-2248):** one quiet action per page. Phone: the official store badge for that phone (App Store on iPhone, Google Play on Android, by user agent). Desktop: a QR code to the store link with UTM (`utm_source=site&utm_content=<tool|feature|blog>`) and "Or use it on the web". On calculators the CTA sits right under the result; elsewhere at the end. No pop-up, no sticky bar.
- **Events** (marked in place on the page, toggle "Events"): `landing_tool_viewed`, `landing_tool_input_changed` (debounced), `landing_tool_result_shown`, `landing_tool_result_copied`, `landing_tool_result_shared`, `landing_page_viewed` (page_kind), `landing_app_cta_seen`, `landing_cta_clicked` (existing event, placement + target), `landing_store_tapped`; properties tool or page_kind, language, referrer, UTM; cookieless counter plus PostHog per ADR-236; one PostHog funnel per tool before In Review (MUT-2020 comment).
- **Words:** Arabic «جاري» (جاري+60), English "end of month (+60)", Hebrew keeps שוטף+. The Hebrew loanword never appears in Arabic or English.

| key | ar | en | he |
|---|---|---|---|
| dueL | من آخر الشهر (جاري+) أو من تاريخ الفاتورة. | End of month + days, or from the invoice date. | שוטף+ או מתאריך החשבונית. |
| eom | آخر الشهر (جاري) | End of month | סוף החודש (שוטף) |
| post title | جاري+60: متى يُدفع المبلغ؟ | End of month + 60: when is it paid? | שוטף+60: מתי משלמים? |
| ctaLine | تصدر فواتيرك وتتابع من دفع؟ | Issue invoices and track who paid? | מפיקים חשבוניות ועוקבים מי שילם? |
| getApp | حمّل التطبيق | Get the app | להורדת האפליקציה |
| scanQr | امسح الرمز بهاتفك لتحميل التطبيق | Scan with your phone to get the app | סרקו בטלפון כדי להוריד את האפליקציה |
| useWeb | أو استعمله على الويب | Or use it on the web | או השתמשו בו בדפדפן |
Arabic draft (arabic-copy-pass checker clean; native review and MUT-2226 copy deck pending).
