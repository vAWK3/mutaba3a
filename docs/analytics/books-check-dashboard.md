# PostHog dashboard: Books check (MUT-1064, epic MUT-1055)

Spec only. Nothing here is created in PostHog by the ticket that wrote it: Basel (or a session on his word) builds the
dashboard in the **Mutaba3a** project (EU, project 304889) at stage 1 of the rollout, once the portal build that sends
these events is live. Events and properties: [`events.json`](./events.json), contract 2.40.0 (no change for this ticket).

## Emission check (done 2026-12-06, mac-mini-crm `mac-main` f817de682 and mutaba3a-flutter `main` f003449b)

All nine `books_check_*` events are in the contract with `portal`, `ios` and `android` as emitters. Where each is sent:

| Event | Portal (`src/hosted/pages/check/BooksCheck.tsx`) | Phone (`lib/presentation/...`) |
|---|---|---|
| `books_check_run` (`trigger`) | sent, `on_demand` | sent (`books_check_providers.dart`) |
| `books_check_report_opened` (`access`) | sent | sent (`books_check_screen.dart`) |
| `books_check_finding_applied` (`rule`, `confidence`) | sent | sent |
| `books_check_fix_all` (`count_bucket`) | sent | sent |
| `books_check_fix_all_undone` | sent | sent |
| `books_check_finding_dismissed` (`rule`) | sent | sent |
| `books_check_teaser_seen` | sent | sent (`books_check_teaser.dart`) |
| `books_check_upgrade_clicked` | sent | sent |
| `books_check_returned` (`days_bucket`) | sent, with `report_opened` | **not sent** (declared in the phone's contract, no caller) |

Gaps, none blocking the launch:

1. **Phone never sends `books_check_returned`.** Filed as a Bug under the epic (see the ticket comment). Until it is
   fixed, read the return funnel with `surface = portal`.
2. **`trigger` has two of the ticket's three values and never `month_close`.** The ticket's `batch` trigger is the
   server's run after an upload batch: the server sends no PostHog events (ADR-024), so a batch run is invisible in
   PostHog and shows only as the log line `books_check_run` with `trigger = BATCH` in Cloud Logging. `month_close` is
   in the contract for the month close (MUT-971), which does not start a books check yet.
3. **The phone's contract copy is 2.39.0** (the portal's is 2.40.0); the nine events are in both. The Flutter copy of
   2.40.0 follows with the phone release.
4. **Amounts, vendors, document numbers and hashes are never sent** (the events carry `rule`, `confidence`, `access`,
   buckets and the shared `surface`); the dashboard cannot show any.

## Rules

- **Release-only data (ADR-236).** Every insight filters `properties.environment = 'production'` and the test-traffic
  exclusion (`test_traffic.posthog_sql_where` in bug-ops `repos.json`). No QA or local data.
- **Opt-in and anonymous (ADR-090).** Events are sent only after a person said yes to usage sharing, with the install's
  random id and no person profile. Every count is "installs that opted in": an undercount, good for rates and trends,
  never the number of record. The number of record for runs and findings is the server's (below).
- **Surfaces.** Break down by `surface` (portal, ios, android). While the phone build with the Books check is not
  released, `surface = portal` is the whole picture.

## Insights

| # | Tile | Definition |
|---|---|---|
| 1 | **Run, applied, returned** (the launch funnel) | Funnel, unique installs, 30-day window: `books_check_report_opened` -> `books_check_finding_applied` -> `books_check_returned`. Breakdown `surface`. A second variant starts at `books_check_run` (the person pressed Check now); runs after a batch send nothing, so the report-opened variant is the one that sees them. A fix-all counts as applied through tile 3. |
| 2 | **Opened by access** | Trends, weekly, total and unique installs: `books_check_report_opened`, breakdown `access` (full, counts). Counts = free plan or trial seeing the teaser. |
| 3 | **Fix all and its undo** | Trends, weekly: A = `books_check_fix_all`, B = `books_check_fix_all_undone`, formula `B / A`. Second chart: A broken down by `count_bucket`. An undo rate that climbs means the exact matches are not exact enough. |
| 4 | **Applied by rule and confidence** | Trends, weekly: `books_check_finding_applied`, breakdown `rule`, then `confidence`. Which fixes people trust. |
| 5 | **Dismiss rate by rule** | Trends, formula `B / (A + B)`, weekly: A = `books_check_finding_applied`, B = `books_check_finding_dismissed`, breakdown `rule`. A rule people mostly dismiss is a rule that finds the wrong things. |
| 6 | **Return cadence** | Trends, weekly: `books_check_returned`, breakdown `days_bucket` (within_7_days, within_30_days, over_30_days). |
| 7 | **Teaser to upgrade** | Funnel, unique installs, 14-day window: `books_check_teaser_seen` -> `books_check_upgrade_clicked`. Breakdown `surface`. |

## The numbers of record (Cloud Logging, not PostHog)

The server logs, with codes and counts only (never a record, vendor or amount):

| Log `code` | What it says |
|---|---|
| `books_check_run` | A run finished: `trigger` (BATCH, ON_DEMAND, MONTH_CLOSE), `byRule`, `exact`, `suggested`, `fxSkipped`, `suppressed`, `durationMs`. |
| `books_check_batch` | A finished upload batch asked for a run (`receipts`, `failed`). |
| `books_check_failed` | A run failed: should be zero. |
| `books_check_enqueue_failed`, `books_check_batch_failed` | The job queue or a batch start failed: should be zero. |

A log-based metric and dashboard for these are not defined (the plan keeps them out of scope); the Logs Explorer filter
`jsonPayload.code=~"books_check_"` is the check at stage 1. `books_check_failed` above zero blocks the next stage.

## Where the link goes

When Basel builds the dashboard he links its URL on the epic MUT-1055 and on MUT-1064. The AC "a PostHog dashboard in
project 304889 shows the funnel: run -> applied -> returned" closes then.
