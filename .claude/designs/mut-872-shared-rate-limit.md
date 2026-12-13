# MUT-872: shared rate-limit store (Upstash), epic MUT-1884

**Problem.** The API's per-key and per-address limits are in process, so N Cloud Run instances allow N times the budget (TD-017), and
`max_instances` is pinned to 1. The pen test (11-25 Jan 2027) needs limits that hold when the service scales.

**Decision** (ADR-550; Basel chose Upstash free tier over Memorystore: no free tier, about $17 a month plus a VPC connector).

**Solution.**
- `rate-limit.ts`: `limiterFor(name, limit, windowMs)` is the one way to build a limiter. Unset backend = the existing in-process
  `SlidingWindowRateLimiter` (dev, tests, the browser's local mode). `useSharedRateLimits()` installs the shared factory once, before the app is built.
- `rate-limit-shared.ts`: `SharedWindowStore` port, `createSharedRateLimits` (hashes keys with HMAC-SHA256 under the session pepper, per
  budget name; on a store error falls back to the instance's own window, logs a warning at most once a minute, counts `degradedCount`).
- `rate-limit-upstash.ts`: the store on `@upstash/ratelimit` sliding window + `@upstash/redis`; analytics off, 1.5 s timeout counts as unreachable.
- ~45 creation sites in `app.ts`, `index.ts`, `support/limits.ts`, `routes/oauth.ts`, `routes/self-service.ts` move to `limiterFor` with a fixed name each. Routes unchanged.
- Config: `UPSTASH_REDIS_REST_URL` (https) + `UPSTASH_REDIS_REST_TOKEN`, both or neither, required on production and staging.
- Terraform: `upstash.tf` (reads the two hand-made secrets as data sources, API read access), env wiring in `main.tf`; `max_instances` validation 1..10 (the
  database-connection precondition stays the real ceiling); default stays 1.

**Reuse analysis.** Extends the `RateLimiter` port; no new component. **Impact.** One Upstash round trip per limited request (REST, in
region where possible); fail-soft. **i18n.** None (no user-facing text). **Cost.** Free tier; watch the daily command quota.

**Not in scope (tech-debt).** `SignInThrottle` lockout counters, the in-process timers (TD-215) and the OAuth/in-memory stores stay per instance, so `max_instances` stays 1 by default until MUT-1898 is done.

**Privacy.** Upstash (AWS Frankfurt, eu-central-1) is named in the policy's "Who else handles your data" and "Information stored outside Israel" sections (en, ar; Basel approved 2026-12-13; no Hebrew policy in this repo). Web release first, then the server (MUT-732 order).

**Operator.** Secrets already created by Basel; apply adds the accessor and env (`docs/operations/before-release.md`).

## QA scenarios
None user-visible: no screen or route changes. Release-QA: no feature added (nothing a person sees); covered by unit tests with a fake store.
