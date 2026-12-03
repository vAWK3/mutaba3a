# PostHog dashboard: MTB3A daily check-in (MUT-1005)

Spec only. Nothing here is created in PostHog by the ticket that wrote it: the dashboard is built in the MTB3A project
after the phone and portal builds that send the events have shipped (until then every insight is empty). Events and
properties: [`events.json`](./events.json), contract 2.21.0 (`daily_checkin_*`, `push_permission_result`,
`mail_prefs_changed`, plus `reminder_*`, `reporting_rhythm_set`, `invite_offer_*` for MUT-606/609).

## Rules

- **Release-only data (ADR-236).** Every insight filters `properties.environment = 'production'` and the project's
  test-traffic exclusion (`test_traffic.posthog_sql_where` in bug-ops `repos.json`: dev, QA and demo builds, localhost,
  emulators). No QA or local data on the dashboard.
- **Anonymous.** `distinct_id` is the install's random id; there are no person profiles. "A person" below means "an install",
  and the phone and the portal are two installs. Opted-in = the install has `daily_checkin_prompt_answered` with
  `answer = turn_on`, or a `daily_checkin_setting_changed` with `state = on` for `push` or `email`.
- **The server sends no events (ADR-090).** `daily_checkin_sent` and `daily_checkin_skipped` from MUT-1002's plan are not
  PostHog events. The send counts (the denominator of send-to-open) come from the server's own check-in send log
  (MUT-1002, no body stored): count of rows per channel and day, read by the operator query below and entered beside the
  PostHog tile.

## Insights

| # | Tile | Definition |
|---|---|---|
| 1 | **Ask funnel** | Funnel, unique installs, 14-day window: `daily_checkin_prompt_shown` -> `daily_checkin_prompt_answered` where `answer = turn_on` -> `push_permission_result` where `purpose = daily_checkin` and `status = granted`. Breakdown: `place`. (The portal card has no third step; read it as a two-step funnel.) |
| 2 | **Opt-in rate by attempt** | Trends, formula `B / A`: A = `daily_checkin_prompt_shown`, B = `daily_checkin_prompt_answered` where `answer = turn_on`; both unique installs, breakdown `attempt` (first, second, third). |
| 3 | **Send to open by channel** | Opens: trends of `daily_checkin_opened`, unique installs, breakdown `channel` (push, email); a second series for `action = nothing_today`, which counts as opened but records no expense. Sends: the server log (below). Rate = opens / sends per channel per week, entered by hand beside the tile. |
| 4 | **Opt-out rate** | Trends, formula `(A + B) / C`: A = `daily_checkin_setting_changed` where `setting in (push, email)` and `state = off`, B = `mail_prefs_changed` where `category = daily_checkin` and `state = off`, C = opted-in installs (definition above, cumulative). Weekly. |
| 5 | **Conversion** | Funnel, 2-hour conversion window: `daily_checkin_opened` where `action != nothing_today` -> `expense_recorded`. Breakdown `channel`. An expense saved within 2 hours of an opened check-in is a conversion. |
| 6 | **Days with an expense per week, opted-in vs not (the success metric)** | SQL insight below. |

### Insight 6, HogQL

```sql
SELECT
  week,
  opted_in,
  count() AS installs,
  avg(days_with_expense) AS avg_days_with_expense
FROM (
  SELECT
    toStartOfWeek(timestamp) AS week,
    distinct_id,
    distinct_id IN (
      SELECT distinct_id FROM events
      WHERE event IN ('daily_checkin_prompt_answered', 'daily_checkin_setting_changed')
        AND (properties.answer = 'turn_on' OR properties.state = 'on')
        AND properties.environment = 'production'
    ) AS opted_in,
    uniqIf(toDate(timestamp), event = 'expense_recorded') AS days_with_expense
  FROM events
  WHERE timestamp >= now() - INTERVAL 12 WEEK
    AND properties.environment = 'production'
    AND properties.surface IN ('ios', 'android')
    -- plus the test_traffic exclusion from repos.json
  GROUP BY week, distinct_id
)
GROUP BY week, opted_in
ORDER BY week, opted_in
```

An install counts for a week when it sent any event that week (it was active), so an install that logged nothing counts
as 0 days. Opt-in is read over all time, so the comparison starts at the week of the first opt-in: read the lines from
there, and compare the same installs before and after on the trend of the opted-in line.

### Send log (server, operator query, MUT-1002)

Counts only, per channel and day, no body and no address (table `daily_checkin_sends`, MUT-1002). From `server/`,
`npm run db:psql` against production, then:

```sql
SELECT "localDate", channel, result, count(*)
  FROM daily_checkin_sends
 WHERE "localDate" >= to_char(now() - interval '14 days', 'YYYY-MM-DD')
 GROUP BY 1, 2, 3
 ORDER BY 1 DESC, 2, 3;
```

`SENT` rows are the sends (the denominator of send-to-open); `LOGGED_TODAY` are the days skipped because the person had
already logged; `NO_DEVICE` (push with no live phone) and `MAIL_UNAVAILABLE` (mail before MUT-615) are the others.

## Order of work

1. Contract 2.21.0 (this ticket) lands first; the phone copy in `mutaba3a-flutter` (`test/fixtures/analytics/`, currently
   2.18.0) is refreshed by the first phone ticket that sends one of these events (MUT-606, MUT-1003).
2. MUT-1002, MUT-1003, MUT-1004, MUT-606 send the events; each ticket's tests include the guard accepting them.
3. After the first release carrying them, build the dashboard from the table above in the MTB3A project and link it on MUT-1005.
