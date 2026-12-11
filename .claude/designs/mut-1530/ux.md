# MUT-1530 UX: phone and iPad navigation per profile kind (final)

> **Superseded (2026-12-11):** the "Last saved" strip, its reserved room above the bar and the
> entries sheet opened from it (MUT-1538) were dropped by Basel on 2026-12-09 for the grabber design:
> a swipe up on the bar, the grabber tap or the Saved chip opens the feed sheet «ما سجّلته» (MUT-1554,
> ChipSpec/SheetSpec), with the `ProfileChip` in its header; iPad's feed card carries the same chip.
> MUT-1538 closed as won't do. Read every strip mention below as history. ADR-487 points 3 and 6 are current.

epic-ops ux-architect, 2026-12-09 (final), for the planner (plan-mut-1530). Covers MUT-1531 (personal bar), MUT-1532
(profile switcher), MUT-1533 (remove the 3-dots menu) and MUT-1536 (Income, Expenses and Customers pages; Last saved
strip and feed sheet). It is one design on Basel's MUT-1536 wireframe **"MTB3A Bar Pages"**, with every choice
decided. Wireframes: `wireframes.html`; its review toggles are device, language, theme, state, text and account
(Sami / Personal only / Carmel Office submitter).

**Memory override:** the profile chip in Capture's top bar overrides the MUT-629 memory "no profile pill in the
header", by Basel's word of 2026-12-09. Capture's old profile pill under the amount is removed.

## 1. Decided

**Basel, 2026-12-09:**
1. The profile chip in the top bar is the working switcher on Capture, on every page and in the feed sheet's header.
2. The bar follows Capture's chip. A personal profile's bar is record-only: no Customers and no issuing.
3. **R:** a page opened from the bar starts on Capture's profile. A visit keeps its pick through drill-ins; a link or
   notification opens on the profile it names.
4. The Expenses badge counts To review across every profile. Expenses' chip list shows each profile's count.
5. A firm submitter's bar is Expenses · keypad · More.
6. On personal the keypad stays dead centre and More takes the freed width.
7. The feed is the Last saved strip above the bar. iPad keeps the feed card beside Capture.
8. The 3-dots menu is removed:
   - Issue a document becomes Income's primary action, on issuing profiles only;
   - the invoice inbox becomes «من نظامك» on Income;
   - Bills becomes a chip on Expenses;
   - From email moves to Account › Ways to log.
9. «Special features» becomes More / المزيد / עוד.
10. The Review Desk copy (§6) is approved.

**Planner decisions:**
- The feed sheet opens on the profile of the entry the strip shows.
- Unsorted keeps the default profile's bar.
- A personal profile with no income rules hides Income on its bar.

## 2. Information architecture

### Top bar (every screen except the You pages)
- **Leading edge:** the You island (avatar) on Capture; the back button on pages.
- **Trailing edge:** the **profile chip** (role dot, name, expand icon). It sits top-right in English and top-left in
  Arabic and Hebrew.
- **What the chip is:**
  - On Capture it is Capture's recording profile, and it decides the bar.
  - On a page it is that page's own switcher.
  - The feed sheet (phone) and the feed card (iPad) carry the same chip in their header.
- **The chip's list:**
  - Personal first, each row with its role dot, and a check on the current profile.
  - On Capture it adds Unsorted and This profile.
  - On Expenses each row shows that profile's To review count.
  - On Customers it lists business and firm profiles only.
- **One profile only:** the chip is a plain label (no expand icon, not tappable).
- **Not on the You pages** (Account, Ways to log): they belong to the person (ADR-472).
- **No 3-dots** anywhere.

### Objects and names

| Object | ar | en | he | Phone | iPad |
|---|---|---|---|---|---|
| Capture | (keypad: لوحة الأرقام) | Keypad | לוח מספרים | Home: kind toggle, amount, shortcut chips, keypad, Save, Last saved strip, bar | Keypad box 430×640 with the feed card beside it (MUT-968); no strip, no sheet |
| Profile chip | the profile's name | | | Top bar, trailing edge | Same |
| Income | الدخل | Income | הכנסות | Bar, 1st | Bar; list \| detail |
| Income chips | المستحق · المستلَم · الكل \| للإصدار · المستندات · من نظامك | Owed · Received · All \| To issue · Documents · From your system | חוב פתוח · התקבל · הכול \| להפקה · מסמכים · מהמערכת שלך | Opens on Owed. To issue and Documents only on profiles that issue. From your system only on business-owned profiles that get invoices from their own POS/ERP. Personal: no chips | Same |
| Issue a document | إصدار مستند | Issue a document | הפקת מסמך | Filled button at the head of Income, issuing profiles only | Same |
| Expenses | المصاريف | Expenses | הוצאות | Bar, 2nd, with the To review badge (all profiles) | Bar; split |
| Expenses chips | الكل · للمراجعة · فواتير · إيصالات · ينقصها إيصال | All · To review · Bills · Receipts · Needs receipt | הכול · לבדיקה · חשבונות · קבלות · חסרה קבלה | Opens on To review when something waits, else All. Bills only where the profile can see bills | Same |
| Customers | الزبائن | Customers | לקוחות | Bar, 4th, business and firm only. Search, sort chips Owed / Name, rows (name, owed amount or "Nothing owed", a tag) | Same; a row opens the customer screen in the detail pane |
| More | المزيد | More | עוד | Bar, 5th (special icon until MUT-1535) → sheet: Currency exchange, Groups | Same; 540pt form sheet |
| Last saved strip | آخر حفظ | Last saved | נשמר לאחרונה | 40pt glass line in a 44pt tap area between Save and the bar; its room is always reserved | — |
| Feed sheet / card | ما سجّلته | What you logged | מה שרשמת | Bottom sheet from the strip: medium and large detents, day headers, its own chip | Feed card beside Capture |
| Ways to log › Receipts by email | طرق التسجيل › الإيصالات بالبريد | Ways to log › Receipts by email | דרכי רישום › קבלות במייל | Account › Ways to log (exists) | Same |

Reports, the Unsorted inbox, reminders and the accountant desk stay cross-profile and are not touched.

### The bar follows Capture's chip

| Capture's chip | Bar (reading order) | Layout (start %, width %) |
|---|---|---|
| Business; firm owner or bookkeeper | Income · Expenses · [keypad] · Customers · More | 20 each |
| Personal; signed out | Income · Expenses · [keypad] · More | 0/20, 20/20, **40/20**, 60/40 |
| Personal with no income rules | Expenses · [keypad] · More | thirds, keypad in the middle |
| Firm submitter | Expenses · [keypad] · More | thirds, keypad in the middle |
| Unsorted | the default profile's bar | |

The keypad is lit and its centre never moves. The bar changes shape with the standard spring (MMotion.spring,
420 ms) and only cross-fades under Reduce Motion. Under 360pt or at Largest text the labels drop to icons.

### Old entry points → new homes

| Today | New home |
|---|---|
| Profile pill under Capture's amount | The top-bar chip on Capture |
| ⋯ › Issue a document | Income › Issue a document (issuing profiles) |
| ⋯ › Issued documents | Income › Documents |
| ⋯ › الفواتير (invoice inbox) | Income › «من نظامك» with its count |
| ⋯ › Bills | Expenses › Bills |
| ⋯ › From email | Account › Ways to log › Receipts by email (`receipt_email_sheet_opened` from `ways`) |
| Bar Income / Customers → Recent segments | Their own pages (`/capture/income`, `/capture/customers`) |
| Bar Expenses → `/capture/receipts` | The Expenses page (the receipts screens reused as its views) |
| Recent's Entries / Income / Customers switch | Removed |
| `mutaba3a://recent`, `/capture/recent` | Capture with the feed sheet open at medium (iPad: Capture with the feed card) |
| `/capture/recent?segment=income\|customers` | Redirect to the Income / Customers page |
| Universal links `/p/:id/owed`, `/payments`, `/clients*`, `/expenses*` | The page on profile `:id` |
| Customers link on a personal profile | One line and one button (§4, flow 7) |

## 3. Journeys

**Two-hat owner, first day.**
- Capture opens on Sami Studio. The chip at the top names the profile, and the 3-dots is gone.
- They type ₪42 for a coffee, tap the chip and pick Personal. The bar was hidden while they typed; on Save it comes
  back in the personal shape, with the keypad where it was. The strip reads «آخر حفظ · قهوة · ₪42 · 09:14».
- Taps Income: the title is الدخل, the chip says Sami Studio, Issue a document leads the page, and it opens on Owed.

**Same person, the hundredth time.**
- The thumb lands on the keypad without looking.
- The Expenses badge says 6. The chip's list shows Sami Studio 3 · Carmel Office 2 · Personal 1, so one tap lands
  where the work waits.
- In the evening they pull up the strip to see «ما سجّلته», and switch the sheet's chip to look at another profile.

**Personal-only person.**
- Bar: Income · Expenses · keypad · More. They never see Customers or issuing.
- Every chip is a plain label. Income lists money in by date; Expenses shows its chips without Bills.

**Firm submitter (Carmel Office).**
- Bar: Expenses · keypad · More. Expenses works as for everyone.
- Income and Customers links show the "you need" pattern with Switch.

## 4. Flows and edges

1. **Switch Capture's profile.** Tap the chip; the list opens anchored to it (it scales from the chip's edge in
   160 ms). Pick a profile: a selection haptic fires, the bar changes shape and focus returns to the chip. Coming
   back from any page resets Capture to the default profile (MUT-629).
2. **Open a page from the bar.**
   - The page starts on Capture's profile; Unsorted → the default profile.
   - A visit keeps its pick through drill-ins and back.
   - Expenses picks its first view: To review when something waits, else All.
3. **Switch a page's profile.** Tap the page's chip and pick. Only that page changes: Capture's profile and the
   other pages keep theirs.
4. **Issue.** Income → Issue a document → the existing flow's document-type step. Personal profiles have no entry.
5. **Last saved → What you logged.**
   - Tap or swipe up the strip: the sheet rises from it to the medium detent.
   - Drag the grabber to large, or down to close; the snap is projected from the drag's speed.
   - Escape (iPad keyboard) closes it.
   - The sheet opens on the profile of the entry the strip shows, and its own chip switches it.
   - The strip and the bar step aside while an amount is typed; the strip's room stays reserved, so the keypad and
     Save never move.
6. **`mutaba3a://recent`** opens Capture with the sheet at medium, on the default profile.
7. **Customers on a personal profile** (deep link or an old route only):
   - one line: «لإدارة الزبائن تحتاج ملفًا تجاريًا»;
   - one primary button: «انتقل إلى {business}», which keeps the page on Customers and switches its chip, or, with
     no business profile, «+ أنشئ ملفًا تجاريًا», which opens the existing new-profile flow.

Edges:
- **Signed out:** works as personal. One profile, so the chip is a label; no Customers, no issuing, no Receipts by
  email.
- **Offline:**
  - lists keep their cache with «دون اتصال · يعرض 09:12»;
  - a profile never loaded shows «You're offline.» (existing);
  - Issue is disabled; the badge keeps its last count;
  - the strip shows what was saved on this phone, waiting to sync as today.
- **Profile deleted or access lost while open:**
  - the page falls back to the default profile with the existing profile-gone toast;
  - Customers with no business left shows flow 7;
  - a Capture chip on a deleted profile resets to the default.
- **Profile with no income rules:** Income is hidden on its bar. Capture's income kind already can't target it.
- **Notification or link naming a profile:** opens on that profile.
- **Largest text / under 360pt:**
  - bar labels drop to icons;
  - chips scroll;
  - titles wrap;
  - the chip's name truncates before its icon;
  - the strip grows with its text, and its reserved room grows with it.
- **iPad:**
  - pages are a `ListDetailSplit`: a 300pt list in portrait, 380pt in landscape, with the first row selected;
  - the chip is in the top bar;
  - Capture keeps the feed card;
  - More opens as a 540pt form sheet;
  - Escape closes menus and sheets, and pointer hover tints rows and chips.

## 5. State inventory

| Screen | States |
|---|---|
| Capture (phone) | Chip on business, firm, submitter, personal or Unsorted. Typing (strip and bar step aside). Nothing saved yet (strip room blank). Badge with the all-profile count; none at 0. Largest text (icon-only bar, taller strip). Offline (unchanged) |
| Capture chip list | Profiles, then Unsorted, then This profile. The income kind disables profiles with no income rules |
| Capture (iPad) | Keypad box and feed card; the card can be empty «لا قيود بعد», loading or offline |
| Income | Business: all chips with counts. Firm: Owed · Received · All. Personal: no chips. Also loading (skeleton after 400 ms), empty «لا شيء في {profile} بعد», offline line, offline and never loaded |
| Expenses | Opens on To review or All. Bills only where allowed. Empty To review «لا شيء للمراجعة.»; other views empty. Loading; offline |
| Customers | List sorted by Owed or Name; search with no match; empty, existing `customerListEmpty` «لا زبائن بعد.»; personal (flow 7) with Switch or Create; loading; offline |
| Page chip list | Check on the current profile. Expenses adds counts; Customers shows no personal. One profile: label |
| Feed sheet | Medium or large; by day; empty «لا قيود بعد»; loading; offline |
| More sheet | Currency exchange (if `conversions` is writable); Groups (if `showsGroups`, none for a submitter) |
| Ways to log | Shortcuts; Receipts by email (paid plan, feature on) |

## 6. Copy deck (approved on the Review Desk, 2026-12-09)

| Key | ar | en | he |
|---|---|---|---|
| navMore | المزيد | More | עוד |
| lastSaved | آخر حفظ | Last saved | נשמר לאחרונה |
| feedTitle | ما سجّلته | What you logged | מה שרשמת |
| a11yLastSaved | آخر حفظ: {what} {amount} {time} | Last saved: {what} {amount} {time} | נשמר לאחרונה: {what} {amount} {time} |
| incomeFromSystem | من نظامك | From your system | מהמערכת שלך |
| customersNeedBusiness | لإدارة الزبائن تحتاج ملفًا تجاريًا | You need a business profile to manage customers | לניהול לקוחות צריך פרופיל עסקי |
| customersSwitchTo | انتقل إلى {profile} | Switch to {profile} | מעבר ל{profile} |
| customersCreateBusiness | أنشئ ملفًا تجاريًا | Create a business profile | יצירת פרופיל עסקי |
| customersNothingOwed | لا شيء مستحق | Nothing owed | אין חוב פתוח |
| customersSearch | ابحث | Search | חיפוש |
| customersSortName | الاسم | Name | שם |

Existing strings, reused unchanged:
- navIncome, navExpenses, navCustomers;
- incomeViewOwed (also the Owed sort chip), incomeViewReceived, incomeViewAll (also Expenses' All), incomeViewToIssue,
  incomeViewDocuments;
- receiptsStatusToReview, needsReceiptTitle;
- issueMenuIssue, recentOffline, recentEmptyProfile, receiptsEmptyToReview, recentEmptyAllTitle, customerListEmpty;
- emailInTitle, accountWaysGroup, settingsShortcuts, captureTargetUnsorted, captureProfileMenuThisProfile;
- a11yRecentPill «يعرض {name}» (page chips), a11yTargetButton (Capture's chip), specialExchange/Groups and their lines.

Notes:
- The Bills chip uses the rev. 3 word «فواتير» / חשבונות; today's `billsTitle` «فواتير الموردين» stays the Bills
  screen title.
- The Customers empty state has no Add button: none exists today and none was approved.
- Dates use Levantine months (كانون الأول) and times are 24-hour. There are no money totals on Capture.

## 7. Decisions with principle

| # | Decision | Principle | Source |
|---|---|---|---|
| D1 | The top-bar chip is the one switcher (Capture, pages, sheet) | Familiarity; Wayfinding | Basel |
| D2 | The bar shows only what Capture's profile can do; nothing greyed | Purpose | Basel; Revolut, PayPal |
| D3 | The keypad's centre never moves; More takes the freed width | Spatial consistency | Basel |
| D4 | A page's chip never changes Capture's profile or another page | Agency; Calm | Basel |
| D5 | Pages start on Capture's profile (R) | Fewest decisions | Basel |
| D6 | The badge counts all profiles; the chip's list shows where | Starts where they are | Basel; D3 of 2026-11-20 |
| D7 | Issue is Income's primary action on issuing profiles | Simplicity | Morning, PayPal business |
| D8 | The invoice inbox is a counted chip «من نظامك» on Income | Wayfinding | MUT-1533 |
| D9 | The feed sheet opens on the strip entry's profile | Starts where they are | Planner |
| D10 | The strip's room is always reserved; the strip and the bar step aside while typing | Spatial consistency | Bar Pages, MUT-1536 AC5 |
| D11 | Counts only where action waits | Calm | Bar Pages |
| D12 | No chip on the You pages | Two handles (ADR-472) | MUT-1389 |

## 8. Changed against Bar Pages

| Bar Pages had | Now | Why |
|---|---|---|
| Profile chip in the top bar, display only | The working switcher on Capture, every page and the sheet header. Personal first, role dot, check; Capture adds Unsorted and This profile | Basel decision 1 |
| Capture's profile pill under the amount (the app today) | Removed: the chip is Capture's recording profile | Decision 1; overrides the MUT-629 memory |
| One bar for every profile | Personal and signed-out bar is record-only: Income · Expenses · keypad · More, keypad centred, More wide | Decided |
| No firm-submitter case | Submitter bar Expenses · keypad · More | Decided |
| ✦ Special | More / المزيد / עוד (special icon until MUT-1535) | Decision 4 |
| Glyphs ↓ ↑ # ☺ ✦ ⌕ ‹ ⌫ | Our SVGs: expense, income, keypad, people, special, search, back, backspace | Icons only from our set |
| No issue action on Income | Filled Issue a document button, issuing profiles only | The 3-dots goes |
| Income chips end at Documents | Plus «من نظامك» with its count | Home for the invoice inbox |
| Income chips on every profile | Personal Income has no chips | Personal never owes, issues or holds documents |
| Bills chip always | Only where the profile can see bills | `canSeeBills` |
| Top-bar 3-dots | Removed; From email → Ways to log | MUT-1533 |
| Strip 40pt tall | 40pt line inside a 44pt tap area | 44pt targets |
| Art placeholder on personal Customers | Dropped: one line, one button | Minimal copy |
| Chip on every screen | Not on the You pages | ADR-472 |

## 9. apple-design refinement (keeps what Basel saw)

| Principle | Finding | Change |
|---|---|---|
| Response | Chips, the profile chip, bar items, rows and the strip had no press state | Each scales to 0.97 or tints on press, at once |
| Accessibility (44pt) | View and sort chips are 34pt tall | A 44pt tap area around each chip; the drawn chip is unchanged |
| Accessibility (Largest text) | The strip's fixed 40pt line clipped | The line grows with the text and its reserved room grows with it; keypad and Save still never move while typing |
| Accessibility (VoiceOver) | The chip read only a name; the list didn't say which profile was picked | Page chips read «يعرض {name}» (existing); list rows are radio items with a checked state |
| Wayfinding ("how do I get out") | Nothing closed a menu or sheet from an iPad keyboard | Escape closes them |
| Spatial consistency | After a pick, focus was lost | Focus returns to the chip the menu came from |
| Flexibility (iPad pointer) | Rows and chips had no hover | A quiet hover tint |
| Restraint | Considered a medium detent without a scrim, so Capture stays usable under the sheet | Not changed: it would alter what Basel saw |
| Reduced motion / transparency | Bar re-layout and the sheet's rise; glass strip and bar | Unchanged: cross-fades only; solid surfaces under Reduce Transparency |

**Needs Basel: nothing.**

## 10. Moments candidates (for the moments-designer)

Everyday moments stay at the lightest weight tier (MUT-350). None of these earns a still or a Claude Design motion
asset; they are platform motion plus at most one haptic.

| Moment | Still | Motion | Haptic | View |
|---|---|---|---|---|
| Bar re-layout on a profile switch | no | the existing spring (MMotion.spring 420 ms); items slide, Customers fades and scales out; cross-fade under Reduce Motion | none of its own: the pick already fires selection | It mostly happens unseen (the bar is hidden while typing), so no extra emphasis |
| Strip fills after a save | no | the new line cross-fades in place (≤200 ms); no slide, no bounce | none: Save already has its save haptic (MMotion.savePop) | The save is the moment; the strip only confirms it quietly |
| Sheet open and close | no | rises from the strip and returns to it; spring damping 1.0 on a tap, slight bounce (0.8) only after a flick | light impact on settling at a detent after a drag; none on a tap | Standard sheet physics |
| Chip menu | no | scales from the chip's edge (160 ms), opacity only under Reduce Motion | selection click on pick (exists) | Same as today's pill menu |
| Issue a document button | no | press scale only | none | The next screen is the moment, not the button |
| Personal Customers state | no (the art placeholder was dropped) | none | none | One line and one button; calm, not a dead end |

## 11. Dropped variants, and why

- **Pill under the page title (A), chip row (B), floating bottom pill (C):** Basel put the switcher in the top bar.
- **Handle fused to the bar (B), caption under Save (C):** the feed was already picked, the strip above the bar.
- **"+" in Income's nav bar with an action sheet (C):** the filled Issue button was kept.
- **Four equal items on personal, and R/M, badge and submitter options:** decided by Basel; the page shows only the
  chosen design.

## 12. Icon slots

| Slot | Icon |
|---|---|
| Bar | income, expense, keypad, people, special (More, until MUT-1535: **needs more icon**) |
| Kind toggle | expense, income |
| Chip | expand; check in its list; settings on This profile |
| Back (pages), delete key | back, backspace (both mirrored in RTL) |
| Customers search | search |
| From your system chip | inbox |
| Create a business profile | add |
| More sheet rows | convert, trip |
| Ways to log | pin, email-in |
| Offline line | offline |

## 13. For the planner

- **Analytics** (they ship with the tickets; mini-crm `docs/analytics/events.json` first):
  - `nav_bar_opened` gains `profile_kind`;
  - new `profile_chip_switched {surface: capture|income|expenses|customers|feed, profile_kind}`;
  - new `last_saved_opened {from: tap|swipe|deeplink}`;
  - new `income_issue_opened`;
  - `receipt_email_sheet_opened` gains `from: ways`;
  - `invoice_inbox_opened` was never received: check it.
- **More sheet copy:** its one-line descriptions were approved in MUT-1441 but read close to explainer lines.
  Flagged only.
