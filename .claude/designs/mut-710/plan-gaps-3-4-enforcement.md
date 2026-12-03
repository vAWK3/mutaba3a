# MUT-710 — what is left in code: auth-log check, attack alerts, incident records, enforcement

Epic-ops builder plan, 2026-12-03. Ticket MUT-710 (Highest; epic MUT-566; blocks MUT-638 signing). Builds on ADR-274
(two-step sign-in and the 12-month authentication log, merged and live dark) and the gap 3–8 plan in MUT-710 comment
13475. Basel's order: 12-month encrypted auth logs, attack alerts to customers, incident procedure doc, 2FA enforcement
for issuing / Tax Authority accounts.

Numbers (QA renumbers at merge if a sibling lands first): **ADR-420** (attack alerts and incident records),
**ADR-421** (Malafat link after the second step); API **1.280.0-mut710** (alerts) and **1.281.0-mut835**; migration
`20261204100000_mut710_security_alerts`.

## (a) The 12-month authentication log: verified, three gaps

Read on `origin/mac-main` 087c4a86:

| Requirement (appendix §19) | Where | State |
|---|---|---|
| Sign-in success / failure / lockout, every method, cookie and device | `auth/sign-in.ts` `recordSignInFailure`, `issueSession` → `twoFactor.log` | Covered |
| Every two-step event | `auth/two-factor-flow.ts` `log`, `routes/two-factor.ts`, `routes/admin-users.ts` | Covered |
| Password change and reset | `routes/sessions.ts:447`, `routes/account-setup.ts:309` | Covered |
| Tax Authority connect (token issue), connect failure, disconnect | `routes/tax-authority.ts` 133/138/165 | Covered, **no test** |
| Tax Authority token refresh and refused refresh | `jurisdictions/il/tax-authority/service.ts` `accessTokenFor` | Covered, **no test**; a refused refresh logs only `err.name` |
| Never a token / code / password / address | `observability/auth-log.ts` + pino `redact` | Covered |
| 365-day bucket, pinned sink, Google AES-256 at rest | `terraform/auth_log.tf`, `tests/auth_log.tftest.hcl` | Covered (5 + 4 asserts) |
| Sink can't be switched off by a variable | — | **Not asserted** |

Fixes (in ticket T1):
1. Tests that connect, connect failure, disconnect, refresh and refused refresh each write exactly one `auth_event`
   line with the profile id and no token (capture sink).
2. A refused refresh logs `outcome` = the Tax Authority's status (`invalid_grant`, `401`, `5xx`, `network`), so a
   revoked consent is told apart from an outage (the alerts in (b) need it).
3. MUT-858 (TD-327): refresh and refused refresh also write audit rows (`tax_authority.token_refreshed |
   token_refresh_failed`, SYSTEM actor) beside the log line.
4. `auth_log.tftest.hcl`: assert the sink has `disabled` unset/false and the bucket's `retention_days` can't be lowered
   by a tfvars (no variable feeds it).

Encryption at rest stays Google-managed AES-256 (ADR-274 §8; CMEK dropped with MUT-381). Locking the bucket stays the
operator step after the first month (before-release.md already lists it).

## (b) Attack alerts (appendix §20)

### Detection (server, T1)

`server/src/security/attack-alerts.ts`: one service, `SecurityAlerts`, called from the places that already log the
event. No new log reader: it acts at the moment the event happens, so it is real time.

| Signal | Source today | Person alert | Incident record | Operator alert |
|---|---|---|---|---|
| Account locked after wrong passwords | `recordSignInFailure` lockout | `locked_out` mail + in-app | yes (low) | via burst only |
| Second step wrong 3 times in 15 min | `two-factor-flow` verify failure count | `two_factor_failed` mail + in-app | no | no |
| Second-step lockout | `two_factor.locked_out` | `locked_out` (method two_factor) | yes (medium: the password was right) | no |
| Sign-in from a device not seen on this account | `issueSession` | `new_device` mail + in-app | no | no |
| Two-step turned off or reset by the operator | already mailed (`two-factor-changed`) | in-app only (no second mail) | reset: yes (low) | no |
| Tax Authority connected / disconnected | `routes/tax-authority.ts` | `tax_authority_connected` / `_disconnected` mail to the profile's owners + in-app | no | no |
| Tax Authority refused a refresh (`invalid_grant`/401) | `accessTokenFor` | `tax_authority_refresh_refused` mail to owners + in-app | yes (high: consent revoked or token misused) | yes |
| Credential stuffing: failures from one IP | `recordSignInFailure` | — | yes (high) | yes |
| Credential stuffing: failures site-wide | `recordSignInFailure` | — | yes (high) | yes |

**Burst counting across instances.** The throttle is per instance, so bursts are counted in Postgres:
`auth_failure_windows (scope, key, windowStart, count)`, one conditional upsert-increment per failed sign-in
(failures are rare; one row write each). Scopes: `ip` (key = the request IP digest, HMAC with the pepper; an IP is
personal data and the window table is short-lived) and `site` (key `*`). Window 10 minutes. Thresholds (config,
defaults): `ATTACK_IP_FAILURES=30`, `ATTACK_SITE_FAILURES=200`. Crossing a threshold (the increment that makes
`count == threshold`, so once per window) opens an incident and writes one `auth_event` line `kind:
'security.attack_suspected'` (scope, count, window; the IP digest, never the IP). Rows older than a day are pruned by
the existing hourly prune timer.

**New device.** `sign_in_devices (userId, deviceDigest, firstSeenAt, lastSeenAt)`, PK `(userId, deviceDigest)`.
Digest = HMAC(pepper, `device:` + sessionKind + browser family + OS family) from the user agent (no versions, so a
browser update isn't a new device; a phone app's agent names the platform). An insert that creates the row on an
account that already had at least one row is a new device → alert. The first sign-in ever stays quiet. Pruned when not
seen for 400 days.

**Rate.** At most one mail per person per alert kind per hour (`security_alerts` lookup before mailing); in-app
alerts still record. Mails never go through the cap reserve; the new template is in `RECIPIENT_CAP_EXEMPT`, like the
other takeover notices (a stranger asking for signup links must not cap away the alert).

### Customer notification (T1 server, T2 portal, T3 phone)

- Mail: one template `security-alert` (`kind`, `when`, `device?`, `profileName?`, `signInLink`), ar/en/he, minimal
  copy: what happened, when, one action. Example (en, `new_device`): subject "New sign-in to your MTB3A account";
  line "Safari on macOS, 3 Dec 2026 14:02"; action "Change password"; one line "If it was you, ignore this."
- In-app: `security_alerts (id, userId, kind, organizationId?, details jsonb, createdAt, seenAt)`. Me gains
  `securityAlerts: [{ id, kind, at, device?, profileId?, profileName? }]` (unseen, newest 3, additive).
  `POST /v1/me/security-alerts/seen { through }` marks them seen. Pruned 90 days after seen.
- **UI: no new wireframes.** The minimal reuse of existing notice patterns:
  - Portal: `SecurityAlertNotice` first in `LandingNotices` (home), `.hp-banner hp-banner-warning` with `AlertIcon`,
    `role="alert"`; the newest alert's one line, then two link-buttons: "Change password" (opens the existing change-
    password drawer) and "It was me" (marks seen). Same shape as `FirmOnBanner`.
  - Phone: the same one line and two actions in the existing `OfflineBanner`-style strip at the top of Capture home,
    warning colours (`MColors` butter), using the existing change-password screen.
  - Copy deck in the ticket (ar/en/he); no explainer lines.

### Operator alert (T1 Terraform)

`monitoring.tf`: one `google_monitoring_alert_policy.security` (for_each over two entries, only when alerting is on),
`condition_matched_log` on the API's `auth_event` lines with `jsonPayload.kind="security.attack_suspected"` (burst),
and `jsonPayload.kind="tax_authority.token_refresh_failed" AND jsonPayload.outcome="invalid_grant"`. Rate limit 1/h,
docs pointing at `docs/operations/incident-procedure.md`. `tests/security_alerts.tftest.hcl` asserts both filters,
the channels and that nothing is created with alerting off.

## (c) Incident handling (appendix 9–11, commitment letter 7(5))

- **Automatic records (T1):** `security_incidents (id, kind, severity low|medium|high, subjectUserId?,
  organizationId?, dedupeKey unique, details jsonb, openedAt, closedAt?, closedNote?)`. Opened by the detector rows
  marked "yes" above; `dedupeKey` (kind + subject + window/hour) makes a repeat a no-op. Operator reads and closes them:
  `GET /admin/v1/security-incidents?open=true`, `POST /admin/v1/security-incidents/{id}/close { note }` (ADMIN audit),
  `npm run security:incidents -- list|close`. Kept 3 years (deleted by nothing; no personal data beyond ids).
- **Procedure (T4, docs only):** `docs/operations/incident-procedure.md`: what an incident is, where it is detected
  (Sentry, uptime, the security alert policies, `security_incidents`, Cloud Audit Logs), severity, owner (Basel) and
  deputy (TBD by Basel), contain (revoke sessions, `rotate --lock`, `two-factor-reset`, disconnect the Tax Authority,
  rotate `TAX_AUTHORITY_TOKEN_KEY` / session pepper / OAuth client secret / `TWO_FACTOR_SEAL_KEY`), evidence (the
  12-month bucket, Cloud SQL PITR, the incident row), **notify the Tax Authority at once at lakohot-bt@taxes.gov.il**,
  the Privacy Protection Authority for a severe incident (Data Security Regulations 2017 reg. 11), affected customers;
  the Jira register (label `security-incident`, one per incident row of medium/high), the post-incident review, and
  **annual review: next 2027-12-03**, with a tabletop drill at each review.

## (d) Enforcement: what turning `TWO_FACTOR_ISSUING_GATE_ENABLED` on needs

| Need | Ticket | Code? | Here |
|---|---|---|---|
| Phones that can finish a two-step sign-in | MUT-850 (TD-335) | `production.tfvars` floor to the first build with it: `0.3.0+27` (tag v0.3.0+27 contains 59ae20c7) | Branch prepared; the release must name `ALLOW_MIN_BUILD_CHANGE=IOS_MIN_BUILD,ANDROID_MIN_BUILD` and Basel confirms 0.3.0+ is live in both stores |
| Phone settings hide the password for a person without one | MUT-854 (TD-336) | Flutter: read `ownPassword` into Me, hide the field | Build |
| A Malafat-only issuer can link / sign in with two-step on | MUT-835 (TD-324) | Server: a link challenge (purpose `link`) between `/link` and `/consent`, lift `TWO_FACTOR_LINK_UNAVAILABLE` | Build (ADR-421) |
| Every person who issues today has two-step on | — | Operator read: `npm run users -- two-factor-coverage` (issuers without it) | In T1 |
| Flip `two_factor_issuing_gate_enabled = true` in production.tfvars | — | Basel, at release | Not done |

## Tickets (under MUT-566, each "blocks" MUT-710)

| # | Repo | Ticket | Branch | Build | Depends |
|---|---|---|---|---|---|
| T1 MUT-1151 | mini-crm | Server: attack detection, customer alerts, incident records, auth-log gaps, operator alert | `feature/mut-1151-attack-alerts` (from `plan/mut-710`) | opus (auth) | — |
| T2 MUT-1152 | mini-crm | Portal: security alert notice | `feature/mut-1152-portal-alerts` (stacked on T1) | sonnet | T1 |
| T3 MUT-1153 | flutter | Phone: security alert notice | `feature/mut-1153-phone-alerts` | sonnet | T1 (API) |
| T4 MUT-1154 | mini-crm | Docs: incident procedure | `feature/mut-1154-incident-procedure` (stacked on T1) | sonnet | T1 |
| MUT-858 | mini-crm | Audit TA refreshes | in T1 | — | — |
| MUT-835 | mini-crm | Malafat link after the second step | `feature/mut-835-malafat-link-2fa` | opus (auth) | — |
| MUT-854 | flutter | Hide password field without own password | `feature/mut-854-two-factor-password-field` | sonnet | — |
| MUT-850 | mini-crm | Phone floor to 27 | `feature/mut-850-min-build-2fa` | — | release |

## QA scenarios (release-qa)

- `portal.security.alert-notice`: a new-device sign-in (second browser context) → home shows the warning line →
  "It was me" → gone after reload. Seed: the QA person, two user agents.
- `ios.security.alert-notice`: same alert seeded through the API's dev route → Capture home shows the line → "It was
  me" hides it.
- `ios.settings.two-factor-no-password` (MUT-854): a Malafat-only person opens Two-step sign-in → no password field.
- Server-only parts (detection, incidents, mails, Terraform) are proven by unit/integration tests, not flows.

## Risks

- False "new device" alerts after a browser switches family string: digest uses family names only; tested on the
  common agents.
- Burst thresholds tuned too low page Basel on a busy day: defaults are generous and are config.
- A refused refresh mails every owner of the profile: at most once an hour per person.
