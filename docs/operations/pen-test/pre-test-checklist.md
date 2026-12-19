# Pre-test checklist (MUT-2245)

Status below is the Jira state read on 2026-12-19 and the repo on `mac-main` at 606fe6b79; re-check each line the week before the kickoff. A change merged to local `main` is not live until released: tick a line only once it is live in the target the testers will hit (before-release.md carries the release warnings).

## Hardening tickets (epic MUT-2232)

| Ticket | Jira on 2026-12-19 | What to check live | Release warning (before-release.md) |
|---|---|---|---|
| MUT-2233 `/admin`, `/jobs`, `/openapi.json` closed at the edge | In Review | From a non-allow-listed address each answers blocked; Cloud Scheduler, Stripe, Tax Authority, inbound mail and Malafat still work; direct run.app host covered (MUT-2097) | Edge rule first, then API; shares rule set with MUT-2096 |
| MUT-2234 phone sign-up bot check, mail cap per domain | Planned (server half merged in batch B) | Domain cap live; `device_signup_captcha` OFF until the phone min-build floor ships | Batch B note: more than 10 create mails a day per domain get no code |
| MUT-2235 MCP audit of every call | Done | A read and a refused call each leave an audit row | MCP note (2026-12-19) |
| MUT-2236 MCP write cap and pending review | Planned (cap merged) | 51st write in 24 hours answers `RATE_LIMITED`; the pending-review state and its UI are not built | Optional `MCP_WRITES_PER_GRANT_PER_DAY` |
| MUT-2237 MCP consent | Planned (API merged) | Read-only grant has no write tools; unverified app needs `acknowledgeUnverified`; `/mcp` 403 on a foreign Origin, 429 after 30 bad tokens | **Portal ConsentPage does not send the acknowledgement yet: connecting an unverified app from the portal fails.** Release the page with the API or tell Infoguard to test consent via the API |
| MUT-2238 bump `sharp`, re-audit | In Progress | `npm audit` clean (high) in root, server and website trees | none |
| MUT-2239 magic-byte upload check | Done | A mislabelled file gets 422 `UPLOAD_MISMATCH` | Batch B: HEIC sent as jpeg now fails |
| MUT-2240 receipt AI data-not-instructions | Done | A receipt with planted instructions changes nothing | none |
| MUT-2241 1 MiB JSON cap | Done | Oversized JSON answers 413 `PAYLOAD_TOO_LARGE` | one override: bank statement choices at 2 MiB |
| MUT-2242 document send caps | Done | 200 a day per person, 400 per account | Batch B |
| MUT-2243 `PORTAL_ORIGIN` required | Done | Cloud Run (production and any staging) has it; a foreign Host answers 404 | The service refuses to start without it |
| MUT-2244 sign-in notes | Done | Common password refused; HSTS `includeSubDomains`; `/.well-known/security.txt` on the API host; unknown `/assets/*` 404 | Batch B; the website security.txt waits on a mailbox |

Decisions of Basel still open from MUT-2244 that testers will hit and that go in `scope-answers.md` Q8 once made: lock for passkey and code during the 15 minutes; a 2FA nudge for owners and bookkeepers; the website security.txt mailbox.

## Surrounding items

- [ ] WAF / front door (MUT-2096) and run.app bypass (MUT-2097): in place or an accepted gap, written down; Infoguard IPs allowed.
- [ ] SSL pinning (MUT-2095): shipped in the phone build the testers get, or told to them (they would see pinned failures behind a proxy).
- [ ] MUT-902 broad GCP roles: removed or accepted (Basel runs it).
- [ ] Alerts reach Basel: policies "Sign-in attack suspected" and "Tax Authority refused a token refresh" (monitoring.tf), email and SMS channels send a test; Sentry issue alerts mail Basel; the `auth-events` sink is receiving (`gcloud logging read` on the bucket shows today's rows).
- [ ] Sentry and PostHog noise flagged: annotation in PostHog 304889 and a Sentry note for the window; dashboards filtered by the `pt-` prefix.
- [ ] Flags: production flags as production.tfvars; the MCP flags that decide Q1 are on or off as the answer says.
- [ ] Migrations from released work applied (every open migration item in before-release.md).
- [ ] Backups: a fresh database backup and a restore point taken the day before (incident-procedure.md §6).
- [ ] Phone builds: TestFlight and Play internal track builds are the release candidates, telemetry as production (store build rule); build floor noted.
- [ ] Signing items (Basel): confidentiality letters, stamp, incident deputy named in incident-procedure.md.
- [ ] `scope-answers.md` approved and sent; accounts made and sent (`test-accounts.md`); both before the kickoff.
- [ ] Doc gap, for Basel: `docs/admin-panel/06-SECURITY.md` named in the repo CLAUDE.md does not exist; this folder is the pen-test reference until it does.
