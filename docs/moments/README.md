# Moments catalog, ledger and budget (MUT-1222, ADR-441, ADR-442)

Every ask, tip, celebration, gate and push MTB3A can put in front of a person is one entry of one catalog. The server
chooses which one (at most one per call), keeps one ledger of what was shown, and holds one budget across phone,
portal and push. Clients choose *when* (the slot) and render the moment with its existing widget.

- **The catalog:** `server/src/moments/catalog.json` (canonical), validated at boot by `server/src/moments/catalog.ts`.
  The portal imports it from there; the phone keeps a byte-identical copy at `assets/moments/catalog.json` in
  `mutaba3a-flutter` (MUT-1225), pinned by the sha256 in `scripts/__tests__/moments-catalog.test.ts`.
- **The budget:** `server/src/moments/budget.ts` (pure), held to the shared vectors
  `server/src/moments/__tests__/fixtures/budget-cases.json` (the phone copies them for its offline allowance; also pinned).
- **The arbiter:** `server/src/moments/choose.ts` (pure) over `eligibility.ts` (what each moment's own state says).
- **The ledger:** table `moment_events`, person-scoped, idempotent by `(userId, clientEventId)`, no content, deleted with
  the person, pruned after 13 months by the daily usage prune.
- **The API:** `GET /v1/me/moments/next`, `POST /v1/me/moments/events`, `GET /v1/me/moments/push-plan`;
  `GET /v1/operator/moments`, `PUT /v1/operator/moments/{id}` (the per-moment switch, table `moment_switches`, history
  in `moment_switch_changes`).

## An entry

| Field | Meaning |
|---|---|
| `id` | `<family>.<name>` (`tip.scan`, `ask.rhythm`, `gate.terms`); never reused |
| `class` | `required` > `consent` > `service` > `accountant` > `celebration` > `discovery` > `commercial` (the order is the rank) |
| `surfaces` | `phone`, `portal`, or `push` (a push moment is push only and not interrupting) |
| `interrupting` | covers what the person was doing; only these spend the in-app budget and only these `next` returns |
| `source` | where its state lives: `prompt` (ADR-383 key, `scope` user/profile), `consent` (ADR-386 id), `client` (a detector the client implements), `server` (a detector here). `needsCandidate: true` on a prompt or consent whose conditions only the client knows: the client names it in `candidates`, the server still checks its state |
| `group` | the tip group "Fewer like this" lowers for 30 days |
| `goal`, `goalWindowDays` | what doing the thing looks like (MUT-1232 counts it) |
| `expiryDays` | dropped this many days after it was first eligible (a `suppressed` row, reason `expired`) |
| `freeInSaveConfirmation` | celebrations only: inside the save confirmation it spends nothing (Basel, 2026-12-04) |

## The budget (Basel, 2026-12-04; all env)

Rolling 7 days per person, a "day" is the last 24 hours. `MOMENTS_INAPP_PER_WEEK=2`, `MOMENTS_INAPP_PER_DAY=1`,
`MOMENTS_PUSH_PER_WEEK=3`, `MOMENTS_PUSH_PER_DAY=1`, `MOMENTS_ACCOUNTANT_SPENDS=true`, Tips `MOMENTS_TIPS_MORE_PER_WEEK=2`,
`MOMENTS_TIPS_NORMAL_PER_WEEK=1`, `MOMENTS_TIPS_FEWER_EVERY_DAYS=14` (Off is none).

| class | in-app | rule |
|---|---|---|
| required | bypasses, spends nothing | never refused |
| consent | spends | never refused by the budget; at most one consent moment a 7 days |
| service, accountant | spends | never refused by the week; still at most the per-day cap |
| celebration | spends, except inside the save confirmation | at most one a day |
| discovery | only what is left | Tips quota (shared with commercial), 3 days apart, Fewer like this skips its group 30 days |
| commercial | only what is left | Tips quota, one a 14 days |

What spends: a `shown` row of an interrupting moment on `phone` or `portal`; a `sent` row on `push_local` or
`push_server`. `answered` (including `ignored`), `opened`, `goal` and `suppressed` (`not_seen`, `holdout`, `expired`,
`switched_off`) spend nothing themselves.

## Server pushes (MUT-1247)

`notifyUser` (`server/src/push/service.ts`) takes `momentId` and `eventKey` on the request. A send that reached at least
one phone writes one `sent` row on `push_server` (not one per phone), id = hash of moment, person and key (the local day
for `push.daily_checkin`, the message id for `push.accountant_message`), so a re-run lands once. Kinds with no moment
(`pilot_end`, `unclaimed_digest`, `test`) name none and write no row. The budget never refuses a server push; it counts:
service and accountant pushes spend, and `MOMENTS_ACCOUNTANT_SPENDS=false` records the accountant push without counting it.
`GET /v1/me/moments/push-plan?days=7` returns `serverSentThisWeek` and `serverPushesPlanned` (accountant deliveries held
for their `notBefore`). The phone reports an open as `opened` on `push_server` through `POST /v1/me/moments/events`.

## The feature ladder (MUT-1229)

Discovery feature tips are not offered in a fixed order: `server/src/moments/ladder.ts` offers the **first unlocked
feature the person has not used**. A discovery moment with a `ladder` in the catalog is a rung:

| Field | Meaning |
|---|---|
| `after` | prerequisites, all must hold: `<fact>>=<n>` or `<fact><=<n>` over `entries` (manual expenses, ever), `phoneEntries` (money entries from the phone's capture surfaces, ever), `periodsClosed` (closed months and done VAT periods; the phone's `periodReviewedOnPhone` counts as one), `vatPeriodDueInDays` (days to the nearest records-due date; no VAT period = never holds) |
| `usedWhen` | the feature that means they already use it, so it is never tipped: `scan` (a receipt is filed), `bankTexts` (an expense was shared in), `portal` (a browser session exists), `accountantAccess` (an invite or grant exists), `widgets` (a widget, quick action or Siri entry exists), `malafat` (a Malafat binding on their profile, or a Malafat identity linked to them), `coOwners` (another member on a profile of theirs, or a co-owner invite sent on it), `taxAuthority` (a Tax Authority connection on their profile), `claude` (an OAuth grant of their own agent, live or revoked), `invoicing` (a document issued on their profile). MUT-2053, read by the weekly guide mail and on no tip: `emailReceipts` (a receipt came in by email), `clients` (a client on their profile), `payments` (a payment applied to an Owed entry), `bills`, `conversions` |

Rungs are in catalog order. The ladder only picks which feature tip is next (at most one is eligible); the budget, the
Tips level and the discovery spacing still decide whether any shows. Under `MOMENTS_ENGINE` both `GET /v1/me/moments/next`
and the legacy `GET /v1/me/prompts/next` return the ladder's choice; off, the old catalog order applies.

`MOMENTS_LADDER_OVERRIDE` changes order and prerequisites without a release (JSON, validated; a bad value is logged and
the catalog's ladder stays):

```json
{ "order": ["tip.portal"], "rungs": { "tip.scan": { "after": ["entries>=8"], "usedWhen": "scan" } } }
```

`order` lists rungs to put first (the others follow in catalog order); `rungs` replaces one rung's `after` and/or `usedWhen`
(`null` clears it). Only moments that already carry a `ladder` may be named. A new feature tip is a catalog entry with its
`ladder`, a `FEATURE_CATALOG` row naming its `momentId`, and its trigger in `prompts/feature-catalog.ts`.

## The catalog tips (MUT-1209, catalog 1.6.0)

Six more feature tips, copy in `docs/reminders/copy-deck.md` `## tips` (the portal shows the title, the body and Show me how
when the server names a guide). They come **only through `GET /v1/me/moments/next` with `MOMENTS_ENGINE` on**
(`momentsOnly` in `FEATURE_CATALOG`): the legacy `GET /v1/me/prompts/next`, and `next` with the engine off, keep to scan,
bank texts and portal, the ids older apps know. Each tip: its trigger (`eligible` in `prompts/feature-catalog.ts`), then
the ladder's prerequisite (`after`), then not used (`usedWhen`, also checked in the trigger), then the budget.

| Moment | Surfaces | Trigger | Ladder `after` | Guide | Goal |
|---|---|---|---|---|---|
| `tip.widgets` | phone | none beyond not used | `phoneEntries>=3` | none | `moment_accepted` |
| `tip.malafat` | phone, portal | owns a Business profile | `entries>=5` | none | `moment_accepted` |
| `tip.co_owners` | phone, portal | owns a Business profile, and `OWNER_INVITES` is on | `entries>=5` | `add-a-co-owner` | `moment_accepted` |
| `tip.tax_authority` | phone, portal | the Get started Tax Authority step is offered (server configured, plan allows) and not done, and the card is not showing it | `entries>=5` | `tax-authority` | `moment_accepted` |
| `tip.claude` | phone, portal | the Get started Claude step is offered (`agent_access`) and not done, and the card is not showing it | `periodsClosed>=1` | `connect-claude` | `moment_accepted` |
| `tip.invoicing` | phone, portal | a profile is set up to issue (the Get started invoicing step is done) | `entries>=5` | `issue-first-invoice` | `document_issued` |

`tip.voice` (phone only) is the phone's voice card (Add to Siri, a spoken preview): a `client` moment, detector
`voice_onboarding`, group `capture`, goal `moment_accepted`; the phone decides when it is due.

Only `tip.invoicing` has a goal measured from the product's data; the others count Show me how, so Operator > Moments shows
no holdout comparison for them.

## The invite-your-accountant offer (MUT-609)

`ask.invite_accountant` is a discovery moment the server decides (`inviteAccountantEligible` in `eligibility.ts`; facts in `invite-accountant-facts.ts`): an owned Business profile with no active or pending accountant, 20 entries or more, never in the account's first 7 days, and at a period end (last 5 days, or first 10 days of the next period) or within 2 days after a period download. Three offers ever per profile (ADR-383 `inviteAccountant`): Not now = `later` (30 days), I don't have an accountant = `stop`, Invite = `accept`, a close without an answer spends one offer. The phone and the portal ask with `profileId`.

## The pilot-end sheets (MUT-1696, epic MUT-1101)

Two interrupting `service` sheets, once per person across devices, dark behind `PILOT_END` (the clients only detect them while the billing answer carries `pilot`/`pilotEnded`):

- `notice.pilot_recap` (phone, portal; client detector `pilot_recap_due`): the recap at 7 days. Due when the pilot `stage` is d7, d1 or end, the recap card would show, and the person has neither paid nor been revoked; never shown before. The window runs from 7 days before the end to the end day, then expires (`suppressed`, reason `expired`). Co-owners are included.
- `notice.pilot_starter` (phone, portal; client detector `pilot_starter_due`): "now on Starter". Due when `pilotEnded.stage` is `grace_over` and `POST /v1/billing/pilot-dropped-seen` answered `first: true` (MUT-1215): the client that gets `first: true` names the candidate. The portal (MUT-1697 M2, ADR-506) names it for as long as `pilotEnded.stage` is `grace_over` and lets the ledger keep it to once; it reports `pilot-dropped-seen` itself for the event.

Class `service`, not `commercial`: the sheets say the date and what changes on the account, so Tips Off must not hide them. Changing the class later is a one-word catalog change. The recap's `pilot_recap_viewed` event carries `place: sheet`.

## Adding a moment

1. Add the entry to `catalog.json`, bump `version`, and append its sha256 to `scripts/__tests__/moments-catalog.test.ts`.
2. A `prompt` source needs an ADR-383 policy (`prompts/policy.ts`), a `consent` source an entry in `consent/catalog.json`,
   a `client` detector a name in `CLIENT_DETECTORS` and an implementation in each client listing its surface.
3. Copy the catalog to the phone (`assets/moments/catalog.json`) in the same release.
4. Add its id (dots as underscores) to the `moment` enums of `moment_shown` and `moment_answered` in `docs/analytics/events.json` and bump the contract (a test holds the two lists equal), and, for a portal moment, to `PORTAL_MOMENTS` in `src/hosted/moments/portalMoments.ts` (a test holds that list to the catalog's portal ids).

## Clients: when and what they can render (MUT-1226, ADR-443)

The clients choose when to ask (`slot`, `entry`); the server chooses which. A client that cannot render a moment right now
(its screen, a drawer open, a feature it has not built) names it in `exclude=<csv of catalog ids>` (same id format as
`candidates`): the arbiter skips it, writes no ledger row for it, and picks the next. An older server ignores the key.
The portal (`src/hosted/moments/`) sends every portal-surface moment it cannot render at that moment, so a consent ask
that waits for Home never blocks the passkey card behind it.

## Holdout and goals (MUT-1232, ADR-444)

- **Holdout.** `inHoldout(userId, {pct, salt})`: uint32 of the first 4 bytes of sha256(userId + salt) mod 100 < `MOMENTS_HOLDOUT_PCT` (default 10, 0 to 50). Not stored; same on every surface. With the engine on, held-out people get no discovery moment from `next` (the answer says `holdout: true`) or from the legacy prompt route. When the budget would have shown one, a single `suppressed` row, `meta.reason = 'holdout'`, is written (once per person and moment).
- **Catalog fields.** Every entry has `goal` (what the person does) and `goalWindowDays` (7 for most classes, 14 for discovery and commercial, 1 to 3 for pushes). Catalog 1.3.0; the phone's copy must be re-synced.
- **Goal job.** `POST /jobs/v1/moments/goals` (job token; Cloud Scheduler `mutaba3a-moments-goals`, daily 04:10 Asia/Jerusalem) writes an idempotent `goal` row per person who reached the goal inside the window (`meta.group` is `shown` or `holdout`). Domain goals compare with the holdout; ledger goals (`rhythm_set`, `checkin_on`, `app_lock_on`, `moment_accepted`, `moment_opened`) are flagged `comparable: false`.
- **Operator > Moments** (`GET /v1/operator/moments`): per moment `goal` and `stats.days30` / `days90` (shown, people, answers, goal and holdout goal rate; rates null under 5 people), plus `holdoutPct`. The switch is the existing `PUT /v1/operator/moments/{id}`.

## Learning (MUT-1230, ADR-445)

- **What it learns.** Nightly, per person, from their own entries and ledger rows only (no PostHog, no consent lookup): `rhythm` (`daily`: entries on 12 or more of the last 28 days; `batcher`: 60% or more of 60 days' entries, at least 6, in the last 5 days of a month; else `unclear`), `multiplier` (0.5 to 1.5) and `pushHour` (the local hour push opens cluster in, 3 or more opens). Stored in `users.momentProfile` with `momentProfileAt`.
- **Multiplier.** 1, minus 0.1 per fast dismissal in 28 days (`later` or `stop` within 3 s of `shown`, or `ignored`; at most -0.5), plus 0.15 per goal event and 0.05 per push open (at most +0.5), plus 0.1 for 4 or more active days a week, minus 0.1 for 1 or fewer, plus 0.1 when most rows with an entry point come from a widget, quick action, share or Siri. `scaledTotals` applies it to the week's totals: floors 1 in-app and 1 push, ceilings 3 and 4; per-day caps stay. Vectors: `server/src/moments/__tests__/fixtures/learn-cases.json` (the phone can run the same file).
- **Rhythm shapes timing.** A batcher is shown discovery moments in the last 5 days of the month only; every other class, and every other rhythm, is untouched.
- **Job.** `POST /jobs/v1/moments/learn` (job token; Cloud Scheduler `mutaba3a-moments-learn`, daily 04:40 Asia/Jerusalem): the stalest profiles first, 500 per batch, up to 40 batches a run; a profile is fresh for 20 hours. A profile older than 7 days reads as none. With `MOMENTS_LEARNING` off, or the engine off, it answers `enabled: false` and writes nothing.
- **Operator.** `GET /v1/operator/moments/person?email=`: rhythm, multiplier, best push hour, last computed, and `learning` (whether they apply). Operator > Moments has the lookup under the list.

## The product news (MUT-1233, ADR-446)

- **Catalog 1.4.0.** `newsHoldDays` (1 to 30; only a feature tip may carry it) is 5 on `tip.scan`, `tip.bank_texts` and `tip.portal`: after an issue that lists the feature (`features` on the issue, set in Operator > Product news) was sent, that feature's tip waits that many days (`moments/news-hold.ts`, read in `eligibility.ts`). The phone's copy `assets/moments/catalog.json` must be re-synced with the same file in the same release (`scripts/__tests__/moments-catalog.test.ts` pins the sha).
- **Ledger.** The send writes one `sent` row per person, channel `email`, class `commercial`, moment `news.product` (not in the catalog), `clientEventId` `news:<month>:<userId>`. The budget counts only in-app shown and push sent, so email spends nothing.
- **The weekly guide (MUT-2053, ADR-745).** Each send writes one `sent` row, channel `email`, class `commercial`, moment `news.weekly_guide` (not in the catalog), `clientEventId` `guide:<week>:<userId>`, `meta` `{ week, guideId, feature }`. The tip whose `usedWhen` is that feature waits `newsHoldDays` for that person, as after a product-news issue.

## Flags

`WEEKLY_GUIDE_MAIL` (MUT-2053, default off): off = the Sunday job mails nobody and `/v1/me/mail-prefs` answers `weeklyGuide: null`.

`MAIL_LINK_TRACKING` (MUT-2052, ADR-745, default off): on, the issue's links to the portal are tagged and measured (Operator › Mail).
`PRODUCT_NEWS_MAIL` (default off): off = Send mails nothing. `PRODUCT_NEWS_HEBREW` (default off): Hebrew readers get English until on. Terraform: `product_news_mail`, `product_news_hebrew` (MUT-2533).

`MOMENTS_LADDER_OVERRIDE` (optional JSON, see the ladder). `MOMENTS_ENGINE` (default off): `next` answers what the old rules would (the one feature prompt), `features` on
`/v1/me` has no `moments`, the ledger is still written. On: the arbiter chooses, legacy `GET /v1/me/prompts/next` honours
the budget, and period-status `reminderDefaults.caps` reads `MOMENTS_PUSH_PER_*` instead of `REMINDER_CAP_PER_*`.
`MOMENTS_LEARNING` (default off, acts only with the engine): off = no profile is read or written, multiplier 1. Turn on only after MUT-1234's privacy text is approved.

## Event pushes (MUT-617, ADR-531)

Four server pushes (a fifth, `push.form101_sent`, MUT-1995 below) for what the phone can't know offline, each a catalog moment: `push.receipts_ready` (service), `push.accountant_accepted`,
`push.receipts_asked` and `push.period_ready` (accountant). MUT-2001 adds `push.accountant_request` (to the person: «طلب ربط من \<office\>», `data.requestId`) and `push.accountant_request_accepted` (to the accountant: the client's name, `data.profileId`); both name a person on the lock screen (ADR-548) and never carry the request's note. They go through `server/src/push/event-push.ts`, which skips (and never holds) an
event when push is off, the operator switched the moment off, the person's own switch is off (receipts: Reminders › Receipts; the other three:
the accountant-notices mail category), it is quiet hours (21:00–08:30), a receipts push meets a day off or a fixed best time, or the per-day push
budget (local and server pushes together) is spent. `GET /v1/me/moments/push-plan` lists `serverPushesSent` (last 48 hours) and each push carries
`data.replaces`, so the phone drops its own reminder for the same thing.

`push.form101_sent` (MUT-1995, ADR-563, accountant class, same gate and switch): an employee sent Form 101, to each owner and co-owner of the profile. The line carries the employee's first name ("{first name} sent Form 101"); `data` is ids only (`profileId`, `employeeId`, `versionId`).
