# The You area: person Settings + profile settings (MUT-1625 + MUT-1298, epic MUT-1404) — ux-architect, 2026-12-10

Builds on, never re-asks: MUT-1577 A (`.claude/designs/mut-1577/ux.md` §14–§19, merged on the portal), MUT-1626 (language control, both surfaces), the bell on Notifications, Model 2 (You = the person; the chip = the profile), MUT-1530 (phone: the chip in the top bar is the switcher everywhere; You pages have no chip), More = «المزيد», empty pages shape A, minimal copy, icons only from our set. Inputs: `research.md`, `shape.md` in this folder. Wireframes: `wireframes.html` (**B refined**, after Basel's pick) and `wireframes-pick-ABC.html` (the A/B/C page Basel picked from). **Basel picked B on 2026-12-10 with changes; the part "Refinement after the pick" at the end of this file supersedes §1–§10 wherever they differ.**

Code read: mini-crm `cff63be32` (`ProfileSheet.tsx`, `ProfileOwnersSection.tsx`, entry rows, `router.tsx` L725–800, `filters.ts` overlay keys); flutter `4a493265` (`account_screen.dart`, `account_profiles_group.dart`, `profile_detail_screen.dart`, `profile_chip.dart`, `app_router.dart` L600–700, L1430–1530).

---

## 0. Summary

- **The problem is one-sided.** The phone already has "one page per profile, the list only picks" (MUT-1346/1349) and a chip-menu door «هذا الملف» to it (MUT-1389). The portal spreads one profile's settings over the chip sheet's «This profile» rows, a Manage profiles drawer (form first, Owners under it) and three `/you/*` pages that light the person's island. Every alternative gives the portal the phone's page; they differ in **where that page hangs**.
- **A · Two doors, one pattern:** Settings = the person only; the chip = everything about a profile, including a profile settings page with the same list + pane layout.
- **B · One You area, two headed parts (recommended):** Settings = the person's groups, then a part headed «الملفات» listing every profile; a profile opens its page (desktop: in the pane). The chip keeps one door «إعدادات ‹name›» to the same page.
- **C · Scope switch:** Settings has a «أنا | ‹profile ▾›» control on top; the list below is the person's groups or the chosen profile's sections.
- **Recommendation: B.** It is Basel's own sentence ("the same You area"), it is what the phone already ships (zero phone IA change, MUT-1625 keeps its AC almost word for word), and it answers MUT-1298's failure where Basel looked: under You. Two doors (Settings, chip) open one page, so nothing learned is lost.

---

## 1. Information architecture

### 1.1 Objects and names (shipped words kept; draft marked ✎ goes through `arabic-copy-pass`)

| Object | ar | en | he | Note |
|---|---|---|---|---|
| Settings (the You area home) | الإعدادات | Settings | הגדרות | shipped (MUT-1577) |
| Profiles (the headed part / chip list) | الملفات | Profiles | פרופילים | shipped (phone `profilesTitle`) |
| A profile's settings page, its title | ‹اسم الملف› | ‹profile name› | ‹שם הפרופיל› | the heading **is** the profile's name + its mark (AC 2) |
| Door from the chip | إعدادات ‹الاسم› ✎ | ‹Name› settings | הגדרות ‹שם› ✎ | replaces «هذا الملف» / This profile |
| Details | التفاصيل | Details | פרטים | shipped |
| Business details | تفاصيل المصلحة | Business details | פרטי העסק | shipped |
| Owners | المالكون | Owners | בעלים | shipped |
| Accountant (sharing + schedule) | المحاسب (decided 2026-12-10) | Accountant | רואה החשבון ✎ | **unifies** portal «المشاركة»/«شارك مع محاسبك» and phone «وصول المحاسب» (two names for one thing today) |
| Invoicing | الفوترة | Invoicing | הפקת מסמכים ✎ | he differs today (portal «הפקת מסמכים», phone «חשבוניות»); pick one |
| Employees | الموظفون | Employees | עובדים | shipped |
| Categories | التصنيفات (decided 2026-12-10) | Categories | קטגוריות | the phone changes from «الفئات» |
| Firm | المكتب | Firm | משרד (decided 2026-12-10) | portal he changes from «עסק» |
| Marks | لك · مشترك · شخصي · عضو | Yours · Co-owned · Personal · Member | שלך · משותף · אישי · חבר | shipped |
| From your accountant (messages) | من محاسبك | From your accountant | מרואה החשבון | **the person's**, moves out of the profile (§1.4) |

### 1.2 A profile's page: sections, in this order (all alternatives)

Order rule: who and what it is → who can see it → what it does. Owners is the 3rd row, always above the fold at 375 × 667 (iPhone SE) and never under a form (AC 1).

| # | Section | Shows for | Row value (no sentences) | Opens |
|---|---|---|---|---|
| 1 | Details | everyone with the profile | type · currency («أعمال · ₪») | form (name, type, currency, time zone, bills due after) |
| 2 | Business details | business, where `BUSINESS_DETAILS` on | «ع.م 515…» or nothing | the MUT-1409/1608 form |
| 3 | **Owners** | business, owner or co-owner (not Personal, not a firm member) | «٢ مالكان» / «أنت فقط» | owners list (§5.1) |
| 4 | Accountant | owner, server with accountant access | «لينا حداد» / «غير مُشارك» | sharing (people + links) and, business, the accountant's schedule |
| 5 | Invoicing | where issuing or the invoice inbox applies | «جاهز» / «في نظام آخر» / «إعداد» | invoicing setup (steps) |
| 6 | Employees | business owner where payroll on | «٣» | employees |
| 7 | Categories | writable, not a firm submitter | «١٤» | category editor |
| 8 | Firm | firm owner/bookkeeper | none | `/p/:id/firm` (a work page, not a setting: an arrow-out row) |
| 9 | Members (Malafat) | firm managed in Malafat | «٥» | read-only list |

Schedule folds into Accountant (it is the accountant's date for this profile). Default capture profile (phone) stays a radio on the profile card (MUT-1349), unchanged.

### 1.3 Person Settings: §14.1 unchanged, plus one part in B

§14.1 order stays: person card · Language · Get started · Sign-in & security · Plan · Notifications · Privacy & data · Ways to log · About · Help · Sign out or close.
- **B adds «الملفات» between Ways to log and About** on both surfaces (decision D3). The phone's Profiles group (today after Get started; MUT-1577 parked it "after row 9") lands in the same slot.
- **A and C add nothing to the list** (A removes the phone's Profiles group; C puts the scope control above the person card).

### 1.4 From your accountant (all alternatives)

It is the person's inbox (the server stores no profile on a message), so it leaves «This profile» on both surfaces and becomes a person row **after Notifications**, shown only while there is at least one message, value = unread count. Push deep links keep working (`/capture/account/messages[/id]`, portal `?thread`-style keys unchanged).

---

## 2. The three alternatives

| | **A · Two doors, one pattern** | **B · One You area, two headed parts** (recommended) | **C · Scope switch inside Settings** |
|---|---|---|---|
| Thesis | The avatar is you, the chip is the profile; each opens its own list + pane. | Settings is everything "you" own: your groups, then your profiles; the chip is a shortcut to its profile's page. | One Settings page with a «أنا \| ‹profile›» switch; the chip opens it already switched. |
| Best at | Strict Model 2; nothing about a profile ever under the avatar. The profile page sits beside the work (chip stays visible, switching re-targets it). | Discoverability (Basel looked under You); all profiles seen at once with marks; phone already this shape; MUT-1625 nearly unchanged. | One screen layout; desktop width used fully; easy to compare "me vs the business". |
| Costs | Basel's failure mode returns: he looked under You. Phone loses its Profiles group (the default-capture radio and Add profile need new homes); iPad split shows only the person. Two list+pane pages to keep consistent. | Settings grows by one part (3–4 rows). Two doors to one page must look like one place (same route, same heading). Small tension with Model 2 wording ("You holds only the person"), solved by the heading naming the profile. | The scope switch is a second switcher (research §6 avoid: Google's two-in-one); a profile row and a person row share a slot (Wave's mixed-list risk); one tap more for a non-current profile; segmented control with a long Arabic profile name breaks at 375 px. |
| Learns from | Slack / Xero (avatar vs workspace-name menu) | Notion (Account + Workspace headed sections), QuickBooks gear (You + Your company), our phone MUT-1349 | Wave (business switcher on top of Settings) |
| Owners from Settings / the profile list | chip → «إعدادات نال» → Owners: **2 from the sheet**, 3 from any page | Settings → «نال للبرمجيات» → Owners: **2 from Settings**, 3 from any page; chip → «إعدادات نال» → Owners: **2 from the sheet** | Settings → «نال ▾» scope → Owners: **2** (current profile), 3 (another) |
| Language (MUT-1625 AC 1) | 2 taps (unchanged) | 2 taps (unchanged) | 2 taps (scope defaults to «أنا» from the avatar) |
| Model 2 | literal | kept: person rows and profile rows are in separately headed parts; every profile screen's heading names its profile | blurred: one page holds both |

**Recommendation: B.** Principle: *starts where they already are* (Basel went to You to add a co-owner) and *familiarity* (the phone already ships it; Notion/QuickBooks do the same). A is cleaner on paper but re-creates the exact miss in MUT-1298; C adds a second switcher, which MUT-1530 just removed from the phone.

---

## 3. Entry points and routes

### 3.1 Portal

**B (recommended)**
- Settings home `/p/:id/settings` (as built). Part «الملفات» after Ways to log.
- A profile: `/p/:id/settings/profiles/:profileId` (desktop: the pane shows the profile page; under 760 px: its own page, back «الإعدادات»).
- A section: `/p/:id/settings/profiles/:profileId/:section`, section ∈ `details | business | owners | accountant | invoicing | employees | categories | members`. Desktop: the pane shows the section with a back link naming the profile («‹ نال للبرمجيات»); narrow: own page, back = the profile.
- `:id` is the profile you are working in, `:profileId` the one you are editing: opening Personal's settings while working in Nal does **not** switch the work profile.
- Chip sheet: profiles (switch), then one row «إعدادات ‹current›» → `…/settings/profiles/:current`, then + New profile. «This profile» rows and Manage profiles go.
- The chip stays hidden on Settings routes (§14 C1), profile pages included: the heading names the profile instead.

**A**
- Settings as built, person only.
- Profile settings: `/p/:id/profile[/:section]` (current profile only), list + pane like Settings, chip **visible** (switching on this page re-targets it to the other profile, same section). Island not lit.
- Chip sheet: profiles, «إعدادات الملف», + New profile.

**C**
- Settings `/p/:id/settings?scope=me|<profileId>`; sections `/p/:id/settings/p/:profileId/:section`. Avatar opens scope=me; chip row opens scope=current.

**Redirects (every alternative; replace history, keep search). Targets shown for B; A swaps in `/p/:id/profile/…`, C `/p/:id/settings/p/:pid/…`:**

| Old | New (B) |
|---|---|
| `?manageProfiles=true` | `/p/:id/settings/profiles` → desktop: Settings with the Profiles part in view and the current profile in the pane; narrow: the list scrolled to Profiles |
| `?editProfile=<pid>` | `/p/:id/settings/profiles/<pid>/details` |
| `/p/:id/you/sharing[?invite=true]` | `/p/:id/settings/profiles/:id/accountant[?invite=true]` |
| `/p/:id/you/invoicing[?step=]` | `…/profiles/:id/invoicing[?step=]` |
| `/p/:id/you/employees[?employee=]` | `…/profiles/:id/employees[?employee=]` |
| `?schedule` | `…/profiles/:id/accountant` (schedule block focused) |
| `?businessDetails` | `…/profiles/:id/business` |
| `?categories` | `…/profiles/:id/categories` (the Expenses title link keeps opening the drawer in place: a contextual door, §1.3 of mut-1577) |
| `/p/:id/you`, `/you/profiles` | unchanged: open the chip sheet (MUT-1389) |
| `/p/:id/firm*` | unchanged (work pages) |

Builder: grep `server/` mail templates and push payloads for `/you/sharing`, `editProfile`, `manageProfiles` (sharing invites and accountant notices likely link `/you/sharing`).

### 3.2 Phone

**B (recommended): routes unchanged.** Settings home `/capture/account`; profile `/capture/account/profiles/:id`; sections `…/details | business-details | owners | accountant | invoicing | employees | categories` (all exist). New: none. Changes: the Profiles group moves to after Ways to log; every chip menu (Capture and page chips, MUT-1532) ends with «إعدادات ‹name›» → `/capture/account/profiles/:id` (Capture's «هذا الملف» item is renamed). Pushing the profile page from a chip: back returns to where the chip was.
**iPad (MUT-1350 split):** the list holds person groups and the Profiles part; a profile opens in the detail column; its section pushes inside the detail column with back = the profile.

**A:** Settings home drops the Profiles group. Profile pages keep their paths, reached only from chip menus. Add profile → chip menu «+ ملف جديد»; the default-capture radio → a switch «التسجيل يبدأ هنا» on the profile page's Details row ✎ (a new home; MUT-1349 Q3 changes). iPad split: person only; profile pages full width.
**C:** `/capture/account?scope=<id>`; the Profiles group becomes the scope menu; profile cards go; default-capture radio moves into the scope menu rows.

Kept everywhere: `/capture/settings/profiles` and `/settings/profiles` public links (MUT-113) → B: `/capture/account` scrolled to Profiles; `/capture/account/profiles` → `/capture/account` (exists).

---

## 4. Journey

- **First time (setup, desk, portal).** Signs up → Personal exists → adds «نال للبرمجيات» from the chip (+ New profile) → lands on its page (B: Settings › Profiles › Nal, `justCreated` keeps "Capture into"; heading «نال للبرمجيات · لك») → Details, Business details, Invoicing in order.
- **A partner joins (phone, WhatsApp open).** Avatar → scroll one screen → «نال للبرمجيات» → المالكون. Invites off: sees the owners and «لإضافة شريك، راسلنا» → Help › Ask, category prefilled. Invites on: «دعوة شريك» → email → pending row.
- **The accountant asks for access (phone, call in progress).** Chip on Capture (already on Nal) → «إعدادات نال للبرمجيات» → المحاسب → Invite / link. 3 taps, never leaves context.
- **The hundredth time.** The chip door is the habit (it is where the profile is); Settings › Profiles is where you go to compare or to reach a profile you are not in.
- **Co-owner (Samer).** Same page; Owners shows Leave at the foot, no Invite.
- **Firm member (Basel in «مكتب سعيد للمحاسبة»).** Profile page shows Details (read-only, «يديره المكتب» as the value, not a sentence) and Firm; no Owners, no Accountant.
- **Accountant (Lina).** Her Settings › Profiles shows her own profiles only; client books stay on `/client-books` (not profiles). Unclaimed-account alerts are in Notifications (§14).

---

## 5. Flows (B; A/C differences noted)

**F1 Language (MUT-1625 AC 1).** Avatar → Language endonym. 2 taps. Unchanged in A/B; in C the avatar opens scope «أنا», so still 2.

**F2 Owners from Settings.** Avatar → «نال للبرمجيات» (Profiles part) → المالكون. Desktop: the pane swaps to the profile page, then to Owners with a back link «‹ نال للبرمجيات»; heading «المالكون», eyebrow «نال للبرمجيات». Phone/narrow: two pushes, back labels name the parent.
- Edges: profile gone (removed from it elsewhere) → empty shape A «لم يعد هذا الملف لك» + back to Settings; offline → owners list from cache, Invite and Remove inert with the offline tag; Personal → no Owners row; invites off → §5.1 off state; owner cap reached → Invite inert, value «٣ من ٣ مالكين».

**F3 From the chip.** Chip → «إعدادات نال للبرمجيات» → the same page as F2 (same route). Sheet closes into the page (sheet goes back to its trigger first, then the page pushes).
- A: chip → «إعدادات الملف» → `/p/:id/profile` (default pane Details). C: chip → Settings scope=Nal.

**F4 Accountant sharing.** Profile page → المحاسب → people (لينا حداد · until 31 كانون الأول) + links + Invite; business: the schedule block under it. Not shared: value «غير مُشارك», the section opens straight on Invite.

**F5 Switch profile while on a profile's settings.** B: the chip is hidden on Settings; to edit another profile pick it in the Profiles part (desktop: one click). A: the chip is visible; switching re-targets the page. C: the scope menu.

**F6 Old link.** `?editProfile=X` / `/you/sharing` → §3.1 redirects; the person lands on the section, history replaced.

**F7 Add profile.** Profiles part → + ملف جديد (B) → the existing new-profile drawer/screen → arrives on its page. At cap: inert row with «٣ من ٣» value (shipped `hosted.profiles.used`).

**F8 Signed out (portal local mode).** One local profile, no Owners/Accountant; B shows the Profiles part with that one profile (Details, Categories only).

### 5.1 Owners section states (every alternative)

| State | Shows |
|---|---|
| Invites off (prod default), main owner | owner rows (name, «المالك الرئيسي», «أنت»), co-owner rows with Remove; foot: «لإضافة شريك، راسلنا» → Help › Ask (`?ask&askCategory=owners` portal; phone `/capture/account/help` with the category) |
| Invites off, co-owner | rows; Leave at the foot; the request line too |
| Invites on, main owner | rows; pending row «بانتظار الرد حتى ‹date›» + Cancel; «دعوة شريك»; «٢ من ٣ مالكين» |
| Invites on, co-owner | rows; Leave; no Invite |
| Handover offered to me | the takeover card on top (shipped MUT-1099) |
| Offline | rows from cache, actions inert, offline tag in the heading |
| Loading | rows as skeletons in the shape of the last count |
| Error | shape A: «تعذّر التحميل» + Try again |

---

## 6. State inventory

| Screen | States |
|---|---|
| Settings home (B) | owner with 1/2/3+ profiles · accountant · firm member · signed out (local: one profile, no Plan) · offline (rows open from cache; Language works) · Get started present/absent · messages present/absent |
| Profiles part (B) / chip sheet | Personal first, then server order; marks; current profile has the Selected tint on desktop; firm invitation row «مدعو»; at cap; + ملف جديد |
| Profile page | owner · co-owner · member (read-only) · Personal (no Owners/Accountant/Employees) · just created («سجّل في ‹name›») · gone · offline |
| Owners | §5.1 |
| Accountant | not shared · shared (people, links) · link expiring · offline (needs a connection, MUT-563 AC4) · schedule set/unset |
| Desktop pane | person group · profile page · profile section; selection tint on the list row that owns what the pane shows (a section keeps its profile row tinted) |

---

## 7. Copy deck (draft; Arabic through `arabic-copy-pass`, English `/slopmonster`; ✎ = new)

| Key | ar | en | he |
|---|---|---|---|
| profiles part heading | الملفات | Profiles | פרופילים |
| chip door ✎ | إعدادات {name} | {name} settings | הגדרות {name} |
| new profile | + ملف جديد | + New profile | + פרופיל חדש |
| owners value ✎ | {n, plural, =1{أنت فقط} =2{مالكان} few{{n} مالكين} other{{n} مالكًا}} | {n, plural, =1{Only you} other{# owners}} | {n, plural, =1{רק את/ה} other{# בעלים}} |
| request line | لإضافة شريك، راسلنا | To add a partner, write to us | להוספת שותף, כתבו לנו |
| invite | دعوة شريك | Invite a partner | הזמנה לשותפות |
| seats | {n} من {limit} مالكين | {n} of {limit} owners | {n} מתוך {limit} בעלים |
| pending ✎ | بانتظار الرد حتى {date} | Waiting until {date} | ממתין עד {date} |
| accountant section ✎ | المحاسب | Accountant | רואה החשבון |
| accountant value: none | غير مُشارك | Not shared | לא משותף |
| accountant value ✎ | {name} · حتى {date} | {name} · until {date} | {name} · עד {date} |
| member value ✎ | يديره المكتب | Run by the firm | בניהול המשרד |
| gone (shape A) ✎ | لم يعد هذا الملف لك | This profile isn't yours any more | הפרופיל הזה כבר לא שלך |
| back to profile | ‹ {name} | ‹ {name} | ‹ {name} |
| offline tag | غير متصل | Offline | אין חיבור |
| C scope me ✎ | أنا | Me | אני |

Removed: `profileOwnersSolo` sentence («أنت المالك الوحيد لهذا الملف.») becomes the value «أنت فقط»; «شارك مع محاسبك»/«المشاركة»/«وصول المحاسب» become «المحاسب» + value.

---

## 8. Decisions (principle named)

| # | Decision | Principle / research |
|---|---|---|
| D1 | One profile page on both surfaces, sections in §1.2 order, Owners 3rd | Fewest decisions; familiarity (our phone MUT-1346, Xero/Wave) |
| D2 | The page heading is the profile's name + mark; section pages carry the name as eyebrow and back label | Wayfinding; AC 2 without a sentence (Notion workspace name) |
| D3 | B: Profiles part after Ways to log, before About/Help/Sign out | Grouping: everyday person groups first, foot rows last (sign-out stays last, §14.1); one slot on both surfaces |
| D4 | Two doors (Settings, chip) → one route | Starts where they are (Slack, Google); spatial consistency: one place, one heading |
| D5 | Chip hidden on all Settings routes incl. profile pages (B, C) | Existing rule §14 C1; avoids a switcher that also edits (research avoid) |
| D6 | Editing another profile's settings never switches the work profile (`:id` vs `:profileId`) | Agency; MUT-1530 "no global profile" |
| D7 | Accountant = sharing + schedule; one name on both surfaces | Simplicity; two names for one thing today |
| D8 | From your accountant → person row after Notifications | Model 2 (it is the person's; audit §1.2 flag) |
| D9 | Invites off → owners listed + request line to Help › Ask (not mail) | Responsibility; keeps the person in the app with context |
| D10 | Values, not sentences, on every row | Says only what's needed (Basel 2026-11-26) |
| D11 | Phone default-capture radio stays on the profile card (B) | Nothing to set up; MUT-1349 kept (shape Q3) |

### apple-design notes for the pick (full pass after Basel picks)
- Desktop pane: 150 ms opacity between pane contents, no slide (no spatial origin); profile → section uses the same cross-fade with the back link appearing at the inline start.
- Chip door: the sheet returns to the chip (its trigger) before the page pushes; never two motions at once.
- Phone push/pop interruptible (native); no haptics in this area except the existing language `selectionClick` and the chip's switch haptic.
- 44 pt targets; Dynamic Type wraps the row value under the label, never truncates the profile name (long Arabic names).

---

## 9. Effect on MUT-1625 (phone Settings, Planned) per alternative

- **B:** AC 1–9 stand. AC 3 ("order exactly §14.1") gains one item: the Profiles group sits between Ways to log and About (today it sits after Get started). Add: chip menus end with «إعدادات ‹name›»; the profile page's sections follow §1.2 (Accountant renamed, messages row out to Settings after Notifications). Q7 answered: profiles stay in Settings.
- **A:** AC 3 changes: Settings has no Profiles group. New AC: Add profile and the default-capture choice move to the chip menu / profile page; iPad split shows the person only. Q7 answered by moving profiles to the chip. Bigger phone change than B (MUT-1349 partly undone).
- **C:** AC 3 changes: a scope control above the person card; the Profiles group becomes the scope menu; profile cards and their radios go; iPad split list switches content by scope. Largest phone change.

## 10. QA scenarios (for the pick; release-qa)

Portal `qa/features/portal/settings.yaml`: `settings-profiles-owners-two-clicks`, `settings-profile-heading-names-profile`, `chip-door-profile-settings`, `owners-invites-off-request`, `owners-invites-on-invite` (flag on), `profile-settings-legacy-redirects` (`?editProfile`, `?manageProfiles`, `/you/sharing|invoicing|employees`), `profile-settings-narrow`, `profile-settings-member-readonly`. Phone: `settings-profiles-order`, `chip-door-profile-settings`, `owners-two-taps`, `accountant-section`, `profile-legacy-routes`.

## 11. Open product questions (for Basel; recommendation first)

1. A, B or C? → **B**.
2. One name for sharing on both surfaces: «المحاسب»? → yes (draft, arabic-copy-pass).
3. Categories in Arabic: «التصنيفات» (portal) or «الفئات» (phone)? → «التصنيفات» (wider meaning, already on the larger surface); copy pass decides.
4. Owners request route with invites off: Help › Ask prefilled (recommended) or keep the mail link?

---

# Refinement after the pick (B, 2026-12-10)

Basel (inbox mut-1298-1210202434): "for the you area, remove 'reports', put reports back in the more tab, belongs there, and keep the 'you' only you, I like B". He also took the word and route recommendations (2026-12-10). Wireframe: `wireframes.html` (B refined). This part supersedes §1–§10 where they differ.

## R1. Final IA

- **You = only you.** Settings is exactly the MUT-1577 §14.1 person list on both surfaces, plus «من محاسبك» after Notifications, shown only while there is a message (D8): person card · Language · Get started · Sign-in & security · Plan · Notifications · (From your accountant) · Privacy & data · Ways to log · About MTB3A · Help · Sign out or close account. There is **no Profiles part** and no Reports or Client books tab.
- **A profile's things live behind its chip** (Model 2, literal). The chip sheet or menu is the profiles (a row switches; a quiet gear on every *other* row opens that profile's settings), then one labelled row «إعدادات ‹current›», then «+ ملف جديد».
- **One page per profile**, sections in §1.2 order (Details · Business details · **Owners** · Accountant · Invoicing · Employees · Categories · Firm · Members). Desktop: the sections list and the open section side by side (default Details). Narrow and phone: list, then section.
- **Profile pages are not You pages and carry no chip**, on both surfaces. A page about one profile beside a chip naming the work profile would show two "current profile" ideas (the reason for MUT-1530). The header names the profile with its mark; a section's eyebrow and back label name it too. To change profile, go back and use the chip.
- **More (✦)** gains Reports on the phone, and Client books (first row, shown only to people with client books). The portal gets the same rule pending Basel (R4).
- Words, **decided 2026-12-10:** Accountant «المحاسب» / Accountant / רואה החשבון; Categories «التصنيفات» (the phone changes from «الفئات»); Firm in Hebrew «משרד». With invites off, Owners shows the owners and «لإضافة شريك، راسلنا» → **Help › Ask with the topic filled in** («إضافة مالك»).

## R2. A non-current profile's settings: a gear on its row in the chip sheet

There were two options:
- (a) Switch to the profile, then use the labelled row.
- (b) A settings affordance on each profile row.

**Picked (b), as a quiet icon-only gear (`settings.svg`, `--ink2`, 44 pt, label «إعدادات ‹name›») on non-current rows only.** The current row has none, because the labelled row right under it is its door.

Why:
- **Agency, MUT-1530 "no global profile" (D6):** (a) changes the work or Capture profile as a side effect of wanting to look at a setting, and the person then has to switch back.
- **Fewest decisions:** (b) takes 1 tap instead of 2.
- **Familiarity:** two targets per row is what MUT-1349's cards taught on the phone (the radio, and the card).
- **Calm:** an icon in `--ink2` adds no text; the only labelled door stays the current profile's.

## R3. Phone: homes for what the Profiles group held

| Was in the Profiles group (MUT-1349) | New home |
|---|---|
| A card per profile (switch to it) | the chip menu (exists, MUT-1532) |
| A card → the profile page | the chip menu's «إعدادات ‹current›» row and the gear on the other rows |
| Default-capture radio | **Settings › Ways to log › «التسجيل يبدأ في» ‹profile›** (inline radio list). It is the person's device preference about logging, so it stays on the You side; its value happens to be a profile name. `selectionClick` on change. |
| Add profile / Add a business (MUT-789) | the chip menu's «+ ملف جديد» (or «إضافة مصلحة» for a private person) |
| Firm invitations | the chip menu (as on the portal sheet) |
| iPad (MUT-1350) | the split list holds person groups only. A profile page opens as its own split (sections and section) |

## R4. Reports and Client books

- **Phone, Reports:** leaves the Account shell; becomes a row in the ✦ More sheet (`specialItemsFor` gains `reports`, shown for everyone who sees Reports today). More is on every bar variant (MUT-1530), so it is reachable for Personal, Business, Firm and Firm submitter.
- **Phone, Client books (recommended, for Basel):** leaves the shell too. It becomes the first row of More for people with client books. That person reaches it every day, so it goes first.
- **Phone Settings then has no pill tab bar.** `AccountShellScreen` and its `AccountBranch` stateful shell go. `/capture/account` is a plain page pushed from the avatar, with back to Capture (familiar iOS Settings shape).
- **Portal, Reports (recommended, for Basel):** today the Glance is a chrome corner button (`HostedShell.tsx`, `GLANCE_PATH`), not in You. For one rule on both surfaces, move it into the ✦ More menu (`SpecialCorner.tsx`) as its first row. More then always shows (Reports is always present). The path `/reports` is unchanged. Cost: Reports moves from 1 click to 2.
- **Portal, Client books:** keep its own corner (a desk is the accountant's daily work, and the wide screen has room). Only the phone moves it into More.

## R5. Routes and redirects (supersedes §3)

**Portal**
- Settings: unchanged from MUT-1577 (`/p/:id/settings[/group]`).
- **Profile page:** `/p/:id/profiles/:profileId[/:section]`.
  - `:id` is the work profile (where the chrome returns).
  - `:profileId` is the profile being edited. The current profile uses `:profileId = :id`.
  - Opening another profile's page never switches the work profile (D6).
  - `section` ∈ `details | business | owners | accountant | invoicing | employees | categories | members`.
  - Chip hidden; the start of the top bar holds a back link naming where the person came from (`?back`, MUT-426 D7).

| Old | New |
|---|---|
| `?manageProfiles=true` | `?profiles=1` (the chip sheet: the list lives there now) |
| `?editProfile=<pid>` | `/p/:id/profiles/<pid>/details` |
| `/p/:id/you/sharing[?invite=true]` | `/p/:id/profiles/:id/accountant[?invite=true]` |
| `/p/:id/you/invoicing[?step=]` | `/p/:id/profiles/:id/invoicing[?step=]` |
| `/p/:id/you/employees[?employee=]` | `/p/:id/profiles/:id/employees[?employee=]` |
| `?schedule` | `/p/:id/profiles/:id/accountant` |
| `?businessDetails` | `/p/:id/profiles/:id/business` |
| `?categories` | unchanged in place on Expenses (a contextual door); from the chip → `…/categories` |
| `/p/:id/you`, `/you/profiles` | unchanged: open the chip sheet |
| `/reports` | unchanged path; its door moves into More (pending Basel) |

**Phone**

| Old | New |
|---|---|
| `/capture/account/profiles/:id[/details\|business-details\|owners\|accountant\|invoicing\|employees\|categories…]` | `/capture/profiles/:id[/…]` (outside the Settings stack, so no You chrome) |
| `/capture/account/profiles/new` | `/capture/profiles/new` |
| `/capture/account/profiles`, `/capture/settings/profiles`, `/settings/profiles` (MUT-113 public) | `/capture` with the chip menu open |
| `/capture/account/reports[/…]` | `/capture/reports[/…]` (pushed from More; `/capture/reports` stops redirecting and becomes the home) |
| `/capture/account/client-books[/:id]` | `/capture/client-books[/:id]` |
| `/capture/account/settings/categories` (MUT-1577 §15.2) | `/capture/profiles/<capture profile>/categories` |

Builder: grep iOS/Android native code (widgets, App Intents, quick actions, notification payloads) and `server/` mail/push templates for `/account/profiles`, `/account/reports`, `/account/client-books`, `/you/sharing`, `editProfile`, `manageProfiles`, and keep a redirect for every hit.

## R6. Flows (supersede §5 where they differ)

- **F1 Language:** avatar → endonym, 2 taps (unchanged).
- **F2 Owners, current profile:** chip → «إعدادات نال للبرمجيات» → المالكون. That is 2 taps from the sheet (MUT-1298 AC 1) and 3 from any page. On desktop the section opens in the pane, with Owners selected.
- **F2b Owners, another profile:** chip → gear on «نال للبرمجيات» → المالكون. That is 2 from the sheet; the work profile is unchanged.
- **F3 Owners, invites off:** the owners are listed with «لإضافة شريك، راسلنا» → Settings › Help › Ask, topic «إضافة مالك» filled in. Back returns to Help. **Invites on:** Invite → email → Send. The pending row appears in place, and the seats line updates («٣ من ٣ مالكين»). At the cap, Invite is inert.
- **F4 Accountant:** chip → «إعدادات ‹name›» → المحاسب → people, links, Invite, and the schedule.
- **F5 Reports:** ✦ More → التقارير, 2 taps from Capture or any page.
- **F6 Default capture (phone):** avatar → طرق التسجيل → التسجيل يبدأ في → a profile, 3 taps, then `selectionClick`.
- **Edges (as §5):**
  - The profile is gone: shape A, «لم يعد هذا الملف لك», with back.
  - Offline: lists come from the cache, actions are inert, and the heading carries the offline tag.
  - A firm member gets Details read-only («يديره المكتب») and Firm.
  - Personal shows Details and Categories, and its duplicate mark is hidden.
  - Signed out (portal local): the chip sheet has one profile, and its page shows Details and Categories.

## R7. Effect on MUT-1625 (supersedes §9)

- **AC 3:** the Settings home order is exactly §14.1 plus «من محاسبك» after Notifications. **No Profiles group, and no Reports or Client books tabs or pill bar.** Settings is a pushed page from the avatar, with back to Capture.
- **New AC:**
  - Reports moves to More; Client books moves to More, first row, for people with client books.
  - Every old `/capture/account/reports|client-books|profiles…` route redirects (R5).
- **New AC:** the default-capture choice is in Ways to log; Add profile and firm invitations are in the chip menu.
- **New AC:** every chip menu (Capture and page chips) ends with «إعدادات ‹current›» and «+ ملف جديد», with a gear on the other profiles' rows. Profile pages show no chip.
- **New AC:** the category words: the phone uses «التصنيفات», and the accountant section is «المحاسب» (replacing «وصول المحاسب»).
- **AC 9 (iPad):** the split list holds the person groups only.
- **Scope note for the planner:** the phone work grows from M to likely L, because the Account shell removal and the route moves come on top. Consider a separate ticket for "Reports and Client books into More + shell removal".

## R8. QA ids (supersede §10)

- **Portal** (`qa/features/portal/settings.yaml` and `profile.yaml`):
  - `settings-person-only` (no profile rows)
  - `chip-door-current-profile`
  - `chip-gear-other-profile-no-switch`
  - `profile-owners-two-clicks-from-sheet`
  - `owners-invites-off-ask-topic`
  - `owners-invites-on-invite` (flag on)
  - `profile-page-no-chip-heading-names-profile`
  - `profile-settings-legacy-redirects` (`?editProfile`, `?manageProfiles`, `/you/sharing|invoicing|employees`, `?schedule`, `?businessDetails`)
  - `profile-settings-narrow`
  - `profile-member-readonly`
  - `reports-in-more` (if Basel says yes)
- **Phone:**
  - `settings-person-only-order`
  - `settings-no-tab-bar`
  - `more-reports`
  - `more-client-books` (accountant)
  - `chip-door-profile-settings`
  - `chip-gear-no-switch`
  - `owners-two-taps-from-chip`
  - `default-capture-in-ways-to-log`
  - `profile-legacy-routes` (account/profiles, reports, client-books)
  - `categories-word`

## R9. Changes since what Basel saw (B frames)

"alters" = differs from the B frames he picked.

| # | Change | Alters? |
|---|---|---|
| 1 | The «الملفات» part leaves Settings (both surfaces) | **alters** (his words) |
| 2 | The phone Settings loses its Profiles group (cards, radio, Add profile) | **alters** (his words) |
| 3 | A gear on each non-current profile row in the chip sheet opens that profile's settings without switching | **alters** (new affordance) |
| 4 | Profile pages leave Settings: they are their own pages with list + pane on desktop, no chip, and the header names the profile | **alters** |
| 5 | The default-capture choice moves to Settings › Ways to log «التسجيل يبدأ في» | **alters** |
| 6 | Add profile and firm invitations live only in the chip menu on the phone | **alters** |
| 7 | Phone: Reports moves into ✦ More | **alters** (his words) |
| 8 | Phone: Client books moves into ✦ More, first row, accountants only | **alters**, needs Basel |
| 9 | The phone Settings has no pill tab bar; it is a pushed page | **alters** (follows from 7 and 8) |
| 10 | Portal: the Reports corner button moves into the More menu | **alters**, needs Basel |
| 11 | Portal: the Client books corner stays | no |
| 12 | Words decided: المحاسب, التصنيفات (phone changes), משרד | no (decided) |
| 13 | Owners with invites off → Help › Ask, topic filled in | no (decided) |
| 14 | Personal: the mark is hidden when it repeats the name | no (polish) |
| 15 | Routes: portal `/p/:id/profiles/:pid[/:section]`, phone `/capture/profiles/:id`, Reports `/capture/reports`; `?manageProfiles` opens the chip sheet | no (invisible) |

## R10. apple-design pass (B refined)

| # | Finding | Principle | Resolution (changes the build) |
|---|---|---|---|
| 1 | A chip-sheet row has two targets (switch, gear) | Response; Accessibility | Each has its own 44 pt hit area and its own pressed state on press (`.press` / `InkWell`). The gear has the label «إعدادات ‹name›»; VoiceOver reads the row, then the gear. |
| 2 | Door or gear → page could be two motions (the sheet leaving, then the page arriving) | Spatial consistency; Purpose | The sheet fades out (opacity, 150 ms) while the page pushes from the inline end (phone: native push; portal: 150 ms cross-fade). There is one spatial motion only. |
| 3 | A chip on a profile page would name a different profile | Familiarity (consistency); Wayfinding | No chip on profile pages. The header names the profile and its mark, sections carry it as eyebrow and back label, and the start of the top bar names where the person came from. |
| 4 | The desktop profile page as a stretched list wastes the width | Flexibility | List + pane, default Details. The selected section uses the Selected role (`--accent-subtle`). Under 760 px the list is the page. |
| 5 | Phone Settings without a tab bar | Simplicity; Interruptibility | A plain pushed page with interruptible swipe back. The floating pills are gone, so there is no bottom overlap on SE. |
| 6 | More gains rows | Spatial consistency (anchored origin); Grouping | The sheet rises from the More button (phone), and the popover scales from its button (portal, iPad). Order: Client books (when present) · Reports · Currency exchange · Groups. |
| 7 | Invite sent | Feedback (completion); Calm | The pending row grows in place (height + opacity, 200 ms; a cross-fade under reduced motion), and the seats line updates. No toast. |
| 8 | Remove an owner / Leave | Agency (confirm only when irreversible) | Keep the shipped in-place confirm (MUT-373). Cancel invite keeps its confirm, because a cancelled invite link cannot be revived. |
| 9 | Offline | Feedback (status, not error) | Lists come from the cache, actions are inert (not hidden), and the heading carries the offline tag. No error banner. |
| 10 | Long Arabic profile names | Typography; Accessibility | Headings wrap and never truncate. The chip truncates with an ellipsis, with the full name in the sheet and in its accessible label. Dynamic Type wraps the row value under the label. |
| 11 | Default-capture change | Multimodal (causality, utility) | `selectionClick` on the same frame as the radio. It is the only new haptic in this area. |
| 12 | Personal shows «شخصي» twice | Simplicity; Craft | The mark is hidden when it repeats the name. |
| 13 | The gear is icon-only and could read as a mystery | Familiarity; Direct labels | The gear is the system-wide "settings" glyph and appears only beside profiles. The labelled «إعدادات ‹current›» row teaches it one line below. Check it in the usability pass; the fallback is a text button «إعدادات». |

## R11. For the moments-designer (placeholders needing Claude Design)

- `[D? icon: employees]`: the Employees section row (portal and phone). No fitting icon exists, and `people.svg` is Owners.
- `[D? still: profile gone]`: the shape-A empty state when a profile is no longer the person's (optional; shape A may stay text-only).
- Everything else uses existing set icons: gear `settings.svg`, `insights.svg` (Reports), `client-books.svg`, `convert.svg`, `trip.svg`, `people.svg`, `accountant.svg`, `tax-invoice.svg`, `tag.svg`, `edit.svg`, `choice-business.svg`, `choice-private.svg`, `client.svg` (Firm), `bell.svg`, `email.svg`.
- Haptics: `selectionClick` on the default-capture change only. There is no motion beyond the system push, the fades and the in-place row growth in R10.

## R12. Memory rules touched

- **Model 2** (account-vs-profile-navigation): now applied literally. The You island and Settings hold only the person; the chip holds the profile's own things. No contradiction.
- **MUT-1530** ("You pages have no chip"): extended. Profile pages also carry no chip. They are not You pages, but they are pages *about* one profile.
- **MUT-1349** (Profiles group on the phone, default radio on the cards; shape Q3 "keep"): reversed by Basel's "You only you". The radio moves to Ways to log.
- **MUT-629** (Reports into the Account bar) and **MUT-564** (Client books tab): reversed on the phone. On the portal the Reports corner change is pending Basel.
