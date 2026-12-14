# MUT-1647 test plan: AI reads on consent, metered, Starter 3 a week

Companion to `mut-1647-ai-reads.md`. TDD: each row is written red first, then made green. Runs under Node 22.
Server: `npm --prefix server test` (unit), `test:db` (Postgres, CI); root: `npm run test:run` (root imports server
code, so it runs after server changes). Phone: `flutter test --concurrency=2` on the touched files. Heavy runs go
through the heavy-gate queue.

## 1. Server unit tests

### 1.1 `usage/week.ts` (new, pure) — `server/src/usage/__tests__/week.test.ts`
| # | Case | Expect |
|---|---|---|
| W1 | Saturday 23:59 Asia/Jerusalem | week = the Sunday before |
| W2 | Sunday 00:00 Asia/Jerusalem (Saturday 22:00 UTC in winter, 21:00 in summer) | week = that Sunday |
| W3 | DST change weekends (late March, late October) | week boundaries still at local 00:00 Sunday |
| W4 | Week spanning a month and a year end (Sun 27 Dec 2026 – Sat 2 Jan 2027) | one week key `2026-12-27`; `weekResetsOn` = `2027-01-03` |
| W5 | `weekResetsOn` | next Sunday, `YYYY-MM-DD` |

### 1.2 Plan limits — `billing/__tests__/plan-limits.test.ts`
| # | Case | Expect |
|---|---|---|
| L1 | Code table | `starter.aiReadsPerWeek === 3`, `starter.aiReadsPerMonth === 18`; paid weekly = monthly |
| L2 | `validateTable` with Starter AI reads > 0 | no `starter-ai-reads` problem (rule removed) |
| L3 | `aiReadsPerWeek > aiReadsPerMonth` on any plan | `ai-week-over-month` problem |
| L4 | Weekly decreasing up the plans (solo weekly 2 < starter 3) | `order` problem |
| L5 | `planLimitChange` raising Starter weekly 3 → 5 | effective now |
| L6 | Lowering Starter weekly 3 → 2 | effective 1st of next month (Asia/Jerusalem) |
| L7 | `limitsAt` with no stored row for the new field | code value 3 |
| L8 | `noticesOf` on a weekly change | the notice carries `field: 'aiReadsPerWeek'` |
| L9 | `recap.ts` Starter comparison | uses the new Starter numbers (fixture updated) |

### 1.3 Caps — `usage/__tests__/caps.test.ts`
| # | Case | Expect |
|---|---|---|
| C1 | `weekCapOf('starter','AI_READS')` | 3 |
| C2 | `weekCapOf('malafat','AI_READS')` | Firm's weekly |
| C3 | `weekCapOf` for `none`, `freelancer` | null |
| C4 | `weekCapOf` for any other meter | null |
| C5 | Gift month on SCANS | AI_READS caps unchanged (never gifted) |

### 1.4 Gate — `receipts/ai/__tests__/gate.test.ts`
| # | Case | Expect |
|---|---|---|
| G1 | Starter, opted in, 2 of 3 this week, 2 of 18 this month | ok |
| G2 | Starter, 3 of 3 this week | `cap`, window `week` |
| G3 | Solo, 100 of 100 this month, weekly room | `cap`, window `month` |
| G4 | Starter, not opted in | `not_opted_in` (before plan and cap) |
| G5 | Consent under the older version | `not_opted_in` |
| G6 | Plan `none` / `freelancer` | `plan` |
| G7 | Flag off | `flag_off`, reads nothing (`loadReceiptAiGate` touches no store) |
| G8 | `loadReceiptAiGate` | reads month and week counters for the payer's subject key |

### 1.5 Meter and repository — `receipts/ai/__tests__/meter.test.ts`, `repositories/__tests__/usage.record.test.ts`
| # | Case | Expect |
|---|---|---|
| M1 | Count with room in both windows | `counted`; month and week rows +1; one event |
| M2 | Week full, month has room | `cap`; nothing written (event, month, week all rolled back) |
| M3 | Month full, week has room | `cap`; nothing written |
| M4 | Same receipt twice | `duplicate`; counters unchanged |
| M5 | Two concurrent reads at 2 of 3 (Postgres, `test:db`) | exactly one `counted`, one `cap` |
| M6 | `weekCap` null | behaves exactly as today (regression for every other meter) |
| M7 | Local-mode in-memory store | same results M1–M4 |
| M8 | Retention job | deletes week rows older than 8 weeks only |

### 1.6 Opt-in and view — `receipts/ai/__tests__/opt-in.test.ts`, `view.test.ts`
| # | Case | Expect |
|---|---|---|
| O1 | Starter turns on with the agreement | ok, consent recorded, audit row metadata `at` |
| O2 | No plan with AI reads on any profile | 403 `PLAN_REQUIRED` |
| O3 | Without the agreement | 409 `AI_AGREEMENT_REQUIRED`, nothing claimed or read |
| O4 | Starter first opt-in, 10 waiting receipts, 1 used this week | backfill asks for 2 |
| O5 | Turn off from Settings | consent column cleared; `prompts.receiptAi` gets `turn_off` (`offAt` set, no show spent); the `receipt_ai` agreement answer untouched |
| O6 | View for Starter with flag on | `available: true`, `cap.window: 'week'`, `cap.limit: 3`, `resetsOn` next Sunday |
| O7 | View for Solo | `cap.window: 'month'` |
| O8 | `ask` for a person never asked, AI off | `'start'` |
| O9 | AI on | `ask: null`, whatever the counter |
| O10 | `offer` | true exactly when `ask === 'review'` and not at the cap (old clients) |
| O11 | `missedCount` | receipts and cheques of the person's profiles with a required field missing after OCR, last 30 days |

### 1.7 Cheque reader — `cheques/read/__tests__/reader.test.ts`
| # | Case | Expect |
|---|---|---|
| Q1 | Paid plan, uploader **not** opted in, OCR misses the number | no AI call, no AI_READ counted, `aiSkipped: null` (**regression for the gap**) |
| Q2 | Starter, opted in, room left | AI fills, AI_READ counted, `aiRead: true` |
| Q3 | Starter, opted in, week used | no AI call, `aiSkipped: 'limit'`, fields empty, 200 |
| Q4 | OCR complete | no AI, nothing counted |

### 1.8 Statements — `bank-statements/__tests__/ai-step.test.ts`
| # | Case | Expect |
|---|---|---|
| S1 | Starter, opted in, room | the step runs, one AI_READ (STATEMENT) counted in both windows |
| S2 | Starter at the weekly cap | skipped with reason `cap` |

### 1.9 Receipt AI phase — `receipts/ai/__tests__/ai-phase.test.ts`
| # | Case | Expect |
|---|---|---|
| R1 | Starter at the weekly cap, OCR missed vendor | read finishes OCR-only; receipt wire `aiSkipped: 'limit'` |
| R2 | Room left | `aiSkipped: null` |
| R3 | Not opted in | `aiSkipped: null` (the client knows from `receiptAi.on`) |

### 1.10 The ask — `prompts/__tests__/policy.test.ts`, `prompts/__tests__/receipt-ai-ask.test.ts`, `moments/__tests__/eligibility.test.ts`
| # | Case | Expect |
|---|---|---|
| P1 | `promptPolicy('receiptAi')` | user scope, `maxShows: 3`, `windowDays: 365`, answers later/accept/turn_off, no stops |
| P2 | `windowDays` generic rule | the first show after `windowStartedAt + 365 days` starts a new window with `timesShown 1` and `used` cleared |
| P3 | Order for a new person | start (signup) → review → home |
| P4 | review gap | review not due until 3 days after start; due at 3 days |
| P5 | home gap | home not due until 14 days after review |
| P6 | No gap document for 30 days after review is due | home goes before review; review stays third |
| P7 | Three shows in the window, whatever the answers | nothing due until the window ends |
| P8 | `accept` then AI turned off in Settings 2 days later | nothing for 30 days (`offAt`); then the next unused approach, if shows remain |
| P9 | `turn_off` | spends no show |
| P10 | AI on | never due (the counter is not touched) |
| P11 | Person who dismissed the old offer (`receiptAiOfferDismissedVersion` set) | still due (column not read) |
| P12 | Plan `none` / flag off / local mode | not due, nothing spent |
| P13 | Review approach needs the gate to refuse only for `not_opted_in` | at the payer's cap or plan `none`: not due |
| P14 | Answer route with an approach that is not the due one | 409 `ASK_NOT_DUE`, nothing spent |
| P15 | Eligibility | exactly one of `ask.receipt_ai.start/.review/.home` eligible at a time |
| P16 | Catalog test | three entries valid; goal `receipt_ai_on` known; `.review` non-interrupting |
| P17 | offer-dismissed route | records `later` for `review` |
| P18 | Two windows | a person can see the start screen again 12 months after their first ask |

### 1.11 Migration — `server/prisma/__tests__/` (test:db)
| # | Case | Expect |
|---|---|---|
| D1 | Migration applies on a copy of production's schema | creates `usage_week_counters` only |
| D2 | `users.prompts` | byte for byte unchanged for every person (no "never ask" marks) |
| D3 | Rollback | drop table only |

### 1.12 Analytics — `analytics/__tests__/limit-reached.test.ts`, `scripts/__tests__/analytics-taxonomy.test.ts`
| # | Case | Expect |
|---|---|---|
| A1 | First refusal of the week for a payer | one `ai_read_limit_reached {plan:'starter', window:'week'}` (prod gate on) |
| A2 | Second refusal the same week | none (AI_LIMIT_HIT duplicate) |
| A3 | Next week | one again |
| A4 | Non-production API | log line only, nothing to PostHog |
| A5 | Taxonomy | both events in `docs/analytics/events.json`, version bumped, no free-text properties |

### 1.13 Routes / OpenAPI
| # | Case | Expect |
|---|---|---|
| API1 | `GET /v1/me` | `receiptAi.ask` (`start\|review\|home\|null`), `missedCount`, `cap.window` present and typed |
| API2 | `PUT /v1/me/receipt-ai {at:'onboarding', approach:'start'}` | 200; unknown `at` or `approach` → 422 |
| API3 | `POST /v1/me/prompts/receiptAi/answer {answer:'fewer'}` | 422; `{answer:'later'}` without `approach` → 422 |
| API4 | `GET /v1/plans` | `aiReadsPerWeek` on every public plan |
| API5 | `openapi:check` | minor bump, additive only |

## 2. Portal tests (Vitest + Testing Library)

| # | File | Case | Expect |
|---|---|---|---|
| PT1 | `pages/auth/__tests__/signupPath.test.ts` | `ai` stage after `business` and after `scan3` only when `ask === 'start'` | order as designed; skipped otherwise |
| PT2 | `pages/auth/__tests__/SignupAiStep.test.tsx` | renders the `receipt_ai` entry's title, three points, two buttons in Arabic RTL | strings from the catalog keys (no new copy) |
| PT3 | same | Agree | consent PUT (yes, prompt, portal) → receipt-ai PUT `{on:true, at:'onboarding', approach:'start'}` → prompt `accept` → navigates on |
| PT4 | same | Not now | prompt `later` (start); no consent PUT; navigates on |
| PT5 | same | Save fails | toast `saveFailed`, path continues |
| PT6 | `moments/__tests__/ReceiptAiStartMoment.test.tsx` | existing person, `ask.receipt_ai.start` chosen | full card over Home; answers as PT3/PT4 with `at:'prompt'` |
| PT7 | `components/__tests__/ReceiptAiOffer.test.tsx` | `ask === 'review'`, receipt with a gap | the line «اقرأ الناقص بالذكاء الاصطناعي» with Read / Not now |
| PT8 | same | `ask` is `home` or null, or no gap | nothing |
| PT9 | same | Read without a current yes | agreement first, then `readFirst` this receipt; with a yes, straight to the read |
| PT10 | cheque confirm drawer test | read left a required field empty, `ask === 'review'` | the same line; Read re-reads the cheque with AI |
| PT11 | `moments/__tests__/ReceiptAiHomeMoment.test.tsx` | `ask.receipt_ai.home` on Home, no overlay | drawer with the count line above the title; count 0 → no line; hidden on another page or with a drawer open |
| PT12 | `components/__tests__/ReceiptAiSwitchRow.test.tsx` | `cap.window: 'week'` | «1 من 3 هذا الأسبوع» |
| PT13 | same | off from the row | prompt `turn_off`; `ai_consent_answered {no, settings, approach:null}` |
| PT14 | `pages/__tests__/Receipts.test.tsx` | `aiSkipped: 'limit'` on a Starter owner | one quiet line with the reset day and See plans; no review ask |
| PT15 | same | `aiSkipped: 'limit'` for a member who can't upgrade | line without See plans |
| PT16 | `analytics/__tests__/aiConsent.test.ts` | each answer path | one `ai_consent_answered` with the right `answer`/`at`/`approach`; nothing in QA mode |
| PT17 | i18n parity test | `askHome` (ICU plural, ar 1/2/few/other), `usedWeek`, `limitWeek` in ar, en, he | parity green |
| PT18 | `direction.test.ts` / 375 px | each approach and the line at 375 px RTL | no horizontal scroll, logical properties only |

## 3. Phone tests (Flutter, read here, written in the Flutter worktree)

| # | File | Case | Expect |
|---|---|---|---|
| FT1 | `test/presentation/screens/signup/signup_flow_ai_step_test.dart` | business and private paths with `ask == start` | AI step last; Agree turns on; Not now `later`; both finish to Capture |
| FT2 | `test/presentation/moments/receipt_ai_start_moment_test.dart` | existing person, start chosen | full screen; answers recorded |
| FT3 | `test/presentation/screens/receipts/receipt_ai_offer_test.dart` | `ask == review`, receipt or cheque with a gap | the line; Read → agreement if needed → read |
| FT4 | `test/presentation/moments/receipt_ai_home_moment_test.dart` | home chosen | bottom sheet with the count line; answers recorded |
| FT5 | `test/presentation/screens/receipts/receipt_review_limit_test.dart` | `aiSkipped: limit` | the quiet reset line; See plans for an owner |
| FT6 | `test/presentation/screens/settings/receipt_ai_tile_test.dart` | weekly window; off | «1 من 3 هذا الأسبوع»; `turn_off` sent |
| FT7 | analytics contract twin test | `ai_consent_answered` in the Dart contract, same enums incl. `approach` | green |
| FT8 | golden / RTL | each approach on iPhone SE (375×667) Arabic | buttons visible without scrolling |

## 4. Release-QA (recorded)

The scenarios in brief §10 become `qa/features/portal/{setup,moments,receipts}.yaml` entries and
`qa/specs/portal/*.spec.ts` tests tagged `@portal.<area>.<id>`, each user action in `step(...)`; phone in
`mutaba3a-flutter/mutaba3a/qa/features/ios/{signup,moments,receipts,cheques}.yaml`. The clock moves (3 and 14 days between approaches, 30 days after Settings off, 12 months for a new window, next
Sunday) use the QA server's test clock. Every spec runs once to green (`release-qa run --attach --only <id>`);
`release-qa lint` clean with no new unmapped files. Telemetry off; the fake model (`RECEIPT_AI_FAKE=true`).

## 5. Regression watch

- Every non-AI meter: `record(event, cap)` with no week cap behaves as before (M6).
- Paid plans' AI behaviour: unchanged except cheque consent (Q1), which is the intended fix.
- The review offer (MUT-1011) now shows only as approach (b); old clients reading `offer` see it exactly when (b) is due.
- Usage ask (`consent.usage_analytics`) and `ask.receipt_ai.start/.home` never show in the same tab (arbiter budget).
- Local mode: no step, no moment, no AI.

## 6. Coverage

New pure modules (`week.ts`, `receipt-ai-ask.ts`, the `windowDays` rule, gate changes) at 100%; repository and routes ≥ 80%; portal step and
moment ≥ 80%. TEST_PLAN.md gets the MUT-1647 section when the build lands.
