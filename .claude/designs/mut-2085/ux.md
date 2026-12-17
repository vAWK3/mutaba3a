# MUT-2085 + MUT-2131 One business Home: UX, IA and flows

ux-architect (epic-ops), 2026-12-17, ticket MUT-2144. Inputs: `shape.md`, `research.md`, `code-survey-*.md`, `plan.md`, `../mut-2041/ux.md` (phone Home, A shipped), `plan/mut-2132:.claude/designs/mut-2132/ux.md` (layout A, settled by MUT-2140), `DESIGN.md`, `docs/i18n/glossary.md`.
Wireframes: `wireframes.html` (A/B/C; desktop 1280, phone browser 375, phone app; ar/en/he; light/dark; 21 states; hidden/opening/shown; reduced motion; motion study at the foot).

**Status: waiting for Basel's pick. Recommended: A · Lane and page.**

Fixed before this pass: one filled button, Issue document, with Record without document as text beside it (MUT-2140, A); no type chips and no next step on Home; a cadence per account and Late as the lane's only status mark; figures behind a reveal with one privacy line; phone Home keeps its MUT-2041 order.

---

## 1. Information architecture

| Object | en | ar | he | Note |
|---|---|---|---|---|
| Main action | Issue document | إصدار مستند | הפקת מסמך | MUT-2140 |
| Beside it | Record without document | تسجيل بلا مستند | רישום ללא מסמך | MUT-2140; replaces Add income where the business issues here |
| Receipt | Add receipt | إضافة إيصال | הוספת קבלה | today's button says Add document (Q2) |
| Statement | Add statement | إضافة كشف حساب | הוספת דף חשבון | one row per live account; ar ships bare «كشف», which the glossary retires |
| What waits | Needs you | يحتاجك | לטיפולך | glossary row `needs-you` and the phone; replaces "Waiting for you" |
| Review groups | Expenses to review · Income to review · Income or expense? · Statements to review | مصاريف للمراجعة · دخل للمراجعة · دخل أم مصروف؟ · كشوف للمراجعة | הוצאות לבדיקה · הכנסות לבדיקה · הכנסה או הוצאה? · דפי חשבון לבדיקה | never a bare "To review" |
| Recent lists | Recent documents · Recent customers | آخر المستندات · آخر الزبائن | מסמכים אחרונים · לקוחות אחרונים | glossary: Recent, not Latest |
| Figures | This month: Income, Expenses | هذا الشهر: الدخل، المصاريف | החודש הזה: הכנסות, הוצאות | |

**Where things go**

| From Home | To |
|---|---|
| Issue document | the MUT-2132 issue drawer (customer step first), `from: home` |
| Record without document / Add income | the Add income drawer |
| Receipt: drop, choose, photo | today's upload; the file appears first under Expenses to review as Reading… |
| Add on an account | the statement upload with that account chosen |
| Account row | the day opens in the row |
| Account waiting for confirm, or its Needs you row | that statement's review |
| Review group: Show all / a row | `/review?view=expenses`, `income`, `unknown` (new), `statements` (new) / the item |
| Other groups | their pages, as today |
| Recent document | issued: the document page, where its next step is in the bottom bar. From a supplier: the expense |
| Recent customer | the customer's page |
| A figure, once shown | Income or Expenses, this month |

**Leaves the business Home:** the "Documents & to-dos / In & out" switch. The reveal answers the same question, and the switch is a second door to always-visible totals. `?view=in-out` keeps working (Q3). Personal profiles keep the switch.

**Stays above the page, as today:** one-time notices, accountant requests, the check-in offer, Get started.

**The ✦ corner (MUT-1935): leave it exactly as it is.** It is closed by default, so nothing shows twice; it is the same menu on every page, and hiding tiles only on Home would move things people have learned (Familiarity). Home's actions and the tiles call the same starters. Cheques, Invoice and Allocation number stay in ✦ only.

---

## 2. Journey

| Moment | Surface | What happens |
|---|---|---|
| A butcher orders | portal | Home → Issue document → «ملحمة الأخوين» → lines. The action is in the first frame, without scrolling |
| Feed invoice arrives | desktop / phone | drop it on the page, or Take a photo. It lands under Expenses to review, with what is missing |
| The card's day has passed | portal, evening | Mastercard 7730 says Late · Due 10 December → Add → the account is already chosen → file → Needs you: Statements to review |
| "How is the month going?" | portal, alone | Show → two figures per side → Hide, or just leave the page |
| A butcher sits down beside him | portal | nothing to hide: the page opened covered. If shown, Hide takes 150 ms; switching window hides at once |
| First day | portal | Issue, Receipt, Statement and Get started. No empty boxes |
| Hundredth day | portal | the eye goes to the only rose mark, then to Needs you |

---

## 3. Flows and edges

### 3.1 Who gets which lane

| Profile / person | Leads (the one filled button) | Then | Figures | Recent |
|---|---|---|---|---|
| Business that issues here | Issue document + Record without document | Receipt, Statements | yes | documents, customers |
| Issues in another system | Add income | Receipt, Statements; To attach under Needs you | yes | supplier documents, customers |
| Staff without issuing rights | Add income | Receipt, Statements | if they read income | both |
| Staff who can't read income (submitter) | Receipt | nothing more | none, not even covered | supplier documents only |
| Signed out, on this device | Receipt | Add income | yes, from the device | customers |
| Personal | Receipt | Statements, Add income | none | none |

### 3.2 Statements
States come from the server (MUT-2088); the row only prints them.

| State | Line | Button |
|---|---|---|
| ADDED | Added 3 December · Next 3 January | none |
| DUE, later | Next 1 January | Add (outlined) |
| DUE, today | Due today | Add (tonal) |
| DUE, 1 to 4 days past | Due 10 December, no mark | Add (tonal) |
| LATE, from the 5th day after | Due 10 December, with **Late** | Add (tonal) |
| TO_CONFIRM | To review | none; the row opens the statement |

- An account that never had a statement is DUE, never Late. No account at all: one Add statement with Choose file and no date.
- **The day:** press the account row and it opens in place: Automatic · 10, then 1 to 28. One press saves, the row closes, the line changes. Automatic returns to the learned day. The same control sits in the account's own drawer. Nobody is asked to set it.
- Order as the server sends it: late, to confirm, due, added. Desktop shows three, then Show all. On a phone only the accounts that need something show, else the nearest next day; Show all opens the rest.
- Statement to confirm: Needs you carries the work; the lane row only says where it is. One button, one place.
- Schedule fails: the section falls back to one Add statement without dates. Statements off: the section isn't there.

### 3.3 Receipts
The drop zone stands in the lane on desktop, and the whole page also accepts a file. The format line (PDF, JPEG or PNG, up to 10 MB) shows only while a file is over the page or when one is refused; today it is always on. On touch: Take a photo, with the file picker behind the same sheet.

### 3.4 Needs you
Two boxes, so seven kinds of waiting read as two things:
1. **To review**, by what it is: expenses, income, income or expense?, statements. Each: name · count, Show all, the newest two with the first missing word (existing `review.chip.*`) and the date. No amounts.
2. **Everything else**, one bare line each with a count: Customers overdue, To issue (or To attach), Bills due, Needs receipt, Books check, the VAT period. Approvals, month close and invoices to review join this box under their existing conditions.

Groups with nothing are not drawn. Nothing at all: "Nothing needs you right now".

### 3.5 Figures: show and hide
1. Home opens covered, always. The covers are plain bars of one fixed size: no real digits in the page, the cache, or the screen reader's text.
2. Show (or a press on a cover) fetches the month, then lifts the covers in reading order: income, then expenses; the main currency, then the next. Never summed.
3. Each figure is now a link to its page.
4. It hides on Hide, Escape, leaving Home, changing profile, the window or app going to the background, or lock. No timer (Q4).
5. Focus stays on the button; it carries `aria-expanded` and changes its word. Figures are not announced by themselves: someone may be listening.

| Edge | What shows |
|---|---|
| The fetch takes longer than 400 ms | covers pulse |
| It fails | covers gone, "Couldn't load · Try again" in their place |
| Nothing this month | ₪0.00, after Show |
| No income or expense ever | no figures section |
| One currency | one line per side |
| Offline (phone app) | only what is in memory; else "Offline" in their place |
| Pressed again halfway | turns back from where it is |

### 3.6 Motion (existing tokens only; playable at the foot of the page)

| | Full | Reduced |
|---|---|---|
| Press | scale .96, 120 ms, on press | opacity |
| Show | each cover fades 150; its figure rises 14 px on the spring, 350; 50 ms apart; eye to eye-off and privacy line fade 150. 500 ms in all | one cross-fade, 150, all together |
| Hide by hand | everything fades together, 150, then the digits leave the page. Faster than showing, because someone just walked up | same |
| Hide by leaving | 0 ms | 0 ms |

The figures do not count up: a number on its way is a wrong number. Phone app: one light haptic on the frame the first cover lifts, none on hide.
**For the builder:** under reduced motion the portal's `--duration-fade` is 0 (`theme.css:144`), so the cross-fade needs its own 150 ms, as `CountingAmount` does. The phone uses `MMotion.reduceMotionFade` (200).

### 3.7 Phone app (MUT-2041 A, order kept)
Needs you → Quick actions → **Statements** → **This month** → Documents → Accountant. Statement joins the Record sheet after Scan, naming the late account when there is one. Documents stays issued-only. Personal keeps its keypad. Going to the background hides at `app.dart:425` (`hidden`, `paused`).

### 3.8 Whole-page edges
Loading: actions are real from the first frame; lists are skeletons of their final size after 400 ms. One section failed: one row with Try again in its place. Second device: server truth on the next read. Undo: the day and the review actions keep theirs; nothing here asks "are you sure?".

---

## 4. State inventory

| Part | States (wireframe) |
|---|---|
| Lead | issue · add income (elsewhere, no rights) · receipt (personal, signed out, submitter) |
| Receipt | idle · file over the page (`drag`) · refused (existing words) · uploading (Reading… under Needs you) |
| Statements | none (`nostmt`) · due · added · late · to confirm · off · loading · day open |
| Needs you | busy · few · clear · absent (`new`) · loading |
| Recent | filled · supplier only · absent · loading · failed |
| Figures | hidden · opening · shown · failed · absent |
| Page | new + Get started · signed out · staff · personal · offline (app) · Record sheet (app) |

---

## 5. Analytics (contract first; never an amount, a name or a number)

| Event | When | Properties |
|---|---|---|
| `home_viewed` | Home opens | `surface`, `needs_count` (bucket), `late_statements` (bool) |
| `home_add_action` | an action starts | `action`: issue · record_without_document · income · receipt · statement; `due`: late · due · next · none |
| `statement_day_set` | a day is picked | `source_before`, `to`: chosen · automatic |
| `home_review_group_opened` | group or row | `group`, `via`: all · item |
| `home_document_opened` | a recent document | `direction`: issued · supplier |
| `home_customer_opened` | a recent customer | |
| `home_figures_revealed` | Show | `surface` |
| `home_figures_hidden` | hidden | `how`: button · escape · left_page · background · profile_change |

The figures events answer whether the moment is used. If nearly every visit reveals, ask again where the figures belong.

---

## 6. Copy deck (one deck for A, B and C; DRAFT until Basel approves)

Checked with `arabic_deslop.py`: two prompts, both kept (the date range dash and the shadda in «يُرسَل»). Second-model pass and Hebrew native read: not done.

| Key | en | ar | he | |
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
| statement.next | Next {d} | التالي {d} | הבא: {d} | new |
| statement.added | Added {a} · Next {d} | أُضيف {a} · التالي {d} | נוסף ב-{a} · הבא: {d} | new |
| statement.due / dueToday | Due {d} / Due today | موعده {d} / موعده اليوم | מועד: {d} / מועד: היום | new |
| statement.late | Late | متأخر | באיחור | exists |
| statement.day | Statement day of the month | يوم الكشف في الشهر | יום דף החשבון בחודש | new |
| statement.auto | Automatic · {n} | تلقائي · {n} | אוטומטי · {n} | new |
| income.title | Add income | إضافة دخل | הוספת הכנסה | exists |
| income.why | Cash or a transfer you received | نقد أو تحويل استلمته | מזומן או העברה שקיבלתם | new |
| needs.title | Needs you | يحتاجك | לטיפולך | glossary |
| needs.clear | Nothing needs you right now | لا شيء بانتظارك الآن | אין כרגע דבר הדורש טיפול | exists |
| review.expenses | Expenses to review | مصاريف للمراجعة | הוצאות לבדיקה | new |
| review.income | Income to review | دخل للمراجعة | הכנסות לבדיקה | new |
| review.unknown | Income or expense? | دخل أم مصروف؟ | הכנסה או הוצאה? | exists |
| review.statements | Statements to review | كشوف للمراجعة | דפי חשבון לבדיקה | new |
| rows | {n} rows | {n} سطر | {n} שורות | plural forms at the copy ticket |
| overdue.title | Customers overdue | زبائن متأخرون في الدفع | לקוחות באיחור | en changed |
| recent.documents / customers | Recent documents / Recent customers | آخر المستندات / آخر الزبائن | מסמכים אחרונים / לקוחות אחרונים | new |
| recent.fromSupplier | From a supplier | من مورّد | מספק | new |
| month.title | This month | هذا الشهر | החודש הזה | exists |
| month.private | Hidden so people near you don't see it | مخفي كي لا يراه من بجانبك | מוסתר כדי שאנשים לידכם לא יראו | new; he is Basel's |
| month.show / hide | Show / Hide | إظهار / إخفاء | הצגה / הסתרה | exists |
| showAll | Show all | عرض الكل | הצגת הכל | glossary; replaces See all |
| failed / retry | Couldn't load / Try again | تعذّر التحميل / حاول مجددًا | לא ניתן לטעון / נסו שוב | exists |
| other (B only) | Other | أخرى | אחר | new |

Issued / To issue / Bills due / Needs receipt / Books check and the missing-field words are the existing strings. Glossary rows to add: this-month, show / hide, statement-day, recent-documents, recent-customers, the four review names. "From a supplier" and not "Received": Received means money in this product.

---

## 7. Decisions

| # | Decision | Principle | Research |
|---|---|---|---|
| 1 | Actions lead, what waits is beside them, recent things below | Starts where they are; Wayfinding | QuickBooks: actions first, figures after |
| 2 | The button is the Issue section's title; its purpose line sits above it | Simplicity: a title plus the same words on the button says it twice | MUT-2140 A |
| 3 | Statements are rows inside one section, with the date as plain text | No clutter; status only when wrong | Dext opens with the account chosen; nobody we read shows a next day |
| 4 | Late and Due share one line; only the mark differs | Says only what's needed | |
| 5 | The day opens in the row | Proximity; Nothing to set up | Point: each card has its own day |
| 6 | Four named review groups, everything else as bare lines | Grouping; Direct labels | pilot comment 2 |
| 7 | Covers have one fixed size and no digits behind them | Responsibility (privacy) | Revolut's blur still shows the number's length |
| 8 | Space for the figures is reserved, so nothing moves on Show | Spatial consistency | |
| 9 | Hide is faster than show; leaving is instant | Purpose: hiding is the urgent one | |
| 10 | Recent documents are one list by date; a supplier's says so | Fewest decisions | server sends 5 + 5; the newest 5 show |
| 11 | Empty sections are not drawn | Calm | Xero's and QuickBooks' crowded dashboards |
| 12 | ✦ stays as it is | Familiarity | |

---

## 8. The three alternatives

| | **A · Lane and page (recommended)** | B · Cards and tabs | C · One list |
|---|---|---|---|
| Thesis | A standing lane to add things, beside the page that says what needs you | Equal doors across the top, the rest behind two tabbed panels; one screen | One list: what to add and when, then what waits |
| Figures | a band at the head of the page | a button in the page head that opens a small panel | a bar at the window's foot that rises |
| Best at | adding and seeing what waits at once; growing to more accounts | fitting one screen; three clear starts | dates lined up in one column; the simplest structure |
| Costs | tall lane with many accounts; on a phone the lane and the band come before what waits (about one screen) | an overdue customer can sit unseen behind Other; the panel covers the statements card; the Issue card is mostly empty | daily and monthly look alike again, the problem this epic opened with; no standing drop zone; one more floating object, and on a phone it sits over the list |
| Phone app | Statements and This month as two sections | late statements as Needs you cards; an eye in the header, where a third button crowds the title | quick actions become a list with the statement row |
| Learns from | Dext, QuickBooks | Xero; MUT-1360's tabs | Reminders |
| Build | smallest: today's two lanes, refitted | medium | largest |
| Later slot (MUT-2147) | foot of the lane | under the panels | foot of the side column |

**Why A.** It keeps each action in its own space, which is what the ticket asks for. Both the late account and the review groups are in the first desktop frame, with nothing behind a tab. The figures have one place that never moves. It groups and keeps rows bare, which is how Basel has picked before.

---

## 9. /apple-design findings

| Finding | Principle | Done |
|---|---|---|
| Opening figures would push the page down | Spatial consistency | space reserved in A |
| Show must be reversible mid-way | Interruptibility | transitions turn back from the current value |
| A bounce on figures would be showy | Behaviour over animation: overshoot only after a flick | spring without overshoot |
| B's panel grows from its button | Anchored origins | yes |
| C's bar animates height | Frame-level smoothness | mock only; a build would use transform |
| Privacy is the default, not a setting | Responsibility | yes |
| One filled control per page | Simplicity, hierarchy | yes, in every state |
| Chevrons on figures appear only once they are links | Feedback | yes |
| Colour never carries Late alone | Accessibility | word + colour |
| 44 px targets on touch; day grid too | Accessibility | yes; desktop account buttons are 36 |

---

## 10. Rules this design touches
- **No totals on Home:** holds in every first frame; the reveal is the 2026-12-17 exception. `DESIGN.md:141` and `home.yaml` `waiting` need the exception written in.
- **No explainer hints:** the privacy line is the approved exception. It leaves once the figures show.
- **D1, a space and a purpose line per action:** Record without document has neither, because MUT-2140 makes it text beside Issue. MUT-2140 is newer, so it wins.
- **Glossary:** "Waiting" in the ticket is "Needs you" here.
- **MUT-2140 / MUT-2141:** no conflict. The tinted ground behind the Issue button is ours, not layout A's; it can go without changing anything else.

## 11. Open questions
1. **A, B or C?** *Recommended A.*
2. **"Add receipt" or today's "Add document"?** *Recommended Add receipt:* beside Issue document, two "document" actions read alike. The upload still takes a customer's document, which lands under Income or expense?
3. **Remove the In & out switch from the business Home?** *Recommended yes;* its link keeps working.
4. **Hide the figures by themselves after a while?** *Recommended no:* a timer takes them away mid-read, and leaving already hides them.
5. **What is "Income" this month: money that came in, or documents issued?** *Recommended money that came in,* the same number as In & out and Reports.
6. **When is a statement late?** Answered (A, 2026-12-17): 5 days after the expected day.

## 12. For the moments-designer
- `[D? icon: card]`, `[D? icon: bank]`: missing in both sets; portal and phone; account rows wait for them.
- `[D? motion: how the cover lifts]`, `[D? still: cover pattern]`: optional. Plain bars and the tokens above work without them.
- Haptic: one light tap on show (phone app). No sound.
- Nothing needs you: stays text, no art.
- Not ours: quote, transaction invoice, issue document, suggested (ordered by MUT-2132).

## 13. After the pick, if A
- Phone browser: try the band after Needs you, or a one-line covered band that grows, and choose with the pilot's real list.
- Desktop: keep the lane in view while the page scrolls, when it fits the window.
- Four or more accounts: check Show all with real names and long Hebrew labels.
- iPad: not drawn. Two columns as MUT-2041, statements and figures in the second.
- Keyboard order: lane, figures, needs, recent. Check with VoiceOver in Arabic.
