# MUT-1402 backlog wave (2026-12-18) UX: categories that fit the business, supplier first, one Expenses header

epic-ops ux-architect, 2026-12-18. Inputs: `plan.md` (Shape, D1–D16), `research.md`, `code-map.md`, the epic's
earlier `../ux.md` (wave 3: "How was it paid?", Bills, Needs receipt, accounts), `docs/i18n/glossary.md`, the
tickets MUT-2137 / 2139 / 2150, and Basel's memory rules (minimal copy, no explainer text, no clutter / group
over per-row chips, status only when wrong, icons only from our set, MUT-384 "expenses show category by default;
client only when the user explicitly wants it", زبون vs عميل, common Arabic words).

Wireframes: `wireframes.html` (one page; Area 1 Expense form, Area 2 Categories in setup, Area 3 Expenses header;
A/B/C each; en / ar / he; light / dark). **Every string below needs Basel's approval** (Review Desk / Epic Inbox).

---

## 0. Where this document challenges plan.md

| # | Plan says | I propose | Why (principle) |
|---|---|---|---|
| X1 | D3: every group **and preset** has its own icon | **Icons on groups only in v1.** The group header carries the icon; category rows stay bare (text + check). A custom category needs no icon decision. Preset icons later, only if the pilot asks. | No clutter (Basel picked grouping over per-row chips, MUT-1360); *Simplicity*. Cuts the Claude Design order from ~30 icons to 7 new ones. |
| X2 | D4: templates are **purely additive** on top of the general list | A template is additive **and names the general entries that don't fit** (`suggestedOff`). In the setup review those rows start unticked (struck through), one tap brings each back; nothing is archived until Continue. A farm would otherwise open its picker to "AI services, Cloud & hosting, Office rent" next to Feed. | Research Avoid 1 (QBO: too many defaults); *Nothing to set up*. Server: `templates.ts` gains `off: presetKey[]`; the apply call archives them only on `outcome: done`. |
| X3 | D10: "New category «typed»" row **always** present | Present unless the typed text **exactly matches a category in any language** (it then shows under "Matches" as "أعلاف · Feed" and New is hidden). D9's `existingId` stays as the race-condition fallback. | Templates must never twin across languages (plan Risks); *Fewest decisions*: the right answer is the only one shown. Same rule the phone already has (`category_picker_sheet.dart:112-117`). |
| X4 | D1: ar «مصاريف العمّال» | **Question for Basel.** Recommended «مصاريف الموظفين» (glossary row `employee` = موظف; the general list goes to every business, a clinic or a studio too), group «الموظفون». «العمّال» fits the farm but would be the one place the app says عامل for an employee. | Arabic first, one word per meaning (glossary rule 11). |
| X5 | Tickets say "Assign to a **client**" | English **"Assign to a customer"**: glossary G1/`customer (P)` makes Customer the business-side English word and lists Client as the word to avoid. ar «ربط بزبون» (زبون, business side), he «שיוך ללקוח» (the ticket's own words). The portal's drawer labels still say Client / الفئة: fix both to Customer / التصنيف in the same tickets (glossary G1, G11). | Familiarity: one word for one thing. |

Everything else in D1–D16 is respected as written.

---

## 1. Information architecture

### Objects and names (all *pending Basel*)

| Object | en | ar | he | Notes |
|---|---|---|---|---|
| Category | Category | تصنيف | קטגוריה | glossary `category (P)`; portal label today says الفئة → التصنيف |
| Categories (the list, the drawer) | Categories | التصنيفات | קטגוריות | exists |
| Category group (picker header) | *(no visible noun)* | — | — | Headers are the group names. The word **Group / مجموعة / קבוצה is taken** by expense groups (trips, MUT-266). Where a field must name it (New category): **Under / ضمن / תחת** |
| Template | *(no visible noun)*; "Start from" | ابدأ من | להתחיל מ | The template names are the visible thing |
| Template: general | General | عام | כללי | |
| Template: livestock farm | Livestock farm | مزرعة مواشي | משק בעלי חיים | first template (D4) |
| New category | New category | تصنيف جديد | קטגוריה חדשה | exists |
| Setup review step | Your categories | تصنيفاتك | הקטגוריות שלך | title of the step |
| Get started row | Review categories | مراجعة التصنيفات | בדיקת הקטגוריות | verbal noun, glossary rule 6 |
| Offer of what's new | Suggested | مقترحة | מוצעות | glossary `suggestion` |
| Supplier | Supplier | المورّد | ספק | glossary G2 |
| Assign switch | Assign to a customer | ربط بزبون | שיוך ללקוח | X5 |
| Customer | Customer | الزبون | לקוח | Malafat: Client + Matter (الملف) as today |
| Employee expenses | Employee expenses | مصاريف الموظفين *(or مصاريف العمّال, X4)* | הוצאות עובדים | D1 |
| Salaries | Salaries | رواتب وأجور *(today معاشات)* | שכר | D1 copy review |
| Expenses header places | Documents · Needs receipt · To clear · Statements · Books check · To approve | مستندات · ينقصها إيصال · بانتظار الصرف · كشوفات الحساب · فحص الدفاتر · للموافقة | מסמכים · חסרה קבלה · ממתין לפירעון · דפי חשבון · בדיקת הספרים · לאישור | all exist |
| To review line | To review · {n} › | للمراجعة · {n} › | לבדיקה · {n} › | exists (`hosted.review.tabCount`) |

### Groups (D2, order pending Basel) and the icon each needs

| Group key | en | ar | he | Icon |
|---|---|---|---|---|
| animals (farm) | Animals | المواشي | בעלי חיים | **new: `animals`** |
| workers | Workers | الموظفون | עובדים | existing `employees` |
| vehicles | Vehicles & transport | المركبات والنقل | רכב והובלה | **new: `truck`** |
| upkeep (farm) | Farm upkeep | صيانة المزرعة | אחזקת המשק | **new: `tools`** |
| workplace | Workplace | مكان العمل | מקום העבודה | **new: `workplace`** |
| tech | Tech | أجهزة وبرامج | טכנולוגיה | **new: `devices`** |
| services | Services & fees | خدمات ورسوم | שירותים ועמלות | **new: `services`** |
| marketing | Marketing | التسويق | שיווק | **new: `megaphone`** |
| other | Other | أخرى | אחר | existing `tag` (meaning fits: an untyped label) |

### Entry points

- **Expense form, portal:** Expenses › Add expense drawer; To review › receipt review page (`ReceiptReview`); Bill form (`BillFields`, category only); Statement row and bulk category.
- **Expense form, phone:** Capture keypad › Details sheet; scan › receipt review sheet; shortcut edit; list filter (picker only, no New).
- **Category picker everywhere above** → New category inline (D9–D11).
- **Setup review:** portal signup business path (after Business details), phone `business_setup_flow` (signup and Add a business) — business profiles only.
- **Get started:** a `categories` row on business profiles (D6), portal Home card and phone Get started hub; opens the same review as a drawer (portal) / full sheet (phone).
- **What's new (existing profiles):** the "Suggested" block at the top of the Categories drawer / phone Categories page, plus the Get started row while it has something to add (Area 2 alternatives differ here).
- **Expenses header:** every Expenses page (`ExpensesNav`), the receipts grid becomes Documents › Grid.

### Links

Supplier picked → its usual category suggested (MUT-1027, as today) → category picker → New category → back to the
form with it chosen. Review step → Continue → Home (or the next setup step). Get started row → review drawer → Done
ticks the row. Header To review line → `/review?view=expenses`.

---

## 2. Journey (pilot farm owner)

- **Day 0, portal, setting up "Al-Marj Sheep Farm".** Business details, then **Your categories**: Start from
  *Livestock farm* (picked because the line-of-business answer says farm; else General). Animals, Workers, Vehicles,
  Farm upkeep come first; AI services, Cloud & hosting and Office rent sit struck through (X2). He removes Breeding,
  adds "Shearing" under Animals, Continue. 40 seconds; he knows what exists.
- **Tuesday, phone, in the barn.** Abu Saleh Feed's driver hands him a delivery slip. Capture: ₪ 4,860, Supplier
  "Abu Saleh Feed" (top ghost suggestion), Category already *Feed* (supplier's usual), Add. No customer row seen.
- **Wednesday, phone.** The vet bills for dipping medicine. Category sheet, types "تغطيس" (dipping): nothing matches,
  **New category «تغطيس»** under Animals, Add, it is chosen, sheet closes on the form with the amount still there.
- **Friday, portal, the week's batch.** To review · 6 line on Expenses opens the review filtered to expenses. One
  trucking bill was for a butcher's delivery he re-bills: he flips **Assign to a customer**, picks "Al-Amal Butchery".
- **The hundredth time.** Supplier first, category follows, Add. The customer switch has been on twice in a month.
- **An existing studio (not the farm).** Opens Categories: Suggested · Employee expenses · Add. One tap.

---

## 3. Flows and edges

### F1 New expense, supplier first (portal drawer, phone details sheet, both receipt reviews)

Order (D13, recommended A): **Amount · Date → Supplier → Category → How was it paid? (+ account line) → VAT /
allocation (where they show today) → Assign to a customer → Notes.** Title stays where it is on the portal (after
Supplier on the drawer, folded into Notes on the phone as today).

1. Amount focused. Supplier field is the first field after the money; suggestion chips (MUT-1027) unchanged.
2. Picking a supplier pre-fills the category from the supplier's usual (MUT-1027), marked like any suggestion.
3. Category picker (F2). 4. How was it paid? as wave 3. 5. The switch row "Assign to a customer", off.
6. On → Customer picker appears under it (Malafat: Client + Matter; firm: picker without Add, `canAddClient`).
7. Save. Analytics `expense_client_switch_toggled {on, place, surface}` on each flip.

Receipt review (portal `ReceiptReview`, phone `receipt_review_sheet`): **Amount · Supplier · Date · Category ·
How was it paid? · VAT · Allocation · Assign to a customer · Note.** (Today: client sits before Note but with the
same weight as Supplier; it moves behind the switch.)

### F2 Category picker with groups and New category

- Opens on the person's list grouped by D2 group in D2 order; the group header shows its icon; rows bare, the chosen one ticked.
- Typing filters across ar/en/he names; groups with no hit collapse; the hit shows in the person's language with the other-language name dim when the match came from it ("Feed · أعلاف").
- Last row: **New category «typed»** (or **New category** with an empty query). Tap → an inline name field (prefilled), **Under** chips (the group the person was scrolled in, else Other), **Add**. Enter = Add.
- Add → created, selected, picker closes on the form; focus returns to the Category field (portal) / the sheet returns to Details (phone). `category_created {place, surface}`.
- **Name exists in another language** (X3): typed "أعلاف" while the row is "Feed" → it shows under Matches; no New row.
- **Name taken in a race** (409 with `existingId`): the existing row is selected, no error shown.
- **Archived match:** shows under Matches as "Feed · Archived · Restore"; Restore brings it back and selects it.
- **Offline (phone):** list works from cache; New category hidden; the existing `categoriesOfflineSaved` line stays (D11).
- **Accountant:** read-only form, no picker; firm submitter: New category shown (D9).

### F3 Assign to a customer

- Off by default on every profile (MUT-384). On when the expense already has a customer, or the form opens with
  one preset (`initialClientId`, phone customer screen when it gains Add expense).
- **Turning it off with a customer set:** the customer row stays, dimmed, with "Removed when saved"; turning the
  switch back on restores it. Saving clears `customerId` + `projectId` (D12). Never silent.
- Malafat profiles: the switch reveals Client and Matter; their rules (client optional on expenses) unchanged.

### F4 Setup review (business setup, portal and phone)

1. After Business details (portal `SignupBusinessStep`, phone `business_setup_flow`): **Your categories**.
2. "Start from" General · Livestock farm (preselected from the line-of-business answer when there is one).
3. Grouped list, each row with ✕ (remove) — removed rows strike through with Undo in place; "Other" has no ✕.
   Each group ends with **+ Add** (inline name field, Enter adds).
4. **Continue** → `POST review {outcome: done}`, apply (create/archive) in one call, `categories_review_completed {kept, removed, added}`.
   **Skip** (one tap, top of the step) → standard list, `outcome: skipped`, the Get started row stays.
5. Personal profiles: no step (scope out).

### F5 Get started row and "what's new"

- Get started (business profiles): "Review categories" until reviewed with Done; opens F4's content in a drawer
  (portal) / full sheet (phone); Done ticks the row. A profile-type change resets it (D8).
- Existing profiles: `GET offers` lists Employee expenses (and anything else a template now has). Shown as a
  **Suggested** block (alternatives differ on where). Add → `offers/apply`, the row joins its group. ✕ hides the
  block for that profile (stored per profile, like Get started dismiss).

### F6 Expenses header (portal only)

One row: **Documents · Needs receipt n · To clear n · Statements · Books check n · To approve n**, each under its
current visibility; the active one lit. Documents has List / Grid at the end of the row (the old receipts page is
Grid). Under the row, while expenses wait in To review: **To review · n ›** (`ReviewLine`, `byDirection.OUT`). At
360 px the row scrolls inside itself (fade at the trailing edge), never wraps. Signed out / no `review_inbox`: the
old To review chip stays first in the row and no line shows.

### Edges (all flows)

| Edge | Behaviour |
|---|---|
| First run | Setup step (F4); skipping leaves the standard list and the Get started row. |
| Empty list (all archived but Other) | Picker shows Other and New category; Categories drawer shows Suggested with the template entries. |
| Offline phone | Picker from cache, no New category, `categoriesOfflineSaved`; review step: Continue waits ("Offline" on the button); Skip works and syncs. Switch works offline (form state). |
| No permission / accountant | No New category, no review step, no Get started row, no Suggested. Read-only category shown on the expense. |
| Firm submitter | New category yes (D9); review step and Suggested no (the owner's list); switch yes, picker without Add customer. |
| Malafat profile | Law-firm preset + Employee expenses; no farm template offered; switch shows Client + Matter. |
| Existing profile, Employee expenses | Suggested · Employee expenses · Add (never added without a tap, D5). Archived twin → Restore. |
| Name exists in another language | Matches row, no New (X3). |
| Closed month | Irrelevant to categories: creating a category changes no money and is allowed; the closed-month expense itself stays read-only as today, so its picker never opens. Archiving a category used in a closed month keeps those expenses as they are. |
| Profile-type change | Replaces the list as today, resets the review (D8); Get started shows the row again. |
| Two devices | A category made on the phone appears in the portal picker at next read; the review done on one device ticks Get started on both. |
| Undo | Remove in the review: Undo in place. New category: no undo needed (archive from Categories). Switch: flip back. |

---

## 4. State inventory

| Screen | States |
|---|---|
| Portal expense drawer | new (switch off); supplier chosen → category suggested; switch on + customer; switch turned off with a customer ("Removed when saved"); Malafat (Client + Matter); firm submitter (no Add customer); edit existing with customer (switch on); read-only (accountant / lapse); closed month (read-only, as today) |
| Portal category picker | closed; open grouped; filtered; no hits (only New); New category form (name, Under, Add); creating; match in another language; archived match (Restore); error (banner "Couldn't save. Try again." exists) |
| Phone details sheet | as portal; offline (switch works, New hidden in picker); keyboard up (switch row hidden like MUT-384's No client) |
| Phone category sheet | grouped list; search; New category row; name field + Under chips; creating; offline line; match in another language |
| Receipt review (both) | order per F1; read fields marked; switch off/on |
| Setup review step | template General / Livestock farm; row removed (Undo); suggested-off rows; adding in a group; Continue (saving); offline (Continue waits); Skip |
| Get started row | to do; done (ticked); hidden (personal, accountant, dismissed card) |
| Suggested block | has items; applying; applied (row moves into its group); dismissed; none (hidden) |
| Expenses header | full row; with/without each place by visibility; active place; Documents List/Grid; To review line shown / hidden (0); local or no `review_inbox` (old chip); 360 px scroll |

---

## 5. Copy deck (minimal; **every row needs Basel's approval**)

| Key | en | ar | he |
|---|---|---|---|
| supplier (exists) | Supplier | المورّد | ספק |
| category (fix ar) | Category | التصنيف | קטגוריה |
| categoryPlaceholder | Choose a category | اختر تصنيفًا | בחירת קטגוריה |
| categorySearch | Search or add | ابحث أو أضف | חיפוש או הוספה |
| newCategory (exists) | New category | تصنيف جديد | קטגוריה חדשה |
| newCategoryNamed | New category «{name}» | تصنيف جديد «{name}» | קטגוריה חדשה „{name}" |
| under | Under | ضمن | תחת |
| add (exists) | Add | إضافة | הוספה |
| matches (exists) | Matches | يطابق | תואם |
| restore (exists) | Restore | استعادة | שחזור |
| offline (exists) | Offline | بلا اتصال | אין חיבור |
| assignSwitch | Assign to a customer | ربط بزبون | שיוך ללקוח |
| customer (fix en) | Customer | الزبون | לקוח |
| removedOnSave | Removed when saved | يُزال عند الحفظ | יוסר בשמירה |
| reviewTitle | Your categories | تصنيفاتك | הקטגוריות שלך |
| startFrom | Start from | ابدأ من | להתחיל מ |
| tplGeneral | General | عام | כללי |
| tplFarm | Livestock farm | مزرعة مواشي | משק בעלי חיים |
| remove (aria, exists) | Remove | إزالة | הסרה |
| undo | Undo | تراجع | ביטול |
| next | Next | التالي | הבא |
| skip (exists) | Skip | تخطي | דילוג |
| done (exists) | Done | تم | סיום |
| gsRow | Review categories | مراجعة التصنيفات | בדיקת הקטגוריות |
| suggested | Suggested | مقترحة | מוצעות |
| employeeExpenses | Employee expenses | مصاريف الموظفين | הוצאות עובדים |
| salaries | Salaries | رواتب وأجور | שכר |
| group names | see §1 Groups | | |
| farm entries | Livestock purchases · Feed · Vet & medicine · Breeding · Barn supplies · Day labour & contractors · Trucking · Fuel · Vehicle upkeep · Repairs & maintenance · Land & barn rent · Hospitality | شراء مواشي · أعلاف · بيطري وأدوية · تلقيح وتربية · مستلزمات الحظيرة · عمّال يوميّون ومقاولون · نقل وشحن · وقود · صيانة المركبات · صيانة وتصليحات · إيجار أرض وحظيرة · ضيافة | קניית בעלי חיים · מספוא · וטרינר ותרופות · הרבעה · ציוד לדיר · עבודות חוץ וקבלנים · הובלות · דלק · אחזקת רכב · אחזקה ותיקונים · שכירות קרקע ומבנים · כיבודים |
| needsCount | Needs receipt · {n} | ينقصها إيصال · {n} | חסרה קבלה · {n} |
| reviewLine (exists) | To review · {n} › | للمراجعة · {n} › | לבדיקה · {n} › |
| layout (exists) | List · Grid | قائمة · شبكة | רשימה · רשת |

No helper lines, no "you can change this later", no counts of what a template adds.

---

## 6. Decisions (principle + research)

1. **Supplier is the first thing after the money; the customer is behind a switch.** *Starts where they already are* (the slip says who was paid). QuickBooks: Payee first, Billable + Customer at the end [V]; FreshBooks "Assign to client/project" [S]; Morning shows no client at all [S]. MUT-384: "client only when the user explicitly wants it".
2. **The category follows the supplier.** *Nothing to set up.* Wafeq/Xero contact default account [S]; already MUT-1027.
3. **Groups carry the icon, rows stay bare (X1).** *No clutter*, *Simplicity*. Qoyod's grouped chart [V]; Basel's MUT-1360 pick.
4. **New category where the need appears, without losing the form.** *Survives interruptions*, *Spatial consistency* (the field grows inside the picker and closes back into the field). FreshBooks "+ Create" [S], Expensify "+" [V]; Qoyod's account-must-exist is the pain [S].
5. **No twins across languages (X3).** *Fewest decisions.* The plan's Risks; phone's current rule.
6. **Review the list once, skippable, from a template (X2).** *Nothing to set up* done honestly: no app shows the seeded list (research §2.11), Wave/QBO seed by business type silently [S] and users complain about bloat [S].
7. **Remove = archive with Undo in place, never a confirm.** *Agency (forgiveness).*
8. **Existing profiles are offered, never changed.** *Calm*; D5.
9. **One row, each place once; To review is a line.** *Familiarity* (Income already does it, MUT-1491); *Wayfinding*; a number means one thing (MUT-2150).
10. **Counts are plain numbers.** *Status only when wrong*: a count shows only when >0 on Needs receipt / To clear / Books check / To approve.
11. **Arabic first:** groups and entries read in Levantine common words; amounts `<bdi>` with ₪; Hebrew uses 6111-shaped nouns.

---

## 7. Alternatives (wireframes.html) and recommendation

### Area 1 · Expense form
- **A · Quiet switch, picker in place (recommended).** Thesis: one column in the order the money moved; the picker is a grouped typeahead that grows a New-category row in place; the customer is a switch row near the end. Best at: fewest decisions, smallest change from today, works the same in all four pickers. Costs: a long list scrolls in the dropdown on desktop. Learns from QuickBooks (payee first, customer last) and FreshBooks (inline + Create, Assign to client).
- **B · Supplier card, category panel.** Thesis: the supplier is a card at the top that brings its category; the category opens a full pane (drawer pane / full sheet) of group sections with icons, New category is a pane; the switch sits in a collapsed "More" with Notes. Best at: browsing a long farm list, big targets in the barn. Costs: an extra pane for every category change; "More" hides Notes too. Learns from Wafeq contact defaults and Expensify's category screen.
- **C · Sentence and chips.** Thesis: the form reads "₪ 4,860 to Abu Saleh Feed for Feed"; group tabs across the top of the picker; the customer is a "+ Customer" chip with "+ Note" (no switch). Best at: speed for repeat entries, shortest form. Costs: departs from the pilot's literal "switch" ask; group tabs hide other groups' hits; sentence order is hard in three languages. Learns from Morning's minimal form and Copilot-style chips.

### Area 2 · Categories in setup
- **A · A step with a template switch (recommended).** Thesis: one step after Business details: Start from General · Livestock farm, grouped list with ✕ and + Add per group, Skip and Continue; Get started row opens the same; Suggested block heads the Categories drawer. Best at: does exactly the AC with one screen; same content in three places. Costs: one more step in signup. Learns from Qoyod per-industry charts and Wave/QBO seeding, done openly.
- **B · Pick a template, then tick.** Thesis: two beats — template cards ("General", "Livestock farm"), then a checklist (all ticked) to untick; Get started row; the offer shows as a one-time row at the top of the category picker. Best at: the template choice is explicit; the offer meets people where they log. Costs: two screens in signup; a row in the picker the pilot didn't ask for. Learns from Morning's "הוספה מהאינדקס" index and QBO industry pick.
- **C · No signup step; Get started owns it.** Thesis: signup stays as is (standard list seeded); the Get started row "Review categories" is the only door, and shows "1 suggested" when there's something new. Best at: shortest signup, one door for new and existing profiles. Costs: misses AC "the step shows once during setup"; people who skip Get started never see it. Learns from Wave/QBO silent seeding + our Get started.

### Area 3 · Expenses header (portal)
- **A · One row, line under (recommended).** Thesis: D14 literally: Documents · Needs receipt · To clear · Statements · Books check · To approve, List/Grid on Documents at the row's end, To review · n › under it; 360 px scrolls in the row. Best at: one row, each place once, matches Income. Costs: six items scroll at 360 px. Learns from Income's ReviewLine (MUT-1491) and Gmail-style tab rows.
- **B · Views row + More.** Thesis: Documents · Needs receipt · To clear in the row; Statements · Books check · To approve behind "More ▾" (its count summed into a dot when any wants attention). Best at: fits 360 px without scrolling, groups views vs pages. Costs: hides three places one tap deeper; a count behind More. Learns from Linear/Notion overflow menus.
- **C · Documents page, problem pills.** Thesis: Documents is the page; a pill row shows only what needs action (Needs receipt n · To clear n · Books check n · To approve n · To review n), Statements becomes a header button. Best at: status only when wrong, calmest when all is clear. Costs: places appear and vanish; Statements moves; To review becomes a pill, not the agreed line. Learns from Dext's inbox counts and Ramp "Missing items".

---

## 8. Product questions for Basel (each with a recommendation)

1. **Arabic for Employee expenses:** «مصاريف الموظفين» (recommended, glossary) or «مصاريف العمّال» (D1). Group «الموظفون».
2. **English switch word:** "Assign to a customer" (recommended, glossary G1) or "Assign to a client" (ticket).
3. **Templates switch off what doesn't fit (X2):** a farm's review starts with AI services, Cloud & hosting, Office rent unticked. Recommended **yes**.
4. **Icons on groups only (X1):** recommended **yes**; 7 new icons instead of ~30.
5. **Salaries in Arabic:** «رواتب وأجور» (recommended) instead of «معاشات».
6. **Group list and order:** Animals, Workers, Vehicles & transport, Farm upkeep (farm only, after Animals), Workplace, Tech, Services & fees, Marketing, Other. Recommended as listed (farm groups first on a farm).
7. **Pilot's open questions (research §4):** work clothes and worker hospitality inside Employee expenses (recommended yes, one place for "money on workers"), sheep only (Group A as drafted).

## 9. Icons needed (Claude Design, moments pass)

New: `animals` (sheep/livestock), `truck` (vehicles & transport), `tools` (farm upkeep / repairs), `workplace`
(building), `devices` (tech), `services` (services & fees), `megaphone` (marketing). Existing reused: `employees`
(Workers), `tag` (Other), `add` (New category), `check` (chosen row), `search`, `grid` / `table` (Documents
layout), `offline`, `get-started`, `close` (remove ✕), `undo`. Placeholders in the page: `[D? icon: …]`.
