# The You area: person Settings + profile settings (MUT-1625 + MUT-1298, epic MUT-1404) — ux-architect, 2026-12-10

Builds on, never re-asks: MUT-1577 A (`.claude/designs/mut-1577/ux.md` §14–§19, merged on the portal), MUT-1626 (language control, both surfaces), the bell on Notifications, Model 2 (You = the person; the chip = the profile), MUT-1530 (phone: the chip in the top bar is the switcher everywhere; You pages have no chip), More = «المزيد», empty pages shape A, minimal copy, icons only from our set. Inputs: `research.md`, `shape.md` in this folder. Wireframes: `wireframes.html` (A/B/C, ar/en/he, light/dark, desktop + 375 px portal, iPhone 16, iPad note).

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
| Accountant (sharing + schedule) | المحاسب ✎ | Accountant | רואה החשבון ✎ | **unifies** portal «المشاركة»/«شارك مع محاسبك» and phone «وصول المحاسب» (two names for one thing today) |
| Invoicing | الفوترة | Invoicing | הפקת מסמכים ✎ | he differs today (portal «הפקת מסמכים», phone «חשבוניות»); pick one |
| Employees | الموظفون | Employees | עובדים | shipped |
| Categories | التصنيفات ✎ | Categories | קטגוריות | ar differs today (portal «التصنيفات», phone «الفئات»); pick one |
| Firm | المكتب | Firm | משרד ✎ | portal he «עסק» reads as "business"; flag |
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
