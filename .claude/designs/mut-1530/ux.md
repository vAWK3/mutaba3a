# MUT-1530 UX: phone and iPad navigation per profile kind

epic-ops ux-architect, 2026-12-09, for the planner (plan-mut-1530). Covers MUT-1531 (personal bar), MUT-1532
(per-page profile pill), MUT-1533 (remove the 3-dots menu), MUT-1536 (Income, Expenses and Customers pages;
Last saved strip and feed sheet). Wireframes: `wireframes.html` (A/B/C, iPhone 16, iPhone SE, iPad portrait and
landscape, ar/en/he, light/dark, R/M, badge All/Shown, states, largest text, "Personal only" account).
Inputs: `research.md`, `../nav-shell/plan.md` (rev. 3 words), DESIGN.md, MColors, the phone code listed in the brief.

Basel's decisions of 2026-12-09 are fixed here and not reopened. Two questions stay open (§7).

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Phone | iPad |
|---|---|---|---|---|---|
| Capture (home, keypad) | لوحة الأرقام (a11y) | Keypad | לוח מספרים | home; centre of the bar, lit | keypad box 430×640, bar under it |
| Capture's profile (recording profile) | — (the profile's name) | — | — | pill under the amount; resets to the default on every return | same |
| Income page | الدخل | Income | הכנסות | bar, 1st | bar; list \| detail split |
| Owed / Received / To issue / Documents | المستحق / المستلَم / للإصدار / المستندات | Owed / Received / To issue / Documents | חוב פתוח / התקבל / להפקה / מסמכים | Income chips (To issue, Documents only where the profile issues; none on personal) | same, in the list pane |
| Invoices from the business's own POS/ERP (invoice inbox) | **من نظامك** (new) | **From your system** (new) | **מהמערכת שלך** (new) | Income chip with count (business-owned, non-firm, `receivesInvoices`) | same |
| Issue a document | إصدار مستند | Issue a document | הפקת מסמך | Income's primary action (A button / B chip «إصدار» / C nav +) on profiles that issue | same |
| Expenses page | المصاريف | Expenses | הוצאות | bar, 2nd, To review badge | bar; split |
| To review / Bills / Receipts / Needs receipt | للمراجعة / فواتير / إيصالات / ينقصها إيصال | To review / Bills / Receipts / Needs receipt | לבדיקה / חשבונות / קבלות / חסרה קבלה | Expenses chips (Bills only where `canSeeBills`) | same |
| Customers page | الزبائن | Customers | לקוחות | bar, 4th, business and firm only | bar; split, row → customer screen in the detail pane |
| More (was Special features) | المزيد | More | עוד | bar, 5th (special icon until MUT-1535) → sheet: Currency exchange, Groups | same, sheet capped at 540 |
| Last saved (feed peek) | آخر ما حُفظ | Last saved | נשמר לאחרונה | on Capture above/in the bar → pull-up sheet, mixed entries by day | form sheet ~540pt |
| Profile pill (one shared component) | the profile's name | | | under the title (A), first of a chip row (B), floating at the bottom (C); also in the feed sheet | same |
| Ways to log › Receipts by email | طرق التسجيل › الإيصالات بالبريد | Ways to log › Receipts by email | דרכי רישום › קבלות במייל | Account › Ways to log (exists) | same |

Reports, the Unsorted inbox, reminders and the accountant desk stay cross-profile and are untouched.

### The bar per profile kind

| Capture's profile | Bar (reading order) |
|---|---|
| Business, firm (bookkeeper/owner) | Income · Expenses · [keypad] · Customers · More |
| Personal, signed out | Income · Expenses · [keypad] · More (no Customers; A spreads four equally, B keeps the keypad centred with a wide More, C shortens the bar to four) |
| Unsorted | the default profile's bar (no profile yet, so the bar doesn't change shape for a "file it later" entry) |
| Personal with no income rules (`incomeRules.received` false) | recommend: Expenses · [keypad] · More; Income hidden like Customers (nothing to show; the server refuses income there). Flagged for the planner, not drawn |

### Old entry points → new homes

| Today | New home |
|---|---|
| Capture top bar ⋯ › Issue a document | Income › primary action (issuing profiles only) |
| ⋯ › Issued documents | Income › Documents chip |
| ⋯ › الفواتير (invoice inbox) | Income › «من نظامك» chip (count when > 0; always present on profiles that receive them, so history at 0 stays reachable) |
| ⋯ › Bills | Expenses › Bills chip |
| ⋯ › From email | Account › Ways to log › Receipts by email (row removed; `receipt_email_sheet_opened` from `ways`) |
| ⋯ button itself | removed (`InvoicingMenuButton` deleted; `capture-more-*` keys retired in QA) |
| Bar Income → `/capture/recent?segment=income` | `/capture/income` (new page) |
| Bar Customers → `/capture/recent?segment=customers` | `/capture/customers` (new page) |
| Bar Expenses → `/capture/receipts` | Expenses page (Receipts screen reused as its To review / Receipts views) |
| Recent's Entries / Income / Customers segment bar | removed |
| `mutaba3a://recent`, `/capture/recent` | Capture with the feed sheet open (medium detent) |
| `/capture/recent?segment=income|customers` (old links, widgets) | redirect to the Income / Customers page |
| Universal links `/p/:id/owed`, `/payments`, `/clients*`, `/expenses*` | the page on profile `:id` (deep link names the profile, so it wins over R/M) |
| Customers deep link on a personal profile | one line + Switch to a business profile / Create a business profile |

## 2. Journeys

**Two-hat owner, first time after the update.** Opens on Capture, Sami Studio. The ⋯ is gone; the bar is the
same five. Taps Income: the page is titled الدخل with «استوديو سامي» in the pill, Issue a document at the head,
Owed first. That is where "issue" now lives; no lesson needed because Income is where money in lives (Morning,
PayPal business). Back on Capture, logs a coffee on Personal: picks Personal in Capture's pill after typing the
amount. The bar is hidden while typing, so the change of shape is seen once, on Save, as the bar returns.

**Same person, hundredth time.** Morning: three entries, mixed profiles. The Last saved peek shows the last one
with its profile dot and 24-hour time. Mid-day: Expenses badge says 4; opens Expenses on the bar's profile; the
pill menu shows «استوديو سامي 3 · مكتب الكرمل 1», one tap lands on the profile with the work. Evening: pulls up
Last saved to check the day, switches the sheet's pill to see the studio's entries.

**Personal-only person (salary, household).** Never sees Customers or issuing anywhere. Bar: Income · Expenses ·
keypad · More. Income lists what came in by date with no chips. Expenses: To review · Receipts · Needs receipt.
Every page pill is a plain label (one profile: no chevron, not tappable). Nothing greyed, nothing to explain.

**Accountant / firm member.** Firm profile keeps the full bar. Expenses shows Bills. Income shows Owed and
Received, no To issue/Documents unless the firm profile issues.

## 3. Flows and edges

1. **Switch Capture's profile → bar changes.** Pill → menu (profiles personal first, Unsorted, This profile) →
   pick. Bar re-lays out with the standard spring (MMotion.spring, 420 ms; opacity only under Reduce Motion).
   Selection haptic on pick (exists). The keypad item stays lit.
2. **Open a page from the bar.** R: page opens on Capture's profile (Unsorted → default profile). M: on the page's
   last pick, or Capture's profile the first time. Customers never opens on a personal profile from the bar
   (the item isn't there). Inside one visit, drilling into a row and back keeps the pick.
3. **Switch a page's profile.** Pill → anchored menu (from the pill, returns to it) → pick → the list swaps
   (cross-fade, no slide). Expenses' menu shows each profile's To review count. The pick never touches Capture's
   profile or another page.
4. **Issue.** Income (issuing profile) → primary action → the existing issue flow's type step (A, B) or an action
   sheet of the types (C) → existing flow. Personal: no entry anywhere.
5. **Last saved.** After Save, the peek shows the new entry (amount, what, profile dot, 24h time). Tap or swipe up
   → sheet at the medium detent; drag the grabber to large or down to close (velocity-projected snap). The sheet
   opens on the profile of the entry the peek shows (see §6 D7), with its own pill.
6. **Deep link `mutaba3a://recent`.** Capture, feed sheet open at medium, on Capture's default profile.
7. **Customers on personal (deep link, old route).** Title الزبائن, one line «لا زبائن في شخصي», one action:
   Switch to a business profile (has one → the page switches to the first business profile, stays on Customers) or
   Create a business profile (none → existing new-profile flow).

Edges:
- **Signed out:** local mode = personal: record-only bar; pages have one profile (pill is a label); no Customers,
  no issuing; Receipts by email is a paid, signed-in feature and doesn't show.
- **Offline:** pages keep the cached list with the existing line «دون اتصال · يعرض 09:12»; switching the pill to a
  profile never loaded shows «You're offline.» (existing `recentOfflineNotLoaded`). Issue is disabled offline as
  today. The badge keeps its last count. The feed sheet shows cached entries with the same line.
- **Profile deleted or access lost while a page is open:** the page falls back to Capture's default profile with a
  toast (existing profile-gone copy); if no profile fits the page (Customers with only personal left), it shows the
  Customers-on-personal state. M memory for that profile is dropped.
- **Firm submitter** (Expenses-only role): the bar follows its role, not the firm kind: Expenses · [keypad] · More
  (no Income, no Customers). Income/Customers deep links show the same one-line pattern with Switch. **Flag for
  the planner:** Basel's rule says "firm keeps today's set"; today a submitter already has a dead Income/Customers.
  Recommend the role rule; needs his word if he reads "firm" literally.
- **A profile with no income rules:** Income hidden on its bar (table in §1); Capture's income kind can't target it
  (existing rule in `ProfilePill`).
- **Notification / deep link naming a profile:** always opens on that profile, R or M.
- **One profile only:** every pill is a plain label (dot + name, no chevron).
- **Unsorted on Capture:** bar keeps the default profile's shape; pages open on the default profile.
- **Largest Dynamic Type / under 360pt:** bar labels drop to icons (as today); chips scroll horizontally; titles wrap.
- **iPad:** pages in `ListDetailSplit` (300pt list in portrait, 380 in landscape); the first row is selected; the
  feed sheet and More are 540pt form sheets; the C floating pill sits at the bottom of the list pane.

## 4. State inventory

| Screen | States |
|---|---|
| Capture | business bar; personal bar; Unsorted; typing (bar and peek step aside, keypad and Save fixed); nothing saved yet (peek slot reserved, empty); badge All / Shown / 0 (no badge); offline (unchanged); largest text (icon-only bar) |
| Capture profile menu | profiles + Unsorted + This profile; income kind disables profiles without income rules |
| Income | business (chips Owed · Received · To issue · Documents · From your system n); firm (Owed · Received); personal (no chips, received by date); loading (skeleton after 400 ms); empty «لا شيء في {profile} بعد»; offline line; not-loaded offline; issue disabled offline |
| Expenses | chips per profile; To review empty «لا شيء للمراجعة.»; other views empty «لا شيء في {profile} بعد»; loading; offline |
| Customers | list; empty «لا زبائن بعد» + Add a customer; personal (one line + Switch / Create); loading; offline |
| Page pill menu | profiles with check; Expenses adds counts; Customers lists business/firm only; single profile = label |
| Feed sheet | medium / large; per-profile list by day; empty «لا قيود بعد»; loading; offline line |
| More sheet | Currency exchange (if `conversions` writable), Groups (if `showsGroups`) |
| Ways to log | Shortcuts; Receipts by email (paid plan, feature on) or nothing |
| iPad pages | list + detail (first row selected); empty list → empty detail |

## 5. Copy deck (ar / en / he)

Existing strings are reused unchanged; **NEW** ones go to the Review Desk.

| Key | ar | en | he | |
|---|---|---|---|---|
| navMore | المزيد | More | עוד | **NEW** (replaces navSpecial in the bar; MUT-1535) |
| incomeFromSystem | من نظامك | From your system | מהמערכת שלך | **NEW** (Income chip for the invoice inbox) |
| lastSaved | آخر ما حُفظ | Last saved | נשמר לאחרונה | **NEW** |
| issueShort (B only) | إصدار | Issue | הפקה | **NEW** |
| customersNoneIn | لا زبائن في {profile} | No customers in {profile} | אין לקוחות ב-{profile} | **NEW** |
| customersSwitchBusiness | انتقل إلى ملف تجاري | Switch to a business profile | מעבר לפרופיל עסקי | **NEW** |
| customersCreateBusiness | أنشئ ملفًا تجاريًا | Create a business profile | יצירת פרופיל עסקי | **NEW** |
| customersEmpty | لا زبائن بعد | No customers yet | עדיין אין לקוחות | **NEW** (check for an existing one first) |
| customersAdd | أضف زبونًا | Add a customer | הוספת לקוח | **NEW** (check for an existing one first) |
| a11yLastSaved | آخر ما حُفظ: {what} {amount} {time} | Last saved: {what} {amount} {time} | נשמר לאחרונה: {what} {amount} {time} | **NEW** (VoiceOver) |
| a11yPagePill | يعرض {name} | Showing {name} | מציג את {name} | existing `a11yRecentPill` |
| navIncome / navExpenses / navCustomers | الدخل / المصاريف / الزبائن | Income / Expenses / Customers | הכנסות / הוצאות / לקוחות | existing |
| incomeView* | المستحق / المستلَم / للإصدار / المستندات | Owed / Received / To issue / Documents | חוב פתוח / התקבל / להפקה / מסמכים | existing |
| expenses views | للمراجعة / فواتير / إيصالات / ينقصها إيصال | To review / Bills / Receipts / Needs receipt | לבדיקה / חשבונות / קבלות / חסרה קבלה | rev. 3 words; «فواتير» chip vs today's `billsTitle` «فواتير الموردين» |
| issueMenuIssue | إصدار مستند | Issue a document | הפקת מסמך | existing |
| recentOffline | دون اتصال · يعرض {time} | Offline · showing {time} | לא מחובר · מוצג {time} | existing |
| recentEmptyProfile / receiptsEmptyToReview / recentEmptyAllTitle | existing | | | existing |
| emailInTitle, accountWaysGroup, settingsShortcuts | existing | | | existing |

Dates: Levantine months (كانون الأول, تشرين الثاني), 24-hour times, Western digits as in the app today. No money
totals on Capture; pages show per-row amounts in their own currency only.

## 6. Decisions (principle + research)

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | The bar shows only what Capture's profile can do; nothing greyed | Purpose; Fewest decisions | Revolut, PayPal |
| D2 | One pill component everywhere (dot + name + expand), anchored menu from and back to it | Familiarity; Spatial consistency | Monzo, Wallet |
| D3 | The page pill never changes Capture's profile or another page | Agency; Calm | avoid QuickBooks |
| D4 | Expenses pill menu shows each profile's To review count | Starts where they are | — |
| D5 | Issue is Income's primary action on issuing profiles only | Simplicity (common path first) | Morning, PayPal business |
| D6 | Invoice inbox is an Income chip, not a strip: a strip only at > 0 leaves history unreachable at 0 | Wayfinding | — |
| D7 | The feed sheet opens on the profile of the entry the peek shows | Starts where they are (the thing you tapped is first) | Maps, Music |
| D8 | Peek and bar step aside while typing; keypad and Save never move (MUT-1536 AC5, MUT-1441) | Spatial consistency | — |
| D9 | One-profile accounts see a label, not a switcher | Simplicity | — |
| D10 | Unsorted keeps the default profile's bar | Calm (no shape change for a "later" entry) | — |
| D11 | Sheet: medium/large detents, velocity-projected snap, damping 1.0 (no bounce on a tap open) | Feels physical | Apple Maps |

## 7. Open questions (Basel), with recommendations

1. **Page profile: R (reset to Capture's profile on each open from the bar) or M (remember the last pick)?**
   Recommend **R**: fewest decisions and predictable; a visit keeps its pick through drill-ins; deep links open on
   the profile they name. M makes a page silently disagree with the bar the person just recorded on.
2. **Expenses badge: All profiles or the Shown (bar's) profile?** Recommend **All** (Basel's D3, 2026-11-20): work
   waiting anywhere is visible from Capture; the Expenses pill menu shows each profile's count so one tap lands
   where the work is. Shown would hide a firm's scans while recording personal.

## 8. Alternatives (wireframes.html)

- **A · Title carries the profile.** Personal bar = four equal items, re-spreads on change; pill under the large
  title; filled Issue button at Income's head; Last saved = a one-line glass card above the bar (52pt slot).
  Best at reading "whose page is this". Costs: keypad off-centre on personal; tall slot on SE. Learns from Monzo,
  Morning, Maps. Principle: Wayfinding, Simplicity.
- **B · Keypad never moves (recommended).** Keypad dead centre on every profile, More takes a wide trailing slot on
  personal; the pill plus one-tap chips for the other profiles under the title (Expenses chips carry counts);
  «+ إصدار» as the first chip on Income; Last saved = a handle row fused to the top of the bar's glass. Best at the
  hundredth visit: since Capture resets to the default profile on every return, a two-hat owner's bar flips often,
  and B is the only one where the thumb target never moves. Smallest vertical cost (SE). Costs: asymmetric bar on
  personal; Issue is quieter than A's button; the chip row grows with many profiles. Learns from Revolut, Apple
  Music's mini player, Monzo. Principle: Spatial consistency, Familiarity, Fewest decisions.
- **C · Thumb-first.** The bar hugs its items (a shorter pill of four on personal); the page pill floats at the
  bottom; Issue = trailing + in Income's nav bar opening an action sheet of types; Last saved = a caption row under
  Save in a permanently reserved 30pt row (so Save never moves; it is a strip by another name). Best at one-handed
  reach. Costs: the pill covers the last row; the title no longer names the profile; Issue one tap deeper. Learns
  from Safari, Wise, PayPal. Principle: Flexibility, Agency.

**Recommendation: B**, with one optional borrow if Basel wants Issue louder: A's filled Issue button in place of
B's chip (independent of the rest).

## 9. Icon slots

| Slot | Icon |
|---|---|
| Bar Income / Expenses / keypad / Customers | income, expense, keypad, people |
| Bar More | special (until MUT-1535) — **needs more icon** |
| Profile pill chevron | expand |
| Back | back (mirrored in RTL) |
| Issue (C nav +, B chip) | add |
| Income «From your system» chip | inbox |
| Switch / Create business profile action | choice-business |
| More sheet rows | convert, trip (as today) |
| Ways to log rows | pin, email-in |
| Offline line | offline |
| Last saved peek | none used (text + profile dot); if one is wanted: **needs last-saved icon** |
| Issue document as a distinct glyph (if A's button gets an icon) | **needs issue-document icon** |

## 10. Things that may break a rule or a decision (for the planner)

- **Bar flips back on every return to Capture.** With the older reset-to-default rule, a two-hat owner whose
  default is business sees the personal bar only while Personal is picked; every return flips it back. Not a
  breach, but it drives the recommendation (B) and is worth saying to Basel.
- **B's chip row** extends decision 2's "one shared pill": the selected item is that pill; the sibling chips are
  shortcuts. If Basel reads decision 2 strictly, B keeps only the pill (its other ideas still stand).
- **«فواتير» clash:** Income's invoice inbox was titled «الفواتير» while Expenses' Bills chip is «فواتير». The new
  chip label «من نظامك» avoids two "invoices" with opposite meanings. New copy → Review Desk.
- **Firm submitter** bar (§3 edge) reads Basel's "firm keeps today's set" by role; needs his word if literal.
- **Analytics** (never skip): `nav_bar_opened` gains `profile_kind`; new `page_profile_switched {page, profile_kind,
  from: pill|chip}`, `entries_sheet_opened {from: tap|swipe|deeplink}`, `issue_document_started {from}`; 
  `receipt_email_sheet_opened` from `ways`. `invoice_inbox_opened` was never received: check it in events.json
  (research). These need mini-crm `docs/analytics/events.json` first.
- The More sheet's one-line descriptions («سجّل صرف عملة بسعر البنك») are existing, approved in MUT-1441; they read
  close to explainer lines under the minimal-copy rule. Left as they are; flagged only.
