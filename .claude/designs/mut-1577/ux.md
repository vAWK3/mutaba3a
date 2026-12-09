# MUT-1577: where language and settings live (ux-architect, 2026-12-09)

Epic MUT-1404 (shell). Ticket MUT-1577. Related: MUT-897, MUT-941, MUT-682, MUT-1578.
Wireframes: `wireframes.html` beside this file (A recommended, B, C; portal desktop and phone, ar/en, light/dark).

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
- **Notifications:** needs a bell icon from Claude Design. Until it arrives, the group row is drawn without an icon. The phone keeps today's `pending` on the row it already has; the planner should note that its meaning is a poor fit.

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

## 3. Information architecture (A, recommended)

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

## 11. Open product questions (each with a recommended answer)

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
