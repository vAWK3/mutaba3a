# Pen-test accounts (MUT-2245)

No real data, ever. Made by `npm --prefix server run pentest:accounts` (`server/src/scripts/pentest-accounts.ts`) plus a few signed-in steps. The script is a dry run unless `--apply`; it has no default target, refuses a non-local host unless `--confirm-host` repeats it, refuses a host in `MUTABA3A_PRODUCTION_HOSTS` unless `--allow-production`, and refuses free-mail domains. I did not run it against anything.

## Accounts

Email form `pt-<batch>-<key>@<sandbox domain>`; `<batch>` is one tag per test (default `a1`). The sandbox domain is a domain we control whose mail lands in a mailbox Basel reads (Basel names it; the script requires `--email-domain`).

| Key | Role | Belongs to | Tests |
|---|---|---|---|
| owner-a | owner | Business "PT Alpha" | everything an owner can do; admin of org A |
| coowner-a | co-owner (ADR-163) | org A | co-owner limits (cannot hand over, owner cap) |
| bookkeeper-a | bookkeeper | org A (team access) | role boundaries inside a business |
| limited-a | limited (submitter) | org A | submit-only: no reading others' records |
| accountant-a | accountant | granted read, then write, on org A | accountant grants, client list, messages |
| owner-b | owner | Business "PT Beta" (org B) | cross-organization isolation (A against B, both ways) |
| personal | owner of a personal profile only | personal profile | personal-profile rules, no business features |
| firm-owner, firm-bookkeeper | firm owner and member | operator firm "PT Firm" | firm model, client desk |

Two organizations (A, B) satisfy the ticket's isolation requirement; the firm is the third boundary. Seed a few fake records through the portal (a client, an income, an expense, one receipt image of a blank page) in A and B so isolation has something to leak; names such as "Test client A1".

## Steps (Basel, or an operator he names)

1. Dry run: `npm --prefix server run pentest:accounts -- --email-domain <domain> --batch a1` and read the plan.
2. Apply, phase users, against the chosen target (`MUTABA3A_ADMIN_TOKEN` from Secret Manager, `MUTABA3A_PRODUCTION_HOSTS` set by the wrapper if production): add `--apply --url <api origin> --confirm-host <host>` (and `--allow-production` only if Q3 in `scope-answers.md` says production). It prints a setup link per person, once.
3. Do the MANUAL lines it prints: the owners set passwords and create the two Business profiles; owner-a turns the team on and invites bookkeeper-a, limited-a and accountant-a; make the operator firm in the operator console.
4. Phase relations with the three ids it asks for (`--org-a --org-b --firm`): co-owner grant, firm members, firm team on.
5. Phones: add the test accounts' Apple IDs/Google accounts to TestFlight and the Play internal track (Infoguard supplies them); the build must be a store build with `SENTRY_ENABLED` and `POSTHOG_ENABLED` as production has them.
6. Send Infoguard the accounts and links over a secure channel (not Jira, not mail body). Record in the epic only that they were sent and when.
7. Optionally turn two-step sign-in on for one owner so they can test it.

Billing: test accounts must not reach Stripe live. If a plan is needed use `billing-grant` (tier, reason "pen-test", `--expires` after the window).

## Remove (after the test; acceptance criterion)

1. `pentest:accounts --phase teardown --apply ...`: disables each account and revokes sessions.
2. Close the accounts and delete test profiles through the portal or the operator console; the hourly `accounts:purge` job deletes closed accounts after their 30 days of grace (`accounts:purge --dry-run` shows the list; running it earlier is Basel's call).
3. Confirm: operator search for `pt-<batch>-` returns nobody; Resend shows no pending test mail; PostHog persons with that prefix are deleted (PostHog project 304889).
4. Tick it in the epic.
