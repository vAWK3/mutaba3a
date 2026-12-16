# MUT-2041 Business Home: UX, IA and flows (ux-architect, 2026-12-16)

**Status: Basel picked A · Stream on 2026-12-16 10:30 (Epic Inbox) and settled the Record name, the Keypad bar and the overdue 3-day hide. This file is the refined A. B and C stay in `wireframes.html` under a "rejected" note.**

Epic MUT-2041 (children 2042 wireframes, 2043 server Home cards, 2044 bar + Home tab, 2045 Home sections, 2046 Record sheet, 2047 copy, 2061 Messages in More + bell). Flag `business_home`.
Inputs: `shape.md`, `research.md`, `usage.md`, `code-today-phone.md`, ADR-601 / 532 / 487, DESIGN.md, glossary (repo draft + housekeeper notes, Confluence 43253762), Basel's memory rules. Wireframes: `wireframes.html` (A/B/C) in this folder. `code-today-server.md` was not written yet when this was drafted; the card sources below name the phone providers and the planner maps them to the MUT-2043 endpoint.

Fixed by Basel and not reopened here: the business/firm bar Home · Income · (+) · Expenses · More, opening on Home; the + sheet with the keypad on Expense and a per-page entry row; quick actions and widgets open the same sheet; Home order Needs you → Quick actions → Documents → Accountant; no amounts or totals on Home; Customers and Messages in More with a dot; More › Open hidden on business/firm; Settings › Ways to log gets the Home page choice; a bell with an unread dot (no count) on phone Home and the portal header; phone + iPad; portal = bell only.

---

## 0. Names (glossary first)

The housekeeper's glossary pass (Confluence 43253762) changes four working names. This document and the wireframes already use the glossary names.

| Working name (epic, ADR-601) | Name used here | Why |
|---|---|---|
| Log sheet | **Record sheet** · ar «تسجيل» · he «רישום» | Glossary G18: one verb per action is **Record / تسجيل / רישום**; "Log" is on G18's replaced list. Settings › «طرق التسجيل» / "Ways to log" already uses تسجيل in Arabic. **Settled by Basel 2026-12-16: Record everywhere** (ar تسجيل, he רישום). Events say `record_sheet_*` (plan.md). |
| Needs you | **Needs you** · ar «يحتاجك» · he «לטיפולך» (proposed glossary row) | No glossary row exists; "Waiting" (portal Home's Waiting lane) and "To-dos" are taken or avoided. New row proposed for MUT-2047, below. |
| Recent documents | **Documents** · ar «المستندات» · he «מסמכים» | "Recent" collides with Recent / «الأخيرة», the phone's entries page. Documents is already the product word (Income › Documents) and the section's "All" goes there, so the name predicts the destination. "Latest" adds nothing: the list is newest first anyway. |
| Home (he) | **ראשי** | Glossary row `home (P)` wins. The phone help label says בית: flag for MUT-2047 to align it. |
| Notifications / the bell | ar «الإشعارات», en Notifications, he «התראות»; singular إشعار / התראה | Glossary `notification (P)`; never تنبيه, never bare إشעار for a credit note. |
| Quick actions | the Add block's existing labels (`quickEntry*`, `receiptsScan`) | No new labels coined (housekeeper note 5). |

**Proposed glossary rows (MUT-2047, DRAFT):**

| key | en | ar | he | register | note |
|---|---|---|---|---|---|
| needs-you | Needs you | يحتاجك | לטיפולך | common | Home's first section on business profiles: things only the owner can move. Not "Waiting" (portal lane), not "To-dos". |
| record-sheet | Record | تسجيل | רישום | common | The (+) sheet's title; G18 verb. |
| opens-on | Opens on | يفتح على | נפתח ב־ | common | Settings › Ways to log choice: Home / Keypad. Basel's working words were "Home page"; "Opens on" avoids two "Home" words in one row. |

---

## 1. Information architecture

### Objects

| Object | en | ar | he | What it is |
|---|---|---|---|---|
| Home (tab, page) | Home | الرئيسية | ראשי | Business/firm profile's first page. Belongs to the **profile** (chip side, ADR-487). |
| Needs you (section) | Needs you | يحتاجك | לטיפולך | Ranked smart cards from data we already have. |
| Card | — (no visible name) | — | — | One line + one action. Types in the Card catalogue (§9). |
| Nudge | — | — | — | A card shown when the profile lacks data (first run). Same shape, lavender ground. |
| Quick actions (section) | Quick actions | إجراءات سريعة | פעולות מהירות | Four entries from the Add set; same launchers as More's Add block. |
| Documents (section) | Documents | المستندات | מסמכים | The five newest issued documents of the profile. |
| Accountant (section) | the accountant's name, or "Your accountant" | محاسبك | רואה החשבון שלך | Threads and inquiries; or the Invite card. |
| Record sheet | Record | تسجيل | רישום | The (+). Keypad on Expense + a row of page entries. |
| More | More | المزيد | עוד | Existing sheet. Gains Messages; Customers already there (ADR-532). Open block hidden on business/firm. |
| Bell / Notifications | Notifications | الإشعارات | התראות | Person-level list of what's new across the person's profiles. |
| Opens on (setting) | Opens on | يفتح على | נפתח ב־ | Home / Keypad, per device, in Settings › Ways to log. |

### Where things live (change from today's baseline)

Today (ADR-532, live): business/firm bar = Income · Expenses · keypad · Messages · More, opening on Capture (keypad); Customers is already a row of More; More has Add tiles, Open queues, navigation rows.

| | Today | After (business/firm, flag on, Opens on = Home) |
|---|---|---|
| Bar | Income · Expenses · keypad · Messages · More | **Home · Income · (+) · Expenses · More** |
| First page | Capture (keypad) | **Home** |
| Keypad | bar centre | inside the Record sheet (+), on Expense |
| Messages | bar slot with count badge | **row in More**; a **dot** on More when unread (no count) |
| Customers | row in More | unchanged |
| More › Open (Books check, Needs receipt, To clear, Bills) | block in More, ✦ dot when non-zero | **hidden**: those queues become Needs you cards. More's dot now means only unread messages. |
| Bell | none | Home header, beside the profile chip |
| Portal | no bell | bell in the floating chrome, before the You island |

Unchanged: personal, signed-out, firm submitter, accountant bar (Clients · Expenses · keypad · Messages · More; a person who is both gets the accountant bar, ADR-532). A business owner who picks **Opens on: Keypad** gets **exactly today's ADR-532 bar** (Income · Expenses · keypad · Messages · More; settled by Basel 2026-12-16), no Home and no bell, with **Notifications as a row in More** carrying the dot. Because no Home cards carry the Open queues in that mode, More's Open block shows as today (a consequence, not a new choice).

### Entry points

| Entry | Lands on |
|---|---|
| App launch (business/firm, Home) | Home of Capture's default profile (Settings › Ways to log default) |
| Bar Home | Home, reset to Capture's profile (ADR-487 R) |
| Bar (+) | Record sheet for the page under it (Home, Income, Expenses; on More/other pages: Home's row) |
| App-icon quick action `capture.expense` / widget | App opens on Home, Record sheet already up, keypad focused (the Home underneath is what Back/close reveals) |
| Quick action `capture.income` | Record sheet with the Income row and Income kind selected |
| Preset quick action / widget preset | Saves as today (one tap); confirm sheet; no Home detour |
| Push (accountant message, inquiry, request, reminder) | The object (thread over Messages, document, request), on the profile it names; Back → that object's parent page, not Home |
| Bell row | Same deep link as the push for that item |
| Home card action | The flow named on the button, already scoped to the object |
| Home card body tap | The object's page (document, customer, queue list) |

---

## 2. Journey

**First day (new osek murshe, just signed up, business profile).** Opens the app → Home. Needs you holds nudges only, in a fixed order: Add business details (only if missing; issuing needs it) → Issue your first document → Scan a receipt → Add a customer. The Accountant section shows Invite your accountant. Quick actions are present from day one. Documents shows nothing (section hidden; the first-document nudge covers it). Each nudge leaves when its fact becomes true, never by a timer. The person learns one thing: the + records, Home tells you what's next.

**Hundredth day (owner with an accountant, two VAT periods in).** 07:40, before opening the workshop: push "Abeer asked about Tax invoice 1042" → tap → the document with the inquiry open → answer → Back lands on Income › Documents. Later opens the app → Home: 4 cards (an overdue customer, a cheque to a supplier clearing in 2 days, a bill due, a payment without document; the accountant's receipt request sits under Show all and in the Accountant section) → taps Issue on the payment card → issue flow prefilled with the customer and payment → the card leaves with a short exit. At a supplier's counter: widget "Expense" → Record sheet over Home, types the amount, Save. Evening: bell dot → list of what came in today.

**Push / widget / quick action.** None of these route through Home first; they open the object or the sheet, with Home as the layer underneath (so close/Back lands on Home, where the person would have started anyway). Principle 1, *starts where they already are*.

---

## 3. Flows with edges

### 3.1 First run after the flag turns on (existing business user)
1. Next launch after `/v1/me` carries `business_home`: opens on Home. No interstitial, no "what's new" sheet (principle 8, *says only what's needed*; the bar itself shows the change).
2. The first time only, the (+) gets one press-feedback pulse when Home settles (`[D? motion: + first-run pulse]`; reduced motion: none). Keypad users find the keypad one tap away.
3. If the person goes to Settings and picks Keypad, the app reverts at once (no relaunch).

### 3.2 Empty profile → nudges
Covered in Journey. Rules: max 3 nudges at once; nudges never mix above real cards (real cards first, nudges after, and nudges disappear entirely once the profile has ≥ 1 issued document and ≥ 1 expense); Invite your accountant is never a Needs you nudge (it lives in the Accountant section).

### 3.3 Loading
- Cold start with no cache: skeleton per section (Needs you 3 card shapes, quick actions real immediately since they are local, Documents 3 rows, Accountant 1 row). `MMotion.loaderDelay` (400 ms) before any skeleton shows, so a fast load shows nothing in between.
- Warm start: cached Home renders at once; refresh runs silently; changed cards animate in place (insert/leave), never a full reflow.
- Pull to refresh on Home (standard).

### 3.4 Per-section error (fail-soft)
The Home payload carries each section independently (`sections.needsYou.status`, etc., MUT-2043). A failed section shows one row in place: «تعذّر التحميل · حاول مجددًا» / "Couldn't load · Try again"; the others render normally. If one card *source* inside Needs you fails, the others still show and no error appears unless every source failed (the person can't act on a missing source anyway; Sentry gets it). Never blank Home for one slow source (shape risk 1).

### 3.5 Offline with cached Home
- A small chip under the header: «غير متصل · 08:40» / "Offline · 08:40" (time of the cache, 24-hour). No banner, no sentence.
- Cards stay; actions that need the server (Issue, Remind, Send, Answer) are shown but disabled with the same chip semantics on press ("Offline"); actions that work offline (Scan, keypad Record, Cheque scan) stay live and queue in the outbox as today.
- The Record sheet always works offline (Drift outbox).
- Bell: shows the cached list; dot reflects last known state.

### 3.6 No permission / staff / co-owner
- Owner and co-owner (G15: co-owner = owner for book actions): full Home.
- Firm submitter: no Home (keypad bar, ADR-487/532). If a submitter is also owner of another business profile, the bar follows Capture's profile kind; switching the chip to the business profile switches to the business bar.
- Shared viewer roles that can't issue (`quickEntryRefusedCannotIssue`): cards whose action they can't do are not built for them server-side (the server filters by role); Issue a document quick action hidden (same rule as More's Add block).
- An accountant who is also a business owner: accountant bar wins (ADR-532); no Home in v1 (shape: Later).

### 3.7 Second device
Opens on is **per device** (same storage pattern as the default capture profile). Cards are server truth, so a card handled on the iPad is gone on the phone at the next refresh (and on push-triggered refresh). The bell's read state is per person (server), so reading on one device clears the dot on the other.

### 3.8 Switching profile via the chip
- Home header carries the ProfileChip (trailing, ADR-487). Tapping it opens the profile list; picking another **business/firm** profile reloads Home for it in place (sections cross-fade; cached per profile).
- Picking a **personal** profile (recommended, consistent with ADR-487 point 5): the chip on Home lists all profiles; picking a personal one makes it Capture's profile, so the bar becomes the personal bar and the app lands on Capture with that profile. Picking a business profile again returns to its Home. (Rejected: a Home chip that lists only business profiles; two lists for one chip breaks "one switcher".)
- Reset (R): Home opened from the bar starts on Capture's profile every time.

### 3.9 Home ↔ Keypad preference
Settings › Ways to log › Opens on: Home (default for business/firm) / Keypad. Shown only when the person has at least one business or firm profile they own. Changing it takes effect at once; event `home_page_changed {to}`. **Settled (Basel, 2026-12-16):** Keypad = exactly today's ADR-532 bar (Income · Expenses · keypad · Messages · More), Messages back in the bar with its count badge, no Home and no bell; the Notifications list is a **row in More** with the unread dot, and More's ✦ dot lights for it. More's Open block shows as today in this mode.

### 3.10 Deep links and push landing
- Push and bell rows deep-link to the object, on the profile they name (ADR-487 point 3).
- Back from a deep-linked object: the object's parent page (thread → Messages; document → Income › Documents; request → Expenses › the request), pushed over Home. Home is the root.
- `mutaba3a://home?profile=<id>` opens Home on that profile (for the weekly mail, MUT-2048, and future widgets).
- `mutaba3a://capture?type=expense&source=widget` (existing widgets) → Home + Record sheet up on business/firm; unchanged keypad on personal.

### 3.11 Undo and card exit
A card handled in place (Cleared on a cheque to clear) folds away: opacity 200 ms, height and the cards below settle with `MMotion.spring` over `settleDuration` (350 ms); Reduce Motion: opacity only, then the gap closes without animation. A toast «سُجّل الشيك مصروفًا · تراجع» / "Cheque marked cleared · Undo" sits above the bar for 5 s (bottom end, above the bar, never over the (+)). Undo reverses from the card's current position, also mid-exit (interruptible). The server write is sent at once and reverted on Undo. A light success haptic on the same frame the card starts to leave. A Remind action sends the reminder from its sheet; the overdue card then hides for 3 days (server rule, §9) with no toast beyond the sheet's own confirmation. Card actions that open a flow (Issue, Answer) remove the card only when the flow completes. No "are you sure?" (principle 3).

---

## 4. State inventory

### Home (phone)
| State | Shows |
|---|---|
| Loading, no cache | Header (title, bell, chip) real; skeletons after 400 ms; quick actions real |
| Data | Needs you (≤ 4 cards + Show all when more), Quick actions, Documents (≤ 5), Accountant |
| Nothing needs you, has data | Needs you section collapses to one quiet line «لا شيء ينتظرك» / "All clear" (no illustration, no praise sentence) |
| Empty profile | Nudges (≤ 3), Quick actions, no Documents section, Accountant = Invite card |
| Section failed | That section = one row "Couldn't load · Try again" |
| Offline | Cached content + «غير متصل · HH:mm» chip; server actions disabled |
| Flag off / personal / submitter / Opens on Keypad | No Home (today's Capture) |
| Large text (AX sizes) | Cards stack the action under the line; quick actions fall back to rows (MUT-1929 rule) |

### Card (each type) — see §9 for content
| State | Shows |
|---|---|
| Idle | icon, one line, action button |
| Pressed | scale 0.96 (`MMotion.pressScale`), on press |
| Acting (in-place action) | button shows inline progress; card stays |
| Done in place | exits, toast with Undo |

| Action failed | toast "Couldn't … · Try again"; card stays |
| Offline + server action | button disabled; tap → "Offline" chip flash |
| Stale (source changed) | removed on next refresh; push-triggered refresh for payments/messages (QuickBooks stale-card lesson) |

Inquiries and messages appear in the Accountant section (rows with an unread dot), not as cards; the Accountant section's rows follow `accountant.latest` / `openInquiries` / `unreadThreads` in the payload.

### Record sheet (per page)
| Page | Row (MUT-1987 set) | Keypad |
|---|---|---|
| Home (and More, other pages) | Scan a receipt · Issue a document | Expense |
| Income | Issue a document · Cheque in | Expense (kind toggle to Income available, as Capture) |
| Expenses | Scan a receipt · Cheque out | Expense |
States: open (keypad focused, amount 0), typing, saving (confirm sheet MUT-629 then save moment MUT-627, unchanged), offline (saves to outbox, unchanged), Issue hidden when the profile can't issue (row shows one entry), submitter n/a. Swipe down or tap outside closes; draft amount is kept until the app is killed (principle 4).

### More (business/firm)
| Row | State |
|---|---|
| Add tiles (unchanged) | — |
| Open block | hidden |
| Messages (new row, after Customers) | unread dot on the row's trailing edge; More's bar icon dot when unread on any profile |
| Customers, Reports, Exchange, Groups | unchanged |
| Notifications (only when Opens on = Keypad; settled) | dot when unread; the Messages row is absent (Messages is in the bar) and the Open block shows as today |

### Settings › Ways to log
Default profile radios (existing) · **Opens on: Home / Keypad** (segmented, new) · Shortcuts · Receipts by email. Hidden when the person owns no business/firm profile.

### Notifications list (phone: a page pushed from the bell; iPad: a popover from the bell)
| State | Shows |
|---|---|
| Unread present | dot on bell; rows newest first, unread rows with a dot and medium weight |
| Opened | dot clears when the list opens (seen); row dots clear when the row is opened |
| Empty | «لا جديد» / "Nothing new" |
| Loading | 3 skeleton rows |
| Error | "Couldn't load · Try again" |
| Offline | cached rows + offline chip |
| Multi-profile | each row ends with the profile's name in caption; single profile: no name |

### Portal bell
Bell in the floating chrome between the ✦ corner and the You island, 44 px (`--hp-chrome-object`), glass like the chip; dot = `--accent`, 8 px, no count. Click → popover under the bell (desktop, 380 px, `--shadow-3`, popover spring from the bell) / bottom sheet under 760 px. Same states as the phone list. Rows open their portal targets (thread drawer, document drawer, request). URL key `?notifications=1` (menu, not page, like `?special=1`). Escape/outside/bell closes, focus returns to the bell.

---

> **Superseded 2026-12-16 by `copy.md` (MUT-2047 draft, awaiting Basel's approval on the Review Desk).** The table below is the planner's first draft; on approval `copy.md` replaces it.

## 5. Copy deck (DRAFT for MUT-2047; Arabic through arabic-copy-pass, English /slopmonster, Hebrew native review)

`{x}` = placeholder. No amounts anywhere on Home. Dates Levantine (`ar-PS-u-nu-latn`), 24-hour.

| key (proposed) | en | ar | he |
|---|---|---|---|
| navHome | Home | الرئيسية | ראשי |
| recordSheetTitle | Record | تسجيل | רישום |
| a11yRecordButton | Record | تسجيل | רישום |
| homeNeedsYou | Needs you | يحتاجك | לטיפולך |
| homeAllClear | All clear | لا شيء ينتظرك | אין משימות פתוחות |
| homeShowAll | Show all | عرض الكل | הצגת הכול |
| homeQuickActions | Quick actions | إجراءات سريعة | פעולות מהירות |
| homeDocuments | Documents | المستندات | מסמכים |
| homeDocumentsAll | All | الكل | הכול |
| homeYourAccountant | Your accountant | محاسبك | רואה החשבון שלך |
| homeInviteAccountant | Invite your accountant | ادعُ محاسبك | הזמנת רואה החשבון |
| homeInviteAction | Invite | دعوة | הזמנה |
| homeLoadFailed | Couldn't load | تعذّر التحميل | הטעינה נכשלה |
| tryAgain (G18) | Try again | حاول مجددًا | נסו שוב |
| homeOffline | Offline · {time} | غير متصل · {time} | לא מחובר · {time} |
| notificationsTitle | Notifications | الإشعارات | התראות |
| notificationsEmpty | Nothing new | لا جديد | אין חדש |
| a11yBellUnread | Notifications, new | الإشعارات، جديد | התראות, יש חדש |
| a11yBell | Notifications | الإشعارات | התראות |
| moreMessages | Messages (reuse navMessages) | الرسائل | הודעות |
| waysOpensOn | Opens on | يفتح على | נפתח ב־ |
| waysOpensOnHome | Home | الرئيسية | ראשי |
| waysOpensOnKeypad | Keypad (reuse navKeypad) | لوحة الأرقام | לוח מספרים |
| **Cards** | | | |
| cardAccountantRequest | {accountant} asked for {n} receipts | {accountant} طلب {n} إيصالات | {accountant} ביקש/ה {n} קבלות |
| cardAccountantRequestAction | Send | إرسال | שליחה |
| cardNeedsReceiptDeadline | {n} expenses need a receipt by {date} | {n} مصاريف ينقصها إيصال قبل {date} | ל־{n} הוצאות חסרה קבלה עד {date} |
| cardNeedsReceiptAction | Scan | مسح | סריקה |
| cardToIssue | {customer}: payment without document | {customer}: دفعة بلا مستند | {customer}: תשלום ללא מסמך |
| cardToIssueAction | Issue | إصدار | הפקה |
| cardOverdue | {customer}: {document} overdue | {customer}: {document} متأخرة | {customer}: {document} באיחור |
| cardOverdueAction | Remind | تذكير | תזכורת |
| cardChequeToClear | Cheque to {supplier} clears {date} | شيك إلى {supplier} يُصرف {date} | שיק ל־{supplier} נפרע {date} |
| cardChequeToClearAction | Cleared | صُرف | נפרע |
| cardBillDue | Bill from {supplier} due {date} | فاتورة من {supplier}، موعد الدفع {date} | חשבון מ־{supplier}, לתשלום עד {date} |
| cardBillDueAction | Record payment | تسجيل دفعة | רישום תשלום |
| cardBooksCheck | Books check: {n} to fix | فحص الدفاتر: {n} للتصحيح | בדיקת הספרים: {n} לתיקון |
| cardBooksCheckAction | Fix | تصحيح | תיקון |
| cardVatPeriod | VAT report {period} due {date} | تقرير {period} موعده {date} | דוח מע״מ {period} עד {date} |
| cardVatPeriodAction | Open | فتح | פתיחה |
| cardBusinessDetails | Business details missing | تفاصيل العمل ناقصة | חסרים פרטי העסק |
| cardBusinessDetailsAction | Add | إضافة | הוספה |
| nudgeFirstDocument | Issue your first document | أصدر أول مستند | הפקת המסמך הראשון |
| nudgeFirstReceipt | Scan your first receipt | امسح أول إيصال | סריקת הקבלה הראשונה |
| nudgeFirstCustomer | Add a customer | أضف زبونًا | הוספת לקוח |
| **Reused** | `quickEntryIssueDocument`, `receiptsScan`, `quickEntryChequeIn`, `quickEntryChequeOut`, `quickEntryStatement`, `navIncome`, `navExpenses`, `navSpecial`, `navCustomers`, `navMessages`, `navKeypad`, `accountWaysGroup` | | |

Arabic plurals in ICU (=1, =2, few, other) as `receiptsScanPagesNotSaved` does; the table shows the "few" form. Overdue agrees with the document's gender (الفاتورة … متأخرة / الإيصال … متأخر): the builder passes the kind. Hebrew verb gender: the accountant's gender is unknown → recommend the noun form ("שאלה מ־{accountant}" etc.) in the native pass.

Note: existing keys `retry` / `supportErrRetry` read «إعادة المحاولة» / «أعد المحاولة»; G18 says one wording, Try again. MUT-2047 picks; this deck uses G18.

---

## 6. Decisions (principle · research)

| # | Decision | Principle | Research behind it |
|---|---|---|---|
| D1 | Needs you shows at most 4 cards, then Show all (no number) | Calm (5); Fewest decisions (3) | QuickBooks Home widget: top four + View all. Count dropped: "no counts list" and dot-not-count (Basel). |
| D2 | One line + one named action per card; no "View" alone | Says only what's needed (8) | QuickBooks Needs Attention one CTA; research §3 "buttons name the next action". |
| D3 | Cards recompute on every payment/message push and on resume; handled cards leave at once | Trust (Craft) | QuickBooks community: paid invoice still shown overdue destroys trust. |
| D4 | Nudges only when data is missing; never beside real cards once the profile is going; no marketing cards | Calm (5); Nothing to set up (2) | Shopify setup tasks for new stores (steal); Shopify rotating insights beside tasks (avoid). |
| D5 | No totals, no money on cards; counts only where the object is plural (3 scans) | Basel's rule | Shopify/Xero/Wave metric blocks (avoid). |
| D6 | Card rank by urgency (overdue → due ≤ 7 days → open → nudge), as the MUT-2043 payload ranks it | Fewest decisions (3) | QuickBooks priority ranking. Open question 10: move `accountant_request` up the tie order (research §1: the person's backlog is the accountant's blocker). |
| D7 | Documents section: 5 newest, chip only for `HomeDocument.problem` (Not sent, Failed, Cancelled, Awaiting allocation) | Status only when wrong (Basel) | DESIGN.md state-chip rule. |
| D8 | Bell = person-level "what came in" (accountant + pushed reminders), not a copy of Needs you | Calm (5) | GitHub/Linear inbox dot-not-count; QuickBooks keeps "Needs attention" and the activity pane apart. |
| D9 | Widgets and quick actions open the Record sheet over Home, not the old full Capture | Starts where they are (1); Spatial consistency | ADR-601 d4; sheet comes from and returns to the (+) (apple-design §7). |
| D10 | Opens on is per device | Flexibility | A person may want Keypad on the phone and Home on the iPad. Same storage as default capture profile. |
| D11 | Hiding More › Open is safe only because every Open queue has a card type (§9) | No lost function | MUT-1929 revision 3 (queues in More with a dot): Home now carries them. |

---

## 7. Bell content (settled: MUT-2061 D4; server MUT-2083, portal MUT-2084)

Basel already decided the content: **messages, requests, reminders**. Concretely the list shows four kinds, person-level across the person's profiles, newest first:
1. **Accountant messages** (one row per thread, latest message wins) and **document inquiries** (MUT-1561).
2. **Accountant requests** (receipts asked, `receipts_asked`).
3. **Pushed reminders** (ADR-531 events): receipts ready, period ready, accountant accepted.
4. Nothing else in v1: **not** the Needs you cards (Home is the to-do place, the bell is "what came in"), no marketing, no weekly guide mail.

UX recommendations around it (not content): dot (no count, `notificationsUnread` on `/v1/me`) when anything arrived since the list was last opened; opening the list clears the dot; each row keeps its own unread dot until opened; rows deep-link as the push does, on the profile they name; with more than one profile, each row's second line names the profile. Personal profiles: no bell in v1. Portal: same list from `GET /v1/me/notifications` (MUT-2083), popover from the bell (MUT-2084).

---

## 8. Notes for the builder (ADR-487 / 532 / 601)

- **ADR-601** is the spec of the bar. `barItemsFor` gains `BarItem.home` and `BarItem.record`; business/firm with `hasBusinessHome` and Opens on = Home → `[home, income, record, expenses, more]`, record dead centre (`barWeightsFor`). Otherwise exactly today's ADR-532 lists.
- **ADR-532** still holds for personal, submitter, accountant bars. The Messages page itself is unchanged; it is now reached from More on business/firm. A push tap still opens the thread over Messages (point 5); Back → Messages → Back → Home. The Messages count badge moves to a dot on More (`moreDotProvider` = unread messages on any profile; the Open-queue dot reason goes away on business/firm since Open is hidden).
- **ADR-487**: Home is a browsing page with its own profile (`pageProfileIdProvider(ProfilePage.home)`), chip on the trailing edge, reset R from the bar, deep links open on the profile they name. The bar follows **Capture's profile kind** (point 5), so picking a personal profile in Home's chip switches Capture's profile and the bar (§3.8). Keep "no global current profile": the bell is person-level, the cards are the page profile's.
- Bell content and endpoints: MUT-2083 (`GET /v1/me/notifications`, `notificationsUnread` on `/v1/me`), MUT-2084 portal bell. Bell icon `MBellIcon`, Home `MHomeIcon`, (+) `MAddIcon`, More `MSpecialIcon`; cards reuse `MReceiptIcon`, `MTaxInvoiceIcon`, `MChequeIcon`, `MBooksCheckIcon`, `MMessagesIcon`, `MScanIcon`, `MFileIcon`, `MInboxIcon`. Missing: a VAT/period glyph and a "customer" glyph for cards, if the moments pass wants them (order through Claude Design; leave the slot empty otherwise).
- Events per shape.md; `home_card_shown` once per card per day, not per render.

---

## 9. Card catalogue (aligned with the MUT-2043 payload in `plan.md`)

Payload rules (plan.md, MUT-2043): cards are **per item** (a customer, a document, a bill, a cheque) or one aggregate where the object is plural (`count`); each card has `urgency` **overdue → due (≤ 7 days) → open → nudge**; within overdue most days late first, within due soonest first; ties by type order (vat_period_due, business_details_missing, to_issue, overdue_owed, needs_receipt, cheque_to_clear, bill_due, books_check, accountant_request), then subject name; **≤ 3 cards per type** (the rest in `overflow[type]`), **≤ 8 cards total**; nudges only when no real card exists. Phone shows the first 4 (iPad 6); **Show all** opens a sheet with all 8 and, per type with overflow, one "All" link to that type's page. The overflow number is not shown (dot-not-count, no counts list).

| Type | Source (server, code-today-server.md) | One line (no amounts) | Action → target | Urgency | Disappears when |
|---|---|---|---|---|---|
| vat_period_due | `reminders/period-view.ts` (lifted from period-status) | VAT report {period} due {date} | Open → VAT period page | due ≤ 7 days, overdue after; hidden for exempt dealers | filed / confirmed |
| business_details_missing | `detailsGaps` / `taxIdentityGaps` (where `canIssueOn`) | Business details missing | Add → profile settings › invoicing | open (overdue if an issue was refused) | details complete |
| to_issue | `toIssueListOf` (where `canIssueOn`) | {customer}: payment without document | Issue → issue flow prefilled | open | issued or marked Without document |
| overdue_owed | overdue receivables (OVERDUE_SHOWN rules); **the server skips a customer reminded in the last 3 days** (last reminder sent, any channel) | {customer}: {document} overdue | Remind → reminder sheet (MUT-602) | overdue, most days late first | collected; hidden 3 days after a reminder (settled by Basel 2026-12-16), back on day 4 if still unpaid |
| needs_receipt | `needsReceiptCounts` (+ VAT period end) | {n} expenses need a receipt by {date} | Scan → Expenses › Needs receipt | due when the period closes ≤ 7 days, else open | n = 0 |
| cheque_to_clear | `cheques/service.ts` | Cheque to {supplier} clears {date} | Cleared (in place, Undo) | due / overdue by date | cleared or bounced recorded |
| bill_due | `bills` + `billRules` | Bill from {supplier} due {date} | Record payment → payment sheet | due / overdue by date | paid |
| books_check | `booksCheck.latest` | Books check: {n} to fix | Fix → Books check | open | n = 0 |
| accountant_request (owners) | `/v1/me/accountant-requests` scoped to the profile | {accountant} asked for {n} receipts | Send → the request | open | everything sent or request closed |
| nudge_business_details | `getStartedFactsOf` | Business details missing | Add | nudge 1 | fact true |
| nudge_first_document | `getStartedFactsOf` | Issue your first document | Issue | nudge 2 | fact true |
| nudge_first_receipt | `getStartedFactsOf` | Scan your first receipt | Scan | nudge 3 | fact true |

Not Needs you cards (they live elsewhere on Home): **document inquiries and accountant messages** are the Accountant section (`accountant.openInquiries`, `unreadThreads`, `latest`); **to-review scans** stay on Expenses (portal Home's rule); quotes, allocation refusals, payroll and Form 101 are not v1 cards.

Documents section: `HomeDocument.problem` drives the only chip (`not_sent`, `failed`, `cancelled`, `awaiting_allocation`); healthy rows have none (status only when wrong). The wireframe shows «لم تُرسَل» / Not sent on one row; an overdue document carries no chip here (its card says it).

---

## 10. Wireframe alternatives (see `wireframes.html`)

| | Thesis | Best at | Costs | Learns from |
|---|---|---|---|---|
| **A · Stream** | One ranked column: cards are full-width rows (line + action), top 4 then Show all; sections follow as plain lists. | Calm, predictable, best with large text and VoiceOver (one reading order), cheapest to build, organised (Basel's no-clutter rule). | Little hierarchy between the first and fourth card; the morning "one thing" is less loud. | QuickBooks Needs Attention (ranked list, top four, one CTA). |
| **B · Focus** | The top-ranked item is one large Focus card with a filled button; the next 3 sit under it as compact one-line rows with text-button actions. | The 30-second morning glance: one obvious next step (principle 3). Nudges read as a guided start on day one. | Two card styles to build and test; when two items are equally urgent the Focus card overstates one; the focus jumps when it is handled. | Shopify Home (one guide card with next task) + Things/Reminders "Today". |
| **C · Shelves** | Each section is a labelled shelf; Needs you is a horizontal carousel of square cards (peek next), quick actions a 2×2 tile grid with art, documents a list. | Most "app home" feel; quick actions very visible; room for illustration (moments pass). | Cards off-screen are missed (carousel); RTL swipe direction and VoiceOver are harder; tallest Home; more art to order. | Shopify grouped cards + Morning's tile grid (steal the speed, avoid the grid-as-home). |

**Basel picked A (2026-12-16). B and C are rejected.** Original recommendation: A. It fits Basel's standing rules best (no clutter, status only when wrong, minimal copy), holds at the largest text sizes, and does not hide work behind a swipe. B's Focus card is a good later refinement if `home_card_tapped` shows people act mostly on the first card.

---

## 11. Product questions

Settled by Basel on 2026-12-16:
1. The (+) sheet is the **Record** sheet everywhere (تسجيل / רישום).
2. What the bell lists: MUT-2061 D4 (§7).
3. Opens on = Keypad on a business profile gets **exactly today's ADR-532 bar**.
4. In that mode, **Notifications is a row in More** with the dot.
5. After Remind, the overdue card **hides for 3 days** and comes back if still unpaid (server rule, §9).

Taken as recommended (no answer needed unless Basel objects; the wireframe shows them):
6. No bell on personal profiles in v1 (shape Q2).
7. A card handled in place folds away with Undo for 5 s; a card handled through a flow is gone when the flow finishes (§3.11).
8. Show all opens a sheet with every card in the same style, without a number.
9. On business/firm with Opens on = Home, More's dot means unread messages only.

Still open:
10. **`accountant_request` is last in the tie order.** An accountant waiting on receipts blocks their VAT work. *Recommended: put it right after `vat_period_due`* (it stays `open`, so overdue and due items still come first).

---

## 12. Final state inventory for A (adds to §4)

| Screen | State | A shows |
|---|---|---|
| Home | Data | Header: title «الرئيسية», bell (dot when new), chip trailing. Needs you: up to 4 full-width cards (icon, one line, one tonal action 44 pt), Show all link in the section header. Quick actions: 4 tiles in one row. Documents: 5 rows, chip only for a problem. Accountant: thread and inquiry rows with unread dots, or the Invite card. A fade where content meets the floating bar. |
| Home | Handled in place | Card folds away, toast with Undo above the bar for 5 s |
| Home | All clear | One quiet line «لا شيء ينتظرك» in place of cards; no Show all; other sections as Data |
| Home | Empty | Up to 3 nudges (lavender, dashed), Quick actions, no Documents, Invite card |
| Home | Loading | Real header and quick actions; skeleton cards, documents and accountant after 400 ms |
| Home | Section failed | That section shows one row «تعذّر التحميل» with «حاول مجددًا»; Needs you `partial` shows no error |
| Home | Offline | Butter chip «غير متصل · 08:40» under the header; server actions disabled; Scan and Record live |
| Home | Largest text | Action drops under the line (indented to the text); quick actions become full-width rows |
| Show all | Open | Bottom sheet from the link, every card (≤ 8) in the same style; in-place actions work there too |
| Record sheet | Home / Income / Expenses | Rows per §4; keypad on Expense; Save |
| More | Opens on = Home | Add tiles; no Open block; Customers; **Messages** with dot; Reports, Exchange, Groups |
| More | Opens on = Keypad | Add tiles; Open block with counts as today; Customers; **Notifications** with dot; Reports… (Messages is in the bar) |
| Notifications | Phone | Page pushed from the bell, Back «‹ الرئيسية»; rows newest first, unread bold with a dot, profile name on line two |
| Notifications | iPad | 400 pt popover anchored under the bell |
| Notifications | Portal | 380 px popover under the bell; bottom sheet under 760 px |
| Ways to log | — | Default profile radios, **Opens on: Home / Keypad**, Shortcuts, Receipts by email |
| iPad | Portrait / landscape | Two columns; Needs you up to 6 cards |

---

## 13. Apple-design pass on A (each finding fixed in `wireframes.html`)

| # | Finding | Principle (apple-design) | Fix |
|---|---|---|---|
| F1 | Unread dots were rose, the colour DESIGN.md keeps for problems; an unread message is not a problem | Craft · Basel's status-only-when-wrong | Dots on the bell, More and the Messages row use the accent (`primary`) |
| F2 | Card actions (36 pt) and Show all (32 pt) were under the 44 pt target | Flexibility / accessibility | All actions and links ≥ 44 pt |
| F3 | No press feedback | Response (§1): feedback on touch-down | 0.96 scale on press (`MMotion.pressScale`, 120 ms); Reduce Motion: a dim instead of the scale |
| F4 | The Notifications list rose from the bottom though the bell sits at the top | Spatial consistency (§7): a surface comes from and returns to its trigger | Phone: a page pushed from the bell, with Back. iPad: a popover anchored to the bell |
| F5 | Content ran hard into the floating glass bar | Materials (§12): scroll edge effects instead of hard cuts | A fade where content meets the bar; Reduce Transparency: a solid bar |
| F6 | A card handled in place just vanished; nothing showed what happened and there was no way back | Agency: forgiveness, undo not "are you sure?"; Interruptibility (§3) | Fold-away exit + Undo toast for 5 s; Undo reverses from the live position, also mid-exit |
| F7 | All clear, largest text and the Show all sheet were described but not drawn | Process: a prototype beats a static description | Drawn as frames |
| F8 | At the largest Dynamic Type sizes, the line and the action fought for one row | Typography (§15): scale the layout with the text | Action wraps under the line; quick actions become rows |
| F9 | The Record sheet and the card exit had no motion spec | Behaviour over animation (§4): springs, critically damped unless a flick precedes | Sheet: `MMotion.sheetOpen` / `sheetClose` springs, follows the finger on drag-down and keeps the release velocity; card exit: `MMotion.spring`, no overshoot; haptic on the same frame (§13) |

Not changed, on purpose: cards stay one style (A's thesis); no swipe-to-dismiss in v1 (shape "Later"), so there is no gesture that needs rubber-banding on Home.

---

## 14. What the refinement changed from what Basel saw

1. The unread dots changed from rose to the accent (F1).
2. Card buttons and links are taller: 44 pt (F2).
3. **Notifications on the phone is a page pushed from the bell, not a bottom sheet** (F4). The content is unchanged. It is the only change to a flow he saw.
4. New frames: handled with Undo, All clear, largest text, Show all, Opens on = Keypad (with the Open block back in More in that mode).
5. The alternative switch defaults to A; B and C carry a "rejected" note.

---

## 15. Moments candidates (for the moments-designer)

| Moment | Where (wireframe placeholder) | Candidate | Note |
|---|---|---|---|
| A card handled in place leaves | `p-handled`, caption `[D? motion: card exit]` | motion + light success haptic | Fold, cards below settle; Undo reverses. Calm, no celebration |
| All clear | `p-clear`, `[D? still: all clear, optional]` | still (small), or none | Basel's rule: no praise sentence. Recommend no art unless it is tiny and quiet |
| Nudges (empty profile) | `p-empty`, `[D? still: nudge art]` | 3 small stills, one per nudge | Must fit the custom icon/illustration set; could reuse Get started scenes (DESIGN.md Scenes) |
| Record sheet opens from (+) | `r-home`, `r-inc`, `r-exp` | motion (sheet spring from the (+)), selection haptic on open | Existing Capture save moment (MUT-627) stays the commit moment, unchanged |
| (+) first-run hint | §3.1 `[D? motion: + first-run pulse]` | one press-feedback pulse, once | Reduce Motion: none |
| Record save | Record sheet → confirm sheet → save moment | existing MUT-627 motion and haptic | Reuse, do not redesign |
| Bell dot appears | header bell, More dot | none, or a single soft fade-in | Calm: no badge bounce, no sound |
| Notifications page push | `b-bell` | standard push transition | Platform default; nothing custom |
| Show all sheet | `s-all` | sheet spring from the link | Platform default sheet |
| Quick action tiles | `[icon: …]` placeholders | icons only from the set | No VAT-period glyph or customer glyph exists; order through Claude Design if cards need them |
| Home first open after the flag | §3.1 | none | No "what's new" sheet (minimal copy) |
