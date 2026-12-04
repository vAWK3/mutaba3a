# MUT-1222 Moments engine: UX, IA and flows

ux-architect (epic-ops, plan-mut-1222), 2026-12-04. Inputs: `research.md`, `shape.md`, `plan.md`, the epic and its children (MUT-1223..1234, MUT-609, MUT-628, MUT-1209), the prior designs `mut-1110` (consent asks), `mut-601` (reminders), `mut-977` (accountant messages), and today's code: phone `reminders_settings_screen.dart` (Tips switch), `feature_prompt_banner.dart` (MUT-611 banner atop Recent), `save_moment_layer.dart` (MUT-627), `mail_prefs_group.dart`; portal `PhoneRemindersGroup.tsx` (Tips `RowSwitch`), `FeaturePromptBanner.tsx` (Home page-notice), `OperatorLayout.tsx`; server `prompts/policy.ts` (ADR-383).
Companion: `wireframes.html` (alternative A only, refined; phone at real size, iPhone SE large-text frame, portal at desktop width; ar/en/he, light/dark; Tips control, Product news row, operator view).

**Status: decided.** Basel picked **A · Inside the pause** on 2026-12-04 13:30 and answered Q1–Q3 the same day:
- **Q1 budget (decided, as recommended):** in-app interrupting 2 and push 3 per rolling 7 days, at most 1 of each a day. Tips scales discovery: More 2 a week, Normal 1 a week, Fewer 1 per 2 weeks, Off 0. Discovery at least 3 days apart, commercial at most 1 per 14 days (plan §1.3).
- **Q2 accountant messages (decided):** they spend from the budget and are never blocked by it; the MUT-977 cadence caps them.
- **Q3 celebrations (decided):** a celebration inside the save confirmation spends nothing; one with its own sheet spends.

This document was refined after the pick (§8 apple-design pass). **§12 lists what changed from the page Basel saw.**

Principles are cited by number from `agents/ux-architect.md`: P1 starts where they are, P2 nothing to set up, P3 fewest decisions, P4 survives interruptions, P5 calm, P6 feels physical, P7 Arabic first, P8 says only what's needed, P9 accessible. Apple design principles and techniques are cited by name from the apple-design skill (Response, Interruptibility, Springs, Spatial consistency, Multimodal feedback, Reduced motion, Agency, Familiarity, Simplicity, Craft, Purpose).

## 1. Information architecture

### Objects and names

| Object | ar | en | he | Notes |
|---|---|---|---|---|
| Moment | — | — | — | Internal word for any ask, tip, celebration, reminder or push. **Never shown.** People see the moment's own content |
| Class | — | — | — | `required > consent > service > accountant > celebration > discovery > commercial` (plan §1.1). Internal |
| Slot | — | — | — | `after_save`, `idle`, `launch` (required only). Internal |
| Budget | — | — | — | Rolling 7 days per person (Q1). Shown only in the operator view |
| Tip card | — | — | — | The container for discovery and commercial moments in A: inside the save Done, the portal save confirmation, or today's banner spot on an idle surface |
| Tips (the setting) | نصائح | Tips | טיפים | Existing label, kept. Four values instead of a switch |
| Tips levels | أكثر · عادي · أقل · إيقاف | More · Normal · Fewer · Off | יותר · רגיל · פחות · כבוי | Scale discovery and commercial only |
| Fewer like this | أقل من هذا النوع | Fewer like this | פחות מסוג זה | On tip cards only. Lowers that moment's catalog `group` (e.g. `capture`, `accountant`) |
| Product news | أخبار المنتج | Product news | חדשות המוצר | The monthly email (MUT-1233), outside the budget |
| Moments (operator tab) | اللحظات | Moments | — | `/operator/moments`. Operator console is ar+en (operator D6) |

### Where it lives

| | Phone | Portal |
|---|---|---|
| Discovery / commercial moment | **After a save:** a tip card inside the save moment's Done (MUT-627 layer). **Idle:** today's banner spot atop Recent | **After a save:** the save confirmation (MUT-628; today's toast until then) grows into a tip card at the bottom inline-start. **Idle:** today's Home page-notice spot |
| Consent / service / accountant / required | Their own forms (consent sheet, period card, accountant card, router gates), opened in the slot's timing | Same (consent drawer, Home cards, gates) |
| Celebration | Inside the save Done (free, Q3) | Inside the save confirmation |
| Tips | Settings › Notifications › Phone reminders group: the Tips row becomes a four-part segmented control (replaces the switch) | You › Notifications › Phone reminders group: same control |
| Fewer like this | Link at the foot of the tip card | Same |
| Product news | Settings › Notifications › Email: 4th row (after Monthly summary, Accountant notices, Periods) | You › Notifications › Email: a row after the existing ones |
| Operator view | — | `/operator/moments`, a tab after Usage |

No new navigation, no new screen. The only doors are the Tips row, the Product news row, Fewer like this, the email's footer, and (operator) the Moments tab.

## 2. The slot: where and when a moment may appear

The **phone arbiter** owns timing; the **server arbiter** owns which moment, the budget and the ledger (plan §1.3–1.6).

### Phone

| Situation | May show | Why |
|---|---|---|
| Cold launch, before the first action | Nothing (required gates excepted: forced update, terms, closing, App Lock unlock). A first-run consent waits for the first save or an idle surface (plan §1.6) | P1: they came to log |
| Session opened from a widget, quick action, share sheet, Siri, or a notification tap | Nothing in that session, except the content the notification itself carries | P1, P5 |
| During capture (digits on the keypad, any sheet or editor, receipt review, convert, batch scan) | Nothing | P4 |
| **Right after a successful save** (MUT-627 surfaces: keypad, one-tap opened in the app, receipt review Save, Convert) | One moment: the best slot. Discovery/commercial and celebration render **inside** Done; consent/service sheets open after Done closes | Research §1 |
| Undo pressed in the save moment | Nothing; the moment stays due | The person is correcting |
| Idle: Recent or Settings shown ≥ 1.5 s with no sheet (plan §1.6) | One moment, only if none showed after a save this session | P5 |
| Edits, Siri, widgets, batch scan | Nothing (they keep today's chip) | MUT-627's exclusions |

At most one interrupting moment per session (D-6), on top of the server budget.

### Portal

| Situation | May show |
|---|---|
| First render of a deep-linked page (`/clients/…` from an email) | Nothing, for that page visit, including after a save on it. The slot opens again once the person navigates to another page |
| First page after sign-in | Home only |
| After a successful save (drawer closes with success) | One moment, the best slot |
| Home idle (list loaded, no drawer) ≥ 1.5 s | One moment if none showed after a save this tab session |
| A drawer or editor open, a form dirty, an import running | Nothing; opening a drawer hides a shown card |

### Classes and the slot (Q1–Q3 decided)

| Class | Spends | Waits for the budget | Tips scales it | Holdout hides it | Container in A |
|---|---|---|---|---|---|
| required (`gate.update_forced`, terms, closing) | recorded, bypass | no | no | no | Its own gate, not the slot |
| consent (`consent.usage_analytics`, `ask.notifications`) | yes | never refused; at most 1 per 7 days, 1 per session | no | no | Its own sheet/drawer (MUT-1110), after Done closes |
| service (`ask.rhythm`, `service.daily_checkin`, period, owed, back-off line) | yes | never refused; ≤ 1 a day per channel | no | no | Its own card or sheet |
| accountant (`accountant.message`) | yes (Q2) | **never blocked** (MUT-977 cadence) | no | no | Its own card (mut-977) |
| celebration (milestones, streak) | inside the save confirmation: **free** (Q3); own sheet: spends | ≤ 1 a day | no | no | Inside Done |
| discovery (`tip.scan`, `ask.invite_accountant`, feature ladder) | yes | only from what's left; ≥ 3 days apart | **More 2/wk · Normal 1/wk · Fewer 1/14 d · Off 0** | yes | **Tip card** |
| commercial (plan nudge, Malafat) | yes | only from what's left; ≤ 1 per 14 days; never push | yes (Off → 0) | yes | **Tip card** |

## 3. Journeys

**First week (Rania, «مقهى الياسمين», Business profile, phone daily, portal at period end).**
1. Day 1. Signs up; terms, welcome. Lands on Capture with nothing over it. Logs ₪ 86.50 fuel. Save moment, Done. The usage consent (MUT-1110) is now due: Done closes, its sheet rises. She answers. Nothing else this session.
2. Day 2. Opens from the widget to log a coffee: no moment.
3. Day 3. Third entry: after Done closes, the rhythm ask (service, mut-601 F1).
4. Day 5. Saves an expense. Done plays as always; as it settles, the illustration and line move up and the scan tip card rises beneath them: «احفظ الإيصال مع المصروف». She taps «تم» as she always does: both leave. The tip counts as ignored once; it may come back once, three or more days later.
5. Day 9. The tip comes back after a save. She taps «أرني كيف»: the save moment closes and the scan guide opens.
6. Week 3. The invite-your-accountant offer appears in Done. She already works with Sami by WhatsApp; she taps «أقل من هذا النوع». The save moment closes; on Capture a toast «أقل من هذا النوع من الآن» · «تراجع».

**The hundredth time.** Most saves end with Done and nothing else, exactly as fast as today. About one tip a week at Normal, none in a week where Sami asked for receipts twice (Q2). A tip answered on the phone never appears on the portal.

**Someone who wants none.** Settings › Notifications › Tips › إيقاف. No tip cards anywhere. Sami's asks, the period, consent asks and forced updates still come. Product news email is its own row.

**Holdout person (10%).** Identical app, no discovery moments ever; Done always closes as fast as today. The Tips row still saves. Nothing tells them.

**Operator (Basel).** `/operator/moments`: `tip.scan` goal 31% vs holdout 18%; `ask.invite_accountant` 21% vs 9%. Switches a misbehaving moment off; it stops on every surface within the 60-second switch cache.

## 4. Flows and edges

### F1 Tip card in the save moment (phone)

| Step | What happens | Time |
|---|---|---|
| 1 | Entry saved; MUT-627 save moment: line, 6 s draining Undo, Confirm. Upload held, as today. The arbiter asks `next?slot=after_save` **at Confirm/countdown end**, not after the layer closes (so the card can render inside Done; planner: change plan §1.6's `after_save` trigger accordingly, the layer callback fires on confirm) | 0–6 s |
| 2 | Entry confirmed (Confirm tapped or countdown ended); upload starts. Done plays exactly as today: illustration, «تم ✓», success haptic on the same frame | ≤ 1 s |
| 3a | **No tip due** (or the answer hasn't come back within Done's 1 s, or offline with no allowance): Done closes as today | unchanged |
| 3b | **Tip due:** at Done's last frame the illustration and line settle upward into a compact header (spring, damping 1.0, response 0.35) and the tip card rises from under the line along the same axis. Nothing dims, the Done button stays where it is and stays the only filled button | 350 ms |
| 4 | **Settled.** The entry is already confirmed; nothing waits on the card. There is **no timer** | — |
| 5 | Ends by any one of: **Done** tap, **swipe down** anywhere on the layer (1:1 tracking, velocity decides close vs return), Android back, two-finger Z (VoiceOver escape), the app going to the background → both leave together, the way the save layer leaves today. Or a card action (5b) | — |
| 5b | Card actions: **Show me how** → layer closes, the guide opens from the card's position (MUT-677). **Not now** → layer closes (ends the tip, MUT-611 rule). **Fewer like this** → layer closes; a toast on the screen underneath «أقل من هذا النوع من الآن» · «تراجع» for 5 s | — |

Ledger (what counts):
- `shown` is written when the card has been fully on screen for **1 s** (VoiceOver: when focus reaches the card or the person scrolls past it). Closed before that → `suppressed`, reason `not_seen`: no budget spent, still due.
- Closed by Done/swipe/back/background without touching the card after it was shown → `answered: ignored`. Ignored spends the budget (it was seen) and keeps the moment due once more (≥ 3 days later, the discovery spacing); a second `ignored` ends it like Not now. Old `prompts` policy rules (Later days, max shows) still apply per moment.
- Show me how → `accept`; Not now → `stop`; Fewer like this → `fewer_like_this` (plus the group lowered); Undo of Fewer → `answered: undo` restores both.

Edges:
- **Celebration and tip both due**: the celebration wins Done (free, Q3); the tip waits for the next slot (no stacking, Purpose).
- **Undo** in the save moment → no Done, no moment; still due.
- **Killed / backgrounded during the countdown** → counts as Confirm (MUT-627); no card is shown later out of context.
- **Offline**: the phone may show **one** moment within its allowance (`allowance.inApp` 0–1, valid 24 h, plan §1.5), from a cached server candidate or a client-detected one; events queue in the outbox and post on reconnect (idempotent `clientEventId`). Allowance spent → Done closes as usual.
- **Stale candidate** (past `validUntil`, or the person did the thing on the portal meanwhile and the cached `done` rule says so) → not shown.
- **Second device**: one ledger per person; a tip shown on the portal is never shown on the phone; an answer on one closes it on both at the next fetch.
- **Old app version**: keeps today's MUT-611 banner and the Tips switch; the server writes ledger rows from `/v1/me/prompts/*`, so it spends the same budget. The old switch's `true` keeps More/Fewer, `false` sets Off.
- **Firm profile** (`HostedProfile.firm`): restrained Done (no sparks) carries over; the card is the same.
- **Large text (iPhone SE, AX sizes)**: compact header without art from the start (`textScaler > 1.6`); the card scrolls inside the layer; Done stays pinned; card buttons stack full width; Fewer like this is a full-width text button ≥ 44 pt.
- **VoiceOver**: Done's announcement as today («حُفظ … يمكنك التراجع أو التأكيد», then «تم»). Order: line (header) → card title (header) → body → Show me how → Not now → Fewer like this → Done. Focus stays on the Done line; nothing is auto-closed; two-finger Z = Done.
- **Reduce Motion**: no settle and no rise: Done shows the compact header immediately and the card cross-fades in over 200 ms after Done's still frame; closing is a 200 ms fade. Same timings otherwise, still no timer.
- **Switch Control / Full Keyboard Access**: same as VoiceOver (no timer, Done reachable last in order, Escape = Done).

### F2 Tip card on an idle surface

Phone Recent / portal Home, ≥ 1.5 s idle, only if no moment showed after a save this session. Today's banner spot (phone: top of Recent; portal: Home page-notice), grown to title, body, Show me how, Not now and Fewer like this. It pushes the list down (it isn't an overlay). On an answer it collapses in place (height spring, damping 1.0) and the list closes the gap; Fewer like this adds the toast with Undo. Scrolling away doesn't dismiss it; leaving the screen without touching it after it was shown counts as `ignored` (same rule as F1).

### F3 Tip card after a save (portal)

| Step | What happens |
|---|---|
| 1 | Expense/income drawer saved; the drawer closes and **focus returns to the button that opened it** (as today; WCAG focus order). |
| 2 | The save confirmation (MUT-628; until it exists, today's toast) appears at the bottom inline-start: «حُفظ ⁦₪ 86.50⁩ · وقود» · «تراجع». Announced in a polite live region. |
| 3 | Tip due → the confirmation grows upward into a card (same box, height spring; Reduce Motion: fade): art, title, body, Show me how, Not now, Fewer like this, and a ✕ «إغلاق» (32 px icon in a 44 px target) at the inline end. No scrim, nothing blocked. The card is a `region` landmark labelled by the tip title, placed after `main` in the DOM, so F6 / landmark navigation reaches it; the polite live region reads the tip title once after "Saved". **Focus is never moved to it.** |
| 4 | The saved strip with Undo keeps today's timing (6 s, MUT-627's window) and then collapses out of the top of the card; the card stays until answered, closed, or the person navigates away. No timer on the card. |
| 5 | **Esc** with focus inside the card → closes it unanswered (`ignored`), focus goes back to where it was before the card was entered (the drawer trigger). Esc elsewhere never closes the card (it belongs to drawers/dialogs). ✕ → same as Esc. Route change → `ignored` if it was shown ≥ 1 s. Opening any drawer → the card hides (same rule). |
| 6 | Answers as on the phone: Show me how opens the guide drawer (`?guide=scan`, MUT-674); Not now ends it; Fewer like this replaces the card with a toast «أقل من هذا النوع من الآن» · «تراجع» (5 s, focusable, Undo restores). |

Edges: **deep link** → never on that page visit (D18). **375 px** → full-width card above the bottom edge with 16 px gutters, buttons stack. **Two tabs** → one tab session shows it; the other tab's next fetch sees it answered/shown. **Keyboard-only save** (Ctrl+Enter in the drawer) → same: focus returns to the trigger, card reachable by landmark. **Zoom 200%** → card max-height 60 vh with internal scroll.

### F4 Fewer like this

1. Tap «أقل من هذا النوع» on a tip card (phone Done, phone Recent banner, portal card, portal Home notice).
2. The container closes (phone save layer: whole layer; banner and portal card: collapse/close). Toast «أقل من هذا النوع من الآن» · «تراجع» (5 s) on whatever is underneath.
3. Server: the moment's group is lowered for this person (weight and duration are the planner's, plan §1.3) and the moment ends (`fewer_like_this`).
4. Undo → group and moment restored (`undo`).
Not on required, consent, service, accountant or celebration moments: they keep their own answers (back-off line, Later, etc.). Offline → applied locally, queued. Restoring a lowered group without Undo: choosing **More** in Tips resets all lowered groups (D8); other level changes keep them.

### F5 Tips level

Phone Settings › Notifications › Tips; portal You › Notifications › Tips. A four-part segmented control (أكثر · عادي · أقل · إيقاف) in the row that held the switch. Applies on press (Response), saved to the server (`reminderPrefs.tipsLevel`); the other surface shows it at its next load. Off: no discovery or commercial moments; required, consent, service, accountant and celebrations keep coming. Offline → control disabled with «غير متصل»; save failed → segment goes back, row note «تعذّر الحفظ. حاول مرة أخرى.». Migration: on → Normal, off → Off, no ask. VoiceOver: one adjustable element "Tips, Normal, 2 of 4" (segmented control semantics), swipe up/down to change. Largest text: the four segments wrap to a 2×2 grid instead of truncating.

### F6 Product news mail row

Row «أخبار المنتج» · sub «مرة في الشهر», switch, default on for every registered person; off from the row or the email's one-click footer (RFC 8058). Off reads «أُلغي من البريد» and turns back on from the same row. Outside the budget, not affected by Tips. Hidden on API builds without the route. Privacy policy line: MUT-1234.

### F7 Operator view

`/operator/moments` (passkey step-up for writes, as other operator actions).
1. Budget strip (Q1, server config): in-app 2 / 7 d, push 3 / 7 d, 1 a day each, Tips levels 2 / 1 / ½ / 0 a week, consent 1 / 7 d, commercial 1 / 14 d, discovery ≥ 3 d apart, offline allowance 1 (24 h), holdout 10%. Edit → drawer with step-up.
2. One row per catalog moment (plan §1.1 ids): moment, class, group, surfaces, **On** switch, shown (28 d), answered %, goal, holdout goal, difference. Cells under 5 people read «أقل من 5».
3. Off switch acts at once (operator D1 precedent), effective within the 60-second switch cache; row greys with «متوقفة منذ 4 كانون الأول».
4. Required and consent rows show a locked switch.

## 5. State inventory (A)

Placeholders still on the wireframe page, for the moments-designer:

| Placeholder on the page | Moment it serves | Surface |
|---|---|---|
| `[D? motion: save-expense Done · MUT-626 asset]` | Done, plain and the first second before the card | Phone save layer (existing asset; no new art) |
| `[D? motion: Done settle → compact header]` | The 350 ms settle when a tip is due (illustration scales down and up into the header) | Phone save layer (motion spec, not new art) |
| `[D? still: tip art · tip.scan]` | Tip card art (each tip's own still; 56 pt) | Phone Done card, phone Recent banner, portal card, portal Home notice |
| `[D? still: tip art · ask.invite_accountant]` | Same container, accountant offer | Same |
| `[D? motion: milestone inside Done · existing asset]` | Celebration inside Done | Phone; portal save confirmation (MUT-628) |
| `[MUT-1110 consent sheet / drawer]` | Consent opened after Done | Phone sheet, portal drawer (MUT-1110 art) |
| `[MUT-677 guide sheet]` / `[MUT-674 guide drawer]` | Show me how destination | Phone / portal |

| Screen / element | States |
|---|---|
| Phone save layer | countdown (unchanged) · Done plain (no tip; closes ≤ 1 s) · Done + celebration · Done → tip settle (350 ms) · **settled with tip card** · closing (Done/swipe/back/background) · swipe in progress (1:1, rubber-band at top) · Undo (no Done) · large text (no art, card scrolls, Done pinned, buttons stacked) · Reduce Motion (compact from start, 200 ms fade) · VoiceOver (no timer, order above) · RTL · dark · firm (restrained) |
| Tip card | shown (counted after 1 s) · not seen (closed < 1 s) · Show me how · Not now · Fewer like this → toast · Undo · ignored |
| Fewer toast | visible 5 s with Undo · undone · gone |
| Phone Recent banner (idle) | absent · shown · collapsing after an answer · toast |
| Portal save confirmation | strip only (no tip) · strip + card · card after the strip collapsed (6 s) · card focused (keyboard) · closed (✕ / Esc) · hidden by a drawer · 375 px · Reduce Motion |
| Portal Home notice (idle) | absent · shown · collapsing · toast |
| Tips segmented control | More · Normal · Fewer · Off · offline (disabled + «غير متصل») · failed (reverted + note) · largest text (2×2) |
| Product news row | on · off (Unsubscribed + turn back on) · hidden · failed |
| Session (phone) | normal · widget/quick action/share/Siri/notification (no slot) · cold launch before first action · offline with allowance · allowance spent |
| Person | normal · Tips Off · holdout |
| Operator Moments | loaded · moment off · locked rows · small-number cells · budget edit drawer · step-up · load failed |

## 6. Decisions

| # | Decision | Principle | Research |
|---|---|---|---|
| D1 | Best slot right after a save; idle fallback; never during capture, cold launch, or widget/quick action/share/Siri/notification sessions | P1, P5, P4 | research §1; Braze/Appcues caps don't decide timing |
| D2 | Required and consent keep their forms, bypass the wait, and are charged; consent ≤ 1 per 7 days | Responsibility, P5 | Appcues override that still counts |
| D3 | Celebration inside Done is free and wins Done over a tip (Q3) | Purpose, P5 | MUT-627 Done |
| D4 | Fewer like this only on tip cards; lowers the group | P3, Agency | Duolingo recency penalty; Monzo named categories |
| D5 | Fewer like this is undone, not confirmed | P3, Agency | |
| D6 | Tips keeps its name and place; segmented control of four | Familiarity, Simplicity | Monzo one place; QBO's missing in-app switch |
| D7 | Off never silences the accountant, period, consent or forced updates | Responsibility | QBO security mail; Monzo Ombudsman |
| D8 | Lowered groups survive a level change except More, which resets them | P3 | [model] |
| D9 | Holdout invisible | P8 | research steal 4 |
| D10 | Product news: mail row, outside the budget, default on, one-click off | P8, Responsibility | Monzo; RFC 8058 |
| D11 | One ledger per person; idempotent `clientEventId` | P4, P5 | Braze's in-app carve-out |
| D12 | Offline allowance 0–1 per 24 h (plan §1.5) | P4 | Airship quiet time spends anyway (avoid) |
| D13 | Operator switch acts at once; required/consent locked | Craft, Responsibility | operator D1 |
| D14 | No badges, no red dots | P5 | |
| D15 | **The tip card never holds the entry or the person**: the entry confirms before the card appears; Done stays the one filled button; no scrim | Agency, Simplicity | §8 F-1, F-2 |
| D16 | **No auto-close timer** on any tip card | Agency, Response (no artificial timers), P9 | §8 F-4 |
| D17 | **Any answer ends the save moment** (one tap, not "answer then Done") | P3 | §8 F-6 |
| D18 | Portal card never takes focus; Esc only from inside it; never on a deep-linked page visit | P1, Familiarity | §8 F-9 |

## 7. The pick

**A · Inside the pause (picked 2026-12-04).** The tip rides a pause already on screen: the save moment's Done on the phone, the save confirmation on the portal, today's banner spots as the idle fallback; Tips is a four-part segmented control in the same row.

Not picked (kept for the record): **B · A quiet place** (For you collection, Tips screen with lowered groups) and **C · A sheet at the next pause** (bottom sheet / corner card with ⋯). Nothing from them carried into A.

## 8. Apple-design pass on A (each finding: principle → change)

| # | Finding | Principle | Change |
|---|---|---|---|
| F-1 | With a tip, Done waited for a tap, so a fast logger felt held | Agency, Response | Done keeps its ≤ 1 s and the entry is confirmed before the card shows; the card arrives as Done settles and nothing waits on it. Without a tip Done is exactly today's |
| F-2 | The card's "Show me how" was a filled button next to Done: two primaries | Simplicity (hierarchy) | Card actions are outlined; Done is the only filled button and keeps its place |
| F-3 | The card appeared at once with the line, competing with the success beat | Spatial consistency, Hint in the direction | The success beat plays first; then the header settles up and the card rises from under the line on the same axis (the card grows out of the confirmation) |
| F-4 | An 8 s auto-close is an artificial timer, races reading, and fails VoiceOver/Switch Control | Response (audit artificial timers), Agency, Reduced motion & accessibility | No timer. Ends on Done, swipe down, back, background or a card action. "Ignored" defined by the ledger rule (§4 F1) |
| F-5 | Closing the layer was tap-only | Direct manipulation, Momentum projection, Interruptibility | Swipe down anywhere tracks 1:1, rubber-bands upward, closes or returns by release velocity; a tap on Done during the card's rise closes from the current position (no finish-then-close) |
| F-6 | Answering the card and then tapping Done was two decisions | Simplicity, P3 | Any card answer closes the whole save moment; Fewer like this shows its Undo toast on the screen underneath |
| F-7 | A haptic on the card would reward the tip like a success | Multimodal feedback (Utility, Causality) | One success haptic, on Done's frame, as today. None for the card, none for Fewer like this |
| F-8 | Rise and settle used a bouncy curve in the old mock | Springs (critically damped unless momentum) | Settle and rise: damping 1.0, response 0.35; swipe release: damping 1.0 with handed-off velocity; no overshoot anywhere |
| F-9 | Portal card could steal focus and Esc could close the wrong thing | Familiarity, Agency | Focus returns to the drawer trigger as today; card is a labelled landmark announced politely; Esc closes it only when focus is inside; ✕ added; never on a deep-linked page visit |
| F-10 | Portal card and the saved strip had one shared lifetime | Spatial consistency, Craft | The strip keeps Undo's 6 s and collapses out of the top of the same box; the card stays below it, same anchor |
| F-11 | Reduce Motion fell back to "no animation" without a plan for the settle | Reduced motion | Compact header from the first frame, 200 ms cross-fade for the card and the close |
| F-12 | Segmented control truncated at AX sizes in Arabic | Typography (respect text size), P9 | Wraps to 2×2 at the largest sizes; one adjustable element for VoiceOver |
| F-13 | Card on dark used a tint of the same weight as the save layer's tint | Materials (weight encodes hierarchy), Craft | Card sits on solid `surface` over the tinted layer, with a hairline `line` border; no translucency on translucency |

## 9. Rules a flow bends (for the planner)

1. **MUT-627 "Done ≤ 1 s"** is **kept**: Done's animation is unchanged; with a tip the layer stays open after Done until the person closes it. The only bend is that the layer's close isn't automatic when a tip is due.
2. **plan §1.6 `after_save`** fires at "save confirmation closed"; A needs the moment requested at confirm (countdown end / Confirm) so the card renders inside Done. A `next` answer that arrives after Done's 1 s is dropped for this save (no late card).
3. **mut-601 reminder cap** (1/day, 2/week) is superseded by the shared budget (Q1); the period still always gets a slot.
4. **MUT-611 "Not now ends the tip for good"** stays; `ignored` is new (ends after two).
5. **mut-601 "ar + en only"** extended to Hebrew (MUT-682/1034).
6. **Operator console ar+en only** (operator D6): no Hebrew on Moments.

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
| `momentClose` (portal ✕, a11y label) | إغلاق | Close | סגירה |
| existing `remindersTipsShowMe` | أرني كيف | Show me how | איך עושים את זה |
| existing `remindersTipsNotNow` | ليس الآن | Not now | לא עכשיו |
| existing `saveMomentDone` | تم | Done | סיום |
| `mailPrefsProductNews` / `hosted.mailPrefs.kind.productNews` | أخبار المنتج | Product news | חדשות המוצר |
| `mailPrefsProductNewsSub` | مرة في الشهر | Once a month | פעם בחודש |
| existing offline / failed | غير متصل · تعذّر الحفظ. حاول مرة أخرى. | Offline · Couldn’t save. Try again. | לא מחובר · השמירה נכשלה. נסו שוב. |

Removed with the pick (B/C only): `forYouLabel`, `forYouCount`, `tipsLoweredGroup`, `tipsRestore`, `tipsLoweredHeader`, `momentMore`, `momentTipsSettings`, the tip-group names.
No new string from the refinement: the portal card's landmark is labelled by the tip's own title; the swipe has no label.

Operator (ar/en): اللحظات Moments · الفئة Class · المجموعة Group · الواجهات Surfaces · مفعّلة On · عُرضت Shown · أُجيبت Answered · الهدف Goal · المجموعة الضابطة Holdout · الفرق Difference · متوقفة منذ {date} Off since {date} · أقل من 5 Under 5 · الميزانية Budget · داخل التطبيق In-app · إشعارات Push · بلا اتصال Offline · تعديل Edit.

Moment content in the wireframes is the existing MUT-602 deck (scan tip), existing milestone strings, mut-601 period copy and the mut-977 accountant ask. The invite-your-accountant card uses mut-601 F4's line «دع محاسبك يرى أيلول–تشرين الأول» until MUT-609's deck lands.

## 11. QA scenarios (feed MUT-1225/1226/1231/1248/1232/1233)

| Area / id | Scenario | Expect |
|---|---|---|
| `ios.moments.slot` | Save with no tip due | Done closes within today's timing; no card |
| | Save with `tip.scan` due | Done plays, then the card rises under the line; Done is the only filled button; no timer (wait 15 s: still there) |
| | Tap Done with the card up | Layer closes; ledger `ignored`; tip comes back once ≥ 3 days later; second ignore ends it |
| | Swipe down with the card up | Layer follows, closes past the threshold or on a fast flick; returns on a slow short drag |
| | Close within 1 s of the card appearing | `suppressed not_seen`; budget unchanged |
| | Fewer like this, then Undo | Layer closes; toast on Capture; after Undo the moment is due again |
| | Open from the widget, save | No card |
| | Celebration + tip due | Celebration in Done; no card |
| | Consent due | Done closes, consent sheet rises; no card that session |
| | VoiceOver on | Order line → card → Done; two-finger Z closes; no auto-close |
| | Reduce Motion on | Compact header from the start; card fades in |
| | Offline with allowance 1, two saves | At most one card; events post after reconnect, counted once |
| `ios.moments.tips` | Set Fewer on the phone, open the portal | Portal shows Fewer |
| | Off with an accountant message and a tip due | Accountant card shows; no tip card |
| | Largest text, Arabic, SE | Segments in 2×2, readable |
| `portal.moments.slot` | Save from the expense drawer with a tip due | Strip grows into a card; focus on the "New expense" button; card reachable by landmark; Esc inside closes it |
| | Deep link `/clients/…`, save there | No card on that visit |
| | Open another drawer with the card up | Card hides |
| `portal.moments.operator` | Turn `tip.scan` off | Stops on both surfaces within a minute; consent and required rows locked |
| `portal.mail.productNews` / `ios.settings.email` | Footer one-click off | Row reads Unsubscribed on both |
| holdout | Holdout person, tip due, save | Plain Done; Tips row still saves |

## 12. Changes from what Basel saw (tell him once)

1. **Done stays as fast as today.** The tip card now appears only after Done's normal ≤ 1 s beat (header settles up, card rises beneath); before, it appeared at once with Done.
2. **No 8-second auto-close.** The card stays until Done, a swipe down, back, or leaving the app; it never times out (VoiceOver-safe).
3. **One tap ends it.** Not now, Fewer like this and Show me how each close the whole save moment; Fewer like this's Undo toast appears on the screen underneath.
4. **Swipe down** closes the save moment with its card.
5. **Done is the only filled button**; the card's buttons are outlined.
6. **Portal card gets a ✕** and never takes focus; the saved strip with Undo keeps its own 6 s and leaves the card behind.
7. **Operator view**: ids follow the plan (`tip.scan`, `ask.invite_accountant`, …), the invite-your-accountant offer is a tip (discovery, group accountant), a Group column was added, and the budget shows his Q1 numbers.
8. B and C are gone from the page; the Tips control is the segmented one he saw.
