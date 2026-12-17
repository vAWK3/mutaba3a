# MUT-1162 UX: accounting-software export (portal)

ux-architect, 2026-12-17. Inputs: `research.md`, MUT-1162 / 1164 / 1165 / 1166 / 1629, `DESIGN.md`, `ClientBookPage.tsx`, `PeriodDownloads.tsx`, `DownloadPeriodRow.tsx`. Wireframes: `wireframes.html` (A / B / C, ar / en / he, light / dark, desktop / 375, five states, both roles, a "later formats" switch, and a live PostHog log line).

Scope: the portal only (`src/hosted/`), by Basel's decision. No phone. Business profiles only.

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| The feature | تصدير للمحاسبة | Accounting export | ייצוא להנהלת חשבונות | the row and drawer title |
| Card (כרטיס חשבון) | بطاقة | Card | כרטיס | **Pending:** the glossary already has بطاقة الحساب for the ledger card (housekeeper, MUT-1162 comment). Here it is always a code in the accountant's program and is never called بطاقة الحساب. In context the bare word بطاقة is clear. Basel or the glossary owner confirms. |
| Card map | البطاقات | Cards | כרטיסים | one per business profile (MUT-1164). No "map" word in the UI |
| Card number | رقم البطاقة | Card no. | מס׳ כרטיס | the input placeholder, LTR, Plex Mono |
| Movement type (סוג תנועה) | أنواع الحركة | Movement types | סוגי תנועה | three codes: expenses, issued documents, credit notes |
| Format | الصيغة | Format | פורמט | program names stay in Hebrew in every locale |
| Excel template | مزدوج / أحادي | Double / One-sided | כפולה / חד צדדית | shown only under חשבשבת Excel |
| Client (accountant's) | عميل | client | לקוח | the client number is رقم العميل |
| Customer (business's) | زبون | customer | לקוח | the card groups say الزبائن |

### Card groups (the map's rows, in this order)

1. **Income** (الدخل): one row per VAT rate the profile issues at (today 18% and 0%).
2. **VAT** (ضريبة القيمة المضافة): Output VAT, Input VAT.
3. **Cash and bank** (الصندوق والبنك): Cash, Bank.
4. **Payments** (الدفعات): Suppliers, the generic credit for expense payments.
5. **Customers** (الزبائن): Any customer (required), then optional one-per-customer rows, plus "+ Card for a customer".
6. **Expense categories** (فئات المصروفات): one row per category the profile has. A new category arrives empty, so it shows as missing the next time the period uses it.
7. **Movement types** (أنواع الحركة): Expenses, Issued documents, Credit notes.

"Missing" means a required row that the selected period needs and that has no code. This is the server's missing-cards read (MUT-1164), so the portal never works it out itself. Optional per-customer rows are never missing: Any customer covers them.

### Where it lives

| Role | Surface | Entry |
|---|---|---|
| Accountant | `/client-books/:profileId` (ClientBookPage), side pane | A, C: a row in the Downloads box (after Excel report, Receipts, VAT detailed). B: an Export view in the client book's `SegmentedControl` |
| Owner | Sharing page › "Download a period" (DownloadPeriodRow) | A, C: the same row under the two download buttons. B: an "Accounting export" section in the business profile's settings page (`/p/<work>/profiles/<id>`) |
| Both | personal profile | no row, no tab, no section. The server answers 404 anyway |

Deep links (so the refusal and a later notification can land on a row): C uses `?export=cards` (the missing-cards drawer) and `?export=cards&card=<id>` (the full map, scrolled and focused on that row). A uses `?export=1&card=<id>`. B uses `?view=export&card=<id>`. A drawer opens from a URL key, never as a page, as on the rest of the portal.

### Format slot (built to grow)

The format is a list of entries, each of which declares its **period kind** (`month-or-vat` or `year`), its **options** (Excel: template), and whether it **needs the card map**. The UI renders whatever the list holds:
- חשבשבת file (movein), first and the default.
- חשבשבת Excel when MUT-1629 ships, with the template switch under it. It defaults from the business type (company: double; עוסק מורשה or פטור: one-sided), and the accountant's override is saved with the card map.
- רווחית: another entry once its spike settles, with no UI change.
- חיסולית · 6111 (pending Basel): period kind `year`, so the period picker switches to years. It needs 6111 codes rather than cards, so its refusal lists unmapped ledger accounts instead (MUT-1280). It only appears for profiles with books open.

A format that isn't built yet is never listed. There is no "coming soon".

### Period

Whole months or the client's VAT period. The default is the client's **latest ended VAT period** (two months for a bi-monthly dealer, e.g. أيلول–تشرين الأول 2026), which is the export people need on the 15th. The options are that VAT period, its two single months, and the previous VAT period. The owner's row reuses DownloadPeriodRow's From / To month selects.

### File name

`<clientNumber>-hashavshevet-<yyyy-mm[-mm]>.zip` (Excel: `…-one-sided-….xls` / `…-double-….xls`). The client number (MUT-1407) leads, and it is left out when the accountant hasn't set one and on the owner's export. In A and C the name shows as a muted mono line under the row, because that is how the accountant recognises the file in their Downloads folder.

## 2. Journey

- **First time (accountant, once per client).** A client's VAT is due. The accountant opens the client's book from the desk and sees "Accounting export" in Downloads, saying "18 cards missing" (C). They press it, and a drawer lists the cards grouped. They type their own codes from their client sheet in חשבשבת, then press Save and download. The zip lands, named with their client number. They import it in חשבשבת. Total: about 3 minutes, once.
- **The hundredth time (monthly).** They open the client and see Accounting export · `1042-hashavshevet-2026-09-10.zip`. One press. If the client added a category ("Hospitality") since last time, the row says "1 card missing", the press opens a drawer with just that card, and they type it and press Save and download. That's it.
- **Interrupted.** A phone call comes mid-mapping. Typed codes stay as a draft in the open drawer, and closing it keeps them for the session. A saves on every change. C and B save on the button. **Decision:** C also saves silently when the drawer closes, if anything changed (Survives interruptions), so a closed drawer never loses typed codes. Coming back to the client later shows the same missing count.
- **Several clients in a row.** Each client keeps its own format and template, so the accountant never re-picks.
- **Owner.** The owner is rarely the one who maps. They download the export from Sharing for an accountant who asked for "the חשבשבת file". If cards are missing, they see the same list. They can fill it in (MUT-1164 lets owners edit), but most will forward the request instead. See Open question 2.
- **Annual (חיסולית, later).** In spring: the same row, the format switched to חיסולית · 6111, and the period becomes a year.

## 3. Flows

### F1. Export, everything mapped (C)
1. The Downloads box shows Accounting export, its format select (remembered), and the file name.
2. Press Download. The button presses (scale .97) and the file streams, the same post-a-ticket pattern as PeriodDownloads.
3. The sub-line becomes "Downloaded". `accounting_export_downloaded {surface, format}`.

### F2. Export with missing cards (C)
1. Before pressing anything, the row's sub-line reads "3 cards missing" (`--error`) and the button reads "Add cards" (butter, warning tone, not error: nothing failed yet).
2. Press. `accounting_export_refused {surface, format, missing_count: 3}`. A drawer rises from the inline end, titled "3 cards missing", with the client, the period and the format as its sub-line. It shows only the missing rows, grouped, the first input focused, each input outlined `--error` until filled.
3. Typing updates the title live ("2 cards missing"… then "Cards"). Filled rows stay in the list until saved, so nothing jumps.
4. Save and download saves (`card_map_saved {surface, changed_count}`), closes the drawer back to the row, and downloads (F1 step 3).
5. If the person presses while some are still empty, the server refuses again, the drawer stays, and the remaining rows keep their outline. There is never a fallback card.

### F3. Edit the full map (all alternatives)
C: "All cards ›" under the row (or in the missing drawer's footer) opens the whole map in the drawer, with Save. A: it is the lower half of the export drawer. B: it is the Export view's table, with All / Missing filters and a sticky Save bar showing the unsaved count.

### F4. Change format or template
The format select or radio changes the file name and the missing count at once, because Excel and movein need the same cards and חיסולית needs other codes. The template segment (One-sided / Double) appears only under חשבשבת Excel, preselected from the business type. Both are saved per client when changed, with no Save needed.

### Edges

| Case | What happens |
|---|---|
| Personal profile | no row, no tab, no section (both roles) |
| Flag `ACCOUNTING_EXPORT` off, or the server answers 404 | nothing rendered, as DownloadPeriodRow does today |
| Period with no expenses or documents | the row says "Nothing in this period", the button is off, and the missing count is 0 (a period needs no cards when it has no lines) |
| Server unreachable or 5xx | the sub-line "Couldn't download" (`--error`), the button becomes "Try again", and the drawer's typed codes are kept |
| Stream refused after the post (`#download-error=`) | MUT-578's existing path: the row's sub-line carries the refusal |
| Rate-limited | the existing `errors.rate` line |
| Accountant grant revoked mid-session | the existing "no longer shared" page (ClientBookPage's 404 path) |
| Foreign-currency expense without a conversion | not a card problem: listed in the report file inside the zip (MUT-1165), and the export still downloads |
| Two people editing the map (owner and accountant) | last write wins per row. The audit (MUT-1164) records who. A save that hits a row changed since it was read refreshes that row and keeps the other edits |
| Read-only accountant (no write grant) | can export. The map is read-only: inputs are shown as text, and "Add cards" is replaced by the missing list with no inputs (pending: does a read-only grant edit the map? MUT-1164 says an active grant edits) |
| 375 px | the side pane stacks above the entries, the drawer fills the screen, the row's button wraps under its text, and the card inputs keep 120 px |
| Keyboard / screen reader | the drawer is a dialog named by its title. Each input's name is the card's name ("Hospitality"). The missing count is a `role="status"` live line. Enter in the last input runs Save and download |

## 4. State inventory

### Export row (C) / entry row (A)

| State | Sub-line | Button |
|---|---|---|
| loading (missing read pending) | skeleton line | off |
| ready | file name (mono, LTR) | Download |
| missing n | "n cards missing" (`--error`) | Add cards (warning tone) |
| empty period | Nothing in this period | off |
| downloading | file name | busy (spinner in the button, no layout shift) |
| downloaded | Downloaded | Download |
| error | Couldn't download | Try again |
| rate-limited / stream refused | existing lines | Download |
| hidden | personal profile, flag off, 404 | none |

### Missing-cards drawer (C)
open (n missing, first input focused) · typing (live count) · all filled (title "Cards") · saving (button busy) · saved and downloaded (closes, toast "Downloaded") · refused again (stays, outlines) · error (banner "Couldn't download" + Try again, codes kept) · read-only (list without inputs).

### Full map drawer (C) / map in A / map table in B
loading (skeleton rows) · ready · dirty (B: save bar with count; C: Save enabled) · saving · saved (toast "Cards saved", the saved rows tinted `--accent-subtle` for 1.2 s, the existing saved-row flash) · error on save (banner, edits kept) · a row deep-linked (`card=`): scrolled to, focused and flashed · read-only.

### Telemetry

| Event | When | Props |
|---|---|---|
| `accounting_export_downloaded` | the file's post went to the stream | `surface` (`client_books` \| `owner_period`), `format` (`hashavshevet_file` \| `hashavshevet_excel` \| later `rivhit`, `hisulit`) |
| `accounting_export_refused` | Download/Add cards pressed with missing cards | `surface`, `format`, `missing_count` |
| `card_map_saved` | a save that changed at least one row (explicit, or silent on close) | `surface`, `changed_count` |

Never amounts, vendors, customer names, card codes or movement codes. The wireframe's log line shows exactly these.

## 5. Copy deck

Minimal: no explainer lines. Program names are never translated.

| Key | ar | en | he |
|---|---|---|---|
| exportTitle | تصدير للمحاسبة | Accounting export | ייצוא להנהלת חשבונות |
| format | الصيغة | Format | פורמט |
| fmtFile | חשבשבת · ملف | חשבשבת file | חשבשבת · קובץ |
| fmtExcel | חשבשבת · Excel | חשבשבת Excel | חשבשבת · Excel |
| fmtRivhit (later) | רווחית | רווחית | רווחית |
| fmtHisul (later) | חיסולית · 6111 | חיסולית · 6111 | חיסולית · 6111 |
| tplSingle | أحادي | One-sided | חד צדדית |
| tplDouble | مزدوج | Double | כפולה |
| period | الفترة | Period | תקופה |
| download | تنزيل | Download | הורדה |
| downloaded | نُزِّل الملف | Downloaded | הקובץ ירד |
| nothing | لا شيء في هذه الفترة | Nothing in this period | אין רשומות בתקופה |
| errDl | تعذّر التنزيل | Couldn't download | ההורדה נכשלה |
| retry | حاول مجددًا | Try again | נסו שוב |
| missing (1) | تنقص بطاقة واحدة | 1 card missing | חסר כרטיס אחד |
| missing (2) | تنقص بطاقتان | 2 cards missing | חסרים 2 כרטיסים |
| missing (3–10) | تنقص {n} بطاقات | {n} cards missing | חסרים {n} כרטיסים |
| missing (11+) | تنقص {n} بطاقة | {n} cards missing | חסרים {n} כרטיסים |
| complete | أكمل البطاقات | Add cards | השלמת כרטיסים |
| cards | البطاقات | Cards | כרטיסים |
| allCards | كل البطاقات | All cards | כל הכרטיסים |
| cardNo | رقم البطاقة | Card no. | מס׳ כרטיס |
| save | حفظ | Save | שמירה |
| saveDl | حفظ وتنزيل | Save and download | שמירה והורדה |
| saved | حُفظت البطاقات | Cards saved | הכרטיסים נשמרו |
| unsaved (B) | تعديلات غير محفوظة | Unsaved changes | שינויים שלא נשמרו |
| filterAll (B) | الكل | All | הכול |
| filterMissing (B) | الناقصة | Missing | חסרים |
| show (B) | اعرضها | Show | הצגה |
| optional | اختياري | Optional | רשות |
| addCust | بطاقة لزبون | Card for a customer | כרטיס ללקוח |
| exportTab (B) | تصدير | Export | ייצוא |
| gIncome | الدخل | Income | הכנסות |
| inc{rate} | دخل {rate}% | Income {rate}% | הכנסות {rate}% |
| gVat | ضريبة القيمة المضافة | VAT | מע״מ |
| vatOut | ضريبة المخرجات | Output VAT | מע״מ עסקאות |
| vatIn | ضريبة المدخلات | Input VAT | מע״מ תשומות |
| gMoney | الصندوق والبنك | Cash and bank | קופה ובנק |
| cash | الصندوق | Cash | קופה |
| bank | البنك | Bank | בנק |
| gPay | الدفعات | Payments | תשלומים |
| sup | الموردون | Suppliers | ספקים |
| gCust | الزبائن | Customers | לקוחות |
| custGen | زبون عام | Any customer | לקוח כללי |
| gCat | فئات المصروفات | Expense categories | קטגוריות הוצאות |
| gMove | أنواع الحركة | Movement types | סוגי תנועה |
| mvExp | المصروفات | Expenses | הוצאות |
| mvDoc | المستندات الصادرة | Issued documents | מסמכים שהופקו |
| mvCred | الإشعارات الدائنة | Credit notes | הודעות זיכוי |

Category names come from the profile's own categories. Months use Levantine names through `getLocale` (أيلول، تشرين الأول). Codes are LTR in Plex Mono. People's names take `dir="auto"`.

## 6. The three alternatives

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A · One drawer** | A row under Downloads opens one drawer: period, format and Download on top, the whole card map below, autosaved. The refusal lists the missing cards above the button, and each one jumps to and focuses its row lower down. | one place for everything | every monthly export scrolls past a 20-row map it doesn't need; the refusal and the fix are a long scroll apart at 375 px | Morning (cards in settings), moved next to the button |
| **B · A place of its own** | An Export view in the client book (owner: a business-profile settings section) with an export bar and the map as a table: All / Missing filters, state badges, a sticky Save bar. A refusal is a banner with Show, which filters to the missing rows. | first-time bulk mapping, scanning 20+ codes | a new tab for a one-press monthly job; the export sits away from the period's other downloads; the owner gets a different home (settings) than the period download | Dext / Xero account-code tables |
| **C · Export first** ★ | A fourth row in the period's Downloads, format remembered. All mapped: one press. Missing: the row says so before the press, and the button opens a drawer with only the missing cards; Save and download finishes in one step. The full map is one level in ("All cards"). | the hundredth month; the fix is right at the moment of need | bulk re-editing is one tap deeper; a first-time client shows an 18-row "missing" drawer (that is the setup, done at the moment it matters) | Xero (block and list before generating), iCount (format remembered per client) |

### Recommendation: C

The /apple-design principle is **Simplicity, not minimalism: "show the common path first, advanced options one level deeper."** The common path is the monthly export with a complete map, and C makes it one press in the place the accountant already downloads that period's Excel and receipts. That is also **Familiarity**: it lives with the other period downloads and behaves like them. The rare path (a new category, a first-time client) shows up only when it is real and is fixed in place, warned before the press rather than after ("Feedback: warn before problems, validate inline"). The drawer comes from the row and goes back to it (**Spatial consistency**). Human-usable principles: *Starts where they already are* (the Downloads box on the client book), *Nothing to set up* (no setup screen; cards are asked for only when a period needs them), and *Fewest decisions* (format, template and period default sensibly; Save and download is one press).

B's table is worth keeping inside C's "All cards" drawer for desktop. At ≥ 1100 px the full-map drawer can use `Drawer size="document"` (760 px) with B's All / Missing filter. That is a refinement for after the pick, not a fourth alternative.

## 7. Decisions

1. **Missing cards are shown before the press (C), not only as a refusal after it.** The missing-cards read exists (MUT-1164), so the server's 422 becomes a safety net. Principle: warn before problems (apple-design feedback). Source: Xero; Morning's reviews complain about finding unmapped items after import.
2. **No fallback card, ever.** The rows stay outlined until filled (Basel, 2026-12-03). Source: avoid Hubdoc's suspense account.
3. **Codes are typed, never suggested.** The accountant owns them (research §5.4). No guessed defaults, no "typical" codes.
4. **The format and template are remembered per client**, with no Save button for them. Principle: fewest decisions. Source: iCount.
5. **The template default follows the business type**, shown preselected with no explanation. The accountant can override it with one tap (MUT-1629).
6. **The VAT period is the default period.** The 15th is the moment that matters (research §1).
7. **Formats not yet built aren't listed.** Calm and minimal copy: no "coming soon".
8. **Same parts for both roles.** The owner's export is the same row in Sharing's "Download a period". Only `surface` and the file name (no client number) differ.
9. **No icons or illustrations needed.** The row is text plus a button, like the existing download rows, so the moments-designer gets no placeholders from this epic beyond (optionally) the drawer-from-row spring, which the Drawer already has.

## 8. Open questions (for the planner / Basel)

1. **Arabic term for card.** Bare بطاقة here vs the glossary's بطاقة الحساب (ledger card). Proposed: بطاقة in this feature, never بطاقة الحساب. Glossary owner to confirm.
2. **Owner's refusal.** The owner rarely knows the accountant's card codes. Should the owner's missing state offer only the list (as in the wireframe), or also a "send to my accountant" action? That would be new scope, a notification to the accountant with a deep link to `?export=cards`. Not drawn.
3. **Read-only accountant grant.** Can they edit the map? MUT-1164 says "an accountant with an active grant" edits, so the wireframe assumes yes.
4. **חיסולית** (pending Basel): yearly, 6111 codes from the ledger, and only on profiles with books open. The format slot is ready for it (the wireframe's "Later formats" switch shows it).

## 9. Conflicts with standing rules

- **Desktop + phone surfaces rule:** waived. The epic is portal-only by Basel's decision (MUT-1162 Scope out: Phone). Nothing else conflicts.
- **Minimal copy:** none of the alternatives has explainer text. The file-name line is data (what lands in Downloads), not an explanation.
- **No placeholder icons:** none are used. No icon slot is needed.
- **Telemetry:** the three events carry only `surface`, `format` and counts.
