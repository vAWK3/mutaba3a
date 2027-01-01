# Pen-test runbook (MUT-2245, epic MUT-2232)

One page. Infoguard, Gray-Box test of the web app and API, no date: it starts at 10 active paying clients in a month (ADR-804), report about two weeks later, High and Critical fixed within 30 business days. Plan: `../pen-test-hardening-plan.md`. Details: `scope-answers.md`, `test-accounts.md`, `pre-test-checklist.md`, `findings-and-retest.md`.

**People.** Owner and incident lead: Basel. Deputy: not yet named (incident-procedure.md; Basel's signing item, must be named before the kickoff). Infoguard contact: filled in `scope-answers.md` once their kickoff mail names it.

## Before (the week before the kickoff)

1. Run `pre-test-checklist.md` to the end. Every unchecked line is either done or written down as accepted.
2. Basel's signing items: confidentiality letters, company stamp, incident deputy.
3. Make the test accounts (`test-accounts.md`), send Infoguard the accounts and the scope answers before the kickoff.
4. Allow Infoguard's source IPs at the Cloudflare front door for the window (WAF, MUT-2096). The API has no per-IP exemption from its rate limits; see `scope-answers.md` Q4.
5. Put the four watchers in place (below) and send Basel's phone the alert channel test.
6. Post a note in the Jira epic and the Sentry/PostHog annotation: window start and end, source IPs, test-account domain.

## During (each day of the window)

| Watch | Where | What is normal | What is not |
|---|---|---|---|
| Auth log | `auth-events` bucket (365 days, ADR-274); `npm run security:incidents -- --url "$URL" --open` | Failed sign-ins, lockouts and second-step failures on `pt-*` accounts or from Infoguard's IPs; "Sign-in attack suspected" mails (threshold 30 failures per address or 200 site-wide per 10 minutes) | The same on any other account; a successful sign-in to a non-test account from Infoguard's IPs |
| Sentry | org `barmajiyat-ltd`, projects `mutaba3a-web`, API project; tag the window | Spikes of 4xx, validation errors, `UPLOAD_MISMATCH`, `PAYLOAD_TOO_LARGE`, `RATE_LIMITED`, Origin 403 on `/mcp` | A new 5xx class, a crash loop, anything from a non-test person |
| PostHog | Barmajiyat org, MTB3A project 304889 | Sign-up and page-view noise from the test accounts and IPs; filter them out of dashboards by the `pt-` email prefix | Sign-ups outside the test domain at the same time |
| Cloud Run / uptime | Cloud Monitoring uptime checks (health, ready, portal) | Latency rise under their scans | `/ready` failing, instance restarts, database connections exhausted |
| Mail | Resend dashboard | Test-domain sends | Any send to a non-test address caused by their traffic |

Basel looks at the auth log and Sentry at least at the start and end of each working day; the alerts below reach him in between.

**Alerts that will tell Basel** (verify in the checklist): Cloud Monitoring policy "Sign-in attack suspected" (also forged Tax Authority callbacks, `tax_authority_callback_forged`), mailed and SMS; uptime policies; Sentry issue alerts. These will fire during the test. Telling expected from real: the Infoguard addresses and the `pt-` accounts. Do not silence the policies; add a note to the incident row instead.

**Stopping traffic** (in this order, stop at the first that works):

1. Ask Infoguard to pause (contact in `scope-answers.md`). Their rules forbid DoS and over 1,000 requests a second; a breach of either is a reason to ask.
2. Block their source IPs at the Cloudflare front door (WAF rule).
3. A single feature: turn it off by its flag (incident-procedure.md §5); MCP can be refused by the OAuth client disable (`/admin/v1/oauth/confidential-clients/{id}/disable`) or by revoking grants of the test accounts.
4. A test account that is abused: `npm run rotate:password -- --url "$URL" --email <email> --lock`, or `disable` through `pentest:accounts --phase teardown`.
5. Last resort, a real incident: incident-procedure.md §4 and §5 (including telling the Tax Authority if its connection could be reached).

**If they find something live and serious** (data of a non-test person reachable, a secret, a way to act as someone): it is an incident, not a finding. Open the `security-incident` Jira issue (incident-procedure.md §4), contain first, then ask Infoguard to hold the details until it is fixed.

## After

1. Report arrives: follow `findings-and-retest.md`.
2. Remove test data: `pentest:accounts --phase teardown`, then close the accounts and profiles, then the purge (`test-accounts.md` "Remove"). Confirm no `pt-` address remains. Acceptance criterion of MUT-2245.
3. Remove the Cloudflare allow rule for their IPs. Re-raise `RATE_LIMIT_PER_MINUTE` if it was lowered or raised for the window.
4. Final report and certificate: stored with the registration file (MUT-566). Record the date in the incident-procedure review log if the drill was run as part of this.
