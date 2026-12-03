# MUT-601 Reminders that carry value: technical plan

epic-ops planner plan-mut-601b-mac2 (Opus), 2026-12-03. Finishes the stopped planner's checkpoint 413de4b7.
Inputs: `research.md`, `ux.md` (decisions D-1..D-18, tensions T-1..T-8), `wireframes.html` (A/B/C), Jira MUT-601 and its
20 children, Basel's override comment of 2026-12-02 (daily check-in, MUT-1002..1005), code on `mac-main` 59084f48.
The source of truth is the tickets; this file is the long form.

## 0. Review of the checkpoint (what was corrected)

- **Ticket numbers in ux.md §8 are wrong.** The real children: 606 = phone foundation (scheduler, caps, back-off, timing,
  permission), 610 = money owed, 612 = owner told when the accountant accepts, 613 = period ready + accountant told,
  614 = accountant asks for missing receipts, 615 = mail preferences + one-click unsubscribe, 616 = privacy policy,
  617 = phase 2 push. Builders use the mapping in §3, not ux.md §8.
- `ux.md` points to `claude-design-brief.md`, which was never written. It is written after Basel's pick (planner.md §4).
- **D-9 (check-in push to the most recent phone only) is dropped.** MUT-1002's acceptance criteria, written by Basel,
  say every live `PushDevice`. The ticket wins.
- **Rolling window: 7 days**, as MUT-606 says (ux.md said 14). Well under iOS's 64 pending requests.
- **One notifications ask, not two.** MUT-606 (2026-11-14) said "Not now → ask again once, 30 days later"; MUT-1003
  (2026-12-02) says 14 days, at most 3, from server state. The later rule applies to the one shared ask.
- The "why it matters" line on the check-in sheet stays: MUT-1003's AC (Basel, 2026-12-02) asks for it, it is one line.
- Memory dirs for Mutaba3a are empty on mac-2; Basel's rules were taken from the epic, the children and the dispatch brief.
- No instruction-like text was found in the checkpoint files; the wireframe page loads nothing external.

## 1. Basel's rules this plan enforces (tests name them)

| Rule | Where it is enforced |
|---|---|
| System reminders: at most 1 a day, 2 a week per person, across profiles and kinds; the period reminder always gets a slot | `ReminderPlanner` (phone, MUT-606), unit tests with fixed clocks |
| Opt-in daily check-in sits outside the cap (ADR in MUT-1002) | server sweep (MUT-1002); the phone planner never counts `daily_checkin` |
| Never 21:00–08:30 local | one rule, two implementations (TS `server/src/reminders/quiet-hours.ts`, Dart `quiet_hours.dart`) checked against one shared vector file `docs/reminders/quiet-hours-vectors.json` |
| No amounts, no client names on a lock screen; generic text with App Lock | notification builders take counts and period keys only (no `String name` / money params); a test asserts no digit-grouped amount or client field reaches the payload |
| No blame wording; no "!", no emoji; title ≤ 40, body ≤ 100 | copy lint test over the ARB/i18n keys under `reminders.*` (MUT-602) |
| Arabic first, then English (Hebrew on the portal) | ARB/i18n files written ar first; RTL checks in QA flows |
| Minimal copy | the deck in ux.md §5 minus explainer clauses |

## 2. Technical decisions (taken, per RULES §3)

**TD-1 The rhythm is the existing `VatPeriodSetting`, not a new `reportingCadence` column.** MUT-603's AC predates
MUT-782. Add to `VatPeriodSetting`: `recordsDueDay Int? (1–28, default 15)` and `setBy VatPeriodSetBy`
(`ACCOUNTANT | OWNER | OWNER_UNSURE`; existing rows backfilled `ACCOUNTANT`). "Not sure" = `kind NONE, setBy
OWNER_UNSURE`. New owner route `PUT /v1/profiles/{id}/reporting-rhythm` (owners and partners of a Business profile).
The accountant's route keeps winning: when `setBy = ACCOUNTANT` the owner route answers 409 `set_by_accountant` and the
UI shows the value read-only (T-2). Due date = `recordsDueDay` of the month after the period, profile timezone; YEARLY
has no due date (MUT-782 left it open). Additive migration.

**TD-2 Owner-set rhythms get period records too (T-1).** The MUT-782 sweep condition becomes "has an ACTIVE accountant
grant OR `setBy = OWNER`". For owner-only profiles the sweep inserts the record with **no mail** (the phone and portal
cards carry it). "Send to my accountant" = the existing Done (D-2); without an ACTIVE grant the clients route the person
to the invite offer / period download instead of calling Done.

**TD-3 One read for the apps: `GET /v1/profiles/{id}/period-status`.** Composite of the current and previous period
(key, bounds, due date, state, note, `askedCount`), counts (`expenses`, `withReceipt`, `toFile`, `unsorted`,
`receiptsToReview`, `overdueClients`), `countsAsOf`, `accountant: {state: none|pending|active}`, prompt states for this
profile, and `reminderDefaults` (slot, caps, flags) from server settings so the operator tunes them without a release.
Personal profiles: `period: null`. Reuses `vat-periods/pack.ts`; no amounts in the response.

**TD-4 One prompt-state helper for every soft ask.** `server/src/prompts/` generalises `User.passkeyPrompt`:
`Organization.prompts Json?` for per-profile asks (`rhythm`, `inviteAccountant`) and `User.prompts Json?` for per-person
asks (`notifications`, `dailyCheckin`, `backoff.<kind>`, `feature.<id>` for MUT-611). Shape per key:
`{timesShown, hiddenUntil, lastAnswer, stoppedAt}`. Routes: `POST /v1/me/prompts/{key}/answer`,
`POST /v1/profiles/{id}/prompts/{key}/answer`. One-ask-per-session (D-6) is a client rule (session memory), not stored.

**TD-5 Reminder preferences live on the server** (`User.reminderPrefs Json`: kinds on/off, `bestTime`, `daysOff`), read
and written by `GET/PUT /v1/me/reminders` (MUT-603), so the portal mirrors every phone switch (D-15). Open rates and
the learned slot stay on the phone (MUT-606 AC).

**TD-6 Phone planner is pure Dart.** `lib/domain/services/reminders/`: `ReminderPlanner.plan(input) → List<PlannedReminder>`
(input: period-status per profile, prefs, local history, now, timezone) holds every rule (caps, period pre-emption,
multi-profile merge, back-off, quiet hours, slot choice with 1-in-4 / 1-in-6 exploration, stale > 48 h → count-free);
`LocalReminderScheduler` adapts it to `flutter_local_notifications` (+ `timezone`), cancels and re-plans on open,
foreground and successful sync, 7 days ahead. Background refresh is best effort only. Unit tests cover the planner with
fixed clocks; the adapter has a fake.

**TD-7 Two phones.** The cap is per person, but local notifications can't see the other phone. `period-status` returns
`schedulesReminders: true` only to the most recently active signed-in phone session; others plan nothing for
system reminders. (Server-sent check-in pushes go to every device, per MUT-1002.)

**TD-8 Notification permission goes through one gate.** `ReminderPermission` interface on the phone; first
implementation wraps `PushCoordinator`'s request and replaces `push_asked_v1` with the server `notifications` prompt
state (14 days, at most 3). When MUT-1114 (consent engine) lands, it swaps the implementation; nothing in this epic
waits for it. No iOS provisional authorisation (D-8).

**TD-9 Mail preferences (MUT-615).** `User.mailPrefs Json` with categories `accountantNotices`, `periodNotices`,
`dailyCheckin`, `monthlySummary`. Extend the MUT-535 `mail-off-token.ts` to carry a category; every non-essential mail
gets `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` in `mailer.ts`; account/security/billing
mail never carries them. The portal page You › Notifications is created here with the Email group (it exists in all
three alternatives); MUT-1004 adds the Daily check-in group; the Phone reminders group waits for the pick (MUT-604).

**TD-10 Accountant notices are transactional-class mail with their own switch** (D-16): unsubscribing from reminders never
stops them; they stop only from their own category.

**TD-11 Flags.** Server settings `reminders.enabled`, `dailyCheckin.enabled` (default off in production until MUT-616 is
approved); portal reads them from `period-status.reminderDefaults` / `/v1/me/reminders`; phone the same. The epic lands
over several releases behind them.

**TD-12 Telemetry first.** Every event lands in mini-crm `docs/analytics/events.json` before the code that sends it
(MUT-1005 for check-in, MUT-606 for reminders). Release-only (ADR-236); QA and local builds run with
`SENTRY_ENABLED=false POSTHOG_ENABLED=false`.

**TD-13 ADRs** (next free numbers at build time, after ADR-381): opt-in reminders outside the cap (MUT-1002);
owner-set rhythm on `VatPeriodSetting` and owner-only period records (MUT-603); one prompt-state helper (MUT-603);
mail categories and one-click unsubscribe (MUT-615).

## 3. Tickets, order, size, build model

Size = machine size (bug-ops SIZING.md). Build = builder model.

| # | Ticket | Repo | Depends on | Size | Build | Status after planning |
|---|---|---|---|---|---|---|
| 1 | MUT-602 tone rules + copy deck (ar/en), Basel signs off | both (docs + ARB/i18n keys + copy lint test) | none | S | sonnet | Planned |
| 2 | MUT-1005 check-in events contract + PostHog funnel | mini-crm docs + PostHog | none | S | sonnet | Planned |
| 3 | MUT-603 server: rhythm on VatPeriodSetting, owner route, owner-only records, period-status, prompts helper, reminder prefs | mini-crm server | none | M | **opus**: migration on live rows + cross-repo contract | Planned |
| 4 | MUT-615 server + portal: mail prefs, one-click unsubscribe, You › Notifications (Email group) | mini-crm | none | M | sonnet | Planned |
| 5 | MUT-616 privacy policy text (Basel approves) | mini-crm landing | none | S | sonnet | Planned |
| 6 | MUT-1002 server: daily check-in prefs, soft-ask, 15-min sweep, push + email, ADR | mini-crm server | 603 (prompts helper), 615 (email channel) | M | **opus**: per-user timezone sweep idempotency + cross-repo contract | Planned |
| 7 | MUT-612 owner told when the accountant accepts | mini-crm (+ phone Sharing line) | 615 | M | sonnet | Planned |
| 8 | MUT-613 period ready: Done → accountant mail, "Ready" in client books | mini-crm (+ phone desk chip) | 603, 615 | M | sonnet | Planned |
| 9 | MUT-614 accountant asks for missing receipts (count + note) | mini-crm (+ phone desk) | 603, 615 | M | sonnet | Planned |
| 10 | MUT-606 phone foundation: planner, scheduler, caps, back-off, timing, permission gate, routing (no settings screen) | flutter | 603 | M | **opus**: no precedent in the app (scheduler/caps/learned timing) | Planned |
| 11 | MUT-1004 portal: Daily check-in group in You › Notifications + one-time offer card | mini-crm portal | 1002, 615 | S | sonnet | Planned |
| 12 | MUT-1003 phone: check-in sheet, in-app ask before the system dialog, denied state, push tap → Capture | flutter | 1002, 606 (permission gate) | M | sonnet | Planned |
| 13 | MUT-608 phone: receipts read, bank texts unsorted, quiet stretch | flutter | 606 | M | sonnet | Planned |
| 14 | MUT-610 phone: money owed, once a week at most | flutter | 606 | M | sonnet | Planned |
| 15 | MUT-611 one well-timed feature prompt (banner, picked 2026-11-27) | both | 603 (prompts helper), 606 | L | sonnet | Planned |
| 16 | MUT-604 portal: rhythm card, period card on Home, schedule edit, Phone reminders group | mini-crm portal | 603, 602, **pick** | M | sonnet | Backlog (pick) |
| 17 | MUT-605 phone: rhythm sheet on Business profiles | flutter | 603, 602, **pick** | M | sonnet | Backlog (pick) |
| 18 | MUT-607 phone: period card grown from VatClientCard, period reminders, Send | flutter | 603, 606, 613, **pick** | M | sonnet | Backlog (pick) |
| 19 | MUT-609 invite-your-accountant offer, phone + portal | both | 603, 606, **pick** | L | sonnet | Backlog (pick) |
| 20 | NEW phone Settings › Reminders screen (kinds, best time, days off, check-in section) | flutter | 606, 1002, **pick** | M | sonnet | Backlog (pick) |
| 21 | MUT-617 phase 2 push for server events | both | phase 1 shipped, 616 | L | opus | Backlog (by its own text: after phase 1 ships) |

Build order: 602 ∥ 1005 ∥ 616 → 603 ∥ 615 → 1002, 612, 613, 614 → 606 → 1004, 1003, 608, 610, 611 → (after the pick)
604, 605, 607, 609, Settings › Reminders. Release gates: MUT-616 approved before any reminder or new mail ships;
MUT-602 signed off before any copy ships; MUT-615 before 612/613/614/1002-email ship.

## 4. What the pick decides

Basel picks A, B or C on the wireframe page. It changes only the five pick-blocked tickets: where the period card and
the rhythm ask live (Home Waiting lane / Recent vs a per-profile Periods & reminders page vs card menus), and how much
the settings screens hold. The server shapes (TD-1..TD-5) serve all three; B would add one read
`GET /v1/profiles/{id}/periods?limit=6` for its history list, added to MUT-604 if B is picked. Recommendation: **A**
with C's notification actions (Later today · Fewer like this · Turn off), per ux.md §7.

After the pick: the ux-architect refines the chosen alternative, runs the apple-design pass and writes
`claude-design-brief.md` (illustrations for the rhythm and check-in sheets; existing MUT-783 art reused for the period
card). Changes that alter what he picked go back to him once.

## 5. Open product questions (each with the recommended answer, pending Basel)

- Q-1 Owner and accountant both set the rhythm: accountant wins, owner sees it read-only (TD-1). *Recommended.*
- Q-2 Send to my accountant before the period is complete: allowed as "Send as it is" (D-4). *Recommended.*
- Q-3 "Accountant accepted" notification names the profile (the owner's business name): keep, or generic only.
  *Recommended: generic «قبل محاسبك الدعوة» on the lock screen, profile name only in-app.*
- Q-4 "I don't have them" answer to an accountant's ask (D-11). *Recommended: yes, sends with a note.*

## 6. Adversarial review (done by the planner)

- Cap across two phones → TD-7. Cap vs server check-in → outside by ADR. Cap vs accountant ask (MUT-614) → it is mail +
  in-app card; the phone's local reminder from that card goes through the planner and the period slot.
- Stale local counts on a lock screen → count-free text after 48 h (606).
- Timezone: every due/slot computation uses the profile timezone; the check-in uses the person's timezone; DST vectors in
  the shared quiet-hours file.
- Idempotency: sweep records are unique by `(organizationId, periodKey)`; check-in mail key per user per day; accountant
  mails one per period per day (613); ask limited to two per period (614).
- Privacy: no message bodies stored server-side; check-in send log without body, deleted on account close (ADR-188);
  `period-status` carries no amounts.
- Account close and sign-out delete push devices (existing), prompts and prefs (cascade with the user row).
- Personal and firm profiles: no period reminders unless a rhythm is set; firm register restrained; firm-only people get
  no check-in offer.
