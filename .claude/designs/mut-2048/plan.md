# MUT-2048 technical plan (epic-ops planner, 2026-12-22)

Tickets are the source of truth; this file mirrors them. Read with `shape.md`, `research.md`, `ux.md`, `wireframes.html`.

## Build order

```
MUT-2049 (now, deadline 2027-01-11)      MUT-2050 (now)      MUT-2051 (now)
                                                                  │
MUT-2052 (now) ──────────────────────────────────────────────────┤
                                                                  ▼
                                   MUT-2053 server weekly job (after 2051 + 2052)
                                       │                    │
         [Basel's pick: switch layout] ▼                    ▼ [Basel's pick: mail layout] + Review Desk
                              MUT-2054 portal, MUT-2385 phone        MUT-2055 template + subjects + order
                                                                     (WEEKLY_GUIDE_MAIL goes on only after 2055)
```

| Ticket | Repo | Build | Size | Buildable now |
|---|---|---|---|---|
| MUT-2049 one-off effect read | mini-crm | sonnet | S | yes (run before 2027-01-11) |
| MUT-2050 no «פרסומת» | mini-crm | sonnet | S | yes |
| MUT-2051 one-click audit | mini-crm | sonnet | M | yes |
| MUT-2052 measurement | mini-crm | opus (new signed-redirect + privacy retention design with no precedent) | L | yes |
| MUT-2053 weekly job | mini-crm | opus (legal consent gating + scheduled job across the measurement contract) | L | after 2051, 2052 |
| MUT-2054 portal switch + mail-off | mini-crm | sonnet | M | after Basel's pick + 2053 |
| MUT-2385 phone switch | mutaba3a-flutter | sonnet | S | after Basel's pick + 2053 |
| MUT-2055 template, subjects, order | mini-crm | sonnet | M | after Basel's mail-layout pick; copy to Review Desk |

## Technical decisions (RULES §3; ADR-728 in DECISIONS.md, number re-checked at merge)

- **T1 Consent.** Weekly guide sends only when `marketingEmailOn(answers)` (ADR-724) AND `mailWanted(mailPrefs, 'weeklyGuide')`. `weeklyGuide` is a new `MailCategory` (opt-out, absent = on). One-click (RFC 8058) on the guide turns off `weeklyGuide` only; "Stop all marketing mail" on the mail-off page writes `marketing_email` OUT via `setMarketingEmail(… source 'unsubscribe', surface 'email')`. No second catalog consent. Provisioned accounts with no answer get nothing (MUT-2337 consistent).
- **T2 Order lives in code**, not in an operator editor: `server/src/weekly-guide/catalog.ts` `WEEKLY_GUIDE_ORDER` (ordered entries `{ guideId, usedWhen }`) plus `WEEKLY_GUIDE_APPROVED = false` flipped by MUT-2055 after Basel approves on the Review Desk (same pattern as `EARLIER_MAIL_APPROVED`). Replaces the intake's "operator view: order + approve" (YAGNI: Basel approves once; a change is a code change through review).
- **T3 "Used" = the moments ladder.** Reuse `ladderOf()` / `LadderUsage` (`server/src/prompts/feature-facts.ts`, `moments/ladder.ts`). Extend `USED_FEATURES` and `ladderUsage` with the counts the guide list needs that are missing: `emailReceipts` (receipts filed from the receipts address), `clients` (customers on owned profiles), `payments` (payments recorded), `bills` (bills recorded), `conversions` (currency conversions). Counts only. A guide without a server-readable signal is not in the weekly list.
- **T4 Measurement tables** (MUT-2052): `mail_sends` (id uuid, userId, mail varchar(40), campaign varchar(60), feature varchar(40) null, locale, sentAt, convertedAt null, conversionClosedAt null) and `mail_clicks` (sendId, linkId varchar(20), firstAt, prefetch bool; PK (sendId, linkId)). FK userId on delete cascade (erasure follows the person). Pruned at 13 months on API start beside `pruneDeliveries`. No address, no URL query, no IP, no user agent stored.
- **T5 Tagged link** = `${PORTAL_ORIGIN}/v1/mail-links/<token>`; token = `<sendId b64url>.<linkId>.<path b64url>.<sig>`, sig = HMAC(HKDF(pepper,'mail-link:v1'), `sendId:linkId:path`). Path must be portal-relative (`/` then not `/` or `\`). Bad sig with a safe path → 302 to the path, nothing logged; unsafe or missing path → 302 to `/`. GET logs once per (send, link); HEAD never logs; a click < 60 s after `sentAt` is stored `prefetch = true` and not counted. 302 with `Cache-Control: no-store`, `Referrer-Policy: no-referrer`. Rate-limited by the existing IP limiter key `mail-link`.
- **T6 Conversion** checked by a daily job `POST /jobs/v1/mail/conversions` (Cloud Scheduler 06:00 Asia/Jerusalem): for sends with a `feature`, `convertedAt` null and `conversionClosedAt` null: feature now in `used` → `convertedAt = now`, emit `mail_converted`; send older than 7 days → `conversionClosedAt = now`. A feature already used at send time is never sent a guide (T3), so first use is implied. Day granularity is accepted.
- **T7 Server events** (`docs/analytics/events.json` `serverEvents`, contract minor bump): `mail_sent {mail, campaign, feature?}`, `mail_link_clicked {mail, campaign, link, feature?}`, `mail_converted {mail, campaign, feature, days}`. Through `ServerEvents` (ADR-236 gate): production API only.
- **T8 Schedule.** Terraform Cloud Scheduler `weekly-guide-send`: `0 10 * * 0` Asia/Jerusalem → `POST /jobs/v1/weekly-guide/send` (X-Job-Token). Idempotency key `weekly-guide:<isoWeek>:<userId>`; a second run in the same ISO week sends nothing new; capped runs continue on the next scheduler retry (job also scheduled `0 14 * * 0` as a catch-up, same week key).
- **T9 Flag** `WEEKLY_GUIDE_MAIL` (terraform `weekly_guide_mail`, default false; production.tfvars false until 2055 approved). Off or order not approved → job answers `{ skipped: 'flag-off' | 'order-not-approved' }`.
- **T10 Language**: person's locale, Arabic default; Hebrew behind the existing `PRODUCT_NEWS_HEBREW` server gate (renamed nothing; documented as "promotional Hebrew gate"), else English.
- **T11 No double tell**: skip a person whose ledger has a `news.product` row in the last 7 days; record a ledger row `news.weekly_guide` (channel email) so `newsHoldDays` also holds the matching tip.
- **T12 Never-signed-in accounts: skipped in v1** (pending Basel, inbox `decision`; the job's who-filter is one predicate, easy to flip).

## QA scenarios (release-qa, `qa/features/portal/*.yaml`)

- `mailprefs.weekly-guide-switch` (2054): You › Notifications → Weekly guide off → reload → still off; marketing off → guide row disabled/hidden per pick.
- `mailprefs.weekly-guide-mail-off` (2054): open `/mail-off?mail=weekly-guide#<token>` → Stop → "Stopped" + Undo; "Stop all marketing mail" → Product news row off in settings.
- `operator.mail-measurement` (2052): Operator › Mail shows sent/clicked/converted for a seeded campaign; tagged link `/v1/mail-links/<token>` lands on the target page.
- `weekly-guide.job` (2053): API-level spec: seeded people → job run → mail preview shows guide 3 for a person who used 1 and 2; second run sends nothing.
- `mail.no-advert-label` (2050), `mail.one-click-optional` (2051): API-level specs over `mail:preview` output and headers.
- Phone (MUT-2385): `qa/features/phone/settings.yaml` `settings.weekly-guide-switch` on QA iPhone.

## Additions after the ticket pass

- **T13** `MAIL_LINK_TRACKING` (server flag, terraform `mail_link_tracking`, default false): off = plain links, nothing logged; on only after Basel approves the privacy-policy line (MUT-2052).
- `/jobs/v1/weekly-guide/send` and `/jobs/v1/mail/conversions` sit under `/jobs`, which ADR-727 closes on the public front door: Cloud Scheduler calls the direct service host like every other job.

## Adversarial review (planner, `/plan-eng-review` checklist)

| Finding | Fix taken |
|---|---|
| "Never twice" rests on `mail_sends`, kept 13 months; a guide could repeat after that | Accepted: the order holds 13 guides (13 weeks); also checked against the `news.weekly_guide` ledger rows. |
| Link scanners inflate clicks | HEAD not counted, clicks < 60 s after the send stored as prefetch. |
| Open redirect through the link route | Path-only, portal-relative, tests for `//`, `/\`, absolute and encoded forms. |
| Pepper rotation breaks tokens | A bad signature still redirects to a safe path; only logging is lost. |
| MUT-2049 data disappears on any API start after 2027-01-11 | Ticket buildable now, run as an operator step with a deadline in the Epic Inbox. |
| Weekly guide and product news the same week | Skip when a `news.product` ledger row is under 7 days old. |
| Pick B would remove the server category | Server builds A/C shape now; B is a small follow-up. |
| Provisioned accounts (MUT-2337) | No marketing answer = no guide, by the consent gate. |
| ISO week at the Sunday/Saturday boundary | Week computed in Asia/Jerusalem; tested at 00:30 Sunday and 23:30 Saturday. |
