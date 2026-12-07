# MUT-1351 Technical plan (epic-ops planner, 2026-12-07)

Each technical choice below is taken (RULES §3). Product questions are in `shape.md`. Q1–Q4 were decided by Basel on 2026-12-07 (MUT-1351 comment 15996). Q5 (MUT-1355 copy) is open.

## What exists (read on mac-main 93a765d9e)

- `POST /v1/accountant/customers` (`server/src/routes/accountant-customers.ts`, ADR-292/294) creates, in one `store.provision.create` transaction, the passwordless customer, a personal and a BUSINESS profile, and the accountant's ADR-245 read grant. It is idempotent (`runIdempotent`), rate-limited per day, and dark behind `ACCOUNTANT_PROVISIONING`.
- `entitlement_grants` (`schema.prisma` ~2441): a pilot is a grant with `cohort` set, plus optional `referredByUserId`. CHECKs: a pilot has an expiry, and an accountant is named only on a pilot (ADR-296 d1).
- `billing/pilot.ts` `pilotOf`: any live grant of the person with a cohort is a pilot. The MUT-1101 series (`pilot-end*.ts`, behind `PILOT_END`) and the operator Pilot filter (ADR-297) read every cohort grant. So an accountant-given pilot grant gets the pilot panel, the pilot-end mails, the 7-day grace and the operator views with no new code.
- `resolveEntitlement` (`billing/entitlement.ts`): an unrevoked, unexpired grant comes first (OPERATOR, tier = the grant's). When it ends: PILOT_GRACE for a pilot, otherwise STARTER (with `STARTER_PLAN` on).
- Per-person operator switches: `FEATURES` in `server/src/features.ts`, set from Operator › account › Features (`OperatorFeaturesSection.tsx`, step-up, audited).
- Desk: `AddCustomerDrawer.tsx` (form, then the code pane, then `TakeCardPane`), `CustomerDrawer.tsx`, `DeskList.tsx`. The desk list is `GET /v1/accountant/customers` → `ProvisionedCustomers { items, nextBefore }`.

## Decisions

**T1 Config.** `ACCOUNTANT_TRIALS` ('true'|'false', default false: the kill switch; off means today's product exactly). `ACCOUNTANT_TRIAL_PILOT_ENDS_AT` (a date, default `2027-02-01`, read as 00:00 Asia/Jerusalem). `ACCOUNTANT_TRIAL_COHORT` (slug, default `accountant`). They go in `config.ts` with zod and a startup check (a malformed date fails fast), and in `.env.example`.

**T2 Policy: one pure module.** `server/src/billing/accountant-trial.ts`:
- `trialPhaseOf(now, pilotEndsAt)` → `'pilot' | 'after'`, with the boundary in Asia/Jerusalem (31 Jan 23:59:59 Jerusalem is pilot, 1 Feb 00:00 is after).
- `trialCapOf(phase, lifted)` → 60, 90 when `lifted` (pilot only), or 30 after the pilot. `lifted` is the customer's `trial_cap_90` feature (T6).
- `trialEndOf(startDay, days)` → the grant's `expiresAt`: 00:00 Asia/Jerusalem on `startDay + days`. The day of the set-up counts as day 1; the end date shown is the last covered day.
- `validateTrial({ phase, days, plan, cap })` → ok, or a reason: `TRIAL_DAYS_RANGE`, `TRIAL_PLAN_REQUIRED` (after the pilot, no plan), or `TRIAL_PLAN_PILOT` (a plan other than BUSINESS in the pilot).
Unit tests cover every branch. No I/O.

**T3 API: set-up.** `ProvisionCustomerRequest` gains an optional `trial: { days: int 1..90, plan?: 'SOLO'|'BUSINESS'|'FIRM' }`.
- Switch off, plus a `trial` → 422 VALIDATION_FAILED `details.reason TRIALS_OFF`.
- Pilot: `plan` omitted or BUSINESS; days 1..60 (a brand-new account is never lifted, so its cap is 60).
- After the pilot: `plan` required; days 1..30.
- Failures → 422 VALIDATION_FAILED with `details.reason` from T2, `details.max`. Omitting `trial` creates no trial, exactly as today.
- The idempotency fingerprint already covers the body, so a replay never grants twice.

**T4 The grant is written in the set-up transaction.** `ProvisionCustomerInput` gains `trialGrant?: { tier, expiresAt, cohort | null, givenByUserId }`. The memory and Prisma stores insert it in the same transaction as the account, so there is no account without its trial and no trial without its account.
- Pilot: tier BUSINESS, `cohort = ACCOUNTANT_TRIAL_COHORT`, `referredByUserId` = the accountant (so ADR-297 shows him), `givenByUserId` = the accountant.
- After the pilot: tier = the plan, `cohort` null, `givenByUserId` = the accountant.
- Both: `grantedBy = 'accountant'`, and `reason` `accountant trial <days>d`.
- Audit `accountant.trial_given` on the customer's business profile (actor = the accountant; metadata: phase, days, tier, endsAt, no personal data). It joins `auditFor`.

**T5 Migration (additive, one).** `entitlement_grants.given_by_user_id uuid NULL REFERENCES users ON DELETE SET NULL`, plus an index. It is needed because after the pilot there is no cohort, and the ADR-296 CHECK forbids `referred_by_user_id` without one, so the accountant who gave the trial needs his own column. The ADR-296 CHECKs stay. Name: `<ts>_mut1352_accountant_trials`. Warn the orchestrator before the merge (memory: a migration restarts the dev server). API minor bump; regenerate OpenAPI and portal types.

**T6 The operator's lift is a per-person feature, `trial_cap_90`.** Add it to `FEATURES`. The existing Operator › account › Features switch, step-up and audit apply unchanged. It is read on the customer only, and only in the pilot phase (after the pilot the cap is 30 whatever the switch). The portal gets its name in `featureNames` (ar, en, he). This is MUT-1354, now S: no new route, table or screen.

**T7 Change length** (Basel Q1, decided). `PUT /v1/accountant/customers/{userId}/trial` `{ days }`, with an Idempotency-Key.
- Allowed only to the accountant who gave the live trial: `givenByUserId` = caller, and the grant unrevoked and unexpired. Otherwise 404 (no existence leak, as ADR-294).
- `days` are counted from the trial's first day (the grant's start day), 1..cap. Cap: the pilot cap for a pilot trial (60, or 90 with `trial_cap_90`), 30 for an after-pilot one.
- A pilot trial can be changed only while the phase is pilot. After 2027-02-01: 403 TRIAL_WINDOW_CLOSED (granting stops; a running trial keeps its length).
- A new end on or before today: 422 `TRIAL_DAYS_RANGE`.
- It is done as revoke + new grant in one transaction (ADR-296: extending is revoke + new grant). The new grant keeps tier, cohort, referredBy and givenBy. `pilotOf.startedAt` already uses the first pilot grant, and the welcome flag is the person's, so neither resets.
- Audit `accountant.trial_changed` {fromDays, toDays}. Works claimed or unclaimed (a trial is the customer's, not a setup action).

**T8 Reads.**
- `ProvisionedCustomerRow` gains `trial: { endsAt, tier, phase, days, maxDays, changeable } | null`, from the customer's live grant with `givenByUserId` = caller (one batched read per page, no query per row).
- `ProvisionedCustomers` gains `trialPolicy: { phase, maxDays } | null` (null with the switch off). The drawer knows whether to show the field, its cap, and whether the plan is required.
- Prices for the plan choice come from `GET /v1/billing` `plans` (VAT-exclusive, ADR-467), as `TakeCardPane` already does. No price is in this API.
- `GET /v1/billing` gains `accountantTrial: { endsAt, plan, givenBy: { name } } | null` when the covering grant is an after-pilot accountant trial. A pilot trial is already shown by `pilot`.

**T9 No double grant.** A set-up only ever creates a fresh account, and a replay returns the stored answer. T7 replaces the trial; it never adds a second one. A customer covered by any other live grant (for example an operator pilot) is not `changeable` and gets 409 TRIAL_OTHER_GRANT on PUT.

**T10 Card step and Take card.**
- ADR-320's card step is not "due" while `billing.source` is OPERATOR (a trial or a pilot) (MUT-1353).
- The code pane offers Take card only when no trial was given (Basel Q2, decided). The desk row's Take card action is hidden for a customer with a live trial. The server is unchanged: ADR-295 still sells only Solo, Business or Firm with no trial.

**T11 End of an after-pilot trial** (MUT-1355). The grant expires and `resolveEntitlement` gives STARTER. A daily job, `POST /jobs/v1/billing/accountant-trial-mail`, sends `accountant-trial-ending` 3 days before and `accountant-trial-ended` on the end day. It is modelled on `trial-mail.ts` (stage windows, `send_log` key `atrial:<grantId>:<stage>`, MAIL_DAILY_CAP). A push goes through the existing notify path (phone users only; no phone UI). Behind `ACCOUNTANT_TRIALS`. Copy goes on the Review Desk (Q5, open). Pilot trials never get these mails: they are in the MUT-1101 series.

**T12 Telemetry** (portal, contract bump in `docs/analytics/events.json`, the Flutter copy untouched since the phone is out of scope):
- `desk_trial_given` {phase: pilot|after, days: int, plan: solo|business|firm}
- `desk_trial_changed` {phase, days: int}
- `billing_accountant_trial_viewed` {days_left: int}
Release-only, behind opt-in (ADR-236).

**T13 ADR and override.** ADR-469 (renumber at merge if taken): "An approved accountant gives the trial at set-up". It holds T1–T11. Its override log names **ADR-296 decision 5** (MUT-752's "an account an accountant creates gets no pilot grant on its own; granting stays an operator act"):
- Why: Basel, 2026-12-07, MUT-1351: accountants must onboard clients alone.
- What replaces it: an approved accountant's set-up may carry a trial (pilot: Business 1–60 days, operator lift to 90; after 2027-02-01: a chosen plan up to 30 days). Every other grant stays an operator act.
- Date: 2026-12-07.
It narrows ADR-295 too (Take card only without a trial).

## Tickets and order

| Order | Ticket | Repo | Size | Build | Depends on |
|---|---|---|---|---|---|
| 1 | MUT-1352 Server: trial at set-up, change length, reads, ADR | mini-crm server | M | **opus** (migration and money/entitlement correctness) | none |
| 2 | MUT-1354 Operator: `trial_cap_90` switch | mini-crm server + portal | S | sonnet | MUT-1352 (the cap reads it) |
| 3 | MUT-1353 Portal: Add customer trial, desk end date, Change length, client Billing line, card step | mini-crm portal | M | sonnet | MUT-1352; Basel's wireframe pick |
| 4 | MUT-1355 After-pilot trial end mail and push | mini-crm server | S | sonnet | MUT-1352; copy approval; must land before ~2027-02-25 |

MUT-1354's server part can merge into MUT-1352's branch if the builder prefers. Flag: everything ships behind `ACCOUNTANT_TRIALS` (and `ACCOUNTANT_PROVISIONING`, already off in prod). Rollout: API → portal → switch on.

## Adversarial review (plan-eng-review checklist, run by the planner)

1. *Timezone at the window edge*: T2 owns it with explicit 31 Jan / 1 Feb tests in Jerusalem, and a test at 22:30 UTC on 31 Jan (= 00:30 Jerusalem on 1 Feb, after the pilot).
2. *Prisma CHECK on referredBy without cohort*: avoided by the new column (T5), not by relaxing the CHECK.
3. *pilot-end-job `otherLive`* treats non-cohort grants as other coverage. An after-pilot trial on a former pilot tester would suppress that tester's pilot-end mails. That's right: they're covered.
4. *Replay grants twice*: no; the fingerprint plus stored outcome (T3).
5. *Change length abuse* (an accountant extends forever): the cap counts from the first day, and the window closes for pilot trials (T7).
6. *Unclaimed expiry at 60 days (ADR-300)*: closes unpaid unclaimed accounts. A trial is not a subscription, so a trialing unclaimed account is still removed at day 60. That's right: nobody claimed it. The trial grant is purged with it (cascade).
7. *Accountant account deleted*: `given_by_user_id` and `referred_by_user_id` go to SET NULL, and the trial keeps running, but it is no longer changeable.
8. *Cost*: one column, one batched read per desk page, one daily job (MUT-1355). No new infra.

## Amendments from the ux-architect (2026-12-07, see ux.md §7)

- **T8a Dates on the wire.** `ProvisionedCustomerRow.trial` and `billing.accountantTrial` also carry `startDay` and `lastDay` (YYYY-MM-DD, Asia/Jerusalem). `expiresAt`/`endsAt` is 00:00 on the day after `lastDay`. Every screen and mail shows `lastDay`, so no client does the minus one itself (MUT-1352, used by MUT-1353 and MUT-1355).
- **T8b `givenBy.name`** is the accountant's office (profile) name, falling back to their display name.
- **T15 Portal helper** `trialLastDayOf(today, days)` next to `src/hosted/format/dates.ts`, for the live end-date preview in Add customer and Change length. Test at 23:50 Jerusalem. It mirrors the server's `trialEndOf` minus one day.
- **T16 After the pilot, no plan is preselected.** `TRIAL_PLAN_REQUIRED` is also a field error in the portal.
- **T17 Plan prices follow the form's country** (`planPriceRowsOf(priced, country)`): JO and PS show $, IL shows ₪, VAT-exclusive (ADR-467).
- **T18 `trialPolicy` comes with the desk list.** Add customer opened from the URL shows a loading state for the trial section until it arrives.
- **T19 TRIALS_OFF at submit** (the switch turned off meanwhile): the banner offers "Add without trial", which resends without `trial` under a new Idempotency-Key.
