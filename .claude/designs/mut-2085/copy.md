# MUT-2092 Copy for the Home Add lane and business Home (ar / en / he)

**Draft, 2026-12-17. Nothing here is approved until Basel approves it on the Review Desk.** Layout A, "Lane and page". Source: `ux.md` §7, changed where the glossary or a newer decision required it (list in section 6). No locale files: each screen ticket (MUT-2090, 2135, 2145, 2146, 2164, 2165, 2166) adds its own keys from this table, so nothing unused ships.

Passes: Arabic through `arabic-copy-pass` (UI row, MSA, checker `arabic_deslop.py --digits western`: 22 strings, 8/8 clean). English through `/slopmonster` (5/5, checker only). Second-model pass: **not completed** (no rival CLI run). Hebrew: checked against shipped `he.json`, the phone ARBs and the glossary; **no native read yet** (MUT-689). Hebrew follows D15 (action nouns, plural address, never אתה/את).

Placeholders: `{d}` and `{a}` are dates from the locale formatter without a year ("10 December", «10 كانون الأول», «10 בדצמבר»; Levantine months). `{n}` and `{count}` are numbers. Account names are written as the product writes them everywhere: "Visa •••• 4821" (`accountName()`, digits in an LTR run), never "Visa 4821".

## 1. Lane

| Key | en | ar | he | Status |
|---|---|---|---|---|
| issue.title | Issue document | إصدار مستند | הפקת מסמך | exists |
| issue.why | A quote, invoice or receipt for a customer | عرض سعر أو فاتورة أو إيصال لزبون | הצעת מחיר, חשבונית או קבלה ללקוח | new |
| record.noDocument | Record without document | تسجيل بلا مستند | רישום ללא מסמך | MUT-2132 |
| receipt.title | Add receipt | إضافة إيصال | הוספת קבלה | exists |
| receipt.why | A receipt or invoice from a supplier | إيصال أو فاتورة من مورّد | קבלה או חשבונית מספק | new |
| receipt.drop | Drop documents here | أفلت المستندات هنا | גררו מסמכים לכאן | exists |
| receipt.choose / photo | Choose file / Take a photo | اختيار ملف / التقاط صورة | בחירת קובץ / צילום תמונה | exists |
| statement.title | Add statement | إضافة كشف حساب | הוספת דף חשבון | ar changed |
| statement.why | From your bank or card company | من البنك أو شركة البطاقة | מהבנק או מחברת האשראי | new |
| statement.add (row button) | Add | إضافة | הוספה | exists (`home.add.title`) |
| income.title | Add income | إضافة دخل | הוספת הכנסה | exists |
| income.why | Cash or a bank transfer from a customer | نقد أو تحويل بنكي من زبون | מזומן או העברה בנקאית מלקוח | **changed** (1) |

## 2. Statement rows

One line per account, in the server's order. **A statement is Late only once 5 full days have passed after its expected day.** Days 0 to 5 print the plain Due line. The expected day is the person's own, or learned from confirmed uploads in two different months, else the 1st; no string says how it was found, and none says Late for any other case.

| State (server) | Line (en) | ar | he |
|---|---|---|---|
| LATE (day 6 after, and later) | Due {d} + chip Late | موعده {d} + متأخر | מועד: {d} + באיחור |
| DUE, 1 to 5 days past | Due {d} (no chip) | موعده {d} | מועד: {d} |
| DUE, today | Due today | موعده اليوم | מועד: היום |
| DUE, later; no statement yet | Next {d} | التالي {d} | הבא: {d} |
| TO_CONFIRM | To review | للمراجعة | לבדיקה |
| ADDED | Added {a} · Next {d} | أُضيف {a} · التالي {d} | נוסף ב-{a} · הבא: {d} |

| Key | en | ar | he | Status |
|---|---|---|---|---|
| statement.next | Next {d} | التالي {d} | הבא: {d} | new |
| statement.added | Added {a} · Next {d} | أُضيف {a} · التالي {d} | נוסף ב-{a} · הבא: {d} | new |
| statement.due / dueToday | Due {d} / Due today | موعده {d} / موعده اليوم | מועד: {d} / מועד: היום | new |
| statement.late | Late | متأخر | באיחור | exists (`overdue.late`) |
| statement.day | Statement day of the month | يوم كشف الحساب في الشهر | יום דף החשבון בחודש | **ar changed** (2) |
| statement.auto | Automatic · {n} | تلقائي · {n} | אוטומטי · {n} | new |

Screen-reader label of a row (portal `aria-label`, phone `Semantics`): `{account}, {state words}, {line}`, the same strings as the visible line, nothing added. The bullets are read as the platform reads them; "ending in" is a new word and is not used.

| State | en | ar | he |
|---|---|---|---|
| Late | Visa •••• 4821, Late, Due 10 December | Visa •••• 4821، متأخر، موعده 10 كانون الأول | Visa •••• 4821, באיחור, מועד: 10 בדצמבר |
| Due, day passed | Visa •••• 4821, Due 12 December | Visa •••• 4821، موعده 12 كانون الأول | Visa •••• 4821, מועד: 12 בדצמבר |
| Due today | Visa •••• 4821, Due today | Visa •••• 4821، موعده اليوم | Visa •••• 4821, מועד: היום |
| Next | Visa •••• 4821, Next 1 January | Visa •••• 4821، التالي 1 كانون الثاني | Visa •••• 4821, הבא: 1 בינואר |
| To review | Visa •••• 4821, To review | Visa •••• 4821، للمراجعة | Visa •••• 4821, לבדיקה |
| Added | Visa •••• 4821, Added 3 December, Next 3 January | Visa •••• 4821، أُضيف 3 كانون الأول، التالي 3 كانون الثاني | Visa •••• 4821, נוסף ב-3 בדצמבר, הבא: 3 בינואר |
| Add button | Add statement, Visa •••• 4821 | إضافة كشف حساب، Visa •••• 4821 | הוספת דף חשבון, Visa •••• 4821 |
| Day grid group | Statement day of the month | يوم كشف الحساب في الشهر | יום דף החשבון בחודש |

An account with no name reads "Card •••• 4821" / «بطاقة •••• 4821» / «כרטיס •••• 4821» (glossary: card).

## 3. Needs you and To review

A group is never called a bare "To review" on Home.

| Key | en | ar | he | Status |
|---|---|---|---|---|
| needs.title | Needs you | يحتاجك | לטיפולך | glossary |
| needs.clear | Nothing needs you right now | لا شيء بانتظارك الآن | אין כרגע דבר הדורש טיפול | exists |
| review.expenses | Expenses to review | مصاريف للمراجعة | הוצאות לבדיקה | new |
| review.income | Income to review | دخل للمراجعة | הכנסות לבדיקה | new |
| review.unknown | Income or expense? | دخل أم مصروف؟ | הכנסה או הוצאה? | exists |
| review.statements | Statements to review | كشوف الحساب للمراجعة | דפי חשבון לבדיקה | **ar changed** (2) |
| overdue.title | Customers overdue | زبائن متأخرون في الدفع | לקוחות באיחור | en changed (glossary: customer, not client) |
| showAll | Show all | عرض الكل | הצגת הכל | glossary; replaces "See all"; he was הצגת הכול |
| failed / retry | Couldn't load / Try again | تعذّر التحميل / حاول مجددًا | לא ניתן לטעון / נסו שוב | exists |

Rows under Statements to review (ICU):

| Key | en | ar | he |
|---|---|---|---|
| rows | one `{n} row`, other `{n} rows` | zero «لا أسطر», one «سطر واحد», two «سطران», few «{n} أسطر», many «{n} سطرًا», other «{n} سطر» | one «שורה אחת», two «שתי שורות», other «{n} שורות» |

Same forms as the shipped `rowsToReview` (the Arabic word is أسطر, as shipped). Review-group counts are a bare number beside the name, so they need no plural.

## 4. Recent and month

| Key | en | ar | he | Status |
|---|---|---|---|---|
| recent.documents | Recent documents | آخر المستندات | מסמכים אחרונים | new |
| recent.customers | Recent customers | آخر الزبائن | לקוחות אחרונים | new |
| recent.fromSupplier | From a supplier | من مورّد | מספק | new. Not "Received": Received means money in |
| month.title | This month | هذا الشهر | החודש הזה | exists |
| month.private | Hidden so people near you don't see it | مخفي كي لا يراه من بجانبك | מוסתר כדי שאנשים לידכם לא יראו | new; he is Basel's; ADR-641 |
| month.show / hide | Show / Hide | إظهار / إخفاء | הצגה / הסתרה | exists |

## 5. The seven phone "To review" places (`code-survey-phone.md` §3)

The rule: a place that names a list says what is in it; a chip or outcome that sits on an item already named stays a short status. Same words as the portal's groups, so one concept has one name.

| # | Place (ARB key) | Meaning | en | ar | he |
|---|---|---|---|---|---|
| 1 | Capture top bar (`reviewTitle`, `a11yReviewButton`) | the whole mixed inbox | To review (stays: it is the page that lists the groups by name) | للمراجعة | לבדיקה |
| 2 | Expenses row (`expensesViewToReview`) | expense scans | Expenses to review | مصاريف للمراجعة | הוצאות לבדיקה |
| 3 | Receipts page title (`expensesViewToReview`) | expense scans | Expenses to review | مصاريف للمراجعة | הוצאות לבדיקה |
| 4 | Receipt row chip (`receiptsStatusToReview`) | this receipt | To review (status, stays) | للمراجعة | לבדיקה |
| 5 | Invoices segment (`invoiceInboxSegmentToReview*`) | income documents | Income to review · {count} | دخل للمراجعة · {count} | הכנסות לבדיקה · {count} |
| 6 | Invoice copy chip (`invoiceCopiesOutcomeToReview`) | this copy | To review (status, stays) | للمراجعة | לבדיקה |
| 7 | Emailed receipt outcome (`emailInOutcomeToReview`) | this email | To review (status, stays) | للمراجعة | לבדיקה |

- Places 2 and 3 are two keys, not one shared key. Place 5's bare form (`...Bare`) is the same words without the count.
- "Back to To review" sentences (receipt_email_strip, receipt_viewer_screen) stay.
- `a11yReceiptsButton` (VoiceOver only): "Receipts, {count} to review" stays. `a11yReviewButton` stays "To review, {count}".
- Hebrew collision: `receiptReviewCheck` («לבדיקה» on a field mark) becomes **«לאימות»** so it no longer equals the list name. Needs a native read.
- `statementStripToReview` already names what it is; its Arabic «كشف للمراجعة» becomes «كشف حساب للمراجعة · …» (glossary: كشف alone is replaced).

## 6. What changed from `ux.md` §7, and why

1. **income.why.** "Cash or a transfer you received" put "received" in a string: the glossary's *Collected* row replaces "Received" for money in on a business profile, and the lint reports it. The new line names the source instead and uses the glossary's Bank transfer (تحويل بنكي / העברה בנקאית).
2. **كشف alone.** The glossary replaces «كشف» without «حساب». `statement.day` and `review.statements` now say «كشف الحساب» / «كشوف الحساب» (the glossary's plural).
3. **Accounts** are written "Visa •••• 4821" in every label (newer decision).
4. **Late** only from day 6 after the expected day; the expected day and days 1 to 5 use the plain Due line (Basel, 2026-12-17: "late after 5 days still due"). The row and screen-reader tables above encode it; no string mentions learning or a day count.
5. **Show all, Hebrew.** The glossary says הצגת הכל; `home.seeAll` ships הצגת הכול. The glossary wins; the screen ticket changes the shipped string.
6. **Plurals** for rows (ICU, all Arabic forms; Hebrew one, two, other).
7. **Phone places** and the Hebrew collision (section 5) are new; the deck did not cover them.

Kept on purpose: «زبائن متأخرون في الدفع» (shipped; the tail tells it apart from a late statement), the glossary's «موعد» family for Due (the statement's "due" is an expected day, so «موعده» not «موعد الدفع»), and «آخر» in the recent lines (the glossary's «الأخيرة» is the bare adjective; both rows are added to the glossary).

## 7. For Basel

Approve on the Review Desk. Three calls are his: (a) income.why naming a customer, (b) the Hebrew «לאימות», (c) place 1 keeping the bare "To review" for the mixed inbox.
