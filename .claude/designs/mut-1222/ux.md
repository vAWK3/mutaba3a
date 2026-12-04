# MUT-1222 Moments engine: UX, IA and flows

ux-architect (epic-ops, plan-mut-1222), 2026-12-04. Inputs: `research.md`, `shape.md`, the epic and its children (MUT-1223..1234, MUT-609, MUT-628, MUT-1209), the prior designs `mut-1110` (consent asks), `mut-601` (reminders), `mut-977` (accountant messages), and today's code: phone `reminders_settings_screen.dart` (Tips switch), `feature_prompt_banner.dart` (MUT-611 banner atop Recent), `save_moment_layer.dart` (MUT-627), `mail_prefs_group.dart`; portal `PhoneRemindersGroup.tsx` (Tips `RowSwitch`), `FeaturePromptBanner.tsx` (Home page-notice), `OperatorLayout.tsx`; server `prompts/policy.ts` (ADR-383).
Companion: `wireframes.html` (alternatives A/B/C, phone at real size and portal at desktop width, ar/en/he, light/dark; operator view and the Product news row are one version each).
**Status: waiting on Basel's pick** (Q4 in `shape.md`). Q1 to Q3 (budget values, accountant spend, celebrations) are his too; this document follows the shape's recommendations for them and marks where a different answer changes a screen.

Principles are cited by number from `agents/ux-architect.md`: P1 starts where they are, P2 nothing to set up, P3 fewest decisions, P4 survives interruptions, P5 calm, P6 feels physical, P7 Arabic first, P8 says only what's needed, P9 accessible. Apple foundations are cited by name (Responsibility, Agency, Familiarity, Simplicity, Craft), as in mut-1110.

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Moment | — | — | — | Internal word for any ask, tip, celebration, reminder or push. **Never shown.** People see the moment's own content |
| Class | — | — | — | `required > consent > service > accountant > celebration > discovery > commercial`. Internal |
| Slot | — | — | — | Where and when a client may show one moment (§2). Internal |
| Budget | — | — | — | Rolling-7-day allowance per person (in-app interrupting, push). Internal; shown only in the operator view |
| Tips (the setting) | نصائح | Tips | טיפים | Existing label, kept. Now four values instead of a switch |
| Tips levels | أكثر · عادي · أقل · إيقاف | More · Normal · Fewer · Off | יותר · רגיל · פחות · כבוי | Scale discovery and commercial only |
| Fewer like this | أقل من هذا النوع | Fewer like this | פחות מסוג זה | Inline on discovery and commercial moments only. Lowers that moment's **group** |
| Tip group | — | — | — | `scan`, `bankTexts`, `invoicing`, `accountant`, `coOwners`, `shortcuts`, `plans`… Catalog field. Shown only in alternative B's Tips screen |
| Product news | أخبار المنتج | Product news | חדשות המוצר | The monthly email (MUT-1233), outside the budget. 4th row of the phone's Email group; a row of the portal's Email group |
| For you (alt B only) | مقترحات | For you | הצעות | The quiet place that collects discovery and commercial moments |
| Moments (operator tab) | اللحظات | Moments | — | `/operator/moments`. Portal operator console is ar+en (operator D6) |

### Where it lives

| | Phone | Portal | Change later |
|---|---|---|---|
| A chosen moment | The slot of the chosen alternative (§2, §7) | The slot of the chosen alternative | — |
| Tips | Settings › Notifications › Phone reminders group: the Tips row, replacing the switch (A, C) or opening a Tips screen (B) | You › Notifications › Phone reminders group: the Tips row (A, C) or a Tips drawer `?tips=1` (B) | Same row on both; the value is per person on the server |
| Fewer like this | On the moment (A: link at the card's foot; B: ⋯ on each card in For you; C: ⋯ menu and long-press on the sheet) | Same per alternative | B's Tips screen lists lowered groups with Restore; A and C restore by setting Tips again (§6 D8) |
| Product news | Settings › Notifications › Email: 4th row after Monthly summary, Accountant notices, Periods | You › Notifications › Email: a row after the existing ones | The email's one-click footer «لا أريد هذه الرسائل» turns the same row off |
| Operator view | — | `/operator/moments`, a new tab after Usage | — |

No new navigation in A and C. B adds one place per surface (For you) and one screen (Tips).

### Entry points

There is no entry point to "moments": they come to the person. The only doors are the Tips row, the Product news row, the moment's own "Fewer like this", the product-news email footer, and (operator) the Moments tab.

## 2. The slot: where and when a moment may appear

Holds for every alternative. The **phone arbiter** owns timing; the **server arbiter** owns which moment, the budget and the ledger (MUT-1224/1225/1226).

### Phone

| Situation | May show | Why |
|---|---|---|
| Cold launch, before the first action | Nothing (required gates excepted: forced update, terms, closing, App Lock unlock) | P1: they came to log. Required gates already block today and stay as they are |
| Session opened from a widget, quick action, share sheet, Siri, or a notification tap | Nothing in that session, except the moment the notification itself carries | P1, P5. The session has one job; the rule ends when the app is next opened from its icon |
| During capture (keypad has digits, a sheet or editor is open, receipt review, convert, batch scan running) | Nothing | P4: never cover a half-made entry |
| **Right after a successful save** (save moment's Done; MUT-627 surfaces: keypad, one-tap opened in the app, receipt review Save, Convert) | One moment, the best slot | Research §1: the natural pause after a save is the least costly slot |
| Undo pressed in the save moment | Nothing; the moment stays due | The person is correcting; a tip now would be noise |
| Idle surfaces: Recent (after the list settles), Settings root | One moment, if none showed after a save this session | P5. Backs up the save slot for people who mostly review |
| Edits, Siri, widgets, batch scan | Nothing (they keep today's chip, no save moment) | Same surfaces as MUT-627's exclusions |

Session rule: at most **one interrupting moment per session** on the phone (today's D-6), on top of the server budget.

### Portal

| Situation | May show |
|---|---|
| First page after sign-in | Home only (consent ask rule D5 of mut-1110). A deep link (`/clients/…` from an email) never shows a moment on that page |
| After a successful save (expense/income drawer closes with success; MUT-628 save confirmation when built, today's toast until then) | One moment, the best slot |
| Home, idle (no drawer open, list loaded) | One moment if none showed after a save this visit |
| A drawer or editor open, a form dirty, an import running | Nothing |

### Classes and the slot

| Class | Spends budget | Waits for the budget | Tips scales it | Holdout hides it | Container |
|---|---|---|---|---|---|
| required (forced update, terms, closing) | yes | no (bypass, charged) | no | no | Its own full-screen gate, today's router; not the slot |
| consent (MUT-1110 asks) | yes | no (bypass, charged; at most one per session) | no | no | Its own sheet (phone) / drawer (portal) with the illustrated ✓/✗ lists, opened **from** the slot |
| service (period, owed, receipts to check, back-off line) | yes | yes, but ranks above celebration/discovery | no | no | Its own card where the work is (mut-601 A); the slot only decides when an interrupting one may rise |
| accountant (MUT-977 messages) | yes (Q2) | **never refused**; own cadence cap 1/day, 3/week per book | no | no | Its own card (mut-977) |
| celebration (milestone, streak, rhythm moment) | inside the save Done: no; own sheet: yes (Q3) | yes | no | no | Inside the save Done (all alternatives) |
| discovery (feature tips, MUT-611 catalog, feature ladder) | yes | yes | yes | yes | **The alternative's container** (A card in Done, B For you, C sheet) |
| commercial (plan nudge, invite-accountant offer MUT-609, Malafat) | yes | yes | yes (stricter) | yes | Same as discovery |

So the wireframe's real design axis is the **discovery/commercial container** and the Tips control; required and consent keep their own forms, opened in the slot's timing.

## 3. Journeys

**First week (Rania, «مقهى الياسمين», Business profile, phone daily, portal at period end).**
1. Day 1. Signs up; terms, welcome. Lands on Capture. Logs ₪ 86.50 fuel. The save moment plays; Done. The usage consent ask (MUT-1110) is the moment of highest class due: after Done closes it rises in its own sheet. She answers. Nothing else this session (session rule).
2. Day 2. Opens from the widget to log a coffee: no moment at all (widget session).
3. Day 3. Third entry. After Done: the rhythm ask (service) is due (mut-601 F1), it wins over the scan tip.
4. Day 5. After a save, the scan tip (discovery, group `scan`): «احفظ الإيصال مع المصروف». A: a card in the Done screen; B: nothing interrupts, «مقترحات · 1» appears at the top of Recent; C: a sheet rises on Capture a moment after Done closes. She taps «أرني كيف» or «ليس الآن».
5. Week 2. Invoicing tip after a save. She taps «أقل من هذا النوع»: the group `invoicing` sinks; toast «أقل من هذا النوع من الآن» with «تراجع».

**The hundredth time.** Most saves end with Done and nothing else. About one tip a week at Normal, none in a week where her accountant Sami asked for receipts or a period closes (they spend the same budget, Q2). The portal shows the same picture: a tip answered on the phone never appears on the portal.

**Someone who wants none.** Settings › Notifications › Tips › إيقاف. Tips and offers stop on both surfaces. Sami's asks, the period card, consent asks and forced updates still come (AC MUT-1231). Product news email is a separate row.

**Holdout person (10%).** Identical app, no discovery or commercial moments ever. The Tips row works and saves (it simply has nothing to scale). Nothing tells them they are in a holdout (P8; telling would bias the comparison).

**Operator (Basel).** `/operator/moments`: sees the scan tip's goal rate 31% vs holdout 18%, the plan nudge's 4% vs 5%, switches the plan nudge off; it stops on every surface at the next arbiter call, no release.

## 4. Flows and edges

### F1 A moment after a save (phone)

| Step | What happens |
|---|---|
| 1 | Entry saved; MUT-627 save moment plays (line, 6 s draining Undo, Confirm). Upload held as today |
| 2 | Countdown ends or Confirm. The arbiter already holds the server's answer for "next moment" (fetched at session start and after each save, cached with its `expiresAt`) |
| 3 | No moment due → Done plays (≤ 1 s) and closes, as today |
| 4a | Celebration due → it plays **inside** Done (line + [D? motion] placeholder), closes as today. No budget (Q3) |
| 4b | Consent or service with its own sheet → Done closes; its sheet rises over Capture 300 ms later (no stacking, mut-1110 order) |
| 4c | Discovery/commercial → the alternative's container (A: card inside Done, which then waits for a tap; B: nothing now, For you count +1; C: sheet on Capture after Done closes and the keypad is idle 400 ms) |
| 5 | Shown → ledger `shown` (with `clientEventId`, surface, slot). Answer → `answered {answer}`. Goal event counted by the server when it happens (e.g. first scan within 14 days) |

Edges:
- **Undo** → no moment; it stays due for the next slot.
- **Backgrounded / killed during the save moment** → counts as Confirm (MUT-627); the moment is **not** shown later out of context; still due.
- **Offline**: the phone may show at most its **offline allowance** (server setting, start: 1 interrupting moment per offline stretch, discovery only from the prefetched candidate, never commercial). Rows are queued and reported on reconnect; the server accepts them idempotently. If the server then finds the person was over budget, nothing is undone; the next week's budget absorbs it. Consent asks follow mut-1110 (no ask from an offline `Me`).
- **Stale candidate** (prefetched > its `expiresAt`, or the server re-check says done/ineligible — e.g. she already scanned on the portal) → not shown.
- **Second device**: the ledger is per person. A moment shown on the portal counts once and is never shown on the phone; an answer on one closes it on both at the next fetch. Two devices showing the same moment at the same minute: both rows land, counted once (same moment id + person + day).
- **Old app version** (calls `/v1/me/prompts/*`, shows today's MUT-611 banner, Tips is a switch): server writes ledger rows from those routes, so they spend the same budget. An old build's switch reads `tips != off`; turning it on from an old build when the level is More or Fewer keeps that level; turning it off sets Off.
- **Firm profile** (`HostedProfile.firm`): the restrained tone carries over (no sparks in Done); commercial moments are not offered to firm members who don't pay.
- **App Lock**: after unlock the session counts as a normal launch; the unlock itself is not a slot.
- **Reduce motion**: containers cross-fade (200 ms), no slide; art shows its still.
- **Largest text (iPhone SE)**: art hidden over `textScaler > 1.6`; A's card scrolls inside Done with Done pinned; C's sheet grows to 90% and scrolls; buttons stack full width.
- **VoiceOver**: after the save announcement, focus moves to the moment's title (A, C); B announces nothing (For you is found by browsing).

### F2 A moment on an idle surface

Phone Recent (after the list settles, no sheet open) and portal Home (list loaded, no drawer), only if no moment showed after a save this session. A: today's banner position (top of Recent / Home page-notice) grown to title + body + actions + Fewer link. B: nothing pops; For you shows its count. C: the sheet (phone) / corner card (portal) rises after 2 s idle. Scrolling or tapping anything before it rises cancels it for this visit.

### F3 Portal after a save

The expense/income drawer closes with success → the save confirmation (MUT-628 when built; today's toast) → A: the toast grows into a card at the bottom inline-start, stays until answered or closed; B: Home's For you column gains the item quietly; C: a corner card rises at the bottom inline-end after 600 ms. Never while another drawer opens. Keyboard: A and C move focus to the card only when it was triggered by the person's own save (the save button had focus); otherwise announced via a polite live region. Esc closes (= Not now? no: Esc = **closed, unanswered**, the moment stays due once more, then counts as Not now).

### F4 Fewer like this

1. Tap «أقل من هذا النوع» on a discovery/commercial moment.
2. The moment closes the way it came (P6). Toast «أقل من هذا النوع من الآن» · «تراجع» (5 s).
3. Server: the moment's group gets a per-person weight of 0.25 for 90 days (technical, the planner sets it); this moment is ended (counts as `stop`).
4. Undo → weight and moment restored, ledger row `answered: undo`.
Edges: offline → applied locally, queued; second tap on another moment of the same group → the group is lowered again (floor: never shown, until Tips is changed or B's Restore). Not shown on required, consent, service, accountant or celebration moments (they have their own answers: back-off line, Later, etc.).

### F5 Tips level

Phone: Settings › Notifications › Tips. Portal: You › Notifications › Tips.
1. Choose More / Normal / Fewer / Off (A segmented, B radio list on a Tips screen, C pull-down menu).
2. Applies at once, saved to the server (`reminderPrefs.tips` becomes a level). The other surface shows it at its next load.
3. Off: no discovery or commercial moments. Required, consent, service, accountant and celebrations keep coming.
4. Changing the level also clears "Fewer like this" group weights? **No** (D8): weights stay; B shows them with Restore. A and C: choosing **More** resets the weights (the person is asking for more of everything).
Edges: offline → control disabled with «غير متصل» (today's Settings rule); save failed → value goes back, row note «تعذّر الحفظ. حاول مرة أخرى.» (today's recipe). Migration: existing on → Normal, off → Off, no ask (AC MUT-1231).

### F6 Product news mail row

Row: «أخبار المنتج» · sub «مرة في الشهر», switch. Default **on** for every registered person (Basel's decision: monthly to all registered users), off from the row or the email's one-click footer (RFC 8058). Off reads «أُلغي من البريد» and turns back on from the same row (existing mail-prefs pattern). Not in the budget, not affected by Tips. Hidden on phone builds without the route (existing `view.visible`). Privacy policy line: MUT-1234.

### F7 Operator view

`/operator/moments` (operator console, passkey step-up for writes, as other operator actions).
1. Budget strip: in-app 2 / 7 days, push 3 / 7 days, 1 a day, discovery 1 per 3 days, commercial 1 per 14 days, offline allowance 1 (server settings; Edit opens a drawer, step-up).
2. Table, one row per catalog moment: moment, class, surfaces, **On** switch, shown (28 d), answered %, goal rate, holdout goal rate, difference. Cells under 5 people show «أقل من 5» (no tiny counts; mut-1110 §9.7).
3. Off switch → confirm-free (operator D1 precedent: flag ON/OFF acts at once), takes effect at the next arbiter call; row greys, a line «متوقفة منذ 4 كانون الأول».
4. Holdout row at the top: size (10%), people, their active weeks vs exposed.
Edges: required and consent rows show the switch disabled (turning off a consent ask or a forced update is not an operator switch); a moment off on the server but prefetched offline on a phone may still show once (offline allowance), accepted.

## 5. State inventory

| Screen / element | States |
|---|---|
| Phone save moment Done (all) | plain Done · Done + celebration · Done then consent/service sheet · **A:** Done + discovery card (waits for a tap; Done button pinned) · Undo (no moment) |
| A card (phone Done, portal toast card, idle banner) | shown · Show me how pressed (guide opens; MUT-677/674) · Not now (closes) · Fewer like this (closes + toast with Undo) · undone · large text (art hidden, scrolls) · RTL · dark |
| B For you (Recent chip / Home column) | absent (nothing due, Off, holdout) · count 1–3 · open (sheet/column list) · item answered (leaves list) · Fewer like this (leaves + toast) · empty after answering (chip goes away) |
| B Tips screen | level selected · lowered groups list (each with Restore) · no lowered groups (list hidden) · offline (disabled) · save failed |
| C sheet / corner card | rising (after idle) · cancelled by interaction · shown · ⋯ menu open (Fewer like this · Tips) · long-press menu · closing |
| Tips control (A segmented / C menu row / B row → screen) | More · Normal · Fewer · Off · offline (disabled + «غير متصل») · saving (control responds at once) · failed (reverted + note) |
| Product news row | on · off (Unsubscribed + turn back on) · hidden (old API) · failed |
| Session states (phone) | normal launch · widget/quick action/share/Siri/notification session (no slot) · cold launch before first action (no slot) · offline with allowance left · offline allowance used (no slot) |
| Person states | normal · Tips Off (only service/accountant/consent/required/celebration) · holdout (no discovery/commercial; looks like "nothing due") |
| Operator Moments | loaded · moment off · small-number cells · budget edit drawer · step-up needed · load failed (existing operator error row) |

## 6. Decisions

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | The best slot is right after a successful save; idle surfaces are the fallback; nothing during capture, on cold launch, or in a widget/quick action/share/Siri/notification session | P1, P5, P4 | research §1 (natural pause), Braze/Appcues (caps don't decide timing; we must) |
| D2 | Required and consent keep their own forms and bypass the wait but are charged; consent at most one per session | Responsibility, P5 | Appcues override that still counts; research steal 2 |
| D3 | Celebration lives inside the save Done and spends nothing; a celebration with its own sheet spends (Q3) | P5, Craft | MUT-627 Done moment |
| D4 | "Fewer like this" only on discovery and commercial; it lowers a group, not one tip | P3, Agency | Duolingo recency penalty; Monzo named categories (say what a class is) |
| D5 | Fewer like this is undone, not confirmed | P3 | ux-architect principle 3 |
| D6 | Tips keeps its name and place (Settings › Notifications / You › Notifications), four values | Familiarity, P8 | Monzo controls in one place; QBO's missing in-app switch is the complaint |
| D7 | Off never silences the accountant, the period, consent or forced updates | Responsibility | QBO security mails without unsubscribe; Monzo Ombudsman (classes defined by what they are) |
| D8 | Group weights survive a level change except More (resets) | P3 (no hidden second setting to manage), Agency | [model] |
| D9 | Holdout invisible to the person | P8 | experimentation practice (research steal 4) |
| D10 | Product news is a mail row, outside the budget, default on, one-click off | P8, Responsibility | Monzo "News and updates"; RFC 8058 |
| D11 | One ledger per person across phone, portal and push; idempotent `clientEventId` | P4, P5 | Braze's in-app carve-out is the hole we close |
| D12 | Offline: a small allowance, discovery only, reported later | P4 | [model]; Airship quiet time hides but still spends (avoid) |
| D13 | Operator off switch acts at once, no confirm; required/consent can't be switched off there | Craft, Responsibility | operator console D1 precedent |
| D14 | No badges, no red dots for moments (B's count is plain text) | P5 | principle 5 ("no badges for their own sake") |

## 7. Alternatives (details and frames in `wireframes.html`)

### A · Inside the pause *(recommended)*
**Thesis:** the chosen tip rides a pause the person already has: a card inside the save moment's Done (phone), the save toast grown into a card (portal), today's banner position as the idle fallback; Tips becomes a four-part segmented control in the same row.
**Best at:** zero extra interruptions (the screen is already up), highest chance a tip is read at the moment it is relevant, smallest build (MUT-627 layer, MUT-611 banner, `RowSwitch` → segmented), the control shows all four values at once.
**Costs:** Done no longer always closes within 1 s when a tip is due (bends the MUT-627 "Done ≤ 1 s" rule, see §9); a tip and a celebration compete for the same screen (celebration wins; the tip waits); portal depends on MUT-628 for its best form.
**Learns from:** research §1 (post-save pause), Duolingo's end-of-lesson screen (offer at completion), Braze prioritisation (one slot, highest class wins).

### B · A quiet place
**Thesis:** discovery and commercial never interrupt; they collect in **For you** (a plain «مقترحات · 2» line atop Recent; a column on portal Home) and Tips gets its own screen with the level and the lowered groups.
**Best at:** the calmest product; full control and transparency (lowered groups visible, Restore); no fight with the save moment.
**Costs:** most people never open a collection, so discovery goal rates will be low and the holdout difference hard to see at pilot scale; a new place on each surface to build and keep; the "budget" barely matters for discovery (only consent/service/accountant interrupt).
**Learns from:** Appcues launchpads (user-pulled, outside caps), Monzo's single notification settings page, Wallet's per-type list (avoiding its all-or-nothing by adding the level).

### C · A sheet at the next pause
**Thesis:** one consistent container for every non-gate moment: a compact bottom sheet (phone) / corner card (portal) that rises when the person pauses (Capture idle after a save, Recent idle), with ⋯ and long-press for "Fewer like this"; Tips is a picker row with a pull-down menu.
**Best at:** consistency (consent asks are already sheets), roomy for art and two actions, works the same after a save and on idle; the Done moment stays untouched.
**Costs:** a real interruption every time (spends the budget hardest, most like the pop-ups QBO users complain about); "Fewer like this" hidden behind ⋯/long-press (discoverability); the picker hides the four values until opened.
**Learns from:** iOS provisional notifications' Keep/Turn off, Braze in-app messages, Todoist's per-item overflow.

**Recommendation: A.** It is the only alternative that adds no new interruption and no new place: the tip appears inside a pause the person is already looking at (P1, P5), and the segmented control makes the four values visible in one row (P3, P8). B is the fallback if Basel prefers calm over reach; C reads as a pop-up product.

## 8. Apple-design pass (applies to the chosen alternative after the pick)

- **Response:** every action responds on press (`MMotion.press`, scale 0.96); the card's close starts on the same frame. *Craft.*
- **Spatial consistency:** A's card is part of Done and leaves with it; B's sheet comes from and returns to the For you line; C's sheet goes back down; portal cards leave to their own corner. *Familiarity.*
- **Springs:** critically damped (`MMotion.spring`), no overshoot: a tip is not a reward. *P5.*
- **Haptics:** none for a tip; Done keeps its own success haptic. A tip must not feel like an achievement.
- **Reduced motion / transparency:** cross-fades, solid surfaces. *P9.*
- **Typography:** title in the `MText` title role (Thmanyah Serif Display ar, Frank Ruhl he), body 16/1.5. *P7.*

## 9. Rules a flow had to bend (for the planner and Basel)

1. **A bends MUT-627 "Done ≤ 1 s".** With a discovery card, Done waits for a tap (Done stays pinned; an untouched card auto-closes after 8 s and counts as `ignored`, not Not now). Without a moment, Done is unchanged. B and C don't bend it.
2. **Minimal copy:** "Fewer like this" is a label people understand without an explainer; no line says why a tip appears or what a level does (P8). The level values are the whole explanation.
3. **mut-601 cap (1/day, 2/week for reminders) is replaced** by the shared budget (push 3/7 d across reminders and server pushes). The period reminder still always gets a slot (service class ranks first).
4. **MUT-611 "Not now ends the tip for good"** stays; "Later 30 days, at most 3" for prompts in `policy.ts` stays per moment (AC MUT-1225 "each moved ask keeps its own rules").
5. **mut-601 "copy ar + en only"** for reminders: this epic's strings get Hebrew too (the portal and phone now ship Hebrew, MUT-682/1034).
6. **Portal operator ar+en only** (operator D6): the Moments tab has no Hebrew.

## 10. Copy deck (ar first; MSA, formal Hebrew; minimal)

| Key (phone ARB / portal) | ar | en | he |
|---|---|---|---|
| `tipsLevelLabel` / `hosted.reminders.settings.tips` | نصائح | Tips | טיפים |
| `tipsLevelMore` | أكثر | More | יותר |
| `tipsLevelNormal` | عادي | Normal | רגיל |
| `tipsLevelFewer` | أقل | Fewer | פחות |
| `tipsLevelOff` | إيقاف | Off | כבוי |
| `momentFewerLikeThis` | أقل من هذا النوع | Fewer like this | פחות מסוג זה |
| `momentFewerDone` (toast) | أقل من هذا النوع من الآن | Fewer like this from now on | מעכשיו פחות מסוג זה |
| `momentUndo` | تراجع | Undo | ביטול |
| `momentClose` | إغلاق | Close | סגירה |
| `momentMore` (⋯, C) a11y | خيارات | Options | אפשרויות |
| `momentTipsSettings` (C menu) | إعدادات النصائح | Tips settings | הגדרות טיפים |
| existing `remindersTipsShowMe` | أرني كيف | Show me how | איך עושים את זה |
| existing `remindersTipsNotNow` | ليس الآن | Not now | לא עכשיו |
| `forYouLabel` (B) | مقترحات | For you | הצעות |
| `forYouCount` (B) | مقترحات · {count} | For you · {count} | הצעות · {count} |
| `tipsLoweredGroup` (B) | أقل | Fewer | פחות |
| `tipsRestore` (B) | إعادة | Restore | שחזור |
| `tipsLoweredHeader` (B) | أقل من هذه الأنواع | Fewer of these | פחות מסוגים אלה |
| `mailPrefsProductNews` / `hosted.mailPrefs.kind.productNews` | أخبار المنتج | Product news | חדשות המוצר |
| `mailPrefsProductNewsSub` | مرة في الشهر | Once a month | פעם בחודש |
| existing offline / failed | غير متصل · تعذّر الحفظ. حاول مرة أخرى. | Offline · Couldn’t save. Try again. | לא מחובר · השמירה נכשלה. נסו שוב. |

Tip group names (B's Tips screen only): مسح الإيصالات · الفوترة · العمل مع المحاسب · الاختصارات · الباقات / Scanning receipts · Invoicing · Your accountant · Shortcuts · Plans / סריקת קבלות · הפקת חשבוניות · רואה החשבון · קיצורי דרך · מסלולים.

Operator (ar/en): اللحظات Moments · الفئة Class · عُرضت Shown · أُجيبت Answered · الهدف Goal · المجموعة الضابطة Holdout · الفرق Difference · مفعّلة On · متوقفة منذ {date} Off since {date} · أقل من 5 Under 5 · الميزانية Budget · داخل التطبيق In-app · إشعارات Push · خلال 7 أيام per 7 days · بلا اتصال Offline allowance.

Moment content in the wireframes uses the existing MUT-602 deck (scan tip, invoicing tip, co-owner tip), the existing milestone strings, the mut-601 period copy and the mut-977 accountant ask; no new tip content (out of scope).

## 11. QA scenarios (feed MUT-1225/1226/1231/1232/1233 catalogs)

| Area / id | Scenario | Expect |
|---|---|---|
| `ios.moments.slot` | Save an expense with a discovery moment due | Container per pick appears after Done (A: in Done), never while the keypad has digits |
| | Open from the widget, save | No moment that session |
| | Press Undo in the save moment | No moment; the same moment shows after the next save |
| | Consent ask due + tip due | Consent sheet after Done; no tip that session |
| | Offline, two saves with two candidates | At most one shown; ledger rows arrive after reconnect, counted once |
| `ios.moments.tips` | Set Fewer on the phone, open the portal | Portal shows Fewer |
| | Set Off; seed an accountant ask and a tip | Accountant card shows; tip never |
| | Fewer like this on the invoicing tip, then Undo | Toast with Undo; after Undo the tip group is back |
| | Seed old `tips:false` | Reads Off, no question |
| `portal.moments.slot` | Save from the expense drawer with a tip due | Container per pick; deep link to `/clients/…` shows none |
| `portal.moments.operator` | Turn a moment off | It stops on both surfaces at the next fetch; consent rows have no switch |
| `portal.mail.productNews` / `ios.settings.email` | Turn Product news off from the email footer | Row reads Unsubscribed on both surfaces |
| holdout | Seed a holdout person with tips due | No discovery anywhere; Tips row still saves |
