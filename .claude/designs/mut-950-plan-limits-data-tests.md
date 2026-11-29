# MUT-950 test plan

Written first (red), then the code (green). Node 22. Server tests through the heavy queue with capped workers.

## Pure (`billing/__tests__/plan-limits.test.ts`)
- No rows: `limitsAt` equals `PLAN_LIMITS` for every plan and field (AC1).
- A row effective now replaces the code value; a future row does not apply yet; the latest `effectiveFrom` wins; a cancelled row is ignored (AC2).
- `classifyChange`: an increase is effective now; a decrease is effective at the first instant of next month in Asia/Jerusalem, including a December rollover and the last second of the month (AC3).
- A mixed proposal splits per field; an unchanged field makes no row.
- A new change cancels a pending decrease on the same plan and field.
- `validateTable`: rejects out-of-order, negative, zero businesses, documents or scans, Starter partners above 0, and values above the sanity cap; checks the table now and after the next effective date (AC5).
- `highWaterOf`: the highest value ever in force, never lower than the code value.

## Store contract (`store-contract-plan-limits.ts`, memory and Prisma)
Append and read in order, cancel pending, history order, seen cursor default and update.

## Caps and enforcement
- `capOf`, `hardCapOf`, `stockLimitOf`, `meterView`, `usageView` with a table equal the old results without one.
- A lowered documents cap changes next month's meter only (AC3).
- Business lock: a lowered `businesses` blocks a new business and never makes an existing one read-only; a raised one lets the extra business stay active (AC4).
- Starter refuses with 409 `PLAN_LIMIT` at a raised and a lowered number (AC6).

## Resolver
Caches for 60 s, serves the last good table when the read fails, falls back to code values, drops the cache on its own write (AC7).

## Routes
- `GET /v1/plans`: shape, no prices, cache headers, ETag and 304, scheduled decreases listed, no sign-in needed (AC7).
- `GET /v1/billing`: `limits` and `planNotices` from the resolver; `POST /v1/me/plan-limits-seen` moves the cursor; a new user sees no old notices.
- `openapi:check` passes (AC8).

## Regression
The existing usage, billing, plan-change, pilot and gift suites pass unchanged. The root suite (`npm run test:run`) passes, since local mode imports server code.
