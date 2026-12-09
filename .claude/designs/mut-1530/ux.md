# MUT-1530 UX: phone and iPad navigation per profile kind (one design)

epic-ops ux-architect, 2026-12-09 (revision 2), for the planner (plan-mut-1530). Covers MUT-1531 (personal bar),
MUT-1532 (profile switcher), MUT-1533 (remove the 3-dots menu) and MUT-1536 (Income, Expenses and Customers pages;
Last saved strip and feed sheet). It is built on Basel's MUT-1536 wireframe **"MTB3A Bar Pages"** and his decisions
of 2026-12-09. Wireframes: `wireframes.html`, one design with the open choices as toggles (iPhone 16, iPhone SE,
iPad portrait and landscape; ar/en/he; light/dark; states; Largest text; accounts Sami / Personal only / Carmel
Office submitter).

**Memory override:** the profile chip in Capture's top bar overrides the MUT-629 memory "no profile pill in the
header", by Basel's word of 2026-12-09 (decision 1). Capture's old profile pill under the amount is removed.

## 1. Information architecture

### Top bar (every screen except the You pages)
- **Leading edge:** the You island (avatar) on Capture; the back button on pages.
- **Trailing edge:** the **profile chip** (role dot, name, expand icon). It sits top-right in English and top-left in
  Arabic and Hebrew. It is the working switcher:
  - on Capture it **is** Capture's recording profile, and it decides the bar;
  - on each page it is that page's own switcher;
  - the feed sheet (phone) and the feed card (iPad) carry the same chip in their header.
- **The chip's list:** Personal first, role dot, a check on the current profile. On Capture it also lists
  Unsorted and This profile. On Expenses each row shows that profile's To review count. On Customers it lists
  business and firm profiles only.
- **One profile only:** the chip is a plain label (no expand icon, not tappable).
- **No chip on the You pages** (Account, Ways to log): they belong to the person, not a profile (ADR-472).
- **No 3-dots anywhere.**

### Objects and names

| Object | ar | en | he | Phone | iPad |
|---|---|---|---|---|---|
| Capture | (keypad: لوحة الأرقام) | Keypad | לוח מספרים | Home: kind toggle, amount, shortcut chips, keypad, Save, Last saved strip, bar | Keypad box 430×640 with the feed card beside it (MUT-968); no strip, no sheet |
| Profile chip | the profile's name | | | Top bar, trailing edge | Same |
| Income | الدخل | Income | הכנסות | Bar, 1st | Bar; list \| detail |
| Income chips | المستحق · المستلَم · الكل \| للإصدار · المستندات · من نظامك | Owed · Received · All \| To issue · Documents · From your system | חוב פתוח · התקבל · הכול \| להפקה · מסמכים · מהמערכת שלך | Opens on Owed. To issue and Documents only on profiles that issue. From your system only on business-owned profiles that get invoices from their own POS/ERP. Personal: no chips | Same |
| Issue a document | إصدار مستند | Issue a document | הפקת מסמך | Filled button at the head of Income, issuing profiles only | Same |
| Expenses | المصاريف | Expenses | הוצאות | Bar, 2nd, with the To review badge | Bar; split |
| Expenses chips | الكل · للمراجعة · فواتير · إيصالات · ينقصها إيصال | All · To review · Bills · Receipts · Needs receipt | הכול · לבדיקה · חשבונות · קבלות · חסרה קבלה | Opens on To review when something waits, else All. Bills only where the profile can see bills | Same |
| Customers | الزبائن | Customers | לקוחות | Bar, 4th, business and firm only. Search, sort chips Owed / Name, rows (name, owed amount or "Nothing owed", a tag) | Same; a row opens the customer screen in the detail pane |
| More | المزيد | More | עוד | Bar, 5th (special icon until MUT-1535) → sheet: Currency exchange, Groups | Same |
| Last saved strip | آخر حفظ | Last saved | נשמר לאחרונה | 40pt glass line in a 44pt tap area between Save and the bar; its room is always reserved | — |
| Feed sheet / card | ما سجّلته | What you logged | מה שרשמת | Bottom sheet from the strip: medium and large detents, day headers, its own chip | Feed card beside Capture |
| Ways to log › Receipts by email | طرق التسجيل › الإيصالات بالبريد | Ways to log › Receipts by email | דרכי רישום › קבלות במייל | Account › Ways to log (exists) | Same |

Reports, the Unsorted inbox, reminders and the accountant desk stay cross-profile and are not touched.

### The bar follows Capture's chip

| Capture's chip | Bar (reading order) |
|---|---|
| Business; firm owner or bookkeeper | Income · Expenses · [keypad] · Customers · More |
| Personal; signed out | Income · Expenses · [keypad, centred] · More (wide) (choice d) |
| Firm submitter | Expenses · [keypad] · More (choice c) |
| Unsorted | the default profile's bar |
| Personal with no income rules | recommend: Expenses · [keypad] · More (not drawn; for the planner) |

The keypad is lit and stays dead centre in every recommended layout. The bar changes shape with the standard spring,
and only cross-fades under Reduce Motion. Under 360pt or at Largest text the labels drop to icons (as today).

### Old entry points → new homes

| Today | New home |
|---|---|
| Profile pill under Capture's amount | The top-bar chip on Capture |
| ⋯ › Issue a document | Income › Issue a document (issuing profiles) |
| ⋯ › Issued documents | Income › Documents |
| ⋯ › الفواتير (invoice inbox) | Income › «من نظامك» chip with its count |
| ⋯ › Bills | Expenses › Bills |
| ⋯ › From email | Account › Ways to log › Receipts by email (`receipt_email_sheet_opened` from `ways`) |
| Bar Income / Customers → Recent segments | Their own pages (`/capture/income`, `/capture/customers`) |
| Bar Expenses → `/capture/receipts` | The Expenses page (the receipts screens reused as its views) |
| Recent's Entries / Income / Customers switch | Removed |
| `mutaba3a://recent`, `/capture/recent` | Capture with the feed sheet open at medium (iPad: Capture with the feed card) |
| `/capture/recent?segment=income\|customers` | Redirect to the Income / Customers page |
| Universal links `/p/:id/owed`, `/payments`, `/clients*`, `/expenses*` | The page on profile `:id`: a link that names a profile wins over R/M |
| Customers link on a personal profile | One line and one button (§3, flow 7) |

## 2. Journeys

**Two-hat owner, first day.**
- Capture opens on Sami Studio. The chip at the top names the profile, and the 3-dots is gone.
- They type ₪42 for a coffee, tap the chip and pick Personal. The bar was hidden while they typed; on Save it comes
  back in the personal shape. The strip then reads "آخر حفظ · قهوة · ₪42 · 09:14".
- Taps Income: the title is الدخل, the chip says Sami Studio, Issue a document leads the page, and it opens on Owed.

**Same person, the hundredth time.**
- The keypad is always in the same spot, so the thumb lands without looking.
- The Expenses badge says 6. The chip's list shows Sami Studio 3 · Carmel Office 2 · Personal 1, so one tap lands
  where the work waits.
- In the evening they pull up the strip to see "What you logged", and switch the sheet's chip to look at another
  profile.

**Personal-only person.**
- Bar: Income · Expenses · keypad · More. They never see Customers or issuing.
- Every chip is a plain label. Income lists money in by date; Expenses shows its chips without Bills.

**Firm submitter (Carmel Office).**
- Bar: Expenses · keypad · More. Expenses works as for everyone.
- Income and Customers links show the "you need" pattern with Switch.

## 3. Flows and edges

1. **Switch Capture's profile.** Tap the chip; the list opens anchored to it (160 ms scale from the chip's edge);
   pick a profile. A selection haptic fires and the bar changes shape. Coming back from any page resets Capture to
   the default profile (MUT-629).
2. **Open a page from the bar.**
   - R (recommended): the page opens on Capture's profile; Unsorted → the default profile.
   - M: the page opens on its last pick.
   - Either way, a visit keeps its pick through drill-ins and back.
   - Expenses picks its first view: To review when something waits, else All.
3. **Switch a page's profile.** Tap the page's chip and pick. Only that page changes: Capture's profile and the
   other pages keep theirs.
4. **Issue.** Income → Issue a document → the existing flow's document-type step. Personal profiles have no entry.
5. **Last saved → What you logged.**
   - Tap or swipe up the strip: the sheet rises from it to the medium detent.
   - Drag the grabber to large, or down to close; the snap is projected from the drag's speed.
   - The sheet opens on the profile of the entry the strip shows, so the entry tapped is first. Its own chip
     switches it.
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
  - the strip still shows what was saved on this phone, waiting to sync as today.
- **Profile deleted or access lost while open:**
  - the page falls back to the default profile with the existing profile-gone toast, and M forgets that profile;
  - on Customers with no business left, it shows the flow 7 state;
  - a Capture chip on a deleted profile resets to the default.
- **Firm submitter:** gets the role bar (choice c). If Basel picks the full set, its Income and Customers pages show
  the flow 7 pattern with Switch.
- **Profile with no income rules:** recommend hiding Income on its bar. Capture's income kind already can't target
  it.
- **Notification or link naming a profile:** opens on that profile.
- **Largest text / under 360pt:** bar labels drop to icons; chips scroll; titles wrap; the chip's name truncates
  before its icon.
- **iPad:**
  - pages are a `ListDetailSplit`: a 300pt list in portrait, 380pt in landscape, with the first row selected;
  - the chip is in the top bar;
  - Capture keeps the feed card (MUT-968), with no strip and no sheet;
  - More opens as a 540pt form sheet.

## 4. State inventory

| Screen | States |
|---|---|
| Capture (phone) | Chip on business, firm, submitter, personal or Unsorted. Typing (strip and bar step aside). Nothing saved yet (strip room blank). Badge All or Shown; no badge at 0. Largest text (icon-only bar). Offline (unchanged) |
| Capture chip list | Profiles, then Unsorted, then This profile. The income kind disables profiles with no income rules |
| Capture (iPad) | Keypad box and feed card; card is empty, loading or offline |
| Income | Business: all chips with counts. Firm: Owed · Received · All. Personal: no chips. Also loading (skeleton after 400 ms), empty «لا شيء في {profile} بعد», offline line, offline and never loaded |
| Expenses | Opens on To review or All. Bills only where allowed. Empty To review «لا شيء للمراجعة.»; other views empty. Loading; offline |
| Customers | List sorted by Owed or Name; search with no match; empty «لا زبائن بعد» with Add a customer; personal (flow 7) with Switch or Create; loading; offline |
| Page chip list | Check on the current profile. Expenses adds counts; Customers shows no personal. One profile: label |
| Feed sheet | Medium or large; by day; empty «لا قيود بعد»; loading; offline |
| More sheet | Currency exchange (if `conversions` is writable); Groups (if `showsGroups`, none for a submitter) |
| Ways to log | Shortcuts; Receipts by email (paid plan, feature on) |

## 5. Copy deck (ar / en / he)

Bar Pages' strings win where they differ. **NEW** strings go to the Review Desk.

| Key | ar | en | he | Status |
|---|---|---|---|---|
| navMore | المزيد | More | עוד | **NEW** (replaces navSpecial in the bar) |
| captureLastSaved | آخر حفظ | Last saved | נשמר לאחרונה | **NEW** (Bar Pages) |
| feedSheetTitle | ما سجّلته | What you logged | מה שרשמת | **NEW** (Bar Pages) |
| incomeFromSystem | من نظامك | From your system | מהמערכת שלך | **NEW** |
| customersNeedBusiness | لإدارة الزبائن تحتاج ملفًا تجاريًا | You need a business profile to manage customers | לניהול לקוחות צריך פרופיל עסקי | **NEW** (Bar Pages) |
| customersSwitchTo | انتقل إلى {profile} | Switch to {profile} | מעבר ל{profile} | **NEW** (Bar Pages; ar/he are mine, check against Bar Pages) |
| customersCreateBusiness | أنشئ ملفًا تجاريًا | Create a business profile | יצירת פרופיל עסקי | **NEW** (Bar Pages; shown with the add icon) |
| customersNothingOwed | لا شيء مستحق | Nothing owed | אין חוב פתוח | **NEW** (Bar Pages en; ar/he are mine, check against Bar Pages) |
| customersSearch | ابحث | Search | חיפוש | **NEW** placeholder (reuse an existing search string if there is one) |
| customersSortOwed / Name | المستحق / الاسم | Owed / Name | חוב פתוח / שם | **NEW** (Owed reuses incomeViewOwed) |
| customersEmpty | لا زبائن بعد | No customers yet | עדיין אין לקוחות | **NEW** (check existing first) |
| customersAdd | أضف زبونًا | Add a customer | הוספת לקוח | **NEW** (check existing first) |
| expensesViewAll | الكل | All | הכול | existing (`incomeViewAll`) |
| a11yLastSaved | آخر حفظ: {what} {amount} {time} | Last saved: {what} {amount} {time} | נשמר לאחרונה: {what} {amount} {time} | **NEW** (VoiceOver) |
| a11y page chip | يعرض {name} | Showing {name} | מציג את {name} | existing `a11yRecentPill` |
| a11y Capture chip | existing `a11yTargetButton` | | | existing |
| navIncome / navExpenses / navCustomers, incomeView*, issueMenuIssue, recentOffline, recentEmptyProfile, receiptsEmptyToReview, recentEmptyAllTitle, emailInTitle, accountWaysGroup | | | | existing |
| Expenses views | للمراجعة / فواتير / إيصالات / ينقصها إيصال | To review / Bills / Receipts / Needs receipt | לבדיקה / חשבונות / קבלות / חסרה קבלה | Rev. 3 words. The chip «فواتير» differs from today's `billsTitle` «فواتير الموردين» |

Formats:
- Dates use Levantine months (كانون الأول, تشرين الثاني) and times are 24-hour.
- No money totals on Capture. Pages show per-row amounts in each row's own currency.

## 6. Decisions

| # | Decision | Principle | Source |
|---|---|---|---|
| D1 | The top-bar chip is the one switcher (Capture, pages, sheet) | Familiarity; Wayfinding | Basel 2026-12-09 |
| D2 | The bar shows only what Capture's profile can do; nothing greyed | Purpose | Basel; Revolut, PayPal |
| D3 | The keypad stays dead centre; More takes the freed width | Spatial consistency | choice d (recommended) |
| D4 | A page's chip never changes Capture's profile or another page | Agency; Calm | Basel ("no single global profile") |
| D5 | Issue is Income's primary action on issuing profiles | Simplicity | Morning, PayPal business |
| D6 | The invoice inbox is a counted chip «من نظامك» on Income | Wayfinding; avoids «الفواتير»/«فواتير» | MUT-1533 |
| D7 | The feed sheet opens on the profile of the entry the strip shows | Starts where they are | Maps, Music |
| D8 | The strip's room is always reserved; the strip and the bar step aside while typing | Spatial consistency | Bar Pages, MUT-1536 AC5 |
| D9 | Counts only where action waits | Calm | Bar Pages |
| D10 | No chip on the You pages | Two handles (ADR-472) | MUT-1389 |
| D11 | Strip tap area is 44pt around its 40pt line | Accessibility | apple-design pass |

## 7. Choices for Basel (toggles on the page)

- **(a) A page opened from the bar starts on:** **R**, Capture's profile (recommended), or M, its last pick.
  - R is predictable and asks for the fewest decisions. A visit keeps its pick, and links open on the profile they
    name.
- **(b) Expenses badge counts:** **All** profiles (recommended; his D3 of 2026-11-20), or only the Shown profile.
  - With All, the chip's list then says where the work is.
- **(c) Firm submitter's bar:** **Expenses · keypad · More** (recommended), or the full firm set.
  - The full set gives a submitter two doors (Income, Customers) they can't use.
- **(d) Personal bar:** **keypad centred, More wide** (recommended), or four equal items.
  - Capture resets to the default profile on every return, so a two-hat owner's bar flips often. With equal items
    the keypad jumps between 40% and 50% of the bar.
- **(e) Confirm the feed:** the Last saved strip above the bar, option 1 in Bar Pages, the one Basel remembers as C.

## 8. Changed against Bar Pages

| Bar Pages had | Now | Why |
|---|---|---|
| Profile chip in the top bar, display only | The working switcher on Capture, on every page and in the sheet's header. Personal first, role dot, check; Capture adds Unsorted and This profile | Decision 1 |
| Capture's profile pill under the amount (the app today) | Removed: the chip is Capture's recording profile | Decision 1; overrides the MUT-629 memory |
| One bar for every profile | Personal and signed-out bar is record-only: Income · Expenses · keypad · More, keypad centred, More wide | Decision 1; choice d |
| No firm-submitter case | Submitter bar: Expenses · keypad · More | A submitter can't use Income or Customers (choice c) |
| ✦ Special | More / المزيد / עוד, special icon until MUT-1535 | Decision 4 |
| Glyphs ↓ ↑ # ☺ ✦ ⌕ ‹ ⌫ | Our SVGs: expense, income, keypad, people, special, search, back, backspace | Icons only from our set |
| No issue action on Income | Issue a document as a filled button at the head, issuing profiles only | The 3-dots goes; issuing lives with money in |
| Income chips end at Documents | Plus «من نظامك» with its count | Home for the invoice inbox; avoids «الفواتير» vs «فواتير» |
| Income chips on every profile | Personal Income has no chips: money in by date | Personal never owes, issues or holds documents |
| Bills chip always | Bills only where the profile can see bills | Today's rule (`canSeeBills`) |
| Top-bar 3-dots | Removed; From email → Account › Ways to log | MUT-1533 |
| Strip 40pt tall | 40pt line inside a 44pt tap area | 44pt targets |
| Art placeholder on the personal Customers state | Dropped: one line, one button | Minimal copy; no placeholder art |
| Chip on every screen | Not on Account or Ways to log | You pages are the person's (ADR-472) |

## 9. apple-design pass (principle → finding → change)

| Principle | Finding | Change |
|---|---|---|
| Spatial consistency | Four equal items move the keypad on personal, and the bar flips at every return to Capture | Keypad dead centre on every profile (choice d) |
| Wayfinding | Title = what, chip = whose; both on the first line read | Chip on the top bar's trailing edge on every profile screen |
| Familiarity | One component, one menu | Same chip, same order and check everywhere |
| Anchored motion | Menus and sheets must come from their trigger and go back to it | Menu scales from the chip's edge; the sheet rises from the strip |
| Interruptibility | The sheet must follow the finger | Grabber drag with velocity-projected snap; swipe up on the strip |
| Calm | Counts everywhere would shout | Counts only on To review, Needs receipt, To issue and From your system; no totals on Capture |
| Accessibility | The strip is 40pt; Largest text breaks the bar | 44pt tap area; labels drop to icons |
| Materials | Strip and bar are both glass | Two separate glass objects with a gap; solid under Reduce Transparency |
| Reduced motion | Bar re-layout and the sheet's rise | Cross-fades only |

## 10. Dropped variants, and why

- **A's pill under the page title**, **B's chip row** and **C's floating bottom pill**: Basel put the switcher in
  the top bar (decision 1).
- **B's handle fused to the bar** and **C's caption under Save**: the feed was already picked, the strip above the
  bar (decision 2).
- **C's "+" in Income's nav bar with an action sheet**: A's filled Issue button was kept (decision 3).
- **A's four-equal personal bar**: kept only as choice (d)'s second option.

## 11. Icon slots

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

No other slot needs a new icon. The strip and the sheet use the profile dot, not an icon.

## 12. For the planner

- **Analytics** (they ship with the tickets):
  - `nav_bar_opened` gains `profile_kind`;
  - new `profile_chip_switched {surface: capture|income|expenses|customers|feed, profile_kind}`;
  - new `last_saved_opened {from: tap|swipe|deeplink}`;
  - new `income_issue_opened`;
  - `receipt_email_sheet_opened` gains `from: ways`;
  - `invoice_inbox_opened` was never received: check it.
  - All of these go into mini-crm `docs/analytics/events.json` first.
- **More sheet copy:** its one-line descriptions were approved in MUT-1441 but read close to explainer lines.
  Flagged only.
- **«فواتير» chip:** it differs from today's `billsTitle` «فواتير الموردين» (rev. 3 words); the builder aligns them.
