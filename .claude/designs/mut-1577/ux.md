# MUT-1577: where language and settings live (ux-architect, 2026-12-09)

**Status: A picked by Basel, 2026-12-09** (relayed by the planner in his words: "take all recommendations", plus yes to the language control on the phone's first screen, which overrides MUT-682 ux D2). Q4–Q9 stand as recommended. This file is refined for A: the final IA is §14, routes and redirects §15, changes since the pick §16, the apple-design pass §17, the ADR draft §18 and the ticket split §19. §12 keeps B and C for the record; the A/B/C page Basel picked from is kept as `wireframes-pick-ABC.html` in the ux-architect scratchpad, and `wireframes.html` here is now A only.

Epic MUT-1404 (shell). Ticket MUT-1577. Related: MUT-897, MUT-941, MUT-682, MUT-1578.
Wireframes: `wireframes.html` beside this file (A refined; portal desktop and 375 px, phone, first run; ar/en/he, light/dark, owner/accountant, online/offline).

Read before this: memory `account-vs-profile-navigation` (Model 2: You = the person, profile chip = the profile), `phone-nav-mut-1530-decisions` (chip in the phone top bar, More is a sheet), MUT-682 D1 (endonyms, order ar · he · en), ADR-077 as amended by MUT-682 (Hebrew device → Hebrew, everything else → Arabic). None of these is re-asked here.

---

## 0. Summary

- **Today language is hard to reach.** Portal: You island › **App** tab › Language, 3 clicks, and the reader has to know that "App" / «التطبيق» means preferences. Phone: avatar › Settings › Language › dialog, 4 taps. Neither surface uses the globe icon. The phone has no language control before sign-in.
- **Settings are split differently on the two surfaces.** The portal has four tabs (Account · Notifications · App · Help). The phone has an Account page with a Settings row under it, and inside that Plan · Notifications · Privacy · Language · Ways to log · About · Sign out. Plan, Your data, Receipts by email, Usage and Receipt AI each sit under a different name on each surface.
- **Proposal (A):** the avatar opens one list, **Settings home**, in the same order on both surfaces. Language is its first row: the globe icon (`language.svg`, already in both icon sets) and the three endonyms inline, «العربية · עברית · English». From any signed-in screen that is 2 taps: avatar, then the language. Under it come seven groups with the same names on portal and phone. Each setting lives in exactly one group. The same globe-and-endonyms control is on the first-run and sign-in screens of both surfaces.
- **No search.** The audit counts about 35 person-level settings in 7 groups. Search would add a field to a list that already fits on two screens.
- **Profile settings stay on the profile chip** (Model 2). Settings home holds only what belongs to the person.

---

## 1. Audit

Clicks and taps are counted from the profile home on the portal (`/p/:id`) and from Capture on the phone. Owner: **P** = the person (account or device), **Pr** = the profile.

### 1.1 Person settings

| Setting | Owner | Portal today | Clicks | Phone today | Taps | Proposed group (A) |
|---|---|---|---|---|---|---|
| **Language** | P (device; signed in, also `user.locale`) | You island › App › Preferences › segmented EN/AR/HE | 3 | Avatar › Settings › Language › dialog (endonyms) | 4 | **Language** (first row, inline): 2 / 2 |
| Language, signed out | device | `.hp-signin-top` on every auth, invite and share page (outside any landmark, MUT-941) | 1 | **none** (MUT-682 D2) | n/a | First-run and sign-in header: globe + endonyms |
| Change password | P | You › Account › drawer | 2 | Avatar › You card › Change password | 3 | Sign-in & security |
| Passkeys | P | You › Account | 2 | Avatar › You card › Passkeys | 3 | Sign-in & security |
| Two-step sign-in | P | You › Account | 2 | Avatar › You card | 3 | Sign-in & security |
| Phone number | P | You › Account | 2 | Avatar › You card › Phone | 3 | Sign-in & security |
| App Lock (passcode / biometric) | P (device) | n/a | n/a | Avatar › You card › App Lock | 3 | Sign-in & security (phone only) |
| Connected apps | P | You › Account | 2 | Avatar › You card | 3 | Sign-in & security |
| Connect Claude (`agent_access`) | P | You › Account | 2 | n/a | n/a | Sign-in & security (portal only) |
| Plan / billing | P | You › Account › Billing | 2 | Avatar › Settings › Plan | 3 | **Plan** |
| Accountant plan | P | (Billing) | 2 | Avatar › Settings › row | 3 | Plan |
| Notification permission | P (device) | n/a | n/a | Avatar › Settings › Notifications (top row) | 4 | Notifications (phone only) |
| Phone reminders (Accountant's date, Receipts to check, Bank texts, Quiet days, Customers past due, Logging streak) | P | You › Notifications | 3 | Avatar › Settings › Notifications | 4 | **Notifications** |
| Tips (More / Normal / Fewer / Off) | P | You › Notifications | 3 | same page | 4 | Notifications |
| Best time, Days off | P | n/a | n/a | same page | 4–5 | Notifications (phone only) |
| Email (Monthly summary, Accountant notices, Periods, Product news) | P | You › Notifications › Email | 3 | same page | 4 | Notifications |
| Accountant messages (mute per accountant) | P | You › Notifications | 3 | n/a | n/a | Notifications |
| Daily check-in (push / email, time, days) | P | You › Notifications | 3 | same page | 4–5 | Notifications |
| Unclaimed-account alerts (accountants) | P | n/a | n/a | Avatar › Settings › **Privacy** | 4 | **Notifications** (moved: it is a notification) |
| Share usage counts | P | You › **App** › Preferences | 3 | Avatar › Settings › Privacy | 4 | **Privacy & data** |
| Read receipts with AI (paid plans) | P | You › **App** › Preferences | 3 | Avatar › Settings › Privacy | 4 | Privacy & data |
| Download my records | P | You › Account › Your data | 2 | n/a (only per-profile "Download a period") | n/a | Privacy & data (portal) |
| Restore from file (signed out) | device | You › Account › Your data | 2 | n/a | n/a | Privacy & data (portal, signed out) |
| Receipts by email (address) | P | You › Account | 2 | Avatar › Settings › Ways to log | 4 | **Ways to log** |
| Shortcuts (widgets, Siri, "Talk to MTB3A") | P | n/a | n/a | Avatar › Settings › Ways to log › Shortcuts | 4 | Ways to log (phone only) |
| Get the phone app | n/a | You › App › More | 3 | n/a | n/a | Ways to log (portal only) |
| Malafat: suggestions switch and link | P | You › App › More | 3 | Settings › About › Malafat | 4 | Ways to log |
| Terms, privacy policy, version, update | n/a | You › App › More (terms only) | 3 | Avatar › Settings › About | 3 | **About** |
| Help, Ask, Your questions, Guides | P | You › Help | 2 | Avatar › Help | 2 | Help (a row, not a setting; MUT-1445 "?" stays the first door) |
| Get started steps | P | You › Get started (when steps exist) | 2 | Avatar › Get started hub | 1–2 | unchanged, above the groups while there are steps |
| Default profile | P | n/a (the chip opens the last profile) | n/a | Avatar › radio beside a profile card | 2 | unchanged: phone Profiles group (see Q7) |
| Sign out | P | You › Account › Sign out or close › Sign out | 3 | Avatar › Settings › Sign out or close › Sign out | 4 | **Sign out or close account**, the last row: 3 / 3 |
| Close my account | P | same › Close my account | 3+ | same | 4+ | same |
| Theme / appearance | none | **no control** (follows the system) | n/a | **no control** (`ThemeMode.system`) | n/a | unchanged: out of scope (no new settings). Theme icons exist but nothing uses them |
| Sessions / devices | none | none | n/a | none | n/a | n/a |

### 1.2 Profile settings (stay on the chip, Model 2)

| Setting | Portal today | Clicks | Phone today | Taps |
|---|---|---|---|---|
| Name, currency, type, time zone, bills due after | Chip › Manage profiles › profile | 3 | Chip › This profile › Details | 3 |
| Owners | Chip › Manage profiles › profile › Owners | 3 | Profile page › Owners | 3 |
| Sharing / accountant access | Chip › This profile › Share with your accountant | 2 | Profile page › Accountant access | 3 |
| Business details (MUT-1580/1578) | Chip › This profile | 2 | Invoicing › step 1 | 4 |
| Invoicing, incl. issues-elsewhere, numbering, document language, Tax Authority | Chip › This profile › Invoicing | 2–4 | Profile page › Invoicing | 3–4 |
| Accountant's schedule | Chip › This profile | 2 | n/a | n/a |
| Employees | Chip › This profile | 2 | Profile page | 3 |
| Categories | Chip › This profile (and Expenses link) | 2 | Profile page | 3 |
| Firm | Chip › This profile › Firm | 2 | n/a | n/a |
| Download a period | n/a | n/a | Profile page › Accountant access | 4 |

MUT-1577 does not move these. They are listed because the AC asks for every setting with its owner. Two oddities for a later ticket: "From your accountant" belongs to the person but sits under «This profile» on both surfaces, and the phone's Profiles group on the Account page has no portal twin.

### 1.3 Duplicates found (contextual doors, not second controls)

Each pair writes the same state. The new IA keeps the contextual door, because it is where the need shows up (principle 1, starts where they are), and gives every setting one **home** in Settings.

- Usage: the one-time ask and Privacy & data.
- Receipt AI: the receipt-review offer and Privacy & data.
- Receipts by email: the Receipts strip and Ways to log.
- Plan: lapse, trial and limit notices, and the Starter chip.
- Passkeys, two-step and App Lock: suggestion sheets.
- Mail: the public `/mail-off` page.
- Issues elsewhere: setup and Invoicing.
- Categories: the Expenses title link.

The only real duplicate is the phone's "Settings" row subtitle, "Plan · Notifications · Language". It disappears with that row.

**MUT-897 is obsolete.** `UserMenu` no longer exists anywhere in `src`: the You page replaced it in MUT-425 and MUT-1389. Recommend closing MUT-897 as fixed by those tickets. Its known axe violation should also be removed from `KNOWN_AXE_VIOLATIONS`, if it is still listed. I did not change its status.

### 1.4 Icons (checked in both sets)

| Need | Portal `assets/icons/source` | Phone `assets/icons/source` |
|---|---|---|
| Globe (language) | `language.svg` → `LanguageIcon` (globe with a meridian and the nuqta; unused today) | `language.svg` → `MLanguageIcon` (used on the Language row) |
| Settings | `settings.svg` → `SettingsIcon` (unused) | `MSettingsIcon` |
| Info (one-line explanation) | `info.svg` → `InfoIcon` (used) | `MInfoIcon` |
| Person / sign-in | `person.svg`, `lock.svg` | `MPersonIcon`, `MAccountIcon`, `MLockIcon` |
| Plan | `badge.svg` | `MBadgeIcon` |
| Privacy | **missing** | `privacy.svg` → `MPrivacyIcon` (shield) |
| Ways to log | `email-in.svg` | `MPinIcon` today; `email-in` exists |
| About | `info.svg` | `MInfoIcon` |
| Help | `help.svg` | `help` |
| Sign out | `logout.svg` | `MLogoutIcon` |
| Notifications | **none** | **none** (the phone uses `pending`, an hourglass) |

**The globe exists in both sets.** No Claude Design order is needed for it.

Two gaps:
- **Privacy:** port the phone's `privacy.svg` into the portal's source set. It is our own house-style icon, so this is not a new drawing.
- **Notifications:** needs a bell icon from Claude Design. Until it arrives, the group row is drawn without an icon. The phone drops today's `pending` hourglass from it, because an hourglass doesn't mean notifications, and a slot that doesn't fit stays empty rather than taking a stand-in (refined 2026-12-09, §19).

---

## 2. Research (how others place language and settings)

These notes come from product knowledge and were not re-verified on 2026-12-09.

| App | Where settings live | Language | Steal | Avoid |
|---|---|---|---|---|
| **Careem / Talabat** (Arabic-first super apps) | Account / Profile tab | A one-tap English ⇄ العربية row near the top of the Account tab; the app flips direction in place | Language as a top-level row in the person's tab, switching in place | Two-language toggles that don't scale to three |
| **Revolut** | Avatar (top start) → profile hub → Settings | Settings › Language, a list of endonyms | The avatar as the door to the person and their settings | 3+ levels of nesting before Language |
| **WhatsApp** | Settings tab (iOS), overflow ⋮ (Android) | Android: Settings › App language, each in its own script with a translation under it. iOS: system per-app language | Endonyms plus a quiet translation | Settings behind ⋮ (no one finds them) |
| **Notion** | Settings modal: left pane of groups, right pane of the group | My settings › Language & region | Two panes on desktop: groups at the start, the group's rows beside | Mixing workspace and personal settings in one modal (our person/profile split avoids this) |
| **Google account / Android Settings** | Gear or avatar; search at the top | A globe icon wherever language appears; endonyms | The **globe** as the universal "language" sign | Search over a short list; long single page of cards |
| **Wise** | Avatar → Settings | Signed out: globe + language in the header. Signed in: Settings › Language | Globe + endonym on signed-out pages, in the header landmark | n/a |
| **Bank Hapoalim / Bit / Wolt (Israel)** | Profile / More tab | Profile › Language: עברית · العربية · English | Hebrew and Arabic offered side by side, each in its own script | Language in a "More" bucket among unrelated items |

**Takeaways for MTB3A:**
- The avatar is the familiar door to the person (Revolut, Careem).
- Language belongs at the top of what the avatar opens (Careem, Talabat).
- The globe and endonyms are what someone recognises without reading the current language (Google, Wise, WhatsApp).
- Desktop uses two panes (Notion).
- No search at this size.

---

## 3. Information architecture (A; superseded in detail by §14)

### 3.1 Settings home

The avatar opens it: the You island on the portal, the AccountButton on Capture on the phone. The page title is «الإعدادات» / Settings / הגדרות. The person card at the top shows name and email; on the portal it already exists as `YouHeader`. Order, the same on both surfaces:

1. **Person card**: avatar, name, email. Not a button.
2. **Get started**, only while there are steps (unchanged).
3. **Language** «اللغة»: the globe icon, label, and the inline control «العربية · עברית · English» (MUT-682 order). The current language is selected. One press switches.
4. **Sign-in & security** «الدخول والأمان»: password, passkeys, two-step sign-in, phone, App Lock (phone), connected apps, Connect Claude (portal, when on).
5. **Plan** «الاشتراك»: the row shows the plan name as its value («الأعمال»); inside, billing and the accountant plan.
6. **Notifications** «الإشعارات»: on the phone, the permission row first; then phone reminders, tips, best time and days off (phone), email, accountant messages, daily check-in, and unclaimed-account alerts (moved from Privacy).
7. **Privacy & data** «الخصوصية والبيانات»: share usage counts, read receipts with AI (paid), download my records (portal), restore from file (portal, signed out).
8. **Ways to log** «طرق التسجيل»: receipts by email, shortcuts (phone), get the phone app (portal), Malafat.
9. **About** «حول MTB3A»: terms, privacy policy, version, update.
10. **Help** «مساعدة» (a door, not a group of settings).
11. **Sign out or close account** «الخروج أو إغلاق الحساب»: set apart, last.

### 3.2 Layout per surface

- **Portal desktop (≥ 1024 px):** two panes in `<main>`, under the floating chrome.
  - Start pane, 320 px: the person card, Language, then the group rows.
  - End pane: the open group's rows, the same `hp-you-row` and `hp-you-box` used today.
  - The open group is a route, `/p/:id/you/<group>`, so the island's `back` and `from` keep working (`youRoutes.ts`). The default group is Sign-in & security.
  - The Account / Notifications / App / Help tabs are removed.
- **Portal under 760 px:** one column. The list is the page, and a group opens as its own route with a back chevron.
- **Phone:** the Account page is Settings home. The "Settings" row and its page are removed, saving one level. Each group is a pushed page.
  - The Account shell's pill tabs (Account · Reports · Client books) stay, with Account renamed «الإعدادات» / Settings.
  - The phone's Profiles group (profile cards and the default radio) stays on this page after Ways to log, until Q7 is answered.
- **iPad:** two panes, like the portal.

### 3.3 Names: same keys, same words on both surfaces

| id | ar | en | he |
|---|---|---|---|
| settings | الإعدادات | Settings | הגדרות |
| language | اللغة | Language | שפה |
| security | الدخول والأمان | Sign-in & security | כניסה ואבטחה |
| plan | الاشتراك | Plan | מינוי |
| notifications | الإشعارات | Notifications | התראות |
| privacy | الخصوصية والبيانات | Privacy & data | פרטיות ונתונים |
| ways | طرق التسجيل | Ways to log | דרכים לרישום |
| about | حول MTB3A | About MTB3A | אודות MTB3A |
| help | مساعدة | Help | עזרה |
| end | الخروج أو إغلاق الحساب | Sign out or close account | יציאה או סגירת החשבון |

Endonyms are fixed strings, never translated: **العربية · עברית · English**. When Hebrew is off (`HEBREW_UI=false`), the control shows only **العربية · English**, still as endonyms. Today the phone falls back to translated names («الإنجليزية»), and that changes.

---

## 4. Journey

- **First time, wrong language.** Mona reads English. On the welcome / sign-in screen she sees a globe at the top with «العربية · עברית · English» and taps English. Signed out this is 1 tap on both surfaces; today the phone has no control here.
- **Wrong language noticed after sign-in** (the watched user). Anywhere in the portal: the avatar, then «English» at the top of Settings, 2 clicks. The page flips to LTR, and she stays on Settings with the language row where it was. On the phone: the avatar, then English, 2 taps.
- **Hundredth time.** Settings is "the avatar". Notifications sit where both surfaces put them. Nothing in the chrome is added for a choice made once.

---

## 5. Flows

### F1 Change language, signed in

1. Avatar → Settings home (portal: page route; phone: push).
2. Press an endonym:
   - It responds on press (`.press`).
   - The interface switches at once, with no confirm.
   - The direction flips with a 200 ms cross-fade of `<main>`; under reduced motion it is instant.
   - Scroll position and focus stay on the language control, now on the new language's segment.
   - The person can undo at once with the previous endonym, right there.
3. Saved on the device (`mutaba3a-portal-language` plus the chosen flag, ADR-077 2a). Signed in, also `user.locale`, as today.
   - Offline: the device choice holds and the account save retries quietly when the device is back online.
   - The account save fails: no message, because the device choice already works. Retry on the next start.
4. Event `language_changed {from, to, source: settings}`.

### F2 Change language, signed out / first run

1. On the portal's AuthLayout, Welcome, TwoPanelLayout, ShareLink and TermsUpdate, and on the phone's welcome, sign-in and sign-up screens: a `<header>` holds the globe and the endonym control. This fixes MUT-941, because the control is now inside a landmark.
2. Press: as F1. Saved on the device only. At sign-in, a choice made here wins over the account locale (it already does on the portal: a chosen language beats the `/v1/me` hint).
3. `language_changed {source: first_run}`.

### F3 Open a group

Press a group row (portal: the end pane changes, or a route on narrow screens; phone: a push from the row). `settings_opened {group, surface}`.

### F4 One-line explanation

On a switch whose effect is not obvious, an `InfoIcon` sits at the row's inline end: 44 px target, apart from the switch, `aria-expanded`. This is the MUT-1578 pattern.
- Press opens one line under the row (height + opacity, about 200 ms, no overshoot; cross-fade under reduced motion). Press again closes it.
- `setting_info_opened {setting}`.

Rows that get it:
- Share usage counts
- Read receipts with AI
- Unclaimed-account alerts
- Tips
- Quiet days

### F5 Edges

| Case | Behaviour |
|---|---|
| Signed-out local mode (portal) | Settings home shows Language, Privacy & data (Restore, Download), About and Help. No Sign-in, Plan, Notifications or Ways to log. |
| Plan-gated rows | Hidden, not disabled (ticket guardrail): Receipt AI on Starter, Employees, Connect Claude. |
| Accountant with client books | The same groups; unclaimed-account alerts appear in Notifications. |
| Hebrew off | Two endonyms. |
| A deep link to an old path (`/you/app`, `/you/account`, `/capture/account/settings`) | Redirect to the group that now holds its first row (`/you/app` → Settings home with Language in view; `/you/account` → Sign-in & security; `/you/notifications` → Notifications). |
| Second device | The language is per device, seeded from the account locale until the person chooses on that device (today's rule, unchanged). |

---

## 6. State inventory

| Surface | States |
|---|---|
| Settings home | loaded; Get started present or absent; signed out (local) subset; Hebrew off (two endonyms); Starter (Plan row value «البداية», Receipt AI hidden); offline (language works, everything else reads from cache, and a row that needs the network says «غير متصل» on press) |
| Language control | idle; pressed; switching (cross-fade); saved; account save pending (offline, invisible); reduced motion |
| Group pane / page | loading (row skeletons); loaded; error (banner at the top, "Couldn't load. Try again"); a switch saving (busy on the switch); save failed (switch returns, field-level line «تعذّر الحفظ. حاول مجددًا.») |
| Info line | closed; open; open on a narrow screen (the line wraps; no truncation) |
| First-run header | default; chosen; RTL and LTR |

---

## 7. Copy deck (draft until Basel or a native reviewer approves; Arabic through `arabic-copy-pass`)

| key | ar | en | he |
|---|---|---|---|
| settings.title | الإعدادات | Settings | הגדרות |
| settings.language | اللغة | Language | שפה |
| settings.group.security | الدخول والأمان | Sign-in & security | כניסה ואבטחה |
| settings.group.plan | الاشتراك | Plan | מינוי |
| settings.group.notifications | الإشعارات | Notifications | התראות |
| settings.group.privacy | الخصوصية والبيانات | Privacy & data | פרטיות ונתונים |
| settings.group.ways | طرق التسجيل | Ways to log | דרכים לרישום |
| settings.group.about | حول MTB3A | About MTB3A | אודות MTB3A |
| settings.help | مساعدة | Help | עזרה |
| settings.end | الخروج أو إغلاق الحساب | Sign out or close account | יציאה או סגירת החשבון |
| settings.info.a11y | ما معنى هذا؟ | What does this mean? | מה זה אומר? |
| settings.info.usage | أعداد مجهولة عمّا تستخدمه، بلا أسماء ولا مبالغ. | Anonymous counts of what you use. No names or amounts. | ספירות אנונימיות של מה שאתה משתמש בו, בלי שמות או סכומים. |
| settings.info.receiptAi | حين تفوت القراءةَ العادية خانةٌ، يكملها الذكاء الاصطناعي. | When the normal reading misses a field, AI fills it. | כשהקריאה הרגילה מפספסת שדה, הבינה המלאכותית משלימה אותו. |
| settings.info.unclaimed | تنبيه حين لا يفعّل زبونك حسابه. | An alert when a client hasn't claimed their account. | התראה כשלקוח לא הפעיל את החשבון שלו. |
| settings.info.tips | عدد النصائح التي تظهر لك. | How many tips you see. | כמה טיפים יוצגו לך. |
| settings.info.quietDays | تذكير بعد أيام لم تسجّل فيها شيئًا. | A nudge after days with nothing logged. | תזכורת אחרי ימים בלי רישום. |
| settings.offline | غير متصل | Offline | אין חיבור |
| settings.saveFailed | تعذّر الحفظ. حاول مجددًا. | Couldn't save. Try again. | השמירה נכשלה. נסה שוב. |
| language.endonym (fixed strings, never translated, same in every UI language) | العربية | English | עברית |

The control's accessible name is "Language" in the current language, followed by each option's endonym with `lang` set (`lang="ar"`, `lang="he"`, `lang="en"`), so a screen reader speaks each option in its own voice.

**Builder:** confirm the meaning of `quietDays` and `unclaimed` against their tickets before using these lines. The behaviour is my reading of the labels.

---

## 8. Analytics (add to `docs/analytics/events.json` first; they serve the phone too)

- **`language_changed`** (exists, portal only, `{to}`):
  - Add emitters `ios` and `android`.
  - Add `from: ar|en|he` and `source: settings|first_run`. In B, also `chrome`.
  - It is not sent for a default.
- **`settings_opened`** (new): `{group: home|security|plan|notifications|privacy|ways|about, surface: portal|ios|android}`. `home` is "the language switch opened" in A, because the control has no separate open step. That is why there is no `language_switch_opened` event in A. In B the globe popover sends `language_switch_opened {source: chrome}`.
- **`setting_info_opened`** (new): `{setting: usage|receipt_ai|unclaimed|tips|quiet_days|issues_elsewhere}`. It shares the shape of MUT-1578's `issues_elsewhere_info_opened`. Recommendation: fold that event into this one, so the planner settles it once.

**Limit:** usage analytics are opt-in. A person stuck in the wrong language has probably not opted in, so these events can't measure the problem MUT-1577 fixes. The 3–5 person usability check in the AC is the real measure.

---

## 9. QA scenarios (release-QA)

### Portal

| Where | id | Steps and outcome |
|---|---|---|
| `qa/features/portal/you.yaml` | `settings-language-two-clicks` | From Expenses: the island, then «English». The page is LTR in English, still on Settings, and the language row is focused. Reload: still English. Back to Expenses: English. |
| | `settings-groups` | Settings home shows the 7 group rows in order. Each opens its pane. `/you/app` redirects to Settings home. |
| | `settings-info-line` | Privacy & data › the (i) on Share usage counts shows one line; pressed again, it closes. |
| | `settings-hebrew-rtl` | Choose עברית: RTL, Hebrew labels, the endonyms unchanged. |
| | `settings-local-mode` | Signed out: Language, Privacy & data, About and Help only. |
| `qa/features/portal-selfservice/signin.yaml` | `signin-language-header` | Sign-in shows the globe and endonyms in the header. Choose English, sign in: English. axe shows no `region` rule (MUT-941 list empty). |

### Phone (mutaba3a-flutter release-qa)

| id | Steps and outcome |
|---|---|
| `language-two-taps` | Capture: the avatar, then English. The app is LTR in English, and Settings is still open. |
| `first-run-language` | Fresh install, sign-in screen: the globe, then English. The sign-in is in English. |
| `settings-groups` | The groups appear in order. Notifications holds Unclaimed-account alerts for an accountant. |
| `settings-info-line` | The (i) on Read receipts with AI shows one line. |
| `hebrew-off-endonyms` | With `HEBREW_UI=false`: «العربية · English». |

### Not automatable

The usability check (3–5 non-Arabic readers, unaided) is run by Basel or a tester on the build behind the flag. Record whether each person found the control, how many taps it took and how long.

---

## 10. Decisions (principle named)

| # | Decision | Principle / example |
|---|---|---|
| D1 | The language control sits inline as the first row of what the avatar opens. No new chrome object. | Calm (5) and Purpose: a choice made once a year doesn't earn permanent chrome; Careem and Talabat |
| D2 | Globe (`language.svg`) plus endonyms, in MUT-682 order | Findable without reading (8, 9); Google, Wise |
| D3 | One Settings home, the same ten rows on both surfaces; the phone's "Settings" level is removed | Familiarity / consistency; fewest decisions (3) |
| D4 | Profile settings stay on the chip | Model 2 (Basel, 2026-12-07) |
| D5 | Switching is instant with a cross-fade, no confirm; the previous endonym is the undo | Agency, undo over "are you sure" (3); respond on press |
| D6 | Unclaimed-account alerts move to Notifications; Usage and Receipt AI move to Privacy & data on both surfaces | One topic, one group |
| D7 | No settings search | Simplicity: about 35 rows in 7 groups |
| D8 | Desktop uses two panes, not a stretched phone list | Flexibility; Notion and macOS System Settings |
| D9 | The (i) one-liner pattern is shared with MUT-1578 | One pattern, not two |
| D10 | The first-run / sign-in header carries the same control on both surfaces | Starts where they are (1) |

---

## 11. Open product questions (answered 2026-12-09: all as recommended; Q1 yes on both surfaces; Q3 = A)

| # | Question | Recommended |
|---|---|---|
| Q1 | Language control on the first-run screen? | **Yes, on both surfaces.** The portal already has it; it becomes globe + endonyms inside a header landmark (closes MUT-941). The phone adds it to welcome, sign-in and sign-up. This overrides MUT-682 D2 ("no signed-out picker on the phone"), so it needs Basel's yes. |
| Q2 | Should the device language replace the Arabic-first rule (ADR-077)? | **No.** Keep ADR-077 as MUT-682 amended it: a Hebrew device or browser opens in Hebrew, everything else in Arabic, and a person's own choice wins. The visible globe on first run fixes the wrong-default case without an ADR override. |
| Q3 | Pick A, B or C? | **A.** |
| Q4 | Rename the phone's Account tab to «الإعدادات» / Settings? | **Yes**, so both surfaces say Settings. The portal island keeps its avatar, with the accessible name «الإعدادات» instead of «أنت». |
| Q5 | Remove the portal's Account · Notifications · App · Help tabs in favour of the list + pane? | **Yes** (part of A). Old paths redirect. |
| Q6 | Fold MUT-1578's `issues_elsewhere_info_opened` into `setting_info_opened`? | **Yes**, one event for one pattern. If MUT-1578 merges first, keep its event and alias it. |
| Q7 | The phone's Profiles group on the Account page has no portal twin (profiles live on the chip). Align now? | **Not in MUT-1577.** File a follow-up under MUT-1404 to decide whether the phone's profile cards move to the chip sheet, as on the portal. |
| Q8 | Close MUT-897 as obsolete (`UserMenu` is gone)? | **Yes**, after the axe known list is checked. |
| Q9 | A theme control (light / dark / system)? | **No.** Out of scope (no new settings); both surfaces follow the system. |

---

## 12. Alternatives (see the wireframes)

- **A: Settings is the avatar (recommended).** The avatar opens one Settings list. Language is its first row, with globe and endonyms inline. On desktop: groups at the start, the open group beside them. 2 taps to language. Learns from Careem, Talabat, Revolut and Notion.
  - Best at: calm, Model 2 intact, no new chrome, the same shape on both surfaces.
  - Costs: the person has to think "avatar". This is mitigated by the globe on first run, and checked by the usability AC.
- **B: Globe in the chrome.** A globe button sits next to the avatar everywhere (portal floating chrome; phone Capture top bar) and opens a small endonym popover. Settings home is the same grouped list, without the language row. 2 taps. Learns from Wise and Google.
  - Best at: findable with zero reading from any screen.
  - Costs: a permanent object for a once-a-year choice. It crowds the phone top bar (avatar, streak, Starter chip, profile chip, globe). It also creates a second place for language if Settings keeps a row.
- **C: Settings as its own place, with search.** A gear handle (`settings.svg`) sits beside the avatar. Settings is one long page of cards with every switch inline and a search field on top; the language card comes first. The avatar keeps the person card, Help and Sign out. 2 taps to language. Learns from Google account and Android Settings.
  - Best at: seeing everything on one page.
  - Costs: a third handle, which breaks Model 2's two handles (Basel's decision). Search is overhead at this size. The long page is heavy on the phone.

**Fallback:** if A's usability check fails (someone doesn't find the avatar), A plus B's chrome globe is a small add-on. The globe's popover reuses the same control, and it could show only until the person has chosen a language once.

## 13. apple-design notes (for the build)

- **Response:** endonym segments and group rows highlight on press (`.press`).
- **Spatial consistency:** on the phone a group page pushes from its row and pops back to it. On desktop the end pane cross-fades and does not slide, because there is no spatial origin.
- **Direction flip:** cross-fade `<main>` over 200 ms and never animate a mirror. Reduced motion makes it instant.
- **Materials:** the floating chrome is unchanged. Panes use `--surface`, groups `hp-you-box`.
- **Haptics (phone):** `selectionClick` on the language change, fired on the same frame as the switch. Nothing else.
- **Accessibility:**
  - The language control is a radio group (`role="radiogroup"`, arrow keys), each option with its own `lang`.
  - 44 px targets.
  - Dynamic Type: the endonyms wrap onto two lines on the phone at the largest sizes rather than truncate.

---

# Refinement after the pick (A, 2026-12-09)

## 14. Final IA (A)

### 14.1 Settings home: the same rows in the same order on both surfaces

The avatar opens it: the You island on the portal, the avatar on Capture on the phone. Its accessible name is «الإعدادات» / Settings / הגדרות.

| # | Row | What it holds | Portal | Phone |
|---|---|---|---|---|
| 1 | Person card | avatar, name, email. Not a button | ✓ | ✓ (today it opens Sign-in & security; it stops being a door) |
| 2 | **Language** | globe + «العربية · עברית · English», inline | ✓ | ✓ |
| 3 | Get started | only while there are steps (MUT-676) | ✓ | ✓ |
| 4 | **Sign-in & security** | password, passkeys, two-step sign-in, phone number, connected apps, Connect Claude (portal, when `agent_access`), App Lock (phone) | pane | page |
| 5 | **Plan** (value: plan name) | plan and billing, accountant plan | pane (the plan rows; Billing opens `?billing`) | opens the billing screen directly; the Accountant plan row moves into it |
| 6 | **Notifications** | permission (phone), phone reminders (Accountant's date, Receipts to check, Bank texts, Quiet days, Customers past due, Logging streak), Tips, Best time and Days off (phone), Email (Monthly summary, Accountant notices, Periods, Product news), Accountant messages (portal), Daily check-in, Unclaimed-account alerts (accountants with client books, phone) | pane | page |
| 7 | **Privacy & data** | Share usage counts, Read receipts with AI (paid), Download my records (portal), Restore from file (portal, signed out) | pane | page |
| 8 | **Ways to log** | Receipts by email, Shortcuts (phone), Get the phone app (portal), Malafat (switch and link) | pane | page |
| 9 | **About MTB3A** | Terms, Privacy policy, Version, Update | pane | page |
| 10 | Help | Ask, Your questions, Guides (unchanged content) | pane | page |
| 11 | Sign out or close account | Sign out, Close my account (unchanged second screen) | pane | page |

- **Portal desktop (≥ 760 px):** rows 1–3 and the group list on the start pane, and the open group on the end pane. The default group is Sign-in & security.
- **Portal under 760 px:** the list is the page, and a group opens as its own route with a back link «الإعدادات».
- **Phone:** the Account shell's first tab is renamed Settings. Its pill tabs become Settings · Reports (· Client books).
- **Phone Profiles group:** stays after row 9 on the phone only, unchanged, until the Q7 follow-up.
- **Profile settings:** stay on the profile chip (Model 2), and the profile chip is hidden on Settings routes, as on the You pages today.

### 14.2 One-line explanations ((i), the MUT-1578 pattern)

The (i) appears on these rows:
- Share usage counts
- Read receipts with AI
- Tips
- Quiet days
- Unclaimed-account alerts

The copy is in §7.

## 15. Routes and redirects

### 15.1 Portal (`src/hosted/router.tsx`, `src/hosted/shell/youRoutes.ts`)

New routes:
- `/p/$profileId/settings` and `/settings` (signed out, or a person without a profile). On desktop they show the default pane; under 760 px, the list.
- `/p/$profileId/settings/$group` and `/settings/$group`, where `group` ∈ `security | plan | notifications | privacy | ways | about | help | get-started | end`.
- The `from` and `back` search keys carry over unchanged (MUT-426 D7).

Each redirect replaces the history entry and keeps the search:

| Old | New |
|---|---|
| `/p/:id/you/account`, `/you/account` | `/p/:id/settings/security`, `/settings/security` |
| `/p/:id/you/account/end`, `/you/account/end` | `…/settings/end` |
| `/p/:id/you/notifications`, `/you/notifications` | `…/settings/notifications` |
| `/p/:id/you/app`, `/you/app` | `…/settings` (Language in view) |
| `/p/:id/you/help`, `/you/help` | `…/settings/help` |
| `/p/:id/you/get-started`, `/you/get-started` | `…/settings/get-started` (→ `…/settings` when there are no steps) |

Unchanged:
- `/p/:id/you` and `/you/profiles` still open the chip sheet (MUT-1389).
- The profile pages `/p/:id/you/sharing|invoicing|employees` keep their paths. Today the island stays lit on them, although they belong to the chip; moving them under `/p/:id/…` goes to a follow-up under MUT-1404.
- `/operator/you` is unchanged.
- Every drawer URL key works over the Settings pages as before: `?changePassword`, `?passkeys`, `?twoFactor`, `?phone`, `?billing[&step]`, `?yourData`, `?emailReceipts`, `?connectClaude`, `?connectedApps`, `?closeAccount`, `?ask`, `?thread`, `?guide`.
- Server mail links: grepping `server/` found no links to the old You tabs, so no template changes.

### 15.2 Phone (`lib/presentation/routes/app_router.dart`, `AppRoutes`)

Settings home stays at `/capture/account` (the path is kept, the title changes). Group routes:

| Group | Route |
|---|---|
| Sign-in & security | `/capture/account/security` (exists) |
| Plan | `/capture/account/billing` (exists) |
| Notifications | `/capture/account/notifications` (**new**; hosts today's reminders screen) |
| Privacy & data | `/capture/account/privacy` (exists) |
| Ways to log | `/capture/account/ways` (exists) |
| About MTB3A | `/capture/account/about` (exists) |
| Help | `/capture/account/help` (exists) |
| Sign out or close account | `/capture/account/end` (exists) |

| Old | New |
|---|---|
| `/capture/settings` (today → `/capture/account/settings`) | `/capture/account` |
| `/capture/account/settings` | `/capture/account` |
| `/capture/account/settings/password` | `/capture/account/security/password` |
| `/capture/account/settings/passkeys` | `/capture/account/security/passkeys` |
| `/capture/account/settings/two-step` | `/capture/account/security/two-step` |
| `/capture/account/settings/connected-apps` | `/capture/account/security/connected-apps` |
| `/capture/account/settings/reminders` | `/capture/account/notifications` (push and email deep links land here) |
| `/capture/account/settings/shortcuts`, `…/shortcuts/talk` | `/capture/account/ways/shortcuts`, `…/ways/shortcuts/talk` |
| `/capture/account/settings/categories` | the current profile's Categories page (a profile setting; the route keeps working) |

**Builder:** grep for the old paths in the iOS and Android native code too: widgets, Siri and App Intents, quick actions, and notification payloads. Keep a redirect for every hit.

## 16. Changes since the pick

Rows marked **alters** differ from the A frames Basel saw.

| # | Change | Alters? |
|---|---|---|
| C1 | The profile chip is hidden on the desktop Settings page; the A frame showed it. This matches the existing You-page rule (DESIGN.md: "hidden on the You pages"). | **alters** (small) |
| C2 | Unclaimed-account alerts appear only for accountants with client books; the A frame showed them to an owner. | **alters** (correctness) |
| C3 | On the phone, Plan opens the billing screen directly (the Accountant plan row moves into it). The A frame opened a three-row Plan page. The portal keeps the pane. | **alters** (one level fewer on the phone) |
| C4 | The portal at 375 px: the list is the page, and a group opens with a back link. | no (not shown before; wireframe toggle added) |
| C5 | Language sits above Get started, so the steps card never pushes it down. | no (Get started wasn't in the frames) |
| C6 | After a language press, focus lands on the chosen option; the arrow keys move inside the control and follow the visual direction (RTL or LTR). | no |
| C7 | The phone's person card is no longer a button (today it opens Sign-in & security). | no |
| C8 | The Help row opens in the pane on desktop. | no |
| C9 | The phone group page's back link reads «الإعدادات». | no |

## 17. apple-design pass (A)

| Finding | Principle | Resolution |
|---|---|---|
| Language, group rows and (i) highlight on release in today's code | Response (§1) | `.press` (`:active` scale .97, 100 ms) on every control; the phone uses `InkWell` press state |
| The direction flip could read as a jump | Spatial consistency, reduced motion (§7, §14) | Cross-fade `<main>` for 200 ms, never a mirror animation; scroll position kept; instant under `prefers-reduced-motion` |
| After switching, the person must find the control again to undo | Agency: undo over confirm | Focus and the selection stay on the control; the previous language is one press away; no toast |
| Saving the language server-side can fail | Feedback (four kinds), Calm | The device choice is the status; the account save retries silently; no error, because nothing failed for the person |
| A group page needs to say where you are | Wayfinding | Desktop: the selected row uses the Selected role (`--accent-subtle` / `--on-accent-subtle`) and the pane heading is the group name. Narrow and phone: the back link names «الإعدادات» |
| Push and pop | Spatial consistency, interruptibility | Phone: a native page route from the row, swipe back interruptible. Portal narrow: the route enters from the inline end and leaves the same way. Desktop pane: 150 ms opacity, no slide (no spatial origin) |
| Haptics | Causality, harmony, utility (§13) | Phone: `HapticFeedback.selectionClick()` on the same frame as the language change; nowhere else in Settings |
| Endonyms in one font look foreign | Typography | Each endonym in its own face: Thmanyah Sans (Arabic, English), IBM Plex Sans Hebrew (Hebrew), `--text-body`; the selected one is semibold |
| Large text | Accessibility, Dynamic Type | The control wraps under the label; it never truncates; 44 px targets |
| Screen readers | Accessibility | `role="radiogroup"` named «اللغة» / Language; each option `role="radio"` with `lang`; roving tabindex; arrows move and select. Flutter: `Semantics(inMutuallyExclusiveGroup: true, selected: …)` |
| A globe in the chrome was considered | Purpose, Calm | Not added (A). If the usability check fails, B's globe is the fallback (§12) |
| Sign out next to everyday rows | Grouping | Its own box, last, after Help |

## 18. ADR draft (goes into `.claude/DECISIONS.md` with the first ticket that merges)

**Number:** ADR-490 and ADR-492 are already used in unmerged worktrees (cheques MUT-1443; line of business MUT-1414 / MUT-1416). ADR-491 looks free, but it sits between them. Take the next free number at merge (likely ADR-493), written below as ADR-49x.

```
## ADR-49x: Settings is one list behind the avatar on the portal and the phone, language first; the phone gets a language control before sign-in (MUT-1577, epic MUT-1404; overrides MUT-682 ux D2; amends the You page of MUT-425/MUT-1389), 2026-12-09

**Status:** Accepted (Basel, 2026-12-09, wireframe A, "take all recommendations").

**Override log:**
- **What changes:** MUT-682 ux decision D2 (`.claude/designs/mut-682/ux.md` §Decisions, D2:
  "No new signed-out picker on the phone; declare `he` for iOS/Android per-app language instead";
  also its surface table: "We do not add a signed-out picker to the phone"). D2 lives only in
  that design doc; ADR-376 is silent on pickers, so no ADR text is replaced.
- **Why:** a watched user could not find how to leave Arabic. A person in the wrong language
  can't read the labels that lead to the fix, and the OS per-app setting is invisible to most people.
- **What replaces it:** the phone's welcome, sign-in and sign-up screens carry the same control
  as the portal's sign-in header: the globe (`language.svg`) and the endonyms «العربية · עברית ·
  English» (MUT-682 D1 order) inside the screen's header. The per-app language declaration for
  iOS and Android stays.
- **Date / who:** 2026-12-09, Basel.

**Decision:**
1. One Settings home on both surfaces, opened by the avatar (portal You island, phone Capture
   avatar), accessible name «الإعدادات» / Settings / הגדרות. Order: person card · Language ·
   Get started (when there are steps) · Sign-in & security · Plan · Notifications · Privacy & data ·
   Ways to log · About MTB3A · Help · Sign out or close account. Each person-level setting has
   exactly one home in it; contextual doors (prompts, offers, strips) stay and write the same state.
2. Profile settings stay on the profile chip (ADR-472, Model 2); the chip is hidden on Settings.
3. Language is an inline radio group of endonyms with the globe, never translated names, two
   options when the Hebrew build flag is off (ADR-376 §3). A press switches at once; no confirm.
4. Language resolution is unchanged (ADR-077 as amended by ADR-376 §2). A choice made before sign-in
   is an explicit device choice, so it wins over the account locale; signed in, a choice also sets
   the account locale (ADR-376 §8).
5. Portal: the You tabs (Account · Notifications · App · Help) become `/…/settings[/<group>]`
   (list + pane at ≥ 760 px, list then page below); old paths redirect. Phone: the Settings level
   under Account is removed; `/capture/account` is Settings home; old paths redirect.
6. Unclaimed-account alerts move from Privacy to Notifications (phone).
7. A switch whose effect is not obvious carries the (i) one-line pattern of MUT-1578.

**Consequences:** the sign-in header control sits in a landmark (closes MUT-941). MUT-897 is
obsolete (`UserMenu` is gone). Events: `language_changed` gains phone emitters, `from` and
`source`; new `settings_opened` and `setting_info_opened`. No server change.
```

## 19. Ticket split (children of MUT-1404; MUT-1577 stays the story they close)

### T1: Portal Settings, one list behind the You island, language first

- **Repo:** mini-crm.
- **Build:** sonnet.
- **Size:** **M**.
- **Flag:** none (a layout move with redirects). If wanted, ride `VITE_HEBREW_UI` for the third endonym, as today.
- **Depends on:** nothing. **Blocks:** T2 (events.json), T3.

**Files**
- **Routes and shell:**
  - `src/hosted/shell/youRoutes.ts`: `SETTINGS_GROUPS`, `settingsPath`, `legacyYouRedirect`, `isSettingsPath`.
  - `src/hosted/router.tsx`: the new routes and the redirects in §15.1.
  - `src/hosted/shell/YouIsland.tsx`: its target and accessible name.
  - `src/hosted/shell/HostedShell.tsx`: the chip is hidden on Settings.
- **Pages:**
  - `src/hosted/pages/you/YouPage.tsx` is replaced by `src/hosted/pages/settings/SettingsPage.tsx`: the list, the pane, and the narrow route.
  - Group panes are made from the current `YouAccount.tsx`, `YouNotifications.tsx`, `YouApp.tsx`, `YouHelp.tsx`, `YouEnd.tsx` and `YouGetStarted.tsx`.
- **Components:**
  - `src/hosted/components/Brand.tsx`: `LanguageSwitch` becomes `LanguageControl` (`LanguageIcon` + endonyms, radiogroup, roving tabindex).
  - `src/hosted/components/YouRows.tsx`: reuse MUT-1578's info-row component if it has merged; otherwise build it here and MUT-1578 reuses it.
  - Add the (i) to `UsageSwitchRow.tsx`, `ReceiptAiSwitchRow.tsx` and `PhoneRemindersGroup.tsx` (Tips, Quiet days).
- **Icons:** `assets/icons/source/privacy.svg`, copied from the phone set, plus the generated component.
- **Other:**
  - `src/i18n/locales/{ar,en,he}.json`.
  - `docs/analytics/events.json`, plus its contract bump.
  - `qa/support/axe.ts`: remove MUT-897's entry if it is listed.
  - The `.claude` knowledge files.

**Acceptance criteria**
1. From any signed-in page, the You island (accessible name «الإعدادات» / Settings / הגדרות) opens Settings. Pressing it again on Settings returns to the page it came from (the `back` key).
2. The start pane order is exactly §14.1. On desktop, the end pane shows the open group; the default is Sign-in & security. Under 760 px the list is the page, and a group opens with a back link «الإعدادات».
3. **Language row:**
   - The globe and the endonyms appear in the order العربية · עברית · English; only two show when Hebrew is off.
   - The row is a radio group with `lang` on each option, the arrow keys follow the visual direction, and every target is 44 px.
   - A press switches the language at once, with a 200 ms cross-fade (instant under reduced motion). Focus and scroll stay on the control.
   - The choice is saved with the chosen flag, and signed in it also sets the account locale. When offline, or when the account save fails, nothing is shown and the save retries.
4. Every person setting from the §1.1 audit appears exactly once, in the group §14.1 names. A unit test lists the rows per group.
5. The (i) on Share usage counts, Read receipts with AI, Tips and Quiet days follows MUT-1578's pattern: 44 px, separate from the switch, `aria-expanded`, height and opacity over about 200 ms, and a cross-fade under reduced motion.
6. Every old path in §15.1 redirects with its search kept, and every drawer URL key still opens over Settings.
7. The profile chip is hidden on Settings routes.
8. Signed-out local mode shows only Language, Privacy & data (Download, Restore), About and Help. Plan-gated rows are hidden, not disabled.
9. **Events, added to events.json first:**
   - `language_changed {to, from, source: settings}`
   - `settings_opened {group, surface: portal}`
   - `setting_info_opened {setting}`
10. The page works in ar, en and he, RTL and LTR, light and dark, with no overflow at 375 px, and axe passes. The copy has gone through `arabic-copy-pass` and is a draft until approved.

**QA:** `qa/features/portal/settings.yaml` with `settings-language-two-clicks`, `settings-groups`, `settings-legacy-redirects`, `settings-info-line`, `settings-hebrew-rtl`, `settings-local-mode`, `settings-narrow`. Specs go in `qa/specs/portal/settings.spec.ts`. The old `you.yaml` entries are remapped.

### T2: Phone Settings, the Account tab becomes Settings, language first

- **Repo:** mutaba3a-flutter (`mutaba3a/`).
- **Build:** sonnet.
- **Size:** **M**.
- **Depends on:** T1's events.json merge (the phone's events need mini-crm first). **Blocks:** T3 (phone).

**Files**
- **Screens:**
  - `lib/presentation/screens/account/account_screen.dart` becomes Settings home, in the §14.1 order.
  - `account_tab_bar.dart` gets the label Settings.
  - `account_shell_screen.dart`.
  - `screens/settings/settings_screen.dart` is removed, and its `_LanguageTile` becomes `lib/presentation/widgets/language_control.dart` (`MLanguageIcon`, endonyms, mutually-exclusive semantics, `selectionClick`).
- **Groups:**
  - `settings/settings_tiles.dart`: `DeskAlertsTile` moves to Notifications; `UsageTile` gets the (i).
  - `settings/receipt_ai_tile.dart`: the (i).
  - `settings/reminders_settings_screen.dart`: served at `/capture/account/notifications`, with the (i) on Tips and Quiet days.
  - `account/account_security_screen.dart`: reached from its row; the person card is no longer a button.
  - `billing/billing_screen.dart`: hosts the Accountant plan row.
- **Routes:** `lib/presentation/routes/app_router.dart`, with the redirects in §15.2. Grep native deep links (widgets, App Intents, quick actions, notification payloads) for the old paths.
- **Copy:** `lib/presentation/l10n/app_{ar,en,he}.arb`.

**Acceptance criteria**
1. From Capture, the avatar and then a language is 2 taps. The page switches in place, stays on Settings, and keeps its scroll position.
2. **Language control:**
   - The endonyms always appear, with no translated names, including the two-option case when `HEBREW_UI` is off.
   - VoiceOver and TalkBack read a radio group with each option in its own language.
   - At the largest Dynamic Type size the control wraps rather than truncating.
   - `selectionClick` fires on the same frame as the switch.
3. The Settings home order is exactly §14.1. The old Settings page and its "Plan · Notifications · Language" subtitle are gone.
4. Unclaimed-account alerts sit in Notifications, shown only to accountants with client books. Privacy & data holds Usage and Receipt AI.
5. Plan opens the billing screen, which also shows the Accountant plan row where it applies.
6. Every old route in §15.2 redirects, including the reminders deep link from a push.
7. The (i) on Usage, Receipt AI, Tips, Quiet days and Unclaimed-account alerts follows the MUT-1578 pattern.
8. Events `language_changed {to, from, source: settings}` and `settings_opened {group, surface: ios|android}`.
9. ar, en, he; light and dark; iPhone 16 and SE; on iPad, two panes (list and group) as on desktop.

**QA (release-qa):** `settings-language-two-taps`, `settings-groups`, `settings-legacy-routes`, `settings-info-line`, `settings-accountant-alerts`, `hebrew-off-endonyms`.

### T3: The language control on the first screen, portal and phone

- **Repos:** mini-crm and mutaba3a-flutter (one branch each).
- **Build:** sonnet.
- **Size:** **S** on the portal + **S** on the phone = **M** in total.
- **Depends on:** T1 (`LanguageControl`) and T2 (`language_control.dart`).
- **Closes:** MUT-941. **Writes:** ADR-49x (§18) into mini-crm `.claude/DECISIONS.md`.

**Files**
- **Portal:**
  - `src/hosted/pages/auth/AuthLayout.tsx`: `.hp-signin-top` becomes a `<header>` with `LanguageControl`.
  - The same control goes in `pages/auth/WelcomePage.tsx`, `components/TwoPanelLayout.tsx`, `pages/share-link/ShareLinkView.tsx`, `TermsUpdatePage.tsx`, `AccountClosingPage.tsx` and `onboarding/SoloTrialStep.tsx`.
  - `qa/support/axe.ts`: the `portalSignIn` list ends up empty.
- **Phone:**
  - `lib/presentation/screens/auth/sign_in_screen.dart`, `signup/signup_flow_screen.dart` and the `/welcome` screen get a header row with `LanguageControl`.
  - `providers/locale_providers.dart`: a choice made before sign-in is saved as an explicit device choice; per ADR-376 §2 it already wins over the account locale.

**Acceptance criteria**
1. Every listed screen shows the globe and endonyms in a header landmark at the screen's top inline end. One press switches the screen.
2. A choice made before sign-in survives sign-in and sign-up. A new account is created with the chosen locale. An existing account's locale is updated to it, per ADR-376 §8.
3. The portal's `portalSignIn` axe known list is empty (MUT-941 acceptance criteria).
4. Telemetry: signed out, the portal sends nothing (unchanged rule). The phone sends `language_changed {source: first_run}` only once the person has opted in, so in practice it is usually absent.
5. The ADR-49x text is in DECISIONS.md, and the MUT-682 ux D2 line carries "overridden by ADR-49x".
6. ar, en, he; RTL and LTR; light and dark; 375 px.

**QA:**
- Portal: `portal-selfservice/signin.yaml` with `signin-language-header` and `signup-keeps-language`.
- Phone: `first-run-language` and `signup-keeps-language`.
- Usability check (from the MUT-1577 acceptance criteria): 3–5 non-Arabic readers on the T1–T3 build. Each must find the language unaided, from the first screen and from a signed-in page. Basel or a tester runs it, manual.

**Order:** T1, then T2 and the T3 portal branch in parallel, then the T3 phone branch. **Claude Design:** one bell icon for the Notifications row (both sets). The rows ship without an icon until it arrives, with no stand-in. That goes to the moments-designer's brief.
