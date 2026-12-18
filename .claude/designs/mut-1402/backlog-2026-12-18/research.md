# MUT-1402 backlog (2026-12-18): expense categories, farm template, expense form order

Research for the planner. Written 2026-12-18. No code.

**Verification marks**
- **[V]** I read the fact on the live page or document at the URL given, today.
- **[S]** The fact comes from search-result summaries of the URL. I did not open the page; several sites (FreshBooks, Wave, Wafeq help) returned 403/5xx to the fetcher.
- **[NV]** Not verified. It is an inference or a proposal.

---

## 1. The person's life

What the request tells us (from the pilot owner's ask; nothing else is assumed as fact):

- A livestock farm owner in Israel (Arab citizen, Arabic-first). The money that goes out is mostly **animals, feed, vet, transport**, plus **workers**.
- The owner pays workers in two different ways and wants them kept apart. **Salaries** are the payroll. **Employee expenses** (הוצאות עובדים) are the other money spent on workers. Typical items (my reading, [NV]) are meals and drinks on site, work clothes, rides, lodging and small advances.
- The owner thinks in **suppliers**: the feed merchant, the vet, the truck driver. A farm rarely re-bills an expense to a client, so a **client field at the top of the expense form is noise** for them. That is why they asked to "hide the client behind an 'Assign to a client' switch".
- They hit a missing category **while entering an expense** (in the pen, on the phone) and do not want to leave the form to add it.
- At setup they would rather **start from a list that fits a farm** and trim it once than fight a generic list for months.

What the tax side says about the split, from the Israel Tax Authority's 2025 Form 6111 [V]:
- 6111 has **no line called "הוצאות עובדים"**. Its worker lines are **"שכר עבודה"** (wages) and **"נילוות לשכר עבודה"** (wage-related costs). There are also "הוצאות שכר בגין אופציות לעובדים" and **"בגדי עבודה"** (work clothes) as its own line.
- Hospitality is not a worker line. It sits in **"כיבודים, מתנות, תרומות, קנסות"** (code 3625), under general and administrative expenses.
- 6111 has **no agriculture, feed, livestock or vet lines**. A farm's direct costs would fall under the production-cost section (e.g. "עלויות ייצור אחרות", "הוצאות הובלה ואחסנה", "הוצאות אחזקה ותיקונים") or "קניות". The mapping is for the owner's accountant to confirm [NV].
- So "Employee expenses" is a **management category for the owner**, not a tax line. At year end it splits between "נילוות לשכר עבודה", "בגדי עבודה" and "כיבודים…" [NV, for the accountant].

Source: Form 6111, tax year 2025, pages 1–3: https://www.gov.il/BlobFolder/service/reporting-and-payment-2025-annual-tax-report-for-individuals/he/Service_Pages_Income_tax_annual-report-2026_6111-2025.pdf [V]

---

## 2. Similar apps

### 2.1 Morning by Green Invoice (חשבונית ירוקה), Israel

**Seeding**
- Expense *types* (סוגי הוצאות) are saved in the system. Each type has a **classification (סיווג)**, a **percentage recognised for income tax** and a **percentage recognised for VAT** [V, expenses-manage].
- For accountants there is an **expense index (אינדקס ההוצאות)**, a master list of common types. A client's list can be filled from it with **"הוספה מהאינדקס"**. A single type can be added with **"הוספת סוג הוצאה"**, where you pick a classification and the other fields fill in automatically [V, cpa-classification].
- I found nothing showing that types are seeded **by business type** at signup [NV].

**Managing types**
- Path: **הוצאות > סוגי הוצאות**. The green plus adds a type; the pencil icon on a row edits it [V, combined].
- A **"הוצאה משולבת (פרטי/עסקי)"** checkbox marks a type as part personal, part business. You then set the business percentage, and reports count only the business share [V].

**Expense flow (app)** [V, new-expense-app]
1. Open **הוצאות** and tap the green +. Choose **מצלמה / קובץ שמור / ללא קובץ /** email link.
2. The document is scanned. The expense lands as a **draft** in **הוצאות לאישור**, with the detected fields already filled.
3. **תאריך, מספר המסמך and סכום** must be entered by hand. Undetected fields get default values.
4. Tap **"אישור הוצאה"**. The expense moves to **הוצאות מאושרות**.

**Other expense facts**
- When the type is not edited, the expense stays in the **"כללי"** classification [S].
- A saved supplier is picked from a list. A new supplier is saved automatically when the expense is approved [S].
- **No client field is mentioned** anywhere in the expense flow.
- I could not see the full field order on the form [NV].

**Grouping, icons, inline add**
- Favourites hold **up to 8 categories**, starred from the side menu [V, add-favourites]. These are *menu* categories, not expense types.
- Grouping or icons for expense types: not found [NV].
- Adding a type from inside the expense form: not found [NV].

**Plan and reviews**
- Expense management comes with the trial and with **Best plan and above** [V].
- I found no category-specific review praise or complaints [NV].

**Links**
- https://www.greeninvoice.co.il/help-center/expenses-manage/
- https://www.greeninvoice.co.il/help-center/cpa-classification/
- https://www.greeninvoice.co.il/help-center/expense-classifications-combined/
- https://www.greeninvoice.co.il/help-center/new-expense-app/
- https://www.greeninvoice.co.il/help-center/add-favourites/

### 2.2 iCount, Rivhit, Sumit (Israel)

Searches in Hebrew and English, including site-restricted ones, returned **no help pages** about expense types or the expense form for any of the three. Everything below on their category setup is **not verified**.
- **iCount:** the App Store listing mentions income and expense tracking by period and AI-assisted expense creation; it says nothing about categories [S] (https://apps.apple.com/app/id583446351).
- **Sumit:** only third-party reviews, which praise basic income and expense tracking [S] (https://financa.co.il/sumit-ביקורת/).

**Gap:** a hands-on trial is needed to cover these three.

### 2.3 Daftra (دفترة), regional

**Categories and other dimensions** [V, daftra.com/المصروفات]
- **Expense categories (تصنيفات المصروفات)** are created by the user. Reports filter by **"الفئة"**.
- **Cost centres (مراكز التكلفة)** are a separate layer.
- Reports can also run **by supplier (المورد)** and **by client (العميل)**, but the page does not show how a client is attached to an expense.

**Recurring expenses**
- Tick **"متكرر"** on the expense, then choose أسبوعي / شهري / سنوي and an end date.
- An "المتكرر" tab lists the issued instalments.

**Other labels on the page**
- الموظف, الخزينة, الفرع, حقول مخصصة.

**Not found:** default category names, seeding by industry, icons, inline add [NV].

Link: https://www.daftra.com/المصروفات/

### 2.4 Qoyod (قيود), Saudi Arabia

**Seeding**
- Qoyod publishes **chart-of-accounts templates per business type**. The restaurant template is **grouped**, with numbered parents and children [V]:
  - 5100 تكلفة المبيعات
  - **5200 الرواتب والأجور**. Children: رواتب موظفي المطبخ, رواتب موظفي الصالة, رواتب الإدارة, اشتراك التأمينات الاجتماعية, **بدلات وعلاوات**, مكافأة نهاية الخدمة, **تأمين طبي للموظفين**
  - 5300 الإيجارات والطاقة (كهرباء, مياه, غاز, صيانة…, نظافة ومكافحة حشرات)
  - 5400 التسويق والترويج
  - 5500 المصروفات الإدارية (اتصالات وإنترنت, قرطاسية ومطبوعات, أتعاب مهنية ومحاسبية, رسوم حكومية, عمولات بنكية…)
  - 5600 الإهلاك
- Whether such a template is applied *at signup by industry* is not shown [NV].
- The default chart in every new account includes **5210 "مصاريف خدمات المكتب"** for utilities, and users may add sub-accounts [S].

**Expense flow**
- The expense account must already **exist in the chart before** you record the expense, through a journal entry, purchase invoice or simple invoice. There is no inline add [S].
- Expenses do not have to be linked to a supplier [S].

**Links**
- https://www.qoyod.com/templates/نموذج-شجرة-حسابات-المطاعم/ [V]
- https://www.qoyod.com/blog/accounting/أنواع-المصروفات-في-الشركات/ [V, for group vocabulary]

### 2.5 Wafeq (وافق), regional

**Seeding**
- A pre-built chart of accounts with **five main categories**. Users add **sub-accounts only** with **"Add Sub-Account (+)"**; system accounts cannot be deleted [S].

**Expense form**
- In the cash-expense form, the **supplier (المورد) is optional**: "choose the supplier if you want to link the expense to one" [S].
- Projects, branches and **cost centres** tag expenses [S].
- **Contact defaults:** each supplier can carry a default expense account, cost centre and tax rate. These fill blank fields when the contact is picked, and item defaults override them [S].

**Not found:** seeding by industry, icons [NV]. The help pages returned 403 to the fetcher.

**Links**
- https://help.wafeq.com/hc/en-ae/articles/18469753352476
- https://help.wafeq.com/hc/en-ae/articles/20129157585052-Wafeq-Chart-of-Accounts-Full-Guide

### 2.6 QuickBooks Online (Intuit)

**Seeding by industry**
- Several Intuit community answers and third-party guides say QBO builds the default chart **from the industry (and company/tax type) picked at setup** [S].
- Intuit's own chart-of-accounts article, as I read it, only says "QuickBooks comes with many accounts already set up for you" [V].
- Users report that **changing industry later does not add the missing accounts** [S].
- There is no setup step that shows the list for review that I could confirm [NV].

**Expense form order** [V, Intuit "Enter and manage expenses"]
1. **+ Create → Expense**
2. **Payee** (vendor; can be left blank for petty cash)
3. Payment account
4. Payment date
5. Payment method
6. Ref no.
7. Tags
8. **Category** + description, or Item details
9. Amount, Tax
10. **Billable checkbox + Customer**, at the end of the line
11. Memo
12. Save

The **vendor comes first** and the **customer is a per-line option at the end**. Billable needs Plus or Advanced [S].

**Inline add**
- Community answers describe adding a category from the **Category dropdown** on the expense form; the panel is titled "New account" or "New category" [S].
- Intuit's video says "if you don't see an account that describes what you bought, you can add one" [V].

**Complaints** [S]
- Too many default accounts.
- Defaults that cannot be deleted, only made inactive.
- A 250-account limit hit because of defaults.
- Business.com warns that a growing "Miscellaneous" bucket means the chart is wrong.
- Intuit ships a "clean up chart of accounts" tool [S].

**Links**
- https://quickbooks.intuit.com/learn-support/en-us/help-article/cash-drawer/enter-manage-expenses-quickbooks-online/L1XojuBAW_US_en_US
- https://quickbooks.intuit.com/learn-support/en-us/help-article/chart-accounts/learn-chart-accounts-quickbooks-online/L2yc6KBob_US_en_US
- https://quickbooks.intuit.com/learn-support/en-us/reports-and-accounting/re-what-are-the-default-accounts-in-the-chart-of-accounts-in-the/01/1210607/highlight/true

### 2.7 Xero

**Seeding**
- A default chart is assigned at organisation setup. You can import your own chart instead [S].
- Xero's farm-accounting guide says the default chart "can be adjusted for your farm" and lists farm expense examples: **feed, veterinary, fuel, fertiliser, repairs, wages, insurance, hired labour, professional fees, farm vehicle expenses** [V].
- There is **no farm template** in the product that I could confirm [NV].

**Expense entry**
- Contacts and items can carry a **default account** [S].
- Whether a new account can be created inline from a transaction: sources conflict [S/NV].

Link: https://www.xero.com/ie/guides/farm-accounting/

### 2.8 FreshBooks

**Categories**
- Default expense categories **equal the default Chart of Accounts accounts**, with **default subcategories** [S].
- Users add **custom subcategories inline**: in "Choose a category" while editing an expense, type a name and press **+ Create**. It is listed under its parent on the P&L [S].
- Default categories can be edited or archived only with Advanced Accounting [S].

**Client assignment**
- **"Assign to client/project"** sits on the expense, and a client on an expense makes it billable [S].
- The mobile app has a **"Mark as Billable"** toggle in a Settings section of the expense [S].
- Exact field order: not verified (the help pages returned 504).

Link: https://support.freshbooks.com/hc/en-us/articles/115008197388

### 2.9 Wave

**Seeding**
- "Wave sets up your Chart of Accounts with common accounts **based on the business type you selected during account setup**" [S].

**Inline add**
- On the web: open the Category field, then **"Add a new category"**. On mobile: the **+** at the top right of the category list [S].
- One community thread says the inline option had disappeared and new accounts must be added from the Chart of Accounts [S].
- No custom sub-accounts [S].

**Links (403 to the fetcher)**
- https://support.waveapps.com/hc/en-us/articles/208622046
- https://support.waveapps.com/hc/en-us/articles/360047236012-Video-Understand-categorizing-transactions-in-Wave

### 2.10 Expensify

**Categories** [V, New Expensify help]
- Come from manual entry, CSV import or an accounting integration.
- **Admins can add a category inline**: tap Category, then **+**, enter a name, Save. This works only when no accounting integration is connected.
- Categories toggle on and off in bulk.
- GL codes are on the Control plan only.

**Defaults**
- Classic help and the community say Expensify **provides default categories** (fees, office supplies, travel…) that can be enabled, disabled or deleted [S].

Link: https://help.expensify.com/articles/new-expensify/workspaces/Create-expense-categories

### 2.11 Summary table

| App | Seeded by business type | Review list at setup | Groups | Icons | Inline add from expense | Vendor first / client optional |
|---|---|---|---|---|---|---|
| Morning | Not found; index for accountants [V] | No [NV] | Classification per type [V] | Not found | Not found | Supplier saved on approve [S]; no client field seen |
| Daftra | User-made [V] | Not found | Category + cost centre [V] | Not found | Not found | Reports by supplier and client [V] |
| Qoyod | Per-industry templates published [V]; at signup [NV] | Not found | Numbered parents [V] | No | No; account must pre-exist [S] | Supplier optional [S] |
| Wafeq | Fixed 5 roots + sub-accounts [S] | Not found | Yes [S] | Not found | Not found | Supplier optional [S] |
| QuickBooks | Yes, by industry [S] | No [NV] | Account types / detail types [V] | No | Yes [S] | Payee first; Billable + Customer at end [V] |
| Xero | Default + import [S] | No [NV] | Account types | No | Conflicting [S] | Contact default account [S] |
| FreshBooks | Default categories + subcategories [S] | No [NV] | Parent / sub [S] | Not found | Yes, "+ Create" subcategory [S] | "Assign to client/project" [S] |
| Wave | Yes, by business type [S] | No [NV] | Account types [S] | No | Yes, may have moved [S] | Not verified |
| Expensify | Defaults, toggle on/off [S] | n/a | Flat | No | Yes, admin "+" [V] | n/a (employee spend) |

**No app I could verify shows the seeded category list for review during setup.** That step of the owner's ask would be distinctive.

---

## 3. Content

### 3.1 Category names and template lists seen

**Israel Form 6111 (2025)** [V], expense lines useful for naming (Hebrew):
- **Workers:** שכר עבודה · נילוות לשכר עבודה · בגדי עבודה · עבודות חוץ וקבלני משנה
- **Vehicle and fuel:** אחזקת רכב והובלות (ללא דלק) · הוצאות דלק (לפני החזרים) · נסיעות
- **Running costs:** הוצאות הובלה ואחסנה · הוצאות אחזקה ותיקונים · ביטוחים · חשמל ומים · דמי שכירות וניהול נכסים · מסים ואגרות · פחת
- **Office and services:** שירותים מקצועיים · עמלות וכרטיסי אשראי · הוצאות דואר ותקשורת · משרדיות · השתלמות וספרות מקצועית · פרסום וקידום מכירות
- **Hospitality and other:** **כיבודים, מתנות, תרומות, קנסות** · הוצאות ציוד מתכלה · עלויות ייצור אחרות

**US Schedule F (2026), "Profit or Loss From Farming"** [V]. This is the clearest public farm expense list; it is not Israeli and is a vocabulary reference only:
- **Animals and crops:** **Feed** · **Veterinary, breeding, and medicine** · Seeds and plants · Fertilizers and lime · Chemicals · Custom hire (machine work)
- **Workers:** **Labor hired** · Employee benefit programs · Pension
- **Running costs:** **Freight and trucking** · Gasoline, fuel, and oil · Car and truck expenses · Repairs and maintenance · Rent or lease (vehicles, machinery, equipment / land, animals) · Storage and warehousing · Supplies · Utilities · Insurance · Taxes · Interest · Depreciation
- **Other:** Conservation expenses · Other expenses (specify)
- Source: https://www.irs.gov/pub/irs-pdf/f1040sf.pdf

**Xero farm guide** [V]: feed, veterinary, fuel, fertiliser, repairs, wages, insurance, hired labour, professional fees, farm vehicle expenses.

**Qoyod restaurant template** [V]: grouped Arabic chart (see 2.4). It shows the **employee-related costs nested under the wages group** (بدلات وعلاوات, تأمين طبي للموظفين).

### 3.2 Wording conventions (patterns, not copied lists)

**Hebrew** (6111 and Morning)
- Short plural noun phrases: ביטוחים, נסיעות, משרדיות.
- The "הוצאות + noun" construct: הוצאות דלק, הוצאות הובלה ואחסנה.
- Pairs joined with ו: חשמל ומים, אחזקה ותיקונים.
- Clarifiers go in parentheses: (ללא דלק).
- Morning's UI says **"סוגי הוצאות"** for categories, **"סיווג"** for the tax classification and **"ספק"** for supplier.
- **"הוצאות עובדים"** fits this construct. **"שכר עבודה"** is the tax-form term for salaries; Morning-style UIs often say just **"שכר"** [NV].

**Arabic** (Qoyod, Daftra)
- Both **مصروفات** and **مصاريف** appear, sometimes in the same product: "المصروفات الإدارية" and "مصاريف البيع والتوزيع".
- Wages are **"الرواتب والأجور"**.
- Grouped names pair two nouns with و: الإيجارات والطاقة, التسويق والترويج.
- Fees are **رسوم / أتعاب / عمولات**: رسوم حكومية, أتعاب مهنية, عمولات بنكية.
- Depreciation is **الإهلاك**.
- Daftra says **"تصنيفات المصروفات"** for categories, **"الفئة"** in filters, **"المورد"** for supplier, **"العميل"** for client and **"متكرر"** for recurring.
- Gulf-style labels such as GOSI and مكافأة نهاية الخدمة are **Saudi-specific; do not reuse** for Israel [NV].
- Colloquial Arabic among Arab citizens of Israel often says **"معاشات"** for salaries. This is unverified and should be checked with the pilot owner before use.

---

## 4. Proposal: livestock-farm template and where "Employee expenses" sits

**For the owner's approval. Every name below is [NV], a proposal, not a sourced list.** The groups follow Schedule F and the Xero farm list. The Hebrew follows 6111 wording where a 6111 line exists. Icons are suggestions (SF Symbols / Material-style names).

### Group A: Animals (الحيوانات / Animals / בעלי חיים), icon: paw / cow

| ar | en | he | Note |
|---|---|---|---|
| شراء مواشي | Livestock purchases | קניית בעלי חיים | Owner asked for "animals" |
| أعلاف | Feed | מספוא | Schedule F "Feed" |
| طبيب بيطري وأدوية | Vet & medicine | וטרינר ותרופות | Schedule F "Veterinary, breeding, and medicine" |
| تلقيح وتربية | Breeding | הרבעה | Optional; Schedule F joins it with vet |
| مستلزمات الحظيرة | Barn supplies | ציוד לרפת/לדיר | Bedding, buckets, tags |

### Group B: Transport & vehicles (نقل ومركبات / Transport & vehicles / הובלה ורכב), icon: truck

| ar | en | he | Note |
|---|---|---|---|
| نقل ومواصلات | Transport & trucking | הובלות | 6111 "הוצאות הובלה ואחסנה" |
| وقود | Fuel | דלק | 6111 "הוצאות דלק" |
| صيانة المركبات | Vehicle upkeep | אחזקת רכב | 6111 "אחזקת רכב… (ללא דלק)" |

### Group C: Workers (العمّال / Workers / עובדים), icon: people

| ar | en | he | Note |
|---|---|---|---|
| رواتب وأجور | Salaries | שכר | 6111 "שכר עבודה" |
| **مصاريف العمّال** | **Employee expenses** | **הוצאות עובדים** | **Owner's ask.** Meals, work clothes, rides, lodging. At tax time it maps to "נילוות לשכר עבודה" / "בגדי עבודה" / "כיבודים…"; the accountant confirms |
| عمّال يوميّون / مقاولون | Day labour & contractors | עבודות חוץ וקבלנים | 6111 "עבודות חוץ וקבלני משנה"; matches Schedule F "Labor hired" |

**Placement rationale:** Employee expenses sits as a sibling of Salaries inside one Workers group, not inside Salaries. This keeps the owner's split visible while the group total still answers "what do my workers cost me?". Qoyod nests allowances and medical insurance under wages [V]; the owner asked for "separate from Salaries", so here they are siblings.

### Group D: Farm upkeep (صيانة المزرعة / Farm upkeep / אחזקת המשק), icon: wrench / barn

| ar | en | he | Note |
|---|---|---|---|
| صيانة وتصليحات | Repairs & maintenance | אחזקה ותיקונים | 6111 wording |
| معدات وأدوات | Equipment & tools | ציוד וכלים | |
| كهرباء ومياه | Electricity & water | חשמל ומים | 6111 wording |
| إيجار أرض أو حظيرة | Land / barn rent | שכירות קרקע ומבנים | Schedule F "Rent or lease – land, animals" |

### Group E: Business costs (مصاريف عامة / General / הוצאות כלליות), icon: briefcase

| ar | en | he | Note |
|---|---|---|---|
| تأمين | Insurance | ביטוחים | 6111 |
| رسوم وتراخيص | Fees & licences | מסים ואגרות | 6111 |
| محاسب ومستشارون | Accountant & advisers | שירותים מקצועיים | 6111 |
| عمولات بنك | Bank fees | עמלות בנק | 6111 "עמלות וכרטיסי אשראי" |
| ضيافة | Hospitality | כיבודים | Kept separate from Employee expenses (6111 line 3625) |
| أخرى | Other | אחר | Keep one; watch it grow (QBO complaint) |

### Open questions for the owner
1. Should **work clothes** be inside Employee expenses or a category of their own, as 6111 does?
2. Should **hospitality for workers** count as Employee expenses or as Hospitality?
3. Are animal sales and feed bought for resale part of this list? That is income and stock, which is out of scope here.
4. Sheep and goats, cattle, or both? The dairy versus meat split may change Group A.

---

## 5. Steal / avoid

**Steal**
1. **Industry template at setup** (Wave, QuickBooks [S]; Qoyod's published per-industry charts [V]). Seed from the business type picked at setup, and do it more openly than they do: show the list.
2. **Inline "+ Create" in the category picker** (FreshBooks [S], Expensify "+" [V], QBO [S]). New categories land in the shared list and are selected on the current expense.
3. **Vendor first, client last and optional** (QuickBooks: Payee is field 1, Billable + Customer at the end [V]; Wafeq: supplier optional [S]). Mutaba3a goes one step further: supplier first, client behind an "Assign to a client" switch, the FreshBooks wording [S].
4. **Supplier remembers its category** (Wafeq contact defaults [S], Xero contact default account [S], Morning auto-saves new suppliers on approve [S]). Picking "the feed merchant" pre-fills "Feed".
5. **Groups with a total** (Qoyod's numbered parents [V]). Workers is one group with Salaries and Employee expenses as siblings.
6. **Tax hint per category, kept out of sight** (Morning: classification + income-tax % + VAT % per type [V]). Later the template can carry a hidden 6111 mapping for the accountant export without showing tax codes to the owner.

**Avoid**
1. **Huge generic default charts** (QuickBooks: users complain of too many accounts and can only make them inactive [S]). Keep the farm template to about 20 items.
2. **Defaults that cannot be removed** (QBO system accounts [S], Wafeq system accounts [S]). In setup review every seeded category is removable, except "Other" [NV].
3. **Industry fixed forever at signup** (QBO: changing industry later does not add accounts [S]). Let the owner apply or re-review a template later from Settings.
4. **Category must exist before the expense** (Qoyod [S]). That is the exact pain the owner reported.
5. **Gulf or US-specific labels** (Qoyod GOSI and end-of-service [V]; Schedule F CCC loans and pension [V]). Use Israeli and 6111-shaped wording.
6. **A silent "General" fallback** (Morning's "כללי" when the type is not edited [S]). If a default is needed, show it plainly so it does not quietly fill up.

---

## Not found / gaps
- iCount, Rivhit and Sumit category setup and expense-form order: no public help pages found.
- Icons on expense categories: none of the apps' docs I reached mention icons.
- A step at setup to review seeded categories: not found in any app.
- Morning's full expense-form field order and inline type creation: not found.
- FreshBooks and Wave help pages were blocked (504/403), so their facts are [S] only.
