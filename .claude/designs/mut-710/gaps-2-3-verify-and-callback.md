# MUT-710 gaps 2 and 3: verification and the forged-callback signal (2026-12-13)

Brief for the pen-test freeze (2027-01-11..25). Builds on `plan-gaps-3-4-enforcement.md` and ADR-274/420; no UI, no flow
(release-QA: server tests only, as MUT-1151).

**Gap 2 (appendix §19), verified, nothing to change:** `auth_event` lines (sign-in, two-step, password, Tax Authority
connect / failure / disconnect / token refresh / refused refresh) go through `terraform/auth_log.tf`: a 365-day Cloud
Logging bucket, Google-managed AES-256 at rest, a sink pinned to the API's stdout and never disabled. `terraform test`
(`auth_log.tftest.hcl`, 5 runs) passes; bucket locking stays the operator step in `docs/operations/before-release.md`.

**Gap 3 (appendix §20), verified:** lockout, second-step failures, new device, two-step off/reset, Tax Authority
connected / disconnected / refused refresh alert the person (mail + Me `securityAlerts`); credential stuffing per IP and
site opens incidents and pages the operator (`security_alerts.tftest.hcl`).

**Gap found:** the unauthenticated callback left no trace for a forged, replayed or expired `state`, the signature of an
attempt to plant a connection. Fix: log `tax_authority.connect_failed` / `bad_state` (no person), count per IP digest
(scope `callback`, 10-minute window), at 10 (`ATTACK_CALLBACK_FAILURES`) open one high incident and log
`security.attack_suspected`. No customer mail: the state names no one. Tests: `routes-tax-authority-attack.test.ts`.

**Left alone on purpose:** a valid state whose code exchange fails (an outage looks the same; it is logged and audited).
