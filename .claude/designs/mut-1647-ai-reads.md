# MUT-1647: AI reads on consent, metered, with a Starter taste of 3 a week

Design brief (CLAUDE.md Phase 1). Revised 2026-12-14 with Basel's answers (§13): wireframe A + C
(`mut-1647-wireframes/option-ac.html`), three ask approaches, at most 3 asks a person a year. Ticket: MUT-1647 (parent MUT-1235). Related: MUT-1006 (receipt AI decisions), MUT-1013 (opt-in, cap,
meter), MUT-1253 (the `receipt_ai` agreement), MUT-1319 (Anthropic API, ADR-464), MUT-1478 (cheque reader), MUT-1361
(statement AI step, ADR-536), MUT-731 (Starter), MUT-949/950 (plan limits as data), MUT-603 (soft-ask policy,
ADR-383), MUT-1224/1226 (moments arbiter, ADR-441/443). Branch `feature/mut-1647-ai-reads`.

Basel, 2026-12-10: "AI should always run if they agree to it (and we should prompt them to agree to it on start,
with the consent we have now), but of course metered, for starter, maybe give them a small taste ... about 3 AI
reads per week".

---

## 1. Problem

- The AI fallback runs only for people on Solo, Business or Firm who found the switch (You › App) or the review's
  one-line offer. Starter's AI-read cap is 0 and the plan-limit validator forces it to stay 0
  (`validateTable`: `starter-ai-reads`), so a Starter person never sees what the AI does.
- Nobody is asked at the start. Most people never meet the offer.
- **Found while planning:** the cheque photo reader (`server/src/cheques/read/reader.ts` `aiFill`) checks only the
  payer's AI-read cap, not the uploader's consent. A Solo/Business/Firm person who never agreed has their cheque
  photo sent to the AI when OCR misses a field. Starter is safe today only because its cap is 0. Opening Starter to
  AI without fixing this would send Starter cheques to the AI without consent. This ticket fixes it (Decision 7).

## 2. Acceptance criteria

From the ticket, made testable:

1. **Three approaches, not one drawer three times** (Basel, 2026-12-14, answer 4). While AI reading is off, a person
   is asked through three different approaches, in order, each at most once per window (§4.1 S4):
   - **(a) Start:** a full step. New people: the last step of signup (portal `/setup`, phone `/welcome`). Existing
     people: one start screen the first time they open the app after this ships.
   - **(b) In the review:** one line inside the review of a receipt or cheque whose OCR missed a required field,
     shown only when the AI would actually have filled it (consent is the only thing missing: the plan and the
     payer's room allow the read). It replaces today's review offer (MUT-1011).
   - **(c) Home drawer:** the agreement drawer on Home through the moments arbiter, led by the person's own count of
     receipts that were missing fields.
   Every approach ends in the existing `receipt_ai` agreement (catalog v2, same strings, no new legal text) before
   anything is recorded. "أوافق وأشغّل / Agree and turn on" records the yes (`PUT /v1/me/consents/receipt_ai`,
   source `prompt`) and turns reading on (`PUT /v1/me/receipt-ai {on:true, at}`). "ليس الآن / Not now" leaves it off
   and spends that ask.
2. **At most 3 asks per person per rolling 12 months** (answer 5), counted from the first ask of the window,
   whatever the earlier answers were: people who turned AI off in Settings and people who dismissed the old review
   offer can be asked again. Nobody is ever marked "never ask". A person with AI on is never asked.
3. **Spacing and skips.** At least 3 days between (a) and (b), at least 14 days between (b) and (c); no ask within
   30 days of the person turning AI off in Settings; an ask is skipped (not spent) whenever AI is on, AI is not
   available to the person, or the arbiter has already shown an interrupting moment in that tab.
4. **Runs whenever consented.** With consent on (current consent version), a read where OCR misses a required field
   goes to the AI on every plan with an AI-read limit (Starter, Solo, Business, Firm, Accountant; Malafat as Firm):
   receipts (date, total or vendor missing; low-confidence total re-check), cheques (number, bank, branch, account,
   amount or date missing), statements (MUT-1361's rule). Without consent nothing is sent, on any document.
5. **Metered.** Each AI read counts once against the payer's limits. A read goes only if the payer has room in
   both the monthly and the weekly AI-read limit; the check-and-count is one atomic step (no race at cap − 1).
6. **Starter's taste.** Starter has 3 AI reads per calendar week (Sunday 00:00 Asia/Jerusalem), stored as plan-limit
   data (`aiReadsPerWeek`), editable by the operator in the plan-limits editor, with MUT-950's rules (increase now,
   decrease from the 1st of next month).
7. **At the limit.** When the payer's reads are used, the read finishes with OCR only: the missing fields come back
   empty for the person to type, and the review shows one line with the reset day (and See plans for a Starter
   owner). Nothing errors.
8. **Analytics.** `ai_consent_answered {answer: yes|later|no, at: onboarding|prompt|settings}` from the portal and
   the phone; `ai_read_limit_reached {plan}` from the API, once per payer per window.
9. **Cost estimate** for Starter at 3 reads/week per active user per year, written on MUT-1647 before the build
   (section 11; Basel or the dispatcher pastes it; this planning run does not comment on Jira).
10. Signed out (local mode) and the website are unchanged. Telemetry stays off in QA (`SENTRY_ENABLED=false`,
    `POSTHOG_ENABLED=false`).

## 3. Where things are today (code survey)

| Concern | Where | Today |
|---|---|---|
| Consent record (agreement) | consent engine: `server/src/consent/catalog.json` entry `receipt_ai` v2 (history [1]), `consent_answers`; check `acceptedCurrent` (`consent/view.ts`) | asked only when turning AI on (switch or offer); "Not now" sends nothing |
| Consent record (switch) | `users.receiptAiConsentAt`, `receiptAiConsentVersion` (`RECEIPT_AI_CONSENT_VERSION = '2026-12-06'`), `receiptAiOfferDismissedVersion`, `receiptAiBackfilledAt` (`receipts/ai/consent.ts`) | on = consent under the current version |
| Turning on/off | `PUT /v1/me/receipt-ai` → `setReceiptAi` (`receipts/ai/opt-in.ts`) | 403 `PLAN_REQUIRED` unless a profile is on Solo/Business/Firm (`aiAvailableFrom`); 409 `AI_AGREEMENT_REQUIRED` without the agreement; first on runs the 30-day backfill within the cap |
| Review offer | `POST /v1/me/receipt-ai/offer-dismissed`; portal `ReceiptAiOffer.tsx`; phone `receipt_ai_offer.dart` | paid plans, off, not dismissed, not at cap |
| What clients see | `/v1/me.receiptAi` = `{on, available, offer, cap{used, limit, level, resetsOn}}` (`receipts/ai/view.ts`) | `available` false for Starter |
| Gate | `receiptAiGate` / `loadReceiptAiGate` (`receipts/ai/gate.ts`): flag → uploader → consent → plan in `RECEIPT_AI_PLANS` (solo, business, firm, malafat) → monthly cap | used by receipts (`ai-phase.ts`) and statements (`bank-statements/ai-step.ts`) |
| Cheque AI | `cheques/read/reader.ts` `aiFill` | **cap only, no consent check** |
| Meter | `meterAiRead` (`receipts/ai/meter.ts`) → `usage.record(event, cap)`: event + conditional upsert on `usage_counters` (subjectKey, month, meter `AI_READS`) | monthly only; `hardCapOf(plan,'AI_READS')` always hard |
| Plan limits | `PLAN_LIMITS` (`billing/plans.ts`, fallback), stored rows `plan_limit_changes`, resolver `limitsOf` (60 s cache), `validateTable` (`billing/plan-limits.ts`) | `aiReadsPerMonth`: starter 0, solo 100, business 500, firm 2000, accountant 2000; Starter forced to 0 |
| Usage window | `usageMonthOf` (`usage/month.ts`): Asia/Jerusalem calendar month | no week |
| Soft asks | ADR-383 policy `prompts/policy.ts` (`users.prompts` JSON: timesShown, hiddenUntil, lastAnswer, stoppedAt); routes `/v1/me/prompts`, `/v1/me/prompts/{key}/answer` | keys: rhythm, inviteAccountant, notifications, dailyCheckin, feature.*, backoff.*, emptyGuide.* |
| Moments arbiter | `server/src/moments/catalog.json`, `eligibility.ts`; portal `moments/` (`UsageAskMoment.tsx`), phone `presentation/moments/moment_host.dart` | `consent.usage_analytics` is the model for a first-run consent ask |
| Portal onboarding | `/setup` → `SetupPage.tsx`: choice → password → passkey offer → path (`signupPath.ts`: `business` \| `scan1..3`) → Home / Capture | no AI step |
| Phone onboarding | `/welcome` → `SignupFlowScreen` (`screens/signup/signup_flow_screen.dart`): choice → business (3 steps, `business_setup_flow.dart`) \| private tour (`private_tour.dart`) → Capture | no AI step |
| Phone consent | `widgets/consent/receipt_ai_agreement.dart` (`agreeToReceiptAi`), `consent_sheet.dart`; switch `screens/settings/receipt_ai_tile.dart` | same agreement, phone sheet |

## 4. Solution

### 4.1 Server

**S1. Limits: a weekly AI-read field (MUT-949 data).**
- `PlanLimits` gains `aiReadsPerWeek`. Code fallback: starter 3, solo 100, business 500, firm 2000, accountant 2000
  (paid plans' weekly value equals their monthly one, so it never binds; it exists so the operator *can* set one).
- Starter `aiReadsPerMonth` goes from 0 to 18 (a calendar month touches at most 6 calendar weeks; 18 = 6 × 3, so
  the monthly value never binds before the weekly one and the person sees one number).
- `validateTable`: drop the `starter-ai-reads` rule (Starter may now read); add `ai-week-over-month`:
  `aiReadsPerWeek ≤ aiReadsPerMonth` on every plan. `LIMIT_FIELDS`, `MIN_OF` (`aiReadsPerWeek: 0`), the operator
  schemas (`schemas.ts` limits objects, `billing-plan-change.ts`), `GET /v1/plans` and the operator console's limits
  editor gain the field. The ordering rule (non-decreasing up the plans) applies to it as to every field.
- `billing/recap.ts` (`starterCap: aiReadsPerMonth` in the yearly recap's "would Starter cover you" check) reads the
  new Starter numbers; its test fixture changes from 0 (impact, not a behaviour change Basel needs to pick).

**S2. Weekly window: calendar week, Sunday 00:00 Asia/Jerusalem (recommended; see 6.2).**
- `usage/week.ts` (new, beside `month.ts`, pure): `usageWeekOf(at)` → the Sunday that starts the week, `YYYY-MM-DD`
  in Asia/Jerusalem; `weekResetsOn(week)` → the next Sunday.
- New table `usage_week_counters (subjectKey, week, meter, count, plan, updatedAt)`, PK `(subjectKey, week, meter)`,
  index `(week, meter)`; kept 8 weeks (the usage retention job gains one delete).
- `UsageRepository.record(event, cap, weekCap?)` (port + Prisma + the local-mode in-memory twin): in the same
  transaction as the event and the month upsert, a second conditional upsert on the week row when `weekCap` is not
  null. Either refusing rolls back and returns `{kind:'cap_reached', window:'month'|'week', used, cap}`. The event
  row's `month` stays the occurrence month, so monthly reports are unchanged.
- `hardCapOf` gets a sibling `weekCapOf(plan, 'AI_READS', table)`; only `AI_READS` has a weekly field.

**S3. Gate: consent on every plan with limits, both windows.**
- `RECEIPT_AI_PLANS` gains `starter` (so: starter, solo, business, firm, malafat; accountant rows read via
  `limitsPlanOf`). `aiAvailableFrom` (`view.ts`) adds `STARTER` to `AI_TIERS`; legacy Freelancer and no plan stay out.
- `ReceiptAiGateContext` gains `weekUsed`, `weekLimit`; refusal `cap` carries `window`. `loadReceiptAiGate` reads the
  week counter alongside the month one.
- `meterAiRead` passes both caps; `meterAiCategory` unchanged (metered, never capped).
- **Cheque reader:** `aiFill` runs `receiptAiGate(loadReceiptAiGate(...uploaderUserId: input.userId...))` before
  counting. Not opted in → no AI, no count. The cheque response gains `aiSkipped: 'limit' | null` (never says
  `not_opted_in` to the client: the client already knows `receiptAi.on`).
- Statements already use the gate; they get Starter and the weekly window through it with no change of their own.
- `setReceiptAi`: `PLAN_REQUIRED` now only when none of the person's profiles has a plan with an AI-read limit
  (Starter counts). The backfill (`withinCaps`) uses the smaller of month room and week room, so a Starter first
  opt-in backfills at most 3 receipts.

**S4. The ask: three approaches, 3 a year (ADR-383 extended + ADR-441, no new columns).**

*Policy.* `prompts/policy.ts` gains one optional field, `windowDays`: the show count belongs to a window that starts
at the first show and lasts `windowDays`; the first show after it ends starts a new window with a count of 0. New
fixed key:

```ts
receiptAi: { scope: 'user', hideDays: 3, maxShows: 3, windowDays: 365,
             answers: ['later', 'accept', 'turn_off'], stops: [] }
```

- No answer stops it for good (answer 5). `accept` spends the show and turns AI on; eligibility (below) then keeps
  the ask away for as long as AI is on. `turn_off` (the Settings switch turned off) spends nothing and starts a
  30-day cool-off. `later` spends the show.
- The state stays in `users.prompts.receiptAi` (JSON, no column): `{ windowStartedAt, timesShown, lastShownAt,
  lastAnswer, used: ('start'|'review'|'home')[], offAt }`. `used` resets with the window.

*Which approach is next* (`prompts/receipt-ai-ask.ts`, new, pure; the server decides, clients only render):
1. Not eligible when AI is on, `RECEIPT_AI` is off, the person has no plan with AI reads on any profile (plan
   `none` / legacy Freelancer), local mode, `timesShown ≥ 3` in the window, or `now < offAt + 30 days`.
2. Next approach = the first of `start → review → home` not in `used`, with its own gap since `lastShownAt`:
   `review` ≥ 3 days, `home` ≥ 14 days, `start` (only when it is not the first ask of a new window) ≥ 14 days.
3. `review` waits for its trigger (a receipt or cheque in review with a missing required field, and the gate
   refuses only for `not_opted_in`). If it has been due 30 days with no trigger, `home` goes first and `review`
   stays available as the third.
4. A new window starts again at `start`: an existing person sees the start screen on their next app open.

*Moments catalog* (one counter, three entries, all `source: {kind:'prompt', key:'receiptAi', scope:'user'}`,
goal `receipt_ai_on`, added to `moments/goals.ts`):
- `ask.receipt_ai.start`: interrupting, phone + portal (existing people; for new people the signup step is the
  same approach and records the same show).
- `ask.receipt_ai.review`: non-interrupting, client detector `review_gap` (the review names it as a candidate;
  the server confirms the gate and the policy).
- `ask.receipt_ai.home`: interrupting, phone + portal, Home only, no overlay open.
`eligibility.ts` makes exactly one of them eligible at a time, from `receipt-ai-ask.ts`.

*The old review offer* (MUT-1011, `receiptAi.offer`, `POST /v1/me/receipt-ai/offer-dismissed`,
`receiptAiOfferDismissedVersion`) is folded into approach (b): `offer` stays on the wire for old clients and is
true exactly when `review` is the next approach; the offer-dismissed route records `later` on `receiptAi`. The
column stays (no destructive migration) and is no longer read.

*Settings.* Turning AI off writes `turn_off` (cool-off, nothing spent). The consent engine answer is not touched
(the agreement stays agreed, ADR-386), so a later yes from any approach turns AI on without asking the agreement
again; the agreement shows only to people without a current yes.

*No data migration for the ask* (answer 5): nobody is marked; everyone without AI on starts a fresh window at their
first ask. Existing `prompts` keys are untouched.

`/v1/me.receiptAi` gains `ask: 'start' | 'review' | 'home' | null` (the approach that is due now, for the signup
step and the review to read) and `cap.window: 'week' | 'month'` (the window with less room left now; Starter shows
week). `offer` stays as described.

**S5. Analytics (contract `docs/analytics/events.json`, minor bump).**
- Client event `ai_consent_answered {answer: 'yes'|'later'|'no', at: 'onboarding'|'prompt'|'settings', approach:
  'start'|'review'|'home'|null}`, portal and phone, sent after the answer is stored. `at` is the ticket's: the signup
  step is `onboarding`, the existing-person start screen, the review line and the Home drawer are `prompt`, the
  switch is `settings`. `approach` (added here; null from Settings) says which of the three approaches it was, so
  each approach's yes rate can be read. `no` only from Settings (the switch turned off); `later` = Not now. The
  existing `receipt_ai_toggled {on, surface}` stays for the switch.
- Server event `ai_read_limit_reached {plan, window, environment}`: from the API (reads happen in jobs; a client
  never sees most refusals), production API only (ADR-236, behind `telemetry-gate.ts`), once per payer per window.
  Dedupe through the usage ledger: a new usage kind `AI_LIMIT_HIT` (metered, never capped, no meter) with entity key
  `<subjectKey>:<window>:<period>`, whose unique `(kind, entityKey)` makes the second hit a duplicate. No person,
  no amount, no text.

### 4.2 Portal (`src/hosted/**`) — Basel's pick: A + C

- **P1 approach (a), the start step.** New people: `signupPath.ts` `PathStage` gains `'ai'`; after the business
  step's `onCreated` and after scan3's Scan, go to `'ai'` when `me.receiptAi.ask === 'start'`, else straight on
  (Home / Capture / Subscribe overlay as today). `SignupAiStep.tsx` renders the existing `ConsentAsk` for
  `RECEIPT_AI_AGREEMENT` in a card inside `SetupLayout` (option A). Existing people: `moments/ReceiptAiStartMoment.tsx`
  renders the same card full-page over Home on the first open (`ask.receipt_ai.start`). Agree →
  `useReceiptAiAgreement({source:'prompt'})` then `setReceiptAi({on:true, at})`, prompt answer `accept`; Not now →
  prompt answer `later`. Either way, continue to where the path was going.
- **P2 approach (b), in the review (option C's place).** `ReceiptAiOffer.tsx` becomes the review approach: shown when
  `me.receiptAi.ask === 'review'` and the receipt has a gap (`aiReadGap`), same for the cheque confirm drawer
  (MUT-1415) when the read left a required field empty. One line and two buttons; Read opens the agreement (only
  without a current yes) and then reads this document first (`readFirst` for a receipt; a re-read for a cheque).
  The review names the candidate `ask.receipt_ai.review` to the arbiter when it opens.
- **P3 approach (c), the Home drawer (option A).** `moments/ReceiptAiHomeMoment.tsx` (pattern: `UsageAskMoment.tsx`),
  mounted by the shell when the arbiter chooses `ask.receipt_ai.home` on Home with no overlay open (rules of
  `useUsageAsk`): the `ConsentAsk` drawer with one lead line above the title, the person's own count
  (`missedCount`, receipts and cheques with a missing field in the last 30 days; the line is left out at 0).
- **P4 limit state (option A's quiet line).** `ReceiptReview` and the cheque confirm drawer show one line under the
  fields when `aiSkipped === 'limit'`: `hosted.receiptAi.limitWeek` / existing `atCap` with the reset date, plus
  `hosted.billing.starter.seePlans` (existing key) for a Starter owner who can upgrade. No banner: the limit is not
  an error and the person has nothing to fix (DESIGN.md minimal copy). `ReceiptAiSwitchRow` shows `usedWeek` when
  `cap.window === 'week'`.
- **P5** `ReceiptAiSwitchRow` turning off sends prompt `turn_off` and `ai_consent_answered {no, settings}`; turning
  on from the row sends `{yes, settings}` after the agreement.

### 4.3 Phone (`mutaba3a-flutter/mutaba3a`, read-only in this plan)

- **F1 approach (a).** `SignupFlowScreen`: after `BusinessSetupFlow.onCreated` and after the private tour's last
  screen, a `SignupAiStep` (same `SignupStepSwitcher` transition) when `me.receiptAi.ask == 'start'`; the consent
  sheet body from `consent_sheet.dart` for `receipt_ai` full-screen, then `_finish()`. Existing people: a
  `ReceiptAiStartMoment` (full screen) for `ask.receipt_ai.start` in `moment_host.dart`.
- **F2 approach (b).** `receipt_ai_offer.dart` becomes the review approach in `receipt_review_sheet.dart`, and the
  cheque confirm sheet gets the same line.
- **F3 approach (c).** A `ReceiptAiHomeMoment` (bottom sheet) for `ask.receipt_ai.home`, calling
  `agreeToReceiptAi(context, ref, source: ConsentSource.prompt)` and the prompt answer, with the count line.
- **F4 limit state.** The same quiet line in the receipt review and the cheque confirm sheet; `receipt_ai_tile.dart`
  shows the weekly count.
- **F5** `app_{ar,en,he}.arb` keys mirroring the portal's; analytics contract twin
  (`domain/services/analytics/analytics_contract.dart`).

## 5. API contracts and error states

All changes additive (OpenAPI minor bump; `openapi:check`).

| Call | Change | Errors |
|---|---|---|
| `GET /v1/me` | `receiptAi.ask: 'start'\|'review'\|'home'\|null`; `receiptAi.missedCount: number`; `receiptAi.cap.window: 'week'\|'month'`; `available` true for Starter; `offer` = (`ask === 'review'`) for old clients | — |
| `PUT /v1/me/receipt-ai` `{on, readFirst?, at?, approach?}` | `at: 'onboarding'\|'prompt'\|'settings'`, `approach: 'start'\|'review'\|'home'` (optional, for the audit row's metadata; default `settings`). Starter allowed. `on:false` records `turn_off` on the ask. | 403 `PLAN_REQUIRED` (no plan with AI reads on any profile), 409 `AI_AGREEMENT_REQUIRED`, 404 (readFirst not the person's To-review receipt), 422 `readFirst` with `on:false` |
| `POST /v1/me/prompts/receiptAi/answer` `{answer, approach}` | new key under the existing route; `approach` required for `later`/`accept` and must equal the approach that is due | 404 unknown key (old server), 409 `ASK_NOT_DUE` (not the due approach: a stale client), 422 answer not in `later\|accept` |
| `POST /v1/me/receipt-ai/offer-dismissed` | kept for old clients: records `later` for approach `review` | as today |
| `PUT /v1/me/consents/receipt_ai` | unchanged (`source: prompt` from every approach) | as today |
| `GET /v1/plans`, operator limits endpoints | `aiReadsPerWeek` on each plan | operator write: 422 `ai-week-over-month`, `range`, `order` |
| Receipt wire (`ExpenseReceipt`, review) | `aiSkipped: 'limit' \| null` (optional; null = not skipped for the limit) | — |
| `POST /v1/cheques/read` | `aiSkipped: 'limit' \| null` | as today; never an error for the limit |
| Moments arbiter routes | unchanged; the catalog gains `ask.receipt_ai.start`, `.review`, `.home` | — |

Error states in the UI: the agreement save fails → toast `hosted.receiptAi.saveFailed` (existing), the step still
continues (onboarding is never blocked); the prompt answer fails → logged, the moment ends for this session (the
show is not spent, so the same approach can come back); an old API without `ask` → the client treats it as null.

## 6. Data model and migration

### 6.1 Migration `2026121xxxxxxx_mut1647_ai_reads_week`
1. `CREATE TABLE usage_week_counters` (as S2), PK and index.
2. No data step: the ask marks nobody (answer 5). The ask's state lives in the existing `users.prompts` JSON and is
   created at a person's first ask.
3. No column changes on `users` or `plan_limit_changes` (fields are rows; the new field is a code value until the
   operator writes one). `receiptAiOfferDismissedVersion` stays and is no longer read. No backfill of week
   counters: the week starts empty on release day.
Warn the orchestrator before merging (a Prisma migration restarts the dev server).

### 6.2 Rolling 7 days vs calendar week

| | Calendar week (Sun 00:00 Asia/Jerusalem) | Rolling 7 days |
|---|---|---|
| Cap check | one PK lookup + conditional upsert, race-free (PATTERNS "A hard cap is a conditional upsert") | count `usage_events` by `occurredAt > now − 7d` under a row lock or advisory lock per payer; slower, new pattern |
| Reset the person sees | one date: «تتجدّد الأحد 21 كانون الأول» | "the oldest read frees up at 14:32 Thursday": a moving target, hard to say in one line |
| Fairness | 3 on Saturday + 3 on Sunday = 6 in two days (harmless at 3) | never more than 3 in any 7 days |
| Fits existing model | mirrors `usageMonthOf` / `usage_counters`; retention trivial | needs event scans; events kept 25 months anyway |
| Israel's week | starts Sunday, like the people using it | — |

**Recommendation: calendar week starting Sunday 00:00 Asia/Jerusalem.** Same race-free counter pattern as the
month, one reset date to show, and the burst it allows is at most 6 reads (≈ $0.02).

## 7. Reuse analysis (COMPONENT_REGISTRY / PATTERNS)

- **Reused as is:** `ConsentAsk` (portal), `consent_sheet.dart` (phone), `useReceiptAiAgreement`,
  `agreeToReceiptAi`, the `receipt_ai` catalog entry and strings, the review offer's line and buttons (MUT-1011
  copy), ADR-383 prompt routes, the moments arbiter and its consent-moment pattern (`UsageAskMoment`),
  `usage.record`'s conditional upsert, `limitsOf` resolver, `hardCapOf`, `SetupLayout`, `SignupStepSwitcher`,
  `hosted.billing.starter.seePlans`, `receiptAi.atCap`.
- **Extended:** `PlanLimits` (one field), `UsageRepository.record` (optional week cap), `receiptAiGate` (week),
  ADR-383 `PromptPolicy` (optional `windowDays`), `ReceiptAiView` (`ask`, `missedCount`, `window`), `PathStage`
  (`ai`), `ReceiptAiOffer` / `receipt_ai_offer.dart` (become approach b, also on cheques), phone signup flow (one
  step), moments catalog (three entries on one key).
- **New:** `usage/week.ts`, `usage_week_counters`, `prompts/receipt-ai-ask.ts` (which approach is next, pure),
  `SignupAiStep` (portal and phone, thin wrappers), the start and Home moment widgets. No new visual component: every
  frame is an existing component in a new place.
- New patterns, each one line in PATTERNS.md: "a meter may have a weekly hard cap beside the monthly one" and "a
  soft ask may count its shows per rolling window (`windowDays`) and rotate its approaches".

## 8. Impact

- **Privacy:** consent is now required on cheques (fix, built first). The agreement wording (v2) says "receipts and
  invoices"; cheques and statements were already read under it (MUT-1478, MUT-1361). No version bump (ticket: no
  new legal text); Decision 8.
- **Cost:** section 11. The Starter scan cap (12 a month) already bounds Starter AI reads to about 2–3 a week in
  practice; the weekly limit mostly guards bursts.
- **Plans and copy:** website pricing table and terms read `GET /v1/plans` (MUT-953); Starter now shows "3 AI reads a
  week". That copy goes through `arabic-copy-pass` with this ticket's keys. The yearly recap's Starter comparison
  changes (S1).
- **Moments budget:** `ask.receipt_ai.start` and `.home` are interrupting; the arbiter's per-tab budget keeps them
  from stacking with the usage ask. `.review` is inline and never interrupts.
- **The old review offer goes away as its own thing:** people who dismissed it (offer-dismissed) are no longer
  exempt; they get the review approach again within the 3-a-year limit (answer 5).
- **Release order:** server first (additive), then portal, then phone; an old client ignores `ask` and `window` and
  still shows the review offer from `offer` (which now follows the policy).
  The flag stays `RECEIPT_AI`; production already runs it.
- **Local mode:** no AI (unchanged); no approach ever shows signed out (`ask` absent there).
- **Tech debt to file (MUT-804):** none introduced; the cheque consent gap is fixed here, so no ticket.

## 9. i18n (ar / en / he)

Existing keys reused unchanged: `consentAsk.receiptAi.title|point1|point2|point3|accept|decline`,
`receiptAi.offer|offerRead|offerNotNow` (MUT-1011, already approved in all three), `receiptAi.atCap`,
`receiptAi.saveFailed`, `billing.starter.seePlans`. New keys (portal `src/hosted/i18n/*.json`, phone `app_*.arb`
twins). **Arabic and Hebrew are DRAFT** until the `arabic-copy-pass` skill and Basel (or a native reviewer) approve
them; English via `/slopmonster`.

**Copy per approach** (each approach has its own words; the agreement that follows is the same legal text):

| Approach | What the person reads first | en | ar | he |
|---|---|---|---|---|
| (a) start | the agreement title, nothing before it | Read receipts with AI? | قراءة الإيصالات بالذكاء الاصطناعي؟ (existing) | לקרוא קבלות עם AI? (existing) |
| (b) review | one line + Read / Not now, then the agreement only without a current yes | Fill the gaps with AI · Read · Not now | اقرأ الناقص بالذكاء الاصطناعي · اقرأ · ليس الآن (existing) | השלמת החסר עם AI · קריאה · לא עכשיו (existing) |
| (c) Home | the person's count above the agreement title (left out at 0) | `hosted.receiptAi.askHome` | draft, below | draft, below |

New keys:

| Key | en | ar (draft) | he (draft) |
|---|---|---|---|
| `hosted.receiptAi.askHome` | `{n, plural, one {1 document was missing fields in the last 30 days} other {# documents were missing fields in the last 30 days}}` | `{n, plural, one {مستند واحد بخانات ناقصة في آخر 30 يومًا} two {مستندان بخانات ناقصة في آخر 30 يومًا} few {# مستندات بخانات ناقصة في آخر 30 يومًا} other {# مستندًا بخانات ناقصة في آخر 30 يومًا}}` | `{n, plural, one {מסמך אחד עם שדות חסרים ב-30 הימים האחרונים} other {# מסמכים עם שדות חסרים ב-30 הימים האחרונים}}` |
| `hosted.receiptAi.usedWeek` | `{used} of {cap} this week` | `{used} من {cap} هذا الأسبوع` | `{used} מתוך {cap} השבוע` |
| `hosted.receiptAi.limitWeek` | `This week's AI reads are used · Resets {date}` | `انتهت قراءات هذا الأسبوع · تتجدّد {date}` | `קריאות ה-AI של השבוע נוצלו · מתחדש {date}` |

`{date}` is a weekday and day: «الأحد 21 كانون الأول» (Levantine months via `getLocale`, Western digits, DESIGN.md);
Hebrew «יום א׳ 21 בדצמבר». No explainer sentences; the three agreement points are the existing legal text. The
plan table's "3 AI reads a week" uses the plans copy keys of MUT-952/953 (`{n} قراءات بالذكاء الاصطناعي في
الأسبوع`, draft) and is part of the same copy pass. (The earlier `typeThem` key is dropped: option B was not picked.)

## 10. QA scenarios (Phase 5)

Portal (`qa/features/portal/*.yaml`, specs in `qa/specs/portal/`), phone (`mutaba3a-flutter/mutaba3a/qa/features/ios/`).
Every spec runs with the QA fake model (`RECEIPT_AI_FAKE=true`), telemetry off, and the QA server's test clock for
the day gaps.

| id | Where | Steps (as the person would say them) | Promise |
|---|---|---|---|
| `portal.setup.ai-agree` (setup.yaml) | portal | Open a fresh setup link, choose For my own expenses, set a password, skip the passkey, go through the three receipt screens, see «قراءة الإيصالات بالذكاء الاصطناعي؟», press «أوافق وأشغّل» | consent PUT (yes, prompt, portal), then PUT receipt-ai {on, at:onboarding, approach:start}; Capture opens; You › App switch on |
| `portal.setup.ai-later` | portal | Same with For a business; press «ليس الآن» | prompt `later` (start); Home opens; switch off; nothing read |
| `portal.ai-ask.review` (moments.yaml) | portal | After Not now at signup, move the clock 3 days, upload a receipt the OCR half-reads, open its review | the line «اقرأ الناقص بالذكاء الاصطناعي» shows; Read → agreement → this receipt is read first |
| `portal.ai-ask.home` | portal | Not now on the review line, move the clock 14 days, open Home | the drawer shows with «3 مستندات بخانات ناقصة في آخر 30 يومًا» above the agreement |
| `portal.ai-ask.three-then-quiet` | portal | Not now on all three; move the clock 30 days; open Home and a half-read review | nothing shows until 12 months after the first ask |
| `portal.ai-ask.new-year` | portal | Move the clock 12 months after the first ask; open the app | the start screen shows again (a new window) |
| `portal.ai-ask.existing-start` | portal | As an existing Starter person who never answered, open the app | the start screen shows once (approach a) |
| `portal.ai-ask.after-turn-off` | portal | Turn AI off in You › App; open a half-read review the same day; move the clock 30 days; open it again | no ask in the 30 days; then the review line |
| `portal.ai-ask.yes-never-asked` | portal | Agree from the review line; open Home 14 days later | no ask while AI is on |
| `portal.receipts.ai-starter-fills` (receipts.yaml) | portal | As a Starter person with AI on, upload a receipt the OCR half-reads | the fields fill «From the receipt — check it»; switch row «1 من 3 هذا الأسبوع» |
| `portal.receipts.ai-starter-limit` | portal | Upload a fourth half-read receipt in the same week | fields stay empty; one quiet line «انتهت قراءات هذا الأسبوع · تتجدّد الأحد …» and See plans |
| `portal.cheques.ai-ask-review` (cheques.yaml) | portal | AI off, read a cheque photo with a blurred number | the review line shows in the cheque drawer; no AI read before Read |
| `portal.receipts.ai-no-consent-no-read` | portal | As a Solo person with AI off, upload a half-read receipt and read a cheque photo | no AI read on either (no AI_READ counted) |
| `ios.signup.ai-agree` | phone | New install, sign in, private path, three screens, agree | on; Capture |
| `ios.signup.ai-later` | phone | Business path, Not now; 3 days later a half-read receipt; Not now; 14 days later open Home | the review line, then the Home sheet with the count; never the same approach twice |
| `ios.receipts.ai-starter-limit` | phone | Fourth half-read receipt in a week on Starter | empty fields and the quiet reset line |
| `ios.cheques.ai-needs-consent` | phone | Scan a cheque with a blurred number while AI is off | fields empty, no AI read, the review line |

`paths` cover: `signupPath.ts`, `SetupPage.tsx`, `SignupAiStep.tsx`, `ReceiptAiStartMoment.tsx`,
`ReceiptAiHomeMoment.tsx`, `ReceiptAiOffer.tsx`, `ReceiptReview`, the cheque confirm drawer,
`ReceiptAiSwitchRow.tsx`, and the phone files named in 4.3. Tier `secondary` for all (AI is optional).

## 11. Cost estimate (Starter, 3 AI reads a week, per active person, per year)

**Model and sizes from the code** (`server/src/config.ts`, `receipts/ai/claude-messages.ts`, `server/ocr/app/ai_image.py`):
provider default `anthropic` (Anthropic's own API, ADR-464; Vertex pricing differs and is not used in production);
first read `claude-haiku-5-5`; a second read on `claude-sonnet-5-5` only for a field Haiku left empty; `max_tokens`
600; image is one JPEG, long edge 1,400 px, ≤ 1.5 MB; up to 60 categories in the prompt; one forced tool.
Cheques: Haiku only, one call. Statements: Haiku only, ≤ 80 rows / 200 vendors / 60 categories, `max_tokens` 4,000.

**Prices** (claude-api skill, cached 2026-10-06, Anthropic first-party): Haiku 5.5 $0.10 in / $0.50 out per MTok
(prompts ≤ 100K tokens); Sonnet 5.5 $2.00 in / $10.00 out per MTok.

**Assumptions**
- Image tokens ≈ width × height / 750 (Anthropic's vision guidance). A 4:3 photo at 1,400 × 1,050 ≈ 1,960 tokens;
  a full square 1,400 × 1,400 ≈ 2,610 (worst). *Before the build, confirm with `messages.count_tokens` on 10 real
  receipts (ticket AC).*
- Rest of the prompt: tool schema (~3.5 KB) ≈ 900, system prompt ≈ 170, upload day + 60 categories ≈ 750, tool-use
  overhead ≈ 350 → **≈ 4,100 input tokens** per receipt read (≈ 4,750 worst).
- Output: ≈ 250 tokens typical, 600 max.
- Sonnet escalation on 30% of AI reads (prod baseline MUT-1007: OCR got amount and date right on 27% of reads; the
  escalation share is unmeasured, 30% is a planning figure).
- A fully active Starter person uses all 3 reads every week: 3 × 52 = 156 reads a year. (In practice fewer: Starter
  can scan 12 a month, and only reads with a gap go to the AI.)
- Category picks (text only, Haiku, ≈ 1,500 in / 60 out, metered not capped) on each Starter scan: 144 a year.

**Per read**
| | Input | Output | Cost |
|---|---|---|---|
| Haiku receipt read | 4,100 × $0.10/M = $0.00041 | 250 × $0.50/M = $0.000125 | **$0.00054** |
| Sonnet escalation | 4,100 × $2/M = $0.0082 | 250 × $10/M = $0.0025 | **$0.0107** |
| Expected receipt read (30% escalate) | | | **$0.0037** |
| Worst receipt read (always escalate, square image, 600 out) | 4,750 in on both | 600 out on both | **$0.0163** |
| Cheque read (Haiku only) | | | ≈ $0.0005 |
| Statement read (Haiku, worst) | 12,000 × $0.10/M | 4,000 × $0.50/M | ≈ $0.0032 |
| Category pick | 1,500 × $0.10/M | 60 × $0.50/M | $0.00018 |

**Per fully active Starter person per year**
- Expected: 156 × $0.0037 + 144 × $0.00018 ≈ **$0.60**
- Worst case: 156 × $0.0163 + $0.03 ≈ **$2.57**
- Haiku only for Starter (no Sonnet escalation): 156 × $0.00054 + $0.03 ≈ **$0.11**
- Per 1,000 fully active Starter people: ≈ **$600 / year** expected ($2,570 worst, $110 Haiku-only).

The usage ledger (`AI_READ` events by plan) gives the real number a month after release; `ai_read_limit_reached`
shows how often Starter hits the 3.

## 12. Build order

1. **Server** (one branch; the builder starts with the cheque consent fix, answer 7):
   S3a cheque consent fix → S1 limits field + validator + schemas → S2 `usage/week.ts`, migration, `record(…,
   weekCap)` (Prisma + local twin) → S3 gate/meter/view/opt-in → S4 `windowDays` in the policy, `receiptAi` key,
   `receipt-ai-ask.ts`, three moment entries, eligibility, offer folded in → S5 analytics contract +
   `ai_read_limit_reached`. Checks: server typecheck, lint, `openapi:check`, `npm --prefix server test`, root suite
   (root imports server code).
2. **Portal:** P1 start step (signup + existing-person start) → P2 review approach (receipts, cheques) → P3 Home
   drawer → P4 limit line + weekly count → P5 switch analytics; i18n ar/en/he (draft → arabic-copy-pass);
   `release-qa lint`; specs pass once.
3. **Operator console:** the limits editor shows `aiReadsPerWeek` (wherever MUT-951's editor lives; it renders
   `LIMIT_FIELDS`, so likely the label only).
4. **Phone:** F1 → F2 → F3 → F4 → F5 (Flutter repo, its own worktree).
5. **QA:** the scenarios in section 10, portal then phone, on the shared simulators per the QA standard.

## 13. Decisions for Basel

Answered 2026-12-14 (Basel, through the coordinator):

1. **Weekly window: calendar week from Sunday 00:00 Israel time.** Yes.
2. **Starter: 3 a week, monthly ceiling 18.** Yes.
3. **Starter gets the Sonnet second look.** Yes.
4. **Up to three asks, each a different approach** (changed). Planned as (a) start step → (b) the review of a
   document with a gap → (c) the Home drawer with the person's count; gaps 3 and 14 days (§4.1 S4).
5. **No permanent "never ask"; at most 3 asks per person per rolling 12 months from the first ask** (changed). One
   counter with point 4; a person with AI on is never asked; no data migration marks anyone.
6. **Starter's first turn-on backfill is capped at the week's room.** Yes.
7. **Fix the cheque AI consent gap in this ticket, first.** Yes.
8. **Wireframe: A + C**: A's drawer for the start step and Home, C's in-review ask as approach (b), A's quiet line for
   the limit (`option-ac.html`). Banner not used: the limit is not an error and needs no action, so the quiet line
   follows the minimal-copy rule; no reason found for the banner.

Still open (each with a recommended default; the build goes ahead with the default unless Basel says otherwise):

9. **Keep agreement v2's wording** (it names receipts and invoices; cheques and statements are read under it too).
   Recommended: keep, no version bump now; add "cheques and statements" at the next legal wording change.
10. **`ai_read_limit_reached` is sent by the API**, once per payer per week (or month). Recommended: API. Reads run in
    jobs, so the clients miss most limit hits.
11. **Over-cap gift never lifts AI reads** (unchanged, 2026-12-02). Recommended: keep.
12. **New: 30 days of quiet after someone turns AI off in Settings.** Recommended: 30 days. Asking right after a
    deliberate "off" reads as not listening; it still counts within the 3 a year.
13. **New: the gaps between asks.** Recommended: (a)→(b) at least 3 days, (b)→(c) at least 14 days, and (c) goes
    before (b) when no document with a gap turns up within 30 days. The review ask needs a real gap; Home should
    not follow it too soon.
14. **New: existing people's approach (a) is a one-time start screen** on their first app open after release, and a
    new 12-month window starts again at (a). Recommended: yes. It is the "ask at start" for people who signed up
    before this.
15. **New: the old review offer is folded into approach (b)** (its own Not now no longer exempts anyone).
    Recommended: yes. One ask system instead of two that could both show.
16. **New: `ai_consent_answered` gets an `approach` property** (start / review / home) beside the ticket's `at`.
    Recommended: yes. It shows which approach earns the yes.
