# ADR drafts for MUT-1222 (provisional numbers; renumber at merge, ADR-440 is taken on another branch)

The builder of MUT-1224 copies 441 and 442 into `.claude/DECISIONS.md`; MUT-1225 copies 443; MUT-1232 copies 444.

## ADR-441: One Moments Catalog and Ledger for Every Interrupting Moment (MUT-1224, epic MUT-1222; builds on ADR-383, ADR-384, ADR-386)

**Context.** ~15 asks, tips, celebrations and reminders decide alone across phone, portal and push. "One ask per session" is a phone rule only.
**Decision.** (1) A server-owned catalog `server/src/moments/catalog.json` lists every moment with class (required > consent > service > accountant > celebration > discovery > commercial), surfaces, interrupting, source (`prompt` = ADR-383 key, `consent` = ADR-386 id, `client` = detector on a client, `server` = server detector), group, goal, expiry; the phone keeps a byte-identical pinned copy. (2) Per-ask state stays where it is (ADR-383 JSON, consent_answers, phone stores): no data migration; rollback is a flag. (3) One append-only, person-scoped `moment_events` ledger (shown, answered, sent, opened, goal, suppressed), idempotent by (userId, clientEventId), no content, 13-month retention, purged with the account. (4) Legacy routes write ledger rows so old apps count.
**Consequences.** Any new ask is a catalog entry, never a one-off gate (a test fails on an unmapped id). MUT-601 reminders and MUT-977 accountant messages plug in as `service` and `accountant` entries.

## ADR-442: A Rolling Seven-Day Attention Budget With Class Rules (MUT-1224)

**Decision.** Budget per person over a rolling 7 days: 2 interrupting in-app, 3 push, ≤1 of each per day (env `MOMENTS_*`, tunable by deploy). Required bypasses (recorded). Consent, service and accountant spend but are never refused. Discovery and commercial use only what is left, scaled by the Tips level (More 2/wk, Normal 1/wk, Fewer 1 per 14 d, Off 0) and spaced (discovery ≥3 d, commercial ≥14 d). Order: class rank, then age since first eligible; expiry drops a moment. Per-moment operator switch in `moment_switches` (no deploy). Offline: each `next` grants an allowance (≤1 in-app, 24 h); the phone reports spends later.
**Why rolling.** No Sunday cliff; matches how people feel "this week". **Values decided by Basel 2026-12-04 (Q1).**

## ADR-443: Clients Decide When (MUT-1225, MUT-1226)

**Decision.** Phone and portal ask `GET /v1/me/moments/next` at slots: `after_save` (after the save confirmation closes), `idle` (Recent/Settings/Home shown, nothing on top), `launch` (required only). No moment in a session entered from a widget, quick action, share, Siri, MCP or deep link (the server enforces it too from `entry`). ≤1 interrupting moment per session. Each ask keeps its own widget; one host renders it.

## ADR-444: A Hash-Based 10% Holdout and Server-Counted Goals (MUT-1232)

**Decision.** Holdout = first byte of sha256(userId + salt) mod 100 < 10: stable, unstored, the same on every surface; holdout people see no discovery moments, and a `suppressed` row marks when they would have. Goals are computed nightly from domain data within each moment's window; no PostHog dependency.
