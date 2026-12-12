# You area (MUT-1625 + MUT-1298): research (epic-ops planner, 2026-12-10)

Basel, 2026-12-10 (MUT-1404 comment 16747): "Settings (MUT-1577/1625) and the profile settings redesign (MUT-1298) are the same 'You' area: plan them together."

Builds on, never re-asks: MUT-1577 A (Settings one list behind the avatar, Language first; `.claude/designs/mut-1577/ux.md` §14–§19, merged on the portal), MUT-1626 (first-screen language control, merged both surfaces), the bell icon on Notifications (merged), Model 2 (memory `account-vs-profile-navigation`: You = the person, profile chip = the profile), MUT-1530 phone nav (chip in the top bar everywhere; "You pages have no chip"), MUT-1404 comment 16747 (Special features = More; empty pages shape A).

## 1. Usage

- PostHog (Mutaba3a, 304889), 60 days, `$pageview` on `app.mtb3a.com` by settings area: **no rows**. Telemetry is release-only (ADR-236) and Basel is the only real user (memory `project-no-payers-yet-2026-11-29`), so there is no usage to read. No numbers are invented here.
- The one observed failure: Basel could not find where to add a co-owner to Nal Software (2026-12-05, MUT-1298). Path today: chip › Manage profiles › the profile › scroll past the form › Owners (4 steps plus a scroll). A watched user could not find Language (MUT-1577), now fixed.

## 2. What exists today (code on mac-main cff63be32 / flutter 4a493265)

| | Portal | Phone |
|---|---|---|
| Person settings | `/p/:id/settings[/group]`, list + pane (MUT-1577, merged) | Account page (`/capture/account`) with person card, Settings row → Settings page (MUT-1625 not built yet) |
| Profile list | Chip sheet (`ProfileSheet.tsx`): profiles with marks, «This profile» rows, New profile, Manage profiles | Account page **Profiles group** (`account_profiles_group.dart`, MUT-1349 layout C): one card per profile, default-capture radio, Add profile |
| One profile's settings | Spread: «This profile» rows in the chip sheet (Business details, Sharing, Accountant messages, Schedule, Invoicing, Employees, Categories, Firm, Malafat members) + `ProfilesManageDrawer` edit pane (form, then Owners under it) + pages `/p/:id/you/sharing|invoicing|employees` (the island stays lit there although they are the chip's) | **One page per profile** (`profile_detail_screen.dart`, MUT-184/1346): header, then rows Details · Business details · Owners · Accountant (access, messages) · Invoicing · Employees · Categories |
| Owners when `OWNER_INVITES` is off (prod default, `server/src/config.ts:411`) | "write to us" line only | same |

The phone already has the shape MUT-1298 asks for on the portal ("one page per profile with clear sections; the list only picks"). The portal is the odd one out.

## 3. The person's life

- **Who:** a freelancer or small-firm owner (often with one personal and one or two business profiles), and their accountant. Settings are visited rarely: at setup, when an accountant asks for access, when a partner joins, when the plan or the language is wrong.
- **When:** at a desk for setup (portal), or on the phone right after a conversation ("add me as an owner", "share it with me"), often with WhatsApp open beside it.
- **What they do instead today:** ask us on WhatsApp ("how do I add my partner?"), or give their own password to the partner or accountant. That costs a shared login and no audit trail.
- **What it costs us:** every hidden profile setting becomes a support conversation.

## 4. Similar apps (from product knowledge, **not re-verified on a live page on 2026-12-10**)

| App | Person vs workspace settings | Flow to add a co-owner / member | Steal | Avoid |
|---|---|---|---|---|
| **Notion** | One Settings modal; left column has two headed sections: *Account* (My account, My settings, My notifications) and *Workspace* (Settings, People, Billing…) | Settings › Workspace › People › Add members | Two headed sections in one list; the workspace section names the workspace | Workspace section only for the current workspace; switching is elsewhere |
| **Slack** | Avatar › Preferences (person); workspace name ▾ › Settings & administration (workspace) | Workspace menu › Invite people | Person on the avatar, workspace on its name: two clear doors (our Model 2) | Workspace settings open a separate web admin |
| **QuickBooks Online** | Gear menu with columns: *Your company* (Account and settings, Manage users) and *Profile* | Gear › Manage users › Add user | "Your company" and "You" side by side in one menu | A mega-menu with 20 links and no hierarchy |
| **Xero** | Organisation name ▾ › Settings; avatar › Profile, Account | Org menu › Settings › Users › Invite | Org settings grouped by the org; person stuff on the avatar | Separate "My Xero" site for multiple orgs |
| **Wave** | Settings sidebar: business section (Business profile, Users, Payments) then personal (Profile, Emails, Password); business switcher at top | Settings › Users › Invite | Business switcher at the top of Settings, sections under it | Mixed list where personal and business look the same |
| **Morning (Green Invoice, Israel)** | Settings gear: business details, documents, users; switching businesses from the business name | Settings › Users › add | Hebrew/RTL, per-business pages people in our market know | Dense tabs with many toggles |
| **Revolut Business** | Avatar › profile; business ▾ switcher; Settings › Team | Team › Invite | Team as a first-class row of the business | Deep nesting for billing |
| **Google account / Gmail** | Avatar = the person; account switcher in the same avatar menu | n/a | Switcher + "Manage your account" in one sheet | Mixing switching and settings in one tap target |

## 5. Content and words

- Section names people use for a business's people: Notion "People", Slack "Members", QuickBooks "Manage users", Wave "Users", Morning «משתמשים». Ours is already shipped: **Owners** «المالكون» / בעלים (`profileOwnersTitle`, phone; `ProfileOwnersSection`, portal). Keep it; no new term. Details «التفاصيل», Business details «تفاصيل المصلحة» / פרטי העסק are shipped too.
- "Profile" stays «الملف» / Profile / פרופיל (memory: the matter label is a different thing; «الملف» for profile is the glossary term). The Arabic for a profile's settings: «إعدادات الملف»; per-section names reuse existing keys (Details, Business details, Owners, Accountant, Invoicing, Employees, Categories, Firm).
- No explanatory sentences; per-profile rows say only their value ("2 owners", "Shared with Lina until 31 كانون الأول").

## 6. Steal / avoid

1. **Two headed sections in one list** (Notion, QuickBooks): "You" groups, then the profile's groups, each section headed by who it belongs to.
2. **The profile name is the section heading** (Notion workspace name, Wave business name): it answers "whose setting is this?" (MUT-1298 AC 2) without a sentence.
3. **One page per profile, the list only picks** (Xero, Wave, and our own phone MUT-1346).
4. **Members/Owners as a top-level row of the business** (Revolut Team, Slack Members): AC 1, Owners in ≤ 2 taps.
5. **Two doors to the same place** (Slack, Google): the chip keeps a door to its profile's settings, Settings keeps a door to all profiles.
- **Avoid:** mega-menus (QuickBooks), a separate admin site (Slack/Xero), personal and business rows styled the same (Wave), and any switcher that also edits (Google's two-in-one tap target).
