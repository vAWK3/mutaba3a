# MUT-950: Plan limits stored with effective dates, a resolver and a public plans endpoint

Epic MUT-949. Server only. MUT-951 (operator console), 952 (portal), 953 (website, terms) and 954 (phone) build on this.

## Problem
The limit numbers (businesses, partners, documents and scans a month) are the constant `PLAN_LIMITS` in `server/src/billing/plans.ts`, so every change needs a release.

## Acceptance criteria (from the ticket)
1. With no stored changes, every limit equals today's value.
2. An increase is effective at once for existing subscribers.
3. A decrease to documents or scans is effective on the 1st of next month and leaves this month's meter alone.
4. A decrease to businesses or partners blocks new additions only; existing businesses are never locked.
5. Validation rejects out-of-order (Starter ≤ Solo ≤ Business ≤ Firm), negative, or Starter-partners-above-0 values.
6. Starter still refuses with 409 `PLAN_LIMIT` at the new numbers.
7. The response is cached; a change shows within a few minutes.
8. OpenAPI updated; `openapi:check` passes.

Decisions approved by Basel, 2026-11-29: the history table is the audit trail (the `AuditEvent` table needs an organization, a plan change has none); enforcement of the business lock uses the highest value ever in force; bounds are partners ≥ 0, businesses, documents and scans ≥ 1, with an upper sanity cap.

## Proposed solution

### Data (migration `20261129150000_mut950_plan_limits`)
- `plan_limit_changes`, append-only: `id`, `plan` (STARTER, SOLO, BUSINESS, FIRM), `field` (businesses, partners, documentsPerMonth, scansPerMonth), `value`, `previousValue`, `effectiveFrom`, `createdAt`, `createdBy`, `batchId`, `cancelledAt`.
- `users.planLimitsSeenAt` (nullable): the per-user cursor of announced changes already shown.
- The value in force for (plan, field) at `t`: the non-cancelled row with the greatest `effectiveFrom ≤ t` (ties: latest `createdAt`); no row means the code value.

### Code
- `billing/plan-limits.ts` (pure): `limitsAt`, `scheduledAfter`, `highWaterOf`, `classifyChange`, `validateTable`. Effective time of a decrease is the first instant of next month in Asia/Jerusalem (`usage/month.ts`).
- `PlanLimitsRepository` (port, memory, Prisma): `rows()`, `append(batch)`, `cancelPending(plan, field, at)`, `history()`, `seenAtOf(user)`, `markSeen(user, at)`.
- `billing/plan-limits-cache.ts` (built instead of a resolver class: the stores are wrapped per request, so the cache lives in the Prisma store, which is one long-lived object): `cachedRows`, 60 s, last good rows on a read error, the code values when there never was a read, dropped on the store's own writes. `billing/plan-limits-store.ts` has the helpers callers use (`limitsOf`, `highWaterLimitsOf`, `planNoticesOf`).
- `usage/caps.ts`: `capOf`, `hardCapOf`, `stockLimitOf`, `meterView`, `usageView` take an optional `table` (default `PLAN_LIMITS`). The usage stamp carries `limits`. The repository people queries read the resolver.
- `billing/business-cap.ts`: the lock uses `max(current, high-water)`. `routes/profiles.ts` and `routes/admin-users.ts` refuse additions at the current value.
- `operator/actions/planLimits.ts`: `applyPlanLimitChanges(ctx, proposed)`: classify per field, validate the table now and after the next effective date, cancel superseded pending rows, append one batch, log a line.
- `routes/plans.ts`: `GET /v1/plans`, public, `Cache-Control: public, max-age=60`, ETag. Limits and scheduled changes only, no prices.
- `GET /v1/billing`: `plans[].limits` from the resolver, plus `planNotices` (announced changes since the cursor that touch the person's plan). `POST /v1/me/plan-limits-seen` moves the cursor.

## API contracts and errors
- `GET /v1/plans` 200 `{ plans: [{ plan, limits, scheduled: [{ field, value, effectiveFrom }] }] }`; 304 on a matching ETag.
- `POST /v1/me/plan-limits-seen` 204; 401 signed out.
- `applyPlanLimitChanges` throws `VALIDATION_FAILED` with the offending plan and field.

## Reuse analysis
Reuses `usage/month.ts`, `byLabelOf`, the store-contract test pattern, the `paidHardCaps` injection path and `usageStampFor`. No new component; no frontend change here.

## Impact
About 14 `PLAN_LIMITS` readers change. The default `table` argument keeps every existing call and test valid. The local-mode build uses the memory store, which has no rows, so it keeps the code values. Prisma migration: warn before merge, it restarts the dev server.

## i18n, cost, infra
No user-facing strings here (MUT-952 and MUT-954 render the notices). One small cached read per instance a minute. No new infra.

## QA scenarios (Phase 5)
Features in `qa/features/portal-selfservice/usage.yaml` with `paths` on the new server files, one tagged spec each in `qa/specs/portal-selfservice/`:
1. An increase shows on the public plans list at once.
2. A decrease shows as scheduled with its date and does not change today's limit.
3. (Dropped from QA, covered by the route tests: Starter refuses a new document at the changed number with the plan-limit error. A recorded flow needs a whole issuing setup for what `plan-limits-routes.test.ts` proves in the same API.)
The operator UI that sets the change arrives with MUT-951, so the specs write through `PUT /admin/v1/plan-limits` (admin token), which calls the same action. That route is a small addition beyond the ticket's list: without any writer the limits could not be set or exercised before MUT-951.
