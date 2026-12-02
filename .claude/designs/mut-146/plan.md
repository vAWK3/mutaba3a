# MUT-146 plan: see every production error

The five original stories (MUT-147..151) and their follow-ups (MUT-394, 395, 413) are Done and
live. This plan closes the gap between "wired" and the epic's Done-when: readable, quiet,
private, proven on every surface.

## Flows (from the reader's view; no UI)
1. Error on a surface → SDK `beforeSend` (scrub, ignore list) → Sentry EU → project alert →
   Basel's phone. Expected states (feature off, offline, cancel, foreign script) stop at step 1
   and stay in logs.
2. A handled report names its own type and the code that sent it; grouping is by
   `[type, kind]`, stable across builds.
3. No event carries more than `{ user.id }`: no IP, no geo, no device name.
4. Drift in Sentry's privacy settings is caught by the daily scout run.

## Tickets and order
| Order | Key | Repo | Size | Build |
|---|---|---|---|---|
| 1 | MUT-830 config-state 503s not reported | mini-crm | S | sonnet |
| 2 | MUT-863 signing errors by cause | mini-crm | S | sonnet |
| 1 | MUT-1022 drop "Script error.", allowUrls | mini-crm | S | sonnet |
| 1 | MUT-1023 no geo on events | mini-crm + Sentry settings | S | sonnet |
| 1 | MUT-1021 phone: real type + caller stack | mutaba3a-flutter | S | sonnet |
| 2 | MUT-935 daily privacy-settings check | mini-crm + bug-scout skill | S | sonnet |
| 3 | MUT-1024 prove Done-when on all five senders | both | L | sonnet |

Blocks: 830→863; 1023→935; 1021, 1022, 1023→1024. Plans are comments on each ticket.

## Decisions taken (technical, RULES §3)
- Scheduled check runs from bug-scout, not CI (CI is manual-only, ADR-153).
- Server-ignored error codes live in the contract (`serverIgnoredCodes`), one source for server and docs.
- Verification events use `environment=verification` (new Sentry-only override on the phone,
  refused by store lanes); never `production`.
- Geo removed server-side (scrub rule per project) plus scrubbers, recorded in INFRA §1 and ADR-091.

Nothing waits on Basel.
