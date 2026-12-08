# Nav shell: one navigation and domain map for MTB3A (portal, phone, iPad)

epic-ops planner + ux-architect, 2026-12-08. Epics: MUT-1404 (shell), MUT-1401 (Money in),
MUT-1402 (Money out), MUT-1201 (vocabulary, remaining words). Basel, 2026-12-08: top priority,
"changing the navigation so it becomes easier to understand (shell / In / Out etc. + wording),
then we continue with the rest". Branch `plan/nav-shell` (mini-crm). Research: `research.md`.
Wireframes: `wireframes.html` (three alternatives, desktop and phone, ar/en, light/dark), published at https://claude.ai/artifact/Vn3ZiiwWgZjNDrvURFCPas.

## Revision 2: Basel's answers (2026-12-08), these win over anything below

1. **Shell: B, modified.** Pill: Home · In · Out · Customers (four). **Special is a corner** beside Reports, butter, opening a **dropdown menu** (no page, no `/special` route): each row has an icon, a name and one line: Currency exchange, Groups (Projects after MUT-1431), and the accountant file when MUT-1162 ships. Phone: Capture stays home; a floating bar In · Out · [keypad] · Customers · ✦, and ✦ opens the same rows as a sheet from the ✦ (no page).
2. **Words: not approved.** Categories first (pick 1, §10), then the words (pick 2, §11). "In/Out" below is a working label only.
3. **Hebrew:** לקוח for both (MUT-1433 AC3 answered).
4. **Firm** moves into the profile chip: approved.

Everything below that says "Special page", "/special" or "alternative A" is superseded by this section.

Fixed and not reopened: Model 2 "two handles" (MUT-1389, ADR-472): the You island is the person
(account, billing, notifications, app, Help), the profile chip is the profile (switch + This
profile). Reports and Client books keep their corners. The support desk (MUT-1238) lives under
You › Help, layout C+A (wireframes N8XFfRabm1CJqfVy6BhPJA) and ships regardless.

## 1. The domain map (objects, from the business's seat)

| Object | ar | en | he | Where it lives |
|---|---|---|---|---|
| Person (account, one email) | أنت | You | אני | You island |
| Profile (business or personal) | الملف | Profile | פרופיל | Profile chip |
| Money in (section) | الدخل | In | הכנסות | Pill, 2nd |
| Income (a row: billed work) | دخل | Income | הכנסה | In |
| Owed (view: income not fully received) | المستحق | Owed | חוב פתוח | In › view |
| Received (view: money that arrived) | المستلَم | Received | התקבל | In › view (was a pill item) |
| Issued document (invoice, receipt, credit note, quote…) | المستندات | Documents | מסמכים | In › view (was under Clients) |
| Cheque received (MUT-1415) | شيك وارد | Cheque received | שיק שהתקבל | In, an Owed row until it clears |
| Money out (section) | المصاريف | Out | הוצאות | Pill, 3rd |
| Expense (+ its receipt/document) | مصروف | Expense | הוצאה | Out (Receipts merged in, MUT-1418) |
| To review (scans waiting) | للمراجعة | To review | לבדיקה | Out › view; Home's Waiting lane |
| To pay (billed, not paid; payables) | للدفع | To pay | לתשלום | Out › view (MUT-1423) |
| Paid, no document | بلا مستند | No document | ללא מסמך | Out › view (MUT-1423) |
| Supplier bill | فاتورة مورد | Bill | חשבון ספק | Out (a To pay row) |
| Cheque I pay with (MUT-1424) | شيك صادر | Cheque issued | שיק שנמסר | Out, a To pay row until it clears |
| Customer of a business | زبون / الزبائن | Customer | לקוח | Pill, 4th (was "Clients" / العملاء) |
| Client of an accountant | عميل / العملاء | Client | לקוח (decision pending) | Client books corner |
| Special features (add-ons) | ميزات خاصة | Special | תכונות מיוחדות | Pill, 5th, butter |
| Currency exchange | صرف العملات | Currency exchange | החלפת מטבע | Special |
| Project (was Group, MUT-1431) | مشروع | Project | פרויקט | Special (until MUT-1431 decides) |
| Books check | فحص الدفاتر | Books check | בדיקת ספרים | Out tab today; In and Out views later |
| Firm (VAT, close, members) | المكتب | Firm | עסק | Profile chip › This profile (was a pill item) |
| Reports / Glance | التقارير | Reports | דוחות | Corner (unchanged) |
| Client books (accountant desk) | دفاتر العملاء | Client books | כרטסות לקוחות | Corner (unchanged) |
| Help, Ask, Your messages | مساعدة | Help | עזרה | You › Help (unchanged) |

Rule (extends ADR-426 d1): **the bar names a direction; the views name a state.** In and Out are
the two binders an accountant keeps; Owed/Received and To pay/No document are views, never pages.

## 2. Site map: today → target

### Portal, desktop (≥ 760 px)

| | Today (8856184ee) | Target |
|---|---|---|
| Corners | Reports · Client books (accountant) | unchanged |
| Pill | Home · Income · Received · Spent · Clients · Firm* | **Home · In · Out · Customers · Special** |
| Chip sheet › This profile | Sharing, Accountant messages, Schedule, Invoicing, Employees, Categories, Malafat members | + **Firm** (VAT, close, members) for OWNER/BOOKKEEPER of a firm |
| You island | Account · Notifications · App · Help · Get started | unchanged (Help gains Ask, MUT-1238) |
| Income `/owed` | overview; tabs Owed · Invoices; Owed list one level in | **In**: views Owed · Received · Documents · All (shell v1: tabs; MUT-1413: one list with view chips) |
| Received `/payments` | own pill item; Currency exchange one level in | a view of In; Currency exchange → Special |
| Documents `/documents*` | one level in under Clients | a view of In; Issue from In's action (MUT-1414) |
| Spent `/expenses` | tabs Expenses · Groups · Receipts · Books check · Statements · Bills · To approve | **Out**: tabs Expenses · Receipts · Books check · Statements · Bills · To approve (v1); MUT-1418 merges Expenses+Receipts; MUT-1423 adds views To pay · No document |
| Groups `/expenses/groups` | tab of Spent | a card on **Special** (becomes Projects after MUT-1431) |
| Clients `/clients` | Clients (العملاء) | **Customers** (الزبائن), Documents row removed |
| Special | none | **new** `/p/:id/special`: butter page, cards Currency exchange · Groups (later Projects, Accounting export MUT-1162) |
| Firm `/firm` | pill item (firm profiles) | chip sheet row; path unchanged |

\* Firm shows only to a firm's OWNER/BOOKKEEPER; a firm submitter sees Spent only (target: Out only).

### Portal, phone width (< 760 px)

Same items at the bottom pill: today six (Home icon + 5 words, cramped at 375 px), target five
(Home icon · In · Out · Customers · ✦ Special as a butter icon). The chip floats above the pill's
start edge, the You island at its end, Reports at the top end: unchanged.

### Flutter phone

| | Today (9d1504ba, + MUT-1388 in review) | Target (alternative A) |
|---|---|---|
| Home | Capture keypad (no tab bar) | unchanged: Capture stays home (principle 1) |
| Capture top bar | Account avatar · Receipts (badge) · Recent (badge) | Account avatar · **Out** (To review badge) · **In** |
| Recent | segments Entries · Income (MUT-1388) · Clients | **Recent · In · Out · Customers** (Income renamed In; Out new; Clients → Customers) |
| Receipts screen | own screen from the top bar | the Receipts view of Out (screen reused, same route) |
| Groups | pushed from Recent | from ✦ in Recent's header (Special sheet) |
| Convert | currency sheet | unchanged + ✦ Special sheet |
| Account tabs | Account · Reports · Client books | unchanged |

### iPad (Flutter)

No side rail; list+detail splits (MUT-966). Recent's list pane carries the same four segments
(`recent_split.dart`); Out's Receipts view keeps `receipts_tab` split. Capture box unchanged.

## 3. Flows (target, alternative A)

1. **Something came in** (phone): keypad → Received/Owed toggle → save → IssueOffer (exists). Later
   on the desktop: In › Owed → row's next step ("Record payment" / "Issue receipt").
2. **Issue first** (MUT-1414): In › "Issue document" → type → customer → issue. A money type
   creates its Income; a quote or delivery note creates none. Shows in In › Documents.
3. **Income first, document later** (MUT-1414): In › Owed row → "Issue" (prefilled), never double counted.
4. **A receipt in hand** (phone): Capture scan → Out › To review badge → review → "How was it paid?"
   (MUT-1420) → Later = Books check item (MUT-1422).
5. **A bill arrives** (desktop): Out › empty or "+ Log expense" → three ways (MUT-1419) → bill read
   as חשבונית עסקה (MUT-1421) → To pay with due date → paid → "Where is the קבלה?" → No document view.
6. **A cheque** (both directions, one model): photo → read → confirm → Owed row (received) or To pay
   row (issued) until it clears; bounced reopens.
7. **Exchange currency**: Special › Currency exchange (was Received › one level in).
8. **Stuck**: "?" on the page → Help drawer (topics, then Ask: AI first, then a person) → You › Help ›
   Your messages. Unchanged by this plan.
9. **Switch profile**: chip → sheet → same section kept (ADR-472 d3): In stays In.

Edges: firm submitter sees Out only (no In, no Special); personal profile sees In (Received/Owed
only, no Documents unless issuing is on) and Out, no Customers unless it has customers
(`clientsSegmentShown`); locked profile shows no pill; signed-out local mode: same pill, Special
shows Currency exchange only.

## 4. What moves, what it costs, which QA flows it re-records

| Move | Repo | Size | Re-record | Skipped, why |
|---|---|---|---|---|
| Pill: 6 → 5 items, new labels, Firm into chip sheet | mini-crm | S | portal.shell.navigate, keyboard, floating-chrome, profile-chip, one-level-in; portal.you.phone, phone-rtl | shell.page-motion, reduced-transparency, island: chrome geometry unchanged |
| Received and Documents become In views (tabs, redirects) | mini-crm | S | income flows that open Received from the pill (grep the specs for `destinations.received`); invoicing.issue-invoice, to-issue-* (they reach Documents via Clients) | conversions.edit/delete: page unchanged |
| Currency exchange and Groups → Special page | mini-crm | S | conversions.log, expense-groups.create | expense-groups.leave-out-undo, arabic-375: start inside the group page |
| Spent → Out (label), Groups tab removed | mini-crm | S | none beyond the above | expenses.*, receipts.*, books-check.*: specs use i18n keys, tabs unchanged |
| Clients → Customers (ar العملاء → الزبائن), MUT-1433 | mini-crm, flutter, server mail, landing | S + S | the flows whose asserted words change (lint finds them) | flows that only share a string (ADR-426 QA rule) |
| Phone: top bar Out/In, Recent segments | flutter | M | ios.capture.top-bar-and-target, ios.recent.feed, ios.recent.income, ios.clients.client-screen, ios.receipts.receipts-tab, ios.recent.recent-ipad, ios.receipts.receipts-ipad | ios.account.navigation: Account untouched |
| One In list (MUT-1413) | mini-crm | M | new portal.in.* | |
| One Out list (MUT-1418) | mini-crm + flutter | M + M | receipts.gallery, filters-url, select-*, zip; ios.receipts.* that open via the top bar | |

## 5. Domain decisions

| # | Decision | By |
|---|---|---|
| D1 | Bar = direction, views = state; In and Out are the two sections; Owed/Received/Documents are In's views, To review/To pay/No document Out's | **map** |
| D2 | Pill: Home · In · Out · Customers · Special (five; ≤ 5 keeps the phone-width pill legible) | **map** (meeting's ask) |
| D3 | Firm leaves the pill for the chip sheet (it is the profile's, ADR-472) | **map** |
| D4 | Documents are a view of In, Issue is In's action; both orders (MUT-1414) | **map** |
| D5 | Currency exchange and Groups go to Special; Books check stays in Out (core, not an add-on) | **map** |
| D6 | Paths: keep `/owed`, `/payments`, `/expenses`, `/conversions`, `/documents`, `/clients` (ADR-192 E1); destination keys become `in`, `out`, `customers`, `special`; new `/special`; MUT-1413 adds `/in?view=` and redirects the old list paths | **map** (technical) |
| D7 | Phone keeps Capture as home; no tab bar; Recent carries Recent · In · Out · Customers | **map**, layout via the pick |
| D8 | Words: en In / Out / Customers / Special; ar الدخل / المصاريف / الزبائن / ميزات خاصة; he הכנסות / הוצאות / לקוחות / תכונות מיוחדות | **Basel** (copy that changes UX) |
| D9 | Hebrew: one word לקוח for both, or לקוח (business) vs. לקוח משרד (accountant) | **Basel** (MUT-1433) |
| D10 | Shell layout: A, B or C | **Basel** (pick) |
| D11 | Groups → Projects, name and model | **design** MUT-1431, then Basel |
| D12 | How receivables/payables and documents must be kept (הוראות ניהול ספרים); does a document without income create AR | **spike** MUT-1417 |
| D13 | One cheque model, both directions (states received/deposited/cleared/bounced; issued/cleared/returned) | **design** (new ticket), after MUT-1417; needs the accountant's samples |
| D14 | Business type per profile sets document set and In's prompts | **design** MUT-1416, after MUT-1417 |
| D15 | Payment state on an expense (unpaid, due in N days, cash, card, cheque, transfer), N default 45 | **map** (data) + accountant confirms N |
| D16 | One expense-intake review for MCP (MUT-432), statements (MUT-1369), duplicates (MUT-1362), Books check (MUT-1422) | **design** (new ticket) |
| D17 | One help pattern: "?" per page (MUT-1243) holds guides (MUT-672), empty-screen walkthrough (MUT-1432), ways to log (MUT-1419) as the empty state, moments budget (MUT-1222) | **design** (new ticket) |
| D18 | One Ask drawer: AI answer from the guides first (MUT-1159), then "Ask a person" (MUT-1238), staff drafts behind it (MUT-1244) | **map** (dispatcher's recommendation, consistent with ADR-470/471) |
| D19 | Accountant–client two-way messages (MUT-1427) and temporary consented access (MUT-1426) reuse the support thread model (ADR-470) as a sibling thread kind, not the one-way accountant-messages table | **spike** (new ticket under MUT-1403) |
| D20 | Ledger (MUT-1277): In/Out views are read models now; when the ledger lands they read from it, no UI change | **map** |

## 6. Build sequence and sizes

**Wave 1, ships first (shell + wording), safe now, nothing waits on the ledger:**
1. MUT-1430 Portal shell v1: pill, In tabs (Owed · Received · Documents), Out, Special page,
   Firm in the chip sheet, lit items, redirects. mini-crm, **S**, sonnet. Waits for the pick (D10)
   and the words (D8).
2. MUT-1433 عميل/زبون and the nav words, portal + server mails + landing + glossary lint. mini-crm,
   **S**, sonnet. Parallel with 1.
3. MUT-1441 Phone shell v1: Capture top bar Out/In, Recent segments Recent · In · Out · Customers, ✦ sheet.
   flutter, **M**, sonnet. After MUT-1388 merges. Parallel with 1.
4. MUT-1442 Phone words (MUT-1433 strings in the ARB). flutter, **S**. With 3.

**Wave 2, after wave 1, no ledger needed:**
5. MUT-1413 One In list (views as chips, row next steps). mini-crm, **M**, sonnet.
6. MUT-1418 One Out list (Expenses + Receipts), portal **M**; phone follows in 3's screens.
7. MUT-1419 Ways to log on the empty Out and New expense. mini-crm, **S**.
8. MUT-1432 Empty-screen guide entry (desktop). mini-crm, **S**, after the help-pattern design.

**Parallel from today (no code):** MUT-1417 spike; MUT-1416 design; MUT-1431 design; new designs
(MUT-1443 cheque model, MUT-1444 intake review, MUT-1445 help pattern, MUT-1446 Ask/threads spike).

**Wave 3, waits on MUT-1417 (and MUT-1279 where it posts money):**
9. MUT-1420 How was it paid (server payment state + portal + phone). **L**, opus (money data).
10. MUT-1423 To pay / No document views. **M**, after 9.
11. MUT-1414 Issue in either order. **L**, opus (money, allocation numbers).
12. MUT-1421 חשבונית עסקה vs קבלה. server **M**.
13. MUT-1422 Books check for expenses. **M**, after 9 and 12.
14. MUT-1415 + MUT-1424 cheques, one model. **L**, opus, after the cheque design and samples.

## 7. The three alternatives (wireframes.html)

- **A. Two binders in the pill** (recommended). Portal pill Home · In · Out · Customers · ✦Special
  (butter). Phone: Capture stays home; top bar Out · In; Recent's segments Recent · In · Out ·
  Customers. Best at: the accountant's words, literally; smallest change from today (ADR-472 chrome
  untouched); same words on both surfaces. Costs: Special in the pill takes a slot from something
  used more. Learns from: SUMIT, QuickBooks Sales/Expenses.
- **B. Four in the pill, Special as a corner.** Pill Home · In · Out · Customers; Special is a
  butter glass corner beside Reports. Phone: a floating bottom bar on Capture (In · Out · keypad ·
  Customers · ✦). Best at: Special reads as a tool, not a place; a calmer pill. Costs: a third corner;
  on the phone a new bar over the keypad (a pattern Capture never had). Learns from: Revolut.
- **C. A desk sidebar with the views exposed.** Desktop: a side list (start edge) with In and Out
  as groups showing each view and its count; Special at the bottom. Phone: one "Money" button on
  Capture opens a sheet with four doors. Best at: the accountant's hundredth visit (one click to
  any view). Costs: replaces the floating chrome of ADR-472/MUT-426 (a bigger change and QA), a
  sidebar eats width on 1280 px. Learns from: Xero, Rivhit.

### apple-design judgement

| Principle | A | B | C |
|---|---|---|---|
| Familiarity (same place, same name) | strong: pill stays where it is | good | weak on the portal (new chrome) |
| Simplicity / fewest decisions | 5 doors, views one tap in | 4 + corner | every view visible: more choice per glance |
| Wayfinding ("where am I") | lit pill + view chips | same | sidebar shows both levels at once: best |
| Direct, specific labels | In/Out name the direction | same | same |
| Purpose (decide what not to build) | smallest build | new phone bar | new chrome both surfaces |
| Calm (no badges for their own sake) | counts only on To review | same | a count per view: busiest |
| Flexibility (phone vs desktop) | same model, Capture first on phone | phone bar competes with keypad | phone sheet adds a tap |
| Craft risk | low | medium | high |

## 8. Ask, threads, desk, intake, help, money foundations (mapped, not planned)

- **Ask drawer** (D18): one drawer from the "?" and from You › Help: AI answer with its guide
  sources (MUT-1159, grounded like ADR-471), then "Ask a person" (MUT-1238 thread). Staff drafts
  (MUT-1244) stay on the console. Phone: Account › Help and the "?" app-bar slot.
- **Threads** (D19): MUT-1427 messages and MUT-1426 access requests become thread kinds on the
  support model (person-scoped, audited, reply-by), with the accountant as the other party, not
  staff. Spike decides the table split.
- **Accountant desk**: Client books corner stays the desk (MUT-1400, 1403, 1368, 1428). An
  accountant's own firm is a profile like any other (chip), the desk is the corner: no new handle.
- **Intake review** (D16): one review list for everything that arrives without a person typing it
  (scans, email-in, MCP, statement rows, duplicates); it is Out › To review on both surfaces.
- **Help pattern** (D17): "?" per page; empty screens show the ways to act plus one guide link,
  desktop only for walkthroughs; moments budget caps prompts.
- **Money foundations**: MUT-1417 → MUT-1279 ledger design → MUT-1277; MUT-1416 business type;
  MUT-1409 setup asks it; cheques one model; In/Out views read from the ledger when it exists.

## 9. Review notes (planner's adversarial pass)

- **Home stays receipts-first with no totals** (MUT-657, memory "no totals on home"): Home shows the drop zone and Needs-you counts only. Home's "In & out" switch stays as it is; once MUT-1413 and MUT-1418 ship it duplicates In and Out, so whether to retire it goes to Basel then, not now.
- **"Splitting home's tabs into In/Out" was rejected in MUT-657**: this plan splits the bar, not home. No conflict.
- **ADR-426 override**: Received leaves the nav and becomes In's view; Money in stays the Received view's heading. Logged as ADR-474 when MUT-1430 is built (number to be checked at merge).
- **ADR-192 E1**: every old path stays and redirects; the phone's universal links (`/p/*/payments*`) keep landing.
- **Roles**: a firm submitter sees Out only; a personal profile sees Customers only with customers; locked profile no pill; local (signed-out) mode shows Special with Currency exchange only.
- **Ranking**: tickets the board suggested moving into lower-ranked epics (MUT-1417 → MUT-1277, MUT-1421 → MUT-1235, MUT-1431 → MUT-266, MUT-1432 → MUT-672) stay in this plan's epics so they keep Basel's rank; moved only MUT-1433 → MUT-1201, MUT-1428 → MUT-1368, MUT-1429 → MUT-989. MUT-1411 (→ MUT-566) and MUT-1427 are left to their epics' planners.
- **Epic Inbox**: pick mut-1404-1208012645; decisions mut-1201-1208012645 (words), mut-1433-1208012645 (Hebrew), mut-1430-1208012645 (Firm).


## 10. The Out/In category model (pick 1)

Basel's rules: Out is made of **receipts** (paid) and **bills** (payable). A חשבון עסקה is a bill. Paying a bill asks for its קבלה.

**What exists (reuse, don't rebuild).** `Bill` (MUT-308, ADR-360): a payable with issue and due date, OPEN/SETTLED, partial payments; `BillPayment` (method CASH|BANK) posts one read-only `Expense` per allocation (`billPaymentId`, `billId`); `ExpenseReceipt` attaches to an expense or a bill (one of); the portal shows Bills as the last Spent tab with an Expense · Bill switch on a receipt's review page (ADR-361); bills are **firm-only** (ADR-360 d1). Needs receipt (MUT-1135) lists statement-made expenses with no receipt, and `receiptWaived` ends it. In: Owed, Received, To issue (MUT-660), Documents.

**The chain, both sides.**

| Step | Out (suppliers) | In (customers) |
|---|---|---|
| Demand | Bill: their חשבון עסקה / invoice before payment | Income; my invoice is its document |
| Outstanding | To pay: open bills (due soon butter, overdue rose) | Owed |
| Money moves | Payment (cash, bank, card, cheque) posts the expense | Received (cash, bank, card, cheque) |
| Proof | Receipt (קבלה) from the supplier, asked for on payment | Receipt I issue |
| Gap | **Needs receipt**: a paid expense whose only document is not proof of payment (none, or only the bill) and not waived | **To issue**: received money with no receipt issued |
| One-step | A receipt in hand: paid and proven at once, no bill | חשבונית מס קבלה: demand, payment and proof together |
| Cheque | Payment by cheque, To pay until it clears | Received by cheque, Owed until it clears |

**"Missing receipt" defined:** an expense that is paid (direct, or posted by a bill payment) and has no attached document classified as a proof of payment (קבלה, חשבונית מס קבלה, card slip), and is not waived. A bill's own document (חשבון עסקה) never counts. Classification comes from MUT-1421; until then the person's answer on payment counts.

**Options.**
- **A (recommended): bills and receipts on every business profile.** Bills open to every business profile (amends ADR-360 d1; personal profiles keep expenses only). `PaymentMethod` gains CARD and CHEQUE. Paying a bill (portal, phone) ends with "Add the receipt" (scan, upload, later); later puts the posted expense in Needs receipt, which widens from statement rows to every paid expense. A scan classified as a bill (MUT-1421) becomes a Bill through the existing review switch (ADR-361 D1). Cost: L server (opus), M portal, M phone.
- **B: bills stay firm-only.** Other profiles get a due date and paid flag on the expense itself. Smaller now, two payable models later.
- **C: expenses only.** One row with a state; Bills retired. Undoes MUT-308's partial payments and multi-bill payments; firm migration.

**Checked against:** MUT-298 (firm books: vendors, bills, monthly close; A widens its bills, keeps its rules), MUT-1420 (becomes the route: unpaid/due in N → Bill; paid → Expense with method), MUT-1421 (classification feeds Bill vs Receipt and the Needs receipt rule), MUT-1423 (its two views are To pay = open bills and Needs receipt), MUT-1424 (a BillPayment or expense paid by CHEQUE + the cheque record), MUT-1417 (confirm: a חשבון עסקה is not a tax document and the קבלה/חשבונית מס must be kept; when a payable starts).

## 11. Words (pick 2, after pick 1)

| Option | Bar (en / ar / he) | Out views | In views |
|---|---|---|---|
| **1. Income · Expenses** (recommended) | Home · Income · Expenses · Customers / الرئيسية · الدخل · المصاريف · الزبائن / ראשי · הכנסות · הוצאות · לקוחות | To review · Bills · Receipts · Needs receipt / للمراجعة · فواتير · إيصالات · ينقصها إيصال / לבדיקה · חשבונות · קבלות · חסרה קבלה | Owed · Received · To issue · Documents / المستحق · المستلَم · للإصدار · المستندات / חוב פתוח · התקבל · להפקה · מסמכים |
| 2. In · Out | Home · In · Out · Customers / الرئيسية · الداخل · الخارج · الزبائن / ראשי · נכנס · יוצא · לקוחות | To review · To pay · Paid · Needs receipt / للمراجعة · للدفع · مدفوع · ينقصها إيصال / לבדיקה · לתשלום · שולם · חסרה קבלה | as 1 |
| 3. Money in · Money out | Home · Money in · Money out · Customers / الرئيسية · الأموال الداخلة · الأموال الخارجة · الزبائن / ראשי · כסף נכנס · כסף יוצא · לקוחות | as 2 | To collect · Received · To issue · Documents / للتحصيل · المستلَم · للإصدار · المستندات / לגבייה · התקבל · להפקה · מסמכים |

Why 1: the accountant's two binders in everyday words, Income is already a section (ADR-426), Hebrew reads naturally, and Out's views name the two kinds Basel described. "Needs receipt", "To issue", "Owed", "Received" already exist in all three languages. Note: under 1, "Receipts" narrows to proof-of-payment documents (ADR-426 d6 said "receipt" is any expense document); the scans inbox is To review.

## 12. Sequence after revision 2

- **Wave 1 (shell; words land when pick 2 is answered):** MUT-1430 portal shell B (S, sonnet), MUT-1441 phone bar + ✦ sheet (M, sonnet), MUT-1433 زبون/عميل + words (S), MUT-1442 phone words (S).
- **Wave 2:** MUT-1413 In list (M), MUT-1418 Out list = bills + receipts (M), MUT-1419 (S), MUT-1432 (S).
- **Wave 3 (after pick 1 and MUT-1417):** MUT-1448 bills on every business profile + the receipt ask on payment + CARD/CHEQUE (L, opus), then MUT-1420 (M, sonnet: routes to Bill or Expense), MUT-1423 (S: views over existing lists), MUT-1421 (M), MUT-1422 (M), MUT-1414 (L, opus), MUT-1443 → MUT-1415 + MUT-1424 (L, opus).

## 13. Revision 3: Basel's picks (2026-12-08)

- **Categories: A.** Bills on every business profile; Expenses = bills (payable) + receipts (paid); paying a bill asks for its receipt (MUT-1448).
- **Words: option 1.** Bar Home · Income · Expenses · Customers (ar الرئيسية · الدخل · المصاريف · الزبائن; he ראשי · הכנסות · הוצאות · לקוחות). Expenses views To review · Bills · Receipts · Needs receipt (ar للمراجعة · فواتير · إيصالات · ينقصها إيصال; he לבדיקה · חשבונות · קבלות · חסרה קבלה). Income views Owed · Received · To issue · Documents (ar المستحق · المستلَم · للإصدار · المستندات; he חוב פתוח · התקבל · להפקה · מסמכים). Special features: ميزات خاصة / תכונות מיוחדות.
- **Planned (build order):** MUT-1433 S sonnet, MUT-1430 S sonnet, MUT-1442 S sonnet, MUT-1441 M sonnet, MUT-1413 M sonnet, MUT-1418 M sonnet, MUT-1419 S sonnet, MUT-1448 L opus.
- **Backlog:** MUT-1432 (waits on MUT-1445); wave 3 MUT-1420, 1421, 1423, 1422 (after MUT-1448); MUT-1414, MUT-1416, MUT-1443 → MUT-1415 + MUT-1424 wait on MUT-1417.
- Needs receipt widening counts only expenses since the switch or with a method that expects a receipt (MUT-1448 addendum), so old cash expenses don't flood it.
