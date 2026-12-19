# Findings and retest (MUT-2245)

## Intake

1. The report arrives with Basel. Save the PDF to the registration file (MUT-566), not to the repo. Do not paste exploit details into Jira; link to the file.
2. For every finding make a Jira Task under MUT-2232: labels `pen-test`, `security`, the area; Priority from the table; fields Problem (what, where, how reached, in our words), Fix, Acceptance criteria (the tester's reproduction no longer works, plus a regression test in the suite), the report's finding id and its own severity.
3. If we judge a finding differently from Infoguard (severity, "by design", "not reproducible"), write the reason in the ticket and tell them in the retest round; do not silently downgrade.

## Severity and deadline

| Report severity | Jira priority | Fix by | Rule |
|---|---|---|---|
| Critical | Highest | at once; hotfix release | incident-procedure.md if any real data was reachable |
| High | High (Highest if exploitable without sign-in) | inside the 30 business days from the report date (put the date in each ticket) | the contract's hard limit |
| Medium | Medium | next release after the High batch; target the same 30 days | |
| Low, Info | Low | backlog, grouped in one ticket per area | accept in writing if not fixed |

Count the 30 business days (Sunday to Thursday) from the report's date and write the last day in the epic.

## Fixing

Standing rules: worktree per batch, tests first, no QA re-runs beyond the flows the change can affect (one line per skipped flow), a Decision (ADR with a Status line) for any change of behaviour, an entry in `before-release.md` with what changes for existing users. Batch fixes by area to cut retest rounds.

## Retest

1. After each batch is merged and released, send Infoguard the list of finding ids with the fix version and the date. A retest round is about 0.5 day of our time.
2. Retests are unlimited. Keep a table in the epic: finding id, ticket, fixed in, retest result, date.
3. A finding is Done only when Infoguard confirms in writing, or when Basel accepts the risk with a recorded reason.
4. When all High and Critical are confirmed, ask for the final report and certificate; store both with the registration file (MUT-566) and note the date in `incident-procedure.md`'s review log if the tabletop was folded in.
