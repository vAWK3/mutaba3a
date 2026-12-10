# You area: ticket split (epic-ops planner, 2026-12-10; draft until Basel's pick)

Children of MUT-1404. MUT-1298 stays the story the portal tickets close; MUT-1625 keeps its number for the phone Settings home.
Parts marked **[pick]** are written for B (recommended) and change with A or C (ux.md §3, §9). Everything else holds for every alternative.

## Y1 · mini-crm · Portal: one page per profile (MUT-1298 part 1)
- **Goal:** a profile's settings on one page with the ux §1.2 sections; Manage profiles' edit pane, the «This profile» rows and `/p/:id/you/sharing|invoicing|employees` fold into it.
- **Files:** new `src/hosted/pages/settings/profile/ProfileSettingsPage.tsx` (+ `profileSections.ts`: the section list, its visibility rules from `roleAccess.ts` / `profileRules.ts`, values); sections reuse `ProfileEditForm` (Details), `BusinessDetails*`, `ProfileOwnersSection` (Owners, states ux §5.1), `Sharing*` + `Schedule*` (Accountant), `Invoicing*`, `Employees*`, the categories editor; `youRoutes.ts` (`profileSettingsPath`, `PROFILE_SECTIONS`); `router.tsx` routes **[pick]** (B: `/p/:id/settings/profiles/:profileId[/:section]`) and the redirects in ux §3.1; `SettingsPage.tsx` pane hosts the profile page on desktop; i18n ar/en/he; `docs/analytics/events.json`: `profile_settings_opened {section, entry: settings|chip|deeplink}` (contract bump), `settings_opened.group` gains `profiles`.
- **AC:** (1) Owners reachable in ≤ 2 clicks from Settings **[pick]**; Owners is the 3rd row, never under a form. (2) Page heading = profile name + mark; section pages carry it as eyebrow and back label. (3) Owners states per ux §5.1 (invites off: owners + request line → Help › Ask with `askCategory=owners`, pending Basel decision `mut-1298-1210202503`; invites on: Invite, pending, seats). (4) Every redirect in ux §3.1 replaces history and keeps search; grep `server/` templates for `/you/sharing`, `editProfile`, `manageProfiles` and keep their links working. (5) Editing another profile never switches the work profile (`:id` vs `:profileId`). (6) Member: read-only Details + Firm; Personal: no Owners/Accountant/Employees; local mode: Details + Categories. (7) Offline: from cache, actions inert with the offline tag. (8) ar/en/he, RTL, light/dark, 375 px, axe clean. (9) Event above, never a name or id.
- **QA:** `qa/features/portal/settings.yaml`: `settings-profiles-owners-two-clicks`, `settings-profile-heading-names-profile`, `owners-invites-off-request`, `owners-invites-on-invite`, `profile-settings-legacy-redirects`, `profile-settings-narrow`, `profile-settings-member-readonly`.
- **Size** M · **Build** sonnet · **Depends on** none · **Blocks** Y2, Y3 (events.json).

## Y2 · mini-crm · Portal: the Profiles part in Settings and the chip's one door (MUT-1298 part 2) **[pick]**
- **Goal (B):** Settings gets the «الملفات» part after Ways to log (profiles with marks, + New profile); the chip sheet keeps switching and gets one row «إعدادات ‹name›»; «This profile» rows and Manage profiles leave the sheet; «من محاسبك» becomes a person row after Notifications.
- **Files:** `SettingsPage.tsx`, `ProfileSheet.tsx`, `ProfilesManageDrawer.tsx` (removed; `?manageProfiles` redirect in Y1), `YouAccountantMessagesRow.tsx`, `settingsRows.ts` (+ test listing rows per group), i18n.
- **AC:** order = §14.1 + Profiles part; chip door opens Y1's page for the current profile (sheet closes to the chip first); `profile_settings_opened {entry: chip}`; ar/en/he; 375 px.
- **QA:** `chip-door-profile-settings`, `settings-groups` (updated order).
- **Size** S · **Build** sonnet · **Depends on** Y1.

## MUT-1625 · mutaba3a-flutter · Phone Settings (existing ticket; delta) **[pick]**
- B delta (ux §9): AC 3 order gains the Profiles group between Ways to log and About; «من محاسبك» person row after Notifications; Q7 answered (profiles stay in Settings). Everything else in its AC stands. Events need Y1's events.json first (already needs MUT-1577's, merged).

## Y3 · mutaba3a-flutter · Phone: profile page sections and the chip door
- **Goal:** the phone profile page matches ux §1.2 (Accountant = access + schedule, one name; Owners 3rd with the §5.1 states and the request line), and every chip menu (Capture and page chips, MUT-1532) ends with «إعدادات ‹name›» → `/capture/account/profiles/:id`.
- **Files:** `screens/settings/profile_detail_screen.dart`, the owners screen, `AccountantAccessScreen`, chip menu widgets, `app_{ar,en,he}.arb`, analytics.
- **AC:** Owners in ≤ 2 taps from Settings and from the chip; values not sentences (`profileOwnersSolo` → «أنت فقط»); offline from cache; iPad: section pushes inside the detail column; `profile_settings_opened {entry}`; ar/en/he, light/dark, iPhone 16 + SE.
- **QA:** `chip-door-profile-settings`, `owners-two-taps`, `accountant-section`, `profile-legacy-routes`.
- **Size** M · **Build** sonnet · **Depends on** Y1 (events.json), MUT-1625.

## Not tickets
- Words (Accountant «المحاسب», Categories «التصنيفات», Hebrew Firm «משרד»): Basel's decision `mut-1298-1210202440`, applied inside Y1/Y3.
- `OWNER_INVITES` in prod: out of scope (deploy decision).
- Model 2 memory wording: updated only if Basel picks B.
