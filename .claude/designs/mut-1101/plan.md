# MUT-1101 Pilot end: technical plan (epic-ops planner, 2026-12-03)

Read with `shape.md` (problem, success, risks), `research.md`, `ux.md` + `wireframes.html` (ux-architect, three
alternatives waiting for Basel's pick). Code facts below are from `origin/mac-main` (mini-crm ac9dc9fb8, Flutter 0.5.0+29).
Numbers reserved for this epic: **ADR-380** (pilot end: grace, stages, recap, mail series, per-tester offer; one ADR with
sections per ticket, amended by each build), next TDs from **TD-394**, migrations after `20261202170000`.
API minor bumps per ticket from 1.240.0.

## 0. What exists (so nobody rebuilds it)

- Pilot = an OPERATOR person-grant with a `cohort` (MUT-752, ADR-296, `server/src/billing/pilot.ts`): `pilotOf`,
  `pilotEndedOf` (30 days shown, a revoke counts as an end), `PilotGrantFact`. Extension = revoke + new grant.
- Entitlement (`server/src/billing/entitlement.ts` `resolveEntitlement`): MALAFAT → OPERATOR (`grantIsLive`) → STRIPE
  (7-day `PERIOD_GRACE_DAYS`) → TRIAL → pause → lapsed → STARTER (STARTER_PLAN on) / READ_ONLY. **At pilot expiry the
  person falls straight through; no pilot grace exists.** Co-owned profiles follow `ownerUserId` (ADR-163).
- `GET /v1/billing`: `pilot {cohort, startedAt, endsAt, …, plans[]}` and `pilotEnded {cohort, endedAt}`; portal
  renders both (`PilotBilling.tsx`, `BillingDrawer.tsx` panel `pilotEnded`, Scene `pilot-ended`). Phone parses `pilot`
  only (`billing.dart` `BillingPilot`), **not `pilotEnded`**.
- Mail (`server/src/email/`): `TEMPLATE_IDS`, `COPY[template][ar|en|he]`, `RECIPIENT_CAP_EXEMPT`, global cap
  `MAIL_DAILY_CAP` (production **90**) minus `MAIL_SECURITY_RESERVE`, per-recipient 10/day; a capped send returns
  `capped` and is **not queued** (the next daily run retries via the idempotency key). Unsubscribe: `mail-off-token.ts`,
  `unsubscribe.ts` (List-Unsubscribe one-click, topics `offers`, `monthly-summary`; ADR-279).
  Daily-job precedent: `trial-mail.ts` + Scheduler `mutaba3a-trial-mail` (10:00 Asia/Jerusalem) +
  `POST /jobs/v1/billing/trial-mail` + admin dry-run door + CLI.
- Offers (`offers.json`, `offer.ts`, ADR-237): `launch-plans-2026` = coupon `mtb3a_launch_yearly_plans_2026`
  (solo/business/firm, yearly, 50% once); an offer is valid only with a Stripe `redeem_by`, and ends at
  `redeem_by − 1 h`. Eligibility: never had a subscription that took money. `Subscription.offerId` exists.
- Push (MUT-780): `server/src/push/`, one `PushKind` (`unclaimed_digest`), copy ar/en/he in `messages.ts`;
  Flutter `push_navigation.dart` routes only that kind. No per-person cap is implemented (MUT-601 is unbuilt).
- Analytics: `docs/analytics/events.json` 2.20.0; **the server never sends events (ADR-024, ADR-090)**; pilot events
  carry no cohort (ADR-298, "free text"). Flutter fixture is at 2.18.0.
- Operator: Accounts `?pilot=1` filter, chip, milestones (MUT-757, ADR-297). `User.phone` exists (MUT-762).

## 1. Decisions taken here (technical, RULES §3)

| # | Decision | Why |
|---|---|---|
| T1 | Grace is **derived, not stored**: a new rule in `resolveEntitlement` right after STRIPE: the person's own pilot grant (cohort set, never ACCOUNTANT) ended by expiry (not revoked) within the last 7 days, and no live grant → ACTIVE, grant's tier, `until = graceEndsAt`, internal source `PILOT_GRACE`. | Same pure resolver, one `now`; revoke = immediate end; a paid Stripe sub already wins earlier in the order. |
| T2 | `graceEndsAt` = end of the Asia/Jerusalem day 7 days after the local day of `endsAt` (grants end 23:59:59 local, runbook). | Matches "7 days after the end", independent of server TZ. |
| T3 | On the wire `billing.source` stays `OPERATOR` during grace (old phones parse unknown sources as null); grace is told by `pilotEnded.graceEndsAt` (new, optional) and `pilotEnded.stage`. CLI `billing:status` prints `PILOT_GRACE until <date>`. | Contract safety for phones in the field. |
| T4 | Stage is a pure function `pilotStageOf(endsAt, graceEndsAt, now)` → `d30 \| d14 \| d7 \| d1 \| end \| grace \| grace_over \| null`, on local days: `daysLeft = lastDay − today`; d30 at ≤30, d14 ≤14, d7 ≤7, d1 = 1, `end` = 0 (the last day), `grace` after `endsAt`, `grace_over` after `graceEndsAt` (shown 30 days, like `pilotEnded`). | One rule for mails, banner, phone, operator. |
| T5 | New table `pilot_end_notices` (`userId`, `grantId`, `stage`, `channel` MAIL\|PUSH, `outcome` sent\|skipped\|capped\|failed\|suppressed, `reason`, `at`), unique (`userId`,`grantId`,`stage`,`channel`). Written by the jobs; read by the operator list ("stage reached") and dry runs. Per person, so co-owners have their own rows. | "Each stage at most once per person"; audit for Basel; no PostHog from the server. |
| T6 | Recipients of a creator's series: the creator + every OWNER member of the creator's co-owned Business profiles (ADR-163 `ownsProfile`), ACTIVE users only, deduped. | Basel: creators and co-owners get every mail. |
| T7 | Stop rules (checked at send time): creator has a Stripe subscription that covers (any status that took money), grant revoked, a newer live grant exists (extension), user closed/disabled, suppressed address, topic `pilot-end` turned off. | AC "nothing after paying or revoke". |
| T8 | Catch-up: the job sends only the **latest due** stage per person; earlier unsent stages are written `skipped/superseded`. Never two pilot mails to one person on one day. | A missed day never produces a burst. |
| T9 | **Mail budget inside MAIL_DAILY_CAP 90:** job runs at **09:30** Asia/Jerusalem (before the 10:00 jobs), sends in priority order `grace_over, end, d1, d7, d14, d30`, at most `PILOT_END_MAIL_DAILY_BUDGET` (default **30**) mails per run, and stops early when the global window's headroom falls under `PILOT_END_MAIL_HEADROOM` (default **20**, so sign-up/recovery and other jobs keep room beyond the security reserve). Unsent ones are `capped` and go next day under T8. Templates join `RECIPIENT_CAP_EXEMPT`. dec-2026 load: ~7 people, peak ~7 mails on one day, ~42 over 37 days. A cohort of 30 people ending the same day still fits. | Cap is shared with everything else; pilot mail never starves account recovery. |
| T10 | Mail class: service notices with an `X`-free plain layout; every pilot-end mail carries List-Unsubscribe one-click with topic **`pilot-end`** (stops only this series; `mail-off-token.ts`). The offer appears only as the price on the button line (creator mails d30..d1). ADR-380 logs the override of the "no money or dates" mail rule (dates, counts, the offer price) like ADR-237/MUT-535. Lawyer check before 28 Jan (shape risk 3). | Research §5 (§30A). |
| T11 | Recap computed on request, server-side, cached 10 min per (user, day); counts records on profiles the person owns or co-owns, `deletedAt` null, `createdAt` in [grant `startedAt`, min(now, `endsAt`)]; the first pilot grant's start when there were extensions. | "Only the pilot period is counted". |
| T12 | `manual-minutes.json` loaded at boot and validated (zod), unknown rows fail the boot test; numbers change with a server deploy only (no app release). | AC; same as `pilot-prices.json`. |
| T13 | Per-tester offer = new offer kind **`pilot`** in `offers.json` with its own coupon `mtb3a_pilot_yearly_plans_50` (50%, once, solo/business/firm, yearly, `redeem_by` 2027-12-31 so the validity check holds). The server's window = until the person's pilot `endsAt − 1 h` (not grace), creator only, eligibility as launch (never paid). When both launch and pilot apply, one discount (pricing rule): the pilot offer. Live coupon: Basel runs the script (Claude's live Stripe writes are blocked). | The public coupon's `redeem_by` (~22 Feb 2027) is before every dec-2026 end. |
| T14 | Analytics keep ADR-090 (no server events). Funnel = portal/phone events: `pilot_end_mail_opened` (portal lands with `?pilot_mail=<stage>`, replaces server-side `pilot_end_mail_sent`; sends are counted from `pilot_end_notices` in the operator list), `pilot_recap_viewed`, `pilot_checkout_started`, `pilot_converted` (portal, on the checkout-return confirmation, once, `tier`, `interval`, `offer`), `pilot_dropped_to_starter` (first client open after `grace_over`, once across devices via a server timestamp `pilotDropSeenAt`). Add `cohort` as a property: cohort is an operator-set slug (`^[a-z0-9][a-z0-9._-]{0,63}$`), not personal, so ADR-298's "never send cohort" is amended in ADR-380 for pilot-end events only. | Basel asked for a funnel by cohort; ADR-090 stays. |
| T15 | Push: new `PushKind` `pilot_end`, stages d7 and d1 only, sent by the same job (09:30, so inside the 08:30–21:00 window), `data {stage}`; Flutter routes the tap to Billing. Only devices already registered get it; no new permission ask in this epic. | MUT-780 infra; design must not depend on push. |
| T16 | Flag `PILOT_END` (server env, default off; portal reads `billing.pilotEnd` presence, phone the same) gates grace, mails, push and the offer together; switched on in the release before 28 Jan 2027. | One switch, one rollback. |

## 2. Tickets

Order: **1102 → 1103 → 1105 → 1104 → 1109 → 1106 → 1107 → 1108**. 1102/1103 are the base; 1105 before 1104 and 1106
(the button needs the offer); 1104, 1106, 1107, 1108 also wait for Basel's pick/copy (inbox). 1109's contract lands
first in its own commit so 1106/1107 fire typed events.

### MUT-1102 Server: pilot-end stages and 7-day grace — mini-crm, server · Size M · Build: **opus** (entitlement/money correctness)
Files: `billing/pilot.ts` (`pilotStageOf`, `graceEndsAtOf`, `pilotRecipientsOf`), `billing/entitlement.ts` (rule T1),
`routes/billing.ts` `pilotEndedView` (+`graceEndsAt`, `stage`), `schemas.ts` (`BillingPilotEndedSchema` +2 optional,
`BillingPilotSchema` + `stage`), Prisma `PilotEndNotice` + migration `…_mut1102_pilot_end_notices`, store port +
memory/Prisma repos, `scripts/users.ts` billing-status line, config `PILOT_END`. OpenAPI + `hosted:types` regen.
Tests: stage boundaries in Asia/Jerusalem incl. DST (27 Mar 2027 is after; still test a DST edge), grace start/end, revoke
→ no grace, extension → no grace, Stripe sub → no grace, co-owner profile follows creator's grace, `PILOT_END` off →
today's behaviour byte-for-byte, Prisma contract on an isolated DB.
QA: server only; covered by 1106/1107 flows.

### MUT-1103 Server: pilot recap — mini-crm, server · Size M · Build: sonnet
`GET /v1/billing/pilot-recap` (gate 'open'; 404 `NO_PILOT` when the person has neither a running pilot nor one
ended within 30 days). Response: `{from, to, transactions, allocationNumbers, minutesSaved, rows[{key,count}],
starterDrops[{key, used, starterCap}]}`; clients format "about N hours" / minutes (rule in ticket).
`billing/recap.ts` (pure: counts × minutes, no double count), `billing/manual-minutes.json`, store method
`pilotRecapCounts(profileIds, from, to)` (one grouped query per model). Row mapping:
1 expense with ≥1 receipt or library receipt FILED · 2 receipts `aiReadStatus = DONE` · 3 `IssuedDocument.allocationSource = 'API'` ·
4 `Expense.allocationNumber` not null · 5 `IssuedDocument` · 6 expense with no receipt + `Payment` with no `PaymentAllocation` ·
7 expense/payment `captureSource in (siri, widget, quick_action, share)` · 8 `PaymentAllocation` · 9 `Conversion` ·
10 `BankStatementRead` DONE · 11 `StatementLink` + `ShareLink`. Transactions = 1+5+6+8+9; allocation numbers = 3+4.
`starterDrops`: per month in range, max of documents/scans used vs Starter (`PLAN_LIMITS`/plan-limits store),
businesses > 1, partners > 0, allocation via API > 0, AI reads > 0 — only those > Starter.
Tests: seeded tester + co-owner, no double count (1/2/6/7), period bounds, minutes file change, 404s.

### MUT-1105 Billing: pilot offer per tester — mini-crm, server + portal Billing · Size M · Build: **opus** (money)
`offers.json` entry `pilot-plans-2026` kind `pilot`; `offer.ts` `pilotOfferFor(person, pilot, now)` (window T13);
`GET /v1/billing` `plans[].pilotOffer {percent, endsAt}` for the creator; `POST /v1/billing/checkout-session` accepts
`{plan, interval:'year', offer:'pilot'}`, re-checks eligibility server-side (409 `OFFER_ENDED` after `endsAt − 1 h`);
`Subscription.offerId = 'pilot-plans-2026'`; webhook link ends the series (T7 reads the subscription).
`scripts/stripe-plans.ts` `COUPON_SPEC` + a `--live` script for Basel. Portal: the existing Subscribe step shows the pilot
offer exactly like the launch offer (no new UI beyond that; 1106 wires the one-step entry). Tests: window, non-tester
refused, monthly full price, co-owner refused, one discount only.
QA: `portal-selfservice.pilot.pilot-offer-checkout` (sandbox coupon per run, cache TTL 0).

### MUT-1104 Mail: pilot-end series — mini-crm, server · Size M · Build: sonnet · **copy waits for Basel (inbox)**
`billing/pilot-end-job.ts` `runPilotEnd({dryRun})` (mails + push from 1107's kind when present), templates
`pilot-end-d30|d14|d7|d1|end|grace-over` × creator/co-owner variants via vars, COPY ar/en/he (deck in ux.md after
the pick), `unsubscribe.ts` topic `pilot-end`, `/jobs/v1/billing/pilot-end` + `/admin/v1/billing/pilot-end {dryRun}` +
CLI `npm run billing:pilot-end-mail [-- --dry-run]`, Terraform `google_cloud_scheduler_job.pilot_end` (09:30,
gated like trial_mail + `pilot_end_enabled`), tftest, `mail-preview.sh` entries, docs: DEPLOYMENT §6f +
before-release.md (dry run against production before 28 Jan), pilot-runbook §1.13 replaces the "warn by hand" line.
Absorbs MUT-837 (close it as duplicate when 1104 lands). Tests: T7/T8/T9 incl. budget stop and headroom stop,
idempotency, co-owner link to "Managed by", dry-run reasons, ar/en/he render snapshots incl. Levantine months.

### MUT-1109 Analytics — mini-crm docs + portal + Flutter · Size S · Build: sonnet
`events.json` 2.21.0 (T14 events + `cohort`, `stage`, `place`), taxonomy test, README; ADR-380 amendment of ADR-298;
Flutter fixture synced from 2.18.0 to 2.21.0. Funnel insight created in PostHog 304889 once the first events arrive
(steps: mail opened or banner seen → recap viewed → checkout started → converted; breakdown `cohort`; test accounts
filtered); link it on the ticket.

### MUT-1106 Portal — mini-crm, portal · Size M · Build: sonnet · **waits for Basel's pick**
Home line (precedent `TrialBanner.tsx` in `LandingNotices.tsx`: hide 3 days, no hide in the last 3 days, silent once
paid), recap card in `PilotBilling.tsx` / the chosen surface, grace line, co-owner view, one-step checkout via
`drawers.openBilling('subscribe')` with plan/interval/offer preselected, mail landing `?pilot_mail=<stage>`.
Data: `src/hosted/data/pilot.ts` + a `usePilotRecap` query. QA: `portal-selfservice.pilot.pilot-end-banner`,
`.pilot-recap`, `.pilot-checkout-entry`, `.pilot-co-owner`, `.pilot-grace` (+ 375 px).

### MUT-1107 Phone — mutaba3a-flutter · Size M · Build: sonnet · **waits for Basel's pick + the store-rule call**
Parse `pilotEnded` (+`graceEndsAt`, `stage`) in `billing.dart`; `billing_view.dart` states d30…grace_over; recap in
`pilot_billing_section.dart`; push kind `pilot_end` in `push_navigation.dart` → `AppRoutes.billing`; l10n ar/en/he,
Levantine months; iPad. No price, no pay link (store rule) unless Basel decides otherwise (ux.md).
QA: extend `ios.billing.pilot` with `pilot-countdown`, `pilot-recap`, `pilot-grace`, `pilot-co-owner`; push `manual: true`.

### MUT-1108 Operator: Pilot ending list — mini-crm, server + portal operator · Size S/M · Build: sonnet · **waits for the pick**
`GET /v1/operator/pilot-ending` (grants ending ≤30 days or in grace; per person: days left / grace days left, stage
reached from `pilot_end_notices`, paid, recap headline from 1103, `lastSignInAt`, co-owners, `phone`, `locale`);
portal tab "Pilot ending" in `OperatorLayout`; `wa.me/<digits>` only when `phone` normalises; copy-message strings
ar/en/he (deck in ux.md). QA: `portal-selfservice.operator.pilot-ending`.

## 3. Release and dates

Earliest d30: **28 Jan 2027**. Server 1102–1105 + portal 1106 + operator 1108 in the API/web release before ~20 Jan
with `PILOT_END` on after a production dry run; phone 1107 in the phone release before that (store review time).
Basel's live steps: create `mtb3a_pilot_yearly_plans_50`; confirm `pilot-end` mail copy; lawyer line on §30A.

## 4. Review (plan-eng-review checklist, done by the planner)

- Double grace: Stripe's own 7-day period grace and the pilot grace cannot stack: pilot grace only when no
  subscription took money (T1/T7). ✓
- Extension mid-series: a new grant makes the old one non-current; stages key on `grantId`, so the new grant's series
  restarts from its own d30 — **and d30 for a 14-day extension would re-mail**. Fix: stages for a person skip any stage
  whose day number is larger than the days left when the grant was created (no "30 days left" for a short grant). ✓ added to 1102.
- Clock: one `now` per request/job; local days via `server/src/dates.ts`. ✓
- Cap starvation: T9 headroom. Capped `end` mail is still useful next day as grace-day mail? T8 sends the latest due
  stage, so a capped `end` becomes `grace` day → no `grace` template; the next due is `grace_over`. Accept: the
  portal/phone show the grace line; the operator list shows `capped` so Basel can WhatsApp. ✓
- Co-owner who is also a creator of their own pilot: two series → T8 "one pilot mail per person per day" applies
  across grants. ✓
- Privacy: push and mails carry counts and dates only, no amounts or client names (lock-screen rule). ✓
- Cost: one grouped count per model per recap, cached; job O(testers). ✓
