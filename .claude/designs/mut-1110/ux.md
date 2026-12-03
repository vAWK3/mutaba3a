# MUT-1110 Consent engine: UX, IA and flows

ux-architect (plan-mut-1110, lane app-2), 2026-12-03. Inputs: `research.md`, `shape.md`, Basel's epic rules of 2026-12-03, today's code (`usage_prompt_sheet.dart`, `usage_prompt_gate.dart`, `push_ask_sheet.dart`, `passkey_suggestion.dart`, portal `UsagePrompt.tsx`, `HostedShell.tsx`, `UsageSwitchRow.tsx`), `push/service.ts`, `accountants/unclaimed-sweep.ts`, the privacy policy's usage section.
Companions: `copy-deck.md` (every string), `wireframes.html` (3 phone + 3 portal alternatives), `claude-design-brief.md` (CD-1..CD-3).
**Status: waiting on Basel's picks** (Q2 phone form, Q3 portal form, Q4 copy, Q1 one answer per person). Everything below holds for every alternative unless it names one.

Principles are cited by number from `agents/ux-architect.md`: P1 starts where they are, P2 nothing to set up, P3 fewest decisions, P4 survives interruptions, P5 calm, P6 feels physical, P7 Arabic first, P8 says only what's needed, P9 accessible. Apple foundations (apple-design §16) are cited by name: Responsibility, Agency, Familiarity, Simplicity, Craft.

## 1. Information architecture

### Objects and names

| Object | en | ar | he | Notes |
|---|---|---|---|---|
| Ask (one consent or permission question) | ask | طلب موافقة | בקשת הסכמה | Internal name; never shown |
| Catalog entry | — | — | — | `{id, version, scope, illustration, title, taken[], notTaken[], accept, decline, reask}`; ids `usage_analytics` v2, `notifications_desk` v1 |
| ✓ list | Included | يشمل | כולל | Screen-reader group label only (Q-C1) |
| ✗ list | Never included | لا يشمل أبدًا | לעולם לא כולל | Same; carries the CD-3 motif |
| Usage counts (the feature) | Share usage counts | مشاركة إحصاءات الاستخدام | שיתוף נתוני שימוש | Replaces "anonymous usage" / «الاستخدام المجهول» everywhere |
| Unclaimed-account alerts | Unclaimed-account alerts | تنبيهات الحسابات غير المستلَمة | התראות על חשבונות שטרם נתקבלו | Accountants only |
| Answer | — | — | — | `{consentId, version, choice: yes|no, surface, answeredAt}`; never shown as a thing |

### Where each lives

| Ask | Phone (iOS/Android) | Portal | Change later |
|---|---|---|---|
| `usage_analytics` | Ask over Capture after sign-in (gate wraps Capture, as today) | Ask on Home after sign-in | Phone: Settings › Privacy › "Share usage counts" (toggle). Portal: You › App › same label (toggle stays, per epic) |
| `notifications_desk` | Ask over Client books right after the first client's sheet closes (MUT-780 moment) | — (no web push) | Phone: Settings › Privacy › "Unclaimed-account alerts · On/Off" (new row, accountants only). Off → opens the system Settings page |

No new navigation. The engine is a presentation, not a place (P1, Simplicity): asks appear where the person already is and live afterwards as one row each in the Settings/You pages people already know.

## 2. Entry points and timing

### Phone, usage (`usage_analytics`)

Order of first-run sheets (keeps `passkey_suggestion.dart` D2, so two sheets never stack, P5):

1. Router's owed screens (closing, locked, terms, welcome) — none of ours.
2. **App Lock nudge** (`AppLockDisabled.promptPending`) — settles first.
3. **Usage ask** — opens when App Lock is settled **and the person-scope answer is known** (see "server truth" below).
4. **Passkey suggestion** — waits until usage is settled (`UsageStatus.on|off|unavailable`).

**Server truth before asking (Q1-A).** The gate opens the ask only from a server `Me` (not an offline launch's cached copy, the same D3 rule passkeys use). The answer arrives on `Me` as `consents.usage_analytics = {version, choice}` or absent. Absent, or `choice: no` at `version < 2` whose source is the **prompt or a legacy v1 upload**, with no re-ask used → ask. A yes at any version → never ask (rule: yes is never re-asked). A deliberate "off" from Settings/You (`prompt: settings`) is final at any version: never re-asked (planner refinement, 2026-12-03). This is what stops a second device and a sign-in after sign-out from asking again (P4, Responsibility).

**Offline launch, never answered**: no ask this launch (we can't know if another device answered). Analytics stays off; the next launch with a server `Me` asks. Cost: one launch later; benefit: nobody is asked twice (P5).

### Phone, notifications (`notifications_desk`)

- Moment: the accountant closes the sheet of their first client (MUT-780 `askForPushAfterFirstCustomer`, unchanged trigger). Learned from Duolingo/Signal: ask after a value moment, not at launch (research steal 4).
- Device scope: answered per device. A second phone is asked once, at the next client it adds there (the trigger stays "first client added on this device after sign-in"). Planner: confirm `PushCoordinator` keeps that rule.
- If any other sheet is up (passkey suggestion from the same launch), the engine queues it: one ask visible at a time, never two in a row within the same minute; the queued ask waits for the next Client books visit.
- Future catalog entries (MUT-1003 check-in, MUT-606 reminders) declare their own trigger in code; the screen, lists and buttons come from the catalog only.

### Portal, usage

- Shown on **Home only**, the first Home render after sign-in with no answer for the person (server truth, same rule as phone).
- **Never blocks a deep link.** An accountant who opens `/clients/…` from an email reaches that page with no ask. The ask waits until Home is next opened (P1: their need is the link, not our question). Alternative A (centered dialog) and C (full-page step) respect this only through this rule; B (drawer) is non-modal and could even show beside a deep-linked page, but keeps the same Home-only rule for one predictable moment (Familiarity).
- Order with the trial reminder (first-sign-in variant): the reminder first, the usage ask after it closes. Terms step before both.
- Local mode (`local` in `HostedShell`) never shows it, as today.

## 3. Journeys

**First time (phone).** Signs up → terms → welcome → App Lock nudge → lands on Capture; the ask rises over the keypad. In two seconds: picture, «هل تشارك إحصاءات الاستخدام؟», four ✓, four ✗ beside the shield-like CD-3 motif. Taps «مشاركة» or «عدم المشاركة»; the sheet goes back down; the keypad is right there (P1). Passkey suggestion may follow (server-due only).

**First time (portal).** Signs in on the laptop → Home. Answered on the phone already? Nothing shows (Q1-A). Not yet: the ask shows (form per pick); Home stays readable behind or beside it.

**Re-ask (v1 decliners).** Same screen, same copy, no "we changed this" line (P8). Who sees it: a server answer `no@v1` given at the prompt or uploaded once from the device as `source: legacy`, or a device with a local v1 "Not now" not yet uploaded. Shown once; a v2 "Don't share" is final. **Not** re-asked: anyone who turned it off themselves in Settings/You (a deliberate off is final at any version). A v1 yes: never shown; it is carried as yes@v1 and counts stay on.

**Second device.** Signs in on an iPad or the portal after answering on the phone → no ask; Settings/You toggle already shows the answer. If both devices are first-run at the same moment and both show the ask, the later answer wins (`answeredAt`) and the other device adopts it on its next `Me` — a rare double ask, accepted (no lock across devices).

**The hundredth time.** Nothing. The only trace is one toggle in Settings/You (P5).

**Accountant notifications.** Adds the first client → closes the client sheet → ask rises: CD-2, «هل نُعلمك بالحسابات غير المستلَمة؟», 3 ✓, 3 ✗. «تفعيل التنبيهات» → system dialog → Allow: registered, row shows "On"; Don't Allow: row shows "Off", nothing else (no banner, no re-ask). «بدون تنبيهات»: nothing registered, row shows "Off", never asked again on this device.

## 4. Flows and edges

### F1 Usage ask, phone

| Step | What happens |
|---|---|
| 1 | Gate conditions true (§2) → sheet opens (A), page pushes (B) or card appears (C). **No analytics event**: the SDK isn't loaded; the view is not counted (epic rule). |
| 2 | Only an answer closes it: no drag-to-dismiss, no tap-outside, Android back does nothing (as today's `PopScope(canPop:false)`). |
| 3a | **Share** → local state `on` at once, SDK starts, `analytics_opted_in {prompt:first_run}` sent (existing event, after the yes), answer queued to server; closes. |
| 3b | **Don't share** → local `off`, nothing sent to PostHog; answer queued to server; closes. |
| 4 | Server stores the answer and increments the anonymous count (consent, version, surface, choice) in one transaction. |

Edges:
- **Offline at answer time**: the answer is applied locally and the sheet closes like online (P4, P5: no error for something that will sort itself). It's queued in the outbox (same idempotent outbox pattern as entries) and sent on reconnect. Settings › Privacy shows the toggle at the chosen value with the caption «بانتظار الاتصال» until delivered. No banner on Capture.
- **Answer fails to reach the server** (5xx/timeout): same as offline, retried with backoff. 4xx with an unknown consent version (old app, new catalog): kept locally, dropped from the queue, logged to Sentry once. Never re-ask because of a delivery failure.
- **Signed out mid-ask** (session expired, remote sign-out): the sheet closes with the sign-out; no answer recorded; the next sign-in decides again from the server.
- **Second device already answered** (server answer arrives while the ask is open, e.g. the `Me` refresh races): the ask stays until answered (never vanishes under a finger, P6); the new answer is sent and the later one wins. Rare.
- **Reduce motion**: no slide; a 200 ms cross-fade (`MMotion.reduceMotionFade`); the illustration shows its still.
- **Largest Dynamic Type on iPhone SE (375×667, AX5)**: illustration hidden above `textScaler > 1.6` (it's decorative, P9); title wraps to 3 lines; the lists scroll inside the sheet; the two buttons stay pinned at the bottom, stacked full-width in the same style (accept first in reading order, as in every alternative), each ≥ 48 pt. Scroll indicator visible; nothing truncated.
- **VoiceOver/TalkBack**: focus lands on the title; order title → "Included, 4 items" → items → "Never included, 4 items" → items → Share → Don't share. Illustration and marks excluded. Escape gesture (two-finger Z) does nothing, matching "only an answer closes" — say so in the plan's a11y note.
- **RTL**: lists start at the right; ✓/✗ marks on the reading-start side; CD-3 motif on the reading-start side of the ✗ list; button order follows reading order (accept at the right in ar/he).
- **Dark**: tokens from `MColorsDark`; CD-1/2/3 dark variants.

### F2 Notifications ask, phone

| Step | What happens |
|---|---|
| 1 | First client's sheet closes → `PushCoordinator.shouldAsk()` → ask opens (same engine, same form as F1). |
| 2a | **Turn on alerts** → ask closes → OS dialog. Allow → token registered with the server, row "On". Don't Allow → nothing registered, row "Off". No in-app reaction either way (P5). |
| 2b | **No alerts** → nothing registered, `push_asked_v1` set, row "Off". Never shown again on this device. |
| 3 | Device scope: the answer stays on the device; the server gets only the anonymous count (consent, version, surface, choice). |

Edges:
- **System dialog denied**: row "Off"; tapping it opens iOS Settings › MTB3A › Notifications. No nag, no badge, no "you'll miss…" copy (P5, Agency).
- **iOS already decided** (permission granted or denied earlier, e.g. reinstall with a kept setting): skip the ask entirely, reflect the OS state in the row. Only `notDetermined` gets the ask (Familiarity: never show a yes that can't work).
- **Offline at answer**: the OS dialog works offline; token registration retries on reconnect (existing `PushCoordinator`).
- **Signed out before registration finishes**: registration is dropped with the session (existing behaviour); the next sign-in doesn't re-ask (device flag) but re-registers if the OS permission is granted.
- **Android 13+**: same flow with `POST_NOTIFICATIONS`; Android 12 and lower have no runtime dialog: accept registers directly.

### F3 Usage ask, portal

| Step | What happens |
|---|---|
| 1 | First Home render after sign-in, no server answer → ask shows (A dialog / B drawer / C step). No event before a yes. |
| 2 | Focus: A and C move focus to the title; B moves focus to the drawer title only when Home was the landing page (never steals focus from a deep-linked page — it isn't shown there anyway). |
| 3 | Share / Don't share → `choosePortalUsage(on|off, 'first_run')` + server answer; closes. |

Edges:
- **Offline / server failure**: as F1 (applied locally, queued, retried while the tab is open; on the next sign-in the server answer decides). The You › App toggle shows «بانتظار الاتصال» while queued.
- **Signed out in another tab**: the ask closes with the session.
- **375 px**: A becomes a bottom-anchored card (full width, 16 px gutters), B becomes a bottom panel up to 85% height with internal scroll, C stays a page. Buttons stacked full width under 420 px.
- **Keyboard**: Tab order = title (programmatic focus) → lists (not focusable, read by the reader) → Share → Don't share. A: focus trapped; **Esc does nothing** (cost: breaks the dialog convention, §6 D5). B: not trapped; F6/landmark navigation reaches it as `complementary` region labelled by its title. C: normal page.
- **Zoom 200% / large text**: lists wrap; no fixed heights; the drawer scrolls inside.

## 5. State inventory

| Screen | States |
|---|---|
| Phone ask (A/B/C) | hidden (answered, not due, offline launch, unavailable build) · **first ask** · **re-ask v2** (identical) · answering (buttons respond on press, 120 ms `MMotion.press` scale 0.96; no spinner, the answer is local) · closing (sheet back to its origin, `MMotion.nav` 420 ms spring; reduce motion: fade 200 ms) · large text (illustration hidden, lists scroll, buttons stacked) |
| Phone Settings › Privacy › "Share usage counts" | On · Off · On/Off + «بانتظار الاتصال» (queued) · absent (build without a key) |
| Phone Settings › Privacy › "Unclaimed-account alerts" | absent (not an accountant, or never asked) · On · Off (declined in app or in system) — tap Off → system Settings |
| Phone notifications ask | hidden · first ask · system dialog up (ours closed) · never re-ask (no re-ask state) |
| Portal ask (A/B/C) | hidden (answered, not on Home, local mode) · first ask · re-ask v2 (identical) · 375 px variant · closing |
| Portal You › App toggle | On · Off · queued caption · absent |

## 6. Decisions

| # | Decision | Principle | Research example |
|---|---|---|---|
| D1 | Lists replace the body: ✓ 4 / ✗ 4 (notifications 3/3), up to 4 words each, nouns | P8, Simplicity | Apple privacy labels, Play Data safety (research §4) |
| D2 | Buttons are the same component, same colour, same size, side by side where they fit; stacked in reading order where they don't. Labels name the act («مشاركة» / «عدم المشاركة»); "Not now" retired | Agency, Responsibility (B2) | Apple "Share / Don't Share", GOV.UK equal buttons |
| D3 | One recurring motif (CD-3) beside every ✗ list, so the second ask is recognised by the picture | Familiarity, P5 | WhatsApp's repeated lock |
| D4 | Ask only from server truth; offline launch skips; a yes never re-asked; a prompt/legacy v1 no re-asked once; a Settings/You off is final | P4, Responsibility | Research avoid 4 (no repeated asks), Amendment 13 |
| D5 | Portal ask on Home only; deep links never wait for it | P1 | Research avoid 5 |
| D6 | Phone ask is not dismissible (only an answer closes it), as today and as App Lock's nudge | P3 (one decision, then gone forever), Familiarity within the app | Today's `usage_prompt_sheet.dart` |
| D7 | Offline/failed answer: local first, quiet queue, status only in Settings | P4, P5 | Our outbox pattern |
| D8 | Illustration hidden at large text and from screen readers | P9 | Apple HIG: decorative images excluded |
| D9 | Notifications: in-app ask first, OS dialog only after our yes; OS "notDetermined" only | Familiarity, P5 | Signal, Duolingo pre-prompt |
| D10 | No visible list headings (recommended, Q-C1) | P8 | Apple privacy label rows read without headers once the icon is learned |

## 7. Alternatives (details in `wireframes.html`)

**Phone**
- **A Sheet with both lists** *(recommended)* — today's place (bottom sheet over Capture), today's rule (only an answer closes it), now with CD-1, title, ✓ list, ✗ list on a tinted block with CD-3, two equal buttons pinned. Best at: keeps the keypad in sight (P1), matches App Lock's sheet (Familiarity), scrolls at AX sizes. Costs: tight on SE with the illustration (hidden at large text). Learns from Apple's Analytics screen + privacy labels.
- **B Full-screen step** — the ask is a page between sign-in and Capture: big CD-1, display title, the lists in two cards, buttons at the bottom. Best at: room at the largest text, onboarding feel. Costs: hides Capture (the reason they came), makes a small question look big, one more "screen" in the first run. Learns from Monzo/Signal.
- **C Compact card, ✗ behind a row** — a centred card: small CD-1 beside the title, ✓ list, one row "CD-3 · Never included · 4" that expands in place, buttons. Best at: smallest footprint, SE without scrolling. Costs: the reassurance (✗) is one tap away, the very thing that failed when hidden in a body; expanding adds a decision (P3). Learns from WhatsApp's encryption row.

**Portal**
- **A Centered card** — a modal dialog over Home with a scrim. Best at: unmistakable, familiar consent form. Costs: reverses B1; Esc can't close it (no default answer); blocks Home while open.
- **B Drawer** *(recommended)* — a non-modal panel from the inline-end edge (left in ar/he), no scrim; Home stays usable; stays until answered. Best at: keeps B1's spirit (never blocks), room for the lists, clean keyboard story (a labelled region, no trap). Costs: easier to ignore while working; on 375 px it becomes a bottom panel over half the page.
- **C Full-page step** — a page between sign-in and Home. Best at: zero layout conflict, best at zoom. Costs: an extra step on the way to work, feels like a gate; deep links must bypass it (they do, D5).

## 8. Apple-design pass (all alternatives; findings to keep in the refinement)

- **Response (§1)**: buttons react on press (`MMotion.press`, scale 0.96), not on release; the answer is local, so the close starts the same frame. *Craft.*
- **Spatial consistency (§7)**: phone sheet leaves the way it came (down); portal drawer exits to its own edge (inline-end, so left in RTL); the system dialog appears only after ours is gone (no stacking). *Familiarity.*
- **Springs (§4)**: sheet and drawer use `MMotion.spring` (critically damped, no overshoot: nothing was flicked). No bounce on a consent screen. *Calm (P5).*
- **Reduced motion (§14)**: cross-fade 200 ms, illustration still; `prefers-reduced-transparency` → portal drawer solid surface, no blur. *P9.*
- **Materials (§12)**: phone A uses a dim scrim (modal task: dim to focus); portal B uses no scrim (parallel panel: separate to keep flow). *Simplicity.*
- **Typography (§15)**: title in Thmanyah Serif Display (`MText` title role scaled to 24 on the sheet) with tight leading; list items body 16/1.6; Hebrew falls to Plex Sans Hebrew / Frank Ruhl (MUT-682). *P7.*
- **Haptics (§13)**: none. A consent answer is not a success moment; a haptic would reward one answer over the other. *Agency / B2.*

## 9. Technical frame: what breaks or bends a UX rule (for the planner)

1. **Group labels aren't in the catalog shape** — fine: the engine owns "Included / Never included" (copy-deck §1), so the frame stays as decided. Every future ✓ item must read as "what's included" (worked for notifications: "This phone's alert address").
2. **Server truth vs. offline-first ask** — with Q1-A the phone must not ask from a cached/offline `Me`, or a second device asks again. The gate needs `Me.consents` (server) before deciding; add it to the `Me` payload rather than a separate fetch (no extra request at launch).
3. **"Not now" semantics in v1 data** — the legacy upload must map v1 "Not now" to `no@v1, source: prompt|legacy` (re-ask once) and v1 yes to `yes@v1` (never re-ask). A v1 Settings off must upload as `source: settings` (final), so the answer record needs that `source`/`prompt` field; today's Keychain `analytics_choice_v1` may not distinguish a Settings off from a prompt decline — if it can't, treat it as prompt (re-ask once), the safer reading for consent. If a device cleared its v1 answer at sign-out, it's a first ask (shape risk, same outcome).
4. **The notifications ✓ item "This phone's alert address"** is a fact the privacy policy doesn't state today; MUT-1116 should add one line on push tokens, or the item goes.
5. **"Ads or offers"** (✗ on notifications) binds every future alert kind. If Basel agrees, put it in ADR-380 as a catalog rule: a `notifications_*` entry may never send marketing.
6. **Usage toggle label** shares `usageTurnOn` with the old button today; the new button "Share" needs a separate toggle key (`usageToggleLabel`), or the Settings row reads "Share" alone.
7. **Anonymous counts must not leak through timing**: counting in the same transaction as a person's answer is fine; the operator read-out must not show counts per day for tiny numbers (a single yes on a quiet day is a person). Suggest weekly buckets and hiding cells under 5.

## 10. QA scenarios (release-qa)

Phone: `qa/features/ios/consent.yaml` (new area `consent`; retire the prompt scenarios in `analytics.yaml` that assert the old strings). Portal: mini-crm `qa/features/portal/consent.yaml` (new area; reword `usage-analytics.yaml`'s `prompt-silent-until-chosen` and `opt-in-counts`). QA builds keep `SENTRY_ENABLED=false`, `POSTHOG_ENABLED=false` with the local PostHog stub, as today.

### `ios.consent.usage` (tier: core — sending before consent would count everyone without asking)

| Scenario | Steps (as the user says them) | Expect |
|---|---|---|
| first-ask-share | Sign up a new account, skip App Lock, wait on Capture; answer Share | The ask shows the title, 4 ✓ and 4 ✗ items and two equal buttons; nothing reaches PostHog before the answer; after Share, `analytics_opted_in` (first_run) is sent, the ask closes, Capture's keypad is usable; Settings › Privacy shows "Share usage counts" on |
| first-ask-decline | Sign up, answer Don't share | Ask closes; no PostHog request at all; toggle off; server count for usage_analytics v2 phone "no" +1 |
| answered-elsewhere | Answer Share on the portal for the QA account, then sign in on the phone | No ask on Capture; toggle on |
| sign-out-sign-in | Answer Don't share, sign out, sign back in | No ask; toggle off |
| reask-v1-decliner | Seed the account with a legacy `no@v1` answer; sign in | The ask shows once; answer Don't share; sign out and in: no ask |
| yes-never-reasked | Seed `yes@v1`; sign in | No ask; toggle on |
| settings-off-final | Seed `no@v1` with source settings; sign in | No ask; toggle off |
| offline-answer | Turn on airplane mode on Capture with the ask up; answer Share; open Settings; turn airplane mode off | Ask closes at once; Settings shows on + "Waiting for connection"; after reconnecting the caption goes and the server holds yes@v2 |
| order-with-app-lock-and-passkey | Sign up with passkey suggestion due | App Lock nudge, then the usage ask, then the passkey suggestion; never two at once |
| large-text-se | On "QA iPhone Small", set text to the largest accessibility size; sign up | Illustration hidden; title, every item readable by scrolling; both buttons visible without scrolling, same style, ≥ 48 pt; restore text size after |
| rtl-dark-voiceover | App in Arabic, dark mode; read the ask with VoiceOver | Order: title, "يشمل، 4 عناصر", the 4 items, "لا يشمل أبدًا، 4 عناصر", the 4 items, «مشاركة», «عدم المشاركة»; illustration not read |

### `ios.consent.notifications` (tier: secondary)

| Scenario | Steps | Expect |
|---|---|---|
| allow-then-system-allow | As an accountant, add the first client and close its sheet; Turn on alerts; Allow in the system dialog | Our ask (CD-2, title, 3 ✓, 3 ✗, two equal buttons) then the system dialog; a push device is registered; Settings row "On" |
| allow-then-system-deny | Same; Don't Allow in the system dialog | Nothing registered; Settings row "Off"; no banner or message anywhere; add a second client: no ask |
| decline | Add the first client; No alerts | No system dialog; nothing registered; row "Off"; second client: no ask |
| os-already-decided | With notifications already denied for the app in iOS Settings, add the first client | No ask; row "Off" |
| off-row-opens-settings | Tap the "Off" row | iOS Settings opens on MTB3A's notifications (`manual: true` if the harness can't assert the system app) |

### `portal.consent.usage` (tier: core)

| Scenario | Steps | Expect |
|---|---|---|
| home-first-ask | Sign in as a new person; wait on Home | The ask shows (form per pick) with title, 4 ✓, 4 ✗, two equal buttons; no PostHog request |
| share | Press Share | `analytics_opted_in` first_run sent; ask gone; You › App toggle "Share usage counts" on |
| decline | Press Don't share | No PostHog request; ask gone; toggle off; reload: no ask |
| deep-link-not-blocked | As a new accountant, open a client link `/clients/<id>` straight after sign-in | The client page shows with no ask and focus on its heading; then open Home: the ask shows |
| answered-on-phone | Answer on the phone first; sign in on the portal | No ask |
| keyboard | Use only the keyboard on Home with the ask up | Focus lands on the title; Tab reaches Share then Don't share; Enter answers; (A) Esc does nothing; (B) focus can leave to the page |
| mobile-375 | At 375 px wide, Arabic | Ask fits with 16 px gutters, no horizontal scroll, buttons stacked same style, RTL order |
| reask-v1 | Seed `no@v1` (prompt) | Shown once; after Don't share and a reload, not shown |
| settings-off-final | Seed `no@v1` from You › App; sign in | No ask |
