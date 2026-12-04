# MUT-1222 Moments engine: technical plan (epic-ops planner, 2026-12-04)

Branch `plan/mut-1222` in mini-crm (this folder) and in mutaba3a-flutter (`docs/spikes/mut-1222/README.md`
points here). Source of truth: the tickets. Read with `shape.md`, `research.md`, `ux.md`, `wireframes.html`,
`adr-draft.md`. ADR numbers are provisional (ADR-441..444): ADR-440 is already taken on another branch;
renumber at merge.

## 0. What exists (inventory, 2026-12-04, origin/mac-main)

- Server per-ask state: ADR-383 `server/src/prompts/policy.ts` (`users.prompts`, `organizations.prompts` JSON:
  rhythm, inviteAccountant, notifications, dailyCheckin, backoff.<kind>, feature.<id>), ADR-384 feature picker
  `prompts/feature-catalog.ts` + `GET /v1/me/prompts/next`. Older own columns: `users.passkeyPrompt` (MUT-370),
  `users.trialPrompt` (MUT-418), `getStartedDismissedAt` (MUT-675).
- Consent engine (ADR-386): `server/src/consent/catalog.json` + `rules.ts shouldAsk`, `consent_answers` (latest
  answer only), `GET/PUT /v1/me/consents`, Flutter byte-identical copy `assets/consent/catalog.json`.
- Prefs: `users.reminderPrefs` `{kinds, bestTime, daysOff, tips:boolean}` (`reminders/prefs.ts`); mail prefs as
  User columns + `mailPrefs` JSON (`email/unsubscribe.ts` OPT_OUT_MAILS, RFC 8058 headers, HMAC tokens).
- Push: FCM only (`server/src/push/service.ts notifyUser`), today only the daily check-in sweep sends. Phone
  reminders are local (`reminder_planner.dart`, caps from `REMINDER_CAP_PER_DAY/WEEK` env via period-status
  `reminderDefaults`, Sunday-start week, back-off, 3 learned slots, quiet 21:00–08:30, single-planner phone rule
  `schedulesReminders`).
- Phone gate chain: nested widgets in `app_router.dart` L262-273 (AppLockPrompt → UsagePrompt → PasskeySuggestion
  → Rhythm → DailyCheckin → UpdateNudge → IssueOffer/SetupHint → PlanLimitReceipt) around CaptureScreen; feature
  prompt card + back-off line on Recent; per-launch in-memory "once" sets; stores in flutter_secure_storage.
  Entry point: `CaptureSource {app, siri, widget, quickAction, share, mcp}` exists per capture link, but no
  session-level value reaches the gates.
- Portal: hand-ordered `LandingNotices.tsx` stack (Security, UsageNotice, Trial, Passkey, SecondWayIn,
  MalafatCreated, FirmOn, FeaturePrompt), `ConsentAsk` drawer via `useUsageAsk`, Home cards GetStarted +
  CheckinOffer, `PilotMilestones` celebration. No invite-accountant card anywhere (phone parses the key only).
- No runtime settings table (operator switches are env); operator console `/v1/operator/*` (`User.operatorAt`).
- Usage: pilot scale (PostHog 304889, production, 60 days: ~10 portal people, 4 phone loggers); no prompt events.

## 1. Architecture (ADR-441 draft): one catalog, one ledger, one arbiter

### 1.1 Catalog (contract)

Canonical `server/src/moments/catalog.json`, validated at boot by `moments/catalog.ts` (zod), documented in
`docs/moments/README.md`; Flutter keeps a byte-identical copy `assets/moments/catalog.json` with its sha256 pinned
(the consent/events.json parity pattern). Portal imports the server file.

```json
{ "version": "1.0.0",
  "classes": ["required","consent","service","accountant","celebration","discovery","commercial"],
  "moments": [
    { "id": "consent.usage_analytics", "class": "consent", "surfaces": ["phone","portal"], "interrupting": true,
      "source": { "kind": "consent", "consentId": "usage_analytics" },
      "group": null, "goal": "consent_accepted", "expiryDays": null, "tipsScaled": false },
    { "id": "ask.notifications", "class": "consent", "surfaces": ["phone"], "interrupting": true,
      "source": { "kind": "prompt", "key": "notifications" }, "goal": "push_enabled", "tipsScaled": false },
    { "id": "ask.rhythm", "class": "service", "surfaces": ["phone","portal"], "interrupting": true,
      "source": { "kind": "prompt", "key": "rhythm", "scope": "profile" }, "goal": "rhythm_set" },
    { "id": "tip.scan", "class": "discovery", "surfaces": ["phone","portal"], "interrupting": true,
      "source": { "kind": "prompt", "key": "feature.scan" }, "group": "capture", "goal": "receipt_scanned",
      "goalWindowDays": 14, "expiryDays": 45, "tipsScaled": true, "ladder": { "after": ["entries>=5"] } },
    { "id": "gate.update_forced", "class": "required", "surfaces": ["phone"], "interrupting": true,
      "source": { "kind": "client", "detector": "update_nudge" }, "tipsScaled": false }
  ] }
```

- `source.kind`: `prompt` (state lives in ADR-383 `prompts` JSON, key unchanged, so no state migration),
  `consent` (state in `consent_answers`, `shouldAsk` decides), `client` (detected on the phone or portal: update
  nudge, plan limit, milestones, streak, welcome, App Lock, passkey; the client sends it as a candidate),
  `server` (detected on the server: period due, owed, accountant message, product signals).
- Full v1 list (≈24 moments) is MUT-1223's catalog table in `ux.md` §Catalog; every entry carries class, surfaces,
  interrupting, source, goal, done rule, expiry, group.
- A test fails when a catalog `prompt` key has no ADR-383 policy, a `consent` id is not in the consent catalog,
  or a `client` detector has no implementation in either client (parity list in each client).

### 1.2 Ledger

New table `moment_events` (migration `…_mut1224_moment_events`), person-scoped, `onDelete: Cascade`, registered in
`prisma-purge-tables.ts`:

| column | type | note |
|---|---|---|
| id | uuid | |
| userId | uuid | index (userId, at) |
| profileId | uuid? | for profile-scoped moments |
| momentId | varchar(64) | catalog id |
| class | varchar(16) | denormalised for budget queries |
| kind | varchar(12) | `shown` · `answered` · `sent` (push) · `opened` · `goal` · `suppressed` (meta.reason: `holdout` · `expired` · `not_seen` · `switched_off`) |
| channel | varchar(12) | `phone` · `portal` · `push_local` · `push_server` · `email` |
| answer | varchar(16)? | ADR-383 answers + `fewer_like_this`, `ignored`, `undo` |
| interrupting | bool | |
| at | timestamptz | event time (client clock for offline, clamped to [now-7d, now+5min]) |
| clientEventId | varchar(64) | unique (userId, clientEventId): idempotent retries and offline reconcile |
| meta | jsonb? | slot, entry, appBuild; never content, names or amounts |

Retention 13 months (the daily prune job, ADR-281 d12). No content is stored.

### 1.3 Budget (ADR-442 draft; values are server config, decided by Basel 2026-12-04: Q1 as below, Q2 accountant spends never blocked, Q3 in-confirmation celebrations free)

Rolling 7 days per person (not calendar week: no Sunday cliff), read from `moment_events`:

| class | interrupting in-app | push | rule |
|---|---|---|---|
| required | bypass, recorded | n/a | never refused |
| consent | spends | n/a | never refused by the budget; at most 1 consent moment per 7 days |
| service | spends | spends | never refused by budget; still ≤1 per day per channel |
| accountant | spends | spends | never refused (MUT-977 cadence caps it); Basel Q2 |
| celebration | inline in the save confirmation: free; own sheet: spends | never push | ≤1 per day |
| discovery | only from what's left | only from what's left | Tips level: More 2/wk · Normal 1/wk · Fewer 1 per 14 d · Off 0; ≥3 days apart |
| commercial | only from what's left | never push | ≤1 per 14 days; Off → 0 |

Totals: `MOMENTS_INAPP_PER_WEEK=2`, `MOMENTS_PUSH_PER_WEEK=3`, `MOMENTS_INAPP_PER_DAY=1`, `MOMENTS_PUSH_PER_DAY=1`
(env, like `REMINDER_CAP_*`, which they supersede; period-status `reminderDefaults.caps` reads them). Learning
(MUT-1230) multiplies the totals by 0.5–1.5 per person, floors 1/1, ceilings 3/4.

Choosing: candidates = server-eligible ∪ client candidates; drop off-switched, done, expired, ineligible
(re-checked now), holdout-hidden (discovery only), surface-mismatched; order by class rank, then **age** (days since
first eligible, kept in `prompts` JSON `firstEligibleAt`, so aging survives); return the first whose class rule and
the budget allow. Aging guarantees a waiting moment rises within its class. Expiry drops a moment `expiryDays` after
first eligible (`suppressed` row, reason `expired`).

### 1.4 API (OpenAPI first; additive)

- `GET /v1/me/moments/next?surface=phone|portal&slot=after_save|idle|launch&entry=app|widget|quick_action|share|siri|deeplink&candidates=gate.update_soft,celebration.entries_100&profileId=`
  → `{ moment: { id, class, interrupting, source, payload } | null, allowance: { inApp, push, validUntil }, tipsLevel, holdout }`.
  Entry ≠ app → `moment: null` except `required` (server-side copy of the phone rule, so the portal and future
  clients can't get it wrong). `payload` = ids/counts only, never copy (clients render deck keys, ADR-384 rule).
- `POST /v1/me/moments/events` `{ events: [{ clientEventId, momentId, kind, answer?, channel, at, profileId?, meta? }] }`
  (≤50) → `{ accepted, duplicates }`. An `answered` event with a `prompt` source applies ADR-383
  `applyPromptAnswer` in the same transaction (one call instead of two); `consent` answers keep `PUT /v1/me/consents`
  (versioned, audited) and the server writes the ledger row from there.
- `GET /v1/me/moments/push-plan?days=7` → `{ pushLeft, perDay, serverPushesPlanned: [{at, momentId}] }` for the phone planner (MUT-1228).
- Old clients: `/v1/me/prompts/*`, `/v1/me/prompts/next`, consent PUT and the daily-check-in sweep each write
  ledger rows (`channel` from the platform header), so an old app still counts. `/v1/me/prompts/next` keeps working
  and starts honouring the budget (returns null when the budget is spent).
- Tips level: `reminderPrefs.tipsLevel` `more|normal|fewer|off`; read maps legacy `tips:true→normal`,
  `false→off` with no write; PUT accepts both (`tips` boolean kept for old apps: `true` = keep level if not off
  else normal, `false` = off).
- Operator: `GET /v1/operator/moments` (catalog + switch + 30-day counts), `PUT /v1/operator/moments/{id}` `{enabled}`
  stored in new table `moment_switches (momentId pk, enabled, updatedBy, updatedAt)`, audited; read through a
  60-second in-process cache. `GET /v1/operator/moments/person?email=` (learned values, MUT-1230).

### 1.5 Offline allowance (phone)

`allowance.inApp` (0–1) and `validUntil` (24 h) come with every `next` response and are kept in secure storage.
Offline, the phone may show one client-detected or cached server moment within the allowance; events queue in a
Keychain outbox (consent outbox pattern) and post on reconnect. The server accepts reported events as truth
(idempotent by `clientEventId`); overspend is impossible beyond the allowance, and the next budget reflects it.

### 1.6 Client timing (ADR-443 draft, phone + portal)

- Phone `MomentsArbiter` (Riverpod, `lib/domain/services/moments/`): session entry captured once at app
  resume from the link/quick-action/share/intent handlers (`app.dart`) into `sessionEntryProvider`; slots:
  `after_save` (save confirmation closed — MUT-627 layer callback), `idle` (Recent or Settings shown ≥1.5 s with no
  sheet), `launch` only for required moments (a first-run consent waits for the first save or an idle surface: analytics stays off until the answer, so nothing is lost). Never during Capture, never on cold launch before
  the first action, ≤1 interrupting moment per session. The nested gate chain is replaced by one `MomentHost` that
  renders the chosen moment with the gate's existing widget (no visual change in MUT-1225/1227).
- Portal `useMoment(slot)` (TanStack Query on `moments/next`): `LandingNotices` stack and Home cards become one
  host; non-moment notices (security alert, lapse, plan at 100%) stay outside as required/system state. Never over a
  deep-linked page's first render; ≤1 per tab session (sessionStorage try/catch).

### 1.7 Holdout and goals (ADR-444 draft)

Holdout = `sha256(userId + MOMENTS_HOLDOUT_SALT)` first byte mod 100 < `MOMENTS_HOLDOUT_PCT` (10): stable, nothing
stored, same on every surface. Holdout people get no `discovery` moments; everything else unchanged. Goal rules in
`moments/goals.ts` per catalog `goal` (e.g. `receipt_scanned` within `goalWindowDays` of `shown`; for the holdout,
within the window after the day they *would* have been eligible, recorded as a `suppressed` row with reason
`holdout`). A nightly job (`/jobs/v1/moments/goals`, Cloud Scheduler) writes `goal` rows; the operator view compares.


### 1.8 Post-pick rules (Basel picked A, 2026-12-04; ux.md §3/§12)

- **Request timing:** the phone and portal request `slot=after_save` **at confirm** (the entry is confirmed: countdown ended or Confirm), not when the save layer closes. A moment that arrives after Done's 1 s beat is dropped for that save (no row).
- **`shown`** is written only when the card has been fully on screen for 1 s (VoiceOver: when focus reaches it). Closed earlier → `suppressed` with reason `not_seen`; spends nothing.
- **`ignored`** (answer): the save moment closed by Done / swipe / back / leaving the app without touching the card. Spends the budget. For a `prompt`-sourced moment the server applies it as a 3-day hide (`hiddenUntil = at + 3d`, does not use one of `maxShows`); a second `ignored` on the same moment acts as `stop`. ADR-383 `PROMPT_ANSWERS` gains `ignored` (policy-independent handling in `applyPromptAnswer`).
- **Card answers:** Show me how = `accept`, Not now = `stop`, Fewer like this = `fewer_like_this` (group skipped 30 days), toast Undo = `undo` (reverts the last `fewer_like_this` for that moment within 10 s; idempotent).
- **No timers:** no auto-close anywhere; the card never times out.
- **Portal:** the card is a non-modal region after `main`, never takes focus, Esc only from inside, ✕ 44 px; hidden while a drawer is open; never on a deep-linked page visit.

## 2. Tickets, order, models

| # | Ticket | Repo | Depends on | Size | Build | Status after planning |
|---|---|---|---|---|---|---|
| 1 | MUT-1224 server catalog, ledger, budget, arbiter API, switches, Tips level, old-client rows | mini-crm | — | L | opus: cross-repo contract + ledger correctness + idempotent offline reconcile | Planned |
| 2 | MUT-1247 server pushes + accountant messages spend from the ledger | mini-crm | 1224 | S | sonnet | Planned |
| 3 | MUT-1229 feature ladder | mini-crm | 1224 | M | sonnet | Planned |
| 4 | MUT-1226 portal arbiter, asks moved (no visual change) | mini-crm | 1224 | M | sonnet | Planned |
| 5 | MUT-1225 phone arbiter, server-backed asks moved (no visual change) | flutter | 1224 | L | opus: concurrency/offline sync, replaces the gate chain | Planned |
| 6 | MUT-1227 phone-only gates moved | flutter | 1225 | M | sonnet | Planned |
| 7 | MUT-1228 phone push planner on the ledger | flutter | 1224, 1225 | M | opus: two-sided budget sync with server pushes | Planned |
| 8 | MUT-1232 holdout, goals job, operator view | mini-crm | 1224 | M | sonnet | Planned |
| 9 | MUT-1234 privacy policy text | mini-crm | — | S | sonnet | Planned |
| 10 | MUT-1230 learning | mini-crm | 1224, 1232; release after 1234 | M | sonnet | Planned |
| 11 | MUT-1233 product-news email (server, operator approve, portal row) | mini-crm | 1234 | M | sonnet | Planned |
| 12 | MUT-1250 phone Product news row | flutter | 1233 | S | sonnet | Planned |
| 13 | MUT-628 portal save confirmation | mini-crm | — | M | sonnet | Planned |
| 14 | MUT-1231 phone Tips control + Fewer like this + slot (picked layout) | flutter | 1225, pick | M | sonnet | Backlog: waits for the pick |
| 15 | MUT-1248 portal Tips control + Fewer like this + slot (picked layout) | mini-crm | 1226, 628, pick | M | sonnet | Backlog: waits for the pick |
| 16 | MUT-609 invite-accountant offer: server eligibility + portal | mini-crm | 1224, 1226, pick | M | sonnet | Backlog: waits for the pick |
| 17 | MUT-1249 phone invite-accountant offer | flutter | 609, 1225, pick | S | sonnet | Backlog: waits for the pick |
| — | MUT-1223 design (planner) | — | pick + Q1–Q3 | — | — | Backlog until Basel answers |
| — | MUT-1209 six catalog prompts | both | 1229 + deck copy | — | — | Backlog (waits for copy) |



Flags: `MOMENTS_ENGINE` (server env, default off → `next` returns what the old rules would, ledger still
written) so 1224 can merge and deploy before the clients; clients use the engine when
`/v1/me.features.moments` is true. `MOMENTS_LEARNING`, `PRODUCT_NEWS_MAIL` default off until MUT-1234 is approved.

## 3. Risks and how the plan answers them

- Re-showing hidden asks: state stays where it is (ADR-383 keys, consent_answers, phone stores read in place);
  every moving ticket has a "nothing re-shows" test from a fixture of real states.
- Old app builds: server writes ledger rows from the legacy routes; legacy `prompts/next` honours the budget.
- Two phones: `schedulesReminders` single-planner rule stays; in-app moments are server-arbitrated so both phones
  share one budget.
- Clock skew offline: `at` clamped; budget counts by server receive time when skew > 5 min.
- Cost: one indexed query per `next` (≤50 rows/person/7 days); no new infra besides one Cloud Scheduler job.
</content>
</invoke>
