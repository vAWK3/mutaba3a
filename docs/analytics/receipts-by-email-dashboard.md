# PostHog dashboard and outcome chart: receipts by email (MUT-1080, epic MUT-1067)

Spec only. Nothing here is created in PostHog by the ticket that wrote it: Basel (or a session on his word) builds the
dashboard in the **Mutaba3a** project (EU, project 304889) at launch stage 1, once the portal build that sends these
events is live. Events and properties: [`events.json`](./events.json), contract 2.40.0.

## Rules

- **Release-only data (ADR-236).** Every insight filters `properties.environment = 'production'` and the project's
  test-traffic exclusion (`test_traffic.posthog_sql_where` in bug-ops `repos.json`). No QA or local data.
- **Opt-in and anonymous (ADR-090).** The portal sends events only after a person said yes to usage sharing, and the
  `distinct_id` is the install's random id, no person profile. So every count is "installs that opted in": an
  undercount, good for rates and trends, never the number of record. The numbers of record are the server's (the
  outcome chart below, and the operator console's grants).
- **The server sends no PostHog events.** What happened to each email is a server log line, so it lives in Cloud
  Monitoring, not in PostHog (below).
- **Surfaces.** The portal emits all of these today (verified in `src/hosted`). The contract lists the phone as an
  emitter of the four `receipt_email_*` events as well; whether the phone build emits them is MUT-1076/MUT-1077's, so
  read the funnels with `surface = portal` until the first phone build with receipts by email is live, then without
  the filter. `source`, `edited` and `hours_to_approval` on `expense_recorded` are the portal's only until the
  Flutter copy of `events.json` is on 2.40.0 and the phone's approval sends them.

## Insights

| # | Tile | Definition |
|---|---|---|
| 1 | **Setup funnel** | Funnel, unique installs, 14-day window: `receipt_email_onboarding_seen` -> `receipt_email_address_copied` -> `receipt_email_sheet_opened` -> `receipt_email_sender_added`. Breakdown: `surface`. The card is shown only before the first email, so step 1 is the first-run audience; the sheet can also be opened from the strip, the Capture menu, You, or Client books, which skip step 1, so also read steps 3 and 4 alone (tile 2). |
| 2 | **Setup rate** | Trends, formula `B / A`, weekly, unique installs: A = `receipt_email_sheet_opened`, B = `receipt_email_sender_added`. Breakdown `from` (strip, menu, settings, client_books) on A. `sender_added` with `verified = true` is the account email (no link needed); `false` means a confirmation link was sent. |
| 3 | **First-run card: seen -> dismissed** | Funnel, unique installs, 7-day window: `receipt_email_onboarding_seen` -> `receipt_email_onboarding_dismissed`. Dismissing without copying is the "not for me" signal; the card also collapses by itself on the first email, which is not an event (the server knows, PostHog does not). |
| 4 | **Onboarding seen -> first approved emailed receipt** | Funnel, unique installs, 30-day window: `receipt_email_onboarding_seen` -> `expense_recorded` where `source = email`. "First email received" itself is a server fact (no person, no event), so the funnel ends at the first approval, which is the step the epic's success measure cares about. |
| 5 | **Approvals by source** | Trends, weekly, unique installs and total count of `expense_recorded` where `source` is set, breakdown `source` (email, upload). Share of approvals that came by email = email / (email + upload). |
| 6 | **Edit rate by source** | Trends, formula `B / A`, weekly: A = `expense_recorded` where `source` is set, B = the same where `edited = true`. Breakdown `source`. A higher rate for email than for upload means the email reader is wrong more often; compare with the 2026-12-02 baseline (amount read 42%, date 61%, vendor 22% on the 33 production uploads, `receipt-reading-prod-baseline`). |
| 7 | **Time to approval** | HogQL below: median and p90 of `hours_to_approval` for `source = email`, weekly. |

### Insight 7, HogQL

```sql
SELECT
  toStartOfWeek(timestamp) AS week,
  count() AS approvals,
  quantile(0.5)(toFloat(properties.hours_to_approval)) AS median_hours,
  quantile(0.9)(toFloat(properties.hours_to_approval)) AS p90_hours
FROM events
WHERE event = 'expense_recorded'
  AND properties.source = 'email'
  AND properties.environment = 'production'
  AND timestamp >= now() - INTERVAL 12 WEEK
  -- plus the test_traffic exclusion from repos.json
GROUP BY week
ORDER BY week
```

`hours_to_approval` is whole hours from the email's arrival to the approval; it is the portal's, so it counts approvals
made in the portal only.

## The outcome chart (Cloud Monitoring, not PostHog)

What each inbound email did is one log line, `receipt_email_received {outcome, mode, attachments, receipts}`: codes and
counts only, never an address, subject or filename. `server/infrastructure/terraform/email_receipts.tf` defines, only
while `email_receipts` is on, the log-based metric `receipt_email_received` (labels `outcome`, `mode`) and the
dashboard **Receipts by email**: a stacked per-day bar by outcome, and an hourly line of `refused`.

| Outcome | Meaning |
|---|---|
| `filed` | The email became To-review receipts (`receipts` counts them). |
| `duplicate` | The same bytes were already in the profile in the last 90 days. |
| `over_cap` | The month's cap was reached; the email is held (31 days). |
| `expired` | A held email went unfiled for 31 days. |
| `not_a_purchase`, `no_receipt` | Shipping, refund or cancellation mail, or an email with nothing to file. |
| `gmail_confirmation` | A Gmail forwarding confirmation for a verified sender. |
| `no_plan` | A Starter account forwarded; nothing stored. |
| `turned_off` | The person's own switch is off; nothing stored. |
| `unknown_sender`, `spoofed`, `auto_unattributable`, `not_addressed` | Mail we do not accept; counted, never stored. |
| `refused` | The webhook refused it. A signature reason means the Worker's secret or `API_URL` is wrong: it should be zero. |
| `unreadable` | The message could not be parsed. |

Healthy at stage 1: `filed` dominates, `refused` is zero, `unknown_sender` is small. A rising `unknown_sender` is people
forwarding from an address they have not added: the setup funnel (tile 2) is the place to look.

## Where the links go

When Basel creates the dashboard and applies Terraform, he adds both links to the epic MUT-1067 (the PostHog dashboard
URL and the Cloud Monitoring dashboard URL: Monitoring › Dashboards › Receipts by email). The epic's AC "dashboard live
and linked" closes then.
